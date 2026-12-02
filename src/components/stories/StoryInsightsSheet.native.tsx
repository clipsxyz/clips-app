import React, { useEffect, useState } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    ActivityIndicator,
    Image,
} from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Icon from 'react-native-vector-icons/Ionicons';
import Avatar from '../Avatar';
import { getFollowedUsers } from '../../api/posts';
import { toggleFollow } from '../../api/client';
import { fetchStoryInsights, storyViewerIdentities } from '../../api/stories';
import { getAvatarForHandle } from '../../api/users';
import type { Story, StoryViewerIdentity } from '../../types';
import { timeAgo } from '../../utils/timeAgo';
import GazetteerBottomSheetModal, { GAZETTEER_SHEET_INBOX } from '../GazetteerBottomSheetModal.native';
import { UCL_CANVAS_NAVY, UCL_TEXT_PLACEHOLDER, UCL_TEXT_PRIMARY } from '../../theme/gazetteerAmbientNative';

type Props = {
    visible: boolean;
    onClose: () => void;
    storyId: string;
    story: Story;
    currentUserId: string;
    currentUserHandle: string;
    avatarMap: Record<string, string | undefined>;
    navigation: { navigate: (screen: string, params?: object) => void };
    onBeforeNavigate: () => void;
    /** Remove this Short from Stories 24. */
    onDelete?: () => void;
};

/**
 * Instagram-style owner sheet: viewers list + who reacted (emoji) + replies.
 * Replies/reactions also live in Messages; this sheet is the per-story breakdown.
 */
