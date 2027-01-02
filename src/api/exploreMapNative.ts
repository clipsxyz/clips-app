import { fetchPostsPage } from './posts';
import { fetchStoriesPage } from './stories';
import {
    geocodeLocation,
    searchLocations,
    type LocationSuggestion,
} from './locations';
import { getRuntimeEnv } from '../config/runtimeEnv';
import type { Post, Story } from '../types';

export type MapViewport = {
    latitude: number;
    longitude: number;
    latitudeDelta: number;
    longitudeDelta: number;
    north: number;
    south: number;
    east: number;
    west: number;
};

export type ExploreMapPlacePin = {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    placeId?: string | null;
    type?: LocationSuggestion['type'];
    subtitle?: string | null;
    thumbnailUrl?: string | null;
    clipCount?: number;
};

export type ExploreMapClipPin = {
    id: string;
    postId: string;
    name: string;
    latitude: number;
    longitude: number;
    thumbnailUrl?: string | null;
};

export type ExploreMapSearchResult = {
    areaLabel: string;
    places: ExploreMapPlacePin[];
    clips: Post[];
    previewClips: Post[];
    clipPins: ExploreMapClipPin[];
};

export const EXPLORE_SEARCH_TIMEOUT_MS = 12_000;

const VIEWPORT_TTL_MS = 5 * 60 * 1000;
const viewportCache = new Map<string, { at: number; data: ExploreMapSearchResult }>();

export const MAP_TILE_SIZE = 256;

export function clampMapZoom(zoom: number): number {
    return Math.max(3, Math.min(16, Math.round(zoom)));
}

export function lonToTileX(lon: number, zoom: number): number {
    return ((lon + 180) / 360) * 2 ** zoom;
}

