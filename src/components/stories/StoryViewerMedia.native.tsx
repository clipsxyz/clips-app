import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet, ActivityIndicator } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type { Story } from '../../types';
import { getStoryTextContent, getTextStoryStyle } from '../../utils/storyTextStyleNative';
import {
    getStoryVideoPosterFallback,
    getStoryVideoPosterSource,
    isStoryVideo,
    pickStoryMediaUri,
    pickStoryPosterUri,
    resolveStoryMediaUrl,
    storyVideoSource,
} from '../../utils/storyMediaNative';
import StorySafeVideo from './StorySafeVideo.native';
import StoryLinkCard from './StoryLinkCard.native';
import StoryProfileShareCard from './StoryProfileShareCard.native';
import { profileShareHandleFromText } from '../../utils/profileShareStory';
import { useLinkPreview } from '../../hooks/useLinkPreview';
import {
    captionWithoutLinkUrl,
    fallbackLinkPreview,
    isRichLinkPreview,
} from '../../utils/linkPreview';
import { storyLinkBrandForUrl } from '../../utils/storyLinkBrand';
import { isPastedLinkStory, storyPastedLinkUrl } from '../../utils/storyPastedLink';

type Props = {
    story: Story;
    isMuted: boolean;
    paused: boolean;
    authorAvatar?: string;
    authorName?: string;
    onViewProfile?: (handle: string) => void;
    /** Opens a pasted-link Short through the host confirm sheet. */
    onOpenLink?: (url: string) => void;
};

/** Regular (non–shared-post) story media: video, image, or text-only template. */
export default function StoryViewerMedia({
    story,
    isMuted,
    paused,
    authorAvatar,
    authorName,
    onViewProfile,
    onOpenLink,
}: Props) {
    const text = getStoryTextContent(story);
    const linkUrl = storyPastedLinkUrl(story);
    const mediaUri = pickStoryMediaUri(story) || story.mediaUrl;
    const [videoFailed, setVideoFailed] = useState(false);

    useEffect(() => {
        setVideoFailed(false);
    }, [story.id, mediaUri]);

    // Link Shorts before media: a share-page URL must not paint as a broken Image.
    if (isPastedLinkStory(story) && linkUrl) {
        return (
            <StoryLinkStory
                url={linkUrl}
                caption={captionWithoutLinkUrl(text, linkUrl)}
                story={story}
                authorAvatar={authorAvatar}
                authorName={authorName || story.userHandle}
                onOpenLink={onOpenLink}
            />
        );
    }

    const videoSource = storyVideoSource(mediaUri);
    const stillUri = pickStoryPosterUri(story) || resolveStoryMediaUrl(story.videoPosterUrl);
    const posterSource =
        (stillUri ? { uri: stillUri } : undefined) || getStoryVideoPosterSource(mediaUri);
    const posterUri = stillUri || getStoryVideoPosterFallback(mediaUri);
    const isVideo = isStoryVideo(story);
    const imageUri =
        stillUri ||
        (!isVideo ? resolveStoryMediaUrl(mediaUri) : undefined) ||
        posterUri;
    const hasMedia = !!videoSource || !!posterSource || !!imageUri;

    if (hasMedia && isVideo && videoSource && !videoFailed) {
        return (
            <StorySafeVideo
                source={videoSource}
                posterSource={posterSource || (posterUri ? { uri: posterUri } : undefined)}
                style={StyleSheet.absoluteFill}
                repeat
                muted={isMuted}
                paused={paused}
                onError={() => setVideoFailed(true)}
            />
        );
    }

    const profileShareHandle = isVideo ? null : profileShareHandleFromText(text);
    if (profileShareHandle) {
        return (
            <StoryProfileShareCard
                handle={profileShareHandle}
                avatarUrl={story.mediaUrl}
                sharerName={story.userHandle || authorName}
                onViewProfile={onViewProfile}
            />
        );
    }

    if (hasMedia && (posterSource || imageUri || !isVideo)) {
        const imageSource = posterSource || (imageUri ? { uri: imageUri } : null);
        if (!imageSource) {
            return (
                <View style={[StyleSheet.absoluteFill, styles.empty]}>
                    <ActivityIndicator color="#fff" />
                </View>
            );
        }
        return (
            <Image
                source={imageSource}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
            />
        );
    }

    if (text) {
        const { gradientColors, color, fontSize } = getTextStoryStyle(story);
        return (
            <LinearGradient colors={gradientColors} style={StyleSheet.absoluteFill}>
                <View style={styles.textOnlyWrap}>
                    <Text style={[styles.textOnlyBody, { color, fontSize }]}>{text}</Text>
                </View>
            </LinearGradient>
        );
    }

    return (
        <View style={[StyleSheet.absoluteFill, styles.empty]}>
            <ActivityIndicator color="#fff" />
        </View>
    );
}

