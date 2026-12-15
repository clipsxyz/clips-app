import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'clips:createCameraSettings';

export type CameraToolsSide = 'left' | 'right';

export type CreateCameraSettings = {
    startOnFront: boolean;
    toolsSide: CameraToolsSide;
};

export const DEFAULT_CREATE_CAMERA_SETTINGS: CreateCameraSettings = {
    startOnFront: false,
    toolsSide: 'left',
};

function normalize(raw: unknown): CreateCameraSettings {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_CREATE_CAMERA_SETTINGS };
    const obj = raw as Record<string, unknown>;
    return {
        startOnFront: obj.startOnFront === true,
        toolsSide: obj.toolsSide === 'left' ? 'left' : 'right',
    };
}

export async function getCreateCameraSettings(): Promise<CreateCameraSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return { ...DEFAULT_CREATE_CAMERA_SETTINGS };
        return normalize(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_CREATE_CAMERA_SETTINGS };
    }
}

export async function setCreateCameraSettings(next: CreateCameraSettings): Promise<void> {
    try {
        const normalized = normalize(next);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
        // ignore persistence failures
    }
}
