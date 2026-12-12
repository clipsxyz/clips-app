import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useAuth } from '../context/Auth';
import { SHORTS_INDICATOR_RING_COLORS } from '../utils/storyRingNative';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { extractAvatarPresetId } from '../avatars/avatarPresets';
import Avatar from './Avatar.native';
import {
    FEED_HEADER_PASSPORT_AVATAR,
    FEED_HEADER_PASSPORT_INITIALS,
    FEED_HEADER_SIDE_ACTION,
    FEED_HEADER_SIDE_LABEL,
} from './FeedPageLayout.native';
import { ox } from '../constants/nativeOpticalScale';

type Props = {
    onPress: () => void;
};

/**
 * Feed header passport. A failed image request only hides the picture for this
 * mount. It does not clear the cached user. Bundled `preset:` avatars render via Avatar.
 */
export default function HeaderPassportButton({ onPress }: Props) {
    const { user } = useAuth();
    const avatarUrl = String(
        user?.avatarUrl || (user as { avatar_url?: string } | null)?.avatar_url || '',
    ).trim();
    const [imageError, setImageError] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const isPreset = !!extractAvatarPresetId(avatarUrl);

    useEffect(() => {
        setImageError(false);
        setAttempt(0);
    }, [avatarUrl]);

    const hasPhoto = Boolean(avatarUrl) && !isPreset && !imageError;
    const hasPreset = Boolean(avatarUrl) && isPreset;
    const userInitial = user?.name?.trim() ? user.name.trim().charAt(0).toUpperCase() : 'P';
    const uri = hasPhoto ? resolvePublicMediaUrl(avatarUrl) || avatarUrl : '';
    const avatarSize = Number(FEED_HEADER_PASSPORT_AVATAR.width) || ox(36);

    return (
        <TouchableOpacity
            onPress={onPress}
            style={FEED_HEADER_SIDE_ACTION}
            accessibilityLabel="My Passport"
        >
            <View style={styles.wrap}>
                <LinearGradient
                    colors={[...SHORTS_INDICATOR_RING_COLORS]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.frame}
                >
                <View style={FEED_HEADER_PASSPORT_AVATAR}>
                    {hasPreset ? (
                        <Avatar
                            src={avatarUrl}
                            name={user?.name || user?.handle || 'P'}
                            size={avatarSize}
                            hideBorder
                            cornerRadius={10}
                            animate
                        />
                    ) : hasPhoto ? (
                        <Image
                            key={`${uri}:${attempt}`}
                            source={{ uri }}
                            style={styles.image}
                            onError={() => {
                                // Metro reload often aborts the first request. Try once more
                                // before falling back to the letter.
                                if (attempt < 1) {
                                    setAttempt((current) => current + 1);
                                    return;
                                }
                                setImageError(true);
                            }}
                        />
                    ) : (
                        <Text style={FEED_HEADER_PASSPORT_INITIALS}>{userInitial}</Text>
                    )}
                </View>
                </LinearGradient>
                <Text style={FEED_HEADER_SIDE_LABEL}>Passport</Text>
            </View>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    wrap: {
        alignItems: 'center',
    },
    frame: {
        borderRadius: 12,
        padding: 2,
    },
    image: {
        width: '100%',
        height: '100%',
    },
});
