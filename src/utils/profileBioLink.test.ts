import { describe, expect, it } from 'vitest';

import { displayProfileBioLink, parseProfileBioLinkInput } from './profileBioLink';

describe('parseProfileBioLinkInput', () => {
    it('clears empty input and prepends https to a bare host', () => {
        expect(parseProfileBioLinkInput('')).toEqual({ ok: true, value: undefined });
        expect(parseProfileBioLinkInput('  linktr.ee/pubcast  ')).toEqual({
            ok: true,
            value: 'https://linktr.ee/pubcast',
        });
    });

    it('rejects non-http schemes and invalid values', () => {
        expect(parseProfileBioLinkInput('ftp://example.com')).toEqual({ ok: false });
        expect(parseProfileBioLinkInput('javascript:alert(1)')).toEqual({ ok: false });
        expect(parseProfileBioLinkInput('not a url')).toEqual({ ok: false });
    });
});

describe('displayProfileBioLink', () => {
    it('strips scheme and leading www for the profile row', () => {
        expect(displayProfileBioLink('https://linktr.ee/pubcast')).toBe('linktr.ee/pubcast');
        expect(displayProfileBioLink('https://www.example.com/')).toBe('example.com');
    });

    it('collapses long paths to the host so the profile row stays tidy', () => {
        expect(
            displayProfileBioLink('https://www.bbc.com/sport/football/live/cxr5gyzdlz4vt'),
        ).toBe('bbc.com');
        expect(displayProfileBioLink('https://www.rte.ie')).toBe('rte.ie');
    });
});
