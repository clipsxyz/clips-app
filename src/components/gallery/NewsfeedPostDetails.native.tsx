import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    Image,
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
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Clipboard from '@react-native-clipboard/clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PlaceAutocompleteField, { dismissPlaceSuggestions } from '../PlaceAutocompleteField.native';
import type { LocationSuggestion } from '../../api/locations';
import { composerPlaceFieldsFromSuggestion } from '../../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../../utils/pickPlaceFeedScope';
import { TEXT_POST_BODY_MAX_LENGTH, CAROUSEL_MAX_ITEMS } from '../../constants';
import { normalizeHttpUrl } from '../../utils/linkPreview';
import { gazetteerAlert } from '../../utils/gazetteerAlertNative';
import { getVisitedFeedPlaces } from '../../utils/visitedFeedPlaces';
import type { LocalCarouselItem } from '../../utils/prepareCarouselMediaForPostNative';
import type { User } from '../../types';
import type { NewsfeedFrameRatio } from './NewsfeedRatioStage.native';
import NewsfeedFramedMedia from './NewsfeedFramedMedia.native';
import { SQUARE_COVER_FOCUS_Y } from '../../utils/newsfeedSquareFraming';

type SheetKind = 'location' | 'link' | null;

type Props = {
    user: User | null;
    items: LocalCarouselItem[];
    activeIndex: number;
    onActiveIndexChange: (index: number) => void;
    ratio: NewsfeedFrameRatio;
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
    const [sheet, setSheet] = useState<SheetKind>(null);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const restingWindowHeight = useRef(Dimensions.get('window').height);
    const [linkError, setLinkError] = useState<string | null>(null);
    const active = items[activeIndex] || items[0];
    const aspect = ratio === 'square' ? 1 : 4 / 5;

    useEffect(() => {
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const show = Keyboard.addListener(showEvent, (event) => {
            const kb = event.endCoordinates?.height ?? 0;
            const windowH = Dimensions.get('window').height;
            const shrunkBy = restingWindowHeight.current - windowH;
            // If the activity already resized, Share is above the keyboard.
            setKeyboardHeight(shrunkBy > 80 ? 0 : kb);
        });
        const hide = Keyboard.addListener(hideEvent, () => {
            setKeyboardHeight(0);
            restingWindowHeight.current = Dimensions.get('window').height;
        });
        return () => {
            show.remove();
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
    };

    const sharePad =
        keyboardHeight > 0 ? keyboardHeight + 8 : Math.max(insets.bottom, 12);

    return (
        <KeyboardAvoidingView
            style={styles.root}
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
                <TouchableOpacity
                    onPress={onSaveDraft}
                    disabled={isSavingDraft || items.length === 0}
                    accessibilityLabel="Save draft"
                >
                    {isSavingDraft ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                        <Text style={styles.saveDraft}>Draft</Text>
                    )}
                </TouchableOpacity>
            </View>

            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                onScrollBeginDrag={() => {
                    dismissPlaceSuggestions();
                    Keyboard.dismiss();
                }}
            >
                <Pressable onPress={() => Keyboard.dismiss()} style={styles.previewWrap}>
                    <View style={[styles.previewFrame, { aspectRatio: aspect }]}>
                        {active?.uri ? (
                            <NewsfeedFramedMedia
                                uri={active.uri}
                                mediaType={active.type === 'video' ? 'video' : 'image'}
                                ratio={ratio}
                                focusY={focusY}
                            />
                        ) : (
                            <TouchableOpacity style={styles.emptyPick} onPress={onAddMedia}>
                                <Icon name="images-outline" size={32} color="#9CA3AF" />
                            </TouchableOpacity>
                        )}
                    </View>
                    <Text style={styles.limitCopy}>
                        {items.length >= CAROUSEL_MAX_ITEMS
                            ? `Carousel full · ${CAROUSEL_MAX_ITEMS} of ${CAROUSEL_MAX_ITEMS}`
                            : `${items.length} of ${CAROUSEL_MAX_ITEMS} · you can add up to ${CAROUSEL_MAX_ITEMS}`}
                    </Text>
                    <View style={styles.carouselRow}>
                        {items.map((item, index) => (
                            <TouchableOpacity
                                key={`${item.uri}-${index}`}
                                onPress={() => onActiveIndexChange(index)}
                                style={[
                                    styles.thumb,
                                    index === activeIndex && styles.thumbOn,
                                ]}
                            >
                                <Image source={{ uri: item.uri }} style={styles.thumbImage} />
                            </TouchableOpacity>
                        ))}
                        {items.length < CAROUSEL_MAX_ITEMS ? (
                            <TouchableOpacity
                                style={styles.thumbAdd}
                                onPress={onAddMedia}
                                accessibilityLabel={`Add photos or videos, ${items.length} of ${CAROUSEL_MAX_ITEMS}`}
                            >
                                <Icon name="add" size={18} color="#FFFFFF" />
                            </TouchableOpacity>
                        ) : null}
                    </View>
                </Pressable>

                <View style={styles.captionBlock}>
                    <TextInput
                        value={caption}
                        onChangeText={onCaptionChange}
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
                                    onPress={() => onInsertMention(h.startsWith('@') ? h : `@${h}`)}
                                    style={styles.mentionRow}
                                >
                                    <Text style={styles.mentionText}>{h}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    ) : null}
                    <Text style={styles.charCount}>
                        {caption.length}/{TEXT_POST_BODY_MAX_LENGTH}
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
                    onPress={() => setSheet('location')}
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

            <View style={[styles.shareBar, { paddingBottom: sharePad }]}>
                <TouchableOpacity
                    style={[styles.shareBtn, (isUploading || items.length === 0) && styles.shareBtnOff]}
                    onPress={() => {
                        Keyboard.dismiss();
                        onShare();
                    }}
                    disabled={isUploading || items.length === 0}
                    accessibilityRole="button"
                    accessibilityLabel={scheduledLabel ? 'Schedule' : 'Share'}
                >
                    {isUploading ? (
                        <ActivityIndicator color="#FFFFFF" />
                    ) : (
                        <Text style={styles.shareText}>{scheduledLabel ? 'Schedule' : 'Share'}</Text>
                    )}
                </TouchableOpacity>
            </View>

            <MatteSheet
                visible={sheet === 'location'}
                title="Add location"
                onClose={closeSheet}
            >
                <ScrollView
                    keyboardShouldPersistTaps="always"
                    onScrollBeginDrag={dismissPlaceSuggestions}
                >
                    <Text style={styles.fieldLabel}>Story location</Text>
                    <PlaceAutocompleteField
                        bare
                        showIcon={false}
                        mode="location"
                        value={location}
                        onChange={onLocationChange}
                        onSelectSuggestion={(s: LocationSuggestion) => {
                            warmPlaceGeocode(s);
                            const fields = composerPlaceFieldsFromSuggestion(s);
                            onLocationChange(fields.location);
                            if (fields.venue) onVenueChange(fields.venue);
                            if (fields.landmark) onLandmarkChange(fields.landmark);
                        }}
                        placeholder="Add story location"
                    />
                    <Text style={styles.fieldLabel}>Venue</Text>
                    <PlaceAutocompleteField
                        bare
                        showIcon={false}
                        mode="venue"
                        value={venue}
                        onChange={onVenueChange}
                        onSelectSuggestion={(s: LocationSuggestion) => {
                            warmPlaceGeocode(s);
                            const fields = composerPlaceFieldsFromSuggestion(s);
                            if (fields.location) onLocationChange(fields.location);
                            onVenueChange(fields.venue || fields.location);
                            if (fields.landmark) onLandmarkChange(fields.landmark);
                        }}
                        placeholder="Add venue"
                    />
                    <Text style={styles.fieldLabel}>Landmark</Text>
                    <PlaceAutocompleteField
                        bare
                        showIcon={false}
                        mode="landmark"
                        value={landmark}
                        onChange={onLandmarkChange}
                        onSelectSuggestion={(s: LocationSuggestion) => {
                            warmPlaceGeocode(s);
                            const fields = composerPlaceFieldsFromSuggestion(s);
                            if (fields.location) onLocationChange(fields.location);
                            if (fields.venue) onVenueChange(fields.venue);
                            onLandmarkChange(fields.landmark || fields.location);
                        }}
                        placeholder="Add landmark (optional)"
                    />
                </ScrollView>
            </MatteSheet>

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
    saveDraft: {
        color: 'rgba(255,255,255,0.7)',
        fontSize: 14,
        fontWeight: '600',
        paddingHorizontal: 8,
    },
    scroll: {
        flex: 1,
    },
    scrollContent: {
        paddingBottom: 16,
    },
    previewWrap: {
        alignItems: 'center',
        paddingHorizontal: 28,
        paddingTop: 8,
    },
    previewFrame: {
        width: '100%',
        maxWidth: 280,
        backgroundColor: '#111111',
        overflow: 'hidden',
    },
    emptyPick: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 180,
    },
    limitCopy: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
        marginTop: 10,
        textAlign: 'center',
    },
    carouselRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 10,
        justifyContent: 'center',
    },
    thumb: {
        width: 36,
        height: 36,
        borderRadius: 6,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'transparent',
    },
    thumbOn: {
        borderColor: '#FFFFFF',
    },
    thumbImage: {
        width: '100%',
        height: '100%',
    },
    thumbAdd: {
        width: 36,
        height: 36,
        borderRadius: 6,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#2A2A2C',
    },
    captionBlock: {
        paddingHorizontal: 16,
        paddingTop: 18,
        paddingBottom: 8,
    },
    captionInput: {
        color: '#FFFFFF',
        fontSize: 16,
        minHeight: 44,
        padding: 0,
        textAlignVertical: 'top',
    },
    charCount: {
        color: 'rgba(255,255,255,0.38)',
        fontSize: 12,
        marginTop: 6,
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
        paddingVertical: 14,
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
        paddingBottom: 8,
        gap: 8,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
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
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: '#000000',
    },
    shareBtn: {
        minHeight: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#5B6CFF',
    },
    shareBtnOff: {
        opacity: 0.45,
    },
    shareText: {
        color: '#FFFFFF',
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
    fieldLabel: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 0.3,
        marginTop: 12,
        marginBottom: 6,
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
});
