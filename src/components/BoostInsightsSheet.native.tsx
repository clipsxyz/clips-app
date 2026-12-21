import React, { useEffect, useMemo, useState } from 'react';
import {
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Post } from '../types';
import { getBoostAnalytics, type BoostAnalytics } from '../api/boost';
import {
    buildInstantAnalytics,
    mergeBoostAnalytics,
    resolveBoostInsightsPreview,
} from '../utils/boostInsightsNative';
import GazetteerBottomSheetModal from './GazetteerBottomSheetModal.native';
import { rootNavigationRef } from '../navigation/rootNavigationRef';
import CachedImage from './CachedImage.native';
import { estimateReachTeaser } from '../utils/boostPostGrid';
import ActiveBoostStatusCard from './ActiveBoostStatusCard.native';
import type { BoostDuration } from './BoostSelectionModal.native';
import { getPostBodyText } from '../utils/effectiveTextPostStyleNative';

type BoostDraft = {
    action: 'extend' | 'create';
    radiusKm: number;
    durationHours: BoostDuration;
    goal?: 'views' | 'profile_visits' | 'messages';
};

type Props = {
    visible: boolean;
    post: Post | null;
    range: '24h' | '7d' | 'all';
    onClose: () => void;
    onExtend?: (draft: BoostDraft) => void;
    onBoostAgain?: (draft: BoostDraft) => void;
};

function sparkline(values: number[]): string {
    if (!values.length) return '—';
    const bars = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
    const max = Math.max(...values, 1);
    return values.map((v) => {
        const idx = Math.min(bars.length - 1, Math.floor((v / max) * (bars.length - 1)));
        return bars[idx];
    }).join('');
}

export default function BoostInsightsSheet({ visible, post, range, onClose, onExtend, onBoostAgain }: Props) {
    const insets = useSafeAreaInsets();
    const [data, setData] = useState<BoostAnalytics | null>(null);
    const [loading, setLoading] = useState(false);
    const sheetOpen = visible && !!post;

    useEffect(() => {
        if (!sheetOpen || !post) return;
        setData(buildInstantAnalytics(post, range));
        setLoading(true);
        let cancelled = false;
        void getBoostAnalytics(post.id, range)
            .then((analytics) => {
                if (!cancelled) setData(mergeBoostAnalytics(post, analytics, range));
            })
            .catch(() => {
                if (!cancelled) setData(buildInstantAnalytics(post, range));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [sheetOpen, post, range]);

    const preview = useMemo(() => (post ? resolveBoostInsightsPreview(post) : null), [post]);
    const resolved = data ?? (post ? buildInstantAnalytics(post, range) : null);

    if (!post) return null;

    const analytics = resolved?.analytics;
    const metrics = {
        impressions: analytics?.impressions ?? 0,
        likes: analytics?.likes ?? 0,
        comments: analytics?.comments ?? 0,
        shares: analytics?.shares ?? 0,
        profileVisits: analytics?.profileVisits ?? 0,
        messageStarts: analytics?.messageStarts ?? 0,
    };
    const spendAmount = Number(resolved?.spend ?? resolved?.spendEur);
    const spend = Number.isFinite(spendAmount) ? `€${spendAmount.toFixed(2)}` : '€0.00';
    const trendValues =
        analytics?.trend?.impressions?.map((t: { value: number }) => Number(t.value) || 0) ?? [];
    const trendSpark = sparkline(trendValues);
    const stillLooksLikeVideo =
        !!preview?.uri && /\.(mp4|mov|webm|m3u8)(\?|$)/i.test(preview.uri);
    const thumbUri = stillLooksLikeVideo ? undefined : preview?.uri;
    const caption = (preview?.text || getPostBodyText(post) || post.userHandle || 'Boosted post').trim();
    const statusLabel = resolved?.hasBoost
        ? resolved.isActive
            ? 'Active boost'
            : 'Boost ended'
        : 'No boost record yet';

    const openPerformance = () => {
        const boostId = resolved?.boostId;
        const postTitle = getPostBodyText(post).trim() || 'Boost performance';
        const impressions = metrics.impressions;
        const reach = metrics.profileVisits;
        const clicks = metrics.likes + metrics.comments + metrics.shares;
        onClose();
        if (boostId != null && rootNavigationRef.isReady()) {
            (rootNavigationRef.navigate as (name: string, params?: object) => void)(
                'BoostAnalytics',
                { boostId, postTitle, impressions, reach, clicks },
            );
        }
    };

    return (
        <GazetteerBottomSheetModal
            visible={sheetOpen}
            onDismiss={onClose}
            snapPoints={['94%']}
            horizontalInset={0}
            backgroundStyle={styles.sheetBg}
            handleIndicatorStyle={styles.handle}
            backdropOpacity={0.72}
            bottomInset={0}
        >
            <View style={styles.body}>
                <View style={styles.header}>
                    <View style={styles.headerTop}>
                        <Pressable
                            onPress={onClose}
                            hitSlop={12}
                            accessibilityLabel="Close boost insights"
                            style={styles.headerBack}
                        >
                            <Icon name="close" size={24} color="#FFFFFF" />
                        </Pressable>
                        <Text style={styles.title}>Boost insights</Text>
                    </View>
                    <View style={styles.chip}>
                        <View style={styles.thumb}>
                            {preview?.textOnly && preview.text ? (
                                <Text style={styles.thumbText} numberOfLines={2}>
                                    {preview.text}
                                </Text>
                            ) : thumbUri ? (
                                <CachedImage
                                    source={{ uri: thumbUri }}
                                    style={styles.thumbImg}
                                    resizeMode="cover"
                                />
                            ) : (
                                <Icon
                                    name={preview?.isVideo ? 'play' : 'image-outline'}
                                    size={14}
                                    color="#FFFFFF"
                                />
                            )}
                        </View>
                        <Text style={styles.chipCaption} numberOfLines={1}>
                            {caption}
                        </Text>
                    </View>
                </View>

                <BottomSheetScrollView
                    style={styles.scrollFlex}
                    contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(24, insets.bottom + 16) }]}
                >
                    <ActiveBoostStatusCard post={post} onExtend={onExtend} onBoostAgain={onBoostAgain} />
                    {loading ? (
                        <Text style={styles.loadingText}>Updating with latest analytics…</Text>
                    ) : null}

                    <Text style={styles.sectionKicker}>Results</Text>
                    <MetricRow icon="eye-outline" label="Impressions" value={metrics.impressions} />
                    <MetricRow icon="person-outline" label="Profile visits" value={metrics.profileVisits} />
                    <MetricRow icon="chatbubble-outline" label="Message starts" value={metrics.messageStarts} />
                    <MetricRow icon="heart-outline" label="Likes" value={metrics.likes} />
                    <MetricRow icon="chatbox-outline" label="Comments" value={metrics.comments} />
                    <MetricRow icon="arrow-redo-outline" label="Shares" value={metrics.shares} />
                    <MetricRow icon="card-outline" label="Spend" value={spend} valueIsText />

                    <Text style={styles.sectionKicker}>Details</Text>
                    <View style={styles.detailRow}>
                        <Icon name="pulse-outline" size={22} color="#FFFFFF" />
                        <View style={styles.rowBody}>
                            <Text style={styles.rowTitle}>Trend ({range})</Text>
                            <Text style={styles.rowMeta}>{statusLabel} · {estimateReachTeaser(post)}</Text>
                        </View>
                        <Text style={styles.spark}>{trendSpark}</Text>
                    </View>
                    {(resolved?.analytics?.sourceMatchedEventsCount ?? 0) > 0 ? (
                        <View style={styles.detailRow}>
                            <Icon name="checkmark-circle-outline" size={22} color="#FFFFFF" />
                            <View style={styles.rowBody}>
                                <Text style={styles.rowTitle}>Source matched</Text>
                                <Text style={styles.rowMeta}>Delivery events lined up with this boost</Text>
                            </View>
                        </View>
                    ) : null}
                    {resolved?.boostId ? (
                        <Pressable style={styles.detailRow} onPress={openPerformance}>
                            <Icon name="stats-chart-outline" size={22} color="#FFFFFF" />
                            <View style={styles.rowBody}>
                                <Text style={styles.rowTitle}>Daily performance</Text>
                                <Text style={styles.rowMeta}>Impressions, reach, and clicks by day</Text>
                            </View>
                            <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                        </Pressable>
                    ) : null}
                </BottomSheetScrollView>
            </View>
        </GazetteerBottomSheetModal>
    );
}

