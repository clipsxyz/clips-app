/**
 * Browser-side still compression before multipart upload.
 * Native post/story paths keep using FFmpeg via prepareMediaForPostNative.
 */

export const UPLOAD_IMAGE_MAX_EDGE = 1080;
export const AVATAR_IMAGE_MAX_EDGE = 512;
export const UPLOAD_IMAGE_JPEG_QUALITY = 0.8;

export type CompressImageOptions = {
    maxEdge?: number;
    quality?: number;
    fileName?: string;
};

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
    const url = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Could not decode image for compression'));
        };
        img.src = url;
    });
}

async function blobFromSource(source: Blob | string): Promise<Blob> {
    if (typeof source !== 'string') return source;
    const response = await fetch(source);
    if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.status}`);
    }
    return response.blob();
}

/**
 * Downscale to maxEdge (long side) and re-encode as JPEG ~0.8 quality.
 * Returns the original as a File when canvas APIs are unavailable or decode fails.
 */
export async function compressImageSourceForUpload(
    source: Blob | string,
    options: CompressImageOptions = {},
): Promise<File> {
    const maxEdge = Math.max(64, Math.min(4096, options.maxEdge ?? UPLOAD_IMAGE_MAX_EDGE));
    const quality = Math.min(1, Math.max(0.5, options.quality ?? UPLOAD_IMAGE_JPEG_QUALITY));
    const fileName = options.fileName || `photo-${Date.now()}.jpg`;

    const inputBlob = await blobFromSource(source);
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
        return new File([inputBlob], fileName, { type: inputBlob.type || 'image/jpeg' });
    }

    try {
        const img = await loadImageFromBlob(inputBlob);
        const sourceW = img.naturalWidth || img.width;
        const sourceH = img.naturalHeight || img.height;
        if (!sourceW || !sourceH) {
            return new File([inputBlob], fileName, { type: inputBlob.type || 'image/jpeg' });
        }

        const longEdge = Math.max(sourceW, sourceH);
        const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
        const width = Math.max(1, Math.round(sourceW * scale));
        const height = Math.max(1, Math.round(sourceH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return new File([inputBlob], fileName, { type: inputBlob.type || 'image/jpeg' });
        }
        ctx.drawImage(img, 0, 0, width, height);

        const outBlob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
        });
        if (!outBlob) {
            return new File([inputBlob], fileName, { type: inputBlob.type || 'image/jpeg' });
        }
        return new File([outBlob], fileName.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch {
        return new File([inputBlob], fileName, { type: inputBlob.type || 'image/jpeg' });
    }
}

/** Scale canvas draw size so the long edge does not exceed maxEdge. */
export function fitWithinMaxEdge(
    width: number,
    height: number,
    maxEdge = UPLOAD_IMAGE_MAX_EDGE,
): { width: number; height: number } {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const longEdge = Math.max(w, h);
    if (longEdge <= maxEdge) return { width: w, height: h };
    const scale = maxEdge / longEdge;
    return {
        width: Math.max(1, Math.round(w * scale)),
        height: Math.max(1, Math.round(h * scale)),
    };
}
