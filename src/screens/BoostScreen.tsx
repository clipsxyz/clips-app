import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    DeviceEventEmitter,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import {
    gazetteerHeader,
    SCREEN_CANVAS_BASE,
    UEFA_PASSPORT_GRADIENT,
    UEFA_PASSPORT_GRADIENT_LOCATIONS,
} from '../theme/gazetteerAmbientNative';
import { useAuth } from '../context/Auth';
import { fetchPostsByUser, decorateForUser, mapLaravelProfilePosts } from '../api/posts';
import type { Post } from '../types';
import BoostSelectionModal, { type BoostDuration } from '../components/BoostSelectionModal.native';
import BoostPostTile, {
    BOOST_POST_TILE_ASPECT_RATIO,
    boostTileSize,
} from '../components/BoostPostTile.native';
import { fetchBoostPosts, getBoostWindow, getAllActiveBoostLabels } from '../api/boost';
import { formatBoostRemaining } from '../utils/boostProgress';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import {
    boostWizardStartStep,
    classifyBoostStatus,
    type BoostPostCounts,
    type BoostPostFilter,
} from '../utils/boostPostGrid';

import BoostEmptyState from '../components/BoostEmptyState.native';
import BoostInsightsSheet from '../components/BoostInsightsSheet.native';
import { ox } from '../constants/nativeOpticalScale';
import { rootNavigationRef } from '../navigation/rootNavigationRef';
import { BOOST_STATUS_REFRESH_EVENT } from '../navigation/linking';

/** Minimum gap between silent focus-triggered refreshes (ms). Prevents API thrashing. */
const SILENT_REFRESH_MS = 3000;

const EMPTY_COUNTS: BoostPostCounts = { all: 0, ready: 0, active: 0, ended: 0 };

async function loadLocalBoostPosts(
    handle: string,
    userId: string,
    status: BoostPostFilter,
): Promise<{ posts: Post[]; counts: BoostPostCounts }> {
    const userPosts = await fetchPostsByUser(handle, 50);
    const boostLabels = await getAllActiveBoostLabels();
    const decorated = userPosts.map((post) => {
        const base = decorateForUser(userId, post);
        const feedType = boostLabels.get(String(post.id));
        const withFlag = !feedType && !base.isBoosted
            ? base
            : {
                ...base,
                isBoosted: true as const,
                boostFeedType: base.boostFeedType ?? feedType ?? 'regional',
            };
        return { ...withFlag, boostStatus: classifyBoostStatus(withFlag) };
    });
    const counts: BoostPostCounts = {
        all: decorated.length,
        ready: decorated.filter((post) => post.boostStatus === 'ready').length,
        active: decorated.filter((post) => post.boostStatus === 'active').length,
        ended: decorated.filter((post) => post.boostStatus === 'ended').length,
    };
    const posts = status === 'all'
        ? decorated
        : decorated.filter((post) => post.boostStatus === status);
    return { posts, counts };
}

