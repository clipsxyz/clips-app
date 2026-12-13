import React, { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import CachedImage from './CachedImage.native';
import FeedLiveShareIcon from './FeedLiveShareIcon.native';
import type { Post, PostMediaItem } from '../types';
import { resolveCarouselItemStillUri, isVideoMediaUri } from '../utils/postMedia';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';

type Props = {
    items: PostMediaItem[];
    post: Post;
    activeIndex: number;
    onSelect: (index: number) => void;
    onShare: () => void;
};

const CIRCLE = 32;

function SlideCircle({
    item,
    post,
    index,
    items,
    active,
    onPress,
}: {
    item: PostMediaItem;
    post: Post;
    index: number;
    items: PostMediaItem[];
    active: boolean;
    onPress: () => void;
}) {
    const stillUri = resolveCarouselItemStillUri(item, post, index, items);
    const postPosterUri = React.useMemo(() => {
        const candidate = resolvePublicMediaUrl(post.videoPosterUrl || post.thumbnailUrl || '');
        if (!candidate || candidate === stillUri || isVideoMediaUri(candidate)) return undefined;
        return candidate;
    }, [post.videoPosterUrl, post.thumbnailUrl, stillUri]);
    const [primaryFailed, setPrimaryFailed] = useState(false);
    const [posterFailed, setPosterFailed] = useState(false);

    React.useEffect(() => {
        setPrimaryFailed(false);
        setPosterFailed(false);
    }, [stillUri, postPosterUri]);

    const primaryUri = stillUri && !primaryFailed ? stillUri : undefined;
    const imageUri = primaryUri || (!posterFailed ? postPosterUri : undefined);

    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Slide ${index + 1} of ${items.length}`}
            hitSlop={4}
            style={[styles.circleHit, active && styles.circleHitActive]}
        >
            <View style={[styles.circle, active ? styles.circleActive : styles.circleIdle]}>
                {imageUri ? (
                    <CachedImage
                        source={{ uri: imageUri }}
                        style={styles.thumbImg}
                        resizeMode="cover"
                        onError={() => (primaryUri ? setPrimaryFailed(true) : setPosterFailed(true))}
                    />
                ) : (
                    <View style={styles.thumbPlaceholder}>
                        <Icon
                            name={item.type === 'video' ? 'play' : 'image-outline'}
                            size={14}
                            color="rgba(255,255,255,0.75)"
                        />
                    </View>
                )}
            </View>
        </Pressable>
    );
}

export default function FeedMediaCarouselThumbs({
    items,
    post,
    activeIndex,
    onSelect,
    onShare,
}: Props) {
    if (items.length <= 1) return null;
    const safeActive = Math.min(Math.max(0, activeIndex), items.length - 1);

    return (
        <View style={styles.strip}>
            <View style={styles.pill}>
                {items.map((item, index) => (
                    <SlideCircle
                        key={`slide-${index}`}
                        item={item}
                        post={post}
                        index={index}
                        items={items}
                        active={index === safeActive}
                        onPress={() => onSelect(index)}
                    />
                ))}
                <Pressable
                    onPress={onShare}
                    accessibilityRole="button"
                    accessibilityLabel="Share post"
                    hitSlop={4}
                    style={styles.shareHit}
                >
                    <View style={styles.shareCircle}>
                        <FeedLiveShareIcon size={16} color="#FFFFFF" />
                    </View>
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    /** Bottom of the media, centered between the tagged badge and mute. */
    strip: {
        position: 'absolute',
        left: 48,
        right: 48,
        bottom: 10,
        alignItems: 'center',
        zIndex: 50,
        elevation: 50,
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(28, 28, 34, 0.92)',
        borderRadius: 999,
        padding: 4,
        gap: 8,
    },
    circleHit: {
        width: CIRCLE,
        height: CIRCLE,
        opacity: 0.72,
    },
    circleHitActive: {
        opacity: 1,
        transform: [{ scale: 1.06 }],
    },
    circle: {
        width: CIRCLE,
        height: CIRCLE,
        borderRadius: CIRCLE / 2,
        borderWidth: 2,
        overflow: 'hidden',
        backgroundColor: '#111116',
    },
    circleIdle: {
        borderColor: 'transparent',
    },
    circleActive: {
        borderColor: '#FFFFFF',
    },
    thumbImg: {
        width: '100%',
        height: '100%',
    },
    thumbPlaceholder: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#111116',
    },
    shareHit: {
        width: CIRCLE,
        height: CIRCLE,
    },
    shareCircle: {
        width: CIRCLE,
        height: CIRCLE,
        borderRadius: CIRCLE / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#3B82F6',
    },
});
