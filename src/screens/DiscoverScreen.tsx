import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    ScrollView,
    ActivityIndicator,
    Keyboard,
    Platform,
    KeyboardAvoidingView,
    DeviceEventEmitter,
    Animated,
    Easing,
    Modal,
    Image,
    type LayoutChangeEvent,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { useAuth } from '../context/Auth';
import {
    PLACE_SEARCH_DEBOUNCE_MS,
    PLACE_SEARCH_MIN_CHARS,
    searchLocations,
    searchLocalGazetteer,
    type LocationSuggestion,
} from '../api/locations';
import { getPlaceFeedPickerOptions, resolvePlaceFeedSelection, type PlaceFeedSelection } from '../utils/pickPlaceFeedScope';
import PlaceFeedScopePickerModal from '../components/PlaceFeedScopePickerModal.native';
import Avatar from '../components/Avatar.native';
import {
    UCL_TEXT_ACTIVE,
    UCL_TEXT_PLACEHOLDER,
    UCL_TEXT_PRIMARY,
    UCL_TEXT_SECONDARY,
} from '../theme/gazetteerAmbientNative';
import { navigateMainTab, navigatePassport } from '../navigation/mainTabs';
import { clearPendingLocationFeed, writePendingLocationFeed } from '../utils/pendingLocationNative';
import { recordVisitedFeedPlaceNative } from '../utils/visitedFeedPlacesNative';
import { ox } from '../constants/nativeOpticalScale';
import { connectSocket, joinLocationFeed, leaveLocationFeed } from '../services/socketio';
import type { FeedCountRow } from '../api/client';
import {
    buildDiscoverDestinations,
    buildDiscoverPrompts,
    buildDiscoverSearchShelves,
    discoverDestinationFallbackColors,
    discoverDisplayName,
    discoverGreeting,
    discoverPromptCountId,
    discoverRegionalPillLabel,
    DISCOVER_GREETINGS,
    formatDiscoverDestinationCue,
    formatDiscoverFeedBadge,
    formatDiscoverShelfStoryBadge,
    buildDiscoverCoverCandidates,
    loadDiscoverActivePlaces,
    loadDiscoverPromptCounts,
    resolveDiscoverDestinationHeadline,
    type DiscoverActivePlaces,
    type DiscoverDestination,
} from '../utils/discoverHomeRotation';

