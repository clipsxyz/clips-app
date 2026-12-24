<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Post;
use App\Models\User;
use App\Services\UserPlacePostService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Validator;

class ProfilePlacePostController extends Controller
{
    public function __construct(private readonly UserPlacePostService $placePosts)
    {
    }

    /**
     * GET /api/profile/places/from-post/{postId}
     */
    public function show(string $postId): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $post = Post::query()->find($postId);
        if (! $post) {
            return response()->json(['error' => 'Post not found'], 404);
        }
        if ((string) $post->user_id !== (string) $user->id) {
            return response()->json(['error' => 'Only the post owner can save to Places'], 403);
        }

        return response()->json($this->placePosts->statusForPost($user, $post));
    }

    /**
     * POST /api/profile/places/from-post
     * Body: { post_id, list: traveled|favourites }
     */
    public function store(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'post_id' => 'required|uuid',
            'list' => 'required|in:traveled,favourites',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $post = Post::query()->find($request->input('post_id'));
        if (! $post) {
            return response()->json(['error' => 'Post not found'], 404);
        }
        if ((string) $post->user_id !== (string) $user->id) {
            return response()->json(['error' => 'Only the post owner can save to Places'], 403);
        }

        try {
            $payload = $this->placePosts->toggle($user, $post, (string) $request->input('list'));
        } catch (\InvalidArgumentException $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return response()->json($payload);
    }
}
