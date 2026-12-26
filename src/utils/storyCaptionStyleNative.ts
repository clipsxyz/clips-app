import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export type StoryCaptionFontStyle = 'classic' | 'poster' | 'bubble' | 'editor' | 'mono' | 'italic';
export type StoryCaptionBackground = 'none' | 'solid' | 'translucent';
export type StoryCaptionAlign = 'left' | 'center' | 'right';

export type StoryCaptionLook = {
    textColor: string;
    fontStyle: StoryCaptionFontStyle;
    textBackground: StoryCaptionBackground;
    textAlign: StoryCaptionAlign;
};

export const STORY_CAPTION_FONT_PRESETS: Array<{ id: StoryCaptionFontStyle; label: string }> = [
    { id: 'classic', label: 'Classic' },
    { id: 'poster', label: 'Poster' },
    { id: 'bubble', label: 'Bubble' },
    { id: 'editor', label: 'Editor' },
    { id: 'mono', label: 'Mono' },
];

export const STORY_CAPTION_COLORS = [
    '#FFFFFF',
    '#111111',
    '#3B82F6',
    '#22C55E',
    '#FACC15',
    '#FB923C',
    '#FB7185',
    '#EC4899',
    '#A855F7',
] as const;

export const DEFAULT_STORY_CAPTION_LOOK: StoryCaptionLook = {
    textColor: '#FFFFFF',
    fontStyle: 'classic',
    textBackground: 'none',
    textAlign: 'center',
};

const FONT_STYLES = new Set<StoryCaptionFontStyle>([
    'classic',
    'poster',
    'bubble',
    'editor',
    'mono',
    'italic',
]);
const BACKGROUNDS = new Set<StoryCaptionBackground>(['none', 'solid', 'translucent']);
const ALIGNS = new Set<StoryCaptionAlign>(['left', 'center', 'right']);

export function coerceStoryCaptionFontStyle(raw: unknown): StoryCaptionFontStyle {
    const value = String(raw || '').trim().toLowerCase();
    return FONT_STYLES.has(value as StoryCaptionFontStyle)
        ? (value as StoryCaptionFontStyle)
        : 'classic';
}

export function coerceStoryCaptionBackground(raw: unknown): StoryCaptionBackground {
    const value = String(raw || '').trim().toLowerCase();
    return BACKGROUNDS.has(value as StoryCaptionBackground)
        ? (value as StoryCaptionBackground)
        : 'none';
}

export function coerceStoryCaptionAlign(raw: unknown): StoryCaptionAlign {
    const value = String(raw || '').trim().toLowerCase();
    return ALIGNS.has(value as StoryCaptionAlign) ? (value as StoryCaptionAlign) : 'center';
}

export function nextStoryCaptionBackground(
    current: StoryCaptionBackground,
): StoryCaptionBackground {
    if (current === 'none') return 'solid';
    if (current === 'solid') return 'translucent';
    return 'none';
}

export function nextStoryCaptionAlign(current: StoryCaptionAlign): StoryCaptionAlign {
    if (current === 'center') return 'left';
    if (current === 'left') return 'right';
    return 'center';
}

export function storyCaptionLookFromOverlay(overlay?: {
    textColor?: string;
    fontStyle?: unknown;
    font_style?: unknown;
    textBackground?: unknown;
    text_background?: unknown;
    textAlign?: unknown;
    text_align?: unknown;
} | null): StoryCaptionLook {
    return {
        textColor: String(overlay?.textColor || '').trim() || DEFAULT_STORY_CAPTION_LOOK.textColor,
        fontStyle: coerceStoryCaptionFontStyle(overlay?.fontStyle ?? overlay?.font_style),
        textBackground: coerceStoryCaptionBackground(
            overlay?.textBackground ?? overlay?.text_background,
        ),
        textAlign: coerceStoryCaptionAlign(overlay?.textAlign ?? overlay?.text_align),
    };
}

