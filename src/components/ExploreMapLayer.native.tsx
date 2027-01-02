import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    PanResponder,
    Pressable,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import { resolvePostThumbnail } from '../api/collections';
import { geocodeLocation, placePhotoProxyUrl } from '../api/locations';
import {
    MAP_TILE_SIZE,
    latToTileY,
    lonToTileX,
    MAP_TILE_ATTRIBUTION,
    mapTileSource,
    mapTileUrl,
    clipStillUrl,
    EXPLORE_SEARCH_TIMEOUT_MS,
    peekExploreViewportCache,
    probeMapTileSource,
    searchExploreViewport,
    viewportFromCenter,
    type ExploreMapClipPin,
    type ExploreMapPlacePin,
} from '../api/exploreMapNative';
import { ox } from '../constants/nativeOpticalScale';
import {
    canonicalPlaceSheetName,
    openPlaceSheet,
    type ExploreMapRequest,
    type PlaceSheetTarget,
} from '../utils/placeSheetSessionNative';
import { thumbnailFromPost } from '../utils/postPlaceName';
import CachedImage from './CachedImage.native';
import type { Post } from '../types';

const DEFAULT_LAT = 53.3498;
const DEFAULT_LNG = -6.2603;

type Props = {
    request: ExploreMapRequest;
    onClose: () => void;
};

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function zoomFromDelta(latitudeDelta: number): number {
    return clamp(Math.round(Math.log2(360 / Math.max(latitudeDelta, 0.01))), 3, 16);
}

const STILL_VIDEO_RE = /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i;
const CLUSTER_PX = 56;

type MapMarker = {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    thumbnailUrl: string;
    clipCount: number;
    place?: ExploreMapPlacePin;
    clip?: ExploreMapClipPin;
};

type MapCluster = {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    thumbnailUrl: string;
    clipCount: number;
    members: MapMarker[];
};

function stillThumbnailUrl(post: Post | null | undefined): string {
    if (!post) return '';
    const extra = post as Post & {
        thumbnail_url?: string;
        posterUrl?: string;
        poster_url?: string;
    };
    const first = Array.isArray(post.mediaItems) ? post.mediaItems[0] : undefined;
    const candidates = [
        thumbnailFromPost(post),
        extra.thumbnail_url,
        extra.posterUrl,
        extra.poster_url,
        first?.thumbnailUrl,
        first?.thumbnail_url,
        first?.posterUrl,
        resolvePostThumbnail(post),
        post.mediaType === 'image' ? post.mediaUrl : '',
        first?.type === 'image' ? first.url : '',
    ];
    for (const raw of candidates) {
        const trimmed = String(raw || '').trim();
        if (!trimmed || STILL_VIDEO_RE.test(trimmed)) continue;
        const resolved = rewriteMediaUrlForClient(trimmed) || trimmed;
        if (!resolved || STILL_VIDEO_RE.test(resolved)) continue;
        return resolved;
    }
    return '';
}

function placeNeedle(name: string): string {
    return String(name || '')
        .split(',')[0]
        ?.trim()
        .toLowerCase() || '';
}

function clipHaystack(post: Post): string {
    return [post.venue, post.landmark, post.locationLabel, post.locationLocal, post.locationRegional]
        .map((part) => String(part || '').toLowerCase())
        .join(' ');
}

function clipMatchesPlace(post: Post, pin: ExploreMapPlacePin): boolean {
    const lat = typeof post.latitude === 'number' ? post.latitude : null;
    const lng = typeof post.longitude === 'number' ? post.longitude : null;
    if (lat != null && lng != null) {
        if (Math.abs(lat - pin.latitude) <= 0.02 && Math.abs(lng - pin.longitude) <= 0.02) {
            return true;
        }
    }
    const needle = placeNeedle(pin.name);
    return needle.length >= 3 && clipHaystack(post).includes(needle);
}

function clipsForPlace(pin: ExploreMapPlacePin, clips: Post[]): Post[] {
    return clips.filter((post) => clipMatchesPlace(post, pin));
}

function thumbnailForPlace(pin: ExploreMapPlacePin, clips: Post[]): string {
    const pinned = String(pin.thumbnailUrl || '').trim();
    if (pinned) return rewriteMediaUrlForClient(pinned) || pinned;
    const matched = clipsForPlace(pin, clips);
    for (const post of matched) {
        const url = stillThumbnailUrl(post) || clipStillUrl(post);
        if (url) return url;
    }
    if (matched.length > 0 || (pin.clipCount || 0) > 0) {
        const preview = placePhotoProxyUrl({
            placeId: pin.placeId,
            q: pin.name.split(',')[0]?.trim() || pin.name,
        });
        if (preview) return preview;
    }
    return '';
}

