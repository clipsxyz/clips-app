import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LocalCarouselItem } from '../../utils/prepareCarouselMediaForPostNative';
import {
    COVER_FOCUS_X_CENTER,
    SQUARE_COVER_FOCUS_Y,
} from '../../utils/newsfeedSquareFraming';
import { CAROUSEL_MAX_ITEMS } from '../../constants';
import NewsfeedFramedMedia from './NewsfeedFramedMedia.native';

export type NewsfeedFrameRatio = 'portrait' | 'square';

export function newsfeedFrameSize(ratio: NewsfeedFrameRatio): { width: number; height: number } {
    return ratio === 'square' ? { width: 1080, height: 1080 } : { width: 1080, height: 1350 };
}

export function applyNewsfeedFrame(
    items: LocalCarouselItem[],
    ratio: NewsfeedFrameRatio,
): LocalCarouselItem[] {
    const size = newsfeedFrameSize(ratio);
    return items.map((item) => ({ ...item, width: size.width, height: size.height }));
}

type Props = {
    item: LocalCarouselItem | undefined;
    itemCount?: number;
    ratio: NewsfeedFrameRatio;
    focusX?: number;
    focusY?: number;
    onChangeRatio: (ratio: NewsfeedFrameRatio) => void;
    onChangeFocus?: (focus: { focusX: number; focusY: number }) => void;
    onChangeFocusY?: (focusY: number) => void;
    onCancel: () => void;
    onDone: () => void;
    canDone?: boolean;
    cropping?: boolean;
};

function RuleOfThirds() {
    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View style={[styles.gridLineV, { left: '33.33%' }]} />
            <View style={[styles.gridLineV, { left: '66.66%' }]} />
            <View style={[styles.gridLineH, { top: '33.33%' }]} />
            <View style={[styles.gridLineH, { top: '66.66%' }]} />
        </View>
    );
}

export default function NewsfeedRatioStage({
    item,
    itemCount = 1,
    ratio,
    focusX = COVER_FOCUS_X_CENTER,
    focusY = SQUARE_COVER_FOCUS_Y,
    onChangeRatio,
    onChangeFocus,
    onChangeFocusY,
    onCancel,
    onDone,
    canDone = true,
    cropping = false,
}: Props) {
    const insets = useSafeAreaInsets();
    const aspect = ratio === 'square' ? 1 : 4 / 5;

    return (
        <View style={styles.root}>
            <View style={[styles.previewStage, { paddingTop: insets.top + 8 }]}>
                <View style={[styles.previewFrame, { aspectRatio: aspect }]}>
                    {item?.uri ? (
                        <NewsfeedFramedMedia
                            uri={item.uri}
                            mediaType={item.type === 'video' ? 'video' : 'image'}
                            ratio={ratio}
                            focusX={focusX}
                            focusY={focusY}
                            pannable
                            onFocusChange={onChangeFocus}
                            onFocusYChange={onChangeFocusY}
                        />
                    ) : (
                        <View style={styles.previewEmpty} />
                    )}
                    <RuleOfThirds />
                </View>
                <Text style={styles.limitCopy}>
                    {itemCount > 1
                        ? `Carousel ${itemCount} of ${CAROUSEL_MAX_ITEMS}`
                        : `You can add up to ${CAROUSEL_MAX_ITEMS} photos or videos`}
                </Text>
            </View>

            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                <View style={styles.handle} />
                <View style={styles.cards}>
                    <TouchableOpacity
                        style={styles.cardCol}
                        onPress={() => onChangeRatio('portrait')}
                        accessibilityRole="button"
                        accessibilityState={{ selected: ratio === 'portrait' }}
                        accessibilityLabel="Portrait"
                    >
                        <View
                            style={[
                                styles.card,
                                styles.cardPortrait,
                                ratio === 'portrait' && styles.cardActive,
                            ]}
                        >
                            <View style={[styles.cardGlyph, ratio === 'portrait' && styles.cardGlyphOn]}>
                                <View style={styles.portraitIcon} />
                            </View>
                        </View>
                        <Text style={styles.cardLabel}>Portrait</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.cardCol}
                        onPress={() => onChangeRatio('square')}
                        accessibilityRole="button"
                        accessibilityState={{ selected: ratio === 'square' }}
                        accessibilityLabel="Square"
                    >
                        <View
                            style={[
                                styles.card,
                                styles.cardSquare,
                                ratio === 'square' && styles.cardActive,
                            ]}
                        >
                            <View style={[styles.cardGlyph, ratio === 'square' && styles.cardGlyphOn]}>
                                <View style={styles.squareIcon} />
                            </View>
                        </View>
                        <Text style={styles.cardLabel}>Square</Text>
                    </TouchableOpacity>
                </View>
                <View style={styles.actionBar}>
                    <TouchableOpacity onPress={onCancel} accessibilityLabel="Cancel">
                        <Text style={styles.actionText}>Cancel</Text>
                    </TouchableOpacity>
                    <Text style={styles.actionTitle}>Ratio</Text>
                    <TouchableOpacity
                        onPress={onDone}
                        disabled={!canDone || cropping}
                        accessibilityLabel="Done"
                    >
                        <Text
                            style={[
                                styles.actionText,
                                styles.actionDone,
                                (!canDone || cropping) && styles.actionOff,
                            ]}
                        >
                            {cropping ? 'Cropping…' : 'Done'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    previewStage: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 18,
    },
    previewFrame: {
        width: '100%',
        maxHeight: '100%',
        backgroundColor: '#111111',
        overflow: 'hidden',
    },
    previewEmpty: {
        flex: 1,
        backgroundColor: '#111111',
    },
    limitCopy: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: 13,
        fontWeight: '500',
        marginTop: 10,
        textAlign: 'center',
    },
    gridLineV: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        width: StyleSheet.hairlineWidth,
        backgroundColor: 'rgba(255,255,255,0.38)',
    },
    gridLineH: {
        position: 'absolute',
        left: 0,
        right: 0,
        height: StyleSheet.hairlineWidth,
        backgroundColor: 'rgba(255,255,255,0.38)',
    },
    sheet: {
        backgroundColor: '#1C1C1E',
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        paddingTop: 8,
        paddingHorizontal: 18,
    },
    handle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.35)',
        marginBottom: 18,
    },
    cards: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 18,
    },
    cardCol: {
        flex: 1,
        alignItems: 'center',
    },
    card: {
        width: '100%',
        minHeight: 92,
        borderRadius: 16,
        backgroundColor: '#2A2A2C',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: 'transparent',
    },
    cardPortrait: {
        minHeight: 108,
    },
    cardSquare: {
        minHeight: 92,
    },
    cardActive: {
        borderColor: '#FFFFFF',
        backgroundColor: '#242426',
    },
    cardGlyph: {
        width: 34,
        height: 34,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    cardGlyphOn: {
        backgroundColor: 'rgba(255,255,255,0.16)',
    },
    portraitIcon: {
        width: 12,
        height: 18,
        borderRadius: 2,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.55)',
    },
    squareIcon: {
        width: 14,
        height: 14,
        borderRadius: 2,
        borderWidth: 1.5,
        borderColor: '#FFFFFF',
    },
    cardLabel: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
        marginTop: 8,
    },
    actionBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 8,
    },
    actionText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
        minWidth: 64,
    },
    actionDone: {
        textAlign: 'right',
        fontWeight: '700',
    },
    actionOff: {
        opacity: 0.35,
    },
    actionTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
});
