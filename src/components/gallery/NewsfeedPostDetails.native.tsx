import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    Keyboard,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Clipboard from '@react-native-clipboard/clipboard';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dismissPlaceSuggestions } from '../PlaceAutocompleteField.native';
import {
    PLACE_SEARCH_DEBOUNCE_MS,
    PLACE_SEARCH_MIN_CHARS,
    searchLocalGazetteer,
    searchLocations,
    type LocationSuggestion,
} from '../../api/locations';
import {
    composerFieldLabelFromSuggestion,
    composerPlaceFieldsFromSuggestion,
} from '../../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../../utils/pickPlaceFeedScope';
import { TEXT_POST_BODY_MAX_LENGTH, CAROUSEL_MAX_ITEMS } from '../../constants';
import { normalizeHttpUrl } from '../../utils/linkPreview';
import { readAndroidImeHeight } from '../../utils/imeInsetsNative';
import { gazetteerAlert } from '../../utils/gazetteerAlertNative';
import { getVisitedFeedPlaces } from '../../utils/visitedFeedPlaces';
import type { LocalCarouselItem } from '../../utils/prepareCarouselMediaForPostNative';
import type { User } from '../../types';
import type { NewsfeedFrameRatio } from './NewsfeedRatioStage.native';
import NewsfeedFramedMedia from './NewsfeedFramedMedia.native';
import CarouselSlideThumb from '../CarouselSlideThumb.native';
import {
    COVER_FOCUS_X_CENTER,
    SQUARE_COVER_FOCUS_Y,
} from '../../utils/newsfeedSquareFraming';

type SheetKind = 'location' | 'link' | null;
type PlacePickMode = 'location' | 'venue' | 'landmark';

