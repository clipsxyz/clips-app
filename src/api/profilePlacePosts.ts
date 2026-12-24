import { apiRequest } from './client';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import type { Post, User } from '../types';
import { rewriteMediaUrlForClient } from './apiBaseUrl';
import { placeNameFromPost, thumbnailFromPost, videoUrlFromPost } from '../utils/postPlaceName';

export type PlaceListKind = 'traveled' | 'favourites';

export type PlaceCover = {
    post_id: string;
    thumbnail_url: string | null;
    video_url: string | null;
    media_type: string | null;
    saved_at: string | null;
};

export type PlaceCovers = {
    traveled: Record<string, PlaceCover>;
    favourites: Record<string, PlaceCover>;
};

export type PlacePostStatus = {
    saved: boolean;
    list: PlaceListKind | null;
    place_name: string | null;
    thumbnail_url: string | null;
    video_url: string | null;
    media_type: string | null;
};

export type PlacePostSaveResult = PlacePostStatus & {
    places_traveled: string[];
    favourite_places: string[];
    place_covers: PlaceCovers;
};

type MockStore = {
    links: Array<{
        userId: string;
        postId: string;
        list: PlaceListKind;
        placeName: string;
        thumbnailUrl: string | null;
        videoUrl: string | null;
        mediaType: string | null;
        savedAt: string;
    }>;
    traveled: Record<string, string[]>;
    favourites: Record<string, string[]>;
};

const MOCK_KEY = 'gazetteer_place_post_links_v1';

function emptyCovers(): PlaceCovers {
    return { traveled: {}, favourites: {} };
}

export function normalizePlaceCovers(raw: unknown): PlaceCovers {
    const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const readList = (value: unknown): Record<string, PlaceCover> => {
        if (!value || typeof value !== 'object') return {};
        const out: Record<string, PlaceCover> = {};
        for (const [place, cover] of Object.entries(value as Record<string, unknown>)) {
            if (!place.trim() || !cover || typeof cover !== 'object') continue;
            const row = cover as Record<string, unknown>;
            const postId = String(row.post_id ?? row.postId ?? '').trim();
            const thumb = String(row.thumbnail_url ?? row.thumbnailUrl ?? '').trim();
            const video = String(row.video_url ?? row.videoUrl ?? '').trim();
            const mediaType = String(row.media_type ?? row.mediaType ?? '').trim();
            const savedAt = String(row.saved_at ?? row.savedAt ?? '').trim();
            if (!postId) continue;
            out[place] = {
                post_id: postId,
                thumbnail_url: thumb ? rewriteMediaUrlForClient(thumb) || thumb : null,
                video_url: video ? rewriteMediaUrlForClient(video) || video : null,
                media_type: mediaType || (video ? 'video' : null),
                saved_at: savedAt || null,
            };
        }
        return out;
    };
    return {
        traveled: readList(source.traveled),
        favourites: readList(source.favourites),
    };
}

export function coverForPlace(
    covers: PlaceCovers | null | undefined,
    list: PlaceListKind,
    place: string,
): PlaceCover | null {
    if (!covers) return null;
    const bucket = covers[list] || {};
    if (bucket[place]) return bucket[place];
    const match = Object.entries(bucket).find(([name]) => name.toLowerCase() === place.toLowerCase());
    return match?.[1] || null;
}

export function coverUrlForPlace(covers: PlaceCovers | null | undefined, list: PlaceListKind, place: string): string | null {
    return coverForPlace(covers, list, place)?.thumbnail_url || null;
}

export function orderPlacesForSheet(
    places: string[],
    covers: PlaceCovers | null | undefined,
    list: PlaceListKind,
): string[] {
    const linked: Array<{ place: string; savedAt: number }> = [];
    const rest: string[] = [];
    for (const place of places) {
        const cover = coverForPlace(covers, list, place);
        if (cover?.post_id) {
            const savedAt = cover.saved_at ? Date.parse(cover.saved_at) : 0;
            linked.push({ place, savedAt: Number.isFinite(savedAt) ? savedAt : 0 });
        } else {
            rest.push(place);
        }
    }
    linked.sort((a, b) => b.savedAt - a.savedAt);
    return [...linked.map((row) => row.place), ...rest];
}

function prependPlace(list: string[], placeName: string): string[] {
    const rest = list.filter((name) => name.toLowerCase() !== placeName.toLowerCase());
    const canonical = list.find((name) => name.toLowerCase() === placeName.toLowerCase()) || placeName;
    return [canonical, ...rest];
}

async function mockStorage() {
    const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
    return AsyncStorage;
}

async function readMockStore(): Promise<MockStore> {
    try {
        const AsyncStorage = await mockStorage();
        const raw = await AsyncStorage.getItem(MOCK_KEY);
        if (!raw) return { links: [], traveled: {}, favourites: {} };
        const parsed = JSON.parse(raw) as MockStore;
        return {
            links: Array.isArray(parsed.links) ? parsed.links : [],
            traveled: parsed.traveled && typeof parsed.traveled === 'object' ? parsed.traveled : {},
            favourites: parsed.favourites && typeof parsed.favourites === 'object' ? parsed.favourites : {},
        };
    } catch {
        return { links: [], traveled: {}, favourites: {} };
    }
}

async function writeMockStore(store: MockStore): Promise<void> {
    const AsyncStorage = await mockStorage();
    await AsyncStorage.setItem(MOCK_KEY, JSON.stringify(store));
}

