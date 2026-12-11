import React, { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import CachedImage from './CachedImage.native';
import type { Post, PostMediaItem } from '../types';
import { resolveCarouselItemStillUri, isVideoMediaUri } from '../utils/postMedia';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';

type Props = {
    items: PostMediaItem[];
    post: Post;
    activeIndex: number;
    onSelect: (index: number) => void;
};

const CIRCLE = 30;
const OVERLAP = -10;

function StackCircle({
    item,
    post,
    index,
    items,
    active,
    overlapped,
    stackZ,
    onPress,
}: {
    item: PostMediaItem;
    post: Post;
    index: number;
    items: PostMediaItem[];
    active: boolean;
    overlapped: boolean;
    stackZ: number;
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
            hitSlop={6}
            style={[styles.circleHit, overlapped && styles.circleOverlap, { zIndex: stackZ }]}
        >
            <View style={[styles.circle, active && styles.circleActive]}>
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
                            size={12}
                            color="rgba(255,255,255,0.75)"
                        />
                    </View>
                )}
            </View>
        </Pressable>
    );
}

export default function FeedMediaCarouselThumbs({ items, post, activeIndex, onSelect }: Props) {
    if (items.length <= 1) return null;
    const safeActive = Math.min(Math.max(0, activeIndex), items.length - 1);

    return (
        <View style={styles.overlay} pointerEvents="box-none">
            <View style={styles.row}>
                {items.map((item, index) => (
                    <StackCircle
                        key={`stack-${index}`}
                        item={item}
                        post={post}
                        index={index}
                        items={items}
                        active={index === safeActive}
                        overlapped={index > 0}
                        stackZ={items.length - index}
                        onPress={() => onSelect(index)}
                    />
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    overlay: {
        position: 'absolute',
        left: 52,
        right: 52,
        bottom: 10,
        alignItems: 'center',
        zIndex: 24,
        elevation: 24,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    circleHit: {
        width: CIRCLE,
        height: CIRCLE,
    },
    circleOverlap: {
        marginLeft: OVERLAP,
    },
    circle: {
        width: CIRCLE,
        height: CIRCLE,
        borderRadius: CIRCLE / 2,
        borderWidth: 2,
        borderColor: '#0B0B0E',
        overflow: 'hidden',
        backgroundColor: '#111116',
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
});
