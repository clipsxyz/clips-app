import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Pressable as GesturePressable } from 'react-native-gesture-handler';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import type { Post } from '../types';
import { useAuth } from '../context/Auth';
import { getAvatarForHandle } from '../api/users';
import { useFollowState } from '../hooks/useFollowState';
import Avatar from './Avatar.native';
import StoryRingAvatar from './StoryRingAvatar.native';
import VerifiedBadge from './VerifiedBadge.native';
import { getCuratedPostLabel, getPostSocialSourceLabel, getReclipDisplay, reclipAttributionParts } from '../utils/feedPostMeta';
import { FEED_UI } from '../constants/feedUiTokens';
import { hasPendingFollowRequest, isProfilePrivate } from '../api/privacy';
import { resolveVerifiedAccountType } from '../utils/verifiedBadge';
import FeedFollowPill from './FeedFollowPill.native';
import FollowPillIcon from './FollowPillIcon.native';
import FollowConfirmSheet from './FollowConfirmSheet.native';
import { hapticLight } from '../utils/hapticsNative';
import { suppressFeedCardMediaTap } from '../utils/feedCardMediaTapGuardNative';

/** Circular profile photo: 32×32, fully round. */
const FEED_HEADER_AVATAR_SIZE = 32;

export type FeedPostHeaderProps = {
    post: Post;
    viewerHandle?: string | null;
    isCurrentUser: boolean;
    isOverlaid?: boolean;
    /** Top chrome for text-only feed (avatar + handle on transparent canvas). */
    variant?: 'default' | 'textOnlyChrome';
    /** Newsfeed-only: viewfinder follow pill matching the Menu pill, swapping to a tick when following. */
    inlineFollowIcon?: boolean;
    onFollow?: () => Promise<void>;
    onProfileMenuPress?: () => void;
    /**
     * Avatar tap. Receives the live "has unviewed active stories" value so the
     * caller can open the story player, or fall back to the profile screen.
     */
    onAvatarPress?: (hasStory: boolean) => void;
    onOverflowPress?: () => void;
    onHasStoryChange?: (hasStory: boolean) => void;
    menuAnchorRef?: React.Ref<View>;
};

