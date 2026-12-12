import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
    verifiedBadgeColors,
    VERIFIED_CHECK_PATH,
    VERIFIED_SEAL_PATH,
} from '../utils/verifiedBadge';

type Props = {
    accountType?: string | null;
    size?: number;
};

/** Instagram / X–style scalloped verified seal (creator = white, business = blue, general = red). */
export default function VerifiedBadge({ accountType, size = 15 }: Props) {
    const colors = verifiedBadgeColors(accountType);

    return (
        <View
            accessible
            accessibilityLabel={colors.label}
            style={[styles.badge, { width: size, height: size }]}
        >
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path
                    d={VERIFIED_SEAL_PATH}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={colors.strokeWidth}
                />
                <Path d={VERIFIED_CHECK_PATH} fill={colors.check} />
            </Svg>
        </View>
    );
}

const styles = StyleSheet.create({
    badge: {
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
});
