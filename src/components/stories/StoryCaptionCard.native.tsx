import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { ox } from '../../constants/nativeOpticalScale';
import {
    storyCaptionCardHeadlinePaint,
    storyCaptionLookFromOverlay,
    type StoryCaptionLook,
} from '../../utils/storyCaptionStyleNative';

/** Live Sky Sports in-app stories on a 360dp / 480dpi phone. */
const SKY_CARD_WIDTH = 225;
const STRIP_HEIGHT = 3;
const STRIP_HOLD_MS = 240;
const OPEN_MS = 360;
const SETTLE_MS = 200;
const GROW_MS = 280;
const GENERIC_KICKER_CATEGORIES = new Set(['text', 'location', 'link', 'emoji']);
const FOOTER_LINE_HEIGHT = 12;
const CARD_PADDING_BOTTOM = 9;
const HEADLINE_NAVY = '#1F238E';
const KICKER_RED = '#F0130B';

type CaptionLine = {
    text: string;
    height: number;
};

/** Compact white caption card for the Shorts viewer. Key this to the active story id. */
export default function StoryCaptionCard({
    storyId,
    text,
    kicker,
    footer,
    look,
}: {
    storyId: string;
    text: string;
    kicker?: string;
    footer?: string;
    look?: Partial<StoryCaptionLook> | null;
}) {
    const open = useRef(new Animated.Value(0)).current;
    const settle = useRef(new Animated.Value(0)).current;
    const grow = useRef(new Animated.Value(0)).current;
    const unfoldRef = useRef<Animated.CompositeAnimation | null>(null);
    const startedFor = useRef('');
    const [fullHeight, setFullHeight] = useState(0);
    const [firstStageHeight, setFirstStageHeight] = useState(0);
    const [lines, setLines] = useState<CaptionLine[]>([]);
    const [unfolded, setUnfolded] = useState(false);
    const [holdingStrip, setHoldingStrip] = useState(true);
    const caption = text.trim();
    const kickerLabel = String(kicker || '').trim();
    const footerLabel = String(footer || '').trim() || 'Gazetteer';
    const resolvedLook = look ? storyCaptionLookFromOverlay(look) : null;
    const lookKey = resolvedLook
        ? `${resolvedLook.textColor}|${resolvedLook.fontStyle}|${resolvedLook.textBackground}|${resolvedLook.textAlign}`
        : 'default';
    const headlinePaint = resolvedLook
        ? storyCaptionCardHeadlinePaint(resolvedLook)
        : { text: {}, pill: null };
    const copyAlign =
        resolvedLook?.textAlign === 'left'
            ? 'flex-start'
            : resolvedLook?.textAlign === 'right'
              ? 'flex-end'
              : 'center';
    const headlineTextStyle = [styles.text, headlinePaint.text];
    const firstLine = lines[0]?.text?.trim() || caption;
    const restLines = lines.slice(1).map((line) => line.text.trim()).filter(Boolean);
    const hasRest = restLines.length > 0;
    const stripHeight = ox(STRIP_HEIGHT);
    const openTarget = Math.max(firstStageHeight || fullHeight, stripHeight);
    const settledHeight = Math.max(fullHeight, openTarget);
    const extraHeight = Math.max(0, settledHeight - openTarget);
    const measured = fullHeight > 0 && firstStageHeight > 0;
    const clipHeight = Animated.add(
        open.interpolate({
            inputRange: [0, 1],
            outputRange: [stripHeight, openTarget],
        }),
        grow.interpolate({
            inputRange: [0, 1],
            outputRange: [0, extraHeight],
        }),
    );
    // Strip sits on the vertical center of the first-line card, then the shell opens around it.
    const centerShift = open.interpolate({
        inputRange: [0, 1],
        outputRange: [Math.max(0, (openTarget - stripHeight) / 2), 0],
    });
    const stripScaleX = open.interpolate({
        inputRange: [0, 1],
        outputRange: [0.96, 1],
    });
    // Keep the brand mark in the strip / over the fading headline, then drop it under the copy.
    const footerAnchorShift = Math.max(
        0,
        Math.round(openTarget / 2 - ox(CARD_PADDING_BOTTOM) - ox(FOOTER_LINE_HEIGHT) / 2),
    );
    const footerTranslateY = settle.interpolate({
        inputRange: [0, 1],
        outputRange: [-footerAnchorShift, 0],
    });
    const headlineOpacity = Animated.multiply(
        open.interpolate({
            inputRange: [0, 0.42, 1],
            outputRange: [0, 0, 0.48],
            extrapolate: 'clamp',
        }),
        settle.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 2.08],
            extrapolate: 'clamp',
        }),
    );
    const restOpacity = grow.interpolate({
        inputRange: [0, 0.4, 1],
        outputRange: [0, 0.38, 1],
        extrapolate: 'clamp',
    });
    const restHeight = grow.interpolate({
        inputRange: [0, 1],
        outputRange: [0, extraHeight],
    });
    const kickerOpacity = settle.interpolate({
        inputRange: [0, 0.35, 1],
        outputRange: [0, 0.2, 1],
        extrapolate: 'clamp',
    });

    useEffect(() => {
        startedFor.current = '';
        setUnfolded(false);
        setHoldingStrip(true);
        open.setValue(0);
        settle.setValue(0);
        grow.setValue(0);
        unfoldRef.current?.stop();
        open.stopAnimation();
        settle.stopAnimation();
        grow.stopAnimation();
    }, [grow, lookKey, open, settle, storyId]);

    useEffect(() => {
        if (!caption || fullHeight <= 0 || firstStageHeight <= 0 || lines.length === 0) {
            return undefined;
        }
        if (startedFor.current === storyId) return undefined;
        startedFor.current = storyId;
        setUnfolded(false);
        setHoldingStrip(true);
        open.setValue(0);
        settle.setValue(0);
        grow.setValue(0);
        const holdTimer = setTimeout(() => {
            setHoldingStrip(false);
            const steps: Animated.CompositeAnimation[] = [
                Animated.timing(open, {
                    toValue: 1,
                    duration: OPEN_MS,
                    easing: Easing.out(Easing.cubic),
                    useNativeDriver: false,
                }),
                Animated.timing(settle, {
                    toValue: 1,
                    duration: SETTLE_MS,
                    easing: Easing.out(Easing.cubic),
                    useNativeDriver: false,
                }),
            ];
            if (hasRest) {
                steps.push(
                    Animated.timing(grow, {
                        toValue: 1,
                        duration: GROW_MS,
                        easing: Easing.out(Easing.cubic),
                        useNativeDriver: false,
                    }),
                );
            } else {
                grow.setValue(1);
            }
            unfoldRef.current = Animated.sequence(steps);
            unfoldRef.current.start(({ finished }) => {
                if (finished) setUnfolded(true);
            });
        }, STRIP_HOLD_MS);
        return () => {
            clearTimeout(holdTimer);
            unfoldRef.current?.stop();
            open.stopAnimation();
            settle.stopAnimation();
            grow.stopAnimation();
        };
    }, [caption, firstStageHeight, fullHeight, grow, hasRest, lines.length, lookKey, open, settle, storyId]);

    if (!caption) return null;

    const restCopy = restLines.join('\n');

    return (
        <View
            key={storyId}
            pointerEvents="none"
            style={[
                styles.wrap,
                kickerLabel ? styles.wrapWithKicker : null,
                measured ? { height: (kickerLabel ? ox(10) : 0) + settledHeight } : null,
            ]}
        >
                <View
                    key={`${storyId}:${caption}:${lookKey}:full`}
                    pointerEvents="none"
                    collapsable={false}
                    onLayout={(event) => {
                        const nextHeight = Math.round(event.nativeEvent.layout.height);
                        if (nextHeight > 0 && nextHeight !== fullHeight) {
                            setFullHeight(nextHeight);
                        }
                    }}
                    style={styles.measure}
                >
                    <View style={styles.card}>
                        <View
                            style={[
                                styles.copy,
                                { alignItems: copyAlign },
                                kickerLabel ? styles.copyWithKicker : null,
                            ]}
                        >
                            <View style={headlinePaint.pill}>
                                <Text
                                    style={headlineTextStyle}
                                    numberOfLines={3}
                                    onTextLayout={(event) => {
                                        const nextLines = event.nativeEvent.lines.map((line) => ({
                                            text: line.text,
                                            height: line.height,
                                        }));
                                        setLines((current) => {
                                            if (
                                                current.length === nextLines.length &&
                                                current.every((line, index) => line.text === nextLines[index]?.text)
                                            ) {
                                                return current;
                                            }
                                            return nextLines;
                                        });
                                    }}
                                >
                                    {caption}
                                </Text>
                            </View>
                        </View>
                        <View style={styles.markWrap}>
                            <Text style={styles.mark} numberOfLines={1}>
                                {footerLabel}
                            </Text>
                        </View>
                    </View>
                </View>
            {lines.length > 0 ? (
                    <View
                        key={`${storyId}:${caption}:${lookKey}:first`}
                        pointerEvents="none"
                        collapsable={false}
                        onLayout={(event) => {
                            const nextHeight = Math.round(event.nativeEvent.layout.height);
                            if (nextHeight > 0 && nextHeight !== firstStageHeight) {
                                setFirstStageHeight(nextHeight);
                            }
                        }}
                        style={styles.measure}
                    >
                        <View style={styles.card}>
                            <View
                                style={[
                                    styles.copy,
                                    { alignItems: copyAlign },
                                    kickerLabel ? styles.copyWithKicker : null,
                                ]}
                            >
                                <View style={headlinePaint.pill}>
                                    <Text style={headlineTextStyle} numberOfLines={1}>
                                        {firstLine}
                                    </Text>
                                </View>
                            </View>
                            <View style={styles.markWrap}>
                                <Text style={styles.mark} numberOfLines={1}>
                                    {footerLabel}
                                </Text>
                            </View>
                        </View>
                    </View>
            ) : null}
            {holdingStrip || !measured ? (
                <View
                    pointerEvents="none"
                    style={[
                        styles.motion,
                        styles.stripHold,
                        measured ? { marginTop: Math.max(0, (openTarget - stripHeight) / 2) } : null,
                    ]}
                >
                    <Text style={styles.mark} numberOfLines={1}>
                        {footerLabel}
                    </Text>
                </View>
            ) : (
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.motion,
                        unfolded
                            ? null
                            : {
                                  height: clipHeight,
                                  marginTop: centerShift,
                                  transform: [{ scaleX: stripScaleX }],
                              },
                    ]}
                >
                    <View pointerEvents="none" style={styles.card}>
                        <View
                            pointerEvents="none"
                            style={[
                                styles.copy,
                                { alignItems: copyAlign },
                                kickerLabel ? styles.copyWithKicker : null,
                            ]}
                        >
                            <Animated.View
                                pointerEvents="none"
                                style={unfolded ? null : { opacity: headlineOpacity }}
                            >
                                <View style={headlinePaint.pill}>
                                    <Text style={headlineTextStyle} numberOfLines={1}>
                                        {firstLine}
                                    </Text>
                                </View>
                            </Animated.View>
                            {hasRest ? (
                                <Animated.View
                                    pointerEvents="none"
                                    style={[
                                        styles.restWrap,
                                        { alignItems: copyAlign },
                                        unfolded ? null : { height: restHeight, opacity: restOpacity },
                                    ]}
                                >
                                    <View style={headlinePaint.pill}>
                                        <Text style={headlineTextStyle}>{restCopy}</Text>
                                    </View>
                                </Animated.View>
                            ) : null}
                        </View>
                        <Animated.View
                            pointerEvents="none"
                            style={[
                                styles.markWrap,
                                unfolded ? null : { transform: [{ translateY: footerTranslateY }] },
                            ]}
                        >
                            <Text style={styles.mark} numberOfLines={1}>
                                {footerLabel}
                            </Text>
                        </Animated.View>
                    </View>
                </Animated.View>
            )}
            {kickerLabel ? (
                <Animated.View
                    pointerEvents="none"
                    style={[styles.kickerPill, { opacity: unfolded ? 1 : kickerOpacity }]}
                >
                    <Text style={styles.kickerText} numberOfLines={1}>
                        {kickerLabel.toUpperCase()}
                    </Text>
                </Animated.View>
            ) : null}
        </View>
    );
}