export default function FeedPostHeader({
    post,
    viewerHandle,
    isCurrentUser,
    isOverlaid = false,
    variant = 'default',
    inlineFollowIcon = false,
    onFollow,
    onProfileMenuPress,
    onAvatarPress,
    onOverflowPress,
    onHasStoryChange,
    menuAnchorRef,
}: FeedPostHeaderProps) {
    const { user } = useAuth();
    const [followBusy, setFollowBusy] = useState(false);
    const [followConfirmOpen, setFollowConfirmOpen] = useState(false);
    const [reclipMorePostId, setReclipMorePostId] = useState<string | null>(null);

    const { isReclip, displayHandle, profileHandle, reclipperHandle, authorFollowing } = getReclipDisplay(post, viewerHandle ?? user?.handle);
    const safeHandle = String(displayHandle || post.userHandle || 'User').trim() || 'User';
    const safeProfileHandle = String(profileHandle || post.userHandle || safeHandle).trim() || safeHandle;
    const reclipperLabel = String(reclipperHandle || '').replace(/^@/, '').trim();
    const reclipParts = reclipAttributionParts(post.reclipAttributionHandles);
    const combinedReclipLabel = reclipParts.label;
    const reclipMoreNames = reclipParts.rest;
    const reclipMoreOpen = reclipMorePostId === post.id && reclipMoreNames.length > 0;
    const reclipperAvatar = post.avatarUrl || getAvatarForHandle(reclipperHandle);
    const socialSourceLabel = getPostSocialSourceLabel(post);
    const curatedLabel = getCuratedPostLabel(post);
    const viewer = viewerHandle ?? user?.handle;
    const isFollowingFromProps = authorFollowing;
    const serverRequested = isReclip
        ? post.originalAuthorFollowRequested === true
        : post.isFollowRequested === true;
    const hasPendingRequestFromProps = Boolean(
        !isCurrentUser &&
            !isFollowingFromProps &&
            (serverRequested ||
                (viewer &&
                    isProfilePrivate(safeProfileHandle) &&
                    hasPendingFollowRequest(viewer, safeProfileHandle))),
    );
    // Live follow state keyed on the author handle: a follow/unfollow on View Profile
    // (or a quick menu) updates this header immediately, without a feed refetch.
    const { isFollowing: liveFollowing, hasPendingRequest } = useFollowState({
        userId: isReclip ? undefined : post.user_id,
        handle: safeProfileHandle,
        isFollowing: isFollowingFromProps,
        hasPendingRequest: hasPendingRequestFromProps,
    });
    const viewerId = user?.id != null ? String(user.id) : undefined;
    const [optimisticFollowing, setOptimisticFollowing] = useState<boolean | null>(null);
    useEffect(() => {
        setOptimisticFollowing(null);
    }, [post.id, safeProfileHandle]);
    useEffect(() => {
        if (optimisticFollowing == null) return;
        if (liveFollowing === optimisticFollowing) {
            setOptimisticFollowing(null);
            return;
        }
        const timer = setTimeout(() => setOptimisticFollowing(null), 4000);
        return () => clearTimeout(timer);
    }, [liveFollowing, optimisticFollowing]);
    // Live cache / post props are the follow graph. A leftover local Following
    // tick must not paint over a server Follow, or the Following feed looks empty
    // while every card still claims the viewer already follows that author.
    const isFollowing = optimisticFollowing ?? liveFollowing;

    const viewerMatchesAuthor =
        !!viewer &&
        viewer.replace(/^@/, '').trim().toLowerCase() === safeProfileHandle.replace(/^@/, '').trim().toLowerCase();
    const avatarSrc = isReclip
        ? post.originalUserAvatarUrl || getAvatarForHandle(safeProfileHandle)
        : isCurrentUser
          ? user?.avatarUrl || post.avatarUrl || getAvatarForHandle(safeProfileHandle)
          : post.avatarUrl || getAvatarForHandle(safeProfileHandle);

    const verifiedAccountType = resolveVerifiedAccountType(
        isCurrentUser ? user?.accountType : post.userAccountType,
    );

    // Add Yours badge border spectrum — ring only; readout stays white/readable.
    const RECLIP_BRAND = ['#22C55E', '#FFD400', '#FF4D9A'] as const;
    const reclipColor = isOverlaid ? 'rgba(255,255,255,0.95)' : '#E5E7EB';

    const showAvatar = variant === 'default' || variant === 'textOnlyChrome';
    const followLabel: 'Follow' | 'Following' | 'Requested' = isFollowing
        ? 'Following'
        : hasPendingRequest
          ? 'Requested'
          : 'Follow';
    const pressFollow = () => {
        if (!onFollow || followBusy) return;
        if (!hasPendingRequest) {
            setOptimisticFollowing(!isFollowing);
        }
        setFollowBusy(true);
        void onFollow().finally(() => setFollowBusy(false));
    };
    const requestFollowFromPill = () => {
        if (!onFollow || followBusy) return;
        if (inlineFollowIcon && !isFollowing && !hasPendingRequest) {
            setFollowConfirmOpen(true);
            return;
        }
        pressFollow();
    };
    const avatarBlock = showAvatar ? (
        <View
            style={[styles.avatarWrap, { width: FEED_HEADER_AVATAR_SIZE, height: FEED_HEADER_AVATAR_SIZE }]}
            collapsable={false}
        >
            <View style={styles.avatarHit}>
                <StoryRingAvatar
                    handle={safeProfileHandle}
                    src={avatarSrc}
                    name={safeHandle.replace(/^@/, '').split('@')[0] || 'User'}
                    size={FEED_HEADER_AVATAR_SIZE}
                    viewerId={viewerId}
                    gapColor="transparent"
                    onHasStoryChange={onHasStoryChange}
                    onPress={(unseen) => {
                        if (onAvatarPress) {
                            onAvatarPress(unseen);
                            return;
                        }
                        onProfileMenuPress?.();
                    }}
                />
            </View>
        </View>
    ) : null;

    const handleRow = (
        <View style={[styles.handleRow, styles.handleRowSolo]}>
            <TouchableOpacity onPress={onProfileMenuPress} activeOpacity={0.85} style={styles.handleBtn}>
                <Text style={styles.handleText} numberOfLines={1}>
                    {safeHandle}
                </Text>
                <View style={styles.verifiedBadge}>
                    <VerifiedBadge accountType={verifiedAccountType} size={14} />
                </View>
            </TouchableOpacity>
        </View>
    );

    const chrome = (
        <View style={[styles.row, variant === 'textOnlyChrome' && styles.textOnlyRow]}>
            <View style={styles.left}>
                {isReclip ? (
                    <View style={styles.reclipBlock}>
                        <LinearGradient
                            colors={[...RECLIP_BRAND]}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={styles.reclipRing}
                        >
                            <View style={styles.reclipInner}>
                                <View style={styles.reclipRow}>
                                    {reclipperAvatar ? (
                                        <Avatar
                                            src={reclipperAvatar}
                                            name={reclipperLabel || 'User'}
                                            size={16}
                                            hideBorder
                                        />
                                    ) : null}
                                    <Icon name="repeat" size={FEED_UI.type.reclip} color={reclipColor} />
                                    <Text
                                        style={[styles.reclipText, styles.reclipTextShrink, { color: reclipColor }]}
                                        numberOfLines={1}
                                    >
                                        {combinedReclipLabel || `${reclipperLabel || 'User'} reclipped`}
                                    </Text>
                                    {reclipMoreNames.length > 0 ? (
                                        <TouchableOpacity
                                            onPress={() => setReclipMorePostId(reclipMoreOpen ? null : post.id)}
                                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                                            accessibilityRole="button"
                                            accessibilityLabel="More people who reclipped"
                                        >
                                            <Text style={[styles.reclipText, { color: reclipColor }]}>more</Text>
                                        </TouchableOpacity>
                                    ) : null}
                                </View>
                            </View>
                        </LinearGradient>
                        {reclipMoreOpen ? (
                            <View style={styles.reclipMoreList}>
                                {reclipMoreNames.map((name) => (
                                    <Text key={name} style={[styles.reclipText, { color: reclipColor }]} numberOfLines={1}>
                                        {name}
                                    </Text>
                                ))}
                            </View>
                        ) : null}
                    </View>
                ) : null}
                <View style={styles.identityRow}>
                    {avatarBlock}
                    {handleRow}
                </View>
                {socialSourceLabel || curatedLabel ? (
                    <View style={styles.metaPillsRow}>
                        {socialSourceLabel ? (
                            <View
                                style={[
                                    styles.socialPill,
                                    isOverlaid ? styles.socialPillOverlay : styles.socialPillDefault,
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.socialPillText,
                                        { color: isOverlaid ? 'rgba(255,255,255,0.95)' : '#D1D5DB' },
                                    ]}
                                >
                                    {socialSourceLabel}
                                </Text>
                            </View>
                        ) : null}
                        {curatedLabel ? (
                            <View style={styles.curatedPill}>
                                <Text style={styles.curatedPillText}>{curatedLabel}</Text>
                            </View>
                        ) : null}
                    </View>
                ) : null}
            </View>
            <View style={inlineFollowIcon ? styles.rightInline : styles.right}>
                {!viewerMatchesAuthor && onFollow ? (
                    inlineFollowIcon ? (
                        hasPendingRequest && !isFollowing ? (
                            <GesturePressable
                                onPressIn={() => {
                                    // Overlay Follow sits on the media tap layer; stamp before
                                    // the RNGH single-tap can open Scenes / the still viewer.
                                    suppressFeedCardMediaTap();
                                }}
                                onPress={() => {
                                    suppressFeedCardMediaTap();
                                    hapticLight();
                                    pressFollow();
                                }}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                style={[styles.inlineFollowPending, followBusy && styles.inlineFollowBtnBusy]}
                                accessibilityRole="button"
                                accessibilityLabel={followLabel}
                                accessibilityState={{ busy: followBusy, selected: isFollowing }}
                            >
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfTL]} />
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfTR]} />
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfBL]} />
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfBR]} />
                                <Icon name="time-outline" size={13} color="rgba(255,255,255,0.92)" />
                            </GesturePressable>
                        ) : (
                            <FollowPillIcon
                                key={isFollowing ? 'following' : 'follow'}
                                following={isFollowing}
                                onPressIn={() => {
                                    // Overlay Follow sits on the media tap layer; stamp before
                                    // the RNGH single-tap can open Scenes / the still viewer.
                                    suppressFeedCardMediaTap();
                                }}
                                onPress={() => {
                                    suppressFeedCardMediaTap();
                                    hapticLight();
                                    requestFollowFromPill();
                                }}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                accessibilityLabel={followLabel}
                                accessibilityState={{ busy: followBusy, selected: isFollowing }}
                            />
                        )
                    ) : (
                        <FeedFollowPill
                            label={followLabel}
                            isFollowing={isFollowing}
                            busy={followBusy}
                            recycleKey={`${post.id}:${safeProfileHandle}`}
                            onPress={pressFollow}
                            isOverlaid={isOverlaid && variant !== 'textOnlyChrome'}
                        />
                    )
                ) : null}
                {onOverflowPress ? (
                    <GesturePressable
                        onPress={onOverflowPress}
                        style={inlineFollowIcon ? styles.menuPillViewfinder : styles.menuPill}
                        hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Post options"
                    >
                        {inlineFollowIcon ? (
                            <>
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfTL]} />
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfTR]} />
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfBL]} />
                                <View pointerEvents="none" style={[styles.vfCorner, styles.vfBR]} />
                            </>
                        ) : null}
                        <Icon name="flash" size={11} color="#FFFFFF" />
                        <Text style={styles.menuPillText}>Menu</Text>
                    </GesturePressable>
                ) : null}
            </View>
        </View>
    );

    const followSheet = (
        <FollowConfirmSheet
            visible={followConfirmOpen}
            handle={safeProfileHandle}
            onCancel={() => setFollowConfirmOpen(false)}
            onConfirm={() => {
                setFollowConfirmOpen(false);
                pressFollow();
            }}
        />
    );

    if (variant === 'textOnlyChrome') {
        return (
            <>
                <View ref={menuAnchorRef} collapsable={false} style={styles.textOnlyChromeWrap}>
                    {chrome}
                </View>
                {followSheet}
            </>
        );
    }

    return (
        <>
            <View
                ref={menuAnchorRef}
                collapsable={false}
                style={[styles.wrap, isOverlaid && styles.wrapOverlaid]}
                pointerEvents="box-none"
            >
                {isOverlaid ? (
                    <LinearGradient
                        colors={['rgba(0,0,0,0.62)', 'rgba(0,0,0,0.28)', 'transparent']}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={styles.overlayScrim}
                        pointerEvents="none"
                    />
                ) : null}
                <View style={styles.content}>{chrome}</View>
            </View>
            {followSheet}
        </>
    );
}

