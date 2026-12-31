import { getRuntimeEnv, isLaravelApiEnabled, isMockMode } from '../config/runtimeEnv';
import { rememberUnseenStory } from '../utils/storyViewedStore';
import { hasAuthTokenAsync } from '../utils/authTokenBridge';
import { dispatchBrowserEvent } from '../utils/dispatchBrowserEvent';
import { laravelMessageIsRead } from '../utils/dmThreadStatus';
import { effectiveThreadUnread, unreadAfterOpeningThread } from '../utils/inboxUnread';

/** Live inbox/thread fetches — never inject mock users when production/API mode is on. */
function useLiveInboxApi(): boolean {
    if (isMockMode()) return false;
    if (getRuntimeEnv('VITE_USE_LARAVEL_API') === 'false') return false;
    return true;
}

export interface ChatMessage {
    id: string;
    senderHandle: string;
    /** Account type of the message sender (personal | business | general) for coloured tick rendering. */
    senderAccountType?: string | null;
    text?: string;
    imageUrl?: string;
    audioUrl?: string; // For voice/audio messages
    timestamp: number;
    isSystemMessage?: boolean;
    postId?: string; // For comment notifications - the post that was commented on
    commentId?: string; // For comment notifications - the comment ID
    commentText?: string; // For comment notifications - the comment text
    storyId?: string; // For story-reply notifications/context
    storyContextText?: string; // Story text snippet for notification context
    storyContextOwner?: string; // Original story/post owner for attribution
    replyTo?: { messageId: string; text: string; senderHandle: string; imageUrl?: string; thumbUrl?: string; mediaType?: 'image' | 'video' }; // Reply to another message; imageUrl/thumbUrl = thumbnail (or poster for video)
    sourcePostId?: string; // Post shared/anchored by this message (persisted server-side)
    /** Recipient has opened the thread (1:1 DMs). Unset/false = delivered, not yet read. */
    read?: boolean;
    reactions?: { emoji: string; users: string[] }[];
}

type ConversationId = string; // sorted `${a}|${b}`

type LaravelReplyPayload = {
    messageId?: string;
    message_id?: string;
    text?: string | null;
    senderHandle?: string;
    sender_handle?: string;
    imageUrl?: string | null;
    image_url?: string | null;
    thumbUrl?: string | null;
    thumb_url?: string | null;
    mediaType?: 'image' | 'video' | null;
    media_type?: 'image' | 'video' | null;
};

/** Resolve a Laravel message's stored reply preview into the frontend `replyTo` shape. */
function mapLaravelReplyTo(m: {
    reply_to?: LaravelReplyPayload | null;
    replyTo?: LaravelReplyPayload | null;
    reply_to_message_id?: string | null;
}): ChatMessage['replyTo'] {
    const raw = m.reply_to ?? m.replyTo;
    if (raw && typeof raw === 'object') {
        const messageId = String(raw.messageId ?? raw.message_id ?? m.reply_to_message_id ?? '');
        if (!messageId) return undefined;
        const imageUrl = raw.imageUrl ?? raw.image_url ?? raw.thumbUrl ?? raw.thumb_url ?? undefined;
        const mediaType = raw.mediaType ?? raw.media_type ?? undefined;
        return {
            messageId,
            text: typeof raw.text === 'string' ? raw.text : '',
            senderHandle: String(raw.senderHandle ?? raw.sender_handle ?? ''),
            imageUrl: imageUrl ?? undefined,
            thumbUrl: imageUrl ?? undefined,
            mediaType: mediaType ?? undefined,
        };
    }
    if (m.reply_to_message_id) {
        return { messageId: String(m.reply_to_message_id), text: '', senderHandle: '' };
    }
    return undefined;
}

/** Map Laravel API message to frontend ChatMessage */
function laravelMsgToChatMessage(m: {
    id: string;
    sender_handle?: string;
    senderHandle?: string;
    sender_account_type?: string | null;
    senderAccountType?: string | null;
    text?: string | null;
    image_url?: string | null;
    imageUrl?: string | null;
    created_at?: string;
    is_system_message?: boolean;
    reply_to?: LaravelReplyPayload | null;
    replyTo?: LaravelReplyPayload | null;
    reply_to_message_id?: string | null;
    source_post_id?: string | null;
    sourcePostId?: string | null;
    read?: boolean | number | string | null;
    read_at?: string | null;
    readAt?: string | null;
    reactions?: { emoji?: string; users?: string[] }[] | null;
}): ChatMessage {
    const sourcePostId = m.source_post_id ?? m.sourcePostId;
    const reactions = Array.isArray(m.reactions)
        ? m.reactions
              .map((row) => ({
                  emoji: String(row?.emoji || ''),
                  users: Array.isArray(row?.users) ? row.users.map((user) => String(user)) : [],
              }))
              .filter((row) => row.emoji)
        : undefined;
    const senderAccountType = m.sender_account_type ?? m.senderAccountType ?? null;
    return {
        id: m.id,
        senderHandle: String(m.sender_handle ?? m.senderHandle ?? ''),
        senderAccountType: senderAccountType ? String(senderAccountType) : undefined,
        text: m.text ?? undefined,
        imageUrl: m.image_url ?? m.imageUrl ?? undefined,
        timestamp: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
        isSystemMessage: !!m.is_system_message,
        replyTo: mapLaravelReplyTo(m),
        sourcePostId: sourcePostId ? String(sourcePostId) : undefined,
        read: laravelMessageIsRead(m),
        reactions,
    };
}

export async function toggleMessageReaction(
    messageId: string,
    emoji: string,
): Promise<{ emoji: string; users: string[] }[] | null> {
    if (!useLiveInboxApi()) return null;
    const { toggleMessageReaction: toggle } = await import('./client');
    const res = (await toggle(messageId, emoji)) as { reactions?: { emoji?: string; users?: string[] }[] };
    return (res?.reactions ?? [])
        .map((row) => ({
            emoji: String(row?.emoji || ''),
            users: Array.isArray(row?.users) ? row.users.map((user) => String(user)) : [],
        }))
        .filter((row) => row.emoji);
}

async function emitMessagesRead(selfHandle: string, otherHandle: string): Promise<void> {
    const payload = {
        type: 'messagesRead',
        readerHandle: selfHandle,
        participants: [selfHandle, otherHandle],
    };
    try {
        const { emitConversationUpdate } = await import('../services/socketio');
        emitConversationUpdate(payload);
    } catch {
        // Socket is optional.
    }
    dispatchBrowserEvent('conversationUpdated', payload);
}

const conversations = new Map<ConversationId, ChatMessage[]>();
// Track unread counts by recipient handle
const unreadByHandle = new Map<string, number>();
// UI-level unread overrides per thread: `${user}::${other}` => forced unread count
const unreadOverrideByThread = new Map<string, number>();
// Track per-thread last read timestamps per user: `${user}::${other}` => timestamp
const lastReadByThread = new Map<string, number>();
const LAST_READ_STORAGE_KEY = 'clips:dm-thread-last-read';

