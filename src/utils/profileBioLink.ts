import { normalizeHttpUrl } from './linkPreview';

export type ProfileBioLinkParse =
    | { ok: true; value: string | undefined }
    | { ok: false };

/** Empty input clears the link. Bare hosts get https://. Non-http(s) schemes are rejected. */
export function parseProfileBioLinkInput(raw?: string | null): ProfileBioLinkParse {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { ok: true, value: undefined };
    const normalized = normalizeHttpUrl(trimmed);
    if (!normalized) return { ok: false };
    return { ok: true, value: normalized };
}

const DISPLAY_MAX_CHARS = 28;

/** Instagram-style display: strip scheme/www/query, keep short paths, collapse long ones to the host. */
export function displayProfileBioLink(raw?: string | null): string {
    const parsed = parseProfileBioLinkInput(raw);
    const href = parsed.ok ? parsed.value : String(raw || '').trim();
    if (!href) return '';
    try {
        const url = new URL(href.includes('://') ? href : `https://${href}`);
        const host = url.hostname.replace(/^www\./i, '');
        const path = url.pathname.replace(/\/$/, '');
        const pretty = `${host}${path === '/' ? '' : path}`;
        if (pretty.length <= DISPLAY_MAX_CHARS) return pretty;
        return host;
    } catch {
        return href
            .replace(/^https?:\/\//i, '')
            .replace(/^www\./i, '')
            .replace(/[?#].*$/, '')
            .replace(/\/$/, '');
    }
}
