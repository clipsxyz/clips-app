import React, { useEffect, useRef } from 'react';
import {
    Animated,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';

type Props = {
    handle: string;
    open: boolean;
    onToggle: () => void;
    onViewProfile: () => void;
    /** Raise above the dismiss scrim while the pop-out is open. */
    elevated?: boolean;
};

/**
 * Instagram-style tag pill: tap shows a dark “View profile” pop-out above the
 * badge (caret + chevron); tap the card to open the profile.
 */
export default function StoryTaggedUserPill({
    handle,
    open,
    onToggle,
    onViewProfile,
    elevated,
}: Props) {
    const display = handle.replace(/^@+/, '').trim();
    const label = display ? `@${display}` : '@user';
    const opacity = useRef(new Animated.Value(0)).current;
    const scale = useRef(new Animated.Value(0.94)).current;

    useEffect(() => {
        if (!open) {
            opacity.setValue(0);
            scale.setValue(0.94);
            return;
        }
        opacity.setValue(0);
        scale.setValue(0.94);
        Animated.parallel([
            Animated.timing(opacity, {
                toValue: 1,
                duration: 140,
                useNativeDriver: true,
            }),
            Animated.timing(scale, {
                toValue: 1,
                duration: 140,
                useNativeDriver: true,
            }),
        ]).start();
    }, [open, opacity, scale]);

    return (
        <View style={[styles.wrap, elevated ? styles.wrapElevated : null]}>
            {open ? (
                <Animated.View
                    pointerEvents="box-none"
                    style={[
                        styles.tooltipAnchor,
                        {
                            opacity,
                            transform: [{ scale }],
                        },
                    ]}
                >
                    <Pressable
                        onPress={onViewProfile}
                        style={styles.tooltipCard}
                        accessibilityRole="button"
                        accessibilityLabel={`View profile ${label}`}
                    >
                        <View style={styles.tooltipCopy}>
                            <Text style={styles.tooltipTitle}>View profile</Text>
                            <Text style={styles.tooltipHandle} numberOfLines={1}>
                                {label}
                            </Text>
                        </View>
                        <Icon name="chevron-forward" size={18} color="#FFFFFF" />
                    </Pressable>
                    <View style={styles.caret} />
                </Animated.View>
            ) : null}
            <TouchableOpacity
                activeOpacity={0.85}
                onPress={onToggle}
                style={styles.pill}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ expanded: open }}
            >
                <Text style={styles.pillText} numberOfLines={1}>
                    {label}
                </Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'relative',
        alignItems: 'center',
        maxWidth: '100%',
        flexShrink: 1,
        zIndex: 1,
    },
    wrapElevated: {
        zIndex: 40,
        elevation: 40,
    },
    tooltipAnchor: {
        position: 'absolute',
        bottom: '100%',
        marginBottom: 10,
        alignItems: 'center',
        minWidth: 200,
        maxWidth: 280,
        zIndex: 41,
        elevation: 41,
    },
    tooltipCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        width: '100%',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 14,
        backgroundColor: 'rgba(28, 28, 30, 0.94)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    tooltipCopy: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    tooltipTitle: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    tooltipHandle: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: 13,
        fontWeight: '500',
    },
    caret: {
        width: 12,
        height: 12,
        marginTop: -7,
        backgroundColor: 'rgba(28, 28, 30, 0.94)',
        borderRightWidth: StyleSheet.hairlineWidth,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.12)',
        transform: [{ rotate: '45deg' }],
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        maxWidth: '100%',
        flexShrink: 1,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.22)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.4)',
    },
    pillText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        flexShrink: 1,
    },
});
