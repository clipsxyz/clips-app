import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Image,
    PermissionsAndroid,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Icon from 'react-native-vector-icons/Ionicons';
import * as ImagePicker from 'react-native-image-picker';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    Camera,
    useCameraDevice,
    useCameraPermission,
    useMicrophonePermission,
} from 'react-native-vision-camera';
import CreateGroupModal from '../components/CreateGroupModal.native';
import CommunityGroupOnboardingSheet from '../components/CommunityGroupOnboardingSheet.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import GazetteerBottomSheetModal from '../components/GazetteerBottomSheetModal.native';
import CameraShutterButton from '../components/CameraShutterButton.native';
import NewPostRollPicker, {
    type NewPostSelection,
} from '../components/NewPostRollPicker.native';
import {
    MAX_FEED_VIDEO_DURATION_SEC,
    MAX_STORIES_VIDEO_DURATION_SEC,
} from '../utils/autoTrimVideoNative';
import {
    DEFAULT_CREATE_CAMERA_SETTINGS,
    getCreateCameraSettings,
    setCreateCameraSettings,
    type CameraToolsSide,
} from '../utils/createCameraSettingsNative';
import { listDmRecentMedia, type DmRecentFile } from '../utils/dmDeviceFilesNative';
import { hasGalleryMediaPermission } from '../utils/galleryMediaPermissionsNative';
import { pickFromFullGallery } from '../utils/pickDeviceMediaNative';
import { CAROUSEL_MAX_ITEMS as MAX_GALLERY_ITEMS } from '../constants';
import { ox } from '../constants/nativeOpticalScale';
import { UCL_CANVAS_NAVY } from '../theme/gazetteerAmbientNative';

/** Match Edit Profile sheet canvas (UCL navy), not Instagram charcoal. */
const CAMERA_SETTINGS_SNAP = ['78%'] as const;
const CAMERA_SETTINGS_BG = {
    backgroundColor: UCL_CANVAS_NAVY,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
};
const CAMERA_SETTINGS_HANDLE = {
    width: 40,
    backgroundColor: 'rgba(255,255,255,0.28)',
};

type CreateMode = 'photo' | 'video' | 'post' | 'story' | 'text' | 'community';

/** Footer mode tabs — Post is the shutter-side roll fan; tabs are camera modes only. */
const FOOTER_MODES: Array<{ id: CreateMode; label: string }> = [
    { id: 'story', label: 'SHORTS' },
    { id: 'text', label: 'TEXT' },
    { id: 'video', label: '90s VIDEO' },
    { id: 'community', label: 'COMMUNITY' },
];

/** Live record caps. */
const VIDEO_MAX_SEC = MAX_FEED_VIDEO_DURATION_SEC;
const SHORTS_MAX_SEC = MAX_STORIES_VIDEO_DURATION_SEC;

type HubAlertConfig = {
    title: string;
    message?: string;
    icon?: 'success' | 'alert' | 'info';
    showIcon?: boolean;
    confirmButtonText?: string;
    cancelButtonText?: string;
    showCancelButton?: boolean;
    onConfirm?: () => void;
};

function assetIsVideo(asset: { type?: string; uri?: string }) {
    return Boolean(
        asset.type?.startsWith('video') ||
            asset.uri?.toLowerCase().endsWith('.mp4') ||
            asset.uri?.toLowerCase().endsWith('.mov'),
    );
}

function assetIsSupportedGalleryItem(asset: ImagePicker.Asset) {
    if (!asset.uri) return false;
    if (asset.type?.startsWith('image/') || asset.type?.startsWith('video/')) return true;
    if (assetIsVideo(asset)) return true;
    return /\.(jpe?g|png|gif|webp|heic|bmp)$/i.test(asset.uri);
}

