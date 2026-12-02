/** Client-side avatar style presets (no server image processing). */

export type PhotoAvatarStyleId =
    | 'original'
    | 'comic_ink'
    | 'pop_poster'
    | 'neon_duo'
    | 'retro_frame'
    | 'gazetteer_badge';

export type PhotoAvatarStyleOption = {
    id: PhotoAvatarStyleId;
    label: string;
    /** Solid plate behind the photo — always visible when style changes. */
    plateColor: string;
    /** Photo opacity so color plates / washes read clearly. */
    photoOpacity: number;
    accentLabel: string;
    accentColor: string;
    /** Optional on-device FFmpeg filter (still 100% client-side). */
    ffmpegFilter: string | null;
};

export const PHOTO_AVATAR_STYLES: PhotoAvatarStyleOption[] = [
    {
        id: 'original',
        label: 'Original',
        plateColor: '#1F2937',
        photoOpacity: 1,
        accentLabel: '',
        accentColor: '#FFFFFF',
        ffmpegFilter: null,
    },
    {
        id: 'comic_ink',
        label: 'Comic Ink',
        plateColor: '#0B0B0B',
        photoOpacity: 0.72,
        accentLabel: 'INK',
        accentColor: '#F8FAFC',
        // High-contrast mono posterization on-device.
        ffmpegFilter: 'hue=s=0,eq=contrast=1.85:brightness=-0.04:gamma=0.9',
    },
    {
        id: 'pop_poster',
        label: 'Pop Poster',
        plateColor: '#DB2777',
        photoOpacity: 0.55,
        accentLabel: 'POP',
        accentColor: '#FDE047',
        ffmpegFilter:
            'eq=contrast=1.35:saturation=1.7:brightness=0.02,colorbalance=rs=0.25:gs=-0.05:bs=-0.15:rm=0.15:bm=0.2',
    },
    {
        id: 'neon_duo',
        label: 'Neon Duo',
        plateColor: '#2E1065',
        photoOpacity: 0.5,
        accentLabel: 'NEON',
        accentColor: '#22D3EE',
        ffmpegFilter:
            'eq=contrast=1.25:saturation=1.55:brightness=-0.02,colorbalance=rs=-0.1:bs=0.35:rm=0.2:bm=0.25',
    },
    {
        id: 'retro_frame',
        label: 'Retro Frame',
        plateColor: '#78350F',
        photoOpacity: 0.7,
        accentLabel: 'RETRO',
        accentColor: '#F8E7C1',
        ffmpegFilter:
            'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,eq=contrast=1.15:brightness=0.03',
    },
    {
        id: 'gazetteer_badge',
        label: 'Gazetteer Badge',
        plateColor: '#4C1D95',
        photoOpacity: 0.65,
        accentLabel: 'G',
        accentColor: '#F5D0FE',
        ffmpegFilter: 'eq=contrast=1.18:saturation=1.25:brightness=0.02,colorbalance=rs=0.12:bs=0.18:rm=0.1',
    },
];

export function getPhotoAvatarStyle(id: PhotoAvatarStyleId): PhotoAvatarStyleOption {
    return PHOTO_AVATAR_STYLES.find((row) => row.id === id) || PHOTO_AVATAR_STYLES[0];
}
