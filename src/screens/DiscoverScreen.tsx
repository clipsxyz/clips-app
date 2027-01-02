import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    Pressable,
    ScrollView,
    ActivityIndicator,
    Keyboard,
    Platform,
    KeyboardAvoidingView,
    DeviceEventEmitter,
    Modal,
    useWindowDimensions,
    Image,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Video from 'react-native-video';
import Reanimated, {
    Easing as ReEasing,
    Extrapolation,
    cancelAnimation,
    clamp,
    interpolate,
    runOnJS,
    useAnimatedScrollHandler,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withRepeat,
    withTiming,
} from 'react-native-reanimated';
import { useAuth } from '../context/Auth';
import { fetchFollowing, fetchPostsPage } from '../api/client';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { resolvePostThumbnail } from '../api/collections';
import {
    isVideoMediaUri,
    postHasVideoMedia,
    resolvePostPlaybackUri,
} from '../utils/postMedia';
import { withFeedVideoCache } from '../utils/feedVideoSourceNative';
import { androidListSafeVideoProps } from '../utils/androidSafeVideoNative';
import type { Post } from '../types';
import {
    PLACE_SEARCH_MIN_CHARS,
    peekSearchLocationsCache,
    placePhotoProxyUrl,
    searchLocations,
    searchLocalGazetteer,
    type LocationSuggestion,
    type SearchLocationsOptions,
} from '../api/locations';
import { resolvePlaceFeedSelection } from '../utils/pickPlaceFeedScope';
import PlaceFeedScopePickerModal from '../components/PlaceFeedScopePickerModal.native';
import Avatar from '../components/Avatar.native';
import CreatePencilCircleIcon from '../components/CreatePencilCircleIcon.native';
import {
    UCL_TEXT_ACTIVE,
    UCL_TEXT_PLACEHOLDER,
} from '../theme/gazetteerAmbientNative';
import { navigateMainTab, navigatePassport } from '../navigation/mainTabs';
import { clearPendingLocationFeed } from '../utils/pendingLocationNative';
import { openExploreMap, openPlaceSheet } from '../utils/placeSheetSessionNative';
import { ox } from '../constants/nativeOpticalScale';
import { connectSocket, joinLocationFeed, leaveLocationFeed } from '../services/socketio';
import {
    buildDiscoverDestinations,
    discoverDestinationFallbackColors,
    discoverDisplayName,
    discoverGreeting,
    discoverRegionalPillLabel,
    DISCOVER_GREETINGS,
    loadDiscoverActivePlaces,
    resolveDiscoverDestinationCover,
    type DiscoverActivePlaces,
    type DiscoverDestination,
} from '../utils/discoverHomeRotation';
import {
    discoverPlaceRowTone,
    discoverPlaceSubtitle,
    discoverSuggestionRowKind,
} from '../utils/discoverPlaceRow';
import { discoverStampReadout } from '../utils/coordinateStamp';

const POPULAR = [
    'Dublin', 'Cork', 'London', 'Paris', 'Berlin', 'New York', 'Tokyo', 'Sydney',
];

const SHEET_SURFACE_RAISED = '#181A1F';
/** WhatsApp Meta AI–style circular tool pills. */
const WA_PILL_CIRCLE = '#2C2C2E';
const WA_LOCATION_CARD = ox(108);
const WA_LOCATION_RADIUS = ox(16);

/** Backend proxy URL for a preset/search place thumb (`GET /search/places/photo?q=`). */
function discoverPlacePhotoUri(locationQuery: string | null | undefined): string | null {
    const q = String(locationQuery || '').trim();
    if (!q) return null;
    return placePhotoProxyUrl({ q });
}

const DISCOVER_PLACE_SEARCH_DEBOUNCE_MS = 300;

function DiscoverPlaceThumb({
    photoUri,
    icon,
    tint,
}: {
    photoUri?: string | null;
    icon: string;
    tint: string;
}) {
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const uri = String(photoUri || '').trim() || null;
    const fallbackIcon = icon || 'location-outline';

    useEffect(() => {
        setFailed(false);
        setLoaded(false);
    }, [uri]);

    const showPhoto = Boolean(uri) && !failed;

    return (
        <View style={[styles.placeThumb, { backgroundColor: `${tint}33` }]}>
            <LinearGradient
                colors={[`${tint}66`, 'rgba(255,255,255,0.06)', `${tint}44`]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
            />
            <View style={styles.placeThumbFallback} pointerEvents="none">
                <Icon name={fallbackIcon} size={ox(22)} color="#FFFFFF" />
            </View>
            {showPhoto ? (
                <Image
                    key={uri as string}
                    source={{ uri: uri as string, cache: 'force-cache' }}
                    style={[styles.placeThumbImage, loaded ? styles.placeThumbImageReady : null]}
                    resizeMode="cover"
                    onLoad={() => setLoaded(true)}
                    onError={() => setFailed(true)}
                />
            ) : null}
        </View>
    );
}

const KEN_BURNS_MS = 7200;
const KEN_BURNS_SCALE_TO = 1.2;
const KEN_BURNS_PAN_PX = 18;
/** Extra bleed so scale/pan never flash empty edges inside overflow:hidden. */
const KEN_BURNS_BLEED = ox(24);

/** WhatsApp-style location filter card for the Discover bottom rail. */
function DiscoverLocationRailCard({
    destination,
    coverUri,
    onPress,
    index = 0,
    previewVideoUri = null,
    screenFocused = true,
    icon = null,
    hint = null,
    accessibilityLabel,
    strongLabelScrim = false,
    faceSafeCrop = false,
}: {
    destination: DiscoverDestination;
    coverUri: string;
    onPress: () => void;
    index?: number;
    /** Optional muted looping MP4 preview. */
    previewVideoUri?: string | null;
    screenFocused?: boolean;
    icon?: string | null;
    hint?: string | null;
    accessibilityLabel?: string;
    strongLabelScrim?: boolean;
    /** Top-align portrait stills so faces stay in the square tile. */
    faceSafeCrop?: boolean;
}) {
    const [failed, setFailed] = useState(false);
    const [videoFailed, setVideoFailed] = useState(false);
    const [videoReady, setVideoReady] = useState(false);
    const fallback = discoverDestinationFallbackColors(destination.city);
    const uri = String(coverUri || '').trim();
    const videoUri = String(previewVideoUri || '').trim();
    const playVideo = Boolean(videoUri) && !videoFailed && screenFocused;
    const reducedMotion = useReducedMotion();
    const kenBurns = useSharedValue(0);
    const panDir = index % 2 === 0 ? -1 : 1;
    const showHint = Boolean(String(hint || '').trim());
    const showIcon = Boolean(String(icon || '').trim());

    useEffect(() => {
        setFailed(false);
    }, [uri]);

    useEffect(() => {
        setVideoFailed(false);
        setVideoReady(false);
    }, [videoUri]);

    useEffect(() => {
        cancelAnimation(kenBurns);
        kenBurns.value = 0;
        // Still Ken Burns only when Discover is actually focused and not showing a live video preview.
        if (!screenFocused || reducedMotion || !uri || playVideo || faceSafeCrop) return;
        const delayMs = (index % 5) * 320;
        const duration = KEN_BURNS_MS + (index % 3) * 450;
        kenBurns.value = withDelay(
            delayMs,
            withRepeat(
                withTiming(1, {
                    duration,
                    easing: ReEasing.inOut(ReEasing.ease),
                }),
                -1,
                true,
            ),
        );
        return () => {
            cancelAnimation(kenBurns);
        };
    }, [faceSafeCrop, index, kenBurns, playVideo, reducedMotion, screenFocused, uri]);

    const kenBurnsStyle = useAnimatedStyle(() => {
        if (reducedMotion || playVideo) {
            return { transform: [{ scale: 1 }, { translateX: 0 }] };
        }
        const t = kenBurns.value;
        return {
            transform: [
                { scale: interpolate(t, [0, 1], [1, KEN_BURNS_SCALE_TO]) },
                { translateX: interpolate(t, [0, 1], [0, panDir * KEN_BURNS_PAN_PX]) },
            ],
        };
    }, [panDir, playVideo, reducedMotion]);

    return (
        <TouchableOpacity
            onPress={onPress}
            activeOpacity={0.88}
            style={styles.waLocationCard}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel || `Open ${destination.city} newsfeed`}
        >
            <LinearGradient
                colors={[fallback[0], fallback[1]]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
            />
            {uri && !failed ? (
                <Reanimated.View
                    style={[
                        faceSafeCrop ? styles.waLocationFaceSafeFrame : styles.waLocationKenBurns,
                        faceSafeCrop ? null : kenBurnsStyle,
                        playVideo && videoReady ? styles.waLocationStillHidden : null,
                    ]}
                    pointerEvents="none"
                >
                    <Image
                        source={{ uri, cache: 'force-cache' }}
                        style={faceSafeCrop ? styles.waLocationFaceSafeImage : styles.waLocationImage}
                        resizeMode="cover"
                        onError={() => setFailed(true)}
                    />
                </Reanimated.View>
            ) : null}
            {playVideo ? (
                <View
                    style={faceSafeCrop ? styles.waLocationFaceSafeFrame : styles.waLocationVideo}
                    pointerEvents="none"
                    collapsable={false}
                >
                    <Video
                        source={withFeedVideoCache({ uri: videoUri })}
                        style={faceSafeCrop ? styles.waLocationFaceSafeImage : StyleSheet.absoluteFill}
                        resizeMode="cover"
                        muted
                        volume={0}
                        repeat
                        paused={!screenFocused}
                        controls={false}
                        playInBackground={false}
                        playWhenInactive={false}
                        ignoreSilentSwitch="ignore"
                        useTextureView
                        shutterColor="transparent"
                        pointerEvents="none"
                        disableFocus
                        onReadyForDisplay={() => setVideoReady(true)}
                        onError={() => {
                            setVideoFailed(true);
                            setVideoReady(false);
                        }}
                        {...androidListSafeVideoProps()}
                    />
                </View>
            ) : null}
            <LinearGradient
                colors={
                    showHint
                        ? ['rgba(0,0,0,0.18)', 'rgba(0,0,0,0.42)', 'rgba(0,0,0,0.62)']
                        : strongLabelScrim
                          ? ['transparent', 'rgba(0,0,0,0.72)', 'rgba(0,0,0,0.92)']
                          : ['transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.78)']
                }
                locations={strongLabelScrim && !showHint ? [0.28, 0.62, 1] : [0.35, 0.72, 1]}
                style={styles.waLocationScrim}
                pointerEvents="none"
            />
            {showHint ? (
                <View style={styles.waLocationHintWrap} pointerEvents="none">
                    {showIcon ? (
                        <Icon name={String(icon)} size={ox(22)} color="#FFFFFF" />
                    ) : null}
                    <Text style={styles.waLocationHint} numberOfLines={4}>
                        {hint}
                    </Text>
                </View>
            ) : (
                <>
                    {showIcon ? (
                        <View style={styles.waLocationBadge} pointerEvents="none">
                            <Icon name={String(icon)} size={ox(14)} color="#FFFFFF" />
                        </View>
                    ) : null}
                    <Text style={styles.waLocationLabel} numberOfLines={1}>
                        {destination.city}
                    </Text>
                </>
            )}
            {/* TextureView ignores pointerEvents — catch taps above the surface. */}
            <View style={styles.waLocationTapCatcher} pointerEvents="box-only" />
        </TouchableOpacity>
    );
}

type DiscoverTilePreview = {
    postId: string | null;
    coverUri: string | null;
    videoUri: string | null;
    mediaKeys: string[];
    faceSafeCrop: boolean;
};

function normalizeDiscoverMediaKey(url?: string | null): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const resolved = resolvePublicMediaUrl(raw) || raw;
    return resolved.split('#')[0].split('?')[0].replace(/\/+$/, '').toLowerCase();
}

