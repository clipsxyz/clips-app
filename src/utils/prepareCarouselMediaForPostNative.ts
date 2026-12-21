import { prepareMediaForPostNative } from './prepareMediaForPostNative';
import type { InstantFilterInfo } from './instantFiltersNative';

export type LocalCarouselItem = {
    uri: string;
    type: 'image' | 'video';
    /** Cover frame for this slide when type is video (seconds). */
    videoCoverTime?: number;
    durationSec?: number;
    /**
     * Intrinsic pixel size of the picked asset. Carried through so the created post can
     * persist width/height and the feed lays the card out on first paint (no onLoad snap).
     */
    width?: number;
    height?: number;
    /** Uncropped picker URI so Ratio can be reopened without baking twice. */
    originalUri?: string;
    originalWidth?: number;
    originalHeight?: number;
};

export type UploadedCarouselItem = {
    url: string;
    type: 'image' | 'video';
    duration?: number;
    /** Per-slide feed poster when type is video. */
    posterUrl?: string;
    /** Intrinsic pixel size carried from the picked asset (see LocalCarouselItem). */
    width?: number;
    height?: number;
};

export type PrepareCarouselOptions = {
    filterInfo?: InstantFilterInfo | null;
    /** Applied when transcoding each video slide (gallery / composer parity). */
    videoFilterInfo?: InstantFilterInfo | null;
    /** @deprecated Use per-item videoCoverTime on LocalCarouselItem. */
    videoCoverTime?: number;
    /** Bakes filter on first image when provided. */
    captureVideoPoster?: () => Promise<string>;
    onCompressProgress?: (fraction: number) => void;
};

export type PrepareCarouselResult = {
    items: UploadedCarouselItem[];
    /** Set when the first slide is a video. */
    videoPosterUrl?: string;
};

/**
 * Upload each carousel slide (images + MP4). Filter bake applies to the first image only.
 * Each video slide gets its own cover frame / poster.
 */
export async function prepareCarouselMediaForPostNative(
    items: LocalCarouselItem[],
    options: PrepareCarouselOptions = {},
): Promise<PrepareCarouselResult> {
    const {
        filterInfo,
        videoFilterInfo,
        videoCoverTime: legacyCoverTime = 0,
        captureVideoPoster,
        onCompressProgress,
    } = options;
    const uploaded: UploadedCarouselItem[] = [];
    let videoPosterUrl: string | undefined;

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item?.uri) continue;

        const isFirst = i === 0;
        const slideCoverTime =
            item.type === 'video'
                ? item.videoCoverTime ?? (isFirst ? legacyCoverTime : 0)
                : 0;

        const slideVideoFilter =
            item.type === 'video' ? videoFilterInfo ?? null : null;
        const prep = await prepareMediaForPostNative({
            mediaUrl: item.uri,
            mediaType: item.type,
            filterInfo:
                item.type === 'image' && isFirst
                    ? filterInfo ?? null
                    : item.type === 'video'
                      ? slideVideoFilter
                      : null,
            captureVideoPoster:
                isFirst && (item.type === 'video' || (item.type === 'image' && filterInfo))
                    ? captureVideoPoster
                    : undefined,
            videoCoverTime: slideCoverTime,
            videoDurationSec: item.type === 'video' ? item.durationSec : undefined,
            destination: 'feed',
            onCompressProgress: item.type === 'video' ? onCompressProgress : undefined,
        });

        if (!prep.mediaUrl) {
            throw new Error(`Failed to upload carousel slide ${i + 1}.`);
        }

        if (item.type === 'video' && prep.videoPosterUrl) {
            if (!videoPosterUrl) {
                videoPosterUrl = prep.videoPosterUrl;
            }
            uploaded.push({
                url: prep.mediaUrl,
                type: item.type,
                duration: item.durationSec,
                posterUrl: prep.videoPosterUrl,
                width: item.width,
                height: item.height,
            });
        } else {
            uploaded.push({
                url: prep.mediaUrl,
                type: item.type,
                duration: item.durationSec,
                width: item.width,
                height: item.height,
            });
        }
    }

    return { items: uploaded, videoPosterUrl };
}
