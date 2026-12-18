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
    'Lisbon', 'Barcelona', 'Vienna', 'Prague', 'Seoul', 'Melbourne',
    'Chicago', 'Dubai', 'Mumbai', 'Cape Town',
];

const FALLBACK_HUBS = [
    'New York', 'London', 'Tokyo', 'Berlin', 'Paris', 'Los Angeles', 'Sydney', 'Dublin',
];

/** Featured Destination Launcher cities (global curated set). */
export const DISCOVER_FEATURED_DESTINATIONS = [
    'Dublin',
    'Rome',
    'Madrid',
    'Tokyo',
    'New York',
    'London',
    'Paris',
] as const;

/** Curated “Around the world” shelf (globals beyond the launcher set). */
export const DISCOVER_WORLD_DESTINATIONS = [
    'Tokyo',
    'New York',
    'London',
    'Paris',
    'Sydney',
    'Berlin',
    'Amsterdam',
    'Singapore',
    'Toronto',
    'Los Angeles',
] as const;

/** Curated streets / venues for the third empty-search shelf + Drop into prompt. */
export const DISCOVER_POPULAR_SPOTS: ReadonlyArray<{
    name: string;
    region: string;
    /** Optional country for region matching (e.g. California → United States). */
    country?: string;
}> = [
    { name: 'Temple Bar', region: 'Dublin', country: 'Ireland' },
    { name: 'Grafton Street', region: 'Dublin', country: 'Ireland' },
    { name: "O'Connell Street", region: 'Dublin', country: 'Ireland' },
    { name: 'Times Square', region: 'New York', country: 'United States' },
    { name: 'Hollywood Boulevard', region: 'California', country: 'United States' },
    { name: 'Santa Monica Pier', region: 'California', country: 'United States' },
    { name: 'Golden Gate Bridge', region: 'California', country: 'United States' },
    { name: 'Venice Beach', region: 'California', country: 'United States' },
    { name: 'Shibuya', region: 'Tokyo', country: 'Japan' },
    { name: 'La Rambla', region: 'Barcelona', country: 'Spain' },
    { name: 'Camden Market', region: 'London', country: 'United Kingdom' },
    { name: 'Montmartre', region: 'Paris', country: 'France' },
];

/** Shared travel/cityscape still when a place has no curated or feed cover. */
export const DISCOVER_DEFAULT_COVER =
    'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=720&q=70';

/**
 * Curated landmark / cityscape covers shared by every shelf.
 * Mix of Unsplash + Wikimedia so every featured city/spot stays distinct and loadable.
 */
