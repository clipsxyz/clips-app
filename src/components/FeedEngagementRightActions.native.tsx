import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FEED_UI } from '../constants/feedUiTokens';
import FeedBarChartIcon from './FeedBarChartIcon.native';
import FeedLiveShareIcon from './FeedLiveShareIcon.native';

const BRAND_ACTIVE = '#7A8AF0';
const ACTION_ICON = FEED_UI.icon.action;
const PILL_ACTION_ICON = 15;
/** Web share control is `w-11 h-11` (44) around a 24px glyph — keep hit box, smaller glyph. */
const ACTION_HIT = 40;

type Props = {
    onShare?: () => void;
    /** Times this post has been shared (external + stories). */
    shares?: number;
    showMetrics?: boolean;
    metricsOpen?: boolean;
    onToggleMetrics?: () => void;
    /** NOW TV frosted pill chrome. */
    pillChrome?: boolean;
    /** Slate icons/counts for under-media engagement bar. */
    tone?: 'feed' | 'slate';
};

/** Web EngagementBar right cluster: external share + optional boost metrics. */
export default function FeedEngagementRightActions({
    onShare,
    shares = 0,
    showMetrics = false,
    metricsOpen = false,
    onToggleMetrics,
    pillChrome = false,
    tone = 'feed',
}: Props) {
    const iconSize = pillChrome ? PILL_ACTION_ICON : ACTION_ICON;
    const idleColor = tone === 'slate' ? '#94A3B8' : '#FFFFFF';

    return (
        <View style={[styles.row, pillChrome && styles.rowPill]}>
            {onShare ? (
                <TouchableOpacity
                    onPress={onShare}
                    style={[styles.shareButton, pillChrome && styles.pill]}
                    accessibilityLabel={`Share post, ${shares} shares`}
                    accessibilityRole="button"
                >
                    <FeedLiveShareIcon size={iconSize} color={idleColor} />
                    <Text
                        style={[
                            styles.count,
                            pillChrome && styles.countPill,
                            tone === 'slate' && styles.countSlate,
                            { color: idleColor },
                        ]}
                    >
                        {shares}
                    </Text>
                </TouchableOpacity>
            ) : null}
            {showMetrics && onToggleMetrics ? (
                <TouchableOpacity
                    onPress={onToggleMetrics}
                    style={[styles.button, pillChrome && styles.pill]}
                    accessibilityLabel="Toggle boost metrics"
                >
                    <FeedBarChartIcon
                        size={iconSize}
                        color={metricsOpen ? BRAND_ACTIVE : idleColor}
                    />
                </TouchableOpacity>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: 8,
        flexShrink: 0,
        zIndex: 1,
    },
    rowPill: {
        columnGap: 4,
        flexShrink: 1,
        minWidth: 0,
    },
    shareButton: {
        minHeight: ACTION_HIT,
        minWidth: ACTION_HIT,
        paddingHorizontal: 2,
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: 3,
        borderRadius: ACTION_HIT / 2,
    },
    button: {
        width: ACTION_HIT,
        height: ACTION_HIT,
        borderRadius: ACTION_HIT / 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pill: {
        backgroundColor: 'rgba(255, 255, 255, 0.15)',
        borderRadius: 20,
        paddingHorizontal: 8,
        paddingVertical: 5,
        minWidth: 0,
        minHeight: 0,
        width: undefined,
        height: undefined,
        columnGap: 4,
    },
    count: {
        fontSize: FEED_UI.type.actionCount,
        fontWeight: '500',
        includeFontPadding: false,
        color: '#FFFFFF',
        fontVariant: ['tabular-nums'],
    },
    countSlate: {
        fontSize: 13,
        fontWeight: '500',
    },
    countPill: {
        fontSize: 11,
        fontWeight: '600',
    },
});
