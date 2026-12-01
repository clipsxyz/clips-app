<?php

namespace App\Services;

use App\Models\LocationAlert;
use App\Models\Notification;
use App\Models\Post;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * One-shot FCM + inbox row when a watched empty place gets its first matching post.
 */
class LocationAlertPushService
{
    public function __construct(
        private readonly PushNotificationService $push = new PushNotificationService
    ) {
    }

    public function notifyWatchersForPost(Post $post): void
    {
        if (! Schema::hasTable('location_alerts')) {
            return;
        }

        // Empty-feed watches are for real people posting — ignore RSS / digest seeds.
        if (! $this->isUserGeneratedPost($post)) {
            return;
        }

        $needles = $this->postNeedles($post);
        if ($needles === []) {
            return;
        }

        $alerts = LocationAlert::query()
            ->whereNull('notified_at')
            ->orderBy('created_at')
            ->limit(200)
            ->get();

        if ($alerts->isEmpty()) {
            return;
        }

        $posterId = (string) ($post->user_id ?? '');

        foreach ($alerts as $alert) {
            // Don't ping someone about their own post.
            if ($posterId !== '' && (string) $alert->user_id === $posterId) {
                continue;
            }

            $key = LocationAlert::normalizeKey((string) $alert->location_key);
            if ($key === '' || ! $this->alertMatchesNeedles($key, $needles)) {
                continue;
            }

            $this->deliverAlert($alert, $post);
        }
    }

    /**
     * When the user arms a place alert, immediately fire if matching posts already exist
     * (RSS seed / posts that arrived while the empty-state CTA was open).
     */
    public function notifyAlertIfPlaceAlreadyHasPosts(LocationAlert $alert): void
    {
        if ($alert->notified_at !== null) {
            return;
        }

        $key = LocationAlert::normalizeKey((string) $alert->location_key);
        if ($key === '') {
            return;
        }

        $candidates = Post::query()
            ->where(function ($q) {
                $q->whereNull('status')
                    ->orWhereRaw('LOWER(TRIM(status)) = ?', ['published']);
            })
            ->orderByDesc('created_at')
            ->limit(40)
            ->get();

        foreach ($candidates as $post) {
            if (! $this->isUserGeneratedPost($post)) {
                continue;
            }
            if ((string) $post->user_id === (string) $alert->user_id) {
                continue;
            }
            $needles = $this->postNeedles($post);
            if ($needles === []) {
                continue;
            }
            if (! $this->alertMatchesNeedles($key, $needles)) {
                continue;
            }
            $this->deliverAlert($alert->fresh() ?? $alert, $post);

            return;
        }
    }

    private function isUserGeneratedPost(Post $post): bool
    {
        $handle = strtolower(trim((string) ($post->user_handle ?? '')));
        if ($handle !== '' && (str_contains($handle, 'digest') || str_starts_with($handle, 'gazetteerdigest'))) {
            return false;
        }

        $sourceType = strtolower(trim((string) ($post->source_type ?? 'user')));
        if (in_array($sourceType, ['rss', 'digest', 'curated', 'seed'], true)) {
            return false;
        }

        if (filter_var($post->is_curated ?? false, FILTER_VALIDATE_BOOLEAN)) {
            return false;
        }

        return true;
    }

