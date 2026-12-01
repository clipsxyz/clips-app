import React, { useMemo, useRef, useState } from 'react';
import {
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
    type GestureResponderEvent,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type { Post } from '../types';
import FeedDoubleTapLikeBurst from './FeedDoubleTapLikeBurst.native';
import FeedLearnMoreSticker from './FeedLearnMoreSticker.native';
import FeedStickerOverlays from './FeedStickerOverlays.native';
import InAppLinkBrowserSheet from './InAppLinkBrowserSheet.native';
import { hasFinitePoint, safeLayoutNumber } from '../utils/safeLayoutNative';
import { getPostBodyText } from '../utils/effectiveTextPostStyleNative';
import { isTextCardStyleId, TEXT_CARD_STYLES } from '../utils/textCardStyles';
import { FEED_TEXT_CARD_FONT_NATIVE, feedTextCardType } from '../utils/textCardFeedType';
import { extractFirstHttpUrl, normalizeHttpUrl } from '../utils/linkPreview';

const DOUBLE_TAP_MS = 300;
const BODY_COLOR = '#F1F5F9';
/** Reserved strip so long copy cannot clip the Learn more CTA. */
const LEARN_MORE_RESERVE = 58;

type Props = {
    post: Post;
    onDoubleLike: () => void;
};

function resolveTextCardLinkUrl(post: Post): string | null {
    const fromFields =
        normalizeHttpUrl(post.linkUrl) ||
        normalizeHttpUrl(post.sourceUrl) ||
        normalizeHttpUrl(post.linkPreview?.url);
    if (fromFields) return fromFields;
    const body = getPostBodyText(post);
    return normalizeHttpUrl(extractFirstHttpUrl(body) || null);
}

/** Bluesky/Twitter-style text body — no template canvas or bubble chrome. */
export default function FeedTextOnlyCard({ post, onDoubleLike }: Props) {
    const [tapPosition, setTapPosition] = useState<{ x: number; y: number } | null>(null);
    const [burstKey, setBurstKey] = useState(0);
    const [bodySize, setBodySize] = useState({ width: 0, height: 0 });
    const [browserOpen, setBrowserOpen] = useState(false);
    const lastTapRef = useRef(0);
    const clearBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const text = getPostBodyText(post);
    const stickers = post.stickers;
    const linkUrl = useMemo(() => resolveTextCardLinkUrl(post), [post]);

    const resolveLocalTap = (e: GestureResponderEvent): { x: number; y: number } => {
        const { locationX, locationY } = e.nativeEvent;
        if (
            typeof locationX === 'number' &&
            typeof locationY === 'number' &&
            hasFinitePoint(locationX, locationY)
        ) {
            return { x: safeLayoutNumber(locationX), y: safeLayoutNumber(locationY) };
        }
        if (bodySize.width > 0 && bodySize.height > 0) {
            return { x: bodySize.width / 2, y: bodySize.height / 2 };
        }
        return { x: 0, y: 0 };
    };

    const handlePress = (e: GestureResponderEvent) => {
        const now = Date.now();
        const timeSinceLastTap = now - lastTapRef.current;

        if (timeSinceLastTap < DOUBLE_TAP_MS) {
            const local = resolveLocalTap(e);
            if (hasFinitePoint(local.x, local.y)) {
                setTapPosition(local);
                setBurstKey((k) => k + 1);
            }
            onDoubleLike();

            if (clearBurstTimerRef.current) {
                clearTimeout(clearBurstTimerRef.current);
            }
            clearBurstTimerRef.current = setTimeout(() => {
                setTapPosition(null);
                clearBurstTimerRef.current = null;
            }, 500);
        }

        lastTapRef.current = now;
    };

    if (!text) return null;

    const card = isTextCardStyleId(post.cardStyle) ? TEXT_CARD_STYLES[post.cardStyle] : null;
    const type = feedTextCardType(text);
    const textColor = card?.textColor || BODY_COLOR;

    const learnMore = linkUrl ? (
        <FeedLearnMoreSticker onPress={() => setBrowserOpen(true)} align="center" />
    ) : null;

    const body = (
        <View
            style={[styles.bodyMeasure, linkUrl ? styles.bodyMeasureWithCta : null]}
            onLayout={(ev) => {
                const { width: w, height: h } = ev.nativeEvent.layout;
                if (w > 0 && h > 0) setBodySize({ width: w, height: h });
            }}
        >
            <View style={styles.bodyStack}>
                <Text
                    style={[
                        styles.body,
                        {
                            fontSize: type.fontSize,
                            color: textColor,
                            fontFamily: Platform.select(FEED_TEXT_CARD_FONT_NATIVE),
                        },
                    ]}
                    adjustsFontSizeToFit
                    minimumFontScale={0.55}
                    numberOfLines={type.maxLines}
                >
                    {text}
                </Text>
            </View>
            {stickers && stickers.length > 0 && bodySize.width > 0 ? (
                <FeedStickerOverlays
                    stickers={stickers}
                    containerWidth={bodySize.width}
                    containerHeight={bodySize.height}
                />
            ) : null}
            {tapPosition ? (
                <FeedDoubleTapLikeBurst
                    key={burstKey}
                    x={tapPosition.x}
                    y={tapPosition.y}
                />
            ) : null}
            {learnMore ? <View style={styles.learnMoreDock}>{learnMore}</View> : null}
        </View>
    );

    return (
        <>
            <Pressable
                onPress={handlePress}
                accessibilityLabel="Double tap to like"
                style={styles.wrap}
            >
                {card && card.colors.length >= 2 ? (
                    <LinearGradient colors={card.colors} style={styles.card}>
                        {body}
                    </LinearGradient>
                ) : (
                    <View style={[styles.card, { backgroundColor: card?.colors[0] || '#121721' }]}>
                        {body}
                    </View>
                )}
            </Pressable>
            <InAppLinkBrowserSheet
                visible={browserOpen}
                url={linkUrl}
                onClose={() => setBrowserOpen(false)}
            />
        </>
    );
}

const styles = StyleSheet.create({
    wrap: {
        width: '100%',
        backgroundColor: 'transparent',
    },
    bodyMeasure: {
        position: 'relative',
        width: '100%',
        flex: 1,
        justifyContent: 'center',
    },
    bodyMeasureWithCta: {
        paddingBottom: LEARN_MORE_RESERVE,
    },
    bodyStack: {
        width: '100%',
        flexShrink: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    card: {
        width: '100%',
        aspectRatio: 4 / 5,
        paddingHorizontal: 28,
        paddingVertical: 28,
        overflow: 'hidden',
        justifyContent: 'center',
    },
    body: {
        color: BODY_COLOR,
        fontWeight: '600',
        textAlign: 'center',
        letterSpacing: -0.3,
        width: '100%',
    },
    learnMoreDock: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        zIndex: 6,
    },
});

