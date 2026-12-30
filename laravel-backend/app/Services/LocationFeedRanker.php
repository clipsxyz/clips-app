<?php

namespace App\Services;

use App\Models\Post;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * Scores a location-scoped candidate. Seen memory is the existing post_views
 * row (user_id + post_id, created_at is when it was marked seen).
 */
class LocationFeedRanker
{
    public const WINDOW_DAYS = 5;

    public const UNSEEN_MULTIPLIER = 2.5;

    public const SEEN_MULTIPLIER = 1.0;

    public const FOLLOW_MULTIPLIER = 1.25;

    /** Active boosts stay ahead of an otherwise equal local post. */
    public const BOOST_MULTIPLIER = 2.0;

    /** Keep a creator's brand-new posts near the top of their own location feed. */
    public const OWN_RECENT_MULTIPLIER = 3.0;

    public const OWN_RECENT_HOURS = 36;

    public const CURATED_BASE_MULTIPLIER = 0.32;

    public const RANK_SCALE = 1000000;

    /** @var list<string> */
    public const TEXT_CARD_STYLES = [
        'solid-black',
        'gradient-sunset',
        'gradient-midnight',
        'gradient-amber',
        'gradient-emerald',
        'minimal-charcoal',
    ];

    public function rankKey(
        Post $post,
        bool $seen,
        bool $followed,
        ?int $at = null,
        int $organicPostCount = 0,
        bool $isOwn = false,
    ): int {
        $likes = (int) ($post->likes_count ?? 0);
        $comments = (int) ($post->comments_count ?? 0);
        $saves = (int) ($post->saves_rel_count ?? 0);
        $views = (int) ($post->views_count ?? 0);
        $createdAt = $post->created_at instanceof Carbon
            ? $post->created_at
            : Carbon::parse((string) $post->created_at);
        $at = $at ?? now()->getTimestamp();
        $hours = max(0, ($at - $createdAt->getTimestamp()) / 3600);
        // Engagement outweighs age so a busy post from the last few days
        // stays above a new post that nobody has touched.
        $base = (1 + (4 * $likes) + (6 * $comments) + (4 * $saves) + (0.2 * $views))
            / (($hours + 2) ** 0.55);

        $multiplier = $seen ? self::SEEN_MULTIPLIER : self::UNSEEN_MULTIPLIER;
        if ($followed) {
            $multiplier *= self::FOLLOW_MULTIPLIER;
        }
        if ($this->isActivelyBoosted($post, $at)) {
            $multiplier *= self::BOOST_MULTIPLIER;
        }
        if ($isOwn && $hours <= self::OWN_RECENT_HOURS) {
            $multiplier *= self::OWN_RECENT_MULTIPLIER;
        }
        if ($this->isCurated($post)) {
            $multiplier *= $this->curatedVisibilityMultiplier($organicPostCount);
        }

        return (int) round($base * $multiplier * self::RANK_SCALE);
    }

    public function isCurated(Post $post): bool
    {
        return (bool) ($post->is_curated ?? false)
            || strtolower((string) ($post->source_type ?? '')) === 'rss';
    }

    public function curatedVisibilityMultiplier(int $organicPostCount): float
    {
        if ($organicPostCount >= 30) {
            return 0.12;
        }
        if ($organicPostCount >= 15) {
            return 0.18;
        }
        if ($organicPostCount >= 6) {
            return 0.24;
        }

        return self::CURATED_BASE_MULTIPLIER;
    }

    public function isActivelyBoosted(Post $post, ?int $at = null): bool
    {
        if (! $post->is_boosted || ! $post->boosted_until) {
            return false;
        }

        $until = $post->boosted_until instanceof Carbon
            ? $post->boosted_until
            : Carbon::parse((string) $post->boosted_until);

        return $until->getTimestamp() > ($at ?? now()->getTimestamp());
    }

    /**
     * After soft-reorders (curated pin, own-post cap), rank keys are no longer
     * monotonic with display order. Page-2 cursors compare rank keys, so a
     * low-scored curated card at the end of page 1 can skip every mid-ranked
     * neighbour (the Gazetteer bike vanishing from Jojo's Ireland scroll).
     * Re-number keys to match the current list order.
     *
     * @param  Collection<int, Post>  $posts
     * @return Collection<int, Post>
     */
    public function resequenceRankKeysForCursor(Collection $posts): Collection
    {
        $count = $posts->count();
        if ($count === 0) {
            return $posts;
        }

        return $posts->values()->each(function (Post $post, int $index) use ($count) {
            $post->setAttribute('feed_rank_key', ($count - $index) * self::RANK_SCALE);
        });
    }

    /** Brand-new own uploads (last 15 min) must never be bumped to page 2 by older own posts. */
    public const OWN_JUST_POSTED_SECONDS = 900;

