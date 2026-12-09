import { executeFfmpeg, makeSiblingOutputPath, toFfmpegPath, toFileUri } from './ffmpegNative';
import { copyLocalUriToCacheFile } from './localFileNative';

/** Extract a single JPEG frame from a local video (fallback when view-shot capture is unavailable). */
export async function extractVideoPosterFrame(
    videoUri: string,
    timeSec = 0,
): Promise<string> {
    let source = String(videoUri || '').trim();
    if (!source) {
        throw new Error('Empty video URI');
    }
    if (source.startsWith('content://') || source.startsWith('ph://')) {
        source = await copyLocalUriToCacheFile(source);
    }
    const inputPath = toFfmpegPath(source);
    const outputPath = makeSiblingOutputPath(source, 'poster', 'jpg');
    const seek = Math.max(0, Number(timeSec) || 0).toFixed(2);
    const command = [
        '-y',
        `-ss ${seek}`,
        `-i "${inputPath}"`,
        '-frames:v 1',
        '-q:v 2',
        `"${outputPath}"`,
    ].join(' ');

    await executeFfmpeg(command);
    return toFileUri(outputPath);
}
