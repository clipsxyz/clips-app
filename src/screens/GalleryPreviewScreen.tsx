import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    ActivityIndicator,
    Image,
    LayoutChangeEvent,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import * as ImagePicker from 'react-native-image-picker';
import Video, { type VideoRef } from 'react-native-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/Auth';
import { consumeDraftAfterPublish, saveOrUpdateDraft } from '../api/drafts.native';
import { getKnownUserHandles } from '../api/users';
import GalleryPreviewComposerPanel, {
    type GalleryPickerTab,
} from '../components/gallery/GalleryPreviewComposerPanel.native';
import NewsfeedPostDetails from '../components/gallery/NewsfeedPostDetails.native';
import NewsfeedRatioStage, {
    applyNewsfeedFrame,
    type NewsfeedFrameRatio,
} from '../components/gallery/NewsfeedRatioStage.native';
import {
    COVER_FOCUS_X_CENTER,
    SQUARE_COVER_FOCUS_Y,
} from '../utils/newsfeedSquareFraming';
import {
    bakeNewsfeedCarouselItemsNative,
    restoreNewsfeedOriginalSources,
} from '../utils/bakeNewsfeedCropNative';
import { dismissPlaceSuggestions } from '../components/PlaceAutocompleteField.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import StickerOverlayNative from '../components/StickerOverlay.native';
import UserTaggingModalNative from '../components/UserTaggingModal.native';
import type { StickerOverlay } from '../types';
import { TEXT_POST_BODY_MAX_LENGTH, CAROUSEL_MAX_ITEMS as CAROUSEL_MAX } from '../constants';
import { hapticLight } from '../utils/hapticsNative';
import { addPendingFeedUpload } from '../utils/pendingFeedUploadNative';
import { startBackgroundFeedUpload } from '../utils/runBackgroundFeedUploadNative';
import type { LocalCarouselItem } from '../utils/prepareCarouselMediaForPostNative';
import { showUploadOverlayNative } from '../utils/uploadOverlayNative';
import { ensureCameraPermission } from '../utils/galleryMediaPermissionsNative';
import { pickFromFullGallery } from '../utils/pickDeviceMediaNative';
import { trackPickerCallback } from '../utils/discoverReentryGuard';
import { resetToHomeFeed } from '../utils/finishFeedPostNavigationNative';
import SchedulePostSheet, { formatScheduleWhen } from '../components/SchedulePostSheet.native';
import { normalizeHttpUrl } from '../utils/linkPreview';
import { ox } from '../constants/nativeOpticalScale';
import {
    failedToSaveSheet,
    nothingToSaveSheet,
    savedToDraftsSheet,
    type DraftSaveSheetState,
} from '../utils/draftSaveSheetNative';

function assetIsVideo(asset: { type?: string; uri?: string }) {
    return Boolean(
        asset.type?.startsWith('video') ||
            asset.uri?.toLowerCase().endsWith('.mp4') ||
            asset.uri?.toLowerCase().endsWith('.mov'),
    );
}

function assetToCarouselItem(a: ImagePicker.Asset): LocalCarouselItem | null {
    if (!a.uri) return null;
    const isVideo = assetIsVideo(a);
    const slide: LocalCarouselItem = {
        uri: a.uri,
        type: isVideo ? 'video' : 'image',
        originalUri: a.uri,
    };
    // Carry the picker's intrinsic size so the created post can persist width/height and
    // the feed lays the card out on first paint instead of snapping on ExoPlayer onLoad.
    const w = Number(a.width);
    const h = Number(a.height);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        slide.width = w;
        slide.height = h;
        slide.originalWidth = w;
        slide.originalHeight = h;
    }
    if (isVideo) {
        slide.videoCoverTime = 0;
        const d = Number(a.duration || 0);
        if (Number.isFinite(d) && d > 0) {
            slide.durationSec = Math.max(0.1, Math.floor(d * 10) / 10);
        }
    }
    return slide;
}

function assetsToCarouselItems(assets: ImagePicker.Asset[], maxCount: number): LocalCarouselItem[] {
    const next: LocalCarouselItem[] = [];
    for (const a of assets) {
        if (next.length >= maxCount) break;
        const slide = assetToCarouselItem(a);
        if (slide) next.push(slide);
    }
    return next;
}