function threadKey(selfHandle: string, otherHandle: string): string {
    return `${String(selfHandle || '').trim().toLowerCase()}::${String(otherHandle || '').trim().toLowerCase()}`;
}

function persistLastReadMap(): void {
    try {
        if (typeof localStorage === 'undefined') return;
        const payload: Record<string, number> = {};
        lastReadByThread.forEach((ts, key) => {
            if (ts > 0) payload[key] = ts;
        });
        localStorage.setItem(LAST_READ_STORAGE_KEY, JSON.stringify(payload));
    } catch {
        /* ignore */
    }
}

function rememberThreadOpened(selfHandle: string, otherHandle: string, at = Date.now()): void {
    lastReadByThread.set(threadKey(selfHandle, otherHandle), at);
    unreadOverrideByThread.set(threadKey(selfHandle, otherHandle), 0);
    persistLastReadMap();
}

function liveThreadUnread(
    forHandle: string,
    otherHandle: string,
    apiUnread: number,
    lastMessageTimestamp?: number,
    lastSenderHandle?: string | null,
    isRequest?: boolean,
): number {
    const key = threadKey(forHandle, otherHandle);
    const override = unreadOverrideByThread.get(key);
    const raw = unreadAfterOpeningThread({
        unread: apiUnread,
        lastMessageTimestamp,
        lastReadAt: lastReadByThread.get(key) || 0,
        override,
    });
    return effectiveThreadUnread({
        unread: raw,
        lastSenderHandle,
        viewerHandle: forHandle,
        isRequest,
        markedUnread: override !== undefined && override > 0,
    });
}
// Track pinned conversations per user: userHandle => Set<otherHandle>
const pinnedConversations = new Map<string, Set<string>>();
// Track message requests per user: userHandle => Set<senderHandle>
const messageRequests = new Map<string, Set<string>>();
// Persisted preference maps for DM controls
const mutedConversations = new Map<string, Set<string>>();
const blockedUsers = new Map<string, Set<string>>();

const MUTED_STORAGE_KEY = 'clips:dm-muted-conversations';
const BLOCKED_STORAGE_KEY = 'clips:dm-blocked-users';

function readMapOfStringSets(storageKey: string): Map<string, Set<string>> {
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : null;
        if (!raw) return new Map<string, Set<string>>();
        const parsed = JSON.parse(raw) as Record<string, string[]>;
        const out = new Map<string, Set<string>>();
        Object.entries(parsed || {}).forEach(([k, arr]) => {
            if (!k) return;
            out.set(k, new Set(Array.isArray(arr) ? arr.filter((v) => typeof v === 'string' && v.trim().length > 0) : []));
        });
        return out;
    } catch {
        return new Map<string, Set<string>>();
    }
}

function writeMapOfStringSets(storageKey: string, source: Map<string, Set<string>>): void {
    try {
        if (typeof localStorage === 'undefined') return;
        const payload: Record<string, string[]> = {};
        source.forEach((set, key) => {
            payload[key] = Array.from(set);
        });
        localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
        /* ignore */
    }
}

function persistMuteMap(): void {
    writeMapOfStringSets(MUTED_STORAGE_KEY, mutedConversations);
}

function persistBlockedMap(): void {
    writeMapOfStringSets(BLOCKED_STORAGE_KEY, blockedUsers);
}

// Hydrate mute/block maps from local storage once on module load.
(() => {
    const mutedFromStorage = readMapOfStringSets(MUTED_STORAGE_KEY);
    mutedFromStorage.forEach((set, key) => mutedConversations.set(key, set));

    const blockedFromStorage = readMapOfStringSets(BLOCKED_STORAGE_KEY);
    blockedFromStorage.forEach((set, key) => blockedUsers.set(key, set));

    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_READ_STORAGE_KEY) : null;
        if (raw) {
            const parsed = JSON.parse(raw) as Record<string, number>;
            Object.entries(parsed || {}).forEach(([k, ts]) => {
                if (k && typeof ts === 'number' && ts > 0) lastReadByThread.set(k, ts);
            });
        }
    } catch {
        /* ignore */
    }
})();

/** In-memory chat groups when `VITE_USE_LARAVEL_API=false` (local / mock mode). */
type MockChatGroupMeta = {
    name: string;
    avatar_url?: string | null;
    creatorHandle: string;
    conversation_id: string;
    /** Handles that can see/open this group (includes creator). */
    memberHandles: string[];
};
const mockChatGroups = new Map<string, MockChatGroupMeta>();
const mockGroupMessageLists = new Map<string, ChatMessage[]>();
const mockGroupLastReadByUser = new Map<string, number>();