function coversFromMock(store: MockStore, userId: string): PlaceCovers {
    const covers = emptyCovers();
    for (const link of store.links) {
        if (link.userId !== userId) continue;
        covers[link.list][link.placeName] = {
            post_id: link.postId,
            thumbnail_url: link.thumbnailUrl,
            video_url: link.videoUrl,
            media_type: link.mediaType,
            saved_at: link.savedAt || null,
        };
    }
    return covers;
}

export async function fetchPlacePostStatus(postId: string): Promise<PlacePostStatus> {
    if (!isLaravelApiEnabled()) {
        const store = await readMockStore();
        const hit = store.links.find((link) => link.postId === postId);
        return {
            saved: Boolean(hit),
            list: hit?.list ?? null,
            place_name: hit?.placeName ?? null,
            thumbnail_url: hit?.thumbnailUrl ?? null,
            video_url: hit?.videoUrl ?? null,
            media_type: hit?.mediaType ?? null,
        };
    }
    const data = await apiRequest(`/profile/places/from-post/${encodeURIComponent(postId)}`);
    return {
        saved: Boolean(data?.saved),
        list: data?.list === 'favourites' ? 'favourites' : data?.list === 'traveled' ? 'traveled' : null,
        place_name: data?.place_name ?? data?.placeName ?? null,
        thumbnail_url: data?.thumbnail_url ?? data?.thumbnailUrl ?? null,
        video_url: data?.video_url ?? data?.videoUrl ?? null,
        media_type: data?.media_type ?? data?.mediaType ?? null,
    };
}

export async function savePostToPlaces(opts: {
    post: Post;
    user: User;
    list: PlaceListKind;
}): Promise<PlacePostSaveResult> {
    const placeName = placeNameFromPost(opts.post);
    if (!placeName) {
        throw new Error('This post has no location.');
    }

    if (!isLaravelApiEnabled()) {
        const store = await readMockStore();
        const existing = store.links.find(
            (link) => link.userId === opts.user.id && link.postId === opts.post.id,
        );
        const thumb = thumbnailFromPost(opts.post) || null;
        const videoUrl = videoUrlFromPost(opts.post) || null;
        const mediaType = videoUrl ? 'video' : opts.post.mediaType || null;
        if (existing && existing.list === opts.list) {
            store.links = store.links.filter((link) => link !== existing);
            await writeMockStore(store);
            return {
                saved: false,
                list: null,
                place_name: placeName,
                thumbnail_url: thumb,
                video_url: videoUrl,
                media_type: mediaType,
                places_traveled: store.traveled[opts.user.id] || opts.user.placesTraveled || [],
                favourite_places: store.favourites[opts.user.id] || opts.user.favouritePlaces || [],
                place_covers: coversFromMock(store, opts.user.id),
            };
        }

        const current =
            opts.list === 'favourites'
                ? [...(store.favourites[opts.user.id] || opts.user.favouritePlaces || [])]
                : [...(store.traveled[opts.user.id] || opts.user.placesTraveled || [])];
        const nextList = prependPlace(current, placeName);
        const canonical = nextList[0] || placeName;
        if (opts.list === 'favourites') store.favourites[opts.user.id] = nextList;
        else store.traveled[opts.user.id] = nextList;

        store.links = store.links.filter(
            (link) =>
                !(link.userId === opts.user.id && link.postId === opts.post.id) &&
                !(
                    link.userId === opts.user.id &&
                    link.list === opts.list &&
                    link.placeName.toLowerCase() === canonical.toLowerCase()
                ),
        );
        store.links.push({
            userId: opts.user.id,
            postId: opts.post.id,
            list: opts.list,
            placeName: canonical,
            thumbnailUrl: thumb,
            videoUrl,
            mediaType,
            savedAt: new Date().toISOString(),
        });
        await writeMockStore(store);
        return {
            saved: true,
            list: opts.list,
            place_name: canonical,
            thumbnail_url: thumb,
            video_url: videoUrl,
            media_type: mediaType,
            places_traveled:
                opts.list === 'traveled' ? nextList : store.traveled[opts.user.id] || opts.user.placesTraveled || [],
            favourite_places:
                opts.list === 'favourites'
                    ? nextList
                    : store.favourites[opts.user.id] || opts.user.favouritePlaces || [],
            place_covers: coversFromMock(store, opts.user.id),
        };
    }

    const data = await apiRequest('/profile/places/from-post', {
        method: 'POST',
        body: JSON.stringify({ post_id: opts.post.id, list: opts.list }),
    });
    return {
        saved: Boolean(data?.saved),
        list: data?.list === 'favourites' ? 'favourites' : data?.list === 'traveled' ? 'traveled' : null,
        place_name: data?.place_name ?? data?.placeName ?? placeName,
        thumbnail_url: data?.thumbnail_url ?? data?.thumbnailUrl ?? null,
        video_url: data?.video_url ?? data?.videoUrl ?? null,
        media_type: data?.media_type ?? data?.mediaType ?? null,
        places_traveled: Array.isArray(data?.places_traveled) ? data.places_traveled : [],
        favourite_places: Array.isArray(data?.favourite_places) ? data.favourite_places : [],
        place_covers: normalizePlaceCovers(data?.place_covers ?? data?.placeCovers),
    };
}