export default function StoryInsightsSheet({
    visible,
    onClose,
    storyId,
    story,
    currentUserId,
    currentUserHandle,
    avatarMap,
    navigation,
    onBeforeNavigate,
    onDelete,
}: Props) {
    const [tab, setTab] = useState<'viewers' | 'reactions' | 'replies'>('viewers');
    const [viewerFollowMap, setViewerFollowMap] = useState<Record<string, boolean>>({});
    const [followLoadingHandle, setFollowLoadingHandle] = useState<string | null>(null);
    const [remoteViewers, setRemoteViewers] = useState<StoryViewerIdentity[] | null>(null);
    const [remoteUniqueViewers, setRemoteUniqueViewers] = useState<number | null>(null);

    const ownerNorm = currentUserHandle.trim().toLowerCase();
    const activeStoryId = storyId || story.id;
    const viewsCount = Number(story.views || 0);
    const replies = (story.replies || []).filter(
        (r) => (r.userHandle || '').trim().toLowerCase() !== ownerNorm,
    );
    const reactions = (story.reactions || []).filter(
        (r) => (r.userHandle || '').trim().toLowerCase() !== ownerNorm,
    );
    const viewers = (remoteViewers ?? storyViewerIdentities(story)).filter(
        (row) => row.handle.trim().toLowerCase() !== ownerNorm,
    );
    const viewerHandles = Array.from(new Set(viewers.map((row) => row.handle)));
    const uniqueViewersCount = remoteUniqueViewers ?? story.uniqueViewers ?? viewerHandles.length;
    const storyThumb = (story.mediaUrl || '').trim();
    const storyText = (story.text || '').trim();

    useEffect(() => {
        if (!visible) setTab('viewers');
    }, [visible, activeStoryId]);

    useEffect(() => {
        if (!visible || !activeStoryId) return;
        let cancelled = false;
        void fetchStoryInsights(activeStoryId).then((payload) => {
            if (cancelled || payload.viewers.length === 0) return;
            setRemoteViewers(payload.viewers);
            setRemoteUniqueViewers(payload.uniqueViewers || payload.viewers.length);
        });
        return () => {
            cancelled = true;
        };
    }, [visible, activeStoryId]);

    useEffect(() => {
        if (!visible || tab !== 'viewers' || !currentUserId) return;
        let cancelled = false;
        void getFollowedUsers(currentUserId).then((followed) => {
            if (cancelled) return;
            const followedSet = new Set((followed || []).map((h) => (h || '').toLowerCase()));
            const next: Record<string, boolean> = {};
            viewerHandles.forEach((handle) => {
                const norm = (handle || '').toLowerCase();
                next[handle] =
                    norm === currentUserHandle.toLowerCase() || followedSet.has(norm);
            });
            setViewerFollowMap(next);
        });
        return () => {
            cancelled = true;
        };
    }, [visible, tab, currentUserId, currentUserHandle, viewerHandles.join('|')]);

    const toggleViewerFollow = async (handle: string) => {
        if (!currentUserId || followLoadingHandle) return;
        const prev = !!viewerFollowMap[handle];
        setFollowLoadingHandle(handle);
        setViewerFollowMap((m) => ({ ...m, [handle]: !prev }));
        try {
            const result = await toggleFollow(handle);
            const next =
                result?.status === 'unfollowed'
                    ? false
                    : result?.status === 'accepted' || result?.following === true
                      ? true
                      : !prev;
            setViewerFollowMap((m) => ({ ...m, [handle]: next }));
        } catch {
            setViewerFollowMap((m) => ({ ...m, [handle]: prev }));
        } finally {
            setFollowLoadingHandle(null);
        }
    };

    const openProfile = (handle: string) => {
        onBeforeNavigate();
        onClose();
        setTimeout(() => {
            navigation.navigate('ViewProfile', { handle });
        }, 100);
    };

    const openMessages = (handle: string) => {
        onBeforeNavigate();
        onClose();
        setTimeout(() => {
            navigation.navigate('Messages', { handle });
        }, 100);
    };

    return (
        <GazetteerBottomSheetModal
            visible={visible}
            onDismiss={onClose}
            snapPoints={['78%']}
            horizontalInset={0}
            backgroundStyle={GAZETTEER_SHEET_INBOX.background}
            handleIndicatorStyle={GAZETTEER_SHEET_INBOX.handle}
        >
            <BottomSheetScrollView
                contentContainerStyle={styles.content}
                style={styles.scroll}
            >
                <View style={styles.titleRow}>
                    <Text style={styles.title}>Story Insights</Text>
                    <TouchableOpacity
                        onPress={onClose}
                        style={styles.closeBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Close story insights"
                    >
                        <Icon name="close" size={22} color={UCL_TEXT_PRIMARY} />
                    </TouchableOpacity>
                </View>
                <Text style={styles.subtitle}>
                    {viewsCount} total views / Unique viewers: {uniqueViewersCount}
                </Text>

                <View style={styles.storyPreviewRow}>
                    {storyThumb && story.mediaType !== 'video' ? (
                        <Image source={{ uri: storyThumb }} style={styles.storyPreviewThumb} />
                    ) : storyText ? (
                        <View style={styles.storyPreviewTextBox}>
                            <Text style={styles.storyPreviewText} numberOfLines={4}>
                                {storyText}
                            </Text>
                        </View>
                    ) : (
                        <View style={[styles.storyPreviewThumb, styles.storyPreviewFallback]}>
                            <Icon name="images-outline" size={20} color={UCL_TEXT_PRIMARY} />
                        </View>
                    )}
                    <View style={styles.storyPreviewMeta}>
                        <Text style={styles.storyPreviewTitle} numberOfLines={1}>
                            {story.mediaType === 'video'
                                ? 'Video story'
                                : storyThumb
                                  ? 'Photo story'
                                  : 'Text story'}
                        </Text>
                        <Text style={styles.storyPreviewSub}>
                            {viewsCount} views • {reactions.length} reactions • {replies.length} replies
                        </Text>
                    </View>
                </View>

                {onDelete ? (
                    <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={onDelete}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel="Delete from Shorts"
                    >
                        <Icon name="trash-outline" size={18} color="#FCA5A5" />
                        <Text style={styles.deleteBtnText}>Delete from Shorts</Text>
                    </TouchableOpacity>
                ) : null}

                <View style={styles.tabRow}>
                    <TouchableOpacity
                        style={[styles.tab, tab === 'viewers' && styles.tabActive]}
                        onPress={() => setTab('viewers')}
                    >
                        <Text style={[styles.tabText, tab === 'viewers' && styles.tabTextActive]}>
                            Viewers ({viewsCount})
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.tab, tab === 'reactions' && styles.tabActive]}
                        onPress={() => setTab('reactions')}
                    >
                        <Text style={[styles.tabText, tab === 'reactions' && styles.tabTextActive]}>
                            Reactions ({reactions.length})
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.tab, tab === 'replies' && styles.tabActive]}
                        onPress={() => setTab('replies')}
                    >
                        <Text style={[styles.tabText, tab === 'replies' && styles.tabTextActive]}>
                            Replies ({replies.length})
                        </Text>
                    </TouchableOpacity>
                </View>

                {tab === 'viewers' ? (
                    <>
                        {viewers.length === 0 ? (
                            <Text style={styles.empty}>No viewer identities yet.</Text>
                        ) : (
                            viewers.map((viewer) => {
                                const handle = viewer.handle;
                                const label = viewer.name || viewer.username || handle;
                                return (
                                <View key={`${handle}-${viewer.viewedAt || ''}`} style={styles.viewerRow}>
                                    <TouchableOpacity
                                        style={styles.viewerMain}
                                        onPress={() => openProfile(handle)}
                                    >
                                        <Avatar
                                            src={
                                                viewer.avatarUrl ||
                                                avatarMap[handle] ||
                                                getAvatarForHandle(handle)
                                            }
                                            name={label}
                                            size="sm"
                                        />
                                        <View style={styles.viewerMeta}>
                                            <Text style={styles.viewerHandle} numberOfLines={1}>
                                                {label}
                                            </Text>
                                            <Text style={styles.viewerTime} numberOfLines={1}>
                                                {handle !== label ? `${handle} · ` : ''}
                                                {viewer.viewedAt ? timeAgo(viewer.viewedAt) : 'Viewed'}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[
                                            styles.followBtn,
                                            viewerFollowMap[handle] && styles.followBtnActive,
                                        ]}
                                        disabled={followLoadingHandle === handle}
                                        onPress={() => void toggleViewerFollow(handle)}
                                    >
                                        {followLoadingHandle === handle ? (
                                            <ActivityIndicator
                                                size="small"
                                                color={
                                                    viewerFollowMap[handle]
                                                        ? UCL_TEXT_PRIMARY
                                                        : UCL_CANVAS_NAVY
                                                }
                                            />
                                        ) : (
                                            <Text
                                                style={[
                                                    styles.followBtnText,
                                                    viewerFollowMap[handle] && styles.followBtnTextActive,
                                                ]}
                                            >
                                                {viewerFollowMap[handle] ? 'Following' : 'Follow'}
                                            </Text>
                                        )}
                                    </TouchableOpacity>
                                </View>
                                );
                            })
                        )}
                    </>
                ) : tab === 'reactions' ? (
                    reactions.length === 0 ? (
                        <Text style={styles.empty}>
                            No reactions from others yet. When someone reacts, it also appears in Messages with this story attached.
                        </Text>
                    ) : (
                        reactions.map((reaction) => (
                            <TouchableOpacity
                                key={`${reaction.id || reaction.userHandle}-${reaction.emoji}`}
                                style={styles.reactionRow}
                                onPress={() => openMessages(reaction.userHandle)}
                            >
                                <Avatar
                                    src={
                                        avatarMap[reaction.userHandle] ||
                                        getAvatarForHandle(reaction.userHandle)
                                    }
                                    name={reaction.userHandle}
                                    size="sm"
                                />
                                <View style={styles.reactionMain}>
                                    <Text style={styles.viewerHandle} numberOfLines={1}>
                                        {reaction.userHandle}
                                    </Text>
                                    <Text style={styles.reactionHint}>Open in Messages</Text>
                                </View>
                                <Text style={styles.reactionEmoji}>{reaction.emoji}</Text>
                            </TouchableOpacity>
                        ))
                    )
                ) : replies.length === 0 ? (
                    <Text style={styles.empty}>
                        No replies from others yet. Story replies land in Messages with a preview of this story.
                    </Text>
                ) : (
                    replies.map((reply) => (
                        <TouchableOpacity
                            key={reply.id}
                            style={styles.replyCard}
                            onPress={() => openMessages(reply.userHandle)}
                        >
                            <View style={styles.replyHeader}>
                                <Text style={styles.replyUser}>{reply.userHandle}</Text>
                                <Text style={styles.replyTime}>{timeAgo(reply.createdAt)}</Text>
                            </View>
                            <Text style={styles.replyText}>{reply.text}</Text>
                            <Text style={styles.reactionHint}>Open in Messages</Text>
                        </TouchableOpacity>
                    ))
                )}
            </BottomSheetScrollView>
        </GazetteerBottomSheetModal>
    );
}

