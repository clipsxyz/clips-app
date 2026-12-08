import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    BackHandler,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import * as ImagePicker from 'react-native-image-picker';
import {
    Camera,
    useCameraDevice,
    useCameraPermission,
} from 'react-native-vision-camera';
import { captureRef } from 'react-native-view-shot';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, Ellipse, Mask, Rect } from 'react-native-svg';
import CameraShutterButton from '../components/CameraShutterButton.native';
import CharacterAvatarFace, {
    CHARACTER_ACCESSORIES,
    CHARACTER_BACKDROPS,
    CHARACTER_BASES,
    CHARACTER_HAIR,
    DEFAULT_CHARACTER_AVATAR,
    type CharacterAvatarConfig,
} from '../components/CharacterAvatarFace.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import StyledAvatarFace, {
    AVATAR_STYLE_OPTIONS,
    type AvatarStyleId,
} from '../components/StyledAvatarFace.native';
import { mapLaravelUserToAppFields, updateAuthProfile, uploadProfileAvatar } from '../api/client';
import { setAvatarForHandle } from '../api/users';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { useAuth } from '../context/Auth';
import {
    AVATAR_PRESET_CATALOG,
    isPersistableAvatarUrl,
    type AvatarPresetId,
} from '../avatars/avatarPresets';
import PlushBearPresetLoop from '../components/avatarPresets/PlushBearPresetLoop.native';
import { setActiveFeedVideoPostId } from '../utils/feedActiveVideoNative';
import {
    GAZETTEER_ABYSS,
    UEFA_PASSPORT_GRADIENT,
    UEFA_PASSPORT_GRADIENT_LOCATIONS,
} from '../theme/gazetteerAmbientNative';
import { bakeAvatarStyleOnDevice } from '../utils/bakeAvatarStyleNative';
import { getPhotoAvatarStyle } from '../utils/avatarStylePresets';
import { trackPickerCallback } from '../utils/discoverReentryGuard';
import {
    ensureCameraPermission,
    ensureGalleryMediaPermission,
} from '../utils/galleryMediaPermissionsNative';
import { uploadFileFromUri } from '../utils/uploadFileNative';
import type { User } from '../types';
import { ox } from '../constants/nativeOpticalScale';

type Step = 'capture' | 'style';
type CreatorMode = 'photo' | 'character' | 'preset';

const CAPTURE_SIZE = 320;
const PREVIEW_SIZE = 280;
/** Match avatar upload max edge — avoids shipping a larger canvas than we upload. */
const EXPORT_SIZE = 512;
const THUMB_SIZE = 56;

function ChipRow<T extends string>({
    options,
    value,
    onChange,
}: {
    options: Array<{ id: T; label: string }>;
    value: T;
    onChange: (id: T) => void;
}) {
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
        >
            {options.map((opt) => {
                const on = opt.id === value;
                return (
                    <TouchableOpacity
                        key={opt.id}
                        style={[styles.miniChip, on && styles.miniChipOn]}
                        onPress={() => onChange(opt.id)}
                        activeOpacity={0.85}
                    >
                        <Text style={[styles.miniChipText, on && styles.miniChipTextOn]}>{opt.label}</Text>
                    </TouchableOpacity>
                );
            })}
        </ScrollView>
    );
}

