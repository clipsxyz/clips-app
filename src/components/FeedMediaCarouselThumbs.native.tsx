import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
    Easing,
    runOnJS,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import CachedImage from './CachedImage.native';
import type { Post, PostMediaItem } from '../types';
import { resolveCarouselItemStillUri, isVideoMediaUri } from '../utils/postMedia';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';

type Props = {
    items: PostMediaItem[];
    post: Post;
    activeIndex: number;
    onSelect: (index: number) => void;
};

const CARD_SIZE = 40;
const STEP = 22;
const FAN_MS = 280;
const ACTIVE_SCALE = 1.12;
const CARD_BORDER_GRADIENTS = [
    { colors: ['#FFFFFF', '#7DD3FC'], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
    { colors: ['#FF4D8D', '#FFC2E2'], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
    { colors: ['#FFF4C2', '#B45309'], start: { x: 0, y: 0 }, end: { x: 1, y: 0 } },
    { colors: ['#DDD6FE', '#6D28D9'], start: { x: 0, y: 1 }, end: { x: 1, y: 0 } },
    { colors: ['#FDBA74', '#C2410C'], start: { x: 0, y: 0 }, end: { x: 0, y: 1 } },
] as const;

/**
 * Two cards stay side by side. With three or more, the selected card is always
 * the middle of a three-slot cluster and its neighbors sit on either side.
 */
function clusterSlots(count: number, active: number): Array<{ index: number; slot: number }> {
    if (count <= 2) {
        return Array.from({ length: count }, (_, index) => ({ index, slot: index }));
    }
    const slots = [{ index: active, slot: 1 }];
    if (active > 0) slots.push({ index: active - 1, slot: 0 });
    if (active < count - 1) slots.push({ index: active + 1, slot: 2 });
    return slots;
}

function clusterPose(slot: number, isActive: boolean) {
    return {
        translateX: slot * STEP,
        translateY: isActive ? -2 : 1,
        rotate: isActive ? 0 : slot === 0 ? -3 : slot === 2 ? 3 : 0,
        scale: isActive ? ACTIVE_SCALE : 0.94,
        zIndex: isActive ? 8 : slot + 1,
    };
}

function FanCard({
    item,
    post,
    index,
    items,
    slot,
    active,
    onPress,
}: {
    item: PostMediaItem;
    post: Post;
    index: number;
    items: PostMediaItem[];
    slot: number;
    active: boolean;
    onPress: () => void;
}) {
    const stillUri = resolveCarouselItemStillUri(item, post, index, items);
    const postPosterUri = React.useMemo(() => {
        const candidate = resolvePublicMediaUrl(post.videoPosterUrl || post.thumbnailUrl || '');
        if (!candidate || candidate === stillUri || isVideoMediaUri(candidate)) return undefined;
        return candidate;
    }, [post.videoPosterUrl, post.thumbnailUrl, stillUri]);
    const [primaryFailed, setPrimaryFailed] = React.useState(false);
    const [posterFailed, setPosterFailed] = React.useState(false);

    React.useEffect(() => {
        setPrimaryFailed(false);
        setPosterFailed(false);
    }, [stillUri, postPosterUri]);

    const primaryUri = stillUri && !primaryFailed ? stillUri : undefined;
    const imageUri = primaryUri || (!posterFailed ? postPosterUri : undefined);

    const initial = clusterPose(slot, active);
    const tx = useSharedValue(initial.translateX);
    const ty = useSharedValue(initial.translateY);
    const rot = useSharedValue(initial.rotate);
    const sc = useSharedValue(initial.scale);
    const z = useSharedValue(initial.zIndex);
    const placed = useRef(false);

    useEffect(() => {
        const next = clusterPose(slot, active);
        z.value = next.zIndex;
        if (!placed.current) {
            placed.current = true;
            tx.value = next.translateX;
            ty.value = next.translateY;
            rot.value = next.rotate;
            sc.value = next.scale;
            return;
        }
        const timing = { duration: FAN_MS, easing: Easing.out(Easing.cubic) };
        tx.value = withTiming(next.translateX, timing);
        ty.value = withTiming(next.translateY, timing);
        rot.value = withTiming(next.rotate, timing);
        sc.value = withTiming(next.scale, timing);
    }, [active, rot, sc, slot, tx, ty, z]);

    const motion = useAnimatedStyle(() => ({
        zIndex: z.value,
        elevation: z.value,
        transform: [
            { translateX: tx.value },
            { translateY: ty.value },
            { rotate: `${rot.value}deg` },
            { scale: sc.value },
        ],
    }));

    return (
        <Animated.View style={[styles.card, motion, active && styles.cardActive]} collapsable={false}>
            <Pressable
                onPress={onPress}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Slide ${index + 1} of ${items.length}`}
                style={styles.face}
            >
                <LinearGradient
                    colors={[...CARD_BORDER_GRADIENTS[index % CARD_BORDER_GRADIENTS.length].colors]}
                    start={CARD_BORDER_GRADIENTS[index % CARD_BORDER_GRADIENTS.length].start}
                    end={CARD_BORDER_GRADIENTS[index % CARD_BORDER_GRADIENTS.length].end}
                    style={styles.gradientFrame}
                >
                <View style={styles.clip}>
                    {imageUri ? (
                        <CachedImage
                            source={{ uri: imageUri }}
                            style={styles.thumbImg}
                            resizeMode="cover"
                            onError={() => (primaryUri ? setPrimaryFailed(true) : setPosterFailed(true))}
                        />
                    ) : (
                        <View style={styles.thumbPlaceholder}>
                            <Icon
                                name={item.type === 'video' ? 'play' : 'image-outline'}
                                size={12}
                                color="rgba(255,255,255,0.75)"
                            />
                        </View>
                    )}
                </View>
                </LinearGradient>
                {item.type === 'video' ? (
                    <View style={styles.playBadge}>
                        <Icon name="play" size={8} color="#FFFFFF" />
                    </View>
                ) : null}
            </Pressable>
        </Animated.View>
    );
}

export default function FeedMediaCarouselThumbs({ items, post, activeIndex, onSelect }: Props) {
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);
    const previewRef = useRef<number | null>(null);
    const originRef = useRef(0);
    const scrubbedRef = useRef(false);
    const activeRef = useRef(0);
    const countRef = useRef(items.length);
    const onSelectRef = useRef(onSelect);
    const safeActive = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
    activeRef.current = safeActive;
    countRef.current = items.length;
    onSelectRef.current = onSelect;

    const beginScrub = useCallback(() => {
        originRef.current = activeRef.current;
        previewRef.current = activeRef.current;
        scrubbedRef.current = false;
    }, []);

    const scrubTo = useCallback((dx: number) => {
        if (Math.abs(dx) < 8) return;
        scrubbedRef.current = true;
        const steps = Math.round(dx / STEP);
        const next = Math.max(0, Math.min(countRef.current - 1, originRef.current + steps));
        if (previewRef.current === next) return;
        previewRef.current = next;
        setPreviewIndex(next);
    }, []);

    const commitScrub = useCallback(() => {
        const next = previewRef.current;
        const origin = originRef.current;
        const moved = scrubbedRef.current;
        previewRef.current = null;
        setPreviewIndex(null);
        if (moved && next != null && next !== origin) {
            onSelectRef.current(next);
        }
        setTimeout(() => {
            scrubbedRef.current = false;
        }, 80);
    }, []);

    const cancelScrub = useCallback(() => {
        previewRef.current = null;
        scrubbedRef.current = false;
        setPreviewIndex(null);
    }, []);

    const scrubGesture = useMemo(
        () =>
            Gesture.Pan()
                .activeOffsetX([-14, 14])
                .failOffsetY([-12, 12])
                .onStart(() => {
                    runOnJS(beginScrub)();
                })
                .onUpdate((event) => {
                    runOnJS(scrubTo)(event.translationX);
                })
                .onEnd(() => {
                    runOnJS(commitScrub)();
                })
                .onFinalize((_event, success) => {
                    if (!success) runOnJS(cancelScrub)();
                }),
        [beginScrub, cancelScrub, commitScrub, scrubTo],
    );

    if (items.length <= 1) return null;
    const highlighted = previewIndex == null ? safeActive : previewIndex;
    const shown = clusterSlots(items.length, highlighted);
    const slotCount = items.length > 2 ? 3 : items.length;
    const stageWidth = STEP * Math.max(0, slotCount - 1) + CARD_SIZE * ACTIVE_SCALE;

    return (
        <View style={styles.overlay} pointerEvents="box-none">
            <GestureDetector gesture={scrubGesture}>
                <View style={[styles.stage, { width: stageWidth }]} collapsable={false}>
                    {shown.map(({ index, slot }) => (
                        <FanCard
                            key={`fan-${index}`}
                            item={items[index]}
                            post={post}
                            index={index}
                            items={items}
                            slot={slot}
                            active={index === highlighted}
                            onPress={() => {
                                if (scrubbedRef.current) return;
                                onSelect(index);
                            }}
                        />
                    ))}
                </View>
            </GestureDetector>
        </View>
    );
}

const styles = StyleSheet.create({
    overlay: {
        position: 'absolute',
        left: 52,
        right: 52,
        bottom: 8,
        alignItems: 'center',
        zIndex: 24,
        elevation: 24,
    },
    stage: {
        height: CARD_SIZE * ACTIVE_SCALE + 6,
        position: 'relative',
    },
    card: {
        position: 'absolute',
        left: 0,
        top: 2,
        width: CARD_SIZE,
        height: CARD_SIZE,
    },
    cardActive: {
        borderWidth: 2,
        borderColor: '#FFFFFF',
        borderRadius: CARD_SIZE / 2,
    },
    face: {
        flex: 1,
        borderRadius: CARD_SIZE / 2,
        overflow: 'hidden',
    },
    gradientFrame: {
        flex: 1,
        padding: 2,
        borderRadius: CARD_SIZE / 2,
    },
    clip: {
        flex: 1,
        borderRadius: CARD_SIZE / 2,
        overflow: 'hidden',
        backgroundColor: '#111827',
    },
    thumbImg: {
        width: '100%',
        height: '100%',
    },
    thumbPlaceholder: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(17,24,39,0.9)',
    },
    playBadge: {
        position: 'absolute',
        right: 6,
        bottom: 6,
        width: 14,
        height: 14,
        borderRadius: 7,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.62)',
    },
});