export const DISCOVER_DESTINATION_COVERS: Record<string, string> = {
    // Unsplash cityscapes — Wikimedia thumbs often fail on device Image and fall through to notebook default.
    dublin: 'https://images.unsplash.com/photo-1569336415962-a4bd9f69cd83?auto=format&fit=crop&w=720&q=70',
    madrid: 'https://images.unsplash.com/photo-1539037116277-4db20889f2d4?auto=format&fit=crop&w=720&q=70',
    spain: 'https://images.unsplash.com/photo-1539037116277-4db20889f2d4?auto=format&fit=crop&w=720&q=70',
    rome: 'https://images.unsplash.com/photo-1552832230-c0197dd311b5?auto=format&fit=crop&w=720&q=70',
    italy: 'https://images.unsplash.com/photo-1552832230-c0197dd311b5?auto=format&fit=crop&w=720&q=70',
    tokyo: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=720&q=70',
    japan: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=720&q=70',
    'new york': 'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?auto=format&fit=crop&w=720&q=70',
    usa: 'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?auto=format&fit=crop&w=720&q=70',
    london: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=720&q=70',
    uk: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=720&q=70',
    paris: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=720&q=70',
    france: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=720&q=70',
    berlin: 'https://images.unsplash.com/photo-1560969184-10fe8719e047?auto=format&fit=crop&w=720&q=70',
    germany: 'https://images.unsplash.com/photo-1560969184-10fe8719e047?auto=format&fit=crop&w=720&q=70',
    sydney: 'https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?auto=format&fit=crop&w=720&q=70',
    australia: 'https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?auto=format&fit=crop&w=720&q=70',
    amsterdam: 'https://images.unsplash.com/photo-1534351590666-13e3e96b5017?auto=format&fit=crop&w=720&q=70',
    netherlands: 'https://images.unsplash.com/photo-1534351590666-13e3e96b5017?auto=format&fit=crop&w=720&q=70',
    singapore: 'https://images.unsplash.com/photo-1525625293386-3f8f99389edd?auto=format&fit=crop&w=720&q=70',
    toronto: 'https://images.unsplash.com/photo-1517935706615-2717063c2225?auto=format&fit=crop&w=720&q=70',
    canada: 'https://images.unsplash.com/photo-1517935706615-2717063c2225?auto=format&fit=crop&w=720&q=70',
    'los angeles': 'https://images.unsplash.com/photo-1534190760961-74e8c1c5c3da?auto=format&fit=crop&w=720&q=70',
    barcelona: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=720&q=70',
    lisbon: 'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=720&q=70',
    vienna: 'https://images.unsplash.com/photo-1516550893923-42d28e5677af?auto=format&fit=crop&w=720&q=70',
    prague: 'https://images.unsplash.com/photo-1541849546-216549ae216d?auto=format&fit=crop&w=720&q=70',
    ireland: 'https://images.unsplash.com/photo-1569336415962-a4bd9f69cd83?auto=format&fit=crop&w=720&q=70',
    cork: 'https://images.unsplash.com/photo-1565008447742-97f6f38c985c?auto=format&fit=crop&w=720&q=70',
    galway: 'https://images.unsplash.com/photo-1528728329032-2972f65dfb3f?auto=format&fit=crop&w=720&q=70',
    'temple bar': 'https://images.unsplash.com/photo-1519677100203-a0e668c92439?auto=format&fit=crop&w=720&q=70',
    'ha\'penny bridge': 'https://images.unsplash.com/photo-1578662996442-48f60103fc96?auto=format&fit=crop&w=720&q=70',
    'hapenny bridge': 'https://images.unsplash.com/photo-1578662996442-48f60103fc96?auto=format&fit=crop&w=720&q=70',
    'grafton street': 'https://images.unsplash.com/photo-1467269204594-9661b134dd2b?auto=format&fit=crop&w=720&q=70',
    "o'connell street": 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b2/O%27Connell_Street%2C_Dublin.jpg/960px-O%27Connell_Street%2C_Dublin.jpg',
    'times square': 'https://images.unsplash.com/photo-1534430480872-3498386e7856?auto=format&fit=crop&w=720&q=70',
    'hollywood boulevard': 'https://images.unsplash.com/photo-1534190760961-74e8c1c5c3da?auto=format&fit=crop&w=720&q=70',
    'santa monica pier': 'https://images.unsplash.com/photo-1515896769750-31548aa180ed?auto=format&fit=crop&w=720&q=70',
    'golden gate bridge': 'https://images.unsplash.com/photo-1501594907352-04cda38ebc29?auto=format&fit=crop&w=720&q=70',
    'venice beach': 'https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=720&q=70',
    california: 'https://images.unsplash.com/photo-1534190760961-74e8c1c5c3da?auto=format&fit=crop&w=720&q=70',
    shibuya: 'https://images.unsplash.com/photo-1542051841857-5f90071e7989?auto=format&fit=crop&w=720&q=70',
    'la rambla': 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=720&q=70',
    'camden market': 'https://images.unsplash.com/photo-1526129318478-62ed807ebdf9?auto=format&fit=crop&w=720&q=70',
    montmartre: 'https://images.unsplash.com/photo-1499856871958-5b9627545d1a?auto=format&fit=crop&w=720&q=70',
};

/** Soft violet fallbacks when a cover image is missing or fails. */
export const DISCOVER_DESTINATION_FALLBACK_COLORS: Record<string, [string, string]> = {
    dublin: ['#1E1344', '#4C1D95'],
    madrid: ['#2E1065', '#7C3AED'],
    rome: ['#312E81', '#6366F1'],
    tokyo: ['#1E1B4B', '#A78BFA'],
    'new york': ['#0F172A', '#6D28D9'],
    london: ['#1E1344', '#8B5CF6'],
    paris: ['#2E1065', '#C4B5FD'],
    berlin: ['#1E1344', '#7C3AED'],
    sydney: ['#0F172A', '#6366F1'],
    amsterdam: ['#312E81', '#8B5CF6'],
    singapore: ['#2E1065', '#A78BFA'],
    toronto: ['#1E1B4B', '#6D28D9'],
    'los angeles': ['#0F172A', '#7C3AED'],
    barcelona: ['#2E1065', '#C4B5FD'],
};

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

