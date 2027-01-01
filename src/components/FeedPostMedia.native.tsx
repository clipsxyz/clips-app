import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Animated,
    Image,
    NativeScrollEvent,
    NativeSyntheticEvent,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
    type GestureResponderEvent,
    type StyleProp,
    type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import type { Post, PostMediaItem, StickerOverlay } from '../types';
import FeedStickerOverlays from './FeedStickerOverlays.native';
import Icon from 'react-native-vector-icons/Ionicons';
import CachedImage from './CachedImage.native';
import Avatar from './Avatar.native';
import Video, { type VideoRef } from 'react-native-video';
import {
    getActiveFeedVideoPostId,
    getFeedAudioFocusPostId,
    getWarmFeedVideoPostId,
    subscribeActiveFeedVideo,
    subscribeFeedAudioFocusPostId,
    subscribeWarmFeedVideo,
} from '../utils/feedActiveVideoNative';
import {
    getFeedOverlayBlocksPlayback,
    subscribeFeedOverlayBlocksPlayback,
} from '../utils/feedOverlayStoreNative';
import { getFeedScrollPauseTarget, subscribeFeedScrollPauseTarget } from '../utils/feedScrollBusyNative';
import { consumeFeedVideoHandoff, setFeedVideoHandoff } from '../utils/feedScenesHandoffNative';
import { setGlobalVideoMutedNative } from '../utils/globalVideoMuteNative';
import { androidListSafeVideoProps, hasValidVideoFrame } from '../utils/androidSafeVideoNative';
import { withFeedVideoCache } from '../utils/feedVideoSourceNative';
import {
    getTextOnlyBackgroundColor,
    getTextOnlyFontSize,
    getTextOnlyTextColor,
    isTextOnlyPost,
    isVideoPost,
} from '../utils/effectiveTextPostStyleNative';
import { resolveCarouselItemStillUri, resolvePostPlaybackUri } from '../utils/postMedia';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import {
    feedAspectRatio,
    feedCardAspectRatio,
    intrinsicRatio,
    resolveIntrinsicSize,
} from '../utils/mediaAspectRatio';
import {
    coverCropLayout,
    feedCoverFocusY,
    shouldTopBiasCover,
    type CoverCropLayout,
} from '../utils/newsfeedSquareFraming';
import { mediaItemsEqual } from '../utils/feedPostCompareNative';
import { normalizeHex } from '../utils/feedAmbientPalette';
import {
    MOCK_FEED_VIDEO_REMOTE_FALLBACK,
    isMockDemoVideoPath,
    isPlayableLocalMediaUri,
    mockFeedVideoSource,
    resolveMockFeedVideoUrl,
} from '../constants/mockFeedVideos';
import { FEED_CARD_MEDIA_SCRIM, FEED_CARD_MEDIA_TAP_LAYER } from './FeedPageLayout.native';
import { feedCardMediaTapSuppressed } from '../utils/feedCardMediaTapGuardNative';
import LinearGradient from 'react-native-linear-gradient';
import FeedVideoCaptionOverlay from './FeedVideoCaptionOverlay.native';
import FeedDoubleTapLikeBurst, {
    FEED_LIKE_LOCATION_BURST_MS,
} from './FeedDoubleTapLikeBurst.native';
import { getAvatarForHandle } from '../api/users';

function clipPassportPlace(post: Post): string {
    const clean = (value?: string | null) =>
        String(value || '')
            .replace(/^(venue:|landmark:)/i, '')
            .trim();
    return (
        clean(post.locationRegional) ||
        clean(post.locationNational) ||
        clean(post.userRegional) ||
        clean(post.userNational) ||
        clean(post.locationLocal) ||
        clean(post.locationLabel) ||
        'Gazetteer'
    );
}

function clipAuthorAvatar(post: Post): string | undefined {
    const reclip = Boolean(post.isReclipped && post.originalUserHandle);
    const handle = reclip ? post.originalUserHandle : post.userHandle;
    const photo = reclip ? post.originalUserAvatarUrl : post.avatarUrl;
    return (photo && photo.trim()) || getAvatarForHandle(handle);
}

function firstMediaUri(...vals: unknown[]): string | undefined {
    for (const v of vals) {
        if (typeof v === 'string' && v.trim() && !/^data:text\//i.test(v.trim())) {
            return v.trim();
        }
    }
    return undefined;
}

/** Same URI → same source object so like re-renders don't reload the MP4. */
const FEED_VIDEO_SOURCE_CACHE = new Map<string, object>();

function buildFeedVideoSource(uri: string, rawUrl?: string): object {
    const sourceUri = uri || rawUrl || '';
    const cacheKey = `${rawUrl || ''}|${sourceUri}`;
    const cached = FEED_VIDEO_SOURCE_CACHE.get(cacheKey);
    if (cached) return cached;

    let source: object;
    if (isPlayableLocalMediaUri(rawUrl) || isPlayableLocalMediaUri(uri)) {
        source = { uri: rawUrl && isPlayableLocalMediaUri(rawUrl) ? rawUrl : uri };
    } else if (rawUrl && isMockDemoVideoPath(rawUrl)) {
        source = mockFeedVideoSource(rawUrl) as object;
    } else if (isMockDemoVideoPath(uri)) {
        source = mockFeedVideoSource(uri) as object;
    } else {
        const lower = sourceUri.toLowerCase();
        if (lower.includes('.m3u8')) {
            source = withFeedVideoCache({ uri: sourceUri, type: 'm3u8' as const });
        } else if (lower.includes('.webm')) {
            source = withFeedVideoCache({ uri: sourceUri, type: 'webm' as const });
        } else {
            source = withFeedVideoCache({ uri: sourceUri });
        }
    }
    FEED_VIDEO_SOURCE_CACHE.set(cacheKey, source);
    return source;
}

export function resolveFeedVideoPosterUri(
    item: PostMediaItem | undefined,
    post: Post,
): string | undefined {
    const extra = item as { posterUrl?: string; thumbnailUrl?: string; thumbnail_url?: string } | undefined;
    const postExtra = post as { thumbnailUrl?: string; thumbnail_url?: string };
    return firstMediaUri(
        extra?.posterUrl,
        extra?.thumbnailUrl,
        extra?.thumbnail_url,
        post.videoPosterUrl,
        postExtra.thumbnailUrl,
        postExtra.thumbnail_url,
    );
}

/**
 * Horizontal displacement (points) a finger must actually travel before a carousel drag
 * counts as a swipe. Raw touch-down / pressure must not pause the playing clip.
 */
const CAROUSEL_DRAG_SLOP = 8;

/**
 * Warm stand-in painted behind a poster-less slide so a missing thumbnail cover reads as a
 * soft media surface instead of a hard black rectangle while the video warms up.
 */
const POSTER_FALLBACK_COLOR = '#241F1B';

/**
 * Neutral surface tint used when a post carries no usable `dominantColor` (or the bytes are
 * still in flight). Deliberately a lifted charcoal, not the `#241F1B` void: an un-warmed
 * card should read as "media is coming", not as a dead black hole.
 */
const MEDIA_PLACEHOLDER_NEUTRAL = '#2E3138';
/** Poster → video handoff for cold mounts (black-flash guard still applies). */
const POSTER_REVEAL_MS = 40;
/** Pre-warmed surface already got onReadyForDisplay while paused — near-instant lift. */
const POSTER_REVEAL_WARM_MS = 16;

type FeedNativeVideoProps = {
    /** Full remount key: identity + slide + epoch. A change here MUST rebuild the player. */
    videoKey: string;
    postId: string;
    source: object;
    /** Base playback gate from the card (viewability / carousel hold / overlay hold). The
     *  feed drag gate is folded in inside the component so only this leaf re-renders for it. */
    paused: boolean;
    muted: boolean;
    soundOn: boolean;
    repeat: boolean;
    mode: 'feed' | 'detail';
    /** Landscape frames use `contain` (letterboxed, never side-cropped); portrait uses `cover`. */
    resizeMode?: 'cover' | 'contain';
    isViewable: boolean;
    /** Pixel box for the TextureView. Percent/absoluteFill parents collapse to 0×0 on Android. */
    frameWidth?: number;
    frameHeight?: number;
    cropTop?: number;
    cropLeft?: number;
    /** Post viewer / My Feed: no opacity wrapper, no transparent shutter. */
    opaqueSurface?: boolean;
    videoRef: React.Ref<VideoRef>;
    /** ms between onProgress ticks. Feed uses a faster interval until first poster reveal. */
    progressUpdateInterval?: number;
    onLoadStart: React.ComponentProps<typeof Video>['onLoadStart'];
    onReadyForDisplay: React.ComponentProps<typeof Video>['onReadyForDisplay'];
    onLoad: React.ComponentProps<typeof Video>['onLoad'];
    onProgress: React.ComponentProps<typeof Video>['onProgress'];
    onError: React.ComponentProps<typeof Video>['onError'];
    onEnd?: React.ComponentProps<typeof Video>['onEnd'];
};

/**
 * The native ExoPlayer/TextureView, fenced behind a memo boundary that ONLY breaks when a
 * prop the PLAYER actually depends on changes (identity/url/epoch/playback state).
 *
 * Every like, burst, sticker, caption, or engagement update re-renders FeedPostMedia and
 * hands this component a brand-new `post` object plus fresh handler closures. A default
 * memo would flap on those identities and reconcile the native <Video>, which on Android
 * tears the TextureView down mid-playback. This comparator deliberately ignores:
 *   - the `post` object identity (only `postId` matters),
 *   - like/likeCount and any engagement state (never reaches here at all),
 *   - overlay/animation identities (opacity, posters, bursts),
 *   - handler closure identity (all handlers read stable refs / callbacks).
 * Handlers can therefore stay stale for the lifetime of a compared render — safe because
 * they only close over refs, setters, and the `slideRawUrl` this instance was built for.
 */
const FeedNativeVideo = React.memo(function FeedNativeVideo({
    videoKey,
    postId,
    source,
    paused,
    muted,
    soundOn,
    repeat,
    mode,
    resizeMode = 'cover',
    frameWidth,
    frameHeight,
    cropTop = 0,
    cropLeft = 0,
    opaqueSurface = false,
    videoRef,
    progressUpdateInterval = 100,
    onLoadStart,
    onReadyForDisplay,
    onLoad,
    onProgress,
    onError,
    onEnd,
}: FeedNativeVideoProps) {
    /**
     * Feed drag gate. It lives HERE rather than in `FeedPostMedia` because it only feeds
     * `paused`; subscribing in the parent made every mounted card re-render (carousel
     * memos, scrims, overlays, tap layer) on the exact frame the finger starts moving — a
     * dropped frame that read as a micro-pause at drag start.
     *
     * The gate is scoped, not global: the store publishes the post id of the one card the
     * feed is currently playing, so this subscriber is the ONLY one that sees a change.
     * Every other mounted leaf is handed a foreign id and keeps `false`, which is a
     * same-value setState React bails out of — no render, no native prop write.
     *
     * Kept out of `isViewable` on purpose — that flag also drives `slideMountVideo`, so
     * folding scroll state into it would tear the TextureView down every gesture.
     */
    const [scrollPaused, setScrollPaused] = useState<boolean>(
        () => mode === 'feed' && getFeedScrollPauseTarget() === postId,
    );
    useEffect(() => {
        if (mode !== 'feed') return undefined;
        return subscribeFeedScrollPauseTarget((targetPostId) => {
            setScrollPaused(targetPostId !== null && targetPostId === postId);
        });
    }, [mode, postId]);

    // Synchronously silence ExoPlayer the instant feed ownership drops (e.g. scrolling
    // onto a text-only post), without waiting for React reconciliation or unmount cleanup.
    useEffect(() => {
        if (mode !== 'feed' || opaqueSurface) return undefined;
        return subscribeActiveFeedVideo((nextActiveId) => {
            if (nextActiveId && String(nextActiveId) === postId) return;
            const nativePlayer =
                videoRef && typeof videoRef === 'object' && 'current' in videoRef
                    ? (videoRef.current as
                          | (VideoRef & {
                                setVolume?: (volume: number) => void;
                                pause?: () => void;
                            })
                          | null)
                    : null;
            if (!nativePlayer) return;
            try {
                nativePlayer.setVolume?.(0);
                nativePlayer.pause?.();
            } catch {
                /* player already released */
            }
        });
    }, [mode, opaqueSurface, postId, videoRef]);

    // Prop updates to `muted` / `volume` / `paused` are ignored by ExoPlayer on this phone
    // once a clip has started with sound. Push mute + pause through the player ref so a
    // blurred Home tab (Discover / Boost) cannot keep talking under the next screen —
    // Home uses freezeOnBlur:false so TextureViews stay mounted while covered.
    useEffect(() => {
        const applyPlayback = () => {
            const nativePlayer =
                videoRef && typeof videoRef === 'object' && 'current' in videoRef
                    ? (videoRef.current as
                          | (VideoRef & {
                                setVolume?: (volume: number) => void;
                                pause?: () => void;
                                resume?: () => void;
                            })
                          | null)
                    : null;
            if (!nativePlayer) return false;
            const heldPaused = paused || (mode === 'feed' && scrollPaused);
            const silent = muted || !soundOn || heldPaused;
            try {
                nativePlayer.setVolume?.(silent ? 0 : 1);
                // ExoPlayer on this phone ignores later `paused` prop updates. Pause is
                // already pushed through the ref; resume has to be too, or a clip that
                // was paused when the card left the viewport stays frozen on the way back.
                if (heldPaused) nativePlayer.pause?.();
                else nativePlayer.resume?.();
            } catch {
                /* player already released */
            }
            return true;
        };
        if (applyPlayback()) return undefined;
        // First mount can run this effect before the native ref is attached. Retry once
        // the TextureView exists so the opening feed card does not stay frozen.
        const raf = requestAnimationFrame(() => {
            applyPlayback();
        });
        const retry = setTimeout(() => {
            applyPlayback();
        }, 180);
        return () => {
            cancelAnimationFrame(raf);
            clearTimeout(retry);
        };
    }, [mode, muted, paused, scrollPaused, soundOn, videoRef]);

    /**
     * The hold is applied in the same tick as the list event — no animation-frame deferral.
     *
     * The gate can only trip once the list has already travelled past the touch slop, so by
     * then the native pan has long since won its frame and there is nothing left to yield.
     * Deferring the hold bought nothing there, but it made the RELEASE late: the resume was
     * queued behind a frame that a saturated UI thread can block for ~200ms (measured), so
     * a short drag left the player held for a full second after the finger had lifted.
     * Both directions are synchronous now; the scoped subscription keeps the work to a
     * single leaf, which is what made that affordable.
     */
    const videoStyle = hasValidVideoFrame(frameWidth ?? 0, frameHeight ?? 0)
        ? {
              position: 'absolute' as const,
              top: cropTop,
              left: cropLeft,
              width: frameWidth,
              height: frameHeight,
              overflow: 'hidden' as const,
          }
        : styles.videoFill;
    return (
        <Video
            key={videoKey}
            ref={videoRef}
            source={source}
            style={videoStyle}
            resizeMode={resizeMode}
            controls={false}
            paused={paused || (mode === 'feed' && scrollPaused)}
            muted={muted}
            volume={muted || !soundOn ? 0 : 1}
            repeat={repeat}
            playInBackground={false}
            playWhenInactive={false}
            ignoreSilentSwitch="ignore"
            useTextureView
            hideShutterView={!opaqueSurface}
            shutterColor={opaqueSurface ? '#000000' : 'transparent'}
            progressUpdateInterval={progressUpdateInterval}
            {...androidListSafeVideoProps()}
            pointerEvents="none"
            onLoadStart={onLoadStart}
            onReadyForDisplay={onReadyForDisplay}
            onLoad={onLoad}
            onProgress={onProgress}
            onError={onError}
            onEnd={onEnd}
        />
    );
},
(prev, next) =>
    // The entire player identity + playback contract. Everything else is noise.
    prev.postId === next.postId &&
    prev.videoKey === next.videoKey &&
    prev.source === next.source &&
    prev.paused === next.paused &&
    prev.muted === next.muted &&
    prev.soundOn === next.soundOn &&
    prev.repeat === next.repeat &&
    prev.mode === next.mode &&
    prev.resizeMode === next.resizeMode &&
    prev.isViewable === next.isViewable &&
    prev.opaqueSurface === next.opaqueSurface &&
    prev.frameWidth === next.frameWidth &&
    prev.frameHeight === next.frameHeight &&
    prev.cropTop === next.cropTop &&
    prev.cropLeft === next.cropLeft &&
    prev.progressUpdateInterval === next.progressUpdateInterval,
);

