import React from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    ScrollView,
    ActivityIndicator,
    } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import type { Post } from '../types';
import Clipboard from '@react-native-clipboard/clipboard';
import { buildShareablePostUrl } from '../utils/shareUrls';
import { useAuthOptional } from '../context/Auth';
import {
    fetchPlacePostStatus,
    savePostToPlaces,
    type PlaceListKind,
} from '../api/profilePlacePosts';
import { placeNameFromPost } from '../utils/postPlaceName';
import { UCL_TEXT_PRIMARY } from '../theme/gazetteerAmbientNative';
import Avatar from './Avatar.native';
import { getReclipDisplay } from '../utils/feedPostMeta';
import { getAvatarForHandle } from '../api/users';
import { getFollowState, getState } from '../api/posts';
import { useFollowState } from '../hooks/useFollowState';
import { hasPendingFollowRequest, isProfilePrivate } from '../api/privacy';

/** Same page canvas as Discover: black hero, soft violet at the bottom. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

const ROW_ICON = UCL_TEXT_PRIMARY;
const ROW_CHEVRON = 'rgba(255, 255, 255, 0.55)';
const ROW_DANGER = '#F43F5E';

export type PostOverflowMenuModalProps = {
    visible: boolean;
    post: Post | null;
    viewerUserId: string;
    viewerHandle?: string | null;
    isSaved: boolean;
    hasNotifications: boolean;
    onClose: () => void;
    /** Opens system/share sheet (parent may also increment share count). */
    onShare: () => void | Promise<void>;
    /** Opens collection picker (web SavePostModal parity). */
    onOpenSave?: () => void;
    /** Quick save / unsave via collections */
    onSaveToggle?: () => Promise<void>;
    onCreateGroup?: () => void;
    onInviteToGroup?: () => void;
    onShowQRCode?: () => void;
    onCopyLink?: () => Promise<void>;
    onReclip?: () => Promise<void>;
    onBoost?: () => void;
    onArchive?: () => Promise<void>;
    onToggleNotifications?: () => Promise<void>;
    onDelete?: () => Promise<void>;
    onEdit?: () => void;
    onUnfollow?: () => Promise<void>;
    /** Newsfeed-only: hides "Post options" header and renders a full-width white Follow CTA under the grabber. */
    feedSheetHeader?: boolean;
    /** Newsfeed-only: follow/unfollow toggle wired to the same handler as the feed card. */
    onToggleFollow?: () => Promise<void>;
    onMute?: () => Promise<void>;
    onHide?: () => void;
    onNotInterested?: () => void;
    isFollowing?: boolean;
    onReport?: () => Promise<void>;
    onBlock?: () => Promise<void>;
};