/** Same page canvas as Discover: black hero, soft violet at the bottom. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

const PLACE_MODE_CHIPS: Array<{ id: PlacePickMode; label: string; icon: string }> = [
    { id: 'location', label: 'Location', icon: 'location-outline' },
    { id: 'venue', label: 'Venue', icon: 'business-outline' },
    { id: 'landmark', label: 'Landmark', icon: 'flag-outline' },
];
const QUICK_VENUES = [
    'Wembley Stadium',
    '3Arena',
    'Phoenix Park Cafe',
    'Madison Square Garden',
    'O2 Arena',
    'Croke Park',
    'Aviva Stadium',
];
const QUICK_LANDMARKS = [
    'Eiffel Tower',
    'Colosseum',
    'Big Ben',
    'Statue of Liberty',
    'Christ the Redeemer',
];

type Props = {
    user: User | null;
    items: LocalCarouselItem[];
    activeIndex: number;
    onActiveIndexChange: (index: number) => void;
    ratio: NewsfeedFrameRatio;
    focusX?: number;
    focusY?: number;
    caption: string;
    onCaptionChange: (text: string) => void;
    mentionSuggestions: string[];
    onInsertMention: (handle: string) => void;
    location: string;
    venue: string;
    landmark: string;
    onLocationChange: (v: string) => void;
    onVenueChange: (v: string) => void;
    onLandmarkChange: (v: string) => void;
    taggedUsers: string[];
    onOpenTagModal: () => void;
    linkUrl: string | null;
    linkDraft: string;
    onLinkDraftChange: (draft: string) => void;
    onLinkUrlChange: (url: string | null) => void;
    scheduledLabel: string | null;
    onOpenSchedule: () => void;
    onClearSchedule: () => void;
    isUploading: boolean;
    isSavingDraft: boolean;
    onSaveDraft: () => void;
    onShare: () => void;
    onBack: () => void;
    onAddMedia: () => void;
};

function uniquePlaces(values: Array<string | undefined | null>): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of values) {
        const value = String(raw || '').trim();
        if (value.length < 2) continue;
        const key = value.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(value);
    }
    return out;
}

function MatteSheet({
    visible,
    title,
    onClose,
    children,
}: {
    visible: boolean;
    title: string;
    onClose: () => void;
    children: React.ReactNode;
}) {
    const insets = useSafeAreaInsets();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.sheetScrim} onPress={onClose}>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.sheetAvoid}
                >
                    <Pressable
                        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}
                        onPress={() => undefined}
                    >
                        <View style={styles.handle} />
                        <View style={styles.sheetHeader}>
                            <Text style={styles.sheetTitle}>{title}</Text>
                            <TouchableOpacity onPress={onClose} accessibilityLabel="Close">
                                <Text style={styles.sheetDone}>Done</Text>
                            </TouchableOpacity>
                        </View>
                        {children}
                    </Pressable>
                </KeyboardAvoidingView>
            </Pressable>
        </Modal>
    );
}

export default function NewsfeedPostDetails({
    user,
    items,
    activeIndex,
    onActiveIndexChange,
    ratio,
    focusX = COVER_FOCUS_X_CENTER,
    focusY = SQUARE_COVER_FOCUS_Y,
    caption,
    onCaptionChange,
    mentionSuggestions,
    onInsertMention,
    location,
    venue,
    landmark,
    onLocationChange,
    onVenueChange,
    onLandmarkChange,
    taggedUsers,
    onOpenTagModal,
    linkUrl,
    linkDraft,
    onLinkDraftChange,
    onLinkUrlChange,
    scheduledLabel,
    onOpenSchedule,
    onClearSchedule,
    isUploading,
    isSavingDraft,
    onSaveDraft,
    onShare,
    onBack,
    onAddMedia,
}: Props) {
    const insets = useSafeAreaInsets();
    const { width: windowW, height: windowH } = useWindowDimensions();
    const [sheet, setSheet] = useState<SheetKind>(null);
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const [rootHeight, setRootHeight] = useState(windowH);
    const restingWindowHeight = useRef(Math.max(windowH, Dimensions.get('window').height));
    const restRootHeight = useRef(windowH);
    const keyboardVisibleRef = useRef(false);
    const [captionDraft, setCaptionDraft] = useState(caption);
    const lastEmittedCaption = useRef(caption);
    const [linkError, setLinkError] = useState<string | null>(null);
    const [locationQuery, setLocationQuery] = useState('');
    const [locationResults, setLocationResults] = useState<LocationSuggestion[]>([]);
    const [locationSearching, setLocationSearching] = useState(false);
    const [placeMode, setPlaceMode] = useState<PlacePickMode>('location');
    const active = items[activeIndex] || items[0];
    const aspect = ratio === 'square' ? 1 : 4 / 5;
    const layoutHeight = Math.max(restingWindowHeight.current, windowH);
    const previewHeight = keyboardOpen
        ? 96
        : Math.round(layoutHeight * 0.34);
    const previewWidth = Math.min(windowW - 72, Math.round(previewHeight * aspect));

    useEffect(() => {
        if (caption === lastEmittedCaption.current) return;
        lastEmittedCaption.current = caption;
        setCaptionDraft(caption);
    }, [caption]);

    const emitCaption = (text: string) => {
        const next = text.slice(0, TEXT_POST_BODY_MAX_LENGTH);
        lastEmittedCaption.current = next;
        setCaptionDraft(next);
        onCaptionChange(next);
    };

    const flushCaption = () => {
        emitCaption(captionDraft);
    };

    useEffect(() => {
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const pollTimers: Array<ReturnType<typeof setTimeout>> = [];
        const clearPolls = () => {
            while (pollTimers.length) {
                const timer = pollTimers.pop();
                if (timer) clearTimeout(timer);
            }
        };
        const applyKeyboardHeight = (height: number) => {
            if (height < 40) return false;
            keyboardVisibleRef.current = true;
            setKeyboardOpen(true);
            setKeyboardHeight(height);
            return true;
        };
        const syncAndroidImeHeight = () => {
            if (Platform.OS !== 'android' || !keyboardVisibleRef.current) return;
            void readAndroidImeHeight().then((height) => {
                if (!keyboardVisibleRef.current) return;
                applyKeyboardHeight(height);
            });
        };
        const applyKeyboardFrame = (coords?: { height?: number } | null) => {
            const height = Math.round(Number(coords?.height || Keyboard.metrics()?.height || 0));
            keyboardVisibleRef.current = true;
            setKeyboardOpen(true);
            if (applyKeyboardHeight(height)) return;
            // Android 11+ can emit the first show with height 0 and never follow up.
            syncAndroidImeHeight();
            [50, 120, 240, 400].forEach((delay) => {
                pollTimers.push(setTimeout(syncAndroidImeHeight, delay));
            });
        };
        const show = Keyboard.addListener(showEvent, (event) => {
            applyKeyboardFrame(event?.endCoordinates);
        });
        const change = Keyboard.addListener('keyboardDidChangeFrame', (event) => {
            applyKeyboardFrame(event?.endCoordinates);
        });
        const hide = Keyboard.addListener(hideEvent, () => {
            clearPolls();
            keyboardVisibleRef.current = false;
            setKeyboardOpen(false);
            setKeyboardHeight(0);
            restingWindowHeight.current = Math.max(
                restingWindowHeight.current,
                Dimensions.get('window').height,
            );
        });
        return () => {
            clearPolls();
            show.remove();
            change.remove();
            hide.remove();
        };
    }, []);

    const locationChips = useMemo(
        () =>
            uniquePlaces([
                ...getVisitedFeedPlaces(),
                user?.local,
                user?.regional,
                user?.national,
                ...(Array.isArray(user?.placesTraveled) ? user.placesTraveled : []),
            ]).slice(0, 12),
        [user],
    );

    const locationSummary = [location, venue, landmark].map((v) => v.trim()).filter(Boolean).join(' · ');
    const tagSummary =
        taggedUsers.length > 0
            ? taggedUsers.map((h) => `@${h.replace(/^@/, '')}`).join(', ')
            : '';

    const commitLink = (raw: string) => {
        const normalized = normalizeHttpUrl(raw);
        if (!normalized) {
            setLinkError('Enter a valid http(s) URL.');
            return false;
        }
        onLinkDraftChange(normalized);
        onLinkUrlChange(normalized);
        setLinkError(null);
        return true;
    };

    const closeSheet = () => {
        dismissPlaceSuggestions();
        Keyboard.dismiss();
        setSheet(null);
        setLocationQuery('');
        setLocationResults([]);
        setLocationSearching(false);
        setPlaceMode('location');
    };

    const applyPlacePick = (suggestion: LocationSuggestion, mode: PlacePickMode) => {
        warmPlaceGeocode(suggestion);
        const typed = mode === 'location' ? suggestion : { ...suggestion, type: mode };
        const fields = composerPlaceFieldsFromSuggestion(typed);
        if (mode === 'location') {
            onLocationChange(fields.location || composerFieldLabelFromSuggestion(suggestion, 'location'));
        } else if (mode === 'venue') {
            onVenueChange(composerFieldLabelFromSuggestion(typed, 'venue'));
            if (!location.trim() && fields.location) onLocationChange(fields.location);
        } else {
            onLandmarkChange(composerFieldLabelFromSuggestion(typed, 'landmark'));
            if (!location.trim() && fields.location) onLocationChange(fields.location);
        }
        setLocationQuery('');
        setLocationResults([]);
        setLocationSearching(false);
    };

    const applyQuickPlace = (name: string, mode: PlacePickMode) => {
        if (mode === 'location') onLocationChange(name);
        else if (mode === 'venue') onVenueChange(name);
        else onLandmarkChange(name);
        setLocationQuery('');
        setLocationResults([]);
    };

    useEffect(() => {
        if (sheet !== 'location') return undefined;
        const q = locationQuery.trim();
        if (q.length < PLACE_SEARCH_MIN_CHARS) {
            setLocationResults([]);
            setLocationSearching(false);
            return undefined;
        }
        let cancelled = false;
        const ctrl = new AbortController();
        setLocationSearching(true);
        setLocationResults(searchLocalGazetteer(q, 20, placeMode));
        const timer = setTimeout(() => {
            void searchLocations(q, 20, placeMode, ctrl.signal)
                .then((rows) => {
                    if (!cancelled) setLocationResults(rows);
                })
                .catch(() => {
                    if (!cancelled) setLocationResults(searchLocalGazetteer(q, 20, placeMode));
                })
                .finally(() => {
                    if (!cancelled) setLocationSearching(false);
                });
        }, PLACE_SEARCH_DEBOUNCE_MS);
        return () => {
            cancelled = true;
            ctrl.abort();
            clearTimeout(timer);
        };
    }, [locationQuery, placeMode, sheet]);

    // One bottom inset only: iOS KeyboardAvoidingView, Android adjustResize,
    // or the leftover IME overlap when the window itself did not shrink.
    const resizedByKeyboard = Math.max(0, restRootHeight.current - rootHeight);
    const overlayPad =
        Platform.OS === 'android' && keyboardHeight > 0
            ? Math.max(0, keyboardHeight - resizedByKeyboard)
            : 0;
    const sharePad = Math.max(insets.bottom, 12);
    const scrollBottomPad = keyboardOpen ? 28 : 20;

    return (
        <View
            style={styles.root}
            onLayout={(event) => {
                const nextHeight = event.nativeEvent.layout.height;
                setRootHeight(nextHeight);
                if (!keyboardVisibleRef.current) {
                    restRootHeight.current = nextHeight;
                }
            }}
        >
        <KeyboardAvoidingView
            style={[styles.root, overlayPad > 0 ? { paddingBottom: overlayPad } : null]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={0}
        >
            <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
                <TouchableOpacity
                    style={styles.backBtn}
                    onPress={onBack}
                    accessibilityLabel="Back"
                >
                    <Icon name="arrow-back" size={24} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>New post</Text>
                <View style={styles.headerSpacer} />
            </View>

            <Pressable onPress={() => Keyboard.dismiss()} style={styles.previewWrap}>
                <View
                    style={[
                        styles.previewFrame,
                        { width: previewWidth, height: previewHeight },
                    ]}
                >
                    {active?.uri ? (
                        <NewsfeedFramedMedia
                            uri={active.uri}
                            mediaType={active.type === 'video' ? 'video' : 'image'}
                            ratio={ratio}
                            focusX={focusX}
                            focusY={focusY}
                        />
                    ) : (
                        <TouchableOpacity style={styles.emptyPick} onPress={onAddMedia}>
                            <Icon name="images-outline" size={32} color="#9CA3AF" />
                        </TouchableOpacity>
                    )}
                </View>
                {keyboardOpen ? null : (
                    <Text style={styles.limitCopy}>
                        {items.length >= CAROUSEL_MAX_ITEMS
                            ? `Carousel full · ${CAROUSEL_MAX_ITEMS} of ${CAROUSEL_MAX_ITEMS}`
                            : `${items.length} of ${CAROUSEL_MAX_ITEMS} · you can add up to ${CAROUSEL_MAX_ITEMS}`}
                    </Text>
                )}
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.carouselRow}
                    keyboardShouldPersistTaps="handled"
                >
                    {items.map((item, index) => (
                        <TouchableOpacity
                            key={`${item.uri}-${index}`}
                            onPress={() => onActiveIndexChange(index)}
                            style={[
                                styles.thumb,
                                index === activeIndex && styles.thumbOn,
                            ]}
                        >
                            <CarouselSlideThumb
                                size={30}
                                uri={item.uri}
                                type={item.type === 'video' ? 'video' : 'image'}
                            />
                        </TouchableOpacity>
                    ))}
                    {items.length < CAROUSEL_MAX_ITEMS ? (
                        <TouchableOpacity
                            style={styles.thumbAdd}
                            onPress={onAddMedia}
                            accessibilityLabel={`Add photos or videos, ${items.length} of ${CAROUSEL_MAX_ITEMS}`}
                        >
                            <Icon name="add" size={16} color="#FFFFFF" />
                        </TouchableOpacity>
                    ) : null}
                </ScrollView>
            </Pressable>

            <ScrollView
                style={styles.scroll}
                contentContainerStyle={[styles.scrollContent, { paddingBottom: scrollBottomPad }]}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                onScrollBeginDrag={() => {
                    dismissPlaceSuggestions();
                }}
            >
                <View style={styles.captionBlock}>
                    <TextInput
                        value={captionDraft}
                        onChangeText={(text) => emitCaption(text)}
                        onBlur={flushCaption}
                        placeholder="Add a caption..."
                        placeholderTextColor="rgba(255,255,255,0.42)"
                        style={styles.captionInput}
                        multiline
                        maxLength={TEXT_POST_BODY_MAX_LENGTH}
                    />
                    {mentionSuggestions.length > 0 ? (
                        <View style={styles.mentionList}>
                            {mentionSuggestions.map((h) => (
                                <TouchableOpacity
                                    key={h}
                                    onPress={() => {
                                        flushCaption();
                                        onInsertMention(h.startsWith('@') ? h : `@${h}`);
                                    }}
                                    style={styles.mentionRow}
                                >
                                    <Text style={styles.mentionText}>{h}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    ) : null}
                    <Text style={styles.charCount}>
                        {captionDraft.length}/{TEXT_POST_BODY_MAX_LENGTH}
                    </Text>
                </View>

                <TouchableOpacity
                    style={styles.row}
                    onPress={onOpenTagModal}
                    accessibilityRole="button"
                    accessibilityLabel="Tag people"
                >
                    <Icon name="person-add-outline" size={22} color="#FFFFFF" />
                    <View style={styles.rowBody}>
                        <Text style={styles.rowLabel}>Tag people</Text>
                        {tagSummary ? (
                            <Text style={styles.rowMeta} numberOfLines={1}>
                                {tagSummary}
                            </Text>
                        ) : null}
                    </View>
                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.row}
                    onPress={() => {
                        setLocationQuery('');
                        setLocationResults([]);
                        setPlaceMode('location');
                        setSheet('location');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Add location"
                >
                    <Icon name="location-outline" size={22} color="#FFFFFF" />
                    <View style={styles.rowBody}>
                        <Text style={styles.rowLabel}>Add location</Text>
                        {locationSummary ? (
                            <Text style={styles.rowMeta} numberOfLines={1}>
                                {locationSummary}
                            </Text>
                        ) : null}
                    </View>
                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                </TouchableOpacity>

                {locationChips.length > 0 ? (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.chipRow}
                        keyboardShouldPersistTaps="handled"
                    >
                        {locationChips.map((chip) => {
                            const on = location.trim().toLowerCase() === chip.toLowerCase();
                            return (
                                <TouchableOpacity
                                    key={chip}
                                    style={[styles.chip, on && styles.chipOn]}
                                    onPress={() => onLocationChange(chip)}
                                    accessibilityRole="button"
                                    accessibilityLabel={chip}
                                >
                                    <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                                        {chip}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                ) : null}

                <TouchableOpacity
                    style={styles.row}
                    onPress={() => setSheet('link')}
                    accessibilityRole="button"
                    accessibilityLabel="Learn more link"
                >
                    <Icon name="link-outline" size={22} color="#FFFFFF" />
                    <View style={styles.rowBody}>
                        <Text style={styles.rowLabel}>Learn more link</Text>
                        {linkUrl ? (
                            <Text style={styles.rowMeta} numberOfLines={1}>
                                {linkUrl}
                            </Text>
                        ) : null}
                    </View>
                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.row}
                    onPress={onOpenSchedule}
                    accessibilityRole="button"
                    accessibilityLabel="Schedule post"
                >
                    <Icon name="time-outline" size={22} color="#FFFFFF" />
                    <View style={styles.rowBody}>
                        <Text style={styles.rowLabel}>Schedule post</Text>
                        {scheduledLabel ? (
                            <Text style={styles.rowMeta} numberOfLines={1}>
                                {scheduledLabel}
                            </Text>
                        ) : null}
                    </View>
                    {scheduledLabel ? (
                        <TouchableOpacity
                            onPress={onClearSchedule}
                            hitSlop={8}
                            accessibilityLabel="Clear schedule"
                        >
                            <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                        </TouchableOpacity>
                    ) : (
                        <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                    )}
                </TouchableOpacity>
            </ScrollView>

            {keyboardOpen ? null : (
                <View style={[styles.shareBar, { paddingBottom: sharePad }]}>
                    <TouchableOpacity
                        style={[
                            styles.draftBtn,
                            (isSavingDraft || items.length === 0) && styles.shareBtnOff,
                        ]}
                        onPress={() => {
                            flushCaption();
                            Keyboard.dismiss();
                            onSaveDraft();
                        }}
                        disabled={isSavingDraft || items.length === 0}
                        accessibilityRole="button"
                        accessibilityLabel={isSavingDraft ? 'Saving draft' : 'Save draft'}
                    >
                        {isSavingDraft ? (
                            <ActivityIndicator color="#FFFFFF" />
                        ) : (
                            <Text style={styles.draftText}>Save draft</Text>
                        )}
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.shareBtn, (isUploading || items.length === 0) && styles.shareBtnOff]}
                        onPress={() => {
                            flushCaption();
                            Keyboard.dismiss();
                            onShare();
                        }}
                        disabled={isUploading || items.length === 0}
                        accessibilityRole="button"
                        accessibilityLabel={scheduledLabel ? 'Schedule' : 'Share'}
                    >
                        {isUploading ? (
                            <ActivityIndicator color="#111111" />
                        ) : (
                            <Text style={styles.shareText}>{scheduledLabel ? 'Schedule' : 'Share'}</Text>
                        )}
                    </TouchableOpacity>
                </View>
            )}

            <Modal
                visible={sheet === 'location'}
                animationType="slide"
                onRequestClose={closeSheet}
                statusBarTranslucent
            >
                <LinearGradient
                    colors={[...DISCOVER_CANVAS_COLORS]}
                    locations={[...DISCOVER_CANVAS_LOCATIONS]}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.locationRoot}
                >
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={[styles.locationBody, { paddingBottom: Math.max(insets.bottom, 12) }]}
                >
                    <View style={[styles.locationHeader, { paddingTop: Math.max(insets.top, 10) }]}>
                        <TouchableOpacity
                            style={styles.locationHeaderBtn}
                            onPress={closeSheet}
                            accessibilityRole="button"
                            accessibilityLabel="Close location picker"
                        >
                            <Icon name="close" size={24} color="#FFFFFF" />
                        </TouchableOpacity>
                        <Text style={styles.locationHeaderTitle}>
                            {placeMode === 'venue'
                                ? 'Select a venue'
                                : placeMode === 'landmark'
                                  ? 'Select a landmark'
                                  : 'Select a location'}
                        </Text>
                        <TouchableOpacity
                            style={styles.locationHeaderBtn}
                            onPress={closeSheet}
                            accessibilityRole="button"
                            accessibilityLabel="Done selecting location"
                        >
                            <Text style={styles.locationHeaderDone}>Done</Text>
                        </TouchableOpacity>
                    </View>
                    <View style={styles.locationSearchWrap}>
                        <Icon name="search" size={18} color="#8E8E93" />
                        <TextInput
                            value={locationQuery}
                            onChangeText={setLocationQuery}
                            placeholder={
                                placeMode === 'venue'
                                    ? 'Search for a venue...'
                                    : placeMode === 'landmark'
                                      ? 'Search for a landmark...'
                                      : 'Search for a location...'
                            }
                            placeholderTextColor="#8E8E93"
                            style={styles.locationSearchInput}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoFocus
                        />
                    </View>
                    <View style={styles.placeModeRow}>
                        {PLACE_MODE_CHIPS.map((chip) => {
                            const on = placeMode === chip.id;
                            return (
                                <TouchableOpacity
                                    key={chip.id}
                                    style={[styles.placeModeChip, on && styles.placeModeChipOn]}
                                    onPress={() => {
                                        setPlaceMode(chip.id);
                                        setLocationResults([]);
                                    }}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: on }}
                                    accessibilityLabel={chip.label}
                                >
                                    <Icon
                                        name={chip.icon}
                                        size={15}
                                        color={on ? '#111111' : '#FFFFFF'}
                                    />
                                    <Text style={[styles.placeModeText, on && styles.placeModeTextOn]}>
                                        {chip.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                    <ScrollView keyboardShouldPersistTaps="handled" style={styles.locationList}>
                        {location.trim() || venue.trim() || landmark.trim() ? (
                            <View style={styles.selectedPlaces}>
                                {location.trim() ? (
                                    <TouchableOpacity
                                        style={styles.selectedPlaceRow}
                                        onPress={() => onLocationChange('')}
                                    >
                                        <Text style={styles.selectedPlaceLabel}>Location</Text>
                                        <Text style={styles.selectedPlaceValue} numberOfLines={1}>
                                            {location.trim()}
                                        </Text>
                                        <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                                    </TouchableOpacity>
                                ) : null}
                                {venue.trim() ? (
                                    <TouchableOpacity
                                        style={styles.selectedPlaceRow}
                                        onPress={() => onVenueChange('')}
                                    >
                                        <Text style={styles.selectedPlaceLabel}>Venue</Text>
                                        <Text style={styles.selectedPlaceValue} numberOfLines={1}>
                                            {venue.trim()}
                                        </Text>
                                        <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                                    </TouchableOpacity>
                                ) : null}
                                {landmark.trim() ? (
                                    <TouchableOpacity
                                        style={styles.selectedPlaceRow}
                                        onPress={() => onLandmarkChange('')}
                                    >
                                        <Text style={styles.selectedPlaceLabel}>Landmark</Text>
                                        <Text style={styles.selectedPlaceValue} numberOfLines={1}>
                                            {landmark.trim()}
                                        </Text>
                                        <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                        ) : null}
                        {locationQuery.trim().length < PLACE_SEARCH_MIN_CHARS
                            ? (placeMode === 'venue'
                                  ? QUICK_VENUES
                                  : placeMode === 'landmark'
                                    ? QUICK_LANDMARKS
                                    : locationChips
                              ).map((chip) => (
                                  <TouchableOpacity
                                      key={chip}
                                      style={styles.locationRow}
                                      onPress={() => applyQuickPlace(chip, placeMode)}
                                  >
                                      <Icon
                                          name={
                                              placeMode === 'venue'
                                                  ? 'business-outline'
                                                  : placeMode === 'landmark'
                                                    ? 'flag-outline'
                                                    : 'location-outline'
                                          }
                                          size={22}
                                          color="#FFFFFF"
                                      />
                                      <View style={styles.locationCopy}>
                                          <Text style={styles.locationTitle}>{chip}</Text>
                                      </View>
                                  </TouchableOpacity>
                              ))
                            : null}
                        {locationSearching && locationResults.length === 0 ? (
                            <ActivityIndicator color="#FFFFFF" style={styles.locationLoader} />
                        ) : null}
                        {locationQuery.trim().length >= PLACE_SEARCH_MIN_CHARS &&
                        !locationSearching &&
                        locationResults.length === 0 ? (
                            <Text style={styles.locationEmpty}>No places found</Text>
                        ) : null}
                        {locationResults.map((row, index) => {
                            const title = row.display_name || row.name.split(',')[0];
                            const meta = [row.city, row.country].filter(Boolean).join(', ');
                            const iconName =
                                placeMode === 'venue'
                                    ? 'business-outline'
                                    : placeMode === 'landmark'
                                      ? 'flag-outline'
                                      : 'location-outline';
                            return (
                                <TouchableOpacity
                                    key={`${row.place_id || row.type}-${row.name}-${index}`}
                                    style={styles.locationRow}
                                    onPress={() => applyPlacePick(row, placeMode)}
                                >
                                    <Icon name={iconName} size={22} color="#FFFFFF" />
                                    <View style={styles.locationCopy}>
                                        <Text style={styles.locationTitle} numberOfLines={1}>
                                            {title}
                                        </Text>
                                        {meta && meta.toLowerCase() !== title.toLowerCase() ? (
                                            <Text style={styles.locationMeta} numberOfLines={1}>
                                                {meta}
                                            </Text>
                                        ) : null}
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </KeyboardAvoidingView>
                </LinearGradient>
            </Modal>

            <MatteSheet visible={sheet === 'link'} title="Learn more link" onClose={closeSheet}>
                <Text style={styles.sheetHint}>
                    Attach a URL so a Learn more sticker appears under your caption.
                </Text>
                <TextInput
                    value={linkDraft}
                    onChangeText={(next) => {
                        onLinkDraftChange(next);
                        if (linkError) setLinkError(null);
                        const normalized = normalizeHttpUrl(next);
                        if (normalized) onLinkUrlChange(normalized);
                        else if (!next.trim()) onLinkUrlChange(null);
                    }}
                    onBlur={() => {
                        if (linkDraft.trim()) commitLink(linkDraft);
                    }}
                    placeholder="Paste https://…"
                    placeholderTextColor="rgba(255,255,255,0.4)"
                    style={styles.linkInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="done"
                />
                {linkError ? <Text style={styles.linkError}>{linkError}</Text> : null}
                <View style={styles.linkActions}>
                    <TouchableOpacity
                        style={styles.linkBtn}
                        onPress={() => {
                            void (async () => {
                                try {
                                    const clip = (await Clipboard.getString()).trim();
                                    if (!clip) {
                                        gazetteerAlert('Clipboard empty', 'Copy a link first, then tap Paste.');
                                        return;
                                    }
                                    onLinkDraftChange(clip);
                                    commitLink(clip);
                                } catch {
                                    gazetteerAlert('Paste failed', 'Could not read your clipboard.');
                                }
                            })();
                        }}
                    >
                        <Text style={styles.linkBtnText}>Paste</Text>
                    </TouchableOpacity>
                    {linkUrl || linkDraft ? (
                        <TouchableOpacity
                            style={styles.linkBtn}
                            onPress={() => {
                                onLinkUrlChange(null);
                                onLinkDraftChange('');
                                setLinkError(null);
                            }}
                        >
                            <Text style={styles.linkBtnText}>Clear</Text>
                        </TouchableOpacity>
                    ) : null}
                </View>
            </MatteSheet>
        </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingBottom: 8,
    },
    backBtn: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        flex: 1,
        marginLeft: 4,
    },
    headerSpacer: {
        width: 40,
        height: 40,
    },
    scroll: {
        flex: 1,
        minHeight: 132,
    },
    scrollContent: {
        paddingBottom: 20,
    },
    previewWrap: {
        alignItems: 'center',
        paddingHorizontal: 28,
        paddingTop: 4,
        flexShrink: 0,
    },
    previewFrame: {
        backgroundColor: '#111111',
        overflow: 'hidden',
        borderRadius: 16,
    },
    emptyPick: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    limitCopy: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
        marginTop: 6,
        textAlign: 'center',
    },
    carouselRow: {
        flexDirection: 'row',
        gap: 6,
        marginTop: 6,
        paddingHorizontal: 4,
        alignItems: 'center',
    },
    thumb: {
        width: 32,
        height: 32,
        borderRadius: 6,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'transparent',
    },
    thumbOn: {
        borderColor: '#FFFFFF',
    },
    thumbAdd: {
        width: 32,
        height: 32,
        borderRadius: 6,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A2A2C',
    },
    captionBlock: {
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 8,
    },
    captionInput: {
        color: '#FFFFFF',
        fontSize: 16,
        minHeight: 36,
        maxHeight: 72,
        padding: 0,
        textAlignVertical: 'top',
    },
    charCount: {
        color: 'rgba(255,255,255,0.38)',
        fontSize: 11,
        marginTop: 2,
        textAlign: 'right',
    },
    mentionList: {
        marginTop: 8,
        borderRadius: 10,
        backgroundColor: '#1C1C1E',
        overflow: 'hidden',
    },
    mentionRow: {
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    mentionText: {
        color: '#FFFFFF',
        fontSize: 14,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 11,
        gap: 12,
    },
    rowBody: {
        flex: 1,
    },
    rowLabel: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '500',
    },
    rowMeta: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        marginTop: 2,
    },
    chipRow: {
        paddingHorizontal: 16,
        paddingBottom: 4,
        gap: 8,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: '#2A2A2C',
        maxWidth: 180,
    },
    chipOn: {
        backgroundColor: '#FFFFFF',
    },
    chipText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '500',
    },
    chipTextOn: {
        color: '#111111',
    },
    shareBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: '#000000',
    },
    draftBtn: {
        flex: 1,
        minHeight: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A2A2C',
        marginRight: 10,
    },
    draftText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    shareBtn: {
        flex: 1,
        minHeight: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    shareBtnOff: {
        opacity: 0.45,
    },
    shareText: {
        color: '#111111',
        fontSize: 16,
        fontWeight: '700',
    },
    sheetScrim: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.55)',
        justifyContent: 'flex-end',
    },
    sheetAvoid: {
        justifyContent: 'flex-end',
    },
    sheet: {
        backgroundColor: '#1C1C1E',
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        paddingHorizontal: 16,
        paddingTop: 8,
        maxHeight: '78%',
    },
    handle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.35)',
        marginBottom: 12,
    },
    sheetHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    sheetTitle: {
        color: '#FFFFFF',
        fontSize: 17,
        fontWeight: '700',
    },
    sheetDone: {
        color: '#6C8CFF',
        fontSize: 16,
        fontWeight: '700',
    },
    sheetHint: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 13,
        marginBottom: 12,
    },
    linkInput: {
        color: '#FFFFFF',
        fontSize: 16,
        backgroundColor: '#2A2A2C',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 12,
    },
    linkError: {
        color: '#FCA5A5',
        fontSize: 13,
        marginTop: 8,
    },
    linkActions: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 14,
        marginBottom: 8,
    },
    linkBtn: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.1)',
    },
    linkBtnText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    locationRoot: {
        flex: 1,
        backgroundColor: '#000000',
    },
    locationBody: {
        flex: 1,
    },
    locationHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 8,
        paddingBottom: 8,
    },
    locationHeaderBtn: {
        minWidth: 56,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    locationHeaderTitle: {
        color: '#FFFFFF',
        fontSize: 17,
        fontWeight: '700',
    },
    locationHeaderDone: {
        color: '#6C8CFF',
        fontSize: 16,
        fontWeight: '700',
    },
    locationSearchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginBottom: 8,
        borderRadius: 12,
        paddingHorizontal: 12,
        backgroundColor: '#2C2C2E',
        gap: 8,
    },
    locationSearchInput: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 16,
        paddingVertical: 11,
    },
    placeModeRow: {
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 16,
        paddingBottom: 10,
    },
    placeModeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: '#2A2A2C',
    },
    placeModeChipOn: {
        backgroundColor: '#FFFFFF',
    },
    placeModeText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
    placeModeTextOn: {
        color: '#111111',
    },
    selectedPlaces: {
        marginHorizontal: 16,
        marginBottom: 8,
        borderRadius: 12,
        backgroundColor: '#1C1C1E',
        overflow: 'hidden',
    },
    selectedPlaceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    selectedPlaceLabel: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '700',
        width: 72,
    },
    selectedPlaceValue: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    locationList: {
        flex: 1,
    },
    locationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    locationCopy: {
        flex: 1,
    },
    locationTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
    },
    locationMeta: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 13,
        marginTop: 2,
    },
    locationLoader: {
        marginTop: 24,
    },
    locationEmpty: {
        color: '#8E8E93',
        textAlign: 'center',
        paddingVertical: 24,
        fontSize: 14,
    },
});