    /**
     * Soft-cap the viewer's own posts on the first location-feed page.
     *
     * OWN_RECENT ×3 correctly keeps brand-new creates near the top of the
     * author's own feed, but for a busy local account it can fill page 1
     * with only their cards and bury neighbours who share regional/national
     * location (e.g. Gazetteer@Dublin missing from Jojo's Ireland first page).
     *
     * @param  Collection<int, Post>  $posts
     * @return Collection<int, Post>
     */
    public function diversifyOwnPostsOnFirstPage(Collection $posts, ?string $viewerId, int $pageLimit, ?int $at = null): Collection
    {
        if ($viewerId === null || $viewerId === '' || $pageLimit < 3 || $posts->count() <= $pageLimit) {
            return $posts;
        }

        $maxOwn = max(2, (int) floor($pageLimit / 3));
        $nowTs = $at ?? now()->getTimestamp();
        $items = $posts->values()->all();

        // Collect any brand-new own posts (created within the last 15 min) anywhere in
        // the ranked pool so older high-engagement own posts cannot bump a fresh upload
        // off page 1.
        $freshOwnIndices = [];
        foreach ($items as $index => $post) {
            if ((string) $post->user_id !== (string) $viewerId) {
                continue;
            }
            $created = $post->created_at instanceof Carbon
                ? $post->created_at
                : Carbon::parse((string) $post->created_at);
            if (($nowTs - $created->getTimestamp()) <= self::OWN_JUST_POSTED_SECONDS) {
                $freshOwnIndices[] = $index;
            }
        }
        usort($freshOwnIndices, function (int $a, int $b) use ($items) {
            $ta = $items[$a]->created_at instanceof Carbon
                ? $items[$a]->created_at->getTimestamp()
                : Carbon::parse((string) $items[$a]->created_at)->getTimestamp();
            $tb = $items[$b]->created_at instanceof Carbon
                ? $items[$b]->created_at->getTimestamp()
                : Carbon::parse((string) $items[$b]->created_at)->getTimestamp();

            return $tb <=> $ta;
        });
        $pinnedFreshOwn = array_slice($freshOwnIndices, 0, $maxOwn);

        $ownInLeading = 0;
        $allPinnedAlreadyInLeading = true;
        foreach (array_slice($items, 0, $pageLimit) as $post) {
            if ((string) $post->user_id === (string) $viewerId) {
                $ownInLeading++;
            }
        }
        foreach ($pinnedFreshOwn as $idx) {
            if ($idx >= $pageLimit) {
                $allPinnedAlreadyInLeading = false;
                break;
            }
        }
        if ($ownInLeading <= $maxOwn && $allPinnedAlreadyInLeading) {
            return $posts;
        }

        $first = [];
        $used = [];
        $ownInFirst = 0;
        foreach ($pinnedFreshOwn as $idx) {
            if (count($first) >= $pageLimit || $ownInFirst >= $maxOwn) {
                break;
            }
            $first[] = $items[$idx];
            $used[$idx] = true;
            $ownInFirst++;
        }
        foreach ($items as $index => $post) {
            if (count($first) >= $pageLimit) {
                break;
            }
            if (isset($used[$index])) {
                continue;
            }
            $isOwn = (string) $post->user_id === (string) $viewerId;
            if ($isOwn && $ownInFirst >= $maxOwn) {
                continue;
            }
            $first[] = $post;
            $used[$index] = true;
            if ($isOwn) {
                $ownInFirst++;
            }
        }

        if (count($first) < $pageLimit) {
            foreach ($items as $index => $post) {
                if (isset($used[$index])) {
                    continue;
                }
                $first[] = $post;
                $used[$index] = true;
                if (count($first) >= $pageLimit) {
                    break;
                }
            }
        }

        $rest = [];
        foreach ($items as $index => $post) {
            if (! isset($used[$index])) {
                $rest[] = $post;
            }
        }

        return collect(array_merge($first, $rest))->values();
    }

    /**
     * Deduplicate curated/RSS digest posts and stop them from stacking back-to-back
     * or sandwiching every organic post. Keeps organic user posts first and inserts
     * at most 1 unique curated card after every `$minOrganicGap` organic posts.
     *
     * @param  Collection<int, Post>  $posts
     * @return Collection<int, Post>
     */
    public function capAndSpaceCuratedPosts(Collection $posts, int $minOrganicGap = 2): Collection
    {
        if ($posts->isEmpty()) {
            return $posts;
        }

        $organic = [];
        $curated = [];
        $seenCuratedKeys = [];

        foreach ($posts->values() as $post) {
            if (! $this->isCurated($post)) {
                $organic[] = $post;
                continue;
            }

            $dedupeKey = $this->curatedDedupeKey($post);
            if ($dedupeKey !== null) {
                if (isset($seenCuratedKeys[$dedupeKey])) {
                    continue;
                }
                $seenCuratedKeys[$dedupeKey] = true;
            }
            $curated[] = $post;
        }

        if ($curated === []) {
            return collect($organic)->values();
        }

        if ($organic === []) {
            return collect(array_slice($curated, 0, 3))->values();
        }

        $gap = max(2, $minOrganicGap);
        $maxCurated = max(1, (int) floor(count($organic) / $gap));
        $curated = array_slice($curated, 0, $maxCurated);

        $out = [];
        $curatedIdx = 0;
        $sinceCurated = 0;

        foreach ($organic as $post) {
            $out[] = $post;
            $sinceCurated++;
            if ($curatedIdx < count($curated) && $sinceCurated >= $gap) {
                $out[] = $curated[$curatedIdx];
                $curatedIdx++;
                $sinceCurated = 0;
            }
        }

        return collect($out)->values();
    }

