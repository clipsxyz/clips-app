import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AccessibilityInfo,
    Animated,
    Easing,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { getAvatarForHandle } from '../api/users';
import { SHORTS_INDICATOR_RING_COLORS } from '../utils/storyRingNative';
import { isVideoUrl } from '../utils/storyMediaNative';
import Avatar from './Avatar';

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

const RING = 176;
const RING_PAD = 3;
const INNER = RING - RING_PAD * 2;
/** Clock-hand ticks: 12 marks around the dial (30° each). */
const ORBIT_TICKS = 12;
/** Near-instant snap onto the next mark — second-hand style. */
const TICK_SNAP_MS = 90;
/** Sit on each mark before the next tick. */
const TICK_HOLD_MS = 1200;
const MAX_ORBIT = 4;
/** Base avatar size; scale grows at 12 o'clock and shrinks toward 6. */
const ORBIT_BASE_SIZE = 50;
const SCALE_AT_TOP = 1.3;
const SCALE_AT_BOTTOM = 0.68;
const ORBIT_RADIUS = INNER / 2 - 40;
/** Same spectrum as the Create-tab “Add Yours” badge border. */
const ADD_YOURS_RING_COLORS = ['#22C55E', '#FFD400', '#FF4D9A'] as const;
const BORDER_PAD = 2;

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
            <LinearGradient
                colors={[...SHORTS_INDICATOR_RING_COLORS]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.ring}
            >
                <View style={styles.ringInner}>
                    {showEmptyRing ? (
                        <View style={styles.emptyRing}>
                            <Text style={styles.emptyRingTitle}>No Shorts right now</Text>
                            <Text style={styles.emptyRingBody}>
                                Nobody you follow has uploaded a Short in the last 24 hours
                            </Text>
                        </View>
                    ) : (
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
                    )}
                </View>
            </LinearGradient>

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
        paddingBottom: 18,
        paddingHorizontal: 16,
        backgroundColor: '#000000',
        borderRadius: 20,
        minHeight: 318,
    },
    ring: {
        width: RING,
        height: RING,
        borderRadius: RING / 2,
        padding: RING_PAD,
        marginBottom: 16,
    },
    ringInner: {
        flex: 1,
        borderRadius: INNER / 2,
        backgroundColor: '#000000',
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
    },
    /** Full inner disc; transform-origin defaults to center → true circular sweep. */
    orbitArm: {
        position: 'absolute',
        width: INNER,
        height: INNER,
        left: 0,
        top: 0,
    },
    /** Anchored at the arm center, then offset onto the fixed orbit radius. */
    orbitSlot: {
        position: 'absolute',
        left: INNER / 2,
        top: INNER / 2,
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
