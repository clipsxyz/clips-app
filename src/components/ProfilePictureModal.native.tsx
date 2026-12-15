import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import * as ImagePicker from 'react-native-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { trackPickerCallback } from '../utils/discoverReentryGuard';
import Icon from 'react-native-vector-icons/Ionicons';
import GazetteerAlertSheet from './GazetteerAlertSheet.native';
import Avatar from './Avatar.native';
import { useAuth } from '../context/Auth';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { mapLaravelUserToAppFields, updateAuthProfile } from '../api/client';
import { setAvatarForHandle } from '../api/users';
import {
    AVATAR_PRESET_CATALOG,
    getAvatarPreset,
    isPersistableAvatarUrl,
    type AvatarPresetId,
} from '../avatars/avatarPresets';
import { rootNavigationRef } from '../navigation/rootNavigationRef';
import { setActiveFeedVideoPostId } from '../utils/feedActiveVideoNative';
import { uploadFileFromUri } from '../utils/uploadFileNative';
import type { User } from '../types';
import PlushBearPresetLoop from './avatarPresets/PlushBearPresetLoop.native';
import { ox } from '../constants/nativeOpticalScale';

type Props = {
    visible: boolean;
    onClose: () => void;
    /** Opens Avatar & Badge Creator (Option A). */
    onCreateAvatar?: () => void;
};

/**
 * Full-screen profile-photo overlay: large centered circle + Gazetteer action rows.
 * Avoids Android full-bleed Image+blurRadius (was blanking the Modal on device).
 */
