import { describe, expect, it } from 'vitest';
import {
    buildBoostReceiptRows,
    computeBoostReceiptTimeline,
    formatBoostReceiptAudience,
    formatBoostReceiptDuration,
    formatBoostReceiptGoal,
    formatBoostReceiptTotal,
} from './boostReceipt';

describe('boostReceipt formatting', () => {
    it('formats each boost goal with its matching icon', () => {
        expect(formatBoostReceiptGoal('views')).toEqual({ label: 'More views', icon: 'eye-outline' });
        expect(formatBoostReceiptGoal('profile_visits')).toEqual({ label: 'Profile visits', icon: 'person-outline' });
        expect(formatBoostReceiptGoal('messages')).toEqual({ label: 'Messages', icon: 'chatbubble-outline' });
        expect(formatBoostReceiptGoal(undefined)).toBeNull();
    });

    it('formats local radius with and without Shorts placement', () => {
        expect(formatBoostReceiptAudience(2, 'local', 'feed')).toEqual({
            primary: '2 km local radius',
            secondary: undefined,
        });
        expect(formatBoostReceiptAudience(2.5, 'regional', 'feed_and_stories')).toEqual({
            primary: '2.5 km regional radius',
            secondary: 'Newsfeed + Shorts',
        });
        expect(formatBoostReceiptAudience(undefined, 'national', 'feed')).toEqual({
            primary: 'National audience',
            secondary: undefined,
        });
    });

    it('formats duration with optional estimated reach', () => {
        expect(formatBoostReceiptDuration(6, 150)).toBe('6h · ~150 users');
        expect(formatBoostReceiptDuration(72, 1200)).toBe('3d · ~1,200 users');
        expect(formatBoostReceiptDuration(12, null)).toBe('12h');
        expect(formatBoostReceiptDuration(24, 0)).toBe('24h');
    });

    it('formats total paid with payment method', () => {
        expect(formatBoostReceiptTotal(349, 'Stripe')).toEqual({
            amount: '€3.49',
            via: 'via Stripe',
        });
        expect(formatBoostReceiptTotal(500)).toEqual({
            amount: '€5.00',
            via: 'via Stripe',
        });
        expect(formatBoostReceiptTotal(null)).toBeNull();
    });

    it('builds complete ordered rows and skips missing fields gracefully', () => {
        const full = buildBoostReceiptRows({
            postTitle: 'Light camera action',
            goal: 'views',
            radiusKm: 2,
            feedType: 'local',
            placements: 'feed_and_stories',
            durationHours: 6,
            estimatedReachCount: 150,
            amountCents: 349,
            paymentMethod: 'Stripe',
        });
        expect(full.rows.map((r) => r.key)).toEqual(['goal', 'audience', 'duration']);
        expect(full.rows[0]).toMatchObject({ label: 'Goal', value: 'More views' });
        expect(full.rows[1]).toMatchObject({
            label: 'Audience',
            value: '2 km local radius',
            secondaryValue: 'Newsfeed + Shorts',
        });
        expect(full.rows[2]).toMatchObject({ label: 'Duration', value: '6h · ~150 users' });
        expect(full.total).toEqual({ amount: '€3.49', via: 'via Stripe' });

        const empty = buildBoostReceiptRows(null);
        expect(empty.rows).toEqual([]);
        expect(empty.total).toBeNull();
    });

    it('computes a sub-second monotonic timeline for a 6-block receipt', () => {
        const timeline = computeBoostReceiptTimeline(6);
        expect(timeline.totalMs).toBeGreaterThanOrEqual(550);
        expect(timeline.totalMs).toBeLessThanOrEqual(750);
        expect(timeline.blockWindows).toHaveLength(6);
        for (const win of timeline.blockWindows) {
            const [a, b, c, d] = win.inputRange;
            expect(a).toBeLessThan(b);
            expect(b).toBeLessThan(c);
            expect(c).toBeLessThan(d);
            expect(d).toBeLessThanOrEqual(1);
        }
    });
});
