import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    FlatList,
    Image,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Video from 'react-native-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ox } from '../constants/nativeOpticalScale';
import { materializeDmFile } from '../utils/dmDeviceFilesNative';
import { copyLocalUriToCacheFile } from '../utils/localFileNative';
import {
    GALLERY_ALBUM_RECENTS,
    listGalleryAlbums,
    listGalleryRollMedia,
    type GalleryAlbum,
    type GalleryRollMedia,
} from '../utils/galleryRollNative';

const COLS = 4;
const GAP = 2;

export type NewPostSelection = {
    uri: string;
    type: string;
    fileName?: string;
    duration?: number;
    isVideo: boolean;
};

type Props = {
    visible: boolean;
    onClose: () => void;
    onOpenCamera: () => void;
    onNext: (items: NewPostSelection[]) => void;
    onPermissionDenied: () => void;
};

function formatDurationBadge(seconds?: number): string {
    if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.max(0, Math.floor(seconds));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

export default function NewPostRollPicker({
    visible,
    onClose,
    onOpenCamera,
    onNext,
    onPermissionDenied,
}: Props) {
    const insets = useSafeAreaInsets();
    const windowWidth = Dimensions.get('window').width;
    const cell = Math.floor((windowWidth - GAP * (COLS - 1)) / COLS);

    const [loading, setLoading] = useState(false);
    const [albums, setAlbums] = useState<GalleryAlbum[]>([
        { id: GALLERY_ALBUM_RECENTS, title: 'Recents' },
    ]);
    const [albumId, setAlbumId] = useState(GALLERY_ALBUM_RECENTS);
    const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
    const [media, setMedia] = useState<GalleryRollMedia[]>([]);
    const [selectMode, setSelectMode] = useState(false);
    const [selectedUris, setSelectedUris] = useState<string[]>([]);
    const [previewUri, setPreviewUri] = useState<string | null>(null);
    /** Playable file:// for the big preview (content:// MP4s need materializing). */
    const [previewPlayUri, setPreviewPlayUri] = useState<string | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const playableCacheRef = useRef<Map<string, string>>(new Map());

    const albumTitle = useMemo(
        () => albums.find((a) => a.id === albumId)?.title || 'Recents',
        [albums, albumId],
    );

    const previewItem = useMemo(() => {
        if (!previewUri) return null;
        return media.find((m) => m.uri === previewUri) || null;
    }, [media, previewUri]);

    const resolvePlayableUri = useCallback(async (uri: string): Promise<string> => {
        const cached = playableCacheRef.current.get(uri);
        if (cached) return cached;
        if (/^file:\/\//i.test(uri) || (uri.startsWith('/') && !uri.includes('://'))) {
            playableCacheRef.current.set(uri, uri);
            return uri;
        }
        try {
            const copied = await copyLocalUriToCacheFile(uri);
            if (copied) {
                playableCacheRef.current.set(uri, copied);
                return copied;
            }
        } catch {
            /* fall through */
        }
        try {
            const viaDm = await materializeDmFile(uri);
            if (viaDm) {
                playableCacheRef.current.set(uri, viaDm);
                return viaDm;
            }
        } catch {
            /* fall through */
        }
        return uri;
    }, []);

    useEffect(() => {
        if (!visible || !previewItem) {
            setPreviewPlayUri(null);
            setPreviewLoading(false);
            return;
        }
        let cancelled = false;
        const sourceUri = previewItem.uri;
        setPreviewPlayUri(null);
        if (!previewItem.isVideo) {
            // Photos: content:// works in <Image>; keep original.
            setPreviewPlayUri(sourceUri);
            setPreviewLoading(false);
            return;
        }
        setPreviewLoading(true);
        void (async () => {
            const playable = await resolvePlayableUri(sourceUri);
            if (!cancelled) {
                setPreviewPlayUri(playable);
                setPreviewLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [visible, previewItem, resolvePlayableUri]);

    const loadAlbum = useCallback(
        async (nextAlbumId: string) => {
            setLoading(true);
            try {
                const rows = await listGalleryRollMedia({ albumId: nextAlbumId, limit: 160 });
                if (rows === 'denied') {
                    onPermissionDenied();
                    setMedia([]);
                    setPreviewUri(null);
                    setSelectedUris([]);
                    return;
                }
                setMedia(rows);
                setSelectedUris([]);
                setPreviewUri(rows[0]?.uri ?? null);
            } finally {
                setLoading(false);
            }
        },
        [onPermissionDenied],
    );

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;
        void (async () => {
            setSelectMode(false);
            setAlbumMenuOpen(false);
            setAlbumId(GALLERY_ALBUM_RECENTS);
            try {
                const nextAlbums = await listGalleryAlbums();
                if (!cancelled && nextAlbums.length) setAlbums(nextAlbums);
            } catch {
                if (!cancelled) setAlbums([{ id: GALLERY_ALBUM_RECENTS, title: 'Recents' }]);
            }
            if (!cancelled) await loadAlbum(GALLERY_ALBUM_RECENTS);
        })();
        return () => {
            cancelled = true;
        };
    }, [visible, loadAlbum]);

    const toggleSelect = (item: GalleryRollMedia) => {
        setPreviewUri(item.uri);
        if (!selectMode) {
            setSelectedUris([item.uri]);
            return;
        }
        setSelectedUris((prev) => {
            if (prev.includes(item.uri)) {
                const next = prev.filter((u) => u !== item.uri);
                return next.length ? next : [item.uri];
            }
            if (prev.length >= 10) return prev;
            return [...prev, item.uri];
        });
    };

    const handleNext = () => {
        const uris =
            selectedUris.length > 0
                ? selectedUris
                : previewUri
                  ? [previewUri]
                  : media[0]
                    ? [media[0].uri]
                    : [];
        const items = uris
            .map((uri) => media.find((m) => m.uri === uri))
            .filter((m): m is GalleryRollMedia => !!m)
            .map((m) => ({
                uri: m.uri,
                type: m.type,
                fileName: m.fileName,
                duration: m.duration,
                isVideo: m.isVideo,
            }));
        if (!items.length) return;
        onNext(items);
    };

    const gridData = useMemo(
        () => [{ kind: 'camera' as const }, ...media.map((m) => ({ kind: 'media' as const, item: m }))],
        [media],
    );

    if (!visible) return null;

    return (
        <View style={[styles.root, { paddingTop: Math.max(insets.top, 8) }]}>
            <View style={styles.topBar}>
                <TouchableOpacity
                    style={styles.topBtn}
                    onPress={onClose}
                    accessibilityLabel="Close new post"
                >
                    <Icon name="close" size={ox(28)} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.topTitle}>New post</Text>
                <TouchableOpacity
                    style={styles.nextBtn}
                    onPress={handleNext}
                    disabled={!previewUri && selectedUris.length === 0}
                    accessibilityLabel="Next"
                >
                    <Text
                        style={[
                            styles.nextText,
                            !previewUri && selectedUris.length === 0 ? styles.nextTextDim : null,
                        ]}
                    >
                        Next
                    </Text>
                </TouchableOpacity>
            </View>

            <View style={styles.preview}>
                {previewItem ? (
                    <>
                        {previewItem.thumbUri || !previewItem.isVideo ? (
                            <Image
                                source={{
                                    uri: previewItem.thumbUri || previewItem.uri,
                                }}
                                style={StyleSheet.absoluteFill}
                                resizeMode="cover"
                            />
                        ) : (
                            <View style={[StyleSheet.absoluteFill, styles.previewEmpty]} />
                        )}
                        {previewItem.isVideo && previewPlayUri && !previewLoading ? (
                            <Video
                                key={previewPlayUri}
                                source={{ uri: previewPlayUri }}
                                style={StyleSheet.absoluteFill}
                                resizeMode="cover"
                                muted
                                volume={0}
                                repeat
                                paused={false}
                                controls={false}
                                poster={previewItem.thumbUri}
                                ignoreSilentSwitch="obey"
                                playInBackground={false}
                                playWhenInactive={false}
                            />
                        ) : null}
                        {previewItem.isVideo && previewLoading ? (
                            <View style={styles.previewPlay} pointerEvents="none">
                                <ActivityIndicator color="#FFFFFF" size="large" />
                            </View>
                        ) : null}
                    </>
                ) : (
                    <View style={styles.previewEmpty}>
                        {loading ? (
                            <ActivityIndicator color="#FFFFFF" />
                        ) : (
                            <Text style={styles.previewEmptyText}>No photos yet</Text>
                        )}
                    </View>
                )}
            </View>

            <View style={styles.toolbar}>
                <TouchableOpacity
                    style={styles.albumBtn}
                    onPress={() => setAlbumMenuOpen(true)}
                    accessibilityLabel={`Album ${albumTitle}`}
                >
                    <Text style={styles.albumText}>{albumTitle}</Text>
                    <Icon name="chevron-down" size={ox(16)} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.selectBtn, selectMode && styles.selectBtnOn]}
                    onPress={() => {
                        setSelectMode((v) => {
                            const next = !v;
                            if (!next && previewUri) setSelectedUris([previewUri]);
                            return next;
                        });
                    }}
                    accessibilityLabel="Select multiple"
                    accessibilityState={{ selected: selectMode }}
                >
                    <Icon
                        name={selectMode ? 'checkbox' : 'copy-outline'}
                        size={ox(16)}
                        color={selectMode ? '#000000' : '#FFFFFF'}
                    />
                    <Text style={[styles.selectText, selectMode && styles.selectTextOn]}>Select</Text>
                </TouchableOpacity>
            </View>

            <FlatList
                data={gridData}
                keyExtractor={(row, index) =>
                    row.kind === 'camera' ? 'camera-tile' : `${row.item.uri}-${index}`
                }
                numColumns={COLS}
                style={styles.grid}
                contentContainerStyle={styles.gridContent}
                columnWrapperStyle={styles.gridRow}
                initialNumToRender={24}
                windowSize={7}
                ListEmptyComponent={
                    loading ? (
                        <View style={styles.gridLoading}>
                            <ActivityIndicator color="#FFFFFF" />
                        </View>
                    ) : null
                }
                renderItem={({ item }) => {
                    if (item.kind === 'camera') {
                        return (
                            <Pressable
                                onPress={onOpenCamera}
                                style={[styles.cell, { width: cell, height: cell }]}
                                accessibilityLabel="Open camera"
                            >
                                <View style={styles.cameraTile}>
                                    <Icon name="camera" size={ox(28)} color="#FFFFFF" />
                                </View>
                            </Pressable>
                        );
                    }
                    const mediaItem = item.item;
                    const selectedIndex = selectedUris.indexOf(mediaItem.uri);
                    const selected = selectedIndex >= 0;
                    const thumb = mediaItem.thumbUri || (!mediaItem.isVideo ? mediaItem.uri : undefined);
                    const badge = mediaItem.isVideo ? formatDurationBadge(mediaItem.duration) : '';
                    return (
                        <Pressable
                            onPress={() => toggleSelect(mediaItem)}
                            style={[styles.cell, { width: cell, height: cell }]}
                            accessibilityLabel={mediaItem.isVideo ? 'Video' : 'Photo'}
                            accessibilityState={{ selected }}
                        >
                            {thumb ? (
                                <Image source={{ uri: thumb }} style={styles.thumb} />
                            ) : (
                                <View style={styles.thumbFallback}>
                                    <Icon name="videocam" size={ox(22)} color="#FFFFFF" />
                                </View>
                            )}
                            {badge ? (
                                <View style={styles.durationBadge}>
                                    <Text style={styles.durationText}>{badge}</Text>
                                </View>
                            ) : null}
                            {selectMode || selected ? (
                                <View style={[styles.check, selected && styles.checkOn]}>
                                    {selected ? (
                                        <Text style={styles.checkNum}>{selectedIndex + 1}</Text>
                                    ) : null}
                                </View>
                            ) : null}
                        </Pressable>
                    );
                }}
            />

            <Modal
                visible={albumMenuOpen}
                transparent
                animationType="fade"
                onRequestClose={() => setAlbumMenuOpen(false)}
            >
                <Pressable style={styles.albumScrim} onPress={() => setAlbumMenuOpen(false)}>
                    <View style={[styles.albumSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <Text style={styles.albumSheetTitle}>Select album</Text>
                        {albums.map((album) => {
                            const active = album.id === albumId;
                            return (
                                <TouchableOpacity
                                    key={album.id}
                                    style={styles.albumRow}
                                    onPress={() => {
                                        setAlbumMenuOpen(false);
                                        setAlbumId(album.id);
                                        void loadAlbum(album.id);
                                    }}
                                >
                                    <Text style={[styles.albumRowText, active && styles.albumRowTextOn]}>
                                        {album.title}
                                    </Text>
                                    {active ? (
                                        <Icon name="checkmark" size={ox(18)} color="#FFFFFF" />
                                    ) : null}
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    topBar: {
        height: ox(48),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(8),
    },
    topBtn: {
        width: ox(44),
        height: ox(44),
        alignItems: 'center',
        justifyContent: 'center',
    },
    topTitle: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '700',
    },
    nextBtn: {
        minWidth: ox(56),
        height: ox(44),
        alignItems: 'flex-end',
        justifyContent: 'center',
        paddingHorizontal: ox(10),
    },
    nextText: {
        color: '#3897F0',
        fontSize: ox(16),
        fontWeight: '700',
    },
    nextTextDim: {
        opacity: 0.35,
    },
    preview: {
        width: '100%',
        aspectRatio: 1,
        backgroundColor: '#111111',
        overflow: 'hidden',
    },
    previewEmpty: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    previewEmptyText: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: ox(14),
        fontWeight: '600',
    },
    previewPlay: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.22)',
    },
    toolbar: {
        height: ox(48),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(14),
        backgroundColor: '#000000',
    },
    albumBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
    },
    albumText: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '700',
    },
    selectBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        paddingHorizontal: ox(12),
        paddingVertical: ox(7),
        borderRadius: ox(999),
        backgroundColor: 'rgba(255,255,255,0.14)',
    },
    selectBtnOn: {
        backgroundColor: '#FFFFFF',
    },
    selectText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
    },
    selectTextOn: {
        color: '#000000',
    },
    grid: {
        flex: 1,
        backgroundColor: '#000000',
    },
    gridContent: {
        paddingBottom: ox(8),
    },
    gridRow: {
        gap: GAP,
        marginBottom: GAP,
    },
    gridLoading: {
        paddingTop: ox(40),
        alignItems: 'center',
    },
    cell: {
        backgroundColor: '#1A1A1A',
        overflow: 'hidden',
    },
    cameraTile: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1C1C1E',
    },
    thumb: {
        width: '100%',
        height: '100%',
    },
    thumbFallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#222222',
    },
    durationBadge: {
        position: 'absolute',
        right: ox(5),
        bottom: ox(5),
    },
    durationText: {
        color: '#FFFFFF',
        fontSize: ox(11),
        fontWeight: '700',
        textShadowColor: 'rgba(0,0,0,0.75)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    check: {
        position: 'absolute',
        top: ox(6),
        right: ox(6),
        width: ox(22),
        height: ox(22),
        borderRadius: ox(11),
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.9)',
        backgroundColor: 'rgba(0,0,0,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    checkOn: {
        backgroundColor: '#3897F0',
        borderColor: '#3897F0',
    },
    checkNum: {
        color: '#FFFFFF',
        fontSize: ox(11),
        fontWeight: '800',
    },
    albumScrim: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.55)',
        justifyContent: 'flex-end',
    },
    albumSheet: {
        backgroundColor: '#1C1C1E',
        borderTopLeftRadius: ox(16),
        borderTopRightRadius: ox(16),
        paddingTop: ox(14),
        maxHeight: '55%',
    },
    albumSheetTitle: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: ox(13),
        fontWeight: '600',
        paddingHorizontal: ox(18),
        marginBottom: ox(8),
    },
    albumRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(18),
        paddingVertical: ox(14),
    },
    albumRowText: {
        color: 'rgba(255,255,255,0.75)',
        fontSize: ox(16),
        fontWeight: '600',
    },
    albumRowTextOn: {
        color: '#FFFFFF',
        fontWeight: '700',
    },
});
