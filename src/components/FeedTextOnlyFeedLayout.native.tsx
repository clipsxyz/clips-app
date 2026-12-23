import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { Post } from '../types';
import FeedPostHeader from './FeedPostHeader.native';
import FeedPostDmBadge from './FeedPostDmBadge.native';
import FeedTextOnlyCard from './FeedTextOnlyCard.native';
import TaggedAvatars from './TaggedAvatars.native';
import { useMutualFollow } from '../hooks/useMutualFollow';
import { getReclipDisplay } from '../utils/feedPostMeta';

type Props = {
    post: Post;
    viewerHandle?: string | null;
    cardWidth: number;
    isCurrentUser: boolean;
    onFollow?: () => Promise<void>;
    onOpenDM?: (handle: string, postId: string, isMutual?: boolean) => void;
    onProfileMenuPress?: () => void;
    onAvatarPress?: (hasStory: boolean) => void;
    onOverflowPress?: () => void;
    onDoubleLike: () => void;
    onShowTaggedUsers?: () => void;
    menuAnchorRef?: React.Ref<View>;
};

/** Bluesky-style text post: avatar/handle row, then plain body on the feed canvas. */
export default function FeedTextOnlyFeedLayout({
    post,
    viewerHandle,
    isCurrentUser,
    onFollow,
    onOpenDM,
    onProfileMenuPress,
    onAvatarPress,
    onOverflowPress,
    onDoubleLike,
    onShowTaggedUsers,
    menuAnchorRef,
}: Props) {
    const { isReclip, profileHandle } = getReclipDisplay(post, viewerHandle);
    const isMutualFollow = useMutualFollow(post, isCurrentUser);
    const showDmCompose = !isReclip && !isCurrentUser && isMutualFollow && Boolean(onOpenDM);
    const dmHandle = String(post.userHandle || profileHandle || 'User');

    return (
        <View style={styles.root}>
            <FeedPostHeader
                post={post}
                viewerHandle={viewerHandle}
                isCurrentUser={isCurrentUser}
                isOverlaid
                variant="textOnlyChrome"
                onFollow={onFollow}
                onProfileMenuPress={onProfileMenuPress}
                onAvatarPress={onAvatarPress}
                onOverflowPress={onOverflowPress}
                menuAnchorRef={menuAnchorRef}
            />

            <View style={styles.postStage}>
                <FeedTextOnlyCard post={post} onDoubleLike={onDoubleLike} />
                {showDmCompose ? (
                    <FeedPostDmBadge
                        handle={dmHandle}
                        onPress={() => {
                            const handle = dmHandle.trim();
                            if (!handle || !onOpenDM) return;
                            onOpenDM(handle, String(post.id), true);
                        }}
                    />
                ) : null}
            </View>

            {post.taggedUsers && post.taggedUsers.length > 0 ? (
                <View style={styles.taggedFooter}>
                    <TaggedAvatars
                        taggedUserHandles={post.taggedUsers}
                        onShowTaggedUsers={onShowTaggedUsers ?? (() => {})}
                    />
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        backgroundColor: 'transparent',
        paddingBottom: 2,
    },
    postStage: {
        position: 'relative',
    },
    taggedFooter: {
        marginTop: 4,
        paddingHorizontal: 16,
        alignItems: 'flex-start',
    },
});
