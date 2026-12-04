import React from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  DeviceEventEmitter,
  type TextInputProps,
  type GestureResponderEvent,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {
  PLACE_SEARCH_DEBOUNCE_MS,
  PLACE_SEARCH_MIN_CHARS,
  searchLocations,
  searchLocalGazetteer,
  type LocationSuggestion,
} from '../api/locations';
import {
  composerFieldLabelFromSuggestion,
  composerPlaceFieldsFromSuggestion,
} from '../utils/composerPlaceFields';
import {
  formatFeedLevelsLine,
  parsedPlaceFeedFromSuggestion,
} from '../utils/placeFeedLevels';

export type PlaceFieldMode = 'location' | 'venue' | 'landmark' | 'all';

type Props = {
  value: string;
  onChange: (value: string) => void;
  mode?: PlaceFieldMode;
  onSelectSuggestion?: (suggestion: LocationSuggestion) => void;
  placeholder?: string;
  showIcon?: boolean;
  showFeedLevels?: boolean;
  inputStyle?: TextInputProps['style'];
  /** Transparent input for bottom-sheet rows (web parity). */
  bare?: boolean;
  /**
   * When true (default), query Google like Discover: mode=all, limit=20, no
   * address-only / establishment-only type filter. Signup flows can set false
   * and keep the field `mode` restriction.
   */
  discoverParity?: boolean;
};

const PLACE_SUGGESTIONS_DISMISS = 'gazetteer.placeSuggestions.dismiss';

/** Close every open place suggestion list. The typed text stays as it is. */
export function dismissPlaceSuggestions() {
  DeviceEventEmitter.emit(PLACE_SUGGESTIONS_DISMISS);
}