export default function AvatarCreatorScreen({ navigation }: any) {
    const { user, login } = useAuth();
    const insets = useSafeAreaInsets();
    const { width: screenW } = useWindowDimensions();
    const { hasPermission, requestPermission } = useCameraPermission();

    const [step, setStep] = useState<Step>('capture');
    const [mode, setMode] = useState<CreatorMode>('photo');
    const [position, setPosition] = useState<'front' | 'back'>('front');
    const [torchOn, setTorchOn] = useState(false);
    const [cameraAllowed, setCameraAllowed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    const [baking, setBaking] = useState(false);
    const [photoUri, setPhotoUri] = useState<string | null>(null);
    /** Active selected style — drives live preview + save. */
    const [selectedStyle, setSelectedStyle] = useState<AvatarStyleId>('comic_ink');
    /** Per-style on-device baked image URIs (FFmpeg). */
    const [bakedByStyle, setBakedByStyle] = useState<Partial<Record<AvatarStyleId, string>>>({});
    const bakeAttempted = useRef<Partial<Record<AvatarStyleId, true>>>({});
    const [character, setCharacter] = useState<CharacterAvatarConfig>(DEFAULT_CHARACTER_AVATAR);
    const [selectedPresetId, setSelectedPresetId] = useState<AvatarPresetId>('preset:plush_bear_1');
    const [error, setError] = useState<string | null>(null);
    const [exitGuardOpen, setExitGuardOpen] = useState(false);
    const [alertConfig, setAlertConfig] = useState<{
        title: string;
        message?: string;
        icon?: 'success' | 'alert' | 'info';
    } | null>(null);

    const cameraRef = useRef<Camera>(null);
    const previewRef = useRef<View>(null);
    const bakeSeq = useRef(0);
    const device = useCameraDevice(position);

    const hasProgress =
        mode === 'character' || mode === 'preset' || Boolean(photoUri) || step === 'style';
    const selectedPreset =
        AVATAR_PRESET_CATALOG.find((p) => p.id === selectedPresetId) || AVATAR_PRESET_CATALOG[0];

    const faceGuideSize = Math.min(CAPTURE_SIZE, Math.round(screenW * 0.72));
    const activePreset = getPhotoAvatarStyle(selectedStyle);
    const displayPhotoUri =
        (selectedStyle !== 'original' && bakedByStyle[selectedStyle]) || photoUri || '';

    useEffect(() => {
        // Root fullScreenModal over Home — feed can still be mounted; mute it for the session.
        setActiveFeedVideoPostId(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            if (Platform.OS === 'android') {
                const ok = await ensureCameraPermission();
                if (!cancelled) setCameraAllowed(ok);
                return;
            }
            const ok = hasPermission || (await requestPermission());
            if (!cancelled) setCameraAllowed(ok);
        })();
        return () => {
            cancelled = true;
        };
    }, [hasPermission, requestPermission]);

    useEffect(() => {
        if (position === 'front') setTorchOn(false);
    }, [position]);

    // Bake the active photo style on-device whenever selection changes.
    useEffect(() => {
        if (mode !== 'photo' || !photoUri || selectedStyle === 'original') {
            setBaking(false);
            return;
        }
        if (bakedByStyle[selectedStyle] || bakeAttempted.current[selectedStyle]) {
            setBaking(false);
            return;
        }
        bakeAttempted.current[selectedStyle] = true;
        const seq = ++bakeSeq.current;
        const styleForBake = selectedStyle;
        const source = photoUri;
        setBaking(true);
        void (async () => {
            const baked = await bakeAvatarStyleOnDevice(source, styleForBake);
            if (bakeSeq.current !== seq) return;
            if (baked) {
                setBakedByStyle((prev) => ({ ...prev, [styleForBake]: baked }));
            }
            setBaking(false);
        })();
    }, [mode, photoUri, selectedStyle, bakedByStyle]);

    const requestExit = useCallback(() => {
        if (hasProgress && !saving) {
            setExitGuardOpen(true);
            return;
        }
        navigation.goBack();
    }, [hasProgress, navigation, saving]);

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            requestExit();
            return true;
        });
        return () => sub.remove();
    }, [requestExit]);

    const enterStyleStep = (uri: string) => {
        setPhotoUri(uri);
        setBakedByStyle({});
        bakeAttempted.current = {};
        setSelectedStyle('comic_ink');
        setMode('photo');
        setStep('style');
        setError(null);
    };

    const takePhoto = async () => {
        if (busy || !cameraAllowed || !cameraRef.current) return;
        setBusy(true);
        setError(null);
        try {
            const flashMode = torchOn && position === 'back' ? 'on' : 'off';
            const file = await cameraRef.current.takePhoto({ flash: flashMode });
            const path = file.path.startsWith('file://') ? file.path : `file://${file.path}`;
            enterStyleStep(path);
        } catch {
            setError('Could not take the photo. Try again.');
        } finally {
            setBusy(false);
        }
    };

    const pickFromGallery = async () => {
        const allowed = await ensureGalleryMediaPermission();
        if (!allowed) {
            setAlertConfig({
                title: 'Photos access needed',
                message: 'Allow photo library access to choose an existing picture.',
                icon: 'alert',
            });
            return;
        }
        ImagePicker.launchImageLibrary(
            {
                mediaType: 'photo',
                quality: 0.9,
                selectionLimit: 1,
            },
            trackPickerCallback((response) => {
                if (response.didCancel) return;
                if (response.errorCode) {
                    setAlertConfig({
                        title: 'Photo error',
                        message: response.errorMessage || 'Could not open your photo library.',
                        icon: 'alert',
                    });
                    return;
                }
                const asset = response.assets?.[0];
                if (!asset?.uri) {
                    setAlertConfig({
                        title: 'Invalid file',
                        message: 'Please choose an image file.',
                        icon: 'alert',
                    });
                    return;
                }
                enterStyleStep(asset.uri);
            }),
        );
    };

    const openCharacterMode = () => {
        setMode('character');
        setStep('style');
        setError(null);
    };

    const retake = () => {
        setPhotoUri(null);
        setBakedByStyle({});
        bakeAttempted.current = {};
        setMode('photo');
        setStep('capture');
        setSelectedStyle('comic_ink');
        setError(null);
    };

    const selectStyle = (id: AvatarStyleId) => {
        // Immediate state update → live preview remounts via key={selectedStyle}.
        setSelectedStyle(id);
    };

    const applyPresetAvatar = async (presetId: AvatarPresetId) => {
        if (!user) return;
        setSaving(true);
        setError(null);
        try {
            if (isLaravelApiEnabled()) {
                const apiUser = await updateAuthProfile({ avatar_url: presetId });
                const fields = mapLaravelUserToAppFields(apiUser as Record<string, unknown>);
                const resolved = (fields.avatarUrl as string | undefined) || presetId;
                login({ ...(user as User), ...fields, avatarUrl: resolved });
                if (user.handle) setAvatarForHandle(user.handle, resolved);
                navigation.goBack();
                return;
            }
            login({ ...(user as User), avatarUrl: presetId });
            if (user.handle) setAvatarForHandle(user.handle, presetId);
            navigation.goBack();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Could not save your avatar.';
            setError(message);
            setAlertConfig({ title: 'Save failed', message, icon: 'alert' });
        } finally {
            setSaving(false);
        }
    };

    const saveAvatar = async () => {
        if (!user) return;
        if (mode === 'preset') {
            await applyPresetAvatar(selectedPresetId);
            return;
        }
        if (mode === 'photo' && !photoUri) return;
        setSaving(true);
        setError(null);
        try {
            await new Promise<void>((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 140)));
            });
            if (!previewRef.current) {
                throw new Error('Avatar preview is not ready.');
            }
            const captured = await captureRef(previewRef, {
                format: 'jpg',
                quality: 0.8,
                result: 'tmpfile',
                width: EXPORT_SIZE,
                height: EXPORT_SIZE,
            });
            const exportUri =
                captured.startsWith('file://') || captured.startsWith('content://')
                    ? captured
                    : `file://${captured}`;

            const styleTag = mode === 'character' ? `character-${character.backdrop}` : selectedStyle;

            if (isLaravelApiEnabled()) {
                try {
                    const uploaded = await uploadProfileAvatar(exportUri, styleTag);
                    const fields = mapLaravelUserToAppFields(uploaded as Record<string, unknown>);
                    const fromApi =
                        (fields.avatarUrl as string | undefined) ||
                        (typeof (uploaded as { avatar_url?: string }).avatar_url === 'string'
                            ? (uploaded as { avatar_url: string }).avatar_url
                            : '');
                    if (fromApi) {
                        login({ ...(user as User), ...fields, avatarUrl: fromApi });
                        if (user.handle) setAvatarForHandle(user.handle, fromApi);
                        navigation.goBack();
                        return;
                    }
                } catch {
                    // Fall through.
                }

                try {
                    const upload = await uploadFileFromUri(
                        exportUri,
                        'image/jpeg',
                        `avatar-${styleTag}-${Date.now()}.jpg`,
                    );
                    const nextAvatarUrl = upload.fileUrl || upload.url || '';
                    if (isPersistableAvatarUrl(nextAvatarUrl)) {
                        const apiUser = await updateAuthProfile({ avatar_url: nextAvatarUrl });
                        const fields = mapLaravelUserToAppFields(apiUser as Record<string, unknown>);
                        const resolved = (fields.avatarUrl as string | undefined) || nextAvatarUrl;
                        login({
                            ...(user as User),
                            ...fields,
                            avatarUrl: resolved,
                        });
                        if (user.handle) setAvatarForHandle(user.handle, resolved);
                        navigation.goBack();
                        return;
                    }
                } catch {
                    // Fall through to local.
                }
            }

            login({ ...(user as User), avatarUrl: exportUri });
            if (user.handle) setAvatarForHandle(user.handle, exportUri);
            navigation.goBack();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Could not save your avatar.';
            setError(message);
            setAlertConfig({ title: 'Save failed', message, icon: 'alert' });
        } finally {
            setSaving(false);
        }
    };

    const showCamera = step === 'capture' && mode === 'photo' && cameraAllowed && device != null;

    return (
        <GazetteerScreenShell edges={['left', 'right']}>
            <LinearGradient
                colors={[...UEFA_PASSPORT_GRADIENT]}
                locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
                style={StyleSheet.absoluteFill}
            />
            <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
                <View style={styles.header}>
                    <TouchableOpacity
                        onPress={requestExit}
                        style={styles.headerBtn}
                        accessibilityLabel="Close avatar creator"
                    >
                        <Icon name="close" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={styles.headerTitle}>
                        {mode === 'preset'
                            ? 'Animated presets'
                            : step === 'capture'
                              ? 'Create avatar'
                              : mode === 'character'
                                ? 'Character avatar'
                                : 'Avatar style'}
                    </Text>
                    <View style={styles.headerBtn} />
                </View>

                {/* Mode toggle always available after open */}
                <View style={styles.modeToggle}>
                    <TouchableOpacity
                        style={[styles.modeBtn, mode === 'photo' && styles.modeBtnOn]}
                        onPress={() => {
                            setMode('photo');
                            if (!photoUri) setStep('capture');
                            else setStep('style');
                        }}
                    >
                        <Text style={[styles.modeBtnText, mode === 'photo' && styles.modeBtnTextOn]}>Photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.modeBtn, mode === 'character' && styles.modeBtnOn]}
                        onPress={openCharacterMode}
                    >
                        <Text style={[styles.modeBtnText, mode === 'character' && styles.modeBtnTextOn]}>
                            Build
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.modeBtn, mode === 'preset' && styles.modeBtnOn]}
                        onPress={() => setMode('preset')}
                    >
                        <Text style={[styles.modeBtnText, mode === 'preset' && styles.modeBtnTextOn]}>
                            Presets
                        </Text>
                    </TouchableOpacity>
                </View>

                {mode === 'preset' ? (
                    <View style={styles.styleBody}>
                        <Text style={styles.prompt}>Animated plush presets</Text>
                        <Text style={styles.promptSub}>
                            Soft idle loops — saved as {selectedPreset.id}, no upload
                        </Text>
                        <View
                            style={[
                                styles.previewCircle,
                                {
                                    width: PREVIEW_SIZE,
                                    height: PREVIEW_SIZE,
                                    borderRadius: PREVIEW_SIZE / 2,
                                    backgroundColor: selectedPreset.palette.backdrop[0],
                                },
                            ]}
                        >
                            <PlushBearPresetLoop preset={selectedPreset} size={PREVIEW_SIZE} animate />
                        </View>
                        <Text style={styles.styleActiveLabel}>{selectedPreset.label}</Text>
                        <Text style={styles.promptSub}>{selectedPreset.blurb}</Text>
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.presetPickerRow}
                        >
                            {AVATAR_PRESET_CATALOG.map((preset) => {
                                const on = preset.id === selectedPresetId;
                                return (
                                    <TouchableOpacity
                                        key={preset.id}
                                        style={[styles.presetPick, on && styles.presetPickOn]}
                                        onPress={() => setSelectedPresetId(preset.id)}
                                        activeOpacity={0.85}
                                    >
                                        <PlushBearPresetLoop preset={preset} size={THUMB_SIZE} animate />
                                        <Text style={[styles.presetPickLabel, on && styles.presetPickLabelOn]}>
                                            {preset.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <View style={styles.styleActions}>
                            <TouchableOpacity
                                style={[styles.primaryBtn, saving && styles.primaryBtnDisabled]}
                                onPress={() => void saveAvatar()}
                                disabled={saving}
                            >
                                {saving ? (
                                    <ActivityIndicator color="#FFFFFF" />
                                ) : (
                                    <Text style={styles.primaryBtnText}>Use this preset</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                        {error ? <Text style={styles.errorText}>{error}</Text> : null}
                    </View>
                ) : mode === 'photo' && step === 'capture' ? (
                    <View style={styles.captureBody}>
                        <Text style={styles.prompt}>Position your face within the frame</Text>
                        <Text style={styles.promptSub}>Look straight at the camera</Text>

                        <View style={[styles.cameraStage, { width: faceGuideSize, height: faceGuideSize }]}>
                            {showCamera ? (
                                <Camera
                                    ref={cameraRef}
                                    style={StyleSheet.absoluteFill}
                                    device={device}
                                    isActive={step === 'capture' && mode === 'photo'}
                                    photo
                                    torch={torchOn && position === 'back' ? 'on' : 'off'}
                                    outputOrientation="preview"
                                    androidPreviewViewType="surface-view"
                                    resizeMode="cover"
                                    onError={(cameraError) => setError(cameraError.message)}
                                />
                            ) : (
                                <View style={styles.cameraFallback}>
                                    <Text style={styles.cameraFallbackText}>
                                        {cameraAllowed ? 'Starting camera…' : 'Camera access needed'}
                                    </Text>
                                </View>
                            )}
                            <Svg
                                width={faceGuideSize}
                                height={faceGuideSize}
                                style={StyleSheet.absoluteFill}
                                pointerEvents="none"
                            >
                                <Defs>
                                    <Mask id="faceMask">
                                        <Rect width={faceGuideSize} height={faceGuideSize} fill="#fff" />
                                        <Ellipse
                                            cx={faceGuideSize / 2}
                                            cy={faceGuideSize / 2}
                                            rx={faceGuideSize * 0.36}
                                            ry={faceGuideSize * 0.44}
                                            fill="#000"
                                        />
                                    </Mask>
                                </Defs>
                                <Rect
                                    width={faceGuideSize}
                                    height={faceGuideSize}
                                    fill="rgba(11,7,17,0.62)"
                                    mask="url(#faceMask)"
                                />
                                <Ellipse
                                    cx={faceGuideSize / 2}
                                    cy={faceGuideSize / 2}
                                    rx={faceGuideSize * 0.36}
                                    ry={faceGuideSize * 0.44}
                                    stroke="rgba(196,181,253,0.95)"
                                    strokeWidth={2.5}
                                    fill="transparent"
                                />
                            </Svg>
                        </View>

                        {error ? <Text style={styles.errorText}>{error}</Text> : null}

                        <View style={styles.captureControls}>
                            <Pressable
                                style={styles.sideBtn}
                                onPress={() => void pickFromGallery()}
                                accessibilityLabel="Choose from gallery"
                            >
                                <Icon name="images-outline" size={24} color="#FFFFFF" />
                            </Pressable>
                            <CameraShutterButton
                                mode="photo"
                                busy={busy}
                                recording={false}
                                maxVideoSeconds={1}
                                disabled={!cameraAllowed}
                                onTakePhoto={() => void takePhoto()}
                                onToggleRecording={() => undefined}
                            />
                            <View style={styles.sideStack}>
                                <Pressable
                                    style={styles.sideBtn}
                                    onPress={() => setPosition((p) => (p === 'front' ? 'back' : 'front'))}
                                    accessibilityLabel="Flip camera"
                                >
                                    <Icon name="camera-reverse-outline" size={22} color="#FFFFFF" />
                                </Pressable>
                                <Pressable
                                    style={[
                                        styles.sideBtn,
                                        position === 'front' && styles.sideBtnDisabled,
                                        torchOn && styles.sideBtnOn,
                                    ]}
                                    onPress={() => {
                                        if (position === 'front') return;
                                        setTorchOn((v) => !v);
                                    }}
                                    disabled={position === 'front'}
                                    accessibilityLabel="Toggle flash"
                                >
                                    <Icon name={torchOn ? 'flash' : 'flash-outline'} size={20} color="#FFFFFF" />
                                </Pressable>
                            </View>
                        </View>
                    </View>
                ) : null}

                {(mode === 'character' || (mode === 'photo' && step === 'style' && photoUri)) ? (
                    <View style={styles.styleBody}>
                        <Text style={styles.prompt}>
                            {mode === 'character'
                                ? 'Build an illustrated avatar on-device'
                                : 'Tap a style — preview updates instantly'}
                        </Text>
                        <Text style={styles.styleActiveLabel}>
                            {mode === 'character'
                                ? `${character.base} · ${character.hair} · ${character.backdrop}`
                                : `${activePreset.label}${baking ? ' · processing…' : ''}`}
                        </Text>

                        {/* Live preview — key forces remount on every style/character change */}
                        <View
                            ref={previewRef}
                            collapsable={false}
                            key={
                                mode === 'character'
                                    ? `char-preview-${character.base}-${character.hair}-${character.accessory}-${character.backdrop}`
                                    : `photo-preview-${selectedStyle}-${displayPhotoUri.slice(-20)}`
                            }
                            style={[
                                styles.previewCircle,
                                {
                                    width: PREVIEW_SIZE,
                                    height: PREVIEW_SIZE,
                                    borderRadius: PREVIEW_SIZE / 2,
                                    backgroundColor:
                                        mode === 'photo' ? activePreset.plateColor : '#312E81',
                                },
                            ]}
                        >
                            {mode === 'character' ? (
                                <CharacterAvatarFace config={character} size={PREVIEW_SIZE} />
                            ) : displayPhotoUri ? (
                                <StyledAvatarFace
                                    uri={displayPhotoUri}
                                    styleId={selectedStyle}
                                    size={PREVIEW_SIZE}
                                    gradKey={`live-${selectedStyle}`}
                                />
                            ) : null}
                        </View>

                        {error ? <Text style={styles.errorText}>{error}</Text> : null}

                        {mode === 'photo' ? (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.styleStrip}
                            >
                                {AVATAR_STYLE_OPTIONS.map((item) => {
                                    const selected = item.id === selectedStyle;
                                    const thumbUri =
                                        (item.id !== 'original' && bakedByStyle[item.id]) || photoUri || '';
                                    const plate = getPhotoAvatarStyle(item.id).plateColor;
                                    return (
                                        <TouchableOpacity
                                            key={item.id}
                                            style={[styles.styleChip, selected && styles.styleChipOn]}
                                            onPress={() => selectStyle(item.id)}
                                            activeOpacity={0.85}
                                        >
                                            <View
                                                style={[
                                                    styles.styleThumb,
                                                    {
                                                        width: THUMB_SIZE,
                                                        height: THUMB_SIZE,
                                                        borderRadius: THUMB_SIZE / 2,
                                                        backgroundColor: plate,
                                                        borderWidth: selected ? 2 : 0,
                                                        borderColor: '#E9D5FF',
                                                    },
                                                ]}
                                            >
                                                {thumbUri ? (
                                                    <StyledAvatarFace
                                                        uri={thumbUri}
                                                        styleId={item.id}
                                                        size={THUMB_SIZE}
                                                        gradKey={`chip-${item.id}`}
                                                    />
                                                ) : null}
                                            </View>
                                            <Text
                                                style={[
                                                    styles.styleChipLabel,
                                                    selected && styles.styleChipLabelOn,
                                                ]}
                                                numberOfLines={2}
                                            >
                                                {item.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        ) : (
                            <ScrollView
                                style={styles.characterPanel}
                                contentContainerStyle={styles.characterPanelContent}
                                showsVerticalScrollIndicator={false}
                            >
                                <Text style={styles.sectionLabel}>Base</Text>
                                <ChipRow
                                    options={CHARACTER_BASES}
                                    value={character.base}
                                    onChange={(base) => setCharacter((c) => ({ ...c, base }))}
                                />
                                <Text style={styles.sectionLabel}>Hair</Text>
                                <ChipRow
                                    options={CHARACTER_HAIR}
                                    value={character.hair}
                                    onChange={(hair) => setCharacter((c) => ({ ...c, hair }))}
                                />
                                <Text style={styles.sectionLabel}>Accessories</Text>
                                <ChipRow
                                    options={CHARACTER_ACCESSORIES}
                                    value={character.accessory}
                                    onChange={(accessory) => setCharacter((c) => ({ ...c, accessory }))}
                                />
                                <Text style={styles.sectionLabel}>Backdrop</Text>
                                <ChipRow
                                    options={CHARACTER_BACKDROPS}
                                    value={character.backdrop}
                                    onChange={(backdrop) => setCharacter((c) => ({ ...c, backdrop }))}
                                />
                            </ScrollView>
                        )}

                        <View style={styles.styleActions}>
                            {mode === 'photo' ? (
                                <TouchableOpacity style={styles.secondaryBtn} onPress={retake} disabled={saving}>
                                    <Text style={styles.secondaryBtnText}>Retake</Text>
                                </TouchableOpacity>
                            ) : null}
                            <TouchableOpacity
                                style={[styles.primaryBtn, saving && styles.primaryBtnDisabled]}
                                onPress={() => void saveAvatar()}
                                disabled={saving}
                            >
                                {saving ? (
                                    <ActivityIndicator color="#FFFFFF" />
                                ) : (
                                    <Text style={styles.primaryBtnText}>Save / Use avatar</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>
                ) : null}
            </View>

            <GazetteerAlertSheet
                visible={exitGuardOpen}
                title="Are you sure you want to exit?"
                message="Your progress won't be saved."
                icon="alert"
                confirmButtonText="Exit"
                cancelButtonText="Go back"
                showCancelButton
                confirmDestructive
                variant="card"
                onConfirm={() => {
                    setExitGuardOpen(false);
                    navigation.goBack();
                }}
                onDismiss={() => setExitGuardOpen(false)}
            />

            <GazetteerAlertSheet
                visible={alertConfig !== null}
                title={alertConfig?.title ?? ''}
                message={alertConfig?.message}
                icon={alertConfig?.icon ?? 'alert'}
                confirmButtonText="OK"
                showCancelButton={false}
                onConfirm={() => setAlertConfig(null)}
                onDismiss={() => setAlertConfig(null)}
            />
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        marginBottom: 8,
    },
    headerBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    headerTitle: {
        color: '#F8FAFC',
        fontSize: 17,
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    modeToggle: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginBottom: 10,
        padding: 4,
        borderRadius: 999,
        backgroundColor: 'rgba(15,10,24,0.72)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        gap: 4,
    },
    modeBtn: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 999,
        alignItems: 'center',
    },
    modeBtnOn: {
        backgroundColor: 'rgba(124,58,237,0.45)',
    },
    modeBtnText: {
        color: 'rgba(226,232,240,0.7)',
        fontSize: 13,
        fontWeight: '700',
    },
    modeBtnTextOn: {
        color: '#F5D0FE',
    },
    captureBody: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingBottom: 8,
    },
    styleBody: {
        flex: 1,
        alignItems: 'center',
        paddingHorizontal: 16,
    },
    prompt: {
        color: '#F3E8FF',
        fontSize: 16,
        fontWeight: '600',
        textAlign: 'center',
        marginTop: 4,
    },
    promptSub: {
        color: 'rgba(226, 232, 240, 0.72)',
        fontSize: 13,
        fontWeight: '500',
        textAlign: 'center',
        marginTop: 6,
        marginBottom: 16,
    },
    styleActiveLabel: {
        color: '#E9D5FF',
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 0.4,
        marginTop: 6,
        marginBottom: 4,
        textTransform: 'uppercase',
        textAlign: 'center',
    },
    cameraStage: {
        borderRadius: 28,
        overflow: 'hidden',
        backgroundColor: GAZETTEER_ABYSS,
        alignSelf: 'center',
    },
    cameraFallback: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#12081C',
        paddingHorizontal: 24,
    },
    cameraFallbackText: {
        color: '#E9D5FF',
        fontSize: 15,
        fontWeight: '600',
        textAlign: 'center',
    },
    captureControls: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 10,
        marginTop: 20,
    },
    sideBtn: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.45)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    sideBtnDisabled: { opacity: 0.35 },
    sideBtnOn: {
        borderColor: 'rgba(250, 204, 21, 0.8)',
        backgroundColor: 'rgba(250, 204, 21, 0.22)',
    },
    sideStack: { gap: 10, alignItems: 'center' },
    errorText: {
        color: '#FECACA',
        fontSize: 13,
        fontWeight: '600',
        textAlign: 'center',
        marginTop: 12,
        paddingHorizontal: 16,
    },
    previewCircle: {
        overflow: 'hidden',
        marginTop: 10,
        marginBottom: 14,
        borderWidth: 2,
        borderColor: 'rgba(216, 180, 254, 0.45)',
    },
    styleStrip: {
        paddingHorizontal: 8,
        gap: 12,
        alignItems: 'flex-start',
        paddingBottom: 8,
    },
    styleChip: {
        width: 92,
        alignItems: 'center',
        paddingVertical: 8,
        paddingHorizontal: 6,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(15, 10, 24, 0.72)',
    },
    styleChipOn: {
        borderColor: 'rgba(192, 132, 252, 0.95)',
        backgroundColor: 'rgba(124, 58, 237, 0.28)',
    },
    styleThumb: {
        overflow: 'hidden',
        marginBottom: 8,
    },
    styleChipLabel: {
        color: 'rgba(226,232,240,0.75)',
        fontSize: 11,
        fontWeight: '600',
        textAlign: 'center',
        lineHeight: 14,
        minHeight: 28,
    },
    styleChipLabelOn: { color: '#F5D0FE' },
    characterPanel: {
        width: '100%',
        maxHeight: 220,
    },
    characterPanelContent: {
        paddingBottom: 8,
        gap: 4,
    },
    sectionLabel: {
        color: 'rgba(233,213,255,0.85)',
        fontSize: 12,
        fontWeight: '700',
        marginTop: 8,
        marginBottom: 6,
        letterSpacing: 0.4,
    },
    chipRow: {
        gap: 8,
        paddingBottom: 4,
    },
    miniChip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(15,10,24,0.7)',
    },
    miniChipOn: {
        borderColor: 'rgba(192,132,252,0.9)',
        backgroundColor: 'rgba(124,58,237,0.35)',
    },
    miniChipText: {
        color: 'rgba(226,232,240,0.75)',
        fontSize: 12,
        fontWeight: '600',
    },
    miniChipTextOn: { color: '#F5D0FE' },
    styleActions: {
        width: '100%',
        marginTop: 'auto',
        gap: 10,
        paddingTop: 12,
    },
    primaryBtn: {
        height: 52,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#7C3AED',
        borderWidth: 1,
        borderColor: 'rgba(216, 180, 254, 0.35)',
    },
    primaryBtnDisabled: { opacity: 0.7 },
    primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
    secondaryBtn: {
        height: 44,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    secondaryBtnText: { color: '#E2E8F0', fontSize: 14, fontWeight: '600' },
    presetPickerRow: {
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 4,
        alignItems: 'center',
    },
    presetPick: {
        alignItems: 'center',
        gap: 8,
        padding: 8,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(15,10,24,0.55)',
        width: 88,
    },
    presetPickOn: {
        borderColor: 'rgba(253, 230, 138, 0.7)',
        backgroundColor: 'rgba(120, 53, 15, 0.35)',
    },
    presetPickLabel: {
        color: 'rgba(226,232,240,0.75)',
        fontSize: 11,
        fontWeight: '600',
        textAlign: 'center',
    },
    presetPickLabelOn: {
        color: '#FDE68A',
    },
});
