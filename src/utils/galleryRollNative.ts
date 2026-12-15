import { NativeModules, Platform } from 'react-native';
import { listDmRecentMedia } from './dmDeviceFilesNative';
import { ensureGalleryMediaPermission } from './galleryMediaPermissionsNative';

export type GalleryAlbum = {
    id: string;
    title: string;
};

export type GalleryRollMedia = {
    uri: string;
    type: string;
    fileName?: string;
    isVideo: boolean;
    duration?: number;
    thumbUri?: string;
};

type NativeGalleryRoll = {
    listAlbums?: () => Promise<Array<Record<string, unknown>>>;
    listMedia?: (options: {
        albumId?: string;
        limit?: number;
        mediaType?: string;
    }) => Promise<Array<Record<string, unknown>>>;
};

const native = NativeModules.GalleryRollPicker as NativeGalleryRoll | undefined;

const RECENTS_ID = 'recents';

function asText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function mapMediaRow(row: Record<string, unknown>): GalleryRollMedia | null {
    const uri = asText(row.uri);
    if (!uri) return null;
    const mime = asText(row.type) || asText(row.mime) || 'image/jpeg';
    const isVideo =
        row.isVideo === true ||
        mime.startsWith('video/') ||
        /\.(mp4|mov|m4v|webm|3gp)(\?|#|$)/i.test(uri);
    const durationRaw = Number(row.duration ?? 0);
    const duration =
        isVideo && Number.isFinite(durationRaw) && durationRaw > 0
            ? durationRaw > 1000
                ? durationRaw / 1000
                : durationRaw
            : undefined;
    return {
        uri,
        type: mime || (isVideo ? 'video/mp4' : 'image/jpeg'),
        fileName: asText(row.fileName) || asText(row.name) || undefined,
        isVideo,
        duration,
        thumbUri: asText(row.thumbUri) || undefined,
    };
}

/** Albums for the New post dropdown. Falls back to Recents-only when native list is missing. */
export async function listGalleryAlbums(): Promise<GalleryAlbum[]> {
    const allowed = await ensureGalleryMediaPermission();
    if (!allowed) return [{ id: RECENTS_ID, title: 'Recents' }];

    if (Platform.OS === 'android' && typeof native?.listAlbums === 'function') {
        try {
            const rows = await native.listAlbums();
            const albums = (rows || [])
                .map((row) => {
                    const id = asText(row.id);
                    const title = asText(row.title) || 'Album';
                    return id ? { id, title } : null;
                })
                .filter((row): row is GalleryAlbum => row != null);
            if (albums.length > 0) {
                if (!albums.some((a) => a.id === RECENTS_ID)) {
                    return [{ id: RECENTS_ID, title: 'Recents' }, ...albums];
                }
                return albums;
            }
        } catch (err) {
            console.warn('[listGalleryAlbums] native failed', err);
        }
    }

    return [{ id: RECENTS_ID, title: 'Recents' }];
}

/** Grid media for New post. Prefers GalleryRollPicker.listMedia; else DmDeviceFiles.recentMedia. */
export async function listGalleryRollMedia(options?: {
    albumId?: string;
    limit?: number;
}): Promise<GalleryRollMedia[] | 'denied'> {
    const allowed = await ensureGalleryMediaPermission();
    if (!allowed) return 'denied';

    const albumId = options?.albumId || RECENTS_ID;
    const limit = Math.max(1, Math.min(400, options?.limit ?? 120));

    if (Platform.OS === 'android' && typeof native?.listMedia === 'function') {
        try {
            const rows = await native.listMedia({
                albumId,
                limit,
                mediaType: 'any',
            });
            const mapped = (rows || [])
                .map(mapMediaRow)
                .filter((row): row is GalleryRollMedia => row != null);
            if (mapped.length > 0) return mapped.slice(0, limit);
        } catch (err) {
            console.warn('[listGalleryRollMedia] native failed, falling back', err);
        }
    }

    // Fallback: recent camera-roll rows (no album filter).
    const recent = await listDmRecentMedia(Math.min(limit, 40));
    return recent.map((row) => ({
        uri: row.uri,
        type: row.mime || (row.isVideo ? 'video/mp4' : 'image/jpeg'),
        fileName: row.name,
        isVideo: row.isVideo,
        duration: row.isVideo && row.durationMs > 0 ? row.durationMs / 1000 : undefined,
        thumbUri: row.thumbUri,
    }));
}

export { RECENTS_ID as GALLERY_ALBUM_RECENTS };