    private function deliverAlert(LocationAlert $alert, Post $post): void
    {
        if ($alert->notified_at !== null) {
            return;
        }

        $deepLink = $this->deepLinkForMatchedPost($post, $alert);
        $label = $deepLink['label'];

        $title = 'Gazetteer';
        $body = "New posts are appearing in {$label}!";
        $data = [
            'type' => 'location_alert',
            'route' => 'feed',
            // Bare place name + filterType (never "landmark:Name") so the APK
            // does not double-prefix into landmark:landmark:… empty feeds.
            'location' => $deepLink['location'],
            'location_key' => $deepLink['location'],
            'locationLabel' => $label,
            'location_label' => $label,
            'filterType' => $deepLink['filterType'],
            'postId' => (string) $post->id,
            'post_id' => (string) $post->id,
        ];

        $recipient = User::query()->find($alert->user_id);
        if ($recipient) {
            try {
                Notification::create([
                    'user_id' => $recipient->id,
                    'type' => 'location_alert',
                    'from_handle' => 'Gazetteer',
                    'to_handle' => (string) ($recipient->handle ?? ''),
                    'message' => $body,
                    'post_id' => (string) $post->id,
                    'read' => false,
                ]);
            } catch (\Throwable $e) {
                Log::warning('location_alert inbox persist failed', [
                    'alert_id' => $alert->id,
                    'user_id' => $alert->user_id,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        try {
            $this->push->sendToUser((string) $alert->user_id, $title, $body, $data);
            $alert->forceFill(['notified_at' => now()])->save();
            Log::info('location_alert notified', [
                'alert_id' => $alert->id,
                'user_id' => $alert->user_id,
                'location' => $deepLink['location'],
                'post_id' => (string) $post->id,
            ]);
        } catch (\Throwable $e) {
            Log::warning('location_alert push failed', [
                'alert_id' => $alert->id,
                'user_id' => $alert->user_id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Exact key first, then substring / token overlap so truncated search labels still fire.
     * Example: alert `landmark:Square Garden` must match post venue `Madison Square Gardens`.
     *
     * @param  array<string, true>  $needles
     */
    private function alertMatchesNeedles(string $alertKey, array $needles): bool
    {
        if (isset($needles[$alertKey])) {
            return true;
        }

        $alertPrimary = LocationAlert::normalizeKey(explode(',', $alertKey)[0] ?? '');
        if ($alertPrimary !== '' && isset($needles[$alertPrimary])) {
            return true;
        }

        foreach (array_keys($needles) as $needle) {
            $needle = trim((string) $needle);
            if ($needle === '') {
                continue;
            }
            if ($this->placeKeysLooselyMatch($alertKey, $needle)) {
                return true;
            }
            if ($alertPrimary !== '' && $this->placeKeysLooselyMatch($alertPrimary, $needle)) {
                return true;
            }
        }

        return false;
    }

    private function placeKeysLooselyMatch(string $a, string $b): bool
    {
        $a = LocationAlert::normalizeKey($a);
        $b = LocationAlert::normalizeKey($b);
        if ($a === '' || $b === '') {
            return false;
        }
        if ($a === $b) {
            return true;
        }

        // Avoid tiny fragments ("ny", "us") matching everything.
        $minLen = 6;
        if (mb_strlen($a) >= $minLen && mb_strlen($b) >= $minLen) {
            if (str_contains($a, $b) || str_contains($b, $a)) {
                return true;
            }
        }

        $tokensA = $this->significantTokens($a);
        $tokensB = $this->significantTokens($b);
        if ($tokensA === [] || $tokensB === []) {
            return false;
        }

        $overlap = array_values(array_intersect($tokensA, $tokensB));
        // "square","garden" inside "madison","square","gardens"
        if (count($overlap) >= 2) {
            return true;
        }
        if (count($tokensA) === 1 && in_array($tokensA[0], $tokensB, true) && mb_strlen($tokensA[0]) >= $minLen) {
            return true;
        }
        if (count($tokensB) === 1 && in_array($tokensB[0], $tokensA, true) && mb_strlen($tokensB[0]) >= $minLen) {
            return true;
        }

        return false;
    }

    /**
     * @return list<string>
     */
    private function significantTokens(string $normalized): array
    {
        $parts = preg_split('/[^a-z0-9]+/u', $normalized) ?: [];
        $out = [];
        foreach ($parts as $part) {
            $part = trim((string) $part);
            if ($part === '' || mb_strlen($part) < 3) {
                continue;
            }
            // gardens → garden so plural venue tags still overlap.
            if (str_ends_with($part, 's') && mb_strlen($part) > 4) {
                $part = mb_substr($part, 0, -1);
            }
            $out[] = $part;
        }

        return array_values(array_unique($out));
    }

    /**
     * @return array<string, true>
     */
    private function postNeedles(Post $post): array
    {
        $fields = [
            $post->venue,
            $post->landmark,
            $post->location_label,
            $post->location_local,
            $post->location_regional,
            $post->location_national,
        ];

        $out = [];
        foreach ($fields as $field) {
            $raw = trim((string) $field);
            if ($raw === '') {
                continue;
            }
            $normalized = LocationAlert::normalizeKey($raw);
            if ($normalized !== '') {
                $out[$normalized] = true;
            }
            // Also index the first comma segment ("02 Mall, Dublin" → "02 mall").
            $primary = LocationAlert::normalizeKey(explode(',', $raw)[0] ?? '');
            if ($primary !== '') {
                $out[$primary] = true;
            }
        }

        return $out;
    }

    private function filterTypeForKey(string $raw): string
    {
        $lower = strtolower(trim($raw));
        if (str_starts_with($lower, 'venue:')) {
            return 'venue';
        }
        if (str_starts_with($lower, 'landmark:')) {
            return 'landmark';
        }

        return 'location';
    }

    /**
     * Prefer the triggering post's venue/landmark so notification taps open the
     * feed that actually has posts (not a truncated alert label like "Square Garden").
     *
     * @return array{location: string, label: string, filterType: string}
     */
    private function deepLinkForMatchedPost(Post $post, LocationAlert $alert): array
    {
        $alertType = $this->filterTypeForKey((string) $alert->location_key);
        $venue = trim((string) ($post->venue ?? ''));
        $landmark = trim((string) ($post->landmark ?? ''));

        $location = '';
        $filterType = $alertType;
        if ($landmark !== '' && ($alertType === 'landmark' || $venue === '')) {
            $location = $this->primarySegment($landmark);
            $filterType = 'landmark';
        } elseif ($venue !== '') {
            $location = $this->primarySegment($venue);
            $filterType = $alertType === 'location' ? 'venue' : $alertType;
            if ($filterType === 'location') {
                $filterType = 'venue';
            }
        } elseif ($landmark !== '') {
            $location = $this->primarySegment($landmark);
            $filterType = 'landmark';
        }

        if ($location === '') {
            $location = LocationAlert::normalizeKey((string) $alert->location_key);
            // Restore display casing from alert label when possible.
            $fromLabel = $this->primarySegment((string) ($alert->location_label ?: ''));
            if ($fromLabel !== '') {
                $location = $fromLabel;
            }
        }

        $label = $this->primarySegment((string) ($alert->location_label ?: '')) ?: $location;
        // Prefer the full post place name in the notification body / feed header.
        if ($location !== '' && mb_strlen($location) >= mb_strlen($label)) {
            $label = $location;
        }
        if ($label === '') {
            $label = 'this place';
        }

        return [
            'location' => $location,
            'label' => $label,
            'filterType' => $filterType === 'venue' || $filterType === 'landmark' ? $filterType : 'location',
        ];
    }

    private function primarySegment(string $raw): string
    {
        $raw = LocationAlert::normalizeKey($raw);
        $raw = trim(explode(',', $raw)[0] ?? $raw);
        if ($raw === '') {
            return '';
        }

        // Title-case for feed chrome ("madison square garden" → "Madison Square Garden").
        return collect(preg_split('/\s+/', $raw) ?: [])
            ->filter()
            ->map(fn (string $part) => mb_strtoupper(mb_substr($part, 0, 1)).mb_substr($part, 1))
            ->implode(' ');
    }
}