const styles = StyleSheet.create({
    // Web PostHeader: `px-3 pt-3 pb-2`
    wrap: {
        position: 'relative',
        width: '100%',
        minHeight: 56,
        paddingHorizontal: 10,
        paddingVertical: 6,
        justifyContent: 'center',
        backgroundColor: '#000000',
        overflow: 'visible',
        zIndex: 12,
    },
    wrapOverlaid: {
        backgroundColor: 'transparent',
        // No elevation — elevated full-width headers steal media taps on Android even with box-none.
    },
    overlayScrim: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: 128,
    },
    content: {
        zIndex: 1,
    },
    textOnlyChromeWrap: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        marginBottom: 0,
        backgroundColor: 'transparent',
        zIndex: 10,
    },
    textOnlyRow: {
        paddingHorizontal: 0,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    left: {
        flex: 1,
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        minWidth: 0,
        paddingRight: 8,
        gap: 2,
        overflow: 'visible',
    },
    /** Avatar + handle share one baseline. */
    identityRow: {
        flexDirection: 'row',
        alignItems: 'center',
        minWidth: 0,
        maxWidth: '100%',
        height: FEED_HEADER_AVATAR_SIZE,
        overflow: 'visible',
    },
    right: {
        flexDirection: 'column',
        alignItems: 'flex-end',
        justifyContent: 'center',
        gap: 6,
        flexShrink: 0,
    },
    rightInline: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 10,
        flexShrink: 0,
    },
    inlineFollowPending: {
        width: 22,
        height: 22,
        borderRadius: 3,
        backgroundColor: 'rgba(0,0,0,0.22)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    inlineFollowBtnBusy: {
        opacity: 0.6,
    },
    avatarWrap: {
        position: 'relative',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        // Fixed slot = photo size; story ring may paint outside without shifting the handle.
        overflow: 'visible',
    },
    avatarHit: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    handleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        minWidth: 0,
    },
    handleRowSolo: {
        height: FEED_HEADER_AVATAR_SIZE,
    },
    reclipBlock: {
        maxWidth: '100%',
        marginBottom: 4,
    },
    reclipRing: {
        alignSelf: 'flex-start',
        maxWidth: '100%',
        borderRadius: 10,
        padding: 1.5,
    },
    reclipInner: {
        borderRadius: 8.5,
        backgroundColor: 'rgba(0,0,0,0.82)',
        paddingHorizontal: 8,
        paddingVertical: 3,
        maxWidth: '100%',
    },
    reclipRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        maxWidth: '100%',
    },
    reclipTextShrink: {
        flexShrink: 1,
    },
    reclipMoreList: {
        marginTop: 4,
        marginLeft: 8,
        gap: 2,
    },
    reclipAvatar: {
        width: 16,
        height: 16,
        borderRadius: 8,
        backgroundColor: '#374151',
    },
    // Web: `text-xs` — optically bumped for phone Instagram weight
    reclipText: {
        fontSize: FEED_UI.type.reclip,
    },
    handleBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 1,
        minWidth: 0,
        height: FEED_HEADER_AVATAR_SIZE,
    },
    // Web feed: `text-xs font-semibold`
    handleText: {
        marginLeft: 10,
        fontSize: 14,
        fontWeight: '600',
        color: '#FFFFFF',
        flexShrink: 1,
        includeFontPadding: false,
        textAlignVertical: 'center',
        lineHeight: 18,
        textShadowColor: 'rgba(0,0,0,0.45)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 3,
    },
    verifiedBadge: {
        marginLeft: 4,
        width: 14,
        height: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    socialPill: {
        alignSelf: 'flex-start',
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
        marginTop: 2,
        borderWidth: 1,
    },
    socialPillOverlay: {
        backgroundColor: 'rgba(255,255,255,0.15)',
        borderColor: 'rgba(255,255,255,0.25)',
    },
    socialPillDefault: {
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderColor: 'rgba(255,255,255,0.12)',
    },
    socialPillText: {
        fontSize: 10,
        fontWeight: '600',
    },
    metaPillsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 2,
    },
    curatedPill: {
        alignSelf: 'flex-start',
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 3,
        backgroundColor: 'rgba(30,19,68,0.72)',
        borderWidth: 1,
        borderColor: 'rgba(216,180,254,0.18)',
    },
    curatedPillText: {
        fontSize: 10,
        fontWeight: '600',
        color: '#D8B4FE',
    },
    /** Compact TikTok-style badge: translucent chip with list icon + Menu. */
    menuPill: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        backgroundColor: 'rgba(255,255,255,0.14)',
        borderRadius: 6,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    /** Newsfeed-only viewfinder Menu pill framed by four rounded corner brackets. */
    menuPillViewfinder: {
        position: 'relative',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        height: 22,
        paddingHorizontal: 9,
        backgroundColor: 'rgba(0,0,0,0.22)',
        borderRadius: 3,
    },
    vfCorner: {
        position: 'absolute',
        width: 6,
        height: 6,
        borderColor: 'rgba(255,255,255,0.92)',
    },
    vfTL: {
        top: 0,
        left: 0,
        borderTopWidth: 1.8,
        borderLeftWidth: 1.8,
        borderTopLeftRadius: 3,
    },
    vfTR: {
        top: 0,
        right: 0,
        borderTopWidth: 1.8,
        borderRightWidth: 1.8,
        borderTopRightRadius: 3,
    },
    vfBL: {
        bottom: 0,
        left: 0,
        borderBottomWidth: 1.8,
        borderLeftWidth: 1.8,
        borderBottomLeftRadius: 3,
    },
    vfBR: {
        bottom: 0,
        right: 0,
        borderBottomWidth: 1.8,
        borderRightWidth: 1.8,
        borderBottomRightRadius: 3,
    },
    menuPillText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '600',
        includeFontPadding: false,
    },
});