export default function GalleryPreviewScreen({ navigation, route }: any) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const story24 = !!route.params?.story24;
    const passedCaption = route.params?.draftCaption || '';
    const autoStart = route.params?.autoStart as
        | undefined
        | {
              source: 'library' | 'camera';
              kind: 'single' | 'carousel';
              mediaType?: 'photo' | 'video' | 'mixed';
          };

    const initialItems: LocalCarouselItem[] = useMemo(() => {
        const fromRoute = route.params?.carouselItems;
        if (Array.isArray(fromRoute) && fromRoute.length > 0) {
            return fromRoute.slice(0, CAROUSEL_MAX);
        }
        const mediaUrl = route.params?.mediaUrl;
        if (!mediaUrl) return [];
        const mediaType: 'image' | 'video' =
            route.params?.mediaType === 'video' ? 'video' : 'image';
        return [
            {
                uri: mediaUrl,
                originalUri: mediaUrl,
                type: mediaType,
                videoCoverTime: mediaType === 'video' ? Number(route.params?.videoCoverTime || 0) : undefined,
                durationSec:
                    mediaType === 'video'
                        ? Math.max(0.1, Number(route.params?.videoDuration || 15))
                        : undefined,
            },
        ];
    }, [route.params]);

    const [carouselItems, setCarouselItems] = useState<LocalCarouselItem[]>(initialItems);
    const [carouselActiveIndex, setCarouselActiveIndex] = useState(0);
    const [cardTab, setCardTab] = useState<GalleryPickerTab>('caption');
    const [caption, setCaption] = useState(passedCaption);
    const [location, setLocation] = useState(String(route.params?.draftLocation || ''));
    const [venue, setVenue] = useState(String(route.params?.draftVenue || ''));
    const [landmark, setLandmark] = useState(String(route.params?.draftLandmark || ''));
    const [taggedUsers, setTaggedUsers] = useState<string[]>(
        Array.isArray(route.params?.draftTaggedUsers) ? route.params.draftTaggedUsers : [],
    );
    const [showTagUserModal, setShowTagUserModal] = useState(false);
    const [stickers, setStickers] = useState<StickerOverlay[]>(
        Array.isArray(route.params?.draftStickers) ? route.params.draftStickers : [],
    );
    const [selectedStickerOverlay, setSelectedStickerOverlay] = useState<string | null>(null);
    const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });
    const [isMuted, setIsMuted] = useState(true);
    const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
    const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
    const [attachedLinkUrl, setAttachedLinkUrl] = useState<string | null>(null);
    const [linkDraft, setLinkDraft] = useState('');
    const [isUploading, setIsUploading] = useState(false);
    const [isSavingDraft, setIsSavingDraft] = useState(false);
    const [draftAlert, setDraftAlert] = useState<DraftSaveSheetState | null>(null);
    const [cardBodyExpanded, setCardBodyExpanded] = useState(true);
    const fromDraft = !!route.params?.fromDraft || !!route.params?.draftResumeKey;
    const [composeStage, setComposeStage] = useState<'ratio' | 'details'>(
        story24 || fromDraft ? 'details' : 'ratio',
    );
    const [frameRatio, setFrameRatio] = useState<NewsfeedFrameRatio>('portrait');
    const [frameFocusX, setFrameFocusX] = useState(COVER_FOCUS_X_CENTER);
    const [frameFocusY, setFrameFocusY] = useState(SQUARE_COVER_FOCUS_Y);
    const [isCropping, setIsCropping] = useState(false);
    const videoRef = useRef<VideoRef>(null);
    const previewCaptureRef = useRef<View>(null);

    const isCarousel = carouselItems.length > 1;
    const activeSlide = carouselItems[carouselActiveIndex];
    const previewUri = activeSlide?.uri;
    const previewType = activeSlide?.type;
    const previewCoverTime =
        activeSlide?.type === 'video' ? activeSlide.videoCoverTime ?? 0 : 0;

    const mentionHandles = useMemo(() => getKnownUserHandles(), []);
    const [mentionQuery, setMentionQuery] = useState<string | null>(null);
    const mentionSuggestions = useMemo(() => {
        if (!mentionQuery) return [];
        const q = mentionQuery.toLowerCase();
        return mentionHandles
            .filter((h) => h.toLowerCase().includes(q))
            .slice(0, 6);
    }, [mentionHandles, mentionQuery]);

    const draftResumeKey = route.params?.draftResumeKey as string | undefined;
    const resumedDraftId = typeof route.params?.draftId === 'string' ? route.params.draftId : '';
    useEffect(() => {
        if (!draftResumeKey) return;
        setCarouselItems(initialItems);
        setCarouselActiveIndex(0);
        setCaption(String(route.params?.draftCaption || ''));
        setLocation(String(route.params?.draftLocation || ''));
        setVenue(String(route.params?.draftVenue || ''));
        setLandmark(String(route.params?.draftLandmark || ''));
        setTaggedUsers(
            Array.isArray(route.params?.draftTaggedUsers) ? route.params.draftTaggedUsers : [],
        );
        setStickers(Array.isArray(route.params?.draftStickers) ? route.params.draftStickers : []);
        setCardTab(initialItems.length > 1 ? 'carousel' : 'caption');
        setComposeStage('details');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draftResumeKey]);

    useEffect(() => {
        if (previewType !== 'video' || !previewUri) return;
        videoRef.current?.seek(Math.max(0, previewCoverTime));
    }, [previewCoverTime, previewType, previewUri, carouselActiveIndex]);

    const updatePreviewVideoDuration = useCallback(
        (duration: number) => {
            const rounded = Math.max(0.1, Math.floor(duration * 10) / 10);
            setCarouselItems((prev) =>
                prev.map((item, i) => {
                    if (i !== carouselActiveIndex || item.type !== 'video') return item;
                    const cover = Math.min(Math.max(0, item.videoCoverTime ?? 0), rounded);
                    return { ...item, durationSec: rounded, videoCoverTime: cover };
                }),
            );
        },
        [carouselActiveIndex],
    );

    const handlePreviewLayout = useCallback((event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) setPreviewSize({ width, height });
    }, []);

    const addCarouselFromPicker = useCallback(() => {
        void (async () => {
            const remaining = CAROUSEL_MAX - carouselItems.length;
            if (remaining <= 0) {
                gazetteerAlert('Carousel full', `You can add up to ${CAROUSEL_MAX} photos or videos.`);
                return;
            }
            // Use the same rich gallery picker as the initial media selection
            // (native device gallery), not react-native-image-picker's generic explorer.
            const picked = await pickFromFullGallery(remaining);
            if (picked === 'denied') {
                gazetteerAlert(
                    'Gallery access needed',
                    'Allow access to all photos and videos in Settings (not “selected photos”) so you can see your full camera roll.',
                );
                return;
            }
            if (picked === 'cancel') return;
            const toAdd = assetsToCarouselItems(picked, remaining);
            if (toAdd.length === 0) return;
            const existingUris = new Set(
                carouselItems.map((item) => item.originalUri || item.uri),
            );
            const added = toAdd.filter((item) => !existingUris.has(item.originalUri || item.uri));
            const room = Math.max(0, CAROUSEL_MAX - carouselItems.length);
            const nextAdded = added.slice(0, room);
            if (story24) {
                setCarouselItems([...carouselItems, ...nextAdded].slice(0, CAROUSEL_MAX));
            } else {
                const bakedAdded = await bakeNewsfeedCarouselItemsNative(
                    nextAdded,
                    frameRatio,
                    { focusX: COVER_FOCUS_X_CENTER, focusY: SQUARE_COVER_FOCUS_Y },
                    -1,
                );
                setCarouselItems([...carouselItems, ...bakedAdded].slice(0, CAROUSEL_MAX));
            }
            setCardTab('carousel');
        })();
    }, [carouselItems, frameRatio, story24]);

    const applyAssets = useCallback((assets: ImagePicker.Asset[]) => {
        const next = assetsToCarouselItems(assets, CAROUSEL_MAX);
        if (next.length === 0) return false;
        setCarouselItems(next);
        setCarouselActiveIndex(0);
        if (next.length > 1) setCardTab('carousel');
        return true;
    }, []);

    useEffect(() => {
        if (!autoStart) return;
        if (initialItems.length > 0) return;
        if (carouselItems.length > 0) return;

        if (autoStart.source === 'library') {
            void (async () => {
                // Rich native gallery picker (same as the create screen + "+ Add" button).
                const limit = autoStart.kind === 'carousel' ? CAROUSEL_MAX : 1;
                const picked = await pickFromFullGallery(limit);
                if (picked === 'denied') {
                    gazetteerAlert(
                        'Gallery access needed',
                        'Allow access to all photos and videos in Settings (not “selected photos”) so you can see your full camera roll.',
                    );
                    navigation.goBack();
                    return;
                }
                if (picked === 'cancel') {
                    navigation.goBack();
                    return;
                }
                const ok = applyAssets(picked);
                if (!ok) navigation.goBack();
            })();
            return;
        }

        if (autoStart.source === 'camera') {
            void (async () => {
                const allowed = await ensureCameraPermission();
                if (!allowed) {
                    gazetteerAlert('Camera access needed', 'Allow camera access in Settings to take a photo.');
                    navigation.goBack();
                    return;
                }
                const mediaType = autoStart.mediaType === 'video' ? 'video' : 'photo';
                ImagePicker.launchCamera(
                    { mediaType, quality: mediaType === 'video' ? 0.8 : 0.9, videoQuality: 'high', saveToPhotos: true },
                    trackPickerCallback((response) => {
                        if (response.didCancel) {
                            navigation.goBack();
                            return;
                        }
                        if (response.errorCode) {
                            gazetteerAlert('Camera error', response.errorMessage || 'Could not open camera.');
                            navigation.goBack();
                            return;
                        }
                        const ok = applyAssets(response.assets || []);
                        if (!ok) navigation.goBack();
                    }),
                );
            })();
        }
    }, [applyAssets, autoStart, carouselItems.length, initialItems.length, navigation]);

    const removeCarouselItem = useCallback((index: number) => {
        setCarouselItems((prev) => {
            const next = prev.filter((_, i) => i !== index);
            return next;
        });
        setCarouselActiveIndex((prev) => {
            if (index < prev) return prev - 1;
            if (index === prev) return Math.max(0, prev - 1);
            return prev;
        });
    }, []);

    const reorderCarouselItems = useCallback((fromIndex: number, toIndex: number) => {
        if (fromIndex === toIndex) return;
        setCarouselItems((prev) => {
            if (fromIndex < 0 || toIndex < 0 || fromIndex >= prev.length || toIndex >= prev.length) {
                return prev;
            }
            const next = [...prev];
            const [moved] = next.splice(fromIndex, 1);
            next.splice(toIndex, 0, moved);
            return next;
        });
        setCarouselActiveIndex((prev) => {
            if (prev === fromIndex) return toIndex;
            if (fromIndex < prev && toIndex >= prev) return prev - 1;
            if (fromIndex > prev && toIndex <= prev) return prev + 1;
            return prev;
        });
    }, []);

    const handleSaveDraft = async () => {
        if (carouselItems.length === 0) {
            setDraftAlert(nothingToSaveSheet('Add media before saving a draft.'));
            return;
        }
        if (isSavingDraft) return;
        setIsSavingDraft(true);
        try {
            const first = carouselItems[0];
            await saveOrUpdateDraft(
                {
                    videoUrl: first.uri,
                    videoDuration: first.type === 'video' ? first.durationSec ?? 15 : 0,
                    caption: caption.trim() || undefined,
                    location: location.trim() || undefined,
                    venue: venue.trim() || undefined,
                    landmark: landmark.trim() || undefined,
                    taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
                    mediaType: first.type,
                    videoCoverTime: first.type === 'video' ? first.videoCoverTime : undefined,
                    stickers: stickers.length > 0 ? stickers : undefined,
                    mediaItems: carouselItems.map((item) => ({
                        url: item.uri,
                        type: item.type,
                        duration: item.durationSec,
                    })),
                },
                resumedDraftId,
            );
            hapticLight();
            await new Promise<void>((resolve) => setTimeout(resolve, 50));
            setDraftAlert(
                savedToDraftsSheet(() =>
                    resetToHomeFeed(navigation, { forceRefreshAt: Date.now() }),
                ),
            );
        } catch (err: any) {
            setDraftAlert(failedToSaveSheet(err?.message));
        } finally {
            setIsSavingDraft(false);
        }
    };

    const handlePost = () => {
        if (!user) {
            gazetteerAlert('Sign in required', 'Please log in to post.');
            return;
        }
        if (carouselItems.length === 0) {
            gazetteerAlert('Add media', 'Choose at least one photo or video.');
            return;
        }
        if (isUploading) return;

        if (story24) {
            const first = carouselItems[0];
            if (!first) return;
            void consumeDraftAfterPublish(resumedDraftId).catch((err) => {
                console.warn('Could not remove posted draft', err);
            });
            navigation.replace('Story24Composer', {
                mediaUrl: first.uri,
                mediaType: first.type,
                videoCoverTime: first.type === 'video' ? first.videoCoverTime ?? 0 : 0,
                videoDurationSec: first.type === 'video' ? first.durationSec : undefined,
            });
            return;
        }

        const captionText = caption.trim();
        const locationLabel = location.trim() || user.regional || 'Unknown';
        const framedItems = fromDraft ? carouselItems : applyNewsfeedFrame(carouselItems, frameRatio);
        const first = framedItems[0];
        if (!first) return;

        setIsUploading(true);
        const tempId = `pending-${Date.now()}`;
        addPendingFeedUpload({
            tempId,
            userId: user.id,
            userHandle: user.handle,
            text: captionText,
            location: locationLabel,
            localMediaUri: first.uri,
            localThumbUri: first.uri,
            localMediaItems: framedItems.length > 1 ? framedItems : undefined,
            mediaType: first.type,
            mediaWidth: first.width,
            mediaHeight: first.height,
            videoCoverTime:
                first.type === 'video'
                    ? first.videoCoverTime ?? 0
                    : carouselItems.find((i) => i.type === 'video')?.videoCoverTime ?? 0,
            videoDurationSec:
                first.type === 'video'
                    ? first.durationSec
                    : carouselItems.find((i) => i.type === 'video')?.durationSec,
            filterForExport: null,
            userLocal: user.local,
            userRegional: user.regional,
            userNational: user.national,
            stickers: stickers.length > 0 ? stickers : undefined,
            taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
            venue: venue.trim() || undefined,
            landmark: landmark.trim() || undefined,
            linkUrl: !story24
                ? (attachedLinkUrl || normalizeHttpUrl(linkDraft) || undefined)
                : undefined,
            scheduledAt: scheduledAt ? scheduledAt.toISOString() : undefined,
        });
        showUploadOverlayNative({
            jobId: tempId,
            thumbUri: first.uri,
            thumbType: first.type === 'video' ? 'video' : 'image',
            initialMessage: scheduledAt
                ? 'It will appear on the feed at the time you chose.'
                : 'Posting to Gazetteer…',
            uploadingTitle: scheduledAt ? 'Scheduling your post…' : 'Posting…',
            successTitle: scheduledAt ? 'Scheduled' : 'Posted!',
        });
        hapticLight();
        void (async () => {
            try {
                // Await removal so Profile's focus refresh cannot race a stale drafts list back in.
                await consumeDraftAfterPublish(resumedDraftId);
            } catch (err) {
                console.warn('Could not remove posted draft', err);
            }
            setIsUploading(false);
            startBackgroundFeedUpload(tempId);
            if (scheduledAt) {
                const when = formatScheduleWhen(scheduledAt);
                gazetteerAlert(
                    'Scheduled',
                    `It will not appear on the newsfeed until ${when}.`,
                    [{ text: 'OK', onPress: () => resetToHomeFeed(navigation, { forceRefreshAt: Date.now() }) }],
                );
                return;
            }
            resetToHomeFeed(navigation, { forceRefreshAt: Date.now() });
        })();
    };

    const onCaptionChange = (text: string) => {
        setCaption(text.slice(0, TEXT_POST_BODY_MAX_LENGTH));
        const at = text.lastIndexOf('@');
        if (at >= 0) {
            const tail = text.slice(at + 1);
            if (!tail.includes(' ') && tail.length >= 1) {
                setMentionQuery(tail);
                return;
            }
        }
        setMentionQuery(null);
    };

    const insertMention = (handle: string) => {
        const at = caption.lastIndexOf('@');
        if (at < 0) return;
        const before = caption.slice(0, at);
        const next = `${before}${handle} `;
        setCaption(next.slice(0, TEXT_POST_BODY_MAX_LENGTH));
        setMentionQuery(null);
    };

    if (!story24 && composeStage === 'ratio') {
        return (
            <NewsfeedRatioStage
                item={carouselItems[carouselActiveIndex] || carouselItems[0]}
                itemCount={carouselItems.length}
                ratio={frameRatio}
                focusX={frameFocusX}
                focusY={frameFocusY}
                onChangeRatio={setFrameRatio}
                onChangeFocus={({ focusX, focusY }) => {
                    setFrameFocusX(focusX);
                    setFrameFocusY(focusY);
                }}
                onChangeFocusY={setFrameFocusY}
                onCancel={() => navigation.goBack()}
                canDone={carouselItems.length > 0 && !isCropping}
                cropping={isCropping}
                onDone={() => {
                    if (carouselItems.length === 0 || isCropping) return;
                    setIsCropping(true);
                    void (async () => {
                        try {
                            const baked = await bakeNewsfeedCarouselItemsNative(
                                carouselItems,
                                frameRatio,
                                { focusX: frameFocusX, focusY: frameFocusY },
                                carouselActiveIndex,
                            );
                            setCarouselItems(baked);
                            setComposeStage('details');
                        } catch (error) {
                            console.warn('[Create] crop failed, keeping framed originals', error);
                            setCarouselItems((prev) => applyNewsfeedFrame(prev, frameRatio));
                            setComposeStage('details');
                        } finally {
                            setIsCropping(false);
                        }
                    })();
                }}
            />
        );
    }

    if (!story24) {
        const scheduledLabel =
            scheduledAt
                ? scheduledAt.toLocaleString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                  })
                : null;
        return (
            <View style={styles.root}>
                <NewsfeedPostDetails
                    user={user}
                    items={carouselItems}
                    activeIndex={carouselActiveIndex}
                    onActiveIndexChange={setCarouselActiveIndex}
                    ratio={frameRatio}
                    focusX={frameFocusX}
                    focusY={frameFocusY}
                    caption={caption}
                    onCaptionChange={onCaptionChange}
                    mentionSuggestions={mentionSuggestions}
                    onInsertMention={insertMention}
                    location={location}
                    venue={venue}
                    landmark={landmark}
                    onLocationChange={setLocation}
                    onVenueChange={setVenue}
                    onLandmarkChange={setLandmark}
                    taggedUsers={taggedUsers}
                    onOpenTagModal={() => setShowTagUserModal(true)}
                    linkUrl={attachedLinkUrl}
                    linkDraft={linkDraft}
                    onLinkDraftChange={setLinkDraft}
                    onLinkUrlChange={setAttachedLinkUrl}
                    scheduledLabel={scheduledLabel}
                    onOpenSchedule={() => setScheduleSheetOpen(true)}
                    onClearSchedule={() => setScheduledAt(null)}
                    isUploading={isUploading}
                    isSavingDraft={isSavingDraft}
                    onSaveDraft={() => void handleSaveDraft()}
                    onShare={() => void handlePost()}
                    onBack={() => {
                        if (fromDraft) {
                            navigation.goBack();
                            return;
                        }
                        setCarouselItems((prev) => restoreNewsfeedOriginalSources(prev));
                        setComposeStage('ratio');
                    }}
                    onAddMedia={addCarouselFromPicker}
                />
                <SchedulePostSheet
                    visible={scheduleSheetOpen}
                    initial={scheduledAt}
                    onClose={() => setScheduleSheetOpen(false)}
                    onConfirm={(when) => {
                        setScheduledAt(when);
                        setScheduleSheetOpen(false);
                    }}
                />
                <UserTaggingModalNative
                    visible={showTagUserModal}
                    onClose={() => setShowTagUserModal(false)}
                    taggedUsers={taggedUsers}
                    presentation="fullscreen"
                    onTaggedUsersChange={setTaggedUsers}
                    onSelectUser={(handle) => {
                        const normalized = handle.replace(/^@+/, '').trim();
                        if (!normalized) return;
                        setTaggedUsers((prev) =>
                            prev.includes(normalized) ? prev : [...prev, normalized],
                        );
                    }}
                />
                <GazetteerAlertSheet
                    visible={draftAlert != null}
                    title={draftAlert?.title ?? ''}
                    message={draftAlert?.message}
                    icon={draftAlert?.icon ?? 'alert'}
                    confirmButtonText={draftAlert?.confirmButtonText ?? 'OK'}
                    onConfirm={() => {
                        const action = draftAlert?.onConfirm;
                        setDraftAlert(null);
                        action?.();
                    }}
                    onDismiss={() => setDraftAlert(null)}
                />
            </View>
        );
    }

    return (
        <View style={styles.root}>
            <Pressable style={styles.previewSection} onPress={dismissPlaceSuggestions}>
                <View style={styles.previewWrap} onLayout={handlePreviewLayout}>
                    <View ref={previewCaptureRef} style={styles.previewCapture} collapsable={false}>
                        {previewType === 'video' && previewUri ? (
                            <Video
                                key={`preview-${carouselActiveIndex}-${previewUri}`}
                                ref={videoRef}
                                source={{ uri: previewUri }}
                                style={styles.previewMedia}
                                resizeMode="contain"
                                paused={false}
                                repeat
                                muted={isMuted}
                                onLoad={(event) => {
                                    const duration = Number(event?.duration || 0);
                                    if (!Number.isFinite(duration) || duration <= 0) return;
                                    updatePreviewVideoDuration(duration);
                                }}
                            />
                        ) : previewUri ? (
                            <Image source={{ uri: previewUri }} style={styles.previewMedia} resizeMode="contain" />
                        ) : (
                            <TouchableOpacity style={styles.emptyPick} onPress={addCarouselFromPicker}>
                                <Icon name="images-outline" size={ox(36)} color="#9CA3AF" />
                                <Text style={styles.emptyPickText}>Choose photos or videos</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    <Pressable
                        style={styles.stickerDeselect}
                        onPress={() => {
                            setSelectedStickerOverlay(null);
                            dismissPlaceSuggestions();
                        }}
                    />
                    {previewSize.width > 0 &&
                        stickers.map((overlay) => (
                            <StickerOverlayNative
                                key={overlay.id}
                                overlay={overlay}
                                onUpdate={(updated) =>
                                    setStickers((prev) =>
                                        prev.map((s) => (s.id === overlay.id ? updated : s)),
                                    )
                                }
                                onRemove={() =>
                                    setStickers((prev) => prev.filter((s) => s.id !== overlay.id))
                                }
                                isSelected={selectedStickerOverlay === overlay.id}
                                onSelect={() => setSelectedStickerOverlay(overlay.id)}
                                containerWidth={previewSize.width}
                                containerHeight={previewSize.height}
                            />
                        ))}
                </View>

                <View style={[styles.overlayHeader, { paddingTop: insets.top + 8 }]}>
                    <TouchableOpacity style={styles.overlayBtn} onPress={() => navigation.goBack()}>
                        <Icon name="arrow-back" size={ox(24)} color="#FFFFFF" />
                    </TouchableOpacity>

                    {isCarousel ? (
                        <View style={styles.carouselNav}>
                            <TouchableOpacity
                                style={styles.overlayBtn}
                                disabled={carouselActiveIndex === 0}
                                onPress={() => setCarouselActiveIndex((i) => Math.max(0, i - 1))}
                            >
                                <Icon
                                    name="chevron-back"
                                    size={ox(18)}
                                    color={carouselActiveIndex === 0 ? 'rgba(255,255,255,0.35)' : '#FFFFFF'}
                                />
                            </TouchableOpacity>
                            <Text style={styles.carouselCounter}>
                                {carouselActiveIndex + 1} / {carouselItems.length}
                            </Text>
                            <TouchableOpacity
                                style={styles.overlayBtn}
                                disabled={carouselActiveIndex >= carouselItems.length - 1}
                                onPress={() =>
                                    setCarouselActiveIndex((i) =>
                                        Math.min(carouselItems.length - 1, i + 1),
                                    )
                                }
                            >
                                <Icon
                                    name="chevron-forward"
                                    size={ox(18)}
                                    color={
                                        carouselActiveIndex >= carouselItems.length - 1
                                            ? 'rgba(255,255,255,0.35)'
                                            : '#FFFFFF'
                                    }
                                />
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <View style={styles.headerSpacer} />
                    )}

                    <View style={styles.headerRight}>
                        {previewType === 'video' ? (
                            <TouchableOpacity
                                style={styles.overlayBtn}
                                onPress={() => setIsMuted((m) => !m)}
                            >
                                <Icon
                                    name={isMuted ? 'volume-mute' : 'volume-high'}
                                    size={ox(20)}
                                    color="#FFFFFF"
                                />
                            </TouchableOpacity>
                        ) : null}
                        <View style={[styles.postRing, scheduledAt && !story24 && styles.scheduleRing]}>
                            <TouchableOpacity
                                style={[styles.postBtn, scheduledAt && !story24 && styles.scheduleBtn]}
                                onPress={() => void handlePost()}
                                onLongPress={() => {
                                    if (story24 || isUploading) return;
                                    setScheduleSheetOpen(true);
                                }}
                                delayLongPress={350}
                                disabled={isUploading || carouselItems.length === 0}
                                accessibilityLabel={scheduledAt && !story24 ? 'Schedule' : 'Post'}
                            >
                                {isUploading ? (
                                    <ActivityIndicator size="small" color="#FFFFFF" />
                                ) : scheduledAt && !story24 ? (
                                    <Text style={styles.scheduleBtnText}>Schedule</Text>
                                ) : (
                                    <Icon name="send" size={ox(22)} color="#FFFFFF" />
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Pressable>

            <GalleryPreviewComposerPanel
                cardTab={cardTab}
                onCardTabChange={setCardTab}
                cardBodyExpanded={cardBodyExpanded}
                onToggleExpanded={() => setCardBodyExpanded((v) => !v)}
                caption={caption}
                onCaptionChange={onCaptionChange}
                mentionSuggestions={mentionSuggestions}
                onInsertMention={insertMention}
                location={location}
                venue={venue}
                landmark={landmark}
                onLocationChange={setLocation}
                onVenueChange={setVenue}
                onLandmarkChange={setLandmark}
                taggedUsers={taggedUsers}
                onOpenTagModal={() => setShowTagUserModal(true)}
                carouselItems={carouselItems}
                carouselActiveIndex={carouselActiveIndex}
                onCarouselIndexChange={setCarouselActiveIndex}
                onAddCarousel={addCarouselFromPicker}
                onRemoveCarouselItem={removeCarouselItem}
                onReorderCarouselItems={reorderCarouselItems}
                isSavingDraft={isSavingDraft}
                onSaveDraft={() => void handleSaveDraft()}
                canSave={carouselItems.length > 0}
                onSchedule={story24 ? undefined : () => setScheduleSheetOpen(true)}
                scheduleLabel={
                    !story24 && scheduledAt
                        ? scheduledAt.toLocaleString(undefined, {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                          })
                        : null
                }
                onClearSchedule={() => setScheduledAt(null)}
                showLinkTab={!story24}
                linkUrl={attachedLinkUrl}
                onLinkUrlChange={setAttachedLinkUrl}
                linkDraft={linkDraft}
                onLinkDraftChange={setLinkDraft}
            />
            <SchedulePostSheet
                visible={scheduleSheetOpen && !story24}
                initial={scheduledAt}
                onClose={() => setScheduleSheetOpen(false)}
                onConfirm={(when) => {
                    setScheduledAt(when);
                    setScheduleSheetOpen(false);
                }}
            />

            <UserTaggingModalNative
                visible={showTagUserModal}
                onClose={() => setShowTagUserModal(false)}
                taggedUsers={taggedUsers}
                onSelectUser={(handle) => {
                    const normalized = handle.replace(/^@+/, '').trim();
                    if (!normalized) return;
                    setTaggedUsers((prev) =>
                        prev.includes(normalized) ? prev : [...prev, normalized],
                    );
                }}
            />
            <GazetteerAlertSheet
                visible={draftAlert != null}
                title={draftAlert?.title ?? ''}
                message={draftAlert?.message}
                icon={draftAlert?.icon ?? 'alert'}
                confirmButtonText={draftAlert?.confirmButtonText ?? 'OK'}
                onConfirm={() => {
                    const action = draftAlert?.onConfirm;
                    setDraftAlert(null);
                    action?.();
                }}
                onDismiss={() => setDraftAlert(null)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    previewSection: {
        flex: 1,
        minHeight: 0,
        position: 'relative',
    },
    previewWrap: {
        flex: 1,
        backgroundColor: '#000000',
        overflow: 'hidden',
    },
    previewCapture: {
        flex: 1,
        minHeight: ox(180),
    },
    previewMedia: {
        width: '100%',
        height: '100%',
    },
    stickerDeselect: {
        ...StyleSheet.absoluteFill,
    },
    emptyPick: {
        flex: 1,
        minHeight: ox(180),
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
    },
    emptyPickText: {
        color: '#9CA3AF',
        fontSize: ox(14),
    },
    overlayHeader: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(16),
        paddingBottom: ox(8),
        zIndex: 10,
    },
    overlayBtn: {
        padding: ox(8),
        borderRadius: ox(999),
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    carouselNav: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    carouselCounter: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '600',
        minWidth: ox(48),
        textAlign: 'center',
    },
    headerSpacer: {
        flex: 1,
    },
    headerRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    postRing: {
        borderRadius: ox(999),
        padding: ox(1.5),
        backgroundColor: '#FFFFFF',
    },
    postBtn: {
        padding: ox(10),
        borderRadius: ox(999),
        backgroundColor: '#000000',
    },
    scheduleRing: {
        borderRadius: ox(20),
    },
    scheduleBtn: {
        paddingHorizontal: ox(14),
        paddingVertical: ox(8),
        borderRadius: ox(18),
    },
    scheduleBtnText: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '700',
    },
});
