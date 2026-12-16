import React, { useMemo } from 'react';
import {
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Avatar from './Avatar.native';
import { getAvatarForHandle } from '../api/users';
import { ox } from '../constants/nativeOpticalScale';
import {
    isStories24AddYoursHandle,
    normalizeStories24Handle,
    orderStories24RailItems,
    stories24RailItemIsSeen,
    type Stories24RailItem,
} from '../utils/stories24Rail';
import {
    STORY_GRADIENT_RING_COLORS,
    STORY_GRADIENT_RING_END,
    STORY_GRADIENT_RING_START,
    STORY_RING_SEEN_COLOR,
} from '../utils/storyRingNative';

/** Match Inbox `storiesRailScroll` height (ring + label). */
export const INBOX_STYLE_SHORTS_RAIL_HEIGHT = ox(56) + ox(4) + ox(16);

type Props = {
    items: Stories24RailItem[];
    viewerHandle?: string | null;
    onOpenStory: (item: Stories24RailItem, railHandles: string[]) => void;
    onAddYours?: () => void;
};

/**
 * Circular Shorts tray — same ring + handle layout as Inbox.
 */
export default function InboxStyleShortsRail({
    items,
    viewerHandle,
    onOpenStory,
    onAddYours,
}: Props) {
    const ordered = useMemo(
        () => orderStories24RailItems(items, viewerHandle),
        [items, viewerHandle],
    );

    const railHandles = useMemo(
        () =>
            ordered
                .map((item) => item.handle)
                .filter((h) => !!h && !isStories24AddYoursHandle(h)),
        [ordered],
    );

    const circles = useMemo(
        () => ordered.filter((item) => item.handle && !isStories24AddYoursHandle(item.handle)),
        [ordered],
    );

    const hasAddYours = ordered.some((item) => isStories24AddYoursHandle(item.handle));
    const viewerKey = normalizeStories24Handle(viewerHandle || '');

    if (circles.length === 0 && !hasAddYours) {
        return null;
    }

    return (
        <View style={styles.wrap}>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.scroll}
                contentContainerStyle={styles.row}
            >
                {hasAddYours || onAddYours ? (
                    <TouchableOpacity
                        style={styles.item}
                        onPress={() => onAddYours?.()}
                        accessibilityLabel="Add yours"
                    >
                        <View style={[styles.ring, styles.addRing]}>
                            <View style={styles.ringInner}>
                                <Avatar
                                    src={
                                        (viewerKey && getAvatarForHandle(viewerKey)) ||
                                        undefined
                                    }
                                    name={viewerHandle || 'You'}
                                    size={ox(48)}
                                    hideBorder
                                />
                            </View>
                            <View style={styles.addBadge}>
                                <Text style={styles.addBadgeText}>+</Text>
                            </View>
                        </View>
                        <Text style={styles.label} numberOfLines={1}>
                            Your Short
                        </Text>
                    </TouchableOpacity>
                ) : null}

                {circles.map((item) => {
                    const seen = stories24RailItemIsSeen(item);
                    const avatar = (
                        <Avatar
                            src={item.avatarUrl || getAvatarForHandle(item.handle)}
                            name={item.handle}
                            size={ox(48)}
                            hideBorder
                        />
                    );
                    return (
                        <TouchableOpacity
                            key={item.handle}
                            style={styles.item}
                            onPress={() => onOpenStory(item, railHandles)}
                            accessibilityLabel={`Open Short from ${item.handle}`}
                        >
                            {seen ? (
                                <View style={[styles.ring, styles.ringSeen]}>
                                    <View style={styles.ringInner}>{avatar}</View>
                                </View>
                            ) : (
                                <LinearGradient
                                    colors={[...STORY_GRADIENT_RING_COLORS]}
                                    start={STORY_GRADIENT_RING_START}
                                    end={STORY_GRADIENT_RING_END}
                                    style={styles.ring}
                                >
                                    <View style={styles.ringInner}>{avatar}</View>
                                </LinearGradient>
                            )}
                            <Text style={styles.label} numberOfLines={1}>
                                {item.handle.replace(/^@/, '')}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        width: '100%',
    },
    scroll: {
        flexGrow: 0,
        flexShrink: 0,
        height: INBOX_STYLE_SHORTS_RAIL_HEIGHT,
    },
    row: {
        flexDirection: 'row',
        paddingHorizontal: ox(12),
        paddingBottom: ox(4),
        gap: ox(12),
        alignItems: 'flex-start',
    },
    item: {
        width: ox(72),
        alignItems: 'center',
        gap: ox(4),
    },
    ring: {
        width: ox(56),
        height: ox(56),
        borderRadius: ox(28),
        padding: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringInner: {
        width: '100%',
        height: '100%',
        borderRadius: 999,
        backgroundColor: '#000',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    ringSeen: {
        backgroundColor: STORY_RING_SEEN_COLOR,
    },
    addRing: {
        backgroundColor: 'rgba(255,255,255,0.22)',
    },
    addBadge: {
        position: 'absolute',
        right: 0,
        bottom: 0,
        width: ox(18),
        height: ox(18),
        borderRadius: ox(9),
        backgroundColor: '#3B82F6',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: '#000',
    },
    addBadgeText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
        marginTop: -1,
    },
    label: {
        maxWidth: ox(72),
        fontSize: ox(11),
        lineHeight: ox(16),
        color: '#D1D5DB',
        textAlign: 'center',
    },
});
