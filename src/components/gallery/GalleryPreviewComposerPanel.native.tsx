import React, { useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    PanResponder,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Clipboard from '@react-native-clipboard/clipboard';
import PlaceAutocompleteField, { dismissPlaceSuggestions } from '../PlaceAutocompleteField.native';
import type { LocationSuggestion } from '../../api/locations';
import { composerPlaceFieldsFromSuggestion } from '../../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../../utils/pickPlaceFeedScope';
import CarouselSlideThumb from '../CarouselSlideThumb.native';
import type { LocalCarouselItem } from '../../utils/prepareCarouselMediaForPostNative';
import { TEXT_POST_BODY_MAX_LENGTH, CAROUSEL_MAX_ITEMS as CAROUSEL_MAX } from '../../constants';
import { normalizeHttpUrl } from '../../utils/linkPreview';
import FeedLearnMoreSticker from '../FeedLearnMoreSticker.native';
import { gazetteerAlert } from '../../utils/gazetteerAlertNative';
import { hapticLight } from '../../utils/hapticsNative';

export type GalleryPickerTab = 'caption' | 'location' | 'carousel' | 'link';

const PICKER_TABS: Array<{ id: GalleryPickerTab; icon: string; title: string }> = [
    { id: 'caption', icon: 'text', title: 'Caption' },
    { id: 'location', icon: 'location', title: 'Location, venue, tag user' },
    { id: 'carousel', icon: 'albums', title: 'Add photos or videos' },
    { id: 'link', icon: 'link', title: 'Add Learn more link' },
];

/** Shared field ring — same green → yellow → pink as the Learn more link input. */
const FIELD_RING_COLORS = ['#22C55E', '#FFD400', '#FF4D9A'] as const;

function GradientField({
    colors,
    label,
    children,
}: {
    colors: [string, string, ...string[]];
    label: string;
    children: React.ReactNode;
}) {
    return (
        <LinearGradient colors={colors} style={styles.gradientRing}>
            <View style={styles.gradientInner}>
                <Text style={styles.fieldLabel}>{label}</Text>
                {children}
            </View>
        </LinearGradient>
    );
}

type Props = {
    cardTab: GalleryPickerTab;
    onCardTabChange: (tab: GalleryPickerTab) => void;
    cardBodyExpanded: boolean;
    onToggleExpanded: () => void;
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
    carouselItems: LocalCarouselItem[];
    carouselActiveIndex: number;
    onCarouselIndexChange: (index: number) => void;
    onAddCarousel: () => void;
    onRemoveCarouselItem: (index: number) => void;
    onReorderCarouselItems: (fromIndex: number, toIndex: number) => void;
    isSavingDraft: boolean;
    onSaveDraft: () => void;
    canSave: boolean;
    /** Newsfeed posts only. Hidden for Shorts. */
    onSchedule?: () => void;
    scheduleLabel?: string | null;
    onClearSchedule?: () => void;
    /** Newsfeed Learn more URL (hidden for Shorts). */
    showLinkTab?: boolean;
    linkUrl?: string | null;
    onLinkUrlChange?: (url: string | null) => void;
    linkDraft?: string;
    onLinkDraftChange?: (draft: string) => void;
};

/** Web GalleryPreviewPage bottom sheet: snap picker + caption/location/carousel. */
export default function GalleryPreviewComposerPanel({
    cardTab,
    onCardTabChange,
    cardBodyExpanded,
    onToggleExpanded,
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
    carouselItems,
    carouselActiveIndex,
    onCarouselIndexChange,
    onAddCarousel,
    onRemoveCarouselItem,
    onReorderCarouselItems,
    isSavingDraft,
    onSaveDraft,
    canSave,
    onSchedule,
    scheduleLabel,
    onClearSchedule,
    showLinkTab = true,
    linkUrl = null,
    onLinkUrlChange,
    linkDraft: linkDraftProp,
    onLinkDraftChange,
}: Props) {
    const thumbRectsRef = useRef<Array<{ x: number; width: number }>>([]);
    const thumbHostRefs = useRef<Array<View | null>>([]);
    const draggingIndexRef = useRef<number | null>(null);
    const onReorderRef = useRef(onReorderCarouselItems);
    const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
    const [localLinkDraft, setLocalLinkDraft] = useState(linkUrl || '');
    const [linkError, setLinkError] = useState<string | null>(null);
    const linkDraft = linkDraftProp ?? localLinkDraft;
    const setLinkDraft = onLinkDraftChange ?? setLocalLinkDraft;

    onReorderRef.current = onReorderCarouselItems;

    const visibleTabs = useMemo(
        () => (showLinkTab ? PICKER_TABS : PICKER_TABS.filter((tab) => tab.id !== 'link')),
        [showLinkTab],
    );

    const commitLink = (raw: string) => {
        const normalized = normalizeHttpUrl(raw);
        if (!normalized) {
            setLinkError('Enter a valid http(s) URL.');
            return false;
        }
        setLinkDraft(normalized);
        onLinkUrlChange?.(normalized);
        setLinkError(null);
        return true;
    };

    React.useEffect(() => {
        if (linkUrl) setLinkDraft(linkUrl);
        if (!linkUrl) setLinkError(null);
    }, [linkUrl]);

    const setDragging = (index: number | null) => {
        draggingIndexRef.current = index;
        setDraggingIndex(index);
    };

    const handleTabPress = (tab: GalleryPickerTab) => {
        onCardTabChange(tab);
        if (!cardBodyExpanded) onToggleExpanded();
    };

    const findThumbIndexAtX = (pageX: number) => {
        for (let i = 0; i < thumbRectsRef.current.length; i++) {
            const rect = thumbRectsRef.current[i];
            if (!rect) continue;
            if (pageX >= rect.x && pageX <= rect.x + rect.width) return i;
        }
        return null;
    };

    const carouselPanResponder = useRef(
        PanResponder.create({
            onMoveShouldSetPanResponder: () => draggingIndexRef.current !== null,
            onPanResponderMove: (evt) => {
                const from = draggingIndexRef.current;
                if (from === null) return;
                const target = findThumbIndexAtX(evt.nativeEvent.pageX);
                if (target === null || target === from) return;
                onReorderRef.current(from, target);
                setDragging(target);
            },
            onPanResponderRelease: () => setDragging(null),
            onPanResponderTerminate: () => setDragging(null),
        }),
    ).current;

    return (
        <View style={styles.sheet}>
            <TouchableOpacity style={styles.grabberRow} onPress={onToggleExpanded} activeOpacity={0.85}>
                <View style={styles.grabber} />
                <Text style={styles.grabberHint}>
                    {cardBodyExpanded ? 'Drag down to collapse' : 'Tap to expand'}
                </Text>
            </TouchableOpacity>

            <View style={styles.pickerHeader}>
                <View style={styles.pickerRail}>
                    {visibleTabs.map((tab) => {
                        const isActive = cardTab === tab.id;
                        const linkActive = tab.id === 'link' && Boolean(linkUrl);
                        return (
                            <TouchableOpacity
                                key={tab.id}
                                style={styles.pickerSlot}
                                onPress={() => handleTabPress(tab.id)}
                                accessibilityLabel={tab.title}
                            >
                                <View
                                    style={[
                                        styles.pickerRing,
                                        isActive && styles.pickerRingActive,
                                        linkActive && !isActive ? styles.pickerRingLinked : null,
                                    ]}
                                >
                                    <View style={[styles.pickerDisc, isActive && styles.pickerDiscActive]}>
                                        <Icon
                                            name={linkActive ? 'link' : tab.icon}
                                            size={16}
                                            color={linkActive && !isActive ? '#FDE68A' : '#FFFFFF'}
                                        />
                                    </View>
                                </View>
                                {tab.id === 'carousel' && carouselItems.length > 0 ? (
                                    <View style={styles.carouselBadge}>
                                        <Text style={styles.carouselBadgeText}>{carouselItems.length}</Text>
                                    </View>
                                ) : null}
                                {tab.id === 'link' && linkUrl ? (
                                    <View style={styles.linkBadge}>
                                        <View style={styles.linkBadgeDot} />
                                    </View>
                                ) : null}
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {onSchedule ? (
                    <TouchableOpacity
                        style={styles.saveBtn}
                        onPress={onSchedule}
                        accessibilityRole="button"
                        accessibilityLabel="Schedule post"
                    >
                        <Icon name="time-outline" size={22} color="#FFFFFF" />
                    </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                    style={[styles.saveBtn, isSavingDraft && styles.saveBtnActive]}
                    onPress={onSaveDraft}
                    disabled={!canSave || isSavingDraft}
                    accessibilityLabel={isSavingDraft ? 'Saving draft' : 'Save to drafts'}
                >
                    {isSavingDraft ? (
                        <ActivityIndicator size="small" color="#111827" />
                    ) : (
                        <Icon
                            name="bookmark-outline"
                            size={20}
                            color={canSave ? '#FFFFFF' : 'rgba(255,255,255,0.4)'}
                        />
                    )}
                </TouchableOpacity>
            </View>

            {scheduleLabel ? (
                <View style={styles.scheduleBadge}>
                    <Icon name="time-outline" size={14} color="#111111" />
                    <Text style={styles.scheduleBadgeText} numberOfLines={1}>
                        {scheduleLabel}
                    </Text>
                    <TouchableOpacity
                        onPress={onClearSchedule}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Clear schedule"
                    >
                        <Icon name="close" size={16} color="#111111" />
                    </TouchableOpacity>
                </View>
            ) : null}

            {cardBodyExpanded ? (
                <ScrollView
                    style={styles.body}
                    contentContainerStyle={styles.bodyContent}
                    keyboardShouldPersistTaps="always"
                    nestedScrollEnabled
                    removeClippedSubviews={false}
                    onScrollBeginDrag={dismissPlaceSuggestions}
                >
                    {cardTab === 'caption' ? (
                        <View style={styles.section}>
                            <Text style={styles.sectionLabel}>Caption</Text>
                            <LinearGradient
                                colors={[...FIELD_RING_COLORS]}
                                style={styles.gradientRing}
                            >
                                <View style={styles.captionInner}>
                                    <TextInput
                                        value={caption}
                                        onChangeText={onCaptionChange}
                                        placeholder="Write a caption..."
                                        placeholderTextColor="rgba(255,255,255,0.4)"
                                        style={styles.captionInput}
                                        multiline
                                        maxLength={TEXT_POST_BODY_MAX_LENGTH}
                                    />
                                    {mentionSuggestions.length > 0 ? (
                                        <View style={styles.mentionList}>
                                            {mentionSuggestions.map((h) => (
                                                <TouchableOpacity
                                                    key={h}
                                                    onPress={() =>
                                                        onInsertMention(h.startsWith('@') ? h : `@${h}`)
                                                    }
                                                    style={styles.mentionRow}
                                                >
                                                    <Text style={styles.mentionText}>{h}</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    ) : null}
                                </View>
                            </LinearGradient>
                            <Text style={styles.charCount}>
                                {caption.length}/{TEXT_POST_BODY_MAX_LENGTH}
                            </Text>
                        </View>
                    ) : null}

                    {cardTab === 'location' ? (
                        <View style={styles.section}>
                            <GradientField colors={[...FIELD_RING_COLORS]} label="STORY LOCATION">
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
                            </GradientField>
                            <GradientField colors={[...FIELD_RING_COLORS]} label="VENUE">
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
                            </GradientField>
                            <GradientField colors={[...FIELD_RING_COLORS]} label="LANDMARK">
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
                            </GradientField>
                            <GradientField colors={[...FIELD_RING_COLORS]} label="TAG USER">
                                <TouchableOpacity
                                    style={styles.tagUserBtn}
                                    onPress={() => {
                                        dismissPlaceSuggestions();
                                        onOpenTagModal();
                                    }}
                                >
                                    <LinearGradient
                                        colors={[...FIELD_RING_COLORS]}
                                        style={styles.tagUserIconRing}
                                    >
                                        <View style={styles.tagUserIcon}>
                                            <Icon name="person-outline" size={14} color="#FFFFFF" />
                                        </View>
                                    </LinearGradient>
                                    <Text
                                        style={[
                                            styles.tagUserText,
                                            taggedUsers.length > 0 && styles.tagUserTextActive,
                                        ]}
                                        numberOfLines={2}
                                    >
                                        {taggedUsers.length > 0
                                            ? taggedUsers.map((h) => `@${h.replace(/^@/, '')}`).join(', ')
                                            : 'Tag user'}
                                    </Text>
                                </TouchableOpacity>
                            </GradientField>
                        </View>
                    ) : null}

                    {cardTab === 'carousel' ? (
                        <View style={styles.section}>
                            <Text style={styles.carouselHint}>
                                Add up to {CAROUSEL_MAX} images or videos for a carousel post. Hold and
                                drag a thumbnail to reorder.
                            </Text>
                            <TouchableOpacity
                                style={[
                                    styles.addCarouselBtn,
                                    carouselItems.length >= CAROUSEL_MAX && styles.addCarouselBtnDisabled,
                                ]}
                                onPress={onAddCarousel}
                                disabled={carouselItems.length >= CAROUSEL_MAX}
                            >
                                <Icon name="add" size={20} color="#FFFFFF" />
                                <Text style={styles.addCarouselText}>
                                    Add photos or videos ({carouselItems.length}/{CAROUSEL_MAX})
                                </Text>
                            </TouchableOpacity>
                            <View style={styles.carouselGrid} {...carouselPanResponder.panHandlers}>
                                {carouselItems.map((item, index) => (
                                    <View
                                        key={`${item.uri}-${index}`}
                                        ref={(node) => {
                                            thumbHostRefs.current[index] = node;
                                        }}
                                        style={styles.carouselThumbHost}
                                        onLayout={() => {
                                            thumbHostRefs.current[index]?.measureInWindow((x, _y, width) => {
                                                thumbRectsRef.current[index] = { x, width };
                                            });
                                        }}
                                    >
                                        <TouchableOpacity
                                            onPress={() => onCarouselIndexChange(index)}
                                            onLongPress={() => {
                                                if (carouselItems.length > 1) setDragging(index);
                                            }}
                                            delayLongPress={220}
                                            style={[
                                                styles.carouselThumbWrap,
                                                index === carouselActiveIndex &&
                                                    styles.carouselThumbWrapActive,
                                                draggingIndex === index && styles.carouselThumbWrapDragging,
                                            ]}
                                        >
                                            {item.type === 'video' ? (
                                                <CarouselSlideThumb
                                                    size={72}
                                                    uri={item.uri}
                                                    type="video"
                                                    allowPausedVideo
                                                />
                                            ) : (
                                                <CarouselSlideThumb size={72} uri={item.uri} type="image" />
                                            )}
                                            <View style={styles.carouselIndexBadge}>
                                                <Text style={styles.carouselIndexText}>{index + 1}</Text>
                                            </View>
                                        </TouchableOpacity>
                                        {carouselItems.length > 1 ? (
                                            <TouchableOpacity
                                                style={styles.removeThumb}
                                                onPress={() => onRemoveCarouselItem(index)}
                                            >
                                                <Icon name="close" size={12} color="#FFFFFF" />
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                ))}
                            </View>
                        </View>
                    ) : null}

                    {cardTab === 'link' && showLinkTab ? (
                        <View style={styles.section}>
                            <Text style={styles.sectionLabel}>Learn more link</Text>
                            <Text style={styles.carouselHint}>
                                Attach a URL so a Learn more sticker appears under your caption on
                                image and video posts.
                            </Text>
                            <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.gradientRing}>
                                <View style={styles.gradientInner}>
                                    <Text style={styles.fieldLabel}>URL</Text>
                                    <TextInput
                                        value={linkDraft}
                                        onChangeText={(next) => {
                                            setLinkDraft(next);
                                            if (linkError) setLinkError(null);
                                            const normalized = normalizeHttpUrl(next);
                                            if (normalized) {
                                                onLinkUrlChange?.(normalized);
                                            } else if (!next.trim()) {
                                                onLinkUrlChange?.(null);
                                            }
                                        }}
                                        onBlur={() => {
                                            if (linkDraft.trim()) commitLink(linkDraft);
                                        }}
                                        onSubmitEditing={() => {
                                            if (commitLink(linkDraft)) hapticLight();
                                        }}
                                        placeholder="Paste https://…"
                                        placeholderTextColor="rgba(255,255,255,0.4)"
                                        style={styles.linkInput}
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                        keyboardType="url"
                                        textContentType="URL"
                                        returnKeyType="done"
                                    />
                                </View>
                            </LinearGradient>
                            {linkError ? <Text style={styles.linkError}>{linkError}</Text> : null}
                            <View style={styles.linkActions}>
                                <TouchableOpacity
                                    style={styles.linkSecondaryBtn}
                                    onPress={() => {
                                        void (async () => {
                                            try {
                                                const clip = (await Clipboard.getString()).trim();
                                                if (!clip) {
                                                    gazetteerAlert(
                                                        'Clipboard empty',
                                                        'Copy a link first, then tap Paste.',
                                                    );
                                                    return;
                                                }
                                                setLinkDraft(clip);
                                                if (commitLink(clip)) hapticLight();
                                            } catch {
                                                gazetteerAlert('Paste failed', 'Could not read your clipboard.');
                                            }
                                        })();
                                    }}
                                    accessibilityLabel="Paste from clipboard"
                                >
                                    <Icon name="clipboard-outline" size={15} color="#FFFFFF" />
                                    <Text style={styles.linkSecondaryText}>Paste</Text>
                                </TouchableOpacity>
                                {linkUrl ? (
                                    <TouchableOpacity
                                        style={styles.linkSecondaryBtn}
                                        onPress={() => {
                                            onLinkUrlChange?.(null);
                                            setLinkDraft('');
                                            setLinkError(null);
                                            hapticLight();
                                        }}
                                        accessibilityLabel="Clear link"
                                    >
                                        <Icon name="trash-outline" size={15} color="#FCA5A5" />
                                        <Text style={[styles.linkSecondaryText, styles.linkDangerText]}>
                                            Clear
                                        </Text>
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                            <TouchableOpacity
                                style={[
                                    styles.linkSaveBtn,
                                    normalizeHttpUrl(linkDraft) ? styles.linkSaveBtnActive : null,
                                ]}
                                onPress={() => {
                                    if (commitLink(linkDraft)) hapticLight();
                                }}
                                accessibilityLabel="Save link"
                            >
                                <Text
                                    style={[
                                        styles.linkSaveText,
                                        normalizeHttpUrl(linkDraft) ? styles.linkSaveTextActive : null,
                                    ]}
                                >
                                    Save link
                                </Text>
                            </TouchableOpacity>
                            {(linkUrl || normalizeHttpUrl(linkDraft)) ? (
                                <View style={styles.linkPreviewWrap}>
                                    <Text style={styles.sectionLabel}>Preview on post</Text>
                                    <FeedLearnMoreSticker
                                        align="start"
                                        size="compact"
                                        onPress={() => handleTabPress('link')}
                                    />
                                    <Text style={styles.linkPreviewUrl} numberOfLines={2}>
                                        {linkUrl || normalizeHttpUrl(linkDraft)}
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                    ) : null}
                </ScrollView>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    sheet: {
        borderTopWidth: 1.5,
        borderTopColor: 'rgba(255,255,255,0.65)',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: '#000000',
        maxHeight: '48%',
    },
    grabberRow: {
        alignItems: 'center',
        paddingTop: 8,
        paddingBottom: 6,
    },
    grabber: {
        width: 64,
        height: 5,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.5)',
    },
    grabberHint: {
        marginTop: 4,
        fontSize: 10,
        color: 'rgba(255,255,255,0.6)',
    },
    pickerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(0,0,0,0.25)',
        paddingBottom: 8,
        paddingTop: 4,
    },
    pickerRail: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        paddingHorizontal: 4,
    },
    pickerSlot: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 4,
    },
    pickerRing: {
        padding: 2,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.78)',
    },
    pickerRingActive: {
        backgroundColor: '#FFFFFF',
        shadowColor: '#FFFFFF',
        shadowOpacity: 0.22,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 0 },
        elevation: 4,
    },
    pickerDisc: {
        width: 34,
        height: 34,
        borderRadius: 17,
        backgroundColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    pickerDiscActive: {
        width: 38,
        height: 38,
        borderRadius: 19,
    },
    pickerRingLinked: {
        backgroundColor: 'rgba(253, 230, 138, 0.9)',
    },
    carouselBadge: {
        position: 'absolute',
        top: 0,
        right: 2,
        minWidth: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: 'rgba(255,255,255,0.9)',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
    },
    carouselBadgeText: { color: '#000', fontSize: 9, fontWeight: '800' },
    linkBadge: {
        position: 'absolute',
        top: 0,
        right: 4,
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    linkBadgeDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#FDE68A',
    },
    linkInput: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '600',
        paddingVertical: 8,
        minHeight: 40,
    },
    linkError: {
        color: '#FCA5A5',
        fontSize: 12,
        fontWeight: '600',
    },
    linkActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
    },
    linkSecondaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.18)',
    },
    linkSecondaryText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
    linkDangerText: {
        color: '#FCA5A5',
    },
    linkSaveBtn: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.28)',
        opacity: 0.55,
    },
    linkSaveBtnActive: {
        opacity: 1,
        backgroundColor: '#FFFFFF',
        borderColor: '#FFFFFF',
    },
    linkSaveText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    linkSaveTextActive: {
        color: '#111827',
    },
    linkPreviewWrap: {
        gap: 8,
        marginTop: 4,
    },
    linkPreviewUrl: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
    },
    saveBtn: {
        padding: 10,
        marginRight: 8,
        borderRadius: 12,
    },
    scheduleBadge: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginLeft: 16,
        marginBottom: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 18,
        backgroundColor: '#FFFFFF',
        maxWidth: '92%',
    },
    scheduleBadgeText: {
        color: '#111111',
        fontSize: 13,
        fontWeight: '700',
        flexShrink: 1,
    },
    saveBtnActive: {
        backgroundColor: '#FFFFFF',
    },
    body: { maxHeight: 280 },
    bodyContent: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 },
    section: { gap: 10 },
    sectionLabel: {
        fontSize: 12,
        fontWeight: '600',
        color: 'rgba(255,255,255,0.7)',
    },
    gradientRing: {
        borderRadius: 16,
        padding: 1.5,
    },
    gradientInner: {
        borderRadius: 14,
        backgroundColor: '#020617',
        overflow: 'hidden',
        paddingHorizontal: 14,
        paddingBottom: 10,
    },
    fieldLabel: {
        paddingTop: 10,
        paddingBottom: 4,
        fontSize: 11,
        fontWeight: '700',
        color: 'rgba(255,255,255,0.55)',
        letterSpacing: 0.6,
    },
    captionInner: {
        borderRadius: 14,
        backgroundColor: '#020617',
        minHeight: 88,
    },
    captionInput: {
        minHeight: 88,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: '#FFFFFF',
        fontSize: 14,
        textAlignVertical: 'top',
    },
    charCount: {
        alignSelf: 'flex-end',
        fontSize: 11,
        color: 'rgba(255,255,255,0.4)',
    },
    mentionList: {
        borderTopWidth: 1,
        borderTopColor: 'rgba(255,255,255,0.12)',
    },
    mentionRow: { paddingHorizontal: 12, paddingVertical: 10 },
    mentionText: { color: '#E5E7EB', fontSize: 14 },
    tagUserBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingBottom: 4,
    },
    tagUserIconRing: {
        width: 28,
        height: 28,
        borderRadius: 14,
        padding: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tagUserIcon: {
        width: '100%',
        height: '100%',
        borderRadius: 13,
        backgroundColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    tagUserText: { flex: 1, fontSize: 14, color: 'rgba(255,255,255,0.5)' },
    tagUserTextActive: { color: '#FFFFFF' },
    carouselHint: { fontSize: 12, color: 'rgba(255,255,255,0.6)', lineHeight: 18 },
    addCarouselBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.1)',
    },
    addCarouselBtnDisabled: { opacity: 0.5 },
    addCarouselText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
    carouselGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    carouselThumbHost: { position: 'relative' },
    carouselThumbWrap: {
        width: 72,
        height: 72,
        borderRadius: 10,
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: 'transparent',
    },
    carouselThumbWrapActive: { borderColor: '#FFFFFF' },
    carouselThumbWrapDragging: {
        borderColor: '#F472B6',
        transform: [{ scale: 1.06 }],
    },
    carouselIndexBadge: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.72)',
        alignItems: 'center',
        paddingVertical: 2,
    },
    carouselIndexText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
    removeThumb: {
        position: 'absolute',
        top: -4,
        right: -4,
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: 'rgba(0,0,0,0.75)',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
