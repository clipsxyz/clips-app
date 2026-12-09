import {
    DEV_LAN_API_HOST,
    DEV_LAN_API_BASE_URL,
    DEV_LOOPBACK_API_BASE_URL,
    DEV_ANDROID_EMULATOR_API_BASE_URL,
    getConfiguredApiEnvUrl,
    getLastWorkingApiBaseUrl,
    getPreferredRnApiHost,
    getReactNativeDefaultApiBaseUrl,
    isLoopbackApiHost,
    isReactNativeRuntime,
    rememberSuccessfulApiBaseUrl,
    rewriteLoopbackApiUrlToLan,
} from '../config/runtimeEnv';

function isViteDev(): boolean {
    try {
        const env = (0, eval)('import.meta.env') as { DEV?: boolean; MODE?: string } | undefined;
        return !!env?.DEV || env?.MODE === 'development';
    } catch {
        return false;
    }
}

/** True browser location — RN often polyfills `window` without `location`. */
function getBrowserHostname(): string {
    try {
        if (
            typeof window !== 'undefined' &&
            window.location &&
            typeof window.location.hostname === 'string'
        ) {
            return window.location.hostname;
        }
    } catch {
        /* ignore */
    }
    return '';
}

const FALLBACK_API = DEV_LAN_API_BASE_URL;

function isDomBrowser(): boolean {
    try {
        return (
            typeof window !== 'undefined' &&
            typeof window.document?.createElement === 'function' &&
            !!getBrowserHostname()
        );
    } catch {
        return false;
    }
}

/**
 * True only when Android reports an emulator fingerprint or model.
 * A missing signal is not an emulator: wireless handsets must keep the configured
 * LAN origin instead of falling back to `adb reverse` localhost.
 */
function isAndroidEmulator(): boolean {
    try {
        // Gate on the RN runtime check (mocked to false in unit tests) so requiring
        // react-native is skipped under Node/vitest.
        if (!isReactNativeRuntime()) return false;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { Platform } = require('react-native') as typeof import('react-native');
        const constants = (Platform as { constants?: Record<string, unknown> }).constants || {};
        const fingerprint = String(constants.Fingerprint || '').toLowerCase();
        const model = String(constants.Model || '').toLowerCase();
        return (
            fingerprint.includes('generic') ||
            fingerprint.includes('emulator') ||
            fingerprint.includes('vbox') ||
            fingerprint.includes('goldfish') ||
            fingerprint.includes('ranchu') ||
            fingerprint.includes('sdk_gphone') ||
            model.includes('sdk_gphone') ||
            model.includes('emulator') ||
            model.includes('android sdk built for')
        );
    } catch {
        return false;
    }
}

