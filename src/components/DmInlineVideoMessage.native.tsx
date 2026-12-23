import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Video, { type OnLoadData, type OnProgressData, type VideoRef } from 'react-native-video';
import CachedImage from './CachedImage.native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ox } from '../constants/nativeOpticalScale';
import { DM_MEDIA_ASPECT_RATIO, DM_MEDIA_MAX_WIDTH, DM_MEDIA_RADIUS } from '../constants/dmMedia.native';
import { isVideoMediaUri, siblingJpegFromVideoUrl } from '../utils/postMedia';
import { useDmTapSuppressed } from './DmMessagePressable.native';
import { useGlobalVideoMuted } from '../utils/globalVideoMuteNative';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { withFeedVideoCache } from '../utils/feedVideoSourceNative';
import { androidListSafeVideoProps } from '../utils/androidSafeVideoNative';
import { loadDmVideoPoster, peekDmVideoPoster } from '../utils/dmVideoPosterNative';

type Props = {
    uri: string;
    posterUrl?: string | null;
    /** Extra poster/thumbnail candidates tried (in order) after `posterUrl`. */
    posterCandidates?: Array<string | null | undefined>;
    /** Width of the media block; height derived from the unified DM media aspect ratio. */
    width?: number;
    /**
     * Whether this message currently sits in the active message viewport. Playback is
     * auto-paused when the bubble scrolls out of view (Instagram DM parity).
     */
    isActive?: boolean;
    /**
     * When false, skip JPEG poster extraction until this bubble is in the hydrate
     * window. Defaults to `isActive` so other callers stay unchanged.
     */
    hydratePreview?: boolean;
    /**
     * Optional external full-screen target (e.g. Scenes). When omitted, the expand
     * affordance opens the built-in full-screen player instead.
     */
    onOpenFullscreen?: () => void;
};

/**
 * Inline playable glass video block for DM threads.
 *
 * Tapping the bubble (or the mini control) only ever toggles inline play/pause — it never
 * navigates. Full-screen playback is intentionally opt-in via the explicit expand button,
 * matching Instagram's DM video behaviour where immersive viewing is a deliberate action.
 */
