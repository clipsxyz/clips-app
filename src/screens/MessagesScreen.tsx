import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TextInput,
    TouchableOpacity,
    Image,
    KeyboardAvoidingView,
    Keyboard,
    Modal,
    Platform,
    ActivityIndicator,
    useWindowDimensions,
    Animated,
    PanResponder,
    Linking,
    PermissionsAndroid,
    ScrollView,
    DeviceEventEmitter,
    type ViewToken,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import { navigateMainTab } from '../navigation/mainTabs';
import { launchImageLibrary } from 'react-native-image-picker';
import { trackPickerCallback } from '../utils/discoverReentryGuard';
import { pickFromFullGallery } from '../utils/pickDeviceMediaNative';
import CreateCameraSheet, { type CameraCaptureMode } from '../components/CreateCameraSheet.native';
import { ensureGalleryMediaPermission, requestInAppCameraAccess } from '../utils/galleryMediaPermissionsNative';
import {
    listDmRecentMedia,
    materializeDmFile,
    pickDmDocument,
    type DmRecentFile,
} from '../utils/dmDeviceFilesNative';
import Clipboard from '@react-native-clipboard/clipboard';
import AudioRecorderPlayer from 'react-native-audio-recorder-player';
import { useAuth } from '../context/Auth';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import {
    collapseStoryPostCopies,
    dedupeChatMessages,
    isSameChatMessage,
    upsertChatMessage,
} from '../utils/dedupeChatMessages';
import { formatDmPresenceLabel } from '../utils/dmThreadStatus';
import { peerHandleFromConversationId } from '../utils/pushNotificationNavigationNative';
import {
    fetchConversationMessagesPage,
    fetchGroupThreadMessagesPage,
    appendMessage,
    appendGroupChatMessage,
    listConversations,
    markConversationRead,
    markGroupConversationReadById,
    editMessage,
    muteConversation,
    unmuteConversation,
    isConversationMuted,
    blockUser,
    unblockUser,
    isUserBlocked,
    deleteConversation,
    deleteChatMessage,
    toggleMessageReaction,
    type ChatMessage,
} from '../api/messages';
import {
    chatGroupApiError,
    createChatGroup,
    deleteChatGroup,
    fetchChatGroupMembers,
    fetchMyChatGroups,
    inviteUserToChatGroup,
    isChatGroupAdmin,
    leaveChatGroup,
    removeChatGroupMember,
    renameChatGroup,
    setChatGroupMemberRole,
    updateChatGroupAvatar,
    type ChatGroupMemberRow,
} from '../api/chatGroups';
import { connectSocket, joinGroupChat, leaveGroupChat } from '../services/socketio';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { uploadFileFromUri } from '../utils/uploadFileNative';
import { getAvatarForHandle } from '../api/users';
import { getFollowedUsers, getState, getFollowState, loadSharedPost } from '../api/posts';
import { fetchUserProfile } from '../api/client';
import { parsePlacesFromBio } from '../utils/suggestedPlaces';
import { writePendingLocationFeed } from '../utils/pendingLocationNative';
import ProfilePlacesCardSheet from '../components/ProfilePlacesCardSheet.native';
import {
    extractSharedPostRef,
    sharedPostRefKey,
    type SharedPostRef,
} from '../utils/extractPostId';
import { DmCompactMediaCard, DmSharedPostCard, DmSharedPostPreviewCard } from '../components/DmSharedPostCard.native';
import { hasPendingFollowRequest } from '../api/privacy';
import { followOrRequest } from '../utils/followOrRequest';
import type { Post } from '../types';
import { unifiedSearch } from '../api/search';
import { timeAgo } from '../utils/timeAgo';
import {
    groupSenderColor,
    groupSenderLabel,
    isGroupCreatorOutgoingRunStart,
    isGroupSenderRunStart,
    isIncomingSenderRunEnd,
} from '../utils/groupThreadSender';
import { accountTypeShownForHandle } from '../utils/verifiedBadge';
import Avatar from '../components/Avatar';
import VerifiedBadge from '../components/VerifiedBadge.native';
import InboxComposeSheet, { type ComposeSuggestedUser } from '../components/InboxComposeSheet.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import PassportSheetCanvas from '../components/PassportSheetCanvas.native';
import {
    UCL_CANVAS_NAVY,
    UCL_SHEET_BORDER,
    UCL_SHEET_SURFACE,
    UCL_TEXT_PLACEHOLDER,
    UCL_TEXT_PRIMARY,
} from '../theme/gazetteerAmbientNative';
import GazetteerMenuSheet, { type GazetteerMenuOption } from '../components/GazetteerMenuSheet.native';
import DmMessageActionsSheet, { type DmMessageAction } from '../components/DmMessageActionsSheet.native';
import DmReactionFlyOverlay, {
    type ReactionFlyTarget,
} from '../components/DmReactionFlyOverlay.native';
import DmMessagePressable from '../components/DmMessagePressable.native';
import DmSharedStoryCard from '../components/DmSharedStoryCard.native';
import { storyShareFromMessageText } from '../utils/dmStoryShare';
import IMessageDmBubbleShell from '../components/IMessageDmBubbleShell.native';
import {
    DM_RECEIVED,
    DM_SENT_BRASS,
    DM_SENT_PASSPORT,
    dmSentBubbleColor,
    dmSentBubbleGradient,
    getDmSentBubblePreference,
    setDmSentBubblePreference,
    type DmSentBubbleStyle,
} from '../constants/dmImessageTheme.native';
import {
    STORY_GRADIENT_RING_COLORS,
    STORY_GRADIENT_RING_END,
    STORY_GRADIENT_RING_START,
} from '../utils/storyRingNative';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import { siblingJpegFromVideoUrl } from '../utils/postMedia';
import { toFileUri } from '../utils/ffmpegNative';
import { ox } from '../constants/nativeOpticalScale';
import {
    DM_MEDIA_ASPECT_RATIO,
    DM_MEDIA_MAX_WIDTH,
    DM_MEDIA_RADIUS,
    dmMediaCardWidth,
} from '../constants/dmMedia.native';
import { setScenesLaunchPayload } from '../utils/scenesLaunchNative';

/** Laravel `image_url` is `nullable|url|max:500` — never send file://, content://, or data: URLs. */
function isPublicMessageImageUrl(url: string): boolean {
    const trimmed = String(url || '').trim();
    return /^https?:\/\//i.test(trimmed) && trimmed.length <= 500;
}

const DM_CAMERA_VIDEO_SEC = 15;

/** Same page canvas as Discover: black hero, soft violet at the bottom. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

type DmComposeDraft = {
    imageUrl: string;
    caption: string;
    mime?: string;
    fileName?: string;
    previewUri?: string;
    isVideo?: boolean;
};

function dmMediaIsVideo(mime?: string, name?: string, uri?: string): boolean {
    const hint = `${mime || ''} ${name || ''} ${uri || ''}`.toLowerCase();
    return hint.includes('video/') || /\.(mp4|mov|m4v|webm|3gp)(\?|#|$)/i.test(hint);
}

function dmMediaIsVisual(mime?: string, name?: string, uri?: string): boolean {
    const hint = `${mime || ''} ${name || ''} ${uri || ''}`.toLowerCase();
    return hint.includes('image/') || dmMediaIsVideo(mime, name, uri) || /\.(jpe?g|png|gif|webp)(\?|#|$)/i.test(hint);
}

async function resolveDmPreviewUri(uri: string, isVideo: boolean): Promise<string | undefined> {
    const fileUri = toFileUri(String(uri || '').trim());
    if (!fileUri) return undefined;
    if (!isVideo) return fileUri;
    try {
        const mod = await import('react-native-compressor');
        const stripped = fileUri.replace(/^file:\/\//, '');
        const frame = await mod
            .createVideoThumbnail(fileUri, { quality: 0.7 })
            .catch(() => mod.createVideoThumbnail(stripped, { quality: 0.7 }));
        const path = typeof frame?.path === 'string' ? frame.path.trim() : '';
        if (path) return path.startsWith('file://') ? path : `file://${path}`;
    } catch (err) {
        console.warn('DM preview thumbnail failed', err);
    }
    return siblingJpegFromVideoUrl(fileUri) || undefined;
}

function cameraClipSeconds(raw: unknown): number {
    const n = Number(raw || 0);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n > 1000 ? n / 1000 : n;
}

function formatRecentClip(durationMs: number): string {
    const total = Math.max(0, Math.round(durationMs / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

async function hostDmImageUrl(localUrl: string, hint?: { mime?: string; fileName?: string }): Promise<string> {
    const trimmed = String(localUrl || '').trim();
    if (!trimmed) {
        throw new Error('Nothing to send.');
    }
    if (isPublicMessageImageUrl(trimmed) && !/^(file|content|ph|blob):/i.test(trimmed) && !trimmed.startsWith('data:')) {
        return trimmed;
    }
    if (!isLaravelApiEnabled()) {
        return trimmed;
    }
    if (trimmed.startsWith('data:')) {
        throw new Error('Could not upload this file. Pick it again.');
    }
    const isVideo = dmMediaIsVideo(hint?.mime, hint?.fileName, trimmed);
    let uploadUri = trimmed;
    if (!isVideo) {
        try {
            const { compressImageForUploadNative } = await import('../utils/transcodeVideoForUploadNative');
            uploadUri = await compressImageForUploadNative(trimmed, { maxEdge: 1080 });
        } catch {
            // Keep the original still if compress is unavailable.
        }
    }
    const upload = await uploadFileFromUri(
        uploadUri,
        isVideo ? 'video/mp4' : 'image/jpeg',
        isVideo
            ? hint?.fileName && /\.(mp4|mov|m4v|webm)$/i.test(hint.fileName)
                ? hint.fileName
                : `dm-${Date.now()}.mp4`
            : hint?.fileName && /\.(jpe?g|png|gif|webp)$/i.test(hint.fileName)
              ? hint.fileName
              : `dm-${Date.now()}.jpg`,
    );
    const hosted = String(upload.fileUrl || upload.url || '').trim();
    if (!isPublicMessageImageUrl(hosted)) {
        throw new Error('Upload did not return a public file URL.');
    }
    return hosted;
}

function sameDmHandle(a?: string | null, b?: string | null): boolean {
    return (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
}

/** Derive a shareable post reference from a DM message (explicit id or share URL). */
function getMessageSharedRef(msg: ChatMessage): SharedPostRef | null {
    // Structured linkage first (persisted source_post_id): the message text may be
    // a user caption with no parseable link in it at all.
    if (msg.sourcePostId) return { postId: msg.sourcePostId };
    if (msg.postId) return { postId: msg.postId };
    if (msg.text) return extractSharedPostRef(msg.text);
    return null;
}

/** Normalized quoted-reply data rendered inside bubbles and the composer strip. */
type DmReplyPreview = {
    senderHandle: string;
    text: string;
    /** Canonical thumbnail/poster URI (kept in sync with `imageUrl`). */
    thumbUrl?: string;
    imageUrl?: string;
    isVideo: boolean;
};

/** First non-empty string in a candidate list, or undefined. */
function firstThumbCandidate(...values: Array<string | null | undefined>): string | undefined {
    for (const v of values) {
        if (typeof v === 'string' && v.trim().length > 0) return v;
    }
    return undefined;
}

/**
 * Resolve a thumbnail/poster for a parent message, checking EVERY source:
 * the message's own media fields (camel + snake/loose variants), then the
 * shared post's poster/thumbnail/media fields and its first slide.
 * A video file URL is never returned as the image URI — for videos the
 * poster/thumbnail wins, and `isVideo` tells the card to overlay a badge.
 */
function resolveReplyThumb(
    msg: ChatMessage | undefined,
    sharedPosts: Record<string, Post>,
): { thumbUrl?: string; imageUrl?: string; isVideo: boolean } {
    if (!msg) return { thumbUrl: undefined, isVideo: false };
    const loose = msg as unknown as Record<string, unknown>;
    const ref = getMessageSharedRef(msg);
    const post = ref ? sharedPosts[sharedPostRefKey(ref)] : undefined;
    const loosePost = post as unknown as Record<string, any> | undefined;
    const item = post?.mediaItems?.[0];
    const slide = loosePost?.slides?.[0];

    const candidates = [
        msg.imageUrl,
        siblingJpegFromVideoUrl(msg.imageUrl),
        loose.thumbUrl as string | undefined,
        loose.thumbnailUrl as string | undefined,
        loose.thumbnail_url as string | undefined,
        post?.videoPosterUrl,
        post?.thumbnailUrl,
        loosePost?.thumbnail_url as string | undefined,
        loosePost?.thumbnailUrl as string | undefined,
        item?.posterUrl,
        item?.thumbnailUrl,
        item?.thumbnail_url,
        slide?.posterUrl as string | undefined,
        slide?.thumbnailUrl as string | undefined,
        slide?.thumbnail_url as string | undefined,
        // Media URLs are usable only when they point at an image (checked below).
        msg.imageUrl,
        loose.mediaUrl as string | undefined,
        loose.media_url as string | undefined,
        post?.mediaUrl,
        loosePost?.media_url as string | undefined,
        item?.url,
        slide?.url as string | undefined,
    ];
    const isVideo =
        post?.mediaType === 'video' ||
        item?.type === 'video' ||
        slide?.type === 'video' ||
        candidates.some((c) => isVideoUrlString(c ?? undefined));

    // Prefer the first candidate that can actually render in an <Image>;
    // video URLs are skipped so a poster further down the list can win.
    const thumbUrl = candidates
        .map((c) => firstThumbCandidate(c))
        .find((c): c is string => !!c && !isVideoUrlString(c));
    return { thumbUrl, imageUrl: thumbUrl, isVideo };
}

/** Thumbnail/poster for a resolved shared post (poster → thumbnail → first slide). */
function thumbFromPost(post: Post | undefined): { thumbUrl?: string; isVideo: boolean } {
    if (!post) return { thumbUrl: undefined, isVideo: false };
    const loosePost = post as unknown as Record<string, any>;
    const item = post.mediaItems?.[0];
    const slide = loosePost.slides?.[0];
    const candidates = [
        post.videoPosterUrl,
        post.thumbnailUrl,
        loosePost.thumbnail_url as string | undefined,
        item?.posterUrl,
        item?.thumbnailUrl,
        item?.thumbnail_url,
        slide?.posterUrl as string | undefined,
        slide?.thumbnailUrl as string | undefined,
        slide?.thumbnail_url as string | undefined,
        post.mediaUrl,
        siblingJpegFromVideoUrl(post.mediaUrl),
        loosePost.media_url as string | undefined,
        item?.url,
        siblingJpegFromVideoUrl(item?.url),
        slide?.url as string | undefined,
    ];
    const isVideo =
        post.mediaType === 'video' ||
        item?.type === 'video' ||
        slide?.type === 'video' ||
        candidates.some((c) => isVideoUrlString(c ?? undefined));
    const thumbUrl = candidates.find(
        (c): c is string => typeof c === 'string' && c.trim().length > 0 && !isVideoUrlString(c),
    );
    return { thumbUrl, isVideo };
}

/** Compact snippet label for a quoted reply (prefers media label over raw share URLs). */
function replySnippetLabel(text: string, thumbUrl: string | undefined, isVideo: boolean): string {
    const trimmed = text.trim();
    if (thumbUrl && (!trimmed || /^https?:\/\//i.test(trimmed))) {
        return isVideo ? 'Video' : 'Photo';
    }
    return trimmed || 'Message';
}

function isVideoUrlString(url?: string): boolean {
    if (!url) return false;
    const trimmed = url.trim();
    return /^data:video\//i.test(trimmed) || /\.(mp4|webm|m4v|mov)(\?|#|$)/i.test(trimmed);
}

/** Build the quoted preview for a reply message, enriching from the parent when the payload is thin. */
function resolveReplyPreview(
    item: ChatMessage,
    messagesById: Map<string, ChatMessage>,
    sharedPosts: Record<string, Post>,
): DmReplyPreview | null {
    const replyTo = item.replyTo;
    const rawReplyId =
        replyTo?.messageId ||
        ((item as { reply_to_message_id?: string | null }).reply_to_message_id ?? undefined);
    if (!replyTo && !rawReplyId) return null;
    const parent = rawReplyId ? messagesById.get(rawReplyId) : undefined;
    const fromParent = resolveReplyThumb(parent, sharedPosts);
    // The stored payload may carry the media URL under either key; a raw video
    // URL there is not renderable, so fall through to the parent's poster.
    const payloadThumb = firstThumbCandidate(replyTo?.imageUrl, replyTo?.thumbUrl);
    const payloadStill =
        payloadThumb && isVideoUrlString(payloadThumb)
            ? siblingJpegFromVideoUrl(payloadThumb)
            : payloadThumb;
    // Last resort: the parent row may be outside the loaded page, but the
    // server-rehydrated quote text for a shared-post parent IS the share URL —
    // resolve the post from it directly.
    const refFromQuoteText =
        !payloadStill && !fromParent.thumbUrl && replyTo?.text
            ? extractSharedPostRef(replyTo.text)
            : null;
    const fromQuotePost = thumbFromPost(
        refFromQuoteText ? sharedPosts[sharedPostRefKey(refFromQuoteText)] : undefined,
    );
    const thumbUrl =
        payloadStill && !isVideoUrlString(payloadStill)
            ? payloadStill
            : (fromParent.thumbUrl ?? fromQuotePost.thumbUrl);
    const isVideo =
        replyTo?.mediaType === 'video' ||
        fromParent.isVideo ||
        fromQuotePost.isVideo ||
        isVideoUrlString(payloadThumb) ||
        isVideoUrlString(thumbUrl);
    return {
        senderHandle: replyTo?.senderHandle || parent?.senderHandle || '',
        text: replySnippetLabel(replyTo?.text || parent?.text || '', thumbUrl, isVideo),
        thumbUrl,
        imageUrl: thumbUrl,
        isVideo,
    };
}

/** Build the quoted preview for a message being replied to from the composer. */
function previewFromMessage(msg: ChatMessage, sharedPosts: Record<string, Post>): DmReplyPreview {
    const { thumbUrl, imageUrl, isVideo } = resolveReplyThumb(msg, sharedPosts);
    return {
        senderHandle: msg.senderHandle || '',
        text: replySnippetLabel(msg.text || '', thumbUrl, isVideo),
        thumbUrl,
        imageUrl,
        isVideo,
    };
}

function quoteStillUri(preview: DmReplyPreview): string | undefined {
    const raw = (preview.imageUrl || preview.thumbUrl || '').trim();
    if (!raw) return undefined;
    if (isVideoUrlString(raw)) return siblingJpegFromVideoUrl(raw);
    return raw;
}

/**
 * Slim quoted reply shared by thread bubbles and the composer strip:
 * thin left accent, compact author line, 2-line snippet, optional small thumb.
 */
function DmQuotedReply({
    preview,
    variant = 'bubble',
}: {
    preview: DmReplyPreview;
    variant?: 'bubble' | 'composer';
}) {
    const isComposer = variant === 'composer';
    const stillUri = quoteStillUri(preview);
    const hasMedia = Boolean(stillUri) || preview.isVideo;
    const snippet =
        (preview.text || '').trim() || (preview.isVideo ? 'Video' : stillUri ? 'Photo' : 'Message');
    const senderLabel = preview.senderHandle
        ? isComposer
            ? `Replying to ${preview.senderHandle}`
            : preview.senderHandle
        : isComposer
          ? 'Replying to'
          : 'Message';

    return (
        <View
            style={[
                styles.quotedReply,
                isComposer ? styles.quotedReplyComposer : styles.quotedReplyBubble,
            ]}
            testID="dm-quoted-reply"
        >
            <View style={styles.quotedReplyAccent} />
            <View style={styles.quotedReplyBody}>
                <Text style={styles.quotedReplySender} numberOfLines={1} ellipsizeMode="tail">
                    {senderLabel}
                </Text>
                <Text style={styles.quotedReplyText} numberOfLines={2} ellipsizeMode="tail">
                    {snippet}
                </Text>
            </View>
            {hasMedia ? (
                <View
                    style={[
                        styles.quotedReplyThumb,
                        isComposer && styles.quotedReplyThumbComposer,
                    ]}
                >
                    {stillUri ? (
                        <Image
                            source={{ uri: stillUri }}
                            style={styles.quotedReplyThumbImage}
                            resizeMode="cover"
                        />
                    ) : (
                        <View style={styles.quotedReplyThumbFallback}>
                            <Icon
                                name={preview.isVideo ? 'play' : 'image'}
                                size={ox(12)}
                                color="#FFFFFF"
                            />
                        </View>
                    )}
                </View>
            ) : null}
        </View>
    );
}

type DmReaction = { emoji: string; users: string[] };

type DmRowHandlers = {
    openMessageActions: (item: ChatMessage) => void;
    handleToggleReaction: (messageId: string, emoji: string) => void;
    handleReactWithAnimation: (messageId: string, emoji: string) => void;
    handlePlayAudioMessage: (audioUrl?: string) => void;
    openScenesForPost: (post: Post) => void;
    openScenesForRef: (ref: SharedPostRef) => void;
    formatMessageClock: (ts: number) => string;
    isLikelyVideoUrl: (url?: string) => boolean;
};

type DmMessageRowProps = {
    message: ChatMessage;
    userHandle?: string;
    userId?: string;
    threadHandle?: string;
    isGroupThread: boolean;
    showGroupSenderName: boolean;
    showGroupCreatorSelfHeader: boolean;
    isSenderGroupCreator: boolean;
    senderAccountType?: string | null;
    showIncomingAvatar: boolean;
    timeSeparatorLabel?: string | null;
    dmSentStyle: DmSentBubbleStyle;
    reactions?: DmReaction[];
    isPlayingAudio: boolean;
    isSwiping: boolean;
    /** Whether this row sits inside the active message viewport (drives inline video auto-pause). */
    isActive: boolean;
    /** Hydrate posters, images, and shared-post fetches for this row. */
    hydrateMedia: boolean;
    /** Normalized quoted-reply data for this message, if it is a reply. */
    replyPreview: DmReplyPreview | null;
    reactionFlyEmoji: string | null;
    sharedPost: Post | null;
    swipeAnim: Animated.Value;
    navigation: any;
    setReplyingTo: (item: ChatMessage | null) => void;
    setEditingMessage: (item: ChatMessage | null) => void;
    setSwipingMessageId: (id: string | null) => void;
    swipeMessageIdRef: React.MutableRefObject<string | null>;
    reactionPillRefs: React.MutableRefObject<Record<string, View | null>>;
    handlers: React.MutableRefObject<DmRowHandlers>;
    mediaWidth: number;
};

function dmReactionsEqual(a?: DmReaction[], b?: DmReaction[]): boolean {
    if (a === b) return true;
    const left = a ?? [];
    const right = b ?? [];
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
        if (left[i].emoji !== right[i].emoji) return false;
        const leftUsers = left[i].users;
        const rightUsers = right[i].users;
        if (leftUsers.length !== rightUsers.length) return false;
        for (let j = 0; j < leftUsers.length; j += 1) {
            if (leftUsers[j] !== rightUsers[j]) return false;
        }
    }
    return true;
}

function dmReplyToEqual(a?: ChatMessage['replyTo'], b?: ChatMessage['replyTo']): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
        a.messageId === b.messageId &&
        a.text === b.text &&
        a.senderHandle === b.senderHandle &&
        a.imageUrl === b.imageUrl &&
        a.thumbUrl === b.thumbUrl &&
        a.mediaType === b.mediaType
    );
}

function dmReplyPreviewEqual(a: DmReplyPreview | null, b: DmReplyPreview | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
        a.senderHandle === b.senderHandle &&
        a.text === b.text &&
        a.thumbUrl === b.thumbUrl &&
        a.imageUrl === b.imageUrl &&
        a.isVideo === b.isVideo
    );
}

function dmSharedPostEqual(a: Post | null, b: Post | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
        a.id === b.id &&
        a.text === b.text &&
        a.locationLabel === b.locationLabel &&
        a.mediaUrl === b.mediaUrl &&
        a.mediaType === b.mediaType &&
        a.videoPosterUrl === b.videoPosterUrl &&
        a.thumbnailUrl === b.thumbnailUrl &&
        a.userHandle === b.userHandle
    );
}

function dmMessageContentEqual(a: ChatMessage, b: ChatMessage): boolean {
    if (a === b) return true;
    return (
        a.id === b.id &&
        a.senderHandle === b.senderHandle &&
        a.senderAccountType === b.senderAccountType &&
        a.text === b.text &&
        a.imageUrl === b.imageUrl &&
        a.audioUrl === b.audioUrl &&
        a.timestamp === b.timestamp &&
        a.read === b.read &&
        a.isSystemMessage === b.isSystemMessage &&
        a.storyId === b.storyId &&
        a.storyContextText === b.storyContextText &&
        a.storyContextOwner === b.storyContextOwner &&
        a.sourcePostId === b.sourcePostId &&
        dmReplyToEqual(a.replyTo, b.replyTo)
    );
}

/** Skip re-rendering a DM row unless its visible content or viewport state changed. */
function dmMessageRowPropsEqual(prev: DmMessageRowProps, next: DmMessageRowProps): boolean {
    return (
        dmMessageContentEqual(prev.message, next.message) &&
        prev.userHandle === next.userHandle &&
        prev.userId === next.userId &&
        prev.threadHandle === next.threadHandle &&
        prev.isGroupThread === next.isGroupThread &&
        prev.showGroupSenderName === next.showGroupSenderName &&
        prev.showGroupCreatorSelfHeader === next.showGroupCreatorSelfHeader &&
        prev.isSenderGroupCreator === next.isSenderGroupCreator &&
        prev.senderAccountType === next.senderAccountType &&
        prev.showIncomingAvatar === next.showIncomingAvatar &&
        prev.timeSeparatorLabel === next.timeSeparatorLabel &&
        prev.dmSentStyle === next.dmSentStyle &&
        dmReactionsEqual(prev.reactions, next.reactions) &&
        prev.isPlayingAudio === next.isPlayingAudio &&
        prev.isSwiping === next.isSwiping &&
        prev.isActive === next.isActive &&
        prev.hydrateMedia === next.hydrateMedia &&
        dmReplyPreviewEqual(prev.replyPreview, next.replyPreview) &&
        prev.reactionFlyEmoji === next.reactionFlyEmoji &&
        dmSharedPostEqual(prev.sharedPost, next.sharedPost) &&
        prev.mediaWidth === next.mediaWidth
    );
}

const senderNameColorStyles = new Map<string, { color: string }>();
function senderNameColorStyle(color: string): { color: string } {
    const cached = senderNameColorStyles.get(color);
    if (cached) return cached;
    const next = { color };
    senderNameColorStyles.set(color, next);
    return next;
}

const mediaWidthStyles = new Map<number, { width: number }>();
function mediaWidthStyle(width: number): { width: number } {
    const cached = mediaWidthStyles.get(width);
    if (cached) return cached;
    const next = { width };
    mediaWidthStyles.set(width, next);
    return next;
}

/**
 * Memoized DM thread row. Callbacks/refs arrive through `handlers` (a stable ref)
 * so only rows whose visible data changed re-render during thread updates.
 */