function sameHandle(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function normalizeInviteHandle(raw: string): string {
    return raw.trim().replace(/^@+/, '').split(/\s+/)[0] || '';
}

export function createMockChatGroup(
    name: string,
    creatorHandle: string,
    avatarUrl?: string | null,
): { id: string; name: string; avatar_url?: string | null; conversation_id: string } {
    const trimmed = name.trim();
    const id = `mock-cg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const conversation_id = `mock-conv-${id}`;
    const creator = creatorHandle.trim();
    mockChatGroups.set(id, {
        name: trimmed,
        avatar_url: avatarUrl || null,
        creatorHandle: creator,
        conversation_id,
        memberHandles: [creator],
    });
    mockGroupMessageLists.set(id, []);
    dispatchBrowserEvent('conversationUpdated');
    return { id, name: trimmed, avatar_url: avatarUrl || null, conversation_id };
}

/**
 * Mock invite: add the handle as a group member immediately (no Laravel notifications).
 * Resolves common short names to known mock users (e.g. sarah → Sarah@Artane).
 */
export function mockInviteToChatGroup(
    groupId: string,
    inviteeHandleRaw: string,
): { ok: true; inviteeHandle: string; groupName: string } {
    const meta = mockChatGroups.get(groupId);
    if (!meta) {
        throw new Error('Group not found');
    }
    let invitee = normalizeInviteHandle(inviteeHandleRaw);
    if (!invitee) {
        throw new Error('Enter a username to invite');
    }
    // Prefer full mock handles when the user typed a short name.
    const knownMocks = ['Sarah@Artane', 'Bob@Ireland', 'Alice@Finglas', 'Alice@Dublin'];
    const resolved =
        knownMocks.find((h) => sameHandle(h, invitee)) ||
        knownMocks.find((h) => h.toLowerCase().startsWith(invitee.toLowerCase() + '@')) ||
        knownMocks.find((h) => h.split('@')[0].toLowerCase() === invitee.toLowerCase());
    if (resolved) invitee = resolved;

    if (sameHandle(invitee, meta.creatorHandle)) {
        throw new Error('That person is already in the group');
    }
    if (meta.memberHandles.some((h) => sameHandle(h, invitee))) {
        throw new Error('That person is already in the group');
    }
    meta.memberHandles.push(invitee);
    mockChatGroups.set(groupId, meta);

    const list = mockGroupMessageLists.get(groupId) ?? [];
    list.push({
        id: `mock-gm-sys-${Date.now()}`,
        senderHandle: 'system',
        text: `${invitee} was added to the group`,
        timestamp: Date.now(),
        isSystemMessage: true,
    });
    mockGroupMessageLists.set(groupId, list);
    dispatchBrowserEvent('conversationUpdated', {
        chat_group_id: groupId,
        chatGroupId: groupId,
    });
    return { ok: true, inviteeHandle: invitee, groupName: meta.name };
}

/** ChatGroupSummary-shaped rows for InviteToGroupModal / fetchMyChatGroups in mock mode. */
export function listMockChatGroupsAsSummaries(viewerHandle: string): Array<{
    id: string;
    name: string;
    avatar_url?: string | null;
    conversation_id: string;
    creator_id: string;
    creator_handle?: string | null;
    is_admin: boolean;
    role: string;
    member_count: number;
}> {
    const h = viewerHandle.trim();
    return Array.from(mockChatGroups.entries())
        .filter(([, meta]) => meta.memberHandles.some((m) => sameHandle(m, h)))
        .map(([id, meta]) => ({
            id,
            name: meta.name,
            avatar_url: meta.avatar_url || null,
            conversation_id: meta.conversation_id,
            creator_id: 'mock',
            creator_handle: meta.creatorHandle || null,
            is_admin: sameHandle(meta.creatorHandle, h),
            role: sameHandle(meta.creatorHandle, h) ? 'admin' : 'member',
            member_count: meta.memberHandles.length,
        }));
}

export function mockLeaveChatGroup(groupId: string): void {
    mockChatGroups.delete(groupId);
    mockGroupMessageLists.delete(groupId);
    for (const key of Array.from(mockGroupLastReadByUser.keys())) {
        if (key.endsWith(`::${groupId}`)) mockGroupLastReadByUser.delete(key);
    }
    dispatchBrowserEvent('conversationUpdated');
}

function buildMockGroupConversationSummaries(forHandle: string): ConversationSummary[] {
    const out: ConversationSummary[] = [];
    mockChatGroups.forEach((meta, id) => {
        if (!meta.memberHandles.some((m) => sameHandle(m, forHandle))) return;
        const msgs = mockGroupMessageLists.get(id) ?? [];
        const sorted = msgs.slice().sort((m1, m2) => m2.timestamp - m1.timestamp);
        const last = sorted[0];
        const lastRead = mockGroupLastReadByUser.get(`${forHandle}::${id}`) ?? 0;
        const unread = sorted.filter(
            (m) => !m.isSystemMessage && m.senderHandle !== forHandle && m.timestamp > lastRead,
        ).length;
        out.push({
            kind: 'group',
            chatGroupId: id,
            groupName: meta.name,
            groupAvatarUrl: meta.avatar_url || null,
            groupCreatorHandle: meta.creatorHandle || null,
            otherHandle: '',
            lastMessage: last,
            unread,
            isPinned: false,
            isRequest: false,
            hasUnviewedStories: false,
            isMuted: false,
        });
    });
    return out;
}

function getConversationId(a: string, b: string): ConversationId {
    return [a, b].sort((x, y) => x.localeCompare(y)).join('|');
}

export type ConversationMessagesPage = {
    items: ChatMessage[];
    nextCursor: string | null;
    hasMore: boolean;
};

export async function fetchConversationMessagesPage(
    a: string,
    b: string,
    cursor: string | null = null,
    limit: number = 50,
): Promise<ConversationMessagesPage> {
    if (useLiveInboxApi() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            const page = await apiClient.fetchConversationPage(b, cursor, limit);
            const items: ChatMessage[] = Array.isArray(page?.items) ? page.items.map((m: any) => laravelMsgToChatMessage(m)) : [];
            const nextCursor = typeof page?.nextCursor === 'string' ? page.nextCursor : null;
            const hasMore = Boolean(page?.hasMore) || nextCursor !== null;
            return {
                items: items.sort((m1, m2) => m1.timestamp - m2.timestamp),
                nextCursor,
                hasMore,
            };
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            console.warn('Laravel fetchConversationMessagesPage failed:', e);
            return { items: [], nextCursor: null, hasMore: false };
        }
    }
    if (useLiveInboxApi()) {
        return { items: [], nextCursor: null, hasMore: false };
    }

    const full = await fetchConversation(a, b);
    return {
        items: full,
        nextCursor: null,
        hasMore: false,
    };
}

export async function fetchConversation(a: string, b: string): Promise<ChatMessage[]> {
    if (useLiveInboxApi() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            // Prefer paged endpoint; stitch all pages to preserve current full-history behavior.
            let cursor: string | null = null;
            const stitched: ChatMessage[] = [];
            let pages = 0;
            const maxPages = 20;

            do {
                const page = await apiClient.fetchConversationPage(b, cursor, 100);
                const items = Array.isArray(page?.items) ? page.items.map((m: any) => laravelMsgToChatMessage(m)) : [];
                stitched.push(...items);
                cursor = typeof page?.nextCursor === 'string' ? page.nextCursor : null;
                pages += 1;
                if (!page?.hasMore) break;
            } while (cursor && pages < maxPages);

            if (stitched.length > 0) {
                return stitched.sort((m1, m2) => m1.timestamp - m2.timestamp);
            }

            // Fallback for older backend nodes that don't have /paged yet.
            const raw = await apiClient.fetchConversation(b); // b = other handle (Laravel uses auth user + other)
            const list = Array.isArray(raw) ? raw.map(laravelMsgToChatMessage) : [];
            return list.sort((m1, m2) => m1.timestamp - m2.timestamp); // oldest first for chat UI
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            console.warn('Laravel fetchConversation failed:', e);
            return [];
        }
    }
    if (useLiveInboxApi()) {
        return [];
    }
    const id = getConversationId(a, b);
    return conversations.get(id)?.slice().sort((m1, m2) => m2.timestamp - m1.timestamp) || [];
}

/** Laravel rejects `image_url` over 500 characters or anything that is not http(s). */
function imageUrlAcceptedByLaravel(url?: string | null): string | undefined {
    const value = String(url || '').trim();
    if (!/^https?:\/\//i.test(value) || value.length > 500) return undefined;
    return value;
}

export async function appendMessage(from: string, to: string, message: Omit<ChatMessage, 'id' | 'timestamp' | 'senderHandle'> & { timestamp?: number; sourcePostId?: string }): Promise<ChatMessage> {
    if (isLaravelApiEnabled() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            const imageUrl = imageUrlAcceptedByLaravel(message.imageUrl);
            const raw = await apiClient.sendMessage(to, {
                text: message.text ?? undefined,
                image_url: imageUrl,
                is_system_message: message.isSystemMessage ?? false,
                source_post_id: message.sourcePostId ?? undefined,
                reply_to_message_id: message.replyTo?.messageId ?? undefined,
            });
            const chatMsg = laravelMsgToChatMessage(raw);
            // Real-time fan-out for native/web listeners. The Laravel branch
            // returns before the mock path's emit below, so without this the
            // socket relay never hears about API-backed sends.
            try {
                const { emitMessage } = await import('../services/socketio');
                emitMessage(from, to, chatMsg);
            } catch {
                // Socket is optional — delivery already persisted server-side.
            }
            return chatMsg;
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            // Rethrow so caller (e.g. direct share) can show error and put link in input; don't fall through to mock
            throw e;
        }
    }
    const id = getConversationId(from, to);
    const list = conversations.get(id) || [];
    const msg: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderHandle: from,
        text: message.text,
        imageUrl: message.imageUrl,
        audioUrl: message.audioUrl, // Support audio messages
        isSystemMessage: message.isSystemMessage,
        timestamp: message.timestamp ?? Date.now(),
        postId: message.postId, // Preserve postId for comment notifications
        sourcePostId: message.sourcePostId, // Preserve shared/anchor post linkage
        commentId: message.commentId, // Preserve commentId for comment notifications
        commentText: message.commentText, // Preserve commentText for comment notifications
        storyId: message.storyId, // Preserve story context for notifications
        storyContextText: message.storyContextText, // Preserve story context copy for notifications
        storyContextOwner: message.storyContextOwner, // Preserve attribution for notifications
        replyTo: message.replyTo // Preserve replyTo data
    };
    list.push(msg);
    conversations.set(id, list);
    // New incoming message should clear any manual unread override for receiver's thread.
    unreadOverrideByThread.delete(threadKey(to, from));
    // Recompute unread for receiver across all threads
    unreadByHandle.set(to, await computeUnreadTotal(to));

    // Create notifications for incoming messages unless this thread is muted by receiver.
    // Story context messages may be image-only — still notify (Instagram story reply/reaction).
    const receiverMutedThread = mutedConversations.get(to)?.has(from) ?? false;
    const shouldNotify =
        !message.isSystemMessage &&
        !receiverMutedThread &&
        Boolean(message.text?.trim() || message.storyId || message.imageUrl);
    if (shouldNotify) {
        // Dynamically import to avoid circular dependency
        const { createNotification, isStickerMessage, isReplyToPost } = await import('./notifications');
        
        // Determine notification type
        let notificationType: 'sticker' | 'reply' | 'dm';
        if (message.storyId) {
            notificationType = 'reply';
        } else if (message.text && isStickerMessage(message.text)) {
            notificationType = 'sticker';
        } else if (message.text && isReplyToPost(message.text)) {
            notificationType = 'reply';
        } else {
            notificationType = 'dm';
        }
        
        // Create notification for receiver only (they received a message)
        await createNotification({
            type: notificationType,
            fromHandle: from,
            toHandle: to,
            message:
                message.text?.trim() ||
                (message.storyId ? 'Replied to your story' : message.imageUrl ? 'Sent a photo' : ''),
            storyId: message.storyId,
            imageUrl: message.storyId ? message.imageUrl : undefined,
            storyContextText: message.storyContextText,
            storyContextOwner: message.storyContextOwner,
        });
    }

    // Dispatch events via Socket.IO (with fallback to Custom Events)
    const { emitMessage, emitInboxUnreadChanged } = await import('../services/socketio');
    emitMessage(from, to, msg);
    emitInboxUnreadChanged(to, unreadByHandle.get(to) || 0);
    
    // Also dispatch Custom Events as fallback for web compatibility.
    dispatchBrowserEvent('conversationUpdated', { participants: [from, to], message: msg });
    dispatchBrowserEvent('inboxUnreadChanged', { handle: to, unread: unreadByHandle.get(to) || 0 });
    return msg;
}

export async function appendSystemNotice(to: string, from: string, text: string): Promise<void> {
    await appendMessage(from, to, { text, isSystemMessage: true });
}

// Edit an existing message. Live threads persist the new text; otherwise the in-memory copy is updated.
export async function editMessage(messageId: string, newText: string, from: string, to: string): Promise<ChatMessage | null> {
    const text = newText.trim();
    if (!text) return null;

    if (useLiveInboxApi() && (await hasAuthTokenAsync()) && DURABLE_MESSAGE_ID.test(messageId)) {
        const { updateMessage } = await import('./client');
        const raw = await updateMessage(messageId, text);
        const updated = laravelMsgToChatMessage(raw as Parameters<typeof laravelMsgToChatMessage>[0]);
        dispatchBrowserEvent('conversationUpdated', { participants: [from, to], message: updated });
        return updated;
    }

    const id = getConversationId(from, to);
    const list = conversations.get(id) || [];
    const messageIndex = list.findIndex(msg => msg.id === messageId);
    
    if (messageIndex === -1) {
        return null; // Message not found
    }
    
    // Only allow editing your own messages
    if (list[messageIndex].senderHandle !== from) {
        throw new Error('Cannot edit messages from other users');
    }
    
    // Update the message
    const updatedMessage: ChatMessage = {
        ...list[messageIndex],
        text,
    };
    
    list[messageIndex] = updatedMessage;
    conversations.set(id, list);
    
    // Dispatch event for UI update
    dispatchBrowserEvent('conversationUpdated', { participants: [from, to], message: updatedMessage });
    
    return updatedMessage;
}

const DURABLE_MESSAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Unsend a message the current user sent. Removes it for both people in the thread. */
export async function deleteChatMessage(
    selfHandle: string,
    messageId: string,
    opts?: { otherHandle?: string; chatGroupId?: string },
): Promise<void> {
    const id = String(messageId || '').trim();
    if (!id) return;

    if (isLaravelApiEnabled() && (await hasAuthTokenAsync()) && DURABLE_MESSAGE_ID.test(id)) {
        try {
            const apiClient = await import('./client');
            await apiClient.deleteMessage(id);
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            throw e;
        }
    } else if (!useLiveInboxApi()) {
        if (opts?.chatGroupId) {
            const list = mockGroupMessageLists.get(opts.chatGroupId) ?? [];
            mockGroupMessageLists.set(
                opts.chatGroupId,
                list.filter((m) => m.id !== id || !sameHandle(m.senderHandle, selfHandle)),
            );
        } else if (opts?.otherHandle) {
            const convId = getConversationId(selfHandle, opts.otherHandle);
            const list = conversations.get(convId) || [];
            conversations.set(
                convId,
                list.filter((m) => m.id !== id || !sameHandle(m.senderHandle, selfHandle)),
            );
        }
    }

    const payload: Record<string, unknown> = {
        type: 'messageDeleted',
        messageId: id,
        chatGroupId: opts?.chatGroupId,
        chat_group_id: opts?.chatGroupId,
        participants: opts?.chatGroupId
            ? [selfHandle]
            : [selfHandle, opts?.otherHandle].filter(Boolean),
    };
    try {
        const { emitConversationUpdate } = await import('../services/socketio');
        emitConversationUpdate(payload);
    } catch {
        // Socket is optional.
    }
    dispatchBrowserEvent('conversationUpdated', payload);
}

export async function getUnreadTotal(handle: string): Promise<number> {
    const { inboxBadgeTotal, loadInboxUnreadParts } = await import('../utils/inboxUnread');
    try {
        return inboxBadgeTotal(await loadInboxUnreadParts(handle));
    } catch (e: any) {
        if (e?.name === 'ConnectionRefused' || e?.message === 'CONNECTION_REFUSED') throw e;
        if (e?.status === 401) return 0;
        console.warn('getUnreadTotal failed:', e);
        return 0;
    }
}

export async function markConversationRead(selfHandle: string, otherHandle: string): Promise<void> {
    rememberThreadOpened(selfHandle, otherHandle);
    if (isLaravelApiEnabled() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            await apiClient.markConversationRead(otherHandle);
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            throw e;
        }
    } else if (!useLiveInboxApi()) {
        unreadByHandle.set(selfHandle, await computeUnreadTotal(selfHandle));
    }
    await emitMessagesRead(selfHandle, otherHandle);
    try {
        const { loadInboxUnreadParts, publishInboxUnreadParts } = await import('../utils/inboxUnread');
        const parts = await loadInboxUnreadParts(selfHandle);
        publishInboxUnreadParts({ handle: selfHandle, ...parts });
    } catch {
        dispatchBrowserEvent('inboxUnreadChanged', { handle: selfHandle, unread: unreadByHandle.get(selfHandle) || 0 });
    }
}

export async function markConversationUnread(selfHandle: string, otherHandle: string): Promise<void> {
    // Laravel currently has no unread endpoint, so we keep this as a local/UI state override.
    const id = getConversationId(selfHandle, otherHandle);
    const list = conversations.get(id) || [];
    const latestIncoming = list
        .filter((m) => m.senderHandle === otherHandle && !m.isSystemMessage)
        .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (latestIncoming) {
        // Set last-read just before latest incoming to force at least one unread.
        lastReadByThread.set(threadKey(selfHandle, otherHandle), latestIncoming.timestamp - 1);
        persistLastReadMap();
    }
    unreadOverrideByThread.set(threadKey(selfHandle, otherHandle), 1);
    unreadByHandle.set(selfHandle, await computeUnreadTotal(selfHandle));
    const { emitInboxUnreadChanged } = await import('../services/socketio');
    emitInboxUnreadChanged(selfHandle, unreadByHandle.get(selfHandle) || 0);
    dispatchBrowserEvent('conversationUpdated');
    dispatchBrowserEvent('inboxUnreadChanged', { handle: selfHandle, unread: unreadByHandle.get(selfHandle) || 0 });
}

export interface ConversationSummary {
    otherHandle: string;
    /** `group` = community chat thread (Laravel chat-groups) */
    kind?: 'dm' | 'group';
    chatGroupId?: string;
    groupName?: string;
    groupAvatarUrl?: string | null;
    /** Creator handle for a group conversation, from the inbox payload. */
    groupCreatorHandle?: string | null;
    /** Profile photo for a direct conversation, from the inbox payload. */
    avatarUrl?: string | null;
    /** Display name for a direct conversation, from the inbox payload. */
    displayName?: string | null;
    /** Account type for a direct conversation (personal | business | general). */
    accountType?: string | null;
    lastMessage?: ChatMessage;
    unread: number;
    isPinned?: boolean;
    isRequest?: boolean; // True if this is a message request from a non-follower
    hasUnviewedStories?: boolean; // True if the other user has unviewed stories
    isFollowing?: boolean; // True if current user is following the other user
    isMuted?: boolean;
}

export type GroupThreadMessagesPage = {
    groupName: string;
    groupAvatarUrl?: string | null;
    groupCreatorId?: string | null;
    groupCreatorHandle?: string | null;
    items: ChatMessage[];
    nextCursor: string | null;
    hasMore: boolean;
};

export async function fetchGroupThreadMessagesPage(
    groupId: string,
    cursor: string | null = null,
    limit: number = 50,
): Promise<GroupThreadMessagesPage> {
    if (isLaravelApiEnabled() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            const page = (await apiClient.fetchGroupConversationPage(groupId, cursor, limit)) as {
                group?: {
                    id?: string;
                    name?: string;
                    avatar_url?: string | null;
                    avatarUrl?: string | null;
                    creator_id?: string | null;
                    creatorId?: string | null;
                    creator_handle?: string | null;
                    creatorHandle?: string | null;
                };
                items?: unknown[];
                nextCursor?: string | null;
                hasMore?: boolean;
            };
            const groupName = page?.group?.name?.trim() || 'Group';
            const groupAvatarUrl = page?.group?.avatar_url || page?.group?.avatarUrl || null;
            const groupCreatorId = page?.group?.creator_id || page?.group?.creatorId || null;
            const groupCreatorHandle = page?.group?.creator_handle || page?.group?.creatorHandle || null;
            const items = Array.isArray(page?.items) ? page.items.map((m) => laravelMsgToChatMessage(m as any)) : [];
            const nextCursor = typeof page?.nextCursor === 'string' ? page.nextCursor : null;
            const hasMore = Boolean(page?.hasMore) || nextCursor !== null;
            return {
                groupName,
                groupAvatarUrl,
                groupCreatorId,
                groupCreatorHandle,
                items: items.sort((m1, m2) => m1.timestamp - m2.timestamp),
                nextCursor,
                hasMore,
            };
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            console.warn('Laravel fetchGroupThreadMessagesPage failed:', e);
            return { groupName: 'Group', groupAvatarUrl: null, groupCreatorId: null, groupCreatorHandle: null, items: [], nextCursor: null, hasMore: false };
        }
    }

    const fallback = await fetchGroupThread(groupId);
    const ordered = fallback.messages.slice().sort((m1, m2) => m1.timestamp - m2.timestamp);
    const safeLimit = Math.max(1, Math.min(100, limit || 28));
    let endIdx = ordered.length;
    if (cursor) {
        const beforeId = cursor.startsWith('before:') ? cursor.slice('before:'.length) : cursor;
        const foundIdx = ordered.findIndex((m) => String(m.id) === beforeId);
        if (foundIdx >= 0) {
            endIdx = foundIdx;
        }
    }
    const startIdx = Math.max(0, endIdx - safeLimit);
    const slice = ordered.slice(startIdx, endIdx);
    const hasMore = startIdx > 0;
    const nextCursor = hasMore && slice.length > 0 ? `before:${slice[0].id}` : null;
    return {
        groupName: fallback.groupName,
        groupAvatarUrl: fallback.groupAvatarUrl || null,
        groupCreatorId: fallback.groupCreatorId || null,
        groupCreatorHandle: fallback.groupCreatorHandle || null,
        items: slice,
        nextCursor,
        hasMore,
    };
}

/** Load messages for a group thread (Laravel API). */
export async function fetchGroupChatMessages(_viewerHandle: string, groupId: string): Promise<ChatMessage[]> {
    const { messages } = await fetchGroupThread(groupId);
    return messages;
}

/** Group thread payload from GET /messages/group/:id (name + messages). */
export async function fetchGroupThread(groupId: string): Promise<{
    groupName: string;
    groupAvatarUrl?: string | null;
    groupCreatorId?: string | null;
    groupCreatorHandle?: string | null;
    messages: ChatMessage[];
}> {
    if (isLaravelApiEnabled() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            // Prefer paged endpoint; stitch all pages to preserve current full-history behavior.
            let cursor: string | null = null;
            const stitched: ChatMessage[] = [];
            let groupName = 'Group';
            let groupAvatarUrl: string | null = null;
            let groupCreatorId: string | null = null;
            let groupCreatorHandle: string | null = null;
            let pages = 0;
            const maxPages = 20;

            do {
                const page = await apiClient.fetchGroupConversationPage(groupId, cursor, 100) as {
                    group?: {
                        id?: string;
                        name?: string;
                        avatar_url?: string | null;
                        avatarUrl?: string | null;
                        creator_id?: string | null;
                        creatorId?: string | null;
                        creator_handle?: string | null;
                        creatorHandle?: string | null;
                    };
                    items?: unknown[];
                    nextCursor?: string | null;
                    hasMore?: boolean;
                };
                groupName = page?.group?.name?.trim() || groupName;
                groupAvatarUrl = page?.group?.avatar_url || page?.group?.avatarUrl || groupAvatarUrl;
                groupCreatorId = page?.group?.creator_id || page?.group?.creatorId || groupCreatorId;
                groupCreatorHandle = page?.group?.creator_handle || page?.group?.creatorHandle || groupCreatorHandle;
                const items = Array.isArray(page?.items) ? page.items.map((m) => laravelMsgToChatMessage(m as any)) : [];
                stitched.push(...items);
                cursor = typeof page?.nextCursor === 'string' ? page.nextCursor : null;
                pages += 1;
                if (!page?.hasMore) break;
            } while (cursor && pages < maxPages);

            if (stitched.length > 0) {
                return {
                    groupName,
                    groupAvatarUrl,
                    groupCreatorId,
                    groupCreatorHandle,
                    messages: stitched.sort((m1, m2) => m1.timestamp - m2.timestamp),
                };
            }

            // Fallback for older backend nodes that don't have /paged yet.
            const raw = (await apiClient.fetchGroupConversation(groupId)) as {
                group?: {
                    id?: string;
                    name?: string;
                    avatar_url?: string | null;
                    avatarUrl?: string | null;
                    creator_id?: string | null;
                    creatorId?: string | null;
                    creator_handle?: string | null;
                    creatorHandle?: string | null;
                };
                messages?: unknown[];
            };
            groupName = raw?.group?.name?.trim() || 'Group';
            groupAvatarUrl = raw?.group?.avatar_url || raw?.group?.avatarUrl || null;
            groupCreatorId = raw?.group?.creator_id || raw?.group?.creatorId || null;
            groupCreatorHandle = raw?.group?.creator_handle || raw?.group?.creatorHandle || null;
            const list = Array.isArray(raw?.messages) ? raw.messages.map((m) => laravelMsgToChatMessage(m as any)) : [];
            return {
                groupName,
                groupAvatarUrl,
                groupCreatorId,
                groupCreatorHandle,
                messages: list.sort((m1, m2) => m1.timestamp - m2.timestamp),
            };
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            console.warn('Laravel fetchGroupThread failed:', e);
            return { groupName: 'Group', groupAvatarUrl: null, groupCreatorId: null, groupCreatorHandle: null, messages: [] };
        }
    }
    const meta = mockChatGroups.get(groupId);
    if (!meta) return { groupName: 'Group', groupAvatarUrl: null, groupCreatorId: null, groupCreatorHandle: null, messages: [] };
    const list = mockGroupMessageLists.get(groupId) ?? [];
    return {
        groupName: meta.name,
        groupAvatarUrl: meta.avatar_url || null,
        groupCreatorId: null,
        groupCreatorHandle: meta.creatorHandle || null,
        messages: list.slice().sort((m1, m2) => m1.timestamp - m2.timestamp),
    };
}

export async function appendGroupChatMessage(
    _fromHandle: string,
    groupId: string,
    message: Omit<ChatMessage, 'id' | 'timestamp' | 'senderHandle'> & { timestamp?: number },
): Promise<ChatMessage> {
    if (isLaravelApiEnabled() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            const raw = await apiClient.sendGroupMessage(groupId, {
                text: message.text ?? undefined,
                image_url: message.imageUrl ?? undefined,
                is_system_message: message.isSystemMessage ?? false,
                reply_to_message_id: message.replyTo?.messageId ?? undefined,
            });
            const chatMsg = laravelMsgToChatMessage(raw);
            try {
                const { emitGroupMessage } = await import('../services/socketio');
                emitGroupMessage(groupId, _fromHandle, chatMsg);
            } catch {
                // Socket is optional — delivery already persisted server-side.
            }
            return chatMsg;
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            throw e;
        }
    }
    const meta = mockChatGroups.get(groupId);
    if (!meta) throw new Error('Unknown group');
    const msg: ChatMessage = {
        id: `mock-gm-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        senderHandle: _fromHandle,
        text: message.text,
        imageUrl: message.imageUrl,
        audioUrl: message.audioUrl,
        timestamp: message.timestamp ?? Date.now(),
        isSystemMessage: message.isSystemMessage ?? false,
        postId: message.postId,
        replyTo: message.replyTo,
    };
    const list = mockGroupMessageLists.get(groupId) ?? [];
    list.push(msg);
    mockGroupMessageLists.set(groupId, list);
    dispatchBrowserEvent('conversationUpdated', {
        chat_group_id: groupId,
        chatGroupId: groupId,
        message: msg,
    });
    try {
        const { emitGroupMessage } = await import('../services/socketio');
        emitGroupMessage(groupId, _fromHandle, msg, meta.memberHandles);
    } catch {
        // Optional realtime channel.
    }
    return msg;
}