function formatTimer(totalSeconds: number) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function GalleryFanButton({
    recent,
    disabled,
    onPress,
    label,
    shape = 'fan',
    accessibilityLabel,
}: {
    recent: DmRecentFile[];
    disabled?: boolean;
    onPress: () => void;
    label?: string;
    /** `fan` = stacked rounded cards (Post); `round` = circular stack (Shorts). */
    shape?: 'fan' | 'round';
    accessibilityLabel?: string;
}) {
    const showFan = recent.length >= 2;
    const front = recent[0];
    const mid = recent[1];
    const back = recent[2];
    const frontUri = front?.thumbUri || (!front?.isVideo ? front?.uri : undefined);
    const round = shape === 'round';

    const thumb = (file: DmRecentFile | undefined, fallbackIcon: string) => {
        if (!file) return null;
        const uri = file.thumbUri || (!file.isVideo ? file.uri : undefined);
        if (uri) {
            return <Image source={{ uri }} style={styles.galleryFanImage} />;
        }
        return (
            <View style={styles.galleryFanFallback}>
                <Icon name={fallbackIcon as 'videocam'} size={ox(12)} color="#FFFFFF" />
            </View>
        );
    };

    return (
        <TouchableOpacity
            style={styles.galleryFanHit}
            onPress={onPress}
            accessibilityLabel={accessibilityLabel || label || 'Open gallery'}
            disabled={disabled}
            activeOpacity={0.88}
        >
            {showFan ? (
                <View style={styles.galleryFanStack}>
                    {back ? (
                        <View
                            style={[
                                styles.galleryFanCard,
                                round ? styles.galleryFanCardRound : null,
                                round ? styles.galleryFanBackRound : styles.galleryFanBack,
                            ]}
                        >
                            {thumb(back, 'videocam')}
                        </View>
                    ) : null}
                    {mid ? (
                        <View
                            style={[
                                styles.galleryFanCard,
                                round ? styles.galleryFanCardRound : null,
                                round ? styles.galleryFanMidRound : styles.galleryFanMid,
                            ]}
                        >
                            {thumb(mid, 'videocam')}
                        </View>
                    ) : null}
                    <View
                        style={[
                            styles.galleryFanCard,
                            round ? styles.galleryFanCardRound : null,
                            styles.galleryFanFront,
                        ]}
                    >
                        {frontUri ? (
                            <Image source={{ uri: frontUri }} style={styles.galleryFanImage} />
                        ) : (
                            <View style={styles.galleryFanFallback}>
                                <Icon name="images-outline" size={ox(18)} color="#FFFFFF" />
                            </View>
                        )}
                        {front?.isVideo ? (
                            <View style={styles.galleryFanPlay} pointerEvents="none">
                                <Icon name="play" size={ox(11)} color="#FFFFFF" />
                            </View>
                        ) : null}
                    </View>
                </View>
            ) : (
                <View style={[styles.galleryBtn, round ? styles.galleryBtnRound : null]}>
                    {frontUri ? (
                        <>
                            <Image source={{ uri: frontUri }} style={styles.gallerySingleImage} />
                            {front?.isVideo ? (
                                <View style={styles.galleryFanPlay} pointerEvents="none">
                                    <Icon name="play" size={ox(11)} color="#FFFFFF" />
                                </View>
                            ) : null}
                        </>
                    ) : (
                        <Icon name="images-outline" size={ox(22)} color="#FFFFFF" />
                    )}
                </View>
            )}
            {label ? (
                <View style={styles.galleryFanLabelRow}>
                    <Text style={styles.galleryFanLabel}>{label}</Text>
                    <Icon
                        name="location-outline"
                        size={ox(11)}
                        color="#FFFFFF"
                        style={styles.galleryFanLabelIcon}
                    />
                </View>
            ) : null}
        </TouchableOpacity>
    );
}

