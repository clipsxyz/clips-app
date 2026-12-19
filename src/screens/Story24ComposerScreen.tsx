import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    ActivityIndicator,
    Image,
    Keyboard,
    KeyboardAvoidingView,
    LayoutChangeEvent,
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
import LinearGradient from 'react-native-linear-gradient';
import StoryLocationPicker from '../components/StoryLocationPicker.native';
import Video, { type VideoRef } from 'react-native-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/Auth';
import { isMockMode } from '../config/runtimeEnv';
import { hapticLight } from '../utils/hapticsNative';
import StickerOverlayNative from '../components/StickerOverlay.native';
import StoryNewsHeadlineScaffold, {
    NEWS_HEADLINE_CTA_LABEL,
} from '../components/StoryNewsHeadlineScaffold.native';
import TaggedUserOverlayNative, {
    type TaggedUserOverlayItem,
} from '../components/TaggedUserOverlay.native';
import UserTaggingModalNative from '../components/UserTaggingModal.native';
import type { StickerOverlay } from '../types';
import {
    clampStickerY,
    STORY_STICKER_SAFE_ZONE_BOTTOM,
    STORY_STICKER_SAFE_ZONE_TOP,
} from '../utils/stickerLayoutNative';
import { publishMediaStory24 } from '../utils/publishStoryNative';
import SchedulePostSheet, { formatScheduleWhen } from '../components/SchedulePostSheet.native';
import { prepareMediaForPostNative } from '../utils/prepareMediaForPostNative';
import { VideoCompressCancelled } from '../utils/compressVideoForUploadNative';
import { showUploadOverlayNative } from '../utils/uploadOverlayNative';
import { ox } from '../constants/nativeOpticalScale';
import { normalizeHttpUrl } from '../utils/linkPreview';
import {
    DEFAULT_STORY_CAPTION_LOOK,
    STORY_CAPTION_COLORS,
    STORY_CAPTION_FONT_PRESETS,
    nextStoryCaptionAlign,
    nextStoryCaptionBackground,
    storyCaptionFontTextStyle,
    storyCaptionLookFromOverlay,
    storyCaptionPaint,
    type StoryCaptionAlign,
    type StoryCaptionLook,
} from '../utils/storyCaptionStyleNative';

type StoryAudience = 'public' | 'close_friends' | 'only_me';
type RailAction = 'text' | 'location' | 'link' | 'tag' | 'schedule' | 'audience';

/** Default caption overlay sits mid-canvas, below the header chrome. */
const CAPTION_STICKER_Y = 50;
const CAPTION_STICKER_MIN_Y = 18;
const TAG_STICKER_MIN_Y = 24;
/** Instagram Story text has no published hard cap; ~250 is the usual visible 9:16 limit. */
const CAPTION_MAX_CHARS = 250;
const CAPTION_STICKER_ID = 'story-caption';
/** Spawn free-move stickers mid-canvas so they aren't under the footer rail. */
const DEFAULT_STICKER_Y = 50;

function normalizeStoryLinkUrl(rawUrl: string): string | null {
    return normalizeHttpUrl(rawUrl);
}

function audienceLabel(audience: StoryAudience): string {
    if (audience === 'close_friends') return 'Followers';
    if (audience === 'only_me') return 'Private';
    return 'Public';
}

function audienceHint(audience: StoryAudience): string {
    if (audience === 'close_friends') return 'Followers can view this Short';
    if (audience === 'only_me') return 'Only you can view this Short';
    return 'Anyone can view this Short';
}

function audiencePillColors(audience: StoryAudience): { bg: string; text: string; rail: string } {
    if (audience === 'close_friends') {
        return { bg: 'rgba(16,185,129,0.28)', text: '#6EE7B7', rail: 'rgba(16,185,129,0.55)' };
    }
    if (audience === 'only_me') {
        return { bg: 'rgba(148,163,184,0.28)', text: '#E2E8F0', rail: 'rgba(148,163,184,0.55)' };
    }
    return { bg: 'rgba(56,189,248,0.28)', text: '#7DD3FC', rail: 'rgba(56,189,248,0.55)' };
}

function RailIcon({ action }: { action: RailAction }) {
    if (action === 'text') {
        return <Text style={styles.railTypeIcon}>Aa</Text>;
    }
    if (action === 'location') return <Icon name="location-outline" size={20} color="#FFFFFF" />;
    if (action === 'link') return <Icon name="link-outline" size={20} color="#FFFFFF" />;
    if (action === 'tag') return <Icon name="person-outline" size={20} color="#FFFFFF" />;
    if (action === 'schedule') return <Icon name="time-outline" size={20} color="#FFFFFF" />;
    return <Icon name="people-outline" size={20} color="#FFFFFF" />;
}

function buildCaptionSticker(
    caption: string,
    existing?: Pick<
        StickerOverlay,
        | 'x'
        | 'y'
        | 'scale'
        | 'rotation'
        | 'textColor'
        | 'fontStyle'
        | 'textBackground'
        | 'textAlign'
    > | null,
    look: StoryCaptionLook = DEFAULT_STORY_CAPTION_LOOK,
): StickerOverlay | null {
    const text = caption.slice(0, CAPTION_MAX_CHARS);
    if (!text.trim()) return null;
    const resolved = storyCaptionLookFromOverlay({
        textColor: existing?.textColor || look.textColor,
        fontStyle: existing?.fontStyle || look.fontStyle,
        textBackground: existing?.textBackground || look.textBackground,
        textAlign: existing?.textAlign || look.textAlign,
    });
    return {
        id: CAPTION_STICKER_ID,
        stickerId: CAPTION_STICKER_ID,
        sticker: { id: CAPTION_STICKER_ID, name: text.trim(), category: 'Text', isTrending: false },
        x: existing?.x ?? 50,
        y: clampStickerY(existing?.y ?? CAPTION_STICKER_Y, {
            min: CAPTION_STICKER_MIN_Y,
            max: STORY_STICKER_SAFE_ZONE_BOTTOM,
        }),
        scale: existing?.scale ?? 1,
        rotation: existing?.rotation ?? 0,
        opacity: 1,
        textContent: text,
        textColor: resolved.textColor,
        fontSize: 'large',
        fontStyle: resolved.fontStyle,
        textBackground: resolved.textBackground,
        textAlign: resolved.textAlign,
    };
}