export type FeedPostMediaHandle = {
    toggleVideoMute: () => void;
    /** Web feed: single tap re-shows mute icon for ~2s without toggling. */
    flashMuteControl: () => void;
    /** Parent tap layer can trigger in-media burst at local coords. */
    showLikeBurstAt: (x: number, y: number) => void;
};

type Props = {
    post: Post;
    /** When set, shows that carousel slide instead of the first item. */
    carouselIndex?: number;
    onCarouselIndexChange?: (index: number) => void;
    width: number;
    height: number;
    /**
     * Fired once the intrinsic pixel size of the current slide is known -- from the
     * backend payload when present, otherwise from `naturalSize`/`source` at load time.
     * The card wrapper uses it to size itself to the content instead of a fixed token
     * height, which is what removes the letterbox.
     *
     * Reports the RAW intrinsic width/height, not the clamped feed ratio: the wrapper
     * needs to know what the media actually is before deciding how to clamp it.
     * Not fired for text-only posts.
     */
    onIntrinsicSize?: (size: { width: number; height: number }) => void;
    /** @deprecated Feed uses onDoubleLike + onSingleTap (TextCard parity). */
    onPress?: (event?: GestureResponderEvent) => void;
    /** Feed: double-tap like (web Media / TextCard parity). Optional local tap coords. */
    onDoubleLike?: (x?: number, y?: number) => void;
    /** Feed: single-tap opens fullscreen (Scenes for video, still viewer for images). */
    onSingleTap?: () => void;
    /**
     * Overlay MP4 header sits on the media. Start the tap layer below that chrome
     * so Follow / Menu keep the touch instead of opening fullscreen.
     */
    feedTapTopInset?: number;
    stickers?: StickerOverlay[];
    onMediaLoad?: () => void;
    mode?: 'feed' | 'detail';
    /** Feed only: true when this card is the active autoplay target. */
    isActive?: boolean;
    /**
     * Android: unmount the native Video surface (e.g. while comments sheet is open).
     * Paused TextureViews still punch through Modals on some OEMs.
     */
    suspendNativeVideo?: boolean;
    /**
     * Feed only: keep the native Video surface mounted but paused while a full-screen
     * viewer route (Scenes / ImageFullscreen) covers the feed. Prevents the ExoPlayer
     * teardown+realloc that would otherwise cause the MP4 to restart from 0 on return.
     */
    holdNativeVideo?: boolean;
    /** Feed autoplay is muted by default (global mute pref). */
    muted?: boolean;
    /**
     * Skip the feed poster-cover (opacity 0 TextureView). Required in post viewers /
     * profile sheets where an opacity-0 surface plays audio but never composites.
     */
    immediateVideoSurface?: boolean;
    style?: StyleProp<ViewStyle>;
};

