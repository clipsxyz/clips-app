import { TEXT_STORY_TEMPLATES } from '../textStoryTemplates';
import type { Post, Story } from '../types';
import { isTextCardStyleId, TEXT_CARD_STYLES } from './textCardStyles';

/** Pull hex colors from CSS gradient/color strings for RN LinearGradient. */
export function gradientColorsFromCss(background: string | undefined): string[] {
    const bg = (background || '').trim();
    if (!bg) return ['#0f2430', '#12263a', '#060d16'];
    if (bg.startsWith('#')) return [bg, bg, bg];
    const hex = bg.match(/#[0-9a-fA-F]{3,8}/g);
    if (hex && hex.length >= 2) {
        return [hex[0], hex[Math.floor(hex.length / 2)], hex[hex.length - 1]];
    }
    return ['#0f2430', '#1a3f3c', '#060d16'];
}

export function storyTextFontSize(size?: string): number {
    if (size === 'small') return 14;
    if (size === 'large') return 22;
    return 17;
}

export function getStoryTextContent(story: Story | undefined): string {
    if (!story) return '';
    const direct = (
        story.text ||
        (story as { text_content?: string }).text_content ||
        ''
    ).trim();
    if (direct) return direct;
    // Older / partial payloads may only keep the URL on linkPreview.
    return (story.linkPreview?.url || '').trim();
}

/** Normalize API/DB text_style (object or JSON string, snake or camel). */
export function coerceStoryTextStyle(raw: unknown): Story['textStyle'] | undefined {
    if (raw == null || raw === '') return undefined;
    if (typeof raw === 'string') {
        try {
            return coerceStoryTextStyle(JSON.parse(raw));
        } catch {
            return undefined;
        }
    }
    if (typeof raw !== 'object') return undefined;
    const o = raw as Record<string, unknown>;
    const background = typeof o.background === 'string' ? o.background : undefined;
    const color = typeof o.color === 'string' ? o.color : undefined;
    const size =
        o.size === 'small' || o.size === 'medium' || o.size === 'large' ? o.size : undefined;
    const fontFamily = typeof o.fontFamily === 'string' ? o.fontFamily : undefined;
    if (!background && !color && !size && !fontFamily) return undefined;
    return { background, color, size, fontFamily };
}

export function storyTextStyleOf(story: Story | undefined): Story['textStyle'] | undefined {
    if (!story) return undefined;
    return coerceStoryTextStyle(
        story.textStyle ?? (story as { text_style?: unknown }).text_style,
    );
}

/**
 * True when the Short should paint a live text canvas (gradient + body) instead of
 * media_url image + caption overlay. Share-to-Shorts / older TextOnly paths often
 * store both a PNG bake and textStyle — showing both double-draws the body.
 */
export function storyPrefersTextCanvas(story: Story | undefined): boolean {
    if (!story) return false;
    const text = getStoryTextContent(story);
    if (!text) return false;
    // Real video Shorts keep the player; captions stay a separate overlay.
    if (story.mediaType === 'video') return false;
    const style = storyTextStyleOf(story);
    // Any text-card styling with an image (or no media) → live canvas, never PNG+caption.
    if (style?.background) return true;
    if (style && (story.mediaType === 'image' || !(story.mediaUrl || '').trim())) return true;
    if (style?.color && !story.mediaType) return true;
    // No media at all → text canvas.
    if (!story.mediaType && !(story.mediaUrl || '').trim()) return true;
    // Shared text cards sometimes keep sharedFromUser + PNG but drop textStyle /
    // sharedFromPost on a partial payload — treat long-body image shares as canvas.
    if (
        story.mediaType === 'image' &&
        text.length >= 80 &&
        Boolean(story.sharedFromUser) &&
        !story.sharedFromPost
    ) {
        return true;
    }
    return false;
}

export function getTextStoryStyle(story: Story, originalPost?: Post | null) {
    const template = originalPost?.templateId
        ? TEXT_STORY_TEMPLATES.find((t) => t.id === originalPost.templateId)
        : undefined;
    const cardId = isTextCardStyleId(originalPost?.cardStyle) ? originalPost.cardStyle : undefined;
    if (cardId) {
        const spec = TEXT_CARD_STYLES[cardId];
        const colors = spec.colors.length >= 2 ? spec.colors : [spec.colors[0], spec.colors[0]];
        return {
            gradientColors: colors,
            color: spec.textColor,
            fontSize: storyTextFontSize(story.textStyle?.size || originalPost?.textStyle?.size || 'medium'),
            bordered: Boolean(spec.bordered),
        };
    }
    const storyStyle = storyTextStyleOf(story);
    const background =
        storyStyle?.background ||
        originalPost?.textStyle?.background ||
        template?.background ||
        '#1a1a1a';
    const color =
        storyStyle?.color ||
        story.textColor ||
        originalPost?.textStyle?.color ||
        template?.textColor ||
        '#ffffff';
    const size =
        storyStyle?.size ||
        story.textSize ||
        originalPost?.textStyle?.size ||
        template?.textSize ||
        'medium';
    return {
        gradientColors: gradientColorsFromCss(background),
        color,
        fontSize: storyTextFontSize(size),
        bordered: false,
    };
}