export default function PlaceAutocompleteField({
  value,
  onChange,
  mode = 'location',
  onSelectSuggestion,
  placeholder = 'Search city or neighborhood',
  showIcon = true,
  showFeedLevels = false,
  inputStyle,
  bare = false,
  discoverParity = true,
}: Props) {
  const [suggestions, setSuggestions] = React.useState<LocationSuggestion[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const inputRef = React.useRef<TextInput>(null);
  /** After a tap on a suggestion, ignore the follow-up search for that filled-in value. */
  const pickedRef = React.useRef(false);
  /** True while a suggestion press is being applied — blocks blur/parent dismiss races. */
  const pickingRef = React.useRef(false);
  /** Ignore external dismiss briefly so parent Pressable/ScrollView cannot unmount mid-tap. */
  const ignoreDismissUntilRef = React.useRef(0);
  /** Bumps on re-focus so the same location can be searched/picked again. */
  const [searchEpoch, setSearchEpoch] = React.useState(0);
  const blurCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBlurCloseTimer = React.useCallback(() => {
    if (blurCloseTimerRef.current) {
      clearTimeout(blurCloseTimerRef.current);
      blurCloseTimerRef.current = null;
    }
  }, []);

  const dismissSuggestions = React.useCallback(() => {
    if (pickingRef.current || Date.now() < ignoreDismissUntilRef.current) {
      return;
    }
    setOpen(false);
    setSuggestions([]);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener(PLACE_SUGGESTIONS_DISMISS, dismissSuggestions);
    return () => sub.remove();
  }, [dismissSuggestions]);

  React.useEffect(() => () => clearBlurCloseTimer(), [clearBlurCloseTimer]);

  React.useEffect(() => {
    if (pickedRef.current || pickingRef.current) {
      setSuggestions([]);
      setLoading(false);
      setOpen(false);
      return;
    }
    const q = value.trim();
    if (q.length < PLACE_SEARCH_MIN_CHARS) {
      pickedRef.current = false;
      setSuggestions([]);
      setLoading(false);
      setOpen(false);
      return;
    }
    const ctrl = new AbortController();
    // Discover parity: unrestricted autocomplete (no geocode-only / establishment-only).
    const apiMode = discoverParity
      ? 'all'
      : mode === 'venue'
        ? 'venue'
        : mode === 'landmark'
          ? 'landmark'
          : mode === 'all'
            ? 'all'
            : 'location';
    const limit = discoverParity ? 20 : 12;
    setOpen(true);
    setLoading(true);
    setSuggestions(searchLocalGazetteer(q, limit, apiMode));
    const id = setTimeout(async () => {
      try {
        setLoading(true);
        const res = await searchLocations(q, limit, apiMode, ctrl.signal);
        if (!ctrl.signal.aborted && !pickedRef.current && !pickingRef.current) {
          setSuggestions(res);
        }
      } catch {
        if (!ctrl.signal.aborted && !pickedRef.current && !pickingRef.current) {
          setSuggestions(searchLocalGazetteer(q, limit, apiMode));
        }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [discoverParity, mode, value, searchEpoch]);

  const showList = open && value.trim().length >= 2;

  const pick = React.useCallback(
    (s: LocationSuggestion) => {
      if (pickingRef.current) return;
      pickingRef.current = true;
      pickedRef.current = true;
      ignoreDismissUntilRef.current = Date.now() + 500;
      clearBlurCloseTimer();

      const parsed = parsedPlaceFeedFromSuggestion(s);
      // Prefer full Discover-style primary label over truncated feed-header text.
      const fields = composerPlaceFieldsFromSuggestion(s);
      const label = showFeedLevels
        ? parsed.fullName || s.name
        : composerFieldLabelFromSuggestion(s, mode) || fields.location || s.display_name || s.name;

      setOpen(false);
      setSuggestions([]);
      setLoading(false);
      onChange(label);
      onSelectSuggestion?.(s);

      // Blur after selection commits so input onBlur cannot hide the row mid-tap.
      requestAnimationFrame(() => {
        inputRef.current?.blur();
        pickingRef.current = false;
      });
    },
    [clearBlurCloseTimer, mode, onChange, onSelectSuggestion, showFeedLevels],
  );

  const onSuggestionPressIn = (s: LocationSuggestion) => (e: GestureResponderEvent) => {
    // Claim the gesture before parent ScrollView/Pressable dismiss handlers run.
    e?.stopPropagation?.();
    pick(s);
  };

  return (
    <View style={styles.wrap}>
      {showIcon ? (
        <Icon name="location-outline" size={18} color="#9CA3AF" style={styles.icon} />
      ) : null}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(text) => {
          pickedRef.current = false;
          pickingRef.current = false;
          clearBlurCloseTimer();
          setOpen(true);
          onChange(text);
        }}
        onFocus={() => {
          clearBlurCloseTimer();
          pickedRef.current = false;
          if (value.trim().length < 2) return;
          setOpen(true);
          setSearchEpoch((n) => n + 1);
        }}
        onBlur={() => {
          // Delayed close: mobile touch fires blur before the suggestion press registers.
          clearBlurCloseTimer();
          blurCloseTimerRef.current = setTimeout(() => {
            if (pickingRef.current || Date.now() < ignoreDismissUntilRef.current) return;
            setOpen(false);
          }, 220);
        }}
        placeholder={placeholder}
        placeholderTextColor="#6B7280"
        style={[bare ? styles.inputBare : styles.input, showIcon && !bare && styles.inputWithIcon, inputStyle]}
        autoCorrect={false}
        autoCapitalize="none"
      />
      {loading && !showList ? (
        <ActivityIndicator size="small" color="#7A8AF0" style={styles.loader} />
      ) : null}
      {showList ? (
        <View
          style={styles.list}
          // Keep the list as the touch target while the keyboard/input blurs.
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
        >
          {loading && suggestions.length === 0 ? (
            <Text style={styles.meta}>Searching…</Text>
          ) : null}
          {!loading && suggestions.length === 0 ? (
            <Text style={styles.meta}>No places found</Text>
          ) : null}
          {suggestions.slice(0, 8).map((s, idx) => (
            <Pressable
              key={`${s.place_id || s.type}-${s.name}-${idx}`}
              style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              onPressIn={onSuggestionPressIn(s)}
              onPress={() => pick(s)}
              hitSlop={8}
            >
              <Text style={styles.itemTitle}>
                {s.display_name || s.name.split(',')[0]}
              </Text>
              {showFeedLevels ? (
                <Text style={styles.itemSub}>{formatFeedLevelsLine(s)}</Text>
              ) : (
                <Text style={styles.itemSub} numberOfLines={1}>
                  {s.name}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    zIndex: 10,
  },
  icon: {
    position: 'absolute',
    left: 12,
    top: 13,
    zIndex: 2,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: 'rgba(255,255,255,0.05)',
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14,
    color: '#F9FAFB',
  },
  inputBare: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 0,
    fontSize: 14,
    color: '#FFFFFF',
  },
  inputWithIcon: {
    paddingLeft: 40,
  },
  loader: {
    position: 'absolute',
    right: 12,
    top: 14,
  },
  list: {
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: '#0f0f12',
    overflow: 'hidden',
    zIndex: 20,
    elevation: 12,
  },
  item: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  itemPressed: {
    backgroundColor: 'rgba(139, 92, 246, 0.18)',
  },
  itemTitle: {
    color: '#F3F4F6',
    fontSize: 14,
  },
  itemSub: {
    color: '#9CA3AF',
    fontSize: 11,
    marginTop: 2,
  },
  meta: {
    padding: 12,
    color: '#9CA3AF',
    fontSize: 13,
  },
});
