<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ProfilePostSubscription;
use App\Models\User;
use App\Models\Notification;
use App\Services\BoostAnalyticsService;
use App\Services\ProfileViewService;
use App\Services\PublishScheduledContent;
use App\Services\StoryService;
use App\Services\VideoThumbnailService;
use App\Support\PublicMediaUrl;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class UserController extends Controller
{
    /**
     * Check if the given user (by handle) follows the current viewer. Used for mutual-follow DM icon.
     * GET /api/users/check-follows-me?handle=Ava@galway
     */
    public function checkFollowsMe(Request $request): JsonResponse
    {
        $validator = Validator::make($request->query(), [
            'handle' => 'required|string',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }
        $handle = $request->query('handle');
        $other = User::findByHandle(is_string($handle) ? $handle : null);
        $viewer = Auth::user();
        if (!$viewer || !$other) {
            return response()->json(['follows_me' => false]);
        }
        $followsMe = DB::table('user_follows')
            ->where('follower_id', $other->id)
            ->where('following_id', $viewer->id)
            ->where('status', 'accepted')
            ->exists();
        return response()->json(['follows_me' => $followsMe]);
    }

    /**
     * Locked payload for a private account the viewer does not follow.
     */
    private function privateProfileDenied(User $user, ?User $viewer): ?JsonResponse
    {
        if (! $user->is_private) {
            return null;
        }
        if ($viewer instanceof User && $user->canViewProfile($viewer)) {
            return null;
        }

        $pending = $viewer instanceof User
            ? DB::table('user_follows')
                ->where('follower_id', $viewer->id)
                ->where('following_id', $user->id)
                ->where('status', 'pending')
                ->exists()
            : false;

        return response()->json([
            'error' => 'Profile is private',
            'is_private' => true,
            'can_view' => false,
            'requires_follow' => true,
            'has_pending_request' => $pending,
            'handle' => $user->handle,
            'display_name' => $user->display_name,
            'avatar_url' => $user->avatar_url,
        ], 403);
    }

    /**
     * Get user profile + first page of posts.
     * Identifier may be handle (case-insensitive, optional @) or user UUID.
     */
    public function show(Request $request, string $handle): JsonResponse
    {
        $user = $this->resolveProfileUser($handle);
        if (!$user) {
            return response()->json(['error' => 'User not found'], 404);
        }

        $viewer = Auth::user() ?: $this->resolveViewer($request);
        if ($denied = $this->privateProfileDenied($user, $viewer instanceof User ? $viewer : null)) {
            return $denied;
        }

        $this->publishDueContent();
        $page = $this->paginateProfilePosts($request, $user, $viewer instanceof User ? $viewer : null);

        // Pagination reuses this endpoint with postsCursor — do not count those as visits.
        $isInitialProfileOpen = !$request->filled('postsCursor');
        if ($isInitialProfileOpen && $viewer instanceof User && $viewer->id !== $user->id) {
            $sourcePostId = (string) $request->get('sourcePostId', '');
            try {
                BoostAnalyticsService::recordProfileVisitForUser(
                    (string) $user->id,
                    (string) $viewer->id,
                    Str::isUuid($sourcePostId) ? $sourcePostId : null
                );
            } catch (\Throwable $e) {
                \Log::warning('profile visit analytics skipped', ['error' => $e->getMessage()]);
            }
            try {
                app(ProfileViewService::class)->recordIfEnabled($viewer, $user);
            } catch (\Throwable $e) {
                \Log::warning('profile view history skipped', ['error' => $e->getMessage()]);
            }
        }

        $userData = app(\App\Services\UserPlacePostService::class)->attachCovers($user->toApiArray(), $user);
        foreach (['profile_background_url', 'avatar_url'] as $mediaKey) {
            if (isset($userData[$mediaKey]) && is_string($userData[$mediaKey]) && $userData[$mediaKey] !== '') {
                $userData[$mediaKey] = PublicMediaUrl::forClient($userData[$mediaKey]) ?? $userData[$mediaKey];
            }
        }
        // Counts are also denormalized on the row; recompute from the follow graph so every
        // surface (header, Audience card, connections modal) agrees and stale columns self-heal.
        $liveCounts = $user->syncLiveAudienceCounts();
        $userData['followers_count'] = $liveCounts['followers'];
        $userData['following_count'] = $liveCounts['following'];
        $viewerId = $viewer instanceof User ? $viewer->id : null;
        $userData['is_following'] = $viewerId
            ? DB::table('user_follows')
                ->where('follower_id', $viewerId)
                ->where('following_id', $user->id)
                ->where('status', 'accepted')
                ->exists()
            : false;
        $userData['has_pending_request'] = $viewerId
            ? DB::table('user_follows')
                ->where('follower_id', $viewerId)
                ->where('following_id', $user->id)
                ->where('status', 'pending')
                ->exists()
            : false;
        $userData['posts'] = $page['posts'];
        $userData['postsNextCursor'] = $page['postsNextCursor'];
        $userData['postsHasMore'] = $page['postsHasMore'];
        $userData['posts_count'] = $page['posts_count'];
        $userData['can_view'] = true;
        $userData['likes_count'] = (int) $user->posts()->sum('likes_count');
        $userData['views_count'] = (int) $user->posts()->sum('views_count');
        $userData['stats'] = [
            'likes' => $userData['likes_count'],
            'likes_count' => $userData['likes_count'],
            'views' => $userData['views_count'],
            'views_count' => $userData['views_count'],
            'followers' => (int) ($userData['followers_count'] ?? 0),
            'following' => (int) ($userData['following_count'] ?? 0),
        ];

        return response()->json($userData);
    }

    /**
     * GET /api/users/{id}/posts — profile grid. {id} is handle or user UUID.
     * Query: tab=all|videos|photos|text|reclips, postsLimit, postsCursor, userId (viewer).
     */
    public function posts(Request $request, string $handle): JsonResponse
    {
        $user = $this->resolveProfileUser($handle);
        if (!$user) {
            return response()->json(['error' => 'User not found'], 404);
        }

        $viewer = Auth::user() ?: $this->resolveViewer($request);
        if ($denied = $this->privateProfileDenied($user, $viewer instanceof User ? $viewer : null)) {
            return $denied;
        }

        $this->publishDueContent();

        return response()->json($this->paginateProfilePosts(
            $request,
            $user,
            $viewer instanceof User ? $viewer : null
        ));
    }

    /**
     * Follow/Unfollow user
     * Handle is resolved case-insensitively so "bob@cork" and "Bob@Cork" both work.
     */
    public function toggleFollow(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make(['handle' => $handle], [
            'handle' => 'required|string'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $follower = Auth::user();
        $following = User::whereRaw('LOWER(handle) = ?', [strtolower($handle)])->first();

        if (!$following) {
            return response()->json(['error' => 'User not found'], 404);
        }

        if ($follower->id === $following->id) {
            return response()->json(['error' => 'Cannot follow yourself'], 400);
        }

        $result = DB::transaction(function () use ($follower, $following) {
            // Check if there's an existing follow relationship (accepted or pending)
            $existingFollow = DB::table('user_follows')
                ->where('follower_id', $follower->id)
                ->where('following_id', $following->id)
                ->first();

            if ($existingFollow) {
                // Unfollow (remove regardless of status)
                DB::table('user_follows')
                    ->where('follower_id', $follower->id)
                    ->where('following_id', $following->id)
                    ->delete();

                if ($existingFollow->status === 'pending') {
                    Notification::where('user_id', $following->id)
                        ->where('type', 'follow_request')
                        ->whereRaw('LOWER(from_handle) = ?', [strtolower((string) $follower->handle)])
                        ->delete();
                }
                
                // Only decrement counts if it was accepted
                if ($existingFollow->status === 'accepted') {
                    $follower->decrement('following_count');
                    $following->decrement('followers_count');
                }
                
                ProfilePostSubscription::query()
                    ->where('subscriber_id', $follower->id)
                    ->where('creator_id', $following->id)
                    ->delete();

                return ['following' => false, 'status' => 'unfollowed'];
            } else {
                // Check if profile is private
                if ($following->is_private) {
                    // Create pending follow request + live FCM
                    DB::table('user_follows')->insert([
                        'follower_id' => $follower->id,
                        'following_id' => $following->id,
                        'status' => 'pending',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);

                    (new \App\Services\InteractionPushService)->notifyFollowRequest($follower, $following);

                    return ['following' => false, 'status' => 'pending', 'message' => 'Follow request sent'];
                } else {
                    // Public profile - follow immediately
                    DB::table('user_follows')->insert([
                        'follower_id' => $follower->id,
                        'following_id' => $following->id,
                        'status' => 'accepted',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                    
                    $follower->increment('following_count');
                    $following->increment('followers_count');

                    (new \App\Services\InteractionPushService)->notifyFollow($follower, $following);
                    
                    return ['following' => true, 'status' => 'accepted'];
                }
            }
        });

        StoryService::forgetRailCacheForUser((string) $follower->id);

        return response()->json($result);
    }

    /**
     * Remove someone from the signed-in user's followers.
     */
    public function removeFollower(Request $request, string $handle): JsonResponse
    {
        $owner = Auth::user();
        if (! $owner) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }
        $follower = User::whereRaw('LOWER(handle) = ?', [strtolower($handle)])->first();
        if (! $follower) {
            return response()->json(['error' => 'User not found'], 404);
        }
        if ($owner->id === $follower->id) {
            return response()->json(['error' => 'Cannot remove yourself'], 400);
        }

        $removed = DB::transaction(function () use ($owner, $follower) {
            $existing = DB::table('user_follows')
                ->where('follower_id', $follower->id)
                ->where('following_id', $owner->id)
                ->where('status', 'accepted')
                ->first();
            if (! $existing) {
                return false;
            }
            DB::table('user_follows')
                ->where('follower_id', $follower->id)
                ->where('following_id', $owner->id)
                ->delete();
            if ((int) $owner->followers_count > 0) {
                $owner->decrement('followers_count');
            }
            if ((int) $follower->following_count > 0) {
                $follower->decrement('following_count');
            }

            return true;
        });

        if (! $removed) {
            return response()->json(['error' => 'Follower not found'], 404);
        }

        StoryService::forgetRailCacheForUser((string) $owner->id);
        StoryService::forgetRailCacheForUser((string) $follower->id);

        return response()->json(['removed' => true]);
    }

    /**
     * Get user's followers
     */
    public function followers(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make(['handle' => $handle], [
            'handle' => 'required|string'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        // Resolve case-insensitively (like show()/posts()) so a handle with different casing
        // never 400s the client into a stale local-state fallback.
        $user = $this->resolveProfileUser($handle);
        if (!$user) {
            return response()->json(['error' => 'User not found'], 404);
        }
        $cursorState = $this->decodeConnectionsCursor((string) $request->get('cursor', ''));
        $limit = (int) $request->get('limit', 20);

        $query = $user->followers()
            ->select('users.id', 'users.username', 'users.display_name', 'users.handle', 'users.avatar_url', 'users.bio', 'user_follows.created_at as followed_at')
            ->orderBy('user_follows.created_at', 'desc')
            ->orderBy('users.id', 'desc');

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('user_follows.created_at', '<', $cursorState['created_at'])
                    ->orWhere(function ($q2) use ($cursorState) {
                        $q2->where('user_follows.created_at', '=', $cursorState['created_at'])
                            ->where('users.id', '<', $cursorState['id']);
                    });
            });
        }

        $followers = $query->limit($limit)->get();
        $viewer = Auth::user();
        $this->attachIsFollowingByMe($followers, $viewer instanceof User ? $viewer : null);

        $last = $followers->last();
        $nextCursor = null;
        if ($followers->count() === $limit && $last) {
            $nextCursor = $this->encodeConnectionsCursor((string) $last->followed_at, (string) $last->id);
        }

        return response()->json([
            'items' => $followers,
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null
        ]);
    }

    /**
     * Toggle profile privacy
     */
    public function togglePrivacy(Request $request): JsonResponse
    {
        $user = Auth::user();
        $user->is_private = !$user->is_private;
        $user->save();

        return response()->json([
            'is_private' => $user->is_private,
            'message' => $user->is_private ? 'Profile set to private' : 'Profile set to public'
        ]);
    }

    /**
     * Accept follow request
     */
    public function acceptFollowRequest(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make(['handle' => $handle], [
            'handle' => 'required|string'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $requester = User::whereRaw('LOWER(handle) = ?', [strtolower($handle)])->first();
        if (! $requester) {
            return response()->json(['error' => 'User not found'], 404);
        }

        $result = DB::transaction(function () use ($user, $requester) {
            $followRequest = DB::table('user_follows')
                ->where('follower_id', $requester->id)
                ->where('following_id', $user->id)
                ->where('status', 'pending')
                ->first();

            if (! $followRequest) {
                $alreadyAccepted = DB::table('user_follows')
                    ->where('follower_id', $requester->id)
                    ->where('following_id', $user->id)
                    ->where('status', 'accepted')
                    ->exists();

                if ($alreadyAccepted) {
                    Notification::where('user_id', $user->id)
                        ->where('type', 'follow_request')
                        ->whereRaw('LOWER(from_handle) = ?', [strtolower((string) $requester->handle)])
                        ->delete();

                    return ['status' => 'accepted', 'message' => 'Already following'];
                }

                return ['error' => 'Follow request not found'];
            }

            // Update status to accepted
            DB::table('user_follows')
                ->where('follower_id', $requester->id)
                ->where('following_id', $user->id)
                ->update(['status' => 'accepted', 'updated_at' => now()]);

            // Update counts
            $requester->increment('following_count');
            $user->increment('followers_count');

            // Delete the notification
            Notification::where('user_id', $user->id)
                ->where('type', 'follow_request')
                ->whereRaw('LOWER(from_handle) = ?', [strtolower((string) $requester->handle)])
                ->delete();

            return ['status' => 'accepted', 'message' => 'Follow request accepted'];
        });

        if (isset($result['error'])) {
            return response()->json($result, 404);
        }

        StoryService::forgetRailCacheForUser((string) $requester->id);
        if (($result['message'] ?? '') !== 'Already following') {
            (new \App\Services\InteractionPushService)->notifyFollowDecision($user, $requester, true);
        }

        return response()->json($result);
    }

    /**
     * Deny follow request
     */
    public function denyFollowRequest(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make(['handle' => $handle], [
            'handle' => 'required|string'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $requester = User::whereRaw('LOWER(handle) = ?', [strtolower($handle)])->first();
        if (! $requester) {
            return response()->json(['error' => 'User not found'], 404);
        }

        $result = DB::transaction(function () use ($user, $requester) {
            $followRequest = DB::table('user_follows')
                ->where('follower_id', $requester->id)
                ->where('following_id', $user->id)
                ->where('status', 'pending')
                ->first();

            if (!$followRequest) {
                return ['error' => 'Follow request not found'];
            }

            // Delete the follow request
            DB::table('user_follows')
                ->where('follower_id', $requester->id)
                ->where('following_id', $user->id)
                ->delete();

            // Delete the notification
            Notification::where('user_id', $user->id)
                ->where('type', 'follow_request')
                ->whereRaw('LOWER(from_handle) = ?', [strtolower((string) $requester->handle)])
                ->delete();

            return ['status' => 'denied', 'message' => 'Follow request denied'];
        });

        if (isset($result['error'])) {
            return response()->json($result, 404);
        }

        StoryService::forgetRailCacheForUser((string) $requester->id);
        (new \App\Services\InteractionPushService)->notifyFollowDecision($user, $requester, false);

        return response()->json($result);
    }

    /**
     * Get user's following
     */
    public function following(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make(['handle' => $handle], [
            'handle' => 'required|string'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        // Resolve case-insensitively (like show()/posts()) so a handle with different casing
        // never 400s the client into a stale local-state fallback.
        $user = $this->resolveProfileUser($handle);
        if (!$user) {
            return response()->json(['error' => 'User not found'], 404);
        }
        $cursorState = $this->decodeConnectionsCursor((string) $request->get('cursor', ''));
        $limit = (int) $request->get('limit', 20);

        $query = $user->following()
            ->select('users.id', 'users.username', 'users.display_name', 'users.handle', 'users.avatar_url', 'users.bio', 'user_follows.created_at as followed_at')
            ->orderBy('user_follows.created_at', 'desc')
            ->orderBy('users.id', 'desc');

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('user_follows.created_at', '<', $cursorState['created_at'])
                    ->orWhere(function ($q2) use ($cursorState) {
                        $q2->where('user_follows.created_at', '=', $cursorState['created_at'])
                            ->where('users.id', '<', $cursorState['id']);
                    });
            });
        }

        $following = $query->limit($limit)->get();
        $viewer = Auth::user();
        $this->attachIsFollowingByMe($following, $viewer instanceof User ? $viewer : null);

        $last = $following->last();
        $nextCursor = null;
        if ($following->count() === $limit && $last) {
            $nextCursor = $this->encodeConnectionsCursor((string) $last->followed_at, (string) $last->id);
        }

        return response()->json([
            'items' => $following,
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null
        ]);
    }

    /**
     * Resolve profile owner by UUID or handle (case-insensitive, optional leading @).
     */
    private function resolveProfileUser(string $identifier): ?User
    {
        $raw = urldecode(trim($identifier));
        if ($raw === '') {
            return null;
        }

        if (Str::isUuid($raw)) {
            $byId = User::find($raw);
            if ($byId) {
                return $byId;
            }
        }

        $withoutAt = ltrim($raw, '@');
        $withAt = '@' . $withoutAt;
        $candidates = array_values(array_unique(array_filter([$raw, $withoutAt, $withAt])));

        foreach ($candidates as $handle) {
            $user = User::whereRaw('LOWER(handle) = ?', [mb_strtolower($handle)])->first();
            if ($user) {
                return $user;
            }
        }

        return null;
    }

    private function resolveViewer(Request $request): ?User
    {
        $viewer = Auth::user();
        if ($viewer instanceof User) {
            return $viewer;
        }
        $userId = (string) $request->get('userId', '');
        if ($userId !== '' && Str::isUuid($userId)) {
            return User::find($userId);
        }
        return null;
    }

    /**
     * Annotate a page of users with whether the viewer follows each of them.
     *
     * Connection lists must reflect the server follow graph (not client-local state) so the
     * Follow/Following button matches reality after refresh / on another device.
     */
    private function attachIsFollowingByMe($users, ?User $viewer): void
    {
        if (!$viewer || $users->isEmpty()) {
            foreach ($users as $u) {
                $u->setAttribute('is_following_by_me', false);
            }
            return;
        }

        $ids = $users->pluck('id')->filter()->all();
        $followed = DB::table('user_follows')
            ->where('follower_id', $viewer->id)
            ->whereIn('following_id', $ids)
            ->where('status', 'accepted')
            ->pluck('following_id')
            ->all();
        $followedSet = array_flip($followed);

        foreach ($users as $u) {
            $u->setAttribute('is_following_by_me', isset($followedSet[$u->id]));
        }
    }

    /**
     * Indexed user_id query + eager-loaded author. Media lives on the post row (media_url / media_items).
     *
     * @return array{posts: \Illuminate\Support\Collection, postsNextCursor: ?string, postsHasMore: bool, posts_count: int, likes_count: int, views_count: int, stats: array{likes: int, views: int, followers: int, following: int}}
     */
    private function publishDueContent(): void
    {
        try {
            app(PublishScheduledContent::class)->publishDue();
        } catch (\Throwable $e) {
            \Log::warning('profile publish scheduled failed', ['error' => $e->getMessage()]);
        }
    }

    private function paginateProfilePosts(Request $request, User $user, ?User $viewer): array
    {
        $postsLimit = max(1, min((int) $request->get('postsLimit', 20), 50));
        $postsCursor = $this->decodePostsCursor((string) $request->get('postsCursor', ''));
        $tab = strtolower(trim((string) $request->get('tab', 'all')));
        if (!in_array($tab, ['all', 'videos', 'photos', 'text', 'reclips'], true)) {
            $tab = 'all';
        }
        $isReclipsTab = $tab === 'reclips';

        $query = \App\Models\Post::query();
        if ($isReclipsTab) {
            // Profile reclips are the original posts this user saved via post_reclips.
            $query
                ->join('post_reclips', function ($join) use ($user) {
                    $join->on('post_reclips.post_id', '=', 'posts.id')
                        ->where('post_reclips.user_id', '=', $user->id);
                })
                ->where('posts.status', 'published');
        } else {
            $query
                ->where('posts.user_id', $user->id)
                ->notReclipped()
                ->published();
        }

        $query
            ->with([
                'user:id,handle,display_name,username,avatar_url,location_local,location_regional,location_national',
            ])
            ->withCount(\App\Models\Post::engagementWithCounts())
            ->select([
                'posts.id',
                'posts.user_id',
                'posts.user_handle',
                'posts.text_content',
                'posts.media_url',
                'posts.media_type',
                'posts.thumbnail_url',
                'posts.location_label',
                'posts.venue',
                'posts.landmark',
                'posts.social_format',
                'posts.tags',
                'posts.likes_count',
                'posts.views_count',
                'posts.comments_count',
                'posts.shares_count',
                'posts.reclips_count',
                'posts.is_reclipped',
                'posts.original_post_id',
                'posts.original_user_handle',
                'posts.reclipped_by',
                'posts.banner_text',
                'posts.stickers',
                'posts.template_id',
                'posts.media_items',
                'posts.caption',
                'posts.image_text',
                'posts.text_style',
                'posts.card_style',
                'posts.video_captions_enabled',
                'posts.video_caption_text',
                'posts.subtitles_enabled',
                'posts.subtitle_text',
                'posts.created_at',
                'posts.updated_at',
            ]);

        if ($isReclipsTab) {
            $query
                ->addSelect('post_reclips.created_at as reclipped_at')
                ->orderBy('post_reclips.created_at', 'desc')
                ->orderBy('posts.id', 'desc');
        } else {
            $query
                ->orderBy('posts.created_at', 'desc')
                ->orderBy('posts.id', 'desc');
            $this->applyProfilePostsTab($query, $tab);
        }

        if ($postsCursor['created_at'] && $postsCursor['id']) {
            $cursorColumn = $isReclipsTab ? 'post_reclips.created_at' : 'posts.created_at';
            $query->where(function ($q) use ($postsCursor, $cursorColumn) {
                $q->where($cursorColumn, '<', $postsCursor['created_at'])
                    ->orWhere(function ($q2) use ($postsCursor, $cursorColumn) {
                        $q2->where($cursorColumn, '=', $postsCursor['created_at'])
                            ->where('posts.id', '<', $postsCursor['id']);
                    });
            });
        }

        $viewerId = $viewer?->id;
        if ($viewerId) {
            $query->withExists([
                'likes as user_liked' => function ($q) use ($viewerId) {
                    $q->where('users.id', $viewerId);
                },
                'bookmarks as is_bookmarked' => function ($q) use ($viewerId) {
                    $q->where('users.id', $viewerId);
                },
                'reclips as user_reclipped' => function ($q) use ($viewerId) {
                    $q->where('users.id', $viewerId);
                },
            ])
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.following_id = posts.user_id and uf.follower_id = ? and uf.status = 'accepted') as is_following",
                    [$viewerId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.following_id = posts.user_id and uf.follower_id = ? and uf.status = 'pending') as has_pending_follow",
                    [$viewerId]
                )
                ->selectRaw(
                    "exists(select 1 from user_follows uf where uf.follower_id = posts.user_id and uf.following_id = ? and uf.status = 'accepted') as author_follows_you",
                    [$viewerId]
                );
        }

        $posts = $query->limit($postsLimit + 1)->get();
        $thumbService = app(VideoThumbnailService::class);
        $generated = 0;
        foreach ($posts as $post) {
            if ($generated >= 8) {
                break;
            }
            if ($post->resolvedThumbnailUrl()) {
                continue;
            }
            if ($post->media_type !== 'video') {
                continue;
            }
            if ($thumbService->ensureForPost($post)) {
                $generated++;
            }
        }

        $postsHasMore = $posts->count() > $postsLimit;
        if ($postsHasMore) {
            $posts = $posts->take($postsLimit)->values();
        }
        $lastPost = $posts->last();
        $postsNextCursor = null;
        if ($postsHasMore && $lastPost) {
            $cursorAt = $isReclipsTab
                ? (string) ($lastPost->reclipped_at ?: $lastPost->created_at)
                : $lastPost->created_at;
            $cursorAt = $cursorAt instanceof \DateTimeInterface
                ? $cursorAt->format('Y-m-d H:i:s')
                : (string) $cursorAt;
            $postsNextCursor = $this->encodePostsCursor(
                $cursorAt,
                (string) $lastPost->id
            );
        }

        $transformedPosts = $posts->map(function ($post) use ($viewer, $user) {
            $postData = $post->toArray();
            $attrs = $post->getAttributes();
            $author = $post->user;

            $postData['user_handle'] = $postData['user_handle']
                ?: ($author?->handle ?? $user->handle);
            $postData['user'] = $author ? [
                'id' => $author->id,
                'handle' => $author->handle,
                'display_name' => $author->display_name,
                'avatar_url' => $author->avatar_url,
                'local' => $author->location_local,
                'regional' => $author->location_regional,
                'national' => $author->location_national,
            ] : [
                'id' => $user->id,
                'handle' => $user->handle,
                'display_name' => $user->display_name,
                'avatar_url' => $user->avatar_url,
                'local' => $user->location_local,
                'regional' => $user->location_regional,
                'national' => $user->location_national,
            ];
            $postData['user_liked'] = $viewer
                ? (array_key_exists('user_liked', $attrs) ? (bool) $attrs['user_liked'] : false)
                : false;
            $postData['is_bookmarked'] = $viewer
                ? (array_key_exists('is_bookmarked', $attrs) ? (bool) $attrs['is_bookmarked'] : false)
                : false;
            $postData['user_reclipped'] = $viewer
                ? (array_key_exists('user_reclipped', $attrs) ? (bool) $attrs['user_reclipped'] : false)
                : false;
            $postData['is_following'] = $viewer
                ? (array_key_exists('is_following', $attrs) ? (bool) $attrs['is_following'] : false)
                : false;
            $postData['has_pending_follow'] = $viewer
                ? (array_key_exists('has_pending_follow', $attrs) ? (bool) $attrs['has_pending_follow'] : false)
                : false;
            $postData['author_follows_you'] = $viewer
                ? (array_key_exists('author_follows_you', $attrs) ? (bool) $attrs['author_follows_you'] : false)
                : false;

            $postData = \App\Models\Post::applyEngagementCounts($postData, $attrs);

            $poster = $post->resolvedThumbnailUrl();
            $postData['thumbnail_url'] = $poster;
            $postData['video_poster_url'] = $poster;
            $postData['poster_url'] = $poster;

            return $postData;
        });

        $likesTotal = (int) $user->posts()->sum('likes_count');
        $viewsTotal = (int) $user->posts()->sum('views_count');
        $liveCounts = $user->syncLiveAudienceCounts();

        return [
            'posts' => $transformedPosts,
            'postsNextCursor' => $postsNextCursor,
            'postsHasMore' => $postsHasMore,
            'posts_count' => (int) \App\Models\Post::query()
                ->where('user_id', $user->id)
                ->notReclipped()
                ->published()
                ->count(),
            'likes_count' => $likesTotal,
            'views_count' => $viewsTotal,
            'stats' => [
                'likes' => $likesTotal,
                'likes_count' => $likesTotal,
                'views' => $viewsTotal,
                'views_count' => $viewsTotal,
                'followers' => $liveCounts['followers'],
                'following' => $liveCounts['following'],
            ],
        ];
    }

    private function applyProfilePostsTab($query, string $tab): void
    {
        if ($tab === 'videos') {
            $query->where(function ($q) {
                $q->where('posts.media_type', 'video')
                    ->orWhere('posts.media_items', 'like', '%"type":"video"%');
            });
            return;
        }
        if ($tab === 'photos') {
            $query->where(function ($q) {
                $q->where('posts.media_type', 'image')
                    ->orWhere('posts.media_items', 'like', '%"type":"image"%');
            });
            return;
        }
        if ($tab === 'text') {
            $query->where(function ($q) {
                $q->where(function ($inner) {
                    $inner->whereNull('posts.media_type')->orWhere('posts.media_type', '');
                })->where(function ($inner) {
                    $inner->whereNull('posts.media_url')->orWhere('posts.media_url', '');
                });
            });
        }
    }

    private function decodeConnectionsCursor(?string $cursor): array
    {
        $cursorValue = trim((string) ($cursor ?? ''));
        if ($cursorValue === '' || $cursorValue === '0') {
            return ['created_at' => null, 'id' => null];
        }

        if (ctype_digit($cursorValue)) {
            // Legacy numeric cursor support.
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

        [$createdAt, $id] = explode('|', $decoded, 2);
        if (!$createdAt || !$id || !Str::isUuid($id)) {
            return ['created_at' => null, 'id' => null];
        }

        return ['created_at' => $createdAt, 'id' => $id];
    }

    public function postNotification(string $handle): JsonResponse
    {
        $viewer = Auth::user();
        $creator = $this->findUserByHandle($handle);
        if (! $creator) {
            return response()->json(['error' => 'User not found'], 404);
        }

        $on = ProfilePostSubscription::query()
            ->where('subscriber_id', $viewer->id)
            ->where('creator_id', $creator->id)
            ->exists();

        return response()->json(['level' => $on ? 'all' : 'off']);
    }

    public function updatePostNotification(Request $request, string $handle): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'level' => 'required|in:all,off',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $viewer = Auth::user();
        $creator = $this->findUserByHandle($handle);
        if (! $creator) {
            return response()->json(['error' => 'User not found'], 404);
        }
        if ($viewer->id === $creator->id) {
            return response()->json(['error' => 'Cannot subscribe to your own posts'], 400);
        }

        if ($request->input('level') === 'all') {
            ProfilePostSubscription::query()->firstOrCreate([
                'subscriber_id' => $viewer->id,
                'creator_id' => $creator->id,
            ]);
        } else {
            ProfilePostSubscription::query()
                ->where('subscriber_id', $viewer->id)
                ->where('creator_id', $creator->id)
                ->delete();
        }

        return response()->json(['level' => $request->input('level')]);
    }

    private function findUserByHandle(string $handle): ?User
    {
        $bare = ltrim(trim($handle), '@');
        if ($bare === '') {
            return null;
        }

        $lower = strtolower($bare);

        return User::query()
            ->whereRaw('LOWER(handle) = ?', [$lower])
            ->orWhereRaw('LOWER(handle) = ?', ['@'.$lower])
            ->first();
    }

    private function encodeConnectionsCursor(string $createdAt, string $id): string
    {
        return rtrim(strtr(base64_encode($createdAt . '|' . $id), '+/', '-_'), '=');
    }

    private function decodePostsCursor(?string $cursor): array
    {
        $cursorValue = trim((string) ($cursor ?? ''));
        if ($cursorValue === '' || $cursorValue === '0') {
            return ['created_at' => null, 'id' => null];
        }

        if (ctype_digit($cursorValue)) {
            // Legacy numeric cursor support.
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

        [$createdAt, $id] = explode('|', $decoded, 2);
        if (!$createdAt || !$id || !Str::isUuid($id)) {
            return ['created_at' => null, 'id' => null];
        }

        return ['created_at' => $createdAt, 'id' => $id];
    }

    private function encodePostsCursor(string $createdAt, string $id): string
    {
        return rtrim(strtr(base64_encode($createdAt . '|' . $id), '+/', '-_'), '=');
    }
}