export function getApiBaseUrl(): string {
    const envUrl = getConfiguredApiEnvUrl();
    const browserHost = getBrowserHostname();

    if (isDomBrowser()) {
        const protocol =
            typeof window !== 'undefined' && window.location?.protocol === 'https:' ? 'https' : 'http';
        if (isViteDev()) {
            return '/api';
        }
        const onNetwork = browserHost !== 'localhost' && browserHost !== '127.0.0.1';
        if (onNetwork && envUrl) {
            try {
                const parsed = new URL(envUrl, window.location?.origin);
                if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
                    parsed.hostname = browserHost;
                    return parsed.toString().replace(/\/$/, '');
                }
            } catch {
                // relative env URL
            }
        }
        if (envUrl) return envUrl.replace(/\/$/, '');
        if (onNetwork) return `${protocol}://${browserHost}:8000/api`;
        return '/api';
    }

    const isRn = isReactNativeRuntime() || !browserHost;

    if (isRn) {
        const trimmedEnv = envUrl ? envUrl.replace(/\/$/, '') : '';
        const envIsReachableLan = !!trimmedEnv && !isLoopbackApiHost(trimmedEnv);
        const androidEmulator = isAndroidEmulator();
        const fromMetro = getReactNativeDefaultApiBaseUrl();

        // Physical phones: the .env Wi-Fi address, unless another host already answered
        // (adb reverse on 127.0.0.1). A stale lease does not refuse; it hangs.
        if (!androidEmulator) {
            const lastWorking = getLastWorkingApiBaseUrl();
            if (lastWorking) return lastWorking;
            return envIsReachableLan ? trimmedEnv : DEV_LAN_API_BASE_URL;
        }

        // Trust the exact base that already answered this session before any guesswork —
        // otherwise a stale LAN IP baked into the bundle keeps media pointing at a dead host.
        const lastWorking = getLastWorkingApiBaseUrl();
        if (lastWorking && (androidEmulator || !isLoopbackApiHost(lastWorking))) {
            return lastWorking;
        }
        const preferred = getPreferredRnApiHost();
        if (preferred === 'emulator') {
            return DEV_ANDROID_EMULATOR_API_BASE_URL;
        }
        if (preferred === 'lan') {
            return DEV_LAN_API_BASE_URL;
        }
        if (preferred === 'loopback' && androidEmulator) {
            return DEV_LOOPBACK_API_BASE_URL;
        }
        let resolved: string;
        if (fromMetro && isLoopbackApiHost(fromMetro) && androidEmulator) {
            resolved = DEV_LOOPBACK_API_BASE_URL;
        } else if (fromMetro && !isLoopbackApiHost(fromMetro)) {
            resolved = fromMetro.replace(/\/$/, '');
        } else if (envIsReachableLan) {
            resolved = trimmedEnv;
        } else if (trimmedEnv) {
            resolved = rewriteLoopbackApiUrlToLan(trimmedEnv) || FALLBACK_API;
        } else {
            resolved = FALLBACK_API;
        }
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
            console.debug('[getApiBaseUrl]', {
                resolved,
                fromMetro,
                envUrl: envUrl || null,
                lanFallback: FALLBACK_API,
                preferred,
                androidEmulator: isAndroidEmulator(),
            });
        }
        return resolved;
    }

    return FALLBACK_API;
}

/**
 * Ordered API bases for RN: LAN / emulator host / adb-reverse loopback.
 * Physical devices often refuse localhost; emulators need 10.0.2.2.
 */
export function getApiBaseUrlCandidates(): string[] {
    const primary = getApiBaseUrl().replace(/\/$/, '');
    if (!isReactNativeRuntime()) return [primary];

    const loopback = DEV_LOOPBACK_API_BASE_URL;
    const lan = DEV_LAN_API_BASE_URL;
    const emulator = DEV_ANDROID_EMULATOR_API_BASE_URL;
    const fromMetro = getReactNativeDefaultApiBaseUrl()?.replace(/\/$/, '') || '';
    const preferred = getPreferredRnApiHost();
    const skipLoopback = !isAndroidEmulator();
    const ordered: string[] = [];
    const working = (getLastWorkingApiBaseUrl() || '').replace(/\/$/, '');
    const pushUnique = (url: string, allowLoopback = false) => {
        const trimmed = url.replace(/\/$/, '');
        if (!trimmed || ordered.includes(trimmed)) return;
        if (skipLoopback && isLoopbackApiHost(trimmed) && !allowLoopback) return;
        ordered.push(trimmed);
    };

    if (working) pushUnique(working, true);

    pushUnique(primary, isAndroidEmulator());
    if (fromMetro && !isLoopbackApiHost(fromMetro) && fromMetro.includes(DEV_LAN_API_HOST)) {
        pushUnique(fromMetro);
    }

    // A real phone cannot use 10.0.2.2 (that is the emulator's name for the computer).
    // After the Wi-Fi address, try 127.0.0.1 so `adb reverse tcp:8000` still works.
    const pushPhoneFallbacks = () => {
        if (skipLoopback) {
            pushUnique(loopback, true);
            return;
        }
        pushUnique(emulator);
        pushUnique(loopback, true);
    };

    if (preferred === 'loopback') {
        pushUnique(loopback, true);
        pushUnique(lan);
        if (!skipLoopback) pushUnique(emulator);
    } else if (preferred === 'emulator') {
        if (!skipLoopback) pushUnique(emulator);
        pushUnique(lan);
        pushUnique(loopback, true);
    } else if (preferred === 'lan') {
        pushUnique(lan);
        pushPhoneFallbacks();
    } else if (isLoopbackApiHost(primary)) {
        pushUnique(loopback, true);
        pushUnique(lan);
        if (!skipLoopback) pushUnique(emulator);
    } else {
        pushUnique(lan);
        pushPhoneFallbacks();
    }
    return ordered;
}

