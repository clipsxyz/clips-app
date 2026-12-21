import type { LocalCarouselItem } from './prepareCarouselMediaForPostNative';
import {
    COVER_FOCUS_X_CENTER,
    SQUARE_COVER_FOCUS_Y,
    isNewsfeedBakedUri,
    mediaMatchesFrameRatio,
    newsfeedCoverCropFilter,
    sourceCropRect,
} from './newsfeedSquareFraming';
import {
    executeFfmpeg,
    isFfmpegExecuteAvailable,
    makeSiblingOutputPath,
    toFfmpegPath,
    toFileUri,
} from './ffmpegNative';
import { resolveLocalMediaUriForFfmpeg } from './resolveLocalMediaUriForFfmpegNative';

export type NewsfeedCropFocus = {
    focusX: number;
    focusY: number;
};

type ProbeSize = {
    width: number;
    height: number;
    rotation: number;
};

function newsfeedOutputSize(ratio: 'portrait' | 'square'): { width: number; height: number } {
    return ratio === 'square' ? { width: 1080, height: 1080 } : { width: 1080, height: 1350 };
}

function sourceUriForCrop(item: LocalCarouselItem): string {
    return item.originalUri || item.uri;
}

async function probeNaturalImageSize(path: string): Promise<ProbeSize | null> {
    try {
        const specifier = 'ffmpeg-kit-react-native-alt';
        const mod = (await import(specifier)) as {
            FFprobeKit?: {
                getMediaInformation: (input: string) => Promise<{
                    getMediaInformation: () => {
                        getStreams?: () => Array<{
                            getType?: () => string;
                            getWidth?: () => number;
                            getHeight?: () => number;
                            getTags?: () => Record<string, unknown>;
                        }>;
                    } | null;
                }>;
            };
        };
        if (typeof mod.FFprobeKit?.getMediaInformation !== 'function') return null;
        const session = await mod.FFprobeKit.getMediaInformation(path);
        const info = session.getMediaInformation();
        const streams = info?.getStreams?.() ?? [];
        const stream =
            streams.find((entry) => String(entry.getType?.() || '').toLowerCase() === 'video') ||
            streams[0];
        const width = Number(stream?.getWidth?.());
        const height = Number(stream?.getHeight?.());
        if (!(width > 0 && height > 0)) return null;
        const tags = stream?.getTags?.() ?? {};
        const rotation = Number(tags.rotate ?? tags.ROTATE ?? 0);
        return {
            width,
            height,
            rotation: Number.isFinite(rotation) ? rotation : 0,
        };
    } catch (error) {
        console.warn('[Create] ffprobe size failed', error);
        return null;
    }
}

function transposePrefix(rotation: number): string {
    const turn = ((Math.round(rotation) % 360) + 360) % 360;
    if (turn === 90) return 'transpose=1,';
    if (turn === 270) return 'transpose=2,';
    if (turn === 180) return 'transpose=1,transpose=1,';
    return '';
}

/**
 * Crop a still to the Create Ratio frame using the user's pan, then scale to
 * the newsfeed export size. Crop math uses FFmpeg's decoded iw/ih so a dp or
 * downsampled Image.getSize cannot slice a tiny top-left window.
 */