export async function markGroupConversationReadById(groupId: string, viewerHandle?: string): Promise<void> {
    if (isLaravelApiEnabled() && (await hasAuthTokenAsync())) {
        try {
            const apiClient = await import('./client');
            await apiClient.markGroupConversationRead(groupId);
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            throw e;
        }
        return;
    }
    const msgs = mockGroupMessageLists.get(groupId) ?? [];
    const t = msgs.length ? Math.max(...msgs.map((m) => m.timestamp)) : Date.now();
    const v = viewerHandle?.trim();
    if (v) mockGroupLastReadByUser.set(`${v}::${groupId}`, t);
    dispatchBrowserEvent('conversationUpdated');
}

export async function listConversations(forHandle: string, viewerId?: string): Promise<ConversationSummary[]> {
    if (useLiveInboxApi()) {
        if (!(await hasAuthTokenAsync())) return [];
        try {
            const apiClient = await import('./client');
            const items: any[] = [];
            let cursor: string | number | null = 0;
            let pages = 0;
            do {
                const res = await apiClient.fetchConversations(cursor, 40);
                const batch = Array.isArray(res?.items) ? res.items : [];
                items.push(...batch);
                const next = typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : null;
                cursor = next;
                pages += 1;
                if (!res?.hasMore || !next) break;
            } while (pages < 50);
            const { userHasUnviewedStoriesByHandle } = await import('./stories');
            const mapped = await Promise.all(
                items.map(
                    async (row: {
                        type?: string;
                        chat_group_id?: string;
                        group?: {
                            id: string;
                            name: string;
                            avatar_url?: string | null;
                            avatarUrl?: string | null;
                            creator_id?: string;
                            creator_handle?: string | null;
                            creatorHandle?: string | null;
                        };
                        other_user?: {
                            handle: string;
                            display_name?: string | null;
                            displayName?: string | null;
                            avatar_url?: string | null;
                            avatarUrl?: string | null;
                            account_type?: string | null;
                            accountType?: string | null;
                        };
                        latest_message?: any;
                        unread_count?: number;
                    }): Promise<ConversationSummary | null> => {
                        if (row.type === 'group' && row.chat_group_id) {
                            const lastMessage = row.latest_message ? laravelMsgToChatMessage(row.latest_message) : undefined;
                            const unread = effectiveThreadUnread({
                                unread: Number(row.unread_count) || 0,
                                lastSenderHandle: lastMessage?.senderHandle,
                                viewerHandle: forHandle,
                            });
                            return {
                                kind: 'group' as const,
                                chatGroupId: row.chat_group_id,
                                groupName: row.group?.name ?? 'Group',
                                groupAvatarUrl: row.group?.avatar_url || row.group?.avatarUrl || null,
                                groupCreatorHandle: row.group?.creator_handle || row.group?.creatorHandle || null,
                                otherHandle: '',
                                lastMessage,
                                unread,
                                isPinned: false,
                                isRequest: false,
                                hasUnviewedStories: false,
                                isMuted: false,
                            };
                        }
                        const otherHandle = (row.other_user?.handle ?? '').trim();
                        if (!otherHandle) {
                            return null;
                        }
                        const lastMessage = row.latest_message ? laravelMsgToChatMessage(row.latest_message) : undefined;
                        const unread = liveThreadUnread(
                            forHandle,
                            otherHandle,
                            Number(row.unread_count) || 0,
                            lastMessage?.timestamp,
                            lastMessage?.senderHandle,
                        );
                        const hasUnviewedStories = await userHasUnviewedStoriesByHandle(otherHandle, viewerId);
                        rememberUnseenStory(otherHandle, hasUnviewedStories);
                        return {
                            kind: 'dm' as const,
                            otherHandle,
                            avatarUrl: row.other_user?.avatar_url || row.other_user?.avatarUrl || null,
                            displayName: row.other_user?.display_name || row.other_user?.displayName || null,
                            accountType: row.other_user?.account_type || row.other_user?.accountType || null,
                            lastMessage,
                            unread,
                            isPinned: false,
                            isRequest: false,
                            hasUnviewedStories,
                            isMuted: mutedConversations.get(forHandle)?.has(otherHandle) ?? false,
                        };
                    },
                ),
            );
            const summaries = mapped.filter((row): row is ConversationSummary => row != null);
            return summaries.sort((a, b) => {
                const ta = a.lastMessage?.timestamp ?? 0;
                const tb = b.lastMessage?.timestamp ?? 0;
                return tb - ta;
            });
        } catch (e) {
            if ((e as any)?.name === 'ConnectionRefused' || (e as any)?.message === 'CONNECTION_REFUSED') throw e;
            console.warn('Laravel listConversations failed:', e);
            return [];
        }
    }
    const summaries = new Map<string, { last?: ChatMessage; unread: number; isRequest?: boolean }>();
    const pinned = pinnedConversations.get(forHandle) || new Set<string>();
    const requests = messageRequests.get(forHandle) || new Set<string>();
    
    conversations.forEach((msgs, id) => {
        const [a, b] = id.split('|');
        if (a !== forHandle && b !== forHandle) return;
        const other = a === forHandle ? b : a;
        const sorted = msgs.slice().sort((m1, m2) => m2.timestamp - m1.timestamp);
        // Prefer last real message for inbox preview (skip system echoes).
        const last = sorted.find((m) => !m.isSystemMessage) || sorted[0];
        const lastRead = lastReadByThread.get(threadKey(forHandle, other)) || 0;
        const unread = sorted.filter(m => m.senderHandle !== forHandle && m.timestamp > lastRead && !m.isSystemMessage).length;
        const existing = summaries.get(other) || { last: undefined, unread: 0 };
        const betterLast = !existing.last || (last && last.timestamp > existing.last.timestamp) ? last : existing.last;
        const isRequest = requests.has(other);
        summaries.set(other, { last: betterLast, unread, isRequest });
    });
    
    // Check for unviewed stories and follow status for each conversation
    const { userHasUnviewedStoriesByHandle } = await import('./stories');
    const { getFollowedUsers } = await import('./posts');
    
    // Get current user's followed users (need userId - will be passed from component)
    // For now, we'll check follow status in the component where we have userId
    const allConversations = await Promise.all(
        Array.from(summaries.entries()).map(async ([otherHandle, v]) => {
            const hasUnviewedStories = await userHasUnviewedStoriesByHandle(otherHandle, viewerId);
            rememberUnseenStory(otherHandle, hasUnviewedStories);
            return {
                otherHandle,
                lastMessage: v.last,
                unread: liveThreadUnread(
                    forHandle,
                    otherHandle,
                    v.unread,
                    v.last?.timestamp,
                    v.last?.senderHandle,
                    v.isRequest || false,
                ),
                isPinned: pinned.has(otherHandle),
                isRequest: v.isRequest || false,
                hasUnviewedStories,
                isMuted: mutedConversations.get(forHandle)?.has(otherHandle) ?? false,
            };
        })
    );
    
    const mockGroupRows = buildMockGroupConversationSummaries(forHandle);
    const merged = [...mockGroupRows, ...allConversations];

    // Sort: pinned first, then by timestamp
    return merged.sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        return (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0);
    });
}

