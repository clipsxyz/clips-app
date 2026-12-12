import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { ox } from '../constants/nativeOpticalScale';
import {
    VERIFIED_BADGE_BLUE,
    VERIFIED_BADGE_PERSONAL_CHECK,
    VERIFIED_BADGE_RED,
    normalizeStoredAccountType,
    type AccountType,
} from '../utils/verifiedBadge';

type Props = {
    accountType?: string | null;
    compact?: boolean;
};

const BADGE: Record<
    AccountType,
    { label: string; icon: string; background: string; foreground: string }
> = {
    personal: {
        label: 'Creator account',
        icon: 'person-outline',
        background: '#FFFFFF',
        foreground: VERIFIED_BADGE_PERSONAL_CHECK,
    },
    business: {
        label: 'Business account',
        icon: 'storefront-outline',
        background: VERIFIED_BADGE_BLUE,
        foreground: '#FFFFFF',
    },
    general: {
        label: 'General account',
        icon: 'compass-outline',
        background: VERIFIED_BADGE_RED,
        foreground: '#FFFFFF',
    },
};

/** Profile chip in the same colors as that account’s verification tick. */
export default function AccountTypeBadge({ accountType, compact = false }: Props) {
    const type = normalizeStoredAccountType(accountType) ?? 'personal';
    const badge = BADGE[type];

    return (
        <View
            style={[
                styles.badge,
                compact && styles.badgeCompact,
                { backgroundColor: badge.background, borderColor: badge.background },
            ]}
        >
            <Icon
                name={badge.icon}
                size={compact ? ox(12) : ox(14)}
                color={badge.foreground}
            />
            <Text style={[styles.text, compact && styles.textCompact, { color: badge.foreground }]}>
                {badge.label}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    badge: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: ox(6),
        paddingVertical: ox(6),
        paddingHorizontal: ox(10),
        borderRadius: ox(999),
        borderWidth: 1,
    },
    badgeCompact: {
        paddingVertical: ox(4),
        paddingHorizontal: ox(8),
        gap: ox(4),
    },
    text: {
        fontSize: ox(12),
        fontWeight: '700',
    },
    textCompact: {
        fontSize: ox(11),
    },
});
