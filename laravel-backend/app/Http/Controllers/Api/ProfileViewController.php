<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ProfileView;
use App\Models\User;
use App\Services\ProfileViewService;
use App\Support\PublicMediaUrl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class ProfileViewController extends Controller
{
    public function __construct(private readonly ProfileViewService $profileViews)
    {
    }

    /**
     * POST /api/users/{id}/view — record that the auth user viewed this profile.
     */
    public function record(Request $request, string $id): JsonResponse
    {
        $viewer = Auth::user();
        if (! $viewer instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $viewed = $this->resolveUser($id);
        if (! $viewed) {
            return response()->json(['error' => 'User not found'], 404);
        }

        $row = $this->profileViews->recordIfEnabled($viewer, $viewed);

        return response()->json([
            'recorded' => $row !== null,
            'viewed_at' => $row?->viewed_at?->toIso8601String(),
        ]);
    }

    /**
     * GET /api/profile/views — unique viewers in the past 30 days (most recent first).
     */
    public function index(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $enabled = $this->profileViews->isEnabled($user);
        if (! $enabled) {
            return response()->json([
                'enabled' => false,
                'viewers' => [],
                'latest_viewed_at' => null,
            ]);
        }

        if (! Schema::hasTable('profile_views')) {
            return response()->json([
                'enabled' => true,
                'viewers' => [],
                'latest_viewed_at' => null,
            ]);
        }

        $since = Carbon::now()->subDays(30);
        $rows = ProfileView::query()
            ->where('viewed_user_id', $user->id)
            ->where('viewed_at', '>=', $since)
            ->with(['viewer:id,handle,display_name,username,avatar_url,is_verified,account_type'])
            ->orderByDesc('viewed_at')
            ->get();

        $viewerIds = $rows->pluck('viewer_id')->filter()->unique()->values()->all();
        $followedSet = [];
        $pendingSet = [];
        if (count($viewerIds) > 0) {
            $follows = DB::table('user_follows')
                ->where('follower_id', $user->id)
                ->whereIn('following_id', $viewerIds)
                ->get(['following_id', 'status']);
            foreach ($follows as $follow) {
                if ($follow->status === 'accepted') {
                    $followedSet[$follow->following_id] = true;
                } elseif ($follow->status === 'pending') {
                    $pendingSet[$follow->following_id] = true;
                }
            }
        }

        $viewers = [];
        foreach ($rows as $row) {
            $viewer = $row->viewer;
            if (! $viewer instanceof User) {
                continue;
            }
            // Only surface people who still have profile view history on.
            if (! $this->profileViews->isEnabled($viewer)) {
                continue;
            }

            $avatar = PublicMediaUrl::forClient($viewer->avatar_url) ?? $viewer->avatar_url;
            $viewers[] = [
                'id' => (string) $viewer->id,
                'handle' => $viewer->handle,
                'display_name' => $viewer->display_name ?: $viewer->username,
                'avatar_url' => $avatar,
                'is_verified' => (bool) $viewer->is_verified,
                'account_type' => $viewer->account_type,
                'viewed_at' => $row->viewed_at?->toIso8601String(),
                'viewed_at_ms' => $row->viewed_at ? ((int) $row->viewed_at->getTimestamp() * 1000) : null,
                'is_following' => isset($followedSet[$viewer->id]),
                'is_follow_requested' => isset($pendingSet[$viewer->id]),
            ];
        }

        $latest = $viewers[0]['viewed_at'] ?? null;

        return response()->json([
            'enabled' => true,
            'viewers' => $viewers,
            'latest_viewed_at' => $latest,
        ]);
    }

    /**
     * PATCH /api/profile/views-settings — toggle profile_views_enabled.
     */
    public function updateSettings(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        if (! Schema::hasColumn('users', 'profile_views_enabled')) {
            return response()->json(['error' => 'Profile views not available'], 503);
        }

        $validator = Validator::make($request->all(), [
            'profile_views_enabled' => 'required|boolean',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user->profile_views_enabled = $request->boolean('profile_views_enabled');
        $user->save();

        return response()->json([
            'profile_views_enabled' => (bool) $user->profile_views_enabled,
        ]);
    }

    private function resolveUser(string $idOrHandle): ?User
    {
        $raw = trim($idOrHandle);
        if ($raw === '') {
            return null;
        }
        if (Str::isUuid($raw)) {
            return User::find($raw);
        }

        return User::findByHandle($raw);
    }
}