/** One horizontal row in the Search places empty state. */
export type DiscoverShelfRow = {
    id: string;
    title: string;
    subtitle: string;
    items: DiscoverDestination[];
};

export type DiscoverPromptIcon = 'compass-outline' | 'pulse-outline' | 'location-outline';

export type DiscoverPrompt = {
    city: string;
    label: string;
    icon: DiscoverPromptIcon;
    /** following → Following feed; search → open Discover search; else open that place. */
    action?: 'following' | 'search';
};

/** Street/neighborhood seen in the feed, tagged with author home region/country. */
export type DiscoverLocalSpot = {
    name: string;
    regional?: string;
    national?: string;
};

export type DiscoverActivePlaces = {
    cities: string[];
    streets: string[];
    neighborhoods: string[];
    /** Streets/neighborhoods with region/country context for home-aware prompts. */
    localSpots?: DiscoverLocalSpot[];
    /** Lowercased place → sample count from the recent feed window (client fallback). */
    sampleCounts?: Record<string, number>;
    /** Lowercased place → still-image cover from a recent post with a real thumbnail. */
    covers?: Record<string, string>;
    /** Lowercased place → short headline/text from the latest post (last-resort card copy). */
    headlines?: Record<string, string>;
};

export type DiscoverUserPlaceHint = {
    local?: string | null;
    regional?: string | null;
    national?: string | null;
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
 * Destination rail: home regional → national, then suggested feed/curated places.
 * Never includes the user’s local place on the rail.
 */
export function buildDiscoverDestinations(
    places: DiscoverActivePlaces,
    limit = 6,
    userPlace?: DiscoverUserPlaceHint | null,
): DiscoverDestination[] {
    const cap = Math.max(5, Math.min(24, limit));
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

    const homeLocal = String(userPlace?.local || '').trim();
    const homeLocalKey = homeLocal.toLowerCase();
    const homeRegional = String(userPlace?.regional || '').trim();
    const homeNational = String(userPlace?.national || '').trim();
    // Rail slots: [0] regional, [1] national (MP4 preview), then suggested — never local.
    if (homeRegional) push(homeRegional, places.sampleCounts?.[homeRegional.toLowerCase()] || 0);
    if (homeNational) push(homeNational, places.sampleCounts?.[homeNational.toLowerCase()] || 0);

    const isHomeLocal = (rawName: string) => {
        if (!homeLocalKey) return false;
        const labeled = discoverRegionalPillLabel(rawName, '').trim().toLowerCase();
        const raw = rawName.trim().toLowerCase();
        return raw === homeLocalKey || labeled === homeLocalKey;
    };

    for (const place of tally(places.cities || [])) {
        if (out.length >= cap) break;
        if (isHomeLocal(place.name)) continue;
        const sample =
            places.sampleCounts?.[place.name.toLowerCase()]
            ?? places.sampleCounts?.[discoverRegionalPillLabel(place.name).toLowerCase()]
            ?? place.count;
        push(place.name, sample);
    }

    for (const city of DISCOVER_FEATURED_DESTINATIONS) {
        if (out.length >= cap) break;
        if (isHomeLocal(city)) continue;
        push(city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }

    for (const city of DISCOVER_WORLD_DESTINATIONS) {
        if (out.length >= cap) break;
        if (isHomeLocal(city)) continue;
        push(city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }

    for (const city of FALLBACK_CITIES) {
        if (out.length >= cap) break;
        if (isHomeLocal(city)) continue;
        push(city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }

    return out.slice(0, cap);
}

function pushDestination(
    out: DiscoverDestination[],
    seen: Set<string>,
    rawName: string,
    sampleCount = 0,
    countryOverride?: string,
) {
    const city = String(rawName || '').trim();
    if (!city || city.length < 2) return;
    const key = city.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
        city,
        country: countryOverride || destinationCountryFor(city),
        sampleCount: Math.max(0, sampleCount),
    });
}

/** Active feed cities first (SQLite/API sample), padded with featured so the row never empties. */
export function buildDiscoverTrendingShelf(
    places: DiscoverActivePlaces,
    limit = 8,
): DiscoverDestination[] {
    const cap = Math.max(4, Math.min(10, limit));
    const out: DiscoverDestination[] = [];
    const seen = new Set<string>();

    for (const place of tally(places.cities || [])) {
        if (out.length >= cap) break;
        if (isStreet(place.name)) continue;
        const sample =
            places.sampleCounts?.[place.name.toLowerCase()]
            ?? places.sampleCounts?.[discoverRegionalPillLabel(place.name).toLowerCase()]
            ?? place.count;
        pushDestination(out, seen, discoverRegionalPillLabel(place.name, place.name), sample);
    }

    for (const city of DISCOVER_FEATURED_DESTINATIONS) {
        if (out.length >= cap) break;
        pushDestination(out, seen, city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }

    return out.slice(0, cap);
}

/** Curated global cities for the “Around the world” shelf. */
export function buildDiscoverWorldShelf(
    places: DiscoverActivePlaces,
    exclude: Iterable<string> = [],
    limit = 8,
): DiscoverDestination[] {
    const cap = Math.max(4, Math.min(10, limit));
    const out: DiscoverDestination[] = [];
    const seen = new Set([...exclude].map((name) => name.trim().toLowerCase()).filter(Boolean));

    for (const city of DISCOVER_WORLD_DESTINATIONS) {
        if (out.length >= cap) break;
        pushDestination(out, seen, city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }
    for (const city of FALLBACK_CITIES) {
        if (out.length >= cap) break;
        pushDestination(out, seen, city, places.sampleCounts?.[city.toLowerCase()] || 0);
    }
    return out.slice(0, cap);
}

/** Neighborhoods / streets from the feed, then curated popular spots. */
export function buildDiscoverSpotsShelf(
    places: DiscoverActivePlaces,
    exclude: Iterable<string> = [],
    limit = 8,
): DiscoverDestination[] {
    const cap = Math.max(4, Math.min(10, limit));
    const out: DiscoverDestination[] = [];
    const seen = new Set([...exclude].map((name) => name.trim().toLowerCase()).filter(Boolean));

    const localPool = [
        ...tally(places.neighborhoods || []),
        ...tally(places.streets || []),
    ].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    for (const place of localPool) {
        if (out.length >= cap) break;
        const sample = places.sampleCounts?.[place.name.toLowerCase()] ?? place.count;
        pushDestination(out, seen, place.name, sample, 'Nearby spot');
    }

    for (const spot of DISCOVER_POPULAR_SPOTS) {
        if (out.length >= cap) break;
        pushDestination(
            out,
            seen,
            spot.name,
            places.sampleCounts?.[spot.name.toLowerCase()] || 0,
            spot.region,
        );
    }

    return out.slice(0, cap);
}

/** Stacked empty-query shelves for the Search places sheet. */
export function buildDiscoverSearchShelves(places: DiscoverActivePlaces): DiscoverShelfRow[] {
    const trending = buildDiscoverTrendingShelf(places, 8);
    const world = buildDiscoverWorldShelf(
        places,
        trending.map((item) => item.city),
        8,
    );
    const spots = buildDiscoverSpotsShelf(
        places,
        [...trending, ...world].map((item) => item.city),
        8,
    );
    return [
        {
            id: 'trending',
            title: 'Trending feeds',
            subtitle: '',
            items: trending,
        },
        {
            id: 'world',
            title: 'Live around the world',
            subtitle: '',
            items: world,
        },
        {
            id: 'spots',
            title: 'Local spot feeds',
            subtitle: '',
            items: spots,
        },
    ].filter((row) => row.items.length > 0);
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
    if (pool.length === 0) return fallback[0] || '';
    const index = ((tick % pool.length) + pool.length) % pool.length;
    return pool[index];
}

function normalizePlaceKey(value?: string | null): string {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^(county|co\.?|state of|state)\s+/i, '')
        .replace(/\s+/g, ' ');
}

/** Collapse common country aliases so "USA" matches "United States". */
function placeAliasKeys(value?: string | null): string[] {
    const key = normalizePlaceKey(value);
    if (!key) return [];
    const aliases: Record<string, string[]> = {
        usa: ['united states', 'united states of america', 'us', 'america'],
        us: ['united states', 'united states of america', 'usa', 'america'],
        'united states': ['usa', 'us', 'united states of america', 'america'],
        'united states of america': ['usa', 'us', 'united states', 'america'],
        america: ['usa', 'us', 'united states', 'united states of america'],
        uk: ['united kingdom', 'great britain', 'britain', 'england'],
        'united kingdom': ['uk', 'great britain', 'britain', 'england'],
        california: ['ca', 'calif'],
        ca: ['california', 'calif'],
        dublin: ['county dublin', 'co dublin'],
    };
    return [key, ...(aliases[key] || [])];
}

function placeKeysOverlap(a?: string | null, b?: string | null): boolean {
    const left = placeAliasKeys(a);
    const right = new Set(placeAliasKeys(b));
    if (left.length === 0 || right.size === 0) return false;
    return left.some((key) => right.has(key));
}

function spotMatchesUserHome(
    spot: {
        name?: string;
        regional?: string | null;
        national?: string | null;
        region?: string;
        country?: string;
    },
    user: DiscoverUserPlaceHint,
): 'region' | 'country' | null {
    const spotRegional = spot.regional || spot.region || '';
    const spotNational = spot.national || spot.country || '';
    const spotName = spot.name || '';
    // Name covers street/neighborhood strings that lack region/country metadata.
    if (
        placeKeysOverlap(spotRegional, user.regional) ||
        placeKeysOverlap(spotRegional, user.local) ||
        placeKeysOverlap(spotName, user.local) ||
        placeKeysOverlap(spotName, user.regional)
    ) {
        return 'region';
    }
    if (
        placeKeysOverlap(spotNational, user.national) ||
        placeKeysOverlap(spotRegional, user.national) ||
        placeKeysOverlap(spotNational, user.regional)
    ) {
        return 'country';
    }
    return null;
}

/**
 * Prefer feed streets/neighborhoods in the signed-in user's region/country,
 * then curated spots there. Never fall back to Dublin (or any foreign) streets.
 */
function pickHomeAwareSpot(
    places: DiscoverActivePlaces,
    user: DiscoverUserPlaceHint,
    tick: number,
    blocked: Set<string>,
): string | null {
    const feedSpots: DiscoverLocalSpot[] =
        places.localSpots && places.localSpots.length > 0
            ? places.localSpots
            : [
                  // Same shape as DiscoverLocalSpot / spotMatchesUserHome — name is the
                  // home-match key when regional/national were never recorded on the feed row.
                  ...(places.streets || []).map(
                      (name): DiscoverLocalSpot => ({
                          name,
                          regional: undefined,
                          national: undefined,
                      }),
                  ),
                  ...(places.neighborhoods || []).map(
                      (name): DiscoverLocalSpot => ({
                          name,
                          regional: undefined,
                          national: undefined,
                      }),
                  ),
              ];

    const regionFeed = feedSpots.filter(
        (spot) => spotMatchesUserHome(spot, user) === 'region' && !blocked.has(normalizePlaceKey(spot.name)),
    );
    const countryFeed = feedSpots.filter(
        (spot) => spotMatchesUserHome(spot, user) === 'country' && !blocked.has(normalizePlaceKey(spot.name)),
    );
    const feedPool = (regionFeed.length > 0 ? regionFeed : countryFeed).map((spot) => spot.name);
    if (feedPool.length > 0) {
        return pickPlace(feedPool, feedPool, tick, blocked);
    }

    const regionCurated = DISCOVER_POPULAR_SPOTS.filter(
        (spot) => spotMatchesUserHome(spot, user) === 'region' && !blocked.has(normalizePlaceKey(spot.name)),
    );
    const countryCurated = DISCOVER_POPULAR_SPOTS.filter(
        (spot) => spotMatchesUserHome(spot, user) === 'country' && !blocked.has(normalizePlaceKey(spot.name)),
    );
    const curatedPool = (regionCurated.length > 0 ? regionCurated : countryCurated).map((spot) => spot.name);
    if (curatedPool.length > 0) {
        return pickPlace(curatedPool, curatedPool, tick, blocked);
    }

    return null;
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

function isLikelyVideoUrl(url: string): boolean {
    return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url);
}

function readCoverUrl(value: unknown): string {
    if (typeof value !== 'string') return '';
    const url = value.trim();
    if (!url || /^(file:|content:|blob:|ph:|data:)/i.test(url)) return '';
    if (!/^https?:\/\//i.test(url)) return '';
    if (isLikelyVideoUrl(url)) return '';
    return url;
}

function readPostHeadline(row: Record<string, unknown>): string {
    const candidates = [
        row.caption,
        row.text,
        row.content,
        row.body,
        row.title,
        row.headline,
    ];
    for (const value of candidates) {
        if (typeof value !== 'string') continue;
        const trimmed = value.replace(/\s+/g, ' ').trim();
        if (trimmed.length >= 8) return trimmed.slice(0, 110);
    }
    return '';
}

/**
 * Prefer a still from a post that actually has image/video thumbnails —
 * skip text-only / image-less RSS rows so shelves don't lock onto blanks.
 */
function coverFromPost(row: Record<string, unknown>): string {
    const mediaType = String(row.mediaType || row.media_type || '').toLowerCase();
    if (mediaType === 'text') {
        // Text cards may still carry a link-preview still.
        const preview = row.linkPreview && typeof row.linkPreview === 'object'
            ? row.linkPreview as Record<string, unknown>
            : row.link_preview && typeof row.link_preview === 'object'
                ? row.link_preview as Record<string, unknown>
                : null;
        return (
            readCoverUrl(preview?.imageUrl)
            || readCoverUrl(preview?.image_url)
            || readCoverUrl(row.imageUrl)
            || readCoverUrl(row.image_url)
            || ''
        );
    }

    const mediaItems = Array.isArray(row.mediaItems)
        ? row.mediaItems
        : Array.isArray(row.media_items)
            ? row.media_items
            : [];
    for (const raw of mediaItems) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const type = String(item.type || '').toLowerCase();
        const poster = readCoverUrl(item.posterUrl) || readCoverUrl(item.poster_url)
            || readCoverUrl(item.thumbnailUrl) || readCoverUrl(item.thumbnail_url);
        if (poster) return poster;
        if (type === 'video' || type === 'text') continue;
        const url = readCoverUrl(item.url);
        if (url) return url;
    }

    const preview = row.linkPreview && typeof row.linkPreview === 'object'
        ? row.linkPreview as Record<string, unknown>
        : row.link_preview && typeof row.link_preview === 'object'
            ? row.link_preview as Record<string, unknown>
            : null;

    return (
        readCoverUrl(row.thumbnailUrl)
        || readCoverUrl(row.thumbnail_url)
        || readCoverUrl(row.posterUrl)
        || readCoverUrl(row.poster_url)
        || readCoverUrl(row.imageUrl)
        || readCoverUrl(row.image_url)
        || readCoverUrl(preview?.imageUrl)
        || readCoverUrl(preview?.image_url)
        || readCoverUrl(row.mediaUrl)
        || readCoverUrl(row.media_url)
        || ''
    );
}

function rememberCover(covers: Record<string, string>, place: string, url: string) {
    const key = place.trim().toLowerCase();
    if (!key || key.length < 2 || !url || covers[key]) return;
    covers[key] = url;
}

function rememberHeadline(headlines: Record<string, string>, place: string, headline: string) {
    const key = place.trim().toLowerCase();
    if (!key || key.length < 2 || !headline || headlines[key]) return;
    headlines[key] = headline;
}

/**
 * Ordered cover candidates for a shelf card:
 * curated city → feed thumb → curated region/country → shared default.
 * Curated landmarks win so shelves never show Colosseum-on-Temple-Bar mismatches.
 * Cards walk this list on Image onError so one bad URL never becomes a purple blank.
 */
export function buildDiscoverCoverCandidates(
    city: string,
    covers?: Record<string, string> | null,
    regionHint?: string | null,
): string[] {
    const key = city.trim().toLowerCase();
    const regionKey = String(regionHint || '').trim().toLowerCase();
    const out: string[] = [];
    const push = (url?: string | null) => {
        const value = String(url || '').trim();
        // Remote covers only — skip blank / data / relative paths that break Image in release.
        if (!/^https?:\/\//i.test(value) || out.includes(value)) return;
        out.push(value);
    };
    const curated = (key && DISCOVER_DESTINATION_COVERS[key]) || (regionKey && DISCOVER_DESTINATION_COVERS[regionKey]) || '';
    if (curated) {
        // Prefer curated landmarks so live feed thumbs (e.g. notebook posts) never replace them.
        push(curated);
        return out;
    }
    if (key) push(covers?.[key]);
    if (regionKey) push(covers?.[regionKey]);
    push(DISCOVER_DEFAULT_COVER);
    return out;
}

/** First usable cover URI (same cascade as buildDiscoverCoverCandidates). */
export function resolveDiscoverDestinationCover(
    city: string,
    covers?: Record<string, string> | null,
    regionHint?: string | null,
): string {
    return buildDiscoverCoverCandidates(city, covers, regionHint)[0] || DISCOVER_DEFAULT_COVER;
}

export function resolveDiscoverDestinationHeadline(
    city: string,
    headlines?: Record<string, string> | null,
    regionHint?: string | null,
): string | undefined {
    const key = city.trim().toLowerCase();
    const regionKey = String(regionHint || '').trim().toLowerCase();
    return (key && headlines?.[key]) || (regionKey && headlines?.[regionKey]) || undefined;
}

export function discoverDestinationFallbackColors(city: string): [string, string] {
    const key = city.trim().toLowerCase();
    return DISCOVER_DESTINATION_FALLBACK_COLORS[key] || ['#1E1344', '#6D28D9'];
}

/** Live feed-post count for shelf pills (feed-counts → sample → null). */
export function formatDiscoverShelfStoryBadge(
    destination: DiscoverDestination,
    countRow?: FeedCountRow | null,
): string | null {
    if (countRow) {
        const fresh = Math.max(0, Number(countRow.new_count) || 0);
        const total = Math.max(0, Number(countRow.count) || 0);
        if (fresh > 0) {
            const n = fresh > 99 ? '99+' : String(fresh);
            return fresh === 1 ? '1 feed post' : `${n} feed posts`;
        }
        if (total > 0) {
            const n = total > 99 ? '99+' : String(total);
            return total === 1 ? '1 post' : `${n} posts`;
        }
    }
    if (destination.sampleCount > 0) {
        return destination.sampleCount === 1 ? '1 post' : `${destination.sampleCount} posts`;
    }
    return null;
}

const DISCOVER_ACTIVE_PLACES_TTL_MS = 45_000;
let discoverActivePlacesCache: { at: number; data: DiscoverActivePlaces } | null = null;

export async function loadDiscoverActivePlaces(): Promise<DiscoverActivePlaces> {
    if (
        discoverActivePlacesCache &&
        Date.now() - discoverActivePlacesCache.at < DISCOVER_ACTIVE_PLACES_TTL_MS
    ) {
        return discoverActivePlacesCache.data;
    }

    try {
        // Pull a wider window so we can skip image-less RSS/text rows when picking covers.
        const response = await fetchPostsPage(0, 80, ' ') as { items?: unknown };
        const items = Array.isArray(response?.items) ? response.items : [];
        const cities: string[] = [];
        const streets: string[] = [];
        const neighborhoods: string[] = [];
        const localSpots: DiscoverLocalSpot[] = [];
        const sampleCounts: Record<string, number> = {};
        const covers: Record<string, string> = {};
        const headlines: Record<string, string> = {};
        for (const item of items) {
            if (!item || typeof item !== 'object') continue;
            const row = item as Record<string, unknown>;
            const author = row.user && typeof row.user === 'object' ? row.user as Record<string, unknown> : {};
            const local = readPlace(row.userLocal) || readPlace(author.location_local) || readPlace(author.local);
            const regional = readPlace(row.userRegional) || readPlace(author.location_regional) || readPlace(author.regional);
            const national = readPlace(row.userNational) || readPlace(author.location_national) || readPlace(author.national);
            const locationLabel = readPlace(row.locationLabel) || readPlace(row.location_label) || readPlace(row.location);
            const venue = readPlace(row.venue);
            const nationalKey = national.toLowerCase();
            const cover = coverFromPost(row);
            const headline = readPostHeadline(row);

            const attachPlace = (place: string, asCity = false) => {
                const clean = discoverRegionalPillLabel(place, place).trim() || place.trim();
                if (!clean) return;
                if (asCity && !isStreet(clean)) {
                    cities.push(clean);
                    bumpSample(sampleCounts, clean);
                }
                // Only lock a cover when this post actually has a usable still.
                if (cover) rememberCover(covers, clean, cover);
                if (headline) rememberHeadline(headlines, clean, headline);
            };

            const rememberLocalSpot = (name: string) => {
                const clean = name.trim();
                if (clean.length < 2) return;
                localSpots.push({
                    name: clean,
                    regional: regional || undefined,
                    national: national || undefined,
                });
            };

            if (regional && regional.toLowerCase() !== nationalKey) {
                attachPlace(regional, true);
            }
            if (locationLabel && locationLabel.toLowerCase() !== nationalKey) {
                attachPlace(locationLabel, !isStreet(locationLabel));
                if (isStreet(locationLabel) || venue) {
                    rememberLocalSpot(isStreet(locationLabel) ? locationLabel : (venue || locationLabel));
                    if (isStreet(locationLabel)) streets.push(locationLabel);
                    else if (venue) neighborhoods.push(venue);
                }
            }
            if (!local || local.toLowerCase() === nationalKey) continue;
            if (regional && local.toLowerCase() === regional.toLowerCase()) continue;
            bumpSample(sampleCounts, local);
            if (cover) rememberCover(covers, local, cover);
            if (headline) rememberHeadline(headlines, local, headline);
            rememberLocalSpot(local);
            if (isStreet(local)) streets.push(local);
            else neighborhoods.push(local);
        }
        const data: DiscoverActivePlaces = {
            cities,
            streets,
            neighborhoods,
            localSpots,
            sampleCounts,
            covers,
            headlines,
        };
        discoverActivePlacesCache = { at: Date.now(), data };
        return data;
    } catch {
        return {
            cities: [],
            streets: [],
            neighborhoods: [],
            localSpots: [],
            sampleCounts: {},
            covers: {},
            headlines: {},
        };
    }
}

/** Compass city, pulse hub, then a home-aware spot (or trending search). */
export function buildDiscoverPrompts(
    places: DiscoverActivePlaces,
    tick: number,
    userPlace?: DiscoverUserPlaceHint | null,
): DiscoverPrompt[] {
    const blocked = new Set<string>();
    const city = pickPlace(places.cities, FALLBACK_CITIES, tick, blocked);
    blocked.add(city.toLowerCase());
    const hub = pickPlace(places.cities, FALLBACK_HUBS, tick + 1, blocked);
    blocked.add(hub.toLowerCase());

    const hint: DiscoverUserPlaceHint = {
        local: userPlace?.local || null,
        regional: userPlace?.regional || null,
        national: userPlace?.national || null,
    };
    const homeSpot = pickHomeAwareSpot(places, hint, tick, blocked);

    const spotPrompt: DiscoverPrompt = homeSpot
        ? { city: homeSpot, label: `Drop into ${homeSpot}`, icon: 'location-outline' }
        : {
              city: 'trending',
              label: 'Explore trending feeds',
              icon: 'location-outline',
              action: 'search',
          };

    return [
        { city, label: `Let's go to the ${city} feed`, icon: 'compass-outline' },
        { city: hub, label: `What's happening in ${hub}`, icon: 'pulse-outline' },
        spotPrompt,
    ];
}

/** Stable id for a launcher row → feed-counts response key. */
export function discoverPromptCountId(item: DiscoverPrompt): string {
    if (item.action === 'following') return 'following';
    if (item.action === 'search') return 'search';
    return `place:${String(item.city || '').trim().toLowerCase()}`;
}

export function discoverPromptFeedFilter(item: DiscoverPrompt): string {
    if (item.action === 'following') return 'Following';
    if (item.action === 'search') return '';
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
    // Hide the pill when empty — never show a phantom count.
    if (total <= 0) return null;
    const n = total > 99 ? '99+' : String(total);
    // These counts are location feed posts (same as feed-counts / byLocation), not Shorts.
    return total === 1 ? '1 post' : `${n} posts`;
}

/** Compact secondary line under the destination city (live count preferred, else country). */
export function formatDiscoverDestinationCue(
    destination: DiscoverDestination,
    countRow?: FeedCountRow | null,
): string {
    const badge = formatDiscoverFeedBadge(countRow);
    if (badge) return badge;
    if (destination.sampleCount > 0) {
        return destination.sampleCount === 1 ? '1 post' : `${destination.sampleCount} posts`;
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
        if (item.action === 'following' || item.action === 'search') continue;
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
    const scopes = prompts
        .filter((item) => item.action !== 'search')
        .map((item) => ({
            id: discoverPromptCountId(item),
            filter: discoverPromptFeedFilter(item),
        }))
        .filter((scope) => Boolean(scope.filter));
    const fromApi = await fetchFeedCounts(scopes);
    const fromSample = discoverPromptCountsFromSample(prompts, sampleCounts);
    // Sample is fallback only when the API omitted a scope (network/error).
    // A real API zero must win — otherwise empty places keep a stale sample badge.
    const out: Record<string, FeedCountRow> = { ...fromSample };
    for (const [id, row] of Object.entries(fromApi)) {
        out[id] = row;
    }
    return out;
}
