import { fetchFeedCounts, fetchPostsPage, type FeedCountRow } from '../api/client';

/** Welcoming lines. `{name}` is the handle with the @place suffix removed. */
export const DISCOVER_GREETINGS = [
    "Let's go social traveling, {name}",
    'Where in the world are we dropping next, {name}?',
    'Explore any street, anywhere, {name}',
    "What's happening around the corner, {name}?",
    'Pick a place to explore today, {name}',
    'Ready when you are, {name}',
    'Somewhere new is waiting, {name}',
    "Let's see what's out there, {name}",
] as const;

const FALLBACK_CITIES = [
    'Paris', 'London', 'Rome', 'Madrid', 'Berlin', 'Tokyo',
    'New York', 'Sydney', 'Toronto', 'Singapore', 'Amsterdam', 'Dublin',
];

const FALLBACK_HUBS = [
    'New York', 'London', 'Tokyo', 'Berlin', 'Paris', 'Los Angeles', 'Sydney', 'Dublin',
];

const FALLBACK_STREETS = [
    'Old Cabra Road', 'Grafton Street', "O'Connell Street", 'Camden Street', 'Henry Street',
];

/** Featured Destination Launcher cities (global curated set). */
export const DISCOVER_FEATURED_DESTINATIONS = [
    'Rome',
    'Madrid',
    'Tokyo',
    'New York',
    'London',
    'Paris',
] as const;

const DESTINATION_COUNTRY: Record<string, string> = {
    rome: 'Italy',
    madrid: 'Spain',
    tokyo: 'Japan',
    'new york': 'USA',
    london: 'UK',
    paris: 'France',
    dublin: 'Ireland',
    berlin: 'Germany',
    sydney: 'Australia',
    amsterdam: 'Netherlands',
    toronto: 'Canada',
    singapore: 'Singapore',
    'los angeles': 'USA',
    cork: 'Ireland',
    galway: 'Ireland',
};

const STREET_RE = /\b(road|street|st\.|avenue|ave\.?|lane|quay|drive|terrace|parade|square|row)\b/i;

export type DiscoverDestination = {
    city: string;
    country: string;
    sampleCount: number;
};

export type DiscoverPromptIcon = 'compass-outline' | 'pulse-outline' | 'location-outline' | 'people-outline';

export type DiscoverPrompt = {
    city: string;
    label: string;
    icon: DiscoverPromptIcon;
    /** Following opens the people-you-follow feed. Everything else opens that place. */
    action?: 'following';
};

export type DiscoverActivePlaces = {
    cities: string[];
    streets: string[];
    neighborhoods: string[];
    /** Lowercased place → sample count from the recent feed window (client fallback). */
    sampleCounts?: Record<string, number>;
};

type CountedPlace = { name: string; count: number };

/** Top regional pill label: "County Dublin" / "Co Dublin" → "Dublin" so it doesn't truncate. */
export function discoverRegionalPillLabel(regional?: string | null, fallback = 'Regional'): string {
    const raw = String(regional || '').trim();
    if (!raw) return fallback;
    const stripped = raw.replace(/^(county|co\.?)\s+/i, '').trim();
    return stripped || raw;
}

function destinationCountryFor(city: string): string {
    const key = city.trim().toLowerCase();
    return DESTINATION_COUNTRY[key] || 'Worldwide';
}

/**
 * 5–6 Destination Launcher cities: active feed places first, then curated globals.
 */
