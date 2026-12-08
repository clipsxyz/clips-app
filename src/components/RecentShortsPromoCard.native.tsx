import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AccessibilityInfo,
    Animated,
    Easing,
    Image,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { getAvatarForHandle } from '../api/users';
import { isVideoUrl } from '../utils/storyMediaNative';
import Avatar from './Avatar';

const PLAY_CUBE_IMAGE = require('../assets/shorts-3d-cube.png');

export type RecentShortsCreator = {
    handle: string;
    name?: string;
    avatarUrl?: string | null;
};

type Props = {
    creators: RecentShortsCreator[];
    fallbackAvatarUrl?: string | null;
    fallbackName?: string;
    viewerHandle?: string | null;
    onAddYours: () => void;
    onViewShorts: () => void;
};

/** Stage for the orbit — no outer gradient ring. */
const STAGE = 248;
/** Clock-hand ticks: 12 marks around the dial (30° each). */
const ORBIT_TICKS = 12;
/** Near-instant snap onto the next mark — second-hand style. */
const TICK_SNAP_MS = 90;
/** Sit on each mark before the next tick. */
const TICK_HOLD_MS = 1200;
const MAX_ORBIT = 4;
/** Base avatar size; scale grows at 12 o'clock and shrinks toward 6. */
const ORBIT_BASE_SIZE = 48;
const SCALE_AT_TOP = 1.28;
const SCALE_AT_BOTTOM = 0.68;
/** Outside the cube’s light swoosh so avatars don’t tuck under it. */
const ORBIT_RADIUS = STAGE / 2 - 10;
/** Same spectrum as the Create-tab “Add Yours” badge border. */
const ADD_YOURS_RING_COLORS = ['#22C55E', '#FFD400', '#FF4D9A'] as const;
const BORDER_PAD = 2;
/** Glossy 3D play cube — fixed 120×120 contain on black. */
const CUBE_IMG_SIZE = 120;

/** 1 at top (−90°), 0 at bottom — drives expand/shrink around the dial. */
function scaleAtSpin(spinFrac: number, seatAngleDeg: number): number {
    const worldDeg = seatAngleDeg + spinFrac * 360;
    const t = Math.cos(((worldDeg + 90) * Math.PI) / 180);
    return SCALE_AT_BOTTOM + (SCALE_AT_TOP - SCALE_AT_BOTTOM) * ((t + 1) / 2);
}

function buildSeatScale(
    spin: Animated.Value,
    seatAngleDeg: number,
): Animated.AnimatedInterpolation<number> {
    const inputRange: number[] = [];
    const outputRange: number[] = [];
    for (let i = 0; i <= ORBIT_TICKS; i += 1) {
        const s = i / ORBIT_TICKS;
        inputRange.push(s);
        outputRange.push(scaleAtSpin(s, seatAngleDeg));
    }
    return spin.interpolate({ inputRange, outputRange });
}

function handleKey(raw?: string | null): string {
    return (raw || '').replace(/^@/, '').trim().toLowerCase();
}

function usableAvatarUri(raw?: string | null): string | undefined {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed || isVideoUrl(trimmed)) return undefined;
    return resolvePublicMediaUrl(trimmed) || trimmed;
}

function displayName(creator: RecentShortsCreator): string {
    const fromHandle = creator.handle.replace(/^@/, '').split('@')[0]?.trim();
    if (fromHandle && fromHandle.toLowerCase() !== 'you') return fromHandle;
    const named = (creator.name || '').replace(/^@/, '').split('@')[0]?.trim();
    if (
        named &&
        named.length <= 28 &&
        !['shared a post', 'new story', 'add yours'].includes(named.toLowerCase())
    ) {
        return named;
    }
    return fromHandle || 'User';
}

export function formatRecentShortsSubtitle(names: string[]): string {
    if (names.length === 0) return 'Share a Short that lasts 24 hours';
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
    return `${names[0]}, ${names[1]}, and ${names.length - 2} others`;
}

/**
 * Fixed seat on the orbit circle. The parent arm rotates clockwise; this face
 * counter-rotates so the avatar stays upright while sweeping 12→3→6→9→12.
 * Scale peaks at the top of the dial and shrinks toward the bottom.
 */