export function latToTileY(lat: number, zoom: number): number {
    const clamped = Math.max(-85, Math.min(85, lat));
    const rad = (clamped * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom;
}

export const MAP_TILE_ATTRIBUTION = '© OpenStreetMap contributors, © CARTO';

/** Identify the native app on tile requests. */
export const MAP_TILE_HEADERS = {
    Accept: 'image/png',
    'User-Agent': 'GazetteerApp/1.0 (com.clipsapp; native map)',
};

function readCartoApiKey(): string {
    const fromProcess =
        typeof process !== 'undefined' && process.env
            ? process.env.EXPO_PUBLIC_CARTO_API_KEY
            : '';
    return String(fromProcess || getRuntimeEnv('EXPO_PUBLIC_CARTO_API_KEY') || '').trim();
}

export function hasCartoApiKey(): boolean {
    return readCartoApiKey().length > 0;
}

/**
 * CARTO Voyager raster tiles. The key comes from EXPO_PUBLIC_CARTO_API_KEY
 * and is appended as `?key=`. Missing keys yield an empty URL so callers
 * can show the pin-card fallback instead of a watermarked tile.
 */
export function mapTileUrl(z: number, x: number, y: number): string {
    const key = readCartoApiKey();
    if (!key) return '';
    const n = 2 ** z;
    const wrappedX = ((x % n) + n) % n;
    const clampedY = Math.max(0, Math.min(n - 1, y));
    return `https://basemaps.cartocdn.com/rastertiles/voyager/${z}/${wrappedX}/${clampedY}.png?key=${encodeURIComponent(key)}`;
}

export function mapTileSource(z: number, x: number, y: number): {
    uri: string;
    headers: typeof MAP_TILE_HEADERS;
} {
    return { uri: mapTileUrl(z, x, y), headers: MAP_TILE_HEADERS };
}

/** Reject missing-key, watermark, or failed tiles that still return HTTP 200 PNGs. */
export async function probeMapTileSource(z = 13, x = 3968, y = 2616): Promise<boolean> {
    if (!hasCartoApiKey()) return false;
    const url = mapTileUrl(z, x, y);
    if (!url) return false;
    try {
        const res = await fetch(url, { headers: MAP_TILE_HEADERS });
        if (!res.ok) return false;
        const bytes = await res.arrayBuffer();
        // Unauthenticated Carto stubs are ~2KB and still return HTTP 200.
        return bytes.byteLength >= 3000;
    } catch {
        return false;
    }
}

export function viewportFromCenter(
    latitude: number,
    longitude: number,
    latitudeDelta = 0.12,
    longitudeDelta = 0.12,
): MapViewport {
    return {
        latitude,
        longitude,
        latitudeDelta,
        longitudeDelta,
        north: latitude + latitudeDelta / 2,
        south: latitude - latitudeDelta / 2,
        east: longitude + longitudeDelta / 2,
        west: longitude - longitudeDelta / 2,
    };
}

export function viewportCacheKey(viewport: MapViewport): string {
    return [viewport.north, viewport.south, viewport.east, viewport.west]
        .map((value) => value.toFixed(3))
        .join('|');
}

export function peekExploreViewportCache(viewport: MapViewport): ExploreMapSearchResult | null {
    const hit = viewportCache.get(viewportCacheKey(viewport));
    if (!hit || Date.now() - hit.at >= VIEWPORT_TTL_MS) return null;
    return hit.data;
}

function inViewport(lat: number, lng: number, viewport: MapViewport): boolean {
    return lat <= viewport.north && lat >= viewport.south && lng >= viewport.west && lng <= viewport.east;
}

function clipName(post: Post): string {
    const raw =
        String(post.venue || '').trim() ||
        String(post.landmark || '').trim() ||
        String(post.locationLocal || '').trim() ||
        String(post.locationLabel || '').trim() ||
        'Clip';
    return raw.split(',')[0]?.trim() || raw;
}

const STILL_VIDEO_RE = /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i;

/** City/region token for viewport feeds. Dublin center geocodes as local "North City". */
export function viewportPlaceQuery(
    geo: { local?: string | null; regional?: string | null; label?: string | null; display_name?: string | null } | null,
    fallback = '',
): string {
    const regional = String(geo?.regional || '').trim();
    const stripped = regional.replace(/\s+\d+[A-Za-z]?$/, '').trim();
    return stripped || regional || String(geo?.local || geo?.label || geo?.display_name || fallback).trim();
}

export function clipStillUrl(post: Post | null | undefined): string {
    if (!post) return '';
    const extra = post as Post & { thumbnail_url?: string };
    const first = Array.isArray(post.mediaItems) ? post.mediaItems[0] : undefined;
    const candidates = [
        post.thumbnailUrl,
        extra.thumbnail_url,
        post.videoPosterUrl,
        first?.thumbnailUrl,
        first?.thumbnail_url,
        first?.posterUrl,
        post.mediaType === 'image' ? post.mediaUrl : '',
        first?.type === 'image' ? first.url : '',
    ];
    for (const raw of candidates) {
        const url = String(raw || '').trim();
        if (url && !STILL_VIDEO_RE.test(url)) return url;
    }
    return '';
}

function storyHaystack(story: Story): string {
    return [story.venue, story.location]
        .map((part) => String(part || '').toLowerCase())
        .join(' ');
}

function storyStillUrl(story: Story): string {
    const candidates = [
        story.videoPosterUrl,
        story.mediaType === 'image' ? story.mediaUrl : '',
        story.linkPreview?.imageUrl,
    ];
    for (const raw of candidates) {
        const url = String(raw || '').trim();
        if (url && !STILL_VIDEO_RE.test(url)) return url;
    }
    return '';
}

function storyAsClip(
    story: Story,
    latitude: number | null,
    longitude: number | null,
): Post {
    const still = storyStillUrl(story);
    const label = String(story.venue || story.location || 'Story').trim();
    return {
        id: `story-${story.id}`,
        userId: story.userId,
        userHandle: story.userHandle,
        locationLabel: label,
        locationLocal: String(story.location || '').split(',')[0]?.trim() || label,
        locationRegional: String(story.location || '').trim() || undefined,
        venue: story.venue,
        latitude,
        longitude,
        tags: [],
        thumbnailUrl: still || undefined,
        videoPosterUrl: still || undefined,
        mediaUrl: story.mediaUrl,
        mediaType: story.mediaType,
        createdAt: story.createdAt,
        stats: { likes: 0, comments: 0, shares: 0, views: story.views || 0 },
    } as Post;
}

function clipMatchesPlacePin(post: Post, pin: ExploreMapPlacePin): boolean {
    const lat = typeof post.latitude === 'number' ? post.latitude : null;
    const lng = typeof post.longitude === 'number' ? post.longitude : null;
    if (lat != null && lng != null) {
        if (Math.abs(lat - pin.latitude) <= 0.02 && Math.abs(lng - pin.longitude) <= 0.02) {
            return true;
        }
    }
    const needle = String(pin.name || '')
        .split(',')[0]
        ?.trim()
        .toLowerCase() || '';
    if (needle.length < 3) return false;
    const hay = [post.venue, post.landmark, post.locationLabel, post.locationLocal, post.locationRegional]
        .map((part) => String(part || '').toLowerCase())
        .join(' ');
    return hay.includes(needle) || needle.includes(hay.split(',')[0]?.trim() || '');
}

function throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
        const error = new Error('Explore map search aborted');
        error.name = 'AbortError';
        throw error;
    }
}

/**
 * Viewport place/clip lookup. Used by the initial map search and Search this area.
 */
