import React from 'react';
import { createPortal } from 'react-dom';
import { FiMapPin } from 'react-icons/fi';
import {
    PLACE_SEARCH_DEBOUNCE_MS,
    PLACE_SEARCH_MIN_CHARS,
    searchLocations,
    type LocationSuggestion,
    type SignupLocationLevel,
} from '../api/locations';
import { composerFieldLabelFromSuggestion } from '../utils/composerPlaceFields';
import {
    formatFeedLevelsLine,
    parsedPlaceFeedFromSuggestion,
} from '../utils/placeFeedLevels';

export type PlaceFieldMode = 'location' | 'venue' | 'landmark' | 'all';

type Props = {
    value: string;
    onChange: (value: string) => void;
    mode: PlaceFieldMode;
    placeholder?: string;
    inputClassName?: string;
    wrapperClassName?: string;
    showIcon?: boolean;
    /** Called when user picks a suggestion (in addition to onChange). */
    onSelectSuggestion?: (suggestion: LocationSuggestion) => void;
    signupLevel?: SignupLocationLevel;
    parentCountry?: string;
    parentRegion?: string;
    disabled?: boolean;
    /** Show Local / Regional / National under each suggestion (signup home area). */
    showFeedLevels?: boolean;
    /**
     * When true (default for Create/Post), match Discover search: mode=all, limit=20,
     * no address-only type. Signup flows pass signupLevel and keep field mode filters.
     */
    discoverParity?: boolean;
};

const MENU_MAX_HEIGHT = 192;
const MENU_GAP = 6;

