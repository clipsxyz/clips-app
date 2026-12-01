import { describe, expect, it, vi } from 'vitest';
import {
    navigateFromPushNotificationData,
    peerHandleFromConversationId,
} from './pushNotificationNavigationNative';

describe('peerHandleFromConversationId', () => {
    it('picks the other handle from Laravel conversation_id', () => {
        expect(peerHandleFromConversationId('Alice@Cork|Bob@Dublin', 'Bob@Dublin')).toBe(
            'Alice@Cork',
        );
        expect(peerHandleFromConversationId('Alice@Cork|Bob@Dublin', 'Alice@Cork')).toBe(
            'Bob@Dublin',
        );
    });
});

describe('navigateFromPushNotificationData dm', () => {
    it('opens Messages with conversation_id and sender handle', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            {
                type: 'dm',
                conversation_id: 'Alice@Cork|Bob@Dublin',
                sender_id: 'sender-uuid',
                fromHandle: 'Alice@Cork',
            },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('Messages', {
            handle: 'Alice@Cork',
            conversation_id: 'Alice@Cork|Bob@Dublin',
            conversationId: 'Alice@Cork|Bob@Dublin',
            sender_id: 'sender-uuid',
        });
    });

    it('opens Messages from conversation_id when fromHandle is missing', () => {
        const navigate = vi.fn();
        navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'dm', conversation_id: 'Alice@Cork|Bob@Dublin' },
        );
        expect(navigate).toHaveBeenCalledWith(
            'Messages',
            expect.objectContaining({
                handle: 'Alice@Cork',
                conversation_id: 'Alice@Cork|Bob@Dublin',
            }),
        );
    });
});

describe('navigateFromPushNotificationData group', () => {
    it('opens the group thread for group_chat', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'group_chat', group_id: 'group-uuid-1' },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('Messages', {
            chatGroupId: 'group-uuid-1',
            kind: 'group',
            groupName: undefined,
        });
    });

    it('opens Inbox notifications for group_invite instead of the group thread', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'group_invite', group_id: 'group-uuid-1', invite_id: 'invite-1' },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('MainTabs', {
            screen: 'Inbox',
            params: {
                initialTab: 'notifications',
                group_id: 'group-uuid-1',
                chatGroupId: 'group-uuid-1',
                inviteId: 'invite-1',
            },
        });
    });
});

describe('navigateFromPushNotificationData follow request', () => {
    it('opens the notifications list instead of the requester profile', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'follow_request', fromHandle: 'Gazetteer@Dublin' },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('MainTabs', {
            screen: 'Inbox',
            params: { initialTab: 'notifications' },
        });
    });
});

describe('navigateFromPushNotificationData share and reclip', () => {
    it('opens PostDetail for share using post_id', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'share', post_id: 'post-uuid-1' },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('PostDetail', {
            postId: 'post-uuid-1',
            openComments: false,
            focusCommentId: undefined,
        });
    });

    it('opens PostDetail for reclip using postId', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'reclip', postId: 'post-uuid-2' },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('PostDetail', {
            postId: 'post-uuid-2',
            openComments: false,
            focusCommentId: undefined,
        });
    });
});

describe('navigateFromPushNotificationData route', () => {
    it('opens the home feed when route is feed', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { type: 'test_notification', route: 'feed' },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('MainTabs', {
            screen: 'Home',
            params: undefined,
        });
    });

    it('strips landmark:/venue: so location alerts do not double-prefix the feed', () => {
        const navigate = vi.fn();
        const ok = navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            {
                type: 'location_alert',
                route: 'feed',
                location: 'landmark:Square Garden',
                locationLabel: 'Square Garden',
                filterType: 'landmark',
                postId: 'post-msg-1',
            },
        );
        expect(ok).toBe(true);
        expect(navigate).toHaveBeenCalledWith('MainTabs', {
            screen: 'Home',
            params: {
                screen: 'Feed',
                params: {
                    location: 'Square Garden',
                    locationLabel: 'Square Garden',
                    filterType: 'landmark',
                    resetHomeFeedAt: null,
                    postId: 'post-msg-1',
                },
            },
        });
    });

    it('opens PostDetail from route and postId', () => {
        const navigate = vi.fn();
        navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { route: 'post', postId: 'post-9' },
        );
        expect(navigate).toHaveBeenCalledWith('PostDetail', { postId: 'post-9' });
    });

    it('opens the feed when a post route has no post_id', () => {
        const navigate = vi.fn();
        navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { route: 'post' },
        );
        expect(navigate).toHaveBeenCalledWith('MainTabs', {
            screen: 'Home',
            params: undefined,
        });
    });

    it('opens StoryViewer from route and story_id', () => {
        const navigate = vi.fn();
        navigateFromPushNotificationData(
            { isReady: () => true, navigate },
            { route: 'story', story_id: 'story-4' },
        );
        expect(navigate).toHaveBeenCalledWith('StoryViewer', { storyId: 'story-4' });
    });
});