export default function DmInlineVideoMessage({
    uri,
    posterUrl,
    posterCandidates,
    width = DM_MEDIA_MAX_WIDTH,
    isActive = true,
    hydratePreview,
    onOpenFullscreen,
}: Props) {
    const shouldHydratePreview = hydratePreview ?? isActive;
    const videoRef = useRef<VideoRef>(null);
    const fullscreenVideoRef = useRef<VideoRef>(null);
    const insets = useSafeAreaInsets();
    const suppressTap = useDmTapSuppressed();
    const fsChromeTop = Math.max(insets.top, ox(24)) + ox(28);
    const [started, setStarted] = useState(false);
    const [userPaused, setUserPaused] = useState(false);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const [posterFailed, setPosterFailed] = useState(false);
    const [builtPoster, setBuiltPoster] = useState<string | undefined>(() => peekDmVideoPoster(uri));
    const [frameReady, setFrameReady] = useState(false);
    const [duration, setDuration] = useState(0);
    const [position, setPosition] = useState(0);
    const [fullscreen, setFullscreen] = useState(false);
    const [fullscreenReady, setFullscreenReady] = useState(false);
    const [playbackMuted, togglePlaybackMuted] = useGlobalVideoMuted();
    const audible = started && !playbackMuted;
    const playbackUri = resolvePublicMediaUrl(uri) || uri;
    const videoSource = withFeedVideoCache({ uri: playbackUri });

    useEffect(() => {
        const level = audible ? 1 : 0;
        for (const ref of [videoRef, fullscreenVideoRef]) {
            const player = ref.current as (VideoRef & { setVolume?: (volume: number) => void }) | null;
            try {
                player?.setVolume?.(level);
            } catch {
                /* player released */
            }
        }
    }, [audible, fullscreen]);

    // Off-screen (scrolled away) or unfocused videos pause without losing the user's
    // play intent, so they resume automatically when the bubble returns to view.
    const effectivePaused = !started || userPaused || !isActive || fullscreen;

    const toggleInline = useCallback(() => {
        // A press-and-hold opens the action sheet; swallow the tap that follows it.
        if (suppressTap?.current) return;
        if (!started) {
            setStarted(true);
            setFullscreenReady(false);
            setLoading(true);
            setFullscreen(true);
            return;
        }
        setUserPaused((prev) => !prev);
    }, [started, suppressTap]);

    const openFullscreen = useCallback(() => {
        if (suppressTap?.current) return;
        if (onOpenFullscreen) {
            onOpenFullscreen();
            return;
        }
        setStarted(true);
        setFullscreenReady(false);
        setLoading(true);
        setFullscreen(true);
    }, [onOpenFullscreen, suppressTap]);

    const onLoad = useCallback((data: OnLoadData) => {
        setDuration(Number(data?.duration) || 0);
        setLoading(false);
    }, []);

    const onProgress = useCallback((data: OnProgressData) => {
        setPosition(Number(data?.currentTime) || 0);
    }, []);

    // Poster order: explicit prop → extra candidates → JPEG sitting next to the MP4.
    // Never accept a video/data:video URL — `<Image>` cannot decode it and would paint blank.
    const poster = [posterUrl, ...(posterCandidates ?? []), siblingJpegFromVideoUrl(playbackUri)]
        .map((candidate) => (typeof candidate === 'string' ? candidate.trim() : ''))
        .map((candidate) => (candidate ? resolvePublicMediaUrl(candidate) || candidate : ''))
        .find(
            (candidate) =>
                candidate.length > 0 &&
                !isVideoMediaUri(candidate) &&
                !/^data:video\//i.test(candidate),
        );
    const progress = duration > 0 ? Math.min(1, position / duration) : 0;

    React.useEffect(() => {
        setPosterFailed(false);
    }, [poster]);

    React.useEffect(() => {
        setBuiltPoster(peekDmVideoPoster(playbackUri));
    }, [playbackUri]);

    const storedPoster = poster && !posterFailed ? poster : undefined;
    const displayPoster = storedPoster || builtPoster;

    React.useEffect(() => {
        if (storedPoster || builtPoster || started || !shouldHydratePreview || !playbackUri) return undefined;
        let cancelled = false;
        void loadDmVideoPoster(playbackUri).then((still) => {
            if (!cancelled && still) setBuiltPoster(still);
        });
        return () => {
            cancelled = true;
        };
    }, [storedPoster, builtPoster, started, shouldHydratePreview, playbackUri]);

    if (failed) {
        return (
            <View style={[styles.frame, { width }]}>
                {displayPoster ? (
                    <CachedImage
                        source={{ uri: displayPoster }}
                        style={styles.fill}
                        onError={() => {
                            if (displayPoster === poster) setPosterFailed(true);
                            else setBuiltPoster(undefined);
                        }}
                    />
                ) : null}
                <View style={styles.centerOverlay}>
                    <Icon name="videocam-off-outline" size={ox(24)} color="#E5E7EB" />
                    <Text style={styles.failedText}>Video unavailable</Text>
                </View>
            </View>
        );
    }

    // Idle bubbles stay on a poster or extracted first frame. Mounting a paused player
    // for every visible MP4 stampedes the media host and leaves later clips queued.
    const showPosterImage = !!displayPoster && !started;
    const mountInlineVideo = started && !fullscreen;

    return (
        <View style={[styles.frame, { width }]}>
            {showPosterImage ? (
                <CachedImage
                    source={{ uri: displayPoster }}
                    style={styles.fill}
                    onError={() => {
                        if (displayPoster === poster) setPosterFailed(true);
                        else setBuiltPoster(undefined);
                    }}
                />
            ) : null}

            {mountInlineVideo ? (
                <Video
                    ref={videoRef}
                    source={videoSource}
                    style={styles.fill}
                    paused={effectivePaused}
                    muted={!audible}
                    volume={audible ? 1 : 0}
                    repeat
                    resizeMode="cover"
                    controls={false}
                    progressUpdateInterval={250}
                    playInBackground={false}
                    playWhenInactive={false}
                    {...androidListSafeVideoProps()}
                    onLoadStart={() => setLoading(true)}
                    onLoad={onLoad}
                    onReadyForDisplay={() => setFrameReady(true)}
                    onProgress={onProgress}
                    onError={() => {
                        setFailed(true);
                        setLoading(false);
                    }}
                />
            ) : null}

            {!showPosterImage && !mountInlineVideo ? (
                <View style={[styles.fill, styles.posterFallback]} pointerEvents="none" />
            ) : null}

            <TouchableOpacity activeOpacity={0.9} onPress={toggleInline} style={styles.touchLayer}>
                {loading && started ? (
                    <ActivityIndicator color="#FFFFFF" />
                ) : effectivePaused ? (
                    <View style={styles.playButton}>
                        <Icon name="play" size={ox(26)} color="#FFFFFF" />
                    </View>
                ) : null}
            </TouchableOpacity>

            {!started && duration > 0 ? (
                <View style={styles.durationBadge} pointerEvents="none">
                    <Text style={styles.durationText}>
                        {Math.floor(duration / 60)}:{`${Math.floor(duration % 60)}`.padStart(2, '0')}
                    </Text>
                </View>
            ) : null}

            {started && !loading ? (
                <View style={styles.controls} pointerEvents="box-none">
                    <TouchableOpacity
                        onPress={togglePlaybackMuted}
                        style={styles.miniButton}
                        hitSlop={8}
                        accessibilityLabel={playbackMuted ? 'Unmute video' : 'Mute video'}
                    >
                        <Icon
                            name={playbackMuted ? 'volume-mute' : 'volume-high'}
                            size={ox(14)}
                            color="#FFFFFF"
                        />
                    </TouchableOpacity>
                    <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
                    </View>
                </View>
            ) : null}

            <TouchableOpacity
                onPress={openFullscreen}
                style={styles.fullscreenButton}
                hitSlop={10}
                accessibilityLabel="Play full screen"
                accessibilityRole="button"
            >
                <Icon name="expand-outline" size={ox(16)} color="#FFFFFF" />
            </TouchableOpacity>

            <Modal
                visible={fullscreen}
                animationType="fade"
                statusBarTranslucent
                supportedOrientations={['portrait', 'landscape']}
                onRequestClose={() => {
                    setFullscreen(false);
                    setFullscreenReady(false);
                }}
            >
                <View style={styles.fsRoot}>
                    <StatusBar barStyle="light-content" backgroundColor="#000000" />
                    {fullscreen ? (
                        <Video
                            ref={fullscreenVideoRef}
                            source={videoSource}
                            style={styles.fsVideo}
                            paused={false}
                            muted={playbackMuted}
                            volume={playbackMuted ? 0 : 1}
                            repeat
                            resizeMode="contain"
                            controls={false}
                            poster={displayPoster}
                            posterResizeMode="contain"
                            playInBackground={false}
                            playWhenInactive={false}
                            onLoadStart={() => {
                                setFullscreenReady(false);
                                setLoading(true);
                            }}
                            onLoad={onLoad}
                            onReadyForDisplay={() => {
                                setFullscreenReady(true);
                                setLoading(false);
                            }}
                            onError={() => {
                                setFailed(true);
                                setLoading(false);
                                setFullscreen(false);
                            }}
                        />
                    ) : null}
                    {fullscreen && !fullscreenReady ? (
                        <View style={styles.fsLoader} pointerEvents="none">
                            {displayPoster ? (
                                <CachedImage
                                    source={{ uri: displayPoster }}
                                    style={styles.fsPoster}
                                    resizeMode="contain"
                                />
                            ) : null}
                            <ActivityIndicator color="#FFFFFF" size="large" />
                        </View>
                    ) : null}
                    <TouchableOpacity
                        style={[styles.fsMute, { top: fsChromeTop }]}
                        onPress={togglePlaybackMuted}
                        hitSlop={12}
                        accessibilityLabel={playbackMuted ? 'Unmute video' : 'Mute video'}
                        accessibilityRole="button"
                    >
                        <Icon
                            name={playbackMuted ? 'volume-mute' : 'volume-high'}
                            size={ox(22)}
                            color="#FFFFFF"
                        />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.fsClose, { top: fsChromeTop }]}
                        onPress={() => {
                            setFullscreen(false);
                            setFullscreenReady(false);
                        }}
                        hitSlop={12}
                        accessibilityLabel="Close full screen"
                        accessibilityRole="button"
                    >
                        <Icon name="close" size={ox(24)} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    frame: {
        maxWidth: '100%',
        aspectRatio: DM_MEDIA_ASPECT_RATIO,
        borderRadius: DM_MEDIA_RADIUS,
        overflow: 'hidden',
        backgroundColor: '#111111',
    },
    fill: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
    },
    posterFallback: {
        backgroundColor: 'rgba(255,255,255,0.06)',
    },
    touchLayer: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    playButton: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(24),
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    durationBadge: {
        position: 'absolute',
        right: ox(8),
        bottom: ox(8),
        paddingHorizontal: ox(7),
        paddingVertical: ox(3),
        borderRadius: ox(8),
        backgroundColor: 'rgba(0,0,0,0.62)',
    },
    durationText: {
        color: '#FFFFFF',
        fontSize: ox(11),
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    centerOverlay: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(6),
    },
    failedText: {
        color: '#E5E7EB',
        fontSize: ox(12),
        fontWeight: '600',
    },
    controls: {
        position: 'absolute',
        left: ox(8),
        right: ox(8),
        bottom: ox(8),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    miniButton: {
        width: ox(28),
        height: ox(28),
        borderRadius: ox(14),
        backgroundColor: 'rgba(0,0,0,0.5)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    progressTrack: {
        flex: 1,
        height: ox(3),
        borderRadius: ox(2),
        backgroundColor: 'rgba(255,255,255,0.3)',
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: ox(2),
        backgroundColor: '#FFFFFF',
    },
    fullscreenButton: {
        position: 'absolute',
        top: ox(8),
        right: ox(8),
        width: ox(30),
        height: ox(30),
        borderRadius: ox(15),
        backgroundColor: 'rgba(0,0,0,0.5)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    fsRoot: {
        flex: 1,
        backgroundColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    fsVideo: {
        width: '100%',
        height: '100%',
    },
    fsLoader: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#000000',
    },
    fsPoster: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
    },
    fsMute: {
        position: 'absolute',
        left: ox(16),
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    fsClose: {
        position: 'absolute',
        right: ox(16),
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
