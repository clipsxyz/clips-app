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
import Avatar from './Avatar.native';
import FeedDoubleTapLikeBurst, {
    FEED_LIKE_LOCATION_BURST_MS,
} from './FeedDoubleTapLikeBurst.native';
import FeedLearnMoreSticker from './FeedLearnMoreSticker.native';
import FeedStickerOverlays from './FeedStickerOverlays.native';
import InAppLinkBrowserSheet from './InAppLinkBrowserSheet.native';
import { getAvatarForHandle } from '../api/users';
import { hasFinitePoint, safeLayoutNumber } from '../utils/safeLayoutNative';
import { getPostBodyText } from '../utils/effectiveTextPostStyleNative';
import { isTextCardStyleId, TEXT_CARD_STYLES } from '../utils/textCardStyles';
import { FEED_TEXT_CARD_FONT_NATIVE, feedTextCardType } from '../utils/textCardFeedType';
import { extractFirstHttpUrl, normalizeHttpUrl } from '../utils/linkPreview';
import { isLikelyLightTextColor } from '../utils/feedTextBubble';
import {
    editorialBodyMaxLines,
    formatEditorialCardMeta,
    isEditorialLongCopy,
    shouldClampEditorialTextCard,
    splitEditorialTextCardCopy,
} from '../utils/editorialTextCard';
import { isCuratedPost } from '../utils/feedPostMeta';
import { openPlaceSheet, placeTargetFromPost } from '../utils/placeSheetSessionNative';

const DOUBLE_TAP_MS = 300;
const BODY_COLOR = '#F1F5F9';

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