// Pin/unpin conversation
export async function pinConversation(userHandle: string, otherHandle: string): Promise<void> {
    const pinned = pinnedConversations.get(userHandle) || new Set<string>();
    pinned.add(otherHandle);
    pinnedConversations.set(userHandle, pinned);
    const { emitConversationUpdate } = await import('../services/socketio');
    emitConversationUpdate({ participants: [userHandle, otherHandle], updateType: 'pin' });
    dispatchBrowserEvent('conversationUpdated');
}

export async function unpinConversation(userHandle: string, otherHandle: string): Promise<void> {
    const pinned = pinnedConversations.get(userHandle);
    if (pinned) {
        pinned.delete(otherHandle);
        pinnedConversations.set(userHandle, pinned);
        const { emitConversationUpdate } = await import('../services/socketio');
        emitConversationUpdate({ participants: [userHandle, otherHandle], updateType: 'unpin' });
        dispatchBrowserEvent('conversationUpdated');
    }
}

// Add message request (when non-follower sends a message)
export async function addMessageRequest(recipientHandle: string, senderHandle: string): Promise<void> {
    const requests = messageRequests.get(recipientHandle) || new Set<string>();
    requests.add(senderHandle);
    messageRequests.set(recipientHandle, requests);
    dispatchBrowserEvent('conversationUpdated');
}

