<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Jobs\ProcessRenderJob;
use App\Models\Post;
use App\Models\RenderJob;
use App\Models\User;
use App\Services\BoostAnalyticsService;
use App\Services\GazetteerRssIngestionService;
use App\Services\PublishScheduledContent;
use App\Services\GoogleMapsLocationService;
use App\Services\InteractionPushService;
use App\Services\LinkPreviewService;
use App\Services\LocationFeedRanker;
use App\Services\VideoThumbnailService;
use App\Support\DominantColor;
use App\Support\LocationHierarchy;
use App\Support\PublicMediaUrl;
use App\Support\VideoDimensions;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;

class PostController extends Controller
{
    private function buildPublicShareUrl(string $token): string
    {
        $base = rtrim((string) (config('app.frontend_url') ?: config('app.url') ?: ''), '/');

        return $base !== '' ? ($base.'/p/'.$token) : ('/p/'.$token);
    }

    /**
     * Resolve intrinsic width/height/aspect_ratio for the post's primary media.
     *
     * Two sources, in priority order:
     *
     * 1. Client-supplied `width`/`height`. This is the primary path. Posts are created
     *    against an already-uploaded remote URL, so the server frequently cannot read the
     *    bytes -- but the client has just decoded the file in the picker or composer and
     *    knows its dimensions exactly. Trusting those also avoids a second decode.
     *
     * 2. Server-side inspection of a local upload. Best effort: only when the media URL
     *    resolves to a real file under this app's storage root. Remote URLs are NOT
     *    fetched -- that would put an arbitrary SSRF and a multi-second request behind
     *    post creation.
     *
     * Returns all-null when neither source yields a usable pair, which is a valid state:
     * the client measures `naturalSize` at runtime and the card still sizes correctly.
     *
     * @return array{width: ?int, height: ?int, aspect_ratio: ?float}
     */
    private function resolveMediaDimensions(Request $request): array
    {
        $empty = ['width' => null, 'height' => null, 'aspect_ratio' => null];

        $width = $request->input('width');
        $height = $request->input('height');

        if ($width !== null && $height !== null) {
            $width = (int) $width;
            $height = (int) $height;

            if ($width > 0 && $height > 0) {
                return [
                    'width' => $width,
                    'height' => $height,
                    'aspect_ratio' => round($width / $height, 6),
                ];
            }
        }

        // Fall back to reading a local upload's container metadata.
        $url = $request->input('mediaUrl');

        if (! is_string($url) || $url === '') {
            $items = $request->input('mediaItems');
            $url = is_array($items) ? (string) ($items[0]['url'] ?? '') : '';
        }

        $localPath = $this->localPathForMediaUrl($url);

        if ($localPath === null) {
            return $empty;
        }

        $inspected = VideoDimensions::inspect($localPath);

        if ($inspected === null) {
            return $empty;
        }

        return [
            'width' => $inspected['width'],
            'height' => $inspected['height'],
            'aspect_ratio' => round($inspected['width'] / $inspected['height'], 6),
        ];
    }

    /**
     * Map a media URL to a readable local file, or null.
     *
     * Only accepts paths that land inside storage/app/public, after realpath() -- so a
     * traversal attempt like /storage/../../.env cannot escape. Returns null for anything
     * remote, which is what keeps post creation from making outbound requests.
     */
    private function localPathForMediaUrl(string $url): ?string
    {
        if ($url === '' || preg_match('#^https?://#i', $url)) {
            return null;
        }

        $relative = parse_url($url, PHP_URL_PATH) ?: $url;
        $relative = ltrim((string) $relative, '/');

        // Accept both "/storage/uploads/x.mp4" and "storage/uploads/x.mp4".
        if (! str_starts_with($relative, 'storage/')) {
            return null;
        }

        $root = realpath(storage_path('app/public'));
        $candidate = realpath(public_path($relative));

        if ($root === false || $candidate === false) {
            return null;
        }

        // Containment check on the resolved path, not the requested one.
        if (! str_starts_with($candidate, $root.DIRECTORY_SEPARATOR)) {
            return null;
        }

        return is_file($candidate) ? $candidate : null;
    }

    /**
     * Resolve place_id / location label to lat/lng plus local/regional/national tiers.
     *
     * Always geocodes when a place or label is present — even if the client already
     * sent lat/lng — so new MP4s get a country roll-up instead of a venue-only tag
     * that matches no feed.
     *
     * @return array{place_id: ?string, latitude: ?float, longitude: ?float, location_label: ?string, location_local: ?string, location_regional: ?string, location_national: ?string}
     */
    private function resolvePostGeoFields(Request $request, ?User $author = null): array
    {
        $placeId = trim((string) ($request->input('placeId') ?? $request->input('place_id') ?? ''));
        $location = trim((string) ($request->input('location') ?? ''));
        $latIn = $request->input('latitude');
        $lngIn = $request->input('longitude');

        $out = [
            'place_id' => $placeId !== '' ? $placeId : null,
            'latitude' => is_numeric($latIn) ? (float) $latIn : null,
            'longitude' => is_numeric($lngIn) ? (float) $lngIn : null,
            'location_label' => $location !== '' ? $location : null,
            'location_local' => null,
            'location_regional' => null,
            'location_national' => null,
        ];

        $maps = new GoogleMapsLocationService;
        $resolved = $maps->resolve($out['place_id'], $out['location_label']);
        if (is_array($resolved)) {
            $out['place_id'] = $out['place_id'] ?: ($resolved['place_id'] ?? null);
            $out['latitude'] = $out['latitude'] ?? ($resolved['latitude'] ?? null);
            $out['longitude'] = $out['longitude'] ?? ($resolved['longitude'] ?? null);
            $out['location_label'] = $out['location_label']
                ?: (isset($resolved['formatted_address']) ? (string) $resolved['formatted_address'] : null)
                ?: (isset($resolved['display_name']) ? (string) $resolved['display_name'] : null)
                ?: (isset($resolved['label']) ? (string) $resolved['label'] : null);
            $out['location_local'] = isset($resolved['local']) ? (string) $resolved['local'] : null;
            $out['location_regional'] = isset($resolved['regional']) ? (string) $resolved['regional'] : null;
            $out['location_national'] = isset($resolved['national']) ? (string) $resolved['national'] : null;
        }

        if ($out['location_label']) {
            $parsed = LocationHierarchy::parseLabel($out['location_label']);
            $out['location_local'] = $out['location_local'] ?: ($parsed['local'] ?: null);
            $out['location_regional'] = $out['location_regional'] ?: ($parsed['regional'] ?: null);
            $out['location_national'] = $out['location_national'] ?: ($parsed['national'] ?: null);
        }

        $hasPlace = $out['location_label'] || $out['place_id'];
        if (! $hasPlace && $author) {
            $out['location_local'] = $author->location_local ? (string) $author->location_local : null;
            $out['location_regional'] = $author->location_regional ? (string) $author->location_regional : null;
            $out['location_national'] = $author->location_national ? (string) $author->location_national : null;
        }

        $composed = LocationHierarchy::composeLabel(
            $out['location_label'],
            $out['location_local'],
            $out['location_regional'],
            $out['location_national']
        );
        if ($composed !== '') {
            $out['location_label'] = $composed;
        }

        return $out;
    }

    /**
     * For curated RSS posts, prefer the richer headline+summary caption so the feed
     * does not show headline-only copy when text_content already has the excerpt.
     *
     * @param  array<string,mixed>  $postData
     * @return array<string,mixed>
     */
    private static function withRichRssCaption(array $postData, Post $post): array
    {
        $isRss = ($post->source_type === 'rss') || (bool) ($post->is_curated ?? false);
        if (! $isRss) {
            return $postData;
        }

        $caption = trim((string) ($postData['caption'] ?? $post->caption ?? ''));
        $text = trim((string) ($postData['text_content'] ?? $post->text_content ?? ''));
        $title = trim((string) ($post->source_title ?? ''));
        $previewDesc = '';
        $preview = $post->link_preview;
        if (is_array($preview)) {
            $previewDesc = trim((string) ($preview['description'] ?? ''));
        }

        $rich = mb_strlen($text) >= mb_strlen($caption) ? $text : $caption;
        if ($rich === '' && $title !== '') {
            $rich = $title;
        }

        $needsBody = $rich !== '' && ! str_contains($rich, "\n");
        if ($needsBody && $previewDesc !== '') {
            $clean = app(\App\Services\GazetteerRssIngestionService::class)
                ->cleanTextExcerpt($previewDesc, 700);
            if ($clean !== '' && stripos($rich, $clean) === false) {
                $headline = $title !== '' ? $title : $rich;
                $rich = $headline."\n\n".$clean;
            }
        }

        if ($rich === '') {
            return $postData;
        }

        $postData['caption'] = $rich;
        $postData['text_content'] = $rich;
        $postData['text'] = $rich;
        $postData['captionText'] = $rich;

        return $postData;
    }

    /**
     * Attach the author's location tiers to a serialized post.
     *
     * Location feeds now match the post's own tag (location_label / venue / landmark /
     * gazetteer_region_id), not these author home-city tiers. The tiers are still
     * emitted for profile chrome, suggested-places ranking, and transformLaravelPost.
     *
     * Only emits when the relation is actually loaded and the columns were selected,
     * so endpoints that skip the eager load are unaffected (they simply omit them).
     */
    private static function withAuthorLocation(array $postData, Post $post): array
    {
        if (! $post->relationLoaded('user') || ! $post->user) {
            return $postData;
        }

        $author = $post->user;
        // Never treat a check-in / recovered place tag as the author's passport — that
        // pushed California media into Dublin when post tags were IE and userLocal was
        // filled from location_local. Curated RSS may still inherit the story place.
        $usePostPlace = (bool) ($post->is_curated ?? false);
        $local = $author->location_local ?: ($usePostPlace ? $post->location_local : null);
        $regional = $author->location_regional ?: ($usePostPlace ? $post->location_regional : null);
        $national = $author->location_national ?: ($usePostPlace ? $post->location_national : null);

        if (is_array($postData['user'] ?? null)) {
            // camelCase: what transformLaravelPost reads from the nested author.
            $postData['user']['local'] = $local;
            $postData['user']['regional'] = $regional;
            $postData['user']['national'] = $national;
            // snake_case duplicates so any consumer reading raw column names still works.
            $postData['user']['location_local'] = $local;
            $postData['user']['location_regional'] = $regional;
            $postData['user']['location_national'] = $national;
        }

        $postData['user_local'] = $local;
        $postData['user_regional'] = $regional;
        $postData['user_national'] = $national;
        $postData['userLocal'] = $local;
        $postData['userRegional'] = $regional;
        $postData['userNational'] = $national;
        $accountType = $author->account_type ?? null;
        if ($accountType === 'business' || $accountType === 'personal' || $accountType === 'general') {
            if (is_array($postData['user'] ?? null)) {
                $postData['user']['account_type'] = $accountType;
                $postData['user']['accountType'] = $accountType;
            }
            $postData['user_account_type'] = $accountType;
            $postData['userAccountType'] = $accountType;
        }

        return $postData;
    }