export default function PlaceAutocompleteField({
    value,
    onChange,
    mode,
    placeholder,
    inputClassName = '',
    wrapperClassName = '',
    showIcon = false,
    onSelectSuggestion,
    signupLevel,
    parentCountry = '',
    parentRegion = '',
    disabled = false,
    showFeedLevels = false,
    discoverParity = true,
}: Props) {
    const [suggestions, setSuggestions] = React.useState<LocationSuggestion[]>([]);
    const [loading, setLoading] = React.useState(false);
    const [open, setOpen] = React.useState(false);
    const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties>({ visibility: 'hidden' });
    const [dropUp, setDropUp] = React.useState(false);
    const wrapRef = React.useRef<HTMLDivElement>(null);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const menuRef = React.useRef<HTMLUListElement>(null);
    /** After a tap on a suggestion, ignore the follow-up search for that filled-in value. */
    const pickedRef = React.useRef(false);
    /** Blocks blur-close while a pointer/touch selection is in flight. */
    const pickingRef = React.useRef(false);
    const blurCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    // Signup keeps level/mode filters; Create/Post matches Discover (mode=all).
    const useDiscoverSearch = discoverParity && !signupLevel;
    const apiMode = useDiscoverSearch
        ? 'all'
        : mode === 'venue'
          ? 'venue'
          : mode === 'landmark'
            ? 'landmark'
            : mode === 'all'
              ? 'all'
              : 'location';
    const searchLimit = useDiscoverSearch ? 20 : 12;

    const updateMenuPosition = React.useCallback(() => {
        const el = inputRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP;
        const spaceAbove = rect.top - MENU_GAP;
        const shouldDropUp = spaceBelow < 140 && spaceAbove > spaceBelow;
        const maxHeight = Math.min(MENU_MAX_HEIGHT, Math.max(120, shouldDropUp ? spaceAbove : spaceBelow));

        setDropUp(shouldDropUp);
        setMenuStyle({
            position: 'fixed',
            left: rect.left,
            width: rect.width,
            maxHeight,
            zIndex: 11000,
            visibility: 'visible',
            ...(shouldDropUp
                ? { bottom: window.innerHeight - rect.top + MENU_GAP }
                : { top: rect.bottom + MENU_GAP }),
        });
    }, []);

    React.useEffect(() => {
        if (disabled) {
            setSuggestions([]);
            setLoading(false);
            setOpen(false);
            return;
        }
        if (pickedRef.current) {
            setSuggestions([]);
            setLoading(false);
            setOpen(false);
            return;
        }
        const q = value.trim();
        const minLen = Math.max(PLACE_SEARCH_MIN_CHARS, signupLevel === 'country' ? 2 : PLACE_SEARCH_MIN_CHARS);
        if (q.length < minLen) {
            setSuggestions([]);
            setLoading(false);
            setOpen(false);
            return;
        }
        if (signupLevel === 'region' && !parentCountry.trim()) {
            setSuggestions([]);
            return;
        }
        if (signupLevel === 'local' && (!parentCountry.trim() || !parentRegion.trim())) {
            setSuggestions([]);
            return;
        }
        const ctrl = new AbortController();
        const id = setTimeout(async () => {
            try {
                setLoading(true);
                const res = await searchLocations(
                    q,
                    searchLimit,
                    apiMode,
                    ctrl.signal,
                    useDiscoverSearch
                        ? undefined
                        : {
                              level: signupLevel,
                              country: parentCountry,
                              region: parentRegion,
                          },
                );
                if (!ctrl.signal.aborted && !pickedRef.current) {
                    setSuggestions(res);
                    setOpen(true);
                }
            } catch (e) {
                if (!ctrl.signal.aborted && !pickedRef.current && (e as Error)?.name !== 'AbortError') {
                    setSuggestions([]);
                }
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
        }, PLACE_SEARCH_DEBOUNCE_MS);
        return () => {
            clearTimeout(id);
            ctrl.abort();
        };
    }, [
        value,
        apiMode,
        searchLimit,
        useDiscoverSearch,
        signupLevel,
        parentCountry,
        parentRegion,
        disabled,
    ]);

    const showList = open && value.trim().length >= 2;

    React.useLayoutEffect(() => {
        if (!showList) return;
        updateMenuPosition();
        const onReflow = () => updateMenuPosition();
        window.addEventListener('resize', onReflow);
        window.addEventListener('scroll', onReflow, true);
        return () => {
            window.removeEventListener('resize', onReflow);
            window.removeEventListener('scroll', onReflow, true);
        };
    }, [showList, updateMenuPosition, suggestions.length]);

    React.useEffect(() => {
        const onDocDown = (e: MouseEvent) => {
            const target = e.target as Node;
            if (wrapRef.current?.contains(target)) return;
            if (menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', onDocDown);
        return () => document.removeEventListener('mousedown', onDocDown);
    }, []);

    const clearBlurCloseTimer = React.useCallback(() => {
        if (blurCloseTimerRef.current) {
            clearTimeout(blurCloseTimerRef.current);
            blurCloseTimerRef.current = null;
        }
    }, []);

    React.useEffect(() => () => clearBlurCloseTimer(), [clearBlurCloseTimer]);

    const pick = (s: LocationSuggestion) => {
        if (pickingRef.current) return;
        pickingRef.current = true;
        pickedRef.current = true;
        clearBlurCloseTimer();
        const parsed = parsedPlaceFeedFromSuggestion(s);
        const label = showFeedLevels
            ? parsed.fullName || s.name
            : composerFieldLabelFromSuggestion(s, mode) || s.display_name || s.name;
        setOpen(false);
        setSuggestions([]);
        setLoading(false);
        onChange(label);
        onSelectSuggestion?.(s);
        requestAnimationFrame(() => {
            inputRef.current?.blur();
            pickingRef.current = false;
        });
    };

    const menu = showList ? (
        <ul
            ref={menuRef}
            role="listbox"
            style={menuStyle}
            className={`overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-2xl dark:border-white/15 dark:bg-[#141418] ${
                dropUp ? 'mb-0' : 'mt-0'
            }`}
        >
            {loading && suggestions.length === 0 && (
                <li className="px-3 py-2.5 text-sm text-gray-500 dark:text-gray-400">Searching…</li>
            )}
            {!loading && suggestions.length === 0 && (
                <li className="px-3 py-2.5 text-sm text-gray-500 dark:text-gray-400">No places found</li>
            )}
            {suggestions.slice(0, 8).map((s, idx) => (
                <li key={`${s.place_id || s.type}-${s.name}-${idx}`} role="option">
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            // Prevent input blur from unmounting the menu before click/tap.
                            e.preventDefault();
                            pick(s);
                        }}
                        onPointerDown={(e) => {
                            e.preventDefault();
                            pick(s);
                        }}
                        onClick={(e) => {
                            e.preventDefault();
                            pick(s);
                        }}
                        className="flex w-full flex-col px-3 py-2.5 text-left hover:bg-gray-100 dark:hover:bg-white/5"
                    >
                        <span className="text-sm text-gray-900 dark:text-gray-100">
                            {s.display_name || s.name.split(',')[0]}
                        </span>
                        {showFeedLevels ? (
                            <span className="mt-0.5 text-[11px] leading-snug text-gray-500">
                                {formatFeedLevelsLine(s)}
                            </span>
                        ) : (
                            <span className="truncate text-[11px] text-gray-500">{s.name}</span>
                        )}
                    </button>
                </li>
            ))}
        </ul>
    ) : null;

    return (
        <div ref={wrapRef} className={`relative ${wrapperClassName}`}>
            {showIcon && (
                <FiMapPin className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-gray-400" />
            )}
            <input
                ref={inputRef}
                type="text"
                value={value}
                disabled={disabled}
                onChange={(e) => {
                    pickedRef.current = false;
                    pickingRef.current = false;
                    clearBlurCloseTimer();
                    onChange(e.target.value);
                    setOpen(true);
                }}
                onFocus={() => {
                    clearBlurCloseTimer();
                    if (pickedRef.current) return;
                    const minLen = signupLevel === 'country' ? 2 : 1;
                    if (value.trim().length >= minLen) setOpen(true);
                    requestAnimationFrame(updateMenuPosition);
                }}
                onBlur={() => {
                    clearBlurCloseTimer();
                    blurCloseTimerRef.current = setTimeout(() => {
                        if (pickingRef.current) return;
                        setOpen(false);
                    }, 220);
                }}
                placeholder={placeholder}
                autoComplete="off"
                className={`${inputClassName}${disabled ? ' opacity-50 cursor-not-allowed' : ''}`}
            />
            {typeof document !== 'undefined' && menu ? createPortal(menu, document.body) : null}
        </div>
    );
}
