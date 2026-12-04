import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    IoSearchOutline,
    IoBusinessOutline,
    IoClose,
    IoCompassOutline,
    IoGlobeOutline,
    IoLocateOutline,
    IoLocationOutline,
    IoPeopleOutline,
    IoPulseOutline,
    IoReturnDownForwardOutline,
    IoSparklesOutline,
} from 'react-icons/io5';
import { useAuth } from '../context/Auth';
import {
    PLACE_SEARCH_DEBOUNCE_MS,
    PLACE_SEARCH_MIN_CHARS,
    searchLocations,
    searchLocalGazetteer,
    type LocationSuggestion,
} from '../api/locations';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import Avatar from '../components/Avatar';
import { getPlaceFeedPickerOptions, resolvePlaceFeedSelection, type PlaceFeedSelection } from '../utils/pickPlaceFeedScope';
import { parsedPlaceFeedFromSuggestion } from '../utils/placeFeedLevels';
import { connectSocket, joinLocationFeed, leaveLocationFeed } from '../services/socketio';
import type { FeedCountRow } from '../api/client';
import { recordVisitedFeedPlace } from '../utils/visitedFeedPlaces';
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
    type DiscoverPromptIcon,
} from '../utils/discoverHomeRotation';

const POPULAR = [
    'Dublin', 'Cork', 'London', 'Paris', 'Berlin', 'New York', 'Tokyo', 'Sydney',
];

const KEYBOARD_OPEN_THRESHOLD_PX = 100;

const PROMPT_ICONS: Record<DiscoverPromptIcon, typeof IoCompassOutline> = {
    'compass-outline': IoCompassOutline,
    'pulse-outline': IoPulseOutline,
    'location-outline': IoLocationOutline,
    'people-outline': IoPeopleOutline,
};

const CANVAS_STYLE: React.CSSProperties = {
    backgroundColor: '#000000',
    backgroundImage: 'linear-gradient(180deg, #000000 0%, #060609 65%, #140D2E 84%, #1E1344 100%)',
};

function DiscoverDestinationShelfCard({
    destination,
    coverCandidates,
    headline,
    storyBadge,
    hero = false,
    onClick,
}: {
    destination: DiscoverDestination;
    coverCandidates: string[];
    headline?: string;
    storyBadge: string | null;
    hero?: boolean;
    onClick: () => void;
}) {
    const [coverIndex, setCoverIndex] = React.useState(0);
    const fallbackColors = discoverDestinationFallbackColors(destination.city);
    const activeCover = coverCandidates[coverIndex] || '';
    const showCover = Boolean(activeCover);
    const showHeadlineFallback = !showCover && Boolean(headline);
    const feedCue = `@${destination.city} feed`;

    React.useEffect(() => {
        setCoverIndex(0);
    }, [destination.city, coverCandidates.join('|')]);

    return (
        <button
            type="button"
            onClick={onClick}
            className={`shrink-0 rounded-[18px] p-[1.5px] text-left ${
                hero ? 'w-[168px]' : 'w-[122px]'
            }`}
            style={{
                backgroundImage: 'linear-gradient(135deg, #A78BFA, #7C3AED, #DB2777)',
            }}
            aria-label={`Open ${destination.city} live feed`}
        >
            <span
                className={`relative block overflow-hidden rounded-[16.5px] ${
                    hero ? 'h-[214px]' : 'h-[156px]'
                }`}
                style={{
                    backgroundImage: showCover || showHeadlineFallback
                        ? undefined
                        : `linear-gradient(145deg, ${fallbackColors[0]}, ${fallbackColors[1]})`,
                    backgroundColor: '#120B28',
                }}
            >
                {showCover ? (
                    <img
                        key={activeCover}
                        src={activeCover}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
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
                    <span
                        className="absolute inset-0 px-2.5 pb-12 pt-8"
                        style={{
                            backgroundImage: 'linear-gradient(145deg, #120B28, #1E1344, #2E1065)',
                        }}
                    >
                        <span className="mb-1.5 block text-[9px] font-bold uppercase tracking-wide text-[rgba(196,181,253,0.85)]">
                            Latest post
                        </span>
                        <span className="block text-[11px] font-semibold leading-[15px] text-[rgba(245,243,255,0.92)]">
                            {headline}
                        </span>
                    </span>
                ) : null}
                <span
                    className="absolute inset-0"
                    style={{
                        backgroundImage:
                            'linear-gradient(180deg, transparent 12%, rgba(8,6,18,0.62) 50%, rgba(4,2,12,0.96) 100%)',
                    }}
                />
                <span className="absolute right-2 top-2 flex max-w-[132px] items-center gap-1.5 rounded-full border border-[rgba(167,139,250,0.45)] bg-[rgba(15,10,26,0.82)] px-2.5 py-1 text-[10px] font-bold tracking-wide text-[rgba(245,243,255,0.95)]">
                    <span className="discover-shelf-pulse-dot h-2 w-2 shrink-0 rounded-full bg-[#34D399] shadow-[0_0_8px_rgba(167,139,250,0.95)]" />
                    <span className="truncate">{storyBadge || 'news feed'}</span>
                </span>
                <span className="absolute bottom-2.5 left-2.5 right-2.5">
                    <span
                        className={`block truncate font-bold text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.65)] ${
                            hero ? 'text-[15px] font-extrabold' : 'text-[13px]'
                        }`}
                    >
                        {destination.city}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] font-medium text-slate-200/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.55)]">
                        {destination.country}
                    </span>
                    <span className="mt-1 block truncate text-[11px] font-bold text-[#DDD6FE] [text-shadow:0_1px_3px_rgba(0,0,0,0.55)]">
                        ↪ {feedCue}
                    </span>
                </span>
            </span>
        </button>
    );
}

