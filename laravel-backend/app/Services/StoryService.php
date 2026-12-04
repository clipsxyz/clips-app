<?php

namespace App\Services;

use App\Models\Story;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class StoryService
{
    /**
     * Accepted follows for the viewer, read from user_follows (not Eloquent pivot helpers).
     *
     * @return list<string>
     */
    public function acceptedFollowingIds(string $viewerId): array
    {
        if ($viewerId === '') {
            return [];
        }

        return DB::table('user_follows')
            ->where('follower_id', $viewerId)
            ->where('status', 'accepted')
            ->pluck('following_id')
            ->map(fn ($id) => (string) $id)
            ->filter()
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Self + accepted following IDs (Stories 24 authors that always appear).
     *
     * @return Collection<int, string>
     */
    public function storyFeedAuthorIds(?User $viewer, ?string $userIdParam = null): Collection
    {
        $viewerId = $viewer?->id ?: $userIdParam;
        if (!$viewerId) {
            return collect();
        }

        return collect([(string) $viewerId])
            ->merge($this->acceptedFollowingIds((string) $viewerId))
            ->filter()
            ->unique()
            ->values();
    }

    /**
     * Active 24h stories from the viewer and accepted follows only.
     * Location / Discover feed filters must not add extra authors to this rail.
     */
    public function getStoriesRail(?User $viewer, ?string $userIdParam = null): Builder
    {
        $query = Story::query()
            ->active()
            ->published()
            ->where('created_at', '>=', now()->subHours(24));

        $this->applyRailScope($query, $viewer, $userIdParam);

        return $query;
    }

    public function applyRailScope(Builder $query, ?User $viewer, ?string $userIdParam): void
    {
        $authorIds = $this->storyFeedAuthorIds($viewer, $userIdParam);
        if ($authorIds->isEmpty()) {
            $query->whereRaw('0 = 1');

            return;
        }

        $query->whereIn('user_id', $authorIds->all());

        $viewerId = (string) ($viewer?->id ?: $userIdParam);
        // Own stories stay visible in every audience. Other authors on this rail are
        // accepted follows, so they can see public and followers stories, not private ones.
        $query->where(function ($q) use ($viewerId) {
            $q->where(function ($visible) {
                $visible->whereIn('audience', ['public', 'close_friends'])
                    ->orWhereNull('audience');
            });
            if ($viewerId !== '') {
                $q->orWhere('user_id', $viewerId);
            }
        });
    }

    public function viewerFollowsAuthor(string $viewerId, string $authorId): bool
    {
        if ($viewerId === '' || $authorId === '' || $viewerId === $authorId) {
            return false;
        }

        return in_array($authorId, $this->acceptedFollowingIds($viewerId), true);
    }

    /**
     * Public stories are visible to anyone who can open the author.
     * Followers stories are visible to accepted followers.
     * Private stories are visible only to the author.
     */
    public function applyVisibleAudience(Builder $query, ?string $viewerId, string $authorId): void
    {
        if ($viewerId && $viewerId === $authorId) {
            return;
        }

        $allowed = ($viewerId && $this->viewerFollowsAuthor($viewerId, $authorId))
            ? ['public', 'close_friends']
            : ['public'];

        $query->where(function ($q) use ($allowed) {
            $q->whereIn('audience', $allowed)->orWhereNull('audience');
        });
    }

    /**
     * Hook kept for story create/delete / follow-graph callers.
     * Rail/paged/index responses are not application-cached (freshness over TTL);
     * previous unused stories_rail / stories_paged / stories_index keys were removed.
     */
    public static function forgetRailCacheForUser(?string $userId): void
    {
        // No-op: intentional — avoids writing dead cache keys that nothing reads.
    }
}
