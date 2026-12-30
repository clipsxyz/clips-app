import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { Post } from '../types';
import FeedPostHeader from './FeedPostHeader.native';
import FeedTextOnlyCard from './FeedTextOnlyCard.native';
import TaggedAvatars from './TaggedAvatars.native';

type Props = {
    post: Post;
    viewerHandle?: string | null;
    cardWidth: number;
    isCurrentUser: boolean;
    inlineFollowIcon?: boolean;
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
    inlineFollowIcon = false,
    onFollow,
    onProfileMenuPress,
    onAvatarPress,
    onOverflowPress,
    onDoubleLike,
    onShowTaggedUsers,
    menuAnchorRef,
}: Props) {
    return (
        <View style={styles.root}>
            <FeedPostHeader
                post={post}
                viewerHandle={viewerHandle}
                isCurrentUser={isCurrentUser}
                isOverlaid
                variant="textOnlyChrome"
                inlineFollowIcon={inlineFollowIcon}
                onFollow={onFollow}
                onProfileMenuPress={onProfileMenuPress}
                onAvatarPress={onAvatarPress}
                onOverflowPress={onOverflowPress}
                menuAnchorRef={menuAnchorRef}
            />

            <View style={styles.postStage}>
                <FeedTextOnlyCard post={post} onDoubleLike={onDoubleLike} />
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
