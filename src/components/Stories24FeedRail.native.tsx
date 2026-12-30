import React, {
    forwardRef,
    useCallback,
    useEffect,
    useId,
    useImperativeHandle,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';
import {
    AccessibilityInfo,
    View,
    Text,
    ScrollView,
    TouchableOpacity,
    StyleSheet,
    Modal,
    AppState,
    useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Animated, {
    Easing,
    cancelAnimation,
    interpolate,
    runOnJS,
    useAnimatedProps,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Path, Text as SvgText, TextPath } from 'react-native-svg';
import { getFeedScrollBusy, subscribeFeedScrollBusy } from '../utils/feedScrollBusyNative';
import CachedImage from './CachedImage.native';
import StorySafeVideo from './stories/StorySafeVideo.native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import ProfileStoryRing from './ProfileStoryRing.native';
import PromotedBadge from './PromotedBadge.native';
import GazetteerMenuSheet from './GazetteerMenuSheet.native';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { storyRailLinkLabel } from '../utils/storyLinkBrand';
import { UCL_SHEET_GRADIENT, UCL_SHEET_GRADIENT_LOCATIONS } from '../theme/gazetteerAmbientNative';
import { getAvatarForHandle, setAvatarForHandle } from '../api/users';
import { useAuth } from '../context/Auth';
import type { Stories24RailItem, Stories24RailReturnPayload } from '../utils/stories24Rail';
import {
    STORIES24_ADD_YOURS_HANDLE,
    STORIES24_COLLAPSE_MS,
    STORIES24_RAIL_CARD_GAP,
    STORIES24_RAIL_MAX_CARDS,
    STORIES24_RAIL_OWN_SHORTS_PULL,
    STORIES24_RAIL_PAD,
    STORIES24_EXPAND_MS,
    isStories24AddYoursHandle,
    normalizeStories24Handle,
    orderStories24RailItems,
    pickFirstStories24RailStory,
    stories24RailCardWidth,
    stories24RailEndPadding,
    stories24RailItemIsSeen,
    stories24RailSnapInterval,
    rankStories24RailItems,
} from '../utils/stories24Rail';
import { markStoryAsViewedLocal, markStoryViewed } from '../api/stories';
import { getStoryViewedVersion, subscribeStoryViewed } from '../utils/storyViewedStore';
import {
    STORY_RING_GAP,
    STORY_RING_GAP_COLOR,
    STORY_RING_WIDTH,
} from '../utils/storyRingNative';
/** Horizontal story chip: avatar left, caption or handle on the right. */
const CARD_H = 78;
const CARD_RADIUS = 12;
const CARD_HAIRLINE_BORDER = 'rgba(255,255,255,0.12)';
const CARD_AVATAR_PHOTO = 36;
const CARD_AVATAR_RING = CARD_AVATAR_PHOTO + (STORY_RING_WIDTH + STORY_RING_GAP) * 2;
/** Own Shorts squircle card — Instagram Instants style, aligned to rail height. */
const OWN_SHORTS_CHIP = CARD_H;
const OWN_SHORTS_SQUIRCLE_RADIUS = 22;
const OWN_SHORTS_SLOT_W = OWN_SHORTS_CHIP + 2;
const OWN_SHORTS_ORBIT_INSET = 11.5;
const OWN_SHORTS_ORBIT_RADIUS = 14;
const OWN_SHORTS_ORBIT_MS = 10000;
const OWN_SHORTS_ORBIT_TEXT = 'YOUR SHORTS  •  YOUR SHORTS  •  ';
const OWN_SHORTS_BADGE_COLORS = ['#9333EA', '#DB2777'] as const;
const OWN_SHORTS_SURFACE = '#1C1C22';
const OWN_SHORTS_BORDER_WHITE = '#FFFFFF';

const AnimatedTextPath = Animated.createAnimatedComponent(TextPath);

/**
 * Two-lap clockwise rounded-square path inset inside the squircle so animating
 * `startOffset` from 0% -> 50% loops seamlessly with zero jump or edge clipping.
 */
function buildInnerSquircleOrbitPath(
    size: number,
    inset: number,
    radius: number,
): string {
    const x0 = inset;
    const y0 = inset;
    const x1 = size - inset;
    const y1 = size - inset;
    const r = Math.min(radius, (x1 - x0) / 2);
    const lap =
        `L ${(x1 - r).toFixed(2)} ${y0.toFixed(2)} ` +
        `A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${(y0 + r).toFixed(2)} ` +
        `L ${x1.toFixed(2)} ${(y1 - r).toFixed(2)} ` +
        `A ${r} ${r} 0 0 1 ${(x1 - r).toFixed(2)} ${y1.toFixed(2)} ` +
        `L ${(x0 + r).toFixed(2)} ${y1.toFixed(2)} ` +
        `A ${r} ${r} 0 0 1 ${x0.toFixed(2)} ${(y1 - r).toFixed(2)} ` +
        `L ${x0.toFixed(2)} ${(y0 + r).toFixed(2)} ` +
        `A ${r} ${r} 0 0 1 ${(x0 + r).toFixed(2)} ${y0.toFixed(2)}`;
    return `M ${(x0 + r).toFixed(2)} ${y0.toFixed(2)} ${lap} ${lap}`;
}

const OWN_SHORTS_ORBIT_PATH_D = buildInnerSquircleOrbitPath(
    OWN_SHORTS_CHIP,
    OWN_SHORTS_ORBIT_INSET,
    OWN_SHORTS_ORBIT_RADIUS,
);
/** Placeholders written when a story has no caption. Show the handle instead. */
const RAIL_CAPTION_PLACEHOLDERS = new Set(['shared a post', 'new story', 'add yours']);
/** Idle / missing poster — never the old BBB rainbow test card. */
const PREVIEW_POSTER_FALLBACK = '#121212';

/** Threads/Apple-TV shared-element morph (card ↔ fullscreen). */
const EXPAND_EASE = Easing.bezier(0.16, 1, 0.3, 1);
const COLLAPSE_EASE = Easing.bezier(0.22, 1, 0.36, 1);
const COLLAPSE_HOLD_MS = 32;

/** Champions League story card canvas — pure black → bright purple. */
const STORY_CARD_TINT = ['#000000', '#23104F'] as const;

type CardRect = { x: number; y: number; width: number; height: number };

type ExpandingStory = {
    item: Stories24RailItem;
    railHandles: string[];
    rect: CardRect;
};

function hasMorphStill(uri?: string | null): boolean {
    return typeof uri === 'string' && uri.trim().length > 0 && !uri.startsWith('#');
}

/** MP4s skip card morph — open goes straight to Stories splash; close uses scale+fade. */
function shouldScaleFadeCloseForVideo(thumb?: string | null, previewVideoUrl?: string | null): boolean {
    return !!previewVideoUrl && !hasMorphStill(thumb);
}

const VIDEO_SCALE_FADE_CLOSE_MS = 320;

export type Stories24FeedRailHandle = {
    openFirstStory: () => boolean;
};

type Props = {
    items: Stories24RailItem[];
    /** True while the initial stories rail fetch is in flight (suppresses empty-state flash). */
    loading?: boolean;
    /** When true (feed scrolling), show posters instead of playing preview MP4s. */
    previewVideosPaused?: boolean;
    onOpenStory: (item: Stories24RailItem, railHandles: string[]) => void;
    onAddYours: () => void;
    /** Empty followed-Shorts card tap — typically Discover / Search. */
    onFindPeople?: () => void;
    onScrollCardIntoView?: () => Promise<void>;
    collapsePayload?: Stories24RailReturnPayload | null;
    onCollapseHandled?: () => void;
};

function displayRailHandle(handle: string): string {
    const raw = handle.replace(/^@/, '').trim();
    if (!raw) return '';
    if (raw.includes('@')) return raw;
    return `@${raw}`;
}

function railCaption(title: string | undefined): string {
    const text = (title || '').trim();
    const linkLabel = storyRailLinkLabel(text);
    if (linkLabel) return linkLabel;
    if (!text || RAIL_CAPTION_PLACEHOLDERS.has(text.toLowerCase())) return '';
    return text;
}

function railStill(uri?: string): string | undefined {
    const raw = (uri || '').trim();
    if (!raw || raw.startsWith('#')) return undefined;
    if (/^(file:|content:|blob:|ph:)/i.test(raw)) return undefined;
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(raw)) return undefined;
    return resolvePublicMediaUrl(raw) || raw;
}

/** Inner-perimeter orbiting "YOUR SHORTS" SVG label, paused on scroll/blur/offscreen. */
function OwnShortsInnerOrbitText({ canAnimate }: { canAnimate: boolean }) {
    const reactId = useId().replace(/:/g, '');
    const pathId = `own-shorts-squircle-orbit-${reactId}`;
    const orbit = useSharedValue(0);

    useEffect(() => {
        if (!canAnimate) {
            cancelAnimation(orbit);
            return;
        }
        const cur = orbit.value % 1;
        const remainingMs = Math.max(16, Math.round((1 - cur) * OWN_SHORTS_ORBIT_MS));
        orbit.value = withSequence(
            withTiming(1, { duration: remainingMs, easing: Easing.linear }),
            withTiming(0, { duration: 0 }),
            withRepeat(
                withTiming(1, { duration: OWN_SHORTS_ORBIT_MS, easing: Easing.linear }),
                -1,
                false,
            ),
        );
        return () => {
            cancelAnimation(orbit);
        };
    }, [canAnimate, orbit]);

    const animatedProps = useAnimatedProps(() => ({
        startOffset: `${interpolate(orbit.value, [0, 1], [0, 50])}%`,
    }));

    return (
        <View
            pointerEvents="none"
            style={styles.ownShortsOrbitWrap}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <Svg
                width={OWN_SHORTS_CHIP}
                height={OWN_SHORTS_CHIP}
                viewBox={`0 0 ${OWN_SHORTS_CHIP} ${OWN_SHORTS_CHIP}`}
            >
                <Defs>
                    <Path id={pathId} d={OWN_SHORTS_ORBIT_PATH_D} />
                </Defs>
                <SvgText
                    fill="rgba(255,255,255,0.75)"
                    fontSize={8.5}
                    fontWeight="700"
                    letterSpacing={1.4}
                >
                    <AnimatedTextPath href={`#${pathId}`} animatedProps={animatedProps}>
                        {OWN_SHORTS_ORBIT_TEXT}
                    </AnimatedTextPath>
                </SvgText>
            </Svg>
        </View>
    );
}

/** Profile-header Shorts chip: dark squircle with inner orbiting text + sparkles icon. */
function OwnShortsRailChip({
    hasActiveShorts,
    morphHidden = false,
    registerCardRef,
    refHandle,
    onPress,
}: {
    hasActiveShorts: boolean;
    morphHidden?: boolean;
    registerCardRef: (handle: string, node: View | null) => void;
    refHandle: string;
    onPress: (rect: CardRect) => void;
}) {
    const chipRef = useRef<View>(null);
    const { height: windowH } = useWindowDimensions();
    const screenFocused = useIsFocused();
    const [appActive, setAppActive] = useState(AppState.currentState === 'active');
    const [feedScrolling, setFeedScrolling] = useState(() => getFeedScrollBusy());
    const [inViewport, setInViewport] = useState(true);
    const [reduceMotion, setReduceMotion] = useState(false);

    useEffect(() => {
        const sub = AppState.addEventListener('change', (next) => {
            setAppActive(next === 'active');
        });
        return () => sub.remove();
    }, []);

    useEffect(() => {
        return subscribeFeedScrollBusy((busy) => {
            setFeedScrolling(busy);
        });
    }, []);

    useEffect(() => {
        let cancelled = false;
        AccessibilityInfo.isReduceMotionEnabled()
            .then((enabled) => {
                if (!cancelled) setReduceMotion(Boolean(enabled));
            })
            .catch(() => {});
        const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
            setReduceMotion(Boolean(enabled));
        });
        return () => {
            cancelled = true;
            sub?.remove?.();
        };
    }, []);

    // Re-check viewport visibility once scroll settles so off-screen rails stay idle.
    useEffect(() => {
        if (!screenFocused || !appActive || feedScrolling) return;
        let cancelled = false;
        const node = chipRef.current;
        if (!node) return;
        node.measureInWindow((_x, y, _w, h) => {
            if (cancelled) return;
            if (h <= 0) {
                setInViewport(true);
                return;
            }
            setInViewport(y + h > 0 && y < windowH);
        });
        return () => {
            cancelled = true;
        };
    }, [screenFocused, appActive, feedScrolling, windowH]);

    const canAnimateOrbit =
        screenFocused && appActive && !feedScrolling && inViewport && !reduceMotion && !morphHidden;

    const measureAndPress = () => {
        const fallback: CardRect = {
            x: 0,
            y: 0,
            width: OWN_SHORTS_CHIP,
            height: OWN_SHORTS_CHIP,
        };
        const node = chipRef.current;
        if (!node) {
            onPress(fallback);
            return;
        }
        let settled = false;
        const settle = (rect: CardRect) => {
            if (settled) return;
            settled = true;
            onPress(rect);
        };
        node.measureInWindow((x, y, width, height) => {
            if (width < 8 || height < 8) {
                settle(fallback);
                return;
            }
            settle({ x, y, width, height });
        });
        setTimeout(() => settle(fallback), 64);
    };

    const setChipRef = (node: View | null) => {
        (chipRef as React.MutableRefObject<View | null>).current = node;
        registerCardRef(refHandle, node);
    };

    return (
        <View
            ref={setChipRef}
            collapsable={false}
            style={[styles.ownShortsSlot, morphHidden ? styles.cardMorphHidden : null]}
        >
            <TouchableOpacity
                onPress={measureAndPress}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="Your Shorts"
                style={styles.ownShortsBtn}
            >
                <View style={styles.ownShortsSquircleWrap}>
                    <View style={hasActiveShorts ? styles.ownShortsRing : styles.ownShortsGlass}>
                        <Icon name="sparkles-outline" size={22} color="#FFFFFF" />
                    </View>
                    <OwnShortsInnerOrbitText canAnimate={canAnimateOrbit} />
                    <LinearGradient
                        colors={[...OWN_SHORTS_BADGE_COLORS]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.ownShortsBadge}
                        pointerEvents="none"
                    >
                        <Icon name="add" size={12} color="#FFFFFF" />
                    </LinearGradient>
                </View>
            </TouchableOpacity>
        </View>
    );
}