export function buildDiscoverDestinations(
    places: DiscoverActivePlaces,
    limit = 6,
): DiscoverDestination[] {
    const cap = Math.max(5, Math.min(6, limit));
    const out: DiscoverDestination[] = [];
    const seen = new Set<string>();

    const push = (rawName: string, sampleCount = 0) => {
        const city = discoverRegionalPillLabel(rawName, '').trim();
        if (!city || city.length < 2) return;
        const key = city.toLowerCase();
        if (seen.has(key)) return;
        // Skip street-level places in the city launcher.
        if (isStreet(city)) return;
        seen.add(key);
        out.push({
            city,
            country: destinationCountryFor(city),
            sampleCount: Math.max(0, sampleCount),
        });
    };

    for (const place of tally(places.cities || [])) {
        if (out.length >= cap) break;
        const sample =
            places.sampleCounts?.[place.name.toLowerCase()]
            ?? places.sampleCounts?.[discoverRegionalPillLabel(place.name).toLowerCase()]
            ?? place.count;
        push(place.name, sample);
    }

    for (const city of DISCOVER_FEATURED_DESTINATIONS) {
        if (out.length >= cap) break;
        push(city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }

    for (const city of FALLBACK_CITIES) {
        if (out.length >= cap) break;
        push(city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }

    return out.slice(0, cap);
}

/** `JoJo@Dublin` and `@JoJo@Dublin` both become `JoJo`. */
export function discoverDisplayName(handle?: string | null, fallbackName?: string | null): string {
    const fromHandle = String(handle || '').replace(/^@/, '').split('@')[0].trim();
    if (fromHandle) return fromHandle;
    const fromName = String(fallbackName || '').split('@')[0].trim().split(/\s+/)[0];
    return fromName || 'Friend';
}

export function discoverGreeting(index: number, name: string): string {
    const template = DISCOVER_GREETINGS[((index % DISCOVER_GREETINGS.length) + DISCOVER_GREETINGS.length) % DISCOVER_GREETINGS.length];
    return template.replace('{name}', name);
}

function readPlace(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function isStreet(name: string): boolean {
    return STREET_RE.test(name);
}

function tally(names: string[]): CountedPlace[] {
    const map = new Map<string, CountedPlace>();
    for (const raw of names) {
        const name = raw.trim();
        if (name.length < 2) continue;
        const key = name.toLowerCase();
        const prev = map.get(key);
        if (prev) prev.count += 1;
        else map.set(key, { name, count: 1 });
    }
    return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function pickPlace(active: string[], fallback: string[], tick: number, blocked: Set<string>): string {
    const fromActive = tally(active).map((place) => place.name).filter((name) => !blocked.has(name.toLowerCase()));
    const pool = fromActive.length > 0
        ? fromActive
        : fallback.filter((name) => !blocked.has(name.toLowerCase()));
    if (pool.length === 0) return fallback[0];
    const index = ((tick % pool.length) + pool.length) % pool.length;
    return pool[index];
}

/**
 * Recent posts' author home places — the same local/regional strings the feed matches.
 * Falls back to an empty pool when the feed can't be read; callers use the curated list.
 */
function bumpSample(counts: Record<string, number>, name: string) {
    const key = name.trim().toLowerCase();
    if (key.length < 2) return;
    counts[key] = (counts[key] || 0) + 1;
}

export async function loadDiscoverActivePlaces(): Promise<DiscoverActivePlaces> {
    try {
        const response = await fetchPostsPage(0, 40, ' ') as { items?: unknown };
        const items = Array.isArray(response?.items) ? response.items : [];
        const cities: string[] = [];
        const streets: string[] = [];
        const neighborhoods: string[] = [];
        const sampleCounts: Record<string, number> = {};
        for (const item of items) {
            if (!item || typeof item !== 'object') continue;
            const row = item as Record<string, unknown>;
            const author = row.user && typeof row.user === 'object' ? row.user as Record<string, unknown> : {};
            const local = readPlace(row.userLocal) || readPlace(author.location_local) || readPlace(author.local);
            const regional = readPlace(row.userRegional) || readPlace(author.location_regional) || readPlace(author.regional);
            const national = readPlace(row.userNational) || readPlace(author.location_national) || readPlace(author.national);
            const nationalKey = national.toLowerCase();
            if (regional && regional.toLowerCase() !== nationalKey) {
                cities.push(regional);
                bumpSample(sampleCounts, regional);
            }
            if (!local || local.toLowerCase() === nationalKey) continue;
            if (regional && local.toLowerCase() === regional.toLowerCase()) continue;
            bumpSample(sampleCounts, local);
            if (isStreet(local)) streets.push(local);
            else neighborhoods.push(local);
        }
        return { cities, streets, neighborhoods, sampleCounts };
    } catch {
        return { cities: [], streets: [], neighborhoods: [], sampleCounts: {} };
    }
}

/** Compass city, pulse hub, pin street, then the Following feed. */
export function buildDiscoverPrompts(places: DiscoverActivePlaces, tick: number): DiscoverPrompt[] {
    const blocked = new Set<string>();
    const city = pickPlace(places.cities, FALLBACK_CITIES, tick, blocked);
    blocked.add(city.toLowerCase());
    const hub = pickPlace(places.cities, FALLBACK_HUBS, tick + 1, blocked);
    blocked.add(hub.toLowerCase());
    const streetPool = places.streets.length > 0 ? places.streets : places.neighborhoods;
    const street = pickPlace(streetPool, FALLBACK_STREETS, tick, blocked);
    return [
        { city, label: `Let's go to the ${city} feed`, icon: 'compass-outline' },
        { city: hub, label: `What's happening in ${hub}`, icon: 'pulse-outline' },
        { city: street, label: `Drop into ${street}`, icon: 'location-outline' },
        { city: 'following', label: 'Check out people you follow', icon: 'people-outline', action: 'following' },
    ];
}

/** Stable id for a launcher row → feed-counts response key. */
export function discoverPromptCountId(item: DiscoverPrompt): string {
    if (item.action === 'following') return 'following';
    return `place:${String(item.city || '').trim().toLowerCase()}`;
}

export function discoverPromptFeedFilter(item: DiscoverPrompt): string {
    if (item.action === 'following') return 'Following';
    return String(item.city || '').trim();
}

export function formatDiscoverFeedBadge(row?: FeedCountRow | null): string | null {
    if (!row) return null;
    const fresh = Math.max(0, Number(row.new_count) || 0);
    const total = Math.max(0, Number(row.count) || 0);
    if (fresh > 0) {
        const n = fresh > 99 ? '99+' : String(fresh);
        return fresh === 1 ? '1 new' : `${n} new`;
    }
    if (total <= 0) return null;
    const n = total > 99 ? '99+' : String(total);
    return total === 1 ? '1 story' : `${n} stories`;
}

/** Compact secondary line under the destination city (live count preferred, else country). */
export function formatDiscoverDestinationCue(
    destination: DiscoverDestination,
    countRow?: FeedCountRow | null,
): string {
    const badge = formatDiscoverFeedBadge(countRow);
    if (badge) return badge;
    if (destination.sampleCount > 0) {
        return destination.sampleCount === 1 ? '1 story' : `${destination.sampleCount} stories`;
    }
    return destination.country;
}

/** Client sample tallies so badges still show when feed-counts is unavailable. */
export function discoverPromptCountsFromSample(
    prompts: DiscoverPrompt[],
    sampleCounts: Record<string, number> | undefined,
): Record<string, FeedCountRow> {
    const out: Record<string, FeedCountRow> = {};
    if (!sampleCounts) return out;
    for (const item of prompts) {
        if (item.action === 'following') continue;
        const key = String(item.city || '').trim().toLowerCase();
        const count = Math.max(0, Number(sampleCounts[key]) || 0);
        if (count <= 0) continue;
        out[discoverPromptCountId(item)] = {
            count,
            new_count: 0,
            filter: discoverPromptFeedFilter(item),
        };
    }
    return out;
}

/** Batch-count the current Gazetteer One jump rows (API first, sample fallback). */
export async function loadDiscoverPromptCounts(
    prompts: DiscoverPrompt[],
    sampleCounts?: Record<string, number>,
): Promise<Record<string, FeedCountRow>> {
    const scopes = prompts.map((item) => ({
        id: discoverPromptCountId(item),
        filter: discoverPromptFeedFilter(item),
    }));
    const fromApi = await fetchFeedCounts(scopes);
    const fromSample = discoverPromptCountsFromSample(prompts, sampleCounts);
    const out: Record<string, FeedCountRow> = { ...fromSample };
    for (const [id, row] of Object.entries(fromApi)) {
        const apiCount = Math.max(0, Number(row?.count) || 0);
        const apiNew = Math.max(0, Number(row?.new_count) || 0);
        if (apiCount > 0 || apiNew > 0) {
            out[id] = row;
            continue;
        }
        if (!out[id]) {
            out[id] = row;
        }
    }
    return out;
}