/** Editorial quote / newspaper clipping card. Canvas color stays the author's pick. */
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
    const curated = isCuratedPost(post);
    const copy = useMemo(
        () =>
            curated
                ? splitEditorialTextCardCopy(text, post.sourceTitle)
                : { headline: null, body: text },
        [curated, post.sourceTitle, text],
    );
    const [cardWidth, setCardWidth] = useState(0);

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
            }, FEED_LIKE_LOCATION_BURST_MS + 80);
        }

        lastTapRef.current = now;
    };

    if (!text) return null;

    const card = isTextCardStyleId(post.cardStyle) ? TEXT_CARD_STYLES[post.cardStyle] : null;
    const textColor = card?.textColor || BODY_COLOR;
    const lightInk = isLikelyLightTextColor(textColor);
    const longCopy = isEditorialLongCopy(copy.body, copy.headline);
    const type = feedTextCardType(copy.headline ? `${copy.headline}\n${copy.body}` : copy.body);
    const meta = formatEditorialCardMeta(post.locationLabel, post.createdAt, post.locationLocal);
    const clampBody = shouldClampEditorialTextCard({
        isCurated: curated,
        sourceType: post.sourceType,
        headline: copy.headline,
    });
    const bodyMaxLines = editorialBodyMaxLines(Boolean(copy.headline));
    const minCardHeight = cardWidth > 0 ? Math.round((cardWidth * 11) / 10) : undefined;
    const isReclip = Boolean(post.isReclipped && post.originalUserHandle);
    const authorHandle = String((isReclip ? post.originalUserHandle : post.userHandle) || 'User');
    const authorAvatar =
        (isReclip ? post.originalUserAvatarUrl : post.avatarUrl) || getAvatarForHandle(authorHandle);
    const authorName = authorHandle.replace(/^@/, '').split('@')[0] || 'User';
    const quoteColor = lightInk ? 'rgba(255,255,255,0.14)' : 'rgba(26,18,6,0.14)';
    const accentColor = lightInk ? 'rgba(255,255,255,0.35)' : 'rgba(26,18,6,0.35)';
    const metaColor = lightInk ? 'rgba(255,255,255,0.65)' : 'rgba(26,18,6,0.65)';
    const ruleColor = lightInk ? 'rgba(255,255,255,0.16)' : 'rgba(26,18,6,0.16)';

    const learnMore = linkUrl ? (
        <FeedLearnMoreSticker onPress={() => setBrowserOpen(true)} align="center" size="compact" />
    ) : null;

    const body = (
        <View
            style={[styles.bodyMeasure, clampBody ? styles.bodyMeasureClamped : styles.bodyMeasureFull]}
            onLayout={(ev) => {
                const { width: w, height: h } = ev.nativeEvent.layout;
                if (w > 0 && h > 0) setBodySize({ width: w, height: h });
            }}
        >
            <View style={styles.accentBar} pointerEvents="none">
                <View style={[styles.accentFill, { backgroundColor: accentColor }]} />
            </View>
            <Text pointerEvents="none" style={[styles.quoteMark, { color: quoteColor }]}>
                “
            </Text>
            <View style={[styles.bodyStack, clampBody ? styles.bodyStackClamped : styles.bodyStackFull]}>
                {copy.headline ? (
                    <>
                        <Text
                            style={[
                                styles.headline,
                                {
                                    color: textColor,
                                    fontFamily: Platform.select(FEED_TEXT_CARD_FONT_NATIVE),
                                },
                            ]}
                            numberOfLines={4}
                            ellipsizeMode="tail"
                        >
                            {copy.headline}
                        </Text>
                        <View style={[styles.rule, { backgroundColor: ruleColor }]} />
                        <Text
                            style={[
                                styles.body,
                                styles.bodyLong,
                                {
                                    fontSize: Math.min(type.fontSize, 17),
                                    lineHeight: Math.round(Math.min(type.fontSize, 17) * 1.42),
                                    color: textColor,
                                    fontFamily: Platform.select(FEED_TEXT_CARD_FONT_NATIVE),
                                },
                            ]}
                            numberOfLines={clampBody ? bodyMaxLines : undefined}
                            ellipsizeMode={clampBody ? 'tail' : undefined}
                        >
                            {copy.body}
                        </Text>
                    </>
                ) : (
                    <Text
                        style={[
                            styles.body,
                            styles.bodyLong,
                            {
                                fontSize: type.fontSize,
                                lineHeight: Math.round(type.fontSize * (longCopy ? 1.38 : 1.22)),
                                color: textColor,
                                fontFamily: Platform.select(FEED_TEXT_CARD_FONT_NATIVE),
                            },
                        ]}
                        {...(clampBody
                            ? {
                                  adjustsFontSizeToFit: true,
                                  minimumFontScale: 0.55,
                                  numberOfLines: bodyMaxLines,
                                  ellipsizeMode: 'tail' as const,
                              }
                            : null)}
                    >
                        {copy.body}
                    </Text>
                )}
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
            <View style={styles.footer}>
                <View style={styles.footerLeft}>
                    <View style={styles.footerAvatar}>
                        <Avatar src={authorAvatar} name={authorName} size={33} hideBorder />
                    </View>
                    {meta ? (
                        <Pressable
                            onPress={() => {
                                const target = placeTargetFromPost(post);
                                if (target) openPlaceSheet(target);
                            }}
                        >
                            <Text
                                style={[styles.footerMeta, { color: metaColor }]}
                                numberOfLines={1}
                                ellipsizeMode="tail"
                            >
                                {meta}
                            </Text>
                        </Pressable>
                    ) : null}
                </View>
                {learnMore ? <View style={styles.footerCta}>{learnMore}</View> : null}
            </View>
        </View>
    );

    return (
        <>
            <Pressable
                onPress={handlePress}
                accessibilityLabel="Double tap to like"
                style={styles.wrap}
                onLayout={(ev) => {
                    const w = ev.nativeEvent.layout.width;
                    if (w > 0 && w !== cardWidth) setCardWidth(w);
                }}
            >
                {card && card.colors.length >= 2 ? (
                    <LinearGradient
                        colors={card.colors}
                        style={[
                            styles.card,
                            clampBody ? styles.cardClamped : styles.cardFull,
                            !clampBody && minCardHeight ? { minHeight: minCardHeight } : null,
                        ]}
                    >
                        {body}
                    </LinearGradient>
                ) : (
                    <View
                        style={[
                            styles.card,
                            clampBody ? styles.cardClamped : styles.cardFull,
                            !clampBody && minCardHeight ? { minHeight: minCardHeight } : null,
                            { backgroundColor: card?.colors[0] || '#121721' },
                        ]}
                    >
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
    card: {
        width: '100%',
        paddingHorizontal: 24,
        paddingTop: 18,
        paddingBottom: 12,
        overflow: 'hidden',
    },
    cardClamped: {
        aspectRatio: 10 / 11,
    },
    cardFull: {
        overflow: 'visible',
    },
    bodyMeasure: {
        position: 'relative',
        width: '100%',
        flexDirection: 'column',
        justifyContent: 'space-between',
    },
    bodyMeasureClamped: {
        flex: 1,
        height: '100%',
    },
    bodyMeasureFull: {
        flexGrow: 1,
    },
    accentBar: {
        position: 'absolute',
        left: 0,
        top: 8,
        bottom: 36,
        width: 3,
        zIndex: 1,
    },
    accentFill: {
        flex: 1,
        borderRadius: 2,
    },
    quoteMark: {
        position: 'absolute',
        top: -6,
        left: 10,
        fontSize: 78,
        lineHeight: 78,
        fontWeight: '700',
        zIndex: 0,
    },
    bodyStack: {
        width: '100%',
        alignItems: 'stretch',
        justifyContent: 'flex-start',
        paddingLeft: 10,
        paddingRight: 2,
        paddingTop: 28,
    },
    bodyStackClamped: {
        flexGrow: 1,
        flexShrink: 1,
        minHeight: 0,
        overflow: 'hidden',
    },
    bodyStackFull: {
        flexGrow: 1,
        flexShrink: 0,
    },
    headline: {
        fontSize: 20,
        lineHeight: 26,
        fontWeight: '800',
        textAlign: 'left',
        letterSpacing: -0.3,
        width: '100%',
    },
    rule: {
        width: '100%',
        height: 1,
        marginTop: 10,
        marginBottom: 10,
    },
    body: {
        color: BODY_COLOR,
        fontWeight: '600',
        letterSpacing: -0.3,
        width: '100%',
    },
    bodyLong: {
        textAlign: 'left',
        fontWeight: '500',
    },
    footer: {
        marginTop: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        zIndex: 6,
        flexShrink: 0,
    },
    footerLeft: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    footerAvatar: {
        width: 36,
        height: 36,
        borderRadius: 18,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.65)',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.18)',
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 4,
        flexShrink: 0,
        zIndex: 7,
    },
    footerMeta: {
        flex: 1,
        minWidth: 0,
        fontSize: 11,
        letterSpacing: 1.1,
        fontWeight: '600',
        textTransform: 'uppercase',
    },
    footerCta: {
        flexShrink: 0,
    },
});