export default function DiscoverPage() {
    const navigate = useNavigate();
    const routeLocation = useLocation();
    const { user } = useAuth();
    const [query, setQuery] = React.useState('');
    const [suggestions, setSuggestions] = React.useState<LocationSuggestion[]>([]);
    const [loading, setLoading] = React.useState(false);
    const [activeIndex, setActiveIndex] = React.useState(-1);
    const [scopePicker, setScopePicker] = React.useState<LocationSuggestion | null>(null);
    const [hideSuggestions, setHideSuggestions] = React.useState(false);
    const [keyboardOpen, setKeyboardOpen] = React.useState(false);
    const [liveDropCount, setLiveDropCount] = React.useState(0);
    const [greetingIndex, setGreetingIndex] = React.useState(() => Math.floor(Math.random() * DISCOVER_GREETINGS.length));
    const [promptTick, setPromptTick] = React.useState(() => Math.floor(Math.random() * DISCOVER_GREETINGS.length));
    const [activePlaces, setActivePlaces] = React.useState<DiscoverActivePlaces>({
        cities: [],
        streets: [],
        neighborhoods: [],
        localSpots: [],
        sampleCounts: {},
    });
    const [promptCounts, setPromptCounts] = React.useState<Record<string, FeedCountRow>>({});
    const [promptCountsLoading, setPromptCountsLoading] = React.useState(false);
    const [destinationCounts, setDestinationCounts] = React.useState<Record<string, FeedCountRow>>({});
    const [destinationIndex, setDestinationIndex] = React.useState(0);
    const [searchModalOpen, setSearchModalOpen] = React.useState(false);
    const greetingIndexRef = React.useRef(greetingIndex);
    const promptTickRef = React.useRef(promptTick);
    const hasOpenedDiscover = React.useRef(false);
    const destinationScrollRef = React.useRef<HTMLDivElement>(null);
    const [visibleViewport, setVisibleViewport] = React.useState(() => ({
        top: 0,
        height: typeof window !== 'undefined' ? window.innerHeight : 800,
    }));
    const searchInputRef = React.useRef<HTMLInputElement>(null);

    const popularResults = React.useMemo(
        () => POPULAR.filter((name) => name.toLowerCase().includes(query.toLowerCase())),
        [query],
    );

    const hasSearchQuery = query.trim().length > 0;
    const showSuggestionsPanel =
        searchModalOpen && query.trim().length >= 2 && !scopePicker && !hideSuggestions;
    const displayName = discoverDisplayName(user?.handle, user?.name);
    const greetingLine = discoverGreeting(greetingIndex, displayName);
    const promptSuggestions = React.useMemo(
        () =>
            buildDiscoverPrompts(activePlaces, promptTick, {
                local: user?.local,
                regional: user?.regional,
                national: user?.national,
            }),
        [activePlaces, promptTick, user?.local, user?.regional, user?.national],
    );
    const destinations = React.useMemo(
        () => buildDiscoverDestinations(activePlaces, 6),
        [activePlaces],
    );
    const searchShelves = React.useMemo(
        () => buildDiscoverSearchShelves(activePlaces),
        [activePlaces],
    );

    React.useEffect(() => {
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

    React.useEffect(() => {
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

    React.useEffect(() => {
        setDestinationIndex(0);
        if (destinationScrollRef.current) destinationScrollRef.current.scrollLeft = 0;
    }, [destinations]);

    React.useEffect(() => {
        if (destinations.length <= 1) return;
        const id = window.setInterval(() => {
            setDestinationIndex((prev) => {
                const next = (prev + 1) % destinations.length;
                const el = destinationScrollRef.current;
                if (el) {
                    const width = el.clientWidth || 1;
                    el.scrollTo({ left: next * width, behavior: 'smooth' });
                }
                return next;
            });
        }, 3200);
        return () => window.clearInterval(id);
    }, [destinations.length]);

    const avatarName = (user?.handle || user?.name || 'User').split('@')[0];
    const avatarSrc = user?.avatarUrl ? rewriteMediaUrlForClient(user.avatarUrl) : undefined;

    const showApiRows = suggestions.length > 0;
    const showPopularFallback = !loading && suggestions.length === 0 && popularResults.length > 0;
    const showEmpty = !loading && suggestions.length === 0 && popularResults.length === 0;

    React.useEffect(() => {
        let cancelled = false;
        const returning = hasOpenedDiscover.current;
        hasOpenedDiscover.current = true;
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
    }, [routeLocation.key]);

    React.useEffect(() => {
        const vv = window.visualViewport;
        if (!vv) return;
        const syncViewport = () => {
            const gap = window.innerHeight - vv.height;
            setKeyboardOpen(gap > KEYBOARD_OPEN_THRESHOLD_PX);
            setVisibleViewport({ top: vv.offsetTop, height: vv.height });
        };
        syncViewport();
        vv.addEventListener('resize', syncViewport);
        vv.addEventListener('scroll', syncViewport);
        window.addEventListener('resize', syncViewport);
        return () => {
            vv.removeEventListener('resize', syncViewport);
            vv.removeEventListener('scroll', syncViewport);
            window.removeEventListener('resize', syncViewport);
        };
    }, []);

    React.useEffect(() => {
        if (!scopePicker) return;
        searchInputRef.current?.blur();
    }, [scopePicker]);

    React.useEffect(() => {
        const q = query.trim();
        if (q.length < PLACE_SEARCH_MIN_CHARS) {
            setSuggestions([]);
            setLoading(false);
            return;
        }
        setSuggestions(searchLocalGazetteer(q, 20, 'all'));
        const ctrl = new AbortController();
        const id = window.setTimeout(async () => {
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
            window.clearTimeout(id);
            ctrl.abort();
        };
    }, [query]);

    React.useEffect(() => {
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
        const onWindowPost = (event: Event) => {
            onNewFeedPost((event as CustomEvent<{ post?: { id?: string } }>).detail || {});
        };
        socket?.on('newFeedPost', onNewFeedPost);
        window.addEventListener('newFeedPost', onWindowPost);
        return () => {
            socket?.off('newFeedPost', onNewFeedPost);
            window.removeEventListener('newFeedPost', onWindowPost);
            rooms.forEach((room) => leaveLocationFeed(room));
        };
    }, [user?.handle, user?.local, user?.regional, user?.national]);

    function applyFeedSelection(selection: PlaceFeedSelection) {
        const filterType =
            selection.filterType === 'venue' || selection.filterType === 'landmark'
                ? selection.filterType
                : 'location';
        recordVisitedFeedPlace(selection.filter, selection.label);
        try {
            sessionStorage.setItem('pendingLocation', selection.filter);
            sessionStorage.setItem('pendingLocationLabel', selection.label);
            sessionStorage.setItem('pendingLocationScope', selection.scope);
            sessionStorage.setItem('pendingFilterType', filterType);
            if (selection.parentFilter) {
                sessionStorage.setItem('pendingParentFilter', selection.parentFilter);
            } else {
                sessionStorage.removeItem('pendingParentFilter');
            }
            if (selection.placeId) {
                sessionStorage.setItem('pendingLocationPlaceId', selection.placeId);
            } else {
                sessionStorage.removeItem('pendingLocationPlaceId');
            }
            window.dispatchEvent(
                new CustomEvent('locationChange', {
                    detail: {
                        location: selection.filter,
                        locationLabel: selection.label,
                        locationScope: selection.scope,
                        placeId: selection.placeId ?? null,
                        filterType,
                        parentFilter: selection.parentFilter ?? null,
                    },
                }),
            );
        } catch {
            /* ignore */
        }
        const params = new URLSearchParams({
            location: selection.filter,
            label: selection.label,
            scope: selection.scope,
        });
        if (selection.placeId) params.set('place_id', selection.placeId);
        if (filterType !== 'location') params.set('type', filterType);
        if (selection.parentFilter) params.set('parent', selection.parentFilter);
        navigate(`/feed?${params.toString()}`);
    }

    function openScopedFeed(scope: 'local' | 'regional' | 'national', place: string) {
        const name = place.trim();
        if (!name) return;
        setLiveDropCount(0);
        try {
            sessionStorage.removeItem('pendingLocation');
            sessionStorage.removeItem('pendingLocationLabel');
            sessionStorage.removeItem('pendingLocationScope');
            sessionStorage.removeItem('pendingLocationPlaceId');
            sessionStorage.removeItem('pendingFilterType');
            sessionStorage.removeItem('pendingParentFilter');
        } catch {
            /* ignore */
        }
        navigate(`/feed?home=${scope}`);
    }

    function openFollowingFeed() {
        try {
            sessionStorage.removeItem('pendingLocation');
            sessionStorage.removeItem('pendingLocationLabel');
            sessionStorage.removeItem('pendingLocationScope');
            sessionStorage.removeItem('pendingLocationPlaceId');
            sessionStorage.removeItem('pendingFilterType');
        } catch {
            /* ignore */
        }
        navigate('/feed');
        window.dispatchEvent(new CustomEvent('setFollowingTab'));
    }

    const nearbyPlace = (user?.local || 'Finglas').trim();
    const regionalPlace = (user?.regional || '').trim();
    const nationalPlace = (user?.national || '').trim();
    const scopePills = [
        { key: 'nearby', label: 'Nearby', place: nearbyPlace, scope: 'local' as const, Icon: IoLocateOutline },
        {
            key: 'regional',
            label: discoverRegionalPillLabel(regionalPlace),
            place: regionalPlace,
            scope: 'regional' as const,
            Icon: IoBusinessOutline,
        },
        { key: 'national', label: nationalPlace || 'National', place: nationalPlace, scope: 'national' as const, Icon: IoGlobeOutline },
    ];

    function dismissSuggestionList() {
        setHideSuggestions(true);
        setActiveIndex(-1);
        searchInputRef.current?.blur();
    }

    function onSuggestionSelected(suggestion: LocationSuggestion) {
        dismissSuggestionList();
        if (getPlaceFeedPickerOptions(suggestion)) {
            setScopePicker(suggestion);
            return;
        }
        applyFeedSelection(resolvePlaceFeedSelection(suggestion));
    }

    function selectPopularCity(name: string) {
        dismissSuggestionList();
        applyFeedSelection(
            resolvePlaceFeedSelection({
                name,
                type: 'location',
                country: name,
                national: name,
                local: name,
                regional: name,
            }),
        );
    }

    function clearSearch() {
        setQuery('');
        setSuggestions([]);
        setActiveIndex(-1);
        setHideSuggestions(false);
        searchInputRef.current?.blur();
    }

    function openSearchModal() {
        setSearchModalOpen(true);
        setHideSuggestions(false);
    }

    function closeSearchModal() {
        clearSearch();
        setSearchModalOpen(false);
    }

    function chooseFromQuery() {
        const trimmed = query.trim();
        if (!trimmed) return;
        if (suggestions.length > 0) {
            const chosen = activeIndex >= 0 ? suggestions[activeIndex] : suggestions[0];
            if (chosen) onSuggestionSelected(chosen);
            setSearchModalOpen(false);
            clearSearch();
            return;
        }
        selectPopularCity(trimmed);
        setSearchModalOpen(false);
        clearSearch();
    }

    const shellStyle: React.CSSProperties = keyboardOpen
        ? { ...CANVAS_STYLE, marginTop: visibleViewport.top, height: visibleViewport.height }
        : CANVAS_STYLE;

    return (
        <div className="relative flex h-full min-h-0 flex-col overflow-hidden" style={shellStyle}>
            <style>{`
                @keyframes discover-pulse-dot {
                    0%, 100% { opacity: 0.35; }
                    50% { opacity: 1; }
                }
                .discover-pulse-dot {
                    animation: discover-pulse-dot 1.8s ease-in-out infinite;
                }
                .discover-shelf-pulse-dot {
                    animation: discover-pulse-dot 1.8s ease-in-out infinite;
                }
            `}</style>
            <div
                className={`flex min-h-0 flex-1 flex-col px-5 ${keyboardOpen ? 'justify-start' : 'justify-between'}`}
                style={{ paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 10px))' }}
            >
                <div className="flex min-h-11 shrink-0 items-center gap-2 pt-10">
                    {scopePills.map((pill) => (
                        <button
                            key={pill.key}
                            type="button"
                            onClick={() => openScopedFeed(pill.scope, pill.place)}
                            className="flex min-w-0 flex-1 items-center gap-1 text-left"
                            aria-label={`Open ${pill.label} feed`}
                        >
                            <IoReturnDownForwardOutline size={18} className="shrink-0 text-[#C4C7C5]" />
                            <pill.Icon size={18} className="shrink-0 text-[#C4C7C5]" />
                            <span className="truncate text-[15px] font-normal leading-5 text-[#D2D5DA]">{pill.label}</span>
                        </button>
                    ))}
                </div>

                {keyboardOpen ? (
                    <div className="h-2 shrink-0" />
                ) : (
                    <div className="flex flex-1 flex-col items-center justify-center pb-9">
                        <button
                            type="button"
                            onClick={() => navigate('/profile')}
                            className="mb-[22px] flex h-[68px] w-[68px] items-center justify-center rounded-full"
                            style={{ boxShadow: 'inset 0 0 0 1.5px rgba(255, 255, 255, 0.22)' }}
                            aria-label="Open Passport"
                        >
                            <Avatar src={avatarSrc} name={avatarName} handle={user?.handle} size={68} hideBorder />
                        </button>
                        <p className="w-full text-center text-[28px] font-normal leading-[35px] tracking-[-0.4px] text-[#E8EAED]">
                            {greetingLine}
                        </p>
                    </div>
                )}

                <div className="mx-auto w-full max-w-[480px] shrink-0 pb-2">
                    <div className="mb-[22px] flex flex-col gap-5 px-0.5">
                        {promptSuggestions.map((item) => {
                            const countId = discoverPromptCountId(item);
                            const badge =
                                promptCountsLoading
                                    ? null
                                    : formatDiscoverFeedBadge(promptCounts[countId]);
                            return (
                                <button
                                    key={item.city}
                                    type="button"
                                    onClick={() => {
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
                                    className="flex items-center gap-2.5 py-0.5 text-left"
                                    aria-label={badge ? `${item.label}. ${badge}` : item.label}
                                >
                                    <IoReturnDownForwardOutline size={18} className="shrink-0 text-[#C4C7C5]" />
                                    {React.createElement(PROMPT_ICONS[item.icon], { size: 18, className: 'shrink-0 text-[#C4C7C5]' })}
                                    <span className="min-w-0 flex-1 truncate text-[15px] font-normal leading-[21px] text-[#C4C7C5]">
                                        {item.label}
                                    </span>
                                    {badge ? (
                                        <span className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full border border-white/55 bg-white/[0.08] px-2 py-0.5">
                                            <span
                                                className="discover-pulse-dot h-1.5 w-1.5 rounded-full bg-white"
                                                aria-hidden
                                            />
                                            <span className="text-xs font-bold tracking-wide text-white">
                                                {badge}
                                            </span>
                                        </span>
                                    ) : null}
                                </button>
                            );
                        })}
                    </div>

                    {liveDropCount > 0 ? (
                        <button
                            type="button"
                            onClick={() => {
                                setLiveDropCount(0);
                                openScopedFeed('local', nearbyPlace);
                            }}
                            className="mx-auto mb-3 flex items-center gap-1.5 rounded-full bg-[#3D9B8F] px-3.5 py-2 text-[13px] font-bold text-[#04110f]"
                            aria-label={`${liveDropCount} new drops nearby`}
                        >
                            <IoSparklesOutline size={14} />
                            {liveDropCount === 1 ? '1 new drop nearby' : `${liveDropCount} new drops nearby`}
                        </button>
                    ) : null}

                    <button
                        type="button"
                        onClick={openSearchModal}
                        className="flex min-h-[64px] w-full min-w-0 items-center rounded-[30px] border border-white bg-[rgba(139,92,246,0.08)] pl-4 pr-2 text-left"
                        aria-label="Search places worldwide"
                    >
                        <div className="pointer-events-none relative min-w-0 flex-1" aria-hidden>
                            <div
                                ref={destinationScrollRef}
                                className="flex snap-x snap-mandatory overflow-hidden"
                            >
                                {destinations.map((destination) => {
                                    const countId = `place:${destination.city.toLowerCase()}`;
                                    const cue = formatDiscoverDestinationCue(
                                        destination,
                                        destinationCounts[countId],
                                    );
                                    return (
                                        <div
                                            key={destination.city}
                                            className="w-full shrink-0 snap-start py-1 pr-2"
                                        >
                                            <span className="block truncate text-base font-bold leading-5 text-white">
                                                {destination.city}
                                            </span>
                                            <span className="mt-0.5 block truncate text-xs font-medium leading-[15px] text-[#94A3B8]">
                                                {cue}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                            {destinations.length > 1 ? (
                                <div className="absolute bottom-0.5 right-1 flex items-center gap-1">
                                    {destinations.map((destination, index) => (
                                        <span
                                            key={`dot-${destination.city}`}
                                            className={`h-1.5 rounded-full ${
                                                index === destinationIndex
                                                    ? 'w-2 bg-white/85'
                                                    : 'w-1.5 bg-white/20'
                                            }`}
                                        />
                                    ))}
                                </div>
                            ) : null}
                        </div>
                        <span className="ml-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/35 bg-white/[0.10] text-white">
                            <IoSearchOutline size={20} />
                        </span>
                    </button>
                </div>
            </div>

            {searchModalOpen ? (
                <div
                    className="fixed inset-0 z-[55] flex items-end justify-center"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="discover-search-title"
                >
                    <button
                        type="button"
                        aria-label="Close search"
                        className="absolute inset-0 bg-black/72"
                        onClick={closeSearchModal}
                    />
                    <div
                        className="relative z-[1] w-full max-w-[480px] overflow-hidden rounded-t-[22px] border border-[rgba(216,180,254,0.16)] bg-[#0B0718] px-4 pb-5 pt-3.5"
                        style={{ maxHeight: '88vh' }}
                    >
                        <div className="mb-3 flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 pr-2">
                                <h2 id="discover-search-title" className="text-[17px] font-bold text-white">
                                    Explore location feeds
                                </h2>
                                <p className="mt-0.5 text-xs font-semibold leading-4 text-white">
                                    Live local news & social feeds worldwide
                                </p>
                            </div>
                            <button type="button" onClick={closeSearchModal} aria-label="Close" className="text-[#C4C7C5]">
                                <IoClose size={22} />
                            </button>
                        </div>
                        <div className="mb-2.5 flex min-h-[64px] w-full min-w-0 items-center rounded-[30px] border border-white bg-[rgba(139,92,246,0.08)] pl-4 pr-2">
                            <input
                                ref={searchInputRef}
                                value={query}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    setActiveIndex(-1);
                                    setHideSuggestions(false);
                                }}
                                onKeyDown={(e) => {
                                    const total = Math.min(8, suggestions.length) || Math.min(6, popularResults.length);
                                    if (e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        if (total > 0) setActiveIndex((i) => (i + 1) % total);
                                    } else if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        if (total > 0) setActiveIndex((i) => (i - 1 + total) % total);
                                    } else if (e.key === 'Enter') {
                                        e.preventDefault();
                                        chooseFromQuery();
                                    } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        closeSearchModal();
                                    }
                                }}
                                placeholder="Search any city, street, or venue feed…"
                                aria-label="Search location feeds"
                                autoCorrect="off"
                                autoCapitalize="none"
                                className="search-field min-w-0 flex-1 border-0 bg-transparent py-0 text-base font-bold leading-5 text-white placeholder:font-medium placeholder:text-[#94A3B8] outline-none focus:outline-none focus:ring-0"
                            />
                            {hasSearchQuery ? (
                                <button
                                    type="button"
                                    onClick={clearSearch}
                                    className="mr-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] text-[#94A3B8]"
                                    aria-label="Clear search"
                                >
                                    <IoClose size={16} />
                                </button>
                            ) : null}
                            {loading ? (
                                <span className="mr-1 h-4 w-4 animate-spin rounded-full border-2 border-[#00F2FF] border-t-transparent" aria-hidden />
                            ) : null}
                            <span className="ml-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/35 bg-white/[0.10] text-white">
                                <IoSearchOutline size={20} />
                            </span>
                        </div>
                        <div className="max-h-[560px] overflow-y-auto">
                            {loading && suggestions.length === 0 && popularResults.length === 0 ? (
                                <p className="px-1 py-3 text-sm text-[#94A3B8]">Searching…</p>
                            ) : null}
                            {showSuggestionsPanel && showEmpty ? (
                                <p className="px-1 py-3 text-sm text-[#94A3B8]">No places found. Try another spelling.</p>
                            ) : null}
                            {showSuggestionsPanel && showApiRows
                                ? suggestions.slice(0, 8).map((s, idx) => {
                                      const primary = s.display_name || s.name.split(',')[0];
                                      return (
                                          <button
                                              key={`api-${s.type}-${s.place_id || s.name}-${idx}`}
                                              type="button"
                                              onMouseDown={(e) => e.preventDefault()}
                                              onClick={() => {
                                                  onSuggestionSelected(s);
                                                  setSearchModalOpen(false);
                                                  clearSearch();
                                              }}
                                              className={`flex w-full items-center gap-2.5 border-t border-white/[0.06] px-1 py-3 text-left first:border-t-0 ${
                                                  activeIndex === idx ? 'bg-white/10' : ''
                                              }`}
                                          >
                                              <IoLocationOutline size={16} className="shrink-0 text-white" />
                                              <span className="min-w-0 flex-1">
                                                  <span className="block text-sm font-semibold text-white">{primary}</span>
                                                  <span className="mt-0.5 block text-[11px] text-[#D1E4FF]">{s.name}</span>
                                              </span>
                                          </button>
                                      );
                                  })
                                : null}
                            {showSuggestionsPanel && showPopularFallback
                                ? popularResults.slice(0, 6).map((name, idx) => (
                                      <button
                                          key={name}
                                          type="button"
                                          onMouseDown={(e) => e.preventDefault()}
                                          onClick={() => {
                                              selectPopularCity(name);
                                              setSearchModalOpen(false);
                                              clearSearch();
                                          }}
                                          className={`flex w-full items-center gap-2.5 border-t border-white/[0.06] px-1 py-3 text-left first:border-t-0 ${
                                              activeIndex === idx ? 'bg-white/10' : ''
                                          }`}
                                      >
                                          <IoLocationOutline size={16} className="shrink-0 text-white" />
                                          <span className="text-sm font-semibold text-white">{name}</span>
                                      </button>
                                  ))
                                : null}
                            {!hasSearchQuery ? (
                                <div className="pb-2 pt-0.5">
                                    {searchShelves.map((row) => (
                                        <div key={row.id} className="mb-0.5 mt-2.5">
                                            <p className="mb-2 px-1 text-[18px] font-bold leading-[22px] tracking-wide text-white">
                                                {row.title}
                                            </p>
                                            <div className="flex gap-2.5 overflow-x-auto px-0.5 pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                                                            onClick={() => {
                                                                selectPopularCity(destination.city);
                                                                setSearchModalOpen(false);
                                                                clearSearch();
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : null}

            {scopePicker ? (
                <div
                    className="fixed inset-0 z-[60] flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="discover-scope-picker-title"
                >
                    <button type="button" aria-label="Close" className="absolute inset-0 bg-black/72" onClick={() => {
                        setHideSuggestions(false);
                        setScopePicker(null);
                    }} />
                    <div
                        className="relative w-full max-w-[400px] overflow-hidden rounded-2xl border border-white/10"
                        style={CANVAS_STYLE}
                    >
                        <div className="relative z-[1] p-5">
                            <h2 id="discover-scope-picker-title" className="text-lg font-semibold text-white">
                                Which feed?
                            </h2>
                            <p className="mt-1 text-sm text-[#D1E4FF]">{scopePicker.name}</p>
                            <p className="mt-2 text-xs leading-[17px] text-[#94A3B8]">
                                Country is the whole nation. City is the metro area. Local area is the nearest neighbourhood when available.
                            </p>
                            <div className="mt-4 flex flex-col gap-2">
                                {parsedPlaceFeedFromSuggestion(scopePicker).options.map((opt) => (
                                    <button
                                        key={opt.scope}
                                        type="button"
                                        onClick={() => {
                                            applyFeedSelection(resolvePlaceFeedSelection(scopePicker, opt.scope));
                                            setScopePicker(null);
                                        }}
                                        className="rounded-xl border border-white/10 bg-[rgba(15,36,48,0.55)] px-4 py-3 text-left text-sm font-semibold text-white"
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setHideSuggestions(false);
                                    setScopePicker(null);
                                }}
                                className="mt-3 w-full py-2.5 text-sm font-semibold text-[#00F2FF]"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
