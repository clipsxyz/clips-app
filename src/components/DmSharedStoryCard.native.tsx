import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { fetchDmSharedStory } from '../api/stories';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import CachedImage from './CachedImage.native';
import { useLinkPreview } from '../hooks/useLinkPreview';
import { siblingJpegFromVideoUrl } from '../utils/postMedia';
import { captionWithoutLinkUrl, extractFirstHttpUrl, fallbackLinkPreview } from '../utils/linkPreview';
import { ox } from '../constants/nativeOpticalScale';
import {
    DM_EMBED_CARD_GRADIENT,
    DM_EMBED_CARD_GRADIENT_END,
    DM_EMBED_CARD_GRADIENT_START,
} from '../constants/dmImessageTheme.native';
import type { Story } from '../types';

const CARD_WIDTH = ox(228);
const THUMB_WIDTH = ox(68);
const THUMB_HEIGHT = ox(86);

type StoryCardCache = { story: Story | null; expired: boolean };

const dmSharedStoryByKey = new Map<string, StoryCardCache>();

function storyCacheKey(handle: string, storyId: string): string {
    return `${handle.trim().toLowerCase()}:${storyId.trim()}`;
}

function peekDmSharedStory(handle: string, storyId: string): StoryCardCache | null {
    const key = storyCacheKey(handle, storyId);
    return key === ':' ? null : dmSharedStoryByKey.get(key) || null;
}

function rememberDmSharedStory(handle: string, storyId: string, result: StoryCardCache): void {
    const key = storyCacheKey(handle, storyId);
    if (key === ':') return;
    dmSharedStoryByKey.set(key, result);
}

type Props = {
    handle: string;
    storyId: string;
    onPress: () => void;
    /** When false, skip the story fetch until this row is in the hydrate window. */
    enabled?: boolean;
};

/** Compact DM card for a Stories 24 share. Tap opens that story. */
export default function DmSharedStoryCard({ handle, storyId, onPress, enabled = true }: Props) {
    const cached = peekDmSharedStory(handle, storyId);
    const [story, setStory] = useState<Story | null | undefined>(cached ? cached.story : undefined);
    const [expired, setExpired] = useState(() => cached?.expired ?? (!handle.trim() || !storyId.trim()));
    const [posterIndex, setPosterIndex] = useState(0);
    const name = handle.replace(/^@/, '').split('@')[0] || handle;
    const unavailable = expired || (!handle.trim() || !storyId.trim());

    useEffect(() => {
        const known = peekDmSharedStory(handle, storyId);
        if (known) {
            setStory(known.story);
            setExpired(known.expired);
        }
        if (!enabled) return undefined;
        let cancelled = false;
        setPosterIndex(0);
        void fetchDmSharedStory(handle, storyId).then((result) => {
            if (cancelled) return;
            rememberDmSharedStory(handle, storyId, result);
            setExpired(result.expired);
            setStory(result.story);
        });
        return () => {
            cancelled = true;
        };
    }, [enabled, handle, storyId]);

    const mediaUrl = story?.mediaUrl ? rewriteMediaUrlForClient(story.mediaUrl) : '';
    const isVideo = story?.mediaType === 'video' || /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(mediaUrl);
    const posterCandidates = [
        rewriteMediaUrlForClient(story?.videoPosterUrl || ''),
        siblingJpegFromVideoUrl(mediaUrl) || '',
    ].filter((url, index, all) => url && all.indexOf(url) === index);
    const storyText = (story?.text || '').trim();
    const pastedLink = !mediaUrl ? extractFirstHttpUrl(storyText) : undefined;
    const { preview: fetchedPreview } = useLinkPreview(pastedLink || '', { debounceMs: 0 });
    const linkPreview = pastedLink ? fetchedPreview || fallbackLinkPreview(pastedLink) : null;
    const caption = pastedLink ? captionWithoutLinkUrl(storyText, pastedLink) : '';
    const still = linkPreview?.image
        ? rewriteMediaUrlForClient(linkPreview.image) || linkPreview.image
        : !isVideo
          ? mediaUrl
          : posterCandidates[posterIndex] || '';
    const title = unavailable
        ? 'Story no longer available'
        : caption || storyText || (pastedLink ? 'Shared link' : 'Story');

    return (
        <TouchableOpacity
            activeOpacity={unavailable ? 1 : 0.92}
            onPress={unavailable ? undefined : onPress}
            disabled={unavailable}
            style={styles.wrap}
        >
            <LinearGradient
                colors={[...DM_EMBED_CARD_GRADIENT]}
                start={DM_EMBED_CARD_GRADIENT_START}
                end={DM_EMBED_CARD_GRADIENT_END}
                style={styles.card}
            >
                <View style={styles.thumb}>
                    {unavailable ? (
                        <View style={styles.thumbUnavailable}>
                            <Icon name="ellipse-outline" size={ox(18)} color="rgba(255,255,255,0.72)" />
                        </View>
                    ) : enabled && still ? (
                        <CachedImage
                            source={{ uri: still }}
                            style={styles.thumbImage}
                            resizeMode="cover"
                            onError={() => setPosterIndex((index) => index + 1)}
                        />
                    ) : (
                        <View style={styles.thumbPlaceholder} />
                    )}
                    {!unavailable && isVideo ? (
                        <View style={styles.thumbPlay} pointerEvents="none">
                            <Icon name="play" size={ox(12)} color="#FFFFFF" />
                        </View>
                    ) : null}
                </View>
                <View style={styles.meta}>
                    <View style={styles.pill}>
                        <Icon name={pastedLink && !unavailable ? 'link-outline' : 'ellipse-outline'} size={ox(11)} color="#E9D5FF" />
                        <Text style={styles.pillText}>{pastedLink && !unavailable ? 'Link' : 'Story'}</Text>
                    </View>
                    <Text style={styles.title} numberOfLines={unavailable ? 2 : 1}>
                        {title}
                    </Text>
                    <Text style={styles.subtitle} numberOfLines={1}>
                        {unavailable ? 'Unavailable' : name}
                    </Text>
                </View>
            </LinearGradient>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    wrap: {
        width: CARD_WIDTH,
        maxWidth: '100%',
    },
    card: {
        width: CARD_WIDTH,
        maxWidth: '100%',
        minHeight: THUMB_HEIGHT + ox(16),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        padding: ox(8),
        borderRadius: ox(14),
        overflow: 'hidden',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.08)',
    },
    thumb: {
        width: THUMB_WIDTH,
        height: THUMB_HEIGHT,
        borderRadius: ox(10),
        overflow: 'hidden',
        backgroundColor: 'rgba(139, 92, 246, 0.22)',
    },
    thumbPlaceholder: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(139, 92, 246, 0.28)',
    },
    thumbUnavailable: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(15, 8, 28, 0.35)',
    },
    thumbImage: {
        width: THUMB_WIDTH,
        height: THUMB_HEIGHT,
    },
    thumbPlay: {
        position: 'absolute',
        right: ox(5),
        bottom: ox(5),
        width: ox(18),
        height: ox(18),
        borderRadius: ox(9),
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    meta: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
        gap: ox(4),
    },
    pill: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        paddingHorizontal: ox(7),
        paddingVertical: ox(3),
        borderRadius: ox(999),
        backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    pillText: {
        color: '#F5F3FF',
        fontSize: ox(10),
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    title: {
        color: '#F8FAFC',
        fontSize: ox(13),
        fontWeight: '600',
        lineHeight: ox(17),
    },
    subtitle: {
        color: '#F5D0FE',
        fontSize: ox(11),
    },
});