export default function PostOverflowMenuModal({
    visible,
    post,
    viewerHandle,
    isSaved,
    hasNotifications,
    onClose,
    onShare,
    onOpenSave,
    onSaveToggle,
    onCreateGroup,
    onInviteToGroup,
    onShowQRCode,
    onCopyLink,
    onReclip,
    onBoost,
    onArchive,
    onToggleNotifications,
    onDelete,
    onEdit,
    onUnfollow,
    feedSheetHeader = false,
    onToggleFollow,
    onMute,
    onHide,
    onNotInterested,
    isFollowing = false,
    onReport,
    onBlock,
}: PostOverflowMenuModalProps) {
    const [busy, setBusy] = React.useState(false);
    const [placesPickerOpen, setPlacesPickerOpen] = React.useState(false);
    const [savedPlaceList, setSavedPlaceList] = React.useState<PlaceListKind | null>(null);
    const auth = useAuthOptional();

    const isOwn =
        !!viewerHandle &&
        !!post?.userHandle &&
        post.userHandle.replace(/^@/, '').trim().toLowerCase() ===
            viewerHandle.replace(/^@/, '').trim().toLowerCase();
    const isReclip = !!post?.originalUserHandle;
    const isOwnOriginal =
        !!viewerHandle &&
        !!post?.originalUserHandle &&
        post.originalUserHandle.replace(/^@/, '').trim().toLowerCase() ===
            viewerHandle.replace(/^@/, '').trim().toLowerCase();
    const reclipDisplay = post ? getReclipDisplay(post, viewerHandle) : null;
    const authorHandle = String(
        reclipDisplay?.profileHandle || post?.userHandle || '',
    ).trim();
    const viewerMatchesAuthor =
        !!viewerHandle &&
        !!authorHandle &&
        authorHandle.replace(/^@/, '').trim().toLowerCase() ===
            viewerHandle.replace(/^@/, '').trim().toLowerCase();
    const isFollowingFromProps = Boolean(reclipDisplay?.authorFollowing ?? isFollowing);
    const serverRequested = post
        ? isReclip
            ? post.originalAuthorFollowRequested === true
            : post.isFollowRequested === true
        : false;
    const hasPendingRequestFromProps = Boolean(
        !viewerMatchesAuthor &&
            !isFollowingFromProps &&
            authorHandle &&
            (serverRequested ||
                (viewerHandle &&
                    isProfilePrivate(authorHandle) &&
                    hasPendingFollowRequest(viewerHandle, authorHandle))),
    );
    const { isFollowing: liveFollowing, hasPendingRequest } = useFollowState({
        userId: post && !isReclip ? post.user_id : undefined,
        handle: authorHandle,
        isFollowing: isFollowingFromProps,
        hasPendingRequest: hasPendingRequestFromProps,
    });
    const authViewerId = auth?.user?.id != null ? String(auth.user.id) : undefined;
    const storedFollowing =
        !!authViewerId &&
        !!authorHandle &&
        getFollowState(getState(authViewerId).follows, authorHandle);
    const effectiveFollowing = liveFollowing || storedFollowing;
    const authorAvatar = post
        ? isReclip
            ? post.originalUserAvatarUrl || getAvatarForHandle(authorHandle)
            : post.avatarUrl || getAvatarForHandle(authorHandle)
        : undefined;
    const authorName =
        String(reclipDisplay?.displayHandle || authorHandle || 'User')
            .replace(/^@/, '')
            .split('@')[0] || 'User';
    const followCtaLabel = effectiveFollowing
        ? 'Following'
        : hasPendingRequest
          ? 'Requested'
          : 'Follow';
    const showFeedFollowCta =
        feedSheetHeader &&
        !placesPickerOpen &&
        !isOwn &&
        !viewerMatchesAuthor &&
        !!onToggleFollow;

    const run = async (fn?: () => void | Promise<void>) => {
        if (!fn || busy) return;
        setBusy(true);
        try {
            await fn();
        } finally {
            setBusy(false);
        }
    };

    const copyLink = async () => {
        if (!post) return;
        if (onCopyLink) {
            await onCopyLink();
            return;
        }
        try {
            await Clipboard.setString(buildShareablePostUrl(post));
            gazetteerAlert('Link copied', 'Post link copied to clipboard.');
        } catch {
            gazetteerAlert('Could not copy', 'Please try again.');
        }
    };

    React.useEffect(() => {
        if (!visible || !post || !isOwn) {
            setPlacesPickerOpen(false);
            setSavedPlaceList(null);
            return;
        }
        let cancelled = false;
        void fetchPlacePostStatus(post.id)
            .then((status) => {
                if (!cancelled) setSavedPlaceList(status.saved ? status.list : null);
            })
            .catch(() => {
                if (!cancelled) setSavedPlaceList(null);
            });
        return () => {
            cancelled = true;
        };
    }, [visible, post, isOwn]);

    const openSaveToPlaces = () => {
        if (!post) return;
        if (!placeNameFromPost(post)) {
            gazetteerAlert('No location', 'Add a location to this post before saving it to Places.');
            return;
        }
        setPlacesPickerOpen(true);
    };

    const saveToPlacesList = async (list: PlaceListKind) => {
        if (!post || !auth?.user) return;
        setBusy(true);
        try {
            const result = await savePostToPlaces({ post, user: auth.user, list });
            setSavedPlaceList(result.saved ? result.list : null);
            auth.login({
                ...auth.user,
                placesTraveled: result.places_traveled,
                favouritePlaces: result.favourite_places,
                placeCovers: result.place_covers,
            });
            setPlacesPickerOpen(false);
            onClose();
        } catch (error) {
            const detail = error instanceof Error && error.message ? error.message : 'Please try again.';
            gazetteerAlert('Could not save to Places', detail);
        } finally {
            setBusy(false);
        }
    };

    if (!visible || !post) return null;

    const Row = ({
        icon,
        label,
        onPress,
        danger,
        disabled,
    }: {
        icon: string;
        label: string;
        onPress: () => void;
        danger?: boolean;
        disabled?: boolean;
    }) => (
        <TouchableOpacity
            style={[styles.row, disabled && styles.rowDisabled]}
            onPress={onPress}
            disabled={disabled || busy}
        >
            <Icon name={icon} size={22} color={danger ? ROW_DANGER : ROW_ICON} />
            <Text style={[styles.rowLabel, danger && styles.rowLabelDanger]}>{label}</Text>
            <Icon name="chevron-forward" size={18} color={ROW_CHEVRON} />
        </TouchableOpacity>
    );

    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            statusBarTranslucent
            presentationStyle="overFullScreen"
            hardwareAccelerated
            onRequestClose={onClose}
        >
            <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
                <TouchableOpacity activeOpacity={1} style={styles.sheet} onPress={(e) => e.stopPropagation()}>
                    <LinearGradient
                        colors={[...DISCOVER_CANVAS_COLORS]}
                        locations={[...DISCOVER_CANVAS_LOCATIONS]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={styles.sheetCanvas}
                    >
                    <View style={styles.grabber} />
                    {placesPickerOpen ? (
                        <Text style={styles.title}>Save to Places</Text>
                    ) : !feedSheetHeader ? (
                        <Text style={styles.title}>Post options</Text>
                    ) : null}
                    {showFeedFollowCta ? (
                        <TouchableOpacity
                            style={[styles.feedFollowCta, busy && styles.rowDisabled]}
                            activeOpacity={0.85}
                            disabled={busy}
                            onPress={() => run(onToggleFollow)}
                            accessibilityRole="button"
                            accessibilityLabel={`${followCtaLabel} ${authorName}`}
                        >
                            <Avatar src={authorAvatar} name={authorName} size={28} hideBorder />
                            <Text style={styles.feedFollowCtaText}>{followCtaLabel}</Text>
                        </TouchableOpacity>
                    ) : null}
                    {busy ? (
                        <ActivityIndicator color={UCL_TEXT_PRIMARY} style={{ marginVertical: 12 }} />
                    ) : null}
                    <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
                        {placesPickerOpen ? (
                            <>
                                <Row
                                    icon={savedPlaceList === 'traveled' ? 'location' : 'location-outline'}
                                    label={savedPlaceList === 'traveled' ? 'Traveled · Saved' : 'Traveled'}
                                    onPress={() => void saveToPlacesList('traveled')}
                                />
                                <Row
                                    icon={savedPlaceList === 'favourites' ? 'heart' : 'heart-outline'}
                                    label={savedPlaceList === 'favourites' ? 'Favourites · Saved' : 'Favourites'}
                                    onPress={() => void saveToPlacesList('favourites')}
                                />
                                <TouchableOpacity
                                    style={styles.cancelBtn}
                                    onPress={() => setPlacesPickerOpen(false)}
                                >
                                    <Text style={styles.cancelText}>Back</Text>
                                </TouchableOpacity>
                            </>
                        ) : (
                        <>
                        {isOwn && onCreateGroup ? (
                            <Row
                                icon="people-outline"
                                label="Create group"
                                onPress={() => {
                                    onCreateGroup();
                                    onClose();
                                }}
                            />
                        ) : null}

                        <Row icon="link-outline" label="Copy link" onPress={() => run(async () => { await copyLink(); onClose(); })} />

                        {isOwn ? (
                            <Row
                                icon={savedPlaceList ? 'location' : 'location-outline'}
                                label={
                                    savedPlaceList === 'favourites'
                                        ? 'Saved to Favourites'
                                        : savedPlaceList === 'traveled'
                                          ? 'Saved to Traveled'
                                          : 'Save to Places'
                                }
                                onPress={openSaveToPlaces}
                            />
                        ) : null}

                        <Row
                            icon={isSaved ? 'bookmark' : 'bookmark-outline'}
                            label={isSaved ? 'Unsave' : 'Save'}
                            onPress={() =>
                                run(async () => {
                                    if (onOpenSave) {
                                        onOpenSave();
                                        onClose();
                                    } else if (onSaveToggle) {
                                        await onSaveToggle();
                                        onClose();
                                    }
                                })
                            }
                        />

                        <Row
                            icon="share-social-outline"
                            label="Share"
                            onPress={() =>
                                run(async () => {
                                    await onShare();
                                    onClose();
                                })
                            }
                        />

                        {isOwn && !isReclip && onEdit ? (
                            <Row icon="create-outline" label="Edit" onPress={() => { onEdit(); onClose(); }} />
                        ) : null}

                        {isOwn && !isReclip && onBoost ? (
                            <Row icon="flash-outline" label="Boost" onPress={() => { onBoost(); onClose(); }} />
                        ) : null}

                        {isOwn && !isReclip && onArchive ? (
                            <Row
                                icon="archive-outline"
                                label="Archive"
                                onPress={() =>
                                    run(async () => {
                                        await onArchive();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        {isOwn && !isReclip && onToggleNotifications ? (
                            <Row
                                icon={hasNotifications ? 'notifications-off-outline' : 'notifications-outline'}
                                label={
                                    hasNotifications ? 'Turn off post notifications' : 'Turn on post notifications'
                                }
                                onPress={() =>
                                    run(async () => {
                                        await onToggleNotifications();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        {!isOwn && onInviteToGroup ? (
                            <Row
                                icon="person-add-outline"
                                label="Invite to a group"
                                onPress={() => {
                                    onInviteToGroup();
                                    onClose();
                                }}
                            />
                        ) : null}

                        {!isOwn && onShowQRCode ? (
                            <Row
                                icon="qr-code-outline"
                                label="QR code"
                                onPress={() => {
                                    onShowQRCode();
                                }}
                            />
                        ) : null}

                        {!isOwn && !isOwnOriginal && onReclip ? (
                            <Row
                                icon="repeat-outline"
                                label={post.userReclipped ? 'Undo reclip' : 'Reclip'}
                                onPress={() =>
                                    run(async () => {
                                        await onReclip();
                                        onClose();
                                    })
                                }
                                disabled={post.userHandle === viewerHandle}
                            />
                        ) : null}

                        {!isOwn && isFollowing && onUnfollow ? (
                            <Row
                                icon="person-remove-outline"
                                label={`Unfollow ${post.userHandle.split('@')[0]}`}
                                onPress={() =>
                                    run(async () => {
                                        await onUnfollow();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        {!isOwn && onMute ? (
                            <Row
                                icon="volume-mute-outline"
                                label={`Mute ${post.userHandle.split('@')[0]}`}
                                onPress={() =>
                                    run(async () => {
                                        await onMute();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        {!isOwn && onHide ? (
                            <Row
                                icon="eye-off-outline"
                                label="Hide"
                                onPress={() => {
                                    onHide();
                                    onClose();
                                }}
                            />
                        ) : null}

                        {!isOwn && onNotInterested ? (
                            <Row
                                icon="information-circle-outline"
                                label="Not interested"
                                onPress={() => {
                                    onNotInterested();
                                    onClose();
                                }}
                            />
                        ) : null}

                        {!isOwn && onReport ? (
                            <Row
                                icon="flag-outline"
                                label="Report"
                                onPress={() =>
                                    run(async () => {
                                        await onReport();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        {!isOwn && onBlock ? (
                            <Row
                                icon="ban-outline"
                                label="Block user"
                                danger
                                onPress={() =>
                                    run(async () => {
                                        await onBlock();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        {isOwn && !isReclip && onDelete ? (
                            <Row
                                icon="trash-outline"
                                label="Delete post"
                                danger
                                onPress={() =>
                                    run(async () => {
                                        await onDelete();
                                        onClose();
                                    })
                                }
                            />
                        ) : null}

                        <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
                            <Text style={styles.cancelText}>Cancel</Text>
                        </TouchableOpacity>
                        </>
                        )}
                    </ScrollView>
                    </LinearGradient>
                </TouchableOpacity>
            </TouchableOpacity>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        justifyContent: 'flex-end',
        zIndex: 9999,
        elevation: 9999,
    },
    sheet: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        paddingBottom: 28,
        maxHeight: '72%',
        borderTopWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.15)',
        overflow: 'hidden',
    },
    sheetCanvas: {
        backgroundColor: '#000000',
        overflow: 'hidden',
    },
    grabber: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255, 255, 255, 0.35)',
        marginTop: 10,
        marginBottom: 8,
    },
    title: {
        color: UCL_TEXT_PRIMARY,
        fontSize: 16,
        fontWeight: '600',
        paddingHorizontal: 20,
        paddingBottom: 8,
    },
    feedFollowCta: {
        marginHorizontal: 16,
        marginTop: 4,
        marginBottom: 8,
        height: 50,
        borderRadius: 13,
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        paddingHorizontal: 16,
    },
    feedFollowCtaText: {
        color: '#000000',
        fontSize: 16,
        fontWeight: '700',
        includeFontPadding: false,
    },
    scroll: {
        paddingHorizontal: 8,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 14,
        paddingHorizontal: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255, 255, 255, 0.12)',
        backgroundColor: 'transparent',
    },
    rowDisabled: {
        opacity: 0.35,
    },
    rowLabel: {
        flex: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: 16,
        fontWeight: '500',
    },
    rowLabelDanger: {
        color: ROW_DANGER,
    },
    cancelBtn: {
        marginTop: 12,
        paddingVertical: 14,
        alignItems: 'center',
    },
    cancelText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
    },
});