function clusterMarkers(
    markers: MapMarker[],
    project: (lat: number, lng: number) => { left: number; top: number },
): MapCluster[] {
    const used = new Set<string>();
    const clusters: MapCluster[] = [];
    for (const seed of markers) {
        if (used.has(seed.id)) continue;
        const members = [seed];
        used.add(seed.id);
        const origin = project(seed.latitude, seed.longitude);
        for (const other of markers) {
            if (used.has(other.id)) continue;
            const point = project(other.latitude, other.longitude);
            const dx = point.left - origin.left;
            const dy = point.top - origin.top;
            if (Math.hypot(dx, dy) <= CLUSTER_PX) {
                members.push(other);
                used.add(other.id);
            }
        }
        const place = members.find((member) => member.place)?.place;
        const thumbnailUrl = members.map((member) => member.thumbnailUrl).find(Boolean) || '';
        clusters.push({
            id: members.map((member) => member.id).join('|'),
            name: place?.name || members[0].name,
            latitude: place?.latitude ?? members[0].latitude,
            longitude: place?.longitude ?? members[0].longitude,
            thumbnailUrl,
            clipCount: members.reduce((sum, member) => sum + member.clipCount, 0),
            members,
        });
    }
    return clusters;
}

function MapMarkerPin({
    cluster,
    left,
    top,
    onPress,
}: {
    cluster: MapCluster;
    left: number;
    top: number;
    onPress: () => void;
}) {
    const [imageFailed, setImageFailed] = useState(false);
    const label = cluster.name.split(',')[0]?.trim() || cluster.name;
    const thumbnailUrl = String(cluster.thumbnailUrl || '').trim();
    const showPhoto = cluster.clipCount > 0 && Boolean(thumbnailUrl) && !imageFailed;

    useEffect(() => {
        setImageFailed(false);
    }, [thumbnailUrl]);

    if (!showPhoto) {
        return (
            <Pressable
                onPress={onPress}
                style={[styles.pin, { left: left - 14, top: top - 28 }]}
                accessibilityLabel={cluster.name}
            >
                <Icon name="location-sharp" size={ox(22)} color="#FFFFFF" />
            </Pressable>
        );
    }

    return (
        <Pressable
            onPress={onPress}
            style={[styles.photoPinWrap, { left: left - 28, top: top - 22 }]}
            accessibilityLabel={cluster.name}
        >
            <View style={styles.photoPinRing}>
                <CachedImage
                    source={{ uri: thumbnailUrl }}
                    style={styles.photoPinImage}
                    resizeMode="cover"
                    onError={() => setImageFailed(true)}
                />
            </View>
            {cluster.members.length > 1 ? (
                <View style={styles.photoPinCount}>
                    <Text style={styles.photoPinCountText}>{cluster.members.length}</Text>
                </View>
            ) : null}
            <Text style={styles.photoPinLabel} numberOfLines={1}>
                {label}
            </Text>
        </Pressable>
    );
}

/**
 * Interactive Explore Map. Mounted only after a Map toggle — never on Discover first paint.
 * Pan/zoom updates the viewport locally; place/clip queries wait for Search this area.
 */