function OrbitAvatar({
    creator,
    angleDeg,
    counterRotate,
    scale,
}: {
    creator: RecentShortsCreator;
    angleDeg: number;
    counterRotate: Animated.AnimatedInterpolation<string | number>;
    scale: Animated.AnimatedInterpolation<number>;
}) {
    const size = ORBIT_BASE_SIZE;
    const src =
        usableAvatarUri(creator.avatarUrl) ||
        usableAvatarUri(getAvatarForHandle(creator.handle));
    // Screen y grows downward → increasing angle with cos/sin is clockwise.
    const rad = (angleDeg * Math.PI) / 180;
    const x = Math.cos(rad) * ORBIT_RADIUS;
    const y = Math.sin(rad) * ORBIT_RADIUS;

    return (
        <View
            pointerEvents="none"
            style={[
                styles.orbitSlot,
                {
                    width: size,
                    height: size,
                    marginLeft: -size / 2,
                    marginTop: -size / 2,
                    transform: [{ translateX: x }, { translateY: y }],
                },
            ]}
        >
            <Animated.View
                style={[
                    styles.orbitFace,
                    { transform: [{ rotate: counterRotate }, { scale }] },
                ]}
            >
                <LinearGradient
                    colors={[...ADD_YOURS_RING_COLORS]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[
                        styles.bubbleRing,
                        {
                            width: size,
                            height: size,
                            borderRadius: size / 2,
                            padding: BORDER_PAD,
                        },
                    ]}
                >
                    <View
                        style={[
                            styles.bubble,
                            {
                                width: size - BORDER_PAD * 2,
                                height: size - BORDER_PAD * 2,
                                borderRadius: (size - BORDER_PAD * 2) / 2,
                            },
                        ]}
                    >
                        <Avatar
                            src={src}
                            name={displayName(creator)}
                            size={size - BORDER_PAD * 2}
                            hideBorder
                        />
                    </View>
                </LinearGradient>
            </Animated.View>
        </View>
    );
}

const CORNER_LEN = 22;
const CORNER_THICK = 2.5;
const CORNER_INSET = 12;

/** Camera-shutter / viewfinder L-bracket for one card corner. */
function ShutterCorner({
    top,
    left,
    right,
    bottom,
}: {
    top?: number;
    left?: number;
    right?: number;
    bottom?: number;
}) {
    const atTop = top != null;
    const atLeft = left != null;
    return (
        <View
            pointerEvents="none"
            style={[
                styles.shutterCorner,
                {
                    top,
                    left,
                    right,
                    bottom,
                },
            ]}
        >
            <View
                style={[
                    styles.shutterBarH,
                    atTop ? { top: 0 } : { bottom: 0 },
                    atLeft ? { left: 0 } : { right: 0 },
                ]}
            />
            <View
                style={[
                    styles.shutterBarV,
                    atTop ? { top: 0 } : { bottom: 0 },
                    atLeft ? { left: 0 } : { right: 0 },
                ]}
            />
        </View>
    );
}

/**
 * Glossy 3D Shorts cube — centered in the orbit, black-blended, no box chrome.
 * Tapping it runs the same action as the View Shorts button.
 */
function CenterPlayCube({
    reduceMotion,
    onPress,
}: {
    reduceMotion: boolean;
    onPress: () => void;
}) {
    const motion = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (reduceMotion) {
            motion.stopAnimation();
            motion.setValue(0);
            return undefined;
        }
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(motion, {
                    toValue: 1,
                    duration: 2800,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                    isInteraction: false,
                }),
                Animated.timing(motion, {
                    toValue: 0,
                    duration: 2800,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                    isInteraction: false,
                }),
            ]),
        );
        loop.start();
        return () => {
            loop.stop();
            motion.stopAnimation();
        };
    }, [motion, reduceMotion]);

    const translateY = motion.interpolate({
        inputRange: [0, 1],
        outputRange: [2, -4],
    });
    const scale = motion.interpolate({
        inputRange: [0, 1],
        outputRange: [0.98, 1.03],
    });

    return (
        <Animated.View
            style={[
                styles.cubeAnchor,
                { transform: [{ translateY }, { scale }] },
            ]}
        >
            <TouchableOpacity
                onPress={onPress}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="View Shorts"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={styles.cubeHit}
            >
                <Image
                    source={PLAY_CUBE_IMAGE}
                    style={styles.cubeImage}
                    resizeMode="contain"
                />
            </TouchableOpacity>
        </Animated.View>
    );
}