export function resolveStoryCaptionKicker(input: {
    captionKicker?: string | null;
    location?: string | null;
    venue?: string | null;
    locationSticker?: string | null;
    category?: string | null;
}): string {
    const explicit = String(input.captionKicker || '').trim();
    if (explicit) return explicit;
    const place = String(input.venue || input.location || input.locationSticker || '').trim();
    if (place) return place;
    const category = String(input.category || '').trim();
    if (category && !GENERIC_KICKER_CATEGORIES.has(category.toLowerCase())) {
        return category;
    }
    return '';
}

export function storyCaptionFooterHandle(_handle?: string | null): string {
    return 'Gazetteer';
}

const styles = StyleSheet.create({
    wrap: {
        width: ox(SKY_CARD_WIDTH),
        maxWidth: '100%',
        alignItems: 'center',
        overflow: 'visible',
    },
    wrapWithKicker: {
        paddingTop: ox(10),
    },
    motion: {
        width: ox(SKY_CARD_WIDTH),
        maxWidth: '100%',
        backgroundColor: '#FFFFFF',
        borderRadius: 12,
        overflow: 'hidden',
        justifyContent: 'center',
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.18,
        shadowRadius: 10,
        elevation: 6,
    },
    motionMeasuring: {
        height: ox(STRIP_HEIGHT),
    },
    stripHold: {
        height: ox(STRIP_HEIGHT),
        alignItems: 'center',
        justifyContent: 'center',
    },
    measure: {
        position: 'absolute',
        opacity: 0,
        width: ox(SKY_CARD_WIDTH),
        left: 0,
        top: 0,
    },
    card: {
        width: ox(SKY_CARD_WIDTH),
        maxWidth: '100%',
        paddingHorizontal: ox(18),
        paddingTop: ox(14),
        paddingBottom: ox(CARD_PADDING_BOTTOM),
        alignItems: 'center',
    },
    copy: {
        width: '100%',
        maxWidth: '100%',
        alignItems: 'center',
    },
    copyWithKicker: {
        paddingTop: ox(2),
    },
    restWrap: {
        width: '100%',
        maxWidth: '100%',
        overflow: 'hidden',
        alignItems: 'center',
    },
    kickerPill: {
        position: 'absolute',
        top: 0,
        alignSelf: 'center',
        paddingHorizontal: ox(8),
        paddingVertical: ox(3),
        borderRadius: 4,
        backgroundColor: KICKER_RED,
        maxWidth: '92%',
        zIndex: 2,
    },
    kickerText: {
        color: '#FFFFFF',
        fontSize: ox(10),
        lineHeight: ox(12),
        fontWeight: '800',
        letterSpacing: 0.8,
        textAlign: 'center',
        includeFontPadding: false,
    },
    text: {
        color: HEADLINE_NAVY,
        fontSize: ox(16),
        lineHeight: ox(20),
        fontWeight: '700',
        textAlign: 'center',
        width: '100%',
        includeFontPadding: false,
    },
    markWrap: {
        marginTop: ox(6),
        maxWidth: '100%',
        alignItems: 'center',
    },
    mark: {
        color: HEADLINE_NAVY,
        fontSize: ox(11),
        lineHeight: ox(FOOTER_LINE_HEIGHT),
        fontWeight: '800',
        letterSpacing: 0.2,
        textAlign: 'center',
        includeFontPadding: false,
    },
});
