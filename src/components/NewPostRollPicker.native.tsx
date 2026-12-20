import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    AppState,
    Dimensions,
    FlatList,
    Image,
    Modal,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ox } from '../constants/nativeOpticalScale';
import { CAROUSEL_MAX_ITEMS } from '../constants';
import {
    GALLERY_ALBUM_ALL,
    GALLERY_ALBUM_ALL_TITLE,
    listGalleryAlbums,
    listGalleryRollMedia,
    type GalleryAlbum,
    type GalleryRollMedia,
} from '../utils/galleryRollNative';

const COLS = 3;
const GAP = 6;
const SIDE = 10;
const PAGE_SIZE = 90;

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
    const cell = Math.floor((windowWidth - SIDE * 2 - GAP * (COLS - 1)) / COLS);
    const cellHeight = Math.round(cell * 1.38);

    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const [albums, setAlbums] = useState<GalleryAlbum[]>([
        { id: GALLERY_ALBUM_ALL, title: GALLERY_ALBUM_ALL_TITLE },
    ]);
    const [albumId, setAlbumId] = useState(GALLERY_ALBUM_ALL);
    const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
    const [media, setMedia] = useState<GalleryRollMedia[]>([]);
    const [selectMode, setSelectMode] = useState(false);
    const [selectedUris, setSelectedUris] = useState<string[]>([]);
    const [limitHint, setLimitHint] = useState(false);
    const mediaRef = useRef<GalleryRollMedia[]>([]);
    const albumIdRef = useRef(GALLERY_ALBUM_ALL);
    const loadingMoreRef = useRef(false);
    const hasMoreRef = useRef(true);
    mediaRef.current = media;
    albumIdRef.current = albumId;
    hasMoreRef.current = hasMore;

    const albumTitle = useMemo(
        () => albums.find((a) => a.id === albumId)?.title || GALLERY_ALBUM_ALL_TITLE,
        [albums, albumId],
    );

    const loadAlbum = useCallback(
        async (
            nextAlbumId: string,
            mode: 'replace' | 'append' | 'refresh' = 'replace',
        ) => {
            if (mode === 'append') {
                if (
                    loadingMoreRef.current ||
                    !hasMoreRef.current ||
                    mediaRef.current.length === 0
                ) {
                    return;
                }
                loadingMoreRef.current = true;
                setLoadingMore(true);
            } else if (mode === 'refresh') {
                setRefreshing(true);
            } else {
                setLoading(true);
                setHasMore(true);
            }
            try {
                const offset = mode === 'append' ? mediaRef.current.length : 0;
                const rows = await listGalleryRollMedia({
                    albumId: nextAlbumId,
                    limit: PAGE_SIZE,
                    offset,
                });
                if (rows === 'denied') {
                    onPermissionDenied();
                    setMedia([]);
                    setSelectedUris([]);
                    setHasMore(false);
                    return;
                }
                const nextHasMore = rows.length >= PAGE_SIZE;
                setHasMore(nextHasMore);
                if (mode === 'append') {
                    setMedia((prev) => {
                        const seen = new Set(prev.map((item) => item.uri));
                        const extra = rows.filter((item) => !seen.has(item.uri));
                        if (extra.length === 0) setHasMore(false);
                        return extra.length ? [...prev, ...extra] : prev;
                    });
                    return;
                }
                setMedia(rows);
                setSelectedUris((prev) => {
                    if (mode === 'refresh' && prev.length) {
                        const keep = prev.filter((uri) => rows.some((row) => row.uri === uri));
                        if (keep.length) return keep;
                    }
                    return rows[0] ? [rows[0].uri] : [];
                });
            } finally {
                setLoading(false);
                setRefreshing(false);
                setLoadingMore(false);
                loadingMoreRef.current = false;
            }
        },
        [onPermissionDenied],
    );

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;
        void (async () => {
            setSelectMode(false);
            setLimitHint(false);
            setAlbumMenuOpen(false);
            setAlbumId(GALLERY_ALBUM_ALL);
            try {
                const nextAlbums = await listGalleryAlbums();
                if (!cancelled && nextAlbums.length) setAlbums(nextAlbums);
            } catch {
                if (!cancelled) {
                    setAlbums([{ id: GALLERY_ALBUM_ALL, title: GALLERY_ALBUM_ALL_TITLE }]);
                }
            }
            if (!cancelled) await loadAlbum(GALLERY_ALBUM_ALL, 'replace');
        })();
        return () => {
            cancelled = true;
        };
    }, [visible, loadAlbum]);

    useEffect(() => {
        if (!visible) return;
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') void loadAlbum(albumIdRef.current, 'refresh');
        });
        return () => sub.remove();
    }, [visible, loadAlbum]);

    const toggleSelect = (item: GalleryRollMedia) => {
        if (!selectMode) {
            setSelectedUris([item.uri]);
            return;
        }
        setSelectedUris((prev) => {
            if (prev.includes(item.uri)) {
                const next = prev.filter((u) => u !== item.uri);
                return next.length ? next : [item.uri];
            }
            if (prev.length >= CAROUSEL_MAX_ITEMS) {
                setLimitHint(true);
                return prev;
            }
            setLimitHint(false);
            return [...prev, item.uri];
        });
    };

    const handleNext = () => {
        const uris = (selectedUris.length > 0 ? selectedUris : media[0] ? [media[0].uri] : []).slice(
            0,
            CAROUSEL_MAX_ITEMS,
        );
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

    const canNext = selectedUris.length > 0 || media.length > 0;

    return (
        <View style={styles.scrim}>
            <Pressable style={styles.scrimTap} onPress={onClose} accessibilityLabel="Close gallery" />
            <View
                style={[
                    styles.sheet,
                    {
                        paddingTop: Math.max(insets.top * 0.15, 8),
                        paddingBottom: Math.max(insets.bottom, 8),
                    },
                ]}
            >
                <View style={styles.handle} />
                <View style={styles.titleRow}>
                    <TouchableOpacity
                        style={styles.sideBtn}
                        onPress={onClose}
                        accessibilityLabel="Close gallery"
                    >
                        <Icon name="close" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={styles.title}>Gallery</Text>
                    <TouchableOpacity
                        style={styles.sideBtn}
                        onPress={handleNext}
                        disabled={!canNext}
                        accessibilityLabel="Next"
                    >
                        <Text style={[styles.nextText, !canNext && styles.nextTextDim]}>Next</Text>
                    </TouchableOpacity>
                </View>

                <Text style={styles.limitCopy}>
                    {selectMode
                        ? `Carousel: ${selectedUris.length} of ${CAROUSEL_MAX_ITEMS} selected`
                        : `You can add up to ${CAROUSEL_MAX_ITEMS} photos or videos`}
                </Text>
                {limitHint ? (
                    <Text style={styles.limitWarn}>
                        A carousel can include up to {CAROUSEL_MAX_ITEMS} items.
                    </Text>
                ) : null}

                <View style={styles.toolbar}>
                    <TouchableOpacity
                        style={styles.albumBtn}
                        onPress={() => setAlbumMenuOpen(true)}
                        accessibilityLabel={`Album ${albumTitle}`}
                    >
                        <Text style={styles.albumText}>{albumTitle}</Text>
                        <Icon name="chevron-down" size={ox(14)} color="rgba(255,255,255,0.7)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.selectBtn, selectMode && styles.selectBtnOn]}
                        onPress={() => {
                            setSelectMode((v) => {
                                const next = !v;
                                setLimitHint(false);
                                if (!next && selectedUris[0]) setSelectedUris([selectedUris[0]]);
                                return next;
                            });
                        }}
                        accessibilityLabel="Select multiple"
                        accessibilityState={{ selected: selectMode }}
                    >
                        <Text style={[styles.selectText, selectMode && styles.selectTextOn]}>
                            {selectMode
                                ? `${selectedUris.length}/${CAROUSEL_MAX_ITEMS}`
                                : 'Select'}
                        </Text>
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
                    initialNumToRender={18}
                    windowSize={7}
                    onEndReachedThreshold={0.4}
                    onEndReached={() => {
                        if (!loading && !refreshing) void loadAlbum(albumId, 'append');
                    }}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => void loadAlbum(albumId, 'refresh')}
                            tintColor="#FFFFFF"
                            colors={['#FFFFFF']}
                        />
                    }
                    ListEmptyComponent={
                        loading ? (
                            <View style={styles.gridLoading}>
                                <ActivityIndicator color="#FFFFFF" />
                            </View>
                        ) : null
                    }
                    ListFooterComponent={
                        loadingMore ? (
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
                                    style={[styles.cell, { width: cell, height: cellHeight }]}
                                    accessibilityLabel="Open camera"
                                >
                                    <View style={styles.cameraTile}>
                                        <Icon name="camera" size={ox(26)} color="#FFFFFF" />
                                    </View>
                                </Pressable>
                            );
                        }
                        const mediaItem = item.item;
                        const selectedIndex = selectedUris.indexOf(mediaItem.uri);
                        const selected = selectedIndex >= 0;
                        const thumb =
                            mediaItem.thumbUri || (!mediaItem.isVideo ? mediaItem.uri : undefined);
                        const badge = mediaItem.isVideo
                            ? formatDurationBadge(mediaItem.duration)
                            : '';
                        return (
                            <Pressable
                                onPress={() => toggleSelect(mediaItem)}
                                style={[
                                    styles.cell,
                                    { width: cell, height: cellHeight },
                                    selected && styles.cellSelected,
                                ]}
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
                                        {selected && selectMode ? (
                                            <Text style={styles.checkNum}>{selectedIndex + 1}</Text>
                                        ) : selected ? (
                                            <Icon name="checkmark" size={ox(12)} color="#111111" />
                                        ) : null}
                                    </View>
                                ) : null}
                            </Pressable>
                        );
                    }}
                />
            </View>

            <Modal
                visible={albumMenuOpen}
                transparent
                animationType="fade"
                onRequestClose={() => setAlbumMenuOpen(false)}
            >
                <Pressable style={styles.albumScrim} onPress={() => setAlbumMenuOpen(false)}>
                    <View style={[styles.albumSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <View style={styles.handle} />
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
                                        void loadAlbum(album.id, 'replace');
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
    scrim: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.55)',
        justifyContent: 'flex-end',
    },
    scrimTap: {
        height: 28,
    },
    sheet: {
        flex: 1,
        backgroundColor: '#1C1C1E',
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        overflow: 'hidden',
    },
    handle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
        marginTop: 8,
        marginBottom: 10,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 8,
        marginBottom: 8,
    },
    sideBtn: {
        minWidth: 56,
        height: 36,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '700',
    },
    nextText: {
        color: '#6C8CFF',
        fontSize: ox(16),
        fontWeight: '700',
    },
    nextTextDim: {
        opacity: 0.35,
    },
    limitCopy: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: ox(13),
        fontWeight: '500',
        textAlign: 'center',
        marginBottom: 8,
        paddingHorizontal: SIDE,
    },
    limitWarn: {
        color: '#FDE68A',
        fontSize: ox(12),
        fontWeight: '600',
        textAlign: 'center',
        marginBottom: 8,
        paddingHorizontal: SIDE,
    },
    toolbar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: SIDE,
        paddingBottom: 10,
    },
    albumBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    albumText: {
        color: 'rgba(255,255,255,0.82)',
        fontSize: ox(14),
        fontWeight: '600',
    },
    selectBtn: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.1)',
    },
    selectBtnOn: {
        backgroundColor: '#FFFFFF',
    },
    selectText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
    },
    selectTextOn: {
        color: '#111111',
    },
    grid: {
        flex: 1,
    },
    gridContent: {
        paddingHorizontal: SIDE,
        paddingBottom: 12,
    },
    gridRow: {
        gap: GAP,
        marginBottom: GAP,
    },
    gridLoading: {
        paddingTop: 40,
        alignItems: 'center',
    },
    cell: {
        borderRadius: 10,
        overflow: 'hidden',
        backgroundColor: '#2A2A2C',
    },
    cellSelected: {
        borderWidth: 2,
        borderColor: '#FFFFFF',
    },
    cameraTile: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A2A2C',
    },
    thumb: {
        width: '100%',
        height: '100%',
    },
    thumbFallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A2A2C',
    },
    durationBadge: {
        position: 'absolute',
        right: 6,
        bottom: 6,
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
        top: 6,
        right: 6,
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.9)',
        backgroundColor: 'rgba(0,0,0,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    checkOn: {
        backgroundColor: '#FFFFFF',
        borderColor: '#FFFFFF',
    },
    checkNum: {
        color: '#111111',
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
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        paddingTop: 4,
        maxHeight: '55%',
    },
    albumSheetTitle: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: ox(13),
        fontWeight: '600',
        paddingHorizontal: 18,
        marginBottom: 8,
    },
    albumRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
        paddingVertical: 14,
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