function discoverPostId(post: Post | null | undefined): string {
    if (!post) return '';
    const extra = post as Post & { post_id?: string | number };
    return String(post.id || extra.post_id || '').trim();
}

function discoverPostAspectRatio(post: Post): number | null {
    const extra = post as Post & {
        aspect_ratio?: number;
        media_items?: Array<{ width?: number; height?: number; aspect_ratio?: number; aspectRatio?: number }>;
    };
    const width = Number(post.width);
    const height = Number(post.height);
    if (width > 0 && height > 0) return width / height;
    const direct = Number(post.aspectRatio ?? extra.aspect_ratio);
    if (direct > 0) return direct;
    const items = post.mediaItems || extra.media_items || [];
    const first = Array.isArray(items) ? items[0] : null;
    if (first) {
        const itemWidth = Number(first.width);
        const itemHeight = Number(first.height);
        if (itemWidth > 0 && itemHeight > 0) return itemWidth / itemHeight;
        const itemAspect = Number(first.aspectRatio ?? first.aspect_ratio);
        if (itemAspect > 0) return itemAspect;
    }
    return null;
}

/** Higher is safer in a square tile. Null means skip: missing size or overly tall crop. */
function discoverPreviewFrameScore(aspect: number | null): number | null {
    if (aspect == null || !Number.isFinite(aspect) || aspect <= 0) return null;
    if (aspect < 0.5) return null;
    if (aspect >= 0.95) return 2;
    return 1;
}

function discoverPostPreviewMedia(post: Post): {
    coverUri: string | null;
    videoUri: string | null;
    mediaKeys: string[];
} {
    let videoUri: string | null = null;
    if (postHasVideoMedia(post)) {
        const playback = resolvePostPlaybackUri(post);
        if (playback && isVideoMediaUri(playback)) {
            videoUri = resolvePublicMediaUrl(playback) || playback;
        }
    }
    const thumb = resolvePostThumbnail(post);
    const coverUri = thumb ? resolvePublicMediaUrl(thumb) || thumb : null;
    const mediaKeys = [coverUri, videoUri]
        .map((uri) => normalizeDiscoverMediaKey(uri))
        .filter(Boolean);
    return { coverUri, videoUri, mediaKeys };
}

function discoverPostAvatarUri(post: Post): string | null {
    const extra = post as Post & {
        avatar_url?: string;
        user?: { avatar_url?: string; avatarUrl?: string };
    };
    const raw = String(
        post.avatarUrl
        || extra.avatar_url
        || extra.user?.avatarUrl
        || extra.user?.avatar_url
        || '',
    ).trim();
    if (!raw) return null;
    return resolvePublicMediaUrl(raw) || raw;
}

function isOwnDiscoverPreviewPost(
    post: Post,
    ownHandle: string,
    userId?: string,
): boolean {
    if (post.user_id && userId && String(post.user_id) === userId) return true;
    const author = String(
        post.userHandle
        || (post as Post & { user_handle?: string; handle?: string }).user_handle
        || (post as Post & { handle?: string }).handle
        || '',
    )
        .replace(/^@/, '')
        .toLowerCase();
    return Boolean(author && ownHandle && author === ownHandle);
}

function previewCollides(
    postId: string,
    mediaKeys: string[],
    usedPostIds: Set<string>,
    usedMediaKeys: Set<string>,
): boolean {
    if (postId && usedPostIds.has(postId)) return true;
    return mediaKeys.some((key) => usedMediaKeys.has(key));
}

/** Ireland / national tile keeps first pick so Following can skip the same post. */
function pickNationalDiscoverPreview(items: Post[]): DiscoverTilePreview {
    for (const post of items) {
        if (!post || !postHasVideoMedia(post)) continue;
        const media = discoverPostPreviewMedia(post);
        if (!media.videoUri) continue;
        const aspect = discoverPostAspectRatio(post);
        return {
            postId: discoverPostId(post) || null,
            coverUri: media.coverUri,
            videoUri: media.videoUri,
            mediaKeys: media.mediaKeys,
            faceSafeCrop: aspect != null && aspect < 0.95,
        };
    }
    return { postId: null, coverUri: null, videoUri: null, mediaKeys: [], faceSafeCrop: false };
}

function pickFollowingDiscoverPreview(
    items: Post[],
    usedPostIds: Set<string>,
    usedMediaKeys: Set<string>,
    ownHandleRaw?: string | null,
    userId?: string,
): DiscoverTilePreview {
    const ownHandle = String(ownHandleRaw || '')
        .replace(/^@/, '')
        .toLowerCase();
    let best: { score: number; preview: DiscoverTilePreview } | null = null;
    for (const post of items) {
        if (!post || isOwnDiscoverPreviewPost(post, ownHandle, userId)) continue;
        const media = discoverPostPreviewMedia(post);
        if (!media.coverUri && !media.videoUri) continue;
        const postId = discoverPostId(post);
        if (previewCollides(postId, media.mediaKeys, usedPostIds, usedMediaKeys)) continue;
        const aspect = discoverPostAspectRatio(post);
        const score = discoverPreviewFrameScore(aspect);
        if (score == null) continue;
        const portrait = (aspect || 1) < 0.95;
        const preview: DiscoverTilePreview = {
            postId: postId || null,
            coverUri: media.coverUri,
            videoUri: media.videoUri,
            mediaKeys: media.mediaKeys,
            faceSafeCrop: portrait,
        };
        if (!best || score > best.score) best = { score, preview };
        if (score >= 2) break;
    }
    if (best) return best.preview;
    for (const post of items) {
        if (!post || isOwnDiscoverPreviewPost(post, ownHandle, userId)) continue;
        const avatarUri = discoverPostAvatarUri(post);
        const avatarKey = normalizeDiscoverMediaKey(avatarUri);
        if (!avatarUri || !avatarKey || usedMediaKeys.has(avatarKey)) continue;
        return {
            postId: discoverPostId(post) || null,
            coverUri: avatarUri,
            videoUri: null,
            mediaKeys: [avatarKey],
            faceSafeCrop: false,
        };
    }
    return { postId: null, coverUri: null, videoUri: null, mediaKeys: [], faceSafeCrop: false };
}

function DiscoverWaActionPill({
    label,
    icon,
    onPress,
    selected = false,
}: {
    label: string;
    icon: string;
    onPress: () => void;
    selected?: boolean;
}) {
    return (
        <TouchableOpacity
            onPress={onPress}
            activeOpacity={0.85}
            style={styles.waPill}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
        >
            <View style={[styles.waPillCircle, selected ? styles.waPillCircleSelected : null]}>
                <Icon name={icon} size={ox(22)} color="#FFFFFF" />
            </View>
            <Text style={styles.waPillLabel} numberOfLines={1}>
                {label}
            </Text>
        </TouchableOpacity>
    );
}

