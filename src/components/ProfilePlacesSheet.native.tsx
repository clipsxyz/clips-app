import React, { useEffect, useRef, useState } from 'react';
import {
    Image,
    Modal,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import Video, { type VideoRef } from 'react-native-video';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import Avatar from './Avatar.native';
import { placePhotoProxyUrl } from '../api/locations';
import { formatProfileDisplayHandle } from '../utils/profileShareUrl';
import {
    peekProfilePlacePhotoUrl,
    resolveProfilePlacePhotoUrl,
} from '../utils/profilePlacePhotoCache';
import {
    coverForPlace,
    normalizePlaceCovers,
    orderPlacesForSheet,
    type PlaceCover,
    type PlaceCovers,
} from '../api/profilePlacePosts';
import { androidListSafeVideoProps } from '../utils/androidSafeVideoNative';
import { withFeedVideoCache } from '../utils/feedVideoSourceNative';

const SHEET_PAD = 16;
const TILE_GAP = 10;
const PREVIEW_SECONDS = 3;

type PlacesTab = 'traveled' | 'favourites';

type Props = {
    visible: boolean;
    traveled: string[];
    favourites: string[];
    avatarUrl?: string | null;
    name?: string;
    handle?: string;
    locationHint?: string | null;
    placeCovers?: PlaceCovers | unknown;
    onDismiss: () => void;
    onSelectPlace: (place: string, cover?: PlaceCover | null) => void;
    onEdit?: () => void;
    refreshing?: boolean;
    onRefresh?: () => void;
};

function PlacePhotoTile({
    place,
    tab,
    locationHint,
    cover,
    width,
    height,
    playPreview,
    onPress,
}: {
    place: string;
    tab: PlacesTab;
    locationHint?: string | null;
    cover?: PlaceCover | null;
    width: number;
    height: number;
    playPreview: boolean;
    onPress: () => void;
}) {
    const fallbackQuery = [place.trim(), String(locationHint || '').trim()].filter(Boolean).join(', ');
    const savedCover = String(cover?.thumbnail_url || '').trim();
    const videoUrl = String(cover?.video_url || '').trim();
    const hasVideoPreview = Boolean(videoUrl);
    const linkedPost = Boolean(cover?.post_id);
    const videoRef = useRef<VideoRef>(null);
    const [photoUrl, setPhotoUrl] = useState<string | null>(
        () => savedCover || peekProfilePlacePhotoUrl(place) || placePhotoProxyUrl({ q: fallbackQuery || place }),
    );
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [videoReady, setVideoReady] = useState(false);
    const [videoFailed, setVideoFailed] = useState(false);
    const triedQueryFallback = React.useRef(false);
    const triedPlacesFallback = React.useRef(false);

    useEffect(() => {
        setVideoReady(false);
        setVideoFailed(false);
    }, [videoUrl]);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        setLoaded(false);
        triedQueryFallback.current = false;
        triedPlacesFallback.current = false;
        if (savedCover) {
            setPhotoUrl(savedCover);
            return () => {
                cancelled = true;
            };
        }
        const cached = peekProfilePlacePhotoUrl(place);
        const immediate = cached || placePhotoProxyUrl({ q: fallbackQuery || place });
        if (immediate) setPhotoUrl(immediate);
        void resolveProfilePlacePhotoUrl(place, { locationHint }).then((url) => {
            if (cancelled || !url) return;
            setPhotoUrl((current) => {
                if (current !== url) setLoaded(false);
                return url;
            });
        });
        return () => {
            cancelled = true;
        };
    }, [place, locationHint, fallbackQuery, savedCover]);

    const showVideo = hasVideoPreview && !videoFailed;
    const showPhoto = !showVideo && Boolean(photoUrl) && !failed;
    const showPosterUnderVideo = showVideo && Boolean(savedCover) && !videoReady;

    return (
        <TouchableOpacity
            style={[styles.tile, { width, height }]}
            activeOpacity={0.82}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={linkedPost ? `${place}, View post` : `${place}, See posts`}
        >
            {(!showPhoto && !showVideo) || (showPhoto && !loaded) || (showVideo && !videoReady && !savedCover) ? (
                <View style={styles.tileFallback}>
                    <View style={styles.fallbackBadge}>
                        <Icon
                            name={tab === 'traveled' ? 'location' : 'heart'}
                            size={22}
                            color="#FFFFFF"
                        />
                    </View>
                </View>
            ) : null}
            {showPosterUnderVideo ? (
                <View pointerEvents="none" style={styles.tilePhoto}>
                    <Image
                        source={{ uri: savedCover, cache: 'force-cache' }}
                        style={[styles.tilePhoto, { width, height }]}
                        resizeMode="cover"
                    />
                </View>
            ) : null}
            {showVideo ? (
                <View pointerEvents="none" style={styles.tilePhoto}>
                    <Video
                        ref={videoRef}
                        source={withFeedVideoCache({ uri: videoUrl })}
                        style={[styles.tilePhoto, { width, height }]}
                        resizeMode="cover"
                        muted
                        paused={!playPreview}
                        repeat={false}
                        playInBackground={false}
                        playWhenInactive={false}
                        ignoreSilentSwitch="obey"
                        progressUpdateInterval={200}
                        onReadyForDisplay={() => setVideoReady(true)}
                        onProgress={({ currentTime }) => {
                            if (currentTime >= PREVIEW_SECONDS) {
                                videoRef.current?.seek(0);
                            }
                        }}
                        onError={() => {
                            setVideoFailed(true);
                            setVideoReady(false);
                        }}
                        {...androidListSafeVideoProps()}
                    />
                </View>
            ) : null}
            {showPhoto ? (
                <Image
                    key={photoUrl as string}
                    source={{ uri: photoUrl as string, cache: 'force-cache' }}
                    style={[styles.tilePhoto, { width, height }]}
                    resizeMode="cover"
                    onLoad={() => setLoaded(true)}
                    onError={() => {
                        if (savedCover && photoUrl === savedCover && !triedPlacesFallback.current) {
                            triedPlacesFallback.current = true;
                            const placesUrl =
                                peekProfilePlacePhotoUrl(place) ||
                                placePhotoProxyUrl({ q: fallbackQuery || place });
                            if (placesUrl) {
                                setLoaded(false);
                                setPhotoUrl(placesUrl);
                                void resolveProfilePlacePhotoUrl(place, { locationHint }).then((url) => {
                                    if (url) setPhotoUrl(url);
                                });
                                return;
                            }
                        }
                        const queryUrl = placePhotoProxyUrl({ q: fallbackQuery || place });
                        if (!triedQueryFallback.current && queryUrl && queryUrl !== photoUrl) {
                            triedQueryFallback.current = true;
                            setLoaded(false);
                            setPhotoUrl(queryUrl);
                            return;
                        }
                        setFailed(true);
                    }}
                />
            ) : null}
            <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.78)']}
                locations={[0.35, 1]}
                style={styles.tileScrim}
                pointerEvents="none"
            />
            <View style={styles.tileCopy} pointerEvents="none">
                <Text style={styles.placeTitle} numberOfLines={2}>
                    {place}
                </Text>
                <View style={styles.tileMeta}>
                    <Text style={styles.placeSubtitle}>{linkedPost ? 'View post' : 'See posts'}</Text>
                    <Icon name="chevron-forward" size={14} color="rgba(255,255,255,0.72)" />
                </View>
            </View>
        </TouchableOpacity>
    );
}