function hexLuminance(hex: string): number {
    const raw = hex.replace('#', '').trim();
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    if (full.length !== 6) return 1;
    const r = parseInt(full.slice(0, 2), 16) / 255;
    const g = parseInt(full.slice(2, 4), 16) / 255;
    const b = parseInt(full.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastInk(background: string): string {
    return hexLuminance(background) > 0.62 ? '#111111' : '#FFFFFF';
}

const SKY_CARD_HEADLINE_NAVY = '#1F238E';

/**
 * Paint create-time caption choices onto the white Shorts card.
 * Near-white ink falls back to the Sky navy so the default create color stays readable.
 */
export function storyCaptionCardHeadlinePaint(look: StoryCaptionLook): {
    text: TextStyle;
    pill: ViewStyle | null;
} {
    const font = storyCaptionFontTextStyle(look.fontStyle);
    const align: TextStyle = { textAlign: look.textAlign };
    const bubble = look.fontStyle === 'bubble';
    const pillRadius = bubble ? 999 : 8;
    const pillPadH = bubble ? 12 : 8;
    const pillPadV = bubble ? 6 : 4;
    const showSolid = look.textBackground === 'solid' || (bubble && look.textBackground === 'none');
    const showTranslucent = look.textBackground === 'translucent';

    if (showSolid) {
        return {
            text: {
                ...font,
                ...align,
                color: contrastInk(look.textColor),
            },
            pill: {
                backgroundColor: look.textColor,
                paddingHorizontal: pillPadH,
                paddingVertical: pillPadV,
                borderRadius: pillRadius,
                maxWidth: '100%',
            },
        };
    }
    if (showTranslucent) {
        const ink = hexLuminance(look.textColor) < 0.35 ? '#FFFFFF' : look.textColor;
        return {
            text: {
                ...font,
                ...align,
                color: ink,
            },
            pill: {
                backgroundColor: 'rgba(17,17,17,0.78)',
                paddingHorizontal: pillPadH,
                paddingVertical: pillPadV,
                borderRadius: pillRadius,
                maxWidth: '100%',
            },
        };
    }
    const ink = hexLuminance(look.textColor) > 0.82 ? SKY_CARD_HEADLINE_NAVY : look.textColor;
    return {
        text: {
            ...font,
            ...align,
            color: ink,
        },
        pill: null,
    };
}

export function storyCaptionFontTextStyle(fontStyle: StoryCaptionFontStyle): TextStyle {
    if (fontStyle === 'poster') {
        return { fontWeight: '800', letterSpacing: 0.4 };
    }
    if (fontStyle === 'bubble') {
        return { fontWeight: '800', letterSpacing: -0.3 };
    }
    if (fontStyle === 'editor') {
        return {
            fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
            fontWeight: '600',
            letterSpacing: 0,
        };
    }
    if (fontStyle === 'mono') {
        return {
            fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
            fontWeight: '600',
            letterSpacing: 0,
        };
    }
    if (fontStyle === 'italic') {
        return { fontStyle: 'italic', fontWeight: '600', letterSpacing: -0.2 };
    }
    return { fontWeight: '700', letterSpacing: -0.2 };
}

export function storyCaptionPaint(
    look: StoryCaptionLook,
    opts?: { compact?: boolean },
): {
    text: TextStyle;
    pill: ViewStyle | null;
} {
    const font = storyCaptionFontTextStyle(look.fontStyle);
    const align: TextStyle = { textAlign: look.textAlign };
    const bubble = look.fontStyle === 'bubble';
    const compact = Boolean(opts?.compact);
    const pillRadius = bubble ? 999 : 10;
    const pillPadH = bubble ? (compact ? 12 : 14) : compact ? 8 : 10;
    const pillPadV = bubble ? (compact ? 6 : 8) : compact ? 4 : 6;
    const showSolid = look.textBackground === 'solid' || (bubble && look.textBackground === 'none');
    const showTranslucent = look.textBackground === 'translucent';

    if (showSolid) {
        return {
            text: {
                ...font,
                ...align,
                color: contrastInk(look.textColor),
                textShadowColor: 'transparent',
                textShadowRadius: 0,
            },
            pill: {
                backgroundColor: look.textColor,
                paddingHorizontal: pillPadH,
                paddingVertical: pillPadV,
                borderRadius: pillRadius,
            },
        };
    }
    if (showTranslucent) {
        return {
            text: {
                ...font,
                ...align,
                color: look.textColor,
                textShadowColor: 'transparent',
                textShadowRadius: 0,
            },
            pill: {
                backgroundColor: 'rgba(0,0,0,0.58)',
                paddingHorizontal: pillPadH,
                paddingVertical: pillPadV,
                borderRadius: pillRadius,
            },
        };
    }
    return {
        text: {
            ...font,
            ...align,
            color: look.textColor,
            textShadowColor: 'rgba(0,0,0,0.65)',
            textShadowOffset: { width: 0, height: 1 },
            textShadowRadius: 6,
        },
        pill: null,
    };
}
