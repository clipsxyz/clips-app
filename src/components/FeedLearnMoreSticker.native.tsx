import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';

type Props = {
    onPress: () => void;
    /** Align under text cards (center) or media captions (start). */
    align?: 'center' | 'start';
    /** Compact under image/video captions; default matches text-only cards. */
    size?: 'default' | 'compact';
};

/** Same violet → purple → pink as the Shorts ring / paste-a-link canvas. */
const LEARN_MORE_BORDER = ['#A78BFA', '#7C3AED', '#DB2777'] as const;

/**
 * Shared Learn more CTA with a pink-purple gradient border.
 * Does not change caption or badge typography; only the sticker chrome.
 */
export default function FeedLearnMoreSticker({
    onPress,
    align = 'center',
    size = 'default',
}: Props) {
    const compact = size === 'compact';
    const iconSize = compact ? 12 : 15;

    return (
        <Pressable
            onPress={onPress}
            hitSlop={compact ? 8 : 10}
            accessibilityRole="link"
            accessibilityLabel="Learn more"
            style={[
                styles.press,
                compact ? styles.pressCompact : null,
                align === 'start' ? styles.alignStart : styles.alignCenter,
            ]}
        >
            <LinearGradient
                colors={[...LEARN_MORE_BORDER]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={[styles.edge, compact ? styles.edgeCompact : null]}
            >
                <View style={[styles.fill, compact ? styles.fillCompact : null]}>
                    <Icon name="open-outline" size={iconSize} color="#FFFFFF" />
                    <Text style={[styles.label, compact ? styles.labelCompact : null]}>
                        Learn more
                    </Text>
                    <Icon name="chevron-forward" size={iconSize} color="#FFFFFF" />
                </View>
            </LinearGradient>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    press: {
        shadowColor: '#000',
        shadowOpacity: 0.28,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 5,
    },
    pressCompact: {
        shadowOpacity: 0.18,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 3,
    },
    alignCenter: {
        alignSelf: 'center',
    },
    alignStart: {
        alignSelf: 'flex-start',
    },
    edge: {
        borderRadius: 999,
        padding: 1.5,
    },
    edgeCompact: {
        padding: 1,
    },
    fill: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: 40,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 999,
        backgroundColor: '#000000',
    },
    fillCompact: {
        gap: 4,
        minHeight: 26,
        paddingHorizontal: 9,
        paddingVertical: 4,
    },
    label: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '800',
        letterSpacing: -0.2,
    },
    labelCompact: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: -0.1,
    },
});