function stampApiBoostPosts(raw: unknown[]): Post[] {
    const rows = Array.isArray(raw) ? raw : [];
    const mapped = mapLaravelProfilePosts(rows);
    const byId = new Map(rows.map((item) => [String((item as { id?: string })?.id), item as Record<string, unknown>]));
    return mapped.map((post) => {
        const item = byId.get(String(post.id));
        const rawStatus = item?.boost_status ?? item?.boostStatus;
        const boostStatus = rawStatus === 'active' || rawStatus === 'ended' || rawStatus === 'ready'
            ? rawStatus
            : undefined;
        const feedType = item?.boost_feed_type ?? item?.boostFeedType;
        const startsRaw = item?.boost_starts_at ?? item?.boostStartsAt;
        const expiresRaw = item?.boost_expires_at ?? item?.boostExpiresAt;
        const startsAt = typeof startsRaw === 'string' ? Date.parse(startsRaw) : typeof startsRaw === 'number' ? startsRaw : NaN;
        const expiresAt = typeof expiresRaw === 'string' ? Date.parse(expiresRaw) : typeof expiresRaw === 'number' ? expiresRaw : NaN;
        const duration = Number(item?.boost_duration_hours ?? item?.boostDurationHours);
        const radius = Number(item?.boost_radius_km ?? item?.boostRadiusKm);
        const eligible = Number(item?.boost_eligible_users ?? item?.boostEligibleUsers);
        const views = Number(item?.boost_views ?? item?.boostViews);
        return {
            ...post,
            boostStatus,
            isBoosted: boostStatus === 'active' || post.isBoosted,
            boostFeedType: (typeof feedType === 'string' ? feedType : post.boostFeedType) as Post['boostFeedType'],
            boostStartsAt: Number.isFinite(startsAt) ? startsAt : post.boostStartsAt,
            boostExpiresAt: Number.isFinite(expiresAt) ? expiresAt : post.boostExpiresAt,
            boostDurationHours: Number.isFinite(duration) ? duration : post.boostDurationHours,
            boostRadiusKm: Number.isFinite(radius) ? radius : post.boostRadiusKm,
            boostEligibleUsers: Number.isFinite(eligible) ? eligible : post.boostEligibleUsers,
            boostViews: Number.isFinite(views) ? views : post.boostViews,
            boostPaused: item?.boost_paused === true || item?.boostPaused === true,
            boostGoal: item?.boost_goal === 'profile_visits' || item?.boost_goal === 'messages' || item?.boost_goal === 'views'
                ? item.boost_goal
                : post.boostGoal,
        };
    });
}

/** Tight 3-column gallery geometry: 3px gutters and a 4px side inset. */
const BOOST_GRID_COLUMNS = 3;
const BOOST_GRID_GAP = 3;
const BOOST_GRID_PADDING = 4;
const BOOST_TILE_RADIUS = 8;

function BoostCanvas({
    children,
    contentStyle,
}: {
    children: React.ReactNode;
    contentStyle?: object;
}) {
    return (
        <View style={styles.shell}>
            <LinearGradient
                colors={[...UEFA_PASSPORT_GRADIENT]}
                locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />
            <GazetteerScreenShell ambient={false} style={styles.shellTransparent} contentStyle={contentStyle}>
                {children}
            </GazetteerScreenShell>
        </View>
    );
}