export async function bakeNewsfeedPhotoCropNative(options: {
    uri: string;
    ratio: 'portrait' | 'square';
    focusX?: number;
    focusY?: number;
}): Promise<{ uri: string; width: number; height: number }> {
    const output = newsfeedOutputSize(options.ratio);
    const focusX = options.focusX ?? COVER_FOCUS_X_CENTER;
    const focusY = options.focusY ?? SQUARE_COVER_FOCUS_Y;

    if (isNewsfeedBakedUri(options.uri)) {
        return { uri: options.uri, width: output.width, height: output.height };
    }

    const available = await isFfmpegExecuteAvailable();
    if (!available) {
        throw new Error('Photo crop is unavailable on this build.');
    }

    const resolved = await resolveLocalMediaUriForFfmpeg(options.uri);
    const inputPath = toFfmpegPath(resolved);
    if (!inputPath) {
        throw new Error('Could not open photo for cropping.');
    }

    const probed = await probeNaturalImageSize(inputPath);
    if (
        probed &&
        mediaMatchesFrameRatio(probed.width, probed.height, output.width, output.height)
    ) {
        return { uri: options.uri, width: probed.width, height: probed.height };
    }

    const rect =
        probed &&
        sourceCropRect({
            frameWidth: output.width,
            frameHeight: output.height,
            mediaWidth: probed.width,
            mediaHeight: probed.height,
            focusX,
            focusY,
        });

    console.log('[Create] newsfeed crop', {
        naturalWidth: probed?.width ?? null,
        naturalHeight: probed?.height ?? null,
        rotation: probed?.rotation ?? 0,
        focusX,
        focusY,
        originX: rect ? rect.x : null,
        originY: rect ? rect.y : null,
        cropWidth: rect ? rect.width : null,
        cropHeight: rect ? rect.height : null,
        outputWidth: output.width,
        outputHeight: output.height,
    });

    if (
        rect &&
        probed &&
        (rect.width < probed.width * 0.45 || rect.height < probed.height * 0.45)
    ) {
        console.warn('[Create] crop rect looks too small for a cover crop', rect, probed);
    }

    const outPath = makeSiblingOutputPath(resolved, `newsfeed-${options.ratio}`, 'jpg');
    const filter = `${transposePrefix(probed?.rotation ?? 0)}${newsfeedCoverCropFilter({
        ratio: options.ratio,
        focusX,
        focusY,
        outWidth: output.width,
        outHeight: output.height,
    })}`;
    await executeFfmpeg(
        `-y -i "${inputPath}" -vf "${filter}" -frames:v 1 -q:v 2 "${outPath}"`,
    );
    return { uri: toFileUri(outPath), width: output.width, height: output.height };
}

export function restoreNewsfeedOriginalSources(
    items: LocalCarouselItem[],
): LocalCarouselItem[] {
    return items.map((item) => {
        if (!item.originalUri) return item;
        return {
            ...item,
            uri: item.originalUri,
            width: item.originalWidth ?? item.width,
            height: item.originalHeight ?? item.height,
        };
    });
}

export async function bakeNewsfeedCarouselItemsNative(
    items: LocalCarouselItem[],
    ratio: 'portrait' | 'square',
    focus: NewsfeedCropFocus,
    framedIndex = 0,
): Promise<LocalCarouselItem[]> {
    const output = newsfeedOutputSize(ratio);
    const baked: LocalCarouselItem[] = [];

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item?.uri) continue;
        const originalUri = sourceUriForCrop(item);
        if (item.type !== 'image') {
            baked.push({
                ...item,
                originalUri,
                originalWidth: item.originalWidth ?? item.width,
                originalHeight: item.originalHeight ?? item.height,
                width: output.width,
                height: output.height,
            });
            continue;
        }

        const usePan = i === framedIndex;
        try {
            const cropped = await bakeNewsfeedPhotoCropNative({
                uri: originalUri,
                ratio,
                focusX: usePan ? focus.focusX : COVER_FOCUS_X_CENTER,
                focusY: usePan ? focus.focusY : SQUARE_COVER_FOCUS_Y,
            });
            baked.push({
                ...item,
                originalUri,
                originalWidth: item.originalWidth ?? item.width,
                originalHeight: item.originalHeight ?? item.height,
                uri: cropped.uri,
                width: cropped.width,
                height: cropped.height,
            });
        } catch (error) {
            console.warn('[Create] newsfeed crop bake failed:', error);
            baked.push({
                ...item,
                originalUri,
                width: output.width,
                height: output.height,
            });
        }
    }

    return baked;
}
