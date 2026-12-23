import { extractVideoPosterFrame } from './extractVideoPosterNative';

const posterByUri = new Map<string, string>();
const failedUris = new Set<string>();
const inflight = new Map<string, Promise<string | undefined>>();
let queue: Promise<void> = Promise.resolve();

function ensureFileUri(raw?: string | null): string | undefined {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return undefined;
    if (/^(file|content|https?|ph):/i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('/')) return `file://${trimmed}`;
    return trimmed;
}

async function buildPoster(uri: string): Promise<string | undefined> {
    try {
        const mod = await import('react-native-compressor');
        if (typeof mod.createVideoThumbnail === 'function') {
            const thumb = await mod.createVideoThumbnail(uri, { quality: 0.65 });
            const still = ensureFileUri(thumb?.path);
            if (still) return still;
        }
    } catch {
        /* fall through to ffmpeg */
    }
    try {
        return ensureFileUri(await extractVideoPosterFrame(uri, 0.2));
    } catch {
        return undefined;
    }
}

export function peekDmVideoPoster(uri: string): string | undefined {
    const key = String(uri || '').trim();
    return key ? posterByUri.get(key) : undefined;
}

/** One JPEG frame per remote/local DM clip. Serialized so older bubbles do not stampede the media host. */
export function loadDmVideoPoster(uri: string): Promise<string | undefined> {
    const key = String(uri || '').trim();
    if (!key) return Promise.resolve(undefined);
    const cached = posterByUri.get(key);
    if (cached) return Promise.resolve(cached);
    if (failedUris.has(key)) return Promise.resolve(undefined);
    const pending = inflight.get(key);
    if (pending) return pending;

    const task = queue.then(async () => {
        const hit = posterByUri.get(key);
        if (hit) return hit;
        if (failedUris.has(key)) return undefined;
        const still = await buildPoster(key);
        if (still) {
            posterByUri.set(key, still);
            return still;
        }
        failedUris.add(key);
        return undefined;
    });
    inflight.set(key, task);
    queue = task.then(
        () => undefined,
        () => undefined,
    );
    return task.finally(() => {
        if (inflight.get(key) === task) inflight.delete(key);
    });
}
