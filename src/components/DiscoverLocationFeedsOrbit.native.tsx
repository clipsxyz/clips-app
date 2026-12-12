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
import { ox } from '../constants/nativeOpticalScale';
import {
    SHORTS_INDICATOR_RING_COLORS,
    STORY_GRADIENT_RING_END,
    STORY_GRADIENT_RING_START,
} from '../utils/storyRingNative';
import Avatar from './Avatar';

function usableHubAvatarUri(raw?: string | null): string | undefined {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return undefined;
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(trimmed)) return undefined;
    const resolved = (resolvePublicMediaUrl(trimmed) || trimmed).trim();
    return resolved || undefined;
}

export type OrbitLocationCard = {
    city: string;
    country?: string;
    coverCandidates: string[];
};

type Props = {
    locations: OrbitLocationCard[];
    onSelectLocation: (city: string) => void;
    onExplore?: () => void;
    /** Authenticated viewer — shown in the hub instead of the pin. */
    viewerAvatarUrl?: string | null;
    viewerName?: string | null;
    viewerHandle?: string | null;
    /** Home place under the avatar (never the featured orbit city). */
    viewerHomeLabel?: string | null;
};

function buildTopScaleInterpolation(spin: Animated.Value, index: number, count: number) {
    const peak = ((count - (index % count)) % count) / count;
    const samples = 16;
    const inputRange: number[] = [];
    const outputRange: number[] = [];
    for (let step = 0; step <= samples; step += 1) {
        const t = step / samples;
        inputRange.push(t);
        let distance = Math.abs(t - peak);
        if (distance > 0.5) distance = 1 - distance;
        // 1 at top, 0 at bottom
        const proximity = (1 + Math.cos(distance * Math.PI * 2)) / 2;
        outputRange.push(0.84 + 0.52 * proximity);
    }
    return spin.interpolate({ inputRange, outputRange });
}

function MiniLocationCard({
    location,
    size,
    counterRotate,
    topScale,
    onPress,
}: {
    location: OrbitLocationCard;
    size: number;
    counterRotate: Animated.AnimatedInterpolation<string | number>;
    topScale: Animated.AnimatedInterpolation<number>;
    onPress: () => void;
}) {
    const [coverIndex, setCoverIndex] = useState(0);
    const activeCover = location.coverCandidates[coverIndex] || '';
    const showCover = Boolean(activeCover);

    useEffect(() => {
        setCoverIndex(0);
    }, [location.city, location.coverCandidates.join('|')]);

    return (
        <Animated.View
            style={{
                transform: [{ rotate: counterRotate }, { scale: topScale }],
            }}
        >
            <TouchableOpacity
                onPress={onPress}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel={`Open ${location.city} location feed`}
                style={[
                    styles.miniCard,
                    {
                        width: size,
                        height: size,
                        borderRadius: size / 2,
                    },
                ]}
            >
                <LinearGradient
                    colors={[...SHORTS_INDICATOR_RING_COLORS]}
                    start={STORY_GRADIENT_RING_START}
                    end={STORY_GRADIENT_RING_END}
                    style={[styles.miniCardRing, { borderRadius: size / 2 }]}
                >
                    <View style={[styles.miniCardMedia, { borderRadius: size / 2 - 1.5 }]}>
                        {showCover ? (
                            <Image
                                key={activeCover}
                                source={{ uri: activeCover }}
                                style={StyleSheet.absoluteFill}
                                resizeMode="cover"
                                onError={() => {
                                    setCoverIndex((prev) =>
                                        prev + 1 < location.coverCandidates.length
                                            ? prev + 1
                                            : location.coverCandidates.length,
                                    );
                                }}
                            />
                        ) : (
                            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#111111' }]} />
                        )}
                        <LinearGradient
                            colors={['transparent', 'rgba(0,0,0,0.5)', 'rgba(0,0,0,0.92)']}
                            locations={[0.25, 0.58, 1]}
                            style={styles.miniScrim}
                        />
                        <Text style={styles.miniTitle} numberOfLines={1}>
                            {location.city}
                        </Text>
                    </View>
                </LinearGradient>
            </TouchableOpacity>
        </Animated.View>
    );
}