export default function RecentShortsPromoCard({
    creators,
    fallbackAvatarUrl,
    fallbackName = 'You',
    viewerHandle,
    onAddYours,
    onViewShorts,
}: Props) {
    const viewerKey = handleKey(viewerHandle || fallbackName);
    const spin = useRef(new Animated.Value(0)).current;
    const [reduceMotion, setReduceMotion] = useState(false);

    const orbitPeople = useMemo(() => {
        const seen = new Set<string>();
        const list: RecentShortsCreator[] = [];
        for (const creator of creators) {
            const key = handleKey(creator.handle);
            if (!key || seen.has(key)) continue;
            if (viewerKey && key === viewerKey) continue;
            seen.add(key);
            list.push(creator);
            if (list.length >= MAX_ORBIT) break;
        }
        if (list.length === 1 && (fallbackAvatarUrl || viewerHandle || fallbackName)) {
            list.push({
                handle: viewerHandle || fallbackName,
                name: fallbackName,
                avatarUrl: fallbackAvatarUrl,
            });
        }
        return list;
    }, [creators, viewerKey, fallbackAvatarUrl, fallbackName, viewerHandle]);

    const realCreators = useMemo(
        () => orbitPeople.filter((p) => handleKey(p.handle) !== viewerKey),
        [orbitPeople, viewerKey],
    );
    const showEmptyRing = realCreators.length === 0;
    const subtitle = formatRecentShortsSubtitle(realCreators.map(displayName));

    useEffect(() => {
        let cancelled = false;
        void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
            if (!cancelled) setReduceMotion(enabled);
        });
        const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => {
            cancelled = true;
            sub.remove();
        };
    }, []);

    useEffect(() => {
        if (reduceMotion || showEmptyRing) {
            spin.stopAnimation();
            spin.setValue(0);
            return undefined;
        }

        let cancelled = false;

        // Clock-hand ticks: jump to the next 30° mark, sit, repeat.
        // Explicit reset each revolution so the loop never blends into a smooth spin.
        const runRevolution = () => {
            if (cancelled) return;
            spin.setValue(0);
            const ticks: Animated.CompositeAnimation[] = [];
            for (let step = 1; step <= ORBIT_TICKS; step += 1) {
                ticks.push(
                    Animated.timing(spin, {
                        toValue: step / ORBIT_TICKS,
                        duration: TICK_SNAP_MS,
                        easing: Easing.linear,
                        useNativeDriver: true,
                        isInteraction: false,
                    }),
                );
                ticks.push(Animated.delay(TICK_HOLD_MS));
            }
            Animated.sequence(ticks).start(({ finished }) => {
                if (finished && !cancelled) runRevolution();
            });
        };

        runRevolution();
        return () => {
            cancelled = true;
            spin.stopAnimation();
        };
    }, [reduceMotion, showEmptyRing, spin, orbitPeople.length]);

    // Clockwise ticks (positive degrees). Faces counter-tick so they stay upright.
    const rotate = spin.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '360deg'],
    });
    const counterRotate = spin.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '-360deg'],
    });

    return (
        <View style={styles.root} accessibilityRole="summary">
            <ShutterCorner top={CORNER_INSET} left={CORNER_INSET} />
            <ShutterCorner top={CORNER_INSET} right={CORNER_INSET} />
            <ShutterCorner bottom={CORNER_INSET} left={CORNER_INSET} />
            <ShutterCorner bottom={CORNER_INSET} right={CORNER_INSET} />
            <View style={styles.stage}>
                {showEmptyRing ? (
                    <View style={styles.emptyRing}>
                        <Text style={styles.emptyRingTitle}>No Shorts right now</Text>
                        <Text style={styles.emptyRingBody}>
                            Nobody you follow has uploaded a Short in the last 24 hours
                        </Text>
                    </View>
                ) : (
                    <>
                        <CenterPlayCube
                            reduceMotion={reduceMotion}
                            onPress={onViewShorts}
                        />
                        <Animated.View
                            style={[styles.orbitArm, { transform: [{ rotate }] }]}
                            pointerEvents="none"
                        >
                            {orbitPeople.map((person, index) => {
                                const count = Math.max(orbitPeople.length, 1);
                                // Start at 12 o'clock; seats spaced evenly clockwise.
                                const angleDeg = -90 + (index / count) * 360;
                                return (
                                    <OrbitAvatar
                                        key={`${person.handle}-${index}`}
                                        creator={person}
                                        angleDeg={angleDeg}
                                        counterRotate={counterRotate}
                                        scale={buildSeatScale(spin, angleDeg)}
                                    />
                                );
                            })}
                        </Animated.View>
                    </>
                )}
            </View>

            <Text style={styles.title}>Recent shorts</Text>
            <Text style={styles.subtitle} numberOfLines={2} ellipsizeMode="tail">
                {showEmptyRing ? 'Share a Short that lasts 24 hours' : subtitle}
            </Text>

            <View style={styles.actions}>
                <TouchableOpacity
                    onPress={onAddYours}
                    activeOpacity={0.88}
                    style={styles.addPill}
                    accessibilityRole="button"
                    accessibilityLabel="Add yours"
                >
                    <Icon name="add" size={16} color="#FFFFFF" />
                    <Text style={styles.addText}>Add yours</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={onViewShorts}
                    activeOpacity={0.88}
                    style={styles.viewPill}
                    accessibilityRole="button"
                    accessibilityLabel="View Shorts"
                >
                    <Text style={styles.viewText}>View Shorts</Text>
                </TouchableOpacity>
            </View>
            {/* Spacer so pills sit above the bottom shutter brackets. */}
            <View style={styles.shutterClearance} pointerEvents="none" />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        alignItems: 'center',
        justifyContent: 'center',
        marginHorizontal: 16,
        marginVertical: 12,
        paddingTop: 20,
        paddingBottom: 14,
        paddingHorizontal: 16,
        backgroundColor: '#000000',
        borderRadius: 20,
        minHeight: 318,
        overflow: 'hidden',
    },
    /** Keeps Add yours / View Shorts clear of the bottom lens corners. */
    shutterClearance: {
        height: CORNER_INSET + CORNER_LEN - 4,
        alignSelf: 'stretch',
    },
    shutterCorner: {
        position: 'absolute',
        width: CORNER_LEN,
        height: CORNER_LEN,
        zIndex: 8,
    },
    shutterBarH: {
        position: 'absolute',
        width: CORNER_LEN,
        height: CORNER_THICK,
        backgroundColor: '#FFFFFF',
        borderRadius: 1,
    },
    shutterBarV: {
        position: 'absolute',
        width: CORNER_THICK,
        height: CORNER_LEN,
        backgroundColor: '#FFFFFF',
        borderRadius: 1,
    },
    /** Open stage — no outer spectrum ring. */
    stage: {
        width: STAGE,
        height: STAGE,
        marginBottom: 16,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    /** Full stage; transform-origin defaults to center → true circular sweep. */
    orbitArm: {
        position: 'absolute',
        width: STAGE,
        height: STAGE,
        left: 0,
        top: 0,
        zIndex: 2,
    },
    /** Anchored at the arm center, then offset onto the fixed orbit radius. */
    orbitSlot: {
        position: 'absolute',
        left: STAGE / 2,
        top: STAGE / 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    orbitFace: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    bubbleRing: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    bubble: {
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#111111',
        overflow: 'hidden',
    },
    cubeAnchor: {
        position: 'absolute',
        zIndex: 3,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cubeHit: {
        width: CUBE_IMG_SIZE,
        height: CUBE_IMG_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#000000',
    },
    cubeImage: {
        width: CUBE_IMG_SIZE,
        height: CUBE_IMG_SIZE,
        backgroundColor: '#000000',
    },
    emptyRing: {
        paddingHorizontal: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emptyRingTitle: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
        textAlign: 'center',
        marginBottom: 6,
    },
    emptyRingBody: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
        lineHeight: 16,
        textAlign: 'center',
    },
    title: {
        color: '#FFFFFF',
        fontSize: 20,
        fontWeight: '700',
        textAlign: 'center',
        marginBottom: 4,
    },
    subtitle: {
        alignSelf: 'stretch',
        color: '#A1A1A1',
        fontSize: 14,
        fontWeight: '400',
        textAlign: 'center',
        lineHeight: 18,
        paddingHorizontal: 12,
        marginBottom: 16,
        minHeight: 36,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        width: '100%',
        maxWidth: 340,
        // Keep pill ends clear of the bottom-left / bottom-right shutter brackets.
        paddingHorizontal: CORNER_INSET + CORNER_THICK + 6,
    },
    addPill: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        minHeight: 42,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        backgroundColor: 'rgba(255,255,255,0.08)',
        paddingHorizontal: 14,
    },
    addText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
    },
    viewPill: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 42,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 14,
    },
    viewText: {
        color: '#111111',
        fontSize: 14,
        fontWeight: '700',
    },
});