export { rememberSuccessfulApiBaseUrl };

function currentApiOrigin(): string {
    const working = (getLastWorkingApiBaseUrl() || '').replace(/\/$/, '');
    if (working && /^https?:\/\//i.test(working)) {
        return working.replace(/\/api$/i, '');
    }
    const apiBase = getApiBaseUrl().replace(/\/$/, '');
    if (apiBase === '/api' || (apiBase.startsWith('/') && !apiBase.startsWith('//'))) {
        try {
            if (typeof window !== 'undefined' && window.location?.origin) {
                return window.location.origin;
            }
        } catch {
            /* ignore */
        }
        return '';
    }
    return apiBase.replace(/\/api$/i, '');
}

/**
 * Point leftover localhost / old LAN media URLs at the API this device can reach.
 * String replace, not `new URL`: on the phone a parsed port can come back empty, so
 * the old check treated `192.168.1.15:8000` as port 80 and left the dead host in place.
 * The tile can still show a cached picture while the player requests that dead host.
 */
function remapDevMediaHostToApiOrigin(absoluteUrl: string): string {
    const origin = currentApiOrigin().replace(/\/$/, '');
    if (!origin || !/^https?:\/\//i.test(origin)) return absoluteUrl;
    return absoluteUrl.replace(
        /^https?:\/\/(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(?::\d+)?(?=\/|$)/i,
        origin,
    );
}

/**
 * A physical phone cannot open `localhost` or `127.0.0.1` — that is the phone.
 * Dev media saved with those hosts has to use the LAN API origin.
 */
function preferPhoneReachableMediaHost(url: string): string {
    if (!url || !isReactNativeRuntime() || isAndroidEmulator()) return url;
    const working = (getLastWorkingApiBaseUrl() || '').replace(/\/$/, '');
    const origin = (working || DEV_LAN_API_BASE_URL).replace(/\/api$/i, '');
    return url.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i, origin);
}

/** Turn `/storage/...` (and other relative Laravel paths) into a loadable URL. */
export function resolvePublicMediaUrl(url: string | null | undefined): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (/^(data:|file:|content:|ph:)/i.test(raw)) return raw;
    // Bundled avatar presets (preset:plush_bear_1) — never rewrite into an API path.
    if (/^preset:[a-z0-9_-]+$/i.test(raw)) return raw;
    if (/^https?:\/\//i.test(raw)) return preferPhoneReachableMediaHost(remapDevMediaHostToApiOrigin(raw));
    let origin = currentApiOrigin();
    if (!origin || !/^https?:\/\//i.test(origin) || (isReactNativeRuntime() && !isAndroidEmulator() && isLoopbackApiHost(origin))) {
        origin = isReactNativeRuntime() ? DEV_LAN_API_BASE_URL.replace(/\/api$/i, '') : origin;
    }
    const absolute = raw.startsWith('/')
        ? (origin ? `${origin}${raw}` : raw)
        : (origin ? `${origin}/${raw}` : raw);
    return preferPhoneReachableMediaHost(absolute);
}

/**
 * Phone browsers cannot reach Laravel on :8000 (firewall). On web, point stored
 * `http://localhost:8000/storage/...` URLs at the Vite origin so `/storage` is proxied.
 */
export function rewriteMediaUrlForClient(url: string): string {
    const resolved = resolvePublicMediaUrl(url);
    if (!resolved) return '';
    try {
        if (
            typeof window !== 'undefined' &&
            typeof window.document?.createElement === 'function' &&
            window.location?.origin
        ) {
            const origin = window.location.origin.replace(/\/$/, '');
            return resolved.replace(
                /https?:\/\/(?:localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3}):8000/gi,
                origin,
            );
        }
    } catch {
        /* ignore */
    }
    return resolved;
}
