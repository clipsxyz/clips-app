<?php

namespace App\Services;

use App\Models\ProfileView;
use App\Models\User;
use Illuminate\Support\Carbon;

class ProfileViewService
{
    /**
     * Record (or refresh) a profile view when both users have history enabled.
     */
    public function recordIfEnabled(User $viewer, User $viewed): ?ProfileView
    {
        if ($viewer->id === $viewed->id) {
            return null;
        }

        if (! $this->isEnabled($viewer) || ! $this->isEnabled($viewed)) {
            return null;
        }

        $now = Carbon::now();

        $existing = ProfileView::query()
            ->where('viewer_id', $viewer->id)
            ->where('viewed_user_id', $viewed->id)
            ->first();

        if ($existing) {
            $existing->viewed_at = $now;
            $existing->save();

            return $existing;
        }

        return ProfileView::create([
            'viewer_id' => $viewer->id,
            'viewed_user_id' => $viewed->id,
            'viewed_at' => $now,
        ]);
    }

    public function isEnabled(User $user): bool
    {
        if (! array_key_exists('profile_views_enabled', $user->getAttributes())
            && ! isset($user->profile_views_enabled)) {
            return true;
        }

        return (bool) ($user->profile_views_enabled ?? true);
    }
}
