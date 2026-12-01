<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\LocationAlert;
use App\Services\LocationAlertPushService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

class LocationAlertController extends Controller
{
    public function check(Request $request): JsonResponse
    {
        if (! Schema::hasTable('location_alerts')) {
            return response()->json(['subscribed' => false, 'notified_at' => null]);
        }

        $validator = Validator::make($request->all(), [
            'location_key' => 'required|string|max:200',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $key = trim((string) $request->query('location_key', $request->input('location_key', '')));
        $alert = LocationAlert::query()
            ->where('user_id', $user->id)
            ->where('location_key', $key)
            ->first();

        return response()->json([
            'subscribed' => $alert !== null,
            'notified_at' => optional($alert?->notified_at)?->toISOString(),
            'location_key' => $key,
            'location_label' => $alert?->location_label,
        ]);
    }

    /**
     * Subscribe / unsubscribe (toggle) for a place feed alert.
     *
     * Body: location_key, location_label?, city?, country?, enabled? (bool).
     * When `enabled` is omitted, toggles the current subscription.
     */
    public function toggle(Request $request): JsonResponse
    {
        if (! Schema::hasTable('location_alerts')) {
            return response()->json(['error' => 'location_alerts unavailable'], 503);
        }

        $validator = Validator::make($request->all(), [
            'location_key' => 'required|string|max:200',
            'location_label' => 'nullable|string|max:200',
            'city' => 'nullable|string|max:120',
            'country' => 'nullable|string|max:120',
            'enabled' => 'nullable|boolean',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $key = trim((string) $request->input('location_key'));
        if ($key === '') {
            return response()->json(['error' => 'location_key required'], 400);
        }

        $existing = LocationAlert::query()
            ->where('user_id', $user->id)
            ->where('location_key', $key)
            ->first();

        $enabled = $request->has('enabled')
            ? (bool) $request->boolean('enabled')
            : $existing === null;

        if (! $enabled) {
            if ($existing) {
                $existing->delete();
            }

            return response()->json([
                'subscribed' => false,
                'location_key' => $key,
                'notified_at' => null,
            ]);
        }

        $label = trim((string) ($request->input('location_label') ?: $key));
        $city = trim((string) $request->input('city', '')) ?: null;
        $country = trim((string) $request->input('country', '')) ?: null;

        if ($existing) {
            // Re-arm: clear notified_at so the next matching post can fire again.
            $existing->forceFill([
                'location_label' => $label,
                'city' => $city ?? $existing->city,
                'country' => $country ?? $existing->country,
                'notified_at' => null,
            ])->save();
            $alert = $existing;
        } else {
            $alert = LocationAlert::query()->create([
                'user_id' => $user->id,
                'location_key' => $key,
                'location_label' => $label,
                'city' => $city,
                'country' => $country,
                'notified_at' => null,
            ]);
        }

        // If posts already exist for this place, notify immediately (inbox + push).
        try {
            app(LocationAlertPushService::class)->notifyAlertIfPlaceAlreadyHasPosts($alert->fresh() ?? $alert);
        } catch (\Throwable $e) {
            // Subscription still succeeds even if the immediate sweep fails.
        }

        $alert->refresh();

        return response()->json([
            'subscribed' => true,
            'location_key' => $alert->location_key,
            'location_label' => $alert->location_label,
            'notified_at' => optional($alert->notified_at)?->toISOString(),
        ]);
    }
}
