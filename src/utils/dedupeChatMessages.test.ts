import { describe, expect, it } from 'vitest';
import {
    collapseStoryPostCopies,
    dedupeChatMessages,
    isSameChatMessage,
    upsertChatMessage,
} from './dedupeChatMessages';
import type { ChatMessage } from '../api/messages';

const msg = (partial: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'senderHandle'>): ChatMessage => ({
    timestamp: 1_700_000_000_000,
    text: 'hey',
    ...partial,
});

describe('dedupeChatMessages', () => {
    it('collapses the same server id', () => {
        const a = msg({ id: 'uuid-1', senderHandle: 'Debs@Manchester' });
        const b = msg({ id: 'uuid-1', senderHandle: 'Debs@Manchester', text: 'hey' });
        expect(dedupeChatMessages([a, b])).toHaveLength(1);
    });

    it('replaces an optimistic send with the realtime echo', () => {
        const optimistic = msg({
            id: '1793028000000',
            senderHandle: 'Gazetteer@Dublin',
            text: 'on my way',
            timestamp: 1793028000000,
        });
        const echo = msg({
            id: '254ffcc4-64a7-49de-8734-c33d63845c91',
            senderHandle: 'Gazetteer@Dublin',
            text: 'on my way',
            timestamp: 1793028000400,
        });
        expect(isSameChatMessage(optimistic, echo)).toBe(true);
        const merged = upsertChatMessage([optimistic], echo);
        expect(merged).toHaveLength(1);
        expect(merged[0].id).toBe(echo.id);
        expect(merged[0].text).toBe('on my way');
    });

    it('keeps a live read receipt when the echo has not caught up', () => {
        const local = msg({
            id: 'uuid-read',
            senderHandle: 'Gazetteer@Dublin',
            read: true,
        });
        const echo = msg({
            id: 'uuid-read',
            senderHandle: 'Gazetteer@Dublin',
            read: false,
        });
        const merged = upsertChatMessage([local], echo);
        expect(merged).toHaveLength(1);
        expect(merged[0].read).toBe(true);
    });

    it('does not merge two different texts from the same sender', () => {
        const a = msg({ id: '1', senderHandle: 'Debs@Manchester', text: 'one', timestamp: 10 });
        const b = msg({ id: '2', senderHandle: 'Debs@Manchester', text: 'two', timestamp: 20 });
        expect(dedupeChatMessages([a, b])).toHaveLength(2);
    });
});

describe('collapseStoryPostCopies', () => {
    it('drops a like that is a second copy of the same post', () => {
        const like = msg({
            id: 'like',
            senderHandle: 'Ava@Galway',
            text: '❤️',
            imageUrl: 'https://cdn.example/post.jpg',
            timestamp: 10,
        });
        const reply = msg({
            id: 'reply',
            senderHandle: 'Ava@Galway',
            text: 'this is great',
            imageUrl: 'https://cdn.example/post.jpg?size=large',
            timestamp: 20,
        });
        const visible = collapseStoryPostCopies([like, reply]);
        expect(visible.map((row) => row.id)).toEqual(['reply']);
    });

    it('keeps a typed heart that is not attached to a post', () => {
        const heart = msg({ id: 'heart', senderHandle: 'Ava@Galway', text: '❤️' });
        expect(collapseStoryPostCopies([heart])).toHaveLength(1);
    });

    it('folds a quick emoji into the typed reply instead of a second post', () => {
        const react = msg({
            id: 'react',
            senderHandle: 'Ava@Galway',
            text: '😂',
            imageUrl: 'https://cdn.example/a/story.jpg',
            timestamp: 10,
        });
        const reply = msg({
            id: 'reply',
            senderHandle: 'Ava@Galway',
            text: 'hello',
            imageUrl: 'https://other.host/a/story.jpg',
            timestamp: 12,
        });
        const visible = collapseStoryPostCopies([react, reply]);
        expect(visible).toHaveLength(1);
        expect(visible[0].id).toBe('reply');
        expect(visible[0].reactions?.map((row) => row.emoji)).toEqual(['😂']);
    });
});
