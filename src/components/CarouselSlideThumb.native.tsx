import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { extractVideoPosterFrame } from '../utils/extractVideoPosterNative';
import { isVideoMediaUri, siblingJpegFromVideoUrl } from '../utils/postMedia';
import { normalizeNativeUploadUri } from '../utils/uploadFileNative';

function resolveThumbUri(raw?: string | null): string | undefined {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return undefined;
    const local = normalizeNativeUploadUri(trimmed);
    const resolved = resolvePublicMediaUrl(local) || local;
    return resolved || undefined;
}

function asStillUri(raw?: string | null): string | undefined {
    const uri = resolveThumbUri(raw);
    if (!uri || isVideoMediaUri(uri) || /^data:video\//i.test(uri)) return undefined;
    return uri;
}

const thumbStillByUri = new Map<string, string>();
const thumbStillFailed = new Set<string>();

function ensureFileUri(raw?: string | null): string | undefined {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return undefined;
    if (/^(file|content|https?|ph):/i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('/')) return `file://${trimmed}`;
    return trimmed;
}

function isRemoteUri(uri: string): boolean {
    return /^https?:/i.test(uri);
}

/**
 * A JPEG the Image view can paint. Extra paused players stay black on ColorOS
 * after the first one or two TextureViews, so videos never mount <Video> here.
 */
async function buildThumbStill(uri: string, type: 'image' | 'video'): Promise<string | undefined> {
    if (type === 'video') {
        try {
            const mod = await import('react-native-compressor');
            if (typeof mod.createVideoThumbnail === 'function') {
                const thumb = await mod.createVideoThumbnail(uri, { quality: 0.65 });
                const still = ensureFileUri(thumb?.path);
                if (still) return still;
            }
        } catch {
            /* fall through to ffmpeg */
        }
        return ensureFileUri(await extractVideoPosterFrame(uri, 0.2));
    }

    if (Platform.OS !== 'android' || isRemoteUri(uri)) return undefined;
    const mod = await import('react-native-compressor');
    if (typeof mod.Image?.compress !== 'function') return undefined;
    const compressed = await mod.Image.compress(uri, {
        compressionMethod: 'manual',
        maxWidth: 360,
        maxHeight: 360,
        quality: 0.8,
        output: 'jpg',
    });
    return ensureFileUri(compressed);
}

type Props = {
    size: number;
    uri?: string | null;
    type: 'image' | 'video' | 'text';
    posterUrl?: string | null;
    thumbnailUrl?: string | null;
    thumbnail_url?: string | null;
    /** Bump after the main player swaps so ColorOS redraws the JPEG. */
    recoverToken?: number;
    /** Kept for callers. Thumbs always render a still — never a second player. */
    allowPausedVideo?: boolean;
};

/**
 * One JPEG per carousel tile. Never decode the playing MP4 here — a second
 * TextureView on ColorOS paints black, or paints the main preview into the tile.
 */
export default function CarouselSlideThumb({
    size,
    uri,
    type,
    posterUrl,
    thumbnailUrl,
    thumbnail_url,
    recoverToken = 0,
}: Props) {
    const radius = Math.max(8, Math.round(size * 0.14));
    const box = { width: size, height: size, borderRadius: radius };
    const media = resolveThumbUri(uri);
    const stillUri =
        asStillUri(posterUrl) ||
        asStillUri(thumbnailUrl) ||
        asStillUri(thumbnail_url) ||
        (type !== 'video' ? asStillUri(media) : undefined) ||
        (type === 'image' ? asStillUri(media) : undefined) ||
        (type === 'video' ? asStillUri(siblingJpegFromVideoUrl(media)) : undefined);
    const [stillFailed, setStillFailed] = useState(false);
    const [builtStill, setBuiltStill] = useState<string | undefined>(() =>
        media ? thumbStillByUri.get(media) : undefined,
    );
    useEffect(() => {
        setStillFailed(false);
    }, [stillUri, recoverToken, media]);

    const needsBuiltStill =
        !!media &&
        (type === 'video' || (type === 'image' && Platform.OS === 'android' && !isRemoteUri(media))) &&
        !thumbStillByUri.get(media) &&
        !thumbStillFailed.has(media);

    useEffect(() => {
        if (!media) return;
        const cached = thumbStillByUri.get(media);
        if (cached) {
            setBuiltStill(cached);
            return;
        }
        if (!needsBuiltStill) return;
        let cancelled = false;
        buildThumbStill(media, type === 'video' ? 'video' : 'image')
            .then((fileUri) => {
                if (!fileUri) return;
                thumbStillByUri.set(media, fileUri);
                if (!cancelled) setBuiltStill(fileUri);
            })
            .catch(() => {
                if (media) thumbStillFailed.add(media);
            });
        return () => {
            cancelled = true;
        };
    }, [media, needsBuiltStill, type]);

    const directStill = stillUri && !stillFailed ? stillUri : undefined;
    const pictureUri = builtStill || directStill;

    let inner: React.ReactNode = <View style={[box, styles.fallback]} />;

    if (pictureUri) {
        inner = (
            <View style={box}>
                <Image
                    key={`${pictureUri}-${recoverToken}`}
                    source={{ uri: pictureUri }}
                    style={box}
                    resizeMode="cover"
                    progressiveRenderingEnabled={false}
                    fadeDuration={0}
                    onError={() => {
                        if (pictureUri === stillUri) setStillFailed(true);
                        if (pictureUri === builtStill && media) {
                            thumbStillByUri.delete(media);
                            thumbStillFailed.add(media);
                            setBuiltStill(undefined);
                        }
                    }}
                />
                {type === 'video' ? (
                    <View style={styles.playBadge} pointerEvents="none">
                        <Text style={styles.playGlyph}>▶</Text>
                    </View>
                ) : null}
            </View>
        );
    }

    return (
        <View style={[box, styles.host]} collapsable={false} pointerEvents="none">
            {inner}
        </View>
    );
}

const styles = StyleSheet.create({
    host: {
        backgroundColor: '#111827',
        overflow: 'hidden',
    },
    fallback: {
        backgroundColor: '#1F2937',
    },
    playBadge: {
        position: 'absolute',
        top: '50%',
        left: '50%',
        width: 18,
        height: 18,
        marginTop: -9,
        marginLeft: -9,
        borderRadius: 9,
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    playGlyph: {
        color: '#FFFFFF',
        fontSize: 8,
        marginLeft: 1,
    },
});
