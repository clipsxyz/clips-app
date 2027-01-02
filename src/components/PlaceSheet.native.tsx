import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Image,
    Linking,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/Auth';
import { fetchPostsPage } from '../api/posts';
import { geocodeLocation, placePhotoProxyUrl } from '../api/locations';
import {
    MAP_TILE_SIZE,
    latToTileY,
    lonToTileX,
    MAP_TILE_ATTRIBUTION,
    mapTileSource,
    probeMapTileSource,
} from '../api/exploreMapNative';
import { updateAuthProfile } from '../api/client';
import ProfileGridThumb from './ProfileGridThumb.native';
import { ox } from '../constants/nativeOpticalScale';
import { rootNavigationRef } from '../navigation/rootNavigationRef';
import { writePendingLocationFeed } from '../utils/pendingLocationNative';
import {
    closeExploreMap,
    openExploreMap,
    type PlaceSheetTarget,
} from '../utils/placeSheetSessionNative';
import type { Post } from '../types';

const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

type SortMode = 'top' | 'recent';

type Props = {
    target: PlaceSheetTarget;
    onClose: () => void;
};

function feedFilterFor(target: PlaceSheetTarget): string {
    if (target.feedFilter) return target.feedFilter;
    if (target.filterType === 'venue') return `venue:${target.name}`;
    if (target.filterType === 'landmark') return `landmark:${target.name}`;
    return target.name;
}

function feedScopeFor(filter: string): 'local' | 'regional' | 'national' {
    const query = filter.replace(/^(venue:|landmark:)/i, '').trim().toLowerCase();
    if (
        query === 'united states' ||
        query === 'usa' ||
        query === 'ireland' ||
        query === 'united kingdom' ||
        query === 'uk'
    ) {
        return 'national';
    }
    return 'local';
}

