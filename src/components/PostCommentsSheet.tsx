import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    Image,
    ActivityIndicator,
    TextInput,
    Keyboard,
    Modal,
    Platform,
    Pressable,
    type ListRenderItem,
    type NativeSyntheticEvent,
    type NativeScrollEvent,
    type TextStyle,
} from 'react-native';
import {
    BottomSheetTextInput,
    type BottomSheetFlatListMethods,
} from '@gorhom/bottom-sheet';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import {
    UCL_TEXT_PLACEHOLDER,
    UCL_TEXT_PRIMARY,
    UCL_TEXT_SECONDARY,
} from '../theme/gazetteerAmbientNative';
import { useNavigation } from '@react-navigation/native';
import Avatar from './Avatar';
import FeedChevronIcon from './FeedChevronIcon.native';
import FeedCloseIcon from './FeedCloseIcon.native';
import FeedLikeThumbsIcon from './FeedLikeThumbsIcon.native';
import FeedMessageSquareIcon from './FeedMessageSquareIcon.native';
import FeedSmileIcon from './FeedSmileIcon.native';
import DeletePostConfirmSheet from './DeletePostConfirmSheet.native';
import { resolveAvatarDimensions } from './avatarProps';
import { getAvatarForHandle } from '../api/users';
import { isVideoPost } from '../utils/effectiveTextPostStyleNative';
import {
    addComment,
    addReply,
    commentWrittenByPostAuthor,
    deleteCommentById,
    commentThreadPostId,
    fetchCommentsPage,
    getPostById,
    isFrontendOnlyPostId,
    setCommentModerationState,
    toggleCommentLike,
    toggleFollowForPost,
    toggleReplyLike,
} from '../api/posts';
import { useAuth } from '../context/Auth';
import { evaluateCommentModeration, getCommentModerationPreferences, resolveCommentComposerAccess } from '../utils/commentModeration';
import type { Post, Comment } from '../types';

const COMMENT_EMOJIS = [
    '😀', '😃', '😄', '😊', '🥰', '😍', '🤩', '😘', '😂', '🤣', '😅', '🙂', '😉', '😎', '🤔',
    '👍', '👏', '❤️', '🧡', '💛', '💚', '💙', '💜', '🔥', '✨', '🙌', '🙏',
];
const QUICK_REACTION_EMOJIS = ['❤️', '🙌', '🔥', '👏', '😂', '😍', '😮', '😢'] as const;
const HANDLE_REGEX = /\b[A-Za-z0-9._-]+@[A-Za-z0-9_-]+\b/g;
/** Same page canvas as Discover: black hero, soft violet at the bottom. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;
const SHEET_BG = '#000000';
const SHEET_INK = '#1E1344';
const SHEET_LAVENDER = '#D8B4FE';
const SHEET_CREAM = '#F5F3FF';
const BRAND_600 = UCL_TEXT_PRIMARY;
const COMMENT_LIKE_ACTIVE = UCL_TEXT_PRIMARY;
const MENTION_COLOR = UCL_TEXT_PRIMARY;
/** High-contrast type on the navy canvas. */
const P = {
    text: SHEET_CREAM,
    muted: 'rgba(245, 243, 255, 0.62)',
    placeholder: 'rgba(245, 243, 255, 0.42)',
    border: '#FFFFFF',
    chipBg: 'rgba(30, 19, 68, 0.72)',
    inputBg: 'rgba(30, 19, 68, 0.9)',
    handle: 'rgba(216, 180, 254, 0.35)',
};

type Props = {
    postId: string;
    post?: Post | null;
    isOpen: boolean;
    onClose: () => void;
    commentAuthorHandle: string;
    currentUserHandle?: string;
    onAfterClose?: () => void;
    /** Keeps the post footer on the same total the sheet just changed. */
    onCommentCountChange?: (postId: string, count: number) => void;
    /** `scenesEmbed` — no Modal; parent positions sheet (Scenes viewer). `detailInline` — list and composer flow in the parent scroll view. */
    variant?: 'modal' | 'scenesEmbed' | 'detailInline';
    /** Bump to focus the composer without remounting (post detail comment button). */
    focusComposerNonce?: number;
    onComposerFocus?: () => void;
};

