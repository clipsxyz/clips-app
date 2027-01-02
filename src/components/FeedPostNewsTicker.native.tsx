import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import LinearGradient from 'react-native-linear-gradient';
import Ionicons from 'react-native-vector-icons/Ionicons';
import FontAwesome5 from 'react-native-vector-icons/FontAwesome5';
import type { Post } from '../types';
import {
    buildFeedPostNewsTicker,
    tickerSlideCount,
    TICKER_SEGMENT_GAP,
    type NewsTickerSegment,
    type NewsTickerSegmentKind,
} from '../utils/feedPostNewsTicker';
import { subscribeFeedPostOnScreen } from '../utils/carouselResumeNative';
import { getFeedScrollBusy, subscribeFeedScrollBusy } from '../utils/feedScrollBusyNative';
import { openPlaceSheet, placeTargetFromPost } from '../utils/placeSheetSessionNative';

const TICKER_HEIGHT = 28;
const ICON_SIZE = 9;
const HORIZONTAL_INSET = 10;

type Props = {
    post: Post;
    carouselIndex?: number;
    /** Pause marquee Animated.loop when this post card scrolls off-screen in FeedScreen. */
    pauseWhenOffScreen?: boolean;
};

function segmentKicker(kind: NewsTickerSegmentKind): string {
    switch (kind) {
        case 'location':
            return 'Place';
        case 'venue':
            return 'Venue';
        case 'landmark':
            return 'Landmark';
        case 'tagged':
            return 'Tagged';
        case 'views':
            return 'Views';
        case 'timestamp':
            return 'Posted';
        case 'author':
        default:
            return 'Author';
    }
}

function SegmentIcon({ kind }: { kind: NewsTickerSegmentKind }): React.ReactElement {
    switch (kind) {
        case 'location':
            return <Ionicons name="location-sharp" size={ICON_SIZE} color="#FFFFFF" />;
        case 'venue':
            return <Ionicons name="business-sharp" size={ICON_SIZE} color="#FFFFFF" />;
        case 'landmark':
            return <FontAwesome5 name="landmark" size={ICON_SIZE - 1} color="#FFFFFF" />;
        case 'tagged':
            return <Ionicons name="person-sharp" size={ICON_SIZE} color="#FFFFFF" />;
        case 'views':
            return <Ionicons name="eye-sharp" size={ICON_SIZE} color="#FFFFFF" />;
        case 'timestamp':
            return <Ionicons name="time-outline" size={ICON_SIZE} color="#FFFFFF" />;
        case 'author':
        default:
            return <Ionicons name="person-circle-outline" size={ICON_SIZE} color="#FFFFFF" />;
    }
}

function renderSegments(segments: NewsTickerSegment[], passKey: string): React.ReactNode {
    return segments.map((segment, idx) => (
        <React.Fragment key={`${passKey}-${segment.kind}-${idx}`}>
            {idx > 0 ? <Text style={styles.gap}>{TICKER_SEGMENT_GAP}</Text> : null}
            <View style={styles.segment}>
                <View style={styles.iconWell}>
                    <SegmentIcon kind={segment.kind} />
                </View>
                <View style={styles.textCol}>
                    <Text style={styles.kicker} numberOfLines={1} ellipsizeMode="tail">
                        {segmentKicker(segment.kind)}
                    </Text>
                    <Text style={styles.title} numberOfLines={1} ellipsizeMode="tail">
                        {segment.text}
                    </Text>
                </View>
            </View>
        </React.Fragment>
    ));
}