function formatPlacesSubtitle(cities: string[]): string {
    if (cities.length === 0) return '';
    if (cities.length === 1) return cities[0];
    if (cities.length === 2) return `${cities[0]} and ${cities[1]}`;
    if (cities.length === 3) return `${cities[0]}, ${cities[1]}, and ${cities[2]}`;
    const named = cities.slice(0, 3);
    const rest = cities.length - named.length;
    return `${named[0]}, ${named[1]}, ${named[2]}, and ${rest} other${rest === 1 ? '' : 's'}`;
}

/** Floating Instagram-style orbiting location circles → Location Feeds. */
export default function DiscoverLocationFeedsOrbit({
    locations,
    onSelectLocation,
    onExplore,
    viewerAvatarUrl,
    viewerName,
    viewerHandle,
    viewerHomeLabel,
}: Props) {
    const [reduceMotion, setReduceMotion] = useState(false);
    const spin = useRef(new Animated.Value(0)).current;
    const pulse = useRef(new Animated.Value(0)).current;

    const orbitLocations = useMemo(() => {
        const source = (locations || []).filter((item) => item.city.trim().length > 0).slice(0, 6);
        return source;
    }, [locations]);

    const placesSubtitle = useMemo(
        () => formatPlacesSubtitle(orbitLocations.map((item) => item.city)),
        [orbitLocations],
    );

    const topScales = useMemo(
        () =>
            orbitLocations.map((_, index) =>
                buildTopScaleInterpolation(spin, index, Math.max(orbitLocations.length, 1)),
            ),
        [orbitLocations, spin],
    );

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
        if (reduceMotion || orbitLocations.length === 0) {
            spin.stopAnimation();
            pulse.stopAnimation();
            return;
        }
        const spinLoop = Animated.loop(
            Animated.timing(spin, {
                toValue: 1,
                duration: 18000,
                easing: Easing.linear,
                useNativeDriver: true,
            }),
        );
        const pulseLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulse, {
                    toValue: 1,
                    duration: 1200,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.timing(pulse, {
                    toValue: 0,
                    duration: 1200,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
            ]),
        );
        spinLoop.start();
        pulseLoop.start();
        return () => {
            spinLoop.stop();
            pulseLoop.stop();
        };
    }, [orbitLocations.length, pulse, reduceMotion, spin]);

    const rotate = spin.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '360deg'],
    });
    const counterRotate = spin.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '-360deg'],
    });
    const ringScale = pulse.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 1.03],
    });

    if (orbitLocations.length === 0) return null;

    const ringSize = ox(220);
    const cardSize = ox(56);
    const stagePad = Math.ceil(cardSize * 0.7);
    const radius = ringSize / 2 - cardSize / 2 - ox(4);
    const featured = orbitLocations[0];
    const hubName =
        (viewerName || viewerHandle || '').replace(/^@/, '').split('@')[0]?.trim() || 'You';
    const hubLabel =
        String(viewerHomeLabel || '').trim() ||
        hubName;
    const hubAvatarUri = usableHubAvatarUri(viewerAvatarUrl);
    const showViewerAvatar = Boolean(hubAvatarUri || viewerName || viewerHandle);

    const handleExplore = () => {
        if (onExplore) onExplore();
        else onSelectLocation(hubLabel || featured.city);
    };

    return (
        <View style={styles.root}>
            <View
                style={[
                    styles.orbitStage,
                    {
                        width: ringSize,
                        height: ringSize + stagePad * 2,
                        paddingVertical: stagePad,
                    },
                ]}
            >
                <Animated.View
                    style={[
                        styles.orbitRing,
                        {
                            width: ringSize,
                            height: ringSize,
                            transform: [{ scale: ringScale }],
                        },
                    ]}
                >
                    <TouchableOpacity
                        style={styles.orbitHub}
                        onPress={handleExplore}
                        activeOpacity={0.9}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${hubLabel} location feed`}
                    >
                        {showViewerAvatar ? (
                            <Avatar
                                src={hubAvatarUri}
                                name={hubName}
                                handle={viewerHandle || undefined}
                                size={ox(36)}
                                hideBorder
                            />
                        ) : (
                            <Icon name="location" size={ox(26)} color="#FFFFFF" />
                        )}
                        <Text style={styles.hubLabel} numberOfLines={1}>
                            {hubLabel}
                        </Text>
                    </TouchableOpacity>
                    <Animated.View
                        style={[
                            styles.orbitArm,
                            {
                                width: ringSize,
                                height: ringSize,
                                transform: [{ rotate }],
                            },
                        ]}
                        pointerEvents="box-none"
                    >
                        {orbitLocations.map((location, index) => {
                            const angle = (index / orbitLocations.length) * Math.PI * 2 - Math.PI / 2;
                            const x = Math.cos(angle) * radius;
                            const y = Math.sin(angle) * radius;
                            return (
                                <View
                                    key={location.city}
                                    style={[
                                        styles.orbitSlot,
                                        {
                                            transform: [{ translateX: x }, { translateY: y }],
                                            zIndex: 1,
                                        },
                                    ]}
                                    pointerEvents="box-none"
                                >
                                    <MiniLocationCard
                                        location={location}
                                        size={cardSize}
                                        counterRotate={counterRotate}
                                        topScale={topScales[index]}
                                        onPress={() => onSelectLocation(location.city)}
                                    />
                                </View>
                            );
                        })}
                    </Animated.View>
                </Animated.View>
            </View>

            <Text style={styles.title}>Location feeds</Text>
            <Text style={styles.subtitle} numberOfLines={2}>
                {placesSubtitle}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        alignItems: 'center',
        paddingTop: ox(20),
        paddingBottom: ox(10),
        paddingHorizontal: ox(12),
        overflow: 'visible',
    },
    orbitStage: {
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: ox(18),
        overflow: 'visible',
    },
    orbitRing: {
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    orbitHub: {
        width: ox(72),
        height: ox(72),
        borderRadius: ox(36),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#000000',
        zIndex: 2,
        paddingHorizontal: ox(6),
        gap: ox(2),
    },
    hubLabel: {
        color: '#FFFFFF',
        fontSize: ox(9),
        fontWeight: '800',
        textAlign: 'center',
        maxWidth: ox(60),
    },
    orbitArm: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    orbitSlot: {
        position: 'absolute',
        alignItems: 'center',
        justifyContent: 'center',
    },
    miniCard: {
        overflow: 'hidden',
    },
    miniCardRing: {
        flex: 1,
        padding: 1.5,
        overflow: 'hidden',
    },
    miniCardMedia: {
        flex: 1,
        overflow: 'hidden',
        backgroundColor: '#000000',
        justifyContent: 'flex-end',
    },
    miniScrim: {
        ...StyleSheet.absoluteFill,
    },
    miniTitle: {
        position: 'relative',
        zIndex: 1,
        color: '#FFFFFF',
        fontSize: ox(8),
        fontWeight: '800',
        textAlign: 'center',
        paddingHorizontal: ox(4),
        paddingBottom: ox(8),
    },
    title: {
        color: '#FFFFFF',
        fontSize: ox(20),
        fontWeight: '700',
        textAlign: 'center',
        marginBottom: ox(6),
    },
    subtitle: {
        color: 'rgba(255,255,255,0.72)',
        fontSize: ox(14),
        lineHeight: ox(19),
        fontWeight: '500',
        textAlign: 'center',
        marginBottom: ox(4),
        paddingHorizontal: ox(16),
    },
});