// Accept message request (when user accepts/follows)
export async function acceptMessageRequest(userHandle: string, otherHandle: string): Promise<void> {
    const requests = messageRequests.get(userHandle);
    if (requests) {
        requests.delete(otherHandle);
        messageRequests.set(userHandle, requests);
        const { emitConversationUpdate } = await import('../services/socketio');
        emitConversationUpdate({ participants: [userHandle, otherHandle], updateType: 'accept' });
        dispatchBrowserEvent('conversationUpdated');
    }
}

// Mute/unmute conversation notifications
export async function muteConversation(userHandle: string, otherHandle: string): Promise<void> {
    const muted = mutedConversations.get(userHandle) || new Set<string>();
    muted.add(otherHandle);
    mutedConversations.set(userHandle, muted);
    persistMuteMap();
    dispatchBrowserEvent('conversationUpdated');
}

export async function unmuteConversation(userHandle: string, otherHandle: string): Promise<void> {
    const muted = mutedConversations.get(userHandle);
    if (muted) {
        muted.delete(otherHandle);
        mutedConversations.set(userHandle, muted);
        persistMuteMap();
        const { emitConversationUpdate } = await import('../services/socketio');
        emitConversationUpdate({ participants: [userHandle, otherHandle], updateType: 'unmute' });
        dispatchBrowserEvent('conversationUpdated');
    }
}

