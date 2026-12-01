import { navigateMainTab } from '../navigation/mainTabs';

export type PushNotificationData = Record<string, unknown>;

type NavLike = {
    isReady: () => boolean;
    navigate: (name: string, params?: object) => void;
};

/** Other party in Laravel DM conversation_id (`handleA|handleB`). */
export function peerHandleFromConversationId(
    conversationId: string | undefined | null,
    selfHandle?: string | null,
): string | undefined {
    const raw = String(conversationId || '').trim();
    if (!raw) return undefined;
    const parts = raw.split('|').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return undefined;
    if (parts.length === 1) return parts[0];
    const self = String(selfHandle || '').trim().toLowerCase();
    if (!self) return parts[0];
    return parts.find((p) => p.toLowerCase() !== self) || parts[0];
}

function pickString(data: PushNotificationData, ...keys: string[]): string | undefined {
    for (const key of keys) {
        const raw = data[key];
        if (raw == null) continue;
        const s = String(raw).trim();
        if (s) return s;
    }
    return undefined;
}

/**
 * Map FCM / mock `remoteMessage.data` → React Navigation routes.
 * Supports payloads like `{ type: 'dm', userId, postId, fromHandle, storyId, chatGroupId }`.
 */
export function navigateFromPushNotificationData(nav: NavLike, data: PushNotificationData): boolean {
    if (!nav?.isReady?.()) return false;

    const type = String(pickString(data, 'type', 'notificationType', 'kind') || '')
        .trim()
        .toLowerCase();
    const chatGroupId = pickString(data, 'chatGroupId', 'chat_group_id', 'groupId', 'group_id');
    const fromHandle = pickString(
        data,
        'fromHandle',
        'from_handle',
        'senderHandle',
        'sender_handle',
        'userHandle',
        'user_handle',
        'handle',
    );
    const userId = pickString(data, 'userId', 'user_id', 'fromUserId', 'from_user_id');
    const storyId = pickString(data, 'storyId', 'story_id');
    const postId = pickString(data, 'postId', 'post_id');
    const commentId = pickString(data, 'commentId', 'comment_id');
    const conversationId = pickString(data, 'conversation_id', 'conversationId');
    const senderId = pickString(data, 'sender_id', 'senderId');
    const route = String(pickString(data, 'route', 'screen') || '').trim().toLowerCase();

    if (route === 'feed' || route === 'home' || type === 'location_alert') {
        const rawLocation = pickString(data, 'location', 'location_key', 'locationKey');
        const locationLabel = pickString(data, 'locationLabel', 'location_label');
        const filterTypeRaw = String(pickString(data, 'filterType', 'filter_type') || 'location')
            .trim()
            .toLowerCase();
        // Push payloads may ship `landmark:Square Garden` while Feed also prefixes
        // from filterType — strip once here so we never open landmark:landmark:….
        let filterType: 'location' | 'venue' | 'landmark' =
            filterTypeRaw === 'venue' || filterTypeRaw === 'landmark' ? filterTypeRaw : 'location';
        let location = rawLocation || '';
        const prefixed = location.match(/^(venue|landmark):(.*)$/i);
        if (prefixed) {
            filterType = prefixed[1].toLowerCase() as 'venue' | 'landmark';
            location = (prefixed[2] || '').trim();
        }
        if (location) {
            const bareLabel = (locationLabel || location)
                .replace(/^(venue|landmark):/i, '')
                .trim();
            navigateMainTab(nav, 'Home', {
                screen: 'Feed',
                params: {
                    location,
                    locationLabel: bareLabel || location,
                    filterType,
                    resetHomeFeedAt: null,
                    ...(postId ? { postId } : {}),
                },
            });
            return true;
        }
        navigateMainTab(nav, 'Home', postId ? { postId } : undefined);
        return true;
    }

    if (route === 'post' || route === 'postdetail' || route === 'post_detail') {
        if (postId) {
            nav.navigate('PostDetail', { postId });
            return true;
        }
        navigateMainTab(nav, 'Home');
        return true;
    }

    if (route === 'story' || route === 'stories') {
        if (storyId) {
            nav.navigate('StoryViewer', { storyId });
            return true;
        }
        navigateMainTab(nav, 'Home');
        return true;
    }

    if (route === 'inbox' || route === 'notifications') {
        navigateMainTab(nav, 'Inbox', {
            initialTab: route === 'notifications' ? 'notifications' : undefined,
        });
        return true;
    }

    if (route === 'messages' || route === 'message') {
        const handle = fromHandle || userId || peerHandleFromConversationId(conversationId);
        if (chatGroupId) {
            nav.navigate('Messages', {
                chatGroupId,
                kind: 'group',
                groupName: pickString(data, 'groupName', 'group_name'),
            });
            return true;
        }
        if (handle || conversationId) {
            nav.navigate('Messages', {
                handle,
                conversation_id: conversationId,
                conversationId,
                sender_id: senderId,
            });
            return true;
        }
    }

    if (type === 'follow_request') {
        navigateMainTab(nav, 'Inbox', { initialTab: 'notifications' });
        return true;
    }

    if (route === 'profile' && (fromHandle || userId)) {
        nav.navigate('ViewProfile', { handle: fromHandle || userId, sourcePostId: postId });
        return true;
    }

    if (type === 'message_reaction') {
        if (chatGroupId) {
            nav.navigate('Messages', {
                chatGroupId,
                kind: 'group',
                groupName: pickString(data, 'groupName', 'group_name'),
            });
            return true;
        }
        const handle = fromHandle || userId;
        if (handle) {
            nav.navigate('Messages', { handle });
            return true;
        }
        navigateMainTab(nav, 'Inbox', { initialTab: 'notifications' });
        return true;
    }

    if (type === 'group_invite') {
        navigateMainTab(nav, 'Inbox', {
            initialTab: 'notifications',
            group_id: chatGroupId,
            chatGroupId,
            inviteId: pickString(data, 'invite_id', 'inviteId', 'chatGroupInviteId'),
        });
        return true;
    }

    if (type === 'group_chat' || (chatGroupId && type !== 'dm' && type !== 'message')) {
        if (chatGroupId) {
            nav.navigate('Messages', {
                chatGroupId,
                kind: 'group',
                groupName: pickString(data, 'groupName', 'group_name'),
            });
            return true;
        }
    }

    if (type === 'story' || type === 'story_insight' || (fromHandle && storyId)) {
        if (fromHandle || userId) {
            nav.navigate('Stories', {
                openUserHandle: fromHandle || userId,
                openStoryId: storyId,
            });
            return true;
        }
    }

    if (
        type === 'dm' ||
        type === 'message' ||
        type === 'sticker' ||
        type === 'reply_message'
    ) {
        const handle = fromHandle || userId || peerHandleFromConversationId(conversationId);
        if (handle || conversationId) {
            nav.navigate('Messages', {
                handle,
                conversation_id: conversationId,
                conversationId,
                sender_id: senderId,
            });
            return true;
        }
    }

    if (
        type === 'comment' ||
        type === 'reply' ||
        type === 'like' ||
        type === 'reclip' ||
        type === 'share'
    ) {
        if (postId) {
            nav.navigate('PostDetail', {
                postId,
                openComments: type === 'comment' || type === 'reply',
                focusCommentId: commentId,
            });
            return true;
        }
    }

    if (type === 'follow' || type === 'new_post' || type === 'profile') {
        const handle = fromHandle || userId;
        if (handle) {
            nav.navigate('ViewProfile', {
                handle,
                sourcePostId: postId,
            });
            return true;
        }
    }

    if (fromHandle && storyId) {
        nav.navigate('Stories', { openUserHandle: fromHandle, openStoryId: storyId });
        return true;
    }

    if (fromHandle || userId) {
        // Default unknown typed payloads with an actor → DM thread (common push shape).
        if (!type || type === 'dm') {
            nav.navigate('Messages', { handle: fromHandle || userId });
            return true;
        }
        nav.navigate('ViewProfile', { handle: fromHandle || userId, sourcePostId: postId });
        return true;
    }

    if (postId) {
        nav.navigate('PostDetail', { postId, openComments: Boolean(commentId), focusCommentId: commentId });
        return true;
    }

    navigateMainTab(nav, 'Inbox', { initialTab: 'notifications' });
    return true;
}

/** Retry until the root navigator is ready (cold-start notification taps). */
export function schedulePushNotificationNavigation(
    getNav: () => NavLike | null | undefined,
    data: PushNotificationData,
    opts?: { attempts?: number; intervalMs?: number },
): void {
    const attempts = opts?.attempts ?? 40;
    const intervalMs = opts?.intervalMs ?? 250;
    let tries = 0;

    const tick = () => {
        const nav = getNav();
        if (nav && navigateFromPushNotificationData(nav, data)) return;
        tries += 1;
        if (tries >= attempts) {
            console.warn('[push] navigation not ready; dropped notification open payload', data);
            return;
        }
        setTimeout(tick, intervalMs);
    };

    tick();
}
