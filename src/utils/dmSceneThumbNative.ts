import { Image } from 'react-native';

const thumbByShareKey = new Map<string, string>();
const prefetchedUris = new Set<string>();
const loadedUris = new Set<string>();

function normalizeUri(raw?: string | null): string {
    return String(raw || '').trim();
}

/** Canonical thumbnail URL for a share/post so repeated embeds reuse one URI. */
export function rememberDmSceneThumb(shareKey: string, uri?: string | null): string {
    const key = String(shareKey || '').trim();
    const next = normalizeUri(uri);
    if (!key) return next;
    const existing = thumbByShareKey.get(key);
    if (existing) return existing;
    if (next) thumbByShareKey.set(key, next);
    return next;
}

export function peekDmSceneThumb(shareKey?: string | null): string {
    const key = String(shareKey || '').trim();
    return key ? thumbByShareKey.get(key) || '' : '';
}

export function markDmSceneThumbLoaded(uri?: string | null): void {
    const key = normalizeUri(uri);
    if (key) loadedUris.add(key);
}

export function hasDmSceneThumbLoaded(uri?: string | null): boolean {
    const key = normalizeUri(uri);
    return !!key && loadedUris.has(key);
}

/** Prefetch each unique Scene thumbnail once per process. */
export function prefetchDmSceneThumb(uri?: string | null): void {
    const key = normalizeUri(uri);
    if (!key || prefetchedUris.has(key)) return;
    prefetchedUris.add(key);
    void Image.prefetch(key)
        .then((ok) => {
            if (ok) loadedUris.add(key);
        })
        .catch(() => {
            prefetchedUris.delete(key);
        });
}
