import type { ChatMessage } from '../api/messages';

/** Optimistic send ids: `Date.now()` plus optional media suffix. */
const OPTIMISTIC_ID = /^\d+(-img|-sticker|-audio)?$/;

function sameHandle(a?: string, b?: string): boolean {
    return (a || '').replace(/^@/, '').trim().toLowerCase() === (b || '').replace(/^@/, '').trim().toLowerCase();
}

function durableId(id?: string): boolean {
    const s = String(id || '').trim();
    if (!s || s === 'undefined' || s === 'null') return false;
    return !OPTIMISTIC_ID.test(s);
}

function bodyKey(m: ChatMessage): string {
    return [(m.text || '').trim(), m.imageUrl || '', m.audioUrl || '', m.sourcePostId || ''].join('\u0001');
}

/** Same server row, or the optimistic send that the realtime echo is replacing. */
export function isSameChatMessage(a: ChatMessage, b: ChatMessage, windowMs = 8000): boolean {
    const aId = String(a.id || '').trim();
    const bId = String(b.id || '').trim();
    if (aId && bId && aId === bId && aId !== 'undefined' && aId !== 'null') return true;
    if (!sameHandle(a.senderHandle, b.senderHandle)) return false;
    const body = bodyKey(a);
    if (!body || body !== bodyKey(b)) return false;
    return Math.abs((a.timestamp || 0) - (b.timestamp || 0)) <= windowMs;
}

function mergePreferringServer(existing: ChatMessage, incoming: ChatMessage): ChatMessage {
    const preferIncoming = durableId(incoming.id) && !durableId(existing.id);
    const keep = preferIncoming ? incoming : existing;
    const other = preferIncoming ? existing : incoming;
    return {
        ...other,
        ...keep,
        id: durableId(incoming.id) ? incoming.id : existing.id,
        replyTo: incoming.replyTo ?? existing.replyTo,
        imageUrl: incoming.imageUrl ?? existing.imageUrl,
        audioUrl: incoming.audioUrl ?? existing.audioUrl,
        text: incoming.text ?? existing.text,
        sourcePostId: incoming.sourcePostId ?? existing.sourcePostId,
        reactions: incoming.reactions?.length ? incoming.reactions : existing.reactions,
        read: Boolean(existing.read || incoming.read),
    };
}

/** Collapse duplicate ids / matching sender+body+time, preferring the server UUID. */
export function dedupeChatMessages(list: ChatMessage[]): ChatMessage[] {
    const out: ChatMessage[] = [];
    const byId = new Map<string, number>();

    for (const msg of list) {
        const msgId = String(msg.id || '').trim();
        let idx =
            msgId && msgId !== 'undefined' && msgId !== 'null'
                ? (byId.get(msgId) ?? -1)
                : -1;
        if (idx < 0) {
            idx = out.findIndex((m) => isSameChatMessage(m, msg));
        }
        if (idx < 0) {
            const nextIdx = out.length;
            out.push(msg);
            if (msgId && msgId !== 'undefined' && msgId !== 'null') {
                byId.set(msgId, nextIdx);
            }
            continue;
        }
        const merged = mergePreferringServer(out[idx], msg);
        out[idx] = merged;
        const mergedId = String(merged.id || '').trim();
        if (mergedId && mergedId !== 'undefined' && mergedId !== 'null') {
            byId.set(mergedId, idx);
        }
        if (msgId && msgId !== 'undefined' && msgId !== 'null') {
            byId.set(msgId, idx);
        }
    }
    return out.sort((a, b) => a.timestamp - b.timestamp);
}

export function upsertChatMessage(list: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
    return dedupeChatMessages([...list, incoming]);
}

const STORY_HEARTS = new Set(['❤️', '❤', '♥️', '♥']);

function isHeartLike(text?: string | null): boolean {
    return STORY_HEARTS.has((text || '').trim());
}

/** A quick reaction, not a typed reply. Hearts are included. */
function isEmojiOnly(text?: string | null): boolean {
    const value = (text || '').trim();
    if (!value || value.length > 16 || /\s/.test(value) || /[0-9A-Za-z]/.test(value)) return false;
    return /\p{Extended_Pictographic}/u.test(value);
}

function carriesPostPreview(message: ChatMessage): boolean {
    return Boolean(message.imageUrl || message.storyId || message.sourcePostId || message.postId);
}

function mediaPath(url?: string | null): string {
    const value = (url || '').trim();
    if (!value) return '';
    try {
        return new URL(value).pathname;
    } catch {
        return value;
    }
}

function samePostPreview(a: ChatMessage, b: ChatMessage): boolean {
    if (a.storyId && b.storyId && a.storyId === b.storyId) return true;
    if (a.sourcePostId && b.sourcePostId && a.sourcePostId === b.sourcePostId) return true;
    if (a.postId && b.postId && a.postId === b.postId) return true;
    const left = mediaPath(a.imageUrl);
    const right = mediaPath(b.imageUrl);
    return Boolean(left && left === right);
}

/**
 * A story like is not a second copy of the post. A quick emoji that shares
 * that same preview is a reaction on the typed reply, not another card.
 */
export function collapseStoryPostCopies(list: ChatMessage[]): ChatMessage[] {
    const withoutLikes = list.filter((message) => !(isHeartLike(message.text) && carriesPostPreview(message)));
    const drop = new Set<string>();
    const extras = new Map<string, { emoji: string; users: string[] }[]>();

    for (const emojiMsg of withoutLikes) {
        if (!isEmojiOnly(emojiMsg.text) || isHeartLike(emojiMsg.text) || !carriesPostPreview(emojiMsg)) continue;
        let best: ChatMessage | null = null;
        let bestDelta = Number.POSITIVE_INFINITY;
        for (const other of withoutLikes) {
            if (other.id === emojiMsg.id) continue;
            if (!sameHandle(other.senderHandle, emojiMsg.senderHandle)) continue;
            const text = (other.text || '').trim();
            if (!text || isEmojiOnly(text)) continue;
            if (!samePostPreview(emojiMsg, other)) continue;
            const delta = Math.abs((emojiMsg.timestamp || 0) - (other.timestamp || 0));
            if (delta < bestDelta) {
                best = other;
                bestDelta = delta;
            }
        }
        if (!best) continue;
        drop.add(String(emojiMsg.id));
        const emoji = (emojiMsg.text || '').trim();
        const rows = extras.get(String(best.id)) || [];
        if (!rows.some((row) => row.emoji === emoji)) {
            rows.push({ emoji, users: [emojiMsg.senderHandle] });
        }
        extras.set(String(best.id), rows);
    }

    return withoutLikes
        .filter((message) => !drop.has(String(message.id)))
        .map((message) => {
            const extra = extras.get(String(message.id));
            if (!extra?.length) return message;
            const reactions = [...(message.reactions || [])];
            for (const row of extra) {
                if (!reactions.some((reaction) => reaction.emoji === row.emoji)) reactions.push(row);
            }
            return { ...message, reactions };
        });
}
