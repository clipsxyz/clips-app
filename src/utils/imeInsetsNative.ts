import { NativeModules, Platform } from 'react-native';

type ImeInsetsModule = {
    getHeight: () => Promise<number>;
};

const native = NativeModules.ImeInsets as ImeInsetsModule | undefined;

export async function readAndroidImeHeight(): Promise<number> {
    if (Platform.OS !== 'android' || !native?.getHeight) return 0;
    try {
        const height = Number(await native.getHeight());
        return Number.isFinite(height) ? Math.max(0, Math.round(height)) : 0;
    } catch {
        return 0;
    }
}
