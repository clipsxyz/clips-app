/** Posts longer than this keep the smaller type scale; all editorial cards left-align. */
export const EDITORIAL_TEXT_CARD_LONG_CHARS = 90;

export type EditorialTextCardCopy = {
    headline: string | null;
    body: string;
};

function createdAtMs(value: number | string | null | undefined): number | null {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value < 1e12 ? value * 1000 : value;
    }
    if (typeof value === 'string' && value.trim()) {
        const asNum = Number(value);
        if (Number.isFinite(asNum) && asNum > 0) {
            return asNum < 1e12 ? asNum * 1000 : asNum;
        }
        const parsed = Date.parse(value);
        if (!Number.isNaN(parsed)) return parsed;
    }
    return null;
}

/** Compact uppercase relative time for the card footer, e.g. 2W. */
export function formatEditorialCardTime(createdAt: number | string | null | undefined): string {
    const ts = createdAtMs(createdAt);
    if (ts == null) return '';
    const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (seconds < 60) return 'NOW';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}M`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}H`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}D`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks}W`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}MO`;
    const years = Math.max(1, Math.floor(days / 365));
    return `${years}Y`;
}

function cleanEditorialPlace(value?: string | null): string {
    const loc = String(value || '')
        .replace(/^(venue:|landmark:)/i, '')
        .trim();
    if (!loc || loc === 'Unknown Location') return '';
    return loc;
}

/** Prefer the shorter local place so the footer stamp stays clear of Learn more. */
export function shortEditorialPlaceName(
    locationLabel?: string | null,
    locationLocal?: string | null,
): string {
    const local = cleanEditorialPlace(locationLocal);
    const label = cleanEditorialPlace(locationLabel);
    const firstSegment = label.split(',')[0]?.trim() || '';
    const candidates = [local, firstSegment, label].filter(Boolean);
    if (candidates.length === 0) return '';
    candidates.sort((a, b) => a.length - b.length);
    return candidates[0].toUpperCase();
}

/** Uppercase location + compact time, e.g. ROME · 2W. */
export function formatEditorialCardMeta(
    locationLabel?: string | null,
    createdAt?: number | string | null,
    locationLocal?: string | null,
): string {
    const place = shortEditorialPlaceName(locationLabel, locationLocal);
    const time = formatEditorialCardTime(createdAt);
    if (place && time) return `${place} · ${time}`;
    return place || time;
}

/**
 * Split GazetteerDigest-style copy into a headline and body when both exist.
 * Prefers sourceTitle, then a blank-line or first-line break.
 */
export function splitEditorialTextCardCopy(
    text: string,
    sourceTitle?: string | null,
): EditorialTextCardCopy {
    const trimmed = String(text || '').trim();
    if (!trimmed) return { headline: null, body: '' };

    const title = String(sourceTitle || '').trim();
    if (title) {
        if (trimmed.toLowerCase().startsWith(title.toLowerCase())) {
            const rest = trimmed.slice(title.length).replace(/^[\s:–—-]+/, '').trim();
            if (rest) return { headline: title, body: rest };
        }
        if (trimmed.toLowerCase() !== title.toLowerCase()) {
            return { headline: title, body: trimmed };
        }
    }

    const blocks = trimmed.split(/\n\s*\n/);
    if (blocks.length >= 2) {
        const headline = blocks[0].trim();
        const body = blocks.slice(1).join('\n\n').trim();
        if (headline && body && headline.length <= 160 && !headline.includes('\n')) {
            return { headline, body };
        }
    }

    const nl = trimmed.indexOf('\n');
    if (nl > 0) {
        const headline = trimmed.slice(0, nl).trim();
        const body = trimmed.slice(nl + 1).trim();
        if (headline && body && headline.length <= 120) {
            return { headline, body };
        }
    }

    return { headline: null, body: trimmed };
}

export function isEditorialLongCopy(text: string, headline?: string | null): boolean {
    if (headline && headline.trim()) return true;
    return String(text || '').trim().length > EDITORIAL_TEXT_CARD_LONG_CHARS;
}

/** Body line budget so curated / digest copy ends above the card footer. */
export function editorialBodyMaxLines(hasHeadline: boolean): number {
    return hasHeadline ? 6 : 7;
}

/** Clamp only curated, RSS, digest, or headline cards. User posts show in full. */
export function shouldClampEditorialTextCard(opts: {
    isCurated?: boolean;
    sourceType?: string | null;
    headline?: string | null;
}): boolean {
    if (opts.isCurated === true || opts.sourceType === 'rss') return true;
    return Boolean(opts.headline && opts.headline.trim());
}
