import React, { useId, useState } from 'react';
import {
    Pressable,
    StyleSheet,
    Text,
    View,
    type NativeSyntheticEvent,
    type StyleProp,
    type TextLayoutEventData,
    type ViewStyle,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Svg, { Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { displayProfileBioLink, parseProfileBioLinkInput } from '../utils/profileBioLink';

/** Same purple → pink sweep as Instagram-style DM bubbles. */
const LINK_GRADIENT = ['#A033FF', '#E24AA2'] as const;
const LINK_ICON = '#C13584';
const LABEL_SIZE = 14;
const LABEL_HEIGHT = 18;

type Props = {
    url?: string | null;
    onPress: (href: string) => void;
    style?: StyleProp<ViewStyle>;
};

/** Instagram-style chain icon + cleaned URL under the profile bio. */
export default function ProfileBioLink({ url, onPress, style }: Props) {
    const parsed = parseProfileBioLinkInput(url);
    const href = parsed.ok ? parsed.value : undefined;
    const label = displayProfileBioLink(href);
    const gradientId = `profileBioLink-${useId().replace(/:/g, '')}`;
    const [labelWidth, setLabelWidth] = useState(0);
    const [visibleLabel, setVisibleLabel] = useState(label);

    if (!href || !label) return null;

    const onTextLayout = (event: NativeSyntheticEvent<TextLayoutEventData>) => {
        const line = event.nativeEvent.lines[0];
        if (line?.text) setVisibleLabel(line.text);
    };

    return (
        <Pressable
            onPress={() => onPress(href)}
            style={[styles.row, style]}
            accessibilityRole="link"
            accessibilityLabel={`Open ${label}`}
        >
            <Icon name="link-outline" size={14} color={LINK_ICON} />
            <View style={styles.labelWrap}>
                <Text
                    style={styles.measure}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    onLayout={(event) => setLabelWidth(event.nativeEvent.layout.width)}
                    onTextLayout={onTextLayout}
                >
                    {label}
                </Text>
                {labelWidth > 0 ? (
                    <Svg
                        width={labelWidth}
                        height={LABEL_HEIGHT}
                        style={styles.gradientText}
                        pointerEvents="none"
                    >
                        <Defs>
                            <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
                                <Stop offset="0" stopColor={LINK_GRADIENT[0]} />
                                <Stop offset="1" stopColor={LINK_GRADIENT[1]} />
                            </LinearGradient>
                        </Defs>
                        <SvgText
                            fill={`url(#${gradientId})`}
                            fontSize={LABEL_SIZE}
                            fontWeight="600"
                            x={0}
                            y={LABEL_SIZE}
                        >
                            {visibleLabel || label}
                        </SvgText>
                    </Svg>
                ) : null}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'stretch',
        gap: 6,
        marginTop: 8,
        minWidth: 0,
        maxWidth: '100%',
    },
    labelWrap: {
        flex: 1,
        flexShrink: 1,
        minWidth: 0,
        height: LABEL_HEIGHT,
        justifyContent: 'center',
    },
    measure: {
        color: 'transparent',
        fontSize: LABEL_SIZE,
        fontWeight: '600',
        flexShrink: 1,
    },
    gradientText: {
        position: 'absolute',
        left: 0,
        top: 0,
    },
});