const styles = StyleSheet.create({
    scroll: { flex: 1 },
    content: {
        paddingTop: 24,
        paddingHorizontal: 16,
        paddingBottom: 40,
    },
    deleteBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginBottom: 16,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(252,165,165,0.4)',
        backgroundColor: 'rgba(127,29,29,0.28)',
    },
    deleteBtnText: {
        color: '#FCA5A5',
        fontSize: 14,
        fontWeight: '700',
    },
    titleRow: {
        position: 'relative',
        minHeight: 38,
        justifyContent: 'center',
        paddingRight: 40,
        marginBottom: 8,
    },
    title: { color: UCL_TEXT_PRIMARY, fontSize: 16, fontWeight: '600' },
    subtitle: {
        color: '#E2E8F0',
        fontSize: 13,
        lineHeight: 18,
        marginBottom: 16,
    },
    closeBtn: {
        position: 'absolute',
        top: 0,
        right: 0,
        zIndex: 2,
        padding: 8,
    },
    storyPreviewRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 16,
    },
    storyPreviewThumb: {
        width: 56,
        height: 56,
        borderRadius: 8,
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    storyPreviewFallback: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    storyPreviewTextBox: {
        width: 56,
        height: 56,
        borderRadius: 8,
        backgroundColor: 'rgba(255,255,255,0.08)',
        padding: 6,
        justifyContent: 'center',
    },
    storyPreviewText: {
        color: UCL_TEXT_PRIMARY,
        fontSize: 9,
        lineHeight: 11,
        fontWeight: '600',
    },
    storyPreviewMeta: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'column',
        justifyContent: 'center',
    },
    storyPreviewTitle: {
        color: UCL_TEXT_PRIMARY,
        fontSize: 14,
        fontWeight: '600',
        marginBottom: 4,
    },
    storyPreviewSub: { color: '#E2E8F0', fontSize: 12, lineHeight: 16 },
    tabRow: {
        flexDirection: 'row',
        gap: 6,
        marginBottom: 12,
    },
    tab: {
        flex: 1,
        paddingVertical: 9,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
        alignItems: 'center',
        paddingHorizontal: 4,
    },
    tabActive: {
        backgroundColor: '#FFFFFF',
        borderColor: 'rgba(255,255,255,0.9)',
    },
    tabText: { color: '#E2E8F0', fontSize: 11, fontWeight: '600', textAlign: 'center' },
    tabTextActive: { color: UCL_CANVAS_NAVY },
    empty: { color: UCL_TEXT_PLACEHOLDER, fontSize: 13, lineHeight: 18, paddingVertical: 16 },
    viewerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 10,
        gap: 10,
    },
    viewerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
    viewerMeta: { flex: 1, minWidth: 0 },
    viewerHandle: { color: UCL_TEXT_PRIMARY, fontSize: 14, fontWeight: '600', flexShrink: 1 },
    viewerTime: { color: UCL_TEXT_PLACEHOLDER, fontSize: 11, marginTop: 2 },
    followBtn: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        minWidth: 84,
        alignItems: 'center',
    },
    followBtnActive: {
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.25)',
    },
    followBtnText: { color: UCL_CANVAS_NAVY, fontSize: 12, fontWeight: '700' },
    followBtnTextActive: { color: UCL_TEXT_PRIMARY },
    reactionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)',
    },
    reactionMain: { flex: 1, minWidth: 0 },
    reactionHint: { color: UCL_TEXT_PLACEHOLDER, fontSize: 11, marginTop: 2 },
    reactionEmoji: { fontSize: 28 },
    replyCard: {
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderRadius: 12,
        padding: 12,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    replyHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 6,
    },
    replyUser: { color: UCL_TEXT_PRIMARY, fontWeight: '700', fontSize: 13 },
    replyTime: { color: UCL_TEXT_PLACEHOLDER, fontSize: 11 },
    replyText: { color: '#E2E8F0', fontSize: 14, lineHeight: 20 },
});