    public static function toApiArray(Post $post, ?User $viewer): array
    {
        $reclipAttribution = $post->getAttribute('reclip_attribution_handles');
        if ($post->offsetExists('reclip_attribution_handles')) {
            $post->offsetUnset('reclip_attribution_handles');
        }

        $postData = $post->toArray();
        $attrs = $post->getAttributes();
        $postData['status'] = $post->status ?: 'published';
        $postData['scheduled_at'] = optional($post->scheduled_at)->toISOString();
        $postData['scheduledAt'] = $postData['scheduled_at'];
        $postData['public_share_token'] = $post->public_share_token;
        $postData['venue'] = $post->venue;
        $postData['landmark'] = $post->landmark;
        $postData['place_id'] = $post->place_id;
        $postData['latitude'] = $post->latitude;
        $postData['longitude'] = $post->longitude;
        $postData['placeId'] = $post->place_id;
        $postData['location_local'] = $post->location_local;
        $postData['location_regional'] = $post->location_regional;
        $postData['location_national'] = $post->location_national;
        $postData['source_guid'] = $post->source_guid;
        $postData['source_url'] = $post->source_url;
        $postData['source_type'] = $post->source_type ?: 'user';
        $postData['source_title'] = $post->source_title;
        $postData['source_publisher'] = $post->source_publisher;
        $postData['source_published_at'] = optional($post->source_published_at)->toISOString();
        $postData['source_metadata'] = $post->source_metadata;
        $postData['is_curated'] = (bool) ($post->is_curated ?? false);
        $postData['link_url'] = $post->link_url ?: null;
        // Curated RSS media posts historically stored source_url only — expose it as
        // link_url so Learn more works the same as text-only sticker posts.
        if (! $postData['link_url'] && ($post->source_type === 'rss' || $postData['is_curated'])) {
            $fallbackLink = trim((string) ($post->source_url ?? ''));
            if ($fallbackLink !== '') {
                $postData['link_url'] = $fallbackLink;
            }
        }
        $postData['linkUrl'] = $postData['link_url'];
        $postData = self::withRichRssCaption($postData, $post);
        $postData['locationLocal'] = $post->location_local;
        $postData['locationRegional'] = $post->location_regional;
        $postData['locationNational'] = $post->location_national;
        // Intrinsic media dimensions. camelCase duplicates because the RN Post type reads
        // `width`/`height`/`aspectRatio`; the snake_case originals come through $post->toArray()
        // and are kept for any existing consumer. The client trusts width/height and only
        // falls back to aspectRatio when the integers are absent.
        $postData['aspectRatio'] = $post->aspect_ratio !== null
            ? (float) $post->aspect_ratio
            : null;
        $postData['taggedUsers'] = $post->relationLoaded('taggedUsers')
            ? $post->taggedUsers->pluck('handle')->toArray()
            : [];
        $postData = self::withAuthorLocation($postData, $post);
        if ($viewer) {
            $postData['user_liked'] = array_key_exists('user_liked', $attrs)
                ? (bool) $attrs['user_liked']
                : ($post->relationLoaded('likes')
                ? $post->likes->isNotEmpty()
                : $post->isLikedBy($viewer));
            $postData['is_bookmarked'] = array_key_exists('is_bookmarked', $attrs)
                ? (bool) $attrs['is_bookmarked']
                : ($post->relationLoaded('bookmarks')
                ? $post->bookmarks->isNotEmpty()
                : $post->isBookmarkedBy($viewer));
            $postData['is_following'] = array_key_exists('is_following', $attrs)
                ? (bool) $attrs['is_following']
                : ($post->relationLoaded('user') && $post->user && $post->user->relationLoaded('followers')
                ? $post->user->followers->isNotEmpty()
                : $post->isFollowingAuthor($viewer));
            if (array_key_exists('has_pending_follow', $attrs)) {
                $postData['has_pending_follow'] = (bool) $attrs['has_pending_follow'];
            }
            $postData['author_follows_you'] = array_key_exists('author_follows_you', $attrs)
                ? (bool) $attrs['author_follows_you']
                : $post->authorFollowsViewer($viewer);
            $postData['user_reclipped'] = array_key_exists('user_reclipped', $attrs)
                ? (bool) $attrs['user_reclipped']
                : ($post->relationLoaded('reclips')
                ? $post->reclips->isNotEmpty()
                : $post->isReclippedBy($viewer));
        } else {
            $postData['user_liked'] = false;
            $postData['is_bookmarked'] = false;
            $postData['is_following'] = false;
            $postData['author_follows_you'] = false;
            $postData['user_reclipped'] = false;
        }

        $poster = $post->resolvedThumbnailUrl();
        $postData['thumbnail_url'] = $poster;
        $postData['video_poster_url'] = $poster;
        $postData['poster_url'] = $poster;

        // Promote stills stored only on thumbnail / link_preview so image cards render
        // in the RN feed (legacy curated rows often left media_url empty).
        // Skip when the author attached an explicit link_url sticker — those stay
        // text-only with a Learn more chip; the OG image must not become the card media.
        $mediaUrl = trim((string) ($postData['media_url'] ?? ''));
        $mediaType = strtolower(trim((string) ($postData['media_type'] ?? '')));
        $explicitLinkUrl = trim((string) ($post->link_url ?? ''));
        $linkImage = '';
        if ($explicitLinkUrl === '' && is_array($post->link_preview ?? null)) {
            $linkImage = trim((string) ($post->link_preview['image_url'] ?? ''));
        }
        $still = trim((string) ($poster ?: $linkImage));
        if ($mediaUrl === '' && $still !== '') {
            $postData['media_url'] = $still;
            $postData['media_type'] = 'image';
            $postData['image_url'] = $still;
            if (empty($postData['media_items']) || ! is_array($postData['media_items'])) {
                $postData['media_items'] = [[
                    'url' => $still,
                    'type' => 'image',
                    'thumbnail_url' => $still,
                    'thumbnailUrl' => $still,
                ]];
            }
        } elseif ($mediaUrl !== '' && $mediaType === '' && ! preg_match('/\.(mp4|m4v|mov|webm)(\?|$)/i', $mediaUrl)) {
            $postData['media_type'] = 'image';
            $postData['image_url'] = $still !== '' ? $still : $mediaUrl;
        } elseif ($still !== '') {
            $postData['image_url'] = $still;
        }

        // Sampled dominant colour, used by the client to tint the feed's ambient canvas
        // behind the floating cards. Validated on read because the column is a plain
        // string: a malformed legacy value must degrade to null (the client falls back)
        // rather than ship a colour it cannot interpolate.
        $dominantColor = is_string($post->dominant_color) ? trim($post->dominant_color) : '';
        $postData['dominant_color'] = DominantColor::isValid($dominantColor) ? $dominantColor : null;

        $postData = Post::applyEngagementCounts($postData, $attrs);

        $author = $post->relationLoaded('user') ? $post->user : null;
        $authorAttrs = $author ? $author->getAttributes() : [];
        if ($author && array_key_exists('is_private', $authorAttrs)) {
            $postData['author_is_private'] = (bool) $author->is_private;
        }
        if (array_key_exists('allow_comments', $authorAttrs) || array_key_exists('comment_audience', $authorAttrs)) {
            $allow = array_key_exists('allow_comments', $authorAttrs) ? (bool) $authorAttrs['allow_comments'] : true;
            $audience = (string) ($authorAttrs['comment_audience'] ?? 'everyone');
            if (! in_array($audience, ['everyone', 'followers', 'nobody'], true)) {
                $audience = 'everyone';
            }
            if (! $allow) {
                $audience = 'nobody';
            }
            $postData['allow_comments'] = $allow && $audience !== 'nobody';
            $postData['comment_audience'] = $audience;
        }

        if ($post->is_reclipped && $post->original_post_id) {
            $original = $post->relationLoaded('originalPost') ? $post->originalPost : null;
            if ($original && ! $original->relationLoaded('user')) {
                $original->load('user:id,handle,avatar_url,is_private');
            }
            $originalUser = $original?->user;
            if ($originalUser && is_string($originalUser->avatar_url) && $originalUser->avatar_url !== '') {
                $postData['original_user_avatar_url'] = $originalUser->avatar_url;
            }
            if ($originalUser && array_key_exists('is_private', $originalUser->getAttributes())) {
                $postData['original_author_is_private'] = (bool) $originalUser->is_private;
            }
            if (array_key_exists('original_author_has_pending_follow', $attrs)) {
                $postData['original_author_has_pending_follow'] = (bool) $attrs['original_author_has_pending_follow'];
            }
            if (is_array($reclipAttribution) && count($reclipAttribution) >= 2) {
                $postData['reclip_attribution_handles'] = array_values($reclipAttribution);
            }
            if (array_key_exists('original_author_is_following', $attrs)) {
                $postData['original_author_is_following'] = (bool) $attrs['original_author_is_following'];
            } elseif ($viewer && $original?->user_id) {
                $postData['original_author_is_following'] = DB::table('user_follows')
                    ->where('follower_id', $viewer->id)
                    ->where('following_id', $original->user_id)
                    ->where('status', 'accepted')
                    ->exists();
            } else {
                $postData['original_author_is_following'] = false;
            }
        }

        return PublicMediaUrl::rewritePayloadMedia($postData);
    }

