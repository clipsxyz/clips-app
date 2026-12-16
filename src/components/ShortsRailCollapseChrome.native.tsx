import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import { ox } from '../constants/nativeOpticalScale';

/** Collapsed pill slot under the feed / Scenes header chrome. */
export const SHORTS_PILL_SLOT_HEIGHT = ox(40);
/** Expanded Inbox-style circular rail + collapse chevron. */
export const SHORTS_RAIL_SLOT_HEIGHT = ox(56) + ox(4) + ox(16) + ox(28);

type Props = {
    open: boolean;
    shortsCount: number;
    onToggle: () => void;
    children?: React.ReactNode;
};

/**
 * TikTok-style collapsible Shorts chrome: frosted `Shorts ⌃` pill when collapsed
 * (up arrow only); expands the Inbox-style Shorts rail when opened.
 */
export default function ShortsRailCollapseChrome({
    open,
    shortsCount,
    onToggle,
    children,
}: Props) {
    const progress = useSharedValue(open ? 1 : 0);

    useEffect(() => {
        progress.value = withTiming(open ? 1 : 0, {
            duration: open ? 260 : 200,
            easing: Easing.bezier(0.22, 1, 0.36, 1),
        });
    }, [open, progress]);

    const railRevealStyle = useAnimatedStyle(() => ({
        opacity: progress.value,
        transform: [{ translateY: (1 - progress.value) * -10 }],
    }));

    // Up arrow only — never the down chevron.
    const label = shortsCount > 0 ? `${shortsCount} Shorts ⌃` : 'Shorts ⌃';

    if (!open) {
        return (
            <View style={styles.collapsedSlot} collapsable={false}>
                <Pressable
                    onPress={onToggle}
                    style={styles.pill}
                    hitSlop={16}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: false }}
                    accessibilityLabel={label}
                    testID="shorts-rail-pill"
                >
                    <Text style={styles.pillText}>{label}</Text>
                </Pressable>
            </View>
        );
    }

    return (
        <View style={styles.expandedSlot} collapsable={false}>
            <Animated.View style={[styles.railReveal, railRevealStyle]} collapsable={false}>
                <Pressable
                    onPress={onToggle}
                    style={styles.collapseHit}
                    accessibilityRole="button"
                    accessibilityLabel="Collapse Shorts"
                    hitSlop={{ top: 8, bottom: 8, left: 16, right: 16 }}
                    testID="shorts-rail-collapse"
                >
                    <View style={styles.collapseChevron}>
                        <Text style={styles.collapseChevronText}>⌃</Text>
                    </View>
                </Pressable>
                <View style={styles.railHost} collapsable={false}>
                    {children}
                </View>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    collapsedSlot: {
        minHeight: SHORTS_PILL_SLOT_HEIGHT,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    expandedSlot: {
        minHeight: SHORTS_RAIL_SLOT_HEIGHT,
        width: '100%',
    },
    railReveal: {
        width: '100%',
        flex: 1,
    },
    pill: {
        backgroundColor: 'rgba(20, 22, 26, 0.72)',
        borderRadius: 999,
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
        minHeight: 34,
        justifyContent: 'center',
    },
    pillText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '600',
        letterSpacing: 0.2,
    },
    collapseHit: {
        alignItems: 'center',
        paddingTop: 2,
        paddingBottom: 4,
    },
    collapseChevron: {
        width: ox(36),
        height: ox(16),
        borderRadius: ox(8),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(20, 22, 26, 0.55)',
    },
    collapseChevronText: {
        color: 'rgba(255,255,255,0.85)',
        fontSize: ox(11),
        fontWeight: '700',
        marginTop: -1,
    },
    railHost: {
        minHeight: ox(56) + ox(4) + ox(16),
    },
});
