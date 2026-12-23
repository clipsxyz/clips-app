import { AppState, type AppStateStatus } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
    FEED_VIDEO_IO_PRESSURE_COOLDOWN_MS,
    FEED_VIDEO_MEMORY_PRESSURE_COOLDOWN_MS,
    isSlowFeedPrefetchNetwork,
    shouldSkipFeedVideoPrefetch,
    type FeedVideoPrefetchPressure,
} from './feedVideoPrefetchPolicy';

type PressureListener = () => void;

let started = false;
let appActive = AppState.currentState === 'active';
let connected = true;
let slowNetwork = false;
let memoryPressureUntilMs = 0;
let ioPressureUntilMs = 0;
const listeners = new Set<PressureListener>();

function notify(): void {
    listeners.forEach((fn) => fn());
}

function markMemoryPressure(): void {
    memoryPressureUntilMs = Date.now() + FEED_VIDEO_MEMORY_PRESSURE_COOLDOWN_MS;
    notify();
}

/** Call after a slow or failed range fetch so the next neighbor wait does not pile on. */
export function markFeedVideoIoPressure(): void {
    ioPressureUntilMs = Date.now() + FEED_VIDEO_IO_PRESSURE_COOLDOWN_MS;
    notify();
}

function applyNetInfo(state: {
    isConnected?: boolean | null;
    type?: string | null;
    details?: { cellularGeneration?: string | null } | null;
}): void {
    connected = state.isConnected !== false;
    slowNetwork = isSlowFeedPrefetchNetwork(
        state.type,
        state.details?.cellularGeneration ?? null,
    );
    notify();
}

export function startFeedDevicePressureMonitor(): void {
    if (started) return;
    started = true;
    AppState.addEventListener('change', (next: AppStateStatus) => {
        appActive = next === 'active';
        notify();
    });
    AppState.addEventListener('memoryWarning', () => {
        markMemoryPressure();
    });
    NetInfo.addEventListener((state) => {
        applyNetInfo(state);
    });
    void NetInfo.fetch()
        .then((state) => applyNetInfo(state))
        .catch(() => {
            /* keep last known radio state */
        });
}

export function getFeedVideoPrefetchPressure(): FeedVideoPrefetchPressure {
    const now = Date.now();
    return {
        appActive,
        memoryPressure: now < memoryPressureUntilMs,
        ioPressure: now < ioPressureUntilMs,
        connected,
        slowNetwork,
    };
}

export function shouldSkipFeedVideoPrefetchNow(): boolean {
    startFeedDevicePressureMonitor();
    return shouldSkipFeedVideoPrefetch(getFeedVideoPrefetchPressure());
}

export function subscribeFeedDevicePressure(listener: PressureListener): () => void {
    startFeedDevicePressureMonitor();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