export async function searchExploreViewport(
    viewport: MapViewport,
    signal?: AbortSignal,
): Promise<ExploreMapSearchResult> {
    const cached = peekExploreViewportCache(viewport);
    if (cached) return cached;
    throwIfAborted(signal);

    const centerQuery = `${viewport.latitude.toFixed(5)},${viewport.longitude.toFixed(5)}`;
    const geo = await geocodeLocation({ q: centerQuery, signal });
    throwIfAborted(signal);
    const areaLabel =
        String(geo?.local || geo?.regional || geo?.label || geo?.display_name || '').trim() ||
        centerQuery;
    const searchQuery = viewportPlaceQuery(geo, areaLabel) || areaLabel;

    const [placeHits, page, storyPage] = await Promise.all([
        searchQuery.length >= 2
            ? searchLocations(searchQuery, 20, 'all', signal, {
                  country: geo?.national || undefined,
                  region: geo?.regional || undefined,
                  viewport: {
                      north: viewport.north,
                      south: viewport.south,
                      east: viewport.east,
                      west: viewport.west,
                      lat: viewport.latitude,
                      lng: viewport.longitude,
                  },
              })
            : Promise.resolve([] as LocationSuggestion[]),
        fetchPostsPage(searchQuery || 'Dublin', 0, 24).catch(() => ({ items: [] as Post[], nextCursor: null })),
        fetchStoriesPage(null, 40, undefined, searchQuery || undefined).catch(() => ({
            items: [] as Story[],
            nextCursor: null,
            hasMore: false,
        })),
    ]);

    throwIfAborted(signal);

    const places: ExploreMapPlacePin[] = [];
    const pending = placeHits.slice(0, 10);
    for (const hit of pending) {
        throwIfAborted(signal);
        let lat = typeof hit.latitude === 'number' ? hit.latitude : null;
        let lng = typeof hit.longitude === 'number' ? hit.longitude : null;
        if (lat == null || lng == null) {
            const resolved = await geocodeLocation({
                placeId: hit.place_id,
                q: hit.display_name || hit.name,
                signal,
            });
            lat = resolved?.latitude ?? null;
            lng = resolved?.longitude ?? null;
        }
        if (lat == null || lng == null) continue;
        if (!inViewport(lat, lng, viewport) && places.length > 0) continue;
        places.push({
            id: `${hit.place_id || hit.name}-${lat.toFixed(4)}`,
            name: hit.display_name || hit.name,
            latitude: lat,
            longitude: lng,
            placeId: hit.place_id || null,
            type: hit.type,
            subtitle: [hit.city, hit.regional, hit.national].filter(Boolean).join(' · ') || null,
        });
    }

    const queryTokens = [searchQuery, areaLabel, geo?.regional, geo?.local]
        .map((part) => String(part || '').trim().toLowerCase())
        .filter((part) => part.length >= 3);

    const postClips = (page.items || []).filter((post) => {
        const lat = typeof post.latitude === 'number' ? post.latitude : null;
        const lng = typeof post.longitude === 'number' ? post.longitude : null;
        if (lat != null && lng != null) return inViewport(lat, lng, viewport);
        const hay = [post.locationLabel, post.locationLocal, post.locationRegional, post.venue, post.landmark]
            .map((part) => String(part || '').toLowerCase())
            .join(' ');
        return queryTokens.some((token) => hay.includes(token));
    });

    const storyClips: Post[] = [];
    const storyGeoCache = new Map<string, { latitude: number; longitude: number } | null>();
    for (const story of storyPage.items || []) {
        throwIfAborted(signal);
        if (story.expiresAt && story.expiresAt <= Date.now()) continue;
        const hay = storyHaystack(story);
        if (!hay || !queryTokens.some((token) => hay.includes(token) || token.includes(hay.split(',')[0]?.trim() || ''))) {
            continue;
        }
        const still = storyStillUrl(story);
        if (!still && !story.mediaUrl) continue;
        const locKey = String(story.venue || story.location || '').trim();
        let coords = locKey ? storyGeoCache.get(locKey) : null;
        if (locKey && coords === undefined) {
            const resolved = await geocodeLocation({ q: locKey, signal });
            coords =
                resolved && typeof resolved.latitude === 'number' && typeof resolved.longitude === 'number'
                    ? { latitude: resolved.latitude, longitude: resolved.longitude }
                    : null;
            storyGeoCache.set(locKey, coords);
        }
        const lat = coords?.latitude ?? null;
        const lng = coords?.longitude ?? null;
        if (lat != null && lng != null && !inViewport(lat, lng, viewport)) continue;
        storyClips.push(storyAsClip(story, lat, lng));
    }

    const clips = [...postClips, ...storyClips];
    // PlaceSheet queries clips by place name, so keep the unfiltered feed page
    // for pin thumbnails even when those clips sit outside this viewport.
    const previewClips = [...(page.items || []), ...storyClips];

    for (const pin of places) {
        const matched = previewClips.filter((post) => clipMatchesPlacePin(post, pin));
        pin.clipCount = matched.length;
        pin.thumbnailUrl = matched.map((post) => clipStillUrl(post)).find(Boolean) || null;
    }

    const clipPins: ExploreMapClipPin[] = clips
        .filter((post) => typeof post.latitude === 'number' && typeof post.longitude === 'number')
        .map((post) => ({
            id: `clip-${post.id}`,
            postId: String(post.id),
            name: clipName(post),
            latitude: post.latitude as number,
            longitude: post.longitude as number,
            thumbnailUrl: clipStillUrl(post) || null,
        }));

    throwIfAborted(signal);
    const data = { areaLabel, places, clips, previewClips, clipPins };
    viewportCache.set(viewportCacheKey(viewport), { at: Date.now(), data });
    return data;
}