const FeedPostMedia = React.memo(
    React.forwardRef<FeedPostMediaHandle, Props>(function FeedPostMedia(
    {
        post,
        carouselIndex = 0,
        onCarouselIndexChange,
        width,
        height,
        onIntrinsicSize,
        onPress,
        onDoubleLike,
        onSingleTap,
        feedTapTopInset = 0,
        stickers,
        onMediaLoad,
        mode = 'feed',
        isActive = false,
        suspendNativeVideo = false,
        holdNativeVideo = false,
        muted = true,
        immediateVideoSurface = false,
        style,
    },
    ref,
) {
    const [loadingByUrl, setLoadingByUrl] = useState<Record<string, boolean>>({});
    const [paused, setPaused] = useState(mode === 'feed');
    const [playFailed, setPlayFailed] = useState(false);
    const pendingSeekRef = useRef<number | null>(null);
    const playbackTimeRef = useRef(0);
    /** Per-raw-URL remote fallback after local/demo path fails (mirrors web Media). */
    const [videoUrlFallbackByRaw, setVideoUrlFallbackByRaw] = useState<Record<string, string>>({});
    const [soundOn, setSoundOn] = useState(!muted);
    const [muteFlash, setMuteFlash] = useState(false);
    const loadedUrlsRef = useRef<Set<string>>(new Set());
    const mediaLoadReportedRef = useRef(false);
    const carouselScrollRef = useRef<ScrollView>(null);
    const feedVideoRef = useRef<VideoRef>(null);
    /** Completed plays of the active newsfeed clip. Two finishes, then hold the last frame. */
    const playCountRef = useRef(0);
    const feedDurationRef = useRef(0);
    const feedTwoPlayHoldRef = useRef(false);
    const [feedTwoPlayHold, setFeedTwoPlayHold] = useState(false);
    const onFeedPlaybackEndRef = useRef<() => void>(() => {});
    const handleFeedPlaybackEnd = useCallback(() => {
        onFeedPlaybackEndRef.current();
    }, []);
    const lastEmittedIndexRef = useRef(0);
    /** Swipe already moved the pager; the parent index catches up a frame later. */
    const swipeAheadRef = useRef(false);
    const expandScale = useRef(new Animated.Value(1)).current;
    const expandShift = useRef(new Animated.Value(0)).current;
    const expandOpacity = useRef(new Animated.Value(0)).current;
    const expandRunRef = useRef(0);
    const [expandUri, setExpandUri] = useState<string | null>(null);
    const clearBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [burstAt, setBurstAt] = useState<{ x: number; y: number } | null>(null);
    const [burstKey, setBurstKey] = useState(0);
    /** First decoded frame ready — crossfade video in / poster out. */
    const [videoSurfaceReady, setVideoSurfaceReady] = useState(false);
    const posterOpacity = useRef(new Animated.Value(1)).current;
    const videoOpacity = useRef(new Animated.Value(0)).current;
    /**
     * Black overlay that fades in ~350ms before clip end / loop, then out on reset.
     * Kept on the OUTER card (sibling of mediaBody) so Android TextureView cannot paint
     * above it the way it does for in-frame siblings.
     */
    const endFadeOpacity = useRef(new Animated.Value(0)).current;
    const endFadeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
    const endFadeStartedRef = useRef(false);
    const endFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const endFadeLoopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** Visible lead before loop / two-play hold — short clips still get at least ~200ms. */
    const END_FADE_MS = 550;
    const mediaRevealRef = useRef<Animated.CompositeAnimation | null>(null);
    /**
     * Every poster bitmap that has already painted, by URI. A per-URI SET (not a single
     * ref) so a slide that decoded its poster while it was still non-current is remembered
     * the moment it becomes current — a single "last painted" ref lost that and left the
     * cover opaque over items 2+ of a carousel.
     */
    const paintedPosterUrisRef = useRef<Set<string>>(new Set());
    /**
     * Whether the CURRENT slide's poster bitmap is already on screen. Drives the pending
     * overlay only — never layout. Seeded from `paintedPosterUrisRef` on every hold-key
     * change so a warm card (or a re-swiped carousel page) never flashes the spinner.
     */
    const [posterPaintedForSlide, setPosterPaintedForSlide] = useState(false);
    /**
     * Placeholder tint for an un-warmed card. `dominantColor` is sampled server-side from the
     * poster/first still (`api/posts.ts`) and validated here by `normalizeHex`. When the post
     * carries none, a lifted neutral surface stands in so the card never reads as a black void.
     */
    const placeholderColor = useMemo(
        () => normalizeHex(post.dominantColor) ?? MEDIA_PLACEHOLDER_NEUTRAL,
        [post.dominantColor],
    );
    /** onReadyForDisplay fired for the current hold. Reset when the hold key changes. */
    const firstFrameReadyRef = useRef(false);
    /**
     * Android only: playback position has actually advanced since this hold began.
     *
     * `onReadyForDisplay` maps to ExoPlayer `STATE_READY` (buffers loaded), which can fire a
     * few frames BEFORE the first frame is composited onto the TextureView. Fading the poster
     * on it therefore exposed the unpainted surface as a black flash. The progress handler is
     * only restarted in STATE_READY and cleared in STATE_BUFFERING, so a tick with a small
     * non-zero position proves the decoder is rendering. iOS `onReadyForDisplay` is
     * `AVPlayerLayer.isReadyForDisplay` (first frame present), so it needs no extra gate.
     */
    const progressReadyRef = useRef(false);
    /**
     * Faster onProgress ticks until the Android feed poster lifts, then relax to 100ms.
     * Keeps the black-flash guard (still need a progress tick) but shortens wait for it.
     */
    const [progressTickMs, setProgressTickMs] = useState(
        () => (mode === 'feed' && Platform.OS === 'android' ? 50 : 100),
    );
    /** Opaque poster (or the black mask, when there is no thumbnail) is in this frame. */
    const posterCoveringRef = useRef(true);
    /**
     * True when onReadyForDisplay fired before this card was allowed to reveal.
     * Used for a shorter poster lift once it becomes primary.
     */
    const surfacePrewarmedRef = useRef(false);
    /**
     * Whether THIS card is allowed to reveal its video over the poster — i.e. it owns the
     * decoder or the live audio focus. Inactive cards keep the poster fully opaque.
     */
    const posterRevealAllowedRef = useRef(false);
    /** Feed autoplay target from FlatList viewability (store). */
    const [storeActivePostId, setStoreActivePostId] = useState<string | null>(() =>
        getActiveFeedVideoPostId(),
    );
    /**
     * Live audio/playback focus (top-most video in the viewport). Updated on every
     * viewability pass, including mid-fling — unlike `storeActivePostId` which only moves
     * at settle. Drives pause/mute so the outgoing card is cut instantly.
     */
    const [storeAudioFocusPostId, setStoreAudioFocusPostId] = useState<string | null>(() =>
        getFeedAudioFocusPostId(),
    );
    const [storeWarmPostId, setStoreWarmPostId] = useState<string | null>(() =>
        getWarmFeedVideoPostId(),
    );
    /**
     * Intrinsic width/height measured at runtime, from RNV `naturalSize` (video) or
     * `source` (image). Null until the first load. This replaces the old
     * `isLandscapeMedia` boolean: that flag could only choose between 4:5 and 16:9, so
     * a 9:16 clip and a 4:3 clip were indistinguishable and both got the wrong box.
     */
    const [measuredSize, setMeasuredSize] = useState<{
        slideIndex: number;
        width: number;
        height: number;
    } | null>(null);
    /** Decoded media size used only for square cover-crop. Never resizes the card. */
    const [cropMediaSize, setCropMediaSize] = useState<{
        slideIndex: number;
        width: number;
        height: number;
    } | null>(null);

    const fadeOutPosterCover = useCallback(() => {
        if (!firstFrameReadyRef.current || !posterCoveringRef.current) return;
        // Only the audio-primary card may lift its poster.
        if (!posterRevealAllowedRef.current) return;
        // Android feed: wait for playback to actually advance before lifting the cover —
        // STATE_READY can precede the first composited frame (see progressReadyRef).
        // Detail / post-viewer must not wait: an opacity-0 TextureView never composites
        // on some OEMs, so onReadyForDisplay/progress never fire and audio plays over a blank frame.
        if (
            !immediateVideoSurface &&
            mode !== 'detail' &&
            Platform.OS === 'android' &&
            !progressReadyRef.current &&
            !(surfacePrewarmedRef.current && firstFrameReadyRef.current)
        ) {
            return;
        }
        // Android feed: never fade the TextureView itself (opacity 0→1 stays black on Oppo
        // and similar OEMs while ExoPlayer keeps playing audio). Keep the surface fully
        // opaque under the poster and fade the poster out instead — same idea as viewerSurface.
        const revealMs = surfacePrewarmedRef.current ? POSTER_REVEAL_WARM_MS : POSTER_REVEAL_MS;
        if (Platform.OS === 'android' && mode === 'feed' && !immediateVideoSurface) {
            mediaRevealRef.current?.stop();
            videoOpacity.setValue(1);
            setVideoSurfaceReady(true);
            mediaRevealRef.current = Animated.timing(posterOpacity, {
                toValue: 0,
                duration: revealMs,
                useNativeDriver: true,
            });
            mediaRevealRef.current.start(() => {
                mediaRevealRef.current = null;
                posterCoveringRef.current = false;
                surfacePrewarmedRef.current = false;
                // Relax progress ticks only after the cover is down — changing the interval
                // mid-reveal re-rendered FeedNativeVideo during the handoff.
                setProgressTickMs((ms) => (ms === 100 ? ms : 100));
            });
            return;
        }
        setVideoSurfaceReady((prev) => {
            if (prev) return prev;
            mediaRevealRef.current?.stop();
            // Only the video top layer animates in. The poster stays fully opaque as the
            // base layer, and the video surface is transparent until ExoPlayer paints its
            // first frame — so even a fade that starts before the first composited frame
            // reveals nothing but the poster underneath (no void flash).
            mediaRevealRef.current = Animated.timing(videoOpacity, {
                toValue: 1,
                duration: revealMs,
                useNativeDriver: true,
            });
            mediaRevealRef.current.start(() => {
                mediaRevealRef.current = null;
                surfacePrewarmedRef.current = false;
            });
            return true;
        });
    }, [immediateVideoSurface, mode, posterOpacity, videoOpacity]);

    useEffect(() => {
        if (mode !== 'feed') return;
        return subscribeActiveFeedVideo(setStoreActivePostId);
    }, [mode]);

    useEffect(() => {
        if (mode !== 'feed') return;
        return subscribeFeedAudioFocusPostId(setStoreAudioFocusPostId);
    }, [mode]);

    useEffect(() => {
        if (mode !== 'feed') return;
        return subscribeWarmFeedVideo(setStoreWarmPostId);
    }, [mode]);

    const [overlayBlocksPlayback, setOverlayBlocksPlayback] = useState(() =>
        mode === 'feed' ? getFeedOverlayBlocksPlayback() : false,
    );
    useEffect(() => {
        if (mode !== 'feed') return;
        return subscribeFeedOverlayBlocksPlayback(setOverlayBlocksPlayback);
    }, [mode]);
    // Comments sheet (and other overlay-store blocks) must unmount TextureViews without
    // FeedScreen setState / extraData — this cell subscribes directly.
    const videoSuspended = suspendNativeVideo || overlayBlocksPlayback;

    /**
     * Profile / peek / post-detail viewers pass `isActive` because they are not the
     * feed FlatList. Honor it so the TextureView mounts and the poster cover can lift
     * even when the feed store still points at a different card.
     */
    const propIsActive = Boolean(isActive) && !videoSuspended;
    /** Settled decoder owner — drives surface MOUNT/teardown, frozen during a fling. */
    const isViewable =
        mode === 'feed' &&
        !videoSuspended &&
        (String(storeActivePostId) === String(post.id) || propIsActive);
    /** Live playback owner — feed cards may play only while they hold the decoder. */
    const isAudioPrimary =
        !videoSuspended &&
        (mode === 'detail'
            ? propIsActive
            : mode === 'feed' &&
              isViewable &&
              (propIsActive ||
                  storeAudioFocusPostId == null ||
                  String(storeAudioFocusPostId) === String(post.id)));
    // Only the decoder owner actually plays. A warm neighbor stays paused.
    const isFeedAutoplayActive = isAudioPrimary;
    const feedClipIsSettled =
        mode === 'feed' && storeActivePostId != null && String(storeActivePostId) === String(post.id);
    const clearEndFadeTimer = useCallback(() => {
        if (endFadeTimerRef.current != null) {
            clearTimeout(endFadeTimerRef.current);
            endFadeTimerRef.current = null;
        }
        if (endFadeLoopTimerRef.current != null) {
            clearTimeout(endFadeLoopTimerRef.current);
            endFadeLoopTimerRef.current = null;
        }
    }, []);

    const stopEndFadeAnim = useCallback(() => {
        endFadeAnimRef.current?.stop();
        endFadeAnimRef.current = null;
    }, []);

    /** Lead time so short clips still get a visible fade (at least ~200ms). */
    const endFadeLeadMs = useCallback((durationSec: number) => {
        if (!(durationSec > 0)) return END_FADE_MS;
        // ~18% of the clip, capped — long enough to read as a fade, not a hard cut.
        return Math.min(END_FADE_MS, Math.max(200, Math.round(durationSec * 1000 * 0.18)));
    }, []);

    const videoSurfaceReadyRef = useRef(videoSurfaceReady);
    videoSurfaceReadyRef.current = videoSurfaceReady;

    const fadeVideoToBlack = useCallback(
        (durationMs: number = END_FADE_MS) => {
            if (endFadeStartedRef.current) return;
            endFadeStartedRef.current = true;
            stopEndFadeAnim();
            mediaRevealRef.current?.stop();
            mediaRevealRef.current = null;
            const fadeMs = Math.max(120, durationMs);
            // Android feed keeps TextureView at opacity 1 (OEM black-surface bug). Outro is
            // the sibling endFadeOverlay only — never drive the video wrapper to opacity 0.
            if (Platform.OS === 'android' && mode === 'feed') {
                endFadeAnimRef.current = Animated.timing(endFadeOpacity, {
                    toValue: 1,
                    duration: fadeMs,
                    useNativeDriver: true,
                });
                endFadeAnimRef.current.start();
                return;
            }
            // Black overlay + dim the video wrapper. TextureView can occasionally paint
            // above a sibling; dimming the video layer keeps the outro readable either way.
            endFadeAnimRef.current = Animated.parallel([
                Animated.timing(endFadeOpacity, {
                    toValue: 1,
                    duration: fadeMs,
                    useNativeDriver: true,
                }),
                Animated.timing(videoOpacity, {
                    toValue: 0,
                    duration: fadeMs,
                    useNativeDriver: true,
                }),
            ]);
            endFadeAnimRef.current.start();
        },
        [endFadeOpacity, mode, stopEndFadeAnim, videoOpacity],
    );

    const resetEndFade = useCallback(
        (animate = true) => {
            clearEndFadeTimer();
            stopEndFadeAnim();
            endFadeStartedRef.current = false;
            const revealTo = videoSurfaceReadyRef.current ? 1 : 0;
            const androidFeed = Platform.OS === 'android' && mode === 'feed';
            if (!animate) {
                endFadeOpacity.setValue(0);
                if (!androidFeed) videoOpacity.setValue(revealTo);
                return;
            }
            if (androidFeed) {
                endFadeAnimRef.current = Animated.timing(endFadeOpacity, {
                    toValue: 0,
                    duration: 280,
                    useNativeDriver: true,
                });
                endFadeAnimRef.current.start();
                return;
            }
            endFadeAnimRef.current = Animated.parallel([
                Animated.timing(endFadeOpacity, {
                    toValue: 0,
                    duration: 280,
                    useNativeDriver: true,
                }),
                Animated.timing(videoOpacity, {
                    toValue: revealTo,
                    duration: 280,
                    useNativeDriver: true,
                }),
            ]);
            endFadeAnimRef.current.start();
        },
        [clearEndFadeTimer, endFadeOpacity, mode, stopEndFadeAnim, videoOpacity],
    );

    /** Schedule fade from known duration (onLoad) so we do not miss a narrow progress window. */
    const scheduleEndFade = useCallback(
        (durationSec: number, currentTimeSec = 0) => {
            if (mode !== 'feed' || !(durationSec > 0)) return;
            if (endFadeTimerRef.current != null) {
                clearTimeout(endFadeTimerRef.current);
                endFadeTimerRef.current = null;
            }
            const leadMs = endFadeLeadMs(durationSec);
            const remainingMs = Math.max(0, (durationSec - Math.max(0, currentTimeSec)) * 1000);
            const delay = Math.max(0, remainingMs - leadMs);
            endFadeTimerRef.current = setTimeout(() => {
                endFadeTimerRef.current = null;
                const realDuration = feedDurationRef.current;
                const played = playbackTimeRef.current;
                const leadSec = endFadeLeadMs(realDuration) / 1000;
                // Ignore a timer armed from a short buffered window once the real
                // length is known and the clip is still nowhere near its end.
                if (realDuration > 0 && played < realDuration - leadSec - 0.2) {
                    scheduleEndFade(realDuration, played);
                    return;
                }
                fadeVideoToBlack(leadMs);
            }, delay);
        },
        [endFadeLeadMs, fadeVideoToBlack, mode],
    );

    const noteFeedClipDuration = useCallback(
        (durationSec: number, currentTimeSec = 0) => {
            if (!(durationSec > 0)) return;
            const previous = feedDurationRef.current;
            // seekableDuration is the buffered window, often a couple of seconds.
            // Treating that as the whole file fades the card to black while the MP4
            // keeps playing.
            if (previous > 0 && durationSec + 0.25 < previous) return;
            feedDurationRef.current = durationSec;
            if (mode !== 'feed' || !isFeedAutoplayActive || feedTwoPlayHoldRef.current) return;
            const leadSec = endFadeLeadMs(durationSec) / 1000;
            if (endFadeStartedRef.current && currentTimeSec < durationSec - leadSec - 0.2) {
                resetEndFade(false);
            }
            if (!endFadeStartedRef.current) {
                scheduleEndFade(durationSec, currentTimeSec);
            }
        },
        [endFadeLeadMs, isFeedAutoplayActive, mode, resetEndFade, scheduleEndFade],
    );

    useEffect(() => {
        return () => {
            clearEndFadeTimer();
            stopEndFadeAnim();
            endFadeOpacity.setValue(0);
            endFadeStartedRef.current = false;
            clearAndroidPosterFallback();
        };
    }, [clearAndroidPosterFallback, clearEndFadeTimer, endFadeOpacity, stopEndFadeAnim]);

    onFeedPlaybackEndRef.current = () => {
        if (mode !== 'feed' || !isFeedAutoplayActive || feedTwoPlayHoldRef.current) return;
        const next = playCountRef.current + 1;
        playCountRef.current = next;
        const player = feedVideoRef.current as (VideoRef & { resume?: () => void }) | null;
        const leadMs = endFadeLeadMs(feedDurationRef.current);
        const alreadyFading = endFadeStartedRef.current;
        // Guarantee black is showing even if progress ticks skipped the lead window.
        fadeVideoToBlack(alreadyFading ? 140 : leadMs);
        if (next < 2) {
            // Hold full black briefly after the fade, then clear and loop from 0.
            if (endFadeLoopTimerRef.current != null) {
                clearTimeout(endFadeLoopTimerRef.current);
            }
            const holdMs = (alreadyFading ? 140 : leadMs) + 160;
            endFadeLoopTimerRef.current = setTimeout(() => {
                endFadeLoopTimerRef.current = null;
                try {
                    player?.seek(0);
                    player?.resume?.();
                } catch {
                    /* player may already be released */
                }
                resetEndFade(true);
                if (feedDurationRef.current > 0) {
                    scheduleEndFade(feedDurationRef.current, 0);
                }
            }, holdMs);
            return;
        }
        const endAt = feedDurationRef.current > 0.2 ? feedDurationRef.current - 0.05 : 0;
        feedTwoPlayHoldRef.current = true;
        setFeedTwoPlayHold(true);
        try {
            if (endAt > 0) player?.seek(endAt);
        } catch {
            /* keep the frame ExoPlayer already stopped on */
        }
    };
    // Feed-only: hold the native surface mounted (paused) while a viewer route covers us.
    const feedVideoHeld = mode === 'feed' && holdNativeVideo;
    /**
     * Whether this card's native surface should exist. Settled decoder owner ONLY
     * (`isViewable` / activePostId). Mid-fling `isAudioPrimary` must only pause/mute
     * already-mounted players — never mount a new TextureView while the list is moving.
     */
    const feedSurfaceMounted = isViewable;
    /**
     * Pause-mounted upcoming / landing MP4. Lets the decoder reach a first frame
     * before the user lands, including while another feed video is still the owner.
     */
    const feedVideoWarm =
        mode === 'feed' &&
        !videoSuspended &&
        storeWarmPostId != null &&
        String(storeWarmPostId) === String(post.id);
    /**
     * Native surface: settled decoder owner, viewer hold, or the one warm upcoming
     * MP4. Other neighbors stay poster-only.
     */
    const feedVideoMounted = feedSurfaceMounted || feedVideoWarm;
    /**
     * The poster may only be lifted for the card that is actually the player. Reveal is
     * gated on `isAudioPrimary` alone (not `isViewable`) so a mid-fling audio cut cannot
     * show a frozen first frame on a card that is no longer primary.
     */
    posterRevealAllowedRef.current =
        isAudioPrimary && (mode !== 'feed' || isViewable);
    const firstFrameSessionStartedAtRef = useRef<number | null>(null);
    const firstFrameLoggedRef = useRef(false);
    const androidPosterFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const noteFeedVideoFirstFrame = useCallback(() => {
        if (mode !== 'feed' || firstFrameLoggedRef.current) return;
        const startedAt = firstFrameSessionStartedAtRef.current;
        if (startedAt == null) return;
        firstFrameLoggedRef.current = true;
        const elapsedMs = Date.now() - startedAt;
        console.log(`[feed-video] firstFrame ${elapsedMs} postId=${post.id}`);
    }, [mode, post.id]);
    const clearAndroidPosterFallback = useCallback(() => {
        if (androidPosterFallbackTimerRef.current == null) return;
        clearTimeout(androidPosterFallbackTimerRef.current);
        androidPosterFallbackTimerRef.current = null;
    }, []);
    /**
     * Android feed: onProgress can stall even after STATE_READY. Arm this only after
     * onReadyForDisplay so the poster cannot lift onto an unpainted TextureView.
     */
    const armAndroidPosterFallback = useCallback(() => {
        if (mode !== 'feed' || Platform.OS !== 'android' || immediateVideoSurface) return;
        clearAndroidPosterFallback();
        const waitMs = surfacePrewarmedRef.current ? 80 : 320;
        androidPosterFallbackTimerRef.current = setTimeout(() => {
            androidPosterFallbackTimerRef.current = null;
            if (!posterRevealAllowedRef.current) return;
            if (!firstFrameReadyRef.current) return;
            progressReadyRef.current = true;
            noteFeedVideoFirstFrame();
            posterCoveringRef.current = true;
            fadeOutPosterCover();
        }, waitMs);
    }, [
        clearAndroidPosterFallback,
        fadeOutPosterCover,
        immediateVideoSurface,
        mode,
        noteFeedVideoFirstFrame,
    ]);

    useEffect(() => {
        if (mode !== 'feed') return;
        const sessionLive = feedSurfaceMounted || feedVideoHeld || feedVideoWarm;
        if (sessionLive) {
            if (firstFrameSessionStartedAtRef.current == null) {
                firstFrameSessionStartedAtRef.current = Date.now();
                firstFrameLoggedRef.current = false;
            }
            return;
        }
        firstFrameSessionStartedAtRef.current = null;
        firstFrameLoggedRef.current = false;
    }, [mode, feedSurfaceMounted, feedVideoHeld, feedVideoWarm, post.id]);

    // Reveal the warmed poster -> video swap the instant this card becomes the player.
    // Readiness stays inside `fadeOutPosterCover` (onReadyForDisplay + Android progress
    // tick). Do not start a force-reveal timer from audio focus: that id moves mid-fling,
    // before this card mounts a player, and the timeout then lifts the poster onto black.
    useEffect(() => {
        if (!isAudioPrimary) {
            clearAndroidPosterFallback();
            return;
        }
        fadeOutPosterCover();
        if (mode === 'feed' && feedDurationRef.current > 0 && !feedTwoPlayHoldRef.current) {
            scheduleEndFade(feedDurationRef.current, playbackTimeRef.current || 0);
        }
        if (
            mode === 'feed' &&
            Platform.OS === 'android' &&
            !immediateVideoSurface &&
            firstFrameReadyRef.current &&
            !progressReadyRef.current
        ) {
            armAndroidPosterFallback();
        }
    }, [
        isAudioPrimary,
        fadeOutPosterCover,
        mode,
        scheduleEndFade,
        immediateVideoSurface,
        post.id,
        armAndroidPosterFallback,
        clearAndroidPosterFallback,
    ]);

    useEffect(() => {
        if (mode !== 'feed') return;
        if (feedClipIsSettled) return;
        playCountRef.current = 0;
        feedTwoPlayHoldRef.current = false;
        setFeedTwoPlayHold(false);
        resetEndFade(false);
    }, [feedClipIsSettled, mode, post.id, resetEndFade]);

    // Bumped when overlay suspend ends while this card is active — forces TextureView remount.
    const [playerEpoch, setPlayerEpoch] = useState(0);
    const needsRemountAfterSuspendRef = useRef(false);

    const carouselItemsRef = useRef<PostMediaItem[]>([]);
    const postRef = useRef(post);
    postRef.current = post;

    const playMediaExpand = useCallback((uri: string | undefined, fromSwipe: boolean) => {
        if (!uri) return;
        const run = expandRunRef.current + 1;
        expandRunRef.current = run;
        expandScale.setValue(fromSwipe ? 0.9 : 0.58);
        expandShift.setValue(fromSwipe ? 18 : 72);
        expandOpacity.setValue(1);
        setExpandUri(uri);
        Animated.parallel([
            Animated.timing(expandScale, {
                toValue: 1,
                duration: fromSwipe ? 240 : 340,
                useNativeDriver: true,
            }),
            Animated.timing(expandShift, {
                toValue: 0,
                duration: fromSwipe ? 240 : 340,
                useNativeDriver: true,
            }),
        ]).start(({ finished }) => {
            if (run !== expandRunRef.current) return;
            // Scrolling the card offscreen cancels the native-driver animation.
            // Leaving the still up covers the MP4, so the clip looks frozen on return.
            if (!finished) {
                expandOpacity.setValue(0);
                setExpandUri(null);
                return;
            }
            Animated.timing(expandOpacity, {
                toValue: 0,
                duration: fromSwipe ? 100 : 140,
                useNativeDriver: true,
            }).start(() => {
                if (run === expandRunRef.current) setExpandUri(null);
            });
        });
    }, [expandOpacity, expandScale, expandShift]);

    const carouselItems = useMemo(
        () =>
            (post.mediaItems || []).filter(
                (item) => item?.type === 'image' || item?.type === 'video',
            ),
        [post.mediaItems],
    );
    carouselItemsRef.current = carouselItems;
    const hasCarousel = carouselItems.length > 1;
    const maxCarouselIndex = Math.max(0, carouselItems.length - 1);
    const safeCarouselIndex = Math.min(Math.max(0, carouselIndex), maxCarouselIndex);
    const [currentIndex, setCurrentIndex] = useState(safeCarouselIndex);
    const clipClockKeyRef = useRef(`${post.id}:${safeCarouselIndex}`);
    const clipClockKey = `${post.id}:${currentIndex}`;
    if (clipClockKeyRef.current !== clipClockKey) {
        // A new slide must not inherit the previous clip's playhead, end-fade, or
        // two-play pause. Those land after paint otherwise, so the next MP4 mounts
        // already paused or seeks to the old timestamp and sits at the end.
        clipClockKeyRef.current = clipClockKey;
        playbackTimeRef.current = 0;
        pendingSeekRef.current = null;
        playCountRef.current = 0;
        feedDurationRef.current = 0;
        feedTwoPlayHoldRef.current = false;
        endFadeStartedRef.current = false;
        clearEndFadeTimer();
        stopEndFadeAnim();
        endFadeOpacity.setValue(0);
        if (feedTwoPlayHold) setFeedTwoPlayHold(false);
    }
    useEffect(() => {
        playCountRef.current = 0;
        feedTwoPlayHoldRef.current = false;
        setFeedTwoPlayHold(false);
        resetEndFade(false);
    }, [currentIndex, post.id, resetEndFade]);

    /** Backend-supplied dimensions for the current slide, if the API provided them. */
    const apiSize = React.useMemo(() => {
        const item = carouselItems[currentIndex];
        const w = Number(item?.width ?? post.width);
        const h = Number(item?.height ?? post.height);

        return intrinsicRatio(w, h) != null ? { width: w, height: h } : null;
    }, [carouselItems, currentIndex, post.width, post.height]);

    /**
     * Resolved through the SAME helper the card wrapper uses. These two layers are each
     * given the other's height and then re-derive one, so any disagreement between them
     * surfaces immediately as black space between the video and the engagement row. Routing
     * both through `resolveIntrinsicSize` makes that divergence impossible by construction.
     *
     * Declared here, above the reporting effect, because that effect needs it on the very
     * first render -- that first paint is exactly when a wrong box is most visible.
     */
    const effectiveSize = resolveIntrinsicSize({
        api: apiSize,
        // Only a measurement taken for THIS slide may size this slide: a recycled
        // carousel page must never inherit the previous slide's dimensions.
        measured:
            measuredSize && measuredSize.slideIndex === currentIndex ? measuredSize : null,
        measuredForId: post.id,
        postId: post.id,
    });

    const reportIntrinsicSize = useCallback(
        (size: { width: number; height: number }) => {
            onIntrinsicSize?.(size);
        },
        [onIntrinsicSize],
    );

    /**
     * Report a runtime-measured size (RNV `naturalSize`, image `source`).
     *
     * In feed mode the wrapper owns the box, so hand the measurement straight to it:
     * the wrapper now adopts it immediately (live state, not a frozen snapshot) and
     * re-renders this card at the corrected height in the same commit. Everywhere else
     * (detail/ad, or a feed card with no external height) the local size drives the box,
     * tagged with the slide it was measured on.
     */
    const reportMeasuredSize = useCallback(
        (size: { width: number; height: number }) => {
            if (intrinsicRatio(size.width, size.height) == null) return;
            setCropMediaSize({ slideIndex: currentIndex, ...size });
            if (mode === 'feed' && height > 0) {
                onIntrinsicSize?.(size);
                return;
            }
            setMeasuredSize({ slideIndex: currentIndex, ...size });
        },
        [mode, height, onIntrinsicSize, currentIndex],
    );

    /**
     * Once we know what the media is, tell the wrapper. An effect rather than firing
     * from the load handler directly so the API dimensions also reach the parent on the
     * very first render -- that is the whole point of storing them, and it removes the
     * layout shift a late `onLoad` would otherwise cause.
     */
    React.useEffect(() => {
        if (effectiveSize) {
            reportIntrinsicSize(effectiveSize);
        }
        // `effectiveSize` is a fresh object each render, so depend on its contents instead.
    }, [effectiveSize?.width, effectiveSize?.height, reportIntrinsicSize]);

    const markUrlLoaded = useCallback(
        (url: string) => {
            loadedUrlsRef.current.add(url);
            setLoadingByUrl((prev) => {
                if (!prev[url]) return prev;
                const next = { ...prev };
                delete next[url];
                return next;
            });
            if (!mediaLoadReportedRef.current) {
                mediaLoadReportedRef.current = true;
                onMediaLoad?.();
            }
        },
        [onMediaLoad],
    );

    const beginUrlLoad = useCallback((url: string) => {
        if (loadedUrlsRef.current.has(url)) return;
        setLoadingByUrl((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
    }, []);

    /**
     * Mirror of `currentIndex` so high-frequency onScroll events read a stable value
     * instead of a closure that lags a render behind (which would re-fire the
     * setState/parent emit).
     */
    const currentIndexRef = useRef(currentIndex);
    currentIndexRef.current = currentIndex;
    /**
     * Horizontal carousel drag in progress. Only the slide we STARTED on is held paused
     * (see `carouselDragFromIndexRef`) so the outgoing clip's audio cuts, while the target
     * slide — mounted the moment the index crosses — still decodes and plays. The hold is
     * armed only after the finger travels past `CAROUSEL_DRAG_SLOP`, so resting a finger or
     * light pressure never pauses the playing clip.
     */
    const [isCarouselDragging, setIsCarouselDragging] = useState(false);
    const carouselDragFromIndexRef = useRef<number | null>(null);
    const carouselDragOriginXRef = useRef<number | null>(null);
    const carouselDragMovedRef = useRef(false);

    /**
     * Sync the paging index from a raw horizontal offset. Runs on EVERY onScroll (throttled
     * to 16ms) as well as momentum-end, so the target slide's <Video> mounts and begins
     * decoding as soon as the gesture crosses the page midpoint — no trailing timer, no
     * waiting for the fling to fully settle. The ref guard makes it fire once per crossing.
     */
    const applyCarouselIndex = useCallback(
        (offsetX: number) => {
            if (!hasCarousel || !width) return;
            const next = Math.round(offsetX / width);
            const clamped = Math.max(0, Math.min(next, maxCarouselIndex));
            if (clamped === currentIndexRef.current) return;
            currentIndexRef.current = clamped;
            lastEmittedIndexRef.current = clamped;
            swipeAheadRef.current = true;
            setCurrentIndex(clamped);
            // Outgoing slide is unmounting — release the drag-hold so the target isn't paused.
            setIsCarouselDragging(false);
            requestAnimationFrame(() => onCarouselIndexChange?.(clamped));
        },
        [hasCarousel, maxCarouselIndex, onCarouselIndexChange, width],
    );

    const onCarouselScroll = useCallback(
        (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            const offsetX = e.nativeEvent.contentOffset.x;
            const origin = carouselDragOriginXRef.current;
            if (!carouselDragMovedRef.current && origin != null && Math.abs(offsetX - origin) >= CAROUSEL_DRAG_SLOP) {
                // The finger has actually swiped — now (and only now) hold the from-slide.
                carouselDragMovedRef.current = true;
                if (carouselDragFromIndexRef.current != null) {
                    setIsCarouselDragging(true);
                }
            }
            applyCarouselIndex(offsetX);
        },
        [applyCarouselIndex],
    );

    const onCarouselScrollBeginDrag = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
        carouselDragFromIndexRef.current = currentIndexRef.current;
        carouselDragOriginXRef.current = e.nativeEvent.contentOffset.x;
        carouselDragMovedRef.current = false;
    }, []);

    const expandSettledSlide = useCallback(
        (fromIndex: number | null) => {
            const landed = currentIndexRef.current;
            if (fromIndex == null || fromIndex === landed) return;
            const items = carouselItemsRef.current;
            const item = items[landed];
            if (!item) return;
            playMediaExpand(
                resolveCarouselItemStillUri(item, postRef.current, landed, items),
                true,
            );
        },
        [playMediaExpand],
    );

    const onCarouselScrollEndDrag = useCallback(
        (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            const moved = carouselDragMovedRef.current;
            const from = carouselDragFromIndexRef.current;
            carouselDragOriginXRef.current = null;
            carouselDragMovedRef.current = false;
            if (!moved) {
                setIsCarouselDragging(false);
                return;
            }
            // No momentum follows (vx ~ 0) — release now so a snap-back resumes playback.
            // A fling keeps the hold until momentum-end or the index crossing clears it.
            const vx = e.nativeEvent.velocity?.x;
            if (vx === undefined || Math.abs(vx) < 0.1) {
                setIsCarouselDragging(false);
                expandSettledSlide(from);
                carouselDragFromIndexRef.current = null;
            }
        },
        [expandSettledSlide],
    );

    const onCarouselMomentumEnd = useCallback(
        (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            const from = carouselDragFromIndexRef.current;
            onCarouselScroll(e);
            expandSettledSlide(from);
            carouselDragFromIndexRef.current = null;
        },
        [expandSettledSlide, onCarouselScroll],
    );

    useEffect(() => {
        loadedUrlsRef.current.clear();
        mediaLoadReportedRef.current = false;
        setLoadingByUrl({});
        setCurrentIndex(0);
        lastEmittedIndexRef.current = 0;
        swipeAheadRef.current = false;
        setPlayFailed(false);
        setVideoUrlFallbackByRaw({});
        setMeasuredSize(null);
    }, [post.id]);

    // Prefetch video posters so placeholders paint instantly on re-scroll.
    useEffect(() => {
        const uris = new Set<string>();
        const rootPoster = resolveFeedVideoPosterUri(undefined, post);
        if (rootPoster) uris.add(rootPoster);
        for (const item of post.mediaItems || []) {
            const poster = resolveFeedVideoPosterUri(item, post);
            if (poster && /^https?:\/\//i.test(poster)) {
                uris.add(poster);
            } else if (poster && isPlayableLocalMediaUri(poster)) {
                uris.add(poster);
            }
        }
        for (const uri of uris) {
            if (/^https?:\/\//i.test(uri)) {
                void Image.prefetch(uri).catch(() => {});
            }
        }
    }, [post.id, post.mediaItems, post.videoPosterUrl]);

    /** Thumb-rail tap only — do not scrollTo when the swipe already moved us there. */
    useEffect(() => {
        if (!hasCarousel || !width) return;
        if (safeCarouselIndex === currentIndex) {
            swipeAheadRef.current = false;
            return;
        }
        if (swipeAheadRef.current && lastEmittedIndexRef.current === currentIndex) return;
        if (safeCarouselIndex === lastEmittedIndexRef.current) {
            setCurrentIndex(safeCarouselIndex);
            return;
        }
        lastEmittedIndexRef.current = safeCarouselIndex;
        setCurrentIndex(safeCarouselIndex);
        carouselScrollRef.current?.scrollTo({ x: safeCarouselIndex * width, animated: false });
        const items = carouselItemsRef.current;
        const item = items[safeCarouselIndex];
        playMediaExpand(
            item ? resolveCarouselItemStillUri(item, postRef.current, safeCarouselIndex, items) : undefined,
            false,
        );
    }, [currentIndex, hasCarousel, playMediaExpand, safeCarouselIndex, width]);

    const activeItem =
        carouselItems.length > 0
            ? carouselItems[Math.min(currentIndex, maxCarouselIndex)]
            : undefined;
    const rawMediaUrl = resolvePostPlaybackUri(post, activeItem);
    const getPlaybackUrl = (raw: string) => {
        if (videoUrlFallbackByRaw[raw]) return videoUrlFallbackByRaw[raw];
        // Device uploads / temp storage — never run through demo remapping.
        if (isPlayableLocalMediaUri(raw)) return raw;
        const remote = /^https?:\/\//i.test(raw) && !isMockDemoVideoPath(raw)
            ? raw
            : resolveMockFeedVideoUrl(raw);
        // 127.0.0.1 is the phone. Point storage MP4s at the Mac the API is on.
        return resolvePublicMediaUrl(remote) || remote;
    };
    const mediaUrl = rawMediaUrl;
    const activeIsVideo = activeItem?.type === 'video' || (!activeItem && isVideoPost(post));
    const activeIsImage = !activeIsVideo && !!mediaUrl;
    const imageText =
        activeIsImage && post.imageText ? String(post.imageText).trim() : '';

    const textOnly = isTextOnlyPost(post);
    const video = !textOnly && activeIsVideo && !!mediaUrl;
    const activePosterUri = resolveFeedVideoPosterUri(
        activeItem as PostMediaItem | undefined,
        post,
    );
    /**
     * Identity of the frame that must be masked. Compared during render so the poster
     * snaps back to opaque in the same commit that mounts the TextureView — an effect
     * runs after paint and leaves one black frame.
     */
    // Keyed on the settled mount owner so the poster stays opaque until this card is the
    // active player. Neighbor cards never mount a surface, so they never leave poster-only.
    const posterHoldKey = `${post.id}|${mediaUrl ?? ''}|${currentIndex}|${feedVideoMounted ? 1 : 0}|${videoSuspended ? 1 : 0}|${playerEpoch}`;
    const [appliedPosterHoldKey, setAppliedPosterHoldKey] = useState('');
    const activePosterUriRef = useRef<string | null>(activePosterUri ?? null);
    activePosterUriRef.current = activePosterUri ?? null;
    if (video && appliedPosterHoldKey !== posterHoldKey) {
        // "Cover already painted" is decided purely by whether THIS slide's poster URI has
        // ever decoded. The cover element now stays mounted for the life of the card, so a
        // previously decoded slide keeps its bitmap resident and a re-swipe reuses it.
        const coverAlreadyPainted = !!activePosterUri && paintedPosterUrisRef.current.has(activePosterUri);
        const prevHoldParts = appliedPosterHoldKey.split('|');
        const sameMountedPlayer =
            prevHoldParts.length === 6 &&
            prevHoldParts[0] === String(post.id) &&
            prevHoldParts[1] === String(mediaUrl ?? '') &&
            prevHoldParts[2] === String(currentIndex) &&
            prevHoldParts[4] === (videoSuspended ? '1' : '0') &&
            prevHoldParts[5] === String(playerEpoch) &&
            feedVideoMounted &&
            firstFrameReadyRef.current;
        mediaRevealRef.current?.stop();
        mediaRevealRef.current = null;
        setAppliedPosterHoldKey(posterHoldKey);
        if (sameMountedPlayer) {
            // Warm → settled owner: keep the decoded first frame and do not re-cover
            // the TextureView with an opaque poster while the list lands.
        } else if (mode === 'detail' || immediateVideoSurface) {
            // Post viewer: keep the TextureView fully opaque AND drop the poster cover.
            // The cover used elevation:1 with posterOpacity stuck at 1 (fadeOutPosterCover
            // bails when posterCoveringRef is false), so audio played under a frozen frame.
            firstFrameReadyRef.current = true;
            progressReadyRef.current = true;
            posterCoveringRef.current = false;
            posterRevealAllowedRef.current = true;
            posterOpacity.setValue(0);
            videoOpacity.setValue(1);
            setVideoSurfaceReady(true);
            setPosterPaintedForSlide(true);
        } else {
            clearAndroidPosterFallback();
            firstFrameReadyRef.current = false;
            progressReadyRef.current = false;
            surfacePrewarmedRef.current = false;
            // Opacity is reset to 1 for this hold, so the poster view is covering the
            // TextureView even before its bitmap decode is recorded. Leaving covering
            // false until that decode blocked progress / onLoad / the fallback lift
            // while ExoPlayer kept playing underneath — the opening feed card looked frozen.
            posterCoveringRef.current = true;
            posterOpacity.setValue(1);
            // Android feed: TextureView stays opaque under the poster (never opacity 0).
            videoOpacity.setValue(Platform.OS === 'android' ? 1 : 0);
            setVideoSurfaceReady(false);
            if (mode === 'feed' && Platform.OS === 'android') setProgressTickMs(50);
            // Seed the pending-overlay flag from the resident bitmaps: a poster that already
            // decoded keeps suppressing the spinner across the re-mount / re-swipe.
            setPosterPaintedForSlide(coverAlreadyPainted);
        }
    }

    useEffect(() => {
        if (videoSuspended) {
            needsRemountAfterSuspendRef.current = true;
        }
    }, [videoSuspended]);

    useEffect(() => {
        if (mode !== 'feed' || !video) return;
        if (!isFeedAutoplayActive || videoSuspended) return;
        if (!needsRemountAfterSuspendRef.current) return;
        needsRemountAfterSuspendRef.current = false;
        setPlayerEpoch((n) => n + 1);
        setPaused(false);
        setPlayFailed(false);
    }, [isFeedAutoplayActive, mode, videoSuspended, video]);

    const fireBurstAt = useCallback((x: number, y: number) => {
        setBurstAt({ x, y });
        setBurstKey((k) => k + 1);
        if (clearBurstTimerRef.current) {
            clearTimeout(clearBurstTimerRef.current);
        }
        clearBurstTimerRef.current = setTimeout(() => {
            setBurstAt(null);
            clearBurstTimerRef.current = null;
        }, FEED_LIKE_LOCATION_BURST_MS + 80);
    }, []);

    useImperativeHandle(
        ref,
        () => ({
            toggleVideoMute: () => {
                if (!video || mode !== 'feed') return;
                setFeedSoundOn(!soundOn);
                setMuteFlash(true);
                setTimeout(() => setMuteFlash(false), 1100);
            },
            flashMuteControl: () => {
                if (!video || mode !== 'feed') return;
                setMuteFlash(true);
                setTimeout(() => setMuteFlash(false), 2000);
            },
            showLikeBurstAt: (x: number, y: number) => {
                fireBurstAt(x, y);
            },
        }),
        [fireBurstAt, mode, soundOn, video],
    );

    useEffect(() => {
        if (mode !== 'detail' || !video) return;
        if (!propIsActive) {
            setPaused(true);
            try {
                (feedVideoRef.current as { pause?: () => void } | null)?.pause?.();
            } catch {
                // Native player may already be torn down on blur.
            }
            return;
        }
        setPaused(false);
        setPlayFailed(false);
        if (mediaUrl) beginUrlLoad(mediaUrl);
    }, [beginUrlLoad, mediaUrl, mode, post.id, propIsActive, video]);

    useEffect(() => {
        if (mode !== 'feed' || !video) return;
        setPlayFailed(false);
        if (mediaUrl) beginUrlLoad(mediaUrl);
    }, [mediaUrl, mode, video, beginUrlLoad]);

    useEffect(() => {
        if (mode !== 'feed' || !video) return;
        if (isFeedAutoplayActive && !videoSuspended) {
            // Resume in place — do not cover/seek to 0 (double-tap like re-renders the card).
            setPaused(false);
            setPlayFailed(false);
            try {
                (feedVideoRef.current as (VideoRef & { resume?: () => void }) | null)?.resume?.();
            } catch {
                /* player may not be attached yet */
            }
            const handoff = consumeFeedVideoHandoff(String(post.id));
            const resumeAt =
                handoff && Number.isFinite(handoff.currentTime) && handoff.currentTime > 0.05
                    ? handoff.currentTime
                    : playbackTimeRef.current > 0.05
                      ? playbackTimeRef.current
                      : null;
            if (resumeAt != null) {
                pendingSeekRef.current = resumeAt;
            }
            return;
        }

        // Pause only. Seek to 0 only when a *different* post became active
        // (scroll away). Overlays / like burst must not restart this clip.
        setPaused(true);
        const stillThisPost = String(storeActivePostId) === String(post.id);
        const player = feedVideoRef.current as
            | (VideoRef & { pause?: () => void; seek?: (t: number) => void })
            | null;
        // The expand still sits above the TextureView. If its animation was
        // cancelled by the scroll, drop it now so the clip is visible on return.
        expandRunRef.current += 1;
        expandOpacity.setValue(0);
        setExpandUri(null);
        try {
            player?.pause?.();
            if (!videoSuspended && feedTwoPlayHoldRef.current) {
                // The two-play freeze must not survive a scroll away. Coming back
                // autoplays from the start instead of sitting on the last frame.
                playCountRef.current = 0;
                feedTwoPlayHoldRef.current = false;
                playbackTimeRef.current = 0;
                pendingSeekRef.current = 0;
                consumeFeedVideoHandoff(String(post.id));
                setFeedTwoPlayHold(false);
                resetEndFade(false);
                player?.seek?.(0);
            } else if (!stillThisPost) {
                pendingSeekRef.current = null;
                playbackTimeRef.current = 0;
                player?.seek?.(0);
            }
        } catch {
            /* ignore */
        }
    }, [
        isFeedAutoplayActive,
        mode,
        post.id,
        storeActivePostId,
        videoSuspended,
        video,
        expandOpacity,
        resetEndFade,
    ]);

    // Unmount / remount safety — always stop ExoPlayer audio.
    useEffect(() => {
        return () => {
            const player = feedVideoRef.current as
                | (VideoRef & { pause?: () => void })
                | null;
            try {
                player?.pause?.();
            } catch {
                /* ignore */
            }
        };
    }, []);

    useEffect(() => {
        setSoundOn(!muted);
    }, [muted, post.id]);

    const textOnlyStyle = useMemo(() => {
        if (!textOnly) return null;
        return {
            backgroundColor: getTextOnlyBackgroundColor(post),
            color: getTextOnlyTextColor(post),
            fontSize: getTextOnlyFontSize(post),
        };
    }, [post, textOnly]);

    const feedTapCapture =
        mode === 'feed' && Boolean(onDoubleLike || onSingleTap || onPress);

    /** Native Image/Video steal touches on Android — never let them take the responder in feed. */
    const mediaPointerEvents = feedTapCapture ? ('none' as const) : undefined;

    const lastDoubleTapAtRef = useRef(0);

    const handleFullscreen = useCallback(() => {
        if (feedCardMediaTapSuppressed()) return;
        if (Date.now() - lastDoubleTapAtRef.current < 500) return;
        if (onPress && !onDoubleLike && !onSingleTap) {
            onPress();
            return;
        }
        onSingleTap?.();
    }, [onDoubleLike, onPress, onSingleTap]);

    const handleLikeAt = useCallback(
        (x: number, y: number) => {
            lastDoubleTapAtRef.current = Date.now();
            const rawX = Number.isFinite(x) ? x : width / 2;
            const layerTop =
                typeof FEED_CARD_MEDIA_TAP_LAYER.top === 'number' ? FEED_CARD_MEDIA_TAP_LAYER.top : 0;
            const insetTop = !hasCarousel ? layerTop + Math.max(0, feedTapTopInset) : 0;
            const rawY = Number.isFinite(y) ? y + insetTop : height / 2;
            // Keep the big burst inside card bounds so overflow:hidden never clips the thumb.
            const padX = width > 160 ? 72 : 0;
            const padY = height > 160 ? 72 : 0;
            const localX = padX > 0 ? Math.max(padX, Math.min(width - padX, rawX)) : rawX;
            const localY = padY > 0 ? Math.max(padY, Math.min(height - padY, rawY)) : rawY;
            fireBurstAt(localX, localY);
            onDoubleLike?.(localX, localY);
        },
        [feedTapTopInset, fireBurstAt, hasCarousel, height, onDoubleLike, width],
    );

    const mediaTapGesture = useMemo(() => {
        // `maxDistance` is essential for scroll pass-through: RNGH's native tap default is an
        // unlimited max distance, so a finger that holds still for a beat then drags keeps the
        // tap in BEGAN (no fail on movement) and the parent list pan waits for it to resolve.
        // Failing fast once the finger travels past the touch slop hands the gesture straight to
        // the feed's vertical pan with no perceptible lag. Both taps need it — the composition is
        // Simultaneous, so the touch stays held while *either* recognizer is still BEGAN.
        // A still waits only long enough to tell a double tap from a single tap.
        // Video keeps a wider window. A drag past maxDistance still fails immediately.
        const stillFrame = !video;
        const doubleTapWindow = stillFrame ? 180 : 300;
        const doubleTap = Gesture.Tap()
            .numberOfTaps(2)
            .maxDuration(stillFrame ? 220 : 400)
            .maxDelay(doubleTapWindow)
            .maxDistance(10)
            .onEnd((e, success) => {
                'worklet';
                if (!success) return;
                runOnJS(handleLikeAt)(e.x, e.y);
            });
        const singleTap = Gesture.Tap()
            .numberOfTaps(1)
            .maxDuration(250)
            .maxDistance(10)
            .onEnd((_e, success) => {
                'worklet';
                if (!success) return;
                runOnJS(handleFullscreen)();
            });
        // Double tap must win on the card. Simultaneous let the first tap open the
        // viewer before the second tap arrived, so the like animation only ran in
        // fullscreen. Exclusive holds the single tap until this window closes.
        // Text-only cards and the viewer keep their own gestures.
        const combined = Gesture.Exclusive(doubleTap, singleTap);
        if (hasCarousel) {
            return Gesture.Simultaneous(Gesture.Native(), combined);
        }
        return combined;
    }, [handleFullscreen, handleLikeAt, hasCarousel, video]);

    useEffect(
        () => () => {
            if (clearBurstTimerRef.current) {
                clearTimeout(clearBurstTimerRef.current);
            }
        },
        [],
    );

    const renderFeedTapOverlay = () => {
        // Non-carousel: dedicated tap surface (Image/Video steal touches on Android).
        // Carousel: GestureDetector wraps the ScrollView instead (see return).
        //
        // Rendered EXACTLY ONCE per card, as a sibling of `mediaBody` at the end of the card
        // root (not inside the media frame). Nesting a second copy inside `renderSlide` made
        // two GestureDetectors wrap the same `mediaTapGesture`; the RNGH orchestrator collects
        // handlers from every view under the pointer, so touch-down ran `begin()` (→ STATE_BEGAN)
        // and dispatched a state-change event for FOUR tap handlers instead of two — pure
        // native overhead on the exact frame the list needs to start tracking the pan, with the
        // topmost (root) copy already receiving the touch. Keep this to one call site.
        if (!feedTapCapture || hasCarousel) return null;
        return (
            <GestureDetector gesture={mediaTapGesture}>
                {/* Plain View, not Pressable: a Pressable claims the JS responder on touch-down
                    (setJSResponder + blockNativeResponder), which makes the UI thread hold the
                    touch for a JS round-trip and delays the feed's native pan. The View is still a
                    reliable native hit target for the detector (the 1% background keeps Android
                    from skipping it), but leaves the touch stream to the list scroll. */}
                <View
                    style={[
                        FEED_CARD_MEDIA_TAP_LAYER,
                        feedTapTopInset > 0 ? { top: feedTapTopInset } : null,
                    ]}
                    collapsable={false}
                    accessibilityRole="button"
                    accessibilityLabel="Tap for fullscreen, double tap to like"
                />
            </GestureDetector>
        );
    };

    if (textOnly) {
        return (
            <Pressable onPress={onPress} style={[styles.wrap, { width, minHeight: height * 0.55 }, style]}>
                <View style={[styles.textOnlyCard, { backgroundColor: textOnlyStyle?.backgroundColor }]}>
                    <Text style={[styles.textOnlyBody, { color: textOnlyStyle?.color, fontSize: textOnlyStyle?.fontSize }]}>
                        {post.text}
                    </Text>
                </View>
            </Pressable>
        );
    }

    if (!mediaUrl) {
        return null;
    }

    const setFeedSoundOn = (nextSoundOn: boolean) => {
        setSoundOn(nextSoundOn);
        void setGlobalVideoMutedNative(!nextSoundOn);
    };

    const onVideoError = (rawUrl: string, error?: unknown) => {
        const played = getPlaybackUrl(rawUrl);
        // Only demo slot paths may fall back to the shared sample clip.
        if (
            !videoUrlFallbackByRaw[rawUrl] &&
            played !== MOCK_FEED_VIDEO_REMOTE_FALLBACK &&
            !isPlayableLocalMediaUri(rawUrl) &&
            (rawUrl.includes('/demo-videos/') || isMockDemoVideoPath(rawUrl))
        ) {
            setVideoUrlFallbackByRaw((prev) => ({
                ...prev,
                [rawUrl]: MOCK_FEED_VIDEO_REMOTE_FALLBACK,
            }));
            setPlayFailed(false);
            beginUrlLoad(rawUrl);
            return;
        }
        console.warn('Video playback failed:', post.id, played, error);
        setPlayFailed(true);
        setPlayerEpoch((n) => n + 1);
        markUrlLoaded(rawUrl);
    };

    const retryVideoPlayback = () => {
        setPlayFailed(false);
        setPlayerEpoch((n) => n + 1);
        if (mediaUrl) beginUrlLoad(mediaUrl);
    };

    const showVideoPlayFailed = video && playFailed && mode === 'feed';

    /**
     * Subtle "media is coming" overlay. Shown only when the video surface is actually mounted
     * for this card AND neither layer can paint yet: the poster bitmap has not arrived and the
     * video has not reached its first frame. It never participates in layout (absolute fill)
     * and never renders for a warm card, because `posterPaintedForSlide` is seeded from the
     * resident bitmaps on every hold-key change.
     */
    const videoSurfaceMounted =
        video &&
        !playFailed &&
        (mode === 'detail' ||
            (mode === 'feed' &&
                !videoSuspended &&
                (feedSurfaceMounted || feedVideoHeld || feedVideoWarm)));
    const showMediaPendingOverlay =
        videoSurfaceMounted && !videoSurfaceReady && !posterPaintedForSlide;

    /**
     * The ratio we actually render at: content-first, clamped only at the policy
     * extremes. In feed mode the wrapper has already turned this into a concrete box and
     * passed it down, so the frame adopts it verbatim; other callers may pass a token
     * height and still get a sane clamp instead of an unstretched box.
     */
    const intrinsicWidth = effectiveSize?.width;
    const intrinsicHeight = effectiveSize?.height;
    // Feed cards use the card ratio (true landscape, neutral 16:9 unknown) so this
    // frame's own math agrees with the wrapper's `fitLandscape` height; other modes
    // keep the shared 16:9-capped clamp.
    const targetRatio =
        mode === 'feed'
            ? feedCardAspectRatio(intrinsicWidth, intrinsicHeight)
            : feedAspectRatio(intrinsicWidth, intrinsicHeight, { fullscreenPortrait: true });
    const contentHeight =
        width > 0 ? Math.round(width / targetRatio) : height > 0 ? height : 0;
    // In feed mode the WRAPPER owns the height. It resolves the intrinsic size (payload
    // dims first, then the module-scope measurement cache) and passes the final height
    // down. The frame fills exactly that box so the inner poster/video surface and the
    // outer container are sized from a single value and therefore can never disagree.
    //
    // This is what removes the mount pop: previously the inner frame independently
    // shrank to `min(contentHeight, height)` the instant ExoPlayer reported `naturalSize`
    // — one render BEFORE the wrapper learned the same measurement through an effect. For
    // that frame the media sat in a shorter box than the wrapper, leaving a black gap,
    // and the wrapper then caught up and reflowed. Tying the frame to the wrapper means
    // both change in the same commit, so there is no gap and no post-mount correction.
    //
    // Detail uses the wrapper height too. The post viewer sizes that box to the clip,
    // capped at 9:16, and portrait frames use contain so the full picture stays visible.
    const frameHeight =
        (mode === 'feed' || mode === 'detail') && height > 0
            ? height
            : height > 0
              ? Math.min(contentHeight, height)
              : contentHeight;
    const squareCrop: CoverCropLayout | null = (() => {
        if (
            !cropMediaSize ||
            cropMediaSize.slideIndex !== currentIndex ||
            mode !== 'feed' ||
            !shouldTopBiasCover({
                frameWidth: width,
                frameHeight,
                mediaWidth: cropMediaSize.width,
                mediaHeight: cropMediaSize.height,
            })
        ) {
            return null;
        }
        return coverCropLayout({
            frameWidth: width,
            frameHeight,
            mediaWidth: cropMediaSize.width,
            mediaHeight: cropMediaSize.height,
            focusY: feedCoverFocusY({ frameWidth: width, frameHeight }),
        });
    })();
    // Android TextureView paints outside overflow clips. A 9:16 measure inside a 4:5
    // card used to enlarge the native video view, so the frame grew as the user
    // scrolled on and then snapped back when the clip finally took effect.
    const feedLocksVideoToFrame = mode === 'feed';
    const viewerSurface = mode === 'detail' || immediateVideoSurface;
    const frameStyle = {
        width,
        height: frameHeight,
        backgroundColor: viewerSurface ? '#000000' : placeholderColor,
        overflow: (viewerSurface ? 'visible' : 'hidden') as 'visible' | 'hidden',
        borderRadius: 0,
    };

    const renderSlide = (
        item: (typeof carouselItems)[number],
        slideIndex: number,
    ) => {
        const slideRawUrl = resolvePostPlaybackUri(post, item) || item?.url || post.mediaUrl;
        if (!slideRawUrl) {
            return <View style={[styles.mediaFrame, frameStyle]} collapsable={false} />;
        }

        const slideUrl = getPlaybackUrl(slideRawUrl);
        const slideIsVideo = item?.type === 'video' || (!item && isVideoPost(post));
        const slideVideo = !textOnly && slideIsVideo;

        const slidePosterRaw = resolveFeedVideoPosterUri(
            item as PostMediaItem | undefined,
            post,
        );
        const slidePosterUri = slidePosterRaw;

        const slideIsCurrent = slideIndex === currentIndex;
        // Per-slide scaling: landscape frames letterbox (`contain`) so a widescreen
        // clip is never side-cropped when the box and the frame disagree (viewport
        // cap, late measurement); portrait/square fill (`cover`) per feed policy.
        // The current slide may use the measured size; sibling slides use their own
        // payload dimensions so a neighbour's orientation never leaks across pages.
        const slideSize =
            slideIsCurrent && effectiveSize
                ? effectiveSize
                : (() => {
                      const w = Number(item?.width ?? post.width);
                      const h = Number(item?.height ?? post.height);
                      return intrinsicRatio(w, h) != null ? { width: w, height: h } : null;
                  })();
        const slideRatio = intrinsicRatio(slideSize?.width, slideSize?.height);
        const slideIsPortrait = slideRatio == null || slideRatio < 1;
        const slideResizeMode: 'cover' | 'contain' =
            mode === 'detail' && slideIsPortrait
                ? 'contain'
                : mode === 'detail'
                  ? 'cover'
                  : slideRatio != null && slideRatio > 1
                    ? 'contain'
                    : 'cover';
        // Hold ONLY the slide the horizontal drag started on so the outgoing clip's audio
        // cuts the instant the finger swipes, while the target (a different slideIndex) is
        // never held.
        const slideDragHeld = isCarouselDragging && slideIndex === carouselDragFromIndexRef.current;
        // Mount the native TextureView for the ACTIVE slide only. Pre-mounting every slide's
        // surface made Android composite a neighbouring TextureView into the active page
        // (two slides visible side-by-side). One surface at a time keeps the card clean.
        // Mount for the settled owner, or while held for a viewer. Audio focus only
        // pauses/mutes the already-mounted player. Neighbor cards stay poster-only.
        const slideMountVideo =
            slideVideo &&
            slideIsCurrent &&
            !playFailed &&
            !videoSuspended &&
            (mode === 'detail' ||
                immediateVideoSurface ||
                (mode === 'feed' && (feedVideoMounted || feedVideoHeld)));
        // Still images: never gated by video readiness — always fully opaque.
        if (!slideVideo) {
            return (
                <View style={[styles.mediaFrame, frameStyle]} collapsable={false}>
                    <CachedImage
                        source={{ uri: slideUrl }}
                        style={
                            squareCrop
                                ? {
                                      position: 'absolute',
                                      width: squareCrop.width,
                                      height: squareCrop.height,
                                      left: squareCrop.left,
                                      top: squareCrop.top,
                                  }
                                : styles.stillImage
                        }
                        resizeMode={slideResizeMode}
                        resizeMethod={Platform.OS === 'android' ? 'resize' : undefined}
                        progressiveRenderingEnabled={false}
                        pointerEvents={mediaPointerEvents}
                        onLoadStart={() => beginUrlLoad(slideRawUrl)}
                        onLoad={(e) => {
                            markUrlLoaded(slideRawUrl);
                            if (!slideIsCurrent) return;
                            const src = e.nativeEvent.source;
                            if (src) {
                                reportMeasuredSize({
                                    width: Number(src.width),
                                    height: Number(src.height),
                                });
                            }
                        }}
                        onError={() => markUrlLoaded(slideRawUrl)}
                    />
                </View>
            );
        }

        // OnReadyForDisplay is the ONLY signal that pixels are actually on the surface.
        // onLoad (stream prepared) can happen well before the first frame is composited;
        // fading the poster on it exposed a black TextureView until the decoder painted.
        const onFirstFrameReady = () => {
            if (!slideIsCurrent) return;
            markUrlLoaded(slideRawUrl);
            firstFrameReadyRef.current = true;
            if (!posterRevealAllowedRef.current) {
                surfacePrewarmedRef.current = true;
            }
            // iOS onReadyForDisplay is the first presented frame. Android STATE_READY can
            // precede the composited TextureView frame, so that path logs on progress.
            if (Platform.OS !== 'android') {
                noteFeedVideoFirstFrame();
            } else {
                armAndroidPosterFallback();
            }
            fadeOutPosterCover();
        };
        const cachedVideoSource = buildFeedVideoSource(slideUrl, slideRawUrl);

        const viewerSurface = mode === 'detail' || immediateVideoSurface;
        const slideFrameStyle = viewerSurface
            ? [styles.viewerFrame, frameStyle]
            : [styles.mediaFrame, frameStyle];

        const nativeVideo = slideMountVideo ? (
            <FeedNativeVideo
                videoKey={`video-${post.id}-${slideIndex}-${slideRawUrl}-${playerEpoch}`}
                postId={String(post.id)}
                source={cachedVideoSource as object}
                paused={
                    viewerSurface
                        ? paused || !propIsActive
                        : !isViewable ||
                          !isAudioPrimary ||
                          slideDragHeld ||
                          feedVideoHeld ||
                          feedTwoPlayHold
                }
                muted={
                    viewerSurface
                        ? muted || !propIsActive
                        : !isViewable ||
                          !isAudioPrimary ||
                          feedVideoHeld ||
                          !soundOn ||
                          !videoSurfaceReady
                }
                soundOn={soundOn}
                repeat={mode !== 'feed'}
                mode={mode}
                resizeMode={slideResizeMode}
                isViewable={feedSurfaceMounted}
                frameWidth={feedLocksVideoToFrame ? width : squareCrop ? squareCrop.width : width}
                frameHeight={
                    feedLocksVideoToFrame ? frameHeight : squareCrop ? squareCrop.height : frameHeight
                }
                cropTop={feedLocksVideoToFrame ? 0 : squareCrop ? squareCrop.top : 0}
                cropLeft={feedLocksVideoToFrame ? 0 : squareCrop ? squareCrop.left : 0}
                opaqueSurface={viewerSurface}
                progressUpdateInterval={progressTickMs}
                videoRef={feedVideoRef}
                onLoadStart={() => {
                    beginUrlLoad(slideRawUrl);
                }}
                onReadyForDisplay={onFirstFrameReady}
                onLoad={(meta) => {
                    // Metrics + handoff only -- the FADE stays on onReadyForDisplay.
                    markUrlLoaded(slideRawUrl);
                    const seekTo =
                        pendingSeekRef.current ??
                        (playbackTimeRef.current > 0.05 ? playbackTimeRef.current : null);
                    if (
                        seekTo != null &&
                        Number.isFinite(seekTo) &&
                        seekTo > 0.05 &&
                        feedVideoRef.current
                    ) {
                        pendingSeekRef.current = null;
                        try {
                            feedVideoRef.current.seek(seekTo);
                        } catch {
                            /* ignore */
                        }
                    }
                    const duration = Number(meta?.duration);
                    if (Number.isFinite(duration) && duration > 0) {
                        noteFeedClipDuration(duration, playbackTimeRef.current || 0);
                    }
                    const ns = meta?.naturalSize;
                    if (ns) {
                        reportMeasuredSize({
                            width: Number(ns.width),
                            height: Number(ns.height),
                        });
                    }
                }}
                onProgress={(e) => {
                    const t = e?.currentTime;
                    if (typeof t === 'number' && Number.isFinite(t)) {
                        playbackTimeRef.current = t;
                        // Minimal playhead advance after onReadyForDisplay — first 50ms
                        // progress tick can lift the poster without a late jump/flicker.
                        if (!progressReadyRef.current && t > 0.01) {
                            progressReadyRef.current = true;
                            clearAndroidPosterFallback();
                            // Hold-key resets clear firstFrameReady without remounting ExoPlayer,
                            // so onReadyForDisplay may never re-fire. Progress proves frames are
                            // advancing — enough to lift the Android poster cover.
                            if (Platform.OS === 'android') {
                                firstFrameReadyRef.current = true;
                                noteFeedVideoFirstFrame();
                            }
                            // Do not bump progressTickMs here — that re-rendered the native
                            // Video mid-reveal. Interval relaxes after the poster fade completes.
                            fadeOutPosterCover();
                        }
                        const duration = feedDurationRef.current;
                        if (mode === 'feed' && isFeedAutoplayActive && duration > 0) {
                            const leadSec = endFadeLeadMs(duration) / 1000;
                            if (!endFadeStartedRef.current && t >= Math.max(0, duration - leadSec)) {
                                fadeVideoToBlack(endFadeLeadMs(duration));
                            }
                        }
                    }
                    if (mode !== 'feed' || !isFeedAutoplayActive) return;
                    if (typeof t === 'number' && Number.isFinite(t)) {
                        setFeedVideoHandoff(String(post.id), {
                            currentTime: t,
                            muted: !soundOn,
                            mediaUrl: slideRawUrl,
                        });
                    }
                }}
                onError={(e) => onVideoError(slideRawUrl, e)}
                onEnd={mode === 'feed' ? handleFeedPlaybackEnd : undefined}
            />
        ) : null;

        return (
            <View style={slideFrameStyle} collapsable={false}>
                {viewerSurface ? null : (
                    <Animated.View
                        style={[
                            styles.posterCover,
                            { backgroundColor: placeholderColor },
                            { opacity: slideMountVideo ? posterOpacity : 1 },
                        ]}
                        pointerEvents="none"
                        collapsable={false}
                    >
                        {slidePosterUri ? (
                            <Animated.Image
                                source={{ uri: slidePosterUri, cache: 'force-cache' }}
                                style={
                                    squareCrop && !feedLocksVideoToFrame
                                        ? {
                                              position: 'absolute',
                                              width: squareCrop.width,
                                              height: squareCrop.height,
                                              left: squareCrop.left,
                                              top: squareCrop.top,
                                          }
                                        : StyleSheet.absoluteFill
                                }
                                resizeMode={slideResizeMode}
                                resizeMethod={Platform.OS === 'android' ? 'scale' : undefined}
                                fadeDuration={0}
                                onLoad={(e) => {
                                    const src = e.nativeEvent.source;
                                    if (src && slideIsCurrent) {
                                        reportMeasuredSize({
                                            width: Number(src.width),
                                            height: Number(src.height),
                                        });
                                    }
                                    paintedPosterUrisRef.current.add(slidePosterUri);
                                    if (!slideIsCurrent) return;
                                    if (slidePosterUri !== activePosterUriRef.current) return;
                                    setPosterPaintedForSlide(true);
                                    markUrlLoaded(slideRawUrl);
                                    // First decode of this hold: covering may still be false
                                    // even though the opaque poster is already on screen.
                                    // After a finished reveal, covering stays false and the
                                    // fade is a no-op on an already-transparent poster.
                                    if (!posterCoveringRef.current && posterRevealAllowedRef.current) {
                                        posterCoveringRef.current = true;
                                    }
                                    if (!posterCoveringRef.current) return;
                                    fadeOutPosterCover();
                                }}
                                onError={() => {
                                    paintedPosterUrisRef.current.add(slidePosterUri);
                                    if (!slideIsCurrent) return;
                                    setPosterPaintedForSlide(true);
                                    markUrlLoaded(slideRawUrl);
                                    if (!posterCoveringRef.current && posterRevealAllowedRef.current) {
                                        posterCoveringRef.current = true;
                                    }
                                    if (!posterCoveringRef.current) return;
                                    fadeOutPosterCover();
                                }}
                            />
                        ) : null}
                    </Animated.View>
                )}

                {nativeVideo ? (
                    viewerSurface ? (
                        <View
                            style={[styles.viewerVideoClip, styles.videoTopLayer]}
                            pointerEvents={mediaPointerEvents}
                            collapsable={false}
                            renderToHardwareTextureAndroid={false}
                        >
                            {nativeVideo}
                        </View>
                    ) : Platform.OS === 'android' ? (
                        // Oppo / some OEMs: TextureView created under opacity 0 plays audio
                        // but never paints (even after opacity→1). Keep it fully opaque under
                        // the poster cover; reveal fades the poster instead.
                        <View
                            style={[
                                styles.videoClip,
                                styles.videoTopLayer,
                                { width, height: frameHeight },
                            ]}
                            pointerEvents={mediaPointerEvents}
                            collapsable={false}
                        >
                            {nativeVideo}
                        </View>
                    ) : (
                        <View
                            style={[styles.videoClip, styles.videoTopLayer]}
                            pointerEvents={mediaPointerEvents}
                            collapsable={false}
                        >
                            <Animated.View
                                style={[
                                    styles.videoClip,
                                    {
                                        opacity: videoSurfaceReady ? videoOpacity : 0,
                                    },
                                ]}
                                pointerEvents="none"
                                collapsable={false}
                            >
                                {nativeVideo}
                            </Animated.View>
                        </View>
                    )
                ) : null}
            </View>
        );
    };

    const primarySlideItem =
        activeItem ??
        (mediaUrl
            ? {
                  url: mediaUrl,
                  type: (isVideoPost(post) ? 'video' : 'image') as 'video' | 'image',
              }
            : undefined);

    const replayFeedClip = () => {
        playCountRef.current = 0;
        feedTwoPlayHoldRef.current = false;
        playbackTimeRef.current = 0;
        setFeedTwoPlayHold(false);
        resetEndFade(false);
        const player = feedVideoRef.current as (VideoRef & { resume?: () => void }) | null;
        try {
            player?.seek(0);
            player?.resume?.();
        } catch {
            /* the unpaused player starts at the seek target */
        }
        if (feedDurationRef.current > 0) {
            scheduleEndFade(feedDurationRef.current, 0);
        }
    };
    const showFeedTwoPlayOverlay = mode === 'feed' && feedTwoPlayHold && feedClipIsSettled && video;

    const inner = hasCarousel ? null : primarySlideItem ? renderSlide(primarySlideItem, 0) : null;

    const mediaBody = (
        <>
            {hasCarousel ? (
                <ScrollView
                    ref={carouselScrollRef}
                    horizontal
                    pagingEnabled
                    nestedScrollEnabled
                    directionalLockEnabled
                    showsHorizontalScrollIndicator={false}
                    decelerationRate="fast"
                    scrollEventThrottle={16}
                    onScrollBeginDrag={onCarouselScrollBeginDrag}
                    onScroll={onCarouselScroll}
                    onScrollEndDrag={onCarouselScrollEndDrag}
                    onMomentumScrollEnd={onCarouselMomentumEnd}
                    style={frameStyle}
                >
                    {carouselItems.map((item, index) => (
                        <View
                            key={`${post.id}-carousel-${index}-${item.url}`}
                            // Explicit layout box: fixed frame size (frameStyle), relative
                            // positioning and hard overflow clipping so a slide can never
                            // paint past its own page bounds. Inactive pages are inert to
                            // touch; only the active slide mounts a native surface.
                            style={[styles.mediaFrame, styles.carouselSlide, frameStyle]}
                            pointerEvents={index === currentIndex ? 'auto' : 'none'}
                        >
                            {renderSlide(item, index)}
                        </View>
                    ))}
                </ScrollView>
            ) : (
                // Single clip box — avoid nesting a second mediaFrame around the slide.
                inner
            )}
        </>
    );

    return (
        <View
            style={[
                mode === 'detail' || immediateVideoSurface ? styles.viewerFrame : styles.wrap,
                mode === 'detail' || immediateVideoSurface ? null : styles.mediaFrame,
                frameStyle,
                style,
            ]}
            collapsable={false}
            renderToHardwareTextureAndroid={false}
        >
            {feedTapCapture && hasCarousel ? (
                <GestureDetector gesture={mediaTapGesture}>
                    <View
                        style={[styles.mediaFrame, frameStyle]}
                        collapsable={false}
                    >
                        {mediaBody}
                    </View>
                </GestureDetector>
            ) : (
                mediaBody
            )}
            {mode === 'feed' &&
            Platform.OS === 'android' &&
            video &&
            !immediateVideoSurface &&
            (feedVideoMounted || feedVideoHeld) ? (
                <Animated.View
                    pointerEvents="none"
                    collapsable={false}
                    needsOffscreenAlphaCompositing
                    style={[
                        styles.feedShutterHold,
                        { opacity: posterOpacity, backgroundColor: placeholderColor },
                    ]}
                >
                    {activePosterUri ? (
                        <Animated.Image
                            source={{ uri: activePosterUri, cache: 'force-cache' }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                            fadeDuration={0}
                        />
                    ) : null}
                </Animated.View>
            ) : null}
            {expandUri ? (
                <Animated.View
                    pointerEvents="none"
                    collapsable={false}
                    needsOffscreenAlphaCompositing
                    style={[
                        StyleSheet.absoluteFill,
                        styles.expandCard,
                        {
                            opacity: expandOpacity,
                            transform: [{ translateY: expandShift }, { scale: expandScale }],
                        },
                    ]}
                >
                    <CachedImage
                        source={{ uri: expandUri }}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                    />
                </Animated.View>
            ) : null}
            {video && mode === 'feed' ? (
                <Animated.View
                    style={[styles.endFadeOverlay, { opacity: endFadeOpacity }]}
                    pointerEvents="none"
                    collapsable={false}
                    // Keep the black layer in the Android draw tree while opacity is 0 so
                    // the first frames of the outro fade are not skipped.
                    needsOffscreenAlphaCompositing
                    renderToHardwareTextureAndroid
                />
            ) : null}
            {showMediaPendingOverlay ? (
                <View style={styles.loadingOverlay} pointerEvents="none">
                    <ActivityIndicator size="small" color="rgba(255,255,255,0.85)" />
                </View>
            ) : null}
            {video ? (
                <View style={styles.captionAboveFade} pointerEvents="none">
                    <FeedVideoCaptionOverlay post={post} />
                </View>
            ) : null}
            {imageText ? (
                <View style={styles.imageTextOverlay} pointerEvents="none">
                    <Text style={styles.imageText}>{imageText}</Text>
                </View>
            ) : null}
            {stickers && stickers.length > 0 ? (
                <FeedStickerOverlays
                    stickers={stickers}
                    containerWidth={width}
                    containerHeight={frameHeight}
                />
            ) : null}
            {renderFeedTapOverlay()}
            {showFeedTwoPlayOverlay ? (
                <View style={styles.twoPlayOverlay} pointerEvents="box-none">
                    <LinearGradient
                        colors={['#22C55E', '#FFD400', '#FF4D9A']}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={styles.twoPlayCardEdge}
                    >
                    <View style={styles.twoPlayCard}>
                        <View style={styles.twoPlayStamp}>
                            <Avatar
                                src={clipAuthorAvatar(post)}
                                name={
                                    post.isReclipped && post.originalUserHandle
                                        ? post.originalUserHandle
                                        : post.userHandle || 'User'
                                }
                                size={16}
                                hideBorder
                                animate
                            />
                            <Icon name="location-outline" size={12} color="#FFFFFF" />
                            <Text style={styles.twoPlayStampText} numberOfLines={1}>
                                {clipPassportPlace(post)}
                            </Text>
                        </View>
                        <Pressable
                            style={styles.twoPlayFullScreen}
                            onPress={() => onSingleTap?.()}
                            accessibilityRole="button"
                            accessibilityLabel="Watch full screen"
                        >
                            <View style={styles.twoPlayFullScreenFill}>
                                <Icon name="expand-outline" size={15} color="#FFFFFF" />
                                <Text style={styles.twoPlayFullScreenText}>Watch Full Screen</Text>
                            </View>
                        </Pressable>
                        <Pressable
                            style={styles.twoPlayReplay}
                            onPress={replayFeedClip}
                            accessibilityRole="button"
                            accessibilityLabel="Replay clip"
                        >
                            <Icon name="refresh" size={14} color="#FFFFFF" />
                            <Text style={styles.twoPlayReplayText}>Replay Clip</Text>
                        </Pressable>
                    </View>
                    </LinearGradient>
                </View>
            ) : null}
            {mode === 'feed' && !immediateVideoSurface && !showFeedTwoPlayOverlay ? (
            <LinearGradient
                style={styles.mediaScrim}
                colors={['transparent', 'rgba(11, 14, 20, 0.90)']}
                pointerEvents="none"
            />
            ) : null}
            {video && mode === 'detail' && paused ? (
                <Pressable style={styles.playBadge} onPress={() => setPaused(false)}>
                    <Icon name="play-circle" size={64} color="rgba(255,255,255,0.95)" />
                </Pressable>
            ) : null}
            {showVideoPlayFailed ? (
                <Pressable style={styles.videoErrorOverlay} onPress={retryVideoPlayback}>
                    <Icon name="refresh-circle" size={32} color="#FFFFFF" />
                    <Text style={styles.videoErrorTitle}>Video could not play</Text>
                    <Text style={styles.videoErrorHint}>Tap to retry</Text>
                </Pressable>
            ) : null}
            {burstAt ? (
                <View style={styles.burstLayer} pointerEvents="none">
                    <FeedDoubleTapLikeBurst key={burstKey} x={burstAt.x} y={burstAt.y} />
                </View>
            ) : null}
        </View>
    );
    }),
    function feedPostMediaPropsAreEqual(prev: Props, next: Props) {
        const a = prev.post;
        const b = next.post;
        return (
            a.id === b.id &&
            a.mediaUrl === b.mediaUrl &&
            a.finalVideoUrl === b.finalVideoUrl &&
            a.mediaType === b.mediaType &&
            a.videoPosterUrl === b.videoPosterUrl &&
            a.thumbnailUrl === b.thumbnailUrl &&
            prev.width === next.width &&
            prev.height === next.height &&
            prev.mode === next.mode &&
            prev.muted === next.muted &&
            prev.isActive === next.isActive &&
            prev.immediateVideoSurface === next.immediateVideoSurface &&
            prev.suspendNativeVideo === next.suspendNativeVideo &&
            prev.holdNativeVideo === next.holdNativeVideo &&
            prev.carouselIndex === next.carouselIndex &&
            prev.onSingleTap === next.onSingleTap &&
            prev.onDoubleLike === next.onDoubleLike &&
            prev.feedTapTopInset === next.feedTapTopInset &&
            mediaItemsEqual(a.mediaItems, b.mediaItems)
        );
    },
);

export default FeedPostMedia;

const styles = StyleSheet.create({
    wrap: {
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: POSTER_FALLBACK_COLOR,
    },
    /** Strict per-slide layout box: clips every slide to its own frame. */
    carouselSlide: {
        overflow: 'hidden',
        position: 'relative',
    },
    mediaFrame: {
        overflow: 'hidden',
        backgroundColor: POSTER_FALLBACK_COLOR,
        position: 'relative',
        borderRadius: 0,
    },
    expandCard: {
        zIndex: 6,
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#111827',
        borderWidth: 2,
        borderColor: '#FFFFFF',
    },
    /** Post viewer: no overflow clip / radius — those blank TextureView on Android. */
    viewerFrame: {
        overflow: 'visible',
        backgroundColor: '#000000',
        position: 'relative',
        borderRadius: 0,
    },
    videoClip: {
        ...StyleSheet.absoluteFill,
        overflow: 'hidden',
        borderRadius: 0,
    },
    viewerVideoClip: {
        ...StyleSheet.absoluteFill,
        overflow: 'visible',
        width: '100%',
        height: '100%',
    },
    /**
     * Video layer. On iOS it sits above the poster and fades in. On Android feed the poster
     * sits above (see posterCover) so TextureView can stay fully opaque without flashing black.
     */
    videoTopLayer: {
        zIndex: Platform.OS === 'android' ? 1 : 2,
        elevation: Platform.OS === 'android' ? 1 : 0,
    },
    stillImage: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
        opacity: 1,
    },
    /** Explicit fill — Android TextureView collapses to 0×0 without width/height. */
    videoFill: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
    },
    /**
     * Poster cover. Android feed: above the TextureView until first advancing frame, then
     * faded out. iOS: under the video top layer (video fades in over it).
     */
    posterCover: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        zIndex: Platform.OS === 'android' ? 3 : 1,
        elevation: Platform.OS === 'android' ? 3 : 0,
    },
    /**
     * Outer shutter hold. Android TextureView can paint above in-frame siblings, so the
     * poster cover that hides the cold black surface lives on the card root — same
     * layering as the end-fade overlay.
     */
    feedShutterHold: {
        ...StyleSheet.absoluteFill,
        overflow: 'hidden',
        zIndex: 9,
        elevation: Platform.OS === 'android' ? 11 : 0,
    },
    /**
     * End-of-clip fade-to-black on the OUTER card (sibling of mediaBody) so Android
     * TextureView cannot composite above it. Below captions / mute / two-play controls.
     */
    endFadeOverlay: {
        ...StyleSheet.absoluteFill,
        backgroundColor: '#000000',
        zIndex: 8,
        elevation: Platform.OS === 'android' ? 10 : 0,
    },
    /** Keep on-video captions above the end fade without changing caption chrome. */
    captionAboveFade: {
        ...StyleSheet.absoluteFill,
        zIndex: 12,
        elevation: Platform.OS === 'android' ? 12 : 0,
    },
    loadingOverlay: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
        zIndex: 14,
        elevation: Platform.OS === 'android' ? 14 : 0,
    },
    twoPlayOverlay: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.42)',
        zIndex: 90,
        // Above the overlaid MP4 header so Watch Full Screen / Replay stay tappable.
        elevation: Platform.OS === 'android' ? 90 : 0,
        paddingHorizontal: 24,
    },
    twoPlayCardEdge: {
        width: 255,
        borderRadius: 22,
        padding: 1.5,
    },
    twoPlayCard: {
        borderRadius: 20.5,
        backgroundColor: '#000000',
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: 8,
    },
    twoPlayStamp: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        marginBottom: 8,
        maxWidth: '100%',
    },
    twoPlayStampText: {
        flexShrink: 1,
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 1.2,
        textTransform: 'uppercase',
    },
    twoPlayFullScreen: {
        borderRadius: 21,
        overflow: 'hidden',
    },
    twoPlayFullScreenFill: {
        height: 42,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 7,
        paddingHorizontal: 14,
        backgroundColor: '#000000',
    },
    twoPlayFullScreenText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    twoPlayReplay: {
        marginTop: 6,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 6,
        paddingHorizontal: 4,
        backgroundColor: 'transparent',
    },
    twoPlayReplayText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '500',
    },
    playBadge: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    muteButton: {
        position: 'absolute',
        right: 10,
        bottom: 10,
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        zIndex: 25,
        elevation: Platform.OS === 'android' ? 25 : 0,
    },
    mediaScrim: {
        ...FEED_CARD_MEDIA_SCRIM,
        // Above video, below end-fade / captions / controls.
        zIndex: 6,
        elevation: Platform.OS === 'android' ? 6 : 0,
    },
    videoFallback: {
        backgroundColor: '#121212',
    },
    mediaFill: {
        ...StyleSheet.absoluteFill,
    },
    textOnlyCard: {
        borderRadius: 16,
        padding: 18,
        minHeight: 120,
        justifyContent: 'center',
    },
    textOnlyBody: {
        fontWeight: '600',
        lineHeight: 22,
    },
    imageTextOverlay: {
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: 12,
        zIndex: 3,
    },
    imageText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
        textShadowColor: 'rgba(0,0,0,0.85)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 4,
    },
    videoErrorOverlay: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.55)',
        paddingHorizontal: 16,
        zIndex: 14,
    },
    burstLayer: {
        ...StyleSheet.absoluteFill,
        zIndex: 50,
        elevation: Platform.OS === 'android' ? 50 : 0,
        overflow: 'visible',
    },
    videoErrorTitle: {
        marginTop: 8,
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
        textAlign: 'center',
    },
    videoErrorHint: {
        marginTop: 4,
        color: '#D1D5DB',
        fontSize: 12,
        textAlign: 'center',
    },
});