    /**
     * Get posts with pagination and filtering
     */
    public function index(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'cursor' => 'nullable|string',
            'limit' => 'integer|min:1|max:50',
            'filter' => 'nullable|string|max:200',
            'parent' => 'nullable|string|max:200',
            'userId' => 'nullable|string',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        try {
            $t0 = microtime(true);
            $cursor = (string) $request->get('cursor', '');
            $limit = (int) $request->get('limit', 10);
            // Clients sometimes send filter=null / empty; never pass null into ranking.
            $rawFilter = $request->get('filter', 'Dublin');
            $filter = is_string($rawFilter) && trim($rawFilter) !== '' ? trim($rawFilter) : 'Dublin';
            $parentFilter = trim((string) $request->get('parent', ''));
            $userId = $request->get('userId');
            if ($userId === null && Auth::check()) {
                $userId = Auth::id();
            }
            if ($userId === null && $request->bearerToken()) {
                try {
                    $token = PersonalAccessToken::findToken($request->bearerToken());
                    if ($token && $token->tokenable) {
                        $userId = $token->tokenable->id;
                    }
                } catch (\Throwable $e) {
                    // ignore
                }
            }

            try {
                app(PublishScheduledContent::class)->publishDue();
            } catch (\Throwable $e) {
                \Log::warning('posts index publish scheduled failed', ['error' => $e->getMessage()]);
            }
            $tSched = microtime(true);

            // Do not cache feed pages: likes/views/comments/shares change constantly,
            // and Home refetches this endpoint. A 5-minute cache served stale zeros.
            $kind = $this->classifyFeedCursor($cursor);
            // A pull-to-refresh sends cursor 0, which is a fresh score. Older
            // created_at cursors are not a second chronological feed.
            if ($kind['kind'] === 'legacy') {
                $kind['kind'] = 'fresh';
            }
            if ($kind['kind'] === 'fresh') {
                // Never block the HTTP response on RSS / Gemini — seed after the feed returns.
                $this->maybeSeedCuratedLocationFeed((string) $filter);
            }

            $isPlaceTagFeed = $this->isVenueOrLandmarkFilter($filter);
            $cacheKey = null;
            if ($kind['kind'] === 'fresh' && $isPlaceTagFeed) {
                $cacheKey = 'feed:place:'.md5(strtolower($filter).'|'.strtolower($parentFilter).'|'.$limit.'|'.($userId ?: 'guest'));
                $cached = Cache::get($cacheKey);
                if (is_array($cached)) {
                    $tNow = microtime(true);

                    return response()->json($cached)->header(
                        'Server-Timing',
                        sprintf(
                            'sched;dur=%.1f, query;dur=0.0, ser;dur=0.0, total;dur=%.1f',
                            ($tSched - $t0) * 1000,
                            ($tNow - $t0) * 1000
                        )
                    );
                }
            }

            $timings = ['queryMs' => 0.0, 'serMs' => 0.0];
            $response = $this->buildBalancedFeedResponse($kind, $limit, $filter, $userId, $timings);

            // Empty first-time venue/landmark → one fast parent-city SQLite fallback (no geocode).
            if (
                $kind['kind'] === 'fresh'
                && $isPlaceTagFeed
                && $parentFilter !== ''
                && empty($response['items'])
            ) {
                $fallback = $this->buildBalancedFeedResponse($kind, $limit, $parentFilter, $userId, $timings);
                if (! empty($fallback['items'])) {
                    $fallback['fallback_filter'] = $parentFilter;
                    $response = $fallback;
                }
            }

            if ($cacheKey !== null) {
                Cache::put($cacheKey, $response, now()->addSeconds(45));
            }

            $tEnd = microtime(true);

            return response()->json($response)->header(
                'Server-Timing',
                sprintf(
                    'sched;dur=%.1f, query;dur=%.1f, ser;dur=%.1f, total;dur=%.1f',
                    ($tSched - $t0) * 1000,
                    $timings['queryMs'],
                    $timings['serMs'],
                    ($tEnd - $t0) * 1000
                )
            );
        } catch (\Throwable $e) {
            \Log::warning('posts index failed: '.$e->getMessage(), ['trace' => $e->getTraceAsString()]);

            return response()->json([
                'items' => [],
                'nextCursor' => null,
                'hasMore' => false,
            ]);
        }
    }

    /**
     * Lightweight post counts for Gazetteer One launcher rows.
     *
     * Accepts up to 8 scopes as JSON body or query:
     *   { "scopes": [ { "id": "city", "filter": "Dublin" }, { "id": "following", "filter": "Following" } ] }
     *
     * Returns count + new_count (48h) without hydrating posts or engagement.
     */
    public function feedCounts(Request $request): JsonResponse
    {
        $payload = $request->isMethod('post')
            ? (array) $request->input('scopes', [])
            : (array) $request->query('scopes', []);

        if ($payload === [] && $request->filled('filters')) {
            $filters = (array) $request->input('filters', []);
            $ids = (array) $request->input('ids', []);
            foreach (array_values($filters) as $i => $filter) {
                $payload[] = [
                    'id' => (string) ($ids[$i] ?? "scope_{$i}"),
                    'filter' => $filter,
                ];
            }
        }

        $scopes = [];
        foreach ($payload as $row) {
            if (! is_array($row) || count($scopes) >= 8) {
                continue;
            }
            $id = isset($row['id']) ? trim((string) $row['id']) : '';
            $filter = isset($row['filter']) ? trim((string) $row['filter']) : '';
            if ($id === '' || $filter === '') {
                continue;
            }
            $scopes[] = ['id' => substr($id, 0, 64), 'filter' => substr($filter, 0, 200)];
        }

        $userId = null;
        if (Auth::check()) {
            $userId = (string) Auth::id();
        } elseif ($request->bearerToken()) {
            try {
                $token = PersonalAccessToken::findToken($request->bearerToken());
                if ($token && $token->tokenable) {
                    $userId = (string) $token->tokenable->id;
                }
            } catch (\Throwable $e) {
                // ignore
            }
        }

        $scopeKey = md5(json_encode($scopes) ?: '');
        // v2: region needles no longer inherit parent-country aliases (NY ≠ USA).
        $cacheKey = 'feed_counts:v2:'.($userId ?: 'guest').':'.$scopeKey;
        $cached = Cache::get($cacheKey);
        if (is_array($cached) && isset($cached['counts']) && is_array($cached['counts'])) {
            return response()->json($cached);
        }

        $recentSince = now()->subDays(14);
        $newSince = now()->subHours(48);
        $counts = [];

        foreach ($scopes as $scope) {
            $filter = $scope['filter'];
            $isFollowing = strcasecmp($filter, 'Following') === 0;

            if ($isFollowing && ! $userId) {
                $counts[$scope['id']] = [
                    'count' => 0,
                    'new_count' => 0,
                    'filter' => $filter,
                ];

                continue;
            }

            $base = Post::query()->published();
            if ($isFollowing) {
                $base->following($userId);
            } else {
                $base->notReclipped()->byLocation($filter);
            }

            $count = (clone $base)->where('created_at', '>=', $recentSince)->count();
            $newCount = $count > 0
                ? (clone $base)->where('created_at', '>=', $newSince)->count()
                : 0;

            $counts[$scope['id']] = [
                'count' => (int) $count,
                'new_count' => (int) $newCount,
                'filter' => $filter,
            ];
        }

        $payload = [
            'counts' => $counts,
            'window_days' => 14,
            'new_hours' => 48,
        ];
        Cache::put($cacheKey, $payload, now()->addSeconds(30));

        return response()->json($payload);
    }

