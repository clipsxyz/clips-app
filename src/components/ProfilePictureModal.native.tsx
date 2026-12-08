import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import * as ImagePicker from 'react-native-image-picker';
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

type Props = {
    visible: boolean;
    onClose: () => void;
    /** Opens Avatar & Badge Creator (Option A). */
    onCreateAvatar?: () => void;
};

/** Web ProfilePage profile-picture modal parity — preview, change, remove + create. */
export default function ProfilePictureModal({ visible, onClose, onCreateAvatar }: Props) {
    const { user, login } = useAuth();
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

    useEffect(() => {
        if (!visible) setShowPresets(false);
        if (visible) {
            // Feed stays mounted under Passport; kill ExoPlayer before avatar edits re-render it.
            setActiveFeedVideoPostId(null);
        }
    }, [visible]);

    const openAvatarCreator = () => {
        setActiveFeedVideoPostId(null);
        onClose();
        // Defer so the modal dismisses before the creator pushes.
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
        // Persist to the backend first so /auth/me can't revert the avatar on the
        // next launch. Removal (undefined) clears the stored URL server-side.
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
            // Auth login() re-renders the mounted feed under Passport — keep ExoPlayer dead.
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
        if (!user?.avatarUrl) return;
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

    if (!user) return null;

    const displayName = user.name || user.handle || 'U';

    return (
        <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
            <View style={styles.overlay}>
                <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
                <View style={styles.centerWrap}>
                    <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityLabel="Close">
                        <Icon name="close" size={24} color="#FFFFFF" />
                    </TouchableOpacity>

                    <View style={styles.avatarRing}>
                        <Avatar
                            src={avatarSrc || undefined}
                            name={displayName}
                            size={AVATAR_SIZE}
                            hideBorder
                            animate
                        />
                    </View>

                    <TouchableOpacity
                        style={[styles.createBtn, busy && styles.changeBtnDisabled]}
                        onPress={openAvatarCreator}
                        disabled={busy}
                    >
                        <Icon name="color-wand-outline" size={22} color="#F5D0FE" />
                        <Text style={styles.createBtnText}>Create avatar</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.presetsBtn, busy && styles.changeBtnDisabled]}
                        onPress={() => setShowPresets((v) => !v)}
                        disabled={busy}
                    >
                        <Icon name="sparkles-outline" size={22} color="#FDE68A" />
                        <Text style={styles.presetsBtnText}>Animated presets</Text>
                    </TouchableOpacity>

                    {showPresets ? (
                        <ScrollView
                            horizontal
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
                        style={[styles.changeBtn, busy && styles.changeBtnDisabled]}
                        onPress={handlePickImage}
                        disabled={busy}
                    >
                        {busy ? (
                            <ActivityIndicator color="#FFFFFF" />
                        ) : (
                            <>
                                <Icon name="images-outline" size={22} color="#F3F4F6" />
                                <Text style={styles.changeBtnText}>Change photo</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    {avatarSrc ? (
                        <TouchableOpacity style={styles.removeBtn} onPress={handleRemove} disabled={busy}>
                            <Text style={styles.removeBtnText}>Remove photo</Text>
                        </TouchableOpacity>
                    ) : null}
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

const AVATAR_SIZE = 192;

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.82)',
    },
    centerWrap: {
        width: '100%',
        maxWidth: 320,
        alignItems: 'center',
        gap: 16,
    },
    closeBtn: {
        position: 'absolute',
        top: -8,
        right: 0,
        padding: 8,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.12)',
        zIndex: 2,
    },
    avatarRing: {
        width: AVATAR_SIZE,
        height: AVATAR_SIZE,
        borderRadius: AVATAR_SIZE / 2,
        overflow: 'hidden',
        borderWidth: 4,
        borderColor: '#374151',
        backgroundColor: '#1F2937',
        alignItems: 'center',
        justifyContent: 'center',
    },
    changeBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 999,
        backgroundColor: '#111827',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        minWidth: 140,
        justifyContent: 'center',
    },
    changeBtnDisabled: {
        opacity: 0.7,
    },
    changeBtnText: {
        color: '#F3F4F6',
        fontSize: 14,
        fontWeight: '600',
    },
    createBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 999,
        backgroundColor: 'rgba(124, 58, 237, 0.35)',
        borderWidth: 1,
        borderColor: 'rgba(216, 180, 254, 0.45)',
        minWidth: 140,
        justifyContent: 'center',
    },
    createBtnText: {
        color: '#F5D0FE',
        fontSize: 14,
        fontWeight: '700',
    },
    presetsBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 999,
        backgroundColor: 'rgba(120, 53, 15, 0.45)',
        borderWidth: 1,
        borderColor: 'rgba(253, 230, 138, 0.4)',
        minWidth: 140,
        justifyContent: 'center',
    },
    presetsBtnText: {
        color: '#FDE68A',
        fontSize: 14,
        fontWeight: '700',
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
        paddingVertical: 8,
    },
    removeBtnText: {
        color: '#F87171',
        fontSize: 14,
        fontWeight: '600',
    },
});