function StoryCard({
    item,
    cardWidth,
    onPress,
    registerCardRef,
    /** Hide while the shared-element clone is flying (avoids double-image ghost). */
    morphHidden = false,
}: {
    item: Stories24RailItem;
    cardWidth: number;
    /** 0-based story index; the card paints `index + 1`. Null/omit for Add yours. */
    index?: number | null;
    onPress: (rect: CardRect) => void;
    registerCardRef: (handle: string, node: View | null) => void;
    playPreviewVideo?: boolean;
    previewVideosPaused?: boolean;
    morphHidden?: boolean;
}) {
    const cardRef = useRef<View>(null);
    const { user } = useAuth();
    const handleKey = normalizeStories24Handle(item.handle);
    const displayHandle = displayRailHandle(item.handle);
    const isOwnStory =
        !!user?.handle && normalizeStories24Handle(user.handle) === handleKey;
    useEffect(() => {
        if (isOwnStory && user?.handle && user.avatarUrl) {
            setAvatarForHandle(user.handle, user.avatarUrl);
        }
    }, [isOwnStory, user?.handle, user?.avatarUrl]);
    // Own stories must match Passport / feed header: Auth avatar wins over stale API
    // `avatar_url` (and over mock getAvatarForHandle Unsplash seeds).
    const avatarSrc = isOwnStory
        ? user?.avatarUrl || item.avatarUrl || getAvatarForHandle(item.handle)
        : item.avatarUrl || getAvatarForHandle(item.handle);
    useSyncExternalStore(subscribeStoryViewed, getStoryViewedVersion);
    const hasViewed = stories24RailItemIsSeen(item);

    const measureAndPress = () => {
        const fallback: CardRect = { x: 0, y: 0, width: cardWidth, height: CARD_H };
        const node = cardRef.current;
        if (!node) {
            onPress(fallback);
            return;
        }
        let settled = false;
        const settle = (rect: CardRect) => {
            if (settled) return;
            settled = true;
            onPress(rect);
        };
        node.measureInWindow((x, y, width, height) => {
            if (width < 8 || height < 8) {
                settle(fallback);
                return;
            }
            settle({ x, y, width, height });
        });
        // Android can drop measureInWindow after rail remount (e.g. post share refresh).
        setTimeout(() => settle(fallback), 64);
    };

    const setCardRef = (node: View | null) => {
        (cardRef as React.MutableRefObject<View | null>).current = node;
        registerCardRef(handleKey, node);
    };

    const caption = railCaption(item.title);
    const cardLabel = caption || displayHandle;
    const isPromoted = item.sponsored === true || Number(item.boostId) > 0;
    // Organic meta still needs a caption; Promoted always shows via PromotedBadge.
    const cardMeta = !isPromoted && caption ? item.subtitle || displayHandle : '';
    const stillUri = railStill(item.thumb);
    const previewVideoUri = String(item.previewVideoUrl || '').trim() || undefined;
    const [stillFailed, setStillFailed] = React.useState(false);
    React.useEffect(() => {
        setStillFailed(false);
    }, [stillUri]);
    const showStill = !!stillUri && !stillFailed;
    const avatarName = displayHandle.replace(/^@/, '').split('@')[0] || 'User';

    return (
        <View ref={setCardRef} collapsable={false} style={morphHidden ? styles.cardMorphHidden : undefined}>
            <View style={[styles.cardFrame, { width: cardWidth }]}>
            <TouchableOpacity
                style={styles.card}
                onPress={measureAndPress}
                activeOpacity={0.9}
            >
                <LinearGradient
                    colors={[...UCL_SHEET_GRADIENT]}
                    locations={[...UCL_SHEET_GRADIENT_LOCATIONS]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                />
                {showStill ? (
                    <CachedImage
                        source={{ uri: stillUri }}
                        style={styles.cardWash}
                        resizeMode="cover"
                        pointerEvents="none"
                        onError={() => setStillFailed(true)}
                    />
                ) : previewVideoUri ? (
                    <StorySafeVideo
                        source={{ uri: previewVideoUri }}
                        style={StyleSheet.absoluteFill}
                        muted
                        repeat={false}
                        paused
                        resizeMode="cover"
                    />
                ) : item.coverColors && item.coverColors.length >= 2 ? (
                    <LinearGradient
                        colors={[item.coverColors[0], item.coverColors[item.coverColors.length - 1]]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={StyleSheet.absoluteFill}
                        pointerEvents="none"
                    />
                ) : null}
                <LinearGradient
                    colors={['rgba(0,0,0,0.78)', 'rgba(0,0,0,0.46)', 'rgba(0,0,0,0.16)']}
                    locations={[0, 0.52, 1]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                    pointerEvents="none"
                />
                <ProfileStoryRing
                    size={CARD_AVATAR_RING}
                    src={avatarSrc}
                    name={avatarName}
                    ring={hasViewed ? 'seen' : 'unseen'}
                    gapColor={STORY_RING_GAP_COLOR}
                />
                <View style={[styles.cardCopy, !caption ? styles.cardCopyHandleOnly : null]}>
                    <Text style={styles.cardLabel} numberOfLines={2} ellipsizeMode="tail">
                        {cardLabel}
                    </Text>
                    {isPromoted ? (
                        <View style={styles.cardPromotedWrap}>
                            <PromotedBadge />
                        </View>
                    ) : cardMeta ? (
                        <Text style={styles.cardMeta} numberOfLines={1} ellipsizeMode="tail">
                            {cardMeta}
                        </Text>
                    ) : null}
                </View>
            </TouchableOpacity>
            </View>
        </View>
    );
}

function Stories24ExpandOverlay({
    expanding,
    onFinished,
    onMorphStarted,
}: {
    expanding: ExpandingStory;
    onFinished: () => void;
    onMorphStarted: () => void;
}) {
    const { width: screenW, height: screenH } = useWindowDimensions();
    const { rect, item } = expanding;
    const progress = useSharedValue(0);
    const oX = useSharedValue(rect.x);
    const oY = useSharedValue(rect.y);
    const oW = useSharedValue(rect.width);
    const oH = useSharedValue(rect.height);
    const screenWSv = useSharedValue(screenW);
    const screenHSv = useSharedValue(screenH);
    const finishedRef = useRef(false);

    const finish = useCallback(() => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        onFinished();
    }, [onFinished]);

    useEffect(() => {
        finishedRef.current = false;
        oX.value = rect.x;
        oY.value = rect.y;
        oW.value = Math.max(1, rect.width);
        oH.value = Math.max(1, rect.height);
        screenWSv.value = screenW;
        screenHSv.value = screenH;
        cancelAnimation(progress);
        progress.value = 0;
        onMorphStarted();
        progress.value = withTiming(
            1,
            { duration: STORIES24_EXPAND_MS, easing: EXPAND_EASE },
            (ok) => {
                runOnJS(finish)();
                void ok;
            },
        );
        const fallback = setTimeout(finish, STORIES24_EXPAND_MS + 100);
        return () => {
            clearTimeout(fallback);
            cancelAnimation(progress);
            finish();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expanding]);

    const shellStyle = useAnimatedStyle(() => {
        const p = progress.value;
        return {
            position: 'absolute' as const,
            left: interpolate(p, [0, 1], [oX.value, 0]),
            top: interpolate(p, [0, 1], [oY.value, 0]),
            width: interpolate(p, [0, 1], [oW.value, screenWSv.value]),
            height: interpolate(p, [0, 1], [oH.value, screenHSv.value]),
            borderRadius: interpolate(p, [0, 1], [CARD_RADIUS, 0]),
            overflow: 'hidden' as const,
            shadowOpacity: interpolate(p, [0, 0.4, 1], [0.25, 0.55, 0]),
            shadowRadius: interpolate(p, [0, 0.4, 1], [12, 36, 0]),
            elevation: interpolate(p, [0, 0.45, 1], [8, 28, 0]),
        };
    });

    const backdropStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 0.15, 1], [0, 0.55, 1]),
    }));

    const veilStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 0.65, 1], [0.22, 0.1, 0]),
    }));

    const stillUri = hasMorphStill(item.thumb) ? item.thumb : undefined;

    return (
        <Modal visible transparent animationType="none" statusBarTranslucent>
            <View style={styles.expandModalRoot} pointerEvents="none">
                <Animated.View style={[styles.expandBackdrop, backdropStyle]} />
                <Animated.View style={[styles.expandCard, shellStyle]}>
                    <LinearGradient
                        colors={[...STORY_CARD_TINT]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={StyleSheet.absoluteFill}
                    />
                    {stillUri ? (
                        <CachedImage source={{ uri: stillUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    ) : item.coverColors && item.coverColors.length >= 2 ? (
                        <LinearGradient
                            colors={[item.coverColors[0], item.coverColors[item.coverColors.length - 1]]}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={StyleSheet.absoluteFill}
                        />
                    ) : (
                        <View style={[StyleSheet.absoluteFill, { backgroundColor: PREVIEW_POSTER_FALLBACK }]} />
                    )}
                    <Animated.View style={[styles.expandDim, veilStyle]} />
                </Animated.View>
            </View>
        </Modal>
    );
}

function Stories24CollapseOverlay({
    payload,
    targetRect,
    onFinished,
    onMorphStarted,
}: {
    payload: Stories24RailReturnPayload;
    targetRect: CardRect;
    onFinished: () => void;
    onMorphStarted: () => void;
}) {
    const { width: screenW, height: screenH } = useWindowDimensions();
    const fadeMode = shouldScaleFadeCloseForVideo(payload.previewThumb, payload.previewVideoUrl);
    const fadeModeSv = useSharedValue(fadeMode ? 1 : 0);
    const progress = useSharedValue(0);
    const tX = useSharedValue(targetRect.x);
    const tY = useSharedValue(targetRect.y);
    const tW = useSharedValue(Math.max(1, targetRect.width));
    const tH = useSharedValue(Math.max(1, targetRect.height));
    const screenWSv = useSharedValue(screenW);
    const screenHSv = useSharedValue(screenH);
    const finishedRef = useRef(false);
    const onFinishedRef = useRef(onFinished);
    onFinishedRef.current = onFinished;
    const duration = fadeMode ? VIDEO_SCALE_FADE_CLOSE_MS : STORIES24_COLLAPSE_MS;

    const finish = useCallback(() => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        onFinishedRef.current();
    }, []);

    useEffect(() => {
        finishedRef.current = false;
        fadeModeSv.value = fadeMode ? 1 : 0;
        cancelAnimation(progress);
        progress.value = 0;
        onMorphStarted();

        let shrinkTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
            shrinkTimer = null;
            progress.value = withTiming(
                1,
                { duration, easing: COLLAPSE_EASE },
                (ok) => {
                    if (ok) runOnJS(finish)();
                },
            );
        }, COLLAPSE_HOLD_MS);

        const fallback = setTimeout(finish, COLLAPSE_HOLD_MS + duration + 120);
        return () => {
            if (shrinkTimer) clearTimeout(shrinkTimer);
            clearTimeout(fallback);
            cancelAnimation(progress);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const shellStyle = useAnimatedStyle(() => {
        const p = progress.value;
        if (fadeModeSv.value === 1) {
            // Scale + fade toward center (Instagram-style dismiss) — no stretch into the rail tile.
            const scale = interpolate(p, [0, 1], [1, 0.86]);
            return {
                position: 'absolute' as const,
                left: 0,
                top: 0,
                width: screenWSv.value,
                height: screenHSv.value,
                borderRadius: interpolate(p, [0, 1], [0, 28]),
                overflow: 'hidden' as const,
                opacity: interpolate(p, [0, 0.45, 1], [1, 0.75, 0]),
                transform: [{ scale }],
            };
        }
        return {
            position: 'absolute' as const,
            left: interpolate(p, [0, 1], [0, tX.value]),
            top: interpolate(p, [0, 1], [0, tY.value]),
            width: interpolate(p, [0, 1], [screenWSv.value, tW.value]),
            height: interpolate(p, [0, 1], [screenHSv.value, tH.value]),
            borderRadius: interpolate(p, [0, 1], [0, CARD_RADIUS]),
            overflow: 'hidden' as const,
            shadowOpacity: interpolate(p, [0, 0.55, 1], [0, 0.5, 0.2]),
            shadowRadius: interpolate(p, [0, 0.55, 1], [0, 32, 10]),
            elevation: interpolate(p, [0, 0.5, 1], [0, 26, 6]),
        };
    });

    const backdropStyle = useAnimatedStyle(() => ({
        opacity:
            fadeModeSv.value === 1
                ? interpolate(progress.value, [0, 0.35, 1], [1, 0.55, 0])
                : interpolate(progress.value, [0, 0.72, 1], [1, 0.88, 0]),
    }));

    const veilStyle = useAnimatedStyle(() => ({
        opacity:
            fadeModeSv.value === 1
                ? 0
                : interpolate(progress.value, [0, 0.55, 1], [0, 0.08, 0.16]),
    }));

    const stillUri = hasMorphStill(payload.previewThumb) ? payload.previewThumb : undefined;

    return (
        <Modal visible transparent animationType="none" statusBarTranslucent>
            <View style={styles.collapseModalRoot} pointerEvents="none">
                <Animated.View style={[styles.expandBackdrop, backdropStyle]} />
                <Animated.View style={[styles.expandCard, shellStyle]}>
                    {fadeMode ? (
                        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]} />
                    ) : (
                        <>
                            <LinearGradient
                                colors={[...STORY_CARD_TINT]}
                                start={{ x: 0.5, y: 0 }}
                                end={{ x: 0.5, y: 1 }}
                                style={StyleSheet.absoluteFill}
                            />
                            {stillUri ? (
                                <CachedImage
                                    source={{ uri: stillUri }}
                                    style={StyleSheet.absoluteFill}
                                    resizeMode="cover"
                                />
                            ) : (
                                <View
                                    style={[
                                        StyleSheet.absoluteFill,
                                        { backgroundColor: PREVIEW_POSTER_FALLBACK },
                                    ]}
                                />
                            )}
                            <Animated.View style={[styles.collapseVeil, veilStyle]} />
                        </>
                    )}
                </Animated.View>
            </View>
        </Modal>
    );
}