const DmMessageRow = React.memo(function DmMessageRow({
    message: item,
    userHandle,
    userId,
    threadHandle,
    isGroupThread,
    showGroupSenderName,
    showGroupCreatorSelfHeader,
    isSenderGroupCreator,
    senderAccountType,
    showIncomingAvatar,
    timeSeparatorLabel,
    dmSentStyle,
    reactions,
    isPlayingAudio,
    isSwiping,
    isActive,
    hydrateMedia,
    replyPreview,
    reactionFlyEmoji,
    sharedPost,
    swipeAnim,
    navigation,
    setReplyingTo,
    setEditingMessage,
    setSwipingMessageId,
    swipeMessageIdRef,
    reactionPillRefs,
    handlers,
}: DmMessageRowProps) {
    const ctx = handlers.current;
    const suppressTapRef = useRef(false);
    const isFromMe = sameDmHandle(item.senderHandle, userHandle);
    const senderAvatar = getAvatarForHandle(item.senderHandle);
    const senderColor = groupSenderColor(item.senderHandle);
    const shouldShowSenderHeader = (showGroupSenderName || showGroupCreatorSelfHeader) && !!item.senderHandle;
    const cleanSenderLabel = isGroupThread
        ? String(item.senderHandle || '').replace(/^@/, '').trim()
        : groupSenderLabel(item.senderHandle);
    const groupSenderName = shouldShowSenderHeader ? (
        <TouchableOpacity
            onPress={() => {
                if (isFromMe) return;
                navigation.navigate('ViewProfile', { handle: item.senderHandle });
            }}
            disabled={isFromMe}
            hitSlop={6}
            style={[
                styles.groupSenderHeaderRow,
                isFromMe && styles.groupSenderHeaderRowMe,
            ]}
        >
            <Text
                style={
                    isGroupThread
                        ? styles.groupThreadsSenderName
                        : [styles.groupSenderName, senderNameColorStyle(senderColor)]
                }
                numberOfLines={1}
            >
                {cleanSenderLabel}
            </Text>
            <VerifiedBadge accountType={senderAccountType} size={12} />
            {isGroupThread && isSenderGroupCreator ? (
                <Text style={styles.groupCreatorWrap} numberOfLines={1}>
                    <Text style={styles.groupCreatorDot}> · </Text>
                    <Text style={styles.groupCreatorLabel}>Creator</Text>
                </Text>
            ) : null}
        </TouchableOpacity>
    ) : null;
    const isStoryInteraction = Boolean(item.storyId);
    const isLegacyStoryContextText =
        !!item.isSystemMessage &&
        typeof item.text === 'string' &&
        item.text.trim().toLowerCase().startsWith('replying to @') &&
        item.text.toLowerCase().includes('story');

    const entry = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        Animated.spring(entry, {
            toValue: 1,
            friction: 8,
            tension: 90,
            useNativeDriver: true,
        }).start();
    }, [entry]);
    const entryStyle = {
        opacity: entry,
        transform: [
            {
                translateY: entry.interpolate({
                    inputRange: [0, 1],
                    outputRange: [10, 0],
                }),
            },
        ],
    };

    const bubblePanResponder = PanResponder.create({
        // Don't claim touch on start — that blocks long-press / reply menu.
        onStartShouldSetPanResponder: () => false,
        // Higher threshold so a soft hold (with tiny jitter) isn't stolen as a swipe.
        onMoveShouldSetPanResponder: (_evt, gestureState) =>
            gestureState.dx > 28 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.35,
        onPanResponderGrant: () => {
            swipeMessageIdRef.current = item.id;
            swipeAnim.stopAnimation();
            swipeAnim.setValue(0);
            setSwipingMessageId(item.id);
        },
        onPanResponderMove: (_evt, gestureState) => {
            const dx = Math.max(0, Math.min(gestureState.dx, 84));
            const dy = Math.abs(gestureState.dy);
            if (dx > dy * 0.6) {
                swipeAnim.setValue(dx);
            }
        },
        onPanResponderRelease: (_evt, gestureState) => {
            // Swipe-to-reply binds the same way long-press does, for own and
            // incoming messages alike.
            const shouldReply = gestureState.dx > 48;
            Animated.spring(swipeAnim, {
                toValue: 0,
                friction: 7,
                tension: 140,
                useNativeDriver: true,
            }).start(() => {
                if (swipeMessageIdRef.current === item.id) {
                    setSwipingMessageId(null);
                    swipeMessageIdRef.current = null;
                }
            });
            if (shouldReply) {
                setReplyingTo(item);
                setEditingMessage(null);
            }
        },
        onPanResponderTerminate: () => {
            Animated.spring(swipeAnim, {
                toValue: 0,
                friction: 7,
                tension: 140,
                useNativeDriver: true,
            }).start(() => {
                setSwipingMessageId(null);
                swipeMessageIdRef.current = null;
            });
        },
    });

    const renderReactionPills = (placement: 'media' | 'text' = 'media') => {
        if (!reactions?.length) return null;
        if (isGroupThread) {
            return (
                <View
                    style={[
                        styles.groupThreadsReactionsRow,
                        isFromMe ? styles.groupThreadsReactionsRowMe : styles.groupThreadsReactionsRowOther,
                    ]}
                    pointerEvents="box-none"
                >
                    {reactions.map((reaction) => {
                        const pillKey = `${item.id}::${reaction.emoji}`;
                        return (
                            <View
                                key={pillKey}
                                ref={(node) => {
                                    reactionPillRefs.current[pillKey] = node;
                                }}
                                collapsable={false}
                            >
                                <TouchableOpacity
                                    style={styles.groupThreadsReactionPill}
                                    onPress={() => {
                                        if (suppressTapRef.current) return;
                                        ctx.handleToggleReaction(item.id, reaction.emoji);
                                    }}
                                    activeOpacity={0.75}
                                >
                                    <Text style={styles.groupThreadsReactionEmoji}>{reaction.emoji}</Text>
                                    {reaction.users.length > 0 && (
                                        <Text style={styles.groupThreadsReactionCount}>{reaction.users.length}</Text>
                                    )}
                                </TouchableOpacity>
                            </View>
                        );
                    })}
                </View>
            );
        }
        return (
            <View
                style={[
                    styles.reactionsRow,
                    placement === 'media' ? styles.reactionsOnMedia : styles.reactionsOnText,
                    placement === 'text' && isFromMe ? styles.reactionsOnTextMe : null,
                    placement === 'text' && !isFromMe ? styles.reactionsOnTextOther : null,
                ]}
                pointerEvents="box-none"
            >
                {reactions.map((reaction) => {
                    const pillKey = `${item.id}::${reaction.emoji}`;
                    return (
                        <View
                            key={pillKey}
                            ref={(node) => {
                                reactionPillRefs.current[pillKey] = node;
                            }}
                            collapsable={false}
                            onLayout={() => {
                                if (reactionFlyEmoji === reaction.emoji) {
                                    // Pill just appeared during pop — ready to measure soon
                                }
                            }}
                        >
                            <TouchableOpacity
                                style={styles.reactionPill}
                                onPress={() => {
                                    if (suppressTapRef.current) return;
                                    ctx.handleToggleReaction(item.id, reaction.emoji);
                                }}
                            >
                                <Text style={styles.reactionEmoji}>{reaction.emoji}</Text>
                                {reaction.users.length > 1 && (
                                    <Text style={styles.reactionCount}>{reaction.users.length}</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                    );
                })}
            </View>
        );
    };

    const withReactionOverlay = (node: React.ReactNode, placement: 'media' | 'text' = 'media') => {
        if (isGroupThread) {
            return (
                <View style={styles.groupThreadsReactionWrap} pointerEvents="box-none">
                    {node}
                    {renderReactionPills(placement)}
                </View>
            );
        }
        return (
            <View
                style={[
                    styles.reactionAnchor,
                    placement === 'text' && reactions?.length ? styles.reactionAnchorText : null,
                ]}
                pointerEvents="box-none"
            >
                {node}
                {renderReactionPills(placement)}
            </View>
        );
    };

    const onDoubleTap = () => ctx.handleReactWithAnimation(item.id, '❤️');

    if (item.isSystemMessage && !isStoryInteraction && !isLegacyStoryContextText) {
        return (
            <View style={styles.groupNoticeWrap}>
                <Text style={styles.groupNoticeText}>{item.text}</Text>
            </View>
        );
    }

    let inner: React.ReactNode;

    if (isStoryInteraction || isLegacyStoryContextText) {
        const trimmed = (item.text || '').trim();
        const reactionOnly =
            !!item.storyId &&
            (item.storyContextText === 'Reacted to your story' ||
                (trimmed.length > 0 && trimmed.length <= 4 && !/\s/.test(trimmed)));
        const label = reactionOnly
            ? isFromMe
                ? 'You reacted to their story'
                : 'Reacted to your story'
            : isFromMe
              ? 'You replied to their story'
              : 'Replied to your story';
        const bodyText = reactionOnly
            ? trimmed
            : trimmed && trimmed !== 'Replied to your story'
              ? trimmed
              : item.storyContextText && item.storyContextText !== 'Reacted to your story'
                ? item.storyContextText
                : null;

        inner = (
            <>
                {!isFromMe ? (
                    showIncomingAvatar ? (
                        <Avatar src={senderAvatar} name={item.senderHandle.split('@')[0]} size={ox(28)} />
                    ) : (
                        <View style={styles.incomingAvatarSpacer} />
                    )
                ) : null}
                    <View style={[styles.messageColumn, isFromMe ? styles.messageColumnMe : styles.messageColumnOther]}>
                        {groupSenderName}
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => {
                            if (!item.storyId) return;
                            navigation.navigate('Stories', {
                                openUserHandle: isFromMe
                                    ? threadHandle
                                    : item.storyContextOwner || threadHandle,
                                openStoryId: item.storyId,
                            });
                        }}
                        onLongPress={() => ctx.openMessageActions(item)}
                    >
                        {withReactionOverlay(
                            <View style={[styles.storyStickerCard, isFromMe && styles.storyStickerCardMine]}>
                                {item.imageUrl && hydrateMedia ? (
                                    <Image source={{ uri: item.imageUrl }} style={styles.storyStickerThumb} />
                                ) : (
                                    <View style={[styles.storyStickerThumb, styles.storyStickerThumbFallback]}>
                                        <Icon name="images-outline" size={22} color="#9CA3AF" />
                                    </View>
                                )}
                                <View style={styles.storyStickerMeta}>
                                    <Text style={styles.storyStickerLabel} numberOfLines={1} ellipsizeMode="tail">
                                        {label}
                                    </Text>
                                    {bodyText ? (
                                        <Text style={styles.storyStickerBody} numberOfLines={3}>
                                            {bodyText}
                                        </Text>
                                    ) : null}
                                    {item.storyId ? (
                                        <Text style={styles.storyStickerHint}>Tap to view story</Text>
                                    ) : null}
                                </View>
                            </View>
                        )}
                    </TouchableOpacity>
                </View>
            </>
        );
    } else {
        const sharedRef = getMessageSharedRef(item);
        if (sharedRef) {
            const sharedCard = sharedPost ? (
                <DmSharedPostCard post={sharedPost} onTap={ctx.openScenesForPost} />
            ) : (
                <DmSharedPostPreviewCard
                    postId={sharedRef.postId}
                    token={sharedRef.token}
                    userId={userId}
                    enabled={hydrateMedia}
                    onTap={() => ctx.openScenesForRef(sharedRef)}
                />
            );
            inner = (
                <>
                    {!isFromMe ? (
                        showIncomingAvatar ? (
                            <TouchableOpacity
                                onPress={() => {
                                    if (item.senderHandle) {
                                        navigation.navigate('ViewProfile', {
                                            handle: item.senderHandle,
                                        });
                                    }
                                }}
                            >
                                <Avatar
                                    src={senderAvatar}
                                    name={item.senderHandle?.split('@')[0] || 'User'}
                                    size={ox(28)}
                                />
                            </TouchableOpacity>
                        ) : (
                            <View style={styles.incomingAvatarSpacer} />
                        )
                    ) : null}
                    <View
                        style={[
                            styles.messageColumn,
                            isFromMe ? styles.messageColumnMe : styles.messageColumnOther,
                            styles.sharedPostColumn,
                        ]}
                    >
                        {groupSenderName}
                        {replyPreview ? <DmQuotedReply preview={replyPreview} /> : null}
                        <DmMessagePressable onLongPress={() => ctx.openMessageActions(item)} onDoubleTap={onDoubleTap} suppressTapRef={suppressTapRef}>
                            {withReactionOverlay(sharedCard)}
                        </DmMessagePressable>
                        {item.text?.trim() && !/^https?:\/\/\S+$/.test(item.text.trim()) ? (
                            <Text
                                style={[
                                    styles.messageText,
                                    styles.sharedPostCaption,
                                    isFromMe ? styles.messageTextFromMe : styles.messageTextFromOther,
                                ]}
                            >
                                {item.text.trim()}
                            </Text>
                        ) : null}
                        {!isGroupThread ? (
                            <View
                                style={[
                                    styles.messageMetaRow,
                                    isFromMe ? styles.messageMetaRowMe : styles.messageMetaRowOther,
                                ]}
                            >
                                <Text style={styles.messageTimeOutside}>
                                    {ctx.formatMessageClock(item.timestamp)}
                                </Text>
                            </View>
                        ) : null}
                    </View>
                </>
            );
        } else if (storyShareFromMessageText(item.text) && !item.imageUrl && !item.audioUrl) {
            const storyShare = storyShareFromMessageText(item.text)!;
            inner = (
                <>
                    {!isFromMe ? (
                        showIncomingAvatar ? (
                            <TouchableOpacity
                                onPress={() => {
                                    if (item.senderHandle) {
                                        navigation.navigate('ViewProfile', { handle: item.senderHandle });
                                    }
                                }}
                            >
                                <Avatar
                                    src={senderAvatar}
                                    name={item.senderHandle?.split('@')[0] || 'User'}
                                    size={ox(28)}
                                />
                            </TouchableOpacity>
                        ) : (
                            <View style={styles.incomingAvatarSpacer} />
                        )
                    ) : null}
                    <View
                        style={[
                            styles.messageColumn,
                            isFromMe ? styles.messageColumnMe : styles.messageColumnOther,
                            styles.sharedPostColumn,
                        ]}
                    >
                        {groupSenderName}
                        {withReactionOverlay(
                            <DmSharedStoryCard
                                handle={storyShare.handle}
                                storyId={storyShare.storyId}
                                enabled={hydrateMedia}
                                onPress={() =>
                                    navigation.navigate('Stories', {
                                        openUserHandle: storyShare.handle,
                                        openStoryId: storyShare.storyId,
                                    })
                                }
                            />
                        )}
                        {storyShare.caption ? (
                            <Text
                                style={[
                                    styles.messageText,
                                    styles.sharedPostCaption,
                                    isFromMe ? styles.messageTextFromMe : styles.messageTextFromOther,
                                ]}
                            >
                                {storyShare.caption}
                            </Text>
                        ) : null}
                        {!isGroupThread ? (
                            <View style={[styles.messageMetaRow, isFromMe ? styles.messageMetaRowMe : styles.messageMetaRowOther]}>
                                <Text style={styles.messageTimeOutside}>{ctx.formatMessageClock(item.timestamp)}</Text>
                            </View>
                        ) : null}
                    </View>
                </>
            );
        } else {
            const sentBubbleColor = dmSentBubbleColor(dmSentStyle);
            const sentGradient = dmSentBubbleGradient(dmSentStyle);
            const hasMedia = Boolean(item.imageUrl);
            const hasText = Boolean(item.text?.trim());
            const isMediaOnlyMessage = Boolean(
                hasMedia && !hasText && !item.audioUrl && !(item as any).replyTo
            );
            const bubbleFill = isGroupThread
                ? isFromMe
                    ? '#262629'
                    : '#1E1E20'
                : isFromMe
                  ? sentBubbleColor
                  : DM_RECEIVED;

            const mediaBlock = item.imageUrl ? (
                <DmCompactMediaCard
                    uri={item.imageUrl}
                    isVideo={ctx.isLikelyVideoUrl(item.imageUrl)}
                    hydrate={hydrateMedia}
                    variant={isGroupThread ? 'threads' : 'default'}
                />
            ) : null;

            const bubbleContent = (
                <>
                    {!isGroupThread && showGroupSenderName && !isMediaOnlyMessage ? groupSenderName : null}
                    {replyPreview ? <DmQuotedReply preview={replyPreview} /> : null}
                    {hasText ? (
                        <Text
                            style={[
                                styles.messageText,
                                isGroupThread && styles.groupThreadsMessageText,
                                isFromMe ? styles.messageTextFromMe : styles.messageTextFromOther,
                            ]}
                        >
                            {item.text}
                        </Text>
                    ) : null}
                    {item.audioUrl ? (
                        <TouchableOpacity
                            style={styles.audioMessagePill}
                            onPress={() => {
                                if (suppressTapRef.current) return;
                                void ctx.handlePlayAudioMessage(item.audioUrl);
                            }}
                        >
                            <Icon
                                name={isPlayingAudio ? 'pause' : 'play'}
                                size={ox(16)}
                                color="#FFFFFF"
                            />
                            <Text style={styles.audioMessageText}>
                                {isPlayingAudio ? 'Playing...' : 'Voice message'}
                            </Text>
                        </TouchableOpacity>
                    ) : null}
                </>
            );

            const messageMeta = isGroupThread ? null : (
                <View
                    style={[
                        styles.messageMetaRow,
                        isFromMe ? styles.messageMetaRowMe : styles.messageMetaRowOther,
                    ]}
                >
                    <Text style={styles.messageTimeOutside}>
                        {ctx.formatMessageClock(item.timestamp)}
                    </Text>
                    {isFromMe ? (
                        <Icon
                            name="checkmark-done"
                            size={ox(11)}
                            color={item.read ? 'rgba(255,255,255,0.42)' : 'rgba(142,142,147,0.72)'}
                        />
                    ) : null}
                </View>
            );

            const textBubble = hasText || replyPreview || item.audioUrl ? (
                <IMessageDmBubbleShell
                    isFromMe={isFromMe}
                    tailBackgroundColor={bubbleFill}
                    showTail={false}
                    gradientColors={isFromMe && !isGroupThread ? [...sentGradient] : undefined}
                    bubbleStyle={[
                        isGroupThread
                            ? isFromMe
                                ? styles.groupThreadsBubbleMe
                                : styles.groupThreadsBubbleOther
                            : null,
                        replyPreview ? styles.replyBubbleStretch : null,
                    ]}
                >
                    {bubbleContent}
                </IMessageDmBubbleShell>
            ) : null;

            inner = (
                <>
                    {!isFromMe ? (
                        showIncomingAvatar ? (
                            <Avatar src={senderAvatar} name={item.senderHandle.split('@')[0]} size={28} />
                        ) : (
                            <View style={styles.incomingAvatarSpacer} />
                        )
                    ) : null}
                    {!isFromMe && isSwiping ? (
                        <Animated.View
                            style={[
                                styles.swipeReplyCue,
                                {
                                    opacity: swipeAnim.interpolate({
                                        inputRange: [0, 24, 48],
                                        outputRange: [0, 0.55, 1],
                                        extrapolate: 'clamp',
                                    }),
                                    transform: [
                                        {
                                            scale: swipeAnim.interpolate({
                                                inputRange: [0, 48, 84],
                                                outputRange: [0.55, 1, 1.08],
                                                extrapolate: 'clamp',
                                            }),
                                        },
                                    ],
                                },
                            ]}
                        >
                            <Icon name="arrow-undo" size={ox(14)} color="#E5E7EB" />
                        </Animated.View>
                    ) : null}
                    <View style={[styles.messageColumn, isFromMe ? styles.messageColumnMe : styles.messageColumnOther]}>
                        {shouldShowSenderHeader && (isGroupThread || isMediaOnlyMessage) ? groupSenderName : null}
                        <Animated.View
                            {...(!isFromMe ? bubblePanResponder.panHandlers : {})}
                            style={!isFromMe && isSwiping ? { transform: [{ translateX: swipeAnim }] } : undefined}
                        >
                            <DmMessagePressable onLongPress={() => ctx.openMessageActions(item)} onDoubleTap={onDoubleTap} suppressTapRef={suppressTapRef}>
                                <View style={styles.igStack}>
                                    {mediaBlock ? withReactionOverlay(mediaBlock, 'media') : null}
                                    {textBubble
                                        ? hasMedia
                                            ? textBubble
                                            : withReactionOverlay(textBubble, 'text')
                                        : null}
                                </View>
                            </DmMessagePressable>
                        </Animated.View>
                        {messageMeta}
                    </View>
                </>
            );
        }
    }

    return (
        <View>
            {timeSeparatorLabel ? (
                <View style={styles.groupTimeSeparatorWrap}>
                    <Text style={styles.groupTimeSeparatorText}>{timeSeparatorLabel}</Text>
                </View>
            ) : null}
            <Animated.View
                style={[
                    styles.messageContainer,
                    isGroupThread && styles.groupThreadsMessageContainer,
                    isFromMe ? styles.messageFromMe : styles.messageFromOther,
                    entryStyle,
                ]}
            >
                {inner}
            </Animated.View>
        </View>
    );
}, dmMessageRowPropsEqual);


type VoiceDraftSegment = { audioUrl: string; durationSeconds: number };
type VoiceDraftState = {
    audioUrl: string;
    durationSeconds: number;
    segments: VoiceDraftSegment[];
    canContinue?: boolean;
};

const DEBUG_MESSAGE_PAGING =
    __DEV__ && (globalThis as { __CLIPS_DEBUG_MESSAGE_PAGING__?: boolean }).__CLIPS_DEBUG_MESSAGE_PAGING__ === true;

/** Chat bubbles are small, so the DM thread pages 20 at a time and still hydrates media only near the viewport. */
const DM_THREAD_PAGE_SIZE = 20;
const DM_THREAD_FILL_MAX_PASSES = 4;
const DM_THREAD_INITIAL_RENDER = 14;
const DM_THREAD_RENDER_BATCH = 8;
const DM_THREAD_WINDOW_SIZE = 8;

/** Group chat batching & 90Hz list performance tuning. */
const GROUP_THREAD_PAGE_SIZE = 28;
const GROUP_THREAD_INITIAL_RENDER = 16;
const GROUP_THREAD_RENDER_BATCH = 6;
const GROUP_THREAD_WINDOW_SIZE = 7;
const GROUP_BOTTOM_ANCHOR_PX = 80;
const GROUP_LIVE_POLL_INTERVAL_MS = 18_000;

/** Voice notes / gold mic — off for now (text + images only). */
const ENABLE_VOICE_NOTES = false;

type SheetAlertState = {
    title: string;
    message?: string;
    icon?: 'success' | 'alert' | 'info';
    confirmButtonText?: string;
    showCancelButton?: boolean;
    cancelButtonText?: string;
    onConfirm?: () => void;
};

type SheetMenuState = {
    title: string;
    subtitle?: string;
    options: GazetteerMenuOption[];
};