const BoostScreen: React.FC = ({ navigation, route }: any) => {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const userId = user?.id ?? 'anon';

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(timer);
    }, []);
    const [posts, setPosts] = useState<Post[]>([]);
    const [now, setNow] = useState(() => Date.now());
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedPost, setSelectedPost] = useState<Post | null>(null);
    const [showBoostModal, setShowBoostModal] = useState(false);
    const [boostDraft, setBoostDraft] = useState<{
        action: 'extend' | 'create';
        radiusKm: number;
        durationHours: BoostDuration;
        goal?: 'views' | 'profile_visits' | 'messages';
    } | null>(null);
    const [boostFilter, setBoostFilter] = useState<BoostPostFilter>('all');
    const [counts, setCounts] = useState<BoostPostCounts>(EMPTY_COUNTS);
    const [listLoading, setListLoading] = useState(false);
    const [boostSort, setBoostSort] = useState<'best' | 'recent'>('recent');
    const [insightsRange, setInsightsRange] = useState<'24h' | '7d' | 'all'>('24h');
    const [insightsPost, setInsightsPost] = useState<Post | null>(null);
    const [insightsVisible, setInsightsVisible] = useState(false);

    // Latest request wins when the user switches tabs before the previous call returns.
    const requestGenRef = useRef(0);
    const hasLoadedRef = useRef(false);
    const lastLoadRef = useRef(0);
    const loadUserPostsRef = useRef<(opts?: { silent?: boolean }) => Promise<void>>(async () => {});

    const loadUserPosts = useCallback(async (opts?: { silent?: boolean }) => {
        if (!user?.handle) {
            setLoading(false);
            return;
        }
        // Debounce silent focus refreshes so rapid re-renders can't thrash the endpoint.
        if (opts?.silent && Date.now() - lastLoadRef.current < SILENT_REFRESH_MS) return;
        const status = boostFilter;
        const gen = ++requestGenRef.current;
        lastLoadRef.current = Date.now();
        if (!opts?.silent && !hasLoadedRef.current) {
            setLoading(true);
        } else if (!opts?.silent) {
            setListLoading(true);
            setPosts([]);
        }
        setError(null);
        try {
            let nextPosts: Post[] = [];
            let nextCounts = EMPTY_COUNTS;
            if (isLaravelApiEnabled()) {
                const page = await fetchBoostPosts(status);
                nextPosts = stampApiBoostPosts(page.posts).map((post) => decorateForUser(userId, post));
                nextCounts = page.counts;
            } else {
                const local = await loadLocalBoostPosts(user.handle, userId, status);
                nextPosts = local.posts;
                nextCounts = local.counts;
            }
            if (gen !== requestGenRef.current) return;
            setPosts(nextPosts);
            setCounts(nextCounts);
        } catch (err) {
            console.error('Error loading user posts:', err);
            try {
                const local = await loadLocalBoostPosts(user.handle, userId, status);
                if (gen !== requestGenRef.current) return;
                setPosts(local.posts);
                setCounts(local.counts);
            } catch (fallbackErr) {
                console.error('Error loading local boost posts:', fallbackErr);
                if (gen !== requestGenRef.current) return;
                setError('Failed to load your posts');
            }
        } finally {
            if (gen === requestGenRef.current) {
                hasLoadedRef.current = true;
                setLoading(false);
                setListLoading(false);
            }
        }
    }, [user?.handle, userId, boostFilter]);

    loadUserPostsRef.current = loadUserPosts;

    useEffect(() => {
        void loadUserPosts();
    }, [loadUserPosts]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(BOOST_STATUS_REFRESH_EVENT, () => {
            void loadUserPostsRef.current({ silent: true });
        });
        return () => sub.remove();
    }, []);

    const handledBoostSuccessRef = useRef<string | null>(null);
    useEffect(() => {
        const action = route?.params?.initialAction;
        if (action !== 'success') return;
        const sessionId = String(route?.params?.session_id || '');
        const key = `${action}:${sessionId}`;
        if (handledBoostSuccessRef.current === key) return;
        handledBoostSuccessRef.current = key;
        navigation.setParams?.({ initialAction: undefined });
        void loadUserPostsRef.current({ silent: true });
    }, [navigation, route?.params?.initialAction, route?.params?.session_id]);

    /** Mount effect above covers the first load; skip the focus effect's first pass so
     *  mounting never issues a second (guarded) fetch. Later focuses refresh silently. */
    const boostFirstFocusRef = useRef(true);

    // Soft refresh on focus — keep existing tiles visible (no full-screen spinner).
    // Guarded by the in-flight flag + debounce above, so it never loops.
    useFocusEffect(
        useCallback(() => {
            if (boostFirstFocusRef.current) {
                boostFirstFocusRef.current = false;
                return;
            }
            void loadUserPosts({ silent: true });
        }, [loadUserPosts]),
    );

    const openInsights = (post: Post) => {
        setInsightsPost(post);
        setInsightsVisible(true);
    };

    const openBoostBusyRef = useRef(false);

    const openBoostModal = useCallback(async (post: Post) => {
        if (openBoostBusyRef.current) return;
        openBoostBusyRef.current = true;
        try {
            const status = classifyBoostStatus(post);
            if (status === 'active') {
                openInsights(post);
                return;
            }
            if (status === 'ended') {
                let radiusKm = post.boostRadiusKm && post.boostRadiusKm > 0 ? post.boostRadiusKm : 2;
                let hours = post.boostDurationHours ?? 0;
                let goal = post.boostGoal;
                if (!post.boostRadiusKm || !hours) {
                    try {
                        const windowState = await getBoostWindow(post.id);
                        if (windowState.isActive) {
                            openInsights({ ...post, isBoosted: true, boostStatus: 'active', boostFeedType: windowState.feedType ?? post.boostFeedType });
                            return;
                        }
                        if (windowState.radiusKm && windowState.radiusKm > 0) radiusKm = windowState.radiusKm;
                        if (windowState.durationHours) hours = windowState.durationHours;
                        goal = windowState.goal;
                    } catch {
                        // Open with the last known radius and a 6 hour duration.
                    }
                }
                const durationHours: BoostDuration = hours === 12 || hours === 24 || hours === 72 ? hours : 6;
                setBoostDraft({
                    action: 'create',
                    radiusKm,
                    durationHours,
                    goal,
                });
                setSelectedPost(post);
                setShowBoostModal(true);
                return;
            }
            setBoostDraft(null);
            setSelectedPost(post);
            setShowBoostModal(true);
        } finally {
            openBoostBusyRef.current = false;
        }
    }, []);

    const closeBoostModal = () => {
        setShowBoostModal(false);
        setSelectedPost(null);
        setBoostDraft(null);
    };

    const openBoostDraft = (
        post: Post,
        draft: { action: 'extend' | 'create'; radiusKm: number; durationHours: BoostDuration; goal?: 'views' | 'profile_visits' | 'messages' },
    ) => {
        setInsightsVisible(false);
        setSelectedPost(post);
        setBoostDraft(draft);
        setShowBoostModal(true);
    };

    const tileWidth = useMemo(
        () => boostTileSize(BOOST_GRID_COLUMNS, BOOST_GRID_GAP, BOOST_GRID_PADDING),
        [],
    );
    const tileHeight = Math.max(1, Math.round(tileWidth / BOOST_POST_TILE_ASPECT_RATIO));

    const qualityScore = useCallback((p: Post): number => {
        const views = Math.max(1, p.stats.views || 1);
        const engagement = (p.stats.likes + p.stats.comments + p.stats.shares) / views;
        const recencyBoost = Math.max(0, 1 - ((Date.now() - (p.createdAt || 0)) / (1000 * 60 * 60 * 24 * 14)));
        return engagement * 100 + recencyBoost * 10 + Math.log10(views + 10);
    }, []);

    const filteredPosts = useMemo(() => {
        if (boostFilter === 'all') return posts;
        return posts.filter((p) => classifyBoostStatus(p) === boostFilter);
    }, [posts, boostFilter]);

    const sortedPosts = useMemo(() => {
        const next = [...filteredPosts];
        if (boostSort === 'recent') {
            next.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            return next;
        }
        next.sort((a, b) => qualityScore(b) - qualityScore(a));
        return next;
    }, [filteredPosts, boostSort, qualityScore]);

    const boostSummary = counts;

    const onSwitchToReady = useCallback(() => {
        setBoostFilter('ready');
    }, []);

    const onCreatePost = useCallback(() => {
        if (rootNavigationRef.isReady()) {
            rootNavigationRef.navigate('CreatePost' as never);
            return;
        }
        navigation.navigate('CreatePost');
    }, [navigation]);

    const goBack = useCallback(() => {
        if (navigation.canGoBack?.()) {
            navigation.goBack();
            return;
        }
        const parent = navigation.getParent?.();
        if (parent?.navigate) {
            parent.navigate('Home');
            return;
        }
        if (rootNavigationRef.isReady()) {
            (rootNavigationRef.navigate as (name: string, params?: object) => void)('MainTabs', {
                screen: 'Home',
            });
        }
    }, [navigation]);

    const backButton = (
        <TouchableOpacity
            onPress={goBack}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
        >
            <Icon name="arrow-back" size={ox(26)} color="#FFFFFF" />
        </TouchableOpacity>
    );

    if (!user) {
        return (
            <BoostCanvas contentStyle={styles.centeredShell}>
                <View style={styles.stateBack}>{backButton}</View>
                <Text style={styles.errorText}>Please sign in to view your posts</Text>
            </BoostCanvas>
        );
    }

    if (loading) {
        return (
            <BoostCanvas contentStyle={styles.centeredShell}>
                <View style={styles.stateBack}>{backButton}</View>
                <ActivityIndicator size="large" color="#FFFFFF" />
            </BoostCanvas>
        );
    }

    if (error) {
        return (
            <BoostCanvas contentStyle={styles.centeredShell}>
                <View style={styles.stateBack}>{backButton}</View>
                <Text style={styles.errorText}>{error}</Text>
            </BoostCanvas>
        );
    }

    return (
        <BoostCanvas>
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    {backButton}
                    <View style={styles.titleCopy}>
                        <Text style={styles.title}>Your Posts</Text>
                        <Text style={styles.subtitle}>Boost a post to reach more people</Text>
                    </View>
                </View>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipStrip}
                >
                    {([
                        { id: 'all' as const, label: `All ${boostSummary.all}` },
                        { id: 'ready' as const, label: `Ready ${boostSummary.ready}` },
                        { id: 'active' as const, label: `Active ${boostSummary.active}` },
                        { id: 'ended' as const, label: `Ended ${boostSummary.ended}` },
                    ]).map((chip) => {
                        const active = boostFilter === chip.id;
                        return (
                            <TouchableOpacity
                                key={chip.id}
                                onPress={() => setBoostFilter(chip.id)}
                                style={[styles.filterChip, active && styles.filterChipActive]}
                            >
                                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{chip.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                    <View style={styles.chipDivider} />
                    {([
                        { id: 'best' as const, label: 'Best' },
                        { id: 'recent' as const, label: 'Recent' },
                    ]).map((chip) => {
                        const active = boostSort === chip.id;
                        return (
                            <TouchableOpacity
                                key={chip.id}
                                onPress={() => setBoostSort(chip.id)}
                                style={[styles.filterChip, active && styles.filterChipActive]}
                            >
                                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{chip.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                    <View style={styles.chipDivider} />
                    {([
                        { id: '24h' as const, label: '24h' },
                        { id: '7d' as const, label: '7d' },
                        { id: 'all' as const, label: 'All time' },
                    ]).map((chip) => {
                        const active = insightsRange === chip.id;
                        return (
                            <TouchableOpacity
                                key={`range-${chip.id}`}
                                onPress={() => setInsightsRange(chip.id)}
                                style={[styles.filterChip, active && styles.filterChipActive]}
                            >
                                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{chip.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            </View>

            {listLoading ? (
                <View style={styles.emptyContainer}>
                    <ActivityIndicator size="large" color="#FFFFFF" />
                </View>
            ) : sortedPosts.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <BoostEmptyState
                        tab={boostFilter}
                        onSwitchToReady={onSwitchToReady}
                        onCreatePost={onCreatePost}
                    />
                </View>
            ) : (
                <FlatList
                    data={sortedPosts}
                    keyExtractor={(item) => item.id}
                    numColumns={BOOST_GRID_COLUMNS}
                    columnWrapperStyle={styles.gridRow}
                    contentContainerStyle={[
                        styles.gridContent,
                        { paddingBottom: Math.max(insets.bottom, 12) + 8 },
                    ]}
                    renderItem={({ item }) => {
                        const isSelected = showBoostModal && selectedPost?.id === item.id;
                        const status = classifyBoostStatus(item);
                        const isBoosting = status === 'active';
                        const remainingMs = item.boostExpiresAt ? Math.max(0, item.boostExpiresAt - now) : 0;
                        return (
                            <View style={[styles.gridCell, { width: tileWidth }]}>
                                <View
                                    style={[
                                        styles.tileWrap,
                                        { width: tileWidth, height: tileHeight },
                                        isBoosting && styles.tileWrapBoosting,
                                        isSelected && styles.tileWrapSelected,
                                    ]}
                                >
                                    <BoostPostTile
                                        post={item}
                                        width={tileWidth}
                                        onPress={() => { void openBoostModal(item); }}
                                    />
                                    {isBoosting ? (
                                        <View style={styles.activePill} pointerEvents="none">
                                            <Icon name="flame" size={10} color="#FFFFFF" />
                                            <Text style={styles.activePillText} numberOfLines={1}>
                                                {item.boostPaused
                                                    ? 'Paused'
                                                    : remainingMs > 0 ? `${formatBoostRemaining(remainingMs)} left` : 'Boosting'}
                                            </Text>
                                        </View>
                                    ) : null}
                                    <TouchableOpacity
                                        onPress={() => openInsights(item)}
                                        style={styles.insightsChip}
                                        hitSlop={8}
                                        accessibilityLabel="Insights"
                                    >
                                        <Icon name="stats-chart" size={11} color="#FFFFFF" />
                                    </TouchableOpacity>
                                </View>
                            </View>
                        );
                    }}
                />
            )}
            <BoostInsightsSheet
                visible={insightsVisible}
                post={insightsPost}
                range={insightsRange}
                onClose={() => {
                    setInsightsVisible(false);
                    setInsightsPost(null);
                }}
                onExtend={(draft) => {
                    if (insightsPost) openBoostDraft(insightsPost, draft);
                }}
                onBoostAgain={(draft) => {
                    if (insightsPost) openBoostDraft(insightsPost, draft);
                }}
            />
            <BoostSelectionModal
                isOpen={showBoostModal}
                post={selectedPost}
                selectedPost={selectedPost}
                checkoutAction={boostDraft?.action === 'extend' ? 'extend' : 'create'}
                initialRadiusKm={boostDraft?.radiusKm}
                initialDurationHours={boostDraft?.durationHours}
                initialGoal={boostDraft?.goal}
                startStep={boostWizardStartStep(boostDraft)}
                onClose={closeBoostModal}
                onSelect={(feedType, price, meta) => {
                    setShowBoostModal(false);
                    navigation.navigate('Payment', {
                        postId: selectedPost?.id,
                        boostFeedType: feedType,
                        boostAmount: price,
                        boostMeta: meta,
                    });
                }}
            />
        </BoostCanvas>
    );
};

const styles = StyleSheet.create({
    shell: {
        flex: 1,
        backgroundColor: SCREEN_CANVAS_BASE,
    },
    shellTransparent: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    centeredShell: {
        justifyContent: 'center',
        alignItems: 'center',
        padding: ox(24),
    },
    header: {
        paddingHorizontal: ox(12),
        paddingTop: ox(8),
        paddingBottom: ox(10),
        ...gazetteerHeader,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
    },
    titleCopy: {
        flex: 1,
        minWidth: 0,
    },
    backBtn: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(24),
        backgroundColor: '#2A2A2C',
        alignItems: 'center',
        justifyContent: 'center',
    },
    stateBack: {
        position: 'absolute',
        top: ox(8),
        left: ox(12),
    },
    title: {
        fontSize: ox(22),
        fontWeight: '700',
        color: '#FFFFFF',
        marginBottom: ox(2),
    },
    subtitle: {
        fontSize: ox(13),
        color: 'rgba(255,255,255,0.5)',
    },
    chipStrip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        marginTop: ox(12),
        paddingRight: ox(8),
    },
    chipDivider: {
        width: 1,
        height: ox(16),
        backgroundColor: 'rgba(255,255,255,0.16)',
        marginHorizontal: ox(2),
    },
    filterChip: {
        paddingHorizontal: ox(12),
        paddingVertical: ox(7),
        borderRadius: ox(16),
        backgroundColor: '#2A2A2C',
    },
    filterChipActive: {
        backgroundColor: '#FFFFFF',
    },
    filterChipText: {
        fontSize: ox(13),
        fontWeight: '500',
        color: '#FFFFFF',
    },
    filterChipTextActive: {
        color: '#111111',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: ox(40),
    },
    gridContent: {
        paddingHorizontal: BOOST_GRID_PADDING,
        paddingBottom: 20,
    },
    gridRow: {
        gap: BOOST_GRID_GAP,
        marginBottom: BOOST_GRID_GAP,
        alignItems: 'flex-start',
    },
    gridCell: {
        marginBottom: 0,
    },
    tileWrap: {
        borderRadius: BOOST_TILE_RADIUS,
        overflow: 'hidden',
        position: 'relative',
        backgroundColor: '#2A2A2C',
        borderWidth: 1.5,
        borderColor: 'transparent',
    },
    tileWrapBoosting: {
        borderColor: 'rgba(255,255,255,0.72)',
    },
    tileWrapSelected: {
        borderColor: '#FFFFFF',
    },
    activePill: {
        position: 'absolute',
        top: 6,
        left: 6,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: 8,
        backgroundColor: 'rgba(0,0,0,0.62)',
        maxWidth: '78%',
    },
    activePillText: {
        color: '#FFFFFF',
        fontSize: 10,
        fontWeight: '600',
    },
    insightsChip: {
        position: 'absolute',
        right: 5,
        bottom: 5,
        width: 20,
        height: 20,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.55)',
    },
    errorText: {
        fontSize: ox(16),
        color: '#EF4444',
        textAlign: 'center',
        marginTop: ox(40),
    },
});

export default BoostScreen;
