import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import {
    DEFAULT_PROFILE_COVER_SOURCE,
    hasCustomProfileCover,
    resolveProfileCoverSource,
} from '../utils/profileCoverNative';
import type { StoryRingState } from '../utils/storyRingNative';
import ProfileStoryRing from './ProfileStoryRing.native';
import { UEFA_GLASS_BG, UEFA_GLASS_BORDER } from '../theme/gazetteerAmbientNative';

type Props = {
    coverUrl?: string | null;
    avatarUrl?: string;
    name?: string;
    hasStory?: boolean;
    /**
     * When provided, drives whether the Shorts ring is shown; otherwise falls back to `hasStory`.
     */
    storyRingState?: StoryRingState;
    onAvatarPress?: () => void;
    showChangeCover?: boolean;
    onPressChangeCover?: () => void;
    /** Short banner and a left-aligned photo so profile stats can sit beside it. */
    compact?: boolean;
    children?: React.ReactNode;
};

const PROFILE_AVATAR_SIZE = 88;

export default function ProfileCoverHero({
    coverUrl,
    avatarUrl,
    name,
    hasStory,
    storyRingState,
    onAvatarPress,
    showChangeCover,
    onPressChangeCover,
    compact = false,
    children,
}: Props) {
    const customCover = hasCustomProfileCover(coverUrl);
    const [coverFailed, setCoverFailed] = useState(false);
    const coverSource = coverFailed
        ? DEFAULT_PROFILE_COVER_SOURCE
        : resolveProfileCoverSource(coverUrl);

    useEffect(() => {
        setCoverFailed(false);
    }, [coverUrl]);

    const showMuted = !customCover || coverFailed;

    const ring: StoryRingState = storyRingState
        ? storyRingState
        : hasStory
          ? 'unseen'
          : 'none';

    const avatarOuter = compact ? 72 : PROFILE_AVATAR_SIZE;
    const avatar = (
        <ProfileStoryRing
            src={avatarUrl}
            name={name || 'User'}
            size={avatarOuter}
            ring={ring}
        />
    );

    return (
        <View style={styles.wrap}>
            <View style={[styles.banner, compact && styles.bannerCompact]}>
                <Image
                    source={coverSource}
                    style={[styles.coverImage, showMuted && styles.coverImageMuted]}
                    resizeMode="cover"
                    onError={() => {
                        if (customCover) setCoverFailed(true);
                    }}
                />
                <LinearGradient
                    colors={['rgba(10,25,78,0.18)', 'rgba(0,56,209,0.22)', 'rgba(2,11,38,0.72)']}
                    style={styles.gradient}
                    pointerEvents="none"
                />
                {showChangeCover && onPressChangeCover ? (
                    <TouchableOpacity style={styles.changeCoverBtn} onPress={onPressChangeCover}>
                        <Icon name="image-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.changeCoverText}>Change cover</Text>
                    </TouchableOpacity>
                ) : null}
            </View>
            <View style={[styles.identityBlock, compact && styles.identityBlockCompact]}>
                {onAvatarPress ? (
                    <TouchableOpacity onPress={onAvatarPress} activeOpacity={0.85}>
                        <View style={[styles.avatarGlowWrap, ring !== 'none' && styles.avatarGlowShorts]}>
                            {avatar}
                        </View>
                    </TouchableOpacity>
                ) : (
                    <View style={[styles.avatarGlowWrap, ring !== 'none' && styles.avatarGlowShorts]}>
                        {avatar}
                    </View>
                )}
                {children ? (
                    <View style={compact ? styles.compactChildren : undefined}>{children}</View>
                ) : null}
            </View>
        </View>
    );
}

const BANNER_HEIGHT = 156;
const AVATAR_OVERLAP = 44;

const styles = StyleSheet.create({
    wrap: {
        width: '100%',
        marginTop: 4,
        marginBottom: 4,
    },
    banner: {
        width: '100%',
        height: BANNER_HEIGHT,
        overflow: 'hidden',
        backgroundColor: '#020B26',
        position: 'relative',
    },
    bannerCompact: {
        height: 72,
    },
    avatarGlowWrap: {
        shadowColor: '#FFFFFF',
        shadowOpacity: 0.5,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 6 },
        elevation: 10,
        borderRadius: 999,
    },
    avatarGlowShorts: {
        shadowColor: '#7C3AED',
        shadowOpacity: 0.55,
    },
    coverImage: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
    },
    coverImageMuted: {
        opacity: 0.55,
    },
    gradient: {
        ...StyleSheet.absoluteFill,
    },
    changeCoverBtn: {
        position: 'absolute',
        top: 12,
        right: 12,
        zIndex: 4,
        elevation: 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 999,
        backgroundColor: UEFA_GLASS_BG,
        borderWidth: 1,
        borderColor: UEFA_GLASS_BORDER,
    },
    changeCoverText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    identityBlock: {
        alignItems: 'center',
        marginTop: -AVATAR_OVERLAP,
        zIndex: 3,
        paddingHorizontal: 16,
        paddingBottom: 4,
    },
    identityBlockCompact: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'stretch',
        marginTop: -28,
        paddingBottom: 0,
        gap: 14,
    },
    compactChildren: {
        flex: 1,
        minWidth: 0,
    },
});
