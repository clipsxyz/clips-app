import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    Image,
    TouchableOpacity,
    TextInput,
    ScrollView,
    ActivityIndicator,
    LayoutChangeEvent,
    Pressable,
    Keyboard,
    Modal,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Clipboard from '@react-native-clipboard/clipboard';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ImageCropPicker from 'react-native-image-crop-picker';
import Video, { type VideoRef } from 'react-native-video';
import VideoCoverControls from '../components/VideoCoverControls.native';
import { useAuth } from '../context/Auth';
import { createPost } from '../api/posts';
import { publishMediaStory24 } from '../utils/publishStoryNative';
import { prepareMediaForPostNative } from '../utils/prepareMediaForPostNative';
import { consumeDraftAfterPublish, saveOrUpdateDraft } from '../api/drafts.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import GazetteerMenuSheet, { type GazetteerMenuOption } from '../components/GazetteerMenuSheet.native';
import CreateCameraSheet, { type CameraCaptureMode } from '../components/CreateCameraSheet.native';
import SchedulePostSheet, { formatScheduleWhen } from '../components/SchedulePostSheet.native';
import {
    MAX_FEED_VIDEO_DURATION_SEC,
    MAX_STORIES_VIDEO_DURATION_SEC,
} from '../utils/autoTrimVideoNative';
import { requestInAppCameraAccess } from '../utils/galleryMediaPermissionsNative';
import {
    failedToSaveSheet,
    nothingToSaveSheet,
    savedToDraftsSheet,
    type DraftSaveSheetState,
} from '../utils/draftSaveSheetNative';
import { TEXT_POST_BODY_MAX_LENGTH, CAROUSEL_MAX_ITEMS } from '../constants';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import { glassPanel, glassSurface } from '../theme/gazetteerAmbientNative';
import StickerPickerNative from '../components/StickerPicker.native';
import StickerOverlayNative from '../components/StickerOverlay.native';
import CarouselSlideThumb from '../components/CarouselSlideThumb.native';
import TextStickerModalNative from '../components/TextStickerModal.native';
import type { Sticker, StickerOverlay } from '../types';
import ComposerLinkPreview from '../components/ComposerLinkPreview.native';
import { clampStickerY } from '../utils/stickerLayoutNative';
import { hapticLight, hapticSuccess } from '../utils/hapticsNative';
import {
    buildFilterInfo,
    getFilterOverlayStyle,
    INSTANT_FILTER_NAMES,
    isFiltered,
    type InstantFilterInfo,
    type InstantFilterName,
} from '../utils/instantFiltersNative';
import { captureFilteredPreviewFromRef } from '../utils/captureFilteredPreviewNative';
import { pickFromFullGallery } from '../utils/pickDeviceMediaNative';
import { addPendingFeedUpload } from '../utils/pendingFeedUploadNative';
import { startBackgroundFeedUpload } from '../utils/runBackgroundFeedUploadNative';
import { showUploadOverlayNative } from '../utils/uploadOverlayNative';
import { resetToHomeFeed } from '../utils/finishFeedPostNavigationNative';
import type { LocalCarouselItem } from '../utils/prepareCarouselMediaForPostNative';
import { filterValidVideoAssets } from '../utils/validateLocalVideoNative';
import { ox } from '../constants/nativeOpticalScale';
import PlaceAutocompleteField, { dismissPlaceSuggestions } from '../components/PlaceAutocompleteField.native';
import type { LocationSuggestion } from '../api/locations';
import { composerPlaceFieldsFromSuggestion } from '../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../utils/pickPlaceFeedScope';
import { normalizeHttpUrl } from '../utils/linkPreview';
import FeedLearnMoreSticker from '../components/FeedLearnMoreSticker.native';

/** Same green → yellow → pink ring as gallery Learn more / caption fields. */
const FIELD_RING_COLORS = ['#22C55E', '#FFD400', '#FF4D9A'] as const;