function MetricRow({
    icon,
    label,
    value,
    valueIsText,
}: {
    icon: string;
    label: string;
    value: number | string;
    valueIsText?: boolean;
}) {
    return (
        <View style={styles.metricRow}>
            <Icon name={icon} size={22} color="#FFFFFF" />
            <Text style={styles.metricLabel}>{label}</Text>
            <Text style={styles.metricValue}>
                {valueIsText ? value : Number(value).toLocaleString()}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    sheetBg: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
    },
    handle: {
        width: 40,
        backgroundColor: 'rgba(255, 255, 255, 0.35)',
    },
    body: {
        flex: 1,
        backgroundColor: '#000000',
        overflow: 'hidden',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
    },
    header: {
        paddingHorizontal: 16,
        paddingBottom: 8,
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    headerBack: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        marginLeft: 4,
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 12,
        backgroundColor: '#1C1C1E',
    },
    thumb: {
        width: 28,
        height: 28,
        borderRadius: 6,
        backgroundColor: '#111111',
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
    },
    thumbImg: { width: 28, height: 28 },
    thumbText: {
        color: '#FFFFFF',
        fontSize: 7,
        textAlign: 'center',
        paddingHorizontal: 2,
    },
    chipCaption: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '500',
    },
    scrollFlex: { flex: 1 },
    scroll: { paddingBottom: 24 },
    loadingText: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        paddingHorizontal: 16,
        paddingTop: 4,
    },
    sectionKicker: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '600',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 4,
    },
    metricRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 12,
        minHeight: 48,
    },
    metricLabel: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '500',
    },
    metricValue: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
    },
    detailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 12,
        minHeight: 56,
    },
    rowBody: { flex: 1, minWidth: 0 },
    rowTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '500',
    },
    rowMeta: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        marginTop: 2,
    },
    spark: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
    },
});