function formatTime(timestamp: number): string {
    const diff = Math.max(0, Date.now() - timestamp);
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (minutes < 1) return 'now';
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 7) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 7)}w ago`;
    return `${Math.floor(days / 365)}y ago`;
}

function atHandle(handle?: string): string {
    const clean = String(handle || '').replace(/^@/, '').trim();
    return clean ? `@${clean}` : '@user';
}

function commentLooksLong(text: string): boolean {
    return text.length > 140 || text.split('\n').length > 3;
}

function formatPostRelative(timestamp: number): string {
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
    const weeks = Math.floor(days / 7);
    return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
}

function renderTextWithMentions(
    text: string,
    onHandlePress: (handle: string) => void,
    textStyle?: object,
): React.ReactNode {
    const safeText = text || '';
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    let key = 0;
    HANDLE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = HANDLE_REGEX.exec(safeText)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (start > cursor) {
            nodes.push(safeText.slice(cursor, start));
        }
        const handle = match[0];
        nodes.push(
            <Text
                key={`h-${key++}`}
                style={styles.mentionText}
                onPress={() => onHandlePress(handle)}
            >
                {handle}
            </Text>,
        );
        cursor = end;
    }
    if (cursor < safeText.length) nodes.push(safeText.slice(cursor));
    return <Text style={textStyle}>{nodes}</Text>;
}

/** Web Avatar ring-1 ring-gray-200 on comment thread avatars. */
function CommentAvatarRing({
    size,
    children,
    gap = 12,
    centered = false,
}: {
    size: number | 'sm' | 'md' | 'lg' | 'xl';
    children: React.ReactNode;
    gap?: number;
    /** Sit on the row's cross axis instead of stretching with the thread column. */
    centered?: boolean;
}) {
    const { dim } = resolveAvatarDimensions(size);
    return (
        <View
            style={[
                styles.avatarRing,
                centered ? styles.avatarRingCentered : styles.avatarCol,
                {
                    width: dim + 2,
                    height: dim + 2,
                    borderRadius: (dim + 2) / 2,
                    marginRight: centered ? 0 : gap,
                },
            ]}
        >
            {children}
        </View>
    );
}

function ThreadElbow() {
    // One stroke: vertical run, quarter bend, short tip. A bordered box keeps
    // drawing the left edge past the radius on Android.
    return (
        <Svg width={18} height={16} viewBox="0 0 18 16" style={styles.threadElbow}>
            <Path
                d="M0.5 0 L0.5 8 Q0.5 15 7.5 15 L16 15"
                stroke="#FFFFFF"
                strokeWidth={1}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
            />
        </Svg>
    );
}

function CommenterName({
    name,
    isCreator,
    timeLabel,
    style,
}: {
    name: string;
    isCreator: boolean;
    timeLabel: string;
    style: TextStyle;
}) {
    return (
        <Text style={style} numberOfLines={1}>
            {atHandle(name)}
            {isCreator ? (
                <Text style={styles.creatorDot}>
                    {' · '}
                    <Text style={styles.creatorLabel}>Creator</Text>
                </Text>
            ) : null}
            <Text style={styles.commentTime}> · {timeLabel}</Text>
        </Text>
    );
}

function CommentItem({
    comment,
    postId,
    viewerHandle,
    postAuthorHandle,
    isPostOwner,
    onLikeComment,
    onLikeReply,
    onStartReply,
    onModerateComment,
    onRequestDelete,
    onHideComment,
    onCloseSheet,
    onMentionPress,
    isReplyingTo,
}: {
    comment: Comment;
    postId: string;
    viewerHandle: string;
    postAuthorHandle: string;
    isPostOwner: boolean;
    onLikeComment: (commentId: string) => Promise<void>;
    onLikeReply: (parentCommentId: string, replyId: string) => Promise<void>;
    onStartReply: (commentId: string, handle: string) => void;
    onModerateComment: (commentId: string, action: 'hide' | 'unhide' | 'delete') => Promise<void>;
    onRequestDelete: (commentId: string, isReply: boolean) => void;
    onHideComment: (commentId: string) => void;
    /** Dismiss comments before report so the report Modal is not trapped under this sheet. */
    onCloseSheet: () => void;
    onMentionPress: (handle: string) => void;
    isReplyingTo?: boolean;
}) {
    const { user } = useAuth();
    const [busy, setBusy] = useState(false);

    const normalizedViewer = viewerHandle.trim().toLowerCase();
    const isCommentAuthor =
        String(comment.userHandle || '').trim().toLowerCase() === normalizedViewer;
    const isHiddenForViewer = comment.moderationState === 'hidden_by_filter' && !isCommentAuthor;
    const visibleReplies = (comment.replies || []).filter((reply) => {
        if (reply.moderationState !== 'hidden_by_filter') return true;
        return String(reply.userHandle || '').trim().toLowerCase() === normalizedViewer;
    });
    const replyCount = Math.max(comment.replyCount || 0, visibleReplies.length);
    const hasReplies = replyCount > 0;
    const [showReplies, setShowReplies] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [expandedReplies, setExpandedReplies] = useState<Record<string, boolean>>({});

    const avatarSrc =
        comment.userHandle === user?.handle
            ? user?.avatarUrl || getAvatarForHandle(comment.userHandle)
            : getAvatarForHandle(comment.userHandle);

    const openActions = (target: Comment, isReply: boolean) => {
        const author =
            String(target.userHandle || '').trim().toLowerCase() === normalizedViewer;
        const buttons: { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void }[] = [];
        if (isPostOwner) {
            buttons.push({
                text: target.moderationState === 'hidden_by_filter' ? 'Unhide' : 'Hide',
                onPress: () => {
                    void onModerateComment(
                        target.id,
                        target.moderationState === 'hidden_by_filter' ? 'unhide' : 'hide',
                    );
                },
            });
        }
        if (author || isPostOwner) {
            buttons.push({
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                    onRequestDelete(target.id, isReply);
                },
            });
        }
        if (!author) {
            buttons.push({
                text: 'Report',
                onPress: () => {
                    void (async () => {
                        const { openReportComment } = await import('../utils/reportPostSession');
                        const handle = String(target.userHandle || '').trim();
                        const commentId = target.id;
                        // Close comments first — report uses its own Modal and should own the screen.
                        onCloseSheet();
                        await new Promise((resolve) => setTimeout(resolve, 220));
                        openReportComment({
                            commentId,
                            postId,
                            authorHandle: handle,
                            onHide: () => onHideComment(commentId),
                            onMute: async () => {
                                if (!user?.id || !handle) return;
                                const { muteFeedAuthorMobile } = await import('../utils/feedContentPrefsMobile');
                                await muteFeedAuthorMobile(String(user.id), handle);
                            },
                            onBlock: async () => {
                                if (!user?.handle || !handle) return;
                                const { blockUser } = await import('../api/messages');
                                const { blockFeedAuthorMobile } = await import('../utils/feedContentPrefsMobile');
                                await blockUser(user.handle, handle);
                                if (user.id) await blockFeedAuthorMobile(String(user.id), handle);
                            },
                        });
                    })();
                },
            });
        }
        buttons.push({ text: 'Cancel', style: 'cancel' });
        gazetteerAlert(isReply ? 'Reply' : 'Comment', undefined, buttons, { tone: 'comment' });
    };

    const body = comment.text || '';
    const showReadMore = !isHiddenForViewer && !expanded && commentLooksLong(body);

    return (
        <View style={styles.commentThread}>
            <View style={styles.commentItem}>
            <View style={styles.avatarCol}>
                <Avatar
                    src={avatarSrc}
                    name={comment.userHandle?.split('@')[0] || 'User'}
                    size={32}
                />
                {hasReplies ? <View style={styles.threadStem} /> : null}
            </View>
            <View style={styles.commentContent}>
                <View style={styles.commentHeaderRow}>
                    <View style={styles.commentNameWrap}>
                        <CommenterName
                            name={comment.userHandle}
                            isCreator={commentWrittenByPostAuthor(comment, postAuthorHandle)}
                            timeLabel={formatTime(comment.createdAt)}
                            style={styles.commentUser}
                        />
                    </View>
                    <TouchableOpacity
                        onPress={() => openActions(comment, false)}
                        hitSlop={8}
                        accessibilityLabel="Comment actions"
                    >
                        <Icon name="ellipsis-horizontal" size={18} color={P.muted} />
                    </TouchableOpacity>
                </View>
                {isHiddenForViewer ? (
                    <Text style={styles.commentText}>Comment hidden for safety.</Text>
                ) : (
                    <>
                        <Text style={styles.commentText} numberOfLines={expanded ? undefined : 3}>
                            {renderTextWithMentions(body, onMentionPress, styles.commentText)}
                        </Text>
                        {showReadMore ? (
                            <TouchableOpacity onPress={() => setExpanded(true)} hitSlop={6}>
                                <Text style={styles.readMore}>Read more</Text>
                            </TouchableOpacity>
                        ) : null}
                    </>
                )}
                {comment.moderationState === 'hidden_by_filter' && isCommentAuthor ? (
                    <Text style={styles.hiddenFromOthersNote}>Hidden from others by safety filter</Text>
                ) : null}
                <View style={styles.commentActionsRow}>
                    <TouchableOpacity
                        disabled={busy || isHiddenForViewer}
                        style={styles.commentLikeRow}
                        onPress={() => {
                            if (busy) return;
                            setBusy(true);
                            void onLikeComment(comment.id).finally(() => setBusy(false));
                        }}
                    >
                        <FeedLikeThumbsIcon
                            size={16}
                            filled={Boolean(comment.userLiked)}
                            color="#FFFFFF"
                        />
                        <Text style={styles.commentLikeCount}>{comment.likes ?? 0}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        disabled={isHiddenForViewer}
                        style={styles.replyIconButton}
                        onPress={() => onStartReply(comment.id, comment.userHandle || '')}
                        accessibilityLabel={isReplyingTo ? 'Replying' : 'Reply'}
                    >
                        <Icon
                            name="chatbubble-outline"
                            size={15}
                            color={isReplyingTo ? SHEET_LAVENDER : P.muted}
                        />
                    </TouchableOpacity>
                </View>
            </View>
            </View>

            {hasReplies ? (
                <View style={styles.threadToggleRow}>
                    <ThreadElbow />
                    <TouchableOpacity
                        style={styles.repliesToggleButton}
                        onPress={() => setShowReplies((v) => !v)}
                    >
                        <Text style={styles.repliesToggleText}>
                            {showReplies
                                ? 'Hide replies'
                                : `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
                        </Text>
                        <Icon
                            name={showReplies ? 'chevron-down' : 'chevron-forward'}
                            size={14}
                            color="#FFFFFF"
                        />
                    </TouchableOpacity>
                </View>
            ) : null}
            {hasReplies && showReplies && visibleReplies.length > 0 ? (
                <View style={styles.replyList}>
                    {visibleReplies.map((reply) => {
                        const replyAvatarSrc =
                            reply.userHandle === user?.handle
                                ? user?.avatarUrl || getAvatarForHandle(reply.userHandle)
                                : getAvatarForHandle(reply.userHandle);
                        const replyBody = reply.text || '';
                        const replyOpen = Boolean(expandedReplies[reply.id]);
                        const replyLong = !replyOpen && commentLooksLong(replyBody);
                        return (
                            <View key={reply.id} style={styles.replyItem}>
                                <Avatar
                                    src={replyAvatarSrc}
                                    name={reply.userHandle?.split('@')[0] || 'User'}
                                    size={24}
                                />
                                <View style={styles.replyContent}>
                                    <View style={styles.replyHeaderRow}>
                                        <View style={styles.commentNameWrap}>
                                            <CommenterName
                                                name={reply.userHandle}
                                                isCreator={commentWrittenByPostAuthor(reply, postAuthorHandle)}
                                                timeLabel={formatTime(reply.createdAt)}
                                                style={styles.replyUser}
                                            />
                                        </View>
                                        <TouchableOpacity
                                            onPress={() => openActions(reply, true)}
                                            hitSlop={8}
                                            accessibilityLabel="Reply actions"
                                        >
                                            <Icon name="ellipsis-horizontal" size={16} color={P.muted} />
                                        </TouchableOpacity>
                                    </View>
                                    <Text
                                        style={styles.replyText}
                                        numberOfLines={replyOpen ? undefined : 3}
                                    >
                                        {renderTextWithMentions(replyBody, onMentionPress, styles.replyText)}
                                    </Text>
                                    {replyLong ? (
                                        <TouchableOpacity
                                            onPress={() =>
                                                setExpandedReplies((prev) => ({ ...prev, [reply.id]: true }))
                                            }
                                            hitSlop={6}
                                        >
                                            <Text style={styles.readMore}>Read more</Text>
                                        </TouchableOpacity>
                                    ) : null}
                                    <TouchableOpacity
                                        style={styles.replyLikeRow}
                                        onPress={() => onLikeReply(comment.id, reply.id)}
                                    >
                                        <FeedLikeThumbsIcon
                                            size={14}
                                            filled={Boolean(reply.userLiked)}
                                            color="#FFFFFF"
                                        />
                                        <Text style={styles.replyLikeCount}>{reply.likes ?? 0}</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                        );
                    })}
                </View>
            ) : null}
        </View>
    );
}