export default function FeedPostNewsTicker({
    post,
    carouselIndex = 0,
    pauseWhenOffScreen = false,
}: Props) {
    const slideCount = tickerSlideCount(post);
    const data = buildFeedPostNewsTicker(post, carouselIndex, slideCount >= 2 ? slideCount : undefined);

    const anim = useRef(new Animated.Value(0)).current;
    const [textWidth, setTextWidth] = useState(0);
    const [containerWidth, setContainerWidth] = useState(0);
    const [isOnScreen, setIsOnScreen] = useState(!pauseWhenOffScreen);
    const [isScrolling, setIsScrolling] = useState(() =>
        pauseWhenOffScreen ? getFeedScrollBusy() : false,
    );
    const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
    const screenFocused = useIsFocused();

    useEffect(() => {
        const sub = AppState.addEventListener('change', (next) => {
            setAppActive(next === 'active');
        });
        return () => sub.remove();
    }, []);

    useEffect(() => {
        if (!pauseWhenOffScreen) {
            setIsScrolling(false);
            return;
        }
        return subscribeFeedScrollBusy((busy) => {
            setIsScrolling((prev) => (prev === busy ? prev : busy));
        });
    }, [pauseWhenOffScreen]);

    useEffect(() => {
        if (!pauseWhenOffScreen) {
            setIsOnScreen(true);
            return;
        }
        return subscribeFeedPostOnScreen(String(post.id), (onScreen) => {
            setIsOnScreen((prev) => (prev === onScreen ? prev : onScreen));
        });
    }, [pauseWhenOffScreen, post.id]);

    const shouldScroll =
        textWidth > 0 &&
        containerWidth > 0 &&
        textWidth > containerWidth - HORIZONTAL_INSET * 2;
    const canAnimate = shouldScroll && isOnScreen && !isScrolling && screenFocused && appActive;

    useEffect(() => {
        if (!canAnimate) {
            anim.stopAnimation();
            anim.setValue(0);
            return;
        }
        anim.setValue(0);
        const duration = Math.max(10000, textWidth * 36);
        const loop = Animated.loop(
            Animated.timing(anim, {
                toValue: 1,
                duration,
                easing: Easing.linear,
                useNativeDriver: true,
            }),
        );
        loop.start();
        return () => loop.stop();
    }, [anim, textWidth, data.content, canAnimate]);

    const translateX = anim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, -textWidth],
    });

    return (
        <Pressable
            style={styles.scrim}
            onPress={() => {
                const target = placeTargetFromPost(post);
                if (target) openPlaceSheet(target);
            }}
            onLayout={(e) => {
                const w = Math.round(e.nativeEvent.layout.width);
                if (w > 0) setContainerWidth((prev) => (prev === w ? prev : w));
            }}
        >
            <Animated.View
                style={[
                    styles.animatedTrack,
                    shouldScroll
                        ? { transform: [{ translateX }] }
                        : null,
                ]}
            >
                <View
                    style={styles.measureRow}
                    onLayout={(e) => setTextWidth(e.nativeEvent.layout.width)}
                    pointerEvents="none"
                >
                    {renderSegments(data.segments, 'm')}
                    <Text style={styles.gap}>{TICKER_SEGMENT_GAP}</Text>
                </View>
                <View style={styles.scrollingRow}>
                    {renderSegments(data.segments, 'a')}
                    {shouldScroll ? (
                        <>
                            <Text style={styles.gap}>{TICKER_SEGMENT_GAP}</Text>
                            {renderSegments(data.segments, 'b')}
                        </>
                    ) : null}
                </View>
            </Animated.View>
            {shouldScroll ? (
                <>
                    <LinearGradient
                        pointerEvents="none"
                        colors={['rgba(0, 0, 0, 0.85)', 'rgba(0, 0, 0, 0)']}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={styles.edgeFadeLeft}
                    />
                    <LinearGradient
                        pointerEvents="none"
                        colors={['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.85)']}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={styles.edgeFadeRight}
                    />
                </>
            ) : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    scrim: {
        alignSelf: 'stretch',
        width: '100%',
        height: TICKER_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.68)',
        overflow: 'hidden',
        position: 'relative',
        zIndex: 0,
    },
    animatedTrack: {
        position: 'absolute',
        left: HORIZONTAL_INSET,
        top: 0,
        bottom: 0,
        flexDirection: 'row',
        flexWrap: 'nowrap',
        alignItems: 'center',
        width: 9999,
        flexShrink: 0,
    },
    scrollingRow: {
        flexDirection: 'row',
        flexWrap: 'nowrap',
        alignItems: 'center',
        flexShrink: 0,
    },
    segment: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'nowrap',
        flexShrink: 0,
        paddingLeft: 3,
        paddingRight: 7,
    },
    iconWell: {
        width: 15,
        height: 15,
        borderRadius: 7.5,
        marginRight: 5,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.14)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.28)',
        overflow: 'hidden',
    },
    textCol: {
        flexShrink: 0,
        justifyContent: 'center',
        maxWidth: 165,
    },
    kicker: {
        color: 'rgba(255, 255, 255, 0.72)',
        fontSize: 6.5,
        lineHeight: 8,
        fontWeight: '700',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
        includeFontPadding: false,
        textAlignVertical: 'center',
    },
    title: {
        color: '#FFFFFF',
        fontSize: 9.5,
        lineHeight: 12,
        fontWeight: '700',
        flexShrink: 0,
        includeFontPadding: false,
        textAlignVertical: 'center',
    },
    gap: {
        color: 'rgba(255, 255, 255, 0.75)',
        fontSize: 9.5,
        lineHeight: 12,
        fontWeight: '600',
        letterSpacing: 0.3,
        flexShrink: 0,
        includeFontPadding: false,
        textAlignVertical: 'center',
    },
    edgeFadeLeft: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 14,
        zIndex: 2,
    },
    edgeFadeRight: {
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        width: 14,
        zIndex: 2,
    },
    measureRow: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        flexDirection: 'row',
        flexWrap: 'nowrap',
        alignItems: 'center',
        opacity: 0,
    },
});
