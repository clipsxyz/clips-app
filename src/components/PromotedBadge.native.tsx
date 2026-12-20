import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** Shown on a boosted post in the feed and the fullscreen viewers. */
export default function PromotedBadge({ compact = false }: { compact?: boolean }) {
    return (
        <View style={[styles.pill, compact ? styles.pillCompact : null]}>
            <Text style={[styles.text, compact ? styles.textCompact : null]}>Promoted</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    pill: {
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.16)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.55)',
    },
    pillCompact: {
        paddingHorizontal: 0,
        paddingVertical: 1,
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderColor: 'transparent',
    },
    text: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    textCompact: {
        color: 'rgba(255,255,255,0.48)',
        fontSize: 11,
        fontWeight: '500',
    },
});
