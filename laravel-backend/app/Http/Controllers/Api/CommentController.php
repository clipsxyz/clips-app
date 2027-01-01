<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Comment;
use App\Models\Post;
use App\Models\User;
use App\Services\BoostAnalyticsService;
use App\Services\InteractionPushService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class CommentController extends Controller
{
    /**
     * Get comments for a post
     */
    public function getPostComments(Request $request, string $postId): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['postId' => $postId]), [
            'postId' => 'required|uuid|exists:posts,id',
            'cursor' => 'nullable|string',
            'limit' => 'nullable|integer|min:1|max:100',
            'repliesLimit' => 'nullable|integer|min:1|max:25',
            // Query strings arrive as "true"/"1". Laravel's boolean rule rejects "true",
            // which used to 400 the whole thread and leave the app with only the comment
            // posted in this session.
            'paged' => 'nullable',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $requestedViewer = $request->get('userId');
        $authId = Auth::id();
        $userId = (is_string($requestedViewer) && Str::isUuid($requestedViewer))
            ? $requestedViewer
            : (is_string($authId) ? $authId : null);
        $hasViewer = !empty($userId);
        $postAuthorId = (string) (Post::query()->whereKey($postId)->value('user_id') ?? '');
        $limit = max(1, min((int) $request->get('limit', 30), 100));
        $repliesLimit = max(1, min((int) $request->get('repliesLimit', 5), 25));
        $cursorState = $this->decodeCommentCursor((string) $request->get('cursor', ''));
        $isPaged = filter_var($request->get('paged', false), FILTER_VALIDATE_BOOLEAN);

        $query = Comment::topLevel()
            ->where('post_id', $postId)
            ->with(['user:id,handle,display_name,avatar_url'])
            ->withCount(['likes', 'replies'])
            ->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc');

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('created_at', '<', $cursorState['created_at'])
                    ->orWhere(function ($q2) use ($cursorState) {
                        $q2->where('created_at', '=', $cursorState['created_at'])
                            ->where('id', '<', $cursorState['id']);
                    });
            });
        }

        if ($hasViewer) {
            $query->withExists([
                'likes as user_liked' => function ($q) use ($userId) {
                    $q->where('user_id', $userId);
                },
            ]);
        }

        $comments = $query->limit($limit + 1)->get();
        $hasMore = $comments->count() > $limit;
        if ($hasMore) {
            $comments = $comments->take($limit)->values();
        }
        $lastComment = $comments->last();
        $nextCursor = null;
        if ($hasMore && $lastComment) {
            $nextCursor = $this->encodeCommentCursor(
                $lastComment->created_at->format('Y-m-d H:i:s'),
                (string) $lastComment->id
            );
        }

        // Load replies for each comment
        $comments->load(['replies' => function ($query) use ($userId, $hasViewer, $repliesLimit) {
            $query->with(['user:id,handle,display_name,avatar_url'])
                ->withCount(['likes'])
                ->orderBy('created_at', 'desc')
                ->orderBy('id', 'desc')
                ->limit($repliesLimit);
            
            if ($hasViewer) {
                $query->withExists([
                    'likes as user_liked' => function ($q) use ($userId) {
                        $q->where('user_id', $userId);
                    },
                ]);
            }
        }]);

        // Transform comments using already eager-loaded relations
        $transformedComments = $comments->map(function ($comment) use ($hasViewer, $postAuthorId) {
            $commentData = $comment->toArray();
            $attrs = $comment->getAttributes();

            $commentData['user_liked'] = $hasViewer
                ? (array_key_exists('user_liked', $attrs) ? (bool) $attrs['user_liked'] : false)
                : false;
            $commentData['is_creator'] = $postAuthorId !== '' && (string) $comment->user_id === $postAuthorId;

            if ($comment->relationLoaded('replies')) {
                $commentData['replies'] = $comment->replies->map(function ($reply) use ($hasViewer, $postAuthorId) {
                    $replyData = $reply->toArray();
                    $replyAttrs = $reply->getAttributes();
                    $replyData['user_liked'] = $hasViewer
                        ? (array_key_exists('user_liked', $replyAttrs) ? (bool) $replyAttrs['user_liked'] : false)
                        : false;
                    $replyData['is_creator'] = $postAuthorId !== '' && (string) $reply->user_id === $postAuthorId;
                    return $replyData;
                })->toArray();
            }

            return $commentData;
        });

        // Footer total is every comment row for this post, including replies.
        // The list above is only the top-level page. Trust the live row count so a
        // stale comments_count cannot show 2 when the sheet has 1 comment.
        $rowCount = (int) Comment::query()->where('post_id', $postId)->count();
        $storedCount = (int) (Post::query()->whereKey($postId)->value('comments_count') ?? 0);
        if ($storedCount !== $rowCount) {
            Post::query()->whereKey($postId)->update(['comments_count' => $rowCount]);
            Post::bumpFeedCache();
        }
        $commentsCount = $rowCount;

        if ($transformedComments->isEmpty() && $commentsCount > 0 && ! $cursorState['created_at']) {
            \Log::info('comments.empty_page', [
                'route' => '/comments/post/'.$postId,
                'postId' => $postId,
                'commentsCount' => $commentsCount,
                'cursor' => $request->get('cursor'),
                'limit' => $limit,
                'repliesLimit' => $repliesLimit,
                'paged' => $isPaged,
            ]);
        }

        if ($isPaged || $request->filled('cursor')) {
            return response()->json([
                'postId' => $postId,
                'items' => $transformedComments,
                'nextCursor' => $nextCursor,
                'hasMore' => $hasMore,
                'commentsCount' => $commentsCount,
            ]);
        }

        return response()->json($transformedComments);
    }

    /**
     * Add comment to post
     */
    public function store(Request $request, string $postId): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['postId' => $postId]), [
            'postId' => 'required|uuid|exists:posts,id',
            'text' => 'required|string|min:1|max:500'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }
        $post = Post::findOrFail($postId);
        $blocked = $this->commentBlockReason($post, $user);
        if ($blocked !== null) {
            return response()->json(['error' => $blocked], 403);
        }

        $comment = DB::transaction(function () use ($request, $user, $postId) {
            $comment = Comment::create([
                'post_id' => $postId,
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'text_content' => $request->text,
            ]);

            // Update post comment count
            Post::find($postId)->increment('comments_count');
            BoostAnalyticsService::incrementForPost($postId, 'comments_count');
            Post::bumpFeedCache();

            return $comment;
        });

        $post = Post::find($postId);
        if ($post && $post->user_id && $post->user_id !== $user->id) {
            $owner = User::find($post->user_id);
            if ($owner) {
                (new InteractionPushService)->notifyComment(
                    $user,
                    $owner,
                    (string) $post->id,
                    (string) $comment->id,
                    (string) $request->text
                );
            }
        }

        $payload = $comment->toArray();
        $payload['is_creator'] = $post && (string) $user->id === (string) $post->user_id;

        return response()->json($payload, 201);
    }

    /**
     * Add reply to comment
     */
    public function reply(Request $request, string $parentId): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['parentId' => $parentId]), [
            'parentId' => 'required|uuid|exists:comments,id',
            'text' => 'required|string|min:1|max:500'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }
        $parentComment = Comment::findOrFail($parentId);
        $post = Post::find($parentComment->post_id);
        if ($post instanceof Post) {
            $blocked = $this->commentBlockReason($post, $user);
            if ($blocked !== null) {
                return response()->json(['error' => $blocked], 403);
            }
        }

        $reply = DB::transaction(function () use ($request, $user, $parentComment) {
            $reply = Comment::create([
                'post_id' => $parentComment->post_id,
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'text_content' => $request->text,
                'parent_id' => $parentComment->id,
            ]);

            // Update parent comment replies count
            $parentComment->increment('replies_count');

            // Update post comment count
            Post::find($parentComment->post_id)->increment('comments_count');
            BoostAnalyticsService::incrementForPost($parentComment->post_id, 'comments_count');
            Post::bumpFeedCache();

            return $reply;
        });

        // Notify parent comment author (reply) and post owner when different.
        $push = new InteractionPushService;
        if ($parentComment->user_id && $parentComment->user_id !== $user->id) {
            $parentAuthor = User::find($parentComment->user_id);
            if ($parentAuthor) {
                $push->notifyComment(
                    $user,
                    $parentAuthor,
                    (string) $parentComment->post_id,
                    (string) $reply->id,
                    (string) $request->text
                );
            }
        }
        $post = Post::find($parentComment->post_id);
        if (
            $post
            && $post->user_id
            && $post->user_id !== $user->id
            && $post->user_id !== $parentComment->user_id
        ) {
            $owner = User::find($post->user_id);
            if ($owner) {
                $push->notifyComment(
                    $user,
                    $owner,
                    (string) $post->id,
                    (string) $reply->id,
                    (string) $request->text
                );
            }
        }

        $payload = $reply->toArray();
        $payload['is_creator'] = $post && (string) $user->id === (string) $post->user_id;

        return response()->json($payload, 201);
    }

    /**
     * Toggle like on comment
     */
    public function toggleLike(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:comments,id'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $comment = Comment::findOrFail($id);

        $result = DB::transaction(function () use ($user, $comment) {
            $existingLike = $user->commentLikes()->where('comment_id', $comment->id)->first();

            if ($existingLike) {
                // Unlike
                $user->commentLikes()->detach($comment->id);
                $comment->decrement('likes_count');
                return ['liked' => false];
            } else {
                // Like
                $user->commentLikes()->attach($comment->id);
                $comment->increment('likes_count');
                return ['liked' => true];
            }
        });

        return response()->json($result);
    }

    /**
     * Delete a comment or reply. The comment author and the post owner may delete.
     * Removing a parent also removes its replies.
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make(['id' => $id], [
            'id' => 'required|uuid|exists:comments,id',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $comment = Comment::query()->findOrFail($id);
        $post = Post::query()->find($comment->post_id);
        $isAuthor = (string) $comment->user_id === (string) $user->id;
        $isPostOwner = $post instanceof Post && (string) $post->user_id === (string) $user->id;
        if (! $isAuthor && ! $isPostOwner) {
            return response()->json(['error' => 'You cannot delete this comment.'], 403);
        }

        $postId = (string) $comment->post_id;
        $parentId = $comment->parent_id ? (string) $comment->parent_id : null;

        $commentsCount = DB::transaction(function () use ($comment, $postId, $parentId) {
            if ($parentId) {
                Comment::query()
                    ->whereKey($parentId)
                    ->where('replies_count', '>', 0)
                    ->decrement('replies_count');
            }

            $comment->delete();

            $rowCount = (int) Comment::query()->where('post_id', $postId)->count();
            Post::query()->whereKey($postId)->update(['comments_count' => $rowCount]);
            Post::bumpFeedCache();

            return $rowCount;
        });

        return response()->json([
            'deleted' => true,
            'postId' => $postId,
            'commentsCount' => $commentsCount,
        ]);
    }

    private function decodeCommentCursor(?string $cursor): array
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

    private function encodeCommentCursor(string $createdAt, string $id): string
    {
        return rtrim(strtr(base64_encode($createdAt . '|' . $id), '+/', '-_'), '=');
    }

    private function commentBlockReason(Post $post, User $viewer): ?string
    {
        if (! Schema::hasColumn('users', 'allow_comments')) {
            return null;
        }

        $author = $post->relationLoaded('user') ? $post->user : User::find($post->user_id);
        if (! $author instanceof User) {
            return null;
        }

        $allow = (bool) ($author->allow_comments ?? true);
        $audience = (string) ($author->comment_audience ?: 'everyone');
        if (! $allow || $audience === 'nobody') {
            return 'Comments are turned off for this post.';
        }
        if ($audience === 'followers' && $author->id !== $viewer->id) {
            $follows = $author->followers()->where('users.id', $viewer->id)->exists();
            if (! $follows) {
                return 'Only followers can comment on this post.';
            }
        }

        return null;
    }
}