function formatCoord(lat?: number | null, lng?: number | null): string | null {
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function StaticPlaceMap({
    latitude,
    longitude,
    label,
}: {
    latitude: number;
    longitude: number;
    label: string;
}) {
    const zoom = 13;
    const [tileSourceOk, setTileSourceOk] = useState<boolean | null>(null);
    const [tileFailed, setTileFailed] = useState(false);
    const cx = lonToTileX(longitude, zoom);
    const cy = latToTileY(latitude, zoom);
    const tiles = [-1, 0, 1].flatMap((dx) =>
        [-1, 0, 1].map((dy) => ({
            key: `${dx}-${dy}`,
            source: mapTileSource(zoom, Math.floor(cx) + dx, Math.floor(cy) + dy),
            left: 70 + (dx - (cx % 1) + 0.5) * MAP_TILE_SIZE - MAP_TILE_SIZE / 2,
            top: 46 + (dy - (cy % 1) + 0.5) * MAP_TILE_SIZE - MAP_TILE_SIZE / 2,
        })),
    );

    useEffect(() => {
        let cancelled = false;
        setTileFailed(false);
        setTileSourceOk(null);
        void probeMapTileSource(zoom, Math.floor(cx), Math.floor(cy)).then((ok) => {
            if (!cancelled) setTileSourceOk(ok);
        });
        return () => {
            cancelled = true;
        };
    }, [cx, cy]);

    if (tileSourceOk === false || tileFailed) {
        return (
            <View style={styles.previewFallback}>
                <Icon name="location-sharp" size={ox(26)} color="#FFFFFF" />
                <Text style={styles.previewFallbackTitle} numberOfLines={1}>
                    {label}
                </Text>
                <Text style={styles.previewFallbackMeta}>
                    {latitude.toFixed(4)}, {longitude.toFixed(4)}
                </Text>
                <Text style={styles.previewAttribution}>{MAP_TILE_ATTRIBUTION}</Text>
            </View>
        );
    }

    return (
        <View style={styles.previewMap}>
            {tileSourceOk
                ? tiles.map((tile) =>
                      tile.source.uri ? (
                          <Image
                              key={tile.key}
                              source={tile.source}
                              style={[styles.previewTile, { left: tile.left, top: tile.top }]}
                              onError={() => setTileFailed(true)}
                          />
                      ) : null,
                  )
                : null}
            <View style={styles.previewPin} pointerEvents="none">
                <Icon name="location-sharp" size={ox(22)} color="#FFFFFF" />
            </View>
            <Text style={styles.previewAttribution} pointerEvents="none">
                {MAP_TILE_ATTRIBUTION}
            </Text>
        </View>
    );
}

export default function PlaceSheet({ target, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const { user } = useAuth();
    const { width } = useWindowDimensions();
    const tile = Math.floor(width / 3);
    const [sort, setSort] = useState<SortMode>('top');
    const [posts, setPosts] = useState<Post[]>([]);
    const [loading, setLoading] = useState(true);
    const [coords, setCoords] = useState(formatCoord(target.latitude, target.longitude));
    const [previewLat, setPreviewLat] = useState<number | null>(
        typeof target.latitude === 'number' ? target.latitude : null,
    );
    const [previewLng, setPreviewLng] = useState<number | null>(
        typeof target.longitude === 'number' ? target.longitude : null,
    );
    const photoUri = placePhotoProxyUrl({ placeId: target.placeId, q: target.name });
    const [saved, setSaved] = useState(() =>
        (user?.favouritePlaces || []).some((place) => place.toLowerCase() === target.name.toLowerCase()),
    );

    useEffect(() => {
        setSaved(
            (user?.favouritePlaces || []).some((place) => place.toLowerCase() === target.name.toLowerCase()),
        );
    }, [target.name, user?.favouritePlaces]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setPosts([]);
        const filter = feedFilterFor(target);
        void (async () => {
            try {
                const page = await fetchPostsPage(
                    filter,
                    0,
                    24,
                    user?.id ? String(user.id) : 'me',
                    '',
                    '',
                    '',
                    '',
                    target.parentFilter || null,
                );
                if (!cancelled) setPosts(page.items || []);
            } catch {
                if (!cancelled) setPosts([]);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [target.feedFilter, target.filterType, target.name, target.parentFilter, user?.id]);

    useEffect(() => {
        if (typeof target.latitude === 'number' && typeof target.longitude === 'number') {
            setCoords(formatCoord(target.latitude, target.longitude));
            setPreviewLat(target.latitude);
            setPreviewLng(target.longitude);
            return;
        }
        let cancelled = false;
        void geocodeLocation({ placeId: target.placeId, q: target.name }).then((geo) => {
            if (!cancelled && geo) {
                setCoords(formatCoord(geo.latitude, geo.longitude));
                setPreviewLat(geo.latitude);
                setPreviewLng(geo.longitude);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [target.latitude, target.longitude, target.name, target.placeId]);

    const sorted = useMemo(() => {
        const rows = [...posts];
        if (sort === 'recent') {
            rows.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        } else {
            rows.sort(
                (a, b) =>
                    Number(b.stats?.likes || 0) + Number(b.stats?.views || 0) -
                    (Number(a.stats?.likes || 0) + Number(a.stats?.views || 0)),
            );
        }
        return rows;
    }, [posts, sort]);

    const subtitle =
        coords ||
        String(target.subtitle || target.region || '').trim() ||
        'Place';

    const toggleSave = async () => {
        const current = [...(user?.favouritePlaces || [])];
        const exists = current.some((place) => place.toLowerCase() === target.name.toLowerCase());
        const next = exists
            ? current.filter((place) => place.toLowerCase() !== target.name.toLowerCase())
            : [target.name, ...current];
        setSaved(!exists);
        try {
            await updateAuthProfile({ favourite_places: next });
        } catch {
            setSaved(exists);
        }
    };

    const searchNearby = () => {
        const filter = String(target.parentFilter || target.region || target.name).trim();
        void writePendingLocationFeed({
            filter,
            label: filter,
            filterType: 'location',
        });
        onClose();
        closeExploreMap();
        if (rootNavigationRef.isReady()) {
            rootNavigationRef.navigate('MainTabs' as never, {
                screen: 'Home',
                params: {
                    screen: 'Feed',
                    params: {
                        location: filter,
                        locationLabel: filter,
                        locationScope: 'local',
                        filterType: 'location',
                        resetHomeFeedAt: null,
                    },
                },
            } as never);
        }
    };

    const createClip = () => {
        onClose();
        closeExploreMap();
        if (rootNavigationRef.isReady()) {
            rootNavigationRef.navigate('InstantCreate' as never);
        }
    };

    const openMap = () => {
        openExploreMap({
            centerName: target.name,
            latitude: target.latitude,
            longitude: target.longitude,
            place: target,
        });
    };

    const mapsLat = typeof previewLat === 'number' ? previewLat : target.latitude;
    const mapsLng = typeof previewLng === 'number' ? previewLng : target.longitude;
    const canOpenInMaps =
        typeof mapsLat === 'number' &&
        typeof mapsLng === 'number' &&
        Number.isFinite(mapsLat) &&
        Number.isFinite(mapsLng);

    const openInMaps = () => {
        if (!canOpenInMaps) return;
        void Linking.openURL(
            `https://www.google.com/maps/search/?api=1&query=${mapsLat},${mapsLng}`,
        );
    };

    const openFeed = () => {
        const rawFilter = feedFilterFor(target).trim();
        const prefixed = rawFilter.match(/^(venue|landmark):(.*)$/i);
        const filterType: 'location' | 'venue' | 'landmark' = prefixed
            ? (prefixed[1].toLowerCase() as 'venue' | 'landmark')
            : target.filterType === 'venue' || target.filterType === 'landmark'
              ? target.filterType
              : 'location';
        const filter = (prefixed ? prefixed[2] : rawFilter).trim() || target.name;
        if (!filter) return;
        const location =
            filterType === 'venue' ? `venue:${filter}` : filterType === 'landmark' ? `landmark:${filter}` : filter;
        void writePendingLocationFeed({
            filter: location,
            label: target.name,
            scope: feedScopeFor(filter),
            placeId: target.placeId,
            filterType,
            parentFilter: target.parentFilter,
        });
        onClose();
        closeExploreMap();
        if (rootNavigationRef.isReady()) {
            rootNavigationRef.navigate('MainTabs' as never, {
                screen: 'Home',
                params: {
                    screen: 'Feed',
                    params: {
                        location,
                        locationLabel: target.name,
                        locationScope: feedScopeFor(filter),
                        filterType,
                        placeId: target.placeId || undefined,
                        parentFilter: target.parentFilter || undefined,
                        resetHomeFeedAt: null,
                    },
                },
            } as never);
        }
    };

    return (
        <Modal visible transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.root}>
                <Pressable style={styles.backdrop} onPress={onClose} />
                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                    <LinearGradient
                        colors={[...DISCOVER_CANVAS_COLORS]}
                        locations={[...DISCOVER_CANVAS_LOCATIONS]}
                        style={StyleSheet.absoluteFill}
                    />
                    <View style={styles.handle} />
                    <View style={styles.header}>
                        <View style={styles.headerCopy}>
                            <Text style={styles.title} numberOfLines={1}>
                                {target.name}
                            </Text>
                            <Text style={styles.subtitle} numberOfLines={1}>
                                {subtitle}
                            </Text>
                        </View>
                        <TouchableOpacity onPress={() => void toggleSave()} style={styles.iconBtn}>
                            <Icon name={saved ? 'bookmark' : 'bookmark-outline'} size={ox(20)} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={openMap} style={styles.iconBtn} accessibilityLabel="Map">
                            <Icon name="map-outline" size={ox(20)} color="#FFFFFF" />
                        </TouchableOpacity>
                        {canOpenInMaps ? (
                            <TouchableOpacity
                                onPress={openInMaps}
                                style={styles.iconBtn}
                                accessibilityLabel="Open in Maps"
                            >
                                <Icon name="navigate-outline" size={ox(20)} color="#FFFFFF" />
                            </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity onPress={onClose} style={styles.iconBtn} accessibilityLabel="Close">
                            <Icon name="close" size={ox(20)} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>

                    <Pressable onPress={openMap} style={styles.previewCard} accessibilityLabel={`Map preview for ${target.name}`}>
                        {typeof previewLat === 'number' && typeof previewLng === 'number' ? (
                            <StaticPlaceMap latitude={previewLat} longitude={previewLng} label={target.name} />
                        ) : photoUri ? (
                            <Image source={{ uri: photoUri }} style={styles.previewPhoto} />
                        ) : (
                            <View style={styles.previewFallback}>
                                <Icon name="location-sharp" size={ox(26)} color="#FFFFFF" />
                            </View>
                        )}
                        <View style={styles.previewCopy}>
                            <Text style={styles.previewTitle} numberOfLines={1}>
                                {target.name}
                            </Text>
                            <Text style={styles.previewMeta} numberOfLines={2}>
                                {subtitle}
                            </Text>
                        </View>
                    </Pressable>

                    <View style={styles.actionRow}>
                        <Pressable
                            onPress={openFeed}
                            style={styles.actionBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Open feed"
                        >
                            <Icon name="newspaper-outline" size={ox(16)} color="#FFFFFF" />
                            <Text style={styles.openMapsText}>Open feed</Text>
                        </Pressable>
                        {canOpenInMaps ? (
                            <Pressable
                                onPress={openInMaps}
                                style={styles.actionBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Open in Maps"
                            >
                                <Icon name="navigate-outline" size={ox(16)} color="#FFFFFF" />
                                <Text style={styles.openMapsText}>Open in Maps</Text>
                            </Pressable>
                        ) : null}
                    </View>

                    <View style={styles.switcher}>
                        {(['top', 'recent'] as SortMode[]).map((mode) => (
                            <Pressable
                                key={mode}
                                onPress={() => setSort(mode)}
                                style={[styles.switchBtn, sort === mode ? styles.switchBtnOn : null]}
                            >
                                <Text style={[styles.switchText, sort === mode ? styles.switchTextOn : null]}>
                                    {mode === 'top' ? 'Top' : 'Recent'}
                                </Text>
                            </Pressable>
                        ))}
                    </View>

                    {loading ? (
                        <View style={styles.center}>
                            <ActivityIndicator color="#FFFFFF" />
                        </View>
                    ) : sorted.length === 0 ? (
                        <View style={styles.empty}>
                            <Text style={styles.emptyTitle}>No clips here yet</Text>
                            <Text style={styles.emptyCopy}>
                                This place has no clips. Search nearby or create the first one.
                            </Text>
                            <Pressable onPress={searchNearby} style={styles.cta}>
                                <Text style={styles.ctaText}>Search nearby</Text>
                            </Pressable>
                            <Pressable onPress={createClip} style={styles.ctaGhost}>
                                <Text style={styles.ctaGhostText}>Create a clip</Text>
                            </Pressable>
                        </View>
                    ) : (
                        <FlatList
                            data={sorted}
                            keyExtractor={(item) => String(item.id)}
                            numColumns={3}
                            renderItem={({ item }) => (
                                <Pressable
                                    style={{ width: tile, height: tile * (4 / 3), padding: 1 }}
                                    onPress={() => {
                                        onClose();
                                        closeExploreMap();
                                        if (rootNavigationRef.isReady()) {
                                            rootNavigationRef.navigate('PostDetail' as never, {
                                                postId: item.id,
                                            } as never);
                                        }
                                    }}
                                >
                                    <ProfileGridThumb post={item} flush overlay="views" />
                                </Pressable>
                            )}
                        />
                    )}
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: {
        maxHeight: '88%',
        minHeight: '62%',
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        overflow: 'hidden',
        paddingHorizontal: 12,
        paddingTop: 8,
    },
    handle: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
        marginBottom: 10,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    headerCopy: { flex: 1, minWidth: 0 },
    title: { color: '#FFFFFF', fontSize: ox(18), fontWeight: '800' },
    subtitle: { color: 'rgba(255,255,255,0.7)', fontSize: ox(12), marginTop: 2 },
    iconBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    actionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        marginBottom: 10,
    },
    actionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: 36,
        paddingHorizontal: 12,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    openMapsText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
    },
    previewCard: {
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: 'rgba(255,255,255,0.06)',
        marginBottom: 12,
    },
    previewMap: {
        height: 112,
        backgroundColor: '#12151C',
        overflow: 'hidden',
    },
    previewTile: {
        position: 'absolute',
        width: MAP_TILE_SIZE,
        height: MAP_TILE_SIZE,
    },
    previewPhoto: {
        height: 112,
        width: '100%',
    },
    previewFallback: {
        height: 112,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#12151C',
        gap: 4,
        paddingHorizontal: 12,
    },
    previewFallbackTitle: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
    },
    previewFallbackMeta: {
        color: 'rgba(255,255,255,0.68)',
        fontSize: ox(12),
    },
    previewAttribution: {
        position: 'absolute',
        right: 6,
        bottom: 4,
        color: 'rgba(17,17,17,0.72)',
        fontSize: 9,
        fontWeight: '600',
        backgroundColor: 'rgba(255,255,255,0.78)',
        paddingHorizontal: 5,
        paddingVertical: 1,
        overflow: 'hidden',
        borderRadius: 4,
    },
    previewPin: {
        position: 'absolute',
        left: '50%',
        top: '50%',
        marginLeft: -14,
        marginTop: -22,
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#7C3AED',
    },
    previewCopy: {
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    previewTitle: { color: '#FFFFFF', fontSize: ox(13), fontWeight: '700' },
    previewMeta: { color: 'rgba(255,255,255,0.68)', fontSize: ox(12), marginTop: 2 },
    switcher: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    switchBtn: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.06)',
    },
    switchBtnOn: { backgroundColor: '#FFFFFF' },
    switchText: { color: '#FFFFFF', fontWeight: '700', fontSize: ox(13) },
    switchTextOn: { color: '#111111' },
    center: { paddingVertical: 40, alignItems: 'center' },
    empty: { paddingVertical: 18, gap: 10 },
    emptyTitle: { color: '#FFFFFF', fontSize: ox(16), fontWeight: '800' },
    emptyCopy: { color: 'rgba(255,255,255,0.7)', fontSize: ox(13), lineHeight: ox(18) },
    cta: {
        minHeight: 46,
        borderRadius: 23,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    ctaText: { color: '#111111', fontWeight: '800' },
    ctaGhost: {
        minHeight: 46,
        borderRadius: 23,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.24)',
    },
    ctaGhostText: { color: '#FFFFFF', fontWeight: '700' },
});