export async function isConversationMuted(userHandle: string, otherHandle: string): Promise<boolean> {
    const muted = mutedConversations.get(userHandle);
    return muted ? muted.has(otherHandle) : false;
}

// Block/unblock user
export async function blockUser(userHandle: string, blockedHandle: string): Promise<void> {
    const blocked = blockedUsers.get(userHandle) || new Set<string>();
    blocked.add(blockedHandle);
    blockedUsers.set(userHandle, blocked);
    persistBlockedMap();
    
    // Also delete the conversation when blocking
    const id = getConversationId(userHandle, blockedHandle);
    conversations.delete(id);
    
    // Remove from pinned if pinned
    const pinned = pinnedConversations.get(userHandle);
    if (pinned) {
        pinned.delete(blockedHandle);
    }
    
    // Remove from muted if muted
    const muted = mutedConversations.get(userHandle);
    if (muted) {
        muted.delete(blockedHandle);
        mutedConversations.set(userHandle, muted);
        persistMuteMap();
    }
    
    // Recompute unread
    unreadByHandle.set(userHandle, await computeUnreadTotal(userHandle));
    
    dispatchBrowserEvent('conversationUpdated');
}

export async function unblockUser(userHandle: string, blockedHandle: string): Promise<void> {
    const blocked = blockedUsers.get(userHandle);
    if (blocked) {
        blocked.delete(blockedHandle);
        blockedUsers.set(userHandle, blocked);
        persistBlockedMap();
        const { emitConversationUpdate } = await import('../services/socketio');
        emitConversationUpdate({ participants: [userHandle, blockedHandle], updateType: 'unblock' });
        dispatchBrowserEvent('conversationUpdated');
    }
}

