import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    Pressable,
    ScrollView,
    ActivityIndicator,
    Keyboard,
    Platform,
    KeyboardAvoidingView,
    DeviceEventEmitter,
    Animated,
    Easing,
    Modal,
    Dimensions,
    type LayoutChangeEvent,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, {
    Easing as ReEasing,
    Extrapolation,
    clamp,
    interpolate,
    runOnJS,
    useAnimatedScrollHandler,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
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
import DiscoverLocationFeedsOrbit from '../components/DiscoverLocationFeedsOrbit.native';
import {
    UCL_TEXT_ACTIVE,
    UCL_TEXT_PLACEHOLDER,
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
    discoverDisplayName,
    discoverGreeting,
    discoverPromptCountId,
    discoverRegionalPillLabel,
    DISCOVER_GREETINGS,
    formatDiscoverDestinationCue,
    formatDiscoverFeedBadge,
    buildDiscoverCoverCandidates,
    loadDiscoverActivePlaces,
    loadDiscoverPromptCounts,
    type DiscoverActivePlaces,
} from '../utils/discoverHomeRotation';
import {
    discoverPlaceRowTone,
    discoverPlaceSubtitle,
    discoverSuggestionRowKind,
} from '../utils/discoverPlaceRow';

const POPULAR = [
    'Dublin', 'Cork', 'London', 'Paris', 'Berlin', 'New York', 'Tokyo', 'Sydney',
];
/** Pitch black through the hero; deep violet glow only in the bottom third. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

const AVATAR = ox(68);
const AVATAR_RING_COLOR = 'rgba(255, 255, 255, 0.22)';
/** Airbnb-style sheet: distance (px) that maps a full expand / collapse drag. */
const WHERE_EXPAND_DRAG_PX = 200;
const WHERE_COLLAPSE_DRAG_PX = 160;
const WHERE_EXPAND_THRESHOLD = 0.32;
const WHERE_COLLAPSE_THRESHOLD = 0.68;

function DiscoverPulseDot() {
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
    return <Animated.View style={[styles.promptPulseDot, { opacity }]} />;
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
    const [whereExpanded, setWhereExpanded] = useState(false);
    const whereExpandProgress = useSharedValue(0);
    const whereExpandedSv = useSharedValue(0);
    const whereScrollY = useSharedValue(0);
    const greetingIndexRef = useRef(greetingIndex);
    const promptTickRef = useRef(promptTick);
    const hasFocusedDiscover = useRef(false);
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const [liveDropCount, setLiveDropCount] = useState(0);
    const inputRef = useRef<TextInput>(null);
    const windowHeight = Dimensions.get('window').height;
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
        () =>
            buildDiscoverDestinations(activePlaces, 6, {
                local: user?.local,
                regional: user?.regional,
                national: user?.national,
            }),
        [activePlaces, user?.local, user?.regional, user?.national],
    );
    const orbitLocations = useMemo(
        () =>
            destinations.slice(0, 6).map((destination) => ({
                city: destination.city,
                country: destination.country,
                coverCandidates: buildDiscoverCoverCandidates(
                    destination.city,
                    activePlaces.covers,
                    destination.country,
                ),
            })),
        [activePlaces.covers, destinations],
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
        const uniquePlaces = new Map<string, string>();
        for (const item of destinations) {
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
    }, [destinations, activePlaces.sampleCounts]);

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
            (event) => {
                setKeyboardOpen(true);
                setKeyboardHeight(Math.max(0, event.endCoordinates?.height ?? 0));
            },
        );
        const hideSub = Keyboard.addListener(
            Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
            () => {
                setKeyboardOpen(false);
                setKeyboardHeight(0);
            },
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
        // Keep the previous list visible while debouncing — avoid local→API two-step flash.
        setLoading(true);
        const ctrl = new AbortController();
        const id = setTimeout(async () => {
            try {
                const res = await searchLocations(q, 20, 'all', ctrl.signal);
                if (ctrl.signal.aborted) return;
                if (res.length > 0) setSuggestions(res);
                else setSuggestions(searchLocalGazetteer(q, 20, 'all'));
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
        setWhereExpanded(false);
        whereExpandProgress.value = 0;
        setSearchModalOpen(true);
        setHideSuggestions(false);
    };

    const closeSearchModal = () => {
        clearSearch();
        setWhereExpanded(false);
        whereExpandedSv.value = 0;
        whereExpandProgress.value = 0;
        whereScrollY.value = 0;
        setSearchModalOpen(false);
    };

    /** Expand destinations list — never auto-open the soft keyboard. */
    const expandWhere = React.useCallback(() => {
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(true);
        whereExpandedSv.value = 1;
        whereExpandProgress.value = withTiming(1, {
            duration: 320,
            easing: ReEasing.out(ReEasing.cubic),
        });
    }, [whereExpandProgress, whereExpandedSv]);

    const collapseWhere = React.useCallback(() => {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(false);
        whereExpandedSv.value = 0;
        whereScrollY.value = 0;
        whereExpandProgress.value = withTiming(0, {
            duration: 280,
            easing: ReEasing.out(ReEasing.cubic),
        });
    }, [whereExpandProgress, whereExpandedSv, whereScrollY]);

    const snapExpandFromDrag = React.useCallback(() => {
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(true);
        whereExpandedSv.value = 1;
    }, [whereExpandedSv]);

    const snapCollapseFromDrag = React.useCallback(() => {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        inputRef.current?.blur();
        Keyboard.dismiss();
        setWhereExpanded(false);
        whereExpandedSv.value = 0;
        whereScrollY.value = 0;
    }, [whereExpandedSv, whereScrollY]);

    const whereScrollHandler = useAnimatedScrollHandler({
        onScroll: (event) => {
            whereScrollY.value = event.contentOffset.y;
            // Compact list: dragging up through content also expands (Airbnb-style).
            if (whereExpandedSv.value === 0 && event.contentOffset.y > 12) {
                whereExpandProgress.value = withTiming(1, {
                    duration: 280,
                    easing: ReEasing.out(ReEasing.cubic),
                });
                whereExpandedSv.value = 1;
                runOnJS(snapExpandFromDrag)();
            }
        },
    });

    const expandPanGesture = React.useMemo(
        () =>
            Gesture.Pan()
                .activeOffsetY([-12, 12])
                .onUpdate((event) => {
                    if (whereExpandedSv.value === 1) return;
                    if (event.translationY >= 0) {
                        whereExpandProgress.value = 0;
                        return;
                    }
                    whereExpandProgress.value = clamp(
                        -event.translationY / WHERE_EXPAND_DRAG_PX,
                        0,
                        1,
                    );
                })
                .onEnd((event) => {
                    if (whereExpandedSv.value === 1) return;
                    const shouldExpand =
                        whereExpandProgress.value >= WHERE_EXPAND_THRESHOLD || event.velocityY < -650;
                    if (shouldExpand) {
                        whereExpandProgress.value = withTiming(1, {
                            duration: 280,
                            easing: ReEasing.out(ReEasing.cubic),
                        });
                        whereExpandedSv.value = 1;
                        runOnJS(snapExpandFromDrag)();
                    } else {
                        whereExpandProgress.value = withTiming(0, {
                            duration: 220,
                            easing: ReEasing.out(ReEasing.cubic),
                        });
                    }
                }),
        [snapExpandFromDrag, whereExpandProgress, whereExpandedSv],
    );

    const collapsePanGesture = React.useMemo(
        () =>
            Gesture.Pan()
                .activeOffsetY(10)
                .failOffsetY(-14)
                .onUpdate((event) => {
                    if (whereExpandedSv.value !== 1) return;
                    // Only pull-to-collapse when the destinations list is at (or above) the top.
                    if (whereScrollY.value > 1) return;
                    if (event.translationY <= 0) {
                        whereExpandProgress.value = 1;
                        return;
                    }
                    whereExpandProgress.value = clamp(
                        1 - event.translationY / WHERE_COLLAPSE_DRAG_PX,
                        0,
                        1,
                    );
                })
                .onEnd((event) => {
                    if (whereExpandedSv.value !== 1) return;
                    if (whereScrollY.value > 1) {
                        whereExpandProgress.value = withTiming(1, { duration: 180 });
                        return;
                    }
                    const shouldCollapse =
                        whereExpandProgress.value <= WHERE_COLLAPSE_THRESHOLD || event.velocityY > 700;
                    if (shouldCollapse) {
                        whereExpandProgress.value = withTiming(0, {
                            duration: 280,
                            easing: ReEasing.out(ReEasing.cubic),
                        });
                        whereExpandedSv.value = 0;
                        runOnJS(snapCollapseFromDrag)();
                    } else {
                        whereExpandProgress.value = withTiming(1, {
                            duration: 220,
                            easing: ReEasing.out(ReEasing.cubic),
                        });
                    }
                }),
        [snapCollapseFromDrag, whereExpandProgress, whereExpandedSv, whereScrollY],
    );

    const whereSheetGesture = React.useMemo(
        () => Gesture.Simultaneous(expandPanGesture, collapsePanGesture),
        [collapsePanGesture, expandPanGesture],
    );

    const orbitCollapseStyle = useAnimatedStyle(() => ({
        opacity: interpolate(whereExpandProgress.value, [0, 0.55, 1], [1, 0.15, 0], Extrapolation.CLAMP),
        maxHeight: interpolate(whereExpandProgress.value, [0, 1], [420, 0], Extrapolation.CLAMP),
        marginBottom: 0,
        overflow: 'hidden' as const,
        transform: [
            {
                translateY: interpolate(whereExpandProgress.value, [0, 1], [0, -24], Extrapolation.CLAMP),
            },
            {
                scale: interpolate(whereExpandProgress.value, [0, 1], [1, 0.94], Extrapolation.CLAMP),
            },
        ],
    }));

    const whereCardExpandStyle = useAnimatedStyle(() => ({
        flexGrow: interpolate(whereExpandProgress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
        flexShrink: 1,
    }));

    const searchSheetAnimStyle = useAnimatedStyle(() => {
        const minRatio = interpolate(whereExpandProgress.value, [0, 1], [0.72, 0.92], Extrapolation.CLAMP);
        const maxRatio = interpolate(whereExpandProgress.value, [0, 1], [0.92, 0.96], Extrapolation.CLAMP);
        return {
            minHeight: windowHeight * minRatio,
            maxHeight: windowHeight * maxRatio,
            // Interactive pull reveals orbit: sheet eases down slightly while collapsing.
            transform: [
                {
                    translateY: interpolate(
                        whereExpandProgress.value,
                        [0, 1],
                        [0, 0],
                        Extrapolation.CLAMP,
                    ),
                },
            ],
        };
    });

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

    const nearbyPlace = (user?.local || '').trim();
    const regionalPlace = (user?.regional || '').trim();
    const nationalPlace = (user?.national || '').trim();
    const viewerHomeLabel = nearbyPlace || regionalPlace || nationalPlace || '';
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

    const quickPlaceRows = useMemo(
        () =>
            scopePills
                .filter((pill) => Boolean(pill.place))
                .map((pill) => ({
                    key: pill.key,
                    title: pill.label,
                    subtitle: discoverPlaceSubtitle({ kind: pill.key }),
                    tone: discoverPlaceRowTone(pill.key),
                    onPress: () => {
                        openScopedFeed(pill.scope, pill.place);
                        setSearchModalOpen(false);
                        clearSearch();
                    },
                })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [nearbyPlace, regionalPlace, nationalPlace],
    );

    const restingPlaceRows = useMemo(() => quickPlaceRows.slice(0, 3), [quickPlaceRows]);

    const expandedDestinationRows = useMemo(() => {
        const seen = new Set(quickPlaceRows.map((row) => row.title.toLowerCase()));
        const extras: Array<{
            key: string;
            title: string;
            subtitle: string;
            tone: ReturnType<typeof discoverPlaceRowTone>;
            onPress: () => void;
        }> = [];
        const pushCity = (name: string) => {
            const trimmed = name.trim();
            if (!trimmed) return;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            extras.push({
                key: `dest-${trimmed}`,
                title: trimmed,
                subtitle: discoverPlaceSubtitle({ kind: 'city' }),
                tone: discoverPlaceRowTone('city'),
                onPress: () => {
                    selectPopularCity(trimmed);
                    setSearchModalOpen(false);
                    clearSearch();
                },
            });
        };
        for (const destination of destinations) pushCity(destination.city);
        for (const city of POPULAR) pushCity(city);
        return [...quickPlaceRows, ...extras];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [quickPlaceRows, destinations]);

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

    const openOrbitLocation = (city: string) => {
        selectPopularCity(city);
        setSearchModalOpen(false);
        clearSearch();
    };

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
                {/*
                  Do not wrap the expanded sheet in KeyboardAvoidingView — that pans the
                  whole modal and shoves ← + the search field off the top edge. Pin the
                  expanded header and shrink only the destinations list above the keyboard.
                */}
                <GestureHandlerRootView
                    style={[
                        styles.searchModalRoot,
                        whereExpanded ? styles.searchModalRootExpanded : null,
                    ]}
                >
                    <TouchableOpacity
                        style={styles.searchModalBackdrop}
                        activeOpacity={1}
                        onPress={closeSearchModal}
                        accessibilityLabel="Close search"
                    />
                    <GestureDetector gesture={whereSheetGesture}>
                    <Reanimated.View
                        style={[
                            styles.searchModalSheet,
                            whereExpanded ? styles.searchModalSheetExpanded : null,
                            whereExpanded
                                ? {
                                      paddingTop: Math.max(insets.top, ox(10)),
                                      // Android adjustResize already shrinks the window; only
                                      // pad for the keyboard explicitly on iOS.
                                      paddingBottom:
                                          Platform.OS === 'ios'
                                              ? Math.max(keyboardHeight, insets.bottom, ox(12))
                                              : Math.max(insets.bottom, ox(12)),
                                  }
                                : searchSheetAnimStyle,
                        ]}
                    >
                        {!whereExpanded ? (
                            <View style={styles.searchModalHeader}>
                                <View style={styles.searchModalTitleBlock}>
                                    <Text style={styles.searchModalTitle}>Discover places</Text>
                                    <Text style={styles.searchModalSubtitle}>
                                        Browse live feeds or search a place
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={closeSearchModal} accessibilityLabel="Close">
                                    <Icon name="close" size={ox(22)} color="#FFFFFF" />
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <View style={styles.dragHandleRow} pointerEvents="none">
                                <View style={styles.dragHandle} />
                            </View>
                        )}

                        <Reanimated.View
                            style={orbitCollapseStyle}
                            pointerEvents={whereExpanded ? 'none' : 'auto'}
                        >
                            <DiscoverLocationFeedsOrbit
                                locations={orbitLocations}
                                onSelectLocation={openOrbitLocation}
                                onExplore={() => {
                                    const home = viewerHomeLabel || orbitLocations[0]?.city;
                                    if (home) openOrbitLocation(home);
                                }}
                                viewerAvatarUrl={user?.avatarUrl}
                                viewerName={avatarName}
                                viewerHandle={user?.handle}
                                viewerHomeLabel={viewerHomeLabel || avatarName}
                            />
                        </Reanimated.View>

                        <Reanimated.View style={[styles.searchCard, whereExpanded ? styles.searchCardExpanded : null, whereCardExpandStyle]}>
                            {whereExpanded ? (
                                <View style={[styles.expandedSearchHeader, styles.expandedSearchHeaderSticky]}>
                                    <TouchableOpacity
                                        onPress={collapseWhere}
                                        style={styles.expandedBackBtn}
                                        accessibilityLabel="Back"
                                    >
                                        <Icon name="arrow-back" size={ox(22)} color="#FFFFFF" />
                                    </TouchableOpacity>
                                    <View style={[styles.searchModalField, styles.expandedSearchField]}>
                                        <TextInput
                                            ref={inputRef}
                                            value={query}
                                            onChangeText={(text) => {
                                                setQuery(text);
                                                setActiveIndex(-1);
                                                setHideSuggestions(false);
                                            }}
                                            placeholder="Search city, street, or venue…"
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
                                            showSoftInputOnFocus
                                        />
                                        {hasSearchQuery ? (
                                            <TouchableOpacity onPress={clearSearch} style={styles.clearBtn}>
                                                <Icon name="close" size={ox(16)} color={UCL_TEXT_PLACEHOLDER} />
                                            </TouchableOpacity>
                                        ) : null}
                                        {loading ? <ActivityIndicator size="small" color={UCL_TEXT_ACTIVE} /> : null}
                                        <View style={styles.searchEndBtn} pointerEvents="none">
                                            <Icon name="search-outline" size={ox(18)} color="rgba(255,255,255,0.8)" />
                                        </View>
                                    </View>
                                </View>
                            ) : (
                                <>
                                    <Text style={styles.searchCardLabel}>Where / Which place?</Text>
                                    <Pressable
                                        onPress={expandWhere}
                                        style={styles.searchModalField}
                                        accessibilityRole="button"
                                        accessibilityLabel="Expand place search"
                                    >
                                        <View pointerEvents="none" style={styles.compactSearchFieldInner}>
                                            <Text
                                                style={[
                                                    styles.searchModalInput,
                                                    !query ? styles.compactSearchPlaceholder : null,
                                                ]}
                                                numberOfLines={1}
                                            >
                                                {query || 'Search city, street, or venue…'}
                                            </Text>
                                            <View style={styles.searchEndBtn}>
                                                <Icon name="search-outline" size={ox(18)} color="rgba(255,255,255,0.8)" />
                                            </View>
                                        </View>
                                    </Pressable>
                                </>
                            )}

                            <Reanimated.ScrollView
                                keyboardShouldPersistTaps="handled"
                                keyboardDismissMode="on-drag"
                                style={whereExpanded ? styles.expandedPlaceScroll : styles.restingPlaceScroll}
                                contentContainerStyle={[
                                    styles.searchModalResultsContent,
                                    whereExpanded && keyboardHeight > 0 && Platform.OS === 'android'
                                        ? { paddingBottom: ox(16) + Math.min(keyboardHeight, ox(24)) }
                                        : null,
                                ]}
                                onScroll={whereScrollHandler}
                                scrollEventThrottle={16}
                                showsVerticalScrollIndicator={whereExpanded}
                                bounces
                                overScrollMode="always"
                            >
                                {!whereExpanded
                                    ? restingPlaceRows.map((row, index) => (
                                          <TouchableOpacity
                                              key={row.key}
                                              onPress={row.onPress}
                                              style={[
                                                  styles.placeRow,
                                                  index === 0 ? styles.placeRowFirst : null,
                                              ]}
                                              accessibilityLabel={`${row.title}. ${row.subtitle}`}
                                          >
                                              <View style={styles.placeBadge}>
                                                  <Icon name={row.tone.icon} size={ox(18)} color="#FFFFFF" />
                                              </View>
                                              <View style={styles.resultCopy}>
                                                  <Text style={styles.placeTitle}>{row.title}</Text>
                                                  <Text style={styles.placeSubtitle}>{row.subtitle}</Text>
                                              </View>
                                              <Icon
                                                  name="chevron-forward"
                                                  size={ox(16)}
                                                  color="rgba(255,255,255,0.35)"
                                              />
                                          </TouchableOpacity>
                                      ))
                                    : null}

                                {whereExpanded && !hasSearchQuery
                                    ? expandedDestinationRows.map((row, index) => (
                                          <TouchableOpacity
                                              key={row.key}
                                              onPress={row.onPress}
                                              style={[
                                                  styles.placeRow,
                                                  index === 0 ? styles.placeRowFirst : null,
                                              ]}
                                              accessibilityLabel={`${row.title}. ${row.subtitle}`}
                                          >
                                              <View style={styles.placeBadge}>
                                                  <Icon name={row.tone.icon} size={ox(18)} color="#FFFFFF" />
                                              </View>
                                              <View style={styles.resultCopy}>
                                                  <Text style={styles.placeTitle}>{row.title}</Text>
                                                  <Text style={styles.placeSubtitle}>{row.subtitle}</Text>
                                              </View>
                                              <Icon
                                                  name="chevron-forward"
                                                  size={ox(16)}
                                                  color="rgba(255,255,255,0.35)"
                                              />
                                          </TouchableOpacity>
                                      ))
                                    : null}

                                {whereExpanded && loading && suggestions.length === 0 && popularResults.length === 0 ? (
                                    <Text style={styles.suggestionEmpty}>Searching…</Text>
                                ) : null}
                                {whereExpanded && showSuggestionsPanel && showEmpty ? (
                                    <Text style={styles.suggestionEmpty}>
                                        No places found. Try another spelling.
                                    </Text>
                                ) : null}
                                {whereExpanded && showSuggestionsPanel && showApiRows
                                    ? suggestions.slice(0, 8).map((s, idx) => {
                                          const primary = s.display_name || s.name.split(',')[0];
                                          const kind = discoverSuggestionRowKind(s.type);
                                          const tone = discoverPlaceRowTone(kind);
                                          return (
                                              <TouchableOpacity
                                                  key={`api-${s.type}-${s.place_id || s.name}-${idx}`}
                                                  onPress={() => {
                                                      onSuggestionSelected(s);
                                                      setSearchModalOpen(false);
                                                      clearSearch();
                                                  }}
                                                  style={styles.placeRow}
                                              >
                                                  <View style={styles.placeBadge}>
                                                      <Icon name={tone.icon} size={ox(18)} color="#FFFFFF" />
                                                  </View>
                                                  <View style={styles.resultCopy}>
                                                      <Text style={styles.placeTitle}>{primary}</Text>
                                                      <Text style={styles.placeSubtitle}>
                                                          {discoverPlaceSubtitle({
                                                              kind,
                                                              secondary: s.name,
                                                          })}
                                                      </Text>
                                                  </View>
                                              </TouchableOpacity>
                                          );
                                      })
                                    : null}
                                {whereExpanded && showSuggestionsPanel && showPopularFallback
                                    ? popularResults.slice(0, 6).map((name) => {
                                          const tone = discoverPlaceRowTone('city');
                                          return (
                                              <TouchableOpacity
                                                  key={name}
                                                  onPress={() => {
                                                      selectPopularCity(name);
                                                      setSearchModalOpen(false);
                                                      clearSearch();
                                                  }}
                                                  style={styles.placeRow}
                                              >
                                                  <View style={styles.placeBadge}>
                                                      <Icon name={tone.icon} size={ox(18)} color="#FFFFFF" />
                                                  </View>
                                                  <View style={styles.resultCopy}>
                                                      <Text style={styles.placeTitle}>{name}</Text>
                                                      <Text style={styles.placeSubtitle}>
                                                          {discoverPlaceSubtitle({ kind: 'city' })}
                                                      </Text>
                                                  </View>
                                              </TouchableOpacity>
                                          );
                                      })
                                    : null}
                            </Reanimated.ScrollView>
                        </Reanimated.View>
                    </Reanimated.View>
                    </GestureDetector>
                </GestureHandlerRootView>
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
    resultCopy: { flex: 1, minWidth: 0 },
    listIcon: { marginRight: ox(6) },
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
        width: ox(28),
        height: ox(28),
        borderRadius: ox(14),
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: ox(4),
        backgroundColor: 'transparent',
        borderWidth: 0,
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
    searchModalRootExpanded: {
        justifyContent: 'flex-start',
    },
    searchModalBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    searchModalSheet: {
        borderTopLeftRadius: ox(22),
        borderTopRightRadius: ox(22),
        borderWidth: 1,
        borderColor: '#FFFFFF',
        backgroundColor: '#000000',
        paddingHorizontal: ox(16),
        paddingTop: ox(14),
        paddingBottom: ox(22),
        maxHeight: '92%',
        minHeight: '72%',
        overflow: 'hidden',
    },
    searchModalSheetExpanded: {
        flex: 1,
        width: '100%',
        maxHeight: '100%',
        minHeight: 0,
        borderTopLeftRadius: 0,
        borderTopRightRadius: 0,
        borderWidth: 0,
    },
    expandedSearchHeaderSticky: {
        flexShrink: 0,
        zIndex: 2,
        backgroundColor: '#000000',
    },
    dragHandleRow: {
        alignItems: 'center',
        paddingBottom: ox(8),
        marginTop: ox(-4),
    },
    dragHandle: {
        width: ox(42),
        height: ox(4),
        borderRadius: ox(2),
        backgroundColor: 'rgba(255,255,255,0.35)',
    },
    compactSearchFieldInner: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        minWidth: 0,
    },
    compactSearchPlaceholder: {
        color: UCL_TEXT_PLACEHOLDER,
        fontWeight: '500',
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
    searchCard: {
        borderRadius: 0,
        borderWidth: 0,
        backgroundColor: 'transparent',
        paddingHorizontal: ox(2),
        paddingTop: ox(4),
        paddingBottom: ox(2),
        marginBottom: ox(4),
    },
    searchCardExpanded: {
        flex: 1,
        minHeight: 0,
        marginBottom: 0,
        paddingTop: ox(2),
    },
    searchCardLabel: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '800',
        marginBottom: ox(10),
        paddingHorizontal: ox(4),
    },
    expandedSearchHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        marginBottom: ox(8),
    },
    expandedBackBtn: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(167,139,250,0.35)',
        backgroundColor: 'rgba(18, 12, 32, 0.92)',
    },
    expandedSearchField: {
        flex: 1,
        marginBottom: 0,
    },
    restingPlaceScroll: {
        maxHeight: ox(168),
    },
    expandedPlaceScroll: {
        flex: 1,
        minHeight: 0,
    },
    searchModalField: {
        width: '100%',
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: ox(28),
        backgroundColor: 'rgba(18, 12, 32, 0.92)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(167,139,250,0.35)',
        paddingLeft: ox(16),
        paddingRight: ox(12),
        minHeight: ox(52),
        marginBottom: ox(4),
    },
    placeList: {
        paddingTop: ox(4),
        paddingBottom: ox(2),
    },
    placeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        paddingHorizontal: ox(4),
        paddingVertical: ox(12),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.12)',
    },
    placeRowFirst: {
        borderTopWidth: 0,
    },
    placeBadge: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(14),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(18, 12, 32, 0.92)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(167,139,250,0.28)',
    },
    placeTitle: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '700',
        includeFontPadding: false,
    },
    placeSubtitle: {
        marginTop: ox(2),
        color: 'rgba(255,255,255,0.72)',
        fontSize: ox(12),
        fontWeight: '500',
        includeFontPadding: false,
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
});