    /**
     * Build feed items and nextCursor (used by index with Laravel Cache).
     */
    private function buildFeedResponse(array $cursorState, int $limit, string $filter, ?string $userId): array
    {
        $query = $this->scopedFeedQuery($filter, $userId);

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('created_at', '<', $cursorState['created_at'])
                    ->orWhere(function ($q2) use ($cursorState) {
                        $q2->where('created_at', '=', $cursorState['created_at'])
                            ->where('id', '<', $cursorState['id']);
                    });
            });
        } elseif ($cursorState['page'] > 0) {
            // Backward compatibility for old numeric page cursors.
            $query->offset($cursorState['page'] * $limit);
        }

        $posts = $query->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc')
            ->limit($limit)
            ->get()
            ->unique('id')
            ->values();

        $userModel = ! empty($userId) ? User::find($userId) : null;
        $transformedPosts = $posts->map(fn (Post $post) => self::toApiArray($post, $userModel));

        $lastPost = $posts->last();
        $nextCursor = null;
        if ($posts->count() === $limit && $lastPost) {
            $nextCursor = $this->encodeFeedCursor($lastPost->created_at, (string) $lastPost->id);
        }

        return [
            'items' => $transformedPosts,
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null,
        ];
    }

    private function decodeFeedCursor(?string $cursor): array
    {
        $cursorValue = trim((string) ($cursor ?? ''));
        if ($cursorValue === '' || $cursorValue === '0') {
            return ['created_at' => null, 'id' => null, 'page' => 0];
        }

        if (ctype_digit($cursorValue)) {
            return ['created_at' => null, 'id' => null, 'page' => (int) $cursorValue];
        }

        $encoded = strtr($cursorValue, '-_', '+/');
        $padding = strlen($encoded) % 4;
        if ($padding > 0) {
            $encoded .= str_repeat('=', 4 - $padding);
        }
        $decoded = base64_decode($encoded, true);
        if ($decoded === false || ! str_contains($decoded, '|')) {
            return ['created_at' => null, 'id' => null, 'page' => 0];
        }

        [$createdAtRaw, $id] = explode('|', $decoded, 2);
        if (! $id || ! Str::isUuid($id)) {
            return ['created_at' => null, 'id' => null, 'page' => 0];
        }

        try {
            $createdAt = Carbon::parse($createdAtRaw)->toDateTimeString();
        } catch (\Throwable $e) {
            return ['created_at' => null, 'id' => null, 'page' => 0];
        }

        return ['created_at' => $createdAt, 'id' => $id, 'page' => 0];
    }

    private function encodeFeedCursor($createdAt, string $id): string
    {
        $createdAtString = $createdAt instanceof \DateTimeInterface
            ? $createdAt->format('Y-m-d H:i:s')
            : Carbon::parse((string) $createdAt)->format('Y-m-d H:i:s');

        return rtrim(strtr(base64_encode($createdAtString.'|'.$id), '+/', '-_'), '=');
    }

    /**
     * Following keeps the newest copy of a reclipped post and drops the rest,
     * so the same post cannot show twice in the ranked window or the older tail.
     */
    private function whereNewestFollowingCopy($query, string $userId): void
    {
        $query->whereRaw(
            'posts.id = (
                select p2.id from posts as p2
                where p2.status = ?
                  and exists (
                    select 1 from user_follows as uf
                    where uf.following_id = p2.user_id
                      and uf.follower_id = ?
                      and uf.status = ?
                  )
                  and (
                    case
                      when p2.is_reclipped = 1 and p2.original_post_id is not null then p2.original_post_id
                      else p2.id
                    end
                  ) = (
                    case
                      when posts.is_reclipped = 1 and posts.original_post_id is not null then posts.original_post_id
                      else posts.id
                    end
                  )
                order by p2.created_at desc, p2.id desc
                limit 1
            )',
            ['published', $userId, 'accepted']
        );
    }

    /**
     * Every followed reclip of the originals already on this page, newest first.
     *
     * @param  \Illuminate\Support\Collection<int, Post>  $posts
     */
    private function followedReclipCopies($posts, string $userId)
    {
        $originalIds = collect($posts)
            ->filter(fn (Post $post) => $post->is_reclipped && $post->original_post_id)
            ->pluck('original_post_id')
            ->unique()
            ->values();
        if ($originalIds->isEmpty()) {
            return collect();
        }

        return Post::query()
            ->published()
            ->following($userId)
            ->where('is_reclipped', true)
            ->whereIn('original_post_id', $originalIds->all())
            ->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc')
            ->get(['id', 'original_post_id', 'user_handle', 'reclipped_by']);
    }

    /**
     * @param  \Illuminate\Support\Collection<int, Post>  $copies
     * @param  array<string, mixed>  $seen
     * @return array<string, true>
     */
    private function underlyingIdsWithASeenCopy($copies, array $seen): array
    {
        $seenUnderlying = [];
        foreach ($copies as $copy) {
            $originalId = (string) $copy->original_post_id;
            if (isset($seen[$copy->id]) || isset($seen[$originalId])) {
                $seenUnderlying[$originalId] = true;
            }
        }

        return $seenUnderlying;
    }

    /**
     * @param  \Illuminate\Support\Collection<int, Post>  $posts
     */
    private function attachFollowingReclipAttribution($posts, string $userId): void
    {
        $copies = $this->followedReclipCopies($posts, $userId);
        if ($copies->isEmpty()) {
            return;
        }

        $byOriginal = $copies->groupBy(fn (Post $copy) => (string) $copy->original_post_id);
        foreach ($posts as $post) {
            if (! $post->is_reclipped || ! $post->original_post_id) {
                continue;
            }
            $group = $byOriginal->get((string) $post->original_post_id);
            if ($group === null || $group->count() < 2) {
                continue;
            }
            $handles = [];
            $seenHandles = [];
            foreach ($group as $copy) {
                $name = ltrim(trim((string) ($copy->reclipped_by ?: $copy->user_handle)), '@');
                $key = mb_strtolower($name);
                if ($name === '' || isset($seenHandles[$key])) {
                    continue;
                }
                $seenHandles[$key] = true;
                $handles[] = $name;
            }
            if (count($handles) >= 2) {
                $post->setAttribute('reclip_attribution_handles', $handles);
            }
        }
    }

    private function isVenueOrLandmarkFilter(string $filter): bool
    {
        $lower = strtolower(trim($filter));

        return str_starts_with($lower, 'venue:') || str_starts_with($lower, 'landmark:');
    }

    /**
     * If a location feed has no curated posts yet, pull a few local RSS stories
     * on demand (when ENABLE_GAZETTEER_RSS_INGESTION=true).
     *
     * Runs after the HTTP response so venue/neighborhood switches never wait on
     * Google News / Gemini. Caps outbound timeouts to 3s for this path.
     */
    private function maybeSeedCuratedLocationFeed(string $filter): void
    {
        $filter = trim($filter);
        if ($filter === '' || strcasecmp($filter, 'Following') === 0) {
            return;
        }
        if (! filter_var(config('gazetteer_news.enabled', false), FILTER_VALIDATE_BOOLEAN)) {
            return;
        }

        // Venue / landmark feeds already query SQLite tags; seed the parent place name only.
        $seedPlace = $filter;
        $lower = strtolower($filter);
        if (str_starts_with($lower, 'venue:') || str_starts_with($lower, 'landmark:')) {
            $seedPlace = trim(substr($filter, strpos($filter, ':') + 1));
        }
        if ($seedPlace === '') {
            return;
        }

        $lockKey = 'gazetteer_rss_seed:'.strtolower($seedPlace);
        if (! Cache::add($lockKey, 1, now()->addMinutes(20))) {
            return;
        }

        dispatch(function () use ($seedPlace) {
            try {
                $curatedCount = Post::query()
                    ->published()
                    ->notReclipped()
                    ->byLocation($seedPlace)
                    ->where('is_curated', true)
                    ->count();
                if ($curatedCount > 0) {
                    return;
                }

                // Cap synchronous enrichment so background work cannot hang workers.
                config([
                    'gazetteer_news.http.timeout_seconds' => min(
                        3,
                        (int) config('gazetteer_news.http.timeout_seconds', 12)
                    ),
                    'gazetteer_news.llm.timeout_seconds' => min(
                        3,
                        (int) config('gazetteer_news.llm.timeout_seconds', 20)
                    ),
                ]);

                \Log::info('gazetteer rss on-demand seed (afterResponse)', ['filter' => $seedPlace]);
                app(GazetteerRssIngestionService::class)->ingest([
                    'limit' => 3,
                    'places' => [$seedPlace],
                ]);
            } catch (\Throwable $e) {
                \Log::warning('gazetteer rss on-demand seed failed', [
                    'filter' => $seedPlace,
                    'error' => $e->getMessage(),
                ]);
            }
        })->afterResponse();
    }

    /**
     * Same location / Following filters the chronological feed already used.
     */
    private function scopedFeedQuery(string $filter, ?string $userId)
    {
        $hasViewer = ! empty($userId);
        // Following feed: include both original and reclipped posts from people you follow.
        // Location feeds: only original posts from that location.
        $query = Post::query()
            ->published()
            ->with(['user:id,handle,display_name,avatar_url,location_local,location_regional,location_national,account_type,allow_comments,comment_audience,is_private', 'taggedUsers:id,handle,display_name,avatar_url', 'originalPost.user:id,handle,avatar_url,is_private'])
            ->withCount(Post::engagementWithCounts());

        $isFollowingFeed = strcasecmp($filter, 'Following') === 0;
        if ($isFollowingFeed && $userId) {
            $query->following($userId);
            // One card per underlying post. Location feeds never include reclips.
            $this->whereNewestFollowingCopy($query, $userId);
        } elseif (! $isFollowingFeed) {
            $query->notReclipped()->byLocation($filter);
        } else {
            $query->notReclipped();
        }

        if ($hasViewer) {
            $query->withExists([
                'likes as user_liked' => function ($q) use ($userId) {
                    $q->where('users.id', $userId);
                },
                'bookmarks as is_bookmarked' => function ($q) use ($userId) {
                    $q->where('users.id', $userId);
                },
                'reclips as user_reclipped' => function ($q) use ($userId) {
                    $q->where('users.id', $userId);
                },
            ])
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.following_id = posts.user_id and uf.follower_id = ? and uf.status = 'accepted') as is_following",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.following_id = posts.user_id and uf.follower_id = ? and uf.status = 'pending') as has_pending_follow",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.follower_id = posts.user_id and uf.following_id = ? and uf.status = 'accepted') as author_follows_you",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf inner join posts op on op.id = posts.original_post_id where uf.following_id = op.user_id and uf.follower_id = ? and uf.status = 'accepted') as original_author_is_following",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf inner join posts op on op.id = posts.original_post_id where uf.following_id = op.user_id and uf.follower_id = ? and uf.status = 'pending') as original_author_has_pending_follow",
                    [$userId]
                );
        }

        return $query;
    }

    /**
     * @return array{kind: string, rank: ?int, id: ?string, created_at: ?string, scored_at: ?int}
     */
    private function classifyFeedCursor(string $cursor): array
    {
        $cursor = trim($cursor);
        $empty = ['kind' => 'fresh', 'rank' => null, 'id' => null, 'created_at' => null, 'scored_at' => null];
        if ($cursor === '' || $cursor === '0') {
            return $empty;
        }
        if (str_starts_with($cursor, 'rank|')) {
            $parts = explode('|', $cursor, 4);
            $scoredAt = isset($parts[1]) && ctype_digit($parts[1]) ? (int) $parts[1] : null;
            $rank = isset($parts[2]) && is_numeric($parts[2]) ? (int) $parts[2] : null;
            $id = $parts[3] ?? '';
            if ($scoredAt === null || $rank === null || ! Str::isUuid($id)) {
                return $empty;
            }

            return [
                'kind' => 'rank',
                'rank' => $rank,
                'id' => $id,
                'created_at' => null,
                'scored_at' => $scoredAt,
            ];
        }
        if (str_starts_with($cursor, 'tail|')) {
            $parts = explode('|', $cursor, 3);
            $createdAt = $parts[1] ?? '';
            $id = $parts[2] ?? '';
            try {
                $createdAt = $createdAt !== '' ? Carbon::parse($createdAt)->toDateTimeString() : null;
            } catch (\Throwable $e) {
                $createdAt = null;
            }

            return [
                'kind' => 'tail',
                'rank' => null,
                'id' => Str::isUuid($id) ? $id : null,
                'created_at' => $createdAt,
                'scored_at' => null,
            ];
        }

        return ['kind' => 'legacy', 'rank' => null, 'id' => null, 'created_at' => null, 'scored_at' => null];
    }

    /**
     * Rank the last five days of the already-scoped feed, then continue older
     * posts in chronological order so a quiet day does not wipe the location.
     *
     * @param  array{kind: string, rank: ?int, id: ?string, created_at: ?string, scored_at: ?int}  $cursor
     */
    private function buildBalancedFeedResponse(array $cursor, int $limit, string $filter, ?string $userId, ?array &$timings = null): array
    {
        $tQueryStart = microtime(true);
        $ranker = app(LocationFeedRanker::class);
        $userModel = ! empty($userId) ? User::find($userId) : null;
        $scoredAt = $cursor['kind'] === 'rank' && $cursor['scored_at']
            ? (int) $cursor['scored_at']
            : now()->getTimestamp();
        $windowStart = Carbon::createFromTimestamp($scoredAt)->subDays(LocationFeedRanker::WINDOW_DAYS);
        $rankedPosts = collect();

        if ($cursor['kind'] !== 'tail') {
            $candidates = $this->scopedFeedQuery($filter, $userId)
                ->withCount(['bookmarks as saves_rel_count'])
                ->where('created_at', '>=', $windowStart)
                ->orderBy('created_at', 'desc')
                ->orderBy('id', 'desc')
                ->limit(800)
                ->get()
                ->unique('id')
                ->values();

            $reclipCopies = (strcasecmp($filter, 'Following') === 0 && $userId)
                ? $this->followedReclipCopies($candidates, $userId)
                : collect();
            $seenProbeIds = $candidates->pluck('id')->all();
            if ($reclipCopies->isNotEmpty()) {
                $seenProbeIds = array_merge(
                    $seenProbeIds,
                    $reclipCopies->pluck('id')->all(),
                    $reclipCopies->pluck('original_post_id')->all()
                );
            }

            $seen = [];
            if ($userId && $seenProbeIds !== []) {
                $seen = DB::table('post_views')
                    ->where('user_id', $userId)
                    ->whereIn('post_id', array_values(array_unique($seenProbeIds)))
                    ->pluck('post_id')
                    ->flip()
                    ->all();
            }
            $reclipGroupSeen = $this->underlyingIdsWithASeenCopy($reclipCopies, $seen);
            $organicPostCount = $candidates->filter(fn (Post $post) => ! $ranker->isCurated($post))->count();

            $rankedPosts = $candidates
                ->each(function (Post $post) use ($ranker, $seen, $reclipGroupSeen, $scoredAt, $organicPostCount, $userId) {
                    $followed = (int) ($post->getAttribute('is_following') ?? 0) === 1;
                    $underlying = ($post->is_reclipped && $post->original_post_id)
                        ? (string) $post->original_post_id
                        : (string) $post->id;
                    // Authors open their own cards (create → profile → feed). Applying the
                    // seen penalty to those rows buried brand-new posts off the first page
                    // for the creator while other accounts still saw them (unseen boost).
                    $isOwn = $userId && (string) $post->user_id === (string) $userId;
                    $postSeen = ! $isOwn && (isset($seen[$post->id]) || isset($reclipGroupSeen[$underlying]));
                    $post->setAttribute(
                        'feed_rank_key',
                        $ranker->rankKey($post, $postSeen, $followed, $scoredAt, $organicPostCount, $isOwn)
                    );
                })
                ->sort(function (Post $a, Post $b) {
                    $rank = ((int) $b->getAttribute('feed_rank_key')) <=> ((int) $a->getAttribute('feed_rank_key'));
                    if ($rank !== 0) {
                        return $rank;
                    }

                    return strcmp((string) $b->id, (string) $a->id);
                })
                ->values();

            // Soft-reorders must run on every ranked page (fresh + continuation) before
            // the cursor filter, otherwise page-2 compares a synthetic page-1 cursor
            // against raw engagement scores and either skips neighbours or repeats page 1.
            if ($filter !== 'Following') {
                if ($rankedPosts->count() > $limit) {
                    $firstPage = $rankedPosts->take($limit);
                    $hasCuratedInFirstPage = $firstPage->contains(fn (Post $post) => $ranker->isCurated($post));
                    if (! $hasCuratedInFirstPage) {
                        $firstCurated = $rankedPosts->first(fn (Post $post) => $ranker->isCurated($post));
                        if ($firstCurated instanceof Post) {
                            $withoutCurated = $rankedPosts
                                ->reject(fn (Post $post) => (string) $post->id === (string) $firstCurated->id)
                                ->values();
                            $leading = $withoutCurated->take(max(0, $limit - 1));
                            $rest = $withoutCurated->slice(max(0, $limit - 1))->values();
                            $rankedPosts = $leading
                                ->concat([$firstCurated])
                                ->concat($rest)
                                ->values();
                        }
                    }
                }

                // Keep own-recent from monopolising location page 1 so regional /
                // national neighbours stay on the first paint.
                if ($userId) {
                    $rankedPosts = $ranker->diversifyOwnPostsOnFirstPage($rankedPosts, $userId, $limit, $scoredAt);
                }

                if ($rankedPosts->isNotEmpty()) {
                    $rankedPosts = $ranker->resequenceRankKeysForCursor($rankedPosts);
                }
            }

            if ($cursor['kind'] === 'fresh' && preg_match('/^(dublin|ireland)$/i', trim((string) $filter))) {
                $summary = $rankedPosts->take(10)->values()->map(function (Post $post, int $index) use ($scoredAt, $seen) {
                    $created = $post->created_at instanceof \Carbon\Carbon
                        ? $post->created_at
                        : \Carbon\Carbon::parse((string) $post->created_at);
                    $hours = round(max(0, ($scoredAt - $created->getTimestamp()) / 3600), 1);

                    return sprintf(
                        '#%d %s age_h=%s %s likes=%d comments=%d saves=%d views=%d score=%s',
                        $index + 1,
                        $post->id,
                        $hours,
                        isset($seen[$post->id]) ? 'seen' : 'unseen',
                        (int) $post->likes_count,
                        (int) $post->comments_count,
                        (int) ($post->saves_rel_count ?? 0),
                        (int) $post->views_count,
                        number_format(((int) $post->getAttribute('feed_rank_key')) / LocationFeedRanker::RANK_SCALE, 3, '.', '')
                    );
                })->all();
                \Log::info('feed-rank '.$filter.' viewer='.($userId ?: 'guest'), $summary);
            }

            if ($cursor['kind'] === 'rank' && $cursor['rank'] !== null && $cursor['id']) {
                $cursorRank = (int) $cursor['rank'];
                $cursorId = (string) $cursor['id'];
                $rankedPosts = $rankedPosts
                    ->filter(function (Post $post) use ($cursorRank, $cursorId) {
                        $rank = (int) $post->getAttribute('feed_rank_key');
                        if ($rank < $cursorRank) {
                            return true;
                        }

                        return $rank === $cursorRank && strcmp((string) $post->id, $cursorId) < 0;
                    })
                    ->values();
            }
        }

        $page = $rankedPosts->take($limit)->values();
        $moreRanked = $rankedPosts->count() > $page->count();

        if ($page->count() < $limit) {
            $need = $limit - $page->count();
            $tail = $this->scopedFeedQuery($filter, $userId)
                ->where('created_at', '<', $windowStart);
            if ($cursor['kind'] === 'tail' && $cursor['created_at'] && $cursor['id']) {
                $tail->where(function ($q) use ($cursor) {
                    $q->where('created_at', '<', $cursor['created_at'])
                        ->orWhere(function ($q2) use ($cursor) {
                            $q2->where('created_at', '=', $cursor['created_at'])
                                ->where('id', '<', $cursor['id']);
                        });
                });
            }
            $tailPosts = $tail->orderBy('created_at', 'desc')
                ->orderBy('id', 'desc')
                ->limit($need)
                ->get()
                ->unique('id')
                ->values();
            $page = $page->concat($tailPosts)->unique('id')->values();
            $tailFilled = $tailPosts->count() === $need;
            $lastTail = $tailPosts->last();
            $nextCursor = ($tailFilled && $lastTail)
                ? 'tail|'.$lastTail->created_at->format('Y-m-d H:i:s').'|'.$lastTail->id
                : null;
        } elseif ($moreRanked) {
            $last = $page->last();
            $nextCursor = 'rank|'.$scoredAt.'|'.((int) $last->getAttribute('feed_rank_key')).'|'.$last->id;
        } else {
            $tailExists = $this->scopedFeedQuery($filter, $userId)
                ->where('created_at', '<', $windowStart)
                ->exists();
            $nextCursor = $tailExists
                ? 'tail|'.$windowStart->format('Y-m-d H:i:s').'|'
                : null;
        }

        if (strcasecmp($filter, 'Following') === 0 && $userId && $page->isNotEmpty()) {
            $this->attachFollowingReclipAttribution($page, $userId);
        }

        // Prevent GazetteerDigest/curated cards from stacking or sandwiching every post.
        $page = $ranker->capAndSpaceCuratedPosts($page);

        // Video → video cards, image → image cards; break consecutive text-only templates.
        $page = $ranker->diversifyFeedTemplates($page);

        $tSerStart = microtime(true);
        $items = $page->map(function (Post $post) use ($userModel) {
            $post->offsetUnset('feed_rank_key');
            $post->offsetUnset('saves_rel_count');

            return self::toApiArray($post, $userModel);
        })->values();
        $tSerEnd = microtime(true);

        if (is_array($timings)) {
            $timings['queryMs'] = ($timings['queryMs'] ?? 0.0) + (($tSerStart - $tQueryStart) * 1000);
            $timings['serMs'] = ($timings['serMs'] ?? 0.0) + (($tSerEnd - $tSerStart) * 1000);
        }

        return [
            'items' => $items,
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null,
        ];
    }

    /**
     * Remember posts the signed-in user has actually watched.
     * Uses post_views (user_id, post_id, created_at). Does not change the public view counter.
     */
    public function markSeen(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'post_ids' => 'required|array|min:1|max:40',
            'post_ids.*' => 'uuid',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = $request->user();
        $ids = Post::query()
            ->whereIn('id', array_values(array_unique($request->input('post_ids', []))))
            ->pluck('id');
        $now = now();
        foreach ($ids as $postId) {
            DB::table('post_views')->insertOrIgnore([
                'user_id' => $user->id,
                'post_id' => $postId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        return response()->json([
            'ok' => true,
            'marked' => $ids->count(),
        ]);
    }

    /**
     * Get single post
     */
    public function show(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:posts,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $userId = $request->get('userId');
        $hasViewer = ! empty($userId);

        $query = Post::with(['user:id,handle,display_name,avatar_url,location_local,location_regional,location_national,account_type,allow_comments,comment_audience,is_private', 'taggedUsers:id,handle,display_name,avatar_url', 'originalPost.user:id,handle,avatar_url,is_private'])
            ->withCount(Post::engagementWithCounts());

        if ($hasViewer) {
            $query->withExists([
                'likes as user_liked' => function ($q) use ($userId) {
                    $q->where('users.id', $userId);
                },
                'bookmarks as is_bookmarked' => function ($q) use ($userId) {
                    $q->where('users.id', $userId);
                },
                'reclips as user_reclipped' => function ($q) use ($userId) {
                    $q->where('users.id', $userId);
                },
            ])
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.following_id = posts.user_id and uf.follower_id = ? and uf.status = 'accepted') as is_following",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.following_id = posts.user_id and uf.follower_id = ? and uf.status = 'pending') as has_pending_follow",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.follower_id = posts.user_id and uf.following_id = ? and uf.status = 'accepted') as author_follows_you",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf inner join posts op on op.id = posts.original_post_id where uf.following_id = op.user_id and uf.follower_id = ? and uf.status = 'accepted') as original_author_is_following",
                    [$userId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf inner join posts op on op.id = posts.original_post_id where uf.following_id = op.user_id and uf.follower_id = ? and uf.status = 'pending') as original_author_has_pending_follow",
                    [$userId]
                );
        }

        $post = $query->findOrFail($id);
        $viewerId = Auth::id() ?: $userId;
        if (($post->status ?: 'published') !== 'published' && (string) $post->user_id !== (string) $viewerId) {
            return response()->json(['error' => 'Post not found'], 404);
        }
        $userModel = $hasViewer ? User::find($userId) : null;

        return response()->json(self::toApiArray($post, $userModel));
    }

    /**
     * Get public post preview by share token.
     */
    public function showPublicByToken(Request $request, string $token): JsonResponse
    {
        if (! is_string($token) || strlen($token) < 16) {
            return response()->json(['error' => 'Post not found'], 404);
        }

        $post = Post::query()
            ->with(['user:id,handle,display_name,avatar_url,location_local,location_regional,location_national,account_type,allow_comments,comment_audience,is_private'])
            ->withCount(Post::engagementWithCounts())
            ->where('public_share_token', $token)
            ->first();

        if (! $post || ($post->status ?: 'published') !== 'published') {
            return response()->json(['error' => 'Post not found'], 404);
        }

        $counts = Post::applyEngagementCounts($post->toArray(), $post->getAttributes());

        // Public preview payload only (safe guest fields).
        return response()->json([
            'id' => $post->id,
            'public_share_token' => $post->public_share_token,
            'user_handle' => $post->user_handle,
            'display_name' => $post->user?->display_name,
            'avatar_url' => $post->user?->avatar_url,
            'text_content' => $post->text_content,
            'caption' => $post->caption,
            'image_text' => $post->image_text,
            'media_url' => PublicMediaUrl::forClient($post->media_url) ?? $post->media_url,
            'media_type' => $post->media_type,
            'media_items' => PublicMediaUrl::rewritePayloadMedia(['media_items' => $post->media_items])['media_items'],
            'location_label' => $post->location_label,
            'venue' => $post->venue,
            'landmark' => $post->landmark,
            'likes_count' => $counts['likes_count'],
            'comments_count' => $counts['comments_count'],
            'shares_count' => $counts['shares_count'],
            'views_count' => $counts['views_count'],
            'reclips_count' => $counts['reclips_count'],
            'created_at' => optional($post->created_at)->toISOString(),
        ]);
    }

    /**
     * Create new post
     */
    /**
     * Resolve the link preview for a new post: trust a client-supplied payload when present,
     * otherwise derive it from the first URL in the text. A preview must never block or fail
     * the post itself, so any error degrades to "no preview".
     *
     * @return array<string, mixed>|null
     */
    private function resolveLinkPreview(Request $request, ?string $explicitLinkUrl = null): ?array
    {
        try {
            $previews = app(LinkPreviewService::class);
            $fromClient = $request->input('link_preview');
            if (is_array($fromClient) && $fromClient !== []) {
                $accepted = $previews->acceptClientPayload($fromClient);
                if ($accepted !== null) {
                    return $accepted;
                }
            }

            if (is_string($explicitLinkUrl) && $explicitLinkUrl !== '') {
                $fromLink = $previews->fetch($explicitLinkUrl);

                return $fromLink === null ? null : $previews->toClientPayload($fromLink);
            }

            $derived = $previews->previewFromText((string) ($request->input('text') ?? ''));

            return $derived === null ? null : $previews->toClientPayload($derived);
        } catch (\Throwable $e) {
            \Log::info('posts.store link_preview_failed', ['error' => $e->getMessage()]);

            return null;
        }
    }

    public function store(Request $request): JsonResponse
    {
        if (! $request->filled('scheduled_at') && $request->filled('scheduledAt')) {
            $request->merge(['scheduled_at' => $request->input('scheduledAt')]);
        }

        $validator = Validator::make($request->all(), [
            'text' => 'nullable|string|max:500',
            'location' => 'nullable|string|max:200',
            // Optional composer-supplied preview. When absent we derive one from the first
            // URL in `text` instead (see resolveLinkPreview).
            'link_preview' => 'nullable|array',
            // Optional explicit sticker link on text-only posts (normalized to public http(s)).
            'link_url' => 'nullable|string|max:2048',
            'linkUrl' => 'nullable|string|max:2048',
            'placeId' => 'nullable|string|max:255',
            'place_id' => 'nullable|string|max:255',
            'latitude' => 'nullable|numeric|between:-90,90',
            'longitude' => 'nullable|numeric|between:-180,180',
            'venue' => 'nullable|string|max:200',
            'landmark' => 'nullable|string|max:200',
            'socialFormat' => 'nullable|string|in:youtube_shorts,tiktok,instagram_reels',
            'mediaUrl' => 'nullable|string|max:2048',
            'mediaType' => 'nullable|in:image,video',
            // Intrinsic dimensions. Optional because the client may not know them yet;
            // the feed falls back to measuring naturalSize at runtime when absent.
            // 8192 is the ceiling VideoDimensions::isSane() uses, so a value accepted
            // here cannot be one the extractor would later reject.
            'width' => 'nullable|integer|min:1|max:8192',
            'height' => 'nullable|integer|min:1|max:8192',
            'videoFrameMode' => 'nullable|in:crop,fit,original',
            'videoPosterUrl' => 'nullable|string|max:2048',
            'caption' => 'nullable|string|max:500',
            'imageText' => 'nullable|string|max:500',
            'bannerText' => 'nullable|string|max:200',
            'stickers' => 'nullable|array',
            'templateId' => 'nullable|string|max:100',
            // Cap carousel media at 5 items (mirrors the client-side CAROUSEL_MAX_ITEMS).
            'mediaItems' => 'nullable|array|max:5',
            'mediaItems.*.url' => 'required|string|max:2048',
            'mediaItems.*.type' => 'required|in:image,video,text',
            'mediaItems.*.duration' => 'nullable|numeric|min:0',
            'mediaItems.*.posterUrl' => 'nullable|string|max:2048',
            // Per-slide intrinsic size, mirroring the top-level width/height ceiling so the
            // carousel reads mediaItems[i].width/height without a second decode.
            'mediaItems.*.width' => 'nullable|integer|min:1|max:8192',
            'mediaItems.*.height' => 'nullable|integer|min:1|max:8192',
            'textStyle' => 'nullable|array',
            'textStyle.color' => 'nullable|string|max:50',
            'textStyle.size' => 'nullable|in:small,medium,large',
            'textStyle.background' => 'nullable|string|max:200',
            'card_style' => 'nullable|in:solid-black,gradient-sunset,gradient-midnight,gradient-amber,gradient-emerald,minimal-charcoal',
            'taggedUsers' => 'nullable|array',
            'taggedUsers.*' => 'required|string|exists:users,handle',
            'videoCaptionsEnabled' => 'nullable|boolean',
            'videoCaptionText' => 'nullable|string|max:1000',
            'subtitlesEnabled' => 'nullable|boolean',
            'subtitleText' => 'nullable|string|max:2000',
            'editTimeline' => 'nullable|array', // Edit timeline for hybrid editing pipeline
            'aiMusicConfig' => 'nullable|array', // AI music configuration
            'musicTrackId' => 'nullable|integer|exists:music,id', // Library music track ID
            'scheduled_at' => 'nullable|date',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        if (! $request->text && ! $request->mediaUrl && ! $request->mediaItems) {
            return response()->json(['error' => 'Post must have text or media'], 400);
        }

        $mediaUrl = $request->input('mediaUrl');
        if (is_string($mediaUrl) && $mediaUrl !== '' && ! preg_match('#^https?://#i', $mediaUrl)) {
            return response()->json([
                'error' => 'Invalid media URL',
                'message' => 'mediaUrl must be an http(s) URL after upload. Local device paths are not allowed.',
            ], 400);
        }
        $videoPosterUrl = $request->input('videoPosterUrl');
        if (is_string($videoPosterUrl) && $videoPosterUrl !== '' && ! preg_match('#^https?://#i', $videoPosterUrl)) {
            return response()->json([
                'error' => 'Invalid poster URL',
                'message' => 'videoPosterUrl must be an http(s) URL after upload.',
            ], 400);
        }

        $user = Auth::user();
        if (! $user) {
            \Log::warning('posts.store rejected: unauthenticated');

            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $scheduledFor = null;
        if ($request->filled('scheduled_at')) {
            try {
                $scheduledFor = \Carbon\Carbon::parse((string) $request->input('scheduled_at'));
            } catch (\Throwable $e) {
                return response()->json(['error' => 'scheduled_at must be a valid date'], 422);
            }
            if ($scheduledFor->lessThanOrEqualTo(now())) {
                return response()->json(['error' => 'scheduled_at must be in the future'], 422);
            }
        }
        $publishStatus = $scheduledFor ? 'scheduled' : 'published';

        \Log::info('posts.store', [
            'user_id' => $user->id,
            'handle' => $user->handle,
            'has_media' => (bool) ($request->mediaUrl || $request->mediaItems),
            'media_type' => $request->mediaType,
            'location' => $request->location,
        ]);

        $rawLinkUrl = $request->input('link_url') ?? $request->input('linkUrl');
        $linkUrl = null;
        if (is_string($rawLinkUrl) && trim($rawLinkUrl) !== '') {
            $linkUrl = app(LinkPreviewService::class)->normalizePublicHttpUrl($rawLinkUrl);
            if ($linkUrl === null) {
                return response()->json([
                    'error' => 'Invalid link_url',
                    'message' => 'link_url must be a public http(s) URL',
                ], 422);
            }
        }

        // Resolved outside the transaction: it may make outbound HTTP calls.
        $linkPreview = $this->resolveLinkPreview($request, $linkUrl);

        $post = DB::transaction(function () use ($request, $user, $linkPreview, $linkUrl, $scheduledFor, $publishStatus) {
            $geo = $this->resolvePostGeoFields($request, $user);
            $dimensions = $this->resolveMediaDimensions($request);

            $mediaItems = $request->mediaItems;
            $posterUrl = is_string($request->videoPosterUrl) ? trim($request->videoPosterUrl) : '';
            if ((! is_array($mediaItems) || $mediaItems === []) && $request->mediaUrl) {
                $mediaItems = [[
                    'url' => $request->mediaUrl,
                    'type' => $request->mediaType ?: 'image',
                ]];
            }
            if ($posterUrl !== '' && is_array($mediaItems)) {
                foreach ($mediaItems as $index => $item) {
                    if (! is_array($item)) {
                        continue;
                    }
                    $type = $item['type'] ?? null;
                    if ($type === 'video' || ($index === 0 && $type !== 'image')) {
                        $mediaItems[$index]['posterUrl'] = $item['posterUrl'] ?? $posterUrl;
                        $mediaItems[$index]['poster_url'] = $item['poster_url'] ?? $posterUrl;
                        $mediaItems[$index]['thumbnail_url'] = $item['thumbnail_url'] ?? $posterUrl;
                        $mediaItems[$index]['thumbnailUrl'] = $item['thumbnailUrl'] ?? $posterUrl;
                        break;
                    }
                }
            }

            $post = Post::create([
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'text_content' => $request->text,
                'media_url' => $request->mediaUrl,
                'media_type' => $request->mediaType,
                'width' => $dimensions['width'],
                'height' => $dimensions['height'],
                'aspect_ratio' => $dimensions['aspect_ratio'],
                'thumbnail_url' => $posterUrl !== '' ? $posterUrl : null,
                'location_label' => $geo['location_label'] ?? $request->location,
                'location_local' => $geo['location_local'] ?? null,
                'location_regional' => $geo['location_regional'] ?? null,
                'location_national' => $geo['location_national'] ?? null,
                'place_id' => $geo['place_id'],
                'latitude' => $geo['latitude'],
                'longitude' => $geo['longitude'],
                'venue' => $request->venue,
                'landmark' => $request->landmark,
                'social_format' => $request->socialFormat,
                'caption' => $request->caption,
                'image_text' => $request->imageText,
                'banner_text' => $request->bannerText,
                'stickers' => $request->stickers,
                'template_id' => $request->templateId,
                'media_items' => is_array($mediaItems) ? $mediaItems : $request->mediaItems,
                'text_style' => $request->textStyle,
                'card_style' => $request->input('card_style'),
                'video_captions_enabled' => $request->videoCaptionsEnabled ?? false,
                'video_caption_text' => $request->videoCaptionText,
                'subtitles_enabled' => $request->subtitlesEnabled ?? false,
                'subtitle_text' => $request->subtitleText,
                'edit_timeline' => $request->editTimeline,
                'music_track_id' => $request->musicTrackId,
                'link_preview' => $linkPreview,
                'link_url' => $linkUrl,
                'status' => $publishStatus,
                'scheduled_at' => $scheduledFor,
            ]);

            // Attach tagged users if provided
            if ($request->taggedUsers && is_array($request->taggedUsers) && count($request->taggedUsers) > 0) {
                $pivot = User::whereIn('handle', $request->taggedUsers)
                    ->get()
                    ->mapWithKeys(fn ($taggedUser) => [$taggedUser->id => $taggedUser->handle])
                    ->all();

                $post->attachTaggedUsersPivot($pivot);
            }

            if ($publishStatus === 'published') {
                $user->increment('posts_count');
            }

            // Create render job if editTimeline is provided (hybrid editing pipeline)
            if ($request->editTimeline && is_array($request->editTimeline) && ! empty($request->editTimeline)) {
                $renderJobId = (string) Str::uuid();

                // Get video source URL from mediaUrl or first mediaItem
                $videoSourceUrl = $request->mediaUrl;
                if (! $videoSourceUrl && $request->mediaItems && count($request->mediaItems) > 0) {
                    $videoSourceUrl = $request->mediaItems[0]['url'] ?? '';
                }

                if ($videoSourceUrl) {
                    RenderJob::create([
                        'id' => $renderJobId,
                        'user_id' => $user->id,
                        'post_id' => $post->id,
                        'status' => 'queued',
                        'edit_timeline' => $request->editTimeline,
                        'ai_music_config' => $request->aiMusicConfig ?? null,
                        'video_source_url' => $videoSourceUrl,
                    ]);

                    // Dispatch job to queue
                    ProcessRenderJob::dispatch($renderJobId);

                    // Store render job ID in post for reference
                    $post->render_job_id = $renderJobId;
                    $post->save();
                }
            }

            // Reload relationships
            $post->load(['user', 'taggedUsers']);

            return $post;
        });

        app(VideoThumbnailService::class)->ensureForPost($post);
        $post->refresh();
        $post->load(['user', 'taggedUsers']);

        \Log::info('posts.store created', [
            'post_id' => $post->id,
            'user_id' => $post->user_id,
            'user_handle' => $post->user_handle,
            'posts_count' => $user->fresh()?->posts_count,
        ]);

        if ($publishStatus === 'published') {
            try {
                app(\App\Services\InteractionPushService::class)->notifyProfilePostSubscribers($user, (string) $post->id);
            } catch (\Throwable $e) {
                \Log::warning('posts.store subscriber notify failed', ['error' => $e->getMessage()]);
            }
        }

        // Transform taggedUsers to array of handles for frontend compatibility
        $postData = $post->toArray();
        $postData['status'] = $post->status ?: 'published';
        $postData['scheduled_at'] = optional($post->scheduled_at)->toISOString();
        $postData['scheduledAt'] = $postData['scheduled_at'];
        $postData['link_url'] = $post->link_url ?: null;
        $postData['linkUrl'] = $postData['link_url'];
        $postData['location_local'] = $post->location_local;
        $postData['location_regional'] = $post->location_regional;
        $postData['location_national'] = $post->location_national;
        $postData['locationLocal'] = $post->location_local;
        $postData['locationRegional'] = $post->location_regional;
        $postData['locationNational'] = $post->location_national;
        $postData['taggedUsers'] = $post->taggedUsers->pluck('handle')->toArray();
        $poster = $post->resolvedThumbnailUrl();
        $postData['thumbnail_url'] = $poster;
        $postData['video_poster_url'] = $poster;
        $postData['poster_url'] = $poster;
        $postData = self::withAuthorLocation($postData, $post);
        $postData = PublicMediaUrl::rewritePayloadMedia($postData);

        // Include render_job_id if a render job was created
        if ($post->render_job_id) {
            $postData['render_job_id'] = $post->render_job_id;
        }

        return response()->json($postData, 201);
    }

    /**
     * Update post (text and location only)
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'text' => 'nullable|string|max:500',
            'location' => 'nullable|string|max:200',
            'placeId' => 'nullable|string|max:255',
            'place_id' => 'nullable|string|max:255',
            'latitude' => 'nullable|numeric|between:-90,90',
            'longitude' => 'nullable|numeric|between:-180,180',
            'venue' => 'nullable|string|max:200',
            'landmark' => 'nullable|string|max:200',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $post = Post::findOrFail($id);

        // Ensure user owns the post
        if ($post->user_id !== $user->id) {
            return response()->json(['error' => 'Unauthorized'], 403);
        }

        // Update only text, location, venue, and landmark.
        // The feed paints `caption` ahead of `text_content`, so a caption edit has to
        // write both or the card keeps the old line after the next refresh.
        if ($request->has('text')) {
            $post->text_content = $request->text;
            $post->caption = $request->text;
            if (! $post->media_url) {
                $post->image_text = $request->text;
            }
        }
        if ($request->has('location') || $request->has('placeId') || $request->has('place_id')
            || $request->has('latitude') || $request->has('longitude')) {
            $geo = $this->resolvePostGeoFields($request, $user);
            if ($geo['location_label'] !== null) {
                $post->location_label = $geo['location_label'];
            } elseif ($request->has('location')) {
                $post->location_label = $request->location;
            }
            if (array_key_exists('location_local', $geo)) {
                $post->location_local = $geo['location_local'];
            }
            if (array_key_exists('location_regional', $geo)) {
                $post->location_regional = $geo['location_regional'];
            }
            if (array_key_exists('location_national', $geo)) {
                $post->location_national = $geo['location_national'];
            }
            if ($geo['place_id'] !== null || $request->has('placeId') || $request->has('place_id')) {
                $post->place_id = $geo['place_id'];
            }
            if ($geo['latitude'] !== null || $request->has('latitude')) {
                $post->latitude = $geo['latitude'];
            }
            if ($geo['longitude'] !== null || $request->has('longitude')) {
                $post->longitude = $geo['longitude'];
            }
        }
        if ($request->has('venue')) {
            $post->venue = $request->venue;
        }
        if ($request->has('landmark')) {
            $post->landmark = $request->landmark;
        }

        $post->save();

        // Invalidate feed cache so next GET /posts returns fresh data (including this edit)
        Cache::put('feed_version', (int) Cache::get('feed_version', 0) + 1);

        // Reload relationships
        $post->load(['user', 'taggedUsers']);

        // Transform to frontend format (same as store method)
        $postData = $post->toArray();
        $postData['taggedUsers'] = $post->taggedUsers->pluck('handle')->toArray();

        // Map backend fields to frontend format
        $postData['text'] = $postData['text_content'] ?? '';
        $postData['locationLabel'] = $postData['location_label'] ?? '';
        $postData['userHandle'] = $postData['user_handle'] ?? '';
        $postData['createdAt'] = $post->created_at ? strtotime($post->created_at) * 1000 : time() * 1000;
        $postData['stats'] = [
            'likes' => $postData['likes_count'] ?? 0,
            'views' => $postData['views_count'] ?? 0,
            'comments' => $postData['comments_count'] ?? 0,
            'shares' => $postData['shares_count'] ?? 0,
            'reclips' => $postData['reclips_count'] ?? 0,
        ];
        $postData['userLiked'] = $post->isLikedBy($user);
        $postData['isBookmarked'] = $post->isBookmarkedBy($user);
        $postData['isFollowing'] = $post->isFollowingAuthor($user);
        $postData['userReclipped'] = $post->isReclippedBy($user);

        return response()->json($postData);
    }

    /**
     * The signed-in author's posts that are waiting for their scheduled time.
     */
    public function scheduled(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $posts = Post::query()
            ->where('user_id', $user->id)
            ->where('status', 'scheduled')
            ->with(['user:id,handle,display_name,avatar_url,location_local,location_regional,location_national,account_type,allow_comments,comment_audience,is_private', 'taggedUsers:id,handle,display_name,avatar_url'])
            ->orderBy('scheduled_at')
            ->orderBy('id')
            ->limit(50)
            ->get();

        return response()->json([
            'items' => $posts->map(fn (Post $post) => self::toApiArray($post, $user))->values(),
        ]);
    }

    /**
     * Move one of the author's scheduled posts to a new future time.
     */
    public function reschedule(Request $request, string $id): JsonResponse
    {
        $user = Auth::user();
        if (! $user) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        if (! $request->filled('scheduled_at') && $request->filled('scheduledAt')) {
            $request->merge(['scheduled_at' => $request->input('scheduledAt')]);
        }

        $validator = Validator::make($request->all(), [
            'scheduled_at' => 'required|date',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        try {
            $when = \Carbon\Carbon::parse((string) $request->input('scheduled_at'));
        } catch (\Throwable $e) {
            return response()->json(['error' => 'scheduled_at must be a valid date'], 422);
        }
        if ($when->lessThanOrEqualTo(now())) {
            return response()->json(['error' => 'scheduled_at must be in the future'], 422);
        }

        $post = Post::query()->where('user_id', $user->id)->where('status', 'scheduled')->find($id);
        if (! $post) {
            return response()->json(['error' => 'Scheduled post not found'], 404);
        }

        $post->scheduled_at = $when;
        $post->save();

        return response()->json(self::toApiArray($post->fresh(), $user));
    }

    /**
     * Publish a scheduled post immediately and date it as just posted.
     */
    public function publishNow(string $id): JsonResponse
    {
        $user = Auth::user();
        if (! $user) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $post = Post::query()->where('user_id', $user->id)->where('status', 'scheduled')->find($id);
        if (! $post) {
            return response()->json(['error' => 'Scheduled post not found'], 404);
        }

        $now = now();
        $updated = Post::query()
            ->whereKey($post->id)
            ->where('status', 'scheduled')
            ->update([
                'status' => 'published',
                'scheduled_at' => null,
                'created_at' => $now,
            ]);
        if ($updated !== 1) {
            return response()->json(['error' => 'Scheduled post not found'], 404);
        }

        $user->increment('posts_count');
        $post->refresh();

        try {
            app(\App\Services\InteractionPushService::class)->notifyProfilePostSubscribers($user, (string) $post->id);
        } catch (\Throwable $e) {
            \Log::warning('posts.publishNow subscriber notify failed', ['error' => $e->getMessage()]);
        }

        return response()->json(self::toApiArray($post, $user));
    }

    /**
     * Drop a scheduled post so it never publishes.
     */
    public function cancelSchedule(string $id): JsonResponse
    {
        $user = Auth::user();
        if (! $user) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $post = Post::query()->where('user_id', $user->id)->where('status', 'scheduled')->find($id);
        if (! $post) {
            return response()->json(['error' => 'Scheduled post not found'], 404);
        }

        $post->delete();

        return response()->json(['ok' => true]);
    }

    /**
     * Delete post. Only the post owner can delete.
     */
    public function destroy(string $id): JsonResponse
    {
        $user = Auth::user();

        if (! $user) {
            return response()->json(['error' => 'Unauthenticated.'], 401);
        }

        $post = Post::find($id);

        if (! $post) {
            return response()->json(['error' => 'Post not found'], 404);
        }

        if ($post->user_id !== $user->id) {
            return response()->json(['error' => 'You can only delete your own posts'], 403);
        }

        // Permanent delete. The feed, profile grid and single-post endpoint all re-read
        // this table on every pull, so a soft-deleted row would be an invisible corpse the
        // client can still resurrect from its own mirror. `boosts` is the only foreign key
        // to posts and it cascades on delete; nothing hooks Post::deleting.
        $post->forceDelete();

        return response()->json(['success' => true, 'message' => 'Post deleted successfully']);
    }

    /**
     * Toggle like on post
     */
    public function toggleLike(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:posts,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $post = Post::findOrFail($id);

        $result = DB::transaction(function () use ($user, $post) {
            $existingLike = $user->postLikes()->where('post_id', $post->id)->first();

            if ($existingLike) {
                // Unlike
                $user->postLikes()->detach($post->id);
                $post->decrement('likes_count');

                return ['liked' => false];
            } else {
                // Like
                $user->postLikes()->attach($post->id);
                $post->increment('likes_count');
                BoostAnalyticsService::incrementForPost($post->id, 'likes_count');

                return ['liked' => true];
            }
        });

        if (($result['liked'] ?? false) === true && $post->user_id && $post->user_id !== $user->id) {
            $owner = User::find($post->user_id);
            if ($owner) {
                (new InteractionPushService)->notifyLike($user, $owner, (string) $post->id);
            }
        }

        $post->refresh();
        Post::bumpFeedCache();

        return response()->json([
            'id' => $post->id,
            'liked' => (bool) ($result['liked'] ?? false),
            'user_liked' => (bool) ($result['liked'] ?? false),
            'likes_count' => (int) $post->likes_count,
        ]);
    }

    /**
     * List users who liked a post (for feed "Likes and views" sheet).
     */
    public function listLikes(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(
            ['id' => $id, 'limit' => $request->query('limit')],
            [
                'id' => 'required|uuid|exists:posts,id',
                'limit' => 'nullable|integer|min:1|max:100',
            ]
        );

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $limit = (int) ($request->query('limit', 100));
        $viewerId = $request->query('userId');

        $post = Post::findOrFail($id);

        $query = $post->likes()
            ->select('users.id', 'users.handle', 'users.display_name', 'users.avatar_url')
            ->orderByDesc('post_likes.created_at');

        if (! empty($viewerId)) {
            $query->selectRaw(
                "exists(
                    select 1 from user_follows uf
                    where uf.following_id = users.id
                    and uf.follower_id = ?
                    and uf.status = 'accepted'
                ) as is_following",
                [$viewerId]
            );
        }

        $likers = $query->limit($limit)->get();

        $items = $likers->map(function ($user) use ($viewerId) {
            return [
                'handle' => $user->handle,
                'display_name' => $user->display_name,
                'avatar_url' => $user->avatar_url,
                'is_following' => ! empty($viewerId) ? (bool) ($user->is_following ?? false) : false,
            ];
        })->values();

        return response()->json([
            'items' => $items,
            'total' => (int) $post->likes_count,
            'likes_count' => (int) $post->likes_count,
            'views_count' => (int) $post->views_count,
        ]);
    }

    /**
     * Increment view count
     */
    public function incrementView(Request $request, string $id): JsonResponse
    {
        try {
            // Find post by id (can be UUID or string)
            $post = Post::where('id', $id)->first();

            // If post doesn't exist in database, return success anyway (frontend may be using mock data)
            if (! $post) {
                return response()->json([
                    'success' => true,
                    'views' => 0,
                    'message' => 'Post not in database, view tracked client-side',
                ]);
            }

            // Seen-for-ranking is written by POST /posts/mark-seen after the card
            // has been on screen, not by this public counter.

            try {
                $post->increment('views_count');
                BoostAnalyticsService::incrementForPost($post->id, 'impressions_count');
            } catch (\Exception $e) {
                // no-op
            }

            $views = 0;
            try {
                $views = (int) ($post->fresh()->views_count ?? 0);
            } catch (\Throwable $e) {
                // no-op
            }

            Post::bumpFeedCache();

            return response()->json([
                'success' => true,
                'views' => $views,
            ]);
        } catch (\Throwable $e) {
            \Log::warning('incrementView failed: '.$e->getMessage(), ['id' => $id, 'trace' => $e->getTraceAsString()]);

            return response()->json([
                'success' => true,
                'views' => 0,
                'message' => 'View tracked client-side',
            ]);
        }
    }

    /**
     * Share post
     */
    public function share(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:posts,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $post = Post::findOrFail($id);
        if (empty($post->public_share_token)) {
            $post->public_share_token = Str::random(48);
            $post->save();
        }

        DB::transaction(function () use ($user, $post) {
            if ($user instanceof User) {
                $user->shares()->syncWithoutDetaching([$post->id]);
            }
            $post->increment('shares_count');
            BoostAnalyticsService::incrementForPost($post->id, 'shares_count');
        });

        if ($user instanceof User && $post->user_id && $post->user_id !== $user->id) {
            $owner = User::find($post->user_id);
            if ($owner) {
                app(InteractionPushService::class)->notifyShare($user, $owner, (string) $post->id);
            }
        }

        $post->load(['user:id,handle,display_name,avatar_url,location_local,location_regional,location_national,account_type,allow_comments,comment_audience,is_private', 'taggedUsers:id,handle,display_name,avatar_url']);
        $post->loadCount(Post::engagementWithCounts());
        Post::bumpFeedCache();
        $postData = self::toApiArray($post, $user instanceof User ? $user : null);
        $postData['public_share_url'] = $this->buildPublicShareUrl($post->public_share_token);
        $postData['success'] = true;

        return response()->json($postData);
    }

    /**
     * Regenerate a post's public share token.
     */
    public function regenerateShareToken(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:posts,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $post = Post::findOrFail($id);

        if (! $user instanceof User || $post->user_id !== $user->id) {
            return response()->json(['error' => 'Unauthorized'], 403);
        }

        $post->public_share_token = Str::random(48);
        $post->save();

        return response()->json([
            'success' => true,
            'public_share_token' => $post->public_share_token,
            'public_share_url' => $this->buildPublicShareUrl($post->public_share_token),
        ]);
    }

    /**
     * Reclip post
     */
    public function reclip(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:posts,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['error' => 'Invalid post', 'errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $tapped = Post::findOrFail($id);
        $originalPost = $this->resolveReclipSource($tapped);

        $viewerHandle = mb_strtolower(ltrim((string) $user->handle, '@'));
        $authorHandle = mb_strtolower(ltrim((string) $originalPost->user_handle, '@'));
        if ($viewerHandle !== '' && $viewerHandle === $authorHandle) {
            return response()->json(['error' => 'Cannot reclip your own post'], 400);
        }

        $created = false;
        $reclippedPost = DB::transaction(function () use ($user, $originalPost, &$created) {
            $existingCopy = Post::query()
                ->where('user_id', $user->id)
                ->where('original_post_id', $originalPost->id)
                ->first();

            if ($existingCopy || $user->reclips()->whereKey($originalPost->id)->exists()) {
                $originalPost->refresh();

                return $existingCopy ?: $originalPost;
            }

            $reclippedPost = Post::create([
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'text_content' => $originalPost->text_content,
                'media_url' => $originalPost->media_url,
                'media_type' => $originalPost->media_type,
                'thumbnail_url' => $originalPost->thumbnail_url,
                'width' => $originalPost->width,
                'height' => $originalPost->height,
                'aspect_ratio' => $originalPost->aspect_ratio,
                'media_items' => $originalPost->media_items,
                'location_label' => $originalPost->location_label,
                'location_local' => $originalPost->location_local,
                'location_regional' => $originalPost->location_regional,
                'location_national' => $originalPost->location_national,
                'place_id' => $originalPost->place_id,
                'latitude' => $originalPost->latitude,
                'longitude' => $originalPost->longitude,
                'venue' => $originalPost->venue,
                'is_reclipped' => true,
                'original_post_id' => $originalPost->id,
                'original_user_handle' => $originalPost->user_handle,
                'reclipped_by' => $user->handle,
            ]);

            $user->reclips()->syncWithoutDetaching([
                $originalPost->id => ['user_handle' => $user->handle],
            ]);

            $originalPost->increment('reclips_count');
            Post::bumpFeedCache();
            $created = true;

            return $reclippedPost;
        });

        $originalPost->refresh();
        $reclippedPost->load(['user', 'originalPost']);

        $payload = self::toApiArray($reclippedPost, $user);
        $payload['original_post'] = self::toApiArray($originalPost, $user);

        // Answer the phone before FCM. A push can take as long as the client's
        // abort timer, and full-screen playback is already using the same connection.
        if ($created && $originalPost->user_id && $originalPost->user_id !== $user->id) {
            $actorId = (string) $user->id;
            $ownerId = (string) $originalPost->user_id;
            $sourceId = (string) $originalPost->id;
            app()->terminating(function () use ($actorId, $ownerId, $sourceId) {
                $actor = User::find($actorId);
                $owner = User::find($ownerId);
                if ($actor && $owner) {
                    app(InteractionPushService::class)->notifyReclip($actor, $owner, $sourceId);
                }
            });
        }

        return response()->json($payload, $created ? 201 : 200);
    }

    public function unreclip(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:posts,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['error' => 'Invalid post', 'errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $tapped = Post::findOrFail($id);
        $originalPost = $this->resolveReclipSource($tapped);

        $viewerHandle = mb_strtolower(ltrim((string) $user->handle, '@'));
        $authorHandle = mb_strtolower(ltrim((string) $originalPost->user_handle, '@'));
        if ($viewerHandle !== '' && $viewerHandle === $authorHandle) {
            return response()->json(['error' => 'Cannot reclip your own post'], 400);
        }

        DB::transaction(function () use ($user, $originalPost) {
            $copy = Post::query()
                ->where('user_id', $user->id)
                ->where('original_post_id', $originalPost->id)
                ->where('is_reclipped', true)
                ->first();
            $hadPivot = $user->reclips()->whereKey($originalPost->id)->exists();

            if ($copy) {
                $copy->delete();
            }
            if ($hadPivot) {
                $user->reclips()->detach($originalPost->id);
            }
            if (($copy || $hadPivot) && (int) $originalPost->reclips_count > 0) {
                $originalPost->decrement('reclips_count');
            }
            if ($copy || $hadPivot) {
                Post::bumpFeedCache();
            }
        });

        $originalPost->refresh();

        return response()->json(self::toApiArray($originalPost, $user));
    }

    private function resolveReclipSource(Post $post): Post
    {
        if (!$post->is_reclipped || !$post->original_post_id) {
            return $post;
        }

        $root = Post::find($post->original_post_id);

        return $root ?: $post;
    }
}
