export type BoostGateway = 'stripe' | 'store';
export type BoostPlacements = 'feed' | 'feed_and_stories';

/** Card is €0.010 per person. Store is €0.0125 per person. */
export const BOOST_UNIT_PRICE_EUR: Record<BoostGateway, number> = {
    stripe: 0.01,
    store: 0.0125,
};

/** Stripe will not open a checkout below this. */
export const STRIPE_MIN_CHARGE_CENTS = 50;

/** Temporary Shorts / Stories upsell (€1.99) until audience-based Shorts pricing ships. */
export const BOOST_SHORTS_UPSELL_CENTS = 199;

export function boostQuoteCents(audience: number, multiplier: number, gateway: BoostGateway): number {
    const cents = Math.round(audience * BOOST_UNIT_PRICE_EUR[gateway] * multiplier * 100);
    if (gateway === 'stripe' && cents > 0 && cents < STRIPE_MIN_CHARGE_CENTS) {
        return STRIPE_MIN_CHARGE_CENTS;
    }
    return cents;
}

export function boostTotalCents(
    audienceCents: number,
    placements: BoostPlacements = 'feed',
): number {
    return Math.max(0, audienceCents) + (placements === 'feed_and_stories' ? BOOST_SHORTS_UPSELL_CENTS : 0);
}

export function formatBoostEur(cents: number): string {
    return `EUR ${(cents / 100).toFixed(2)}`;
}

/**
 * Any boostable post can opt into Shorts. Prefer true when media is present;
 * text-only posts still get a Sponsored Short card from the caption.
 */
export function postSupportsShortsBoost(post: {
    mediaType?: string | null;
    mediaUrl?: string | null;
    media_url?: string | null;
    media_type?: string | null;
    thumbnailUrl?: string | null;
    mediaItems?: Array<{ type?: string | null; url?: string | null }> | null;
} | null | undefined): boolean {
    // Checkout always offers the Shorts upsell once a post is selected.
    return !!post;
}