/**
 * Places sheet from View Profile (Traveled / Favourites, tap a row to open the feed).
 */
export default function ProfilePlacesSheet({
    visible,
    traveled,
    favourites,
    avatarUrl,
    name,
    handle,
    locationHint,
    placeCovers,
    onDismiss,
    onSelectPlace,
    onEdit,
    refreshing = false,
    onRefresh,
}: Props) {
    const covers = normalizePlaceCovers(placeCovers);
    const insets = useSafeAreaInsets();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const [tab, setTab] = useState<PlacesTab>('traveled');
    const placeCount = traveled.length + favourites.length;
    const displayHandle = formatProfileDisplayHandle(handle || '');
    const tileWidth = Math.max(120, Math.floor((windowWidth - SHEET_PAD * 2 - TILE_GAP) / 2));
    const tileHeight = Math.round(tileWidth / 1.05);
    const listMaxHeight = Math.round(windowHeight * 0.52);

    useEffect(() => {
        if (!visible) return;
        setTab(traveled.length > 0 ? 'traveled' : 'favourites');
        const places = [...traveled, ...favourites];
        for (const place of places) {
            void resolveProfilePlacePhotoUrl(place, { locationHint });
        }
    }, [visible, traveled, favourites, locationHint]);

    const rows = orderPlacesForSheet(tab === 'traveled' ? traveled : favourites, covers, tab);

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            statusBarTranslucent
            onRequestClose={onDismiss}
        >
            <View style={styles.overlay}>
                <Pressable style={styles.backdrop} onPress={onDismiss} />
                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                    <View style={styles.handle} />
                    <View style={styles.header}>
                        <Avatar
                            src={avatarUrl || undefined}
                            name={name || displayHandle || 'User'}
                            size={44}
                            cornerRadius={12}
                            hideBorder
                        />
                        <View style={styles.headerCopy}>
                            <Text style={styles.title}>Places</Text>
                            <Text style={styles.subtitle} numberOfLines={1}>
                                {displayHandle ? `@${displayHandle}` : 'Profile'}
                                {' · '}
                                {placeCount === 1 ? '1 place' : `${placeCount} places`}
                            </Text>
                        </View>
                        {onEdit ? (
                            <TouchableOpacity
                                style={styles.editPill}
                                onPress={onEdit}
                                accessibilityRole="button"
                                accessibilityLabel="Edit places"
                            >
                                <Text style={styles.editPillText}>Edit</Text>
                            </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                            style={styles.closePill}
                            onPress={onDismiss}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            accessibilityRole="button"
                            accessibilityLabel="Close places"
                        >
                            <Icon name="close" size={16} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>
                    <View style={styles.tabTrack}>
                        <TouchableOpacity
                            style={[styles.tab, tab === 'traveled' && styles.tabActive]}
                            activeOpacity={0.8}
                            onPress={() => setTab('traveled')}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: tab === 'traveled' }}
                        >
                            <Text style={[styles.tabLabel, tab === 'traveled' && styles.tabLabelActive]}>
                                Traveled
                            </Text>
                            <Text style={[styles.tabCount, tab === 'traveled' && styles.tabLabelActive]}>
                                {traveled.length}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.tab, tab === 'favourites' && styles.tabActive]}
                            activeOpacity={0.8}
                            onPress={() => setTab('favourites')}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: tab === 'favourites' }}
                        >
                            <Text style={[styles.tabLabel, tab === 'favourites' && styles.tabLabelActive]}>
                                Favourites
                            </Text>
                            <Text style={[styles.tabCount, tab === 'favourites' && styles.tabLabelActive]}>
                                {favourites.length}
                            </Text>
                        </TouchableOpacity>
                    </View>
                    <ScrollView
                        style={[styles.body, { maxHeight: listMaxHeight }]}
                        contentContainerStyle={styles.bodyContent}
                        refreshControl={
                            onRefresh ? (
                                <RefreshControl
                                    refreshing={refreshing}
                                    onRefresh={onRefresh}
                                    tintColor="#FFFFFF"
                                />
                            ) : undefined
                        }
                    >
                        {rows.length > 0 ? (
                            <View style={styles.grid}>
                                {rows.map((place) => {
                                    const cover = coverForPlace(covers, tab, place);
                                    return (
                                        <PlacePhotoTile
                                            key={`${tab}-${place}`}
                                            place={place}
                                            tab={tab}
                                            locationHint={locationHint}
                                            cover={cover}
                                            width={tileWidth}
                                            height={tileHeight}
                                            playPreview={visible}
                                            onPress={() => onSelectPlace(place, cover)}
                                        />
                                    );
                                })}
                            </View>
                        ) : (
                            <Text style={styles.empty}>
                                {tab === 'traveled' ? 'No places traveled yet.' : 'No favourite places yet.'}
                            </Text>
                        )}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.62)',
    },
    sheet: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        width: '100%',
        maxHeight: '82%',
        overflow: 'hidden',
        backgroundColor: '#1C1C1E',
    },
    handle: {
        alignSelf: 'center',
        width: 36,
        height: 5,
        borderRadius: 3,
        backgroundColor: 'rgba(255,255,255,0.28)',
        marginTop: 10,
        marginBottom: 12,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingBottom: 14,
        gap: 12,
    },
    headerCopy: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    title: {
        fontSize: 18,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    subtitle: {
        marginTop: 2,
        fontSize: 13,
        fontWeight: '500',
        color: 'rgba(255,255,255,0.55)',
    },
    closePill: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.10)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    editPill: {
        height: 32,
        paddingHorizontal: 12,
        borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.10)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    editPillText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
    tabTrack: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginBottom: 12,
        padding: 3,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.08)',
        gap: 4,
    },
    tab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 8,
        borderRadius: 10,
    },
    tabActive: {
        backgroundColor: 'rgba(255,255,255,0.14)',
    },
    tabLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: 'rgba(255,255,255,0.48)',
    },
    tabLabelActive: {
        color: '#FFFFFF',
    },
    tabCount: {
        fontSize: 13,
        fontWeight: '600',
        color: 'rgba(255,255,255,0.40)',
    },
    body: {
        flexGrow: 0,
    },
    bodyContent: {
        paddingHorizontal: SHEET_PAD,
        paddingBottom: 8,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        width: '100%',
    },
    tile: {
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#2C2C2E',
        marginBottom: TILE_GAP,
    },
    tilePhoto: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
    },
    tileFallback: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2C2C2E',
    },
    fallbackBadge: {
        width: 44,
        height: 44,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.10)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 28,
    },
    tileScrim: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: '62%',
    },
    tileCopy: {
        position: 'absolute',
        left: 10,
        right: 10,
        bottom: 10,
    },
    placeTitle: {
        fontSize: 15,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    tileMeta: {
        marginTop: 3,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    placeSubtitle: {
        fontSize: 12,
        fontWeight: '500',
        color: 'rgba(255,255,255,0.72)',
    },
    empty: {
        fontSize: 14,
        color: 'rgba(255,255,255,0.55)',
        paddingHorizontal: 4,
        paddingVertical: 28,
        textAlign: 'center',
    },
});
