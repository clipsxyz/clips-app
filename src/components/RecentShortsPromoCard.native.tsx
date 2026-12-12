import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { getAvatarForHandle } from '../api/users';
import type { Stories24RailItem } from '../utils/stories24Rail';
import { storyRailLinkLabel } from '../utils/storyLinkBrand';
import {
    STORY_GRADIENT_RING_COLORS,
    STORY_GRADIENT_RING_END,
    STORY_GRADIENT_RING_START,
} from '../utils/storyRingNative';
import Avatar from './Avatar.native';
import CachedImage from './CachedImage.native';

type Props = {
    /** First story card in the top Shorts rail. Null when nobody has an active Short. */
    lead: Stories24RailItem | null;
    onAddYours: () => void;
    onViewShorts: () => void;
};

/** Same violet → purple → pink ring as the front Shorts rail card. */
const BORDER_COLORS = ['#A78BFA', '#7C3AED', '#DB2777'] as const;
const CAPTION_PLACEHOLDERS = new Set(['shared a post', 'new story', 'add yours']);
const AVATAR = 44;
const RING_PAD = 2;

function displayHandle(handle: string): string {
    const raw = handle.replace(/^@/, '').trim();
    if (!raw) return '';
    if (raw.includes('@')) return raw;
    return `@${raw}`;
}

function leadCaption(title: string | undefined): string {
    const text = (title || '').trim();
    const linkLabel = storyRailLinkLabel(text);
    if (linkLabel) return linkLabel;
    if (!text || CAPTION_PLACEHOLDERS.has(text.toLowerCase())) return '';
    return text;
}

function leadStill(uri?: string): string | undefined {
    const raw = (uri || '').trim();
    if (!raw || raw.startsWith('#')) return undefined;
    if (/^(file:|content:|blob:|ph:)/i.test(raw)) return undefined;
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(raw)) return undefined;
    return resolvePublicMediaUrl(raw) || raw;
}

export default function RecentShortsPromoCard({ lead, onAddYours, onViewShorts }: Props) {
    const caption = lead ? leadCaption(lead.title) : '';
    const handleLabel = lead ? displayHandle(lead.handle) : '';
    const headline = caption || (lead ? handleLabel : 'No Shorts right now');
    const showHandle = Boolean(lead && caption && handleLabel);
    const stillUri = leadStill(lead?.thumb);
    const coverColors =
        !stillUri && lead?.coverColors && lead.coverColors.length >= 2
            ? ([lead.coverColors[0], lead.coverColors[lead.coverColors.length - 1]] as const)
            : null;
    const avatarSrc = lead ? lead.avatarUrl || getAvatarForHandle(lead.handle) : undefined;
    const avatarName = handleLabel.replace(/^@/, '').split('@')[0] || 'User';

    return (
        <View style={styles.shell} accessibilityRole="summary">
            <LinearGradient
                colors={[...BORDER_COLORS]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.frame}
            >
                <View style={styles.card}>
                    {stillUri ? (
                        <CachedImage
                            source={{ uri: stillUri }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                        />
                    ) : (
                        <LinearGradient
                            colors={coverColors ? [...coverColors] : ['#1A1A24', '#101018', '#0B1C22']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={StyleSheet.absoluteFill}
                        />
                    )}
                    <LinearGradient
                        colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0.85)']}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={StyleSheet.absoluteFill}
                        pointerEvents="none"
                    />
                    <View style={styles.body}>
                        <View style={styles.identity}>
                            {lead ? (
                                <LinearGradient
                                    colors={[...STORY_GRADIENT_RING_COLORS]}
                                    start={STORY_GRADIENT_RING_START}
                                    end={STORY_GRADIENT_RING_END}
                                    style={styles.avatarRing}
                                >
                                    <View style={styles.avatarInner}>
                                        <Avatar
                                            src={avatarSrc}
                                            name={avatarName}
                                            size={AVATAR}
                                            hideBorder
                                        />
                                    </View>
                                </LinearGradient>
                            ) : null}
                            <View style={styles.copy}>
                                <View style={styles.badge}>
                                    <Text style={styles.badgeText}>RECENT SHORTS</Text>
                                </View>
                                <Text style={styles.headline} numberOfLines={2}>
                                    {headline}
                                </Text>
                                {showHandle ? (
                                    <Text style={styles.handle} numberOfLines={1}>
                                        {handleLabel}
                                    </Text>
                                ) : !lead ? (
                                    <Text style={styles.handle} numberOfLines={2}>
                                        Share a Short that lasts 24 hours
                                    </Text>
                                ) : null}
                            </View>
                        </View>
                        <View style={styles.actions}>
                            <TouchableOpacity
                                onPress={onAddYours}
                                activeOpacity={0.88}
                                style={styles.pill}
                                accessibilityRole="button"
                                accessibilityLabel="Add shorts"
                            >
                                <Icon name="add" size={16} color="#0B0B0E" />
                                <Text style={styles.pillText}>Add shorts</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={onViewShorts}
                                activeOpacity={0.88}
                                style={styles.pill}
                                accessibilityRole="button"
                                accessibilityLabel="View Shorts"
                            >
                                <Text style={styles.pillText}>View Shorts</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </LinearGradient>
        </View>
    );
}

const styles = StyleSheet.create({
    shell: {
        marginHorizontal: 16,
        marginVertical: 12,
    },
    frame: {
        borderRadius: 20,
        padding: 2,
    },
    card: {
        minHeight: 200,
        borderRadius: 18,
        overflow: 'hidden',
        backgroundColor: '#0B0B0E',
    },
    body: {
        flex: 1,
        minHeight: 200,
        paddingHorizontal: 14,
        paddingTop: 16,
        paddingBottom: 14,
        justifyContent: 'space-between',
    },
    identity: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    avatarRing: {
        width: AVATAR + RING_PAD * 2,
        height: AVATAR + RING_PAD * 2,
        borderRadius: (AVATAR + RING_PAD * 2) / 2,
        padding: RING_PAD,
        marginRight: 12,
    },
    avatarInner: {
        flex: 1,
        borderRadius: AVATAR / 2,
        overflow: 'hidden',
        backgroundColor: '#0B0B0E',
    },
    copy: {
        flex: 1,
        minWidth: 0,
    },
    badge: {
        alignSelf: 'flex-start',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    badgeText: {
        color: '#FFFFFF',
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.8,
    },
    headline: {
        marginTop: 6,
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        lineHeight: 22,
    },
    handle: {
        marginTop: 2,
        color: 'rgba(255,255,255,0.82)',
        fontSize: 14,
        fontWeight: '600',
    },
    actions: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 16,
    },
    pill: {
        flex: 1,
        height: 40,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
    },
    pillText: {
        color: '#0B0B0E',
        fontSize: 14,
        fontWeight: '700',
    },
});
