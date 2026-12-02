import {
    executeFfmpeg,
    isFfmpegExecuteAvailable,
    makeSiblingOutputPath,
    toFfmpegPath,
    toFileUri,
} from './ffmpegNative';
import { getPhotoAvatarStyle, type PhotoAvatarStyleId } from './avatarStylePresets';
import { resolveLocalMediaUriForFfmpeg } from './resolveLocalMediaUriForFfmpegNative';

/**
 * Bake a photo style fully on-device with FFmpeg (New Architecture safe).
 * Returns a file:// URI, or null if FFmpeg is unavailable / filter is none.
 */
export async function bakeAvatarStyleOnDevice(
    sourceUri: string,
    styleId: PhotoAvatarStyleId,
): Promise<string | null> {
    const preset = getPhotoAvatarStyle(styleId);
    if (!preset.ffmpegFilter) {
        return null;
    }

    const available = await isFfmpegExecuteAvailable();
    if (!available) {
        return null;
    }

    try {
        const resolved = await resolveLocalMediaUriForFfmpeg(sourceUri);
        const inputPath = toFfmpegPath(resolved);
        if (!inputPath) return null;

        const outPath = makeSiblingOutputPath(resolved, `avatar-${styleId}`, 'jpg');
        await executeFfmpeg(
            `-y -i "${inputPath}" -vf "${preset.ffmpegFilter}" -frames:v 1 -q:v 2 "${outPath}"`,
        );
        return toFileUri(outPath);
    } catch (error) {
        console.warn('[avatar] on-device bake failed:', error);
        return null;
    }
}
