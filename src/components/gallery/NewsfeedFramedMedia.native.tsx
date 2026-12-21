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
    COVER_FOCUS_X_CENTER,
    SQUARE_COVER_FOCUS_Y,
    coverCropLayout,
    coverFocusFromDrag,
} from '../../utils/newsfeedSquareFraming';

type Props = {
    uri: string;
    mediaType: 'image' | 'video';
    ratio: 'portrait' | 'square';
    focusX?: number;
    focusY?: number;
    pannable?: boolean;
    onFocusChange?: (focus: { focusX: number; focusY: number }) => void;
    onFocusYChange?: (focusY: number) => void;
    muted?: boolean;
};

export default function NewsfeedFramedMedia({
    uri,
    mediaType,
    focusX = COVER_FOCUS_X_CENTER,
    focusY = SQUARE_COVER_FOCUS_Y,
    pannable = false,
    onFocusChange,
    onFocusYChange,
    muted = true,
}: Props) {
    const [frame, setFrame] = useState({ width: 0, height: 0 });
    const [mediaSize, setMediaSize] = useState<{ width: number; height: number } | null>(null);
    const focusXRef = useRef(focusX);
    const focusYRef = useRef(focusY);
    const overflowXRef = useRef(0);
    const overflowYRef = useRef(0);
    const dragStartXRef = useRef(focusX);
    const dragStartYRef = useRef(focusY);
    focusXRef.current = focusX;
    focusYRef.current = focusY;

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

    const crop = useMemo(() => {
        if (!mediaSize || frame.width <= 0 || frame.height <= 0) return null;
        return coverCropLayout({
            frameWidth: frame.width,
            frameHeight: frame.height,
            mediaWidth: mediaSize.width,
            mediaHeight: mediaSize.height,
            focusX,
            focusY,
        });
    }, [focusX, focusY, frame.height, frame.width, mediaSize]);

    overflowXRef.current = crop?.overflowX ?? 0;
    overflowYRef.current = crop?.overflowY ?? 0;

    const panResponder = useMemo(
        () =>
            PanResponder.create({
                onStartShouldSetPanResponder: () =>
                    pannable && (overflowXRef.current > 1 || overflowYRef.current > 1),
                onMoveShouldSetPanResponder: (_evt, gesture) =>
                    pannable &&
                    (overflowXRef.current > 1 || overflowYRef.current > 1) &&
                    (Math.abs(gesture.dx) > 2 || Math.abs(gesture.dy) > 2),
                onPanResponderGrant: () => {
                    dragStartXRef.current = focusXRef.current;
                    dragStartYRef.current = focusYRef.current;
                },
                onPanResponderMove: (_evt, gesture) => {
                    const nextX = coverFocusFromDrag({
                        startFocus: dragStartXRef.current,
                        delta: gesture.dx,
                        overflow: overflowXRef.current,
                        axis: 'x',
                    });
                    const nextY = coverFocusFromDrag({
                        startFocus: dragStartYRef.current,
                        delta: gesture.dy,
                        overflow: overflowYRef.current,
                        axis: 'y',
                    });
                    onFocusChange?.({ focusX: nextX, focusY: nextY });
                    onFocusYChange?.(nextY);
                },
            }),
        [onFocusChange, onFocusYChange, pannable],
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
