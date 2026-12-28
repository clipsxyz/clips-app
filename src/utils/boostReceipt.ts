export type BoostReceiptGoal = 'views' | 'profile_visits' | 'messages';
export type BoostReceiptFeedType = 'local' | 'regional' | 'national';
export type BoostReceiptPlacements = 'feed' | 'feed_and_stories';

export interface BoostActivatedReceipt {
    postId?: string;
    postTitle?: string;
    postThumbnailUri?: string;
    goal?: BoostReceiptGoal;
    radiusKm?: number;
    feedType?: BoostReceiptFeedType;
    placements?: BoostReceiptPlacements;
    durationHours?: number;
    estimatedReachCount?: number | null;
    amountCents?: number | null;
    paymentMethod?: string;
    action?: 'create' | 'extend';
}

export interface FormattedBoostReceiptRow {
    key: 'goal' | 'audience' | 'duration';
    icon: string;
    label: string;
    value: string;
    secondaryValue?: string;
}

export interface FormattedBoostTotal {
    amount: string;
    via: string;
}

export function formatBoostReceiptGoal(goal?: BoostReceiptGoal): { label: string; icon: string } | null {
    if (goal === 'views') return { label: 'More views', icon: 'eye-outline' };
    if (goal === 'profile_visits') return { label: 'Profile visits', icon: 'person-outline' };
    if (goal === 'messages') return { label: 'Messages', icon: 'chatbubble-outline' };
    return null;
}

export function formatBoostRadiusKm(radiusKm: number): string {
    const rounded = Number(radiusKm.toFixed(1));
    return Number.isInteger(rounded) ? `${rounded} km` : `${rounded.toFixed(1)} km`;
}

export function formatBoostReceiptAudience(
    radiusKm?: number,
    feedType?: BoostReceiptFeedType,
    placements?: BoostReceiptPlacements,
): { primary: string; secondary?: string } | null {
    const hasRadius = typeof radiusKm === 'number' && Number.isFinite(radiusKm) && radiusKm > 0;
    const scopeWord =
        feedType === 'local'
            ? 'local'
            : feedType === 'regional'
                ? 'regional'
                : feedType === 'national'
                    ? 'national'
                    : null;

    let primary: string | null = null;
    if (hasRadius && scopeWord) {
        primary = `${formatBoostRadiusKm(radiusKm)} ${scopeWord} radius`;
    } else if (hasRadius) {
        primary = `${formatBoostRadiusKm(radiusKm)} radius`;
    } else if (scopeWord) {
        primary = `${scopeWord.charAt(0).toUpperCase()}${scopeWord.slice(1)} audience`;
    }

    const secondary = placements === 'feed_and_stories' ? 'Newsfeed + Shorts' : undefined;

    if (!primary && !secondary) return null;
    if (!primary && secondary) return { primary: secondary };
    return { primary: primary!, secondary };
}

export function formatBoostReceiptDuration(
    durationHours?: number,
    estimatedReachCount?: number | null,
): string | null {
    if (typeof durationHours !== 'number' || !Number.isFinite(durationHours) || durationHours <= 0) {
        return null;
    }
    const base = durationHours === 72 ? '3d' : `${Math.round(durationHours)}h`;
    if (
        typeof estimatedReachCount === 'number'
        && Number.isFinite(estimatedReachCount)
        && estimatedReachCount > 0
    ) {
        const reach = Math.round(estimatedReachCount).toLocaleString('en-US');
        return `${base} · ~${reach} users`;
    }
    return base;
}

export function formatBoostReceiptTotal(
    amountCents?: number | null,
    paymentMethod?: string,
): FormattedBoostTotal | null {
    if (typeof amountCents !== 'number' || !Number.isFinite(amountCents) || amountCents <= 0) {
        return null;
    }
    const method = (paymentMethod || 'Stripe').trim() || 'Stripe';
    return {
        amount: `€${(amountCents / 100).toFixed(2)}`,
        via: `via ${method}`,
    };
}

export function buildBoostReceiptRows(receipt?: BoostActivatedReceipt | null): {
    rows: FormattedBoostReceiptRow[];
    total: FormattedBoostTotal | null;
} {
    if (!receipt) return { rows: [], total: null };

    const rows: FormattedBoostReceiptRow[] = [];

    const goal = formatBoostReceiptGoal(receipt.goal);
    if (goal) {
        rows.push({
            key: 'goal',
            icon: goal.icon,
            label: 'Goal',
            value: goal.label,
        });
    }

    const audience = formatBoostReceiptAudience(receipt.radiusKm, receipt.feedType, receipt.placements);
    if (audience) {
        rows.push({
            key: 'audience',
            icon: 'location-outline',
            label: 'Audience',
            value: audience.primary,
            secondaryValue: audience.secondary,
        });
    }

    const duration = formatBoostReceiptDuration(receipt.durationHours, receipt.estimatedReachCount);
    if (duration) {
        rows.push({
            key: 'duration',
            icon: 'time-outline',
            label: 'Duration',
            value: duration,
        });
    }

    const total = formatBoostReceiptTotal(receipt.amountCents, receipt.paymentMethod);
    return { rows, total };
}

export interface BoostReceiptTimelineWindow {
    inputRange: [number, number, number, number];
}

export interface BoostReceiptTimeline {
    totalMs: number;
    backdropEnd: number;
    shellInputRange: [number, number, number, number];
    blockWindows: BoostReceiptTimelineWindow[];
}

function easeOutInputRange(startMs: number, endMs: number, totalMs: number): [number, number, number, number] {
    const s = startMs / totalMs;
    const e = endMs / totalMs;
    const d = e - s;
    return [s, s + d * 0.35, s + d * 0.7, e];
}

/**
 * Compute normalized 0..1 interpolation windows for a single native-driver progress clock
 * (zero JS setTimeout delays between blocks). Full 6-block receipt settles in ~615ms.
 */
export function computeBoostReceiptTimeline(blockCount: number): BoostReceiptTimeline {
    const count = Math.max(1, Math.floor(blockCount));
    const leadInMs = 60;
    const stepMs = 65;
    const blockDurationMs = 210;
    const shellDurationMs = 175;
    const backdropDurationMs = 145;
    const lastEndMs = leadInMs + (count - 1) * stepMs + blockDurationMs;
    const totalMs = Math.max(360, lastEndMs + 20);

    const blockWindows: BoostReceiptTimelineWindow[] = [];
    for (let i = 0; i < count; i += 1) {
        const startMs = leadInMs + i * stepMs;
        blockWindows.push({
            inputRange: easeOutInputRange(startMs, startMs + blockDurationMs, totalMs),
        });
    }

    return {
        totalMs,
        backdropEnd: Math.min(1, backdropDurationMs / totalMs),
        shellInputRange: easeOutInputRange(0, shellDurationMs, totalMs),
        blockWindows,
    };
}