function CommentInput({
    placeholder,
    onSubmit,
    isLoading,
    replyingToHandle,
    onCancelReply,
    useSheetTextInput = false,
    autoFocus = false,
    textInputRef,
    onFocus,
    onBlur,
    embedded = false,
}: {
    placeholder: string;
    onSubmit: (text: string) => void;
    isLoading: boolean;
    replyingToHandle?: string | null;
    onCancelReply?: () => void;
    useSheetTextInput?: boolean;
    autoFocus?: boolean;
    textInputRef?: React.RefObject<TextInput | null>;
    onFocus?: () => void;
    onBlur?: () => void;
    /** Transparent shell so the field sits on the post page instead of the sheet fill. */
    embedded?: boolean;
}) {
    const { user } = useAuth();
    const [text, setText] = useState('');
    const draftRef = useRef('');
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const localInputRef = useRef<TextInput>(null);
    const inputRef = textInputRef ?? localInputRef;
    const canSend = text.trim().length > 0 && !isLoading;

    const applyDraft = (value: string) => {
        draftRef.current = value;
        setText(value);
    };

    useEffect(() => {
        if (!replyingToHandle) return;
        draftRef.current = '';
        setText('');
        const t = setTimeout(() => inputRef.current?.focus(), 80);
        return () => clearTimeout(t);
    }, [replyingToHandle]);

    useEffect(() => {
        if (!autoFocus) return;
        const t = setTimeout(() => inputRef.current?.focus(), 80);
        return () => clearTimeout(t);
    }, [autoFocus]);

    const handleSubmit = () => {
        const next = draftRef.current.trim();
        if (!next || isLoading) return;
        draftRef.current = '';
        setText('');
        setShowEmojiPicker(false);
        onSubmit(next);
        // Send sits outside the field. Put the cursor back so the keyboard stays up.
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    const InputComponent = useSheetTextInput ? BottomSheetTextInput : TextInput;
    const hasDraft = text.trim().length > 0;

    const handleInsertMention = () => {
        const current = draftRef.current;
        const prefix = current.length > 0 && !/\s$/.test(current) ? ' @' : '@';
        applyDraft(current + prefix);
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    return (
        <View style={[styles.commentInputShell, embedded && styles.commentInputShellEmbedded]}>
            {replyingToHandle ? (
                <View style={styles.replyingBanner}>
                    <Text style={styles.replyingBannerText} numberOfLines={1}>
                        Replying to {replyingToHandle}
                    </Text>
                    <TouchableOpacity onPress={onCancelReply} hitSlop={8} accessibilityLabel="Cancel reply">
                        <FeedCloseIcon size={16} color="rgba(255,255,255,0.72)" />
                    </TouchableOpacity>
                </View>
            ) : null}
            {showEmojiPicker ? (
                <View style={styles.emojiPickerWrap}>
                    <View style={styles.emojiPickerGrid}>
                        {COMMENT_EMOJIS.map((emoji) => (
                            <Pressable
                                key={emoji}
                                style={styles.emojiButton}
                                onPress={() => {
                                    applyDraft(draftRef.current + emoji);
                                }}
                            >
                                <Text style={styles.emojiButtonText}>{emoji}</Text>
                            </Pressable>
                        ))}
                    </View>
                </View>
            ) : !embedded ? (
                <View style={styles.quickEmojiStrip}>
                    {QUICK_REACTION_EMOJIS.map((emoji) => (
                        <Pressable
                            key={emoji}
                            style={({ pressed }) => [
                                styles.quickEmojiBtn,
                                pressed && styles.quickEmojiBtnPressed,
                            ]}
                            onPress={() => {
                                applyDraft(draftRef.current + emoji);
                                requestAnimationFrame(() => inputRef.current?.focus());
                            }}
                            hitSlop={4}
                            accessibilityRole="button"
                            accessibilityLabel={`Add ${emoji} emoji`}
                        >
                            <Text style={styles.quickEmojiText}>{emoji}</Text>
                        </Pressable>
                    ))}
                </View>
            ) : null}
            <View style={[styles.commentInputRow, embedded && styles.commentInputRowEmbedded]}>
                <View style={styles.composerAvatarWrap}>
                    <Avatar src={user?.avatarUrl} name={user?.name || 'User'} size={34} hideBorder />
                </View>
                <View
                    style={[
                        styles.commentInputPill,
                        embedded && styles.commentInputPillEmbedded,
                    ]}
                >
                    <InputComponent
                        ref={inputRef as any}
                        style={[styles.commentInput, embedded && styles.commentInputEmbedded]}
                        placeholder={placeholder}
                        placeholderTextColor="rgba(255,255,255,0.5)"
                        value={text}
                        onChangeText={applyDraft}
                        onChange={(event) => applyDraft(event.nativeEvent.text)}
                        editable={!isLoading}
                        returnKeyType="send"
                        blurOnSubmit={false}
                        onFocus={onFocus}
                        onBlur={onBlur}
                        onSubmitEditing={handleSubmit}
                    />
                    <View style={styles.composerTrailingActions}>
                        {!hasDraft ? (
                            <Pressable
                                style={({ pressed }) => [
                                    styles.composerIconBtn,
                                    pressed && styles.composerIconBtnPressed,
                                ]}
                                onPress={handleInsertMention}
                                hitSlop={6}
                                accessibilityRole="button"
                                accessibilityLabel="Mention user"
                            >
                                <Icon name="at-outline" size={20} color="rgba(255,255,255,0.72)" />
                            </Pressable>
                        ) : null}
                        <Pressable
                            style={({ pressed }) => [
                                styles.composerIconBtn,
                                showEmojiPicker && styles.composerIconBtnActive,
                                pressed && styles.composerIconBtnPressed,
                            ]}
                            onPress={() => setShowEmojiPicker((open) => !open)}
                            hitSlop={6}
                            accessibilityRole="button"
                            accessibilityLabel="Emoji"
                        >
                            <FeedSmileIcon
                                size={20}
                                color={showEmojiPicker ? '#FFFFFF' : 'rgba(255,255,255,0.72)'}
                            />
                        </Pressable>
                        {hasDraft ? (
                            <Pressable
                                style={[
                                    styles.sendButtonPill,
                                    !canSend && styles.sendButtonDisabled,
                                ]}
                                onPressIn={handleSubmit}
                                accessibilityRole="button"
                                accessibilityLabel="Send comment"
                                accessibilityState={{ disabled: !canSend }}
                            >
                                <Icon name="arrow-up" size={17} color="#0A0A0A" />
                            </Pressable>
                        ) : null}
                    </View>
                </View>
            </View>
        </View>
    );
}

export default function PostCommentsSheet({
    postId,
    post: postProp,
    isOpen,
    onClose,
    commentAuthorHandle,
    currentUserHandle,
    onAfterClose,
    onCommentCountChange,
    variant = 'modal',
    focusComposerNonce = 0,
    onComposerFocus,
}: Props) {
    const isScenesEmbed = variant === 'scenesEmbed';
    const isDetailInline = variant === 'detailInline';
    const [composerLift, setComposerLift] = useState(0);
    const composerInputRef = useRef<TextInput | null>(null);
    const footerRef = useRef<View>(null);
    const keepKeyboardRef = useRef(false);
    const keyboardShownAtRef = useRef(0);
    const keyboardRefocusesRef = useRef(0);
    const dropTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const composerLiftRef = useRef(0);
    const { user } = useAuth();
    const navigation = useNavigation<any>();
    const listRef = useRef<(FlatList<Comment> & BottomSheetFlatListMethods) | null>(null);

    const [post, setPost] = useState<Post | null>(postProp ?? null);
    const [comments, setComments] = useState<Comment[]>([]);
    const commentsRef = useRef<Comment[]>([]);
    commentsRef.current = comments;
    const [commentsCursor, setCommentsCursor] = useState<string | null>(null);
    const [commentsHasMore, setCommentsHasMore] = useState(false);
    const [commentsLoadingMore, setCommentsLoadingMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [followBusy, setFollowBusy] = useState(false);
    const [sortMode, setSortMode] = useState<'top' | 'newest'>('top');
    const [replyingTo, setReplyingTo] = useState<{ id: string; handle: string } | null>(null);
    const [submittingReply, setSubmittingReply] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; isReply: boolean } | null>(null);

    useEffect(() => {
        if (!isOpen || isDetailInline) {
            composerLiftRef.current = 0;
            setComposerLift(0);
            keepKeyboardRef.current = false;
            keyboardRefocusesRef.current = 0;
            return undefined;
        }
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        let cancelled = false;
        const alignTimers: ReturnType<typeof setTimeout>[] = [];
        // Sit the composer on the keyboard. The reported keyboard height is taller
        // than the overlap on Android, which left a gap under the field.
        // A plain View (not an animated one) so the text field's changes reach the
        // send button on this phone.
        const applyLift = (next: number) => {
            const lifted = Math.max(0, Math.round(next));
            if (Math.abs(lifted - composerLiftRef.current) < 2) return;
            composerLiftRef.current = lifted;
            setComposerLift(lifted);
        };
        const alignComposer = (keyboardTop: number) => {
            footerRef.current?.measureInWindow((_x, y, _w, height) => {
                if (cancelled) return;
                const visualBottom = y + height;
                // Add back the lift already applied so a second measure does not
                // stack the same overlap on top of itself.
                const restingBottom = visualBottom + composerLiftRef.current;
                applyLift(restingBottom - keyboardTop);
            });
        };
        const onShow = (e: { endCoordinates: { height: number; screenY: number } }) => {
            if (dropTimerRef.current) {
                clearTimeout(dropTimerRef.current);
                dropTimerRef.current = null;
            }
            keyboardShownAtRef.current = Date.now();
            keyboardRefocusesRef.current = 0;
            const keyboardTop = e.endCoordinates.screenY;
            alignComposer(keyboardTop);
            // Layout catches up a frame after adjustResize. Measure again so the
            // field lands on the keys instead of staying short of them.
            alignTimers.push(
                setTimeout(() => {
                    if (!cancelled) alignComposer(keyboardTop);
                }, 60),
            );
            alignTimers.push(
                setTimeout(() => {
                    if (!cancelled) alignComposer(keyboardTop);
                }, 160),
            );
        };
        const dropComposer = () => {
            keepKeyboardRef.current = false;
            keyboardRefocusesRef.current = 0;
            composerLiftRef.current = 0;
            setComposerLift(0);
        };
        const onHide = () => {
            // Android can emit a hide while the keyboard is still up, right after the
            // composer moves. Keep the bar up and put the cursor back.
            if (typeof Keyboard.isVisible === 'function' && Keyboard.isVisible()) return;
            const bounced = Date.now() - keyboardShownAtRef.current < 800;
            if (keepKeyboardRef.current && bounced && keyboardRefocusesRef.current < 3) {
                keyboardRefocusesRef.current += 1;
                requestAnimationFrame(() => composerInputRef.current?.focus());
                if (dropTimerRef.current) clearTimeout(dropTimerRef.current);
                dropTimerRef.current = setTimeout(() => {
                    dropTimerRef.current = null;
                    if (typeof Keyboard.isVisible === 'function' && Keyboard.isVisible()) return;
                    dropComposer();
                }, 350);
                return;
            }
            dropComposer();
        };
        const showSub = Keyboard.addListener(showEvent, onShow);
        const hideSub = Keyboard.addListener(hideEvent, onHide);
        return () => {
            cancelled = true;
            alignTimers.forEach(clearTimeout);
            if (dropTimerRef.current) {
                clearTimeout(dropTimerRef.current);
                dropTimerRef.current = null;
            }
            showSub.remove();
            hideSub.remove();
        };
    }, [isOpen, isDetailInline]);

    useEffect(() => {
        if (!isDetailInline || !focusComposerNonce) return undefined;
        const t = setTimeout(() => composerInputRef.current?.focus(), 80);
        return () => clearTimeout(t);
    }, [isDetailInline, focusComposerNonce]);

    const viewerHandle = String(currentUserHandle || user?.handle || commentAuthorHandle || '').trim();
    const normalizedViewerHandle = viewerHandle.toLowerCase();
    const postIdStr = commentThreadPostId(postProp?.id ? postProp : postId);
    const countRef = useRef(0);
    const onCommentCountChangeRef = useRef(onCommentCountChange);
    onCommentCountChangeRef.current = onCommentCountChange;

    const publishCommentCount = useCallback((next: number) => {
        const count = Math.max(0, next);
        countRef.current = count;
        setPost((prev) =>
            prev
                ? { ...prev, comments_count: count, stats: { ...prev.stats, comments: count } }
                : prev,
        );
        if (postIdStr) onCommentCountChangeRef.current?.(postIdStr, count);
    }, [postIdStr]);
    // Mock / collection snapshot ids can load without a Laravel user id.
    // Real backend post ids require an authenticated user before fetching comments.
    const canLoadComments =
        Boolean(postIdStr) && (isFrontendOnlyPostId(postIdStr) || Boolean(user?.id));
    const postPropRef = useRef(postProp);
    postPropRef.current = postProp;

    const onMentionPress = useCallback(
        (handle: string) => {
            navigation.navigate('ViewProfile', { handle: encodeURIComponent(handle) });
        },
        [navigation],
    );

    useEffect(() => {
        if (!isOpen) {
            setSortMode('top');
            return;
        }
        if (!postIdStr || !canLoadComments) {
            // Still show the snapshot header when auth isn't ready / signed out.
            setPost(postPropRef.current ?? null);
            setComments([]);
            setLoading(false);
            return;
        }

        let cancelled = false;
        (async () => {
            if (commentsRef.current.length === 0) setLoading(true);
            const snapshot = postPropRef.current ?? null;
            countRef.current = Number(snapshot?.stats?.comments ?? snapshot?.comments_count ?? 0) || 0;
            if (String(postId || '') !== postIdStr) {
                console.warn('[comments] sheet postId does not match the footer post id', {
                    postIdProp: String(postId || ''),
                    postId: postIdStr,
                });
            }
            setPost(snapshot);
            setComments((prev) => prev.filter((row) => !row.postId || String(row.postId) === postIdStr));
            setCommentsCursor(null);
            setCommentsHasMore(false);
            setCommentsLoadingMore(false);
            try {
                const [fetchedPost, fetchedPage] = await Promise.all([
                    getPostById(postIdStr, user?.id),
                    fetchCommentsPage(postIdStr, null, 30, 5, user?.id),
                ]);
                if (cancelled) return;
                const loaded = fetchedPost ?? postPropRef.current ?? null;
                const footerCount = Number(loaded?.stats?.comments ?? loaded?.comments_count ?? countRef.current) || 0;
                if (fetchedPage.items.length === 0 && (footerCount > 0 || (fetchedPage.commentsCount ?? 0) > 0)) {
                    console.warn('[comments] empty list while comments_count > 0', {
                        route: `/comments/post/${postIdStr}`,
                        query: { postId: postIdStr, cursor: null, limit: 30, repliesLimit: 5, userId: user?.id || null },
                        commentsCount: fetchedPage.commentsCount ?? footerCount,
                    });
                }
                setPost(loaded);
                if (typeof fetchedPage.commentsCount === 'number') {
                    const count = Math.max(0, fetchedPage.commentsCount);
                    countRef.current = count;
                    setPost((prev) =>
                        prev
                            ? { ...prev, comments_count: count, stats: { ...prev.stats, comments: count } }
                            : prev,
                    );
                    onCommentCountChangeRef.current?.(postIdStr, count);
                }
                setComments((prev) => {
                    const incoming = fetchedPage.items;
                    const seen = new Set(incoming.map((row) => String(row.id)));
                    const kept = prev.filter((row) => {
                        if (row.postId && String(row.postId) !== postIdStr) return false;
                        return !seen.has(String(row.id));
                    });
                    return [...kept, ...incoming];
                });
                setCommentsCursor(fetchedPage.nextCursor);
                setCommentsHasMore(fetchedPage.hasMore);
            } catch (err) {
                console.error('Failed to load comments sheet:', err);
                if (!cancelled) {
                    setPost(postPropRef.current ?? null);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [isOpen, postId, postIdStr, canLoadComments, user?.id]);

    const sortedComments = useMemo(() => {
        const next = [...comments];
        if (sortMode === 'newest') {
            next.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            return next;
        }
        next.sort((a, b) => {
            const score = (row: Comment) =>
                (row.likes || 0) + Math.max(row.replyCount || 0, row.replies?.length || 0);
            const delta = score(b) - score(a);
            if (delta !== 0) return delta;
            return (b.createdAt || 0) - (a.createdAt || 0);
        });
        return next;
    }, [comments, sortMode]);

    const authorHandle = post?.userHandle ?? '';
    const storyText = (post?.caption || post?.text || '').trim();
    const isPostOwner =
        Boolean(viewerHandle && authorHandle) &&
        String(authorHandle).trim().toLowerCase() === normalizedViewerHandle;
    const showFollow = Boolean(viewerHandle && authorHandle && viewerHandle !== authorHandle);

    const handleLoadMoreComments = useCallback(async () => {
        if (commentsLoadingMore || !commentsHasMore || !commentsCursor) return;
        setCommentsLoadingMore(true);
        try {
            const page = await fetchCommentsPage(postIdStr, commentsCursor, 30, 5, user?.id);
            if (page.items.length > 0) {
                setComments((prev) => {
                    const seen = new Set(prev.map((c) => String(c.id)));
                    const merged = [...prev];
                    page.items.forEach((c) => {
                        if (!seen.has(String(c.id))) {
                            merged.push(c);
                            seen.add(String(c.id));
                        }
                    });
                    return merged;
                });
            }
            setCommentsCursor(page.nextCursor);
            setCommentsHasMore(page.hasMore);
        } catch (err) {
            console.error('Failed to load more comments:', err);
        } finally {
            setCommentsLoadingMore(false);
        }
    }, [commentsCursor, commentsHasMore, commentsLoadingMore, postIdStr, user?.id]);

    const handleScroll = useCallback(
        (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            if (loading || commentsLoadingMore || !commentsHasMore || !commentsCursor) return;
            const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
            const remaining = contentSize.height - layoutMeasurement.height - contentOffset.y;
            if (remaining <= 180) {
                void handleLoadMoreComments();
            }
        },
        [commentsCursor, commentsHasMore, commentsLoadingMore, handleLoadMoreComments, loading],
    );

    const confirmModerationPost = (level: 'warn' | 'hide'): Promise<boolean> =>
        new Promise((resolve) => {
            gazetteerAlert(
                'Post comment?',
                level === 'hide'
                    ? 'This comment may violate safety filters and will be hidden from others. Post anyway?'
                    : 'This comment looks potentially harmful. Post anyway?',
                [
                    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                    { text: 'Post', onPress: () => resolve(true) },
                ],
            );
        });

    const handleAddComment = async (text: string) => {
        const handle = String(commentAuthorHandle || user?.handle || currentUserHandle || viewerHandle || '').trim();
        if (!handle) {
            gazetteerAlert('Sign in required', 'You need a profile handle to comment.');
            return;
        }
        const moderation = evaluateCommentModeration(text, getCommentModerationPreferences());
        if (moderation.level !== 'none') {
            const ok = await confirmModerationPost(moderation.level);
            if (!ok) return;
        }

        const optimisticComment: Comment = {
            id: `temp-${Date.now()}`,
            postId: postIdStr,
            userHandle: handle,
            text,
            createdAt: Date.now(),
            likes: 0,
            userLiked: false,
            isCreator: commentWrittenByPostAuthor({ userHandle: handle }, post?.userHandle),
            moderationState: moderation.level === 'hide' ? 'hidden_by_filter' : 'visible',
            moderationReason: moderation.matched[0],
        };
        setComments((prev) => [...prev, optimisticComment]);
        publishCommentCount(countRef.current + 1);
        setSubmitting(true);
        try {
            const newComment = await addComment(postIdStr, handle, text);
            setComments((prev) => prev.map((c) => (c.id === optimisticComment.id ? newComment : c)));
        } catch (err) {
            console.error('Failed to add comment:', err);
            setComments((prev) => prev.filter((c) => c.id !== optimisticComment.id));
            publishCommentCount(countRef.current - 1);
            gazetteerAlert('Error', 'Failed to add comment');
        } finally {
            setSubmitting(false);
        }
    };

    const handleLikeComment = async (commentId: string) => {
        let previous: Comment | undefined;
        setComments((prev) =>
            prev.map((comment) => {
                if (String(comment.id) !== String(commentId)) return comment;
                previous = comment;
                const nextLiked = !comment.userLiked;
                return {
                    ...comment,
                    userLiked: nextLiked,
                    likes: Math.max(0, (comment.likes || 0) + (nextLiked ? 1 : -1)),
                };
            }),
        );
        if (!previous) return;
        try {
            const updated = await toggleCommentLike(commentId, previous);
            setComments((prev) =>
                prev.map((comment) =>
                    String(comment.id) !== String(commentId)
                        ? comment
                        : { ...comment, userLiked: updated.userLiked, likes: updated.likes },
                ),
            );
        } catch (err) {
            console.error('Failed to like comment:', err);
            const revert = previous;
            setComments((prev) =>
                prev.map((comment) =>
                    String(comment.id) !== String(commentId)
                        ? comment
                        : { ...comment, userLiked: revert.userLiked, likes: revert.likes },
                ),
            );
        }
    };

    const handleLikeReply = async (parentCommentId: string, replyId: string) => {
        let previousReply: Comment | undefined;
        setComments((prev) =>
            prev.map((comment) => {
                if (String(comment.id) !== String(parentCommentId) || !comment.replies) return comment;
                return {
                    ...comment,
                    replies: comment.replies.map((reply) => {
                        if (String(reply.id) !== String(replyId)) return reply;
                        previousReply = reply;
                        const nextLiked = !reply.userLiked;
                        return {
                            ...reply,
                            userLiked: nextLiked,
                            likes: Math.max(0, (reply.likes || 0) + (nextLiked ? 1 : -1)),
                        };
                    }),
                };
            }),
        );
        const parent = commentsRef.current.find((comment) => String(comment.id) === String(parentCommentId));
        if (!parent || !previousReply) return;
        try {
            const updatedParent = await toggleReplyLike(parentCommentId, replyId, {
                ...parent,
                replies: parent.replies?.map((reply) =>
                    String(reply.id) === String(replyId) ? previousReply! : reply,
                ),
            });
            const updatedReply = updatedParent.replies?.find((reply) => String(reply.id) === String(replyId));
            if (!updatedReply) return;
            setComments((prev) =>
                prev.map((comment) => {
                    if (String(comment.id) !== String(parentCommentId) || !comment.replies) return comment;
                    return {
                        ...comment,
                        replies: comment.replies.map((reply) =>
                            String(reply.id) === String(replyId)
                                ? { ...reply, userLiked: updatedReply.userLiked, likes: updatedReply.likes }
                                : reply,
                        ),
                    };
                }),
            );
        } catch (err) {
            console.error('Failed to like reply:', err);
            const revert = previousReply;
            setComments((prev) =>
                prev.map((comment) => {
                    if (String(comment.id) !== String(parentCommentId) || !comment.replies) return comment;
                    return {
                        ...comment,
                        replies: comment.replies.map((reply) =>
                            String(reply.id) === String(replyId)
                                ? { ...reply, userLiked: revert.userLiked, likes: revert.likes }
                                : reply,
                        ),
                    };
                }),
            );
        }
    };

    const handleReplyToComment = async (parentId: string, text: string): Promise<boolean> => {
        const handle = String(commentAuthorHandle || user?.handle || '').trim();
        if (!handle) {
            gazetteerAlert('Sign in required', 'You need a profile handle to reply.');
            return false;
        }
        const moderation = evaluateCommentModeration(text, getCommentModerationPreferences());
        if (moderation.level !== 'none') {
            const ok = await confirmModerationPost(moderation.level);
            if (!ok) return false;
        }

        const optimisticReply: Comment = {
            id: `temp-reply-${Date.now()}`,
            postId: postIdStr,
            userHandle: handle,
            text,
            createdAt: Date.now(),
            likes: 0,
            userLiked: false,
            isCreator: commentWrittenByPostAuthor({ userHandle: handle }, post?.userHandle),
            parentId,
            moderationState: moderation.level === 'hide' ? 'hidden_by_filter' : 'visible',
            moderationReason: moderation.matched[0],
        };
        setComments((prev) =>
            prev.map((comment) => {
                if (comment.id !== parentId) return comment;
                return {
                    ...comment,
                    replies: [...(comment.replies || []), optimisticReply],
                    replyCount: (comment.replyCount || 0) + 1,
                };
            }),
        );
        publishCommentCount(countRef.current + 1);

        try {
            const newReply = await addReply(postIdStr, parentId, handle, text);
            setComments((prev) =>
                prev.map((comment) => {
                    if (comment.id !== parentId) return comment;
                    return {
                        ...comment,
                        replies: (comment.replies || []).map((r) =>
                            r.id === optimisticReply.id ? newReply : r,
                        ),
                    };
                }),
            );
            return true;
        } catch (err) {
            console.error('Failed to add reply:', err);
            setComments((prev) =>
                prev.map((comment) => {
                    if (comment.id !== parentId) return comment;
                    return {
                        ...comment,
                        replies: (comment.replies || []).filter((r) => r.id !== optimisticReply.id),
                        replyCount: Math.max(0, (comment.replyCount || comment.replies?.length || 1) - 1),
                    };
                }),
            );
            publishCommentCount(countRef.current - 1);
            throw err;
        }
    };

    const hideReportedComment = useCallback((commentId: string) => {
        setComments((prev) =>
            prev
                .filter((comment) => comment.id !== commentId)
                .map((comment) => ({
                    ...comment,
                    replies: (comment.replies || []).filter((reply) => reply.id !== commentId),
                    replyCount: (comment.replies || []).filter((reply) => reply.id !== commentId).length,
                })),
        );
    }, []);

    const handleModerateComment = async (commentId: string, action: 'hide' | 'unhide' | 'delete') => {
        if (action !== 'delete' && !isPostOwner) return;
        if (action === 'delete') {
            const parent = comments.find((comment) => String(comment.id) === String(commentId));
            const replyParent = comments.find((comment) =>
                (comment.replies || []).some((reply) => String(reply.id) === String(commentId)),
            );
            const removed = parent
                ? 1 + Math.max(parent.replyCount || 0, parent.replies?.length || 0)
                : replyParent
                  ? 1
                  : 1;
            const ok = await deleteCommentById(commentId);
            if (!ok) {
                gazetteerAlert('Could not delete', 'This comment could not be deleted. Try again.');
                return;
            }
            hideReportedComment(commentId);
            publishCommentCount(countRef.current - removed);
            return;
        }
        const nextState = action === 'hide' ? 'hidden_by_filter' : 'visible';
        const ok = await setCommentModerationState(commentId, nextState, 'creator_moderation');
        if (!ok) return;
        setComments((prev) =>
            prev.map((comment) => {
                if (comment.id === commentId) {
                    return {
                        ...comment,
                        moderationState: nextState,
                        moderationReason: nextState === 'hidden_by_filter' ? 'creator_moderation' : undefined,
                    };
                }
                return {
                    ...comment,
                    replies: (comment.replies || []).map((reply) =>
                        reply.id === commentId
                            ? {
                                  ...reply,
                                  moderationState: nextState,
                                  moderationReason:
                                      nextState === 'hidden_by_filter' ? 'creator_moderation' : undefined,
                              }
                            : reply,
                    ),
                };
            }),
        );
    };

    const handleFollowAuthor = async () => {
        if (!user?.id || !post || user.handle === post.userHandle) return;
        setFollowBusy(true);
        try {
            const updated = await toggleFollowForPost(user.id, postId, post.userHandle, user.handle);
            setPost((prev) => (prev ? { ...prev, isFollowing: updated.isFollowing } : null));
        } catch (err) {
            console.error('Follow toggle failed:', err);
        } finally {
            setFollowBusy(false);
        }
    };

    const handleClose = () => {
        setReplyingTo(null);
        setDeleteTarget(null);
        onAfterClose?.();
        onClose();
    };

    useEffect(() => {
        if (!isOpen) {
            setReplyingTo(null);
            setDeleteTarget(null);
        }
    }, [isOpen]);

    const deleteConfirmSheet = (
        <DeletePostConfirmSheet
            visible={deleteTarget != null}
            title={deleteTarget?.isReply ? 'Delete reply?' : 'Delete comment?'}
            message="This cannot be undone."
            onDismiss={() => setDeleteTarget(null)}
            onConfirm={() => {
                const target = deleteTarget;
                setDeleteTarget(null);
                if (!target) return;
                void handleModerateComment(target.id, 'delete');
            }}
        />
    );

    const scrollReplyIntoView = useCallback(
        (commentId: string) => {
            const index = sortedComments.findIndex((c) => String(c.id) === String(commentId));
            if (index < 0) return;
            try {
                listRef.current?.scrollToIndex({
                    index,
                    animated: true,
                    viewPosition: 0.2,
                    viewOffset: 24,
                });
            } catch {
                /* layout may not be ready yet */
            }
        },
        [sortedComments],
    );

    const startReply = useCallback(
        (commentId: string, handle: string) => {
            setReplyingTo({ id: commentId, handle });
            scrollReplyIntoView(commentId);
        },
        [scrollReplyIntoView],
    );

    const cancelReply = useCallback(() => {
        setReplyingTo(null);
    }, []);

    const commentAccess = resolveCommentComposerAccess(post, user);

    const handleComposerSubmit = useCallback(
        async (text: string) => {
            if (!resolveCommentComposerAccess(post, user).canComment) return;
            if (replyingTo) {
                setSubmittingReply(true);
                try {
                    const ok = await handleReplyToComment(replyingTo.id, text);
                    if (ok) setReplyingTo(null);
                } catch {
                    gazetteerAlert('Error', 'Failed to add reply');
                } finally {
                    setSubmittingReply(false);
                }
                return;
            }
            await handleAddComment(text);
        },
        [replyingTo, handleReplyToComment, handleAddComment, post, user],
    );

    const renderComment: ListRenderItem<Comment> = ({ item }) => (
        <CommentItem
            comment={item}
            postId={postIdStr}
            viewerHandle={viewerHandle}
            postAuthorHandle={authorHandle}
            isPostOwner={isPostOwner}
            onLikeComment={handleLikeComment}
            onLikeReply={handleLikeReply}
            onStartReply={startReply}
            onModerateComment={handleModerateComment}
            onRequestDelete={(commentId, isReply) => setDeleteTarget({ id: commentId, isReply })}
            onHideComment={hideReportedComment}
            onCloseSheet={handleClose}
            onMentionPress={onMentionPress}
            isReplyingTo={replyingTo?.id === item.id}
        />
    );

    const listHeader = loading ? null : (
        <>
            <View style={styles.authorRow}>
                <CommentAvatarRing size="md">
                    <Avatar
                        src={authorHandle ? getAvatarForHandle(authorHandle) : undefined}
                        name={authorHandle.split('@')[0] || 'User'}
                        size="md"
                    />
                </CommentAvatarRing>
                <Text style={styles.authorHandle} numberOfLines={1}>
                    {authorHandle || 'Unknown'}
                </Text>
                {showFollow ? (
                    <TouchableOpacity
                        style={[styles.followButton, post?.isFollowing && styles.followButtonFollowing]}
                        disabled={followBusy}
                        onPress={handleFollowAuthor}
                    >
                        <Text
                            style={[
                                styles.followButtonText,
                                post?.isFollowing && styles.followButtonTextFollowing,
                            ]}
                        >
                            {post?.isFollowing ? 'Following' : 'Follow'}
                        </Text>
                    </TouchableOpacity>
                ) : null}
            </View>
            {storyText ? (
                <View style={styles.captionBlock}>
                    {renderTextWithMentions(storyText, onMentionPress, styles.captionText)}
                    {post?.createdAt != null ? (
                        <Text style={styles.captionTime}>{formatPostRelative(post.createdAt)}</Text>
                    ) : null}
                </View>
            ) : null}
        </>
    );

    const sheetTitleBar = (
        <View style={styles.modalHeaderBlock}>
            <View style={[styles.modalHeader, isDetailInline && styles.detailInlineHeaderRow]}>
                <Text style={styles.modalTitle}>Comments</Text>
                {isDetailInline ? null : (
                    <View style={styles.modalHeaderRight}>
                        <TouchableOpacity onPress={handleClose} style={styles.headerIconButton} accessibilityLabel="Close comments">
                            <FeedCloseIcon size={20} color={SHEET_CREAM} />
                        </TouchableOpacity>
                    </View>
                )}
            </View>
            {isDetailInline ? null : (
                <Text style={styles.communityNote}>Follow the community guidelines and keep comments respectful.</Text>
            )}
            <View style={[styles.filterRow, isDetailInline && styles.detailInlineHeaderRow]}>
                <TouchableOpacity
                    onPress={() => setSortMode('top')}
                    style={[styles.filterChip, sortMode === 'top' && styles.filterChipActive]}
                >
                    <Text style={[styles.filterChipText, sortMode === 'top' && styles.filterChipTextActive]}>
                        Top
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={() => setSortMode('newest')}
                    style={[styles.filterChip, sortMode === 'newest' && styles.filterChipActive]}
                >
                    <Text style={[styles.filterChipText, sortMode === 'newest' && styles.filterChipTextActive]}>
                        Newest
                    </Text>
                </TouchableOpacity>
            </View>
        </View>
    );

    if (isDetailInline) {
        if (!isOpen) return null;
        return (
            <>
            <View style={styles.detailInlineRoot}>
                {sheetTitleBar}
                {loading ? (
                    <View style={styles.detailInlineLoading}>
                        <ActivityIndicator size="small" color={SHEET_LAVENDER} />
                    </View>
                ) : sortedComments.length === 0 ? (
                    <View style={styles.emptyState}>
                        <FeedMessageSquareIcon size={36} color={P.muted} opacity={0.5} />
                        <Text style={styles.emptyTitle}>No comments yet</Text>
                        <Text style={styles.emptySubtitle}>Be the first to comment!</Text>
                    </View>
                ) : (
                    <View style={styles.detailInlineList}>
                        {sortedComments.map((item, index) => (
                            <View key={item.id}>
                                {renderComment({
                                    item,
                                    index,
                                    separators: {
                                        highlight: () => undefined,
                                        unhighlight: () => undefined,
                                        updateProps: () => undefined,
                                    },
                                })}
                            </View>
                        ))}
                        {commentsHasMore ? (
                            <TouchableOpacity
                                style={styles.loadMoreButton}
                                disabled={commentsLoadingMore}
                                onPress={handleLoadMoreComments}
                            >
                                <Text style={styles.loadMoreText}>
                                    {commentsLoadingMore ? 'Loading...' : 'Load more comments'}
                                </Text>
                            </TouchableOpacity>
                        ) : null}
                    </View>
                )}
                <View style={styles.detailInlineComposer}>
                    {commentAccess.canComment ? (
                        <CommentInput
                            embedded
                            placeholder={replyingTo ? 'Write a reply...' : 'Add a comment...'}
                            onSubmit={(text) => {
                                void handleComposerSubmit(text);
                            }}
                            isLoading={submitting || submittingReply}
                            replyingToHandle={replyingTo?.handle}
                            onCancelReply={cancelReply}
                            textInputRef={composerInputRef}
                            onFocus={() => onComposerFocus?.()}
                        />
                    ) : (
                        <View style={styles.commentsClosedBar}>
                            <Text style={styles.commentsClosedText}>{commentAccess.message}</Text>
                        </View>
                    )}
                </View>
            </View>
            {deleteConfirmSheet}
            </>
        );
    }

    const sheetMediaPreview =
        post && (post.mediaUrl || isVideoPost(post) || authorHandle) ? (
            <View style={styles.mediaPreviewRow}>
                <View style={styles.mediaPreviewThumb}>
                    {(() => {
                        const postAny = post as {
                            posterUrl?: string;
                            thumbnailUrl?: string;
                            avatarUrl?: string;
                            author?: { avatarUrl?: string };
                        };
                        const mediaPosters = (post.mediaItems || []).flatMap((item) => {
                            const slide = item as {
                                posterUrl?: string;
                                thumbnailUrl?: string;
                                url?: string;
                                type?: string;
                            };
                            return [
                                slide.posterUrl,
                                slide.thumbnailUrl,
                                slide.type === 'image' ? slide.url : undefined,
                            ];
                        });
                        const previewUri = [
                            postAny.posterUrl,
                            post.videoPosterUrl,
                            postAny.thumbnailUrl,
                            ...mediaPosters,
                            !isVideoPost(post) ? post.mediaUrl : undefined,
                            postAny.author?.avatarUrl,
                            postAny.avatarUrl,
                            authorHandle ? getAvatarForHandle(authorHandle) : undefined,
                        ].find(
                            (u): u is string => typeof u === 'string' && u.trim().length > 0,
                        );

                        if (previewUri) {
                            return (
                                <Image
                                    source={{ uri: previewUri }}
                                    style={styles.mediaPreviewMedia}
                                    resizeMode="cover"
                                />
                            );
                        }

                        return (
                            <View style={styles.mediaPreviewAvatarFallback}>
                                <Avatar
                                    src={undefined}
                                    name={authorHandle.split('@')[0] || 'User'}
                                    size="md"
                                />
                            </View>
                        );
                    })()}
                </View>
                {authorHandle ? (
                    <Text style={styles.mediaPreviewHandle} numberOfLines={1}>
                        {authorHandle}
                    </Text>
                ) : null}
            </View>
        ) : null;

    const sheetChromeHeader = (
        <>
            {sheetMediaPreview}
            {sheetTitleBar}
            {listHeader}
        </>
    );

    const commentsListProps = {
        ref: listRef,
        style: styles.commentsList,
        data: sortedComments,
        keyExtractor: (item: Comment) => item.id,
        renderItem: renderComment,
        ListHeaderComponent: null,
        ListEmptyComponent: (
            <View style={styles.emptyState}>
                <FeedMessageSquareIcon size={48} color={P.muted} opacity={0.5} />
                <Text style={styles.emptyTitle}>No comments yet</Text>
                <Text style={styles.emptySubtitle}>Be the first to comment!</Text>
            </View>
        ),
        ListFooterComponent: commentsHasMore ? (
            <TouchableOpacity
                style={styles.loadMoreButton}
                disabled={commentsLoadingMore}
                onPress={handleLoadMoreComments}
            >
                <Text style={styles.loadMoreText}>
                    {commentsLoadingMore ? 'Loading...' : 'Load more comments'}
                </Text>
            </TouchableOpacity>
        ) : null,
        contentContainerStyle: styles.commentsListContent,
        onScroll: handleScroll,
        scrollEventThrottle: 16 as const,
        keyboardShouldPersistTaps: 'always' as const,
        keyboardDismissMode: (isScenesEmbed ? 'none' : 'on-drag') as 'none' | 'on-drag',
        automaticallyAdjustKeyboardInsets: false,
        onScrollToIndexFailed: (info: { index: number }) => {
            setTimeout(() => {
                listRef.current?.scrollToIndex({
                    index: info.index,
                    animated: true,
                    viewPosition: 0.15,
                    viewOffset: 24,
                });
            }, 160);
        },
    };

    const sheetBody = (
        <LinearGradient
            colors={[...DISCOVER_CANVAS_COLORS]}
            locations={[...DISCOVER_CANVAS_LOCATIONS]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={[styles.sheetCanvas, styles.sheetBodyFill]}
        >
            <View style={[styles.sheet, styles.sheetBodyFill]}>
                {sheetTitleBar}
                {loading ? (
                    <View style={styles.loadingWrap}>
                        <ActivityIndicator size="large" color={SHEET_LAVENDER} />
                    </View>
                ) : (
                    <FlatList {...commentsListProps} />
                )}
                <View
                    ref={footerRef}
                    style={[styles.footerSolid, composerLift > 0 ? { marginBottom: composerLift } : null]}
                    collapsable={false}
                >
                    {commentAccess.canComment ? (
                        <CommentInput
                            placeholder={replyingTo ? 'Write a reply...' : 'Add a comment...'}
                            onSubmit={(text) => {
                                void handleComposerSubmit(text);
                            }}
                            isLoading={submitting || submittingReply}
                            replyingToHandle={replyingTo?.handle}
                            onCancelReply={cancelReply}
                            autoFocus={Boolean(replyingTo)}
                            textInputRef={isScenesEmbed ? composerInputRef : undefined}
                            onFocus={
                                isScenesEmbed
                                    ? () => {
                                          keepKeyboardRef.current = true;
                                      }
                                    : undefined
                            }
                        />
                    ) : (
                        <View style={styles.commentsClosedBar}>
                            <Text style={styles.commentsClosedText}>{commentAccess.message}</Text>
                        </View>
                    )}
                </View>
            </View>
        </LinearGradient>
    );

    const embedBody = <View style={styles.scenesEmbedRoot}>{sheetBody}</View>;

    if (isScenesEmbed) {
        if (!isOpen) return null;
        // Android: rely on adjustResize / Modal resize only. KAV `height` was
        // fighting the soft keyboard and collapsing the list (blank sheet) or
        // bouncing focus (keyboard pop then drop).
        return (
            <>
                {embedBody}
                {deleteConfirmSheet}
            </>
        );
    }

    return (
        <Modal
            visible={isOpen}
            transparent
            animationType="slide"
            statusBarTranslucent
            presentationStyle="overFullScreen"
            hardwareAccelerated
            onRequestClose={handleClose}
        >
            <View style={styles.overlayRoot}>
                <Pressable style={styles.overlayBackdrop} onPress={handleClose} accessibilityLabel="Dismiss comments" />
                <View style={styles.overlaySheet}>{embedBody}</View>
                {deleteConfirmSheet}
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlayRoot: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    overlayBackdrop: {
        flex: 35,
        backgroundColor: 'transparent',
    },
    overlaySheet: {
        flex: 65,
        overflow: 'hidden',
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        backgroundColor: '#000000',
    },
    scenesEmbedRoot: {
        flex: 1,
    },
    sheetCanvas: {
        flex: 1,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        backgroundColor: '#000000',
        overflow: 'hidden',
    },
    sheetCanvasContent: {
        flex: 1,
    },
    embedSolidBg: {
        backgroundColor: '#060d16',
    },
    footerCanvasContent: {
        backgroundColor: 'transparent',
    },
    commentsClosedBar: {
        marginHorizontal: 16,
        marginBottom: 8,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingVertical: 14,
        paddingHorizontal: 16,
        alignItems: 'center',
    },
    commentsClosedText: {
        color: '#8B949E',
        fontSize: 14,
        fontWeight: '600',
        textAlign: 'center',
    },
    footerSolid: {
        backgroundColor: '#141416',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.08)',
        paddingBottom: 8,
    },
    modalOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
    },
    sheet: {
        backgroundColor: 'transparent',
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        overflow: 'hidden',
    },
    sheetBodyFill: {
        flex: 1,
        minHeight: 240,
    },
    mediaPreviewRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: P.border,
    },
    mediaPreviewThumb: {
        width: 56,
        height: 56,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: P.chipBg,
        marginRight: 16,
    },
    mediaPreviewMedia: {
        width: '100%',
        height: '100%',
    },
    mediaPreviewPlaceholder: {
        width: '100%',
        height: '100%',
        backgroundColor: '#121212',
    },
    mediaPreviewAvatarFallback: {
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#121212',
    },
    mediaPreviewHandle: {
        flex: 1,
        fontSize: 14,
        fontWeight: '600',
        color: P.text,
    },
    dragHandleRow: {
        alignItems: 'center',
        paddingTop: 8,
        paddingBottom: 2,
    },
    dragHandle: {
        width: 40,
        height: 4,
        borderRadius: 999,
        backgroundColor: P.handle,
    },
    modalHeaderBlock: {
        paddingTop: 8,
        paddingBottom: 8,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    modalHeaderRight: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    headerIconButton: {
        width: 36,
        height: 36,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '700',
        color: SHEET_CREAM,
    },
    communityNote: {
        marginHorizontal: 16,
        marginBottom: 8,
        fontSize: 13,
        lineHeight: 18,
        color: P.muted,
    },
    filterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 4,
        paddingBottom: 8,
    },
    filterChip: {
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 999,
        marginRight: 8,
        backgroundColor: 'rgba(30, 19, 68, 0.72)',
        borderWidth: 1,
        borderColor: '#FFFFFF',
    },
    filterChipActive: {
        backgroundColor: '#FFFFFF',
        borderColor: '#FFFFFF',
    },
    filterChipText: {
        fontSize: 13,
        fontWeight: '600',
        color: '#FFFFFF',
    },
    filterChipTextActive: {
        color: SHEET_INK,
    },
    commentSortToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: P.border,
        borderRadius: 8,
        padding: 2,
    },
    commentSortButton: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 6,
    },
    commentSortButtonActive: {
        backgroundColor: P.chipBg,
    },
    commentSortButtonText: {
        fontSize: 12,
        color: P.muted,
        fontWeight: '600',
    },
    commentSortButtonTextActive: {
        color: P.text,
    },
    closeButton: {
        padding: 4,
        marginLeft: 8,
    },
    loadingWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    commentsListContent: {
        padding: 16,
        flexGrow: 1,
    },
    commentsList: {
        flex: 1,
    },
    avatarRing: {
        borderWidth: 1,
        borderColor: P.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarCol: {
        width: 32,
        alignItems: 'center',
        alignSelf: 'stretch',
    },
    threadStem: {
        width: 1,
        flex: 1,
        marginTop: 6,
        backgroundColor: '#FFFFFF',
    },
    threadToggleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginTop: -1,
        marginLeft: 15,
    },
    threadElbow: {
        width: 18,
        height: 16,
        marginRight: 6,
    },
    authorRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingBottom: 12,
        marginBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: P.border,
    },
    authorHandle: {
        flex: 1,
        fontSize: 14,
        fontWeight: '600',
        color: P.text,
    },
    followButton: {
        paddingHorizontal: 16,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: P.chipBg,
    },
    followButtonFollowing: {
        backgroundColor: 'rgba(255,255,255,0.12)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: P.border,
    },
    followButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: P.text,
    },
    followButtonTextFollowing: {
        color: P.text,
    },
    captionBlock: {
        paddingBottom: 12,
        marginBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: P.border,
    },
    captionText: {
        fontSize: 14,
        color: P.text,
        lineHeight: 20,
    },
    captionTime: {
        fontSize: 12,
        color: P.muted,
        marginTop: 8,
    },
    mentionText: {
        color: MENTION_COLOR,
        fontWeight: '700',
    },
    emptyState: {
        alignItems: 'center',
        paddingVertical: 32,
    },
    emptyTitle: {
        fontSize: 15,
        color: P.text,
        fontWeight: '600',
        marginTop: 16,
    },
    emptySubtitle: {
        fontSize: 14,
        color: P.placeholder,
        marginTop: 8,
    },
    loadMoreButton: {
        minHeight: 40,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: P.border,
        backgroundColor: P.chipBg,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 4,
    },
    loadMoreText: {
        fontSize: 14,
        color: BRAND_600,
        fontWeight: '600',
    },
    commentThread: {
        marginBottom: 18,
    },
    commentItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    commentContent: {
        flex: 1,
        minWidth: 0,
        marginLeft: 10,
    },
    commentHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 2,
    },
    commentNameWrap: {
        flex: 1,
        minWidth: 0,
        marginRight: 8,
    },
    commentUser: {
        fontSize: 13,
        fontWeight: '700',
        color: SHEET_CREAM,
    },
    creatorDot: {
        color: P.muted,
        fontWeight: '400',
    },
    creatorLabel: {
        color: '#FF4D9A',
        fontWeight: '600',
    },
    commentTime: {
        fontSize: 13,
        fontWeight: '400',
        color: P.muted,
    },
    commentText: {
        fontSize: 14,
        lineHeight: 20,
        color: SHEET_CREAM,
    },
    readMore: {
        marginTop: 2,
        fontSize: 14,
        fontWeight: '700',
        color: SHEET_LAVENDER,
    },
    hiddenFromOthersNote: {
        fontSize: 11,
        color: '#B45309',
        marginBottom: 8,
    },
    moderationActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
    },
    moderationActionText: {
        fontSize: 11,
        color: P.muted,
        fontWeight: '500',
    },
    moderationDeleteText: {
        fontSize: 11,
        color: '#DC2626',
        fontWeight: '500',
    },
    moderationDeleteSpacing: {
        marginLeft: 12,
    },
    commentActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 8,
    },
    replyIconButton: {
        marginLeft: 16,
        padding: 2,
    },
    commentReplyText: {
        fontSize: 12,
        color: BRAND_600,
        fontWeight: '500',
    },
    commentReplyTextActive: {
        color: BRAND_600,
        fontWeight: '600',
    },
    replyingBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingTop: 10,
        paddingBottom: 2,
        gap: 8,
    },
    replyingBannerText: {
        flex: 1,
        fontSize: 12,
        color: P.muted,
        fontWeight: '500',
    },
    commentLikeRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    commentLikeCount: {
        fontSize: 12,
        color: '#FFFFFF',
        marginLeft: 4,
    },
    inlineReplyContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 8,
    },
    inlineReplyInput: {
        flex: 1,
        backgroundColor: P.inputBg,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 8,
        color: P.text,
        fontSize: 14,
    },
    inlineReplySendButton: {
        padding: 6,
        marginLeft: 8,
    },
    repliesToggleWrap: {
        marginTop: 8,
        marginLeft: 8,
    },
    repliesToggleButton: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    repliesToggleText: {
        fontSize: 13,
        fontWeight: '600',
        color: '#FFFFFF',
        marginRight: 2,
    },
    replyList: {
        marginTop: 10,
        marginLeft: 42,
    },
    replyItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginBottom: 12,
    },
    replyContent: {
        flex: 1,
        minWidth: 0,
        marginLeft: 8,
    },
    replyHeaderRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        marginBottom: 2,
    },
    replyUser: {
        fontSize: 12,
        fontWeight: '700',
        color: SHEET_CREAM,
    },
    replyTime: {
        fontSize: 12,
        color: P.muted,
    },
    replyText: {
        fontSize: 12,
        color: P.text,
        marginBottom: 4,
    },
    replyLikeRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    replyLikeCount: {
        fontSize: 12,
        color: '#FFFFFF',
        marginLeft: 4,
    },
    commentInputShell: {
        backgroundColor: 'transparent',
        paddingBottom: 4,
    },
    commentInputShellEmbedded: {
        backgroundColor: 'transparent',
        paddingBottom: 0,
    },
    detailInlineRoot: {
        marginTop: 20,
    },
    detailInlineHeaderRow: {
        paddingHorizontal: 0,
    },
    detailInlineLoading: {
        paddingVertical: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    detailInlineList: {
        paddingBottom: 4,
    },
    detailInlineComposer: {
        marginTop: 12,
    },
    avatarRingCentered: {
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'center',
    },
    commentInputRowEmbedded: {
        alignItems: 'center',
        paddingHorizontal: 0,
        paddingVertical: 8,
    },
    commentInputPillEmbedded: {
        minHeight: 42,
    },
    commentInputEmbedded: {
        paddingVertical: 8,
        textAlignVertical: 'center',
        includeFontPadding: false,
    },
    quickEmojiStrip: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingTop: 8,
        paddingBottom: 2,
    },
    quickEmojiBtn: {
        width: 34,
        height: 30,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 15,
    },
    quickEmojiBtnPressed: {
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    quickEmojiText: {
        fontSize: 20,
        lineHeight: 24,
    },
    emojiPickerWrap: {
        maxHeight: 148,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)',
        paddingHorizontal: 8,
        paddingVertical: 8,
    },
    emojiPickerGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
    },
    emojiButton: {
        width: 32,
        height: 32,
        margin: 2,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 6,
    },
    emojiButtonText: {
        fontSize: 18,
    },
    commentInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 8,
    },
    composerAvatarWrap: {
        marginRight: 10,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    commentInputPill: {
        flex: 1,
        minHeight: 42,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 22,
        backgroundColor: '#242426',
        paddingLeft: 16,
        paddingRight: 6,
    },
    commentInput: {
        flex: 1,
        minWidth: 0,
        paddingVertical: 9,
        paddingRight: 6,
        color: '#FFFFFF',
        fontSize: 14.5,
    },
    composerTrailingActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        flexShrink: 0,
    },
    composerIconBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    composerIconBtnActive: {
        backgroundColor: 'rgba(255,255,255,0.12)',
    },
    composerIconBtnPressed: {
        opacity: 0.65,
    },
    sendButtonPill: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 2,
    },
    sendButtonDisabled: {
        opacity: 0.45,
    },
});