function FollowedShortsEmptyCard({
    onPress,
    pullTowardOwnShorts = false,
}: {
    onPress?: () => void;
    pullTowardOwnShorts?: boolean;
}) {
    const body = (
        <View style={styles.emptyFollowedCard}>
            <View style={styles.emptyFollowedIconWrap}>
                <Icon name="people-outline" size={15} color="rgba(255, 255, 255, 0.72)" />
            </View>
            <View style={styles.emptyFollowedTextCol}>
                <Text
                    style={styles.emptyFollowedTitle}
                    numberOfLines={2}
                    ellipsizeMode="tail"
                >
                    Shorts from people you follow appear here
                </Text>
                <Text
                    style={styles.emptyFollowedSubtitle}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                >
                    New clips will show up here
                </Text>
            </View>
        </View>
    );
    const wrapStyle = [
        styles.emptyFollowedWrap,
        pullTowardOwnShorts ? styles.afterOwnShorts : null,
    ];
    if (!onPress) {
        return <View style={wrapStyle}>{body}</View>;
    }
    return (
        <TouchableOpacity
            style={wrapStyle}
            onPress={onPress}
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel="Shorts from people you follow appear here. New clips will show up here."
        >
            {body}
        </TouchableOpacity>
    );
}

const Stories24FeedRail = forwardRef<Stories24FeedRailHandle, Props>(function Stories24FeedRail(
    {
        items,
        loading = false,
        previewVideosPaused = false,
        onOpenStory,
        onAddYours,
        onFindPeople,
        onScrollCardIntoView,
        collapsePayload,
        onCollapseHandled,
    },
    ref,
) {
    const { user } = useAuth();
    const { width: screenW } = useWindowDimensions();
    const cardW = stories24RailCardWidth(screenW, OWN_SHORTS_SLOT_W + STORIES24_RAIL_OWN_SHORTS_PULL);
    const snapInterval = stories24RailSnapInterval(cardW);
    const railEndPad = stories24RailEndPadding(
        screenW,
        cardW,
        OWN_SHORTS_SLOT_W + STORIES24_RAIL_OWN_SHORTS_PULL,
    );
    const viewedVersion = useSyncExternalStore(subscribeStoryViewed, getStoryViewedVersion);
    const orderedItems = useMemo(
        () => orderStories24RailItems(items, user?.handle),
        [items, user?.handle, viewedVersion],
    );
    const [expanding, setExpanding] = useState<ExpandingStory | null>(null);
    const [expandHideSource, setExpandHideSource] = useState(false);
    const [collapseHideSource, setCollapseHideSource] = useState(false);
    const [railScrolling, setRailScrolling] = useState(false);
    const [appActive, setAppActive] = useState(AppState.currentState === 'active');
    const [collapsing, setCollapsing] = useState<{
        payload: Stories24RailReturnPayload;
        rect: CardRect;
    } | null>(null);
    const expandingRef = useRef<ExpandingStory | null>(null);
    const cardRefs = useRef<Record<string, View | null>>({});
    /** Last card rect used to open a story — Android collapse fallback when measure fails. */
    const lastOpenRectByHandleRef = useRef<Record<string, CardRect>>({});
    const [ownShortsMenuOpen, setOwnShortsMenuOpen] = useState(false);
    const ownShortsPressRectRef = useRef<CardRect | null>(null);

    useEffect(() => {
        const sub = AppState.addEventListener('change', (next) => {
            setAppActive(next === 'active');
        });
        return () => sub.remove();
    }, []);
    /** Prevents collapse restart when feed/items refresh mid-animation. */
    const collapseSessionRef = useRef<string | null>(null);
    const onCollapseHandledRef = useRef(onCollapseHandled);
    const onScrollCardIntoViewRef = useRef(onScrollCardIntoView);
    onCollapseHandledRef.current = onCollapseHandled;
    onScrollCardIntoViewRef.current = onScrollCardIntoView;
    expandingRef.current = expanding;

    const registerCardRef = React.useCallback((handle: string, node: View | null) => {
        cardRefs.current[handle] = node;
    }, []);

    const markRailItemSeen = useCallback(
        (item: Stories24RailItem) => {
            const ids =
                item.storyIds && item.storyIds.length > 0
                    ? item.storyIds
                    : item.storyId
                      ? [item.storyId]
                      : [];
            if (ids.length === 0) {
                markStoryAsViewedLocal('', item.handle);
                return;
            }
            ids.forEach((id) => markStoryAsViewedLocal(id, item.handle));
            const viewerId = user?.id;
            const viewerHandle = user?.handle;
            if (viewerId) {
                ids.forEach((id) => {
                    void markStoryViewed(id, viewerId, viewerHandle).catch(() => {});
                });
            }
        },
        [user?.id, user?.handle],
    );

    useEffect(() => {
        if (!collapsePayload) {
            collapseSessionRef.current = null;
            return;
        }

        const handleKey = normalizeStories24Handle(collapsePayload.handle);
        const sessionKey = `${handleKey}:${collapsePayload.previewThumb || ''}:${collapsePayload.previewVideoUrl || ''}`;
        if (collapseSessionRef.current === sessionKey) {
            return;
        }

        const hasCard = items.some((item) => normalizeStories24Handle(item.handle) === handleKey);
        if (!hasCard) {
            onCollapseHandledRef.current?.();
            return;
        }

        // MP4 closes animate on StoriesScreen itself — don't run a second feed morph.
        if (shouldScaleFadeCloseForVideo(collapsePayload.previewThumb, collapsePayload.previewVideoUrl)) {
            onCollapseHandledRef.current?.();
            return;
        }

        collapseSessionRef.current = sessionKey;

        let cancelled = false;
        let frameId = 0;
        let measureAttempts = 0;
        const maxMeasureAttempts = 18;

        const startCollapse = (rect: CardRect) => {
            if (cancelled) return;
            lastOpenRectByHandleRef.current[handleKey] = rect;
            // Fade close keeps the card visible under the dim; still morph hides the source tile.
            const fadeClose = shouldScaleFadeCloseForVideo(
                collapsePayload.previewThumb,
                collapsePayload.previewVideoUrl,
            );
            setCollapseHideSource(!fadeClose);
            setCollapsing({ payload: collapsePayload, rect });
        };

        const finishWithoutAnimation = () => {
            if (cancelled) return;
            onCollapseHandledRef.current?.();
        };

        const measureCard = () => {
            if (cancelled) return;
            measureAttempts += 1;
            if (measureAttempts > maxMeasureAttempts) {
                // Last resort only — open-time rect may be wrong after feed scroll restore.
                const cached = lastOpenRectByHandleRef.current[handleKey];
                if (cached && cached.width > 8 && cached.height > 8) {
                    startCollapse(cached);
                    return;
                }
                finishWithoutAnimation();
                return;
            }
            const node = cardRefs.current[handleKey];
            if (!node) {
                frameId = requestAnimationFrame(measureCard);
                return;
            }
            node.measureInWindow((x, y, width, height) => {
                if (cancelled) return;
                if (width < 8 || height < 8) {
                    frameId = requestAnimationFrame(measureCard);
                    return;
                }
                startCollapse({ x, y, width, height });
            });
        };

        // Always scroll the rail into view, then remeasure — never shrink to a stale open rect.
        void onScrollCardIntoViewRef.current?.()
            .catch(() => {})
            .finally(() => {
                if (cancelled) return;
                frameId = requestAnimationFrame(() => {
                    frameId = requestAnimationFrame(measureCard);
                });
            });

        return () => {
            cancelled = true;
            cancelAnimationFrame(frameId);
        };
        // Only re-enter when a new collapse payload arrives — not when items/callbacks churn.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [collapsePayload]);

    const viewerHandleKey = normalizeStories24Handle(user?.handle || '');

    const railHandles = useMemo(
        () => orderedItems.map((i) => i.handle).filter((h) => h && h !== STORIES24_ADD_YOURS_HANDLE),
        [orderedItems],
    );

    const ownStoryItem = useMemo(
        () =>
            viewerHandleKey
                ? orderedItems.find(
                      (item) => normalizeStories24Handle(item.handle) === viewerHandleKey,
                  ) ?? null
                : null,
        [orderedItems, viewerHandleKey],
    );
    const hasOwnActiveShorts = !!ownStoryItem;
    const ownShortsRefHandle = ownStoryItem?.handle || STORIES24_ADD_YOURS_HANDLE;

    // Rail render only: followed accounts 1–10. Own Shorts uses the circular chip at the start.
    // `railHandles` above stays uncapped so View all / fullscreen keep people past rank 10.
    const displayCards = useMemo(
        () =>
            rankStories24RailItems(orderedItems).filter(({ item }) => {
                if (isStories24AddYoursHandle(item.handle)) return false;
                if (
                    viewerHandleKey &&
                    normalizeStories24Handle(item.handle) === viewerHandleKey
                ) {
                    return false;
                }
                return true;
            }),
        [orderedItems, viewerHandleKey],
    );
    const hasMoreStories = useMemo(
        () =>
            orderedItems.filter((item) => {
                if (isStories24AddYoursHandle(item.handle)) return false;
                if (
                    viewerHandleKey &&
                    normalizeStories24Handle(item.handle) === viewerHandleKey
                ) {
                    return false;
                }
                return true;
            }).length > STORIES24_RAIL_MAX_CARDS,
        [orderedItems, viewerHandleKey],
    );
    const firstStoryPreviewHandle = useMemo(
        () =>
            orderedItems.find((i) => {
                if (isStories24AddYoursHandle(i.handle)) return false;
                if (viewerHandleKey && normalizeStories24Handle(i.handle) === viewerHandleKey) {
                    return false;
                }
                return true;
            })?.handle ?? null,
        [orderedItems, viewerHandleKey],
    );

    const previewsPaused = previewVideosPaused || railScrolling || !appActive;

    const openFirstStoryFromRail = React.useCallback(() => {
        const first = pickFirstStories24RailStory(orderedItems);
        if (!first || isStories24AddYoursHandle(first.handle)) {
            return false;
        }
        markRailItemSeen(first);
        onOpenStory(first, railHandles);
        return true;
    }, [orderedItems, onOpenStory, railHandles, markRailItemSeen]);

    useImperativeHandle(ref, () => ({ openFirstStory: openFirstStoryFromRail }), [openFirstStoryFromRail]);

    if (items.length === 0 || (displayCards.length === 0 && !hasOwnActiveShorts)) return null;

    const handleStoryCardPress = (item: Stories24RailItem, _rect: CardRect) => {
        markRailItemSeen(item);
        onOpenStory(item, railHandles);
    };

    const handleOwnShortsPress = (rect: CardRect) => {
        ownShortsPressRectRef.current = rect;
        setOwnShortsMenuOpen(true);
    };

    const viewOwnShorts = () => {
        if (!ownStoryItem) return;
        const rect = ownShortsPressRectRef.current || {
            x: 0,
            y: 0,
            width: OWN_SHORTS_CHIP,
            height: OWN_SHORTS_CHIP,
        };
        handleStoryCardPress(ownStoryItem, rect);
    };

    const openViewAll = () => {
        const stories = orderedItems.filter((item) => {
            if (isStories24AddYoursHandle(item.handle)) return false;
            if (viewerHandleKey && normalizeStories24Handle(item.handle) === viewerHandleKey) {
                return false;
            }
            return true;
        });
        const next = stories[STORIES24_RAIL_MAX_CARDS] || stories[0];
        if (!next) return;
        handleStoryCardPress(next, { x: 0, y: 0, width: cardW, height: CARD_H });
    };

    const finishExpand = () => {
        const current = expandingRef.current;
        if (!current) return;
        // Open Stories under the morph, then drop the overlay after paint (avoids feed flash).
        onOpenStory(current.item, current.railHandles);
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                setExpanding((prev) => (prev === current || prev?.item.handle === current.item.handle ? null : prev));
                setExpandHideSource(false);
            });
        });
    };

    const ownShortsMorphHidden =
        (!!expanding &&
            expandHideSource &&
            normalizeStories24Handle(expanding.item.handle) ===
                normalizeStories24Handle(ownShortsRefHandle)) ||
        (!!collapsing &&
            collapseHideSource &&
            normalizeStories24Handle(collapsing.payload.handle) ===
                normalizeStories24Handle(ownShortsRefHandle));

    return (
        <View collapsable={false} style={styles.root}>
            <GazetteerMenuSheet
                visible={ownShortsMenuOpen}
                tone="shorts"
                title="Your Shorts"
                subtitle="View what you posted, or add a new one."
                cancelLabel="Cancel"
                onDismiss={() => setOwnShortsMenuOpen(false)}
                options={[
                    {
                        label: 'View',
                        icon: 'eye-outline',
                        onPress: viewOwnShorts,
                    },
                    {
                        label: 'Add',
                        icon: 'add-circle-outline',
                        onPress: onAddYours,
                    },
                ]}
            />
            {displayCards.length === 0 ? (
                <View style={styles.emptyRailRow}>
                    <OwnShortsRailChip
                        hasActiveShorts={hasOwnActiveShorts}
                        morphHidden={ownShortsMorphHidden}
                        registerCardRef={registerCardRef}
                        refHandle={ownShortsRefHandle}
                        onPress={handleOwnShortsPress}
                    />
                    {!loading ? (
                        <FollowedShortsEmptyCard
                            pullTowardOwnShorts
                            onPress={onFindPeople}
                        />
                    ) : null}
                </View>
            ) : (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={[styles.scrollContent, { paddingRight: railEndPad }]}
                    snapToInterval={snapInterval}
                    decelerationRate="fast"
                    disableIntervalMomentum
                    onScrollBeginDrag={() => setRailScrolling(true)}
                    onScrollEndDrag={() => setRailScrolling(false)}
                    onMomentumScrollEnd={() => setRailScrolling(false)}
                >
                    <OwnShortsRailChip
                        hasActiveShorts={hasOwnActiveShorts}
                        morphHidden={ownShortsMorphHidden}
                        registerCardRef={registerCardRef}
                        refHandle={ownShortsRefHandle}
                        onPress={handleOwnShortsPress}
                    />
                    {displayCards.map(({ item }, index) => {
                    const handleKey = normalizeStories24Handle(item.handle);
                    // Keep the source card visible until the morph clone has a paintable frame.
                    const morphHidden =
                        (!!expanding &&
                            expandHideSource &&
                            normalizeStories24Handle(expanding.item.handle) === handleKey) ||
                        (!!collapsing &&
                            collapseHideSource &&
                            normalizeStories24Handle(collapsing.payload.handle) === handleKey);
                    return (
                        <View
                            key={item.handle}
                            style={[styles.cardWithRank, index === 0 ? styles.afterOwnShorts : null]}
                        >
                            <StoryCard
                                item={item}
                                cardWidth={cardW}
                                registerCardRef={registerCardRef}
                                morphHidden={morphHidden}
                                playPreviewVideo={
                                    !!item.previewVideoUrl && item.handle === firstStoryPreviewHandle
                                }
                                previewVideosPaused={previewsPaused || morphHidden}
                                onPress={(rect) => handleStoryCardPress(item, rect)}
                            />
                        </View>
                    );
                })}
                {hasMoreStories ? (
                    <View style={styles.cardWithRank}>
                        <View style={[styles.cardFrame, { width: cardW }]}>
                        <TouchableOpacity
                            style={styles.card}
                            onPress={openViewAll}
                            activeOpacity={0.9}
                            accessibilityRole="button"
                            accessibilityLabel="View all stories"
                        >
                            <LinearGradient
                                colors={[...UCL_SHEET_GRADIENT]}
                                locations={[...UCL_SHEET_GRADIENT_LOCATIONS]}
                                start={{ x: 0, y: 0.5 }}
                                end={{ x: 1, y: 0.5 }}
                                style={StyleSheet.absoluteFill}
                            />
                            <Text style={styles.viewAllLabel}>View all</Text>
                        </TouchableOpacity>
                        </View>
                    </View>
                ) : null}
                </ScrollView>
            )}
            {expanding ? (
                <Stories24ExpandOverlay
                    key={`expand-${normalizeStories24Handle(expanding.item.handle)}`}
                    expanding={expanding}
                    onMorphStarted={() => setExpandHideSource(true)}
                    onFinished={finishExpand}
                />
            ) : null}
            {collapsing ? (
                <Stories24CollapseOverlay
                    key={`collapse-${normalizeStories24Handle(collapsing.payload.handle)}-${collapsing.payload.previewThumb || collapsing.payload.previewVideoUrl || 'x'}`}
                    payload={collapsing.payload}
                    targetRect={collapsing.rect}
                    onMorphStarted={() => setCollapseHideSource(true)}
                    onFinished={() => {
                        setCollapsing(null);
                        setCollapseHideSource(false);
                        collapseSessionRef.current = null;
                        onCollapseHandledRef.current?.();
                    }}
                />
            ) : null}
        </View>
    );
});