export default function MessagesScreen({ route, navigation }: any) {
    const {
        handle: routeHandle,
        conversation_id: routeConversationId,
        conversationId: routeConversationIdCamel,
        chatGroupId,
        groupName: routeGroupName,
        otherAccountType: routeOtherAccountType,
        groupCreatorHandle: routeGroupCreatorHandle,
        communityCreated,
        communityCreatedName,
    } = route.params || {};
    const isGroupThread = Boolean(chatGroupId);
    const { user } = useAuth();
    const handle: string =
        (typeof routeHandle === 'string' ? routeHandle.trim() : '') ||
        peerHandleFromConversationId(
            (typeof routeConversationId === 'string' ? routeConversationId : '') ||
                (typeof routeConversationIdCamel === 'string' ? routeConversationIdCamel : '') ||
                undefined,
            user?.handle,
        ) ||
        '';
    const insets = useSafeAreaInsets();
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const navBottomInsetRef = useRef(Math.max(insets.bottom, 8));
    const composerBottomPad = keyboardOpen ? 8 : Math.max(navBottomInsetRef.current, insets.bottom, 8);
    const { width: windowWidth } = useWindowDimensions();
    const imageComposeSheetWidth = Math.min(windowWidth - 32, 400);
    const imageComposeSheetMargin = Math.max(16, Math.floor((windowWidth - imageComposeSheetWidth) / 2));
    const initialGroupName =
        (typeof routeGroupName === 'string' && routeGroupName.trim()) ||
        (typeof communityCreatedName === 'string' && communityCreatedName.trim()) ||
        'Group';
    const [groupName, setGroupName] = useState(initialGroupName);
    const [groupAvatarUrl, setGroupAvatarUrl] = useState<string | undefined>(undefined);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [otherUserLastActiveAt, setOtherUserLastActiveAt] = useState<string | number | null>(null);
    const [presenceNow, setPresenceNow] = useState(() => Date.now());
    const visibleMessages = useMemo(
        () => collapseStoryPostCopies(dedupeChatMessages(messages)),
        [messages],
    );
    /** Newest-first for the inverted thread list so the first paint is the latest message. */
    const listMessages = useMemo(() => visibleMessages.slice().reverse(), [visibleMessages]);
    const dmPresenceLabel = useMemo(
        () => (isGroupThread ? 'Group chat' : formatDmPresenceLabel(otherUserLastActiveAt, presenceNow)),
        [isGroupThread, otherUserLastActiveAt, presenceNow],
    );
    // Parent lookup for enriching thin reply payloads (id-only) into full quote cards.
    const messagesById = useMemo(() => {
        const map = new Map<string, ChatMessage>();
        for (const m of visibleMessages) map.set(m.id, m);
        return map;
    }, [visibleMessages]);
    const [messageText, setMessageText] = useState('');
    const [loading, setLoading] = useState(true);
    const [threadCursor, setThreadCursor] = useState<string | null>(null);
    const [threadHasMore, setThreadHasMore] = useState(false);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
    const composerInputRef = useRef<TextInput>(null);
    const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const [newGroupAvatarDataUrl, setNewGroupAvatarDataUrl] = useState<string | undefined>(undefined);
    const [creatingGroup, setCreatingGroup] = useState(false);
    const [inviteOpen, setInviteOpen] = useState(false);
    const [isGroupAdmin, setIsGroupAdmin] = useState(false);
    const [isGroupCreator, setIsGroupCreator] = useState(false);
    const [groupCreatorHandle, setGroupCreatorHandle] = useState<string | null>(
        typeof routeGroupCreatorHandle === 'string' && routeGroupCreatorHandle.trim()
            ? routeGroupCreatorHandle.trim()
            : null,
    );
    const [groupMembers, setGroupMembers] = useState<ChatGroupMemberRow[]>([]);
    const [membersLoading, setMembersLoading] = useState(false);
    const [editingGroupName, setEditingGroupName] = useState(false);
    const [renameDraft, setRenameDraft] = useState('');
    const [renameBusy, setRenameBusy] = useState(false);
    const [groupAvatarBusy, setGroupAvatarBusy] = useState(false);
    const [inviteSuggestedUsers, setInviteSuggestedUsers] = useState<ComposeSuggestedUser[]>([]);
    const [managedMember, setManagedMember] = useState<ChatGroupMemberRow | null>(null);
    const [memberActionBusy, setMemberActionBusy] = useState(false);
    const [inviteHandle, setInviteHandle] = useState('');
    const [inviteBusy, setInviteBusy] = useState(false);
    const [inviteSuggestions, setInviteSuggestions] = useState<Array<{ handle: string; displayName?: string; avatarUrl?: string }>>([]);
    const [inviteSearching, setInviteSearching] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [isBlocked, setIsBlocked] = useState(false);
    const [imageCompose, setImageCompose] = useState<DmComposeDraft | null>(null);
    const [imageComposeSending, setImageComposeSending] = useState(false);
    const imageComposeSendingRef = useRef(false);
    const [attachSheetOpen, setAttachSheetOpen] = useState(false);
    const [dmCameraMode, setDmCameraMode] = useState<CameraCaptureMode | null>(null);
    const [recentFiles, setRecentFiles] = useState<DmRecentFile[]>([]);
    const [recentFilesLoading, setRecentFilesLoading] = useState(false);
    const [messageReactions, setMessageReactions] = useState<Record<string, Array<{ emoji: string; users: string[] }>>>({});
    useEffect(() => {
        setMessageReactions((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const msg of messages) {
                if (!msg.reactions) continue;
                next[msg.id] = msg.reactions;
                changed = true;
            }
            return changed ? next : prev;
        });
    }, [messages]);
    const [showStickerPicker, setShowStickerPicker] = useState(false);
    const [stickerTargetMessageId, setStickerTargetMessageId] = useState<string | null>(null);
    const [isRecordingVoice, setIsRecordingVoice] = useState(false);
    const [recordingSeconds, setRecordingSeconds] = useState(0);
    const [recordingGestureHint, setRecordingGestureHint] = useState<'none' | 'cancel'>('none');
    const [voiceDraft, setVoiceDraft] = useState<VoiceDraftState | null>(null);
    const [isPlayingVoiceDraft, setIsPlayingVoiceDraft] = useState(false);
    const [voiceDraftPlaySeconds, setVoiceDraftPlaySeconds] = useState(0);
    const [voiceDraftTrackWidth, setVoiceDraftTrackWidth] = useState(0);
    const voiceDraftPlayingRef = useRef(false);
    const voiceDraftSegmentIndexRef = useRef(0);
    const voiceDraftSegmentOffsetsRef = useRef<number[]>([0]);
    const voiceSegmentsRef = useRef<VoiceDraftSegment[]>([]);
    const recordingPathRef = useRef<string | null>(null);
    const recorderSessionActiveRef = useRef(false);
    const isRecordingVoiceRef = useRef(false);
    const recordingGestureHintRef = useRef<'none' | 'cancel'>('none');
    const micGestureStartRef = useRef({ x: 0, y: 0, at: 0, wasRecording: false });
    const voiceDraftRef = useRef<typeof voiceDraft>(null);
    const [dmSentStyle, setDmSentStyle] = useState<DmSentBubbleStyle>('blue');
    const [sharedPosts, setSharedPosts] = useState<Record<string, Post>>({});
    const [isFollowing, setIsFollowing] = useState(false);
    const [followRequestPending, setFollowRequestPending] = useState(false);
    const [showFollowCheck, setShowFollowCheck] = useState(false);
    const [isFollowLoading, setIsFollowLoading] = useState(false);
    const [otherUserPlacesTraveled, setOtherUserPlacesTraveled] = useState<string[] | undefined>(
        undefined,
    );
    const [otherUserFavouritePlaces, setOtherUserFavouritePlaces] = useState<string[]>([]);
    const [otherUserPlacesName, setOtherUserPlacesName] = useState('');
    const [otherUserAccountType, setOtherUserAccountType] = useState<string | null>(
        typeof routeOtherAccountType === 'string' && routeOtherAccountType.trim()
            ? routeOtherAccountType.trim()
            : null,
    );
    const [otherUserAvatarUrl, setOtherUserAvatarUrl] = useState<string | null>(null);
    const [placesSheetOpen, setPlacesSheetOpen] = useState(false);

    useEffect(() => {
        void getDmSentBubblePreference().then(setDmSentStyle);
    }, []);
    const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
    const [sheetAlert, setSheetAlert] = useState<SheetAlertState | null>(null);
    const [sheetMenu, setSheetMenu] = useState<SheetMenuState | null>(null);
    const [messageActionsTarget, setMessageActionsTarget] = useState<ChatMessage | null>(null);
    const [reactionFly, setReactionFly] = useState<{
        messageId: string;
        emoji: string;
        target: ReactionFlyTarget | null;
    } | null>(null);
    const reactionPillRefs = useRef<Record<string, View | null>>({});
    const rowHandlersRef = useRef<DmRowHandlers>(null as unknown as DmRowHandlers);
    const swipeAnim = useRef(new Animated.Value(0)).current;
    const replyBarAnim = useRef(new Animated.Value(0)).current;
    const swipeMessageIdRef = useRef<string | null>(null);
    const [showChatInfo, setShowChatInfo] = useState(false);
    const [leaveGroupBusy, setLeaveGroupBusy] = useState(false);
    const flatListRef = useRef<FlatList>(null);
    const shouldAutoScrollRef = useRef(true);
    const messagesRef = useRef<ChatMessage[]>(messages);
    messagesRef.current = messages;
    const isMountedRef = useRef(true);
    const threadRequestEpochRef = useRef(0);
    const inFlightInitialLoadRef = useRef(false);
    /** Inverted lists fire onEndReached on mount; ignore until the user scrolls toward older rows. */
    const allowOlderLoadRef = useRef(false);
    const threadCursorRef = useRef<string | null>(null);
    const hasMoreOlderRef = useRef(false);
    const threadHasMoreRef = hasMoreOlderRef;
    const isLoadingOlderRef = useRef(false);
    const loadingOlderRef = isLoadingOlderRef;
    const requestedOlderCursorsRef = useRef<Set<string>>(new Set());
    const distanceFromBottomRef = useRef(0);
    const isNearBottomRef = useRef(true);
    const isInspectingMediaRef = useRef(false);
    const pendingUpdatesRef = useRef<ChatMessage[]>([]);
    const [pendingUpdateCount, setPendingUpdateCount] = useState(0);
    const livePollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const attachActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const fillPassCountRef = useRef(0);
    const [dmListViewportH, setDmListViewportH] = useState(0);
    const [dmListContentH, setDmListContentH] = useState(0);
    /** True when the inverted list is scrolled up toward older messages that may still be paging in. */
    const [nearOlderEnd, setNearOlderEnd] = useState(false);
    const [userScrolledOlder, setUserScrolledOlder] = useState(false);
    const [olderLoaderVisible, setOlderLoaderVisible] = useState(false);
    const olderLoaderShownAtRef = useRef(0);
    const olderLoaderHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isScreenFocused = useIsFocused();
    // Message ids currently inside the active viewport — drives inline video auto-pause.
    const [activeMessageIds, setActiveMessageIds] = useState<Set<string>>(() => new Set());
    // Rows that have entered the hydrate window keep their posters/images after scrolling away.
    const [hydratedMessageIds, setHydratedMessageIds] = useState<Set<string>>(() => new Set());
    const viewabilityConfig = useRef({
        itemVisiblePercentThreshold: 55,
        minimumViewTime: 120,
    }).current;
    const hydrateViewabilityConfig = useRef({
        itemVisiblePercentThreshold: 8,
        minimumViewTime: 40,
    }).current;
    const onViewableItemsChanged = useRef(
        ({ viewableItems }: { viewableItems: ViewToken[] }) => {
            const next = new Set<string>();
            for (const entry of viewableItems) {
                const id = (entry.item as ChatMessage | undefined)?.id;
                if (entry.isViewable && id) next.add(id);
            }
            setActiveMessageIds((prev) => {
                if (prev.size === next.size) {
                    let same = true;
                    for (const id of next) {
                        if (!prev.has(id)) {
                            same = false;
                            break;
                        }
                    }
                    if (same) return prev;
                }
                return next;
            });
        },
    ).current;
    const onHydrateViewableItemsChanged = useRef(
        ({ viewableItems }: { viewableItems: ViewToken[] }) => {
            setHydratedMessageIds((prev) => {
                let changed = false;
                const next = new Set(prev);
                for (const entry of viewableItems) {
                    const id = (entry.item as ChatMessage | undefined)?.id;
                    if (entry.isViewable && id && !next.has(id)) {
                        next.add(id);
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        },
    ).current;
    const viewabilityConfigCallbackPairs = useRef([
        { viewabilityConfig, onViewableItemsChanged },
        { viewabilityConfig: hydrateViewabilityConfig, onViewableItemsChanged: onHydrateViewableItemsChanged },
    ]).current;
    const [swipingMessageId, setSwipingMessageId] = useState<string | null>(null);
    const audioRecorderRef = useRef(AudioRecorderPlayer);
    const communityCreatedHandledRef = useRef(false);

    useEffect(() => {
        isRecordingVoiceRef.current = isRecordingVoice;
    }, [isRecordingVoice]);

    useEffect(() => {
        recordingGestureHintRef.current = recordingGestureHint;
    }, [recordingGestureHint]);

    useEffect(() => {
        voiceDraftRef.current = voiceDraft;
    }, [voiceDraft]);

    useEffect(() => {
        if (!keyboardOpen) {
            navBottomInsetRef.current = Math.max(insets.bottom, 8);
        }
    }, [insets.bottom, keyboardOpen]);

    useEffect(() => {
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const showSub = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
        const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    const showAlert = useCallback((opts: SheetAlertState) => {
        setSheetAlert(opts);
    }, []);

    const showMenu = useCallback((opts: SheetMenuState) => {
        setSheetMenu(opts);
    }, []);

    // --- Consolidated hooks (relocated from the handler section below) ---
    // Every hook in this component lives in this top block or in the initial
    // state/ref declarations above it. Nothing below this point calls a hook
    // except the two voice-mic refs, which are unconditional top-level calls
    // placed next to the handlers they capture.

    /** Measure the reaction pill so the fly overlay can land on it. */
    const measureReactionFlyTarget = useCallback(() => {
        if (!reactionFly) return;
        const key = `${reactionFly.messageId}::${reactionFly.emoji}`;
        const node = reactionPillRefs.current[key];
        if (!node || typeof (node as any).measureInWindow !== 'function') {
            // Pill may not have laid out yet — retry once next frame
            requestAnimationFrame(() => {
                const retry = reactionPillRefs.current[key];
                if (retry && typeof (retry as any).measureInWindow === 'function') {
                    (retry as View).measureInWindow((x, y, w, h) => {
                        setReactionFly((prev) =>
                            prev && prev.messageId === reactionFly.messageId && prev.emoji === reactionFly.emoji
                                ? { ...prev, target: { x: x + w / 2, y: y + h / 2 } }
                                : prev,
                        );
                    });
                } else {
                    setReactionFly(null);
                }
            });
            return;
        }
        (node as View).measureInWindow((x, y, w, h) => {
            setReactionFly((prev) =>
                prev && prev.messageId === reactionFly.messageId && prev.emoji === reactionFly.emoji
                    ? { ...prev, target: { x: x + w / 2, y: y + h / 2 } }
                    : prev,
            );
        });
    }, [reactionFly]);

    useEffect(() => {
        if (!replyingTo && !editingMessage) {
            replyBarAnim.setValue(0);
            return;
        }
        replyBarAnim.setValue(0);
        Animated.spring(replyBarAnim, {
            toValue: 1,
            friction: 8,
            tension: 120,
            useNativeDriver: true,
        }).start();
    }, [replyingTo?.id, editingMessage?.id, replyBarAnim]);

    // Reply selection (long-press or swipe) focuses the composer so the quote
    // strip anchored above the input is immediately actionable.
    useEffect(() => {
        if (!replyingTo) return;
        const t = setTimeout(() => composerInputRef.current?.focus(), 60);
        return () => clearTimeout(t);
    }, [replyingTo?.id]);

    // Voice recorder/player teardown on unmount.
    useEffect(() => {
        return () => {
            voiceDraftPlayingRef.current = false;
            void audioRecorderRef.current.stopRecorder().catch(() => {});
            audioRecorderRef.current.removeRecordBackListener();
            void audioRecorderRef.current.stopPlayer().catch(() => {});
            audioRecorderRef.current.removePlayBackListener();
            recorderSessionActiveRef.current = false;
        };
    }, []);

    /**
     * Voice-mic gesture surface. The actions ref starts as no-ops and is
     * re-pointed at the real handlers on every render (assignment below, next
     * to their definitions), so this hook can live in the top block without a
     * TDZ reference to handler consts declared later.
     */
    const voiceMicActionsRef = useRef<{
        startVoiceRecording: (appendSegment?: boolean) => Promise<unknown>;
        pauseVoiceRecordingForPreview: () => Promise<unknown>;
        cancelVoiceRecording: () => Promise<unknown>;
    }>({
        startVoiceRecording: async () => false,
        pauseVoiceRecordingForPreview: async () => undefined,
        cancelVoiceRecording: async () => undefined,
    });

    const voiceMicPanResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => !voiceDraftRef.current,
            onMoveShouldSetPanResponder: () => isRecordingVoiceRef.current,
            onPanResponderGrant: (evt) => {
                if (voiceDraftRef.current) return;
                const wasRecording = isRecordingVoiceRef.current;
                micGestureStartRef.current = {
                    x: evt.nativeEvent.pageX,
                    y: evt.nativeEvent.pageY,
                    at: Date.now(),
                    wasRecording,
                };
                setRecordingGestureHint('none');
                if (!wasRecording) {
                    void voiceMicActionsRef.current.startVoiceRecording();
                }
            },
            onPanResponderMove: (evt) => {
                if (!isRecordingVoiceRef.current) return;
                const dx = evt.nativeEvent.pageX - micGestureStartRef.current.x;
                if (dx < -72) {
                    setRecordingGestureHint('cancel');
                } else {
                    setRecordingGestureHint('none');
                }
            },
            onPanResponderRelease: () => {
                const { at, wasRecording } = micGestureStartRef.current;
                const heldMs = Date.now() - at;
                const hint = recordingGestureHintRef.current;
                if (hint === 'cancel') {
                    void voiceMicActionsRef.current.cancelVoiceRecording();
                    setRecordingGestureHint('none');
                    return;
                }
                if (!isRecordingVoiceRef.current) {
                    setRecordingGestureHint('none');
                    return;
                }
                if (heldMs >= 400) {
                    void voiceMicActionsRef.current.pauseVoiceRecordingForPreview();
                } else if (wasRecording) {
                    void voiceMicActionsRef.current.pauseVoiceRecordingForPreview();
                }
                setRecordingGestureHint('none');
            },
            onPanResponderTerminate: () => {
                if (isRecordingVoiceRef.current && micGestureStartRef.current.wasRecording) {
                    void voiceMicActionsRef.current.pauseVoiceRecordingForPreview();
                }
                setRecordingGestureHint('none');
            },
        }),
    ).current;

    useEffect(() => {
        if (!communityCreated || communityCreatedHandledRef.current) return;
        communityCreatedHandledRef.current = true;
        if (typeof communityCreatedName === 'string' && communityCreatedName.trim()) {
            setGroupName(communityCreatedName.trim());
        }
        setIsGroupAdmin(true);
        setIsGroupCreator(true);
        if (user?.handle) setGroupCreatorHandle(user.handle);
        setInviteOpen(true);
        navigation.setParams({
            communityCreated: undefined,
            communityCreatedName: undefined,
        });
    }, [communityCreated, communityCreatedName, navigation]);

    const scrollMessagesToBottom = useCallback((animated = true) => {
        requestAnimationFrame(() => {
            // Inverted list: offset 0 is the newest message (visual bottom).
            flatListRef.current?.scrollToOffset({ offset: 0, animated });
        });
    }, []);

    const composerPlaceholder = editingMessage ? 'Edit message…' : 'Message…';

    const handleLeaveGroup = async () => {
        if (!chatGroupId || leaveGroupBusy) return;
        setLeaveGroupBusy(true);
        try {
            await leaveChatGroup(chatGroupId);
            setShowChatInfo(false);
            showAlert({
                title: 'Left group',
                message: `You left "${groupName}".`,
                icon: 'success',
                confirmButtonText: 'OK',
                onConfirm: () => {
                    if (navigation.canGoBack()) {
                        navigation.goBack();
                    } else {
                        navigateMainTab(navigation, 'Inbox');
                    }
                },
            });
        } catch (error) {
            console.error('Error leaving group:', error);
            showAlert({
                title: 'Failed to leave group',
                message: 'Could not leave this group right now.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setLeaveGroupBusy(false);
        }
    };

    const confirmLeaveGroup = () => {
        showAlert({
            title: `Leave "${groupName}"?`,
            message: 'You can be invited again later.',
            icon: 'info',
            confirmButtonText: 'Leave group',
            cancelButtonText: 'Cancel',
            showCancelButton: true,
            onConfirm: () => {
                void handleLeaveGroup();
            },
        });
    };

    const isLikelyVideoUrl = useCallback((url?: string) => {
        if (!url) return false;
        const trimmed = url.trim();
        return /^data:video\//i.test(trimmed) || /\.(mp4|webm|m4v|mov)(\?|#|$)/i.test(trimmed);
    }, []);

    useEffect(() => {
        isInspectingMediaRef.current = Boolean(
            imageCompose != null || dmCameraMode != null || playingAudioId != null || attachSheetOpen,
        );
    }, [imageCompose, dmCameraMode, playingAudioId, attachSheetOpen]);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            threadRequestEpochRef.current += 1;
            inFlightInitialLoadRef.current = false;
            isLoadingOlderRef.current = false;
            hasMoreOlderRef.current = false;
            threadCursorRef.current = null;
            requestedOlderCursorsRef.current.clear();
            pendingUpdatesRef.current = [];
            if (olderLoaderHideTimerRef.current) {
                clearTimeout(olderLoaderHideTimerRef.current);
                olderLoaderHideTimerRef.current = null;
            }
            if (livePollTimerRef.current) {
                clearInterval(livePollTimerRef.current);
                livePollTimerRef.current = null;
            }
            if (attachActionTimerRef.current) {
                clearTimeout(attachActionTimerRef.current);
                attachActionTimerRef.current = null;
            }
        };
    }, []);

    const routeIncomingGroupMessages = useCallback(
        (incomingBatch: ChatMessage[]) => {
            if (!incomingBatch.length || !isMountedRef.current) return;
            const current = messagesRef.current;
            const immediate: ChatMessage[] = [];
            const freshFromOthers: ChatMessage[] = [];

            for (const item of incomingBatch) {
                const isOwn = sameDmHandle(item.senderHandle, user?.handle);
                const alreadyRendered = current.some((m) => isSameChatMessage(m, item));
                if (isOwn || alreadyRendered) {
                    immediate.push(item);
                } else {
                    freshFromOthers.push(item);
                }
            }

            if (immediate.length > 0) {
                setMessages((prev) => dedupeChatMessages([...prev, ...immediate]));
            }

            if (freshFromOthers.length === 0) return;

            const anchoredAtBottom =
                distanceFromBottomRef.current <= GROUP_BOTTOM_ANCHOR_PX && !isInspectingMediaRef.current;

            if (anchoredAtBottom) {
                setMessages((prev) => dedupeChatMessages([...prev, ...freshFromOthers]));
                shouldAutoScrollRef.current = true;
                return;
            }

            const mergedPending = dedupeChatMessages([...pendingUpdatesRef.current, ...freshFromOthers]).filter(
                (msg) => !messagesRef.current.some((cur) => isSameChatMessage(cur, msg)),
            );
            pendingUpdatesRef.current = mergedPending;
            setPendingUpdateCount(mergedPending.length);
        },
        [user?.handle],
    );

    const flushPendingUpdates = useCallback(
        (scrollToLatest = true) => {
            const queued = pendingUpdatesRef.current;
            pendingUpdatesRef.current = [];
            setPendingUpdateCount(0);
            if (queued.length > 0) {
                setMessages((prev) => dedupeChatMessages([...prev, ...queued]));
            }
            if (scrollToLatest) {
                distanceFromBottomRef.current = 0;
                isNearBottomRef.current = true;
                shouldAutoScrollRef.current = true;
                scrollMessagesToBottom(true);
            }
        },
        [scrollMessagesToBottom],
    );

    useEffect(() => {
        if (!isGroupThread) {
            setGroupAvatarUrl(undefined);
        }
        // Flush the previous thread completely on open/switch: stale rows (and the
        // FlatList's retained native offset) must never leak into the new thread.
        threadRequestEpochRef.current += 1;
        inFlightInitialLoadRef.current = false;
        isLoadingOlderRef.current = false;
        hasMoreOlderRef.current = false;
        threadCursorRef.current = null;
        requestedOlderCursorsRef.current.clear();
        pendingUpdatesRef.current = [];
        setPendingUpdateCount(0);
        distanceFromBottomRef.current = 0;
        isNearBottomRef.current = true;
        setMessages([]);
        setOtherUserLastActiveAt(null);
        setReplyingTo(null);
        setEditingMessage(null);
        setThreadCursor(null);
        setThreadHasMore(false);
        setLoadingOlder(false);
        fillPassCountRef.current = 0;
        setHydratedMessageIds(new Set());
        setActiveMessageIds(new Set());
        setNearOlderEnd(false);
        setUserScrolledOlder(false);
        setOlderLoaderVisible(false);
        if (olderLoaderHideTimerRef.current) {
            clearTimeout(olderLoaderHideTimerRef.current);
            olderLoaderHideTimerRef.current = null;
        }
        allowOlderLoadRef.current = false;
        shouldAutoScrollRef.current = true;
        loadMessages(true);
    }, [handle, chatGroupId]);

    // Real-time DM delivery: register this user on the Socket.IO relay and
    // upsert incoming messages for THIS thread in place. The relay emits the
    // same payload on both `newMessage` and `conversationUpdated`; we listen
    // to one socket event plus the local bus, and merge by id / sender+body+time
    // so optimistic sends and echoes never render twice.
    useEffect(() => {
        if (!user?.handle) return;
        const socket = connectSocket(user.handle);
        if (isGroupThread && chatGroupId) {
            joinGroupChat(String(chatGroupId));
        }

        const onRealtime = (data: any) => {
            const rawMsg = data?.message ?? (data?.id ? data : null);
            if (!rawMsg || typeof rawMsg !== 'object') return; // metadata-only update (pin/mute/…)

            if (isGroupThread) {
                const gid = data?.chat_group_id ?? data?.chatGroupId ?? rawMsg.chatGroupId;
                if (!gid || String(gid) !== String(chatGroupId)) return;
            } else {
                const participants: string[] =
                    data?.participants ||
                    (rawMsg.senderHandle ? [rawMsg.senderHandle, user.handle] : []);
                if (!participants.includes(user.handle)) return;
                if (handle && rawMsg.senderHandle !== user.handle && !participants.includes(handle)) return;
                if (handle && rawMsg.senderHandle !== user.handle && rawMsg.senderHandle !== handle) return;
            }

            const incomingId = String(rawMsg.id ?? '').trim();
            const incoming: ChatMessage = {
                id: incomingId && incomingId !== 'undefined' ? incomingId : `echo-${Date.now()}`,
                senderHandle: String(rawMsg.senderHandle ?? rawMsg.sender_handle ?? ''),
                senderAccountType: rawMsg.senderAccountType ?? rawMsg.sender_account_type ?? undefined,
                text: rawMsg.text ?? undefined,
                imageUrl: rawMsg.imageUrl ?? rawMsg.image_url ?? undefined,
                audioUrl: rawMsg.audioUrl ?? rawMsg.audio_url ?? undefined,
                timestamp:
                    typeof rawMsg.timestamp === 'number'
                        ? rawMsg.timestamp
                        : rawMsg.created_at
                          ? new Date(rawMsg.created_at).getTime()
                          : Date.now(),
                replyTo: rawMsg.replyTo ?? rawMsg.reply_to ?? undefined,
                sourcePostId: rawMsg.sourcePostId ?? rawMsg.source_post_id ?? undefined,
                read: Boolean(rawMsg.read || rawMsg.read_at || rawMsg.readAt),
            };
            if (!incoming.senderHandle) return;

            if (isGroupThread) {
                routeIncomingGroupMessages([incoming]);
                return;
            }

            setMessages((prev) => upsertChatMessage(prev, incoming));
            if (incoming.senderHandle !== user.handle) {
                shouldAutoScrollRef.current = true;
            }
        };

        const onConversationMeta = (data: any) => {
            const type = data?.type;
            const participants: string[] = Array.isArray(data.participants) ? data.participants : [];

            if (type === 'messagesRead') {
                if (participants.length > 0 && !participants.includes(user.handle)) return;
                const reader = String(data.readerHandle ?? data.reader_handle ?? '');
                if (!reader || sameDmHandle(reader, user.handle)) return;
                if (!isGroupThread && handle && !sameDmHandle(reader, handle)) return;
                setMessages((prev) =>
                    prev.map((m) =>
                        sameDmHandle(m.senderHandle, user.handle) && !m.read ? { ...m, read: true } : m,
                    ),
                );
                return;
            }

            if (type === 'messageDeleted') {
                const deletedId = String(data.messageId ?? data.message_id ?? '');
                if (!deletedId) return;
                if (isGroupThread) {
                    const gid = data.chatGroupId ?? data.chat_group_id;
                    if (gid && String(gid) !== String(chatGroupId)) return;
                    if (pendingUpdatesRef.current.length > 0) {
                        const filteredPending = pendingUpdatesRef.current.filter((m) => m.id !== deletedId);
                        if (filteredPending.length !== pendingUpdatesRef.current.length) {
                            pendingUpdatesRef.current = filteredPending;
                            setPendingUpdateCount(filteredPending.length);
                        }
                    }
                } else if (participants.length > 0 && !participants.includes(user.handle)) {
                    return;
                }
                setMessages((prev) => prev.filter((m) => m.id !== deletedId));
                setReplyingTo((prev) => (prev?.id === deletedId ? null : prev));
                setEditingMessage((prev) => (prev?.id === deletedId ? null : prev));
            }
        };

        socket?.on('newMessage', onRealtime);
        socket?.on('conversationUpdated', onConversationMeta);
        // Same-device fallback bus (socket disabled / mock mode).
        const busSub = DeviceEventEmitter.addListener('conversationUpdated', (data) => {
            if (data?.type === 'messagesRead' || data?.type === 'messageDeleted') onConversationMeta(data);
            else onRealtime(data);
        });

        return () => {
            socket?.off('newMessage', onRealtime);
            socket?.off('conversationUpdated', onConversationMeta);
            busSub.remove();
            if (isGroupThread && chatGroupId) {
                leaveGroupChat(String(chatGroupId));
            }
        };
    }, [user?.handle, handle, chatGroupId, isGroupThread, routeIncomingGroupMessages]);

    useEffect(() => {
        if (!isGroupThread || !chatGroupId) {
            setIsGroupAdmin(false);
            setIsGroupCreator(false);
            setGroupCreatorHandle(null);
            return;
        }
        let cancelled = false;
        void fetchMyChatGroups(user?.handle)
            .then((groups) => {
                if (cancelled) return;
                const current = (groups || []).find((g) => String(g.id) === String(chatGroupId));
                const admin = isChatGroupAdmin(current, user?.id);
                setIsGroupAdmin(admin);
                const creatorMatch =
                    !!user?.id && !!current?.creator_id && String(current.creator_id) === String(user.id);
                setIsGroupCreator(creatorMatch);
                if (current?.creator_handle?.trim()) {
                    setGroupCreatorHandle(current.creator_handle.trim());
                } else if (creatorMatch && user?.handle) {
                    setGroupCreatorHandle(user.handle);
                }
                if (current?.name?.trim()) setGroupName(current.name.trim());
                if (current?.avatar_url) setGroupAvatarUrl(current.avatar_url);
            })
            .catch(() => {
                if (!cancelled) setIsGroupAdmin(false);
            });
        return () => {
            cancelled = true;
        };
    }, [isGroupThread, chatGroupId, user?.handle, user?.id]);

    useEffect(() => {
        if (!inviteOpen || !isGroupThread || !user?.handle) return;
        let cancelled = false;
        void (async () => {
            try {
                const [convos, followed] = await Promise.all([
                    listConversations(user.handle).catch(() => []),
                    Promise.resolve(getFollowedUsers(user.id || user.handle)).catch(() => []),
                ]);
                if (cancelled) return;
                const seen = new Set<string>();
                const out: ComposeSuggestedUser[] = [];
                const pushUser = (
                    rawHandle?: string | null,
                    displayName?: string | null,
                    avatarUrl?: string | null,
                ) => {
                    const clean = String(rawHandle || '').replace(/^@/, '').trim();
                    const key = clean.toLowerCase();
                    if (!key || key === user.handle.replace(/^@/, '').trim().toLowerCase() || seen.has(key)) return;
                    seen.add(key);
                    out.push({
                        handle: clean,
                        displayName: displayName || undefined,
                        avatarUrl: avatarUrl || getAvatarForHandle(clean),
                    });
                };
                for (const c of convos || []) {
                    if (c.kind === 'group') continue;
                    pushUser(c.otherHandle, c.displayName, c.avatarUrl);
                }
                for (const f of followed || []) {
                    if (typeof f === 'string') pushUser(f);
                    else if (f && typeof f === 'object') {
                        const row = f as any;
                        pushUser(row.handle, row.displayName || row.display_name, row.avatarUrl || row.avatar_url);
                    }
                }
                if (!cancelled) setInviteSuggestedUsers(out);
            } catch {
                // Keep existing suggestions on failure.
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [inviteOpen, isGroupThread, user?.handle, user?.id]);

    useEffect(() => {
        if (!isScreenFocused || !user?.handle) return;
        if (isGroupThread && chatGroupId) {
            void markGroupConversationReadById(chatGroupId, user.handle).catch(console.error);
        } else if (handle) {
            void markConversationRead(user.handle, handle).catch(console.error);
        }
    }, [isScreenFocused, messages.length, handle, chatGroupId, isGroupThread, user?.handle]);

    useEffect(() => {
        let cancelled = false;
        async function syncMuted() {
            if (!user?.handle || !handle || isGroupThread) {
                if (!cancelled) setIsMuted(false);
                return;
            }
            try {
                const muted = await isConversationMuted(user.handle, handle);
                if (!cancelled) setIsMuted(!!muted);
            } catch {
                if (!cancelled) setIsMuted(false);
            }
        }
        async function syncBlocked() {
            if (!user?.handle || !handle || isGroupThread) {
                if (!cancelled) setIsBlocked(false);
                return;
            }
            try {
                const blocked = await isUserBlocked(user.handle, handle);
                if (!cancelled) setIsBlocked(!!blocked);
            } catch {
                if (!cancelled) setIsBlocked(false);
            }
        }
        syncMuted();
        syncBlocked();
        return () => {
            cancelled = true;
        };
    }, [user?.handle, handle, isGroupThread]);

    useEffect(() => {
        let cancelled = false;
        async function loadOtherUserPlaces() {
            if (!handle || isGroupThread) {
                if (!cancelled) {
                    setOtherUserPlacesTraveled(undefined);
                    setOtherUserFavouritePlaces([]);
                    setOtherUserPlacesName('');
                    setOtherUserAccountType(null);
                    setOtherUserAvatarUrl(null);
                    setOtherUserLastActiveAt(null);
                }
                return;
            }
            if (!cancelled) {
                setOtherUserPlacesName('');
                setOtherUserAccountType(
                    typeof routeOtherAccountType === 'string' && routeOtherAccountType.trim()
                        ? routeOtherAccountType.trim()
                        : null,
                );
                setOtherUserAvatarUrl(null);
            }
            try {
                let places: string[] = [];
                let favourites: string[] = [];
                if (user?.id) {
                    try {
                        const profile = await fetchUserProfile(handle, user.id);
                        const lastActive =
                            (profile as any)?.last_active_at ?? (profile as any)?.lastActiveAt ?? null;
                        if (!cancelled) {
                            setOtherUserLastActiveAt(lastActive);
                            const displayName = String(
                                (profile as any).display_name ||
                                    (profile as any).name ||
                                    handle.split('@')[0] ||
                                    '',
                            ).trim();
                            setOtherUserPlacesName(displayName);
                            const accountType = String(
                                (profile as any).account_type || (profile as any).accountType || '',
                            ).trim();
                            setOtherUserAccountType(accountType || null);
                            const avatar = String(
                                (profile as any).avatar_url || (profile as any).avatarUrl || '',
                            ).trim();
                            setOtherUserAvatarUrl(avatar || null);
                        }
                        const apiPlaces =
                            (profile as any).places_traveled || (profile as any).placesTraveled;
                        if (Array.isArray(apiPlaces) && apiPlaces.length > 0) {
                            places = apiPlaces.filter((s: unknown) => typeof s === 'string' && String(s).trim());
                        } else if (typeof (profile as any).bio === 'string') {
                            places = parsePlacesFromBio((profile as any).bio);
                        }
                        const apiFavs =
                            (profile as any).favourite_places ||
                            (profile as any).favouritePlaces ||
                            (profile as any).favoritePlaces;
                        if (Array.isArray(apiFavs) && apiFavs.length > 0) {
                            favourites = apiFavs.filter((s: unknown) => typeof s === 'string' && String(s).trim());
                        }
                    } catch {
                        // fall through to mock fallback
                    }
                }
                if ((!places || places.length === 0) && handle === 'Bob@Ireland') {
                    places = ['Cork', 'Galway', 'Belfast', 'London', 'Paris'];
                }
                if (!cancelled) {
                    setOtherUserPlacesTraveled(places && places.length > 0 ? places : []);
                    setOtherUserFavouritePlaces(favourites);
                }
            } catch {
                if (!cancelled) {
                    setOtherUserPlacesTraveled([]);
                    setOtherUserFavouritePlaces([]);
                    setOtherUserPlacesName('');
                    setOtherUserAccountType(null);
                    setOtherUserAvatarUrl(null);
                    setOtherUserLastActiveAt(null);
                }
            }
        }
        void loadOtherUserPlaces();
        return () => {
            cancelled = true;
        };
    }, [handle, isGroupThread, user?.id]);

    useEffect(() => {
        if (isGroupThread || !otherUserLastActiveAt) return;
        setPresenceNow(Date.now());
        const id = setInterval(() => setPresenceNow(Date.now()), 60_000);
        return () => clearInterval(id);
    }, [isGroupThread, otherUserLastActiveAt]);

    useEffect(() => {
        let cancelled = false;
        async function checkFollow() {
            if (!handle || !user?.id || isGroupThread || handle === user.handle) {
                if (!cancelled) {
                    setIsFollowing(false);
                    setShowFollowCheck(false);
                }
                return;
            }
            try {
                const followedUsers = await getFollowedUsers(user.id);
                const following = followedUsers.includes(handle);
                const pending =
                    !following &&
                    Boolean(user.handle && hasPendingFollowRequest(user.handle, handle));
                if (!cancelled) {
                    setIsFollowing(following);
                    setFollowRequestPending(pending);
                    setShowFollowCheck(following);
                }
            } catch {
                if (!cancelled) {
                    setIsFollowing(false);
                    setFollowRequestPending(false);
                    setShowFollowCheck(false);
                }
            }
        }
        void checkFollow();
        return () => {
            cancelled = true;
        };
    }, [handle, isGroupThread, user?.handle, user?.id]);

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        if (user?.handle && handle && handle !== user.handle && isFollowing) {
            setShowFollowCheck(true);
            timer = setTimeout(() => setShowFollowCheck(false), 2500);
        } else {
            setShowFollowCheck(false);
        }
        return () => {
            if (timer) clearTimeout(timer);
        };
    }, [isFollowing, handle, user?.handle]);

    useEffect(() => {
        let cancelled = false;
        const refs = new Map<string, SharedPostRef>();
        for (const msg of messages) {
            if (!hydratedMessageIds.has(msg.id) && !activeMessageIds.has(msg.id)) continue;
            const ref = getMessageSharedRef(msg);
            if (ref) refs.set(sharedPostRefKey(ref), ref);
            // Quoted parents may sit outside this page; their quote text (a
            // share URL for post parents) still lets us resolve the poster.
            if (msg.replyTo?.text) {
                const quoteRef = extractSharedPostRef(msg.replyTo.text);
                if (quoteRef) refs.set(sharedPostRefKey(quoteRef), quoteRef);
            }
        }
        const missing = Array.from(refs.entries()).filter(([key]) => !sharedPosts[key]);
        if (missing.length === 0) return;
        void Promise.all(
            missing.map(async ([key, ref]) => {
                try {
                    const post = await loadSharedPost({
                        token: ref.token,
                        postId: ref.postId,
                        userId: user?.id,
                    });
                    if (!cancelled && post) {
                        setSharedPosts((prev) =>
                            prev[key] ? prev : { ...prev, [key]: post },
                        );
                    }
                } catch {
                    // ignore missing posts
                }
            }),
        );
        return () => {
            cancelled = true;
        };
        // sharedPosts intentionally omitted — we only fetch missing refs from messages
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [messages, user?.id, hydratedMessageIds, activeMessageIds]);

    const openScenesForPost = useCallback((post: Post) => {
        setScenesLaunchPayload({
            initialPostId: post.id,
            posts: [post],
            feedLabel: 'Messages',
        });
        navigation.navigate('Scenes', {
            initialPostId: post.id,
            feedLabel: 'Messages',
        });
    }, [navigation]);

    const openScenesForRef = useCallback((ref: SharedPostRef) => {
        const key = sharedPostRefKey(ref);
        loadSharedPost({ token: ref.token, postId: ref.postId, userId: user?.id })
            .then((post) => {
                if (post) {
                    setSharedPosts((prev) => ({ ...prev, [key]: post }));
                    openScenesForPost(post);
                } else {
                    showAlert({
                        title: 'Could not load post',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                }
            })
            .catch(() => {
                showAlert({
                    title: 'Could not load post',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
            });
    }, [openScenesForPost, showAlert, user?.id]);

    const openPlacesTraveled = () => {
        if (!handle) return;
        const traveled = otherUserPlacesTraveled ?? [];
        if (traveled.length === 0 && otherUserFavouritePlaces.length === 0) {
            showAlert({
                title: 'No places yet',
                message: `${handle} hasn't added places traveled or favourite places yet.`,
                icon: 'alert',
                confirmButtonText: 'Done',
            });
            return;
        }
        setPlacesSheetOpen(true);
    };

    const openPlaceNewsfeedFromDm = (place: string) => {
        const label = place.trim();
        if (!label) return;
        setPlacesSheetOpen(false);
        void (async () => {
            await writePendingLocationFeed({
                filter: label,
                label,
                scope: 'regional',
                filterType: 'location',
            });
            navigateMainTab(navigation, 'Home', {
                screen: 'Feed',
                params: {
                    location: label,
                    locationLabel: label,
                    locationScope: 'regional',
                    filterType: 'location',
                    resetHomeFeedAt: null,
                },
            });
        })();
    };

    const handleFollowFromHeader = async () => {
        if (!user?.id || !user?.handle || !handle || isFollowLoading || handle === user.handle) return;
        setIsFollowLoading(true);
        try {
            const s = getState(user.id);
            const wasFollowing = getFollowState(s.follows, handle);
            const wasRequested = hasPendingFollowRequest(user.handle, handle);
            // Following → unfollow; Requested → cancel; else → follow/request.
            const nextFollowing = wasFollowing ? false : wasRequested ? false : true;
            const result = await followOrRequest({
                userId: user.id,
                targetHandle: handle,
                viewerHandle: user.handle,
                nextFollowing,
            });
            setIsFollowing(result.following);
            setFollowRequestPending(result.requested);
            if (result.requested && !wasRequested) {
                showAlert({
                    title: 'Follow Request Sent',
                    message: `Your follow request was sent to ${handle}. You'll be notified when they respond.`,
                    icon: 'success',
                    confirmButtonText: 'OK',
                });
            }
        } catch {
            const current = getFollowState(getState(user.id).follows, handle);
            setIsFollowing(current);
            setFollowRequestPending(
                Boolean(user.handle && handle && hasPendingFollowRequest(user.handle, handle)),
            );
            showAlert({
                title: 'Action failed',
                message: 'Could not update follow status right now.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setIsFollowLoading(false);
        }
    };

    const confirmBlockUser = () => {
        if (!user?.handle || !handle || isGroupThread) return;
        if (isBlocked) {
            void (async () => {
                try {
                    await unblockUser(user.handle, handle);
                    setIsBlocked(false);
                    setShowChatInfo(false);
                } catch {
                    showAlert({
                        title: 'Action failed',
                        message: 'Could not unblock this user right now.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                }
            })();
            return;
        }
        showAlert({
            title: `Block ${handle}?`,
            message: "You won't receive messages from them.",
            icon: 'alert',
            confirmButtonText: 'Block',
            showCancelButton: true,
            cancelButtonText: 'Cancel',
            onConfirm: () => {
                void (async () => {
                    try {
                        await blockUser(user.handle, handle);
                        setIsBlocked(true);
                        setShowChatInfo(false);
                        navigation.goBack();
                    } catch {
                        showAlert({
                            title: 'Action failed',
                            message: 'Could not block this user right now.',
                            icon: 'alert',
                            confirmButtonText: 'OK',
                        });
                    }
                })();
            },
        });
    };

    const confirmDeleteConversation = () => {
        if (!user?.handle || !handle || isGroupThread) return;
        showAlert({
            title: `Delete conversation with ${handle}?`,
            message: 'This cannot be undone.',
            icon: 'alert',
            confirmButtonText: 'Delete',
            showCancelButton: true,
            cancelButtonText: 'Cancel',
            onConfirm: () => {
                void (async () => {
                    try {
                        await deleteConversation(user.handle, handle);
                        setShowChatInfo(false);
                        navigation.goBack();
                    } catch {
                        showAlert({
                            title: 'Action failed',
                            message: 'Could not delete this conversation right now.',
                            icon: 'alert',
                            confirmButtonText: 'OK',
                        });
                    }
                })();
            },
        });
    };

    const loadGroupMembers = useCallback(async () => {
        if (!chatGroupId) return;
        setMembersLoading(true);
        try {
            const payload = await fetchChatGroupMembers(chatGroupId);
            setGroupMembers(payload.items);
            if (payload.name.trim()) setGroupName(payload.name.trim());
            setIsGroupAdmin(payload.is_admin);
            const creatorMatch =
                !!user?.id && !!payload.creator_id && String(payload.creator_id) === String(user.id);
            setIsGroupCreator(creatorMatch);
            const creatorRow = payload.items.find((m) => m.is_creator);
            const resolvedCreatorHandle =
                payload.creator_handle?.trim() ||
                creatorRow?.handle?.trim() ||
                (creatorMatch ? user?.handle : null) ||
                null;
            if (resolvedCreatorHandle) setGroupCreatorHandle(resolvedCreatorHandle);
        } catch (error) {
            console.error('Error loading group members:', error);
        } finally {
            setMembersLoading(false);
        }
    }, [chatGroupId, user?.id]);

    useEffect(() => {
        if ((!showChatInfo && !inviteOpen) || !isGroupThread || !chatGroupId) return;
        void loadGroupMembers();
    }, [showChatInfo, inviteOpen, isGroupThread, chatGroupId, loadGroupMembers]);

    const loadMessages = async (reset: boolean = false) => {
        if (!user?.handle) return;
        if (!reset && inFlightInitialLoadRef.current) return;
        const pageSize = isGroupThread ? GROUP_THREAD_PAGE_SIZE : DM_THREAD_PAGE_SIZE;
        const epoch = reset ? ++threadRequestEpochRef.current : threadRequestEpochRef.current;
        inFlightInitialLoadRef.current = true;
        if (reset) {
            setThreadCursor(null);
            setThreadHasMore(false);
            threadCursorRef.current = null;
            hasMoreOlderRef.current = false;
            isLoadingOlderRef.current = false;
            requestedOlderCursorsRef.current.clear();
            pendingUpdatesRef.current = [];
            setPendingUpdateCount(0);
            fillPassCountRef.current = 0;
            shouldAutoScrollRef.current = true;
            setLoading(true);
        }
        try {
            const page = isGroupThread && chatGroupId
                ? await fetchGroupThreadMessagesPage(chatGroupId, null, pageSize)
                : await fetchConversationMessagesPage(user.handle, handle, null, pageSize);
            if (!isMountedRef.current || epoch !== threadRequestEpochRef.current) return;
            if (DEBUG_MESSAGE_PAGING) {
                console.info('[RN Messages][dm][initial-page]', {
                    handle: isGroupThread ? chatGroupId : handle,
                    count: page.items.length,
                    nextCursor: page.nextCursor,
                    hasMore: page.hasMore,
                });
            }
            if (!reset && isGroupThread && messagesRef.current.length > 0) {
                // Non-destructive refresh/poll: keep paginated older history intact and
                // route any genuinely new incoming messages through the bottom-anchor queue.
                routeIncomingGroupMessages(page.items);
            } else {
                setMessages(dedupeChatMessages(page.items));
                setThreadCursor(page.nextCursor);
                setThreadHasMore(page.hasMore);
                threadCursorRef.current = page.nextCursor;
                hasMoreOlderRef.current = page.hasMore;
            }
            // Re-bind an armed reply target across the reload: if the user tapped
            // Reply on an optimistic/locally-rendered message, its temporary ID
            // no longer exists once server rows land. Swap in the matching server
            // message (same sender + text, close timestamp) so the outgoing
            // mutation carries the real parent ID.
            setReplyingTo((prev) => {
                if (!prev) return prev;
                if (page.items.some((m) => m.id === prev.id)) return prev;
                const match = page.items.find(
                    (m) =>
                        m.senderHandle === prev.senderHandle &&
                        (m.text ?? '') === (prev.text ?? '') &&
                        Math.abs(m.timestamp - prev.timestamp) < 15000,
                );
                return match ?? prev;
            });
            if (isGroupThread && 'groupName' in page && typeof page.groupName === 'string' && page.groupName) {
                setGroupName(page.groupName);
                setGroupAvatarUrl((page as any).groupAvatarUrl || undefined);
                const pageCreatorId = (page as any).groupCreatorId;
                const pageCreatorHandle = (page as any).groupCreatorHandle;
                if (pageCreatorId && user?.id && String(pageCreatorId) === String(user.id)) {
                    setIsGroupCreator(true);
                }
                if (typeof pageCreatorHandle === 'string' && pageCreatorHandle.trim()) {
                    setGroupCreatorHandle(pageCreatorHandle.trim());
                }
            }
        } catch (error) {
            console.error('Error loading messages:', error);
        } finally {
            if (epoch === threadRequestEpochRef.current) {
                inFlightInitialLoadRef.current = false;
            }
            if (isMountedRef.current) {
                setLoading(false);
            }
        }
    };

    const loadMessagesRef = useRef(loadMessages);
    loadMessagesRef.current = loadMessages;
    const openedThreadKeyRef = useRef<string | null>(null);
    useEffect(() => {
        if (!isScreenFocused) return;
        const key = isGroupThread ? `g:${chatGroupId || ''}` : `d:${handle || ''}`;
        if (openedThreadKeyRef.current !== key) {
            openedThreadKeyRef.current = key;
            return;
        }
        void loadMessagesRef.current(false);
    }, [isScreenFocused, isGroupThread, chatGroupId, handle]);

    useEffect(() => {
        if (livePollTimerRef.current) {
            clearInterval(livePollTimerRef.current);
            livePollTimerRef.current = null;
        }
        if (!isGroupThread || !chatGroupId || !isScreenFocused || !user?.handle) return;
        livePollTimerRef.current = setInterval(() => {
            if (!isMountedRef.current || inFlightInitialLoadRef.current) return;
            void loadMessagesRef.current(false);
        }, GROUP_LIVE_POLL_INTERVAL_MS);
        return () => {
            if (livePollTimerRef.current) {
                clearInterval(livePollTimerRef.current);
                livePollTimerRef.current = null;
            }
        };
    }, [isGroupThread, chatGroupId, isScreenFocused, user?.handle]);

    const handlePickAndUpdateGroupAvatar = () => {
        if (!chatGroupId || !isGroupAdmin || groupAvatarBusy) return;
        launchImageLibrary(
            {
                mediaType: 'photo',
                selectionLimit: 1,
                quality: 0.8,
            },
            trackPickerCallback((response) => {
                if (response.didCancel) return;
                if (response.errorCode) {
                    showAlert({
                        title: 'Photo error',
                        message: response.errorMessage || 'Could not open your photo library.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                    return;
                }
                const uri = response.assets?.[0]?.uri;
                if (!uri) return;
                void (async () => {
                    setGroupAvatarBusy(true);
                    try {
                        let hostedUrl = uri;
                        if (isLaravelApiEnabled()) {
                            let uploadUri = uri;
                            try {
                                const { compressImageForUploadNative } = await import(
                                    '../utils/transcodeVideoForUploadNative'
                                );
                                const { AVATAR_IMAGE_MAX_EDGE } = await import('../utils/compressImageForUpload');
                                uploadUri = await compressImageForUploadNative(uri, {
                                    maxEdge: AVATAR_IMAGE_MAX_EDGE,
                                });
                            } catch {
                                // Keep original picker URI if compression fails.
                            }
                            const upload = await uploadFileFromUri(uploadUri, 'image/jpeg');
                            const resolved = upload.fileUrl || upload.url || '';
                            if (!resolved) {
                                throw new Error('Could not upload group photo.');
                            }
                            hostedUrl = resolved;
                        }
                        const saved = await updateChatGroupAvatar(chatGroupId, hostedUrl);
                        setGroupAvatarUrl(saved?.avatar_url || hostedUrl);
                        void loadMessages(false);
                    } catch (error) {
                        showAlert({
                            title: 'Could not update photo',
                            message: chatGroupApiError(error, 'Could not update group photo right now.'),
                            icon: 'alert',
                            confirmButtonText: 'OK',
                        });
                    } finally {
                        setGroupAvatarBusy(false);
                    }
                })();
            }),
        );
    };

    const handleRemoveGroupAvatar = async () => {
        if (!chatGroupId || !isGroupAdmin || groupAvatarBusy) return;
        setGroupAvatarBusy(true);
        try {
            await updateChatGroupAvatar(chatGroupId, null);
            setGroupAvatarUrl(undefined);
            void loadMessages(false);
        } catch (error) {
            showAlert({
                title: 'Could not remove photo',
                message: chatGroupApiError(error, 'Could not remove group photo right now.'),
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setGroupAvatarBusy(false);
        }
    };

    const handleRenameGroup = async () => {
        if (!chatGroupId || renameBusy) return;
        const next = renameDraft.trim();
        if (!next) {
            showAlert({
                title: 'Name required',
                message: 'Type a group name.',
                icon: 'info',
                confirmButtonText: 'OK',
            });
            return;
        }
        setRenameBusy(true);
        try {
            const saved = await renameChatGroup(chatGroupId, next);
            setGroupName(saved?.name?.trim() || next);
            setEditingGroupName(false);
            await loadMessages(true);
        } catch (error) {
            showAlert({
                title: 'Could not rename',
                message: chatGroupApiError(error, 'Could not rename this group right now.'),
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setRenameBusy(false);
        }
    };

    const handleDeleteGroup = async () => {
        if (!chatGroupId) return;
        try {
            await deleteChatGroup(chatGroupId);
            setShowChatInfo(false);
            showAlert({
                title: 'Group deleted',
                message: `"${groupName}" is gone for everyone.`,
                icon: 'success',
                confirmButtonText: 'OK',
                onConfirm: () => {
                    if (navigation.canGoBack()) navigation.goBack();
                    else navigateMainTab(navigation, 'Inbox');
                },
            });
        } catch (error) {
            showAlert({
                title: 'Could not delete group',
                message: chatGroupApiError(error, 'Could not delete this group right now.'),
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const confirmDeleteGroup = () => {
        showAlert({
            title: `Delete "${groupName}"?`,
            message: 'This removes the group for everyone in it.',
            icon: 'alert',
            confirmButtonText: 'Delete group',
            cancelButtonText: 'Cancel',
            showCancelButton: true,
            onConfirm: () => {
                void handleDeleteGroup();
            },
        });
    };

    const applyMemberRole = async (member: ChatGroupMemberRow, role: 'admin' | 'member') => {
        if (!chatGroupId || memberActionBusy) return;
        setMemberActionBusy(true);
        try {
            await setChatGroupMemberRole(chatGroupId, member.user_id, role);
            setManagedMember(null);
            await Promise.all([loadGroupMembers(), loadMessages(true)]);
        } catch (error) {
            showAlert({
                title: 'Could not update admin',
                message: chatGroupApiError(error, 'Could not change that role right now.'),
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setMemberActionBusy(false);
        }
    };

    const confirmRemoveMember = (member: ChatGroupMemberRow) => {
        const label = member.handle || 'this person';
        showAlert({
            title: `Remove @${label}?`,
            message: 'They will need a new invite to come back.',
            icon: 'alert',
            confirmButtonText: 'Remove',
            cancelButtonText: 'Cancel',
            showCancelButton: true,
            onConfirm: () => {
                if (!chatGroupId) return;
                void (async () => {
                    setMemberActionBusy(true);
                    try {
                        await removeChatGroupMember(chatGroupId, member.user_id);
                        setManagedMember(null);
                        await Promise.all([loadGroupMembers(), loadMessages(true)]);
                    } catch (error) {
                        showAlert({
                            title: 'Could not remove',
                            message: chatGroupApiError(error, 'Could not remove that person right now.'),
                            icon: 'alert',
                            confirmButtonText: 'OK',
                        });
                    } finally {
                        setMemberActionBusy(false);
                    }
                })();
            },
        });
    };

    const revealOlderLoader = () => {
        if (olderLoaderHideTimerRef.current) {
            clearTimeout(olderLoaderHideTimerRef.current);
            olderLoaderHideTimerRef.current = null;
        }
        olderLoaderShownAtRef.current = Date.now();
        setOlderLoaderVisible(true);
    };

    const hideOlderLoader = () => {
        const elapsed = Date.now() - olderLoaderShownAtRef.current;
        const wait = Math.max(0, 900 - elapsed);
        if (olderLoaderHideTimerRef.current) clearTimeout(olderLoaderHideTimerRef.current);
        olderLoaderHideTimerRef.current = setTimeout(() => {
            olderLoaderHideTimerRef.current = null;
            setOlderLoaderVisible(false);
        }, wait);
    };

    const loadOlderMessages = async () => {
        const cursor = threadCursorRef.current;
        if (!user?.handle || !hasMoreOlderRef.current || !cursor || isLoadingOlderRef.current) return;
        if (requestedOlderCursorsRef.current.has(cursor)) return;
        const epoch = threadRequestEpochRef.current;
        const pageSize = isGroupThread ? GROUP_THREAD_PAGE_SIZE : DM_THREAD_PAGE_SIZE;
        isLoadingOlderRef.current = true;
        requestedOlderCursorsRef.current.add(cursor);
        setLoadingOlder(true);
        if (!isGroupThread && allowOlderLoadRef.current) revealOlderLoader();
        try {
            const page = isGroupThread && chatGroupId
                ? await fetchGroupThreadMessagesPage(chatGroupId, cursor, pageSize)
                : await fetchConversationMessagesPage(user.handle, handle, cursor, pageSize);
            if (!isMountedRef.current || epoch !== threadRequestEpochRef.current) return;
            if (DEBUG_MESSAGE_PAGING) {
                console.info('[RN Messages][dm][older-page]', {
                    handle: isGroupThread ? chatGroupId : handle,
                    count: page.items.length,
                    requestCursor: cursor,
                    nextCursor: page.nextCursor,
                    hasMore: page.hasMore,
                });
            }
            if (page.items.length > 0) {
                setMessages((prev) => dedupeChatMessages([...page.items, ...prev]));
            }
            if (isGroupThread && 'groupName' in page && typeof page.groupName === 'string' && page.groupName) {
                setGroupName(page.groupName);
                setGroupAvatarUrl((page as any).groupAvatarUrl || undefined);
                const pageCreatorId = (page as any).groupCreatorId;
                const pageCreatorHandle = (page as any).groupCreatorHandle;
                if (pageCreatorId && user?.id && String(pageCreatorId) === String(user.id)) {
                    setIsGroupCreator(true);
                }
                if (typeof pageCreatorHandle === 'string' && pageCreatorHandle.trim()) {
                    setGroupCreatorHandle(pageCreatorHandle.trim());
                }
            }
            const nextCursor = page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : null;
            const nextHasMore = Boolean(page.hasMore) && Boolean(nextCursor) && page.items.length > 0;
            threadCursorRef.current = nextCursor;
            hasMoreOlderRef.current = nextHasMore;
            setThreadCursor(nextCursor);
            setThreadHasMore(nextHasMore);
            setNearOlderEnd(false);
        } catch (error) {
            requestedOlderCursorsRef.current.delete(cursor);
            console.error('Error loading older messages:', error);
        } finally {
            if (epoch === threadRequestEpochRef.current) {
                isLoadingOlderRef.current = false;
            }
            if (isMountedRef.current) {
                setLoadingOlder(false);
                if (!isGroupThread) hideOlderLoader();
            }
        }
    };

    const dmViewportFilled =
        dmListViewportH > 0 && dmListContentH > 0 && dmListContentH + 48 >= dmListViewportH;

    useEffect(() => {
        if (messages.length === 0) return;
        if (dmViewportFilled) return;
        setHydratedMessageIds((prev) => {
            let changed = false;
            const next = new Set(prev);
            for (const msg of messages) {
                if (!next.has(msg.id)) {
                    next.add(msg.id);
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [messages, dmViewportFilled]);

    useEffect(() => {
        if (loading || loadingOlder) return;
        if (!threadHasMore || !threadCursor) return;
        if (dmListViewportH <= 0 || dmListContentH <= 0) return;
        if (dmViewportFilled) return;
        if (fillPassCountRef.current >= DM_THREAD_FILL_MAX_PASSES) return;
        fillPassCountRef.current += 1;
        void loadOlderMessages();
        // loadOlderMessages reads paging refs, so the effect only needs the fill signals.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, loadingOlder, threadHasMore, threadCursor, dmListViewportH, dmListContentH, dmViewportFilled, messages.length]);

    /** Quote context for whichever send fires next (text, image, sticker, voice). */
    const buildReplyToPayload = (): ChatMessage['replyTo'] => {
        if (!replyingTo) return undefined;
        // Resolve the target against the CURRENT message list at send time, not
        // the object captured when Reply was tapped: an optimistic parent will
        // have been reloaded under its server UUID by now, and that is the ID
        // that must reach the mutation.
        const target = messagesById.get(replyingTo.id) ?? replyingTo;
        const preview = previewFromMessage(target, sharedPosts);
        return {
            messageId: target.id,
            text: preview.text,
            senderHandle: target.senderHandle,
            imageUrl: preview.imageUrl || preview.thumbUrl,
            thumbUrl: preview.thumbUrl || preview.imageUrl,
            // Carry the media type even when the poster hasn't resolved yet
            // (sharedPosts may still be loading) so the quote is never
            // downgraded to a plain text reply on other clients / reload.
            ...(preview.thumbUrl || preview.isVideo
                ? { mediaType: (preview.isVideo ? 'video' : 'image') as 'image' | 'video' }
                : {}),
        };
    };

    /**
     * Swap an optimistic row for its server-persisted row IN PLACE.
     * Never refetch the thread on send: a full reload rebuilds every row,
     * remounting adjacent media (the "Video unavailable" flash) and jumping
     * scroll. The local `replyTo` payload is kept as a fallback so the quoted
     * preview survives even if the server serialization comes back thin;
     * every other row keeps its object identity, so memoized rows don't move.
     */
    const reconcileSentMessage = (optimistic: ChatMessage, serverMsg: ChatMessage | undefined) => {
        if (!serverMsg) return;
        const merged: ChatMessage = {
            ...serverMsg,
            replyTo: serverMsg.replyTo ?? optimistic.replyTo,
            imageUrl: serverMsg.imageUrl ?? optimistic.imageUrl,
            audioUrl: serverMsg.audioUrl ?? optimistic.audioUrl,
            text: serverMsg.text ?? optimistic.text,
            read: Boolean(serverMsg.read || optimistic.read),
        };
        setMessages((prev) =>
            upsertChatMessage(
                prev.filter((m) => m.id !== optimistic.id),
                merged,
            ),
        );
        if (merged.id) {
            setHydratedMessageIds((prev) => {
                if (prev.has(merged.id)) return prev;
                const next = new Set(prev);
                next.add(merged.id);
                return next;
            });
        }
    };

    const handleSend = async () => {
        if (!messageText.trim() || !user?.handle) return;

        const draftText = messageText.trim();
        if (editingMessage) {
            if (isGroupThread) {
                showAlert({
                    title: 'Edit unavailable',
                    message: 'Editing is currently available for direct messages only.',
                    icon: 'info',
                    confirmButtonText: 'OK',
                });
                setEditingMessage(null);
                setMessageText('');
                return;
            }
            try {
                const target = editingMessage;
                setMessages((prev) => prev.map((m) => (m.id === target.id ? { ...m, text: draftText } : m)));
                const updated = await editMessage(target.id, draftText, user.handle, handle);
                if (updated) {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === target.id
                                ? { ...m, ...updated, text: updated.text ?? draftText, replyTo: updated.replyTo ?? m.replyTo }
                                : m,
                        ),
                    );
                }
                setEditingMessage(null);
                setMessageText('');
            } catch (error) {
                const target = editingMessage;
                setMessages((prev) => prev.map((m) => (m.id === target.id ? target : m)));
                console.error('Error editing message:', error);
                showAlert({
                    title: 'Could not edit',
                    message: 'This message was not changed.',
                    icon: 'info',
                    confirmButtonText: 'OK',
                });
            }
            return;
        }

        const replyToPayload = buildReplyToPayload();

        const newMessage: ChatMessage = {
            id: Date.now().toString(),
            senderHandle: user.handle,
            text: draftText,
            timestamp: Date.now(),
            replyTo: replyToPayload,
        };

        if (isGroupThread && pendingUpdatesRef.current.length > 0) {
            flushPendingUpdates(false);
        }
        distanceFromBottomRef.current = 0;
        isNearBottomRef.current = true;
        shouldAutoScrollRef.current = true;
        setMessages((prev) => upsertChatMessage(prev, newMessage));
        setMessageText('');
        scrollMessagesToBottom(true);

        try {
            const serverMsg =
                isGroupThread && chatGroupId
                    ? await appendGroupChatMessage(user.handle, chatGroupId, { text: newMessage.text, replyTo: replyToPayload })
                    : await appendMessage(user.handle, handle, { text: newMessage.text, replyTo: replyToPayload });
            // Optimistic row is safely in the list with its quote intact —
            // swap in the server row (real UUID/timestamp) and only then
            // consume the reply state.
            reconcileSentMessage(newMessage, serverMsg);
            setReplyingTo(null);
        } catch (error) {
            console.error('Error sending message:', error);
        }
    };

    const openMessageActions = useCallback((item: ChatMessage) => {
        setMessageActionsTarget(item);
    }, []);

    const closeMessageActions = () => setMessageActionsTarget(null);

    const messageActionList = (item: ChatMessage): DmMessageAction[] => {
        const fromMe = sameDmHandle(item.senderHandle, user?.handle);
        const actions: DmMessageAction[] = [
            {
                key: 'reply',
                label: 'Reply',
                icon: 'arrow-undo',
                onPress: () => {
                    setReplyingTo(item);
                    setEditingMessage(null);
                },
            },
        ];
        if (item.storyId) {
            actions.push({
                key: 'view-story',
                label: 'View story',
                icon: 'image-outline',
                onPress: () => {
                    navigation.navigate('Stories', {
                        openUserHandle: item.senderHandle || handle,
                        openStoryId: item.storyId,
                    });
                },
            });
        }
        if (fromMe) {
            actions.push({
                key: 'edit',
                label: 'Edit',
                icon: 'create-outline',
                onPress: () => {
                    setEditingMessage(item);
                    setReplyingTo(null);
                    setMessageText(item.text || '');
                },
            });
        }
        actions.push({
            key: 'forward',
            label: 'Forward',
            icon: 'share-outline',
            onPress: () => {
                void handleForwardMessage(item);
            },
        });
        if (item.text) {
            actions.push({
                key: 'copy',
                label: 'Copy text',
                icon: 'copy-outline',
                onPress: () => {
                    Clipboard.setString(item.text || '');
                    showAlert({
                        title: 'Copied',
                        message: 'Message text copied to clipboard.',
                        icon: 'success',
                        confirmButtonText: 'OK',
                    });
                },
            });
        }
        if (fromMe) {
            actions.push({
                key: 'delete',
                label: 'Delete message',
                icon: 'trash-outline',
                destructive: true,
                onPress: () => {
                    confirmDeleteMessage(item);
                },
            });
        }
        if (!fromMe) {
            actions.push({
                key: 'profile',
                label: 'View profile',
                icon: 'person-outline',
                onPress: () => {
                    navigation.navigate('ViewProfile', { handle: item.senderHandle });
                },
            });
            actions.push({
                key: 'report',
                label: 'Report',
                icon: 'alert-circle-outline',
                destructive: true,
                onPress: () => {
                    handleReportMessage(item);
                },
            });
        }
        return actions;
    };

    const confirmDeleteMessage = (item: ChatMessage) => {
        if (!user?.handle || !sameDmHandle(item.senderHandle, user.handle)) return;
        showAlert({
            title: 'Delete this message?',
            message: 'It will be removed from this chat for both of you.',
            icon: 'alert',
            confirmButtonText: 'Delete',
            showCancelButton: true,
            cancelButtonText: 'Cancel',
            onConfirm: () => {
                const previous = messages;
                setMessages((prev) => prev.filter((m) => m.id !== item.id));
                setReplyingTo((prev) => (prev?.id === item.id ? null : prev));
                setEditingMessage((prev) => (prev?.id === item.id ? null : prev));
                void (async () => {
                    try {
                        await deleteChatMessage(user.handle, item.id, {
                            otherHandle: isGroupThread ? undefined : handle,
                            chatGroupId: isGroupThread ? String(chatGroupId) : undefined,
                        });
                    } catch {
                        setMessages(previous);
                        showAlert({
                            title: 'Delete failed',
                            message: 'Could not delete this message right now.',
                            icon: 'alert',
                            confirmButtonText: 'OK',
                        });
                    }
                })();
            },
        });
    };

    const handleForwardMessage = async (item: ChatMessage) => {
        if (!user?.handle) return;
        try {
            const conversations = await listConversations(user.handle);
            const dmTargets = conversations
                .filter((conv) => conv.kind === 'dm' && !!conv.otherHandle)
                .map((conv) => conv.otherHandle)
                .filter((target) => !isGroupThread ? target !== handle : true)
                .slice(0, 8);
            if (dmTargets.length === 0) {
                showAlert({
                    title: 'No conversations',
                    message: 'No other direct conversations available to forward to.',
                    icon: 'info',
                    confirmButtonText: 'OK',
                });
                return;
            }
            showMenu({
                title: 'Forward message',
                subtitle: 'Choose conversation',
                options: dmTargets.map((target) => ({
                    label: target,
                    onPress: () => {
                        void (async () => {
                            try {
                                await appendMessage(user.handle, target, {
                                    text: item.text ? `Forwarded: ${item.text}` : undefined,
                                    imageUrl: item.imageUrl,
                                    audioUrl: item.audioUrl,
                                });
                                showAlert({
                                    title: 'Forwarded',
                                    message: `Sent to ${target}`,
                                    icon: 'success',
                                    confirmButtonText: 'OK',
                                });
                            } catch {
                                showAlert({
                                    title: 'Forward failed',
                                    message: 'Could not forward this message right now.',
                                    icon: 'alert',
                                    confirmButtonText: 'OK',
                                });
                            }
                        })();
                    },
                })),
            });
        } catch {
            showAlert({
                title: 'Forward failed',
                message: 'Could not load conversations right now.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const handleReportMessage = (item: ChatMessage) => {
        showMenu({
            title: 'Report message',
            subtitle: `Why are you reporting ${item.senderHandle}'s message?`,
            options: [
                {
                    label: 'Spam',
                    onPress: () => {
                        showAlert({
                            title: 'Reported',
                            message: 'Thanks. We have flagged this message for spam review.',
                            icon: 'success',
                            confirmButtonText: 'OK',
                        });
                    },
                },
                {
                    label: 'Harassment',
                    onPress: () => {
                        showAlert({
                            title: 'Reported',
                            message: 'Thanks. We have flagged this message for harassment review.',
                            icon: 'success',
                            confirmButtonText: 'OK',
                        });
                    },
                },
                {
                    label: 'Other',
                    onPress: () => {
                        showAlert({
                            title: 'Reported',
                            message: 'Thanks. We have flagged this message for review.',
                            icon: 'success',
                            confirmButtonText: 'OK',
                        });
                    },
                    destructive: true,
                },
            ],
        });
    };

    const handleToggleReaction = useCallback((messageId: string, emoji: string) => {
        if (!user?.handle) return;
        const previous = messageReactions;
        setMessageReactions((prev) => {
            const existing = prev[messageId] || [];
            const next = [...existing];
            const reactionIdx = next.findIndex((r) => r.emoji === emoji);
            if (reactionIdx >= 0) {
                const users = next[reactionIdx].users;
                if (users.includes(user.handle)) {
                    const filteredUsers = users.filter((u) => u !== user.handle);
                    if (filteredUsers.length === 0) {
                        next.splice(reactionIdx, 1);
                    } else {
                        next[reactionIdx] = { ...next[reactionIdx], users: filteredUsers };
                    }
                } else {
                    next[reactionIdx] = { ...next[reactionIdx], users: [...users, user.handle] };
                }
            } else {
                next.push({ emoji, users: [user.handle] });
            }
            return { ...prev, [messageId]: next };
        });
        if (!isLaravelApiEnabled()) return;
        void toggleMessageReaction(messageId, emoji)
            .then((reactions) => {
                if (!reactions) return;
                setMessageReactions((prev) => ({ ...prev, [messageId]: reactions }));
                setMessages((prev) => prev.map((msg) => (msg.id === messageId ? { ...msg, reactions } : msg)));
            })
            .catch((error) => {
                console.error('Reaction failed:', error);
                setMessageReactions(previous);
            });
    }, [messageReactions, user?.handle]);

    /** Instagram-style: add reaction, then pop → fly into the pill on the bubble. */
    const handleReactWithAnimation = useCallback((messageId: string, emoji: string) => {
        if (!user?.handle) return;
        const existing = messageReactions[messageId] || [];
        const reaction = existing.find((r) => r.emoji === emoji);
        const removing = !!reaction?.users.includes(user.handle);
        handleToggleReaction(messageId, emoji);
        if (removing) return;
        setReactionFly({ messageId, emoji, target: null });
    }, [handleToggleReaction, messageReactions, user?.handle]);

    const pickGroupAvatar = () => {
        launchImageLibrary(
            {
                mediaType: 'photo',
                selectionLimit: 1,
                includeBase64: true,
                quality: 0.8,
            },
            trackPickerCallback((response) => {
                if (response.didCancel) return;
                if (response.errorCode) {
                    showAlert({
                        title: 'Photo error',
                        message: response.errorMessage || 'Could not open your photo library.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                    return;
                }
                const asset = response.assets?.[0];
                if (!asset) return;
                const uri = asset.uri;
                if (!uri) return;
                setNewGroupAvatarDataUrl(uri);
            }),
        );
    };

    const handleCreateGroup = async () => {
        if (!user?.handle || creatingGroup) return;
        const trimmed = newGroupName.trim();
        if (!trimmed) {
            showAlert({
                title: 'Group name required',
                message: 'Enter a group name to continue.',
                icon: 'info',
                confirmButtonText: 'OK',
            });
            return;
        }
        setCreatingGroup(true);
        try {
            let avatarUrl: string | null = null;
            if (newGroupAvatarDataUrl) {
                if (isLaravelApiEnabled()) {
                    let uploadUri = newGroupAvatarDataUrl;
                    try {
                        const { compressImageForUploadNative } = await import('../utils/transcodeVideoForUploadNative');
                        const { AVATAR_IMAGE_MAX_EDGE } = await import('../utils/compressImageForUpload');
                        uploadUri = await compressImageForUploadNative(newGroupAvatarDataUrl, {
                            maxEdge: AVATAR_IMAGE_MAX_EDGE,
                        });
                    } catch {
                        // Keep picker URI.
                    }
                    const upload = await uploadFileFromUri(uploadUri, 'image/jpeg');
                    avatarUrl = upload.fileUrl || upload.url || null;
                    if (!avatarUrl) {
                        throw new Error('Could not upload group photo');
                    }
                } else {
                    avatarUrl = newGroupAvatarDataUrl;
                }
            }
            const created = await createChatGroup(trimmed, user.handle, avatarUrl);
            if (!created?.id) {
                showAlert({
                    title: 'Create failed',
                    message: 'Could not create group right now.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
                return;
            }
            setCreateGroupOpen(false);
            setNewGroupName('');
            setNewGroupAvatarDataUrl(undefined);
            navigation.replace('Messages', {
                chatGroupId: created.id,
                kind: 'group',
                groupName: trimmed,
            });
        } catch (error) {
            console.error('Error creating group:', error);
            showAlert({
                title: 'Create failed',
                message: 'Could not create group right now.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setCreatingGroup(false);
        }
    };

    const handleInviteMember = async () => {
        if (!chatGroupId || inviteBusy) return;
        if (!isGroupAdmin) {
            showAlert({
                title: 'Invite failed',
                message: 'Only group admins can send invites.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        const normalized = inviteHandle.trim().replace(/^@/, '');
        if (!normalized) {
            showAlert({
                title: 'Handle required',
                message: 'Type a handle to invite.',
                icon: 'info',
                confirmButtonText: 'OK',
            });
            return;
        }
        setInviteBusy(true);
        try {
            const result = (await inviteUserToChatGroup(chatGroupId, normalized)) as {
                inviteeHandle?: string;
            };
            const invited = result?.inviteeHandle || normalized;
            setInviteOpen(false);
            setInviteHandle('');
            setInviteSuggestions([]);
            showAlert({
                title: isLaravelApiEnabled() ? 'Invite sent' : 'Member added',
                message: isLaravelApiEnabled()
                    ? `@${invited} will see this invite in notifications.`
                    : `${invited} was added to this group (mock mode — no server notifications).`,
                icon: 'success',
                confirmButtonText: 'OK',
            });
        } catch (error) {
            const apiBody =
                error && typeof error === 'object' && 'response' in error
                    ? (error as { response?: { error?: string; message?: string; errors?: unknown } }).response
                    : undefined;
            console.error('Invite failed:', error, apiBody);
            const apiMessage =
                (typeof apiBody?.message === 'string' && apiBody.message) ||
                (typeof apiBody?.error === 'string' && apiBody.error) ||
                (error instanceof Error ? error.message : null);
            showAlert({
                title: 'Invite failed',
                message: apiMessage || 'Could not send invite right now.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setInviteBusy(false);
        }
    };

    const openHeaderActions = () => {
        setShowChatInfo(true);
    };

    const formatMessageClock = useCallback((ts: number) => {
        try {
            return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch {
            return timeAgo(ts);
        }
    }, []);

    const handleToggleDmBubbleStyle = async (style: DmSentBubbleStyle) => {
        setDmSentStyle(style);
        await setDmSentBubblePreference(style);
    };

    const handleToggleMuteFromSheet = async () => {
        if (!user?.handle || !handle || isGroupThread) return;
        try {
            if (isMuted) {
                await unmuteConversation(user.handle, handle);
                setIsMuted(false);
            } else {
                await muteConversation(user.handle, handle);
                setIsMuted(true);
            }
            setShowChatInfo(false);
        } catch {
            showAlert({
                title: 'Action failed',
                message: 'Could not update mute state right now.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const presentDmCompose = (draft: Omit<DmComposeDraft, 'caption'>) => {
        setImageCompose({ ...draft, caption: '' });
        if (draft.previewUri) return;
        const source = draft.imageUrl;
        const isVideo = draft.isVideo === true;
        void resolveDmPreviewUri(source, isVideo).then((previewUri) => {
            if (!previewUri) return;
            setImageCompose((prev) =>
                prev && prev.imageUrl === source && !prev.previewUri ? { ...prev, previewUri } : prev,
            );
        });
    };

    const openAttachSheet = () => {
        if (!user?.handle) return;
        Keyboard.dismiss();
        setAttachSheetOpen(true);
        setRecentFilesLoading(true);
        void (async () => {
            try {
                const allowed = await ensureGalleryMediaPermission();
                if (!allowed) {
                    setRecentFiles([]);
                    return;
                }
                setRecentFiles(await listDmRecentMedia(24));
            } catch (err) {
                console.warn('DM recent files failed', err);
                setRecentFiles([]);
            } finally {
                setRecentFilesLoading(false);
            }
        })();
    };

    const runAfterAttachSheet = (action: () => void) => {
        setAttachSheetOpen(false);
        if (attachActionTimerRef.current) clearTimeout(attachActionTimerRef.current);
        attachActionTimerRef.current = setTimeout(() => {
            attachActionTimerRef.current = null;
            if (isMountedRef.current) action();
        }, 280);
    };

    const openDmCamera = () => {
        if (!user?.handle) return;
        Keyboard.dismiss();
        void (async () => {
            const allowed = await requestInAppCameraAccess('video');
            if (!allowed) {
                showAlert({
                    title: 'Camera access needed',
                    message: 'Allow the camera and microphone so you can take a photo or a 15 second clip.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
                return;
            }
            setDmCameraMode('photo');
        })();
    };

    const acceptDmCameraCapture = (media: { uri: string; type: string; fileName: string; duration?: number }) => {
        const uri = String(media.uri || '').trim();
        if (!uri) return;
        const isVideo = dmMediaIsVideo(media.type, media.fileName, uri);
        const seconds = cameraClipSeconds(media.duration);
        if (isVideo && seconds > DM_CAMERA_VIDEO_SEC + 0.4) {
            setDmCameraMode(null);
            showAlert({
                title: '15 second limit',
                message: 'Camera clips in chat are limited to 15 seconds. Record a shorter one.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        setDmCameraMode(null);
        presentDmCompose({
            imageUrl: uri,
            mime: media.type,
            fileName: media.fileName,
            isVideo,
        });
    };

    const openDmGallery = () => {
        if (!user?.handle) return;
        void (async () => {
            try {
                const picked = await pickFromFullGallery(1, { mediaType: 'any' });
                if (picked === 'denied') {
                    showAlert({
                        title: 'Gallery access needed',
                        message: 'Allow access to your photos and videos so you can attach one to this chat.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                    return;
                }
                if (picked === 'cancel') return;
                const asset = picked[0];
                const uri = String(asset?.uri || '').trim();
                if (!uri) return;
                const mime = String(asset?.type || '');
                const fileName = asset?.fileName || undefined;
                const localUri = await materializeDmFile(uri);
                presentDmCompose({
                    imageUrl: localUri,
                    mime,
                    fileName,
                    isVideo: dmMediaIsVideo(mime, fileName, uri),
                });
            } catch (err: unknown) {
                showAlert({
                    title: 'Gallery error',
                    message: err instanceof Error ? err.message : 'Could not open your gallery.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
            }
        })();
    };

    const sendDmFileNote = async (localUri: string, mime: string, fileName: string) => {
        if (!user?.handle) return;
        let hosted = localUri;
        try {
            if (isLaravelApiEnabled()) {
                const upload = await uploadFileFromUri(localUri, mime || 'application/octet-stream', fileName || `dm-${Date.now()}`);
                hosted = String(upload.fileUrl || upload.url || '').trim();
                if (!isPublicMessageImageUrl(hosted)) {
                    throw new Error('Upload did not return a public file URL.');
                }
            }
        } catch (error) {
            showAlert({
                title: 'Upload failed',
                message: error instanceof Error ? error.message : 'Could not upload this file.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        const replyToPayload = buildReplyToPayload();
        const text = `📎 ${fileName || 'File'}\n${hosted}`;
        const optimistic: ChatMessage = {
            id: `${Date.now()}-file`,
            senderHandle: user.handle,
            text,
            timestamp: Date.now(),
            replyTo: replyToPayload,
        };
        shouldAutoScrollRef.current = true;
        setMessages((prev) => upsertChatMessage(prev, optimistic));
        try {
            const serverMsg =
                isGroupThread && chatGroupId
                    ? await appendGroupChatMessage(user.handle, chatGroupId, { text, replyTo: replyToPayload })
                    : await appendMessage(user.handle, handle, { text, replyTo: replyToPayload });
            reconcileSentMessage(optimistic, serverMsg);
        } catch (error) {
            console.error('Error sending file message:', error);
            showAlert({
                title: 'Send failed',
                message: 'Could not send that file.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setReplyingTo(null);
        }
    };

    const openDmDocument = () => {
        if (!user?.handle) return;
        void (async () => {
            try {
                const picked = await pickDmDocument();
                if (!picked) return;
                if (dmMediaIsVisual(picked.mime, picked.name, picked.uri)) {
                    presentDmCompose({
                        imageUrl: picked.uri,
                        mime: picked.mime,
                        fileName: picked.name,
                        isVideo: dmMediaIsVideo(picked.mime, picked.name, picked.uri),
                    });
                    return;
                }
                await sendDmFileNote(picked.uri, picked.mime, picked.name);
            } catch (err: unknown) {
                showAlert({
                    title: 'File error',
                    message: err instanceof Error ? err.message : 'Could not open your files.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
            }
        })();
    };

    const openRecentDmFile = (item: DmRecentFile) => {
        runAfterAttachSheet(() => {
            void (async () => {
                try {
                    const localUri = await materializeDmFile(item.uri);
                    presentDmCompose({
                        imageUrl: localUri,
                        mime: item.mime,
                        fileName: item.name,
                        previewUri: item.thumbUri,
                        isVideo: item.isVideo,
                    });
                } catch (err: unknown) {
                    showAlert({
                        title: 'File error',
                        message: err instanceof Error ? err.message : 'Could not open that file.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                }
            })();
        });
    };

    const handleCancelImageCompose = () => {
        if (imageComposeSendingRef.current) return;
        setImageCompose(null);
    };

    const handleSendImageWithCaption = async () => {
        if (!imageCompose || !user?.handle || imageComposeSendingRef.current) return;
        const localImageUrl = imageCompose.imageUrl;
        const trimmedCaption = imageCompose.caption.trim();
        const sendingVideo = imageCompose.isVideo === true;
        const replyToPayload = buildReplyToPayload();
        imageComposeSendingRef.current = true;
        setImageComposeSending(true);
        let hostedImageUrl: string;
        try {
            hostedImageUrl = await hostDmImageUrl(localImageUrl, {
                mime: imageCompose.mime,
                fileName: imageCompose.fileName,
            });
        } catch (error) {
            console.error('Error uploading DM image:', error);
            imageComposeSendingRef.current = false;
            setImageComposeSending(false);
            showAlert({
                title: 'Upload failed',
                message: error instanceof Error ? error.message : sendingVideo ? 'Could not upload this video. Try again.' : 'Could not upload this photo. Try again.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        const optimistic: ChatMessage = {
            id: `${Date.now()}-img`,
            senderHandle: user.handle,
            imageUrl: hostedImageUrl,
            text: trimmedCaption || undefined,
            timestamp: Date.now(),
            replyTo: replyToPayload,
        };
        setImageCompose(null);
        shouldAutoScrollRef.current = true;
        setMessages((prev) => upsertChatMessage(prev, optimistic));
        try {
            const serverMsg =
                isGroupThread && chatGroupId
                    ? await appendGroupChatMessage(user.handle, chatGroupId, { imageUrl: hostedImageUrl, text: optimistic.text, replyTo: replyToPayload })
                    : await appendMessage(user.handle, handle, { imageUrl: hostedImageUrl, text: optimistic.text, replyTo: replyToPayload });
            reconcileSentMessage(optimistic, serverMsg);
        } catch (error) {
            console.error('Error sending image message:', error);
            showAlert({
                title: 'Send failed',
                message: 'Could not send image message.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            imageComposeSendingRef.current = false;
            setImageComposeSending(false);
            // Quote is consumed by this send — never carry it into the next message.
            setReplyingTo(null);
        }
    };

    const handleSendSticker = async (emoji: string) => {
        if (!user?.handle || !emoji) return;
        if (stickerTargetMessageId) {
            handleReactWithAnimation(stickerTargetMessageId, emoji);
            setStickerTargetMessageId(null);
            setShowStickerPicker(false);
            return;
        }
        const replyToPayload = buildReplyToPayload();
        const optimistic: ChatMessage = {
            id: `${Date.now()}-sticker`,
            senderHandle: user.handle,
            text: emoji,
            timestamp: Date.now(),
            replyTo: replyToPayload,
        };
        setShowStickerPicker(false);
        shouldAutoScrollRef.current = true;
        setMessages((prev) => upsertChatMessage(prev, optimistic));
        try {
            const serverMsg =
                isGroupThread && chatGroupId
                    ? await appendGroupChatMessage(user.handle, chatGroupId, { text: emoji, replyTo: replyToPayload })
                    : await appendMessage(user.handle, handle, { text: emoji, replyTo: replyToPayload });
            reconcileSentMessage(optimistic, serverMsg);
        } catch (error) {
            console.error('Error sending sticker:', error);
            showAlert({
                title: 'Send failed',
                message: 'Could not send sticker.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        } finally {
            setReplyingTo(null);
        }
    };

    const requestMicPermission = async () => {
        if (Platform.OS !== 'android') return true;
        try {
            const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
                title: 'Microphone Permission',
                message: 'Clips needs microphone access to send voice messages.',
                buttonPositive: 'Allow',
                buttonNegative: 'Deny',
            });
            return granted === PermissionsAndroid.RESULTS.GRANTED;
        } catch {
            return false;
        }
    };

    const formatVoiceDuration = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    const normalizePlaybackUri = (uri: string) => {
        const trimmed = uri.trim();
        if (!trimmed) return trimmed;
        if (
            trimmed.startsWith('file://') ||
            trimmed.startsWith('content://') ||
            trimmed.startsWith('http://') ||
            trimmed.startsWith('https://') ||
            trimmed.startsWith('data:')
        ) {
            return trimmed;
        }
        return toFileUri(trimmed);
    };

    const buildVoiceDraftFromSegments = (segments: VoiceDraftSegment[]): VoiceDraftState => {
        const durationSeconds = Math.max(
            1,
            segments.reduce((sum, segment) => sum + segment.durationSeconds, 0),
        );
        let elapsed = 0;
        const offsets = segments.map((segment) => {
            const start = elapsed;
            elapsed += segment.durationSeconds;
            return start;
        });
        voiceDraftSegmentOffsetsRef.current = offsets.length ? offsets : [0];
        const latest = segments[segments.length - 1];
        return {
            audioUrl: latest.audioUrl,
            durationSeconds,
            segments,
            canContinue: true,
        };
    };

    const clearVoiceSegments = () => {
        voiceSegmentsRef.current = [];
        voiceDraftSegmentOffsetsRef.current = [0];
        voiceDraftSegmentIndexRef.current = 0;
    };

    const resolveVoiceDraftAudioUrl = async (draft: VoiceDraftState): Promise<string | null> => {
        const segments = draft.segments?.length
            ? draft.segments
            : [{ audioUrl: draft.audioUrl, durationSeconds: draft.durationSeconds }];
        const urls = segments.map((segment) => segment.audioUrl).filter(Boolean);
        if (!urls.length) return null;
        if (urls.length === 1) return urls[0];

        const { makeSiblingOutputPath, toFfmpegPath, executeFfmpeg } = await import('../utils/ffmpegNative');
        const outputPath = makeSiblingOutputPath(urls[0], 'voice', 'm4a');
        const inputs = urls.map((url) => `-i "${toFfmpegPath(url)}"`).join(' ');
        const filterInputs = urls.map((_, index) => `[${index}:a]`).join('');
        const filter = `${filterInputs}concat=n=${urls.length}:v=0:a=1[outa]`;
        await executeFfmpeg(`-y ${inputs} -filter_complex "${filter}" -map "[outa]" "${outputPath}"`);
        return toFileUri(outputPath);
    };

    const stopVoiceDraftPlayback = async () => {
        voiceDraftPlayingRef.current = false;
        voiceDraftSegmentIndexRef.current = 0;
        try {
            await audioRecorderRef.current.stopPlayer();
            audioRecorderRef.current.removePlayBackListener();
        } catch {
            // ignore
        }
        setIsPlayingVoiceDraft(false);
    };

    const resetVoiceCaptureState = () => {
        setIsRecordingVoice(false);
        setRecordingSeconds(0);
        setRecordingGestureHint('none');
        recordingPathRef.current = null;
        recorderSessionActiveRef.current = false;
    };

    const startVoiceRecording = async (appendSegment = false) => {
        if (!user?.handle || isRecordingVoice) return false;
        if (voiceDraft && !appendSegment) return false;
        const allowed = await requestMicPermission();
        if (!allowed) {
            showAlert({
                title: 'Permission required',
                message: 'Microphone permission is required to record voice messages.',
                icon: 'info',
                confirmButtonText: 'OK',
            });
            return false;
        }
        try {
            setRecordingSeconds(0);
            const path = await audioRecorderRef.current.startRecorder();
            recordingPathRef.current = path || null;
            recorderSessionActiveRef.current = true;
            audioRecorderRef.current.addRecordBackListener((event: any) => {
                const secs = Math.max(0, Math.floor((event.currentPosition || 0) / 1000));
                setRecordingSeconds(secs);
            });
            setIsRecordingVoice(true);
            return true;
        } catch (error) {
            console.error('Voice record start failed:', error);
            resetVoiceCaptureState();
            showAlert({
                title: 'Record failed',
                message: 'Could not start voice recording.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return false;
        }
    };

    const cancelVoiceRecording = async () => {
        try {
            if (recorderSessionActiveRef.current) {
                await audioRecorderRef.current.stopRecorder();
                audioRecorderRef.current.removeRecordBackListener();
            }
        } catch {
            // ignore
        }
        await stopVoiceDraftPlayback();
        resetVoiceCaptureState();
        clearVoiceSegments();
        setVoiceDraft(null);
    };

    const pauseVoiceRecordingForPreview = async () => {
        if (!isRecordingVoiceRef.current || !recorderSessionActiveRef.current) return;
        const durationSeconds = Math.max(1, recordingSeconds);
        try {
            audioRecorderRef.current.removeRecordBackListener();
            const stoppedPath = await audioRecorderRef.current.stopRecorder();
            recorderSessionActiveRef.current = false;
            setIsRecordingVoice(false);
            setRecordingGestureHint('none');
            await stopVoiceDraftPlayback();

            const previewUrl = normalizePlaybackUri(stoppedPath || recordingPathRef.current || '');
            if (!previewUrl) return;

            const segments = [
                ...voiceSegmentsRef.current,
                { audioUrl: previewUrl, durationSeconds },
            ];
            voiceSegmentsRef.current = segments;
            recordingPathRef.current = previewUrl;
            setVoiceDraft(buildVoiceDraftFromSegments(segments));
        } catch (error) {
            console.error('Voice preview finalize failed:', error);
            await cancelVoiceRecording();
            showAlert({
                title: 'Record failed',
                message: 'Could not finish voice recording for preview.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const continueVoiceRecording = async () => {
        if (!voiceDraft?.canContinue || recorderSessionActiveRef.current) return;
        try {
            await stopVoiceDraftPlayback();
            setVoiceDraft(null);
            const started = await startVoiceRecording(true);
            if (!started) return;
        } catch (error) {
            console.error('Voice resume failed:', error);
            showAlert({
                title: 'Record failed',
                message: 'Could not continue voice recording.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const discardVoiceDraft = async () => {
        await stopVoiceDraftPlayback();
        if (recorderSessionActiveRef.current) {
            await cancelVoiceRecording();
            return;
        }
        clearVoiceSegments();
        setVoiceDraft(null);
        setVoiceDraftPlaySeconds(0);
    };

    const sendVoiceDraft = async () => {
        if (!voiceDraft || !user?.handle) return;
        try {
            const audioUrl = await resolveVoiceDraftAudioUrl(voiceDraft);
            if (!audioUrl) {
                showAlert({
                    title: 'Send failed',
                    message: 'Could not prepare voice message.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
                return;
            }
            const replyToPayload = buildReplyToPayload();
            const optimistic: ChatMessage = {
                id: `${Date.now()}-audio`,
                senderHandle: user.handle,
                audioUrl,
                timestamp: Date.now(),
                replyTo: replyToPayload,
            };
            shouldAutoScrollRef.current = true;
            setMessages((prev) => upsertChatMessage(prev, optimistic));
            const serverMsg =
                isGroupThread && chatGroupId
                    ? await appendGroupChatMessage(user.handle, chatGroupId, { audioUrl, replyTo: replyToPayload })
                    : await appendMessage(user.handle, handle, { audioUrl, replyTo: replyToPayload });
            reconcileSentMessage(optimistic, serverMsg);
            setReplyingTo(null);
            clearVoiceSegments();
            setVoiceDraft(null);
            setVoiceDraftPlaySeconds(0);
            recordingPathRef.current = null;
        } catch (error) {
            console.error('Voice send failed:', error);
            showAlert({
                title: 'Send failed',
                message: 'Could not send voice message.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const seekVoiceDraftPlayback = async (seconds: number) => {
        if (!voiceDraft?.audioUrl) return;
        const clamped = Math.max(0, Math.min(voiceDraft.durationSeconds, seconds));
        setVoiceDraftPlaySeconds(clamped);
        try {
            await audioRecorderRef.current.seekToPlayer(clamped * 1000);
        } catch {
            // ignore seek failures on partial files
        }
    };

    const handleVoiceDraftTrackPress = (locationX: number) => {
        if (!voiceDraftTrackWidth || !voiceDraft?.durationSeconds) return;
        const ratio = Math.max(0, Math.min(1, locationX / voiceDraftTrackWidth));
        void seekVoiceDraftPlayback(Math.floor(ratio * voiceDraft.durationSeconds));
    };

    const playVoiceDraftSegment = async (segmentIndex: number, offsetSeconds = 0) => {
        if (!voiceDraft) return;
        const segments = voiceDraft.segments?.length
            ? voiceDraft.segments
            : [{ audioUrl: voiceDraft.audioUrl, durationSeconds: voiceDraft.durationSeconds }];
        if (segmentIndex >= segments.length) {
            await stopVoiceDraftPlayback();
            return;
        }

        const segment = segments[segmentIndex];
        const playbackUri = normalizePlaybackUri(segment.audioUrl);
        voiceDraftSegmentIndexRef.current = segmentIndex;

        await audioRecorderRef.current.stopPlayer();
        audioRecorderRef.current.removePlayBackListener();
        await audioRecorderRef.current.startPlayer(playbackUri);
        if (offsetSeconds > 0) {
            try {
                await audioRecorderRef.current.seekToPlayer(offsetSeconds * 1000);
            } catch {
                // seek may fail on some devices until playback starts
            }
        }

        voiceDraftPlayingRef.current = true;
        setIsPlayingVoiceDraft(true);
        const segmentStart = voiceDraftSegmentOffsetsRef.current[segmentIndex] ?? 0;

        audioRecorderRef.current.addPlayBackListener((event: any) => {
            const localSecs = Math.max(0, Math.floor((event.currentPosition || 0) / 1000));
            setVoiceDraftPlaySeconds(segmentStart + localSecs);
            const durationMs = event.duration || 0;
            const reachedEnd =
                (durationMs > 0 && event.currentPosition >= durationMs - 80) ||
                localSecs >= segment.durationSeconds;
            if (reachedEnd) {
                audioRecorderRef.current.removePlayBackListener();
                void playVoiceDraftSegment(segmentIndex + 1, 0);
            }
        });
    };

    const toggleVoiceDraftPlayback = async () => {
        if (!voiceDraft?.audioUrl) return;
        if (isPlayingVoiceDraft) {
            await stopVoiceDraftPlayback();
            return;
        }
        try {
            const segments = voiceDraft.segments?.length
                ? voiceDraft.segments
                : [{ audioUrl: voiceDraft.audioUrl, durationSeconds: voiceDraft.durationSeconds }];
            const offsets = voiceDraftSegmentOffsetsRef.current;
            let startSegment = 0;
            let offsetInSegment = voiceDraftPlaySeconds;
            for (let i = 0; i < segments.length; i += 1) {
                const segmentStart = offsets[i] ?? 0;
                const segmentEnd = segmentStart + segments[i].durationSeconds;
                if (voiceDraftPlaySeconds < segmentEnd || i === segments.length - 1) {
                    startSegment = i;
                    offsetInSegment = Math.max(0, voiceDraftPlaySeconds - segmentStart);
                    break;
                }
            }
            await playVoiceDraftSegment(startSegment, offsetInSegment);
        } catch (error) {
            console.error('Voice preview playback failed:', error);
            await stopVoiceDraftPlayback();
            showAlert({
                title: 'Playback failed',
                message: 'Could not preview this voice message.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    // Re-point the top-block actions ref at the real handlers (not a hook).
    voiceMicActionsRef.current = {
        startVoiceRecording,
        pauseVoiceRecordingForPreview,
        cancelVoiceRecording,
    };

    const handlePlayAudioMessage = useCallback(async (audioUrl?: string) => {
        if (!audioUrl) return;
        try {
            await audioRecorderRef.current.stopPlayer();
            audioRecorderRef.current.removePlayBackListener();
            await audioRecorderRef.current.startPlayer(normalizePlaybackUri(audioUrl));
            setPlayingAudioId(audioUrl);
            audioRecorderRef.current.addPlayBackListener((event: any) => {
                if (event.currentPosition >= event.duration) {
                    void audioRecorderRef.current.stopPlayer();
                    audioRecorderRef.current.removePlayBackListener();
                    setPlayingAudioId(null);
                }
            });
        } catch {
            try {
                const supported = await Linking.canOpenURL(audioUrl);
                if (!supported) {
                    showAlert({
                        title: 'Playback unavailable',
                        message: 'This voice message cannot be played on this device.',
                        icon: 'info',
                        confirmButtonText: 'OK',
                    });
                    return;
                }
                await Linking.openURL(audioUrl);
            } catch {
                showAlert({
                    title: 'Playback failed',
                    message: 'Could not open this voice message.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
            }
        }
    }, [showAlert]);

    const formatGroupTimeSeparator = useCallback(
        (ts: number): string => {
            const d = new Date(ts);
            if (Number.isNaN(d.getTime())) return '';
            const now = new Date();
            const sameDay =
                d.getFullYear() === now.getFullYear() &&
                d.getMonth() === now.getMonth() &&
                d.getDate() === now.getDate();
            const clock = formatMessageClock(ts);
            if (sameDay) return clock;
            const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            return `${datePart} · ${clock}`;
        },
        [formatMessageClock],
    );

    const groupMemberAccountTypes = useMemo(() => {
        const map: Record<string, string> = {};
        for (const member of groupMembers) {
            const key = String(member.handle || '').replace(/^@/, '').trim().toLowerCase();
            if (key && member.account_type) {
                map[key] = member.account_type;
            }
        }
        return map;
    }, [groupMembers]);

    const resolvedOtherAccountType = useMemo(() => {
        if (otherUserAccountType) return otherUserAccountType;
        if (!isGroupThread && handle) {
            for (const msg of messages) {
                if (sameDmHandle(msg.senderHandle, handle) && msg.senderAccountType) {
                    return msg.senderAccountType;
                }
            }
        }
        return null;
    }, [otherUserAccountType, isGroupThread, handle, messages]);

    const renderMessage = useCallback(({ item, index }: { item: ChatMessage; index: number }) => {
        const sharedRef = getMessageSharedRef(item);
        const sharedKey = sharedRef ? sharedPostRefKey(sharedRef) : null;
        const older = listMessages[index + 1];
        const newer = listMessages[index - 1];
        const fromMe = sameDmHandle(item.senderHandle, user?.handle);
        const isSenderGroupCreator =
            isGroupThread &&
            !item.isSystemMessage &&
            ((fromMe && isGroupCreator) ||
                (Boolean(groupCreatorHandle) && sameDmHandle(item.senderHandle, groupCreatorHandle)));
        const senderKey = String(item.senderHandle || '').replace(/^@/, '').trim().toLowerCase();
        const storedSenderAccountType =
            item.senderAccountType ||
            groupMemberAccountTypes[senderKey] ||
            (!isGroupThread && !fromMe ? resolvedOtherAccountType : null);
        const resolvedSenderAccountType =
            accountTypeShownForHandle(item.senderHandle, storedSenderAccountType, user) ??
            storedSenderAccountType ??
            null;
        let timeSeparatorLabel: string | null = null;
        if (isGroupThread && !item.isSystemMessage) {
            const gapMs = older ? item.timestamp - older.timestamp : Number.POSITIVE_INFINITY;
            const dayChanged = older
                ? new Date(older.timestamp).toDateString() !== new Date(item.timestamp).toDateString()
                : true;
            if (!older || dayChanged || gapMs >= 20 * 60 * 1000) {
                timeSeparatorLabel = formatGroupTimeSeparator(item.timestamp);
            }
        }
        const prevNeighbor = older
            ? {
                  senderHandle: older.senderHandle,
                  isFromMe: sameDmHandle(older.senderHandle, user?.handle),
                  isSystem: !!older.isSystemMessage,
              }
            : null;
        const showGroupSenderName = isGroupSenderRunStart({
            isGroup: isGroupThread,
            isFromMe: fromMe,
            isSystem: !!item.isSystemMessage,
            senderHandle: item.senderHandle,
            previous: prevNeighbor,
        });
        const showGroupCreatorSelfHeader = isGroupCreatorOutgoingRunStart({
            isGroup: isGroupThread,
            isFromMe: fromMe,
            isSystem: !!item.isSystemMessage,
            isSenderCreator: isSenderGroupCreator,
            senderHandle: item.senderHandle,
            previous: prevNeighbor,
        });
        const showIncomingAvatar = isIncomingSenderRunEnd({
            isFromMe: fromMe,
            isSystem: !!item.isSystemMessage,
            senderHandle: item.senderHandle,
            next: newer
                ? {
                      senderHandle: newer.senderHandle,
                      isFromMe: sameDmHandle(newer.senderHandle, user?.handle),
                      isSystem: !!newer.isSystemMessage,
                  }
                : null,
        });
        return (
            <DmMessageRow
                message={item}
                userHandle={user?.handle}
                userId={user?.id}
                threadHandle={handle}
                isGroupThread={isGroupThread}
                showGroupSenderName={showGroupSenderName}
                showGroupCreatorSelfHeader={showGroupCreatorSelfHeader}
                isSenderGroupCreator={isSenderGroupCreator}
                senderAccountType={resolvedSenderAccountType}
                showIncomingAvatar={showIncomingAvatar}
                timeSeparatorLabel={timeSeparatorLabel}
                dmSentStyle={dmSentStyle}
                reactions={messageReactions[item.id] ?? item.reactions}
                isPlayingAudio={Boolean(item.audioUrl) && playingAudioId === item.audioUrl}
                isSwiping={swipingMessageId === item.id}
                isActive={isScreenFocused && activeMessageIds.has(item.id)}
                hydrateMedia={
                    isScreenFocused &&
                    (index < 12 || hydratedMessageIds.has(item.id) || activeMessageIds.has(item.id))
                }
                replyPreview={resolveReplyPreview(item, messagesById, sharedPosts)}
                reactionFlyEmoji={
                    reactionFly && reactionFly.messageId === item.id && !reactionFly.target
                        ? reactionFly.emoji
                        : null
                }
                sharedPost={sharedKey ? sharedPosts[sharedKey] ?? null : null}
                swipeAnim={swipeAnim}
                navigation={navigation}
                setReplyingTo={setReplyingTo}
                setEditingMessage={setEditingMessage}
                setSwipingMessageId={setSwipingMessageId}
                swipeMessageIdRef={swipeMessageIdRef}
                reactionPillRefs={reactionPillRefs}
                handlers={rowHandlersRef}
                mediaWidth={dmMediaCardWidth(windowWidth)}
            />
        );
    }, [
        activeMessageIds,
        dmSentStyle,
        formatGroupTimeSeparator,
        groupCreatorHandle,
        groupMemberAccountTypes,
        handle,
        hydratedMessageIds,
        isGroupCreator,
        isGroupThread,
        isScreenFocused,
        listMessages,
        messageReactions,
        messagesById,
        navigation,
        playingAudioId,
        reactionFly,
        reactionPillRefs,
        resolvedOtherAccountType,
        rowHandlersRef,
        sharedPosts,
        swipeAnim,
        swipeMessageIdRef,
        swipingMessageId,
        user,
        windowWidth,
    ]);

    const keyExtractor = useCallback((item: ChatMessage) => item.id, []);
    const dmListExtraData = useMemo(
        () => ({
            activeMessageIds,
            groupCreatorHandle,
            groupMemberAccountTypes,
            hydratedMessageIds,
            isGroupCreator,
            isScreenFocused,
            messageReactions,
            playingAudioId,
            reactionFly,
            resolvedOtherAccountType,
            sharedPosts,
            swipingMessageId,
        }),
        [
            activeMessageIds,
            groupCreatorHandle,
            groupMemberAccountTypes,
            hydratedMessageIds,
            isGroupCreator,
            isScreenFocused,
            messageReactions,
            playingAudioId,
            reactionFly,
            resolvedOtherAccountType,
            sharedPosts,
            swipingMessageId,
        ],
    );

    rowHandlersRef.current = {
        openMessageActions,
        handleToggleReaction,
        handleReactWithAnimation,
        handlePlayAudioMessage,
        openScenesForPost,
        openScenesForRef,
        formatMessageClock,
        isLikelyVideoUrl,
    };

    return (
        <GazetteerScreenShell
            ambient={false}
            style={isGroupThread ? styles.groupThreadsPageShell : styles.pageShell}
        >
            <View style={[styles.header, isGroupThread && styles.groupThreadsHeader]}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerBackBtn} hitSlop={8}>
                    <Icon name="chevron-back" size={ox(26)} color="#F3F5F7" />
                </TouchableOpacity>
                <View style={styles.headerInfo}>
                    <View style={styles.headerAvatarWrap}>
                        <TouchableOpacity
                            onPress={() => {
                                if (isGroupThread || !handle) return;
                                navigation.navigate('ViewProfile', { handle });
                            }}
                            disabled={isGroupThread}
                        >
                            <Avatar
                                src={isGroupThread ? groupAvatarUrl : getAvatarForHandle(handle)}
                                name={
                                    isGroupThread
                                        ? groupName || 'Group'
                                        : handle?.split('@')[0] || 'User'
                                }
                                size={isGroupThread ? 34 : ox(36)}
                            />
                        </TouchableOpacity>
                        {!isGroupThread &&
                        user?.handle &&
                        handle &&
                        handle !== user.handle &&
                        !isFollowing ? (
                            <TouchableOpacity
                                style={[
                                    styles.followBadge,
                                    {
                                        backgroundColor: dmSentBubbleColor(dmSentStyle),
                                    },
                                ]}
                                onPress={() => {
                                    void handleFollowFromHeader();
                                }}
                                disabled={isFollowLoading}
                                accessibilityLabel={
                                    followRequestPending ? 'Cancel follow request' : 'Follow user'
                                }
                            >
                                <Icon
                                    name={followRequestPending ? 'time-outline' : 'add'}
                                    size={ox(12)}
                                    color="#FFFFFF"
                                />
                            </TouchableOpacity>
                        ) : null}
                        {!isGroupThread &&
                        user?.handle &&
                        handle &&
                        handle !== user.handle &&
                        isFollowing &&
                        showFollowCheck ? (
                            <View style={[styles.followBadge, styles.followBadgeCheck]}>
                                <Icon name="checkmark" size={ox(12)} color="#FFFFFF" />
                            </View>
                        ) : null}
                    </View>
                    <View style={styles.headerTextCol}>
                        <TouchableOpacity
                            onPress={() => {
                                if (isGroupThread || !handle) return;
                                navigation.navigate('ViewProfile', { handle });
                            }}
                            disabled={isGroupThread}
                            style={styles.headerNameRow}
                        >
                            <Text style={styles.headerName} numberOfLines={1}>
                                {isGroupThread ? groupName : handle}
                            </Text>
                            {!isGroupThread && handle ? (
                                <VerifiedBadge accountType={resolvedOtherAccountType} size={15} />
                            ) : null}
                        </TouchableOpacity>
                        {dmPresenceLabel ? (
                            <Text style={styles.headerSubtitle}>{dmPresenceLabel}</Text>
                        ) : null}
                    </View>
                </View>
                <View style={styles.headerActions}>
                    {!isGroupThread && handle ? (
                        <TouchableOpacity
                            onPress={openPlacesTraveled}
                            style={styles.headerActionButton}
                            accessibilityLabel="Places traveled"
                        >
                            <Icon name="location-outline" size={ox(22)} color="#FFFFFF" />
                        </TouchableOpacity>
                    ) : null}
                    {isGroupThread && isGroupAdmin ? (
                        <TouchableOpacity
                            onPress={() => setInviteOpen(true)}
                            style={styles.inviteChip}
                            accessibilityLabel="Invite people"
                        >
                            <Icon name="person-add-outline" size={14} color="#F3F5F7" />
                            <Text style={styles.inviteChipText}>Invite</Text>
                        </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity style={styles.headerActionButton} onPress={openHeaderActions}>
                        <Icon name="ellipsis-horizontal" size={ox(22)} color="#F3F5F7" />
                    </TouchableOpacity>
                </View>
            </View>

            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={styles.keyboardView}
                keyboardVerticalOffset={0}
            >
                <View style={styles.messagesListWrap}>
                <FlatList
                    ref={flatListRef}
                    inverted
                    key={`dm-${isGroupThread ? String(chatGroupId || '') : String(handle || '')}`}
                    data={listMessages}
                    extraData={dmListExtraData}
                    renderItem={renderMessage}
                    keyExtractor={keyExtractor}
                    style={styles.messagesList}
                    initialNumToRender={isGroupThread ? GROUP_THREAD_INITIAL_RENDER : DM_THREAD_INITIAL_RENDER}
                    maxToRenderPerBatch={isGroupThread ? GROUP_THREAD_RENDER_BATCH : DM_THREAD_RENDER_BATCH}
                    windowSize={isGroupThread ? GROUP_THREAD_WINDOW_SIZE : DM_THREAD_WINDOW_SIZE}
                    updateCellsBatchingPeriod={isGroupThread ? 40 : 50}
                    removeClippedSubviews={isGroupThread ? Platform.OS === 'android' : false}
                    maintainVisibleContentPosition={isGroupThread ? { minIndexForVisible: 0 } : undefined}
                    keyboardShouldPersistTaps="handled"
                    viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
                    onLayout={(event) => {
                        setDmListViewportH(event.nativeEvent.layout.height);
                    }}
                    contentContainerStyle={[
                        styles.messagesContent,
                        isGroupThread && styles.groupThreadsMessagesContent,
                        listMessages.length === 0 ? styles.messagesContentEmpty : null,
                    ]}
                    onContentSizeChange={(_width, height) => {
                        setDmListContentH(height);
                        if (listMessages.length === 0) return;
                        if (shouldAutoScrollRef.current) {
                            scrollMessagesToBottom(false);
                            shouldAutoScrollRef.current = false;
                        }
                    }}
                    onScroll={(e) => {
                        const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
                        // Inverted list: y grows as the finger moves up toward older messages.
                        const distanceFromBottom = Math.max(0, contentOffset.y);
                        distanceFromBottomRef.current = distanceFromBottom;
                        isNearBottomRef.current = distanceFromBottom <= GROUP_BOTTOM_ANCHOR_PX;
                        if (distanceFromBottom > 64) {
                            allowOlderLoadRef.current = true;
                            setUserScrolledOlder((prev) => (prev ? prev : true));
                        }
                        const remainingToOlder =
                            contentSize.height - layoutMeasurement.height - contentOffset.y;
                        const approachingOlder =
                            remainingToOlder <= Math.max(layoutMeasurement.height * 0.55, 240);
                        setNearOlderEnd((prev) => (prev === approachingOlder ? prev : approachingOlder));
                        if (
                            approachingOlder &&
                            allowOlderLoadRef.current &&
                            hasMoreOlderRef.current &&
                            !isLoadingOlderRef.current
                        ) {
                            void loadOlderMessages();
                        }
                    }}
                    onEndReached={() => {
                        if (!allowOlderLoadRef.current || !hasMoreOlderRef.current || isLoadingOlderRef.current) return;
                        void loadOlderMessages();
                    }}
                    onEndReachedThreshold={0.6}
                    scrollEventThrottle={16}
                    ListFooterComponent={
                        isGroupThread ? (
                            loadingOlder ? (
                                <View style={styles.groupOlderLoaderWrap}>
                                    <ActivityIndicator size="small" color="rgba(255,255,255,0.65)" />
                                    <Text style={styles.groupOlderLoaderText}>Loading earlier messages…</Text>
                                </View>
                            ) : null
                        ) : threadHasMore ? (
                            <View style={styles.loadingOlderWrap}>
                                {(loadingOlder || nearOlderEnd) && !olderLoaderVisible ? (
                                    <>
                                        <ActivityIndicator size="small" color="#8B5CF6" />
                                        <Text style={styles.loadingOlderText}>Loading older messages...</Text>
                                    </>
                                ) : null}
                            </View>
                        ) : null
                    }
                    ListEmptyComponent={
                        loading ? (
                            <View style={[styles.threadLoadingWrap, styles.invertedEmpty]}>
                                <ActivityIndicator
                                    size="large"
                                    color={isGroupThread ? 'rgba(255,255,255,0.7)' : '#f472b6'}
                                />
                            </View>
                        ) : null
                    }
                />
                {!isGroupThread && userScrolledOlder && olderLoaderVisible ? (
                    <View pointerEvents="none" style={styles.olderBatchLoaderOverlay}>
                        <ActivityIndicator size="small" color="#8B5CF6" />
                        <Text style={styles.loadingOlderText} numberOfLines={1}>
                            Loading older messages...
                        </Text>
                    </View>
                ) : null}
                {isGroupThread && pendingUpdateCount > 0 ? (
                    <View pointerEvents="box-none" style={styles.groupPendingUpdatesWrap}>
                        <TouchableOpacity
                            style={styles.groupPendingUpdatesPill}
                            onPress={() => flushPendingUpdates(true)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel={`See ${pendingUpdateCount} ${pendingUpdateCount === 1 ? 'update' : 'updates'}`}
                        >
                            <Text style={styles.groupPendingUpdatesText}>
                                See {pendingUpdateCount} {pendingUpdateCount === 1 ? 'update' : 'updates'}
                            </Text>
                        </TouchableOpacity>
                    </View>
                ) : null}
                </View>

                {(replyingTo || editingMessage) && (
                    <Animated.View
                        style={[
                            styles.composerContextWrap,
                            {
                                opacity: replyBarAnim,
                                transform: [
                                    {
                                        translateY: replyBarAnim.interpolate({
                                            inputRange: [0, 1],
                                            outputRange: [10, 0],
                                        }),
                                    },
                                ],
                            },
                        ]}
                    >
                        {editingMessage ? (
                            <View style={styles.composerEditingBody}>
                                <Text style={styles.composerContextTitle}>Editing message</Text>
                                <Text style={styles.composerContextText} numberOfLines={1}>
                                    {editingMessage.text || 'Message'}
                                </Text>
                            </View>
                        ) : replyingTo ? (
                            <DmQuotedReply
                                variant="composer"
                                preview={previewFromMessage(replyingTo, sharedPosts)}
                            />
                        ) : null}
                        <TouchableOpacity
                            onPress={() => {
                                setReplyingTo(null);
                                setEditingMessage(null);
                                setMessageText('');
                            }}
                        >
                            <Icon name="close" size={ox(18)} color="#9CA3AF" />
                        </TouchableOpacity>
                    </Animated.View>
                )}
                {ENABLE_VOICE_NOTES && voiceDraft ? (
                    <View style={styles.voiceReviewSection}>
                        <Text style={styles.voiceReviewLabel}>Review before sending</Text>
                        <View style={styles.voiceReviewBar}>
                            <TouchableOpacity
                                style={styles.voiceReviewIconBtn}
                                onPress={() => {
                                    void discardVoiceDraft();
                                }}
                                accessibilityLabel="Delete voice note"
                            >
                                <Icon name="trash-outline" size={ox(20)} color="#9CA3AF" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.voiceReviewPlayBtn}
                                onPress={() => {
                                    void toggleVoiceDraftPlayback();
                                }}
                                accessibilityLabel={isPlayingVoiceDraft ? 'Pause preview' : 'Play preview'}
                            >
                                <Icon
                                    name={isPlayingVoiceDraft ? 'pause' : 'play'}
                                    size={ox(18)}
                                    color="#FFFFFF"
                                />
                            </TouchableOpacity>
                            <TouchableOpacity
                                activeOpacity={0.9}
                                style={styles.voiceReviewTrackWrap}
                                onLayout={(event) => {
                                    setVoiceDraftTrackWidth(event.nativeEvent.layout.width);
                                }}
                                onPress={(event) => {
                                    handleVoiceDraftTrackPress(event.nativeEvent.locationX);
                                }}
                            >
                                <View style={styles.voiceReviewTrack}>
                                    <View
                                        style={[
                                            styles.voiceReviewTrackFill,
                                            {
                                                width: voiceDraft.durationSeconds
                                                    ? `${Math.min(100, (voiceDraftPlaySeconds / voiceDraft.durationSeconds) * 100)}%`
                                                    : '0%',
                                            },
                                        ]}
                                    />
                                </View>
                                <Text style={styles.voiceReviewDuration}>
                                    {formatVoiceDuration(
                                        isPlayingVoiceDraft ? voiceDraftPlaySeconds : voiceDraft.durationSeconds,
                                    )}
                                </Text>
                            </TouchableOpacity>
                            {voiceDraft.canContinue ? (
                                <TouchableOpacity
                                    style={styles.voiceReviewRecordBtn}
                                    onPress={() => {
                                        void continueVoiceRecording();
                                    }}
                                >
                                    <Icon name="mic" size={ox(16)} color="#FDE68A" />
                                    <Text style={styles.voiceReviewRecordText}>Record</Text>
                                </TouchableOpacity>
                            ) : null}
                            <TouchableOpacity
                                style={styles.sendButton}
                                onPress={() => {
                                    void sendVoiceDraft();
                                }}
                                accessibilityLabel="Send voice note"
                            >
                                <Icon name="send" size={ox(20)} color="#000000" />
                            </TouchableOpacity>
                        </View>
                    </View>
                ) : null}
                {!ENABLE_VOICE_NOTES || !voiceDraft ? (
                <View
                    style={[
                        styles.inputContainer,
                        styles.groupThreadsInputContainer,
                        { paddingBottom: Math.max(composerBottomPad, 10) },
                    ]}
                >
                    <View style={styles.inputRow}>
                        {ENABLE_VOICE_NOTES && isRecordingVoice ? (
                            <View style={styles.voiceActiveBar}>
                                <TouchableOpacity
                                    style={styles.voiceRecordingCancelBtn}
                                    onPress={() => {
                                        void cancelVoiceRecording();
                                    }}
                                    accessibilityLabel="Discard recording"
                                >
                                    <Icon name="trash-outline" size={ox(18)} color="#9CA3AF" />
                                </TouchableOpacity>
                                <View style={styles.voiceHoldCenter}>
                                    <View style={styles.voiceRecDot} />
                                    <Text style={styles.voiceHoldTimer}>
                                        {formatVoiceDuration(recordingSeconds)}
                                    </Text>
                                    <Text style={styles.voiceHoldHint}>
                                        {recordingGestureHint === 'cancel' ? 'Release to cancel' : 'Tap ■ to stop'}
                                    </Text>
                                </View>
                            </View>
                        ) : (
                            <View style={styles.groupComposerBar}>
                                <TextInput
                                    ref={composerInputRef}
                                    value={messageText}
                                    onChangeText={setMessageText}
                                    placeholder={composerPlaceholder}
                                    placeholderTextColor="rgba(255,255,255,0.45)"
                                    style={styles.groupComposerInput}
                                    multiline
                                    maxLength={1000}
                                />
                                <View style={styles.groupComposerActions}>
                                    <TouchableOpacity
                                        onPress={openDmCamera}
                                        hitSlop={6}
                                        activeOpacity={0.82}
                                        accessibilityLabel="Open camera"
                                        style={styles.groupComposerCircleBtn}
                                    >
                                        <Icon name="camera-outline" size={20} color="#000000" />
                                    </TouchableOpacity>
                                    {messageText.trim() && !(ENABLE_VOICE_NOTES && isRecordingVoice) ? (
                                        <TouchableOpacity
                                            onPress={handleSend}
                                            hitSlop={6}
                                            activeOpacity={0.82}
                                            accessibilityLabel="Send"
                                            style={styles.groupComposerCircleBtn}
                                        >
                                            <Icon name="arrow-up" size={20} color="#000000" />
                                        </TouchableOpacity>
                                    ) : (
                                        <TouchableOpacity
                                            onPress={openAttachSheet}
                                            hitSlop={6}
                                            activeOpacity={0.82}
                                            accessibilityLabel="Attach a file"
                                            style={styles.groupComposerCircleBtn}
                                        >
                                            <Icon name="attach-outline" size={20} color="#000000" />
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>
                        )}
                        {ENABLE_VOICE_NOTES ? (
                        <View
                            {...voiceMicPanResponder.panHandlers}
                            style={[
                                styles.composerMicButton,
                                isRecordingVoice && styles.composerMicButtonActive,
                            ]}
                            accessibilityLabel={isRecordingVoice ? 'Stop recording' : 'Record voice message'}
                        >
                            {isRecordingVoice ? (
                                <Icon name="square" size={ox(15)} color="#000000" />
                            ) : (
                                <LinearGradient
                                    colors={['#D1D5DB', '#EAB308', '#6B7280']}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 1, y: 1 }}
                                    style={styles.composerMicGradient}
                                >
                                    <Icon name="mic" size={ox(17)} color="#FFFFFF" />
                                </LinearGradient>
                            )}
                        </View>
                        ) : null}
                    </View>
                </View>
                ) : null}
                {showStickerPicker && (
                    <View style={styles.stickerPicker}>
                        {['❤️', '😂', '🔥', '👏', '😍', '👍', '🎉', '😮'].map((emoji) => (
                            <TouchableOpacity key={emoji} style={styles.stickerBtn} onPress={() => { void handleSendSticker(emoji); }}>
                                <Text style={styles.stickerBtnText}>{emoji}</Text>
                            </TouchableOpacity>
                        ))}
                        <TouchableOpacity
                            style={styles.stickerCloseBtn}
                            onPress={() => {
                                setStickerTargetMessageId(null);
                                setShowStickerPicker(false);
                            }}
                        >
                            <Text style={styles.stickerCloseBtnText}>Close</Text>
                        </TouchableOpacity>
                    </View>
                )}
            </KeyboardAvoidingView>

            <View style={[styles.sheetOverlay, !createGroupOpen && styles.hidden]}>
                <View
                    style={[
                        styles.sheetCard,
                        { paddingBottom: Math.max(insets.bottom, 16) },
                    ]}
                >
                    <PassportSheetCanvas tone="ucl" contentStyle={styles.sheetCanvasInner}>
                        <Text style={styles.sheetTitle}>Create group</Text>
                        <Text style={styles.sheetLabel}>Group name</Text>
                        <TextInput
                            value={newGroupName}
                            onChangeText={setNewGroupName}
                            placeholder="e.g. Dublin creators"
                            placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                            style={styles.sheetInput}
                            maxLength={80}
                        />
                        <Text style={styles.sheetLabel}>Group photo (optional)</Text>
                        <View style={styles.groupPhotoRow}>
                            <Avatar src={newGroupAvatarDataUrl} name={newGroupName || 'Group'} size={ox(42)} />
                            <TouchableOpacity style={styles.sheetSecondaryBtn} onPress={pickGroupAvatar}>
                                <Text style={styles.sheetSecondaryBtnText}>
                                    {newGroupAvatarDataUrl ? 'Change photo' : 'Choose photo'}
                                </Text>
                            </TouchableOpacity>
                            {!!newGroupAvatarDataUrl && (
                                <TouchableOpacity
                                    style={styles.sheetSecondaryBtn}
                                    onPress={() => setNewGroupAvatarDataUrl(undefined)}
                                >
                                    <Text style={styles.sheetSecondaryBtnText}>Remove</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                        <View style={styles.sheetActionsRow}>
                            <TouchableOpacity
                                style={styles.sheetSecondaryBtn}
                                onPress={() => {
                                    setCreateGroupOpen(false);
                                    setNewGroupName('');
                                    setNewGroupAvatarDataUrl(undefined);
                                }}
                            >
                                <Text style={styles.sheetSecondaryBtnText}>Cancel</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.sheetPrimaryBtn, creatingGroup && styles.sheetPrimaryBtnDisabled]}
                                onPress={handleCreateGroup}
                                disabled={creatingGroup}
                            >
                                <Text style={styles.sheetPrimaryBtnText}>
                                    {creatingGroup ? 'Creating...' : 'Create'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </PassportSheetCanvas>
                </View>
            </View>

            <InboxComposeSheet
                visible={inviteOpen && isGroupAdmin && isGroupThread}
                initialMode="invite_members"
                currentUserHandle={user?.handle}
                suggestedUsers={inviteSuggestedUsers}
                inviteGroupId={chatGroupId}
                inviteGroupName={groupName}
                existingMemberHandles={groupMembers.map((m) => m.handle).filter(Boolean)}
                onClose={() => setInviteOpen(false)}
                onInvitedMembers={(invitedHandles) => {
                    if (invitedHandles.length > 0) {
                        showAlert({
                            title: invitedHandles.length === 1 ? 'Invite sent' : 'Invites sent',
                            message:
                                invitedHandles.length === 1
                                    ? `Invited @${invitedHandles[0].replace(/^@/, '')} to "${groupName}".`
                                    : `Sent ${invitedHandles.length} invites to "${groupName}".`,
                            icon: 'success',
                            confirmButtonText: 'OK',
                        });
                    }
                }}
            />

            <View style={[styles.sheetOverlay, !showChatInfo && styles.hidden]}>
                <TouchableOpacity
                    style={styles.sheetBackdropTap}
                    activeOpacity={1}
                    onPress={() => setShowChatInfo(false)}
                />
                <View
                    style={[
                        styles.chatInfoSheet,
                        isGroupThread && styles.chatInfoSheetDiscover,
                        { paddingBottom: Math.max(insets.bottom, 16) },
                    ]}
                >
                    {isGroupThread ? (
                        <LinearGradient
                            colors={[...DISCOVER_CANVAS_COLORS]}
                            locations={[...DISCOVER_CANVAS_LOCATIONS]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            pointerEvents="none"
                            style={StyleSheet.absoluteFill}
                        />
                    ) : null}
                    <View style={styles.chatInfoCanvas}>
                        {!isGroupThread ? (
                            <PassportSheetCanvas tone="ucl" style={StyleSheet.absoluteFill}>
                                {null}
                            </PassportSheetCanvas>
                        ) : null}
                        <View style={styles.chatInfoHeader}>
                            <Text style={styles.chatInfoTitle}>Chat Info</Text>
                            <TouchableOpacity onPress={() => setShowChatInfo(false)}>
                                <Icon name="close" size={ox(24)} color={UCL_TEXT_PRIMARY} />
                            </TouchableOpacity>
                        </View>
                        {isGroupThread ? (
                            <ScrollView
                                style={styles.chatInfoBody}
                                contentContainerStyle={styles.chatInfoBodyContent}
                                bounces={false}
                            >
                                <View style={styles.chatInfoProfileRow}>
                                    <TouchableOpacity
                                        activeOpacity={isGroupAdmin ? 0.8 : 1}
                                        disabled={!isGroupAdmin || groupAvatarBusy}
                                        onPress={handlePickAndUpdateGroupAvatar}
                                        style={styles.chatInfoAvatarWrap}
                                        accessibilityRole={isGroupAdmin ? 'button' : undefined}
                                        accessibilityLabel={
                                            isGroupAdmin
                                                ? groupAvatarUrl
                                                    ? 'Change group profile photo'
                                                    : 'Add group profile photo'
                                                : undefined
                                        }
                                    >
                                        <Avatar
                                            src={groupAvatarUrl}
                                            name={groupName || 'Group'}
                                            size={ox(56)}
                                        />
                                        {isGroupAdmin ? (
                                            <View style={styles.chatInfoAvatarCameraBadge}>
                                                {groupAvatarBusy ? (
                                                    <ActivityIndicator size="small" color="#FFFFFF" />
                                                ) : (
                                                    <Icon name="camera-outline" size={14} color="#FFFFFF" />
                                                )}
                                            </View>
                                        ) : null}
                                    </TouchableOpacity>
                                    <View style={styles.chatInfoProfileText}>
                                        <Text style={styles.chatInfoName}>{groupName}</Text>
                                        <Text style={styles.chatInfoSubtitle}>Group chat</Text>
                                    </View>
                                </View>
                                {isGroupAdmin ? (
                                    <TouchableOpacity
                                        style={styles.invitePeopleBtn}
                                        onPress={() => {
                                            setShowChatInfo(false);
                                            setInviteOpen(true);
                                        }}
                                    >
                                        <Icon name="person-add-outline" size={ox(18)} color="#000000" />
                                        <Text style={styles.invitePeopleBtnText}>Invite people</Text>
                                    </TouchableOpacity>
                                ) : (
                                    <Text style={styles.chatInfoHint}>
                                        Only a group admin can invite people to this chat.
                                    </Text>
                                )}
                                {isGroupAdmin ? (
                                    <>
                                        <TouchableOpacity
                                            style={styles.chatInfoActionRow}
                                            onPress={handlePickAndUpdateGroupAvatar}
                                            disabled={groupAvatarBusy}
                                        >
                                            {groupAvatarBusy ? (
                                                <ActivityIndicator size="small" color="#FFFFFF" />
                                            ) : (
                                                <Icon name="image-outline" size={ox(20)} color="#FFFFFF" />
                                            )}
                                            <Text style={styles.chatInfoActionText}>
                                                {groupAvatarBusy
                                                    ? 'Updating group photo...'
                                                    : groupAvatarUrl
                                                      ? 'Change group photo'
                                                      : 'Add group photo'}
                                            </Text>
                                        </TouchableOpacity>
                                        {groupAvatarUrl ? (
                                            <TouchableOpacity
                                                style={styles.chatInfoActionRow}
                                                onPress={() => {
                                                    void handleRemoveGroupAvatar();
                                                }}
                                                disabled={groupAvatarBusy}
                                            >
                                                <Icon name="trash-outline" size={ox(20)} color="rgba(255,255,255,0.7)" />
                                                <Text style={styles.chatInfoActionText}>Remove group photo</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </>
                                ) : null}
                                {isGroupAdmin ? (
                                    editingGroupName ? (
                                        <View style={styles.renameBox}>
                                            <TextInput
                                                value={renameDraft}
                                                onChangeText={setRenameDraft}
                                                placeholder="Group name"
                                                placeholderTextColor="#94A3B8"
                                                style={styles.renameInput}
                                                maxLength={120}
                                                autoFocus
                                            />
                                            <View style={styles.renameActions}>
                                                <TouchableOpacity
                                                    onPress={() => setEditingGroupName(false)}
                                                    style={styles.renameCancel}
                                                >
                                                    <Text style={styles.renameCancelText}>Cancel</Text>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    onPress={() => {
                                                        void handleRenameGroup();
                                                    }}
                                                    disabled={renameBusy}
                                                    style={styles.renameSave}
                                                >
                                                    <Text style={styles.renameSaveText}>
                                                        {renameBusy ? 'Saving...' : 'Save name'}
                                                    </Text>
                                                </TouchableOpacity>
                                            </View>
                                        </View>
                                    ) : (
                                        <TouchableOpacity
                                            style={styles.chatInfoActionRow}
                                            onPress={() => {
                                                setRenameDraft(groupName);
                                                setEditingGroupName(true);
                                            }}
                                        >
                                            <Icon name="create-outline" size={ox(20)} color="#FFFFFF" />
                                            <Text style={styles.chatInfoActionText}>Edit group name</Text>
                                        </TouchableOpacity>
                                    )
                                ) : null}
                                <Text style={styles.memberSectionLabel}>Members</Text>
                                {membersLoading && groupMembers.length === 0 ? (
                                    <ActivityIndicator color="#FFFFFF" style={styles.memberLoading} />
                                ) : (
                                    groupMembers.map((member) => {
                                        const label = member.handle || 'Member';
                                        const roleLabel = member.is_creator
                                            ? 'Creator'
                                            : member.role === 'admin'
                                              ? 'Admin'
                                              : '';
                                        return (
                                            <TouchableOpacity
                                                key={member.user_id}
                                                style={styles.memberRow}
                                                onPress={() => {
                                                    const isSelf = !!user?.id && member.user_id === user.id;
                                                    if (isGroupAdmin && !isSelf && !member.is_creator) {
                                                        setManagedMember(member);
                                                        return;
                                                    }
                                                    if (!member.handle) return;
                                                    setShowChatInfo(false);
                                                    navigation.navigate('ViewProfile', { handle: member.handle });
                                                }}
                                            >
                                                <Avatar
                                                    src={member.avatar_url || getAvatarForHandle(label)}
                                                    name={label.split('@')[0] || 'Member'}
                                                    size={ox(36)}
                                                />
                                                <View style={styles.memberText}>
                                                    <View style={styles.memberHandleRow}>
                                                        <Text style={styles.memberHandle} numberOfLines={1}>
                                                            {label}
                                                        </Text>
                                                        <VerifiedBadge
                                                            accountType={
                                                                accountTypeShownForHandle(
                                                                    member.handle,
                                                                    member.account_type,
                                                                    user,
                                                                ) ?? member.account_type
                                                            }
                                                            size={13}
                                                        />
                                                    </View>
                                                    {roleLabel ? (
                                                        <Text
                                                            style={[
                                                                styles.memberRole,
                                                                member.is_creator && styles.memberRoleCreator,
                                                            ]}
                                                        >
                                                            {roleLabel}
                                                        </Text>
                                                    ) : null}
                                                </View>
                                                {isGroupAdmin && member.user_id !== user?.id && !member.is_creator ? (
                                                    <Icon name="ellipsis-horizontal" size={ox(18)} color="#94A3B8" />
                                                ) : null}
                                            </TouchableOpacity>
                                        );
                                    })
                                )}
                                {isGroupCreator ? (
                                    <TouchableOpacity style={styles.leaveGroupBtn} onPress={confirmDeleteGroup}>
                                        <Icon name="trash-outline" size={ox(20)} color="#EF4444" />
                                        <Text style={styles.leaveGroupBtnText}>Delete group</Text>
                                    </TouchableOpacity>
                                ) : (
                                    <TouchableOpacity
                                        style={styles.leaveGroupBtn}
                                        onPress={confirmLeaveGroup}
                                        disabled={leaveGroupBusy}
                                    >
                                        {leaveGroupBusy ? (
                                            <ActivityIndicator color="#EF4444" />
                                        ) : (
                                            <>
                                                <Icon name="close-circle-outline" size={ox(20)} color="#EF4444" />
                                                <Text style={styles.leaveGroupBtnText}>Leave Group</Text>
                                            </>
                                        )}
                                    </TouchableOpacity>
                                )}
                            </ScrollView>
                        ) : (
                            <ScrollView
                                style={styles.chatInfoBody}
                                contentContainerStyle={styles.chatInfoBodyContent}
                                bounces={false}
                            >
                                <View style={styles.chatInfoProfileRow}>
                                    <Avatar
                                        src={getAvatarForHandle(handle)}
                                        name={handle?.split('@')[0] || 'User'}
                                        size={ox(56)}
                                    />
                                    <View style={styles.chatInfoProfileText}>
                                        <View style={styles.chatInfoNameRow}>
                                            <Text style={styles.chatInfoName} numberOfLines={1}>
                                                {handle}
                                            </Text>
                                            {handle ? (
                                                <VerifiedBadge accountType={resolvedOtherAccountType} size={16} />
                                            ) : null}
                                        </View>
                                        {dmPresenceLabel ? (
                                            <Text style={styles.chatInfoSubtitle}>{dmPresenceLabel}</Text>
                                        ) : null}
                                    </View>
                                </View>

                                <Text style={styles.dmBubbleLabel}>Your sent messages</Text>
                                <Text style={styles.dmBubbleHint}>
                                    Passport colours from View Profile (saved on this device).
                                </Text>
                                <View style={styles.dmBubbleToggle}>
                                    <TouchableOpacity
                                        style={[
                                            styles.dmBubbleOption,
                                            dmSentStyle === 'blue' && styles.dmBubbleOptionBlue,
                                        ]}
                                        onPress={() => {
                                            void handleToggleDmBubbleStyle('blue');
                                        }}
                                    >
                                        <Text
                                            style={[
                                                styles.dmBubbleOptionText,
                                                dmSentStyle === 'blue' && styles.dmBubbleOptionTextActive,
                                            ]}
                                        >
                                            Sea glass
                                        </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[
                                            styles.dmBubbleOption,
                                            dmSentStyle === 'green' && styles.dmBubbleOptionGreen,
                                        ]}
                                        onPress={() => {
                                            void handleToggleDmBubbleStyle('green');
                                        }}
                                    >
                                        <Text
                                            style={[
                                                styles.dmBubbleOptionText,
                                                dmSentStyle === 'green' && styles.dmBubbleOptionTextActive,
                                            ]}
                                        >
                                            Brass
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                <TouchableOpacity
                                    style={styles.chatInfoActionRow}
                                    onPress={() => {
                                        if (!handle) return;
                                        setShowChatInfo(false);
                                        navigation.navigate('ViewProfile', { handle });
                                    }}
                                >
                                    <Icon name="person-outline" size={ox(20)} color="#FFFFFF" />
                                    <Text style={styles.chatInfoActionText}>View Profile</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={styles.chatInfoActionRow}
                                    onPress={() => {
                                        void handleToggleMuteFromSheet();
                                    }}
                                >
                                    <Icon name="mic-outline" size={ox(20)} color="#FFFFFF" />
                                    <Text style={styles.chatInfoActionText}>
                                        {isMuted ? 'Unmute Notifications' : 'Mute Notifications'}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.chatInfoActionRow} onPress={confirmBlockUser}>
                                    <Icon name="alert-circle-outline" size={ox(20)} color="#EF4444" />
                                    <Text style={styles.chatInfoActionDangerText}>
                                        {isBlocked ? 'Unblock User' : 'Block User'}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={styles.chatInfoActionRow}
                                    onPress={confirmDeleteConversation}
                                >
                                    <Icon name="close-circle-outline" size={ox(20)} color="#EF4444" />
                                    <Text style={styles.chatInfoActionDangerText}>Delete Conversation</Text>
                                </TouchableOpacity>
                            </ScrollView>
                        )}
                    </View>
                </View>
            </View>

            <View style={[styles.sheetOverlay, styles.memberActionOverlay, !managedMember && styles.hidden]}>
                <TouchableOpacity
                    style={styles.sheetBackdropTap}
                    activeOpacity={1}
                    onPress={() => setManagedMember(null)}
                />
                <View
                    style={[
                        styles.chatInfoSheet,
                        isGroupThread && styles.chatInfoSheetDiscover,
                        { paddingBottom: Math.max(insets.bottom, 16) },
                    ]}
                >
                    {isGroupThread ? (
                        <LinearGradient
                            colors={[...DISCOVER_CANVAS_COLORS]}
                            locations={[...DISCOVER_CANVAS_LOCATIONS]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            pointerEvents="none"
                            style={StyleSheet.absoluteFill}
                        />
                    ) : null}
                    <View style={styles.chatInfoCanvas}>
                        {!isGroupThread ? (
                            <PassportSheetCanvas tone="ucl" style={StyleSheet.absoluteFill}>
                                {null}
                            </PassportSheetCanvas>
                        ) : null}
                        <View style={styles.chatInfoHeader}>
                            <Text style={styles.chatInfoTitle} numberOfLines={1}>
                                {managedMember?.handle || 'Member'}
                            </Text>
                            <TouchableOpacity onPress={() => setManagedMember(null)}>
                                <Icon name="close" size={ox(24)} color={UCL_TEXT_PRIMARY} />
                            </TouchableOpacity>
                        </View>
                        <View style={styles.chatInfoBodyContent}>
                            <TouchableOpacity
                                style={styles.chatInfoActionRow}
                                onPress={() => {
                                    const handleToOpen = managedMember?.handle;
                                    setManagedMember(null);
                                    setShowChatInfo(false);
                                    if (handleToOpen) navigation.navigate('ViewProfile', { handle: handleToOpen });
                                }}
                            >
                                <Icon name="person-outline" size={ox(20)} color="#FFFFFF" />
                                <Text style={styles.chatInfoActionText}>View profile</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.chatInfoActionRow}
                                disabled={memberActionBusy}
                                onPress={() => {
                                    if (!managedMember) return;
                                    const next = managedMember.role === 'admin' ? 'member' : 'admin';
                                    void applyMemberRole(managedMember, next);
                                }}
                            >
                                <Icon name="shield-outline" size={ox(20)} color="#FFFFFF" />
                                <Text style={styles.chatInfoActionText}>
                                    {managedMember?.role === 'admin' ? 'Dismiss as admin' : 'Make group admin'}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.chatInfoActionRow}
                                disabled={memberActionBusy}
                                onPress={() => {
                                    if (!managedMember) return;
                                    confirmRemoveMember(managedMember);
                                }}
                            >
                                <Icon name="person-remove-outline" size={ox(20)} color="#EF4444" />
                                <Text style={styles.chatInfoActionDangerText}>Remove from group</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </View>

            <Modal
                visible={attachSheetOpen}
                transparent
                animationType="slide"
                onRequestClose={() => setAttachSheetOpen(false)}
                statusBarTranslucent
            >
                <View style={styles.attachSheetOverlay}>
                    <TouchableOpacity
                        style={styles.attachSheetBackdrop}
                        activeOpacity={1}
                        onPress={() => setAttachSheetOpen(false)}
                    />
                    <View style={[styles.attachSheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                        <LinearGradient
                            colors={[...DISCOVER_CANVAS_COLORS]}
                            locations={[...DISCOVER_CANVAS_LOCATIONS]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            pointerEvents="none"
                            style={StyleSheet.absoluteFill}
                        />
                        <View style={styles.attachSheetHandle} />
                        <View style={styles.attachSheetHeader}>
                            <Text style={styles.attachSheetTitle}>Attach</Text>
                            <TouchableOpacity
                                onPress={() => setAttachSheetOpen(false)}
                                hitSlop={12}
                                accessibilityLabel="Close attachment"
                                style={styles.attachSheetClose}
                            >
                                <Icon name="close" size={ox(22)} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                        <View style={styles.attachActionRow}>
                            <TouchableOpacity
                                style={styles.attachAction}
                                onPress={() => runAfterAttachSheet(openDmGallery)}
                                accessibilityLabel="Gallery"
                            >
                                <View style={[styles.attachActionIcon, styles.attachActionGallery]}>
                                    <Icon name="images" size={ox(22)} color="#53BDEB" />
                                </View>
                                <Text style={styles.attachActionLabel}>Gallery</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.attachAction}
                                onPress={() => runAfterAttachSheet(openDmCamera)}
                                accessibilityLabel="Camera"
                            >
                                <View style={[styles.attachActionIcon, styles.attachActionCamera]}>
                                    <Icon name="camera" size={ox(22)} color="#FF4D9A" />
                                </View>
                                <Text style={styles.attachActionLabel}>Camera</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.attachAction}
                                onPress={() => runAfterAttachSheet(openDmDocument)}
                                accessibilityLabel="Document"
                            >
                                <View style={[styles.attachActionIcon, styles.attachActionDocument]}>
                                    <Icon name="document-text" size={ox(22)} color="#A78BFA" />
                                </View>
                                <Text style={styles.attachActionLabel}>Document</Text>
                            </TouchableOpacity>
                        </View>
                        {recentFilesLoading ? (
                            <View style={styles.attachRecentLoading}>
                                <ActivityIndicator color="#FFFFFF" />
                            </View>
                        ) : recentFiles.length > 0 ? (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.attachRecentRow}
                            >
                                {recentFiles.map((item) => (
                                    <TouchableOpacity
                                        key={item.uri}
                                        style={styles.attachRecentCell}
                                        onPress={() => openRecentDmFile(item)}
                                        accessibilityLabel={item.isVideo ? 'Send video' : 'Send photo'}
                                    >
                                        {item.thumbUri || !item.isVideo ? (
                                            <Image
                                                source={{ uri: item.thumbUri || item.uri }}
                                                style={styles.attachRecentImage}
                                            />
                                        ) : (
                                            <View style={styles.attachRecentFallback}>
                                                <Icon
                                                    name={item.isVideo ? 'videocam' : 'image'}
                                                    size={ox(22)}
                                                    color="#FFFFFF"
                                                />
                                            </View>
                                        )}
                                        {item.isVideo ? (
                                            <Text style={styles.attachRecentDuration}>
                                                {formatRecentClip(item.durationMs)}
                                            </Text>
                                        ) : null}
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        ) : (
                            <Text style={styles.attachRecentEmpty}>
                                Recent photos and videos from this phone show up here.
                            </Text>
                        )}
                    </View>
                </View>
            </Modal>

            <Modal
                visible={imageCompose != null}
                transparent
                animationType="slide"
                onRequestClose={handleCancelImageCompose}
                statusBarTranslucent
            >
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.imageComposeOverlay}
                >
                    <TouchableOpacity
                        style={styles.imageComposeBackdrop}
                        activeOpacity={1}
                        onPress={handleCancelImageCompose}
                    />
                    <View
                        style={[
                            styles.imageComposeSheet,
                            {
                                marginHorizontal: imageComposeSheetMargin,
                                width: imageComposeSheetWidth,
                                paddingBottom: Math.max(insets.bottom, 16),
                            },
                        ]}
                    >
                        <PassportSheetCanvas tone="ucl" contentStyle={styles.imageComposeInner}>
                            <View style={styles.imageComposeHandleWrap}>
                                <View style={styles.imageComposeHandle} />
                            </View>
                            <View style={styles.imageComposeTitleRow}>
                                <Text style={styles.imageComposeTitle}>
                                    {imageCompose?.isVideo ? 'Video preview' : 'Image preview'}
                                </Text>
                                <TouchableOpacity
                                    onPress={handleCancelImageCompose}
                                    hitSlop={12}
                                    disabled={imageComposeSending}
                                    accessibilityLabel="Close preview"
                                    style={styles.imageComposeClose}
                                >
                                    <Icon name="close" size={ox(22)} color="#FFFFFF" />
                                </TouchableOpacity>
                            </View>
                            <View style={styles.imageComposeHero}>
                                {imageCompose?.previewUri ||
                                (imageCompose && !imageCompose.isVideo && imageCompose.imageUrl) ? (
                                    <Image
                                        source={{
                                            uri:
                                                imageCompose.previewUri ||
                                                imageCompose.imageUrl,
                                        }}
                                        style={styles.imageComposeHeroImage}
                                        resizeMode="cover"
                                    />
                                ) : (
                                    <View style={styles.imageComposeVideoFace}>
                                        <ActivityIndicator color="#FFFFFF" />
                                    </View>
                                )}
                                {imageCompose?.isVideo ? (
                                    <View style={styles.imageComposePlayBadge} pointerEvents="none">
                                        <Icon name="play" size={ox(22)} color="#FFFFFF" />
                                    </View>
                                ) : null}
                            </View>
                            <TextInput
                                value={imageCompose?.caption ?? ''}
                                onChangeText={(caption) =>
                                    setImageCompose((prev) => (prev ? { ...prev, caption } : prev))
                                }
                                placeholder="Add a caption (optional)"
                                placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                style={styles.imageComposeInput}
                                maxLength={280}
                                multiline
                                textAlignVertical="top"
                                editable={!imageComposeSending}
                            />
                            {imageComposeSending ? (
                                <Text style={styles.imageComposeUploading}>
                                    {imageCompose?.isVideo
                                        ? 'Sending your video. This can take a moment.'
                                        : 'Sending…'}
                                </Text>
                            ) : null}
                            <TouchableOpacity
                                style={[styles.imageComposeSendBtn, imageComposeSending && styles.imageComposeSendBtnBusy]}
                                onPress={handleSendImageWithCaption}
                                disabled={imageComposeSending}
                            >
                                {imageComposeSending ? (
                                    <View style={styles.imageComposeSendRow}>
                                        <ActivityIndicator color={UCL_CANVAS_NAVY} size="small" />
                                        <Text style={styles.imageComposeSendText}>
                                            {imageCompose?.isVideo ? 'Uploading video…' : 'Uploading…'}
                                        </Text>
                                    </View>
                                ) : (
                                    <Text style={styles.imageComposeSendText}>Send</Text>
                                )}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.imageComposeCancelBtn, imageComposeSending && styles.imageComposeCancelBtnBusy]}
                                onPress={handleCancelImageCompose}
                                disabled={imageComposeSending}
                            >
                                <Text style={styles.imageComposeCancelText}>Cancel</Text>
                            </TouchableOpacity>
                        </PassportSheetCanvas>
                    </View>
                </KeyboardAvoidingView>
            </Modal>
            <ProfilePlacesCardSheet
                visible={placesSheetOpen}
                traveled={otherUserPlacesTraveled ?? []}
                favourites={otherUserFavouritePlaces}
                avatarUrl={otherUserAvatarUrl || getAvatarForHandle(handle)}
                name={otherUserPlacesName || handle?.split('@')[0] || 'User'}
                handle={handle || ''}
                accountType={resolvedOtherAccountType}
                onDismiss={() => setPlacesSheetOpen(false)}
                onSelectPlace={openPlaceNewsfeedFromDm}
            />
            <GazetteerAlertSheet
                visible={sheetAlert != null}
                title={sheetAlert?.title ?? ''}
                message={sheetAlert?.message}
                icon={sheetAlert?.icon ?? 'alert'}
                confirmButtonText={sheetAlert?.confirmButtonText ?? 'OK'}
                showCancelButton={sheetAlert?.showCancelButton}
                cancelButtonText={sheetAlert?.cancelButtonText}
                onConfirm={() => {
                    const action = sheetAlert?.onConfirm;
                    setSheetAlert(null);
                    action?.();
                }}
                onDismiss={() => setSheetAlert(null)}
            />
            <DmMessageActionsSheet
                visible={messageActionsTarget != null}
                timestampLabel={
                    messageActionsTarget
                        ? formatMessageClock(messageActionsTarget.timestamp)
                        : undefined
                }
                myReactions={
                    messageActionsTarget && user?.handle
                        ? (messageReactions[messageActionsTarget.id] ?? messageActionsTarget.reactions ?? [])
                              .filter((row) => row.users.includes(user.handle))
                              .map((row) => row.emoji)
                        : []
                }
                onReact={(emoji) => {
                    if (messageActionsTarget) {
                        handleReactWithAnimation(messageActionsTarget.id, emoji);
                    }
                }}
                actions={messageActionsTarget ? messageActionList(messageActionsTarget) : []}
                onDismiss={closeMessageActions}
            />
            {reactionFly ? (
                <DmReactionFlyOverlay
                    emoji={reactionFly.emoji}
                    target={reactionFly.target}
                    onPopComplete={measureReactionFlyTarget}
                    onComplete={() => setReactionFly(null)}
                />
            ) : null}
            <GazetteerMenuSheet
                visible={sheetMenu != null}
                title={sheetMenu?.title ?? ''}
                subtitle={sheetMenu?.subtitle}
                options={sheetMenu?.options ?? []}
                onDismiss={() => setSheetMenu(null)}
            />
            <CreateCameraSheet
                visible={dmCameraMode != null}
                mode={dmCameraMode ?? 'photo'}
                canSwitchMode
                maxVideoSeconds={DM_CAMERA_VIDEO_SEC}
                countdown
                onModeChange={setDmCameraMode}
                onClose={() => setDmCameraMode(null)}
                onCapture={acceptDmCameraCapture}
            />
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    pageShell: {
        backgroundColor: '#000000',
    },
    groupThreadsPageShell: {
        backgroundColor: '#0A0A0A',
    },
    threadLoadingWrap: {
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: ox(48),
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
        backgroundColor: '#000000',
    },
    groupThreadsHeader: {
        backgroundColor: '#0A0A0A',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    },
    headerBackBtn: {
        width: ox(36),
        height: ox(36),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        flex: 1,
        marginLeft: ox(4),
        minWidth: 0,
    },
    headerAvatarWrap: {
        position: 'relative',
        width: ox(36),
        height: ox(36),
    },
    followBadge: {
        position: 'absolute',
        right: -ox(2),
        bottom: -ox(2),
        width: ox(18),
        height: ox(18),
        borderRadius: ox(9),
        borderWidth: 2,
        borderColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2,
    },
    followBadgeCheck: {
        backgroundColor: '#22C55E',
    },
    headerTextCol: {
        flex: 1,
        minWidth: 0,
    },
    headerNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    headerName: {
        fontSize: ox(16),
        fontWeight: '600',
        color: '#FFFFFF',
        flexShrink: 1,
    },
    headerSubtitle: {
        fontSize: ox(12),
        color: '#9CA3AF',
        marginTop: 1,
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
    },
    inviteChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 31,
        paddingHorizontal: 11,
        borderRadius: 999,
        backgroundColor: '#1A1A1A',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.18)',
    },
    inviteChipText: {
        color: '#F3F5F7',
        fontSize: 12.5,
        fontWeight: '600',
    },
    invitePeopleBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
        backgroundColor: '#FFFFFF',
        borderRadius: ox(12),
        paddingVertical: ox(12),
        marginBottom: ox(16),
    },
    invitePeopleBtnText: {
        color: '#000000',
        fontSize: ox(14),
        fontWeight: '700',
    },
    headerActionButton: {
        width: ox(36),
        height: ox(36),
        borderRadius: ox(18),
        alignItems: 'center',
        justifyContent: 'center',
    },
    keyboardView: {
        flex: 1,
    },
    messagesListWrap: {
        flex: 1,
    },
    messagesList: {
        flex: 1,
    },
    olderBatchLoaderOverlay: {
        position: 'absolute',
        top: ox(10),
        alignSelf: 'center',
        zIndex: 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingHorizontal: ox(14),
        paddingVertical: ox(8),
        borderRadius: ox(16),
        backgroundColor: 'rgba(17, 17, 17, 0.92)',
    },
    messagesContent: {
        flexGrow: 1,
        paddingHorizontal: ox(12),
        paddingVertical: ox(12),
    },
    groupThreadsMessagesContent: {
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    messagesContentEmpty: {
        flexGrow: 1,
    },
    invertedEmpty: {
        transform: [{ scaleY: -1 }],
    },
    loadingOlderWrap: {
        height: ox(56),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
    },
    loadingOlderText: {
        color: '#9CA3AF',
        fontSize: ox(12),
    },
    groupOlderLoaderWrap: {
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    groupOlderLoaderText: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '500',
    },
    groupPendingUpdatesWrap: {
        paddingVertical: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    groupPendingUpdatesPill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    groupPendingUpdatesText: {
        color: 'rgba(255, 255, 255, 0.45)',
        fontSize: 13,
        fontWeight: '500',
    },
    incomingAvatarSpacer: {
        width: ox(28),
        height: ox(28),
    },
    igStack: {
        alignItems: 'stretch',
        gap: ox(6),
        maxWidth: '100%',
    },
    reactionAnchor: {
        position: 'relative',
        maxWidth: '100%',
        overflow: 'visible',
    },
    reactionAnchorText: {
        marginBottom: ox(12),
    },
    messageContainer: {
        width: '100%',
        alignSelf: 'stretch',
        flexDirection: 'row',
        marginBottom: ox(2),
        alignItems: 'flex-end',
        gap: ox(8),
        paddingHorizontal: ox(4),
    },
    messageFromMe: {
        justifyContent: 'flex-end',
    },
    messageFromOther: {
        justifyContent: 'flex-start',
    },
    messageColumn: {
        flexShrink: 1,
        minWidth: 0,
        maxWidth: '78%',
    },
    messageColumnMe: {
        alignItems: 'flex-end',
    },
    messageColumnOther: {
        alignItems: 'flex-start',
        flexGrow: 1,
        flexShrink: 1,
    },
    sharedPostColumn: {
        maxWidth: '88%',
    },
    sharedPostCaption: {
        marginTop: ox(6),
        paddingHorizontal: ox(10),
        paddingVertical: ox(7),
        borderRadius: ox(14),
        backgroundColor: 'rgba(255,255,255,0.08)',
        overflow: 'hidden',
    },
    replyBubbleStretch: {
        alignSelf: 'stretch',
        minWidth: ox(168),
    },
    messageMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(3),
        paddingTop: ox(2),
        paddingHorizontal: ox(2),
    },
    messageMetaRowMe: {
        justifyContent: 'flex-end',
    },
    messageMetaRowOther: {
        justifyContent: 'flex-start',
    },
    messageTimeOutside: {
        fontSize: ox(10),
        color: 'rgba(142, 142, 147, 0.72)',
        letterSpacing: 0.1,
    },
    messageTextPlain: {
        fontSize: ox(15),
        lineHeight: ox(20),
        color: '#FFFFFF',
    },
    groupNoticeWrap: {
        alignItems: 'center',
        paddingHorizontal: ox(24),
        paddingVertical: ox(8),
    },
    groupNoticeText: {
        color: 'rgba(142, 142, 147, 0.88)',
        fontSize: ox(12),
        textAlign: 'center',
        lineHeight: ox(16),
    },
    groupSenderHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginBottom: 4,
        marginLeft: 2,
        maxWidth: '100%',
    },
    groupSenderHeaderRowMe: {
        justifyContent: 'flex-end',
        alignSelf: 'flex-end',
        marginLeft: 0,
        marginRight: 2,
    },
    groupSenderName: {
        fontSize: ox(13),
        fontWeight: '700',
        flexShrink: 1,
    },
    groupThreadsSenderName: {
        fontSize: 12,
        fontWeight: '500',
        color: 'rgba(255, 255, 255, 0.55)',
        flexShrink: 1,
    },
    groupCreatorWrap: {
        fontSize: 12,
        flexShrink: 0,
    },
    groupCreatorDot: {
        color: 'rgba(255, 255, 255, 0.4)',
        fontWeight: '400',
    },
    groupCreatorLabel: {
        color: '#FF4D9A',
        fontWeight: '600',
    },
    groupThreadsMessageContainer: {
        marginBottom: 8,
    },
    groupTimeSeparatorWrap: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
    },
    groupTimeSeparatorText: {
        fontSize: 11,
        fontWeight: '500',
        color: 'rgba(255, 255, 255, 0.38)',
    },
    groupThreadsBubbleMe: {
        borderRadius: 18,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        borderBottomLeftRadius: 18,
        borderBottomRightRadius: 18,
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: '#262629',
        borderWidth: 0,
    },
    groupThreadsBubbleOther: {
        borderRadius: 18,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        borderBottomLeftRadius: 18,
        borderBottomRightRadius: 18,
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: '#1E1E20',
        borderWidth: 0,
    },
    groupThreadsReactionWrap: {
        alignItems: 'stretch',
    },
    groupThreadsReactionsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 4,
    },
    groupThreadsReactionsRowMe: {
        justifyContent: 'flex-end',
    },
    groupThreadsReactionsRowOther: {
        justifyContent: 'flex-start',
    },
    groupThreadsReactionPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: '#1E1E20',
        borderRadius: 12,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    groupThreadsReactionEmoji: {
        fontSize: 12,
    },
    groupThreadsReactionCount: {
        color: 'rgba(255, 255, 255, 0.72)',
        fontSize: 11,
        fontWeight: '600',
    },
    groupThreadsMessageText: {
        fontSize: 15,
        lineHeight: 20,
    },
    groupThreadsMetaRow: {
        paddingTop: 3,
        paddingHorizontal: 4,
    },
    groupThreadsTime: {
        fontSize: 11,
        color: 'rgba(255, 255, 255, 0.4)',
    },
    messageText: {
        fontSize: ox(15),
        lineHeight: ox(21),
        flexShrink: 1,
    },
    messageTextFromMe: {
        color: '#FFFFFF',
    },
    messageTextOnSpectrum: {
        color: '#111111',
    },
    messageTextFromOther: {
        color: '#F5F5F5',
    },
    messageImageCard: {
        maxWidth: '100%',
        borderRadius: DM_MEDIA_RADIUS,
        overflow: 'hidden',
        backgroundColor: '#111111',
    },
    messageImage: {
        width: '100%',
        aspectRatio: DM_MEDIA_ASPECT_RATIO,
    },
    messageVideoFallback: {
        width: 200,
        height: 120,
        borderRadius: ox(12),
        marginTop: ox(8),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.08)',
        backgroundColor: '#161616',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
    },
    messageVideoFallbackText: {
        color: '#E5E7EB',
        fontSize: ox(13),
        fontWeight: '700',
    },
    audioMessagePill: {
        marginTop: ox(8),
        borderRadius: ox(999),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.08)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: ox(6),
    },
    audioMessageText: {
        color: '#F3F4F6',
        fontSize: ox(12),
        fontWeight: '700',
    },
    messageTime: {
        fontSize: ox(10),
        marginTop: ox(3),
    },
    messageTimeFromMe: {
        color: 'rgba(255, 255, 255, 0.7)',
    },
    messageTimeFromOther: {
        color: '#9CA3AF',
    },
    storyContextWrap: {
        alignItems: 'center',
        marginBottom: ox(12),
    },
    storyContextCard: {
        maxWidth: '86%',
        borderRadius: ox(14),
        borderWidth: 1,
        borderColor: 'rgba(103, 232, 249, 0.3)',
        backgroundColor: 'rgba(6, 182, 212, 0.12)',
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
    },
    storyContextLabel: {
        fontSize: ox(10),
        color: '#A5F3FC',
        textTransform: 'uppercase',
        letterSpacing: ox(0.8),
        fontWeight: '700',
        marginBottom: ox(4),
    },
    storyContextText: {
        fontSize: ox(13),
        color: '#F9FAFB',
        lineHeight: ox(18),
    },
    storyStickerCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        width: ox(260),
        maxWidth: '100%',
        backgroundColor: '#161616',
        borderRadius: ox(16),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.08)',
        padding: ox(8),
        marginVertical: ox(4),
    },
    storyStickerCardMine: {
        backgroundColor: '#1A1A1A',
        borderColor: 'rgba(255,255,255,0.1)',
    },
    storyStickerThumb: {
        width: ox(56),
        height: ox(72),
        borderRadius: ox(10),
        backgroundColor: '#1F2937',
    },
    storyStickerThumbFallback: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    storyStickerMeta: {
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        paddingRight: ox(4),
    },
    storyStickerLabel: {
        color: '#93C5FD',
        fontSize: ox(12),
        fontWeight: '700',
        marginBottom: ox(2),
    },
    storyStickerBody: {
        color: '#F9FAFB',
        fontSize: ox(15),
        fontWeight: '600',
        lineHeight: ox(20),
    },
    storyStickerHint: {
        color: '#6B7280',
        fontSize: ox(11),
        marginTop: ox(4),
    },
    inputContainer: {
        paddingHorizontal: 10,
        paddingTop: 6,
        paddingBottom: 0,
        backgroundColor: '#000000',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.08)',
    },
    groupThreadsInputContainer: {
        paddingHorizontal: 16,
        paddingTop: 10,
        backgroundColor: '#0A0A0A',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255, 255, 255, 0.08)',
    },
    groupComposerBar: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 40,
    },
    groupComposerInput: {
        flex: 1,
        fontSize: 15,
        lineHeight: 20,
        color: '#FFFFFF',
        paddingVertical: 8,
        paddingHorizontal: 0,
        marginRight: 12,
        maxHeight: 104,
        backgroundColor: 'transparent',
    },
    groupComposerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        flexShrink: 0,
    },
    groupComposerCircleBtn: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 4,
    },
    composerContextWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        paddingHorizontal: ox(14),
        paddingTop: ox(8),
        paddingBottom: ox(6),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255, 255, 255, 0.08)',
        backgroundColor: '#000000',
    },
    composerEditingBody: {
        flex: 1,
        minWidth: 0,
    },
    composerContextTitle: {
        color: '#737373',
        fontSize: ox(11),
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: 0.4,
        marginBottom: 1,
    },
    composerContextText: {
        color: '#E5E7EB',
        fontSize: ox(13),
    },
    inputShell: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'flex-end',
        backgroundColor: '#1C1C1E',
        borderRadius: 20,
        paddingLeft: 14,
        paddingRight: 5,
        paddingVertical: 4,
        minHeight: 40,
        maxHeight: 96,
    },
    composerCameraBtn: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    composerCameraEdge: {
        width: 40,
        height: 40,
        borderRadius: 12,
        padding: 2,
    },
    composerCameraFace: {
        flex: 1,
        borderRadius: 10,
        backgroundColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    composerClipBtn: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    composerClipEdge: {
        width: 40,
        height: 40,
        borderRadius: 12,
        padding: 1,
        backgroundColor: 'rgba(255,255,255,0.16)',
    },
    composerClipFace: {
        flex: 1,
        borderRadius: 10,
        backgroundColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    attachSheetOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    attachSheetBackdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    attachSheet: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        paddingTop: 8,
        paddingHorizontal: 8,
        overflow: 'hidden',
    },
    attachSheetHandle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.35)',
        marginBottom: 8,
    },
    attachSheetHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingBottom: 10,
        minHeight: 40,
    },
    attachSheetTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    attachSheetClose: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.12)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    attachActionRow: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        paddingHorizontal: 8,
        marginBottom: 16,
    },
    attachAction: {
        width: 84,
        alignItems: 'center',
        gap: 8,
    },
    attachActionIcon: {
        width: 58,
        height: 58,
        borderRadius: 29,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1F2C34',
    },
    attachActionGallery: {},
    attachActionCamera: {},
    attachActionDocument: {},
    attachActionLabel: {
        color: '#E9EDEF',
        fontSize: 12,
        fontWeight: '500',
    },
    attachRecentRow: {
        paddingHorizontal: 8,
        paddingBottom: 8,
        gap: 6,
    },
    attachRecentCell: {
        width: 96,
        height: 128,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: '#0B141A',
        marginRight: 6,
    },
    attachRecentImage: {
        width: '100%',
        height: '100%',
    },
    attachRecentFallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    attachRecentDuration: {
        position: 'absolute',
        left: 6,
        bottom: 6,
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
        textShadowColor: 'rgba(0,0,0,0.8)',
        textShadowRadius: 4,
    },
    attachRecentLoading: {
        height: 128,
        alignItems: 'center',
        justifyContent: 'center',
    },
    attachRecentEmpty: {
        color: '#8696A0',
        fontSize: 13,
        paddingHorizontal: 16,
        paddingBottom: 18,
    },
    imageComposeVideoFace: {
        width: '100%',
        height: '100%',
        backgroundColor: '#111827',
        alignItems: 'center',
        justifyContent: 'center',
    },
    input: {
        flex: 1,
        minWidth: 0,
        minHeight: 28,
        paddingVertical: 4,
        paddingHorizontal: 0,
        margin: 0,
        backgroundColor: 'transparent',
        borderWidth: 0,
        color: '#FFFFFF',
        fontSize: 16,
        maxHeight: 84,
        textAlignVertical: 'top',
        includeFontPadding: false,
    },
    composerMicButton: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#FDE047',
    },
    composerMicGradient: {
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    composerMicButtonActive: {
        backgroundColor: '#EAB308',
        borderColor: '#FFFFFF',
    },
    recordingBadge: {
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: '#D4AF37',
        backgroundColor: 'rgba(212,175,55,0.15)',
        paddingHorizontal: ox(8),
        paddingVertical: ox(6),
    },
    recordingBadgeText: {
        color: '#FDE68A',
        fontSize: ox(11),
        fontWeight: '700',
    },
    sendButton: {
        width: 32,
        height: 32,
        borderRadius: 16,
        marginBottom: 0,
        marginLeft: 6,
        backgroundColor: '#3d9b8f',
        justifyContent: 'center',
        alignItems: 'center',
    },
    sendButtonDisabled: {
        backgroundColor: '#1F2937',
    },
    sendButtonRecording: {
        backgroundColor: '#D4AF37',
    },
    recordingHintWrap: {
        marginHorizontal: ox(16),
        marginBottom: ox(6),
    },
    recordingHintText: {
        color: '#D4AF37',
        fontSize: ox(12),
        fontWeight: '700',
    },
    recordingHintSubtleText: {
        color: '#6B7280',
        fontSize: ox(11),
        fontWeight: '600',
        marginTop: ox(6),
        marginHorizontal: ox(4),
        textAlign: 'center',
    },
    voiceReviewSection: {
        marginHorizontal: ox(16),
        marginTop: ox(8),
        marginBottom: ox(4),
    },
    voiceReviewLabel: {
        color: '#9CA3AF',
        fontSize: ox(11),
        fontWeight: '600',
        marginBottom: ox(8),
        marginLeft: 2,
    },
    voiceReviewBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingVertical: ox(8),
        paddingHorizontal: ox(10),
        borderRadius: ox(24),
        borderWidth: 2,
        borderColor: '#FFFFFF',
        backgroundColor: '#09090b',
    },
    voiceReviewIconBtn: {
        width: ox(36),
        height: ox(36),
        borderRadius: ox(18),
        alignItems: 'center',
        justifyContent: 'center',
    },
    voiceReviewPlayBtn: {
        width: ox(36),
        height: ox(36),
        borderRadius: ox(18),
        backgroundColor: '#D4AF37',
        alignItems: 'center',
        justifyContent: 'center',
    },
    voiceReviewTrackWrap: {
        flex: 1,
        minWidth: 0,
        gap: ox(4),
    },
    voiceReviewTrack: {
        height: 4,
        borderRadius: ox(999),
        backgroundColor: '#374151',
        overflow: 'hidden',
    },
    voiceReviewTrackFill: {
        height: '100%',
        borderRadius: ox(999),
        backgroundColor: '#D4AF37',
    },
    voiceReviewDuration: {
        color: '#9CA3AF',
        fontSize: ox(11),
        fontWeight: '600',
        textAlign: 'right',
    },
    voiceReviewRecordBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: '#92400E',
        backgroundColor: 'rgba(180,83,9,0.2)',
        paddingHorizontal: ox(10),
        paddingVertical: ox(7),
    },
    voiceReviewRecordText: {
        color: '#FDE68A',
        fontSize: ox(12),
        fontWeight: '700',
    },
    voiceActiveBar: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: ox(44),
        paddingHorizontal: ox(10),
        borderRadius: ox(24),
        borderWidth: 2,
        borderColor: '#FFFFFF',
        backgroundColor: '#09090b',
        gap: ox(10),
    },
    voiceHoldCenter: {
        alignItems: 'center',
        flex: 1,
    },
    voiceHoldTimer: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '800',
    },
    voiceHoldHint: {
        color: '#D4AF37',
        fontSize: ox(11),
        fontWeight: '700',
        marginTop: ox(2),
    },
    voiceRecDot: {
        width: 8,
        height: 8,
        borderRadius: ox(4),
        backgroundColor: '#D4AF37',
    },
    voiceRecordingCancelBtn: {
        width: ox(40),
        height: ox(40),
        borderRadius: ox(20),
        borderWidth: 1,
        borderColor: '#4B5563',
        backgroundColor: 'rgba(75,85,99,0.25)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    readReceiptWrap: {
        alignSelf: 'flex-end',
        marginTop: ox(2),
    },
    quotedReply: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'stretch',
        width: '100%',
        minWidth: ox(148),
        borderRadius: ox(8),
        backgroundColor: 'rgba(0, 0, 0, 0.18)',
        paddingVertical: ox(4),
        paddingLeft: ox(8),
        paddingRight: ox(6),
        overflow: 'hidden',
        gap: ox(8),
    },
    quotedReplyBubble: {
        marginBottom: ox(6),
    },
    quotedReplyComposer: {
        flex: 1,
        minWidth: 0,
        backgroundColor: 'transparent',
        paddingVertical: ox(2),
        paddingLeft: ox(4),
    },
    quotedReplyAccent: {
        width: 2.5,
        alignSelf: 'stretch',
        borderRadius: 2,
        backgroundColor: 'rgba(255, 255, 255, 0.42)',
        flexShrink: 0,
    },
    quotedReplyThumb: {
        width: ox(32),
        height: ox(32),
        borderRadius: ox(6),
        overflow: 'hidden',
        backgroundColor: '#111111',
        flexShrink: 0,
    },
    quotedReplyThumbComposer: {
        width: ox(34),
        height: ox(34),
        borderRadius: ox(7),
    },
    quotedReplyThumbImage: {
        width: '100%',
        height: '100%',
    },
    quotedReplyThumbFallback: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
    },
    quotedReplyBody: {
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        justifyContent: 'center',
        paddingRight: ox(8),
    },
    quotedReplySender: {
        color: 'rgba(255, 255, 255, 0.62)',
        fontSize: ox(11),
        fontWeight: '600',
        marginBottom: ox(1),
    },
    quotedReplyText: {
        color: 'rgba(255,255,255,0.78)',
        fontSize: ox(12),
        lineHeight: ox(16),
    },
    swipeReplyCue: {
        width: ox(22),
        height: ox(22),
        borderRadius: ox(11),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: '#161616',
        alignItems: 'center',
        justifyContent: 'center',
    },
    reactionsRow: {
        position: 'absolute',
        zIndex: 4,
        elevation: 4,
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(4),
    },
    reactionsOnMedia: {
        top: ox(10),
        left: ox(10),
        right: ox(44),
    },
    reactionsOnText: {
        bottom: ox(-10),
    },
    reactionsOnTextMe: {
        right: ox(6),
    },
    reactionsOnTextOther: {
        left: ox(6),
    },
    reactionPill: {
        borderRadius: ox(999),
        paddingHorizontal: ox(6),
        paddingVertical: ox(2),
        backgroundColor: 'rgba(22, 22, 22, 0.92)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.1)',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(3),
    },
    reactionEmoji: {
        fontSize: ox(11),
    },
    reactionCount: {
        color: 'rgba(255,255,255,0.72)',
        fontSize: ox(10),
        fontWeight: '600',
    },
    stickerPicker: {
        marginHorizontal: ox(16),
        marginBottom: ox(8),
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: '#374151',
        backgroundColor: '#111827',
        padding: ox(10),
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(8),
        alignItems: 'center',
    },
    stickerBtn: {
        width: ox(36),
        height: ox(36),
        borderRadius: ox(18),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1F2937',
    },
    stickerBtnText: {
        fontSize: ox(18),
    },
    stickerCloseBtn: {
        marginLeft: 'auto',
        borderRadius: ox(8),
        borderWidth: 1,
        borderColor: '#4B5563',
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
    },
    stickerCloseBtnText: {
        color: '#E5E7EB',
        fontSize: ox(12),
        fontWeight: '700',
    },
    hidden: {
        display: 'none',
    },
    sheetOverlay: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.8)',
        justifyContent: 'flex-end',
        zIndex: 20,
    },
    sheetBackdropTap: {
        flex: 1,
        width: '100%',
    },
    chatInfoSheet: {
        backgroundColor: UCL_CANVAS_NAVY,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.1)',
        maxHeight: '80%',
        overflow: 'hidden',
        width: '100%',
    },
    chatInfoSheetDiscover: {
        backgroundColor: '#000000',
        borderColor: 'rgba(255,255,255,0.08)',
    },
    chatInfoAvatarWrap: {
        position: 'relative',
    },
    chatInfoAvatarCameraBadge: {
        position: 'absolute',
        right: -2,
        bottom: -2,
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: '#1A1A1C',
        borderWidth: 1.5,
        borderColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    chatInfoCanvas: {
        width: '100%',
    },
    chatInfoHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(16),
        paddingVertical: ox(12),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.12)',
    },
    chatInfoTitle: {
        color: UCL_TEXT_PRIMARY,
        fontSize: ox(16),
        fontWeight: '600',
    },
    chatInfoBody: {
        maxHeight: 480,
    },
    chatInfoBodyContent: {
        padding: ox(16),
        paddingBottom: ox(28),
    },
    chatInfoProfileRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(16),
        marginBottom: ox(20),
    },
    chatInfoProfileText: {
        flex: 1,
        minWidth: 0,
    },
    chatInfoNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    chatInfoName: {
        color: UCL_TEXT_PRIMARY,
        fontSize: ox(18),
        fontWeight: '600',
        flexShrink: 1,
    },
    chatInfoSubtitle: {
        color: '#E2E8F0',
        fontSize: ox(14),
        marginTop: ox(2),
    },
    chatInfoHint: {
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(12),
        lineHeight: ox(18),
        marginBottom: ox(16),
    },
    renameBox: {
        marginBottom: ox(8),
    },
    renameInput: {
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.16)',
        borderRadius: ox(12),
        color: '#FFFFFF',
        fontSize: ox(16),
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
    },
    renameActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: ox(8),
        marginTop: ox(8),
    },
    renameCancel: {
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
    },
    renameCancelText: {
        color: '#94A3B8',
        fontSize: ox(14),
        fontWeight: '600',
    },
    renameSave: {
        backgroundColor: '#FFFFFF',
        borderRadius: ox(10),
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
    },
    renameSaveText: {
        color: '#111827',
        fontSize: ox(14),
        fontWeight: '700',
    },
    memberSectionLabel: {
        color: '#94A3B8',
        fontSize: ox(12),
        fontWeight: '700',
        marginTop: ox(8),
        marginBottom: ox(4),
        paddingHorizontal: ox(16),
    },
    memberLoading: {
        marginVertical: ox(12),
    },
    memberRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        paddingHorizontal: ox(8),
        paddingVertical: ox(8),
    },
    memberText: {
        flex: 1,
        minWidth: 0,
    },
    memberHandleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    memberHandle: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '600',
        flexShrink: 1,
    },
    memberRole: {
        color: '#94A3B8',
        fontSize: ox(12),
        marginTop: ox(2),
    },
    memberRoleCreator: {
        color: '#FF4D9A',
        fontWeight: '600',
    },
    memberActionOverlay: {
        zIndex: 30,
    },
    leaveGroupBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        paddingHorizontal: ox(16),
        paddingVertical: ox(14),
        borderRadius: ox(12),
    },
    leaveGroupBtnText: {
        color: '#EF4444',
        fontSize: ox(16),
        fontWeight: '600',
    },
    dmBubbleLabel: {
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(12),
        marginBottom: ox(4),
    },
    dmBubbleHint: {
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(11),
        marginBottom: ox(8),
    },
    dmBubbleToggle: {
        flexDirection: 'row',
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: '#374151',
        backgroundColor: 'rgba(0,0,0,0.3)',
        padding: 2,
        marginBottom: ox(16),
    },
    dmBubbleOption: {
        flex: 1,
        paddingVertical: ox(10),
        borderRadius: ox(10),
        alignItems: 'center',
        justifyContent: 'center',
    },
    dmBubbleOptionBlue: {
        backgroundColor: DM_SENT_PASSPORT,
    },
    dmBubbleOptionGreen: {
        backgroundColor: DM_SENT_BRASS,
    },
    dmBubbleOptionText: {
        color: '#9CA3AF',
        fontSize: ox(14),
        fontWeight: '600',
    },
    dmBubbleOptionTextActive: {
        color: '#FFFFFF',
    },
    chatInfoActionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        paddingHorizontal: ox(16),
        paddingVertical: ox(14),
        borderRadius: ox(12),
    },
    chatInfoActionText: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '500',
    },
    chatInfoActionDangerText: {
        color: '#EF4444',
        fontSize: ox(16),
        fontWeight: '500',
    },
    sheetCard: {
        backgroundColor: UCL_CANVAS_NAVY,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.1)',
        overflow: 'hidden',
    },
    sheetCanvasInner: {
        padding: ox(16),
    },
    sheetTitle: {
        color: UCL_TEXT_PRIMARY,
        fontSize: ox(18),
        fontWeight: '600',
        marginBottom: ox(12),
    },
    sheetLabel: {
        color: '#E2E8F0',
        fontSize: ox(13),
        marginBottom: ox(6),
    },
    sheetInput: {
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderRadius: ox(10),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        color: UCL_TEXT_PRIMARY,
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
        fontSize: ox(14),
        marginBottom: ox(12),
    },
    groupPhotoRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        marginBottom: ox(14),
    },
    sheetActionsRow: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: ox(8),
    },
    sheetSecondaryBtn: {
        borderRadius: ox(8),
        borderWidth: 1,
        borderColor: '#FFFFFF',
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
    },
    sheetSecondaryBtnText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '600',
    },
    sheetPrimaryBtn: {
        borderRadius: ox(8),
        backgroundColor: '#FFFFFF',
        paddingHorizontal: ox(14),
        paddingVertical: ox(8),
    },
    sheetPrimaryBtnDisabled: {
        opacity: 0.6,
    },
    sheetPrimaryBtnText: {
        color: '#030712',
        fontSize: ox(13),
        fontWeight: '700',
    },
    suggestionsList: {
        marginBottom: ox(12),
        backgroundColor: '#111827',
        borderRadius: ox(10),
        borderWidth: 1,
        borderColor: '#374151',
        overflow: 'hidden',
    },
    suggestionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        paddingHorizontal: ox(10),
        paddingVertical: ox(8),
        borderBottomWidth: 1,
        borderBottomColor: '#1F2937',
    },
    suggestionHandle: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '600',
    },
    suggestionName: {
        color: '#E2E8F0',
        fontSize: ox(12),
    },
    suggestionsHint: {
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(12),
        marginBottom: ox(12),
    },
    imageComposeOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    imageComposeBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    imageComposeSheet: {
        alignSelf: 'center',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        overflow: 'hidden',
        backgroundColor: UCL_CANVAS_NAVY,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    imageComposeInner: {
        paddingHorizontal: 20,
        paddingTop: 4,
    },
    imageComposeHandleWrap: {
        alignItems: 'center',
        paddingBottom: 8,
    },
    imageComposeHandle: {
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.3)',
    },
    imageComposeTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
        minHeight: 36,
    },
    imageComposeClose: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.12)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    imageComposeHero: {
        width: '100%',
        aspectRatio: 4 / 5,
        maxHeight: 320,
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#111111',
        marginBottom: 14,
        alignSelf: 'center',
    },
    imageComposeHeroImage: {
        width: '100%',
        height: '100%',
    },
    imageComposePlayBadge: {
        position: 'absolute',
        alignSelf: 'center',
        top: '50%',
        marginTop: -24,
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
        left: '50%',
        marginLeft: -24,
    },
    imageComposeTitle: {
        fontSize: 18,
        fontWeight: '600',
        color: UCL_TEXT_PRIMARY,
        flex: 1,
        paddingRight: 8,
    },
    imageComposeInput: {
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: UCL_SHEET_SURFACE,
        color: UCL_TEXT_PRIMARY,
        paddingHorizontal: 12,
        paddingVertical: 10,
        minHeight: 72,
        marginBottom: 16,
        maxHeight: 120,
        fontSize: 15,
        lineHeight: 20,
        textAlignVertical: 'top',
    },
    imageComposeUploading: {
        textAlign: 'center',
        color: UCL_TEXT_PRIMARY,
        fontSize: 13,
        fontWeight: '600',
        marginBottom: 10,
    },
    imageComposeSendBtn: {
        borderRadius: 999,
        backgroundColor: UCL_TEXT_PRIMARY,
        paddingVertical: 14,
        alignItems: 'center',
        marginBottom: 8,
    },
    imageComposeSendBtnBusy: {
        opacity: 0.9,
    },
    imageComposeSendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    imageComposeSendText: {
        fontSize: 15,
        fontWeight: '700',
        color: UCL_CANVAS_NAVY,
    },
    imageComposeCancelBtn: {
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingVertical: 14,
        alignItems: 'center',
        marginBottom: 8,
    },
    imageComposeCancelBtnBusy: {
        opacity: 0.4,
    },
    imageComposeCancelText: {
        fontSize: 15,
        fontWeight: '600',
        color: '#FFFFFF',
    },
});












