import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Image,
    PermissionsAndroid,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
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
import CameraShutterButton from '../components/CameraShutterButton.native';
import NewPostRollPicker, {
    type NewPostSelection,
} from '../components/NewPostRollPicker.native';
import {
    MAX_FEED_VIDEO_DURATION_SEC,
    MAX_STORIES_VIDEO_DURATION_SEC,
} from '../utils/autoTrimVideoNative';
import { listDmRecentMedia, type DmRecentFile } from '../utils/dmDeviceFilesNative';
import { hasGalleryMediaPermission } from '../utils/galleryMediaPermissionsNative';
import { pickFromFullGallery } from '../utils/pickDeviceMediaNative';
import { CAROUSEL_MAX_ITEMS as MAX_GALLERY_ITEMS } from '../constants';
import { ox } from '../constants/nativeOpticalScale';

type CreateMode = 'photo' | 'video' | 'post' | 'story' | 'text' | 'community';

/** Footer mode tabs — left → right: POST, SHORTS, TEXT, 90s VIDEO, COMMUNITY. */
const FOOTER_MODES: Array<{ id: CreateMode; label: string }> = [
    { id: 'post', label: 'POST' },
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
}: {
    recent: DmRecentFile[];
    disabled?: boolean;
    onPress: () => void;
}) {
    const showFan = recent.length >= 2;
    const front = recent[0];
    const mid = recent[1];
    const back = recent[2];
    const frontUri = front?.thumbUri || (!front?.isVideo ? front?.uri : undefined);

    return (
        <TouchableOpacity
            style={styles.galleryFanHit}
            onPress={onPress}
            accessibilityLabel="Open gallery"
            disabled={disabled}
            activeOpacity={0.88}
        >
            {showFan ? (
                <View style={styles.galleryFanStack}>
                    {back ? (
                        <View style={[styles.galleryFanCard, styles.galleryFanBack]}>
                            {(back.thumbUri || !back.isVideo) && (back.thumbUri || back.uri) ? (
                                <Image
                                    source={{ uri: back.thumbUri || back.uri }}
                                    style={styles.galleryFanImage}
                                />
                            ) : (
                                <View style={styles.galleryFanFallback}>
                                    <Icon name="videocam" size={ox(12)} color="#FFFFFF" />
                                </View>
                            )}
                        </View>
                    ) : null}
                    {mid ? (
                        <View style={[styles.galleryFanCard, styles.galleryFanMid]}>
                            {(mid.thumbUri || !mid.isVideo) && (mid.thumbUri || mid.uri) ? (
                                <Image
                                    source={{ uri: mid.thumbUri || mid.uri }}
                                    style={styles.galleryFanImage}
                                />
                            ) : (
                                <View style={styles.galleryFanFallback}>
                                    <Icon name="videocam" size={ox(12)} color="#FFFFFF" />
                                </View>
                            )}
                        </View>
                    ) : null}
                    <View style={[styles.galleryFanCard, styles.galleryFanFront]}>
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
                <View style={styles.galleryBtn}>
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
        </TouchableOpacity>
    );
}

export default function InstantCreateScreen({ navigation, route }: any) {
    const insets = useSafeAreaInsets();
    const { hasPermission, requestPermission } = useCameraPermission();
    const { hasPermission: hasMicPermission, requestPermission: requestMicPermission } =
        useMicrophonePermission();

    const [mode, setMode] = useState<CreateMode>('photo');
    const [position, setPosition] = useState<'back' | 'front'>('back');
    const [flashOn, setFlashOn] = useState(false);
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
                    .slice(0, 10)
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

    const pickGalleryMedia = useCallback(async () => {
        const asStory = modeRef.current === 'story';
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
    }, [navigateFromAssets]);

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
            ) : (
                <View style={styles.cameraColumn}>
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

                        {/* Fade stops above the shutter so the pin hole isn't looking at black. */}
                        <LinearGradient
                            pointerEvents="none"
                            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.28)', 'rgba(0,0,0,0.55)']}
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
                                style={styles.topBtn}
                                onPress={() => {
                                    if (recording) return;
                                    setPosition((current) => (current === 'back' ? 'front' : 'back'));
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
                    </View>

                    {/*
                      Shutter lives OUTSIDE cameraStage overflow:hidden.
                      Inside that clip, Android paints transparent pin holes black.
                    */}
                    <View style={styles.shutterDock} pointerEvents="box-none">
                        <CameraShutterButton
                            mode={shutterMode}
                            busy={busy}
                            recording={recording}
                            maxVideoSeconds={recordMaxSec}
                            disabled={!cameraAllowed || !showLiveCamera}
                            onTakePhoto={() => void takePhoto()}
                            onToggleRecording={toggleRecording}
                        />
                    </View>
                </View>
            )}

            {/* Black footer: fixed gallery fan; mode tabs scroll underneath it. */}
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

                    <View style={styles.footerFanPin} pointerEvents="box-none">
                        <View style={styles.footerFanScrim} pointerEvents="none" />
                        <GalleryFanButton
                            recent={recentGallery}
                            disabled={recording}
                            onPress={() => {
                                if (mode === 'story') {
                                    void pickGalleryMedia();
                                    return;
                                }
                                selectMode('post');
                            }}
                        />
                    </View>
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
    cameraColumn: {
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
        // Leave the shutter band clear so the pin hole shows the live preview.
        bottom: ox(96),
        height: ox(140),
        zIndex: 2,
    },
    shutterDock: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: ox(10),
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 6,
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
        // Start clear of the pinned fan; dragging slides pills under it.
        paddingLeft: ox(16) + ox(48) + ox(10),
        paddingRight: ox(20),
        minHeight: ox(52),
    },
    footerFanPin: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: ox(16) + ox(48) + ox(6),
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: ox(16),
        zIndex: 3,
    },
    footerFanScrim: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: '100%',
        backgroundColor: '#000000',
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
        width: ox(48),
        height: ox(48),
        alignItems: 'center',
        justifyContent: 'center',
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
    gallerySingleImage: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
    },
});