export default function CreateScreen({ navigation, route }: any) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const isAddYoursFlow = !!route.params?.addYours;
    const isStory24Flow = !!route.params?.story24;
    const passedMedia = route.params?.videoUrl || route.params?.mediaUrl;
    const passedMediaType: 'image' | 'video' | null = route.params?.videoUrl
        ? 'video'
        : route.params?.mediaUrl
            ? (route.params?.mediaType === 'video' ? 'video' : 'image')
            : null;

    const normalizeMediaUri = (uri?: string | null): string | null => {
        if (!uri) return null;
        const trimmed = uri.trim();
        if (!trimmed) return null;
        if (
            trimmed.startsWith('file://') ||
            trimmed.startsWith('content://') ||
            trimmed.startsWith('ph://') ||
            trimmed.startsWith('http://') ||
            trimmed.startsWith('https://') ||
            trimmed.startsWith('data:')
        ) {
            return trimmed;
        }
        return `file://${trimmed}`;
    };
    
    const [selectedMedia, setSelectedMedia] = useState<string | null>(normalizeMediaUri(passedMedia));
    const [singleMediaSize, setSingleMediaSize] = useState<{ width: number; height: number } | null>(
        null,
    );
    const [mediaType, setMediaType] = useState<'image' | 'video' | null>(passedMediaType);
    const [carouselItems, setCarouselItems] = useState<LocalCarouselItem[]>([]);
    const [carouselActiveIndex, setCarouselActiveIndex] = useState(0);
    const isCarousel = carouselItems.length > 1;
    const previewUri = isCarousel
        ? carouselItems[carouselActiveIndex]?.uri ?? selectedMedia
        : selectedMedia;
    const previewType: 'image' | 'video' | null = isCarousel
        ? carouselItems[carouselActiveIndex]?.type ?? mediaType
        : mediaType;
    const activeCarouselSlide = isCarousel ? carouselItems[carouselActiveIndex] : undefined;
    const [text, setText] = useState<string>(
        String(route.params?.draftCaption || route.params?.draftTextBody || ''),
    );
    const [location, setLocation] = useState(route.params?.draftLocation || '');
    const [venue, setVenue] = useState(route.params?.draftVenue || '');
    const [landmark, setLandmark] = useState(route.params?.draftLandmark || '');
    const [placeId, setPlaceId] = useState<string | undefined>(undefined);
    const [placeLatitude, setPlaceLatitude] = useState<number | undefined>(undefined);
    const [placeLongitude, setPlaceLongitude] = useState<number | undefined>(undefined);
    const [taggedUsersInput, setTaggedUsersInput] = useState<string>(
        Array.isArray(route.params?.draftTaggedUsers) ? route.params.draftTaggedUsers.join(', ') : '',
    );
    const [isUploading, setIsUploading] = useState(false);
    const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
    const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
    const [scheduleTip, setScheduleTip] = useState(false);
    const [attachedLinkUrl, setAttachedLinkUrl] = useState<string | null>(null);
    const [showLinkSheet, setShowLinkSheet] = useState(false);
    const [linkDraft, setLinkDraft] = useState('');
    const [linkDraftError, setLinkDraftError] = useState<string | null>(null);
    const [isSavingDraft, setIsSavingDraft] = useState(false);
    const [draftAlert, setDraftAlert] = useState<DraftSaveSheetState | null>(null);
    const [cameraCapture, setCameraCapture] = useState<CameraCaptureMode | null>(null);
    const [mediaSourceMenu, setMediaSourceMenu] = useState<{
        title: string;
        subtitle?: string;
        options: GazetteerMenuOption[];
    } | null>(null);
    const [videoCoverTime, setVideoCoverTime] = useState<number>(Number(route.params?.videoCoverTime || 0));
    const [isVideoPaused, setIsVideoPaused] = useState(false);
    const [videoDurationSec, setVideoDurationSec] = useState<number>(Math.max(1, Number(route.params?.videoDuration || 0) || 15));
    const [storyAudience, setStoryAudience] = useState<'public' | 'close_friends' | 'only_me'>('public');
    const storyTextPresets = React.useMemo(
        () => [
            { id: 'none', label: 'Default', bg: '#1F2937' },
            { id: 'midnight', label: 'Midnight', bg: '#111827' },
            { id: 'violet', label: 'Violet', bg: '#312E81' },
            { id: 'sunset', label: 'Sunset', bg: '#7C2D12' },
        ],
        []
    );
    const [storyTextPresetId, setStoryTextPresetId] = useState<string>('none');
    const activeStoryPreset = storyTextPresets.find((preset) => preset.id === storyTextPresetId) || storyTextPresets[0];
    const filterInfo = route.params?.filterInfo as InstantFilterInfo | undefined;
    const draftFilterBaked = !!route.params?.draftFilterBaked;
    const draftFilterActive = route.params?.draftFilterActive as InstantFilterName | undefined;
    const [imageFilterName, setImageFilterName] = useState<InstantFilterName>(() => {
        if (draftFilterBaked) return 'None';
        if (draftFilterActive && draftFilterActive !== 'None') return draftFilterActive;
        return (filterInfo?.active as InstantFilterName) || 'None';
    });
    const [stickers, setStickers] = useState<StickerOverlay[]>(
        Array.isArray(route.params?.draftStickers) ? route.params.draftStickers : [],
    );
    const [showStickerPicker, setShowStickerPicker] = useState(false);
    const [showTextStickerModal, setShowTextStickerModal] = useState(false);
    const [selectedStickerOverlay, setSelectedStickerOverlay] = useState<string | null>(null);
    const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });
    const videoRef = useRef<VideoRef>(null);
    const previewCaptureRef = useRef<View>(null);

    useEffect(() => {
        if (filterInfo?.active) {
            setImageFilterName(filterInfo.active as InstantFilterName);
        }
    }, [filterInfo?.active]);

    const activeFilterName = (
        mediaType === 'video' ? filterInfo?.active || 'None' : imageFilterName
    ) as InstantFilterName;
    const filterOverlayStyle = useMemo(
        () => getFilterOverlayStyle(activeFilterName),
        [activeFilterName],
    );
    const hasAppliedFilter =
        mediaType === 'video'
            ? isFiltered(filterInfo) || !!route.params?.filtered
            : imageFilterName !== 'None';
    const taggedUsers = useMemo(
        () =>
            taggedUsersInput
                .split(',')
                .map((v) => v.trim().replace(/^@+/, ''))
                .filter((v, idx, arr) => v.length > 0 && arr.indexOf(v) === idx),
        [taggedUsersInput],
    );

    const handlePreviewLayout = useCallback((event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) {
            setPreviewSize({ width, height });
        }
    }, []);

    const handleSelectSticker = useCallback((sticker: Sticker) => {
        const newOverlay: StickerOverlay = {
            id: `sticker-${Date.now()}-${Math.random()}`,
            stickerId: sticker.id,
            sticker,
            x: 50,
            y: clampStickerY(50),
            scale: 1,
            rotation: 0,
            opacity: 1,
        };
        setStickers((prev) => [...prev, newOverlay]);
        setSelectedStickerOverlay(newOverlay.id);
    }, []);

    const handleAddTextSticker = useCallback((textValue: string, fontSize: 'small' | 'medium' | 'large', color: string) => {
        const textSticker: Sticker = {
            id: `text-sticker-${Date.now()}`,
            name: textValue,
            category: 'Text',
        };
        const newOverlay: StickerOverlay = {
            id: `sticker-${Date.now()}-${Math.random()}`,
            stickerId: textSticker.id,
            sticker: textSticker,
            x: 50,
            y: clampStickerY(50),
            scale: fontSize === 'small' ? 0.8 : fontSize === 'large' ? 1.2 : 1,
            rotation: 0,
            opacity: 1,
            textContent: textValue,
            textColor: color,
            fontSize,
        };
        setStickers((prev) => [...prev, newOverlay]);
        setSelectedStickerOverlay(newOverlay.id);
    }, []);

    const handleUpdateSticker = useCallback((id: string, updated: StickerOverlay) => {
        setStickers((prev) => prev.map((s) => (s.id === id ? updated : s)));
    }, []);

    const handleRemoveSticker = useCallback((id: string) => {
        setStickers((prev) => prev.filter((s) => s.id !== id));
        setSelectedStickerOverlay((current) => (current === id ? null : current));
    }, []);

    const openStickerPicker = useCallback(() => {
        if (!selectedMedia) {
            gazetteerAlert('Media required', 'Add a photo or video before adding stickers.');
            return;
        }
        setShowStickerPicker(true);
    }, [selectedMedia]);

    const openFilters = useCallback(() => {
        if (!selectedMedia) {
            gazetteerAlert('Media required', 'Add a photo or video before choosing a filter.');
            return;
        }
        if (mediaType === 'video') {
            navigation.navigate('InstantFilters', {
                videoUrl: selectedMedia,
                mediaUrl: selectedMedia,
                videoDuration: videoDurationSec,
                videoCoverTime,
                story24: isStory24Flow || undefined,
                returnToComposer: true,
            });
        }
    }, [isStory24Flow, mediaType, navigation, selectedMedia, videoCoverTime, videoDurationSec]);

    useEffect(() => {
        if (!isAddYoursFlow) return;
        setText((prev) => (prev && prev.trim().length > 0 ? prev : 'Add Yours: '));
    }, [isAddYoursFlow]);

    useEffect(() => {
        const initial = route.params?.carouselItems as LocalCarouselItem[] | undefined;
        if (!Array.isArray(initial) || initial.length < 2) return;
        setCarouselItems(initial);
        setCarouselActiveIndex(0);
        setSelectedMedia(initial[0]?.uri ?? null);
        setMediaType(initial[0]?.type ?? null);
        if (typeof route.params?.draftCaption === 'string' && route.params.draftCaption.trim()) {
            setText(route.params.draftCaption);
        }
    }, [route.params?.carouselItems, route.params?.draftCaption]);

    const applySingleMedia = useCallback(
        (uri: string | null, type: 'image' | 'video', size?: { width?: number; height?: number }) => {
            setCarouselItems([]);
            setCarouselActiveIndex(0);
            setSelectedMedia(normalizeMediaUri(uri));
            setMediaType(type);
            setSingleMediaSize(
                size && Number(size.width) > 0 && Number(size.height) > 0
                    ? { width: Number(size.width), height: Number(size.height) }
                    : null,
            );
        },
        [],
    );

    const assetIsVideo = (asset: { type?: string; uri?: string }) =>
        Boolean(
            asset.type?.startsWith('video') ||
                asset.uri?.toLowerCase().endsWith('.mp4') ||
                asset.uri?.toLowerCase().endsWith('.mov'),
        );

    const applyCarouselFromAssets = useCallback(
        (assets: Array<{ uri?: string; type?: string; duration?: number; width?: number; height?: number }>) => {
            const items: LocalCarouselItem[] = [];
            for (const a of assets) {
                if (items.length >= 10) break;
                const uri = normalizeMediaUri(a.uri || null);
                if (!uri) continue;
                const isVideo = assetIsVideo(a);
                const rawDuration = Number(a.duration || 0);
                const durationSec =
                    isVideo && Number.isFinite(rawDuration) && rawDuration > 0
                        ? Math.max(0.1, Math.floor(rawDuration * 10) / 10)
                        : undefined;
                const slide: LocalCarouselItem = {
                    uri,
                    type: isVideo ? 'video' : 'image',
                };
                const w = Number(a.width);
                const h = Number(a.height);
                if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
                    slide.width = w;
                    slide.height = h;
                }
                if (isVideo) {
                    slide.videoCoverTime = 0;
                    if (durationSec != null) slide.durationSec = durationSec;
                }
                items.push(slide);
            }
            if (items.length < 2) {
                if (items.length === 1) {
                    applySingleMedia(items[0].uri, items[0].type);
                }
                return;
            }
            setCarouselItems(items);
            setCarouselActiveIndex(0);
            setSelectedMedia(items[0].uri);
            setMediaType(items[0].type);
            setVideoCoverTime(0);
        },
        [applySingleMedia],
    );

    const removeCarouselItem = useCallback((index: number) => {
        setCarouselItems((prev) => {
            const next = prev.filter((_, i) => i !== index);
            setCarouselActiveIndex((active) => {
                if (next.length <= 1) return 0;
                if (active > index) return active - 1;
                if (active >= next.length) return Math.max(0, next.length - 1);
                return active;
            });
            if (next.length === 0) {
                setSelectedMedia(null);
                setMediaType(null);
            } else if (next.length === 1) {
                setSelectedMedia(next[0].uri);
                setMediaType(next[0].type);
                return [];
            }
            setSelectedMedia(next[0].uri);
            setMediaType(next[0].type);
            return next;
        });
    }, []);

    const previewCoverTime =
        isCarousel && activeCarouselSlide?.type === 'video'
            ? activeCarouselSlide.videoCoverTime ?? 0
            : videoCoverTime;
    const previewDurationSec =
        isCarousel && activeCarouselSlide?.type === 'video'
            ? activeCarouselSlide.durationSec ?? videoDurationSec
            : videoDurationSec;

    const setPreviewCoverTime = useCallback(
        (timeSec: number) => {
            if (isCarousel) {
                setCarouselItems((prev) =>
                    prev.map((item, i) =>
                        i === carouselActiveIndex && item.type === 'video'
                            ? { ...item, videoCoverTime: timeSec }
                            : item,
                    ),
                );
                return;
            }
            setVideoCoverTime(timeSec);
        },
        [carouselActiveIndex, isCarousel],
    );

    const updatePreviewVideoDuration = useCallback(
        (duration: number) => {
            const rounded = Math.max(0.1, Math.floor(duration * 10) / 10);
            if (isCarousel) {
                setCarouselItems((prev) =>
                    prev.map((item, i) => {
                        if (i !== carouselActiveIndex || item.type !== 'video') return item;
                        const cover = Math.min(Math.max(0, item.videoCoverTime ?? 0), rounded);
                        return { ...item, durationSec: rounded, videoCoverTime: cover };
                    }),
                );
                return;
            }
            setVideoDurationSec(rounded);
            setVideoCoverTime((prev) => Math.min(Math.max(0, prev), rounded));
        },
        [carouselActiveIndex, isCarousel],
    );

    useEffect(() => {
        if (previewType !== 'video' || !previewUri) return;
        videoRef.current?.seek(Math.max(0, previewCoverTime));
    }, [previewCoverTime, previewType, previewUri, carouselActiveIndex]);

    const handleSelectMedia = useCallback(async () => {
        try {
            const picked = await pickFromFullGallery(isStory24Flow ? 1 : CAROUSEL_MAX_ITEMS);
            if (picked === 'denied') {
                gazetteerAlert(
                    'Gallery access needed',
                    'Allow access to all photos and videos in Settings (not “selected photos”) so you can see your full camera roll.',
                );
                return;
            }
            if (picked === 'cancel') return;
            const { accepted: assets } = await filterValidVideoAssets(picked);
            if (assets.length === 0) {
                gazetteerAlert('Media error', 'No media was selected.');
                return;
            }
            if (!isStory24Flow && assets.length >= 2) {
                applyCarouselFromAssets(assets);
                return;
            }
            const asset = assets[0];
            if (!asset?.uri) {
                gazetteerAlert('Media error', 'No media was selected.');
                return;
            }
            applySingleMedia(
                normalizeMediaUri(asset.uri),
                assetIsVideo(asset) ? 'video' : 'image',
                { width: Number(asset.width), height: Number(asset.height) },
            );
            if (assetIsVideo(asset) && Number(asset.duration) > 0) {
                setVideoDurationSec(Math.max(0.1, Number(asset.duration)));
            }
        } catch (err: any) {
            gazetteerAlert('Media error', err?.message || 'Could not open your photo library.');
        }
    }, [applyCarouselFromAssets, applySingleMedia, isStory24Flow]);

    const handleTakePhoto = async () => {
        try {
            const image = await ImageCropPicker.openCamera({
                mediaType: 'photo',
                cropping: true,
                width: 1080,
                height: 1350,
                cropperToolbarTitle: 'Adjust photo',
                cropperChooseText: 'Use Photo',
                cropperCancelText: 'Cancel',
                compressImageQuality: 0.9,
            });
            applySingleMedia(normalizeMediaUri(image.path || null), 'image', {
                width: Number(image.width),
                height: Number(image.height),
            });
        } catch (err: any) {
            if (err?.code !== 'E_PICKER_CANCELLED') {
                console.error('Camera picker error:', err);
            }
        }
    };

    const captureVideoPoster = useCallback(async (): Promise<string> => {
        if (previewType === 'video') {
            videoRef.current?.seek(Math.max(0, previewCoverTime));
            setIsVideoPaused(true);
            await new Promise((resolve) => setTimeout(resolve, 400));
        }
        return captureFilteredPreviewFromRef(previewCaptureRef);
    }, [previewCoverTime, previewType]);

    const prepareComposerMedia = useCallback(async () => {
        if (!selectedMedia || !mediaType) {
            return {
                mediaUrl: undefined as string | undefined,
                mediaType: undefined as 'image' | 'video' | undefined,
                videoPosterUrl: undefined as string | undefined,
                filterExportFailed: false,
                videoCompressFailed: false,
            };
        }
        const filterForExport = hasAppliedFilter ? buildFilterInfo(activeFilterName) : null;
        try {
            return await prepareMediaForPostNative({
                mediaUrl: selectedMedia,
                mediaType,
                filterInfo: filterForExport,
                captureVideoPoster:
                    mediaType === 'video' || (filterForExport && mediaType === 'image')
                        ? captureVideoPoster
                        : undefined,
                videoCoverTime,
                destination: 'feed',
            });
        } catch (err) {
            // Live mode: never fall back to a device file:// URI (Laravel can't serve it).
            const { isMockMode } = await import('../api/apiMode');
            if (!isMockMode()) {
                throw err;
            }
            console.warn('prepareComposerMedia failed, using local media', err);
            return {
                mediaUrl: selectedMedia,
                mediaType,
                videoPosterUrl: undefined,
                filterExportFailed: true,
                videoCompressFailed: true,
            };
        }
    }, [
        activeFilterName,
        captureVideoPoster,
        hasAppliedFilter,
        mediaType,
        selectedMedia,
        videoCoverTime,
    ]);

    const handlePost = async () => {
        if (!selectedMedia && !text.trim()) {
            gazetteerAlert('Error', 'Please add media or text to your post');
            return;
        }

        if (!user) {
            gazetteerAlert('Error', 'Please log in to post');
            return;
        }

        if (isUploading) return;

        const filterForExport = hasAppliedFilter ? buildFilterInfo(activeFilterName) : null;
        const captionText = text.trim();
        const locationLabel = location.trim() || user.regional || 'Unknown';

        if (!isStory24Flow) {
            setIsUploading(true);
            const tempId = `pending-${Date.now()}`;
            const localThumbUri = selectedMedia || null;
            addPendingFeedUpload({
                tempId,
                userId: user.id,
                userHandle: user.handle,
                text: captionText,
                location: locationLabel,
                localMediaUri: selectedMedia,
                localThumbUri,
                localMediaItems: isCarousel ? carouselItems : undefined,
                mediaType,
                mediaWidth: isCarousel ? carouselItems[0]?.width : singleMediaSize?.width,
                mediaHeight: isCarousel ? carouselItems[0]?.height : singleMediaSize?.height,
                videoCoverTime,
                filterForExport,
                userLocal: user.local,
                userRegional: user.regional,
                userNational: user.national,
                stickers: stickers.length > 0 ? stickers : undefined,
                taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
                venue: venue.trim() || undefined,
                landmark: landmark.trim() || undefined,
                placeId,
                latitude: placeLatitude,
                longitude: placeLongitude,
                linkUrl: !isStory24Flow
                    ? (attachedLinkUrl || normalizeHttpUrl(linkDraft) || undefined)
                    : undefined,
                scheduledAt: scheduledAt ? scheduledAt.toISOString() : undefined,
            });
            showUploadOverlayNative({
                jobId: tempId,
                thumbUri: localThumbUri ?? undefined,
                thumbType: mediaType === 'video' ? 'video' : 'image',
                uploadingTitle: scheduledAt
                    ? 'Scheduling your post…'
                    : mediaType === 'video'
                      ? 'Posting your clip…'
                      : 'Preparing post…',
                successTitle: scheduledAt ? 'Scheduled' : 'Posted!',
                initialMessage: scheduledAt
                    ? 'It will appear on the feed at the time you chose.'
                    : mediaType === 'video'
                      ? 'This may take a moment.'
                      : 'Posting to Gazetteer…',
            });
            hapticLight();
            const resumedDraftId =
                typeof route.params?.draftId === 'string' ? route.params.draftId : '';
            void (async () => {
                try {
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
                        [{ text: 'OK', onPress: () => resetToHomeFeed(navigation) }],
                    );
                    return;
                }
                resetToHomeFeed(navigation);
            })();
            return;
        }

        setIsUploading(true);
        try {
            const preparedMedia = await prepareComposerMedia();

            if (preparedMedia.filterExportFailed && filterForExport) {
                console.warn(
                    'Filter bake partially failed; uploaded media may differ slightly from preview.',
                );
            }
            if (preparedMedia.videoCompressFailed && mediaType === 'video') {
                console.warn(
                    'Filter bake failed after trim; uploaded the trimmed clip without the filter.',
                );
            }

            if (!preparedMedia.mediaUrl || !preparedMedia.mediaType) {
                throw new Error('Media is required for Story 24.');
            }
            await publishMediaStory24({
                userId: user.id,
                userHandle: user.handle,
                mediaUrl: preparedMedia.mediaUrl,
                mediaType: preparedMedia.mediaType,
                videoPosterUrl: preparedMedia.videoPosterUrl,
                caption: captionText,
                location: locationLabel,
                venue: venue.trim() || undefined,
                stickers: stickers.length > 0 ? stickers : undefined,
                taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
                audience: storyAudience,
                scheduledAt: scheduledAt ? scheduledAt.toISOString() : undefined,
            });
            hapticSuccess();
            if (scheduledAt) {
                const when = formatScheduleWhen(scheduledAt);
                gazetteerAlert(
                    'Scheduled',
                    `It will not appear on Shorts until ${when}.`,
                    [{ text: 'OK', onPress: () => resetToHomeFeed(navigation) }],
                );
                return;
            }
            const storyAudienceLabel =
                storyAudience === 'close_friends' ? 'Close Friends' : storyAudience === 'only_me' ? 'Only Me' : 'Public';
            gazetteerAlert(
                'Success',
                `Shorts published (${storyAudienceLabel}).`,
                [
                    {
                        text: 'OK',
                        onPress: () =>
                            navigation.navigate('Stories', {
                                forceRefreshAt: Date.now(),
                            }),
                    },
                ],
            );
        } catch (error: any) {
            console.error('Error creating post:', error);
            gazetteerAlert('Error', error?.message || 'Failed to create post');
        } finally {
            setIsUploading(false);
        }
    };

    const handleSaveDraft = async () => {
        if (!selectedMedia && !text.trim()) {
            setDraftAlert(nothingToSaveSheet('Add media or text before saving a draft.'));
            return;
        }
        if (isSavingDraft) return;
        setIsSavingDraft(true);
        try {
            let mediaUrl = selectedMedia || '';
            let savedMediaType = mediaType || undefined;
            let videoPosterUrl: string | undefined;
            let filterBaked = false;
            let filterActiveToStore: InstantFilterName | undefined;

            if (selectedMedia && mediaType) {
                const filterForExport = hasAppliedFilter ? buildFilterInfo(activeFilterName) : null;
                const prepared = await prepareComposerMedia();
                if (prepared.mediaUrl) {
                    mediaUrl = prepared.mediaUrl;
                }
                savedMediaType = prepared.mediaType || mediaType;
                videoPosterUrl = prepared.videoPosterUrl;
                filterBaked = Boolean(filterForExport && !prepared.filterExportFailed);
                if (!filterBaked && hasAppliedFilter && activeFilterName !== 'None') {
                    filterActiveToStore = activeFilterName;
                }
            }

            const resumedDraftId =
                typeof route.params?.draftId === 'string' ? route.params.draftId : '';
            await saveOrUpdateDraft(
                {
                    videoUrl: mediaUrl,
                    videoDuration: savedMediaType === 'video' ? videoDurationSec : 0,
                    caption: text.trim() || undefined,
                    textBody: text.trim() || undefined,
                    location: location.trim() || undefined,
                    venue: venue.trim() || undefined,
                    landmark: landmark.trim() || undefined,
                    taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
                    mediaType: savedMediaType,
                    videoPosterUrl,
                    videoCoverTime: savedMediaType === 'video' ? videoCoverTime : undefined,
                    filterActive: filterActiveToStore,
                    filterBaked,
                    stickers: stickers.length > 0 ? stickers : undefined,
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

    return (
        <GazetteerScreenShell edges={['top', 'bottom']} ambientVariant="passport">
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()}>
                    <Icon name="close" size={ox(24)} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>{isStory24Flow ? 'Create Shorts' : 'Create Post'}</Text>
                <View style={styles.headerActions}>
                    <TouchableOpacity
                        onPress={() => {
                            setScheduleTip(false);
                            setScheduleSheetOpen(true);
                        }}
                        disabled={isUploading}
                        style={styles.scheduleIconButton}
                        accessibilityRole="button"
                        accessibilityLabel={isStory24Flow ? 'Schedule Short' : 'Schedule post'}
                    >
                        <Icon name="time-outline" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={handleSaveDraft} disabled={isSavingDraft || isUploading} style={styles.draftButton}>
                        {isSavingDraft ? (
                            <ActivityIndicator size="small" color="#9CA3AF" />
                        ) : (
                            <Text style={styles.draftButtonText}>Draft</Text>
                        )}
                    </TouchableOpacity>
                    <View>
                        {scheduleTip ? (
                            <Pressable
                                style={styles.scheduleTip}
                                onPress={() => {
                                    setScheduleTip(false);
                                    setScheduleSheetOpen(true);
                                }}
                            >
                                <Icon name="time-outline" size={14} color="#111111" />
                                <Text style={styles.scheduleTipText}>Schedule</Text>
                            </Pressable>
                        ) : null}
                        <TouchableOpacity
                            onPress={handlePost}
                            onLongPress={() => {
                                if (isUploading) return;
                                setScheduleTip(true);
                            }}
                            delayLongPress={350}
                            disabled={isUploading}
                            style={styles.postButton}
                        >
                            {isUploading ? (
                                <ActivityIndicator size="small" color="#3B82F6" />
                            ) : (
                                <Text style={styles.postButtonText}>
                                    {scheduledAt ? 'Schedule' : isStory24Flow ? 'Share' : 'Post'}
                                </Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </View>

            {scheduledAt ? (
                <View style={styles.scheduleBadge}>
                    <Icon name="time-outline" size={14} color="#111111" />
                    <Text style={styles.scheduleBadgeText}>
                        {scheduledAt.toLocaleString(undefined, {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                        })}
                    </Text>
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
                    setScheduleTip(false);
                }}
            />

            <ScrollView
                style={styles.content}
                contentContainerStyle={styles.contentContainer}
                keyboardShouldPersistTaps="always"
                onScrollBeginDrag={() => {
                    Keyboard.dismiss();
                    dismissPlaceSuggestions();
                    setSelectedStickerOverlay(null);
                }}
            >
                {isAddYoursFlow && (
                    <View style={styles.addYoursBanner}>
                        <Icon name="sparkles" size={ox(16)} color="#111827" />
                        <Text style={styles.addYoursBannerText}>Add Yours mode</Text>
                    </View>
                )}
                {isStory24Flow && (
                    <View style={styles.addYoursBanner}>
                        <Icon name="location" size={ox(16)} color="#111827" />
                        <Text style={styles.addYoursBannerText}>Shorts mode</Text>
                    </View>
                )}
                {isStory24Flow && (
                    <View style={styles.storyControlsCard}>
                        <Text style={styles.storyControlsTitle}>Story audience</Text>
                        <View style={styles.storyAudienceRow}>
                            {[
                                { key: 'public', label: 'Public' },
                                { key: 'close_friends', label: 'Close Friends' },
                                { key: 'only_me', label: 'Only Me' },
                            ].map((item) => {
                                const selected = storyAudience === item.key;
                                return (
                                    <TouchableOpacity
                                        key={item.key}
                                        onPress={() => setStoryAudience(item.key as 'public' | 'close_friends' | 'only_me')}
                                        style={[styles.storyAudienceChip, selected && styles.storyAudienceChipActive]}
                                    >
                                        <Text style={[styles.storyAudienceChipText, selected && styles.storyAudienceChipTextActive]}>
                                            {item.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                        <Text style={styles.storyControlsTitle}>Text style</Text>
                        <View style={styles.storyAudienceRow}>
                            {storyTextPresets.map((preset) => {
                                const selected = storyTextPresetId === preset.id;
                                return (
                                    <TouchableOpacity
                                        key={preset.id}
                                        onPress={() => setStoryTextPresetId(preset.id)}
                                        style={[
                                            styles.storyStyleChip,
                                            { backgroundColor: preset.bg },
                                            selected && styles.storyStyleChipActive,
                                        ]}
                                    >
                                        <Text style={styles.storyStyleChipText}>{preset.label}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                )}
                {/* Media Selection */}
                {!selectedMedia && (
                    <View style={styles.mediaSelection}>
                        <TouchableOpacity
                            onPress={() => {
                                setMediaSourceMenu({
                                    title: isStory24Flow ? 'Add to your story' : 'Add to your post',
                                    subtitle: isStory24Flow ? 'Photo, video, or a link' : 'Photo or video',
                                    options: [
                                        {
                                            label: 'Photo library',
                                            icon: 'images-outline',
                                            onPress: () => {
                                                navigation.replace('GalleryPreview', {
                                                    autoStart: {
                                                        source: 'library',
                                                        kind: isStory24Flow ? 'single' : 'carousel',
                                                        mediaType: 'mixed',
                                                    },
                                                    story24: isStory24Flow || undefined,
                                                });
                                            },
                                        },
                                        {
                                            label: 'Take photo',
                                            icon: 'camera-outline',
                                            onPress: () => {
                                                void (async () => {
                                                    const allowed = await requestInAppCameraAccess('photo');
                                                    if (!allowed) {
                                                        setDraftAlert({
                                                            title: 'Camera access needed',
                                                            message: 'Allow the camera so you can take a photo here.',
                                                            icon: 'alert',
                                                            confirmButtonText: 'OK',
                                                        });
                                                        return;
                                                    }
                                                    setCameraCapture('photo');
                                                })();
                                            },
                                        },
                                        {
                                            label: 'Record video',
                                            icon: 'videocam-outline',
                                            onPress: () => {
                                                void (async () => {
                                                    const allowed = await requestInAppCameraAccess('video');
                                                    if (!allowed) {
                                                        setDraftAlert({
                                                            title: 'Camera access needed',
                                                            message: 'Allow the camera so you can record a video here. Video also asks for the microphone.',
                                                            icon: 'alert',
                                                            confirmButtonText: 'OK',
                                                        });
                                                        return;
                                                    }
                                                    setCameraCapture('video');
                                                })();
                                            },
                                        },
                                        ...(isStory24Flow
                                            ? [
                                                  {
                                                      label: 'Paste a link',
                                                      icon: 'link-outline' as const,
                                                      onPress: () => {
                                                          navigation.replace('StoryLinkCreate');
                                                      },
                                                  },
                                              ]
                                            : []),
                                    ],
                                });
                            }}
                            style={styles.mediaButton}
                        >
                            <Icon name="images" size={ox(32)} color="#8B5CF6" />
                            <Text style={styles.mediaButtonText}>Choose from Library</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => {
                                setMediaSourceMenu({
                                    title: 'Camera',
                                    subtitle: 'Photo or video',
                                    options: [
                                        {
                                            label: 'Take photo',
                                            icon: 'camera-outline',
                                            onPress: () => {
                                                void (async () => {
                                                    const allowed = await requestInAppCameraAccess('photo');
                                                    if (!allowed) {
                                                        setDraftAlert({
                                                            title: 'Camera access needed',
                                                            message: 'Allow the camera so you can take a photo here.',
                                                            icon: 'alert',
                                                            confirmButtonText: 'OK',
                                                        });
                                                        return;
                                                    }
                                                    setCameraCapture('photo');
                                                })();
                                            },
                                        },
                                        {
                                            label: 'Record video',
                                            icon: 'videocam-outline',
                                            onPress: () => {
                                                void (async () => {
                                                    const allowed = await requestInAppCameraAccess('video');
                                                    if (!allowed) {
                                                        setDraftAlert({
                                                            title: 'Camera access needed',
                                                            message: 'Allow the camera so you can record a video here. Video also asks for the microphone.',
                                                            icon: 'alert',
                                                            confirmButtonText: 'OK',
                                                        });
                                                        return;
                                                    }
                                                    setCameraCapture('video');
                                                })();
                                            },
                                        },
                                    ],
                                });
                            }}
                            style={styles.mediaButton}
                        >
                            <Icon name="camera" size={ox(32)} color="#8B5CF6" />
                            <Text style={styles.mediaButtonText}>Camera</Text>
                        </TouchableOpacity>
                    </View>
                )}

                {/* Media Preview */}
                {selectedMedia && (
                    <Pressable style={styles.mediaPreview} onPress={dismissPlaceSuggestions}>
                        {isCarousel ? (
                            <View style={styles.carouselBadge}>
                                <Icon name="images" size={ox(12)} color="#FBCFE8" />
                                <Text style={styles.carouselBadgeText}>
                                    {carouselItems.length} slides · swipe in feed
                                </Text>
                            </View>
                        ) : null}
                        {hasAppliedFilter && !isCarousel ? (
                            <View style={styles.filterBadge}>
                                <Icon name="color-filter" size={ox(12)} color="#FBCFE8" />
                                <Text style={styles.filterBadgeText}>{activeFilterName}</Text>
                            </View>
                        ) : null}
                        {hasAppliedFilter && isCarousel ? (
                            <View style={styles.filterBadge}>
                                <Icon name="color-filter" size={ox(12)} color="#FBCFE8" />
                                <Text style={styles.filterBadgeText}>Filter on cover photo</Text>
                            </View>
                        ) : null}
                        {isCarousel ? (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                removeClippedSubviews={false}
                                style={styles.carouselRail}
                                contentContainerStyle={styles.carouselRailContent}
                            >
                                {carouselItems.map((item, index) => {
                                    const isActive = index === carouselActiveIndex;
                                    return (
                                        <TouchableOpacity
                                            key={`${item.uri}-${index}`}
                                            activeOpacity={0.85}
                                            onPress={() => setCarouselActiveIndex(index)}
                                            style={[
                                                styles.carouselThumbWrap,
                                                isActive && styles.carouselThumbWrapActive,
                                            ]}
                                        >
                                            {item.type === 'video' ? (
                                                <>
                                                    <CarouselSlideThumb
                                                        size={ox(72)}
                                                        uri={item.uri}
                                                        type="video"
                                                        allowPausedVideo
                                                    />
                                                    <View style={styles.carouselVidBadge}>
                                                        <Text style={styles.carouselVidBadgeText}>MP4</Text>
                                                    </View>
                                                </>
                                            ) : (
                                                <CarouselSlideThumb size={ox(72)} uri={item.uri} type="image" />
                                            )}
                                            {isActive && item.type === 'video' ? (
                                                <View style={styles.carouselCoverBadge}>
                                                    <Text style={styles.carouselCoverBadgeText}>Cover</Text>
                                                </View>
                                            ) : null}
                                            <TouchableOpacity
                                                style={styles.carouselThumbRemove}
                                                onPress={() => removeCarouselItem(index)}
                                                hitSlop={8}
                                            >
                                                <Icon name="close" size={ox(14)} color="#FFFFFF" />
                                            </TouchableOpacity>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        ) : null}
                        <View style={styles.videoPreviewWrap} onLayout={handlePreviewLayout}>
                            <View ref={previewCaptureRef} style={styles.previewCaptureFrame} collapsable={false}>
                                {previewType === 'video' && previewUri ? (
                                    <Video
                                        key={isCarousel ? `carousel-${carouselActiveIndex}-${previewUri}` : previewUri}
                                        ref={videoRef}
                                        source={{ uri: previewUri }}
                                        style={styles.previewImage}
                                        resizeMode="contain"
                                        paused={isVideoPaused}
                                        repeat
                                        controls
                                        muted
                                        onLoad={(event) => {
                                            const duration = Number(event?.duration || 0);
                                            if (!Number.isFinite(duration) || duration <= 0) return;
                                            updatePreviewVideoDuration(duration);
                                        }}
                                    />
                                ) : previewUri ? (
                                    <Image
                                        source={{ uri: previewUri }}
                                        style={styles.previewImage}
                                        resizeMode="contain"
                                    />
                                ) : null}
                                {filterOverlayStyle ? (
                                    <View pointerEvents="none" style={[styles.filterOverlay, filterOverlayStyle]} />
                                ) : null}
                            </View>
                            <Pressable
                                style={styles.stickerDeselectLayer}
                                onPress={() => setSelectedStickerOverlay(null)}
                            />
                            {previewSize.width > 0 &&
                                stickers.map((overlay) => (
                                    <StickerOverlayNative
                                        key={overlay.id}
                                        overlay={overlay}
                                        onUpdate={(updated) => handleUpdateSticker(overlay.id, updated)}
                                        onRemove={() => handleRemoveSticker(overlay.id)}
                                        isSelected={selectedStickerOverlay === overlay.id}
                                        onSelect={() => setSelectedStickerOverlay(overlay.id)}
                                        containerWidth={previewSize.width}
                                        containerHeight={previewSize.height}
                                    />
                                ))}
                            {previewType === 'video' ? (
                                <TouchableOpacity
                                    style={styles.videoPauseBtn}
                                    onPress={() => setIsVideoPaused((v) => !v)}
                                >
                                    <Icon name={isVideoPaused ? 'play' : 'pause'} size={ox(18)} color="#FFFFFF" />
                                </TouchableOpacity>
                            ) : null}
                        </View>
                        <TouchableOpacity
                            onPress={() => {
                                setSelectedMedia(null);
                                setMediaType(null);
                                setStickers([]);
                                setSelectedStickerOverlay(null);
                                setImageFilterName('None');
                            }}
                            style={styles.removeMediaButton}
                        >
                            <Icon name="close-circle" size={ox(32)} color="#EF4444" />
                        </TouchableOpacity>
                    </Pressable>
                )}
                {selectedMedia && (
                    <View style={styles.composerTools}>
                        {previewType === 'video' && !isCarousel ? (
                            <TouchableOpacity style={styles.composerToolBtnCompact} onPress={openFilters}>
                                <Icon name="color-filter" size={ox(16)} color="#FBCFE8" />
                                <Text style={styles.composerToolTextCompact}>Filters</Text>
                            </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity style={styles.composerToolBtnCompact} onPress={openStickerPicker}>
                            <Icon name="happy" size={ox(16)} color="#FBCFE8" />
                            <Text style={styles.composerToolTextCompact} numberOfLines={1}>
                                Stickers{stickers.length > 0 ? ` (${stickers.length})` : ''}
                            </Text>
                        </TouchableOpacity>
                        {!isStory24Flow ? (
                            <TouchableOpacity
                                style={[
                                    styles.composerToolBtnCompact,
                                    attachedLinkUrl ? styles.composerToolBtnLinked : null,
                                ]}
                                onPress={() => {
                                    setLinkDraft(attachedLinkUrl || '');
                                    setLinkDraftError(null);
                                    setShowLinkSheet(true);
                                }}
                                accessibilityLabel={attachedLinkUrl ? 'Edit Learn more link' : 'Add Learn more link'}
                            >
                                <Icon
                                    name={attachedLinkUrl ? 'link' : 'link-outline'}
                                    size={ox(16)}
                                    color={attachedLinkUrl ? '#FDE68A' : '#FBCFE8'}
                                />
                                <Text
                                    style={[
                                        styles.composerToolTextCompact,
                                        attachedLinkUrl ? styles.composerToolTextLinked : null,
                                    ]}
                                    numberOfLines={1}
                                >
                                    Link
                                </Text>
                            </TouchableOpacity>
                        ) : null}
                        {selectedStickerOverlay ? (
                            <TouchableOpacity
                                style={styles.composerToolBtnCompact}
                                onPress={() => setSelectedStickerOverlay(null)}
                            >
                                <Icon name="checkmark-circle-outline" size={ox(16)} color="#FBCFE8" />
                                <Text style={styles.composerToolTextCompact}>Done</Text>
                            </TouchableOpacity>
                        ) : null}
                    </View>
                )}
                {selectedMedia && attachedLinkUrl && !isStory24Flow ? (
                    <View style={styles.learnMorePreviewRow}>
                        <FeedLearnMoreSticker
                            align="start"
                            size="compact"
                            onPress={() => {
                                setLinkDraft(attachedLinkUrl);
                                setLinkDraftError(null);
                                setShowLinkSheet(true);
                            }}
                        />
                    </View>
                ) : null}
                {selectedMedia && previewType === 'image' && !isCarousel && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.imageFilterRow}
                    >
                        {INSTANT_FILTER_NAMES.map((name) => {
                            const active = imageFilterName === name;
                            return (
                                <TouchableOpacity
                                    key={name}
                                    onPress={() => setImageFilterName(name)}
                                    style={[styles.imageFilterChip, active && styles.imageFilterChipActive]}
                                >
                                    <Text style={[styles.imageFilterChipText, active && styles.imageFilterChipTextActive]}>
                                        {name}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                )}
                {previewType === 'video' ? (
                    <View style={styles.videoCoverWrap}>
                        {isCarousel ? (
                            <Text style={styles.carouselCoverHint}>
                                Slide {carouselActiveIndex + 1} cover — tap another video to change
                            </Text>
                        ) : null}
                        <VideoCoverControls
                            durationSec={previewDurationSec}
                            coverTime={previewCoverTime}
                            onCoverTimeChange={setPreviewCoverTime}
                            onScrubPreview={(timeSec) => {
                                videoRef.current?.seek(Math.max(0, timeSec));
                                setIsVideoPaused(true);
                            }}
                        />
                    </View>
                ) : null}

                {/* Text Input */}
                <View style={styles.inputContainer}>
                    <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.fieldRing}>
                        <TextInput
                            value={text}
                            onChangeText={setText}
                            placeholder="Write a caption..."
                            placeholderTextColor="#6B7280"
                            style={[
                                styles.textInput,
                                styles.fieldRingInner,
                                isStory24Flow && { backgroundColor: activeStoryPreset.bg },
                            ]}
                            multiline
                            numberOfLines={6}
                            maxLength={TEXT_POST_BODY_MAX_LENGTH}
                        />
                    </LinearGradient>
                    <ComposerLinkPreview text={text} />
                    <View style={styles.captionCounterRow}>
                        <Text
                            style={[
                                styles.captionCounterText,
                                text.length > TEXT_POST_BODY_MAX_LENGTH - 50
                                    ? (text.length >= TEXT_POST_BODY_MAX_LENGTH ? styles.captionCounterDanger : styles.captionCounterWarn)
                                    : null,
                            ]}
                        >
                            {text.length}/{TEXT_POST_BODY_MAX_LENGTH}
                        </Text>
                    </View>
                </View>

                {/* Location Input */}
                <View style={styles.inputContainer}>
                    <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.fieldRing}>
                        <View style={[styles.locationInputContainer, styles.fieldRingInner]}>
                            <PlaceAutocompleteField
                                bare
                                showIcon={false}
                                mode="location"
                                value={location}
                                onChange={setLocation}
                                onSelectSuggestion={(s: LocationSuggestion) => {
                                    warmPlaceGeocode(s);
                                    const fields = composerPlaceFieldsFromSuggestion(s);
                                    setLocation(fields.location);
                                    if (fields.venue) setVenue(fields.venue);
                                    if (fields.landmark) setLandmark(fields.landmark);
                                    setPlaceId(fields.placeId);
                                    setPlaceLatitude(fields.latitude);
                                    setPlaceLongitude(fields.longitude);
                                }}
                                placeholder="Add location"
                                inputStyle={styles.locationInput}
                            />
                        </View>
                    </LinearGradient>
                </View>

                <View style={styles.inputContainer}>
                    <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.fieldRing}>
                        <View style={[styles.locationInputContainer, styles.fieldRingInner]}>
                            <PlaceAutocompleteField
                                bare
                                showIcon={false}
                                mode="venue"
                                value={venue}
                                onChange={setVenue}
                                onSelectSuggestion={(s: LocationSuggestion) => {
                                    warmPlaceGeocode(s);
                                    const fields = composerPlaceFieldsFromSuggestion(s);
                                    if (fields.location) setLocation(fields.location);
                                    setVenue(fields.venue || fields.location);
                                    if (fields.landmark) setLandmark(fields.landmark);
                                    setPlaceId(fields.placeId);
                                    setPlaceLatitude(fields.latitude);
                                    setPlaceLongitude(fields.longitude);
                                }}
                                placeholder="Add venue"
                                inputStyle={styles.locationInput}
                            />
                        </View>
                    </LinearGradient>
                </View>

                <View style={styles.inputContainer}>
                    <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.fieldRing}>
                        <View style={[styles.locationInputContainer, styles.fieldRingInner]}>
                            <PlaceAutocompleteField
                                bare
                                showIcon={false}
                                mode="landmark"
                                value={landmark}
                                onChange={setLandmark}
                                onSelectSuggestion={(s: LocationSuggestion) => {
                                    warmPlaceGeocode(s);
                                    const fields = composerPlaceFieldsFromSuggestion(s);
                                    if (fields.location) setLocation(fields.location);
                                    if (fields.venue) setVenue(fields.venue);
                                    setLandmark(fields.landmark || fields.location);
                                    setPlaceId(fields.placeId);
                                    setPlaceLatitude(fields.latitude);
                                    setPlaceLongitude(fields.longitude);
                                }}
                                placeholder="Add landmark"
                                inputStyle={styles.locationInput}
                            />
                        </View>
                    </LinearGradient>
                </View>
                <View style={styles.inputContainer}>
                    <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.fieldRing}>
                        <View style={[styles.locationInputContainer, styles.fieldRingInner]}>
                            <LinearGradient colors={[...FIELD_RING_COLORS]} style={styles.tagIconRing}>
                                <View style={styles.tagIconInner}>
                                    <Icon name="person-add" size={ox(16)} color="#FFFFFF" />
                                </View>
                            </LinearGradient>
                            <TextInput
                                value={taggedUsersInput}
                                onChangeText={setTaggedUsersInput}
                                placeholder="Tag users (comma separated)"
                                placeholderTextColor="#6B7280"
                                style={styles.locationInput}
                                autoCapitalize="none"
                                autoCorrect={false}
                            />
                        </View>
                    </LinearGradient>
                    {taggedUsers.length > 0 && (
                        <Text style={styles.taggedUsersPreview}>
                            Tagged: {taggedUsers.map((u: string) => `@${u}`).join(', ')}
                        </Text>
                    )}
                </View>
            </ScrollView>

            <StickerPickerNative
                visible={showStickerPicker}
                onClose={() => setShowStickerPicker(false)}
                onSelectSticker={handleSelectSticker}
                onAddText={() => {
                    setShowStickerPicker(false);
                    setShowTextStickerModal(true);
                }}
            />
            <TextStickerModalNative
                visible={showTextStickerModal}
                onClose={() => setShowTextStickerModal(false)}
                onConfirm={handleAddTextSticker}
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
            <GazetteerMenuSheet
                visible={mediaSourceMenu != null}
                title={mediaSourceMenu?.title ?? ''}
                subtitle={mediaSourceMenu?.subtitle}
                options={mediaSourceMenu?.options ?? []}
                onDismiss={() => setMediaSourceMenu(null)}
            />
            <CreateCameraSheet
                visible={cameraCapture != null}
                mode={cameraCapture ?? 'photo'}
                maxVideoSeconds={isStory24Flow ? MAX_STORIES_VIDEO_DURATION_SEC : MAX_FEED_VIDEO_DURATION_SEC}
                countdown={cameraCapture === 'video'}
                onClose={() => setCameraCapture(null)}
                onCapture={(media) => {
                    const isVideo = media.type.startsWith('video');
                    setCameraCapture(null);
                    if (isStory24Flow) {
                        navigation.replace('Story24Composer', {
                            mediaUrl: media.uri,
                            mediaType: isVideo ? 'video' : 'image',
                            videoCoverTime: isVideo ? 0 : undefined,
                            videoDurationSec:
                                isVideo && media.duration && media.duration > 0
                                    ? Math.max(0.1, Math.floor(media.duration * 10) / 10)
                                    : undefined,
                        });
                        return;
                    }
                    navigation.replace('GalleryPreview', {
                        mediaUrl: media.uri,
                        mediaType: isVideo ? 'video' : 'image',
                        videoDuration:
                            isVideo && media.duration && media.duration > 0
                                ? Math.max(0.1, Math.floor(media.duration * 10) / 10)
                                : undefined,
                    });
                }}
            />
            <Modal
                visible={showLinkSheet && !isStory24Flow}
                animationType="slide"
                transparent
                onRequestClose={() => setShowLinkSheet(false)}
            >
                <View style={styles.linkSheetOverlay}>
                    <TouchableOpacity
                        style={styles.linkSheetDismiss}
                        activeOpacity={1}
                        onPress={() => setShowLinkSheet(false)}
                    />
                    <View style={[styles.linkSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <View style={styles.linkSheetHeader}>
                            <Text style={styles.linkSheetTitle}>Add Learn more link</Text>
                            <TouchableOpacity onPress={() => setShowLinkSheet(false)} hitSlop={8}>
                                <Icon name="close" size={ox(22)} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                        <TextInput
                            value={linkDraft}
                            onChangeText={(next) => {
                                setLinkDraft(next);
                                if (linkDraftError) setLinkDraftError(null);
                                const normalized = normalizeHttpUrl(next);
                                if (normalized) {
                                    setAttachedLinkUrl(normalized);
                                } else if (!next.trim()) {
                                    setAttachedLinkUrl(null);
                                }
                            }}
                            onSubmitEditing={() => {
                                const normalized = normalizeHttpUrl(linkDraft);
                                if (!normalized) {
                                    setLinkDraftError('Enter a valid http(s) URL.');
                                    return;
                                }
                                setAttachedLinkUrl(normalized);
                                setLinkDraft(normalized);
                                setLinkDraftError(null);
                                hapticLight();
                            }}
                            placeholder="Paste https://…"
                            placeholderTextColor="#6B7280"
                            style={styles.linkSheetInput}
                            autoCapitalize="none"
                            autoCorrect={false}
                            keyboardType="url"
                            textContentType="URL"
                            autoFocus
                            returnKeyType="done"
                        />
                        {linkDraftError ? <Text style={styles.linkSheetError}>{linkDraftError}</Text> : null}
                        <View style={styles.linkSheetActions}>
                            <TouchableOpacity
                                style={styles.linkSheetSecondaryBtn}
                                onPress={() => {
                                    void (async () => {
                                        try {
                                            const clip = (await Clipboard.getString()).trim();
                                            if (!clip) {
                                                gazetteerAlert('Clipboard empty', 'Copy a link first, then tap Paste.');
                                                return;
                                            }
                                            const normalized = normalizeHttpUrl(clip);
                                            setLinkDraft(normalized || clip);
                                            if (normalized) {
                                                setAttachedLinkUrl(normalized);
                                                setLinkDraftError(null);
                                                hapticLight();
                                            } else {
                                                setLinkDraftError('Enter a valid http(s) URL.');
                                            }
                                        } catch {
                                            gazetteerAlert('Paste failed', 'Could not read your clipboard.');
                                        }
                                    })();
                                }}
                            >
                                <Icon name="clipboard-outline" size={ox(16)} color="#FFFFFF" />
                                <Text style={styles.linkSheetSecondaryText}>Paste</Text>
                            </TouchableOpacity>
                            {attachedLinkUrl ? (
                                <TouchableOpacity
                                    style={styles.linkSheetSecondaryBtn}
                                    onPress={() => {
                                        setAttachedLinkUrl(null);
                                        setLinkDraft('');
                                        setLinkDraftError(null);
                                        setShowLinkSheet(false);
                                        hapticLight();
                                    }}
                                >
                                    <Icon name="trash-outline" size={ox(16)} color="#FCA5A5" />
                                    <Text style={[styles.linkSheetSecondaryText, styles.linkSheetDangerText]}>
                                        Clear
                                    </Text>
                                </TouchableOpacity>
                            ) : null}
                        </View>
                        <TouchableOpacity
                            style={[
                                styles.linkSheetSaveBtn,
                                normalizeHttpUrl(linkDraft) ? styles.linkSheetSaveBtnActive : null,
                            ]}
                            onPress={() => {
                                const normalized = normalizeHttpUrl(linkDraft);
                                if (!normalized) {
                                    setLinkDraftError('Enter a valid http(s) URL.');
                                    return;
                                }
                                setAttachedLinkUrl(normalized);
                                setLinkDraft(normalized);
                                setLinkDraftError(null);
                                setShowLinkSheet(false);
                                hapticLight();
                            }}
                        >
                            <Text
                                style={[
                                    styles.linkSheetSaveText,
                                    normalizeHttpUrl(linkDraft) ? styles.linkSheetSaveTextActive : null,
                                ]}
                            >
                                Save link
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: ox(16),
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.1)',
        backgroundColor: 'rgba(0, 0, 0, 0.35)',
        zIndex: 1,
    },
    headerTitle: {
        fontSize: ox(18),
        fontWeight: 'bold',
        color: '#FFFFFF',
    },
    postButton: {
        paddingHorizontal: ox(16),
        paddingVertical: ox(8),
    },
    scheduleIconButton: {
        width: ox(36),
        height: ox(36),
        alignItems: 'center',
        justifyContent: 'center',
    },
    scheduleTip: {
        position: 'absolute',
        right: 0,
        bottom: '100%',
        marginBottom: 6,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: '#FFFFFF',
        zIndex: 5,
    },
    scheduleTipText: {
        color: '#111111',
        fontSize: ox(13),
        fontWeight: '700',
    },
    scheduleBadge: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginHorizontal: ox(16),
        marginTop: ox(10),
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 18,
        backgroundColor: '#FFFFFF',
    },
    scheduleBadgeText: {
        color: '#111111',
        fontSize: ox(13),
        fontWeight: '700',
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
    },
    draftButton: {
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
    },
    draftButtonText: {
        color: '#9CA3AF',
        fontSize: ox(14),
        fontWeight: '700',
    },
    postButtonText: {
        color: '#3B82F6',
        fontSize: ox(16),
        fontWeight: '600',
    },
    content: {
        flex: 1,
        zIndex: 1,
    },
    contentContainer: {
        paddingBottom: ox(32),
    },
    addYoursBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        alignSelf: 'flex-start',
        borderRadius: ox(999),
        backgroundColor: '#FBBF24',
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        margin: ox(16),
        marginBottom: ox(8),
    },
    addYoursBannerText: {
        color: '#111827',
        fontSize: ox(12),
        fontWeight: '700',
    },
    mediaSelection: {
        padding: ox(16),
        gap: ox(16),
    },
    mediaButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        padding: ox(20),
        borderRadius: ox(14),
        ...glassSurface,
    },
    mediaButtonText: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '500',
    },
    storyControlsCard: {
        marginHorizontal: ox(16),
        marginTop: ox(8),
        marginBottom: ox(4),
        borderRadius: ox(14),
        ...glassPanel,
        padding: ox(12),
        gap: ox(10),
    },
    storyControlsTitle: {
        color: '#E5E7EB',
        fontSize: ox(13),
        fontWeight: '700',
    },
    storyAudienceRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(8),
    },
    storyAudienceChip: {
        borderRadius: ox(999),
        ...glassSurface,
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
    },
    storyAudienceChipActive: {
        borderColor: '#F8D26A',
        backgroundColor: '#3F2B07',
    },
    storyAudienceChipText: {
        color: '#D1D5DB',
        fontSize: ox(12),
        fontWeight: '600',
    },
    storyAudienceChipTextActive: {
        color: '#F8D26A',
    },
    storyStyleChip: {
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: '#4B5563',
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
    },
    storyStyleChipActive: {
        borderColor: '#F8D26A',
    },
    storyStyleChipText: {
        color: '#F9FAFB',
        fontSize: ox(12),
        fontWeight: '600',
    },
    mediaPreview: {
        width: '100%',
        height: 400,
        backgroundColor: '#111827',
        position: 'relative',
    },
    previewImage: {
        width: '100%',
        height: '100%',
    },
    videoPreviewWrap: {
        width: '100%',
        height: '100%',
        backgroundColor: '#000000',
        overflow: 'hidden',
        position: 'relative',
    },
    previewCaptureFrame: {
        width: '100%',
        height: '100%',
        backgroundColor: '#000000',
        overflow: 'hidden',
        position: 'relative',
    },
    stickerDeselectLayer: {
        ...StyleSheet.absoluteFill,
        zIndex: 1,
    },
    filterOverlay: {
        ...StyleSheet.absoluteFill,
    },
    carouselBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        alignSelf: 'flex-start',
        marginBottom: ox(8),
        borderRadius: ox(999),
        paddingHorizontal: ox(10),
        paddingVertical: ox(5),
        backgroundColor: 'rgba(59, 130, 246, 0.25)',
        borderWidth: 1,
        borderColor: 'rgba(147, 197, 253, 0.45)',
    },
    carouselBadgeText: {
        color: '#BFDBFE',
        fontSize: ox(11),
        fontWeight: '700',
    },
    carouselRail: {
        marginBottom: ox(10),
        maxHeight: 88,
    },
    carouselRailContent: {
        gap: ox(8),
        paddingRight: ox(8),
    },
    carouselThumbWrap: {
        width: ox(72),
        height: ox(72),
        borderRadius: ox(10),
        backgroundColor: '#111827',
        borderWidth: 2,
        borderColor: 'transparent',
    },
    carouselThumbWrapActive: {
        borderColor: '#F472B6',
    },
    carouselCoverBadge: {
        position: 'absolute',
        right: 4,
        top: 4,
        backgroundColor: 'rgba(244,114,182,0.9)',
        borderRadius: ox(4),
        paddingHorizontal: ox(4),
        paddingVertical: 1,
    },
    carouselCoverBadgeText: {
        color: '#FFFFFF',
        fontSize: ox(8),
        fontWeight: '700',
    },
    carouselCoverHint: {
        color: '#9CA3AF',
        fontSize: ox(12),
        marginBottom: ox(8),
    },
    carouselThumb: {
        width: '100%',
        height: '100%',
    },
    carouselThumbVideo: {
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1F2937',
    },
    carouselVidBadge: {
        position: 'absolute',
        left: 4,
        bottom: 4,
        backgroundColor: 'rgba(0,0,0,0.7)',
        borderRadius: ox(4),
        paddingHorizontal: ox(4),
        paddingVertical: 1,
    },
    carouselVidBadgeText: {
        color: '#FFFFFF',
        fontSize: ox(9),
        fontWeight: '700',
    },
    carouselThumbRemove: {
        position: 'absolute',
        top: 4,
        right: 4,
        width: ox(22),
        height: ox(22),
        borderRadius: ox(11),
        backgroundColor: 'rgba(0,0,0,0.65)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    filterBadge: {
        position: 'absolute',
        top: 12,
        left: 12,
        zIndex: 2,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        borderRadius: ox(999),
        paddingHorizontal: ox(10),
        paddingVertical: ox(5),
        backgroundColor: 'rgba(217, 27, 92, 0.35)',
        borderWidth: 1,
        borderColor: 'rgba(244, 114, 182, 0.45)',
    },
    filterBadgeText: {
        color: '#FBCFE8',
        fontSize: ox(11),
        fontWeight: '700',
    },
    videoPauseBtn: {
        position: 'absolute',
        right: 14,
        top: 14,
        zIndex: 25,
        width: ox(34),
        height: ox(34),
        borderRadius: ox(17),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    removeMediaButton: {
        position: 'absolute',
        top: 16,
        right: 16,
        zIndex: 30,
    },
    composerTools: {
        flexDirection: 'row',
        gap: ox(8),
        paddingHorizontal: ox(16),
        paddingTop: ox(10),
        paddingBottom: ox(4),
    },
    composerToolBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
        borderRadius: ox(12),
        paddingVertical: ox(10),
        backgroundColor: 'rgba(244, 114, 182, 0.12)',
        borderWidth: 1,
        borderColor: 'rgba(244, 114, 182, 0.28)',
    },
    composerToolBtnCompact: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(5),
        borderRadius: ox(12),
        paddingVertical: ox(9),
        paddingHorizontal: ox(6),
        backgroundColor: 'rgba(244, 114, 182, 0.12)',
        borderWidth: 1,
        borderColor: 'rgba(244, 114, 182, 0.28)',
    },
    composerToolBtnLinked: {
        borderColor: 'rgba(253, 230, 138, 0.55)',
        backgroundColor: 'rgba(253, 230, 138, 0.12)',
    },
    composerToolText: {
        color: '#FBCFE8',
        fontSize: ox(14),
        fontWeight: '700',
    },
    composerToolTextCompact: {
        color: '#FBCFE8',
        fontSize: ox(12),
        fontWeight: '700',
        flexShrink: 1,
    },
    composerToolTextLinked: {
        color: '#FDE68A',
    },
    learnMorePreviewRow: {
        paddingHorizontal: ox(16),
        paddingTop: ox(6),
        paddingBottom: ox(2),
    },
    linkSheetOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(0,0,0,0.6)',
    },
    linkSheetDismiss: {
        flex: 1,
    },
    linkSheet: {
        borderTopLeftRadius: ox(20),
        borderTopRightRadius: ox(20),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: '#0B0718',
        paddingHorizontal: ox(16),
        paddingTop: ox(14),
    },
    linkSheetHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(12),
    },
    linkSheetTitle: {
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '700',
    },
    linkSheetInput: {
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        borderRadius: ox(10),
        paddingHorizontal: ox(12),
        paddingVertical: ox(12),
        color: '#FFFFFF',
        fontSize: ox(15),
        backgroundColor: 'rgba(0,0,0,0.25)',
    },
    linkSheetError: {
        marginTop: ox(6),
        color: '#FCA5A5',
        fontSize: ox(12),
        fontWeight: '600',
    },
    linkSheetActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        marginTop: ox(14),
        flexWrap: 'wrap',
    },
    linkSheetSecondaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        paddingHorizontal: ox(12),
        paddingVertical: ox(9),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.18)',
    },
    linkSheetSecondaryText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '600',
    },
    linkSheetDangerText: {
        color: '#FCA5A5',
    },
    linkSheetSaveBtn: {
        marginTop: ox(16),
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: ox(13),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.28)',
        opacity: 0.55,
    },
    linkSheetSaveBtnActive: {
        opacity: 1,
        backgroundColor: '#FFFFFF',
        borderColor: '#FFFFFF',
    },
    linkSheetSaveText: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '700',
    },
    linkSheetSaveTextActive: {
        color: '#111827',
    },
    imageFilterRow: {
        paddingHorizontal: ox(16),
        paddingBottom: ox(10),
        gap: ox(8),
    },
    imageFilterChip: {
        borderRadius: ox(999),
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    imageFilterChipActive: {
        backgroundColor: 'rgba(244, 114, 182, 0.25)',
        borderColor: 'rgba(244, 114, 182, 0.55)',
    },
    imageFilterChipText: {
        color: '#D1D5DB',
        fontSize: ox(12),
        fontWeight: '600',
    },
    imageFilterChipTextActive: {
        color: '#FBCFE8',
    },
    videoCoverWrap: {
        marginHorizontal: ox(16),
        marginTop: ox(10),
        marginBottom: ox(4),
    },
    inputContainer: {
        padding: ox(16),
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.06)',
    },
    fieldRing: {
        borderRadius: ox(16),
        padding: 1.5,
    },
    fieldRingInner: {
        borderRadius: ox(14.5),
        backgroundColor: '#020617',
        borderWidth: 0,
    },
    textInput: {
        borderRadius: ox(14),
        padding: ox(16),
        color: '#FFFFFF',
        fontSize: ox(16),
        minHeight: ox(120),
        textAlignVertical: 'top',
        backgroundColor: '#020617',
    },
    captionCounterRow: {
        marginTop: ox(8),
        alignItems: 'flex-end',
    },
    captionCounterText: {
        color: '#9CA3AF',
        fontSize: ox(12),
        fontWeight: '600',
    },
    captionCounterWarn: {
        color: '#FBBF24',
    },
    captionCounterDanger: {
        color: '#F87171',
    },
    locationInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        borderRadius: ox(14),
        padding: ox(16),
        backgroundColor: '#020617',
    },
    locationInput: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(16),
    },
    tagIconRing: {
        width: ox(28),
        height: ox(28),
        borderRadius: ox(14),
        padding: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tagIconInner: {
        width: '100%',
        height: '100%',
        borderRadius: ox(13),
        backgroundColor: '#020617',
        alignItems: 'center',
        justifyContent: 'center',
    },
    taggedUsersPreview: {
        marginTop: ox(8),
        color: '#9CA3AF',
        fontSize: ox(12),
        fontWeight: '600',
    },
});












