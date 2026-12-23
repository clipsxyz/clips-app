import { describe, expect, it } from 'vitest';
import {
    editorialBodyMaxLines,
    formatEditorialCardMeta,
    formatEditorialCardTime,
    isEditorialLongCopy,
    shouldClampEditorialTextCard,
    splitEditorialTextCardCopy,
} from './editorialTextCard';

describe('splitEditorialTextCardCopy', () => {
    it('splits a digest headline and summary on a blank line', () => {
        expect(
            splitEditorialTextCardCopy('Storm hits Cork\n\nWinds closed the harbour overnight.'),
        ).toEqual({
            headline: 'Storm hits Cork',
            body: 'Winds closed the harbour overnight.',
        });
    });

    it('uses sourceTitle when the body repeats the headline', () => {
        expect(
            splitEditorialTextCardCopy(
                'Storm hits Cork\n\nWinds closed the harbour overnight.',
                'Storm hits Cork',
            ),
        ).toEqual({
            headline: 'Storm hits Cork',
            body: 'Winds closed the harbour overnight.',
        });
    });

    it('keeps a single user post as body copy', () => {
        expect(splitEditorialTextCardCopy('Just a short note')).toEqual({
            headline: null,
            body: 'Just a short note',
        });
    });
});

describe('editorial card meta', () => {
    it('formats location and compact time', () => {
        const twoWeeksAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
        expect(formatEditorialCardTime(twoWeeksAgo)).toBe('2W');
        expect(formatEditorialCardMeta('Rome', twoWeeksAgo)).toBe('ROME · 2W');
        expect(formatEditorialCardMeta('County Dublin, Ireland', twoWeeksAgo, 'County Dublin')).toBe(
            'COUNTY DUBLIN · 2W',
        );
        expect(formatEditorialCardMeta('Amsterdam Airport Schiphol', twoWeeksAgo, 'Haarlemmermeer')).toBe(
            'HAARLEMMERMEER · 2W',
        );
        const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
        const sixDaysAgo = Date.now() - 6 * 24 * 60 * 60 * 1000;
        expect(formatEditorialCardMeta('California', tenMinutesAgo)).toBe('CALIFORNIA · 10M');
        expect(formatEditorialCardMeta('County Dublin, Ireland', sixDaysAgo, 'County Dublin')).toBe(
            'COUNTY DUBLIN · 6D',
        );
    });

    it('treats copy over 90 characters as long', () => {
        expect(isEditorialLongCopy('short')).toBe(false);
        expect(isEditorialLongCopy('x'.repeat(91))).toBe(true);
        expect(isEditorialLongCopy('short', 'Headline')).toBe(true);
    });

    it('clamps curated body copy more tightly when a headline is present', () => {
        expect(editorialBodyMaxLines(true)).toBe(6);
        expect(editorialBodyMaxLines(false)).toBe(7);
    });

    it('clamps curated, RSS, and headline cards only', () => {
        expect(shouldClampEditorialTextCard({ isCurated: true })).toBe(true);
        expect(shouldClampEditorialTextCard({ sourceType: 'rss' })).toBe(true);
        expect(shouldClampEditorialTextCard({ headline: 'Mayor calls for action' })).toBe(true);
        expect(shouldClampEditorialTextCard({ headline: null })).toBe(false);
        expect(shouldClampEditorialTextCard({})).toBe(false);
    });
});