export default function InstantCreateScreen({ navigation, route }: any) {
    const insets = useSafeAreaInsets();
    const { hasPermission, requestPermission } = useCameraPermission();
    const { hasPermission: hasMicPermission, requestPermission: requestMicPermission } =
        useMicrophonePermission();

    const [mode, setMode] = useState<CreateMode>(
        route?.name === 'CreatePost' ? 'post' : 'photo',
    );
    const [position, setPosition] = useState<'back' | 'front'>('back');
    const [flashOn, setFlashOn] = useState(false);
    const [startOnFront, setStartOnFront] = useState(
        DEFAULT_CREATE_CAMERA_SETTINGS.startOnFront,
    );
    const [toolsSide, setToolsSide] = useState<CameraToolsSide>(
        DEFAULT_CREATE_CAMERA_SETTINGS.toolsSide,
    );
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [cameraAllowed, setCameraAllowed] = useState(false);
    const [micAllowed, setMicAllowed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [recording, setRecording] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [hubAlert, setHubAlert] = useState<HubAlertConfig | null>(null);
    const [communityOnboardingOpen, setCommunityOnboardingOpen] = useState(false);
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [recentGallery, setRecentGallery] = useState<DmRecentFile[]>([]);

    const device = useCameraDevice(position);
    const cameraRef = useRef<Camera>(null);
    const recordingStartedAt = useRef<number | null>(null);
    const recordingRef = useRef(false);
    const discardRecordingRef = useRef(false);
    const appliedInitialFacingRef = useRef(false);
    const modeRef = useRef(mode);
    modeRef.current = mode;
    recordingRef.current = recording;

    const isShorts = mode === 'story';
    const isRecordMode = mode === 'video' || isShorts;
    const recordMaxSec = isShorts ? SHORTS_MAX_SEC : VIDEO_MAX_SEC;
    const shutterMode: 'photo' | 'video' = isRecordMode ? 'video' : 'photo';
    const showLiveCamera = mode === 'photo' || mode === 'video' || isShorts;
    const showNewPost = mode === 'post';

    // Silent recent-roll preview — never prompts; camera startup stays unblocked.
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const allowed = await hasGalleryMediaPermission();
                if (!allowed || cancelled) return;
                const rows = await listDmRecentMedia(3);
                if (!cancelled) setRecentGallery(rows.slice(0, 3));
            } catch {
                if (!cancelled) setRecentGallery([]);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    // Hydrate Create camera prefs once; apply front-lens default on first mount only.
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const saved = await getCreateCameraSettings();
            if (cancelled) return;
            setStartOnFront(saved.startOnFront);
            setToolsSide(saved.toolsSide);
            if (!appliedInitialFacingRef.current) {
                appliedInitialFacingRef.current = true;
                if (saved.startOnFront) {
                    setPosition('front');
                    setFlashOn(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const openCameraSettings = useCallback(() => {
        if (recording) return;
        setSettingsOpen(true);
    }, [recording]);

    const dismissCameraSettings = useCallback(() => {
        setSettingsOpen(false);
    }, []);

    const persistCameraSettings = useCallback(
        (next: { startOnFront: boolean; toolsSide: CameraToolsSide }) => {
            setStartOnFront(next.startOnFront);
            setToolsSide(next.toolsSide);
            void setCreateCameraSettings(next);
        },
        [],
    );

    /** Apply front/back immediately so the live preview matches the toggle. */
    const applyStartOnFront = useCallback(
        (value: boolean) => {
            persistCameraSettings({ startOnFront: value, toolsSide });
            if (recording) return;
            setPosition(value ? 'front' : 'back');
            setFlashOn(false);
        },
        [persistCameraSettings, recording, toolsSide],
    );

    const applyToolsSide = useCallback(
        (side: CameraToolsSide) => {
            persistCameraSettings({ startOnFront, toolsSide: side });
        },
        [persistCameraSettings, startOnFront],
    );

    const openSettingsMode = useCallback(
        (next: 'story' | 'post' | 'video') => {
            setSettingsOpen(false);
            setMode(next);
            setError(null);
        },
        [],
    );

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            if (Platform.OS === 'android') {
                const cameraOk = await PermissionsAndroid.check(
                    PermissionsAndroid.PERMISSIONS.CAMERA,
                );
                const micOk = await PermissionsAndroid.check(
                    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
                );
                if (cancelled) return;
                if (!cameraOk) {
                    const granted = await PermissionsAndroid.request(
                        PermissionsAndroid.PERMISSIONS.CAMERA,
                    );
                    if (cancelled) return;
                    setCameraAllowed(granted === PermissionsAndroid.RESULTS.GRANTED);
                } else {
                    setCameraAllowed(true);
                }
                if (!micOk) {
                    const micGranted = await PermissionsAndroid.request(
                        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
                    );
                    if (!cancelled) {
                        setMicAllowed(micGranted === PermissionsAndroid.RESULTS.GRANTED);
                    }
                } else {
                    setMicAllowed(true);
                }
                return;
            }
            const cameraOk = hasPermission || (await requestPermission());
            if (cancelled) return;
            setCameraAllowed(cameraOk);
            const micOk = hasMicPermission || (await requestMicPermission());
            if (!cancelled) setMicAllowed(micOk);
        })();
        return () => {
            cancelled = true;
        };
    }, [hasPermission, hasMicPermission, requestPermission, requestMicPermission]);

    useEffect(() => {
        if (!recording) return;
        const maxSec = modeRef.current === 'story' ? SHORTS_MAX_SEC : VIDEO_MAX_SEC;
        const timer = setInterval(() => {
            const started = recordingStartedAt.current ?? Date.now();
            const seconds = Math.min(maxSec, Math.floor((Date.now() - started) / 1000));
            setElapsed(seconds);
            if (seconds >= maxSec) {
                void cameraRef.current?.stopRecording();
            }
        }, 250);
        return () => clearInterval(timer);
    }, [recording]);

    const handleBack = useCallback(() => {
        if (recordingRef.current) {
            discardRecordingRef.current = true;
            void cameraRef.current?.stopRecording();
        }
        if (navigation.canGoBack()) {
            navigation.goBack();
            return;
        }
        navigation.navigate('MainTabs', { screen: 'Home' });
    }, [navigation]);

    const routeCapturedMedia = useCallback(
        (
            media: { uri: string; type: string; fileName?: string; duration?: number },
            asStory: boolean,
        ) => {
            const isVideo = media.type.startsWith('video') || assetIsVideo(media);
            const duration = Number(media.duration || 0);
            if (asStory) {
                navigation.navigate('Story24Composer', {
                    mediaUrl: media.uri,
                    mediaType: isVideo ? 'video' : 'image',
                    videoCoverTime: isVideo ? 0 : undefined,
                    videoDurationSec:
                        isVideo && Number.isFinite(duration) && duration > 0
                            ? Math.max(0.1, Math.floor(duration * 10) / 10)
                            : undefined,
                });
                return;
            }
            navigation.navigate('GalleryPreview', {
                mediaUrl: media.uri,
                mediaType: isVideo ? 'video' : 'image',
                videoDuration:
                    isVideo && Number.isFinite(duration) && duration > 0
                        ? Math.max(0.1, Math.floor(duration * 10) / 10)
                        : undefined,
            });
        },
        [navigation],
    );

    const navigateFromAssets = useCallback(
        async (assets: ImagePicker.Asset[], asStory: boolean, carousel: boolean) => {
            const accepted = assets.filter((asset) => !!asset.uri);
            if (!accepted.length) return;

            if (asStory) {
                const asset = accepted[0];
                if (!asset?.uri) return;
                const isVideo = assetIsVideo(asset);
                const duration = Number(asset.duration || 0);
                navigation.navigate('Story24Composer', {
                    mediaUrl: asset.uri,
                    mediaType: isVideo ? 'video' : 'image',
                    videoCoverTime: isVideo ? 0 : undefined,
                    videoDurationSec:
                        isVideo && Number.isFinite(duration) && duration > 0
                            ? Math.max(0.1, Math.floor(duration * 10) / 10)
                            : undefined,
                });
                return;
            }

            if (carousel && accepted.length >= 2) {
                const items = accepted
                    .filter((a) => a.uri)
                    .slice(0, MAX_GALLERY_ITEMS)
                    .map((a) => {
                        const isVideo = assetIsVideo(a);
                        const slide: {
                            uri: string;
                            type: 'image' | 'video';
                            videoCoverTime?: number;
                            durationSec?: number;
                        } = {
                            uri: a.uri!,
                            type: isVideo ? 'video' : 'image',
                        };
                        if (isVideo) {
                            slide.videoCoverTime = 0;
                            const d = Number(a.duration || 0);
                            if (Number.isFinite(d) && d > 0) {
                                slide.durationSec = Math.max(0.1, Math.floor(d * 10) / 10);
                            }
                        }
                        return slide;
                    });
                navigation.navigate('GalleryPreview', { carouselItems: items });
                return;
            }

            const asset = accepted[0];
            if (!asset?.uri) return;
            const isVideo = assetIsVideo(asset);
            const duration = Number(asset.duration || 0);
            navigation.navigate('GalleryPreview', {
                mediaUrl: asset.uri,
                mediaType: isVideo ? 'video' : 'image',
                videoDuration:
                    isVideo && Number.isFinite(duration) && duration > 0
                        ? Math.max(0.1, Math.floor(duration * 10) / 10)
                        : undefined,
            });
        },
        [navigation],
    );

    const pickGalleryMedia = useCallback(
        async (opts?: { asStory?: boolean }) => {
            const asStory = opts?.asStory ?? modeRef.current === 'story';
            try {
                const maxItems = asStory ? 1 : MAX_GALLERY_ITEMS;
                const picked = await pickFromFullGallery(maxItems);
                if (picked === 'denied') {
                    setHubAlert({
                        title: 'Gallery access needed',
                        message:
                            'Allow access to all photos and videos in Settings so you can see your full camera roll.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                    return;
                }
                if (picked === 'cancel') return;
                const supported = picked.filter(assetIsSupportedGalleryItem);
                if (supported.length === 0) {
                    setHubAlert({
                        title: 'No Supported Files',
                        message: 'Please select images or videos from your gallery.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                    return;
                }
                const items = supported.slice(0, maxItems);
                void navigateFromAssets(items, asStory, !asStory && items.length >= 2);
            } catch (err: any) {
                setHubAlert({
                    title: 'Media error',
                    message: err?.message || 'Could not open your gallery.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
            }
        },
        [navigateFromAssets],
    );

    const openPostFromRoll = useCallback(() => {
        if (recording) return;
        setError(null);
        setMode('post');
    }, [recording]);

    const openShortsFromRoll = useCallback(() => {
        if (recording) return;
        setError(null);
        setMode('story');
        void pickGalleryMedia({ asStory: true });
    }, [pickGalleryMedia, recording]);

    const openStoryLinkCreate = useCallback(() => {
        if (recording) return;
        setError(null);
        navigation.navigate('StoryLinkCreate');
    }, [navigation, recording]);

    const takePhoto = async () => {
        if (busy || recording || !cameraAllowed || !cameraRef.current) return;
        setBusy(true);
        setError(null);
        try {
            const file = await cameraRef.current.takePhoto({
                flash: flashOn ? 'on' : 'off',
            });
            const path = file.path.startsWith('file://') ? file.path : `file://${file.path}`;
            routeCapturedMedia(
                {
                    uri: path,
                    type: 'image/jpeg',
                    fileName: `photo-${Date.now()}.jpg`,
                },
                modeRef.current === 'story',
            );
        } catch {
            setError('Could not take the photo. Try again.');
        } finally {
            setBusy(false);
        }
    };

    const toggleRecording = () => {
        if (!cameraAllowed || !cameraRef.current || busy) return;
        if (recording) {
            void cameraRef.current.stopRecording();
            return;
        }
        if (!micAllowed) {
            setHubAlert({
                title: 'Microphone access needed',
                message: 'Allow the microphone so you can record video with sound.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        setError(null);
        discardRecordingRef.current = false;
        recordingStartedAt.current = Date.now();
        setElapsed(0);
        setRecording(true);
        cameraRef.current.startRecording({
            flash: flashOn ? 'on' : 'off',
            fileType: 'mp4',
            onRecordingFinished: (video) => {
                setRecording(false);
                recordingStartedAt.current = null;
                if (discardRecordingRef.current) {
                    discardRecordingRef.current = false;
                    return;
                }
                const path = video.path.startsWith('file://') ? video.path : `file://${video.path}`;
                routeCapturedMedia(
                    {
                        uri: path,
                        type: 'video/mp4',
                        fileName: `video-${Date.now()}.mp4`,
                        duration: video.duration,
                    },
                    modeRef.current === 'story',
                );
            },
            onRecordingError: () => {
                setRecording(false);
                recordingStartedAt.current = null;
                if (!discardRecordingRef.current) {
                    setError('Could not record the video. Try again.');
                }
                discardRecordingRef.current = false;
            },
        });
    };

    const selectMode = (next: CreateMode) => {
        if (recording) return;
        if (next === 'text') {
            navigation.navigate('TextOnlyCreate');
            return;
        }
        if (next === 'community') {
            setCommunityOnboardingOpen(true);
            return;
        }
        setMode(next);
        setError(null);
    };

    const exitNewPostToCamera = useCallback(() => {
        setMode('photo');
        setError(null);
    }, []);

    const handleNewPostNext = useCallback(
        (items: NewPostSelection[]) => {
            if (!items.length) return;
            const assets: ImagePicker.Asset[] = items.map((item) => ({
                uri: item.uri,
                type: item.type,
                fileName: item.fileName,
                duration: item.duration,
            }));
            void navigateFromAssets(assets, false, items.length >= 2);
        },
        [navigateFromAssets],
    );

    // Deep-link from Profile “Upload to Shorts” opens story gallery once.
    useEffect(() => {
        if (!route?.params?.openStoryPicker) return;
        setMode('story');
        navigation.setParams?.({ openStoryPicker: undefined });
        const t = setTimeout(() => void pickGalleryMedia(), 120);
        return () => clearTimeout(t);
    }, [navigation, pickGalleryMedia, route?.params?.openStoryPicker]);

    const cameraActive = showLiveCamera && cameraAllowed && device != null;
    const footerPad = Math.max(insets.bottom, 12);

    return (
        <View style={styles.root}>
            {showNewPost ? (
                <View style={styles.root}>
                    <View style={styles.cameraStage} pointerEvents="none">
                        <View style={styles.cameraFallback} />
                    </View>
                    <View style={StyleSheet.absoluteFill}>
                        <NewPostRollPicker
                            visible
                            onClose={exitNewPostToCamera}
                            onOpenCamera={exitNewPostToCamera}
                            onNext={handleNewPostNext}
                            onPermissionDenied={() =>
                                setHubAlert({
                                    title: 'Gallery access needed',
                                    message:
                                        'Allow access to all photos and videos in Settings so you can see your full camera roll.',
                                    icon: 'alert',
                                    confirmButtonText: 'OK',
                                })
                            }
                        />
                    </View>
                </View>
            ) : (
                <View style={styles.cameraStage}>
                    {cameraActive ? (
                        <Camera
                            ref={cameraRef}
                            style={StyleSheet.absoluteFill}
                            device={device}
                            isActive={showLiveCamera}
                            photo={mode === 'photo'}
                            video={isRecordMode}
                            audio={isRecordMode && micAllowed}
                            torch={flashOn && position === 'back' ? 'on' : 'off'}
                            outputOrientation="preview"
                            androidPreviewViewType="texture-view"
                            resizeMode="cover"
                            onError={(cameraError) => setError(cameraError.message)}
                        />
                    ) : (
                        <View style={styles.cameraFallback}>
                            {showLiveCamera && !cameraAllowed ? (
                                <Text style={styles.fallbackText}>Camera access needed</Text>
                            ) : null}
                        </View>
                    )}

                    {/* Soft seamless fade into the black footer — no hard mid-band seam. */}
                    <LinearGradient
                        pointerEvents="none"
                        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.22)', 'rgba(0,0,0,0.55)']}
                        locations={[0, 0.55, 1]}
                        style={styles.cameraBottomFade}
                    />

                    <View
                        style={[styles.topBar, { paddingTop: Math.max(insets.top, 10) }]}
                        pointerEvents="box-none"
                    >
                        <TouchableOpacity
                            style={styles.topBtn}
                            onPress={handleBack}
                            accessibilityLabel="Close"
                            disabled={recording}
                        >
                            <Icon name="close" size={ox(28)} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.topBtn}
                            onPress={openCameraSettings}
                            accessibilityLabel="Camera settings"
                            disabled={recording}
                        >
                            <Icon name="settings-outline" size={ox(24)} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>

                    <View
                        style={[
                            styles.sideTools,
                            toolsSide === 'left' ? styles.sideToolsLeft : styles.sideToolsRight,
                            { top: Math.max(insets.top, 10) + ox(64) },
                        ]}
                        pointerEvents="box-none"
                    >
                        <TouchableOpacity
                            style={styles.sideToolBtn}
                            onPress={() => setFlashOn((v) => !v)}
                            accessibilityLabel={flashOn ? 'Flash on' : 'Flash off'}
                            disabled={recording || position === 'front'}
                        >
                            <Icon
                                name={flashOn ? 'flash' : 'flash-off'}
                                size={ox(24)}
                                color={position === 'front' ? 'rgba(255,255,255,0.35)' : '#FFFFFF'}
                            />
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.sideToolBtn}
                            onPress={() => {
                                if (recording) return;
                                setPosition((current) => {
                                    const next = current === 'back' ? 'front' : 'back';
                                    // Match Instagram: flipping to rear clears "always front".
                                    if (next === 'back' && startOnFront) {
                                        persistCameraSettings({
                                            startOnFront: false,
                                            toolsSide,
                                        });
                                    }
                                    return next;
                                });
                                setFlashOn(false);
                            }}
                            accessibilityLabel="Flip camera"
                            disabled={recording}
                        >
                            <Icon name="camera-reverse-outline" size={ox(26)} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>

                    {isRecordMode ? (
                        <View
                            style={[styles.timerWrap, { top: Math.max(insets.top, 10) + ox(52) }]}
                            pointerEvents="none"
                        >
                            <View style={[styles.timerPill, recording && styles.timerPillLive]}>
                                {recording ? <View style={styles.timerDot} /> : null}
                                <Text style={styles.timerText}>
                                    {recording
                                        ? formatTimer(elapsed)
                                        : `0:00 / ${recordMaxSec}s`}
                                </Text>
                            </View>
                        </View>
                    ) : null}

                    {error ? (
                        <View style={styles.errorWrap} pointerEvents="none">
                            <Text style={styles.errorText}>{error}</Text>
                        </View>
                    ) : null}

                    <View style={styles.cameraControls} pointerEvents="box-none">
                        {!recording ? (
                            <View style={styles.linkPillRow}>
                                <TouchableOpacity
                                    style={styles.linkPill}
                                    onPress={openStoryLinkCreate}
                                    activeOpacity={0.85}
                                    accessibilityRole="button"
                                    accessibilityLabel="Shorts link"
                                >
                                    <Icon name="link-outline" size={ox(16)} color="#FFFFFF" />
                                    <Text style={styles.linkPillText}>Shorts</Text>
                                </TouchableOpacity>
                            </View>
                        ) : null}
                        <View style={styles.shutterRow}>
                            <GalleryFanButton
                                recent={recentGallery}
                                shape="fan"
                                label="Post"
                                disabled={recording}
                                onPress={openPostFromRoll}
                                accessibilityLabel="Post from camera roll"
                            />
                            <CameraShutterButton
                                mode={shutterMode}
                                busy={busy}
                                recording={recording}
                                maxVideoSeconds={recordMaxSec}
                                disabled={!cameraAllowed || !showLiveCamera}
                                onTakePhoto={() => void takePhoto()}
                                onToggleRecording={toggleRecording}
                            />
                            <GalleryFanButton
                                recent={recentGallery}
                                shape="round"
                                label="Shorts"
                                disabled={recording}
                                onPress={openShortsFromRoll}
                                accessibilityLabel="Shorts from camera roll"
                            />
                        </View>
                    </View>
                </View>
            )}

            {/* Black footer: mode tabs only (roll fans sit beside the shutter). */}
            <View style={[styles.blackFooter, { paddingBottom: footerPad }]}>
                <View style={[styles.footerRow, recording ? styles.modeRowDim : null]}>
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        bounces
                        decelerationRate="fast"
                        contentContainerStyle={styles.footerTabsContent}
                        style={styles.footerTabsScroll}
                        pointerEvents={recording ? 'none' : 'auto'}
                    >
                        {FOOTER_MODES.map((tab) => {
                            const active = mode === tab.id;
                            return (
                                <Pressable
                                    key={tab.id}
                                    onPress={() => selectMode(tab.id)}
                                    style={styles.footerTabHit}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: active }}
                                    accessibilityLabel={tab.label}
                                >
                                    <Text style={[styles.footerTabText, active && styles.footerTabTextOn]}>
                                        {tab.label}
                                    </Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                </View>
            </View>

            <CommunityGroupOnboardingSheet
                visible={communityOnboardingOpen}
                onDismiss={() => setCommunityOnboardingOpen(false)}
                onCreateGroup={() => {
                    setCommunityOnboardingOpen(false);
                    setTimeout(() => setCreateGroupOpen(true), 100);
                }}
            />
            <CreateGroupModal
                visible={createGroupOpen}
                onClose={() => setCreateGroupOpen(false)}
                onCreated={(group) => {
                    setCreateGroupOpen(false);
                    navigation.replace('Messages', {
                        chatGroupId: group.id,
                        kind: 'group',
                        groupName: group.name,
                        communityCreated: true,
                        communityCreatedName: group.name,
                    });
                }}
            />
            <GazetteerBottomSheetModal
                visible={settingsOpen}
                onDismiss={dismissCameraSettings}
                snapPoints={[...CAMERA_SETTINGS_SNAP]}
                horizontalInset={0}
                bottomInset={0}
                enablePanDownToClose
                backgroundStyle={CAMERA_SETTINGS_BG}
                handleIndicatorStyle={CAMERA_SETTINGS_HANDLE}
            >
                <BottomSheetScrollView
                    contentContainerStyle={[
                        styles.settingsSheetContent,
                        { paddingBottom: Math.max(insets.bottom, ox(28)) },
                    ]}
                    bounces={false}
                >
                    <View style={styles.settingsHeader}>
                        <Text style={styles.settingsTitle}>Camera settings</Text>
                        <TouchableOpacity
                            style={styles.settingsConfirm}
                            onPress={dismissCameraSettings}
                            accessibilityLabel="Close camera settings"
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                            <Icon name="checkmark" size={ox(20)} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>

                    {/* Gazetteer: Story→SHORTS, plus POST and 90s VIDEO (no Reels / Live). */}
                    <TouchableOpacity
                        style={styles.settingsNavRow}
                        onPress={() => openSettingsMode('story')}
                        accessibilityRole="button"
                        accessibilityLabel="SHORTS"
                    >
                        <Icon name="add-circle-outline" size={ox(26)} color="#FFFFFF" />
                        <Text style={styles.settingsNavLabel}>SHORTS</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.settingsNavRow}
                        onPress={() => openSettingsMode('post')}
                        accessibilityRole="button"
                        accessibilityLabel="POST"
                    >
                        <Icon name="grid-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.settingsNavLabel}>POST</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.settingsNavRow, styles.settingsNavRowLast]}
                        onPress={() => openSettingsMode('video')}
                        accessibilityRole="button"
                        accessibilityLabel="90s VIDEO"
                    >
                        <Icon name="play-circle-outline" size={ox(26)} color="#FFFFFF" />
                        <Text style={styles.settingsNavLabel}>90s VIDEO</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>

                    <Text style={styles.settingsSectionLabel}>Controls</Text>
                    <View style={styles.settingsRow}>
                        <Text style={styles.settingsRowLabel}>Always start on front camera</Text>
                        <Switch
                            value={startOnFront}
                            onValueChange={applyStartOnFront}
                            trackColor={{ false: 'rgba(120,120,128,0.36)', true: '#34C759' }}
                            thumbColor="#FFFFFF"
                            ios_backgroundColor="rgba(120,120,128,0.36)"
                        />
                    </View>

                    <Text style={[styles.settingsSectionLabel, styles.settingsSectionSpacer]}>
                        Camera tools
                    </Text>
                    <Text style={styles.settingsSectionHint}>
                        Choose which side of the screen you want your camera toolbar to be on.
                    </Text>
                    <TouchableOpacity
                        style={styles.settingsRadioRow}
                        onPress={() => applyToolsSide('left')}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: toolsSide === 'left' }}
                        accessibilityLabel="Left side"
                    >
                        <Text style={styles.settingsRowLabel}>Left side</Text>
                        <View
                            style={[
                                styles.settingsRadioOuter,
                                toolsSide === 'left' && styles.settingsRadioOuterOn,
                            ]}
                        >
                            {toolsSide === 'left' ? <View style={styles.settingsRadioInner} /> : null}
                        </View>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.settingsRadioRow}
                        onPress={() => applyToolsSide('right')}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: toolsSide === 'right' }}
                        accessibilityLabel="Right side"
                    >
                        <Text style={styles.settingsRowLabel}>Right side</Text>
                        <View
                            style={[
                                styles.settingsRadioOuter,
                                toolsSide === 'right' && styles.settingsRadioOuterOn,
                            ]}
                        >
                            {toolsSide === 'right' ? (
                                <View style={styles.settingsRadioInner} />
                            ) : null}
                        </View>
                    </TouchableOpacity>
                </BottomSheetScrollView>
            </GazetteerBottomSheetModal>

            <GazetteerAlertSheet
                visible={hubAlert !== null}
                title={hubAlert?.title ?? ''}
                message={hubAlert?.message}
                icon={hubAlert?.icon}
                showIcon={hubAlert?.showIcon}
                confirmButtonText={hubAlert?.confirmButtonText ?? 'OK'}
                cancelButtonText={hubAlert?.cancelButtonText ?? 'Not now'}
                showCancelButton={hubAlert?.showCancelButton ?? false}
                onConfirm={() => {
                    if (hubAlert?.onConfirm) {
                        hubAlert.onConfirm();
                        return;
                    }
                    setHubAlert(null);
                }}
                onDismiss={() => setHubAlert(null)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    cameraStage: {
        flex: 1,
        overflow: 'hidden',
        backgroundColor: '#000000',
        borderBottomLeftRadius: 24,
        borderBottomRightRadius: 24,
    },
    cameraFallback: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#111111',
    },
    fallbackText: {
        color: 'rgba(255,255,255,0.75)',
        fontSize: ox(15),
        fontWeight: '600',
    },
    cameraBottomFade: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: ox(180),
        zIndex: 2,
    },
    cameraControls: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: ox(16),
        zIndex: 4,
    },
    linkPillRow: {
        alignItems: 'center',
        marginBottom: ox(14),
    },
    linkPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingHorizontal: ox(16),
        paddingVertical: ox(10),
        borderRadius: ox(999),
        backgroundColor: 'rgba(0,0,0,0.48)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.28)',
    },
    linkPillText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    shutterRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        paddingHorizontal: ox(28),
        minHeight: ox(96),
    },
    topBar: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(12),
        paddingBottom: ox(8),
        zIndex: 4,
    },
    topBtn: {
        width: ox(44),
        height: ox(44),
        alignItems: 'center',
        justifyContent: 'center',
    },
    sideTools: {
        position: 'absolute',
        zIndex: 4,
        gap: ox(14),
        alignItems: 'center',
    },
    sideToolsLeft: {
        left: ox(10),
    },
    sideToolsRight: {
        right: ox(10),
    },
    sideToolBtn: {
        width: ox(44),
        height: ox(44),
        borderRadius: ox(22),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.28)',
    },
    settingsSheetContent: {
        paddingHorizontal: ox(18),
        paddingTop: ox(4),
    },
    settingsHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(28),
    },
    settingsTitle: {
        color: '#FFFFFF',
        fontSize: ox(22),
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    settingsConfirm: {
        width: ox(34),
        height: ox(34),
        borderRadius: ox(17),
        backgroundColor: '#0095F6',
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingsNavRow: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: ox(52),
        gap: ox(14),
        marginBottom: ox(4),
    },
    settingsNavRowLast: {
        marginBottom: ox(28),
    },
    settingsNavLabel: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '400',
    },
    settingsSectionLabel: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: ox(14),
        fontWeight: '600',
        marginBottom: ox(14),
    },
    settingsSectionHint: {
        color: 'rgba(255,255,255,0.45)',
        fontSize: ox(13),
        fontWeight: '400',
        lineHeight: ox(18),
        marginBottom: ox(10),
        marginTop: -ox(4),
    },
    settingsSectionSpacer: {
        marginTop: ox(28),
    },
    settingsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: ox(44),
        gap: ox(16),
    },
    settingsRadioRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: ox(48),
        gap: ox(16),
    },
    settingsRowLabel: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '400',
    },
    settingsRadioOuter: {
        width: ox(24),
        height: ox(24),
        borderRadius: ox(12),
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingsRadioOuterOn: {
        borderColor: '#FFFFFF',
    },
    settingsRadioInner: {
        width: ox(12),
        height: ox(12),
        borderRadius: ox(6),
        backgroundColor: '#FFFFFF',
    },
    timerWrap: {
        position: 'absolute',
        left: 0,
        right: 0,
        alignItems: 'center',
        zIndex: 4,
    },
    timerPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
        borderRadius: ox(999),
        backgroundColor: 'rgba(0,0,0,0.55)',
    },
    timerPillLive: {
        backgroundColor: 'rgba(180,20,30,0.85)',
    },
    timerDot: {
        width: ox(8),
        height: ox(8),
        borderRadius: ox(4),
        backgroundColor: '#FF3B30',
    },
    timerText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    errorWrap: {
        position: 'absolute',
        left: ox(20),
        right: ox(20),
        top: '38%',
        alignItems: 'center',
        zIndex: 5,
    },
    errorText: {
        color: '#FFB4B0',
        fontSize: ox(14),
        fontWeight: '600',
        textAlign: 'center',
    },
    modeRowDim: {
        opacity: 0.35,
    },
    blackFooter: {
        backgroundColor: '#000000',
        paddingTop: ox(10),
        minHeight: ox(64),
        justifyContent: 'center',
    },
    footerRow: {
        position: 'relative',
        height: ox(52),
        justifyContent: 'center',
    },
    footerTabsScroll: {
        ...StyleSheet.absoluteFillObject,
    },
    footerTabsContent: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(18),
        paddingLeft: ox(20),
        paddingRight: ox(20),
        minHeight: ox(52),
    },
    footerTabHit: {
        paddingVertical: ox(10),
        paddingHorizontal: ox(2),
    },
    footerTabText: {
        color: 'rgba(255,255,255,0.45)',
        fontSize: ox(13),
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    footerTabTextOn: {
        color: '#FFFFFF',
        fontWeight: '800',
    },
    galleryFanHit: {
        width: ox(64),
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: ox(6),
        paddingBottom: ox(4),
    },
    galleryFanStack: {
        width: ox(48),
        height: ox(48),
        alignItems: 'center',
        justifyContent: 'center',
    },
    galleryFanCard: {
        position: 'absolute',
        width: ox(42),
        height: ox(42),
        borderRadius: ox(10),
        overflow: 'hidden',
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.88)',
        backgroundColor: 'rgba(20,20,24,0.9)',
    },
    galleryFanCardRound: {
        borderRadius: ox(21),
    },
    galleryFanBack: {
        transform: [{ rotate: '-9deg' }, { translateX: -ox(5) }, { translateY: ox(1) }],
        opacity: 0.72,
        zIndex: 1,
    },
    galleryFanMid: {
        transform: [{ rotate: '8deg' }, { translateX: ox(5) }, { translateY: ox(1) }],
        opacity: 0.85,
        zIndex: 2,
    },
    galleryFanBackRound: {
        transform: [{ translateX: -ox(4) }, { translateY: ox(1) }],
        opacity: 0.72,
        zIndex: 1,
    },
    galleryFanMidRound: {
        transform: [{ translateX: ox(4) }, { translateY: ox(1) }],
        opacity: 0.85,
        zIndex: 2,
    },
    galleryFanFront: {
        zIndex: 3,
    },
    galleryFanImage: {
        width: '100%',
        height: '100%',
    },
    galleryFanFallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.12)',
    },
    galleryFanPlay: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.28)',
    },
    galleryFanLabelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(2),
    },
    galleryFanLabel: {
        color: '#FFFFFF',
        fontSize: ox(11),
        fontWeight: '700',
        letterSpacing: 0.2,
        textShadowColor: 'rgba(0,0,0,0.55)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    galleryFanLabelIcon: {
        textShadowColor: 'rgba(0,0,0,0.55)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
        marginTop: 1,
    },
    galleryBtn: {
        width: ox(44),
        height: ox(44),
        borderRadius: ox(10),
        backgroundColor: 'rgba(255,255,255,0.16)',
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    galleryBtnRound: {
        borderRadius: ox(22),
    },
    gallerySingleImage: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
    },
});