export default Stories24FeedRail;

const styles = StyleSheet.create({
    root: {
        paddingVertical: 4,
    },
    scrollContent: {
        paddingLeft: STORIES24_RAIL_PAD,
        paddingTop: 4,
        gap: STORIES24_RAIL_CARD_GAP,
        columnGap: STORIES24_RAIL_CARD_GAP,
        alignItems: 'center',
        overflow: 'visible',
    },
    emptyRailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: STORIES24_RAIL_PAD,
        paddingTop: 4,
        gap: STORIES24_RAIL_CARD_GAP,
        columnGap: STORIES24_RAIL_CARD_GAP,
        height: CARD_H + 4,
        overflow: 'visible',
    },
    ownShortsSlot: {
        width: OWN_SHORTS_SLOT_W,
        height: CARD_H,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    ownShortsBtn: {
        width: OWN_SHORTS_SLOT_W,
        height: CARD_H,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    ownShortsSquircleWrap: {
        width: OWN_SHORTS_CHIP,
        height: OWN_SHORTS_CHIP,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    ownShortsOrbitWrap: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: OWN_SHORTS_CHIP,
        height: OWN_SHORTS_CHIP,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1,
    },
    ownShortsRing: {
        width: OWN_SHORTS_CHIP,
        height: OWN_SHORTS_CHIP,
        borderRadius: OWN_SHORTS_SQUIRCLE_RADIUS,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: OWN_SHORTS_SURFACE,
        borderWidth: 1.5,
        borderColor: OWN_SHORTS_BORDER_WHITE,
    },
    ownShortsGlass: {
        width: OWN_SHORTS_CHIP,
        height: OWN_SHORTS_CHIP,
        borderRadius: OWN_SHORTS_SQUIRCLE_RADIUS,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: OWN_SHORTS_SURFACE,
        borderWidth: 1.5,
        borderColor: OWN_SHORTS_BORDER_WHITE,
    },
    ownShortsBadge: {
        position: 'absolute',
        top: -4,
        right: -4,
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#07070A',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 3,
    },
    cardWithRank: {
        height: CARD_H,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    afterOwnShorts: {
        marginLeft: 0,
    },
    emptyFollowedWrap: {
        flex: 1,
        minWidth: 0,
        height: CARD_H,
        justifyContent: 'center',
    },
    emptyFollowedCard: {
        height: CARD_H,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.12)',
        backgroundColor: 'rgba(255, 255, 255, 0.04)',
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 13,
        paddingVertical: 10,
        gap: 10,
    },
    emptyFollowedIconWrap: {
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.12)',
    },
    emptyFollowedTextCol: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    emptyFollowedTitle: {
        color: 'rgba(255, 255, 255, 0.92)',
        fontSize: 12.5,
        fontWeight: '600',
        lineHeight: 15.5,
        includeFontPadding: false,
    },
    emptyFollowedSubtitle: {
        color: 'rgba(255, 255, 255, 0.56)',
        fontSize: 11,
        fontWeight: '400',
        lineHeight: 14,
        marginTop: 2,
        includeFontPadding: false,
    },
    viewAllLabel: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
        textAlign: 'center',
    },
    cardFrame: {
        height: CARD_H,
        borderRadius: CARD_RADIUS,
        borderWidth: 1,
        borderColor: CARD_HAIRLINE_BORDER,
        overflow: 'hidden',
    },
    card: {
        flex: 1,
        borderRadius: CARD_RADIUS,
        overflow: 'hidden',
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 4,
        paddingRight: 1,
        paddingVertical: 8,
        backgroundColor: '#03091B',
    },
    cardWash: {
        ...StyleSheet.absoluteFill,
    },
    cardCopy: {
        flex: 1,
        minWidth: 0,
        marginLeft: 4,
        zIndex: 1,
    },
    cardCopyHandleOnly: {
        justifyContent: 'center',
    },
    cardLabel: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        lineHeight: 18,
    },
    cardPromotedWrap: {
        marginTop: 2,
        alignSelf: 'flex-start',
        transform: [{ scale: 0.92 }],
    },
    cardMeta: {
        marginTop: 2,
        color: 'rgba(255,255,255,0.6)',
        fontSize: 11,
        fontWeight: '500',
        lineHeight: 13,
    },
    expandModalRoot: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    collapseModalRoot: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    expandBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: '#000000',
    },
    collapseVeil: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.12)',
    },
    expandCard: {
        position: 'absolute',
        overflow: 'hidden',
        backgroundColor: '#000000',
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 20 },
        shadowOpacity: 0.45,
        shadowRadius: 30,
        elevation: 16,
    },
    expandDim: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.2)',
    },
    cardMorphHidden: {
        opacity: 0,
    },
});
