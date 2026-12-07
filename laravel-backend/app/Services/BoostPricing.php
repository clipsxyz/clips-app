<?php

namespace App\Services;

class BoostPricing
{
    /** Card checkout, about €10.00 per 1,000 people. */
    public const STRIPE_UNIT_PRICE_EUR = 0.010;

    /** Stripe rejects a Checkout Session below this amount. */
    public const STRIPE_MIN_CHARGE_CENTS = 50;

    /** App Store and Google Play, about €12.50 per 1,000 people. */
    public const STORE_UNIT_PRICE_EUR = 0.0125;

    /**
     * Temporary fixed upsell to also run the boost as a Shorts / Stories ad.
     * Replace with audience-based Shorts pricing when that product is ready.
     */
    public const SHORTS_UPSELL_CENTS = 199;

    public const PLACEMENT_FEED = 'feed';

    public const PLACEMENT_FEED_AND_STORIES = 'feed_and_stories';

    public static function normalizePlacements(?string $placements): string
    {
        return $placements === self::PLACEMENT_FEED_AND_STORIES
            ? self::PLACEMENT_FEED_AND_STORIES
            : self::PLACEMENT_FEED;
    }

    public static function includesStories(string $placements): bool
    {
        return self::normalizePlacements($placements) === self::PLACEMENT_FEED_AND_STORIES;
    }

    /** Audience base + optional Shorts upsell. */
    public static function totalCents(int $audienceCents, ?string $placements): int
    {
        $total = max(0, $audienceCents);
        if (self::includesStories($placements)) {
            $total += self::SHORTS_UPSELL_CENTS;
        }

        return $total;
    }

    /** Six-hour base price in euro cents. */
    private const TIER_BASE_CENTS = [
        'standard' => 499,
        'premium' => 999,
        'featured' => 1999,
        'local' => 499,
        'regional' => 999,
        'national' => 1999,
    ];

    public static function cents(string $tier, int $duration): int
    {
        $base = self::TIER_BASE_CENTS[$tier] ?? self::TIER_BASE_CENTS['standard'];
        return (int) round($base * self::durationMultiplier($duration));
    }

    public static function durationMultiplier(int $durationHours): float
    {
        return match ($durationHours) {
            6 => 1.0,
            12 => 1.5,
            24 => 2.2,
            72 => 4.0,
            default => 1.0,
        };
    }

    public static function unitPriceEur(string $gateway): float
    {
        return $gateway === 'store' ? self::STORE_UNIT_PRICE_EUR : self::STRIPE_UNIT_PRICE_EUR;
    }

    /** Stripe cents for audienceCount × gateway rate × duration multiplier. */
    public static function audienceCents(int $audienceCount, int $durationHours, string $gateway = 'stripe'): int
    {
        $cents = (int) round($audienceCount * self::unitPriceEur($gateway) * self::durationMultiplier($durationHours) * 100);
        if ($gateway !== 'store' && $cents > 0 && $cents < self::STRIPE_MIN_CHARGE_CENTS) {
            return self::STRIPE_MIN_CHARGE_CENTS;
        }

        return $cents;
    }

    public static function eur(string $tier, int $duration): float
    {
        return round(self::cents($tier, $duration) / 100, 2);
    }
}