export default function ExploreMapLayer({ request, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const window = useWindowDimensions();
    const [size, setSize] = useState({ width: window.width, height: window.height });
    const [center, setCenter] = useState({
        latitude: request.latitude ?? DEFAULT_LAT,
        longitude: request.longitude ?? DEFAULT_LNG,
    });
    const originRef = useRef({
        latitude: request.latitude ?? DEFAULT_LAT,
        longitude: request.longitude ?? DEFAULT_LNG,
    });
    const [latitudeDelta, setLatitudeDelta] = useState(0.12);
    const [dirty, setDirty] = useState(true);
    const [loading, setLoading] = useState(false);
    const [places, setPlaces] = useState<ExploreMapPlacePin[]>([]);
    const [clips, setClips] = useState<Post[]>([]);
    const [previewClips, setPreviewClips] = useState<Post[]>([]);
    const [clipPins, setClipPins] = useState<ExploreMapClipPin[]>([]);
    const [searchSettled, setSearchSettled] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const searchAbort = useRef<AbortController | null>(null);
    const [tilesLoaded, setTilesLoaded] = useState(0);
    const [tilesFailed, setTilesFailed] = useState(0);
    const [tileSourceOk, setTileSourceOk] = useState<boolean | null>(null);
    const panRef = useRef({ x: 0, y: 0 });
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const didInitialSearch = useRef(false);
    const [regionReady, setRegionReady] = useState(
        typeof request.latitude === 'number' && typeof request.longitude === 'number',
    );
    const viewport = useMemo(
        () => viewportFromCenter(center.latitude, center.longitude, latitudeDelta, latitudeDelta),
        [center.latitude, center.longitude, latitudeDelta],
    );

    useEffect(() => {
        let cancelled = false;
        const seed = async () => {
            if (typeof request.latitude === 'number' && typeof request.longitude === 'number') {
                const next = { latitude: request.latitude, longitude: request.longitude };
                originRef.current = next;
                setCenter(next);
                if (!cancelled) setRegionReady(true);
                return;
            }
            const q = String(request.centerName || request.place?.name || '').trim();
            if (!q) {
                if (!cancelled) setRegionReady(true);
                return;
            }
            const geo = await geocodeLocation({ placeId: request.place?.placeId, q });
            if (!cancelled && geo) {
                const next = { latitude: geo.latitude, longitude: geo.longitude };
                originRef.current = next;
                setCenter(next);
            }
            if (!cancelled) setRegionReady(true);
        };
        void seed();
        return () => {
            cancelled = true;
        };
    }, [request.centerName, request.latitude, request.longitude, request.place?.name, request.place?.placeId]);

    const zoom = zoomFromDelta(latitudeDelta);
    const mapWidth = size.width > 0 ? size.width : window.width;
    const mapHeight = size.height > 0 ? size.height : window.height;

    const panResponder = useMemo(
        () =>
            PanResponder.create({
                onMoveShouldSetPanResponder: (_evt, gesture) =>
                    Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
                onPanResponderGrant: () => {
                    panRef.current = pan;
                },
                onPanResponderMove: (_evt, gesture) => {
                    setPan({ x: panRef.current.x + gesture.dx, y: panRef.current.y + gesture.dy });
                },
                onPanResponderRelease: (_evt, gesture) => {
                    const nextPan = { x: panRef.current.x + gesture.dx, y: panRef.current.y + gesture.dy };
                    const world = 2 ** zoom * MAP_TILE_SIZE;
                    const dLng = (-nextPan.x / world) * 360;
                    const dLat = (nextPan.y / world) * 360;
                    setCenter((prev) => ({
                        latitude: clamp(prev.latitude + dLat, -80, 80),
                        longitude: ((((prev.longitude + dLng) % 360) + 540) % 360) - 180,
                    }));
                    setPan({ x: 0, y: 0 });
                    setDirty(true);
                },
            }),
        [pan, zoom],
    );

    const tiles = useMemo(() => {
        if (mapWidth <= 0 || mapHeight <= 0) return [];
        const cx = lonToTileX(center.longitude, zoom);
        const cy = latToTileY(center.latitude, zoom);
        const originX = mapWidth / 2 - (cx % 1) * MAP_TILE_SIZE + pan.x;
        const originY = mapHeight / 2 - (cy % 1) * MAP_TILE_SIZE + pan.y;
        const startX = Math.floor(cx) - 2;
        const startY = Math.floor(cy) - 2;
        const out: Array<{
            key: string;
            uri: string;
            source: ReturnType<typeof mapTileSource>;
            left: number;
            top: number;
        }> = [];
        for (let dx = 0; dx < 5; dx += 1) {
            for (let dy = 0; dy < 5; dy += 1) {
                const x = startX + dx;
                const y = startY + dy;
                out.push({
                    key: `${zoom}-${x}-${y}`,
                    uri: mapTileUrl(zoom, x, y),
                    source: mapTileSource(zoom, x, y),
                    left: originX + (x - Math.floor(cx)) * MAP_TILE_SIZE,
                    top: originY + (y - Math.floor(cy)) * MAP_TILE_SIZE,
                });
            }
        }
        return out;
    }, [center.latitude, center.longitude, mapHeight, mapWidth, pan.x, pan.y, zoom]);

    useEffect(() => {
        setTilesLoaded(0);
        setTilesFailed(0);
    }, [center.latitude, center.longitude, zoom]);

    useEffect(() => {
        let cancelled = false;
        setTileSourceOk(null);
        void probeMapTileSource().then((ok) => {
            if (!cancelled) setTileSourceOk(ok);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const project = useCallback(
        (lat: number, lng: number) => {
            const cx = lonToTileX(center.longitude, zoom);
            const cy = latToTileY(center.latitude, zoom);
            const px = lonToTileX(lng, zoom);
            const py = latToTileY(lat, zoom);
            return {
                left: mapWidth / 2 + (px - cx) * MAP_TILE_SIZE + pan.x - 11,
                top: mapHeight / 2 + (py - cy) * MAP_TILE_SIZE + pan.y - 22,
            };
        },
        [center.latitude, center.longitude, mapHeight, mapWidth, pan.x, pan.y, zoom],
    );

    const searchThisArea = useCallback(async () => {
        const cached = peekExploreViewportCache(viewport);
        if (cached) {
            setPlaces(cached.places);
            setClips(cached.clips);
            setPreviewClips(cached.previewClips || cached.clips);
            setClipPins(cached.clipPins);
            setDirty(false);
            setSearchError(null);
            setSearchSettled(true);
            return;
        }
        searchAbort.current?.abort();
        const controller = new AbortController();
        searchAbort.current = controller;
        const timer = setTimeout(() => controller.abort(), EXPLORE_SEARCH_TIMEOUT_MS);
        setLoading(true);
        setSearchError(null);
        try {
            const result = await searchExploreViewport(viewport, controller.signal);
            if (controller.signal.aborted) {
                throw new Error('Explore map search timed out');
            }
            setPlaces(result.places);
            setClips(result.clips);
            setPreviewClips(result.previewClips || result.clips);
            setClipPins(result.clipPins);
            setDirty(false);
            setSearchSettled(true);
        } catch {
            if (searchAbort.current !== controller) return;
            setSearchError('Could not search this area. Tap to retry.');
            setSearchSettled(true);
        } finally {
            clearTimeout(timer);
            if (searchAbort.current === controller) {
                setLoading(false);
            }
        }
    }, [viewport]);

    useEffect(() => {
        if (!regionReady || didInitialSearch.current) return;
        didInitialSearch.current = true;
        void searchThisArea();
    }, [regionReady, searchThisArea]);

    useEffect(() => {
        return () => {
            searchAbort.current?.abort();
        };
    }, []);

    const openPin = (pin: ExploreMapPlacePin) => {
        const filterType = pin.type === 'venue' || pin.type === 'landmark' ? pin.type : 'location';
        const name = canonicalPlaceSheetName(pin.name, filterType);
        const target: PlaceSheetTarget = {
            name,
            subtitle: pin.subtitle || `${pin.latitude.toFixed(4)}, ${pin.longitude.toFixed(4)}`,
            placeId: pin.placeId,
            latitude: pin.latitude,
            longitude: pin.longitude,
            filterType,
            feedFilter: filterType === 'venue' ? `venue:${name}` : filterType === 'landmark' ? `landmark:${name}` : name,
        };
        openPlaceSheet(target);
    };

    const markers = useMemo(() => {
        const previewPool = previewClips.length ? previewClips : clips;
        const next: MapMarker[] = places.map((pin) => {
            const matched = clipsForPlace(pin, previewPool);
            const thumbnailUrl = thumbnailForPlace(pin, previewPool);
            return {
                id: pin.id,
                name: pin.name,
                latitude: pin.latitude,
                longitude: pin.longitude,
                thumbnailUrl,
                clipCount: Math.max(matched.length, pin.clipCount || 0, thumbnailUrl ? 1 : 0),
                place: pin,
            };
        });
        for (const pin of clipPins) {
            const nearPlace = next.some(
                (marker) =>
                    Math.abs(marker.latitude - pin.latitude) <= 0.02 &&
                    Math.abs(marker.longitude - pin.longitude) <= 0.02,
            );
            if (nearPlace) continue;
            const clip = clips.find((post) => String(post.id) === pin.postId);
            const rawThumb =
                String(pin.thumbnailUrl || '').trim() || stillThumbnailUrl(clip) || clipStillUrl(clip);
            const thumbnailUrl = rawThumb ? rewriteMediaUrlForClient(rawThumb) || rawThumb : '';
            next.push({
                id: pin.id,
                name: pin.name,
                latitude: pin.latitude,
                longitude: pin.longitude,
                thumbnailUrl,
                clipCount: thumbnailUrl ? 1 : 0,
                clip: pin,
            });
        }
        return clusterMarkers(next, (lat, lng) => {
            const point = project(lat, lng);
            return { left: point.left + 11, top: point.top + 22 };
        });
    }, [clipPins, clips, places, previewClips, project]);

    const openCluster = (cluster: MapCluster) => {
        const place = cluster.members.find((member) => member.place)?.place;
        if (place) {
            openPin(place);
            return;
        }
        const name = canonicalPlaceSheetName(cluster.name, 'location');
        openPlaceSheet({
            name,
            latitude: cluster.latitude,
            longitude: cluster.longitude,
            subtitle: cluster.name,
            filterType: 'location',
            feedFilter: name,
        });
    };

    const tilesUnavailable =
        tileSourceOk === false ||
        (tiles.length > 0 && tilesLoaded === 0 && tilesFailed >= Math.min(4, tiles.length));
    const showFallback = mapWidth <= 0 || mapHeight <= 0 || tilesUnavailable;

    const recenter = () => {
        setCenter({ ...originRef.current });
        setPan({ x: 0, y: 0 });
        setLatitudeDelta(0.12);
        setDirty(true);
    };

    return (
        <View style={styles.root} pointerEvents="auto">
            <View
                style={styles.map}
                onLayout={(event) => {
                    const { width, height } = event.nativeEvent.layout;
                    if (width > 0 && height > 0) setSize({ width, height });
                }}
                {...panResponder.panHandlers}
            >
                {tileSourceOk
                    ? tiles.map((tile) =>
                          tile.source.uri ? (
                              <Image
                                  key={tile.key}
                                  source={tile.source}
                                  style={[styles.tile, { left: tile.left, top: tile.top }]}
                                  onLoad={() => setTilesLoaded((count) => count + 1)}
                                  onError={() => setTilesFailed((count) => count + 1)}
                              />
                          ) : null,
                      )
                    : null}
                {showFallback ? (
                    <View style={styles.fallback} pointerEvents="none">
                        <Icon name="map-outline" size={ox(28)} color="#FFFFFF" />
                        <Text style={styles.fallbackTitle}>Map preview unavailable</Text>
                        <Text style={styles.fallbackCopy}>
                            {mapWidth <= 0 || mapHeight <= 0
                                ? 'Map layout has no size yet.'
                                : `${center.latitude.toFixed(4)}, ${center.longitude.toFixed(4)} · Search this area still works.`}
                        </Text>
                    </View>
                ) : null}
                {markers.map((cluster) => {
                    const point = project(cluster.latitude, cluster.longitude);
                    return (
                        <MapMarkerPin
                            key={cluster.id}
                            cluster={cluster}
                            left={point.left + 11}
                            top={point.top + 22}
                            onPress={() => openCluster(cluster)}
                        />
                    );
                })}
                <Text style={styles.attribution} pointerEvents="none">
                    {MAP_TILE_ATTRIBUTION}
                </Text>
            </View>

            <View
                pointerEvents="box-none"
                style={[styles.topOverlay, { paddingTop: Math.max(insets.top, 12) }]}
            >
                <View style={styles.topPills} pointerEvents="box-none">
                    <Pressable
                        onPress={onClose}
                        style={styles.circlePill}
                        accessibilityRole="button"
                        accessibilityLabel="Back"
                    >
                        <Icon name="chevron-back" size={ox(22)} color="#111111" />
                    </Pressable>
                    <Pressable
                        onPress={() => void searchThisArea()}
                        style={styles.searchPill}
                        accessibilityRole="button"
                        accessibilityLabel="Search this area"
                        disabled={loading}
                    >
                        {loading ? (
                            <View style={styles.searchPillLoading}>
                                <ActivityIndicator color="#111111" />
                                <Text style={styles.searchPillText}>Searching this area...</Text>
                            </View>
                        ) : (
                            <Text style={styles.searchPillText}>Search this area</Text>
                        )}
                    </Pressable>
                    <Pressable
                        onPress={recenter}
                        style={styles.circlePill}
                        accessibilityRole="button"
                        accessibilityLabel="Recenter map"
                    >
                        <Icon name="locate" size={ox(20)} color="#111111" />
                    </Pressable>
                </View>
                {searchError ? (
                    <Text style={styles.searchStatus}>{searchError}</Text>
                ) : searchSettled && !loading && places.length === 0 && clipPins.length === 0 ? (
                    <Text style={styles.searchStatus}>No places or clips in this area.</Text>
                ) : null}
            </View>

            <View
                pointerEvents="box-none"
                style={[styles.zoomStack, { bottom: Math.max(insets.bottom, 16) + 28 }]}
            >
                <Pressable
                    onPress={() => {
                        setLatitudeDelta((prev) => clamp(prev / 1.6, 0.01, 40));
                        setDirty(true);
                    }}
                    style={styles.circlePill}
                    accessibilityLabel="Zoom in"
                >
                    <Icon name="add" size={ox(18)} color="#111111" />
                </Pressable>
                <Pressable
                    onPress={() => {
                        setLatitudeDelta((prev) => clamp(prev * 1.6, 0.01, 40));
                        setDirty(true);
                    }}
                    style={styles.circlePill}
                    accessibilityLabel="Zoom out"
                >
                    <Icon name="remove" size={ox(18)} color="#111111" />
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#0B0D12',
    },
    map: {
        flex: 1,
        overflow: 'hidden',
        backgroundColor: '#D9E2EC',
    },
    tile: {
        position: 'absolute',
        width: MAP_TILE_SIZE,
        height: MAP_TILE_SIZE,
    },
    fallback: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
        backgroundColor: 'rgba(11,13,18,0.72)',
        gap: 8,
    },
    fallbackTitle: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '800',
    },
    fallbackCopy: {
        color: 'rgba(255,255,255,0.78)',
        textAlign: 'center',
        fontSize: ox(13),
    },
    pin: {
        position: 'absolute',
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#7C3AED',
    },
    photoPinWrap: {
        position: 'absolute',
        width: 56,
        alignItems: 'center',
    },
    photoPinRing: {
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 2.5,
        borderColor: '#FFFFFF',
        overflow: 'hidden',
        backgroundColor: '#1F1633',
        shadowColor: '#000000',
        shadowOpacity: 0.28,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 4,
    },
    photoPinImage: {
        width: '100%',
        height: '100%',
        borderRadius: 19,
    },
    photoPinCount: {
        position: 'absolute',
        top: -2,
        right: 4,
        minWidth: 18,
        height: 18,
        borderRadius: 9,
        paddingHorizontal: 4,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#111111',
        borderWidth: 1.5,
        borderColor: '#FFFFFF',
    },
    photoPinCountText: {
        color: '#FFFFFF',
        fontSize: 10,
        fontWeight: '800',
    },
    photoPinLabel: {
        marginTop: 3,
        maxWidth: 72,
        color: '#111111',
        fontSize: 10,
        fontWeight: '700',
        textAlign: 'center',
        backgroundColor: 'rgba(255,255,255,0.86)',
        overflow: 'hidden',
        borderRadius: 6,
        paddingHorizontal: 4,
        paddingVertical: 1,
    },
    topOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        paddingHorizontal: 12,
        zIndex: 4,
    },
    topPills: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    circlePill: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
        shadowColor: '#000000',
        shadowOpacity: 0.18,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 4,
    },
    searchPill: {
        flex: 1,
        minHeight: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 16,
        shadowColor: '#000000',
        shadowOpacity: 0.18,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 4,
    },
    searchPillLoading: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    searchPillText: {
        color: '#111111',
        fontSize: ox(14),
        fontWeight: '800',
    },
    searchStatus: {
        marginTop: 8,
        alignSelf: 'center',
        color: '#111111',
        fontSize: 12,
        fontWeight: '700',
        backgroundColor: 'rgba(255,255,255,0.9)',
        overflow: 'hidden',
        borderRadius: 12,
        paddingHorizontal: 10,
        paddingVertical: 5,
    },
    zoomStack: {
        position: 'absolute',
        right: 12,
        gap: 8,
        zIndex: 4,
    },
    attribution: {
        position: 'absolute',
        right: 8,
        bottom: 8,
        color: 'rgba(17,17,17,0.7)',
        fontSize: 10,
        fontWeight: '600',
        backgroundColor: 'rgba(255,255,255,0.72)',
        paddingHorizontal: 6,
        paddingVertical: 2,
        overflow: 'hidden',
        borderRadius: 6,
    },
});
