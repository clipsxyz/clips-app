<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Story;
use App\Models\StoryReaction;
use App\Models\StoryReply;
use App\Models\StoryView;
use App\Models\User;
use App\Models\Post;
use App\Services\LinkPreviewService;
use App\Services\PublishScheduledContent;
use App\Services\StoryService;
use App\Services\VideoThumbnailService;
use App\Support\PublicMediaUrl;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Carbon\Carbon;

class StoryController extends Controller
{
    /**
     * Get active stories with keyset cursor pagination.
     * Stories 24 rail is viewer + accepted follows only — location/Discover
     * query params must not inject unfollowed authors.
     */
    public function paged(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'cursor' => 'nullable|string',
            'limit' => 'integer|min:1|max:50',
            'userId' => 'nullable|string',
            'filter' => 'nullable|string|max:200',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $limit = (int) $request->get('limit', 20);
        $this->publishDueContent();
        $cursorState = $this->decodeStoryCursor((string) $request->get('cursor', ''));
        $viewer = Auth::user();
        $userId = $viewer?->id ?: $request->get('userId');
        $hasViewer = !empty($userId);

        $query = app(StoryService::class)
            ->getStoriesRail(
                $viewer instanceof User ? $viewer : null,
                $request->get('userId')
            )
            ->with(['user:id,handle,display_name,avatar_url'])
            ->withCount(['reactions', 'replies', 'views']);

        if ($hasViewer) {
            $query->withExists([
                'views as has_viewed' => function ($q) use ($userId) {
                    $q->where('user_id', $userId);
                },
            ])
            ->with(['reactions' => function ($q) use ($userId) {
                $q->where('user_id', $userId);
                $q->select('story_id', 'emoji');
            }]);
        }

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('created_at', '<', $cursorState['created_at'])
                  ->orWhere(function ($q2) use ($cursorState) {
                      $q2->where('created_at', '=', $cursorState['created_at'])
                         ->where('id', '<', $cursorState['id']);
                  });
            });
        }

        $stories = $query->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc')
            ->limit($limit)
            ->get();

        $followingIds = $this->viewerFollowingIdSet($viewer instanceof User ? $viewer : null, $userId);
        $items = $stories->map(function ($story) use ($hasViewer, $followingIds) {
            return $this->presentStory($story, $hasViewer, false, $followingIds);
        })->values();

        $lastStory = $stories->last();
        $nextCursor = null;
        if ($stories->count() === $limit && $lastStory) {
            $nextCursor = $this->encodeStoryCursor($lastStory->created_at, (string) $lastStory->id);
        }

        return response()->json([
            'items' => $items,
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null,
        ]);
    }

    /**
     * Get active stories grouped by user (self + following), newest groups first.
     */
    public function index(Request $request): JsonResponse
    {
        $this->publishDueContent();
        $viewer = Auth::user();
        $userId = $viewer?->id ?: $request->get('userId');
        $hasViewer = !empty($userId);

        $query = app(StoryService::class)
            ->getStoriesRail(
                $viewer instanceof User ? $viewer : null,
                $request->get('userId')
            )
            ->with(['user:id,handle,display_name,avatar_url'])
            ->withCount(['reactions', 'replies', 'views']);

        if ($hasViewer) {
            $query->withExists([
                'views as has_viewed' => function ($q) use ($userId) {
                    $q->where('user_id', $userId);
                },
            ])
            ->with(['reactions' => function ($q) use ($userId) {
                $q->where('user_id', $userId);
                $q->select('story_id', 'emoji');
            }]);
        }

        // Newest stories first so groupBy preserves newest-author-first order.
        $stories = $query->orderBy('created_at', 'desc')->orderBy('id', 'desc')->get();

        $followingIds = $this->viewerFollowingIdSet($viewer instanceof User ? $viewer : null, $userId);
        // Group by user
        $grouped = $stories->groupBy('user_id')->map(function ($userStories, $userGroupId) use ($hasViewer, $followingIds) {
            $user = $userStories->first()->user;
            // Newest first within each user (viewer opens on latest slide).
            $ordered = $userStories->sortByDesc('created_at')->values();
            $latestAt = optional($ordered->first())->created_at;
            return [
                'user_id' => $userGroupId,
                'user_handle' => $user?->handle,
                'user_name' => $user?->display_name,
                'avatar_url' => $user?->avatar_url,
                'is_following' => isset($followingIds[(string) $userGroupId]),
                'latest_created_at' => $latestAt ? Carbon::parse($latestAt)->toISOString() : null,
                'stories' => $ordered->map(function ($story) use ($hasViewer, $followingIds) {
                    return $this->presentStory($story, $hasViewer, false, $followingIds);
                })->values(),
            ];
        });

        // Strict newest → oldest by each author's latest story.
        $sorted = $grouped->sortByDesc(function ($group) {
            return $group['latest_created_at'] ?? '';
        })->values()->map(function ($group) {
            unset($group['latest_created_at']);
            return $group;
        });

        return response()->json($sorted);
    }

    /**
     * Get user's stories
     */
    public function getUserStories(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make(['handle' => $handle], [
            'handle' => 'required|string|exists:users,handle'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $this->publishDueContent();
        $user = User::where('handle', $handle)->firstOrFail();
        $userId = $request->get('userId') ?: Auth::id();
        $hasViewer = !empty($userId);
        $viewerId = Auth::id() ? (string) Auth::id() : null;
        $isOwner = $viewerId !== null && $viewerId === (string) $user->id;
        $storyService = app(StoryService::class);
        $follows = $viewerId
            ? $storyService->viewerFollowsAuthor($viewerId, (string) $user->id)
            : false;

        // A private account's stories stay hidden until the viewer is an accepted follower.
        if (! $isOwner && $user->is_private && ! $follows) {
            return response()->json([]);
        }

        $query = Story::where('user_id', $user->id)
            ->active()
            ->published()
            ->withCount(['reactions', 'replies', 'views'])
            ->orderBy('created_at', 'desc');

        $storyService->applyVisibleAudience($query, $viewerId, (string) $user->id);

        if ($isOwner) {
            $query->with([
                'views' => function ($q) {
                    $q->whereNotNull('user_id')
                        ->with('user:id,username,handle,display_name,avatar_url')
                        ->orderByDesc('created_at');
                },
            ]);
        }

        if ($hasViewer) {
            $query->withExists([
                'views as has_viewed' => function ($q) use ($userId) {
                    $q->where('user_id', $userId);
                },
            ])
            ->with(['reactions' => function ($q) use ($userId) {
                $q->where('user_id', $userId);
                $q->select('story_id', 'emoji');
            }]);
        }

        $stories = $query->get();

        $followingIds = $isOwner
            ? []
            : ($follows ? [(string) $user->id => true] : []);
        $transformedStories = $stories->map(function ($story) use ($hasViewer, $isOwner, $followingIds) {
            return $this->presentStory($story, $hasViewer, $isOwner, $followingIds);
        });

        return response()->json($transformedStories);
    }

    /**
     * Guest-safe preview of a single public story from a WhatsApp/web share link.
     * Close-friends / only-me / private accounts / expired stories are 404.
     */
    public function showPublic(Request $request): JsonResponse
    {
        $handle = urldecode(trim((string) $request->query('user', '')));
        $storyId = trim((string) $request->query('story', ''));

        if ($handle === '' || $storyId === '') {
            return response()->json(['error' => 'Story not found'], 404);
        }

        $user = User::query()
            ->whereRaw('LOWER(handle) = ?', [mb_strtolower($handle)])
            ->first();

        if (! $user || $user->is_private) {
            return response()->json(['error' => 'Story not found'], 404);
        }

        $story = Story::query()
            ->where('id', $storyId)
            ->where('user_id', $user->id)
            ->withCount(['reactions', 'replies', 'views'])
            ->with('user:id,handle,display_name,avatar_url')
            ->first();

        if (! $story) {
            return response()->json(['error' => 'Story not found'], 404);
        }

        $audience = $story->audience;
        $isPublicAudience = $audience === 'public' || $audience === null;
        if (! $isPublicAudience) {
            return response()->json(['error' => 'Story not found'], 404);
        }

        if (($story->status ?: 'published') !== 'published' || $story->isExpired()) {
            return response()->json([
                'error' => 'Story no longer available',
                'expired' => true,
            ], 410);
        }

        return response()->json($this->presentStory($story, false));
    }

    /**
     * Create a new story
     */
    /**
     * Resolve the link preview for a new story: trust a client-supplied payload when present,
     * otherwise derive it from the first URL in the text. A preview must never block or fail
     * the story itself, so any error degrades to "no preview".
     *
     * @return array<string, mixed>|null
     */
    private function resolveLinkPreview(Request $request): ?array
    {
        $previews = app(LinkPreviewService::class);

        try {
            $fromClient = $request->input('link_preview');
            if (is_array($fromClient) && $fromClient !== []) {
                // Keep proxied thumbs (LAN /storage/…) and re-scrape sparse IG/TikTok fallbacks.
                $accepted = $previews->acceptClientPayload($fromClient);
                if ($accepted !== null) {
                    return $accepted;
                }
            }

            // Feed → Stories shares (esp. RSS) often carry long captions that mention
            // publisher URLs. Scraping those during store can time out and fail the share.
            if ($request->filled('shared_from_post_id')) {
                return null;
            }

            $derived = $previews->previewFromText((string) ($request->input('text') ?? ''));

            return $derived === null ? null : $previews->toClientPayload($derived);
        } catch (\Throwable $e) {
            \Log::info('stories.store link_preview_failed', ['error' => $e->getMessage()]);

            return null;
        }
    }

    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'media_url' => 'nullable|url|max:500', // Made nullable for text-only stories
            'media_type' => 'nullable|in:image,video', // Made nullable for text-only stories
            'text' => 'nullable|string|max:500',
            // Optional composer-supplied preview; derived from the first URL in `text` when absent.
            'link_preview' => 'nullable|array',
            'text_color' => 'nullable|string|max:50',
            'text_size' => 'nullable|in:small,medium,large',
            'location' => 'nullable|string|max:200',
            'venue' => 'nullable|string|max:200',
            // Lenient: RN may share a mock/local/optimistic post whose id is not a DB UUID.
            // A strict uuid|exists rule would 400 the whole story, silently falling back to the
            // in-memory mock and making the story vanish on the next refresh. We resolve the
            // real post below and only persist a reference when it actually exists.
            'shared_from_post_id' => 'nullable|string|max:255',
            'shared_from_user_handle' => 'nullable|string|max:255',
            'textStyle' => 'nullable|array',
            'textStyle.color' => 'nullable|string|max:50',
            'textStyle.size' => 'nullable|in:small,medium,large',
            'textStyle.background' => 'nullable|string|max:200',
            'stickers' => 'nullable|array',
            'taggedUsers' => 'nullable|array',
            'taggedUsers.*' => 'required|string|exists:users,handle',
            'taggedUsersPositions' => 'nullable|array',
            'taggedUsersPositions.*.handle' => 'required|string|max:255',
            'taggedUsersPositions.*.x' => 'nullable|numeric',
            'taggedUsersPositions.*.y' => 'nullable|numeric',
            'audience' => 'nullable|in:public,close_friends,only_me',
            'scheduled_at' => 'nullable|date',
            'scheduledAt' => 'nullable|date',
            // Poster is optional decoration; never reject a story just because the still is
            // not an absolute URL (local file://, blob:, or empty are all acceptable).
            'video_poster_url' => 'nullable|string|max:500',
        ]);

        if ($validator->fails()) {
            \Log::warning('stories.store validation failed', $validator->errors()->toArray());

            return response()->json(['errors' => $validator->errors()], 400);
        }

        // Validate that either media or text/stickers are provided
        if (!$request->media_url && !$request->text && (!$request->stickers || count($request->stickers) === 0)) {
            return response()->json(['error' => 'Story must have media, text, or stickers'], 400);
        }

        $user = Auth::user();

        if (! $request->filled('scheduled_at') && $request->filled('scheduledAt')) {
            $request->merge(['scheduled_at' => $request->input('scheduledAt')]);
        }

        $scheduledFor = null;
        if ($request->filled('scheduled_at')) {
            try {
                $scheduledFor = Carbon::parse((string) $request->input('scheduled_at'));
            } catch (\Throwable $e) {
                return response()->json(['error' => 'scheduled_at must be a valid date'], 422);
            }
            if ($scheduledFor->lessThanOrEqualTo(now())) {
                return response()->json(['error' => 'scheduled_at must be in the future'], 422);
            }
        }

        // Resolve the referenced post ourselves instead of a strict `exists` rule so a
        // story is never rejected just because the share references a post we can't find
        // (mock/local/optimistic card). The FK on stories.shared_from_post_id requires a
        // real row, so store NULL when unresolved and keep the media/text instead.
        $sharedPost = $request->shared_from_post_id
            ? Post::find($request->shared_from_post_id)
            : null;

        // Resolved outside the transaction: it may make outbound HTTP calls.
        $linkPreview = $this->resolveLinkPreview($request);

        $shareStillLive = false;
        $story = DB::transaction(function () use ($request, $user, $sharedPost, $linkPreview, $scheduledFor, &$shareStillLive) {
            // One live story per newsfeed card. The same card can be shared again only
            // after this story expires and drops off Stories (24 hours).
            if ($sharedPost && Story::query()
                ->where('user_id', $user->id)
                ->where('shared_from_post_id', $sharedPost->id)
                ->where('expires_at', '>', now())
                ->lockForUpdate()
                ->exists()) {
                $shareStillLive = true;

                return null;
            }

            $attributes = [
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'media_url' => $request->media_url,
                'media_type' => $request->media_type,
                'text' => $request->text,
                'text_color' => $request->text_color,
                'text_size' => $request->text_size,
                'location' => $request->location,
                'venue' => $request->venue,
                'shared_from_post_id' => $sharedPost?->id,
                'shared_from_user_handle' => $sharedPost?->user_handle
                    ?? $request->shared_from_user_handle,
                'text_style' => $request->textStyle,
                'stickers' => $request->stickers,
                'tagged_users' => $request->taggedUsers,
                'audience' => $request->audience ?: 'public',
                'video_poster_url' => $request->video_poster_url,
                'status' => $scheduledFor ? 'scheduled' : 'published',
                'scheduled_at' => $scheduledFor,
                'expires_at' => ($scheduledFor ?? now())->copy()->addHours(24),
                'link_preview' => $linkPreview,
            ];
            if (Schema::hasColumn('stories', 'tagged_users_positions')) {
                $attributes['tagged_users_positions'] = $request->input('taggedUsersPositions');
            }
            $story = Story::create($attributes);

            return $story;
        });

        if ($shareStillLive || ! $story) {
            return response()->json([
                'error' => 'This card is already on your Stories. You can share it again after it disappears in 24 hours.',
            ], 409);
        }

        return response()->json($this->presentStory($story, false), 201);
    }

    public function scheduled(): JsonResponse
    {
        $user = Auth::user();
        if (! $user) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $stories = Story::query()
            ->where('user_id', $user->id)
            ->where('status', 'scheduled')
            ->orderBy('scheduled_at')
            ->orderBy('id')
            ->limit(50)
            ->get();

        return response()->json([
            'items' => $stories->map(fn (Story $story) => $this->presentStory($story, false))->values(),
        ]);
    }

    public function reschedule(Request $request, string $id): JsonResponse
    {
        $story = $this->ownedScheduledStory($id);
        if (! $story) {
            return response()->json(['error' => 'Scheduled Short not found'], 404);
        }

        if (! $request->filled('scheduled_at') && $request->filled('scheduledAt')) {
            $request->merge(['scheduled_at' => $request->input('scheduledAt')]);
        }

        $validator = Validator::make($request->all(), [
            'scheduled_at' => 'required|date',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $when = Carbon::parse((string) $request->input('scheduled_at'));
        } catch (\Throwable $e) {
            return response()->json(['error' => 'scheduled_at must be a valid date'], 422);
        }
        if ($when->lessThanOrEqualTo(now())) {
            return response()->json(['error' => 'scheduled_at must be in the future'], 422);
        }

        $story->scheduled_at = $when;
        $story->expires_at = $when->copy()->addHours(24);
        $story->save();

        return response()->json($this->presentStory($story->fresh(), false));
    }

    public function publishNow(string $id): JsonResponse
    {
        $story = $this->ownedScheduledStory($id);
        if (! $story) {
            return response()->json(['error' => 'Scheduled Short not found'], 404);
        }

        $now = now();
        $updated = Story::query()
            ->whereKey($story->id)
            ->where('status', 'scheduled')
            ->update([
                'status' => 'published',
                'scheduled_at' => null,
                'created_at' => $now,
                'expires_at' => $now->copy()->addHours(24),
            ]);
        if ($updated !== 1) {
            return response()->json(['error' => 'Scheduled Short not found'], 404);
        }

        StoryService::forgetRailCacheForUser((string) $story->user_id);
        $story->refresh();

        return response()->json($this->presentStory($story, false));
    }

    public function cancelSchedule(string $id): JsonResponse
    {
        $story = $this->ownedScheduledStory($id);
        if (! $story) {
            return response()->json(['error' => 'Scheduled Short not found'], 404);
        }

        $story->delete();

        return response()->json(['ok' => true]);
    }

    /**
     * Delete one of the authenticated user's Shorts / Stories (including feed shares).
     * DELETE /api/stories/{id}
     */
    public function destroy(string $id): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $story = Story::query()
            ->where('user_id', $user->id)
            ->find($id);
        if (! $story) {
            return response()->json(['error' => 'Story not found'], 404);
        }

        $sharedFromPostId = $story->shared_from_post_id;
        $this->purgeStoryRelations($story);
        $story->delete();
        StoryService::forgetRailCacheForUser((string) $user->id);

        return response()->json([
            'ok' => true,
            'id' => $id,
            'shared_from_post_id' => $sharedFromPostId,
        ]);
    }

    /**
     * Remove the owner's live Short that was shared from a newsfeed card.
     * DELETE /api/stories/shared-from-post/{postId}
     */
    public function destroySharedFromPost(string $postId): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $postId = trim($postId);
        if ($postId === '') {
            return response()->json(['error' => 'postId required'], 400);
        }

        $story = Story::query()
            ->where('user_id', $user->id)
            ->where('shared_from_post_id', $postId)
            ->where(function ($q) {
                $q->whereNull('expires_at')->orWhere('expires_at', '>', now());
            })
            ->orderByDesc('created_at')
            ->first();

        if (! $story) {
            return response()->json(['error' => 'Shared Short not found'], 404);
        }

        $storyId = (string) $story->id;
        $this->purgeStoryRelations($story);
        $story->delete();
        StoryService::forgetRailCacheForUser((string) $user->id);

        return response()->json([
            'ok' => true,
            'id' => $storyId,
            'shared_from_post_id' => $postId,
        ]);
    }

    private function purgeStoryRelations(Story $story): void
    {
        try {
            StoryReaction::query()->where('story_id', $story->id)->delete();
        } catch (\Throwable $e) {
            // Table may be missing in older installs.
        }
        try {
            StoryReply::query()->where('story_id', $story->id)->delete();
        } catch (\Throwable $e) {
            // ignore
        }
        try {
            StoryView::query()->where('story_id', $story->id)->delete();
        } catch (\Throwable $e) {
            // ignore
        }
    }

    public function updateCaption(Request $request, string $id): JsonResponse
    {
        $story = $this->ownedScheduledStory($id);
        if (! $story) {
            return response()->json(['error' => 'Scheduled Short not found'], 404);
        }

        $validator = Validator::make($request->all(), [
            'text' => 'nullable|string|max:500',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $text = trim((string) $request->input('text', ''));
        $story->text = $text !== '' ? $text : null;
        $stickers = is_array($story->stickers) ? $story->stickers : [];
        foreach ($stickers as &$sticker) {
            $category = $sticker['sticker']['category'] ?? $sticker['category'] ?? null;
            if ($category !== 'Text') {
                continue;
            }
            $sticker['textContent'] = $text;
            if (isset($sticker['sticker']) && is_array($sticker['sticker'])) {
                $sticker['sticker']['name'] = $text;
            }
        }
        unset($sticker);
        $story->stickers = $stickers;
        $story->save();

        return response()->json($this->presentStory($story->fresh(), false));
    }

    private function ownedScheduledStory(string $id): ?Story
    {
        $user = Auth::user();
        if (! $user) {
            return null;
        }

        return Story::query()
            ->where('user_id', $user->id)
            ->where('status', 'scheduled')
            ->find($id);
    }

    private function publishDueContent(): void
    {
        try {
            app(PublishScheduledContent::class)->publishDue();
        } catch (\Throwable $e) {
            \Log::warning('stories publish scheduled failed', ['error' => $e->getMessage()]);
        }
    }

    private function storyIsPubliclyLive(Story $story): bool
    {
        return ($story->status ?: 'published') === 'published' && ! $story->isExpired();
    }

    /**
     * View a story (increment view count)
     */
    public function view(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:stories,id'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $userId = Auth::id() ?: $request->user()?->id;
        if (empty($userId)) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $story = Story::findOrFail($id);

        if (! $this->storyIsPubliclyLive($story)) {
            return response()->json(['error' => 'Story has expired'], 400);
        }

        // Opening your own story is not activity for Insights.
        if ((string) $story->user_id === (string) $userId) {
            return response()->json(['success' => true]);
        }

        DB::transaction(function () use ($userId, $story) {
            StoryView::firstOrCreate(
                [
                    'story_id' => $story->id,
                    'user_id' => $userId,
                ],
                [
                    'user_id' => $userId,
                ]
            );

            $story->increment('views_count');
        });

        return response()->json(['success' => true]);
    }

    /**
     * Owner insights for every active story (inbox Insights tab).
     */
    public function ownerInsights(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $stories = Story::query()
            ->where('user_id', $user->id)
            ->active()
            ->published()
            ->with([
                'views' => function ($q) use ($user) {
                    $q->whereNotNull('user_id')
                        ->where('user_id', '!=', $user->id)
                        ->with('user:id,username,handle,display_name,avatar_url')
                        ->orderByDesc('created_at');
                },
                'reactions.user:id,handle,username,display_name,avatar_url',
                'replies.user:id,handle,username,display_name,avatar_url',
            ])
            ->orderByDesc('created_at')
            ->get();

        $ownerHandle = mb_strtolower((string) $user->handle);

        $insights = $stories->map(function (Story $story) use ($ownerHandle, $user) {
            $viewers = $this->presentViewers($story);
            $reactions = $story->reactions
                ->filter(function ($reaction) use ($ownerHandle, $user) {
                    if ((string) ($reaction->user_id ?? '') === (string) $user->id) {
                        return false;
                    }
                    $handle = mb_strtolower((string) ($reaction->user?->handle ?? $reaction->user_handle ?? ''));
                    return $handle !== '' && $handle !== $ownerHandle;
                })
                ->map(function ($reaction) {
                    return [
                        'userHandle' => $reaction->user?->handle ?: $reaction->user_handle,
                        'emoji' => $reaction->emoji,
                        'createdAt' => $reaction->created_at ? ((int) $reaction->created_at->getTimestamp() * 1000) : null,
                    ];
                })
                ->values();
            $replies = $story->replies
                ->filter(function ($reply) use ($ownerHandle, $user) {
                    if ((string) ($reply->user_id ?? '') === (string) $user->id) {
                        return false;
                    }
                    $handle = mb_strtolower((string) ($reply->user?->handle ?? $reply->user_handle ?? ''));
                    return $handle !== '' && $handle !== $ownerHandle;
                })
                ->map(function ($reply) {
                    return [
                        'userHandle' => $reply->user?->handle ?: $reply->user_handle,
                        'text' => $reply->text,
                        'createdAt' => $reply->created_at ? ((int) $reply->created_at->getTimestamp() * 1000) : null,
                    ];
                })
                ->values();

            return [
                'story_id' => $story->id,
                'media_url' => $this->publicMediaUrl($story->media_url),
                'media_type' => $story->media_type,
                'text' => $story->text,
                'created_at' => optional($story->created_at)?->toIso8601String(),
                'views' => count($viewers),
                'unique_viewers' => $this->uniqueViewerCount($story),
                'viewers' => $viewers,
                'viewer_handles' => collect($viewers)->pluck('handle')->filter()->values()->all(),
                'reactions' => $reactions,
                'replies' => $replies,
            ];
        })->filter(function (array $row) {
            $reactions = $row['reactions'] ?? [];
            $replies = $row['replies'] ?? [];

            return count($row['viewer_handles'] ?? []) > 0
                || (is_countable($reactions) && count($reactions) > 0)
                || (is_countable($replies) && count($replies) > 0);
        })->values();

        return response()->json(['insights' => $insights]);
    }

    /**
     * Identified viewers for a single story the authenticated owner opened.
     */
    public function insights(Request $request, string $id): JsonResponse
    {
        $userId = Auth::id() ?: $request->user()?->id;
        if (empty($userId)) {
            return response()->json(['error' => 'Unauthenticated'], 401);
        }

        $story = Story::findOrFail($id);
        if ($story->user_id !== $userId) {
            return response()->json(['error' => 'Forbidden'], 403);
        }

        $views = $story->views()
            ->whereNotNull('user_id')
            ->with('user:id,username,handle,display_name,avatar_url')
            ->orderByDesc('created_at')
            ->get();
        $story->setRelation('views', $views);

        $viewers = $this->presentViewers($story);

        return response()->json([
            'story_id' => $story->id,
            'views_count' => (int) $story->views_count,
            'unique_viewers' => $this->uniqueViewerCount($story),
            'viewers' => $viewers,
            'viewer_handles' => collect($viewers)->pluck('handle')->filter()->values()->all(),
        ]);
    }

    /**
     * Add reaction to story
     */
    public function addReaction(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['id' => $id]), [
            'id' => 'required|uuid|exists:stories,id',
            'emoji' => 'required|string|max:10'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $story = Story::findOrFail($id);

        if (! $this->storyIsPubliclyLive($story)) {
            return response()->json(['error' => 'Story has expired'], 400);
        }

        $reaction = DB::transaction(function () use ($user, $story, $request) {
            // Check if user already reacted
            $existingReaction = StoryReaction::where('story_id', $story->id)
                ->where('user_id', $user->id)
                ->first();

            if ($existingReaction) {
                // Update existing reaction
                $existingReaction->update(['emoji' => $request->emoji]);
                return $existingReaction;
            } else {
                // Create new reaction
                return StoryReaction::create([
                    'story_id' => $story->id,
                    'user_id' => $user->id,
                    'user_handle' => $user->handle,
                    'emoji' => $request->emoji,
                ]);
            }
        });

        return response()->json($reaction, 201);
    }

    /**
     * Add reply to story
     */
    public function addReply(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['id' => $id]), [
            'id' => 'required|uuid|exists:stories,id',
            'text' => 'required|string|min:1|max:500'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $story = Story::findOrFail($id);

        if (! $this->storyIsPubliclyLive($story)) {
            return response()->json(['error' => 'Story has expired'], 400);
        }

        $reply = DB::transaction(function () use ($user, $story, $request) {
            return StoryReply::create([
                'story_id' => $story->id,
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'text' => $request->text,
            ]);
        });

        return response()->json($reply, 201);
    }

    private function decodeStoryCursor(?string $cursor): array
    {
        $cursorValue = trim((string) ($cursor ?? ''));
        if ($cursorValue === '') {
            return ['created_at' => null, 'id' => null];
        }

        $encoded = strtr($cursorValue, '-_', '+/');
        $padding = strlen($encoded) % 4;
        if ($padding > 0) {
            $encoded .= str_repeat('=', 4 - $padding);
        }
        $decoded = base64_decode($encoded, true);
        if ($decoded === false || !str_contains($decoded, '|')) {
            return ['created_at' => null, 'id' => null];
        }

        [$createdAtRaw, $id] = explode('|', $decoded, 2);
        if (!$id || !Str::isUuid($id)) {
            return ['created_at' => null, 'id' => null];
        }

        try {
            $createdAt = Carbon::parse($createdAtRaw)->toDateTimeString();
        } catch (\Throwable $e) {
            return ['created_at' => null, 'id' => null];
        }

        return ['created_at' => $createdAt, 'id' => $id];
    }

    /**
     * Client payload: public media URLs, no device-local file:// posters, viewer flags.
     *
     * @return array<string, mixed>
     */
    /**
     * @return array<string, true>
     */
    private function viewerFollowingIdSet(?User $viewer, mixed $userIdParam): array
    {
        $viewerId = $viewer instanceof User ? (string) $viewer->id : (string) ($userIdParam ?? '');
        if ($viewerId === '') {
            return [];
        }

        $ids = app(StoryService::class)->acceptedFollowingIds($viewerId);

        return array_fill_keys($ids, true);
    }

    /**
     * @param  array<string, true>  $followingIds
     */
    private function presentStory(Story $story, bool $hasViewer, bool $includeViewers = false, array $followingIds = []): array
    {
        $this->ensureStoryPublicMedia($story);
        $this->ensureStoryLinkPreview($story);

        $storyData = $story->toArray();
        unset($storyData['views']);
        $storyData['media_url'] = $this->publicMediaUrl($story->media_url);
        $storyData['video_poster_url'] = $this->publicMediaUrl($story->video_poster_url);
        if (empty($storyData['user_handle']) && $story->relationLoaded('user')) {
            $storyData['user_handle'] = $story->user?->handle;
        }
        $authorId = (string) $story->user_id;
        $storyData['is_following'] = $authorId !== '' && isset($followingIds[$authorId]);

        if ($hasViewer) {
            $attrs = $story->getAttributes();
            $storyData['has_viewed'] = array_key_exists('has_viewed', $attrs)
                ? (bool) $attrs['has_viewed']
                : false;
            $storyData['user_reaction'] = $story->relationLoaded('reactions')
                ? optional($story->reactions->first())->emoji
                : null;
        } else {
            $storyData['has_viewed'] = false;
            $storyData['user_reaction'] = null;
        }

        if ($includeViewers) {
            $viewers = $this->presentViewers($story);
            $storyData['viewers'] = $viewers;
            $storyData['viewer_handles'] = collect($viewers)->pluck('handle')->filter()->values()->all();
            $storyData['unique_viewers'] = $this->uniqueViewerCount($story);
        }

        // Flat preview_* aliases so clients can read title/image without digging into JSON.
        // Rewrite proxied thumbs onto this request host (LAN phones cannot load localhost).
        $preview = is_array($storyData['link_preview'] ?? null) ? $storyData['link_preview'] : null;
        if (is_array($preview)) {
            $thumb = $preview['image_url'] ?? $preview['thumbnail_url'] ?? null;
            if (is_string($thumb) && $thumb !== '') {
                $rewritten = $this->publicMediaUrl($thumb);
                if (is_string($rewritten) && $rewritten !== '') {
                    $preview['image_url'] = $rewritten;
                    $preview['thumbnail_url'] = $rewritten;
                    $storyData['link_preview'] = $preview;
                    $thumb = $rewritten;
                }
            }
            $storyData['preview_title'] = $preview['title'] ?? null;
            $storyData['preview_description'] = $preview['description'] ?? null;
            $storyData['preview_image'] = $thumb;
            $storyData['preview_site_name'] = $preview['site_name'] ?? $preview['source'] ?? null;
            $storyData['preview_url'] = $preview['url'] ?? null;
        }

        return $storyData;
    }

    /**
     * Older / sparse link Shorts may lack a real thumbnail — resolve once (cached) and
     * persist so the next open paints the card that create already showed.
     */
    private function ensureStoryLinkPreview(Story $story): void
    {
        $service = app(LinkPreviewService::class);
        $existing = is_array($story->link_preview) ? $story->link_preview : null;
        if (is_array($existing) && ! $service->previewNeedsEnrichment($existing)) {
            return;
        }

        $text = trim((string) ($story->text ?? ''));
        $fromPreviewUrl = is_array($existing) ? trim((string) ($existing['url'] ?? '')) : '';
        if ($text === '' && $fromPreviewUrl === '') {
            return;
        }
        if ($text === '' || ! preg_match('/https?:\/\//i', $text)) {
            if ($fromPreviewUrl === '' || ! preg_match('/https?:\/\//i', $fromPreviewUrl)) {
                return;
            }
            $text = $fromPreviewUrl;
        }

        try {
            $resolved = $service->previewFromText($text);
            if ($resolved === null) {
                return;
            }
            $payload = $service->toClientPayload($resolved);
            // Don't replace a richer stored card with a weaker scrape.
            if (is_array($existing) && ! empty($existing['image_url']) && empty($payload['image_url'])) {
                return;
            }
            $story->link_preview = $payload;
            $story->saveQuietly();
        } catch (\Throwable $e) {
            \Log::info('stories.present link_preview_backfill_failed', [
                'story_id' => $story->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function presentViewers(Story $story): array
    {
        if (! $story->relationLoaded('views')) {
            $story->load([
                'views' => function ($q) {
                    $q->whereNotNull('user_id')
                        ->with('user:id,username,handle,display_name,avatar_url')
                        ->orderByDesc('created_at');
                },
            ]);
        } else {
            $story->loadMissing('views.user:id,username,handle,display_name,avatar_url');
        }

        return $story->views
            ->filter(function (StoryView $view) use ($story) {
                return filled($view->user_id)
                    && (string) $view->user_id !== (string) $story->user_id
                    && $view->user;
            })
            ->unique('user_id')
            ->values()
            ->map(function (StoryView $view) {
                $user = $view->user;
                $handle = $user->handle ?: $user->username;
                return [
                    'user_id' => $user->id,
                    'username' => $user->username ?: $handle,
                    'name' => $user->display_name ?: $user->username ?: $handle,
                    'handle' => $handle,
                    'avatar_url' => $user->avatar_url,
                    'viewed_at' => optional($view->created_at)?->toIso8601String(),
                ];
            })
            ->all();
    }

    private function uniqueViewerCount(Story $story): int
    {
        return (int) DB::table('story_views')
            ->where('story_id', $story->id)
            ->whereNotNull('user_id')
            ->where('user_id', '!=', $story->user_id)
            ->selectRaw('COUNT(DISTINCT user_id) as aggregate')
            ->value('aggregate');
    }

    private function ensureStoryPublicMedia(Story $story): void
    {
        $dirty = false;
        if ($this->isDeviceLocalUri($story->video_poster_url)) {
            $story->video_poster_url = null;
            $dirty = true;
        }
        if ($this->isDeviceLocalUri($story->media_url)) {
            $story->media_url = null;
            $dirty = true;
        }
        if ($dirty) {
            $story->save();
        }

        $isVideo = ($story->media_type === 'video')
            || (is_string($story->media_url) && preg_match('/\.(mp4|mov|m4v|webm)(\?|$)/i', $story->media_url));
        if (! $isVideo) {
            return;
        }

        $poster = is_string($story->video_poster_url) ? trim($story->video_poster_url) : '';
        if ($poster !== '' && preg_match('#^https?://#i', $poster)) {
            return;
        }

        app(VideoThumbnailService::class)->ensureForStory($story);
        $story->refresh();
    }

    private function isDeviceLocalUri(?string $url): bool
    {
        $raw = strtolower(trim((string) $url));
        if ($raw === '') {
            return false;
        }

        return str_starts_with($raw, 'file:')
            || str_starts_with($raw, 'content:')
            || str_starts_with($raw, 'blob:')
            || str_starts_with($raw, 'ph:');
    }

    private function publicMediaUrl(?string $url): ?string
    {
        if ($this->isDeviceLocalUri($url)) {
            return null;
        }

        return PublicMediaUrl::forClient($url);
    }

    private function encodeStoryCursor($createdAt, string $id): string
    {
        $createdAtString = $createdAt instanceof \DateTimeInterface
            ? $createdAt->format('Y-m-d H:i:s')
            : Carbon::parse((string) $createdAt)->format('Y-m-d H:i:s');
        return rtrim(strtr(base64_encode($createdAtString . '|' . $id), '+/', '-_'), '=');
    }
}

