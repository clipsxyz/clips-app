import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Avatar from '../Avatar';
import PromotedBadge from '../PromotedBadge.native';
import VerifiedBadge from '../VerifiedBadge.native';

type Props = {
    avatarRef: React.RefObject<View | null>;
    avatarUrl?: string;
    userHandle: string;
    /** Compact stamp beside the name, e.g. "33m ago". */
    postedAgo?: string;
    /** Top of the rounded story card, so the row sits under the progress line. */
    contentTop?: number;
    accountType?: string | null;
    showFollowBadge: boolean;
    followLoading?: boolean;
    /** Paid Short opened from the newsfeed Shorts rail. */
    showPromoted?: boolean;
    showVideoMute: boolean;
    isMuted: boolean;
    onAvatarPress: () => void;
    /** + on the avatar follows immediately */
    onFollowPress?: () => void;
    onToggleMute: () => void;
    onClose: () => void;
    /** Owner-only: delete this Short (shown beside the close X). */
    onDelete?: () => void;
    /** Viewer-only: report this Short (same flow as feed postcards). */
    onReport?: () => void;
};

export default function StoryViewerHeader({
    avatarRef,
    avatarUrl,
    userHandle,
    postedAgo = '',
    contentTop = 0,
    accountType,
    showFollowBadge,
    followLoading,
    showPromoted = false,
    showVideoMute,
    isMuted,
    onAvatarPress,
    onFollowPress,
    onToggleMute,
    onClose,
    onDelete,
    onReport,
}: Props) {
    const displayName = userHandle.replace(/^@/, '');

    return (
        <View
            style={[styles.header, { paddingTop: contentTop }]}
            pointerEvents="box-none"
        >
            <LinearGradient
                pointerEvents="none"
                colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0.12)', 'transparent']}
                locations={[0, 0.55, 1]}
                style={styles.headerFade}
            />
            <View style={styles.left} pointerEvents="box-none">
                <View ref={avatarRef} collapsable={false}>
                    <View style={styles.avatarWrap}>
                        <TouchableOpacity onPress={onAvatarPress} activeOpacity={0.85}>
                            <Avatar
                                src={avatarUrl}
                                name={displayName}
                                size="sm"
                                hideBorder
                            />
                        </TouchableOpacity>
                        {showFollowBadge ? (
                            <TouchableOpacity
                                style={styles.followBadge}
                                onPress={onFollowPress}
                                disabled={followLoading || !onFollowPress}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                accessibilityRole="button"
                                accessibilityLabel="Follow"
                            >
                                <Icon name="add" size={10} color="#fff" />
                            </TouchableOpacity>
                        ) : null}
                    </View>
                </View>
                <TouchableOpacity style={styles.nameCol} onPress={onAvatarPress} activeOpacity={0.85}>
                    <View style={styles.handleRow}>
                        <Text style={styles.handle} numberOfLines={1}>
                            {displayName}
                        </Text>
                        <VerifiedBadge accountType={accountType} size={13} />
                        {postedAgo ? (
                            <Text style={styles.timeText} numberOfLines={1}>
                                {postedAgo}
                            </Text>
                        ) : null}
                    </View>
                    {showPromoted ? (
                        <View style={styles.promotedWrap}>
                            <PromotedBadge />
                        </View>
                    ) : null}
                </TouchableOpacity>
            </View>

            <View style={styles.right} pointerEvents="auto">
                {showVideoMute ? (
                    <TouchableOpacity
                        onPress={onToggleMute}
                        style={styles.muteBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel={isMuted ? 'Unmute story' : 'Mute story'}
                    >
                        <Icon
                            name={isMuted ? 'volume-mute' : 'volume-high'}
                            size={16}
                            color="#fff"
                        />
                    </TouchableOpacity>
                ) : null}
                {onDelete ? (
                    <TouchableOpacity
                        onPress={onDelete}
                        style={styles.deleteBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Delete from Shorts"
                    >
                        <Icon name="trash-outline" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                ) : null}
                {onReport ? (
                    <TouchableOpacity
                        onPress={onReport}
                        style={styles.reportBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Report Short"
                    >
                        <Icon name="flag-outline" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                    onPress={onClose}
                    style={styles.closeBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Close story"
                >
                        <Icon name="close" size={22} color="#fff" />
                </TouchableOpacity>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    header: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 130,
        elevation: Platform.OS === 'android' ? 130 : 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingBottom: 10,
    },
    headerFade: {
        ...StyleSheet.absoluteFill,
    },
    left: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minWidth: 0,
        paddingRight: 8,
    },
    avatarWrap: { position: 'relative' },
    followBadge: {
        position: 'absolute',
        right: -2,
        bottom: -2,
        width: 16,
        height: 16,
        borderRadius: 8,
        backgroundColor: '#06B6D4',
        borderWidth: 1,
        borderColor: 'rgba(0,0,0,0.5)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2,
    },
    nameCol: { flex: 1, minWidth: 0, gap: 2 },
    promotedWrap: {
        alignSelf: 'flex-start',
        marginTop: 2,
        transform: [{ scale: 0.92 }],
    },
    handleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        minWidth: 0,
        maxWidth: '100%',
    },
    handle: {
        color: '#fff',
        fontSize: 15,
        fontWeight: '700',
        flexShrink: 1,
        textShadowColor: 'rgba(0,0,0,0.45)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    timeText: {
        color: 'rgba(255,255,255,0.78)',
        fontSize: 13,
        fontWeight: '500',
        flexShrink: 0,
        marginLeft: 2,
    },
    right: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        zIndex: 140,
        elevation: Platform.OS === 'android' ? 140 : 0,
    },
    muteBtn: {
        padding: 6,
        zIndex: 141,
        elevation: Platform.OS === 'android' ? 141 : 0,
    },
    deleteBtn: {
        padding: 6,
        marginRight: 2,
        zIndex: 141,
        elevation: Platform.OS === 'android' ? 141 : 0,
    },
    reportBtn: {
        padding: 6,
        marginRight: 2,
        zIndex: 141,
        elevation: Platform.OS === 'android' ? 141 : 0,
    },
    closeBtn: {
        padding: 6,
        zIndex: 141,
        elevation: Platform.OS === 'android' ? 141 : 0,
    },
});