export default function ProfilePictureModal({ visible, onClose, onCreateAvatar }: Props) {
    const { user, login } = useAuth();
    const insets = useSafeAreaInsets();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const [busy, setBusy] = useState(false);
    const [showPresets, setShowPresets] = useState(false);
    const [alertConfig, setAlertConfig] = useState<{
        title: string;
        message?: string;
        icon?: 'success' | 'alert' | 'info';
        onConfirm?: () => void;
        showCancelButton?: boolean;
    } | null>(null);

    const avatarSrc = useMemo(() => String(user?.avatarUrl || '').trim(), [user?.avatarUrl]);
    const activePreset = getAvatarPreset(avatarSrc);
    const avatarSize = Math.min(ox(250), Math.round(windowWidth * 0.56));
    const displayName = user?.name || user?.handle || 'U';

    useEffect(() => {
        if (!visible) setShowPresets(false);
        if (visible) {
            setActiveFeedVideoPostId(null);
        }
    }, [visible]);

    const openAvatarCreator = () => {
        setActiveFeedVideoPostId(null);
        onClose();
        setTimeout(() => {
            if (onCreateAvatar) {
                onCreateAvatar();
                return;
            }
            if (rootNavigationRef.isReady()) {
                rootNavigationRef.navigate('AvatarCreator' as never);
            }
        }, 40);
    };

    const saveAvatarUrl = async (nextUrl: string | undefined) => {
        if (!user) return;
        if (isLaravelApiEnabled() && (nextUrl === undefined || isPersistableAvatarUrl(nextUrl))) {
            try {
                const apiUser = await updateAuthProfile({
                    avatar_url: isPersistableAvatarUrl(nextUrl) ? nextUrl : null,
                });
                const fields = mapLaravelUserToAppFields(apiUser as Record<string, unknown>);
                const resolved =
                    (fields.avatarUrl as string | undefined) ||
                    (isPersistableAvatarUrl(nextUrl) ? nextUrl : undefined);
                login({
                    ...(user as User),
                    ...fields,
                    avatarUrl: resolved,
                });
                if (user.handle && resolved) {
                    setAvatarForHandle(user.handle, resolved);
                }
                return;
            } catch (error) {
                console.error('Failed to persist profile avatar:', error);
                throw error;
            }
        }
        login({
            ...user,
            avatarUrl: nextUrl,
        } as User);
        if (user.handle && nextUrl) {
            setAvatarForHandle(user.handle, nextUrl);
        }
    };

    const handlePickImage = () => {
        ImagePicker.launchImageLibrary(
            {
                mediaType: 'photo',
                quality: 0.9,
                includeBase64: true,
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
                void applyAvatar(asset.uri, asset.type || 'image/jpeg', asset.fileName, asset.base64);
            }),
        );
    };

    const applyAvatar = async (
        uri: string,
        mimeType?: string,
        fileName?: string,
        base64?: string,
    ) => {
        if (!user) return;
        setBusy(true);
        try {
            let nextAvatarUrl = '';

            if (isLaravelApiEnabled()) {
                try {
                    let uploadUri = uri;
                    try {
                        const { compressImageForUploadNative } = await import('../utils/transcodeVideoForUploadNative');
                        const { AVATAR_IMAGE_MAX_EDGE } = await import('../utils/compressImageForUpload');
                        uploadUri = await compressImageForUploadNative(uri, { maxEdge: AVATAR_IMAGE_MAX_EDGE });
                    } catch {
                        // Upload the picker URI if compress is unavailable.
                    }
                    const upload = await uploadFileFromUri(
                        uploadUri,
                        'image/jpeg',
                        fileName || 'profile-avatar.jpg',
                    );
                    nextAvatarUrl = upload.fileUrl || upload.url || '';
                } catch {
                    // Fall through to local URI / data URL.
                }
            }

            if (!nextAvatarUrl && base64) {
                const prefix = mimeType?.includes('png') ? 'data:image/png;base64,' : 'data:image/jpeg;base64,';
                nextAvatarUrl = base64.startsWith('data:') ? base64 : `${prefix}${base64}`;
            }

            if (!nextAvatarUrl) {
                nextAvatarUrl = uri;
            }

            await saveAvatarUrl(nextAvatarUrl);
            onClose();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Could not update profile picture.';
            setAlertConfig({
                title: 'Update failed',
                message,
                icon: 'alert',
            });
        } finally {
            setBusy(false);
        }
    };

    const applyPreset = async (presetId: AvatarPresetId) => {
        if (!user) return;
        setBusy(true);
        setActiveFeedVideoPostId(null);
        try {
            await saveAvatarUrl(presetId);
            setShowPresets(false);
            onClose();
            setActiveFeedVideoPostId(null);
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Could not update profile picture.';
            setAlertConfig({
                title: 'Update failed',
                message,
                icon: 'alert',
            });
        } finally {
            setBusy(false);
        }
    };

    const handleRemove = () => {
        if (!avatarSrc) return;
        setAlertConfig({
            title: 'Remove photo?',
            message: 'Your profile will show your initials instead.',
            icon: 'alert',
            showCancelButton: true,
            onConfirm: () => {
                void saveAvatarUrl(undefined)
                    .then(() => {
                        setAlertConfig(null);
                        onClose();
                    })
                    .catch((err: unknown) => {
                        setAlertConfig({
                            title: 'Update failed',
                            message: err instanceof Error ? err.message : 'Could not remove profile picture.',
                            icon: 'alert',
                        });
                    });
            },
        });
    };

    return (
        <Modal
            visible={visible}
            animationType="fade"
            transparent
            statusBarTranslucent
            hardwareAccelerated
            onRequestClose={onClose}
        >
            {/* Solid dim on the root — child Pressable alone was not covering on Android. */}
            <View
                style={[
                    styles.overlay,
                    {
                        width: windowWidth,
                        minHeight: windowHeight,
                        paddingTop: Math.max(insets.top, 12) + 8,
                        paddingBottom: Math.max(insets.bottom, 24),
                    },
                ]}
            >
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={onClose}
                    accessibilityLabel="Dismiss"
                />

                <TouchableOpacity
                    style={styles.closeBtn}
                    onPress={onClose}
                    accessibilityLabel="Close"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                    <Icon name="close" size={22} color="#FFFFFF" />
                </TouchableOpacity>

                <View style={styles.body} pointerEvents="box-none">
                    <View
                        style={[
                            styles.avatarRing,
                            {
                                width: avatarSize,
                                height: avatarSize,
                                borderRadius: avatarSize / 2,
                            },
                        ]}
                    >
                        <Avatar
                            src={avatarSrc || undefined}
                            name={displayName}
                            size={avatarSize}
                            hideBorder
                            animate
                        />
                    </View>

                    <View style={styles.menuStack}>
                        <TouchableOpacity
                            style={[styles.menuBtn, busy && styles.menuBtnDisabled]}
                            onPress={handlePickImage}
                            disabled={busy}
                            accessibilityLabel="Change photo"
                        >
                            {busy ? (
                                <ActivityIndicator color="#FFFFFF" />
                            ) : (
                                <>
                                    <Icon name="images-outline" size={20} color="#FFFFFF" />
                                    <Text style={styles.menuBtnText}>Change photo</Text>
                                </>
                            )}
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.menuBtn, busy && styles.menuBtnDisabled]}
                            onPress={openAvatarCreator}
                            disabled={busy}
                            accessibilityLabel="Create avatar"
                        >
                            <Icon name="color-wand-outline" size={20} color="#FFFFFF" />
                            <Text style={styles.menuBtnText}>Create avatar</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.menuBtn, busy && styles.menuBtnDisabled]}
                            onPress={() => setShowPresets((v) => !v)}
                            disabled={busy}
                            accessibilityLabel="Animated presets"
                        >
                            <Icon name="sparkles-outline" size={20} color="#FFFFFF" />
                            <Text style={styles.menuBtnText}>Animated presets</Text>
                        </TouchableOpacity>

                        {showPresets ? (
                            <ScrollView
                                horizontal
                                nestedScrollEnabled
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.presetRow}
                            >
                                {AVATAR_PRESET_CATALOG.map((preset) => {
                                    const selected = activePreset?.id === preset.id;
                                    return (
                                        <TouchableOpacity
                                            key={preset.id}
                                            style={[styles.presetChip, selected && styles.presetChipOn]}
                                            onPress={() => void applyPreset(preset.id)}
                                            disabled={busy}
                                            accessibilityLabel={`Use ${preset.label}`}
                                        >
                                            <PlushBearPresetLoop preset={preset} size={72} animate />
                                            <Text style={styles.presetLabel}>{preset.label}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        ) : null}

                        <TouchableOpacity
                            style={[styles.removeBtn, (!avatarSrc || busy) && styles.menuBtnDisabled]}
                            onPress={handleRemove}
                            disabled={!avatarSrc || busy}
                            accessibilityLabel="Remove photo"
                        >
                            <Icon name="trash-outline" size={18} color="#FF453A" />
                            <Text style={styles.removeBtnText}>Remove photo</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>

            <GazetteerAlertSheet
                visible={alertConfig !== null}
                title={alertConfig?.title ?? ''}
                message={alertConfig?.message}
                icon={alertConfig?.icon ?? 'alert'}
                confirmButtonText={alertConfig?.showCancelButton ? 'Remove' : 'OK'}
                cancelButtonText="Cancel"
                showCancelButton={alertConfig?.showCancelButton ?? false}
                onConfirm={() => {
                    if (alertConfig?.onConfirm) {
                        alertConfig.onConfirm();
                        return;
                    }
                    setAlertConfig(null);
                }}
                onDismiss={() => setAlertConfig(null)}
            />
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.94)',
    },
    closeBtn: {
        alignSelf: 'flex-end',
        marginRight: 16,
        marginBottom: 12,
        zIndex: 5,
        elevation: 5,
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.14)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    body: {
        flex: 1,
        zIndex: 2,
        elevation: 2,
        alignItems: 'center',
        paddingHorizontal: 28,
        paddingTop: 12,
        gap: 28,
    },
    avatarRing: {
        overflow: 'hidden',
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.2)',
        backgroundColor: '#1F2937',
        alignItems: 'center',
        justifyContent: 'center',
    },
    menuStack: {
        width: '100%',
        maxWidth: 360,
        gap: 12,
    },
    menuBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        width: '100%',
        paddingHorizontal: 18,
        paddingVertical: 16,
        borderRadius: 18,
        backgroundColor: '#2A2A2E',
    },
    menuBtnDisabled: {
        opacity: 0.55,
    },
    menuBtnText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
    },
    presetRow: {
        gap: 12,
        paddingVertical: 4,
        paddingHorizontal: 4,
    },
    presetChip: {
        alignItems: 'center',
        gap: 8,
        padding: 8,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(17,24,39,0.85)',
        width: 96,
    },
    presetChipOn: {
        borderColor: 'rgba(253, 230, 138, 0.7)',
        backgroundColor: 'rgba(120, 53, 15, 0.35)',
    },
    presetLabel: {
        color: '#F3F4F6',
        fontSize: 11,
        fontWeight: '600',
        textAlign: 'center',
    },
    removeBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        width: '100%',
        paddingHorizontal: 18,
        paddingVertical: 16,
        borderRadius: 18,
        backgroundColor: 'rgba(42,42,46,0.55)',
        borderWidth: 1.5,
        borderColor: '#FF453A',
    },
    removeBtnText: {
        color: '#FF453A',
        fontSize: 16,
        fontWeight: '600',
    },
});