function StoryLinkStory({
    url,
    caption,
    story,
    authorAvatar,
    authorName,
    onOpenLink,
}: {
    url: string;
    caption: string;
    story: Story;
    authorAvatar?: string;
    authorName?: string;
    onOpenLink?: (url: string) => void;
}) {
    const stored = story.linkPreview;
    // Refetch when create only left a sparse Instagram/TikTok chip (no thumb).
    const storedIsRich = Boolean(stored && isRichLinkPreview(stored));
    const { preview: fetched, loading } = useLinkPreview(url, {
        debounceMs: 0,
        enabled: !storedIsRich,
    });
    const preview =
        (storedIsRich ? stored : null) ||
        fetched ||
        stored ||
        (!loading ? fallbackLinkPreview(url) : null);
    const { color, fontSize } = getTextStoryStyle(story);
    const canvas = storyLinkBrandForUrl(url).canvas;

    return (
        <LinearGradient
            colors={[...canvas]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="box-none"
        >
            <View style={styles.linkWrap} pointerEvents="box-none">
                {caption ? (
                    <Text style={[styles.linkCaption, { color, fontSize }]} numberOfLines={3}>
                        {caption}
                    </Text>
                ) : null}
                {preview ? (
                    <StoryLinkCard
                        preview={preview}
                        brandUrl={url}
                        authorAvatar={authorAvatar}
                        authorName={authorName}
                        onOpenLink={onOpenLink}
                    />
                ) : (
                    <StoryLinkCardSkeleton url={url} />
                )}
            </View>
        </LinearGradient>
    );
}

/** Dark shimmer while an older link Short has no stored preview yet. */
function StoryLinkCardSkeleton({ url }: { url: string }) {
    const brand = storyLinkBrandForUrl(url);
    return (
        <View style={[styles.skeletonCard, { borderColor: brand.accent }]} accessibilityLabel="Loading link preview">
            <View style={styles.skeletonThumb} />
            <View style={styles.skeletonLineWide} />
            <View style={styles.skeletonLineNarrow} />
            <View style={styles.skeletonCta}>
                <Text style={styles.skeletonCtaText}>{brand.cta}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    empty: {
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#000',
    },
    textOnlyWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    textOnlyBody: {
        fontWeight: '700',
        textAlign: 'center',
        lineHeight: 28,
    },
    linkWrap: {
        flex: 1,
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    linkCaption: {
        marginBottom: 16,
        fontWeight: '700',
        textAlign: 'center',
    },
    skeletonCard: {
        width: '100%',
        borderRadius: 22,
        overflow: 'hidden',
        borderWidth: 1,
        backgroundColor: '#111827',
        alignItems: 'center',
        paddingBottom: 18,
    },
    skeletonThumb: {
        width: '100%',
        height: 200,
        backgroundColor: '#1F2937',
        marginBottom: 16,
    },
    skeletonLineWide: {
        width: '72%',
        height: 14,
        borderRadius: 7,
        backgroundColor: '#374151',
        marginBottom: 10,
    },
    skeletonLineNarrow: {
        width: '48%',
        height: 12,
        borderRadius: 6,
        backgroundColor: '#2A3441',
        marginBottom: 16,
    },
    skeletonCta: {
        marginTop: 4,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 14,
        paddingVertical: 8,
    },
    skeletonCtaText: {
        color: '#111827',
        fontSize: 14,
        fontWeight: '700',
    },
});