export async function isUserBlocked(userHandle: string, otherHandle: string): Promise<boolean> {
    const blocked = blockedUsers.get(userHandle);
    return blocked ? blocked.has(otherHandle) : false;
}

// Delete conversation
export async function deleteConversation(userHandle: string, otherHandle: string): Promise<void> {
    const id = getConversationId(userHandle, otherHandle);
    conversations.delete(id);
    unreadOverrideByThread.delete(threadKey(userHandle, otherHandle));
    unreadOverrideByThread.delete(threadKey(otherHandle, userHandle));
    lastReadByThread.delete(threadKey(userHandle, otherHandle));
    persistLastReadMap();
    
    // Remove from pinned if pinned
    const pinned = pinnedConversations.get(userHandle);
    if (pinned) {
        pinned.delete(otherHandle);
    }
    
    // Remove from muted if muted
    const muted = mutedConversations.get(userHandle);
    if (muted) {
        muted.delete(otherHandle);
        mutedConversations.set(userHandle, muted);
        persistMuteMap();
    }
    
    // Recompute unread
    unreadByHandle.set(userHandle, await computeUnreadTotal(userHandle));
    
    const { emitConversationUpdate, emitInboxUnreadChanged } = await import('../services/socketio');
    emitConversationUpdate({ participants: [userHandle, otherHandle], updateType: 'delete' });
    emitInboxUnreadChanged(userHandle, unreadByHandle.get(userHandle) || 0);
    dispatchBrowserEvent('conversationUpdated');
    dispatchBrowserEvent('inboxUnreadChanged', { handle: userHandle, unread: unreadByHandle.get(userHandle) || 0 });
}

async function computeUnreadTotal(handle: string): Promise<number> {
    let total = 0;
    conversations.forEach((msgs, id) => {
        const [a, b] = id.split('|');
        if (a !== handle && b !== handle) return;
        const other = a === handle ? b : a;
        const lastRead = lastReadByThread.get(threadKey(handle, other)) || 0;
        total += msgs.filter(m => m.senderHandle !== handle && m.timestamp > lastRead && !m.isSystemMessage).length;
    });
    return total;
}