/** Pitch black through the hero; deep violet glow only in the bottom third. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

const AVATAR = 96;
const AVATAR_RING_COLOR = 'rgba(255, 255, 255, 0.22)';
const TREE_GAP = ox(8);
/** Airbnb-style sheet: distance (px) that maps a full expand / collapse drag. */
const WHERE_EXPAND_DRAG_PX = 200;
const WHERE_COLLAPSE_DRAG_PX = 160;
const WHERE_EXPAND_THRESHOLD = 0.32;
const WHERE_COLLAPSE_THRESHOLD = 0.68;

export default function DiscoverScreen({ navigation }: any) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const isDiscoverFocused = useIsFocused();
    const [query, setQuery] = useState('');
    const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
    const [loading, setLoading] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [scopePicker, setScopePicker] = useState<LocationSuggestion | null>(null);
    const [hideSuggestions, setHideSuggestions] = useState(false);
    const [greetingIndex, setGreetingIndex] = useState(() => Math.floor(Math.random() * DISCOVER_GREETINGS.length));
    const [activePlaces, setActivePlaces] = useState<DiscoverActivePlaces>({
        cities: [],
        streets: [],
        neighborhoods: [],
        localSpots: [],
        sampleCounts: {},
    });
    /** National-feed posts used to pick the Ireland tile preview. */
    const [nationalPreviewFeed, setNationalPreviewFeed] = useState<Post[]>([]);
    /** Following-feed posts used to pick the Following tile preview. */
    const [followingPreviewFeed, setFollowingPreviewFeed] = useState<Post[]>([]);
    /** null until the following list is checked. */
    const [followsAnyone, setFollowsAnyone] = useState<boolean | null>(null);
    const [searchModalOpen, setSearchModalOpen] = useState(false);
    const [whereExpanded, setWhereExpanded] = useState(false);
    const whereExpandProgress = useSharedValue(0);
    const whereExpandedSv = useSharedValue(0);
    const whereScrollY = useSharedValue(0);
    const greetingIndexRef = useRef(greetingIndex);
    const hasFocusedDiscover = useRef(false);
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const [liveDropCount, setLiveDropCount] = useState(0);
    const [selectedTreeKey, setSelectedTreeKey] = useState<string | null>(null);
    const inputRef = useRef<TextInput>(null);
    const { height: layoutHeight, width: layoutWidth } = useWindowDimensions();
    const sheetLayoutHeightSv = useSharedValue(layoutHeight);
    const placeSearchScope = useMemo<SearchLocationsOptions>(
        () => ({
            country: user?.national,
            region: user?.regional,
            viewport: {
                key: [
                    String(user?.local || '').trim().toLowerCase(),
                    String(user?.regional || '').trim().toLowerCase(),
                    String(user?.national || '').trim().toLowerCase(),
                    `${Math.round(layoutWidth)}x${Math.round(layoutHeight)}`,
                ].join('|'),
            },
        }),
        [layoutHeight, layoutWidth, user?.local, user?.national, user?.regional],
    );

    const popularResults = useMemo(
        () => POPULAR.filter((name) => name.toLowerCase().includes(query.toLowerCase())),
        [query],
    );

    const hasSearchQuery = query.trim().length > 0;
    const showSuggestionsPanel =
        searchModalOpen && query.trim().length >= 2 && !scopePicker && !hideSuggestions;
    const keyboardLayout = keyboardOpen;

    const displayName = discoverDisplayName(user?.handle, user?.name);
    const greetingLine = discoverGreeting(greetingIndex, displayName);
    const destinations = useMemo(
        () =>
            buildDiscoverDestinations(activePlaces, 20, {
                local: user?.local,
                regional: user?.regional,
                national: user?.national,
            }),
        [activePlaces, user?.local, user?.regional, user?.national],
    );
    const regionalRailKey = discoverRegionalPillLabel(user?.regional, '').toLowerCase();
    const railDestinations = useMemo(() => {
        if (!regionalRailKey) return destinations;
        return destinations.filter((destination) => destination.city.toLowerCase() !== regionalRailKey);
    }, [destinations, regionalRailKey]);

    useFocusEffect(
        React.useCallback(() => {
            let cancelled = false;
            const returning = hasFocusedDiscover.current;
            hasFocusedDiscover.current = true;
            if (returning) {
                const nextGreeting = (greetingIndexRef.current + 1) % DISCOVER_GREETINGS.length;
                greetingIndexRef.current = nextGreeting;
                setGreetingIndex(nextGreeting);
            }
            void loadDiscoverActivePlaces().then((places) => {
                if (!cancelled) setActivePlaces(places);
            });
            return () => {
                cancelled = true;
            };
        }, []),
    );

    /** Pull national newsfeed posts for the Ireland rail card preview. */
    useEffect(() => {
        if (!isDiscoverFocused) return;
        const filter = String(user?.national || '').trim();
        if (!filter) {
            setNationalPreviewFeed([]);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const response = (await fetchPostsPage(
                    0,
                    24,
                    filter,
                    user?.id ? String(user.id) : undefined,
                )) as { items?: Post[] };
                const items = Array.isArray(response?.items) ? response.items : [];
                if (!cancelled) setNationalPreviewFeed(items);
            } catch {
                if (!cancelled) setNationalPreviewFeed([]);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isDiscoverFocused, user?.id, user?.national]);

    /** Following-feed posts for the first rail card; empty prompt if you follow nobody. */
    useEffect(() => {
        if (!isDiscoverFocused) return;
        const handle = String(user?.handle || '').trim();
        const userId = user?.id ? String(user.id) : undefined;
        if (!handle) {
            setFollowsAnyone(false);
            setFollowingPreviewFeed([]);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const followingRes = (await fetchFollowing(handle, 0, 1)) as { items?: unknown[] };
                const followingItems = Array.isArray(followingRes?.items) ? followingRes.items : [];
                const hasFollows = followingItems.length > 0;
                if (cancelled) return;
                setFollowsAnyone(hasFollows);
                if (!hasFollows) {
                    setFollowingPreviewFeed([]);
                    return;
                }
                const response = (await fetchPostsPage(0, 24, 'Following', userId)) as { items?: Post[] };
                const items = Array.isArray(response?.items) ? response.items : [];
                if (!cancelled) setFollowingPreviewFeed(items);
            } catch {
                if (!cancelled) setFollowingPreviewFeed([]);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isDiscoverFocused, user?.handle, user?.id]);

    const nationalPreviewFeedKey = `${nationalPreviewFeed.length}:${nationalPreviewFeed
        .map((post) => discoverPostId(post))
        .join(',')}`;
    const followingPreviewFeedKey = `${followingPreviewFeed.length}:${followingPreviewFeed
        .map((post) => discoverPostId(post))
        .join(',')}`;
    const tilePreviewMap = useMemo(() => {
        const usedPostIds = new Set<string>();
        const usedMediaKeys = new Set<string>();
        // Priority order: Ireland first, then Following.
        const ireland = pickNationalDiscoverPreview(nationalPreviewFeed);
        if (ireland.postId) usedPostIds.add(ireland.postId);
        ireland.mediaKeys.forEach((key) => usedMediaKeys.add(key));
        const following = followsAnyone
            ? pickFollowingDiscoverPreview(
                  followingPreviewFeed,
                  usedPostIds,
                  usedMediaKeys,
                  user?.handle,
                  user?.id ? String(user.id) : undefined,
              )
            : { postId: null, coverUri: null, videoUri: null, mediaKeys: [], faceSafeCrop: false };
        return { ireland, following };
        // Feed arrays are tracked through ID/length keys so preview picks stay stable across re-renders.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nationalPreviewFeedKey, followingPreviewFeedKey, followsAnyone, user?.handle, user?.id]);

    useEffect(() => {
        const showSub = Keyboard.addListener(
            Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
            (event) => {
                setKeyboardOpen(true);
                setKeyboardHeight(Math.max(0, event.endCoordinates?.height ?? 0));
            },
        );
        const hideSub = Keyboard.addListener(
            Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
            () => {
                setKeyboardOpen(false);
                setKeyboardHeight(0);
            },
        );
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    useEffect(() => {
        if (!scopePicker) return;
        inputRef.current?.blur();
        Keyboard.dismiss();
    }, [scopePicker]);

    useEffect(() => {
        if (!keyboardOpen) {
            sheetLayoutHeightSv.value = layoutHeight;
        }
    }, [keyboardOpen, layoutHeight, sheetLayoutHeightSv]);

    useEffect(() => {
        const q = query.trim();
        if (q.length < PLACE_SEARCH_MIN_CHARS) {
            setSuggestions([]);
            setLoading(false);
            return;
        }
        const cached = peekSearchLocationsCache(q, 20, 'all', placeSearchScope);
        if (cached && cached.length > 0) {
            setSuggestions(cached);
            setLoading(false);
            return;
        }
        // Keep the previous list visible while debouncing — avoid local→API two-step flash.
        setLoading(true);
        const ctrl = new AbortController();
        const id = setTimeout(async () => {
            try {
                const res = await searchLocations(q, 20, 'all', ctrl.signal, placeSearchScope);
                if (ctrl.signal.aborted) return;
                if (res.length > 0) setSuggestions(res);
                else setSuggestions(searchLocalGazetteer(q, 20, 'all'));
            } catch (e) {
                if (!ctrl.signal.aborted && (e as Error)?.name !== 'AbortError') {
                    setSuggestions(searchLocalGazetteer(q, 20, 'all'));
                }
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
        }, DISCOVER_PLACE_SEARCH_DEBOUNCE_MS);
        return () => {
            clearTimeout(id);
            ctrl.abort();
        };
    }, [placeSearchScope, query]);

    useEffect(() => {
        if (!user?.handle) return;
        const rooms = [user.local, user.regional, user.national]
            .map((loc) => (typeof loc === 'string' ? loc.trim() : ''))
            .filter((loc, i, all) => loc.length > 0 && all.indexOf(loc) === i)
            .map((location) => ({ location }));
        if (rooms.length === 0) return;
        const socket = connectSocket(user.handle);
        rooms.forEach((room) => joinLocationFeed(room));
        const seen = new Set<string>();
        const onNewFeedPost = (data: { post?: { id?: string } }) => {
            const id = data?.post?.id;
            if (!id || seen.has(String(id))) return;
            seen.add(String(id));
            setLiveDropCount((n) => n + 1);
        };
        socket?.on('newFeedPost', onNewFeedPost);
        const busSub = DeviceEventEmitter.addListener('newFeedPost', onNewFeedPost);
        return () => {
            socket?.off('newFeedPost', onNewFeedPost);
            busSub.remove();
            rooms.forEach((room) => leaveLocationFeed(room));
        };
    }, [user?.handle, user?.local, user?.regional, user?.national]);

    const dismissSuggestionList = () => {
        setHideSuggestions(true);
        setActiveIndex(-1);
        inputRef.current?.blur();
        Keyboard.dismiss();
    };

    const openDiscoverPlaceSheet = (
        name: string,
        extras?: {
            placeId?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            filterType?: 'location' | 'venue' | 'landmark';
            parentFilter?: string | null;
            region?: string | null;
            subtitle?: string | null;
            feedFilter?: string | null;
        },
    ) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        setSearchModalOpen(false);
        openPlaceSheet({
            name: trimmed,
            placeId: extras?.placeId,
            latitude: extras?.latitude,
            longitude: extras?.longitude,
            filterType: extras?.filterType || 'location',
            parentFilter: extras?.parentFilter,
            region: extras?.region,
            subtitle: extras?.subtitle,
            feedFilter: extras?.feedFilter,
        });
    };

    const onSuggestionSelected = (suggestion: LocationSuggestion) => {
        dismissSuggestionList();
        const resolved = resolvePlaceFeedSelection(suggestion);
        openDiscoverPlaceSheet(resolved.label || suggestion.name, {
            placeId: suggestion.place_id,
            latitude: suggestion.latitude,
            longitude: suggestion.longitude,
            filterType: resolved.filterType,
            parentFilter: resolved.parentFilter,
            region: suggestion.regional || suggestion.national || null,
            subtitle: suggestion.display_name || suggestion.name,
            feedFilter: resolved.filterType === 'location' ? resolved.filter : resolved.filterType === 'venue' ? `venue:${resolved.filter}` : `landmark:${resolved.filter}`,
        });
    };

    const selectPopularCity = (name: string) => {
        dismissSuggestionList();
        openDiscoverPlaceSheet(name, { region: name, subtitle: name });
    };

    const clearSearch = () => {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        inputRef.current?.blur();
        Keyboard.dismiss();
    };

    const openSearchModal = () => {
        setWhereExpanded(false);
        whereExpandProgress.value = 0;
        setSearchModalOpen(true);
        setHideSuggestions(false);
    };

    const closeSearchModal = () => {
        clearSearch();
        setWhereExpanded(false);
        whereExpandedSv.value = 0;
        whereExpandProgress.value = 0;
        whereScrollY.value = 0;
        setSearchModalOpen(false);
    };

    /** Expand destinations list — never auto-open the soft keyboard. */
    const expandWhere = React.useCallback(() => {
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(true);
        whereExpandedSv.value = 1;
        whereExpandProgress.value = withTiming(1, {
            duration: 320,
            easing: ReEasing.out(ReEasing.cubic),
        });
    }, [whereExpandProgress, whereExpandedSv]);

    const collapseWhere = React.useCallback(() => {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(false);
        whereExpandedSv.value = 0;
        whereScrollY.value = 0;
        whereExpandProgress.value = withTiming(0, {
            duration: 280,
            easing: ReEasing.out(ReEasing.cubic),
        });
    }, [whereExpandProgress, whereExpandedSv, whereScrollY]);

    const snapExpandFromDrag = React.useCallback(() => {
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(true);
        whereExpandedSv.value = 1;
    }, [whereExpandedSv]);

    const snapCollapseFromDrag = React.useCallback(() => {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(false);
        whereExpandedSv.value = 0;
        whereScrollY.value = 0;
    }, [whereExpandedSv, whereScrollY]);

    const whereScrollHandler = useAnimatedScrollHandler({
        onScroll: (event) => {
            whereScrollY.value = event.contentOffset.y;
            // Compact list: dragging up through content also expands (Airbnb-style).
            if (whereExpandedSv.value === 0 && event.contentOffset.y > 12) {
                whereExpandProgress.value = withTiming(1, {
                    duration: 280,
                    easing: ReEasing.out(ReEasing.cubic),
                });
                whereExpandedSv.value = 1;
                runOnJS(snapExpandFromDrag)();
            }
        },
    });

    // Sheet drag lives only on the handle/header chrome — never on the place list —
    // so list pans go straight to ScrollView. Activate only on mostly-vertical moves.
    const whereSheetGesture = React.useMemo(
        () =>
            Gesture.Pan()
                .manualActivation(true)
                .onTouchesMove((event, stateManager) => {
                    const touch = event.changedTouches[0];
                    if (!touch) return;
                    // RNGH: touch.x / touch.y are deltas from the gesture start.
                    const dx = touch.x;
                    const dy = touch.y;
                    if (Math.abs(dy) <= 8 || Math.abs(dy) <= Math.abs(dx)) {
                        return;
                    }
                    if (whereExpandedSv.value === 1 && whereScrollY.value > 0) {
                        stateManager.fail();
                        return;
                    }
                    stateManager.activate();
                })
                .onUpdate((event) => {
                    if (whereExpandedSv.value === 0) {
                        if (event.translationY >= 0) {
                            whereExpandProgress.value = 0;
                            return;
                        }
                        whereExpandProgress.value = clamp(
                            -event.translationY / WHERE_EXPAND_DRAG_PX,
                            0,
                            1,
                        );
                        return;
                    }
                    if (whereScrollY.value > 0) {
                        whereExpandProgress.value = 1;
                        return;
                    }
                    if (event.translationY <= 0) {
                        whereExpandProgress.value = 1;
                        return;
                    }
                    whereExpandProgress.value = clamp(
                        1 - event.translationY / WHERE_COLLAPSE_DRAG_PX,
                        0,
                        1,
                    );
                })
                .onEnd((event) => {
                    if (whereExpandedSv.value === 0) {
                        const shouldExpand =
                            whereExpandProgress.value >= WHERE_EXPAND_THRESHOLD ||
                            event.velocityY < -650;
                        if (shouldExpand) {
                            whereExpandProgress.value = withTiming(1, {
                                duration: 280,
                                easing: ReEasing.out(ReEasing.cubic),
                            });
                            whereExpandedSv.value = 1;
                            runOnJS(snapExpandFromDrag)();
                        } else {
                            whereExpandProgress.value = withTiming(0, {
                                duration: 220,
                                easing: ReEasing.out(ReEasing.cubic),
                            });
                        }
                        return;
                    }
                    if (whereScrollY.value > 0) {
                        whereExpandProgress.value = withTiming(1, { duration: 180 });
                        return;
                    }
                    const shouldCollapse =
                        whereExpandProgress.value <= WHERE_COLLAPSE_THRESHOLD ||
                        event.velocityY > 700;
                    if (shouldCollapse) {
                        whereExpandProgress.value = withTiming(0, {
                            duration: 280,
                            easing: ReEasing.out(ReEasing.cubic),
                        });
                        whereExpandedSv.value = 0;
                        runOnJS(snapCollapseFromDrag)();
                    } else {
                        whereExpandProgress.value = withTiming(1, {
                            duration: 220,
                            easing: ReEasing.out(ReEasing.cubic),
                        });
                    }
                }),
        [
            snapCollapseFromDrag,
            snapExpandFromDrag,
            whereExpandProgress,
            whereExpandedSv,
            whereScrollY,
        ],
    );

    const whereCardExpandStyle = useAnimatedStyle(() => ({
        flexGrow: interpolate(whereExpandProgress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
        flexShrink: 1,
    }));

    // Pin top + bottom (no height/maxHeight) so the #14161A surface always meets the
    // overlay's bottom edge — height-based layout was leaving a Discover strip underneath.
    const searchSheetAnimStyle = useAnimatedStyle(() => {
        const top = interpolate(
            whereExpandProgress.value,
            [0, 1],
            [Math.max(sheetLayoutHeightSv.value * 0.22, 160), 0],
            Extrapolation.CLAMP,
        );
        return {
            top,
            bottom: 0,
            left: 0,
            right: 0,
            marginBottom: 0,
            paddingBottom: 0,
            transform: [{ translateY: 0 }],
        };
    }, [layoutHeight]);


    const chooseFromQuery = () => {
        const trimmed = query.trim();
        if (!trimmed) return;
        if (suggestions.length > 0) {
            const chosen = activeIndex >= 0 ? suggestions[activeIndex] : suggestions[0];
            if (chosen) onSuggestionSelected(chosen);
            return;
        }
        selectPopularCity(trimmed);
    };

    const nearbyPlace = (user?.local || '').trim();
    const regionalPlace = (user?.regional || '').trim();
    const nationalPlace = (user?.national || '').trim();
    const scopePills = [
        { key: 'nearby', label: 'Nearby', place: nearbyPlace, scope: 'local' as const, icon: 'locate-outline' },
        {
            key: 'regional',
            label: discoverRegionalPillLabel(regionalPlace),
            place: regionalPlace,
            scope: 'regional' as const,
            icon: 'business-outline',
        },
        { key: 'national', label: nationalPlace || 'National', place: nationalPlace, scope: 'national' as const, icon: 'globe-outline' },
    ];
    const openScopedFeed = (scope: 'local' | 'regional' | 'national', place: string) => {
        const name = place.trim();
        if (!name) return;
        setLiveDropCount(0);
        void (async () => {
            await clearPendingLocationFeed();
            navigateMainTab(navigation, 'Home', {
                screen: 'Feed',
                params: {
                    nativeHomeScope: scope,
                    location: null,
                    locationLabel: null,
                    locationScope: null,
                    filterType: null,
                    placeId: null,
                    resetHomeFeedAt: null,
                },
            });
        })();
    };

    const quickPlaceRows = useMemo(
        () =>
            scopePills
                .filter((pill) => Boolean(pill.place))
                .map((pill) => {
                    const locationName = (pill.place || pill.label || '').trim();
                    return {
                        key: pill.key,
                        title: pill.label,
                        subtitle: discoverPlaceSubtitle({ kind: pill.key }),
                        tone: discoverPlaceRowTone(pill.key),
                        // Nearby stays icon-only; all other presets hit GET /search/places/photo?q=
                        photoUri:
                            pill.key === 'nearby' ? null : discoverPlacePhotoUri(locationName),
                        onPress: () => {
                            openDiscoverPlaceSheet(pill.place || pill.label, {
                                subtitle: pill.label,
                                region: pill.place,
                            });
                            clearSearch();
                        },
                    };
                }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [nearbyPlace, regionalPlace, nationalPlace],
    );

    const expandedDestinationRows = useMemo(() => {
        const seen = new Set(quickPlaceRows.map((row) => row.title.toLowerCase()));
        const extras: Array<{
            key: string;
            title: string;
            subtitle: string;
            tone: ReturnType<typeof discoverPlaceRowTone>;
            photoUri: string | null;
            onPress: () => void;
        }> = [];
        const pushCity = (name: string) => {
            const trimmed = name.trim();
            if (!trimmed) return;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            extras.push({
                key: `dest-${trimmed}`,
                title: trimmed,
                subtitle: discoverPlaceSubtitle({ kind: 'city' }),
                tone: discoverPlaceRowTone('city'),
                photoUri: discoverPlacePhotoUri(trimmed),
                onPress: () => {
                    selectPopularCity(trimmed);
                    setSearchModalOpen(false);
                    clearSearch();
                },
            });
        };
        for (const destination of destinations) pushCity(destination.city);
        for (const city of POPULAR) pushCity(city);
        return [...quickPlaceRows, ...extras];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [quickPlaceRows, destinations]);

    // Resting sheet: scope pills + popular preset cities, all non-Nearby with photo?q=
    const restingPlaceRows = useMemo(
        () => expandedDestinationRows.slice(0, 8),
        [expandedDestinationRows],
    );
    const treeItems = [
        ...scopePills.map((pill) => ({
            key: pill.key,
            label: pill.label,
            readout: discoverStampReadout(
                pill.key as 'nearby' | 'regional' | 'national',
                pill.place,
                pill.label,
            ),
            accessibilityLabel: `Open ${pill.label} feed`,
            onPress: () => {
                setSelectedTreeKey(pill.key);
                openScopedFeed(pill.scope, pill.place);
            },
        })),
        {
            key: 'following',
            label: 'Following',
            readout: discoverStampReadout('following'),
            accessibilityLabel: 'Open Following feed',
            onPress: () => {
                setSelectedTreeKey('following');
                openFollowingFeed();
            },
        },
    ];
    const treeSections = [treeItems.slice(0, 2), treeItems.slice(2, 4)];

    const openFollowingFeed = () => {
        void (async () => {
            await clearPendingLocationFeed();
            navigateMainTab(navigation, 'Home', {
                screen: 'Feed',
                params: {
                    nativeHomeScope: 'following',
                    location: null,
                    locationLabel: null,
                    locationScope: null,
                    filterType: null,
                    placeId: null,
                    resetHomeFeedAt: null,
                },
            });
        })();
    };

    const showApiRows = suggestions.length > 0;
    const showPopularFallback = !loading && suggestions.length === 0 && popularResults.length > 0;
    const showEmpty = !loading && suggestions.length === 0 && popularResults.length === 0;

    const avatarName = (user?.handle || user?.name || 'User').split('@')[0];

    const ui = (
        <View
            style={[
                styles.ui,
                keyboardLayout ? styles.uiKeyboard : null,
                { paddingBottom: Math.max(insets.bottom, 12) + 10 },
            ]}
            collapsable={false}
        >
            {!keyboardLayout ? (
                <View style={styles.hero}>
                    <Text style={styles.greetingText}>{greetingLine}</Text>
                    {/* App-tile mark only — white pins + compass star, no icon canvas. */}
                    <Image
                        source={require('../assets/gazetteer-app-mark.png')}
                        style={styles.heroAppMark}
                        resizeMode="contain"
                        accessibilityLabel="Gazetteer"
                    />
                </View>
            ) : (
                <View style={styles.heroSpacer} />
            )}

            <View style={styles.searchDock}>
                {liveDropCount > 0 ? (
                    <TouchableOpacity
                        style={styles.liveDropBadge}
                        onPress={() => {
                            setLiveDropCount(0);
                            openScopedFeed('local', nearbyPlace);
                        }}
                        activeOpacity={0.88}
                        accessibilityLabel={`${liveDropCount} new drops nearby`}
                    >
                        <Icon name="sparkles-outline" size={ox(14)} color="#04110f" />
                        <Text style={styles.liveDropBadgeText}>
                            {liveDropCount === 1
                                ? '1 new drop nearby'
                                : `${liveDropCount} new drops nearby`}
                        </Text>
                    </TouchableOpacity>
                ) : null}

                {/* WhatsApp Meta AI–style bottom chrome: Discover + location rail + tool pills. */}
                <View style={styles.waBottomChrome}>
                    <Text style={styles.waDiscoverTitle}>Discover</Text>
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.waLocationRailContent}
                        style={styles.waLocationRail}
                        decelerationRate="fast"
                    >
                        <DiscoverLocationRailCard
                            destination={{ city: 'Following', country: '', sampleCount: 0 }}
                            coverUri={followsAnyone === false ? '' : tilePreviewMap.following.coverUri || ''}
                            index={0}
                            previewVideoUri={followsAnyone ? tilePreviewMap.following.videoUri : null}
                            screenFocused={isDiscoverFocused}
                            faceSafeCrop={Boolean(followsAnyone && tilePreviewMap.following.faceSafeCrop)}
                            icon="people"
                            hint={
                                followsAnyone === false
                                    ? 'Follow people to see their posts here'
                                    : null
                            }
                            accessibilityLabel="Open Following feed"
                            strongLabelScrim
                            onPress={openFollowingFeed}
                        />
                        {railDestinations.map((destination, index) => {
                            const coverUri = resolveDiscoverDestinationCover(
                                destination.city,
                                activePlaces.covers,
                                destination.country,
                            );
                            const proxy = discoverPlacePhotoUri(destination.city);
                            const isNationalCard =
                                Boolean(nationalPlace) &&
                                destination.city.toLowerCase() === nationalPlace.toLowerCase();
                            return (
                                <DiscoverLocationRailCard
                                    key={destination.city}
                                    destination={destination}
                                    coverUri={
                                        isNationalCard
                                            ? tilePreviewMap.ireland.coverUri || proxy || coverUri
                                            : proxy || coverUri
                                    }
                                    index={index + 1}
                                    previewVideoUri={isNationalCard ? tilePreviewMap.ireland.videoUri : null}
                                    screenFocused={isDiscoverFocused}
                                    faceSafeCrop={Boolean(isNationalCard && tilePreviewMap.ireland.faceSafeCrop)}
                                    strongLabelScrim={isNationalCard}
                                    onPress={() => {
                                        if (isNationalCard) {
                                            openDiscoverPlaceSheet(nationalPlace, {
                                                subtitle: nationalPlace,
                                                region: nationalPlace,
                                            });
                                            return;
                                        }
                                        openDiscoverPlaceSheet(destination.city, {
                                            subtitle: destination.city,
                                        });
                                    }}
                                />
                            );
                        })}
                    </ScrollView>
                    <View style={styles.waPillRow}>
                        <DiscoverWaActionPill
                            label="Home"
                            icon="home-outline"
                            onPress={() => {
                                if (nationalPlace) {
                                    openScopedFeed('national', nationalPlace);
                                    return;
                                }
                                openFollowingFeed();
                            }}
                        />
                        <DiscoverWaActionPill
                            label="Discover"
                            icon="compass-outline"
                            onPress={openSearchModal}
                        />
                        <DiscoverWaActionPill
                            label="Inbox"
                            icon="paper-plane-outline"
                            onPress={() =>
                                navigateMainTab(navigation, 'Inbox', {
                                    screen: 'InboxMain',
                                    params: { initialTab: 'notifications' },
                                })
                            }
                        />
                        <DiscoverWaActionPill
                            label="Search"
                            icon="search-outline"
                            onPress={() => navigateMainTab(navigation, 'Search')}
                        />
                    </View>
                </View>
            </View>
        </View>
    );

    return (
        <>
            {/* Page canvas only — black hero, soft violet glow behind the prompts. */}
            <LinearGradient
                colors={[...DISCOVER_CANVAS_COLORS]}
                locations={[...DISCOVER_CANVAS_LOCATIONS]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.root}
            >
                <View
                    style={[
                        styles.header,
                        { paddingTop: Math.max(insets.top, 8) + ox(28), paddingHorizontal: ox(12) },
                    ]}
                >
                    <View style={styles.identityRow}>
                        <View style={styles.feedTrees}>
                            {treeSections.map((section) => (
                                <View key={section[0]?.key ?? 'tree'} style={styles.feedTree}>
                                    {section.map((item, index) => {
                                        const last = index === section.length - 1;
                                        const isSelected = selectedTreeKey === item.key;
                                        return (
                                            <View
                                                key={item.key}
                                                style={[
                                                    styles.feedTreeRow,
                                                    last ? null : styles.feedTreeRowGap,
                                                ]}
                                            >
                                                <TouchableOpacity
                                                    onPress={item.onPress}
                                                    style={[
                                                        styles.feedTreePill,
                                                        isSelected ? styles.feedTreePillActive : null,
                                                    ]}
                                                    accessibilityRole="button"
                                                    accessibilityLabel={item.accessibilityLabel}
                                                    accessibilityState={{ selected: isSelected }}
                                                    activeOpacity={0.8}
                                                >
                                                    <Text
                                                        style={styles.feedTreePillText}
                                                        numberOfLines={1}
                                                    >
                                                        {item.label.toUpperCase()}
                                                    </Text>
                                                    <Text
                                                        style={styles.feedTreePillSubtext}
                                                        numberOfLines={1}
                                                        adjustsFontSizeToFit
                                                        minimumFontScale={0.78}
                                                    >
                                                        {item.readout}
                                                    </Text>
                                                </TouchableOpacity>
                                            </View>
                                        );
                                    })}
                                </View>
                            ))}
                        </View>
                        <View style={styles.headerAvatar}>
                            <TouchableOpacity
                                onPress={() => navigatePassport(navigation, 'Home')}
                                accessibilityLabel="Open Passport"
                                activeOpacity={0.85}
                            >
                                <Avatar
                                    src={user?.avatarUrl}
                                    name={avatarName}
                                    handle={user?.handle}
                                    size={AVATAR}
                                    borderWidth={1.5}
                                    ringColor={AVATAR_RING_COLOR}
                                />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => navigation.navigate('InstantCreate')}
                                style={styles.headerAvatarCreate}
                                activeOpacity={0.88}
                                accessibilityRole="button"
                                accessibilityLabel="Create"
                                hitSlop={8}
                            >
                                <CreatePencilCircleIcon size={ox(18)} color="#111111" />
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
                <KeyboardAvoidingView
                    style={styles.flex}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    {ui}
                </KeyboardAvoidingView>
            </LinearGradient>

            <Modal
                visible={searchModalOpen}
                animationType="fade"
                transparent
                statusBarTranslucent
                navigationBarTranslucent={Platform.OS === 'android'}
                presentationStyle="overFullScreen"
                onRequestClose={closeSearchModal}
            >
                {/*
                  Full-screen Modal (flex:1 — never screenHeight). Sheet pinned with
                  animated top + bottom:0 so the Discover canvas meets the bottom edge.
                */}
                <GestureHandlerRootView
                    style={[
                        styles.searchModalRoot,
                        whereExpanded ? styles.searchModalRootExpanded : null,
                    ]}
                >
                    <TouchableOpacity
                        style={styles.searchModalBackdrop}
                        activeOpacity={1}
                        onPress={closeSearchModal}
                        accessibilityLabel="Close search"
                    />
                    <Reanimated.View
                        style={[
                            styles.searchModalSheet,
                            searchSheetAnimStyle,
                            whereExpanded
                                ? {
                                      paddingTop: Math.max(insets.top, ox(10)),
                                      // Keyboard padding on the list, not lifting the sheet.
                                      paddingBottom:
                                          Platform.OS === 'ios' && keyboardHeight > 0
                                              ? keyboardHeight
                                              : 0,
                                  }
                                : null,
                        ]}
                    >
                        <LinearGradient
                            colors={[...DISCOVER_CANVAS_COLORS]}
                            locations={[...DISCOVER_CANVAS_LOCATIONS]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            pointerEvents="none"
                            style={StyleSheet.absoluteFill}
                        />
                        {/* Drag chrome only — list ScrollView stays outside so pans aren't stolen. */}
                        <GestureDetector gesture={whereSheetGesture}>
                            <View style={styles.sheetDragChrome}>
                                <View style={styles.dragHandleRow} pointerEvents="none">
                                    <View style={styles.dragHandle} />
                                </View>

                                <View style={styles.searchModalHeaderSlot}>
                                {!whereExpanded ? (
                                    <View style={styles.searchModalHeader}>
                                        <View style={styles.searchModalTitleBlock}>
                                            <Text style={styles.searchModalTitle}>Discover places</Text>
                                            <Text style={styles.searchModalSubtitle}>
                                                Browse live feeds or search a place
                                            </Text>
                                        </View>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: ox(8) }}>
                                            <TouchableOpacity
                                                onPress={() => {
                                                    closeSearchModal();
                                                    openExploreMap({
                                                        centerName: nearbyPlace || regionalPlace || nationalPlace,
                                                    });
                                                }}
                                                accessibilityLabel="Map"
                                            >
                                                <Icon name="map-outline" size={ox(22)} color="#FFFFFF" />
                                            </TouchableOpacity>
                                            <TouchableOpacity onPress={closeSearchModal} accessibilityLabel="Close">
                                                <Icon name="close" size={ox(22)} color="#FFFFFF" />
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                ) : null}

                                {whereExpanded ? (
                                    <View style={[styles.expandedSearchHeader, styles.expandedSearchHeaderSticky]}>
                                        <TouchableOpacity
                                            onPress={collapseWhere}
                                            style={styles.expandedBackBtn}
                                            accessibilityLabel="Back"
                                        >
                                            <Icon name="arrow-back" size={ox(22)} color="#FFFFFF" />
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => {
                                                closeSearchModal();
                                                openExploreMap({
                                                    centerName: nearbyPlace || regionalPlace || nationalPlace,
                                                });
                                            }}
                                            style={styles.expandedBackBtn}
                                            accessibilityLabel="Map"
                                        >
                                            <Icon name="map-outline" size={ox(22)} color="#FFFFFF" />
                                        </TouchableOpacity>
                                        <View style={[styles.searchModalField, styles.expandedSearchField]}>
                                            <TextInput
                                                ref={inputRef}
                                                value={query}
                                                onChangeText={(text) => {
                                                    setQuery(text);
                                                    setActiveIndex(-1);
                                                    setHideSuggestions(false);
                                                }}
                                                placeholder="Search city, street, or venue…"
                                                placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                                style={styles.searchModalInput}
                                                selectionColor={UCL_TEXT_ACTIVE}
                                                onSubmitEditing={() => {
                                                    chooseFromQuery();
                                                    setSearchModalOpen(false);
                                                    clearSearch();
                                                }}
                                                returnKeyType="search"
                                                autoCorrect={false}
                                                autoCapitalize="none"
                                                underlineColorAndroid="transparent"
                                                showSoftInputOnFocus
                                            />
                                            {hasSearchQuery ? (
                                                <TouchableOpacity onPress={clearSearch} style={styles.clearBtn}>
                                                    <Icon name="close" size={ox(16)} color={UCL_TEXT_PLACEHOLDER} />
                                                </TouchableOpacity>
                                            ) : null}
                                            {loading ? <ActivityIndicator size="small" color={UCL_TEXT_ACTIVE} /> : null}
                                            <View style={styles.searchEndBtn} pointerEvents="none">
                                                <Icon name="search-outline" size={ox(18)} color="rgba(255,255,255,0.8)" />
                                            </View>
                                        </View>
                                    </View>
                                ) : (
                                    <View style={styles.searchCard}>
                                        <Text style={styles.searchCardLabel}>Where / Which place?</Text>
                                        <Pressable
                                            onPress={expandWhere}
                                            style={styles.searchModalField}
                                            accessibilityRole="button"
                                            accessibilityLabel="Expand place search"
                                        >
                                            <View pointerEvents="none" style={styles.compactSearchFieldInner}>
                                                <Text
                                                    style={[
                                                        styles.searchModalInput,
                                                        !query ? styles.compactSearchPlaceholder : null,
                                                    ]}
                                                    numberOfLines={1}
                                                >
                                                    {query || 'Search city, street, or venue…'}
                                                </Text>
                                                <View style={styles.searchEndBtn}>
                                                    <Icon name="search-outline" size={ox(18)} color="rgba(255,255,255,0.8)" />
                                                </View>
                                            </View>
                                        </Pressable>
                                    </View>
                                )}
                                </View>
                            </View>
                        </GestureDetector>

                        <Reanimated.View style={[styles.searchCard, whereExpanded ? styles.searchCardExpanded : null, whereCardExpandStyle]}>
                            <Reanimated.ScrollView
                                keyboardShouldPersistTaps="handled"
                                keyboardDismissMode="on-drag"
                                decelerationRate="normal"
                                style={whereExpanded ? styles.expandedPlaceScroll : styles.restingPlaceScroll}
                                contentContainerStyle={[
                                    styles.searchModalResultsContent,
                                    {
                                        paddingBottom: Math.max(insets.bottom, 24),
                                    },
                                    whereExpanded && keyboardHeight > 0 && Platform.OS === 'android'
                                        ? {
                                              paddingBottom: Math.max(insets.bottom, 24),
                                          }
                                        : null,
                                ]}
                                onScroll={whereScrollHandler}
                                scrollEventThrottle={16}
                                showsVerticalScrollIndicator={whereExpanded}
                                bounces
                                overScrollMode="always"
                            >
                                {!whereExpanded
                                    ? restingPlaceRows.map((row, index) => (
                                          <TouchableOpacity
                                              key={row.key}
                                              onPress={row.onPress}
                                              style={[
                                                  styles.placeRow,
                                                  index === 0 ? styles.placeRowFirst : null,
                                              ]}
                                              accessibilityLabel={`${row.title}. ${row.subtitle}`}
                                          >
                                              <DiscoverPlaceThumb
                                                  photoUri={row.photoUri}
                                                  icon={row.tone.icon}
                                                  tint={row.tone.tint}
                                              />
                                              <View style={styles.resultCopy}>
                                                  <Text style={styles.placeTitle} numberOfLines={1}>
                                                      {row.title}
                                                  </Text>
                                                  <Text style={styles.placeSubtitle} numberOfLines={1}>
                                                      {row.subtitle}
                                                  </Text>
                                              </View>
                                              <Icon
                                                  name="chevron-forward"
                                                  size={ox(16)}
                                                  color="rgba(255,255,255,0.35)"
                                              />
                                          </TouchableOpacity>
                                      ))
                                    : null}

                                {whereExpanded && !hasSearchQuery
                                    ? expandedDestinationRows.map((row, index) => (
                                          <TouchableOpacity
                                              key={row.key}
                                              onPress={row.onPress}
                                              style={[
                                                  styles.placeRow,
                                                  index === 0 ? styles.placeRowFirst : null,
                                              ]}
                                              accessibilityLabel={`${row.title}. ${row.subtitle}`}
                                          >
                                              <DiscoverPlaceThumb
                                                  photoUri={row.photoUri}
                                                  icon={row.tone.icon}
                                                  tint={row.tone.tint}
                                              />
                                              <View style={styles.resultCopy}>
                                                  <Text style={styles.placeTitle} numberOfLines={1}>
                                                      {row.title}
                                                  </Text>
                                                  <Text style={styles.placeSubtitle} numberOfLines={1}>
                                                      {row.subtitle}
                                                  </Text>
                                              </View>
                                              <Icon
                                                  name="chevron-forward"
                                                  size={ox(16)}
                                                  color="rgba(255,255,255,0.35)"
                                              />
                                          </TouchableOpacity>
                                      ))
                                    : null}

                                {whereExpanded && loading && suggestions.length === 0 && popularResults.length === 0 ? (
                                    <Text style={styles.suggestionEmpty}>Searching…</Text>
                                ) : null}
                                {whereExpanded && showSuggestionsPanel && showEmpty ? (
                                    <Text style={styles.suggestionEmpty}>
                                        No places found. Try another spelling.
                                    </Text>
                                ) : null}
                                {whereExpanded && showSuggestionsPanel && showApiRows
                                    ? suggestions.slice(0, 8).map((s, idx) => {
                                          const primary = s.display_name || s.name.split(',')[0];
                                          const kind = discoverSuggestionRowKind(s.type);
                                          const tone = discoverPlaceRowTone(kind);
                                          const photoUri = placePhotoProxyUrl({
                                              placeId: s.place_id,
                                              q: primary,
                                              photoUrl: s.photo_url,
                                          });
                                          return (
                                              <TouchableOpacity
                                                  key={`api-${s.type}-${s.place_id || s.name}-${idx}`}
                                                  onPress={() => {
                                                      onSuggestionSelected(s);
                                                      setSearchModalOpen(false);
                                                      clearSearch();
                                                  }}
                                                  style={styles.placeRow}
                                              >
                                                  <DiscoverPlaceThumb
                                                      photoUri={photoUri}
                                                      icon={tone.icon}
                                                      tint={tone.tint}
                                                  />
                                                  <View style={styles.resultCopy}>
                                                      <Text style={styles.placeTitle} numberOfLines={1}>
                                                          {primary}
                                                      </Text>
                                                      <Text style={styles.placeSubtitle} numberOfLines={1}>
                                                          {discoverPlaceSubtitle({
                                                              kind,
                                                              secondary: s.name,
                                                          })}
                                                      </Text>
                                                  </View>
                                                  <Icon
                                                      name="chevron-forward"
                                                      size={ox(16)}
                                                      color="rgba(255,255,255,0.35)"
                                                  />
                                              </TouchableOpacity>
                                          );
                                      })
                                    : null}
                                {whereExpanded && showSuggestionsPanel && showPopularFallback
                                    ? popularResults.slice(0, 6).map((name) => {
                                          const tone = discoverPlaceRowTone('city');
                                          return (
                                              <TouchableOpacity
                                                  key={name}
                                                  onPress={() => {
                                                      selectPopularCity(name);
                                                      setSearchModalOpen(false);
                                                      clearSearch();
                                                  }}
                                                  style={styles.placeRow}
                                              >
                                                  <DiscoverPlaceThumb
                                                      photoUri={discoverPlacePhotoUri(name)}
                                                      icon={tone.icon}
                                                      tint={tone.tint}
                                                  />
                                                  <View style={styles.resultCopy}>
                                                      <Text style={styles.placeTitle} numberOfLines={1}>
                                                          {name}
                                                      </Text>
                                                      <Text style={styles.placeSubtitle} numberOfLines={1}>
                                                          {discoverPlaceSubtitle({ kind: 'city' })}
                                                      </Text>
                                                  </View>
                                                  <Icon
                                                      name="chevron-forward"
                                                      size={ox(16)}
                                                      color="rgba(255,255,255,0.35)"
                                                  />
                                              </TouchableOpacity>
                                          );
                                      })
                                    : null}
                            </Reanimated.ScrollView>
                        </Reanimated.View>
                    </Reanimated.View>
                </GestureHandlerRootView>
            </Modal>

            <PlaceFeedScopePickerModal
                visible={!!scopePicker}
                suggestion={scopePicker}
                onClose={() => {
                    setHideSuggestions(false);
                    setScopePicker(null);
                }}
                onSelectScope={(scope) => {
                    if (!scopePicker) return;
                    const resolved = resolvePlaceFeedSelection(scopePicker, scope);
                    setScopePicker(null);
                    openDiscoverPlaceSheet(resolved.label || resolved.filter, {
                        placeId: resolved.placeId,
                        filterType: resolved.filterType,
                        parentFilter: resolved.parentFilter,
                        feedFilter: resolved.filter,
                    });
                }}
            />
        </>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    ui: {
        flex: 1,
        paddingHorizontal: ox(20),
        justifyContent: 'space-between',
    },
    uiKeyboard: {
        justifyContent: 'flex-start',
    },
    header: {
        flexShrink: 0,
        paddingHorizontal: ox(20),
        // Extra bottom room so the create badge on the avatar ring isn't clipped.
        paddingBottom: ox(16),
        overflow: 'visible',
    },
    identityRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: ox(8),
        alignSelf: 'stretch',
        overflow: 'visible',
    },
    feedTrees: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: ox(8),
    },
    feedTree: {
        flex: 1,
        minWidth: 0,
        alignItems: 'stretch',
    },
    feedTreeRow: {
        flexDirection: 'row',
        alignItems: 'stretch',
        minWidth: 0,
        width: '100%',
    },
    feedTreeRowGap: {
        marginBottom: TREE_GAP,
    },
    feedTreePill: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.32)',
    },
    feedTreePillActive: {
        borderColor: '#FFFFFF',
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
    },
    feedTreePillText: {
        color: '#FFFFFF',
        fontSize: ox(11),
        lineHeight: ox(14),
        fontWeight: '600',
        letterSpacing: 0.8,
        includeFontPadding: false,
    },
    feedTreePillSubtext: {
        color: 'rgba(255, 255, 255, 0.58)',
        fontSize: 8.5,
        lineHeight: 11,
        letterSpacing: 0.4,
        marginTop: 2,
        fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
        fontVariant: ['tabular-nums'],
        includeFontPadding: false,
    },
    headerAvatar: {
        width: AVATAR,
        height: AVATAR,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        // Allow the create badge to sit on the bottom ring without clipping.
        overflow: 'visible',
    },
    headerAvatarCreate: {
        position: 'absolute',
        right: -ox(2),
        bottom: -ox(10),
        width: ox(30),
        height: ox(30),
        borderRadius: ox(15),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
        borderWidth: 2,
        borderColor: '#0B0E14',
        zIndex: 2,
        elevation: 4,
    },
    hero: {
        flex: 1,
        // Sit greeting + mark nearer true page center (below the midpoint of the
        // flex gap above the bottom Discover chrome).
        justifyContent: 'center',
        alignItems: 'stretch',
        paddingTop: ox(72),
        paddingBottom: ox(12),
    },
    heroSpacer: {
        height: ox(8),
    },
    greetingText: {
        color: '#E8EAED',
        fontSize: ox(28),
        lineHeight: ox(35),
        fontWeight: '400',
        letterSpacing: -0.4,
        textAlign: 'center',
        alignSelf: 'stretch',
        includeFontPadding: false,
    },
    heroAppMark: {
        width: ox(88),
        height: ox(88),
        marginTop: ox(18),
        alignSelf: 'center',
    },
    searchDock: {
        width: '100%',
        maxWidth: 480,
        alignSelf: 'center',
        paddingBottom: ox(8),
    },
    resultsPanel: {
        borderRadius: ox(16),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(8, 18, 16, 0.88)',
        overflow: 'hidden',
        marginBottom: ox(10),
    },
    resultsPanelOpen: { maxHeight: 256 },
    resultsPanelKeyboard: { maxHeight: 180 },
    suggestionEmpty: {
        paddingHorizontal: ox(16),
        paddingVertical: ox(12),
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(14),
    },
    liveDropBadge: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        marginBottom: ox(12),
        paddingHorizontal: ox(14),
        paddingVertical: ox(8),
        borderRadius: ox(999),
        backgroundColor: '#3D9B8F',
    },
    liveDropBadgeText: {
        color: '#04110f',
        fontSize: ox(13),
        fontWeight: '700',
    },
    waBottomChrome: {
        width: '100%',
        marginTop: ox(4),
    },
    waDiscoverTitle: {
        color: '#FFFFFF',
        fontSize: ox(20),
        lineHeight: ox(24),
        fontWeight: '700',
        letterSpacing: 0.2,
        marginBottom: ox(12),
        includeFontPadding: false,
    },
    waLocationRail: {
        marginHorizontal: ox(-20),
    },
    waLocationRailContent: {
        paddingHorizontal: ox(20),
        paddingBottom: ox(4),
        gap: ox(10),
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    waLocationCard: {
        width: WA_LOCATION_CARD,
        height: WA_LOCATION_CARD,
        borderRadius: WA_LOCATION_RADIUS,
        overflow: 'hidden',
        backgroundColor: '#1A1A1C',
        justifyContent: 'flex-end',
    },
    waLocationKenBurns: {
        position: 'absolute',
        top: -KEN_BURNS_BLEED,
        left: -KEN_BURNS_BLEED,
        width: WA_LOCATION_CARD + KEN_BURNS_BLEED * 2,
        height: WA_LOCATION_CARD + KEN_BURNS_BLEED * 2,
    },
    waLocationStillHidden: {
        opacity: 0,
    },
    waLocationImage: {
        width: '100%',
        height: '100%',
    },
    waLocationFaceSafeFrame: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: WA_LOCATION_CARD,
        height: WA_LOCATION_CARD,
        overflow: 'hidden',
    },
    waLocationFaceSafeImage: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: WA_LOCATION_CARD,
        height: Math.round(WA_LOCATION_CARD * 1.6),
    },
    waLocationVideo: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
    },
    waLocationScrim: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 2,
    },
    waLocationTapCatcher: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 6,
        backgroundColor: 'transparent',
    },
    waLocationLabel: {
        position: 'absolute',
        left: ox(8),
        right: ox(8),
        bottom: ox(8),
        zIndex: 3,
        color: '#FFFFFF',
        fontSize: ox(12),
        lineHeight: ox(15),
        fontWeight: '600',
        includeFontPadding: false,
    },
    waLocationBadge: {
        position: 'absolute',
        top: ox(8),
        left: ox(8),
        zIndex: 3,
        width: ox(24),
        height: ox(24),
        borderRadius: ox(12),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.42)',
    },
    waLocationHintWrap: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 3,
        paddingHorizontal: ox(8),
        paddingVertical: ox(10),
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(6),
    },
    waLocationHint: {
        color: '#FFFFFF',
        fontSize: ox(11),
        lineHeight: ox(14),
        fontWeight: '600',
        textAlign: 'center',
        includeFontPadding: false,
    },
    waPillRow: {
        marginTop: ox(18),
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        paddingHorizontal: ox(8),
    },
    waPill: {
        flex: 1,
        minWidth: 0,
        maxWidth: ox(80),
        alignItems: 'center',
    },
    waPillCircle: {
        width: ox(52),
        height: ox(52),
        borderRadius: ox(26),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: WA_PILL_CIRCLE,
    },
    waPillCircleSelected: {
        backgroundColor: '#3A3A3C',
    },
    waPillLabel: {
        marginTop: ox(8),
        color: '#FFFFFF',
        fontSize: ox(12),
        lineHeight: ox(14),
        fontWeight: '500',
        textAlign: 'center',
        includeFontPadding: false,
    },
    clearBtn: {
        width: ox(28),
        height: ox(28),
        borderRadius: ox(14),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: ox(4),
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    searchModalRoot: {
        flex: 1,
        margin: 0,
        padding: 0,
        justifyContent: 'flex-end',
    },
    searchModalRootExpanded: {
        justifyContent: 'flex-start',
    },
    searchModalBackdrop: {
        ...StyleSheet.absoluteFillObject,
        margin: 0,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    searchModalSheet: {
        position: 'absolute',
        left: 0,
        right: 0,
        // top comes from searchSheetAnimStyle; bottom stays flush
        bottom: 0,
        marginBottom: 0,
        marginTop: 0,
        flexDirection: 'column',
        borderTopLeftRadius: ox(24),
        borderTopRightRadius: ox(24),
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
        borderWidth: StyleSheet.hairlineWidth,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.10)',
        backgroundColor: '#000000',
        paddingHorizontal: ox(16),
        paddingTop: ox(10),
        paddingBottom: 0,
        overflow: 'hidden',
    },
    sheetDragChrome: {
        flexShrink: 0,
    },
    expandedSearchHeaderSticky: {
        flexShrink: 0,
        zIndex: 2,
        backgroundColor: 'transparent',
    },
    dragHandleRow: {
        alignItems: 'center',
        paddingBottom: ox(10),
        paddingTop: ox(2),
    },
    dragHandle: {
        width: ox(40),
        height: ox(4),
        borderRadius: ox(999),
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    compactSearchFieldInner: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        minWidth: 0,
    },
    compactSearchPlaceholder: {
        color: UCL_TEXT_PLACEHOLDER,
        fontWeight: '500',
    },
    searchModalHeaderSlot: {
        minHeight: ox(64),
        justifyContent: 'center',
    },
    searchModalHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: ox(12),
        marginBottom: ox(12),
    },
    searchModalTitleBlock: {
        flex: 1,
        minWidth: 0,
        paddingRight: ox(8),
    },
    searchModalTitle: {
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '700',
    },
    searchModalSubtitle: {
        marginTop: ox(3),
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '600',
        lineHeight: ox(16),
    },
    searchCard: {
        borderRadius: 0,
        borderWidth: 0,
        backgroundColor: 'transparent',
        paddingHorizontal: ox(2),
        paddingTop: ox(4),
        paddingBottom: ox(2),
        marginBottom: ox(4),
    },
    searchCardExpanded: {
        flex: 1,
        minHeight: 0,
        marginBottom: 0,
        paddingTop: ox(2),
    },
    searchCardLabel: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '800',
        marginBottom: ox(10),
        paddingHorizontal: ox(4),
    },
    expandedSearchHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        marginBottom: ox(8),
    },
    expandedBackBtn: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.14)',
        backgroundColor: SHEET_SURFACE_RAISED,
    },
    expandedSearchField: {
        flex: 1,
        marginBottom: 0,
    },
    restingPlaceScroll: {
        // Enough room for scope pills + a few popular preset cities (photos scroll).
        maxHeight: ox(320),
    },
    expandedPlaceScroll: {
        flex: 1,
        minHeight: 0,
    },
    searchModalField: {
        width: '100%',
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: ox(28),
        backgroundColor: SHEET_SURFACE_RAISED,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.12)',
        paddingLeft: ox(16),
        paddingRight: ox(12),
        minHeight: ox(52),
        marginBottom: ox(4),
    },
    placeList: {
        paddingTop: ox(4),
        paddingBottom: ox(2),
    },
    placeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(14),
        paddingHorizontal: ox(2),
        paddingVertical: ox(10),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.08)',
    },
    placeRowFirst: {
        borderTopWidth: 0,
    },
    placeThumb: {
        width: ox(52),
        height: ox(52),
        borderRadius: ox(12),
        overflow: 'hidden',
        backgroundColor: SHEET_SURFACE_RAISED,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    placeThumbImage: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
        opacity: 0,
    },
    placeThumbImageReady: {
        opacity: 1,
    },
    placeThumbFallback: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
    },
    placeBadge: {
        width: ox(52),
        height: ox(52),
        borderRadius: ox(12),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: SHEET_SURFACE_RAISED,
    },
    resultCopy: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    placeTitle: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '700',
        includeFontPadding: false,
    },
    placeSubtitle: {
        marginTop: ox(2),
        color: 'rgba(255,255,255,0.55)',
        fontSize: ox(13),
        fontWeight: '500',
        includeFontPadding: false,
    },
    searchModalInput: {
        flex: 1,
        minWidth: 0,
        color: '#FFFFFF',
        fontSize: ox(16),
        lineHeight: ox(20),
        fontWeight: '700',
        paddingVertical: 0,
        includeFontPadding: false,
        ...(Platform.OS === 'android' ? { textAlignVertical: 'center' as const } : null),
    },
    searchModalResults: {
        maxHeight: ox(560),
    },
    searchModalResultsContent: {
        // Resting/expanded safe-area padding is applied inline via insets.bottom.
        paddingBottom: 24,
    },
});