const POPULAR = [
    'Dublin', 'Cork', 'London', 'Paris', 'Berlin', 'New York', 'Tokyo', 'Sydney',
];
/** Pitch black through the hero; deep violet glow only in the bottom third. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

const AVATAR = ox(68);
const AVATAR_RING_COLOR = 'rgba(255, 255, 255, 0.22)';

function DiscoverPulseDot({ shelf }: { shelf?: boolean }) {
    const opacity = useRef(new Animated.Value(0.45)).current;
    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(opacity, {
                    toValue: 1,
                    duration: 900,
                    easing: Easing.inOut(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 0.35,
                    duration: 900,
                    easing: Easing.inOut(Easing.quad),
                    useNativeDriver: true,
                }),
            ]),
        );
        loop.start();
        return () => loop.stop();
    }, [opacity]);
    return (
        <Animated.View
            style={[shelf ? styles.shelfPulseDot : styles.promptPulseDot, { opacity }]}
        />
    );
}

function DiscoverDestinationShelfCard({
    destination,
    coverCandidates,
    headline,
    storyBadge,
    hero = false,
    onPress,
}: {
    destination: DiscoverDestination;
    coverCandidates: string[];
    headline?: string;
    storyBadge: string | null;
    hero?: boolean;
    onPress: () => void;
}) {
    const [coverIndex, setCoverIndex] = useState(0);
    const fallbackColors = discoverDestinationFallbackColors(destination.city);
    const activeCover = coverCandidates[coverIndex] || '';
    const showCover = Boolean(activeCover);
    const showHeadlineFallback = !showCover && Boolean(headline);
    const feedCue = `@${destination.city} feed`;

    useEffect(() => {
        setCoverIndex(0);
    }, [destination.city, coverCandidates.join('|')]);

    return (
        <TouchableOpacity
            style={hero ? styles.shelfCardHero : styles.shelfCard}
            onPress={onPress}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel={`Open ${destination.city} live feed`}
        >
            <LinearGradient
                colors={['#A78BFA', '#7C3AED', '#DB2777']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={hero ? styles.shelfCardRingHero : styles.shelfCardRing}
            >
                <View style={hero ? styles.shelfCardMediaHero : styles.shelfCardMedia}>
                    {showCover ? (
                        <Image
                            key={activeCover}
                            source={{ uri: activeCover }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                            onError={() => {
                                // Advance to next candidate; past the end → headline / gradient (no throw).
                                try {
                                    setCoverIndex((prev) =>
                                        prev + 1 < coverCandidates.length
                                            ? prev + 1
                                            : coverCandidates.length,
                                    );
                                } catch {
                                    setCoverIndex(coverCandidates.length);
                                }
                            }}
                        />
                    ) : showHeadlineFallback ? (
                        <LinearGradient
                            colors={['#120B28', '#1E1344', '#2E1065']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={[StyleSheet.absoluteFill, styles.shelfHeadlineFallback]}
                        >
                            <Text style={styles.shelfHeadlineKicker}>Latest post</Text>
                            <Text style={styles.shelfHeadlineText} numberOfLines={4}>
                                {headline}
                            </Text>
                        </LinearGradient>
                    ) : (
                        <LinearGradient
                            colors={fallbackColors}
                            start={{ x: 0.1, y: 0 }}
                            end={{ x: 0.9, y: 1 }}
                            style={StyleSheet.absoluteFill}
                        />
                    )}
                    <LinearGradient
                        colors={['transparent', 'rgba(8, 6, 18, 0.62)', 'rgba(4, 2, 12, 0.96)']}
                        locations={[0.12, 0.5, 1]}
                        style={styles.shelfCardScrim}
                    />
                    <View style={styles.shelfStoryBadge}>
                        <DiscoverPulseDot shelf />
                        <Text style={styles.shelfStoryBadgeText}>{storyBadge || 'news feed'}</Text>
                    </View>
                    <View style={styles.shelfCardCopy}>
                        <Text style={hero ? styles.shelfCardTitleHero : styles.shelfCardTitle} numberOfLines={1}>
                            {destination.city}
                        </Text>
                        <Text style={styles.shelfCardSubtitle} numberOfLines={1}>
                            {destination.country}
                        </Text>
                        <Text style={styles.shelfCardFeedCue} numberOfLines={1}>
                            ↪ {feedCue}
                        </Text>
                    </View>
                </View>
            </LinearGradient>
        </TouchableOpacity>
    );
}

export default function DiscoverScreen({ navigation }: any) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const [query, setQuery] = useState('');
    const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
    const [loading, setLoading] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [scopePicker, setScopePicker] = useState<LocationSuggestion | null>(null);
    const [hideSuggestions, setHideSuggestions] = useState(false);
    const [greetingIndex, setGreetingIndex] = useState(() => Math.floor(Math.random() * DISCOVER_GREETINGS.length));
    const [promptTick, setPromptTick] = useState(() => Math.floor(Math.random() * DISCOVER_GREETINGS.length));
    const [activePlaces, setActivePlaces] = useState<DiscoverActivePlaces>({
        cities: [],
        streets: [],
        neighborhoods: [],
        localSpots: [],
        sampleCounts: {},
    });
    const [promptCounts, setPromptCounts] = useState<Record<string, FeedCountRow>>({});
    const [promptCountsLoading, setPromptCountsLoading] = useState(false);
    const [destinationCounts, setDestinationCounts] = useState<Record<string, FeedCountRow>>({});
    const [destinationIndex, setDestinationIndex] = useState(0);
    const [launcherTrackWidth, setLauncherTrackWidth] = useState(0);
    const [searchModalOpen, setSearchModalOpen] = useState(false);
    const greetingIndexRef = useRef(greetingIndex);
    const promptTickRef = useRef(promptTick);
    const hasFocusedDiscover = useRef(false);
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const [liveDropCount, setLiveDropCount] = useState(0);
    const inputRef = useRef<TextInput>(null);
    const destinationScrollRef = useRef<ScrollView>(null);

    const popularResults = useMemo(
        () => POPULAR.filter((name) => name.toLowerCase().includes(query.toLowerCase())),
        [query],
    );

    const hasSearchQuery = query.trim().length > 0;
    const showSuggestionsPanel =
        searchModalOpen && query.trim().length >= 2 && !scopePicker && !hideSuggestions;
    const keyboardLayout = keyboardOpen;

    const displayName = discoverDisplayName(user?.handle, user?.name);
    const greetingLine = discoverGreeting(greetingIndex, displayName);
    const promptSuggestions = useMemo(
        () =>
            buildDiscoverPrompts(activePlaces, promptTick, {
                local: user?.local,
                regional: user?.regional,
                national: user?.national,
            }),
        [activePlaces, promptTick, user?.local, user?.regional, user?.national],
    );
    const destinations = useMemo(
        () => buildDiscoverDestinations(activePlaces, 6),
        [activePlaces],
    );
    const searchShelves = useMemo(
        () => buildDiscoverSearchShelves(activePlaces),
        [activePlaces],
    );

    useEffect(() => {
        let cancelled = false;
        setPromptCountsLoading(true);
        void loadDiscoverPromptCounts(promptSuggestions, activePlaces.sampleCounts).then((counts) => {
            if (cancelled) return;
            setPromptCounts(counts);
            setPromptCountsLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [promptSuggestions, activePlaces.sampleCounts]);

    useEffect(() => {
        let cancelled = false;
        const shelfPlaces = searchShelves.flatMap((row) => row.items);
        const uniquePlaces = new Map<string, string>();
        for (const item of [...destinations, ...shelfPlaces]) {
            uniquePlaces.set(item.city.toLowerCase(), item.city);
        }
        void loadDiscoverPromptCounts(
            [...uniquePlaces.values()].map((city) => ({
                city,
                label: city,
                icon: 'compass-outline' as const,
            })),
            activePlaces.sampleCounts,
        ).then((counts) => {
            if (!cancelled) setDestinationCounts(counts);
        });
        return () => {
            cancelled = true;
        };
    }, [destinations, searchShelves, activePlaces.sampleCounts]);

    useEffect(() => {
        setDestinationIndex(0);
        if (launcherTrackWidth > 0) {
            destinationScrollRef.current?.scrollTo({ x: 0, animated: false });
        }
    }, [destinations, launcherTrackWidth]);

    useEffect(() => {
        if (destinations.length <= 1 || launcherTrackWidth <= 0) return;
        const id = setInterval(() => {
            setDestinationIndex((prev) => {
                const next = (prev + 1) % destinations.length;
                destinationScrollRef.current?.scrollTo({
                    x: next * launcherTrackWidth,
                    animated: true,
                });
                return next;
            });
        }, 3200);
        return () => clearInterval(id);
    }, [destinations.length, launcherTrackWidth]);

    useFocusEffect(
        React.useCallback(() => {
            let cancelled = false;
            const returning = hasFocusedDiscover.current;
            hasFocusedDiscover.current = true;
            if (returning) {
                const nextGreeting = (greetingIndexRef.current + 1) % DISCOVER_GREETINGS.length;
                const nextTick = promptTickRef.current + 1;
                greetingIndexRef.current = nextGreeting;
                promptTickRef.current = nextTick;
                setGreetingIndex(nextGreeting);
                setPromptTick(nextTick);
            }
            void loadDiscoverActivePlaces().then((places) => {
                if (!cancelled) setActivePlaces(places);
            });
            return () => {
                cancelled = true;
            };
        }, []),
    );

    useEffect(() => {
        const showSub = Keyboard.addListener(
            Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
            () => setKeyboardOpen(true),
        );
        const hideSub = Keyboard.addListener(
            Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
            () => setKeyboardOpen(false),
        );
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    useEffect(() => {
        if (!scopePicker) return;
        inputRef.current?.blur();
        Keyboard.dismiss();
    }, [scopePicker]);

    useEffect(() => {
        const q = query.trim();
        if (q.length < PLACE_SEARCH_MIN_CHARS) {
            setSuggestions([]);
            setLoading(false);
            return;
        }
        // Paint local matches immediately so the dropdown never waits on network.
        setSuggestions(searchLocalGazetteer(q, 20, 'all'));
        const ctrl = new AbortController();
        const id = setTimeout(async () => {
            try {
                setLoading(true);
                const res = await searchLocations(q, 20, 'all', ctrl.signal);
                if (!ctrl.signal.aborted) setSuggestions(res);
            } catch (e) {
                if (!ctrl.signal.aborted && (e as Error)?.name !== 'AbortError') {
                    setSuggestions(searchLocalGazetteer(q, 20, 'all'));
                }
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
        }, PLACE_SEARCH_DEBOUNCE_MS);
        return () => {
            clearTimeout(id);
            ctrl.abort();
        };
    }, [query]);

    useEffect(() => {
        if (!user?.handle) return;
        const rooms = [user.local, user.regional, user.national]
            .map((loc) => (typeof loc === 'string' ? loc.trim() : ''))
            .filter((loc, i, all) => loc.length > 0 && all.indexOf(loc) === i)
            .map((location) => ({ location }));
        if (rooms.length === 0) return;
        const socket = connectSocket(user.handle);
        rooms.forEach((room) => joinLocationFeed(room));
        const seen = new Set<string>();
        const onNewFeedPost = (data: { post?: { id?: string } }) => {
            const id = data?.post?.id;
            if (!id || seen.has(String(id))) return;
            seen.add(String(id));
            setLiveDropCount((n) => n + 1);
        };
        socket?.on('newFeedPost', onNewFeedPost);
        const busSub = DeviceEventEmitter.addListener('newFeedPost', onNewFeedPost);
        return () => {
            socket?.off('newFeedPost', onNewFeedPost);
            busSub.remove();
            rooms.forEach((room) => leaveLocationFeed(room));
        };
    }, [user?.handle, user?.local, user?.regional, user?.national]);

    const openFeedSelection = (selection: PlaceFeedSelection) => {
        const filterType =
            selection.filterType === 'venue' || selection.filterType === 'landmark'
                ? selection.filterType
                : 'location';
        void recordVisitedFeedPlaceNative(selection.filter, selection.label);
        if (typeof writePendingLocationFeed === 'function') {
            void writePendingLocationFeed({
                filter: selection.filter,
                label: selection.label,
                scope: selection.scope,
                placeId: selection.placeId || null,
                filterType,
                parentFilter: selection.parentFilter || null,
            });
        } else {
            console.warn('writePendingLocationFeed is not defined');
        }
        // Discover is a root stack screen — "Home" lives under MainTabs → Feed.
        // Explicitly null out resetHomeFeedAt so a prior Home-tab reset doesn't
        // win the param merge and wipe this Discover/Local location.
        navigateMainTab(navigation, 'Home', {
            screen: 'Feed',
            params: {
                location: selection.filter,
                locationLabel: selection.label,
                locationScope: selection.scope,
                filterType,
                placeId: selection.placeId || undefined,
                parentFilter: selection.parentFilter || undefined,
                resetHomeFeedAt: null,
            },
        });
    };

    const dismissSuggestionList = () => {
        setHideSuggestions(true);
        setActiveIndex(-1);
        inputRef.current?.blur();
        Keyboard.dismiss();
    };

    const onSuggestionSelected = (suggestion: LocationSuggestion) => {
        dismissSuggestionList();
        if (getPlaceFeedPickerOptions(suggestion)) {
            setScopePicker(suggestion);
            return;
        }
        openFeedSelection(resolvePlaceFeedSelection(suggestion));
    };

    const selectPopularCity = (name: string) => {
        dismissSuggestionList();
        openFeedSelection(
            resolvePlaceFeedSelection({
                name,
                type: 'location',
                country: name,
                national: name,
                local: name,
                regional: name,
            }),
        );
    };

    const clearSearch = () => {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        inputRef.current?.blur();
        Keyboard.dismiss();
    };

    const openSearchModal = () => {
        setSearchModalOpen(true);
        setHideSuggestions(false);
    };

    const closeSearchModal = () => {
        clearSearch();
        setSearchModalOpen(false);
    };

    const onLauncherLayout = (event: LayoutChangeEvent) => {
        const width = Math.round(event.nativeEvent.layout.width);
        if (width > 0 && width !== launcherTrackWidth) setLauncherTrackWidth(width);
    };

    const chooseFromQuery = () => {
        const trimmed = query.trim();
        if (!trimmed) return;
        if (suggestions.length > 0) {
            const chosen = activeIndex >= 0 ? suggestions[activeIndex] : suggestions[0];
            if (chosen) onSuggestionSelected(chosen);
            return;
        }
        selectPopularCity(trimmed);
    };

    const openScopedFeed = (scope: 'local' | 'regional' | 'national', place: string) => {
        const name = place.trim();
        if (!name) return;
        setLiveDropCount(0);
        void (async () => {
            await clearPendingLocationFeed();
            navigateMainTab(navigation, 'Home', {
                screen: 'Feed',
                params: {
                    nativeHomeScope: scope,
                    location: null,
                    locationLabel: null,
                    locationScope: null,
                    filterType: null,
                    placeId: null,
                    resetHomeFeedAt: null,
                },
            });
        })();
    };

    const openFollowingFeed = () => {
        void (async () => {
            await clearPendingLocationFeed();
            navigateMainTab(navigation, 'Home', {
                screen: 'Feed',
                params: {
                    nativeHomeScope: 'following',
                    location: null,
                    locationLabel: null,
                    locationScope: null,
                    filterType: null,
                    placeId: null,
                    resetHomeFeedAt: null,
                },
            });
        })();
    };

    const nearbyPlace = (user?.local || 'Finglas').trim();
    const regionalPlace = (user?.regional || '').trim();
    const nationalPlace = (user?.national || '').trim();
    const scopePills = [
        { key: 'nearby', label: 'Nearby', place: nearbyPlace, scope: 'local' as const, icon: 'locate-outline' },
        {
            key: 'regional',
            label: discoverRegionalPillLabel(regionalPlace),
            place: regionalPlace,
            scope: 'regional' as const,
            icon: 'business-outline',
        },
        { key: 'national', label: nationalPlace || 'National', place: nationalPlace, scope: 'national' as const, icon: 'globe-outline' },
    ];

    const showApiRows = suggestions.length > 0;
    const showPopularFallback = !loading && suggestions.length === 0 && popularResults.length > 0;
    const showEmpty = !loading && suggestions.length === 0 && popularResults.length === 0;

    const avatarName = (user?.handle || user?.name || 'User').split('@')[0];

    const ui = (
        <View
            style={[
                styles.ui,
                keyboardLayout ? styles.uiKeyboard : null,
                { paddingBottom: Math.max(insets.bottom, 12) + 10 },
            ]}
            collapsable={false}
        >
            {!keyboardLayout ? (
                <View style={styles.hero}>
                    <View style={styles.heroAvatarWrap}>
                        <TouchableOpacity
                            onPress={() => navigatePassport(navigation, 'Home')}
                            accessibilityLabel="Open Passport"
                            style={styles.heroAvatar}
                        >
                            <Avatar
                                src={user?.avatarUrl}
                                name={avatarName}
                                handle={user?.handle}
                                size={AVATAR}
                                borderWidth={1.5}
                                ringColor={AVATAR_RING_COLOR}
                            />
                        </TouchableOpacity>
                    </View>
                    <Text style={styles.greetingText}>{greetingLine}</Text>
                </View>
            ) : (
                <View style={styles.heroSpacer} />
            )}

            <View style={styles.searchDock}>
                <View style={styles.promptList}>
                    {promptSuggestions.map((item) => {
                        const countId = discoverPromptCountId(item);
                        const badge =
                            promptCountsLoading
                                ? null
                                : formatDiscoverFeedBadge(promptCounts[countId]);
                        return (
                            <TouchableOpacity
                                key={item.city}
                                onPress={() => {
                                    if (item.action === 'following') {
                                        openFollowingFeed();
                                        return;
                                    }
                                    if (item.action === 'search') {
                                        openSearchModal();
                                        return;
                                    }
                                    selectPopularCity(item.city);
                                }}
                                style={styles.promptRow}
                                accessibilityLabel={
                                    badge ? `${item.label}. ${badge}` : item.label
                                }
                            >
                                <Icon name="return-down-forward-outline" size={ox(18)} color="#C4C7C5" />
                                <Icon name={item.icon} size={ox(18)} color="#C4C7C5" style={styles.listIcon} />
                                <Text style={styles.promptText} numberOfLines={1}>
                                    {item.label}
                                </Text>
                                {badge ? (
                                    <View style={styles.promptBadge} pointerEvents="none">
                                        <DiscoverPulseDot />
                                        <Text style={styles.promptBadgeText}>{badge}</Text>
                                    </View>
                                ) : null}
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {liveDropCount > 0 ? (
                    <TouchableOpacity
                        style={styles.liveDropBadge}
                        onPress={() => {
                            setLiveDropCount(0);
                            openScopedFeed('local', nearbyPlace);
                        }}
                        activeOpacity={0.88}
                        accessibilityLabel={`${liveDropCount} new drops nearby`}
                    >
                        <Icon name="sparkles-outline" size={ox(14)} color="#04110f" />
                        <Text style={styles.liveDropBadgeText}>
                            {liveDropCount === 1
                                ? '1 new drop nearby'
                                : `${liveDropCount} new drops nearby`}
                        </Text>
                    </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                    style={styles.searchPill}
                    onPress={openSearchModal}
                    activeOpacity={0.92}
                    accessibilityRole="button"
                    accessibilityLabel="Search places worldwide"
                >
                    <View
                        style={styles.launcherTrack}
                        onLayout={onLauncherLayout}
                        pointerEvents="none"
                    >
                        {launcherTrackWidth > 0 ? (
                            <ScrollView
                                ref={destinationScrollRef}
                                horizontal
                                pagingEnabled
                                scrollEnabled={false}
                                showsHorizontalScrollIndicator={false}
                                decelerationRate="fast"
                            >
                                {destinations.map((destination) => {
                                    const countId = `place:${destination.city.toLowerCase()}`;
                                    const cue = formatDiscoverDestinationCue(
                                        destination,
                                        destinationCounts[countId],
                                    );
                                    return (
                                        <View
                                            key={destination.city}
                                            style={[styles.launcherPage, { width: launcherTrackWidth }]}
                                            accessibilityElementsHidden
                                            importantForAccessibility="no-hide-descendants"
                                        >
                                            <Text style={styles.launcherCity} numberOfLines={1}>
                                                {destination.city}
                                            </Text>
                                            <Text style={styles.launcherCue} numberOfLines={1}>
                                                {cue}
                                            </Text>
                                        </View>
                                    );
                                })}
                            </ScrollView>
                        ) : null}
                        {destinations.length > 1 ? (
                            <View style={styles.launcherDots}>
                                {destinations.map((destination, index) => (
                                    <View
                                        key={`dot-${destination.city}`}
                                        style={[
                                            styles.launcherDot,
                                            index === destinationIndex ? styles.launcherDotActive : null,
                                        ]}
                                    />
                                ))}
                            </View>
                        ) : null}
                    </View>
                    <View style={styles.searchEndBtn} pointerEvents="none">
                        <Icon name="search-outline" size={ox(20)} color="#FFFFFF" />
                    </View>
                </TouchableOpacity>
            </View>
        </View>
    );

    return (
        <>
            {/* Page canvas only — black hero, soft violet glow behind the prompts. */}
            <LinearGradient
                colors={[...DISCOVER_CANVAS_COLORS]}
                locations={[...DISCOVER_CANVAS_LOCATIONS]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.root}
            >
                <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) + 32 }]}>
                    {scopePills.map((pill) => (
                        <TouchableOpacity
                            key={pill.key}
                            onPress={() => openScopedFeed(pill.scope, pill.place)}
                            style={styles.scopePill}
                            accessibilityLabel={`Open ${pill.label} feed`}
                        >
                            <Icon name="return-down-forward-outline" size={ox(18)} color="#C4C7C5" />
                            <Icon name={pill.icon} size={ox(18)} color="#C4C7C5" />
                            <Text style={styles.scopePillText} numberOfLines={1}>
                                {pill.label}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>
                <KeyboardAvoidingView
                    style={styles.flex}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    {ui}
                </KeyboardAvoidingView>
            </LinearGradient>

            <Modal
                visible={searchModalOpen}
                animationType="slide"
                transparent
                onRequestClose={closeSearchModal}
            >
                <KeyboardAvoidingView
                    style={styles.searchModalRoot}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    <TouchableOpacity
                        style={styles.searchModalBackdrop}
                        activeOpacity={1}
                        onPress={closeSearchModal}
                        accessibilityLabel="Close search"
                    />
                    <View style={styles.searchModalSheet}>
                        <View style={styles.searchModalHeader}>
                            <View style={styles.searchModalTitleBlock}>
                                <Text style={styles.searchModalTitle}>Explore location feeds</Text>
                                <Text style={styles.searchModalSubtitle}>
                                    Live local news & social feeds worldwide
                                </Text>
                            </View>
                            <TouchableOpacity onPress={closeSearchModal} accessibilityLabel="Close">
                                <Icon name="close" size={ox(22)} color="#C4C7C5" />
                            </TouchableOpacity>
                        </View>
                        <View style={styles.searchModalField}>
                            <TextInput
                                ref={inputRef}
                                value={query}
                                onChangeText={(text) => {
                                    setQuery(text);
                                    setActiveIndex(-1);
                                    setHideSuggestions(false);
                                }}
                                placeholder="Search any city, street, or venue feed…"
                                placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                style={styles.searchModalInput}
                                selectionColor={UCL_TEXT_ACTIVE}
                                onSubmitEditing={() => {
                                    chooseFromQuery();
                                    setSearchModalOpen(false);
                                    clearSearch();
                                }}
                                returnKeyType="search"
                                autoCorrect={false}
                                autoCapitalize="none"
                                underlineColorAndroid="transparent"
                            />
                            {hasSearchQuery ? (
                                <TouchableOpacity onPress={clearSearch} style={styles.clearBtn}>
                                    <Icon name="close" size={ox(16)} color={UCL_TEXT_PLACEHOLDER} />
                                </TouchableOpacity>
                            ) : null}
                            {loading ? <ActivityIndicator size="small" color={UCL_TEXT_ACTIVE} /> : null}
                            <View style={styles.searchEndBtn} pointerEvents="none">
                                <Icon name="search-outline" size={ox(20)} color="#FFFFFF" />
                            </View>
                        </View>
                        <ScrollView
                            keyboardShouldPersistTaps="always"
                            style={styles.searchModalResults}
                            contentContainerStyle={styles.searchModalResultsContent}
                        >
                            {loading && suggestions.length === 0 && popularResults.length === 0 ? (
                                <Text style={styles.suggestionEmpty}>Searching…</Text>
                            ) : null}
                            {showSuggestionsPanel && showEmpty ? (
                                <Text style={styles.suggestionEmpty}>
                                    No places found. Try another spelling.
                                </Text>
                            ) : null}
                            {showSuggestionsPanel && showApiRows
                                ? suggestions.slice(0, 8).map((s, idx) => {
                                      const primary = s.display_name || s.name.split(',')[0];
                                      return (
                                          <TouchableOpacity
                                              key={`api-${s.type}-${s.place_id || s.name}-${idx}`}
                                              onPress={() => {
                                                  onSuggestionSelected(s);
                                                  setSearchModalOpen(false);
                                                  clearSearch();
                                              }}
                                              style={styles.resultRow}
                                          >
                                              <Icon
                                                  name="location-outline"
                                                  size={ox(16)}
                                                  color={UCL_TEXT_PRIMARY}
                                                  style={styles.listIcon}
                                              />
                                              <View style={styles.resultCopy}>
                                                  <Text style={styles.resultPrimary}>{primary}</Text>
                                                  <Text style={styles.resultSecondary}>{s.name}</Text>
                                              </View>
                                          </TouchableOpacity>
                                      );
                                  })
                                : null}
                            {showSuggestionsPanel && showPopularFallback
                                ? popularResults.slice(0, 6).map((name) => (
                                      <TouchableOpacity
                                          key={name}
                                          onPress={() => {
                                              selectPopularCity(name);
                                              setSearchModalOpen(false);
                                              clearSearch();
                                          }}
                                          style={styles.resultRow}
                                      >
                                          <Icon
                                              name="location-outline"
                                              size={ox(16)}
                                              color={UCL_TEXT_PRIMARY}
                                              style={styles.listIcon}
                                          />
                                          <Text style={styles.resultPrimary}>{name}</Text>
                                      </TouchableOpacity>
                                  ))
                                : null}
                            {!hasSearchQuery ? (
                                <View style={styles.shelfBlock}>
                                    {searchShelves.map((row) => (
                                        <View key={row.id} style={styles.shelfSection}>
                                            <Text style={styles.shelfHeading}>{row.title}</Text>
                                            <ScrollView
                                                horizontal
                                                showsHorizontalScrollIndicator={false}
                                                nestedScrollEnabled
                                                keyboardShouldPersistTaps="always"
                                                contentContainerStyle={styles.shelfRow}
                                            >
                                                {row.items.map((destination) => {
                                                    const countId = `place:${destination.city.toLowerCase()}`;
                                                    const storyBadge = formatDiscoverShelfStoryBadge(
                                                        destination,
                                                        destinationCounts[countId],
                                                    );
                                                    const coverCandidates = buildDiscoverCoverCandidates(
                                                        destination.city,
                                                        activePlaces.covers,
                                                        destination.country,
                                                    );
                                                    const headline = resolveDiscoverDestinationHeadline(
                                                        destination.city,
                                                        activePlaces.headlines,
                                                        destination.country,
                                                    );
                                                    return (
                                                        <DiscoverDestinationShelfCard
                                                            key={`${row.id}-${destination.city}`}
                                                            destination={destination}
                                                            coverCandidates={coverCandidates}
                                                            headline={headline}
                                                            storyBadge={storyBadge}
                                                            hero={row.id === 'trending'}
                                                            onPress={() => {
                                                                selectPopularCity(destination.city);
                                                                setSearchModalOpen(false);
                                                                clearSearch();
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </ScrollView>
                                        </View>
                                    ))}
                                </View>
                            ) : null}
                        </ScrollView>
                    </View>
                </KeyboardAvoidingView>
            </Modal>

            <PlaceFeedScopePickerModal
                visible={!!scopePicker}
                suggestion={scopePicker}
                onClose={() => {
                    setHideSuggestions(false);
                    setScopePicker(null);
                }}
                onSelectScope={(scope) => {
                    if (!scopePicker) return;
                    openFeedSelection(resolvePlaceFeedSelection(scopePicker, scope));
                    setScopePicker(null);
                }}
            />
        </>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    ui: {
        flex: 1,
        paddingHorizontal: ox(20),
        justifyContent: 'space-between',
    },
    uiKeyboard: {
        justifyContent: 'flex-start',
    },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        minHeight: ox(44),
        paddingHorizontal: ox(20),
        flexShrink: 0,
    },
    scopePill: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
    },
    scopePillText: {
        flex: 1,
        minWidth: 0,
        color: '#D2D5DA',
        fontSize: ox(15),
        lineHeight: ox(20),
        fontWeight: '400',
    },
    hero: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingBottom: ox(36),
    },
    heroSpacer: {
        height: ox(8),
    },
    heroAvatarWrap: {
        width: AVATAR,
        height: AVATAR,
        marginBottom: ox(22),
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroAvatar: {
        width: AVATAR,
        height: AVATAR,
        alignItems: 'center',
        justifyContent: 'center',
    },
    greetingText: {
        color: '#E8EAED',
        fontSize: ox(28),
        lineHeight: ox(35),
        fontWeight: '400',
        letterSpacing: -0.4,
        textAlign: 'center',
        alignSelf: 'stretch',
        includeFontPadding: false,
    },
    searchDock: {
        width: '100%',
        maxWidth: 480,
        alignSelf: 'center',
        paddingBottom: ox(8),
    },
    promptList: {
        marginBottom: ox(22),
        paddingHorizontal: ox(2),
        gap: ox(20),
    },
    promptRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        paddingVertical: ox(2),
    },
    promptText: {
        flex: 1,
        minWidth: 0,
        color: '#C4C7C5',
        fontSize: ox(15),
        lineHeight: ox(21),
        fontWeight: '400',
        includeFontPadding: false,
    },
    promptBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(5),
        marginLeft: ox(4),
        paddingHorizontal: ox(7),
        paddingVertical: ox(3),
        borderRadius: ox(999),
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.55)',
    },
    promptPulseDot: {
        width: ox(7),
        height: ox(7),
        borderRadius: ox(4),
        backgroundColor: '#FFFFFF',
    },
    promptBadgeText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
        letterSpacing: 0.2,
        includeFontPadding: false,
    },
    resultsPanel: {
        borderRadius: ox(16),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(8, 18, 16, 0.88)',
        overflow: 'hidden',
        marginBottom: ox(10),
    },
    resultsPanelOpen: { maxHeight: 256 },
    resultsPanelKeyboard: { maxHeight: 180 },
    suggestionEmpty: {
        paddingHorizontal: ox(16),
        paddingVertical: ox(12),
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(14),
    },
    resultRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        paddingHorizontal: ox(16),
        paddingVertical: ox(12),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.06)',
    },
    resultCopy: { flex: 1, minWidth: 0 },
    listIcon: { marginRight: ox(6) },
    resultPrimary: { color: UCL_TEXT_PRIMARY, fontSize: ox(14), fontWeight: '600' },
    resultSecondary: { color: UCL_TEXT_SECONDARY, fontSize: ox(11), marginTop: ox(2) },
    liveDropBadge: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        marginBottom: ox(12),
        paddingHorizontal: ox(14),
        paddingVertical: ox(8),
        borderRadius: ox(999),
        backgroundColor: '#3D9B8F',
    },
    liveDropBadgeText: {
        color: '#04110f',
        fontSize: ox(13),
        fontWeight: '700',
    },
    searchPill: {
        width: '100%',
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: ox(30),
        backgroundColor: 'rgba(139, 92, 246, 0.08)',
        borderWidth: 1,
        borderColor: '#FFFFFF',
        paddingLeft: ox(16),
        paddingRight: ox(8),
        minHeight: ox(64),
    },
    searchEndBtn: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: ox(6),
        backgroundColor: 'rgba(255,255,255,0.10)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.35)',
    },
    launcherTrack: {
        flex: 1,
        minWidth: 0,
        height: ox(52),
        justifyContent: 'center',
    },
    launcherPage: {
        justifyContent: 'center',
        paddingRight: ox(8),
        paddingVertical: ox(2),
    },
    launcherCity: {
        color: '#FFFFFF',
        fontSize: ox(16),
        lineHeight: ox(20),
        fontWeight: '700',
        includeFontPadding: false,
    },
    launcherCue: {
        marginTop: ox(2),
        color: '#94A3B8',
        fontSize: ox(12),
        lineHeight: ox(15),
        fontWeight: '500',
        includeFontPadding: false,
    },
    launcherDots: {
        position: 'absolute',
        right: ox(4),
        bottom: ox(2),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
    },
    launcherDot: {
        width: ox(5),
        height: ox(5),
        borderRadius: ox(3),
        backgroundColor: 'rgba(255,255,255,0.22)',
    },
    launcherDotActive: {
        backgroundColor: 'rgba(255,255,255,0.85)',
        width: ox(7),
    },
    clearBtn: {
        width: ox(28),
        height: ox(28),
        borderRadius: ox(14),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: ox(4),
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    searchModalRoot: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    searchModalBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    searchModalSheet: {
        borderTopLeftRadius: ox(22),
        borderTopRightRadius: ox(22),
        borderWidth: 1,
        borderColor: 'rgba(216,180,254,0.16)',
        backgroundColor: '#0B0718',
        paddingHorizontal: ox(16),
        paddingTop: ox(14),
        paddingBottom: ox(22),
        maxHeight: '88%',
    },
    searchModalHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: ox(12),
        marginBottom: ox(12),
    },
    searchModalTitleBlock: {
        flex: 1,
        minWidth: 0,
        paddingRight: ox(8),
    },
    searchModalTitle: {
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '700',
    },
    searchModalSubtitle: {
        marginTop: ox(3),
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '600',
        lineHeight: ox(16),
    },
    searchModalField: {
        width: '100%',
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: ox(30),
        backgroundColor: 'rgba(139, 92, 246, 0.08)',
        borderWidth: 1,
        borderColor: '#FFFFFF',
        paddingLeft: ox(16),
        paddingRight: ox(8),
        minHeight: ox(64),
        marginBottom: ox(10),
    },
    searchModalInput: {
        flex: 1,
        minWidth: 0,
        color: '#FFFFFF',
        fontSize: ox(16),
        lineHeight: ox(20),
        fontWeight: '700',
        paddingVertical: 0,
        includeFontPadding: false,
        ...(Platform.OS === 'android' ? { textAlignVertical: 'center' as const } : null),
    },
    searchModalResults: {
        maxHeight: ox(560),
    },
    searchModalResultsContent: {
        paddingBottom: ox(16),
    },
    shelfBlock: {
        paddingTop: ox(2),
        paddingBottom: ox(18),
    },
    shelfSection: {
        marginTop: ox(10),
        marginBottom: ox(2),
    },
    shelfHeading: {
        marginBottom: ox(8),
        paddingHorizontal: ox(4),
        color: '#FFFFFF',
        fontSize: ox(18),
        lineHeight: ox(22),
        fontWeight: '700',
        letterSpacing: 0.15,
    },
    shelfRow: {
        paddingHorizontal: ox(2),
        paddingRight: ox(12),
        paddingBottom: ox(2),
        gap: ox(10),
    },
    shelfCard: {
        width: ox(122),
    },
    shelfCardHero: {
        width: ox(168),
    },
    shelfCardRing: {
        borderRadius: 18,
        padding: 1.5,
    },
    shelfCardRingHero: {
        borderRadius: 18,
        padding: 1.5,
    },
    shelfCardMedia: {
        width: '100%',
        height: ox(156),
        borderRadius: 16.5,
        overflow: 'hidden',
        backgroundColor: '#120B28',
    },
    shelfCardMediaHero: {
        width: '100%',
        height: ox(214),
        borderRadius: 16.5,
        overflow: 'hidden',
        backgroundColor: '#120B28',
    },
    shelfCardScrim: {
        ...StyleSheet.absoluteFill,
    },
    shelfHeadlineFallback: {
        paddingHorizontal: ox(10),
        paddingTop: ox(34),
        paddingBottom: ox(48),
        justifyContent: 'flex-start',
    },
    shelfHeadlineKicker: {
        color: 'rgba(196,181,253,0.85)',
        fontSize: ox(9),
        fontWeight: '700',
        letterSpacing: 0.4,
        textTransform: 'uppercase',
        marginBottom: ox(6),
    },
    shelfHeadlineText: {
        color: 'rgba(245,243,255,0.92)',
        fontSize: ox(11),
        lineHeight: ox(15),
        fontWeight: '600',
    },
    shelfStoryBadge: {
        position: 'absolute',
        top: ox(8),
        right: ox(8),
        maxWidth: ox(132),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(5),
        paddingHorizontal: ox(9),
        paddingVertical: ox(5),
        borderRadius: ox(999),
        backgroundColor: 'rgba(15, 10, 26, 0.82)',
        borderWidth: 1,
        borderColor: 'rgba(167, 139, 250, 0.45)',
    },
    shelfPulseDot: {
        width: ox(8),
        height: ox(8),
        borderRadius: ox(4),
        backgroundColor: '#34D399',
        shadowColor: '#A78BFA',
        shadowOpacity: 0.95,
        shadowRadius: 5,
        shadowOffset: { width: 0, height: 0 },
        elevation: 3,
    },
    shelfStoryBadgeText: {
        flexShrink: 1,
        color: 'rgba(245, 243, 255, 0.95)',
        fontSize: ox(10),
        fontWeight: '700',
        letterSpacing: 0.12,
        includeFontPadding: false,
    },
    shelfCardCopy: {
        position: 'absolute',
        left: ox(10),
        right: ox(10),
        bottom: ox(10),
    },
    shelfCardTitle: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
        includeFontPadding: false,
        textShadowColor: 'rgba(0,0,0,0.65)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 4,
    },
    shelfCardTitleHero: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '800',
        includeFontPadding: false,
        textShadowColor: 'rgba(0,0,0,0.65)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 4,
    },
    shelfCardSubtitle: {
        marginTop: ox(2),
        color: 'rgba(226, 232, 240, 0.92)',
        fontSize: ox(10),
        fontWeight: '500',
        includeFontPadding: false,
        textShadowColor: 'rgba(0,0,0,0.55)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 3,
    },
    shelfCardFeedCue: {
        marginTop: ox(4),
        color: '#DDD6FE',
        fontSize: ox(11),
        fontWeight: '700',
        includeFontPadding: false,
        textShadowColor: 'rgba(0,0,0,0.55)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 3,
    },
});
