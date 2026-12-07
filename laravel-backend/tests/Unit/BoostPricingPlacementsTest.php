<?php

namespace Tests\Unit;

use App\Services\BoostPricing;
use PHPUnit\Framework\TestCase;

class BoostPricingPlacementsTest extends TestCase
{
    public function test_shorts_upsell_is_added_only_for_feed_and_stories(): void
    {
        $this->assertSame(500, BoostPricing::totalCents(500, 'feed'));
        $this->assertSame(500 + BoostPricing::SHORTS_UPSELL_CENTS, BoostPricing::totalCents(500, 'feed_and_stories'));
        $this->assertSame(199, BoostPricing::SHORTS_UPSELL_CENTS);
    }

    public function test_unknown_placements_default_to_feed(): void
    {
        $this->assertSame(BoostPricing::PLACEMENT_FEED, BoostPricing::normalizePlacements(null));
        $this->assertSame(BoostPricing::PLACEMENT_FEED, BoostPricing::normalizePlacements('anything'));
        $this->assertTrue(BoostPricing::includesStories('feed_and_stories'));
        $this->assertFalse(BoostPricing::includesStories('feed'));
    }
}
