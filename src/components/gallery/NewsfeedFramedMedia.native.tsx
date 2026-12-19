import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Image,
    PanResponder,
    StyleSheet,
    View,
    type LayoutChangeEvent,
} from 'react-native';
import Video from 'react-native-video';
import {
    SQUARE_COVER_FOCUS_Y,
    coverCropLayout,
    shouldTopBiasSquareCover,
    squareCoverFocusFromDrag,
} from '../../utils/newsfeedSquareFraming';

type Props = {
    uri: string;
    mediaType: 'image' | 'video';
    ratio: 'portrait' | 'square';
    focusY?: number;
    pannable?: boolean;
    onFocusYChange?: (focusY: number) => void;
    muted?: boolean;
};

export default function NewsfeedFramedMedia({
    uri,
    mediaType,
    ratio,
    focusY = SQUARE_COVER_FOCUS_Y,
    pannable = false,
    onFocusYChange,
    muted = true,
}: Props) {
    const [frame, setFrame] = useState({ width: 0, height: 0 });
    const [mediaSize, setMediaSize] = useState<{ width: number; height: number } | null>(null);
    const focusRef = useRef(focusY);
    const overflowRef = useRef(0);
    const dragStartFocusRef = useRef(focusY);
    focusRef.current = focusY;

    useEffect(() => {
        setMediaSize(null);
        if (!uri || mediaType === 'video') return;
        let cancelled = false;
        Image.getSize(
            uri,
            (width, height) => {
                if (!cancelled && width > 0 && height > 0) setMediaSize({ width, height });
            },
            () => undefined,
        );
        return () => {
            cancelled = true;
        };
    }, [mediaType, uri]);

    const onLayout = useCallback((event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) setFrame({ width, height });
    }, []);

    const topBias =
        ratio === 'square' &&
        shouldTopBiasSquareCover({
            frameWidth: frame.width,
            frameHeight: frame.height,
            mediaWidth: mediaSize?.width,
            mediaHeight: mediaSize?.height,
        });

    const crop = useMemo(() => {
        if (!topBias || !mediaSize) return null;
        return coverCropLayout({
            frameWidth: frame.width,
            frameHeight: frame.height,
            mediaWidth: mediaSize.width,
            mediaHeight: mediaSize.height,
            focusY,
        });
    }, [focusY, frame.height, frame.width, mediaSize, topBias]);

    overflowRef.current = crop?.overflowY ?? 0;

    const panResponder = useMemo(
        () =>
            PanResponder.create({
                onStartShouldSetPanResponder: () => pannable && overflowRef.current > 1,
                onMoveShouldSetPanResponder: (_evt, gesture) =>
                    pannable && overflowRef.current > 1 && Math.abs(gesture.dy) > 2,
                onPanResponderGrant: () => {
                    dragStartFocusRef.current = focusRef.current;
                },
                onPanResponderMove: (_evt, gesture) => {
                    if (!onFocusYChange) return;
                    onFocusYChange(
                        squareCoverFocusFromDrag({
                            startFocusY: dragStartFocusRef.current,
                            dy: gesture.dy,
                            overflowY: overflowRef.current,
                        }),
                    );
                },
            }),
        [onFocusYChange, pannable],
    );

    const mediaStyle = crop
        ? {
              position: 'absolute' as const,
              width: crop.width,
              height: crop.height,
              left: crop.left,
              top: crop.top,
          }
        : StyleSheet.absoluteFill;

    return (
        <View
            style={styles.frame}
            onLayout={onLayout}
            {...(pannable ? panResponder.panHandlers : {})}
        >
            {mediaType === 'video' ? (
                <Video
                    source={{ uri }}
                    style={mediaStyle}
                    resizeMode="cover"
                    paused={false}
                    repeat
                    muted={muted}
                    onLoad={(meta) => {
                        const width = Number(meta?.naturalSize?.width);
                        const height = Number(meta?.naturalSize?.height);
                        if (width > 0 && height > 0) setMediaSize({ width, height });
                    }}
                />
            ) : (
                <Image
                    source={{ uri }}
                    style={mediaStyle}
                    resizeMode="cover"
                    onLoad={(event) => {
                        const width = Number(event.nativeEvent.source?.width);
                        const height = Number(event.nativeEvent.source?.height);
                        if (width > 0 && height > 0) setMediaSize({ width, height });
                    }}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    frame: {
        ...StyleSheet.absoluteFill,
        overflow: 'hidden',
    },
});