    private function curatedDedupeKey(Post $post): ?string
    {
        $guid = strtolower(trim((string) ($post->source_guid ?? '')));
        if ($guid !== '') {
            return 'guid:'.$guid;
        }
        $url = strtolower(trim((string) ($post->source_url ?? $post->link_url ?? '')));
        if ($url !== '') {
            return 'url:'.$url;
        }
        $rawText = (string) ($post->caption ?? $post->text_content ?? '');
        $firstLine = trim(explode("\n", $rawText)[0] ?? '');
        $norm = strtolower(preg_replace('/\s+/', ' ', $firstLine) ?? '');
        if ($norm !== '') {
            return 'head:'.mb_substr($norm, 0, 120);
        }

        return null;
    }

    /**
     * Soft-reorder so video/image cards break runs of text-only posts, and assign
     * distinct card_style variants when consecutive text-only cards share a look.
     *
     * @param  Collection<int, Post>  $posts
     * @return Collection<int, Post>
     */
    public function diversifyFeedTemplates(Collection $posts): Collection
    {
        $items = $posts->values()->all();
        $n = count($items);
        if ($n < 2) {
            $this->assignDistinctTextCardStyles($items);

            return collect($items);
        }

        // Break streaks of 2+ text-only by swapping the next media card forward.
        for ($i = 0; $i < $n - 1; $i++) {
            if (! $this->isTextOnlyCard($items[$i]) || ! $this->isTextOnlyCard($items[$i + 1])) {
                continue;
            }
            $swapAt = null;
            for ($j = $i + 2; $j < min($n, $i + 6); $j++) {
                if (! $this->isTextOnlyCard($items[$j])) {
                    $swapAt = $j;
                    break;
                }
            }
            if ($swapAt === null) {
                continue;
            }
            $media = $items[$swapAt];
            array_splice($items, $swapAt, 1);
            array_splice($items, $i + 1, 0, [$media]);
        }

        $this->assignDistinctTextCardStyles($items);

        return collect(array_values($items));
    }

    /**
     * @param  list<Post>  $items
     */
    private function assignDistinctTextCardStyles(array $items): void
    {
        $styles = self::TEXT_CARD_STYLES;
        $prevStyle = null;
        foreach ($items as $index => $post) {
            if (! $this->isTextOnlyCard($post)) {
                $prevStyle = null;
                continue;
            }
            $current = strtolower(trim((string) ($post->card_style ?? '')));
            if ($current === '' || ! in_array($current, $styles, true) || $current === $prevStyle) {
                $pick = $styles[$index % count($styles)];
                if ($pick === $prevStyle) {
                    $pick = $styles[($index + 1) % count($styles)];
                }
                $post->card_style = $pick;
                // Persist only when the row had no style yet — never wipe other fields.
                // Use a column-only UPDATE: ranked feed rows carry ephemeral attributes
                // (feed_rank_key, is_following, …) that must not be written to SQLite.
                if ($current === '' && $post->exists) {
                    Post::whereKey($post->getKey())->update(['card_style' => $pick]);
                }
                $current = $pick;
            }
            $prevStyle = $current;
        }
    }

    public function isTextOnlyCard(Post $post): bool
    {
        $type = strtolower(trim((string) ($post->media_type ?? '')));
        $url = trim((string) ($post->media_url ?? ''));
        if ($url !== '' && in_array($type, ['image', 'video'], true)) {
            return false;
        }
        if (is_array($post->media_items)) {
            foreach ($post->media_items as $item) {
                if (! is_array($item)) {
                    continue;
                }
                $itemType = strtolower(trim((string) ($item['type'] ?? '')));
                $itemUrl = trim((string) ($item['url'] ?? ''));
                if ($itemUrl !== '' && in_array($itemType, ['image', 'video'], true)) {
                    return false;
                }
            }
        }
        $text = trim((string) ($post->caption ?? $post->text_content ?? ''));

        return $text !== '';
    }

    public function isVideoCard(Post $post): bool
    {
        if ($this->isTextOnlyCard($post)) {
            return false;
        }
        $type = strtolower(trim((string) ($post->media_type ?? '')));
        if ($type === 'video') {
            return true;
        }
        $url = strtolower(trim((string) ($post->media_url ?? '')));

        return (bool) preg_match('/\.(mp4|m4v|mov|webm)(\?|$)/', $url);
    }

    public function isImageCard(Post $post): bool
    {
        if ($this->isTextOnlyCard($post) || $this->isVideoCard($post)) {
            return false;
        }
        $type = strtolower(trim((string) ($post->media_type ?? '')));
        if ($type === 'image') {
            return true;
        }
        $url = strtolower(trim((string) ($post->media_url ?? '')));

        return (bool) preg_match('/\.(jpe?g|png|gif|webp|avif)(\?|$)/', $url);
    }
}
