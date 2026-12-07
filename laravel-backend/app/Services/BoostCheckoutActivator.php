<?php

namespace App\Services;

use App\Models\Boost;
use App\Models\BoostTransaction;
use App\Models\Post;
use App\Models\Story;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class BoostCheckoutActivator
{
    /**
     * Turn a paid Checkout Session into an active boost. Safe to call twice.
     *
     * @return array{status: string, post_id?: string, feed_type?: string, error?: string}
     */
    public function activatePaidSession(object $session): array
    {
        if (($session->payment_status ?? null) !== 'paid') {
            return ['status' => 'unpaid', 'error' => 'Payment is not complete'];
        }

        $metadata = $session->metadata ?? null;
        $postId = (string) ($metadata->post_id ?? '');
        $userId = (string) ($metadata->user_id ?? '');
        $radius = $metadata->radius ?? null;
        $tier = (string) ($metadata->tier ?? '');
        $duration = (int) ($metadata->duration ?? 0);
        $action = $this->normalizeAction($metadata->action ?? null);
        $eligible = (int) ($metadata->eligible_users_count ?? 0);
        $goal = in_array($metadata->goal ?? null, ['views', 'profile_visits', 'messages'], true)
            ? (string) $metadata->goal
            : 'views';
        $placements = BoostPricing::normalizePlacements(
            isset($metadata->placements) ? (string) $metadata->placements : null
        );
        $sessionId = (string) ($session->id ?? '');

        if ($postId === '' || $userId === '' || $tier === '' || $duration < 1) {
            Log::warning('Stripe checkout session is missing boost metadata', [
                'session_id' => $sessionId,
            ]);

            return ['status' => 'error', 'error' => 'Missing boost metadata'];
        }

        if ($sessionId !== '' && ($existingTx = BoostTransaction::query()->where('stripe_session_id', $sessionId)->first())) {
            $created = $action === 'extend'
                ? false
                : $this->ensureLiveBoost($existingTx, $this->paymentIntentId($session));

            return [
                'status' => 'success',
                'created' => $created,
                'extended' => $action === 'extend',
                'post_id' => (string) $existingTx->post_id,
                'feed_type' => $this->feedTypeForTier((string) $existingTx->tier),
            ];
        }

        $post = Post::findOrFail($postId);
        if ((string) $post->user_id !== $userId) {
            Log::warning('Stripe boost metadata user does not own the post', [
                'session_id' => $sessionId,
                'post_id' => $postId,
            ]);

            return ['status' => 'error', 'error' => 'Post owner mismatch'];
        }

        $boostedUntil = now()->addHours($duration);
        $chargedCents = isset($session->amount_total) ? (int) $session->amount_total : 0;
        $quotedCents = (int) ($metadata->amount_cents ?? 0);
        $amountCents = $chargedCents > 0
            ? $chargedCents
            : ($quotedCents > 0 ? $quotedCents : BoostPricing::cents($tier, $duration));
        $feedType = $this->feedTypeForTier($tier);
        $paymentIntentId = $this->paymentIntentId($session);

        DB::transaction(function () use ($post, $boostedUntil, $radius, $tier, $sessionId, $userId, $duration, $amountCents, $session, $paymentIntentId, $action, $eligible, $goal, $placements) {
            $transaction = BoostTransaction::query()->create([
                'stripe_session_id' => $sessionId,
                'post_id' => $post->id,
                'user_id' => $userId,
                'radius' => $radius,
                'tier' => $tier,
                'duration' => $duration,
                'amount_cents' => $amountCents,
                'currency' => isset($session->currency) ? (string) $session->currency : null,
                'paid_at' => now(),
            ]);

            if ($action === 'extend') {
                $this->extendLiveBoost($transaction, $paymentIntentId, $placements);
            } else {
                $this->ensureLiveBoost($transaction, $paymentIntentId, $goal, $placements);
                if ($eligible > 0) {
                    $createdBoost = Boost::query()
                        ->where('post_id', $post->id)
                        ->where('user_id', $userId)
                        ->orderByDesc('id')
                        ->first();
                    if ($createdBoost) {
                        $createdBoost->eligible_users_count = $eligible;
                        $createdBoost->save();
                    }
                }
            }

            $post->refresh();
            $until = $post->boosted_until ?: $boostedUntil;
            $post->fill([
                'is_boosted' => $until->isFuture(),
                'boosted_until' => $until,
                'boost_radius' => $radius,
                'boost_tier' => $tier,
            ])->save();
        });

        Log::info('Boost checkout completed', [
            'session_id' => $sessionId,
            'post_id' => (string) $post->id,
            'user_id' => $userId,
            'tier' => $tier,
            'duration' => $duration,
            'action' => $action,
        ]);

        return [
            'status' => 'success',
            'created' => $action !== 'extend',
            'extended' => $action === 'extend',
            'post_id' => (string) $post->id,
            'feed_type' => $feedType,
        ];
    }

    /**
     * Turn a store receipt that Google or Apple already accepted into an active boost.
     * The reference is a hash of the purchase token, so a replay does not create a second boost.
     *
     * @return array{status: string, created: bool, post_id: string, feed_type: string}
     */
    public function activateVerifiedStorePurchase(
        string $userId,
        string $postId,
        string $tier,
        int $duration,
        float $radius,
        int $amountCents,
        string $platform,
        string $purchaseToken,
        ?string $placements = null,
    ): array {
        $placements = BoostPricing::normalizePlacements($placements);
        $reference = $platform.':'.hash('sha256', $purchaseToken);
        if ($existing = BoostTransaction::query()->where('stripe_session_id', $reference)->first()) {
            return [
                'status' => 'success',
                'created' => $this->ensureLiveBoost($existing, null, 'views', $placements),
                'post_id' => (string) $existing->post_id,
                'feed_type' => $this->feedTypeForTier((string) $existing->tier),
            ];
        }

        $post = Post::findOrFail($postId);
        $boostedUntil = now()->addHours(max(1, $duration));
        $feedType = $this->feedTypeForTier($tier);

        DB::transaction(function () use ($post, $boostedUntil, $radius, $tier, $reference, $userId, $duration, $amountCents, $placements) {
            $post->fill([
                'is_boosted' => true,
                'boosted_until' => $boostedUntil,
                'boost_radius' => $radius,
                'boost_tier' => $tier,
            ])->save();

            $transaction = BoostTransaction::query()->create([
                'stripe_session_id' => $reference,
                'post_id' => $post->id,
                'user_id' => $userId,
                'radius' => $radius,
                'tier' => $tier,
                'duration' => $duration,
                'amount_cents' => $amountCents,
                'currency' => 'eur',
                'paid_at' => now(),
            ]);

            $this->ensureLiveBoost($transaction, null, 'views', $placements);
        });

        return [
            'status' => 'success',
            'created' => true,
            'post_id' => (string) $post->id,
            'feed_type' => $feedType,
        ];
    }

    /**
     * The payment row can exist without a boost when an earlier insert failed.
     * Returns true only when this call creates the live boost.
     */
    private function ensureLiveBoost(
        BoostTransaction $transaction,
        ?string $paymentIntentId,
        string $goal = 'views',
        ?string $placements = null,
    ): bool {
        $live = Boost::query()
            ->where('post_id', $transaction->post_id)
            ->where('user_id', $transaction->user_id)
            ->openWindow()
            ->exists();
        if ($live) {
            return false;
        }

        $paidAt = $transaction->paid_at ?? now();
        $hours = max(1, (int) $transaction->duration);
        $expiresAt = $paidAt->copy()->addHours($hours);
        $tier = (string) $transaction->tier;
        $placements = BoostPricing::normalizePlacements($placements);

        $boost = Boost::query()->create([
            'post_id' => $transaction->post_id,
            'user_id' => $transaction->user_id,
            'feed_type' => $this->feedTypeForTier($tier),
            'placements' => $placements,
            'status' => 'active',
            'goal' => $goal,
            'price' => round(((int) $transaction->amount_cents) / 100, 2),
            'radius_km' => $transaction->radius,
            'duration_hours' => $hours,
            'payment_intent_id' => $paymentIntentId,
            'activated_at' => $paidAt,
            'expires_at' => $expiresAt,
        ]);

        Post::query()->whereKey($transaction->post_id)->update([
            'is_boosted' => true,
            'boosted_until' => $expiresAt,
            'boost_radius' => $transaction->radius,
            'boost_tier' => $tier,
        ]);

        $this->ensureShortsAdStory($boost);

        return true;
    }

    /**
     * Add paid hours onto the boost that is already running.
     * The original start stays put. Only expires_at moves forward.
     * If the window already ended, this starts a new one instead.
     */
    private function extendLiveBoost(
        BoostTransaction $transaction,
        ?string $paymentIntentId,
        ?string $placements = null,
    ): bool {
        $live = Boost::query()
            ->where('post_id', $transaction->post_id)
            ->where('user_id', $transaction->user_id)
            ->openWindow()
            ->orderByDesc('expires_at')
            ->first();
        if (! $live) {
            return $this->ensureLiveBoost($transaction, $paymentIntentId, 'views', $placements);
        }

        $hours = max(1, (int) $transaction->duration);
        $paused = $live->status === 'paused';
        if ($paused) {
            $live->paused_remaining_seconds = (int) $live->paused_remaining_seconds + ($hours * 3600);
        }
        $expiresAt = $paused && $live->paused_at
            ? $live->paused_at->copy()->addSeconds((int) $live->paused_remaining_seconds)
            : $live->expires_at->copy()->addHours($hours);
        $normalized = BoostPricing::normalizePlacements($placements);
        // Paying for Shorts on an extension upgrades the running boost.
        if (BoostPricing::includesStories($normalized)) {
            $live->placements = BoostPricing::PLACEMENT_FEED_AND_STORIES;
        }
        $live->fill([
            'expires_at' => $expiresAt,
            'duration_hours' => (int) $live->duration_hours + $hours,
            'price' => round((float) $live->price + (((int) $transaction->amount_cents) / 100), 2),
            'radius_km' => $transaction->radius ?: $live->radius_km,
            'status' => $paused ? 'paused' : 'active',
        ])->save();

        Post::query()->whereKey($transaction->post_id)->update([
            'is_boosted' => true,
            'boosted_until' => $expiresAt,
            'boost_radius' => $transaction->radius,
            'boost_tier' => (string) $transaction->tier,
        ]);

        $this->ensureShortsAdStory($live);

        return true;
    }

    /**
     * When Shorts placement is paid, ensure there is a public Story card the
     * Stories delivery surface can inject — prefer an existing organic Short,
     * otherwise mirror the boosted newsfeed post for the boost window.
     */
    public function ensureShortsAdStory(Boost $boost): void
    {
        if (! BoostPricing::includesStories((string) ($boost->placements ?? ''))) {
            return;
        }

        $post = $boost->post ?: Post::query()->find($boost->post_id);
        if (! $post) {
            return;
        }

        $hasPublic = Story::query()
            ->active()
            ->published()
            ->where('user_id', $post->user_id)
            ->where(function ($query) {
                $query->whereNull('audience')->orWhere('audience', 'public');
            })
            ->exists();
        if ($hasPublic) {
            return;
        }

        $alreadyMirrored = Story::query()
            ->active()
            ->where('user_id', $post->user_id)
            ->where('shared_from_post_id', $post->id)
            ->exists();
        if ($alreadyMirrored) {
            return;
        }

        $mediaType = strtolower(trim((string) ($post->media_type ?? '')));
        $mediaUrl = trim((string) ($post->media_url ?? ''));
        if ($mediaUrl === '' && is_array($post->media_items)) {
            foreach ($post->media_items as $item) {
                if (! is_array($item)) {
                    continue;
                }
                $itemUrl = trim((string) ($item['url'] ?? ''));
                $itemType = strtolower(trim((string) ($item['type'] ?? '')));
                if ($itemUrl !== '' && in_array($itemType, ['image', 'video'], true)) {
                    $mediaUrl = $itemUrl;
                    $mediaType = $itemType;
                    break;
                }
            }
        }
        if ($mediaUrl === '' && ! in_array($mediaType, ['image', 'video'], true)) {
            $mediaType = 'text';
        }

        $caption = trim((string) ($post->caption ?? $post->text_content ?? ''));
        $poster = $post->resolvedThumbnailUrl();

        Story::query()->create([
            'id' => (string) Str::uuid(),
            'user_id' => $post->user_id,
            'user_handle' => $post->user_handle ?: optional($post->user)->handle,
            'media_url' => $mediaUrl !== '' ? $mediaUrl : null,
            'media_type' => $mediaType !== '' ? $mediaType : 'text',
            'text' => $caption !== '' ? $caption : 'Sponsored',
            'video_poster_url' => is_string($poster) && $poster !== '' ? $poster : null,
            'shared_from_post_id' => $post->id,
            'shared_from_user_handle' => $post->user_handle,
            'audience' => 'public',
            'status' => 'published',
            'expires_at' => $boost->expires_at,
            'location' => $post->location_local ?: null,
        ]);
    }

    private function normalizeAction(mixed $action): string
    {
        return $action === 'extend' ? 'extend' : 'create';
    }

    private function feedTypeForTier(string $tier): string
    {
        return match ($tier) {
            'premium', 'regional' => 'regional',
            'featured', 'national' => 'national',
            default => 'local',
        };
    }

    private function paymentIntentId(object $session): ?string
    {
        $paymentIntent = $session->payment_intent ?? null;
        if (is_object($paymentIntent)) {
            $paymentIntent = $paymentIntent->id ?? null;
        }

        return is_string($paymentIntent) && $paymentIntent !== '' ? $paymentIntent : null;
    }
}