function CaptionAlignIcon({ align }: { align: StoryCaptionAlign }) {
    const widths = [ox(16), ox(10), ox(14)];
    const alignItems = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
    return (
        <View style={[styles.captionAlignIcon, { alignItems }]}>
            {widths.map((width, index) => (
                <View key={index} style={[styles.captionAlignLine, { width }]} />
            ))}
        </View>
    );
}

function buildLinkSticker(url: string, existing?: StickerOverlay | null): StickerOverlay {
    const id = existing?.id || 'news-cta-link';
    return {
        id,
        stickerId: id,
        sticker: { id, name: NEWS_HEADLINE_CTA_LABEL, category: 'Link', isTrending: false },
        x: existing?.x ?? 50,
        y: existing?.y ?? DEFAULT_STICKER_Y,
        scale: existing?.scale ?? 1,
        rotation: existing?.rotation ?? 0,
        opacity: existing?.opacity ?? 1,
        textContent: NEWS_HEADLINE_CTA_LABEL,
        textColor: '#000000',
        fontSize: 'medium',
        linkUrl: url,
        linkName: NEWS_HEADLINE_CTA_LABEL,
    };
}

export default function Story24ComposerScreen({ navigation, route }: any) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();

    const mediaUrl = String(route.params?.mediaUrl || '');
    const mediaType: 'image' | 'video' =
        route.params?.mediaType === 'video' ? 'video' : 'image';
    const videoCoverTime = Number(route.params?.videoCoverTime || 0);

    const [captionSticker, setCaptionSticker] = useState<StickerOverlay | null>(null);
    const [captionLook, setCaptionLook] = useState<StoryCaptionLook>(DEFAULT_STORY_CAPTION_LOOK);
    const [captionStyleTab, setCaptionStyleTab] = useState<'fonts' | 'colors'>('fonts');
    const [captionOpen, setCaptionOpen] = useState(false);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const [linkSticker, setLinkSticker] = useState<StickerOverlay | null>(null);
    const [locationStickers, setLocationStickers] = useState<StickerOverlay[]>([]);
    const [taggedUsers, setTaggedUsers] = useState<TaggedUserOverlayItem[]>([]);
    const [storyAudience, setStoryAudience] = useState<StoryAudience>('public');
    const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
    const [selectedTaggedUserId, setSelectedTaggedUserId] = useState<string | null>(null);
    const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });
    const [isPosting, setIsPosting] = useState(false);
    const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
    const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);

    const [showLocationModal, setShowLocationModal] = useState(false);
    const [showLinkModal, setShowLinkModal] = useState(false);
    const [showTagModal, setShowTagModal] = useState(false);
    const [linkUrlDraft, setLinkUrlDraft] = useState('');

    const videoRef = useRef<VideoRef>(null);
    const captionInputRef = useRef<TextInput>(null);
    const captionAnchor = useRef({ x: 50, y: CAPTION_STICKER_Y, scale: 1, rotation: 0 });
    const captionDraftRef = useRef('');
    const captionEditingRef = useRef(false);
    const [captionDraft, setCaptionDraft] = useState('');
    const captionText = captionOpen ? captionDraft : (captionSticker?.textContent ?? '');
    const captionPaint = storyCaptionPaint(captionLook);
    const captionOverlayY = clampStickerY(captionSticker?.y ?? captionAnchor.current.y ?? CAPTION_STICKER_Y, {
        min: CAPTION_STICKER_MIN_Y,
        max: STORY_STICKER_SAFE_ZONE_BOTTOM,
    });

    const movableStickers = useMemo(() => {
        const list: StickerOverlay[] = [...locationStickers];
        if (linkSticker) list.push(linkSticker);
        if (!captionOpen && captionSticker?.textContent) {
            list.push({
                ...captionSticker,
                y: clampStickerY(captionSticker.y, {
                    min: CAPTION_STICKER_MIN_Y,
                    max: STORY_STICKER_SAFE_ZONE_BOTTOM,
                }),
            });
        }
        return list;
    }, [captionOpen, captionSticker, linkSticker, locationStickers]);

    const allOverlays = useMemo(() => {
        const text = captionSticker?.textContent?.trim() ?? '';
        const caption = text
            ? {
                  ...captionSticker!,
                  textContent: text,
                  y: clampStickerY(captionSticker!.y, {
                      min: CAPTION_STICKER_MIN_Y,
                      max: STORY_STICKER_SAFE_ZONE_BOTTOM,
                  }),
                  sticker: { ...captionSticker!.sticker, name: text },
              }
            : null;
        const extras: StickerOverlay[] = [...locationStickers];
        if (linkSticker) extras.push(linkSticker);
        return [...(caption ? [caption] : []), ...extras];
    }, [captionSticker, linkSticker, locationStickers]);

    useEffect(() => {
        if (!mediaUrl) {
            navigation.replace('Clip');
        }
    }, [mediaUrl, navigation]);

    const onPreviewLayout = (e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) setPreviewSize({ width, height });
    };

    const openLinkEditor = () => {
        setLinkUrlDraft(linkSticker?.linkUrl || '');
        setShowLinkModal(true);
    };

    const handleRailPress = (action: RailAction) => {
        if (action === 'audience') {
            setStoryAudience((prev) =>
                prev === 'public' ? 'close_friends' : prev === 'close_friends' ? 'only_me' : 'public',
            );
            return;
        }
        if (action === 'text') {
            openCaptionBar();
            return;
        }
        if (action === 'location') {
            if (captionOpen) closeCaptionBar();
            setShowLocationModal(true);
            return;
        }
        if (action === 'link') openLinkEditor();
        if (action === 'tag') setShowTagModal(true);
        if (action === 'schedule') setScheduleSheetOpen(true);
    };

    const rememberCaptionAnchor = useCallback((overlay?: StickerOverlay | null) => {
        if (!overlay) return;
        captionAnchor.current = {
            x: overlay.x,
            y: clampStickerY(overlay.y, {
                min: CAPTION_STICKER_MIN_Y,
                max: STORY_STICKER_SAFE_ZONE_BOTTOM,
            }),
            scale: overlay.scale,
            rotation: overlay.rotation,
        };
    }, []);

    const syncCaptionDraft = useCallback((value: string) => {
        const next = value.slice(0, CAPTION_MAX_CHARS);
        captionDraftRef.current = next;
        setCaptionDraft(next);
        return next;
    }, []);

    const openCaptionBar = useCallback(() => {
        const existing = captionSticker?.textContent ?? '';
        captionDraftRef.current = existing;
        setCaptionDraft(existing);
        rememberCaptionAnchor(captionSticker);
        captionEditingRef.current = true;
        setCaptionLook(storyCaptionLookFromOverlay(captionSticker));
        setCaptionStyleTab('fonts');
        setCaptionOpen(true);
        requestAnimationFrame(() => captionInputRef.current?.focus());
    }, [captionSticker, rememberCaptionAnchor]);

    const updateCaptionText = useCallback((value: string) => {
        if (!captionEditingRef.current) return;
        const next = syncCaptionDraft(value);
        setCaptionSticker((current) => {
            rememberCaptionAnchor(current);
            return buildCaptionSticker(next, current ?? captionAnchor.current, captionLook);
        });
    }, [captionLook, rememberCaptionAnchor, syncCaptionDraft]);

    const closeCaptionBar = useCallback(() => {
        const draft = captionDraftRef.current.slice(0, CAPTION_MAX_CHARS);
        captionEditingRef.current = false;
        setCaptionSticker((current) => {
            rememberCaptionAnchor(current);
            return buildCaptionSticker(draft, current ?? captionAnchor.current, captionLook);
        });
        setCaptionOpen(false);
        Keyboard.dismiss();
    }, [captionLook, rememberCaptionAnchor]);

    useEffect(() => {
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const showSub = Keyboard.addListener(showEvent, (event) => {
            setKeyboardHeight(event.endCoordinates?.height || 0);
        });
        const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    const addLocationSticker = (rawLabel: string) => {
        const label = rawLabel.trim();
        if (!label) {
            gazetteerAlert('Add location', 'Choose a location for your Short.');
            return;
        }
        const id = `location-${Date.now()}`;
        const sticker: StickerOverlay = {
            id,
            stickerId: id,
            sticker: { id, name: label, category: 'Location', isTrending: false },
            x: 50,
            y: DEFAULT_STICKER_Y,
            scale: 0.9,
            rotation: 0,
            opacity: 1,
            textContent: label,
            textColor: '#FFFFFF',
            fontSize: 'small',
        };
        setLocationStickers((prev) => [...prev, sticker]);
        setSelectedOverlayId(id);
        setSelectedTaggedUserId(null);
        setShowLocationModal(false);
    };

    const saveLink = () => {
        const formatted = normalizeStoryLinkUrl(linkUrlDraft);
        if (!formatted) {
            gazetteerAlert('Invalid link', 'Enter a valid website URL.');
            return;
        }
        const next = buildLinkSticker(formatted, linkSticker);
        setLinkSticker(next);
        setSelectedOverlayId(next.id);
        setSelectedTaggedUserId(null);
        setLinkUrlDraft('');
        setShowLinkModal(false);
    };

    const clearLink = () => {
        setLinkSticker(null);
        setLinkUrlDraft('');
        setShowLinkModal(false);
        if (selectedOverlayId === linkSticker?.id) setSelectedOverlayId(null);
    };

    const applyCaptionLook = useCallback((patch: Partial<StoryCaptionLook>) => {
        setCaptionLook((prev) => {
            const next = { ...prev, ...patch };
            setCaptionSticker((current) =>
                current
                    ? {
                          ...current,
                          textColor: next.textColor,
                          fontStyle: next.fontStyle,
                          textBackground: next.textBackground,
                          textAlign: next.textAlign,
                      }
                    : current,
            );
            return next;
        });
    }, []);

    const updateMovableSticker = useCallback((updated: StickerOverlay) => {
        if (updated.id === CAPTION_STICKER_ID || updated.sticker.category === 'Text') {
            captionAnchor.current = {
                x: updated.x,
                y: clampStickerY(updated.y, {
                    min: CAPTION_STICKER_MIN_Y,
                    max: STORY_STICKER_SAFE_ZONE_BOTTOM,
                }),
                scale: updated.scale,
                rotation: updated.rotation,
            };
            setCaptionLook(storyCaptionLookFromOverlay(updated));
            setCaptionSticker({
                ...updated,
                y: captionAnchor.current.y,
            });
            captionDraftRef.current = updated.textContent ?? '';
            setCaptionDraft(updated.textContent ?? '');
            return;
        }
        if (updated.sticker.category === 'Link' || updated.linkUrl) {
            setLinkSticker(updated);
            return;
        }
        setLocationStickers((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    }, []);

    const removeMovableSticker = useCallback(
        (id: string) => {
            if (id === CAPTION_STICKER_ID) {
                setCaptionSticker(null);
                captionDraftRef.current = '';
                setCaptionDraft('');
                captionAnchor.current = { x: 50, y: CAPTION_STICKER_Y, scale: 1, rotation: 0 };
            } else if (linkSticker?.id === id) {
                setLinkSticker(null);
            } else {
                setLocationStickers((prev) => prev.filter((o) => o.id !== id));
            }
            if (selectedOverlayId === id) setSelectedOverlayId(null);
        },
        [linkSticker?.id, selectedOverlayId],
    );

    const addTaggedUser = (handle: string) => {
        const normalized = handle.replace(/^@+/, '').trim();
        if (!normalized || taggedUsers.some((tu) => tu.handle === normalized)) return;
        const id = `tagged-${Date.now()}`;
        const item: TaggedUserOverlayItem = { id, handle: normalized, x: 50, y: 50 };
        setTaggedUsers((prev) => [...prev, item]);
        setSelectedTaggedUserId(id);
        setSelectedOverlayId(null);
    };

    const handleClose = () => {
        navigation.goBack();
    };

    const handlePost = () => {
        if (!user || !mediaUrl || isPosting) return;

        const scheduledIso = scheduledAt ? scheduledAt.toISOString() : undefined;
        const whenLabel = scheduledAt ? formatScheduleWhen(scheduledAt) : null;
        const jobId = `story-${Date.now()}`;
        const overlay = showUploadOverlayNative({
            jobId,
            thumbUri: mediaUrl,
            thumbType: mediaType === 'video' ? 'video' : 'image',
            initialMessage: scheduledIso
                ? 'It will appear on Shorts at the time you chose.'
                : 'Posting your story…',
            uploadingTitle: scheduledIso ? 'Scheduling your Short…' : 'Posting story…',
            successTitle: scheduledIso ? 'Scheduled' : 'Story live!',
        });

        const handles = taggedUsers.map((tu) => tu.handle);
        const stickerSnapshot = [...allOverlays];
        const taggedSnapshot = taggedUsers.map((tu) => ({ ...tu }));
        const audienceSnapshot = storyAudience;
        const locationSnapshot =
            locationStickers
                .map((s) => String(s.textContent || '').trim())
                .find((v) => v.length > 0) || undefined;

        setIsPosting(true);
        hapticLight();

        navigation.reset({
            index: 0,
            routes: [
                {
                    name: 'MainTabs',
                    params: { screen: 'Home', params: { forceRefreshAt: Date.now() } },
                },
            ],
        });
        setIsPosting(false);

        void (async () => {
            try {
                let remoteUrl = mediaUrl;
                let remoteType = mediaType;
                let remotePoster: string | undefined;

                if (!isMockMode()) {
                    const prepared = await prepareMediaForPostNative({
                        mediaUrl,
                        mediaType,
                        videoCoverTime,
                        destination: 'stories',
                        onCompressProgress: (fraction) => {
                            const pct = Math.round(fraction * 100);
                            overlay.progress(`Optimizing video ${pct}%`, 'Optimizing video…', fraction);
                        },
                    });
                    remoteUrl = prepared.mediaUrl || mediaUrl;
                    remoteType = prepared.mediaType || mediaType;
                    remotePoster = prepared.videoPosterUrl;
                }

                await publishMediaStory24({
                    userId: user.id,
                    userHandle: user.handle,
                    mediaUrl: remoteUrl,
                    mediaType: remoteType,
                    videoPosterUrl: remotePoster,
                    location: locationSnapshot,
                    stickers: stickerSnapshot.length > 0 ? stickerSnapshot : undefined,
                    taggedUsers: handles.length > 0 ? handles : undefined,
                    taggedUsersPositions:
                        taggedSnapshot.length > 0
                            ? taggedSnapshot.map((tu) => ({ handle: tu.handle, x: tu.x, y: tu.y }))
                            : undefined,
                    audience: audienceSnapshot,
                    scheduledAt: scheduledIso,
                });
                overlay.success(
                    scheduledIso && whenLabel
                        ? `It will not appear on Shorts until ${whenLabel}.`
                        : 'Your story is now live.',
                );
            } catch (err: any) {
                if (err instanceof VideoCompressCancelled) {
                    overlay.dismiss();
                    return;
                }
                overlay.error(err?.message || 'Story upload failed. Please try again.');
            }
        })();
    };

    const railItems: Array<{
        id: RailAction;
        label: string;
        count?: number;
    }> = [
        { id: 'text', label: 'Text', count: captionText.trim() ? 1 : 0 },
        { id: 'tag', label: 'Tag', count: taggedUsers.length },
        { id: 'location', label: 'Location', count: locationStickers.length },
        { id: 'link', label: 'Link', count: linkSticker ? 1 : 0 },
        { id: 'schedule', label: 'Schedule', count: scheduledAt ? 1 : 0 },
        { id: 'audience', label: audienceLabel(storyAudience) },
    ];
    const footerBottomPad = Math.max(insets.bottom, 12);
    const audienceColors = audiencePillColors(storyAudience);

    if (!mediaUrl) {
        return (
            <View style={styles.loading}>
                <ActivityIndicator color="#FFFFFF" />
            </View>
        );
    }

    return (
        <View style={styles.root}>
            <View style={styles.stage} onLayout={onPreviewLayout}>
                {mediaType === 'image' ? (
                    <Image source={{ uri: mediaUrl }} style={styles.media} resizeMode="cover" />
                ) : (
                    <Video
                        ref={videoRef}
                        source={{ uri: mediaUrl }}
                        style={styles.media}
                        resizeMode="cover"
                        repeat
                        muted
                        paused={false}
                    />
                )}

                <View style={styles.legibilityGradient} pointerEvents="none" />

                <Pressable
                    style={styles.deselectLayer}
                    onPress={() => {
                        setSelectedOverlayId(null);
                        setSelectedTaggedUserId(null);
                        if (captionOpen) closeCaptionBar();
                    }}
                />

                <StoryNewsHeadlineScaffold mode="editor" showEmptyGuides={false} />

                {captionOpen ? (
                    <View
                        style={[
                            styles.captionCanvasWrap,
                            { top: `${captionOverlayY}%` },
                        ]}
                        pointerEvents="box-none"
                    >
                        <View style={captionPaint.pill}>
                            <TextInput
                                ref={captionInputRef}
                                value={captionDraft}
                                onChangeText={updateCaptionText}
                                onEndEditing={(event) => updateCaptionText(event.nativeEvent.text)}
                                onBlur={(event) => updateCaptionText(event.nativeEvent.text)}
                                placeholder="Add a caption..."
                                placeholderTextColor={
                                    captionPaint.text.color === '#111111'
                                        ? 'rgba(17,17,17,0.45)'
                                        : 'rgba(255,255,255,0.55)'
                                }
                                style={[
                                    styles.captionCanvasInput,
                                    captionPaint.text,
                                    storyCaptionFontTextStyle(captionLook.fontStyle),
                                    {
                                        width: Math.min(
                                            Math.max(160, (previewSize.width || 320) - 56),
                                            Math.max(
                                                120,
                                                Math.ceil(
                                                    (captionDraft || 'Add a caption...').length *
                                                        (captionLook.fontStyle === 'mono' ? 17 : 19),
                                                ) + 32,
                                            ),
                                        ),
                                    },
                                ]}
                                maxLength={CAPTION_MAX_CHARS}
                                multiline
                                autoFocus
                                scrollEnabled={false}
                                textAlign={captionLook.textAlign}
                            />
                        </View>
                    </View>
                ) : null}

                {previewSize.width > 0 &&
                    movableStickers.map((overlay) => (
                        <StickerOverlayNative
                            key={overlay.id}
                            overlay={overlay}
                            containerWidth={previewSize.width}
                            containerHeight={previewSize.height}
                            safeZoneTop={
                                overlay.id === CAPTION_STICKER_ID || overlay.sticker.category === 'Text'
                                    ? CAPTION_STICKER_MIN_Y
                                    : STORY_STICKER_SAFE_ZONE_TOP
                            }
                            safeZoneBottom={STORY_STICKER_SAFE_ZONE_BOTTOM}
                            isSelected={selectedOverlayId === overlay.id}
                            onSelect={() => {
                                setSelectedOverlayId(overlay.id);
                                setSelectedTaggedUserId(null);
                            }}
                            onUpdate={updateMovableSticker}
                            onRemove={() => removeMovableSticker(overlay.id)}
                        />
                    ))}

                {previewSize.width > 0 &&
                    taggedUsers.map((taggedUser) => (
                        <TaggedUserOverlayNative
                            key={taggedUser.id}
                            taggedUser={taggedUser}
                            containerWidth={previewSize.width}
                            containerHeight={previewSize.height}
                            safeZoneTop={TAG_STICKER_MIN_Y}
                            safeZoneBottom={STORY_STICKER_SAFE_ZONE_BOTTOM}
                            isSelected={selectedTaggedUserId === taggedUser.id}
                            onSelect={() => {
                                setSelectedTaggedUserId(taggedUser.id);
                                setSelectedOverlayId(null);
                            }}
                            onUpdate={(updated) => {
                                setTaggedUsers((prev) =>
                                    prev.map((tu) => (tu.id === updated.id ? updated : tu)),
                                );
                            }}
                            onRemove={() => {
                                setTaggedUsers((prev) => prev.filter((tu) => tu.id !== taggedUser.id));
                                if (selectedTaggedUserId === taggedUser.id) setSelectedTaggedUserId(null);
                            }}
                        />
                    ))}

                <View style={[styles.headerOverlay, { paddingTop: Math.max(insets.top, 8) }]}>
                    {captionOpen ? (
                        <View style={styles.headerBtn} />
                    ) : (
                    <TouchableOpacity onPress={handleClose} style={styles.headerBtn} hitSlop={8}>
                        <Icon name="close" size={ox(24)} color="#FFFFFF" />
                    </TouchableOpacity>
                    )}
                    <Text style={styles.headerTitle}>{captionOpen ? '' : 'Your Short'}</Text>
                    {captionOpen ? (
                        <View style={styles.captionHeaderActions}>
                            <Text
                                style={[
                                    styles.captionCharCount,
                                    captionDraft.length >= CAPTION_MAX_CHARS - 20
                                        ? styles.captionCharCountWarn
                                        : null,
                                ]}
                                accessibilityLabel={`${captionDraft.length} of ${CAPTION_MAX_CHARS} characters`}
                            >
                                {captionDraft.length}/{CAPTION_MAX_CHARS}
                            </Text>
                            <TouchableOpacity
                                onPress={closeCaptionBar}
                                hitSlop={8}
                                accessibilityRole="button"
                                accessibilityLabel="Done"
                            >
                                <Text style={styles.captionDoneText}>Done</Text>
                            </TouchableOpacity>
                        </View>
                    ) : (
                    <View style={styles.headerActions}>
                        <TouchableOpacity
                            onPress={() => setScheduleSheetOpen(true)}
                            disabled={isPosting}
                            style={styles.scheduleIconButton}
                            accessibilityRole="button"
                            accessibilityLabel="Schedule Short"
                        >
                            <Icon name="time-outline" size={ox(22)} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.postBtn, isPosting && styles.postBtnDisabled]}
                            onPress={() => void handlePost()}
                            onLongPress={() => {
                                if (!isPosting) setScheduleSheetOpen(true);
                            }}
                            delayLongPress={350}
                            disabled={isPosting}
                            accessibilityLabel={scheduledAt ? 'Schedule' : 'Post'}
                        >
                            {isPosting ? (
                                <ActivityIndicator size="small" color="#000000" />
                            ) : (
                                <Text style={styles.postBtnText}>{scheduledAt ? 'Schedule' : 'Post'}</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                    )}
                </View>

                {scheduledAt ? (
                    <View style={[styles.scheduleBadge, { top: Math.max(insets.top, 8) + ox(52) }]}>
                        <Icon name="time-outline" size={14} color="#111111" />
                        <Text style={styles.scheduleBadgeText}>{formatScheduleWhen(scheduledAt)}</Text>
                        <Pressable
                            onPress={() => setScheduledAt(null)}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel="Clear schedule"
                        >
                            <Icon name="close" size={16} color="#111111" />
                        </Pressable>
                    </View>
                ) : null}

                <SchedulePostSheet
                    visible={scheduleSheetOpen}
                    initial={scheduledAt}
                    onClose={() => setScheduleSheetOpen(false)}
                    onConfirm={(when) => {
                        setScheduledAt(when);
                        setScheduleSheetOpen(false);
                    }}
                />

                {captionOpen ? null : (
                    <View
                        style={[
                            styles.sideRail,
                            {
                                top: Math.max(insets.top, 8) + ox(64),
                                bottom: footerBottomPad + ox(92),
                            },
                        ]}
                        pointerEvents="box-none"
                    >
                        {railItems.map((item) => {
                            const isAudience = item.id === 'audience';
                            return (
                                <TouchableOpacity
                                    key={item.id}
                                    style={styles.sideRailBtn}
                                    onPress={() => handleRailPress(item.id)}
                                    activeOpacity={0.85}
                                    accessibilityRole="button"
                                    accessibilityLabel={item.label}
                                >
                                    <View
                                        style={[
                                            styles.sideRailCircle,
                                            isAudience ? { backgroundColor: audienceColors.rail } : null,
                                        ]}
                                    >
                                        <RailIcon action={item.id} />
                                        {!!item.count && !isAudience ? (
                                            <View style={styles.countBadge}>
                                                <Text style={styles.countBadgeText}>{item.count}</Text>
                                            </View>
                                        ) : null}
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                )}

                {captionOpen ? null : (
                <View
                    style={[styles.footerOverlay, { paddingBottom: footerBottomPad }]}
                    pointerEvents="box-none"
                >
                    <TouchableOpacity
                        style={styles.captionPeek}
                        onPress={openCaptionBar}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel="Add a caption"
                    >
                        <Text
                            style={[
                                styles.captionPeekText,
                                !captionText.trim() ? styles.captionPeekPlaceholder : null,
                            ]}
                            numberOfLines={1}
                        >
                            {captionText.trim() || 'Add a caption...'}
                        </Text>
                    </TouchableOpacity>
                    <View style={[styles.audienceHintPill, { backgroundColor: audienceColors.bg }]}>
                        <Text style={[styles.audienceHint, { color: audienceColors.text }]}>
                            {audienceHint(storyAudience)}
                        </Text>
                    </View>
                </View>
                )}

                {captionOpen ? (
                    <View
                        style={[
                            styles.captionBar,
                            {
                                bottom: Platform.OS === 'ios' ? keyboardHeight : 0,
                                paddingBottom:
                                    Platform.OS === 'ios' && keyboardHeight > 0
                                        ? ox(10)
                                        : Math.max(insets.bottom, ox(10)),
                            },
                        ]}
                    >
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            keyboardShouldPersistTaps="always"
                            contentContainerStyle={styles.captionStyleRow}
                        >
                            {captionStyleTab === 'fonts'
                                ? STORY_CAPTION_FONT_PRESETS.map((preset) => {
                                      const active = captionLook.fontStyle === preset.id;
                                      return (
                                          <TouchableOpacity
                                              key={preset.id}
                                              style={[
                                                  styles.captionFontChip,
                                                  preset.id === 'bubble' ? styles.captionFontChipBubble : null,
                                                  active ? styles.captionFontChipActive : null,
                                              ]}
                                              onPress={() => applyCaptionLook({ fontStyle: preset.id })}
                                              accessibilityRole="button"
                                              accessibilityLabel={`${preset.label} font`}
                                          >
                                              <Text
                                                  style={[
                                                      styles.captionFontChipText,
                                                      storyCaptionFontTextStyle(preset.id),
                                                      active ? styles.captionFontChipTextActive : null,
                                                  ]}
                                              >
                                                  {preset.label}
                                              </Text>
                                          </TouchableOpacity>
                                      );
                                  })
                                : STORY_CAPTION_COLORS.map((color) => {
                                      const active =
                                          captionLook.textColor.toLowerCase() === color.toLowerCase();
                                      return (
                                          <View
                                              key={color}
                                              style={[
                                                  styles.captionColorSwatchRing,
                                                  active ? styles.captionColorSwatchRingActive : null,
                                              ]}
                                          >
                                              <TouchableOpacity
                                                  style={[
                                                      styles.captionColorSwatch,
                                                      { backgroundColor: color },
                                                      color === '#FFFFFF'
                                                          ? styles.captionColorSwatchLight
                                                          : null,
                                                      color === '#111111'
                                                          ? styles.captionColorSwatchDark
                                                          : null,
                                                  ]}
                                                  onPress={() => applyCaptionLook({ textColor: color })}
                                                  accessibilityRole="button"
                                                  accessibilityLabel={`Caption color ${color}`}
                                              />
                                          </View>
                                      );
                                  })}
                        </ScrollView>
                        <View style={styles.captionIconBar}>
                            <TouchableOpacity
                                style={[
                                    styles.captionIconBtn,
                                    captionStyleTab === 'fonts' ? styles.captionIconBtnActive : null,
                                ]}
                                onPress={() => setCaptionStyleTab('fonts')}
                                accessibilityRole="button"
                                accessibilityLabel="Fonts"
                            >
                                <Text
                                    style={[
                                        styles.captionAaIcon,
                                        captionStyleTab === 'fonts' ? styles.captionAaIconActive : null,
                                    ]}
                                >
                                    Aa
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.captionIconBtn,
                                    captionStyleTab === 'colors' ? styles.captionIconBtnActive : null,
                                ]}
                                onPress={() => setCaptionStyleTab('colors')}
                                accessibilityRole="button"
                                accessibilityLabel="Colors"
                            >
                                <LinearGradient
                                    colors={['#FACC15', '#FB7185', '#A855F7', '#3B82F6', '#22C55E']}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 1, y: 1 }}
                                    style={styles.captionColorWheel}
                                />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.captionIconBtn}
                                onPress={() =>
                                    applyCaptionLook({
                                        textAlign: nextStoryCaptionAlign(captionLook.textAlign),
                                    })
                                }
                                accessibilityRole="button"
                                accessibilityLabel="Alignment"
                            >
                                <CaptionAlignIcon align={captionLook.textAlign} />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.captionBgIcon,
                                    captionLook.textBackground === 'solid'
                                        ? styles.captionBgIconSolid
                                        : null,
                                    captionLook.textBackground === 'translucent'
                                        ? styles.captionBgIconDim
                                        : null,
                                ]}
                                onPress={() =>
                                    applyCaptionLook({
                                        textBackground: nextStoryCaptionBackground(
                                            captionLook.textBackground,
                                        ),
                                    })
                                }
                                accessibilityRole="button"
                                accessibilityLabel="Caption background"
                            >
                                <Text
                                    style={[
                                        styles.captionBgIconText,
                                        captionLook.textBackground === 'solid'
                                            ? styles.captionBgIconTextSolid
                                            : null,
                                    ]}
                                >
                                    A
                                </Text>
                            </TouchableOpacity>
                        </View>
                        <View style={styles.captionQuickRow}>
                            <TouchableOpacity
                                style={styles.captionQuickAction}
                                onPress={() => {
                                    closeCaptionBar();
                                    setShowTagModal(true);
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="Mention"
                            >
                                <Icon name="at" size={ox(16)} color="#FFFFFF" />
                                <Text style={styles.captionQuickText}>Mention</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.captionQuickAction}
                                onPress={() => {
                                    closeCaptionBar();
                                    setShowLocationModal(true);
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="Location"
                            >
                                <Icon name="location-outline" size={ox(16)} color="#FFFFFF" />
                                <Text style={styles.captionQuickText}>Location</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                ) : null}
            </View>

            <StoryLocationPicker
                visible={showLocationModal}
                nearby={{
                    local: user?.local,
                    regional: user?.regional,
                    national: user?.national,
                }}
                onClose={() => setShowLocationModal(false)}
                onSelect={addLocationSticker}
            />

            <Modal
                visible={showLinkModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowLinkModal(false)}
                statusBarTranslucent
            >
                <View style={styles.linkSheetOverlay}>
                    <Pressable style={styles.linkSheetBackdrop} onPress={() => setShowLinkModal(false)} />
                    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                        <LinearGradient
                            colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                            locations={[0, 0.65, 0.84, 1]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            style={[styles.linkSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}
                        >
                            <View style={styles.linkSheetTop}>
                                <View style={styles.linkSheetHandle} />
                                <TouchableOpacity
                                    onPress={() => setShowLinkModal(false)}
                                    style={styles.linkSheetClose}
                                    hitSlop={10}
                                    accessibilityRole="button"
                                    accessibilityLabel="Close link sheet"
                                >
                                    <Icon name="chevron-down" size={22} color="#FFFFFF" />
                                </TouchableOpacity>
                            </View>
                            <Text style={styles.linkSheetTitle}>TAP TO READ</Text>
                            <Text style={styles.linkSheetHint}>
                                Paste the article URL. The sticker always shows “TAP TO READ”.
                            </Text>
                            <View style={styles.linkSearchWrap}>
                                <Icon name="link-outline" size={18} color="#8E8E93" />
                                <TextInput
                                    value={linkUrlDraft}
                                    onChangeText={setLinkUrlDraft}
                                    placeholder="https://example.com/article"
                                    placeholderTextColor="#8E8E93"
                                    style={styles.linkSearchInput}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoFocus
                                    underlineColorAndroid="transparent"
                                />
                            </View>
                            <View style={styles.linkActions}>
                                {linkSticker ? (
                                    <TouchableOpacity style={styles.linkCancelBtn} onPress={clearLink}>
                                        <Text style={styles.linkCancelBtnText}>Remove</Text>
                                    </TouchableOpacity>
                                ) : (
                                    <TouchableOpacity
                                        style={styles.linkCancelBtn}
                                        onPress={() => setShowLinkModal(false)}
                                    >
                                        <Text style={styles.linkCancelBtnText}>Cancel</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity style={styles.linkConfirmBtn} onPress={saveLink}>
                                    <Text style={styles.linkConfirmBtnText}>
                                        {linkSticker ? 'Update Link' : 'Add Link'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </LinearGradient>
                    </KeyboardAvoidingView>
                </View>
            </Modal>

            <UserTaggingModalNative
                visible={showTagModal}
                onClose={() => setShowTagModal(false)}
                onSelectUser={addTaggedUser}
                taggedUsers={taggedUsers.map((tu) => tu.handle)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: '#000000' },
    loading: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
    stage: { flex: 1, backgroundColor: '#000000', overflow: 'hidden' },
    deselectLayer: {
        ...StyleSheet.absoluteFill,
        zIndex: 1,
    },
    media: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
    legibilityGradient: {
        ...StyleSheet.absoluteFill,
        zIndex: 2,
        backgroundColor: 'rgba(0,0,0,0.22)',
    },
    headerOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(12),
        paddingBottom: ox(10),
        backgroundColor: 'rgba(0,0,0,0.2)',
    },
    headerBtn: { padding: ox(8), width: ox(40) },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: ox(8) },
    scheduleIconButton: { padding: ox(6) },
    scheduleBadge: {
        position: 'absolute',
        right: ox(12),
        zIndex: 60,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        borderRadius: ox(999),
        backgroundColor: '#FFFFFF',
    },
    scheduleBadgeText: { color: '#111111', fontSize: ox(12), fontWeight: '700' },
    headerTitle: { color: '#FFFFFF', fontSize: ox(16), fontWeight: '600' },
    postBtn: {
        backgroundColor: '#FFFFFF',
        paddingHorizontal: ox(16),
        paddingVertical: ox(8),
        borderRadius: ox(999),
        minWidth: ox(72),
        alignItems: 'center',
    },
    postBtnDisabled: { opacity: 0.5 },
    postBtnText: { color: '#000000', fontSize: ox(14), fontWeight: '700' },
    footerOverlay: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        backgroundColor: 'rgba(0,0,0,0.2)',
    },
    captionPeek: {
        marginHorizontal: ox(16),
        marginTop: ox(10),
        marginBottom: ox(4),
        minHeight: ox(40),
        borderRadius: ox(20),
        backgroundColor: 'rgba(0,0,0,0.45)',
        justifyContent: 'center',
        paddingHorizontal: ox(14),
    },
    captionPeekText: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '600',
    },
    captionPeekPlaceholder: {
        color: 'rgba(255,255,255,0.62)',
        fontWeight: '500',
    },
    audienceHintPill: {
        alignSelf: 'center',
        marginTop: ox(8),
        marginBottom: ox(8),
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
        borderRadius: ox(999),
    },
    audienceHint: {
        textAlign: 'center',
        fontSize: ox(12),
        fontWeight: '700',
    },
    sideRail: {
        position: 'absolute',
        right: ox(10),
        zIndex: 50,
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(12),
    },
    sideRailBtn: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    sideRailCircle: {
        width: ox(42),
        height: ox(42),
        borderRadius: ox(21),
        backgroundColor: 'rgba(0,0,0,0.42)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    railTypeIcon: { color: '#FFFFFF', fontSize: ox(16), fontWeight: '700' },
    countBadge: {
        position: 'absolute',
        top: -4,
        right: -6,
        minWidth: ox(18),
        height: ox(18),
        borderRadius: ox(9),
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(4),
    },
    countBadgeText: { color: '#000000', fontSize: ox(10), fontWeight: '700' },
    captionCanvasWrap: {
        position: 'absolute',
        left: 0,
        right: 0,
        zIndex: 8,
        alignItems: 'center',
        paddingHorizontal: ox(28),
        transform: [{ translateY: -28 }],
    },
    captionCanvasInput: {
        minWidth: ox(88),
        maxWidth: '100%',
        fontSize: ox(24),
        paddingVertical: ox(4),
        paddingHorizontal: ox(4),
    },
    captionHeaderActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
    },
    captionCharCount: {
        color: 'rgba(255,255,255,0.72)',
        fontSize: ox(13),
        fontWeight: '600',
    },
    captionCharCountWarn: {
        color: '#FBBF24',
    },
    captionDoneText: {
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '700',
    },
    captionBar: {
        position: 'absolute',
        left: 0,
        right: 0,
        zIndex: 60,
        paddingTop: ox(8),
        backgroundColor: 'rgba(18,18,20,0.94)',
    },
    captionStyleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        paddingHorizontal: ox(14),
        paddingBottom: ox(10),
        minHeight: ox(44),
    },
    captionFontChip: {
        paddingHorizontal: ox(12),
        paddingVertical: ox(7),
        borderRadius: ox(10),
        backgroundColor: 'transparent',
    },
    captionFontChipBubble: {
        borderRadius: ox(999),
        paddingHorizontal: ox(16),
    },
    captionFontChipActive: {
        backgroundColor: '#FFFFFF',
    },
    captionFontChipText: {
        color: 'rgba(255,255,255,0.72)',
        fontSize: ox(15),
        fontWeight: '700',
    },
    captionFontChipTextActive: {
        color: '#111111',
    },
    captionColorSwatchRing: {
        width: ox(34),
        height: ox(34),
        borderRadius: ox(17),
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: 'transparent',
    },
    captionColorSwatchRingActive: {
        borderColor: '#FFFFFF',
    },
    captionColorSwatch: {
        width: ox(28),
        height: ox(28),
        borderRadius: ox(14),
    },
    captionColorSwatchLight: {
        borderWidth: 1,
        borderColor: 'rgba(0,0,0,0.18)',
    },
    captionColorSwatchDark: {
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.55)',
    },
    captionAlignIcon: {
        width: ox(16),
        justifyContent: 'center',
        gap: ox(3),
    },
    captionAlignLine: {
        height: 2,
        borderRadius: 1,
        backgroundColor: '#FFFFFF',
    },
    captionIconBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        paddingHorizontal: ox(10),
        paddingVertical: ox(8),
        backgroundColor: 'rgba(255,255,255,0.06)',
    },
    captionIconBtn: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(10),
        alignItems: 'center',
        justifyContent: 'center',
    },
    captionIconBtnActive: {
        backgroundColor: 'rgba(255,255,255,0.16)',
    },
    captionAaIcon: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
    },
    captionAaIconActive: {
        color: '#FFFFFF',
    },
    captionColorWheel: {
        width: ox(24),
        height: ox(24),
        borderRadius: ox(12),
    },
    captionBgIcon: {
        width: ox(28),
        height: ox(28),
        borderRadius: ox(6),
        borderWidth: 1.5,
        borderColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
    },
    captionBgIconSolid: {
        backgroundColor: '#FFFFFF',
    },
    captionBgIconDim: {
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    captionBgIconText: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '800',
    },
    captionBgIconTextSolid: {
        color: '#111111',
    },
    captionQuickRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(22),
        paddingVertical: ox(12),
    },
    captionQuickAction: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
    },
    captionQuickText: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '600',
    },
    linkSheetOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    linkSheetBackdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    linkSheet: {
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    linkSheetTop: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 28,
        marginBottom: 10,
    },
    linkSheetHandle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    linkSheetClose: {
        position: 'absolute',
        right: 0,
        top: 0,
        width: 32,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    linkSheetTitle: {
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
    },
    linkSheetHint: {
        textAlign: 'center',
        color: 'rgba(255,255,255,0.72)',
        fontSize: 14,
        lineHeight: 20,
        marginTop: 6,
        marginBottom: 14,
        paddingHorizontal: 8,
    },
    linkSearchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 12,
        paddingHorizontal: 12,
        backgroundColor: '#2C2C2E',
        marginBottom: 14,
        gap: 8,
    },
    linkSearchInput: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 16,
        paddingVertical: 11,
    },
    linkActions: {
        flexDirection: 'row',
        gap: 10,
    },
    linkCancelBtn: {
        flex: 1,
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#2C2C2E',
        alignItems: 'center',
        justifyContent: 'center',
    },
    linkCancelBtnText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    linkConfirmBtn: {
        flex: 1,
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
    },
    linkConfirmBtnText: {
        color: '#111111',
        fontSize: 16,
        fontWeight: '700',
    },
});
