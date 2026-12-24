import AsyncStorage from '@react-native-async-storage/async-storage';

/** Instagram-style received bubble (charcoal). */
export const DM_RECEIVED = '#262626';

/** Instagram outgoing bubble (purple → pink). */
export const DM_SENT_INSTAGRAM = '#C13584';
export const DM_SENT_INSTAGRAM_GRADIENT = ['#A033FF', '#C13584', '#E24AA2'] as const;

/** Sea glass is the camera-border spectrum. Brass is a muted plum-charcoal metal. */
export const DM_SENT_PASSPORT = DM_SENT_INSTAGRAM;
export const DM_SENT_BRASS = '#6B6174';

export const DM_SENT_PASSPORT_GRADIENT = DM_SENT_INSTAGRAM_GRADIENT;
export const DM_SENT_BRASS_GRADIENT = ['#26222C', '#433C4C', '#6B6174'] as const;

/** Compact DM embed canvas: deep purple → plum → muted pink, matching the camera border. */
export const DM_EMBED_CARD_GRADIENT = ['#2E144D', '#5B1D5C', '#8C2D6D'] as const;
export const DM_EMBED_CARD_GRADIENT_START = { x: 0, y: 0 } as const;
export const DM_EMBED_CARD_GRADIENT_END = { x: 1, y: 1 } as const;

/** @deprecated use DM_SENT_PASSPORT — kept for call sites during rename. */
export const DM_SENT_BLUE = DM_SENT_PASSPORT;
/** @deprecated use DM_SENT_BRASS */
export const DM_SENT_GREEN = DM_SENT_BRASS;

const STORAGE_SENT_BUBBLE = 'gazetteer-dm-sent-bubble';

/** `blue` = passport teal, `green` = passport brass (storage keys kept for prefs). */
export type DmSentBubbleStyle = 'blue' | 'green';

export async function getDmSentBubblePreference(): Promise<DmSentBubbleStyle> {
    try {
        const v = await AsyncStorage.getItem(STORAGE_SENT_BUBBLE);
        return v === 'green' ? 'green' : 'blue';
    } catch {
        return 'blue';
    }
}

export async function setDmSentBubblePreference(style: DmSentBubbleStyle): Promise<void> {
    try {
        await AsyncStorage.setItem(STORAGE_SENT_BUBBLE, style);
    } catch {
        // ignore
    }
}

export function dmSentBubbleColor(style: DmSentBubbleStyle): string {
    return style === 'green' ? DM_SENT_BRASS : DM_SENT_PASSPORT;
}

export function dmSentBubbleGradient(style: DmSentBubbleStyle): readonly string[] {
    return style === 'green' ? DM_SENT_BRASS_GRADIENT : DM_SENT_PASSPORT_GRADIENT;
}
