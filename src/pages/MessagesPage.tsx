import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { FiChevronLeft, FiSend, FiCornerUpLeft, FiMoreHorizontal, FiMapPin, FiEdit3, FiX, FiMic, FiUserPlus, FiPlus, FiCheck, FiImage, FiCamera, FiTrash2, FiPlay, FiPause, FiSquare, FiUser, FiAlertCircle, FiXCircle, FiCopy, FiPaperclip, FiFileText } from 'react-icons/fi';
import { BsEmojiSmile } from 'react-icons/bs';
import { FaPaperPlane } from 'react-icons/fa';
import Avatar from '../components/Avatar';
import CreateCameraSheet, { type CameraCaptureMode } from '../components/CreateCameraSheet';
import { IMessageDmBubbleShell } from '../components/IMessageDmBubbleShell';
import { useAuth } from '../context/Auth';
import {
    chatGroupApiError,
    deleteChatGroup,
    fetchChatGroupMembers,
    fetchMyChatGroups,
    isChatGroupAdmin,
    removeChatGroupMember,
    renameChatGroup,
    setChatGroupMemberRole,
    type ChatGroupMemberRow,
} from '../api/chatGroups';
import {
    fetchConversation,
    fetchConversationMessagesPage,
    appendMessage,
    appendGroupChatMessage,
    editMessage,
    type ChatMessage,
    markConversationRead,
    deleteConversation,
    blockUser,
    unblockUser,
    muteConversation,
    unmuteConversation,
    isConversationMuted,
    isUserBlocked,
    fetchGroupThread,
    fetchGroupThreadMessagesPage,
    markGroupConversationReadById,
    deleteChatMessage,
    toggleMessageReaction,
} from '../api/messages';
import { getAvatarForHandle } from '../api/users';
import { isStoryMediaActive, wasEverAStory, userHasUnviewedStoriesByHandle, userHasStoriesByHandle } from '../api/stories';
import { getPostById, getFollowedUsers, getState, toggleLike, incrementShares } from '../api/posts';
import { toggleFollow, fetchUserProfile, leaveChatGroup, uploadFile } from '../api/client';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import { storyShareFromMessageText } from '../utils/dmStoryShare';
import DmSharedStoryCard from '../components/DmSharedStoryCard';
import ScenesModal from '../components/ScenesModal';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet';
import InviteMemberToGroupModal from '../components/InviteMemberToGroupModal';
import type { Post } from '../types';
import VerifiedBadge from '../components/VerifiedBadge';
import { accountTypeShownForHandle } from '../utils/verifiedBadge';
import { timeAgo } from '../utils/timeAgo';
import {
    groupSenderColor,
    groupSenderLabel,
    isGroupCreatorOutgoingRunStart,
    isGroupSenderRunStart,
} from '../utils/groupThreadSender';
import { showToast } from '../utils/toast';
import { getSocket } from '../services/socketio';
import Swal from 'sweetalert2';
import { bottomSheet } from '../utils/swalBottomSheet';
import { parsePlacesFromBio } from '../utils/suggestedPlaces';
import {
    DM_INPUT_FIELD,
    type DmSentBubbleStyle,
    getDmSentBubblePreference,
    setDmSentBubblePreference,
    dmSentBubbleColor,
    dmSentBubbleGradient,
} from '../constants/dmImessageTheme';
import { formatDmPresenceLabel } from '../utils/dmThreadStatus';

const DEBUG_MESSAGE_PAGING = import.meta.env.DEV && import.meta.env.VITE_DEBUG_MESSAGE_PAGING === 'true';

/** Voice notes / gold mic — off for now (text + images only). */
const ENABLE_VOICE_NOTES = false;

interface MessageUI extends ChatMessage {
    isFromMe: boolean;
    senderAvatar?: string;
    reactions?: { emoji: string; users: string[] }[];
    replyTo?: { messageId: string; text: string; senderHandle: string; imageUrl?: string; mediaType?: 'image' | 'video' };
    edited?: boolean;
    read?: boolean;
}

function isLikelyImageUrl(url: string | undefined): boolean {
    if (!url) return false;
    const trimmed = url.trim();
    return /^data:image\//i.test(trimmed) || /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|#|$)/i.test(trimmed);
}

function isLikelyVideoUrl(url: string | undefined): boolean {
    if (!url) return false;
    const trimmed = url.trim();
    return /^data:video\//i.test(trimmed) || /\.(mp4|webm|m4v|mov)(\?|#|$)/i.test(trimmed);
}

/** Story-reply media can be mp4 URL without extension; try video first unless clearly image. */
function DmImageOrVideoAttachment({ url, alt, className }: { url: string; alt: string; className?: string }) {
    const [videoFailed, setVideoFailed] = React.useState(false);
    const [imageFailed, setImageFailed] = React.useState(false);
    const displayUrl = url.startsWith('data:') || url.startsWith('blob:') ? url : rewriteMediaUrlForClient(url);
    const likelyImage = isLikelyImageUrl(displayUrl);
    const likelyVideo = isLikelyVideoUrl(displayUrl);

    if (!likelyImage && !videoFailed) {
        return (
            <video
                src={displayUrl}
                className={className}
                muted
                playsInline
                preload="metadata"
                onError={() => setVideoFailed(true)}
            />
        );
    }
    if (likelyVideo && videoFailed) {
        return <div className={`${className || ''} flex items-center justify-center text-[10px] font-semibold text-white/85 bg-black/50`}>MP4</div>;
    }
    if (imageFailed) {
        return <div className={`${className || ''} flex items-center justify-center text-[10px] font-semibold text-white/85 bg-black/50`}>Preview</div>;
    }
    return <img src={displayUrl} alt={alt} className={className} onError={() => setImageFailed(true)} />;
}

// Helper function to extract post ID from message text
function extractPostId(text: string): string | null {
    if (!text) return null;
    if (storyShareFromMessageText(text)) return null;
    
    // Log the full text for debugging
    console.log('Extracting post ID from text:', text);
    
    // Post IDs can be in multiple formats:
    // 1. UUID-timestamp: "550e8400-e29b-41d4-a716-446655440000-1234567890123"
    // 2. Old format: "post-1-0-1763047647804-z58tl94lh"
    // 3. Artane format: "artane-post-1-1763047647805-ta19qa03v"
    // 4. Reclip format: "reclip-userId-originalPostId-timestamp"
    
    // Pattern 1: Full URL like http://localhost:5173/post/{postId}
    // Matches any post ID format after /post/
    const fullUrlPattern = /https?:\/\/[^\s\/]+\/post\/([^\s\/\?&#]+?)(?:\/|\?|#|$)/i;
    let match = text.match(fullUrlPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (full URL):', match[1]);
        return match[1];
    }
    
    // Pattern 2: Path like /post/{postId} or post/{postId}
    const pathPattern = /\/?post\/([^\s\/\?&#]+?)(?:\/|\?|#|$|\s)/i;
    match = text.match(pathPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (path):', match[1]);
        return match[1];
    }
    
    // Pattern 3: Standalone UUID-timestamp format (new posts)
    // Matches: UUID (36 chars with hyphens) + dash + timestamp (one or more digits)
    const uuidTimestampPattern = /([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}-\d+)/i;
    match = text.match(uuidTimestampPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (UUID-timestamp):', match[1]);
        return match[1];
    }
    
    // Pattern 4: Old format: "post-{id}-{index}-{timestamp}-{random}"
    const oldFormatPattern = /(post-\d+-\d+-\d+-[a-z0-9]+)/i;
    match = text.match(oldFormatPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (old format):', match[1]);
        return match[1];
    }
    
    // Pattern 5: Artane format: "artane-post-{number}-{timestamp}-{random}"
    const artaneFormatPattern = /(artane-post-\d+-\d+-[a-z0-9]+)/i;
    match = text.match(artaneFormatPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (artane format):', match[1]);
        return match[1];
    }
    
    // Pattern 6: Reclip format: "reclip-{userId}-{originalPostId}-{timestamp}"
    const reclipFormatPattern = /(reclip-[^-]+-[^-]+-\d+)/i;
    match = text.match(reclipFormatPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (reclip format):', match[1]);
        return match[1];
    }
    
    // Pattern 7: Just UUID (36 chars with hyphens) - fallback for old format
    const uuidPattern = /([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?![-\d])/i;
    match = text.match(uuidPattern);
    if (match && match[1]) {
        console.log('✓ Extracted post ID (UUID only, fallback):', match[1]);
        return match[1];
    }
    
    console.log('✗ No post ID found in text. Full text:', text);
    console.log('✗ Tried patterns: full URL, path, UUID-timestamp, old format, artane format, reclip format, UUID only');
    return null;
}

/** Resolve card media URL + video poster (parity with native DmSharedPostCard). */
function resolveCardMedia(post: Post | null | undefined): { url: string; posterUrl: string; isVideo: boolean } {
    if (!post) return { url: '', posterUrl: '', isVideo: false };
    const first = post.mediaItems?.[0];
    const firstAny = first as
        | { media_url?: string; posterUrl?: string; poster_url?: string; thumbnailUrl?: string; thumbnail_url?: string }
        | undefined;
    const firstUrl = first && (first.url ?? firstAny?.media_url);
    const url = (post.mediaUrl?.trim() || (typeof firstUrl === 'string' ? firstUrl.trim() : '') || '').trim();
    const isVideo = post.mediaType === 'video' || first?.type === 'video';
    const posterUrl =
        [post.videoPosterUrl, post.thumbnailUrl, firstAny?.posterUrl, firstAny?.poster_url, firstAny?.thumbnailUrl, firstAny?.thumbnail_url]
            .find((candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0)
            ?.trim() || '';
    return { url, posterUrl, isVideo };
}


// Component to render comment notification with post preview (Twitter/X style)
function CommentCard({ post, commentText, commenterHandle }: { post: Post; commentText: string; commenterHandle: string }) {
    const hasMediaUrl = post.mediaUrl && post.mediaUrl.trim() !== '';
    const hasMediaItems = post.mediaItems && post.mediaItems.length > 0;
    const hasMedia = hasMediaUrl || hasMediaItems;
    
    return (
        <div 
            className="w-full max-w-md rounded-2xl overflow-hidden border shadow-xl"
            style={{
                backgroundColor: '#ffffff', // Force white background
                borderColor: '#e5e7eb' // Light gray border
            }}
        >
            {/* Comment Header */}
            <div className="px-4 pt-4 pb-2" style={{ backgroundColor: '#ffffff' }}>
                <div className="flex items-center gap-2 mb-2">
                    <Avatar
                        src={getAvatarForHandle(commenterHandle)}
                        name={commenterHandle.split('@')[0]}
                        size="sm"
                    />
                    <div className="flex-1">
                        <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-sm" style={{ color: '#111827' }}>{commenterHandle}</span>
                            <VerifiedBadge accountType="personal" size={12} />
                            <span className="text-xs" style={{ color: '#6b7280' }}>commented</span>
                        </div>
                    </div>
                </div>
                {/* Comment Text */}
                <p className="text-sm mb-3 pl-11" style={{ color: '#111827' }}>{commentText}</p>
            </div>
            
            {/* Post Preview */}
            <div 
                className="border-t px-4 py-3"
                style={{
                    borderColor: '#e5e7eb',
                    backgroundColor: '#f9fafb' // Light gray background for preview section
                }}
            >
                <div className="flex items-start gap-3">
                    <Avatar
                        src={getAvatarForHandle(post.userHandle)}
                        name={post.userHandle.split('@')[0]}
                        size="sm"
                    />
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1">
                            <span className="font-semibold text-xs" style={{ color: '#111827' }}>{post.userHandle}</span>
                            <VerifiedBadge accountType={post.userAccountType} size={10} />
                        </div>
                        {post.text && (
                            <p className="text-xs line-clamp-2 mb-2" style={{ color: '#4b5563' }}>{post.text}</p>
                        )}
                        {hasMedia && (
                            <div className="rounded-lg overflow-hidden border" style={{ borderColor: '#e5e7eb' }}>
                                {hasMediaUrl && (
                                    post.mediaType === 'video' ? (
                                        <div className="relative">
                                            <video 
                                                src={post.mediaUrl} 
                                                className="w-full h-32 object-cover" 
                                                muted
                                                playsInline
                                            />
                                            <div className="absolute top-2 right-2 bg-black/50 rounded px-1.5 py-0.5">
                                                <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                    <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
                                                </svg>
                                            </div>
                                        </div>
                                    ) : (
                                        <img src={post.mediaUrl} alt="Post media" className="w-full h-32 object-cover" />
                                    )
                                )}
                                {hasMediaItems && !hasMediaUrl && post.mediaItems && post.mediaItems[0] && (
                                    post.mediaItems[0].type === 'video' ? (
                                        <div className="relative">
                                            <video 
                                                src={post.mediaItems[0].url} 
                                                className="w-full h-32 object-cover" 
                                                muted
                                                playsInline
                                            />
                                            <div className="absolute top-2 right-2 bg-black/50 rounded px-1.5 py-0.5">
                                                <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                    <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
                                                </svg>
                                            </div>
                                        </div>
                                    ) : (
                                        <img src={post.mediaItems[0].url} alt="Post media" className="w-full h-32 object-cover" />
                                    )
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

// Compact preview when post is not yet loaded: fetch to show MP4/image thumbnail, tap to view in Scenes
function SharedPostPreviewCard({ postId, onTap, userId }: { postId: string; onTap: () => void; userId?: string }) {
    const [previewPost, setPreviewPost] = useState<Post | null>(null);
    React.useEffect(() => {
        let cancelled = false;
        getPostById(postId, userId).then(post => {
            if (!cancelled && post) setPreviewPost(post);
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [postId, userId]);

    // Media can be in mediaUrl OR in mediaItems (still-image posts often only have media_items)
    const { url: displayUrl, posterUrl, isVideo } = resolveCardMedia(previewPost);
    const mediaStill = isVideo ? posterUrl : displayUrl;
    const hasMedia = displayUrl.length > 0;

    return (
        <button
            type="button"
            onClick={onTap}
            aria-label="View post in Scenes"
            data-post-id={postId}
            className="w-full max-w-md rounded-2xl overflow-hidden border shadow-lg flex flex-col transition-opacity min-h-[100px]"
            style={{
                background: 'linear-gradient(135deg, rgba(30,36,46,0.94), rgba(15,19,26,0.97))',
                borderColor: 'rgba(255,255,255,0.14)',
            }}
        >
            {hasMedia ? (
                <div className="w-full flex flex-col">
                    <div className="relative w-full aspect-[4/5]" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                        {mediaStill ? (
                            <img src={mediaStill} alt="" className="w-full h-full object-cover" />
                        ) : (
                            <video
                                src={displayUrl}
                                className="w-full h-full object-cover"
                                muted
                                playsInline
                                preload="metadata"
                                disablePictureInPicture
                            />
                        )}
                        <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.18)' }}>
                            <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.35)' }}>
                                <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                                    <path d="M8 5v14l11-7L8 5z" />
                                </svg>
                            </div>
                        </div>
                    </div>
                    <div className="w-full px-3 py-3 flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.07)', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                        <span className="text-base font-bold" style={{ color: '#e5e7eb' }}>Tap to view in Scenes</span>
                    </div>
                </div>
            ) : (
                <div className="p-6 flex flex-col items-center justify-center gap-3">
                    <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}>
                        <svg className="w-6 h-6" style={{ color: '#9ca3af' }} fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                            <path d="M8 5v14l11-7L8 5z" />
                        </svg>
                    </div>
                    <span className="text-base font-semibold" style={{ color: '#f8fafc' }}>Tap to view in Scenes</span>
                </div>
            )}
        </button>
    );
}

// Component to render shared post card (glass card parity with native DmSharedPostCard)
function SharedPostCard({ post, onTap }: { post: Post; onTap?: (post: Post) => void }) {
    const { url: displayUrl, posterUrl, isVideo } = resolveCardMedia(post);
    const mediaStill = isVideo ? posterUrl : displayUrl;
    const hasDisplayMedia = displayUrl.length > 0;
    const isTextOnly = !hasDisplayMedia;

    const glassCardStyle: React.CSSProperties = {
        background: 'linear-gradient(135deg, rgba(30,36,46,0.94), rgba(15,19,26,0.97))',
        borderColor: 'rgba(255,255,255,0.14)',
    };

    const cardContent = (() => {
        if (isTextOnly) {
            return (
                <div
                    className="w-full max-w-md rounded-2xl overflow-hidden border shadow-2xl"
                    style={{ maxWidth: '100%', boxSizing: 'border-box', ...glassCardStyle }}
                >
                    <div
                        className="flex items-start justify-between px-4 pt-4 pb-3 border-b"
                        style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                    >
                        <div className="flex items-center gap-3 flex-1">
                            <Avatar
                                src={getAvatarForHandle(post.userHandle)}
                                name={post.userHandle.split('@')[0]}
                                size="sm"
                            />
                            <div className="flex-1">
                                <h3 className="font-semibold flex items-center gap-1.5 text-sm" style={{ color: '#f8fafc' }}>
                                    <span>{post.userHandle}</span>
                                    <VerifiedBadge accountType={post.userAccountType} size={14} />
                                </h3>
                                <div className="text-xs flex items-center gap-2 mt-0.5" style={{ color: '#cbd5e1' }}>
                                    {post.locationLabel && (
                                        <>
                                            <span className="flex items-center gap-1">
                                                <FiMapPin className="w-3 h-3" />
                                                {post.locationLabel}
                                            </span>
                                            {post.createdAt && <span style={{ color: '#94a3b8' }}>·</span>}
                                        </>
                                    )}
                                    {post.createdAt && (
                                        <span style={{ color: '#94a3b8' }}>{timeAgo(post.createdAt)}</span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="p-4 w-full overflow-hidden" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
                        <div
                            className="p-4 rounded-lg overflow-hidden w-full"
                            style={{
                                maxWidth: '100%',
                                boxSizing: 'border-box',
                                backgroundColor: 'rgba(255,255,255,0.06)',
                                border: '1px solid rgba(255,255,255,0.08)',
                            }}
                        >
                            <div
                                className="text-base leading-relaxed whitespace-pre-wrap font-normal break-words w-full"
                                style={{
                                    wordBreak: 'break-word',
                                    overflowWrap: 'anywhere',
                                    maxWidth: '100%',
                                    boxSizing: 'border-box',
                                    color: '#f1f5f9',
                                }}
                            >
                                {post.text}
                            </div>
                        </div>
                    </div>
                </div>
            );
        }

        return (
            <div className="w-full max-w-sm rounded-2xl overflow-hidden border shadow-lg mt-2" style={glassCardStyle}>
                <div className="p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Avatar
                            src={getAvatarForHandle(post.userHandle)}
                            name={post.userHandle.split('@')[0]}
                            size="sm"
                        />
                        <span className="font-semibold text-sm" style={{ color: '#f8fafc' }}>{post.userHandle}</span>
                        <VerifiedBadge accountType={post.userAccountType} size={12} />
                    </div>
                    <div className="text-xs flex items-center gap-2 mb-2" style={{ color: '#cbd5e1' }}>
                        {post.locationLabel && (
                            <>
                                <span className="flex items-center gap-1">
                                    <FiMapPin className="w-3 h-3" />
                                    {post.locationLabel}
                                </span>
                                {post.createdAt && <span style={{ color: '#94a3b8' }}>·</span>}
                            </>
                        )}
                        {post.createdAt && <span style={{ color: '#94a3b8' }}>{timeAgo(post.createdAt)}</span>}
                    </div>
                    {post.text && (
                        <p className="text-sm line-clamp-2" style={{ color: '#e2e8f0' }}>{post.text}</p>
                    )}
                    {displayUrl && (
                        <div className="mt-2 rounded-lg overflow-hidden relative" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}>
                            {isVideo ? (
                                mediaStill ? (
                                    <img src={mediaStill} alt="" className="w-full aspect-[4/5] object-cover" />
                                ) : (
                                    <video
                                        src={displayUrl}
                                        className="w-full aspect-[4/5] object-cover"
                                        muted
                                        playsInline
                                        preload="metadata"
                                        disablePictureInPicture
                                    />
                                )
                            ) : (
                                <img src={displayUrl} alt="Post media" className="w-full aspect-[4/5] object-cover" />
                            )}
                            {isVideo && (
                                <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.18)' }}>
                                    <div
                                        className="w-12 h-12 rounded-full flex items-center justify-center"
                                        style={{ backgroundColor: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.35)' }}
                                    >
                                        <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                                            <path d="M8 5v14l11-7L8 5z" />
                                        </svg>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
                {onTap && (
                    <div
                        className="w-full px-3 py-2.5 flex items-center justify-center rounded-b-2xl"
                        style={{ backgroundColor: 'rgba(255,255,255,0.07)', borderTop: '1px solid rgba(255,255,255,0.1)' }}
                    >
                        <span className="text-sm font-bold" style={{ color: '#e5e7eb' }}>Tap to view in Scenes</span>
                    </div>
                )}
            </div>
        );
    })();

    if (onTap) {
        return (
            <button type="button" onClick={() => onTap(post)} className="w-full block text-left rounded-2xl overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                {cardContent}
            </button>
        );
    }
    return cardContent;
}

export default function MessagesPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const { handle, groupId } = useParams<{ handle?: string; groupId?: string }>();
    const isGroupThread = Boolean(groupId);
    const { user } = useAuth();
    const [messages, setMessages] = useState<MessageUI[]>([]);
    const [storyActiveByUrl, setStoryActiveByUrl] = useState<Record<string, boolean>>({});
    const [messageText, setMessageText] = useState('');
    
    // Store sharePostId from location.state (only used if we don't direct-send)
    const [pendingSharePostId, setPendingSharePostId] = React.useState<string | null>(null);
    const sharedPostSentRef = React.useRef(false);
    const communityCreatedHandledRef = React.useRef(false);
    const [canInviteGroup, setCanInviteGroup] = React.useState(false);
    const [groupCreatorId, setGroupCreatorId] = React.useState<string | null>(null);
    const [groupCreatorHandle, setGroupCreatorHandle] = React.useState<string | null>(null);
    const [groupMembers, setGroupMembers] = React.useState<ChatGroupMemberRow[]>([]);
    const [groupMembersLoading, setGroupMembersLoading] = React.useState(false);
    const [editingGroupName, setEditingGroupName] = React.useState(false);
    const [renameDraft, setRenameDraft] = React.useState('');
    const [renameBusy, setRenameBusy] = React.useState(false);
    const [managedMember, setManagedMember] = React.useState<ChatGroupMemberRow | null>(null);
    const [memberActionBusy, setMemberActionBusy] = React.useState(false);
    const isGroupCreator = Boolean(user?.id && groupCreatorId && String(user.id) === String(groupCreatorId));

    React.useEffect(() => {
        if (!isGroupThread || !groupId) {
            setCanInviteGroup(false);
            setGroupCreatorHandle(null);
            return;
        }
        let cancelled = false;
        void fetchMyChatGroups(user?.handle)
            .then((groups) => {
                if (cancelled) return;
                const current = (groups || []).find((g) => String(g.id) === String(groupId));
                if (!current) return;
                setCanInviteGroup(isChatGroupAdmin(current, user?.id));
                setGroupCreatorId(current.creator_id || null);
                if (current.creator_handle?.trim()) {
                    setGroupCreatorHandle(current.creator_handle.trim());
                } else if (user?.id && current.creator_id && String(user.id) === String(current.creator_id) && user?.handle) {
                    setGroupCreatorHandle(user.handle);
                }
            })
            .catch(() => {
                if (!cancelled) setCanInviteGroup(false);
            });
        return () => {
            cancelled = true;
        };
    }, [isGroupThread, groupId, user?.handle, user?.id]);

    React.useEffect(() => {
        const state = location.state as { communityCreated?: boolean; communityCreatedName?: string } | null;
        if (!state?.communityCreated || communityCreatedHandledRef.current) return;
        communityCreatedHandledRef.current = true;
        const name =
            (typeof state.communityCreatedName === 'string' && state.communityCreatedName.trim()) ||
            '';
        if (name) setGroupDisplayName(name);
        setCanInviteGroup(true);
        if (user?.id) setGroupCreatorId(user.id);
        if (user?.handle) setGroupCreatorHandle(user.handle);
        setInviteMemberOpen(true);
        navigate(location.pathname, { replace: true, state: {} });
    }, [location.pathname, location.state, navigate, user?.id]);

    // Direct share to DM (Instagram/TikTok style): send the post immediately when opening the conversation
    React.useEffect(() => {
        const state = location.state as { sharePostUrl?: string; sharePostId?: string } | null;
        if (groupId) return;
        if (!state?.sharePostUrl || !handle || !user?.handle) return;
        if (sharedPostSentRef.current) return;

        sharedPostSentRef.current = true;

        (async () => {
            try {
                await appendMessage(user.handle!, handle, {
                    text: state.sharePostUrl!,
                    postId: state.sharePostId ?? undefined
                });
                // Refresh conversation so the new message appears in the feed
                const items = await fetchConversation(user.handle!, handle);
                const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
                const mapped: MessageUI[] = sorted.map(m => ({
                    ...m,
                    isFromMe: m.senderHandle === user.handle,
                    senderAvatar: m.senderHandle === user.handle ? (user.avatarUrl || getAvatarForHandle(user.handle!)) : getAvatarForHandle(handle),
                    replyTo: m.replyTo
                }));
                setMessages(mapped);
                if (state.sharePostId) {
                    try {
                        const post = await getPostById(state.sharePostId, user?.id);
                        if (post) setSharedPosts(prev => ({ ...prev, [state.sharePostId!]: post }));
                    } catch (_) { /* ignore */ }
                    if (user?.id) {
                        try {
                            await incrementShares(String(user.id), String(state.sharePostId));
                            window.dispatchEvent(new CustomEvent(`shareAdded-${state.sharePostId}`));
                        } catch (_) { /* ignore */ }
                    }
                }
                // Clear state so placeholder doesn't show and effect won't re-run
                navigate(location.pathname, { replace: true, state: {} });
                const shortHandle = handle.includes('@') ? handle : `@${handle}`;
                showToast?.(`Shared with ${shortHandle}`);
                setTimeout(scrollToBottom, 100);
            } catch (e: any) {
                console.error('Direct share failed:', e);
                sharedPostSentRef.current = false;
                const msg = e?.response?.message ?? e?.message ?? 'Failed to share. You can paste the link and send.';
                showToast?.(typeof msg === 'string' ? msg : 'Failed to share. You can paste the link and send.');
                setMessageText(state.sharePostUrl!);
                if (state.sharePostId) setPendingSharePostId(state.sharePostId);
            }
        })();
    }, [location.state, handle, groupId, user?.handle, location.pathname, navigate]);
    const [loading, setLoading] = useState(true);
    const [threadCursor, setThreadCursor] = useState<string | null>(null);
    const [threadHasMore, setThreadHasMore] = useState(false);
    const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
    const [otherUserAvatar, setOtherUserAvatar] = useState<string | undefined>(undefined);
    const [otherUserAccountType, setOtherUserAccountType] = useState<string | null>(null);
    const [hasUnviewedStories, setHasUnviewedStories] = useState(false);
    const [isFollowing, setIsFollowing] = useState(false);
    const [isFollowLoading, setIsFollowLoading] = useState(false);
    const [hasStories, setHasStories] = useState(false);
    const [showFollowCheck, setShowFollowCheck] = useState(false);
    const [sharedPosts, setSharedPosts] = useState<Record<string, Post>>({});
    const [otherUserPlacesTraveled, setOtherUserPlacesTraveled] = useState<string[] | undefined>(undefined);
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const cameraInputRef = React.useRef<HTMLInputElement>(null);
    const documentInputRef = React.useRef<HTMLInputElement>(null);
    const [attachSheetOpen, setAttachSheetOpen] = useState(false);
    const listRef = React.useRef<HTMLDivElement>(null);

    // Context menu state
    const [contextMenu, setContextMenu] = useState<{
        message: MessageUI | null;
        x: number;
        y: number;
    } | null>(null);
    const longPressTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    // Sticker picker state (when opened from long-press "Add sticker", we capture this message as screenshot and put sticker on it)
    const [showStickerPicker, setShowStickerPicker] = useState(false);
    const [messageForSticker, setMessageForSticker] = useState<MessageUI | null>(null);
    const messageForStickerRef = React.useRef<MessageUI | null>(null);
    
    // Message reactions state (messageId -> { emoji: string, users: string[] }[])
    const [messageReactions, setMessageReactions] = useState<Record<string, { emoji: string; users: string[] }[]>>({});
    React.useEffect(() => {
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
    // Sticker reaction animation: pop big then fly to card
    const [stickerReactionAnimation, setStickerReactionAnimation] = useState<{
        messageId: string;
        emoji: string;
        phase: 'pop' | 'fly';
        targetRect?: { left: number; top: number; width: number; height: number };
    } | null>(null);
    
    // Reply state
    const [replyingTo, setReplyingTo] = useState<MessageUI | null>(null);
    
    // Forward state
    const [forwardingMessage, setForwardingMessage] = useState<MessageUI | null>(null);
    const [availableConversations, setAvailableConversations] = useState<Array<{ otherHandle: string; lastMessage?: ChatMessage }>>([]);
    
    // Translation state
    const [translatedMessages, setTranslatedMessages] = useState<Record<string, string>>({});
    
    // Report state
    const [reportingMessage, setReportingMessage] = useState<MessageUI | null>(null);
    const [reportReason, setReportReason] = useState<string>('');
    
    // Chat info modal state
    const [showChatInfo, setShowChatInfo] = useState(false);
    const [chatInfoAlert, setChatInfoAlert] = useState<{
        title: string;
        message?: string;
        icon?: 'success' | 'alert' | 'info';
        showIcon?: boolean;
        confirmButtonText?: string;
        cancelButtonText?: string;
        showCancelButton?: boolean;
        onConfirm?: () => void;
    } | null>(null);
    const [isMuted, setIsMuted] = useState(false);
    const [isBlocked, setIsBlocked] = useState(false);
    /** Sent bubble: passport sea glass or brass (persisted). */
    const [dmSentStyle, setDmSentStyle] = useState<DmSentBubbleStyle>(() => getDmSentBubblePreference());
    const sentGradient = dmSentBubbleGradient(dmSentStyle);
    const sentColor = dmSentBubbleColor(dmSentStyle);
    const [otherUserLastActiveAt, setOtherUserLastActiveAt] = useState<string | number | null>(null);
    const [presenceNow, setPresenceNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setPresenceNow(Date.now()), 30000);
        return () => window.clearInterval(id);
    }, []);
    const dmPresenceLabel = isGroupThread ? 'Group chat' : formatDmPresenceLabel(otherUserLastActiveAt, presenceNow);
    
    // Edit state
    const [editingMessage, setEditingMessage] = useState<MessageUI | null>(null);
    
    // Typing indicator
    const [isTyping, setIsTyping] = useState(false);
    
    // Voice message state
    const [isRecording, setIsRecording] = useState(false);
    const [recordingTime, setRecordingTime] = useState(0);
    const [recordingGestureHint, setRecordingGestureHint] = useState<'none' | 'cancel'>('none');
    const [voiceDraft, setVoiceDraft] = useState<{
        audioUrl: string;
        durationSeconds: number;
        segments?: Array<{ audioUrl: string; durationSeconds: number }>;
        canContinue?: boolean;
    } | null>(null);
    const [isPlayingVoiceDraft, setIsPlayingVoiceDraft] = useState(false);
    const [voiceDraftPlaySeconds, setVoiceDraftPlaySeconds] = useState(0);
    const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
    const audioChunksRef = React.useRef<Blob[]>([]);
    const recordingTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
    const recordingTimeRef = React.useRef(0);
    const discardRecordingRef = React.useRef(false);
    const recordingStreamRef = React.useRef<MediaStream | null>(null);
    const voiceDraftAudioRef = React.useRef<HTMLAudioElement | null>(null);
    const recorderSessionActiveRef = React.useRef(false);
    const voiceDraftPreviewUrlRef = React.useRef<string | null>(null);
    const micPointerStartRef = React.useRef({ x: 0, y: 0, at: 0, wasRecording: false });
    const isRecordingRef = React.useRef(false);
    const recordingGestureHintRef = React.useRef<'none' | 'cancel'>('none');
    const voiceDraftRef = React.useRef<typeof voiceDraft>(null);
    const micCaptureRef = React.useRef<HTMLButtonElement | null>(null);
    const sendAfterFinalizeRef = React.useRef(false);
    const previewFinalizeRef = React.useRef(false);
    const webVoiceSegmentsRef = React.useRef<Array<{ audioUrl: string; durationSeconds: number }>>([]);
    
    // Vanish mode state
    const [vanishMode, setVanishMode] = useState(false);
    
    // Image compose: after picking an image, user can add caption before sending
    const [imageCompose, setImageCompose] = useState<{ imageUrl: string; caption: string; file: File; previewUrl?: string } | null>(null);
    const [imageComposeSending, setImageComposeSending] = useState(false);
    const imageComposeSendingRef = React.useRef(false);
    const [dmCameraMode, setDmCameraMode] = useState<CameraCaptureMode | null>(null);
    // Scenes modal: tap shared post in DM to open fullscreen, close returns to DM
    const [scenesOpen, setScenesOpen] = useState(false);
    const [selectedPostForScenes, setSelectedPostForScenes] = useState<Post | null>(null);
    const [inviteMemberOpen, setInviteMemberOpen] = useState(false);
    const [compactPhone, setCompactPhone] = useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth <= 390 : false));
    const threadCardMaxWidth = 'min(200px, 78%)';
    const [groupDisplayName, setGroupDisplayName] = useState<string>('Group');
    const [groupAvatarUrl, setGroupAvatarUrl] = useState<string | undefined>(undefined);

    React.useEffect(() => {
        if (!showChatInfo || !isGroupThread || !groupId) return;
        let cancelled = false;
        setGroupMembersLoading(true);
        void fetchChatGroupMembers(groupId)
            .then((payload) => {
                if (cancelled) return;
                setGroupMembers(payload.items);
                if (payload.name.trim()) setGroupDisplayName(payload.name.trim());
                setCanInviteGroup(payload.is_admin);
                if (payload.creator_id) setGroupCreatorId(payload.creator_id);
                const creatorRow = payload.items.find((m) => m.is_creator);
                const resolvedCreatorHandle =
                    payload.creator_handle?.trim() || creatorRow?.handle?.trim() || null;
                if (resolvedCreatorHandle) setGroupCreatorHandle(resolvedCreatorHandle);
            })
            .catch(() => {
                if (!cancelled) setGroupMembers([]);
            })
            .finally(() => {
                if (!cancelled) setGroupMembersLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [showChatInfo, isGroupThread, groupId]);

    const appendToThread = React.useCallback(
        (payload: Omit<ChatMessage, 'id' | 'timestamp' | 'senderHandle'> & { timestamp?: number }) => {
            if (!user?.handle) throw new Error('Not signed in');
            if (groupId) return appendGroupChatMessage(user.handle, groupId, payload);
            if (!handle) throw new Error('No conversation');
            return appendMessage(user.handle, handle, payload);
        },
        [user?.handle, handle, groupId],
    );

    useEffect(() => {
        const onResize = () => setCompactPhone(typeof window !== 'undefined' ? window.innerWidth <= 390 : false);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const openScenesForPost = (post: Post) => {
        setSelectedPostForScenes(post);
        setScenesOpen(true);
    };
    const openScenesForPostId = (postId: string) => {
        getPostById(postId, user?.id).then(post => {
            if (post) {
                setSharedPosts(prev => ({ ...prev, [postId]: post }));
                setSelectedPostForScenes(post);
                setScenesOpen(true);
            } else {
                showToast?.('Could not load post');
            }
        }).catch(() => showToast?.('Could not load post'));
    };
    
    const formatVoiceDuration = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    const stopVoiceDraftPlayback = React.useCallback(() => {
        const audio = voiceDraftAudioRef.current;
        if (audio) {
            audio.pause();
            audio.currentTime = 0;
            audio.onended = null;
            audio.ontimeupdate = null;
        }
        setIsPlayingVoiceDraft(false);
        setVoiceDraftPlaySeconds(0);
    }, []);

    const revokeVoiceDraftPreviewUrl = () => {
        if (voiceDraftPreviewUrlRef.current) {
            URL.revokeObjectURL(voiceDraftPreviewUrlRef.current);
            voiceDraftPreviewUrlRef.current = null;
        }
    };

    const buildVoiceDraftPreview = React.useCallback(() => {
        if (!audioChunksRef.current.length) return null;
        revokeVoiceDraftPreviewUrl();
        const previewBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const previewUrl = URL.createObjectURL(previewBlob);
        voiceDraftPreviewUrlRef.current = previewUrl;
        return previewUrl;
    }, []);

    React.useEffect(() => {
        isRecordingRef.current = isRecording;
    }, [isRecording]);

    React.useEffect(() => {
        recordingGestureHintRef.current = recordingGestureHint;
    }, [recordingGestureHint]);

    React.useEffect(() => {
        voiceDraftRef.current = voiceDraft;
    }, [voiceDraft]);

    const clearRecordingTimer = () => {
        if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
        }
    };

    const stopRecordingStream = () => {
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
    };

    const resetVoiceCaptureState = () => {
        setIsRecording(false);
        setRecordingTime(0);
        recordingTimeRef.current = 0;
        setRecordingGestureHint('none');
        recorderSessionActiveRef.current = false;
    };

    // Start voice recording
    const handleStartRecording = async (appendSegment = false) => {
        if (voiceDraftRef.current && !appendSegment) return false;
        try {
            if (!window.isSecureContext) {
                showToast?.('Microphone requires HTTPS (or localhost).');
                return false;
            }
            if (!navigator.mediaDevices?.getUserMedia) {
                showToast?.('Microphone is not supported in this browser.');
                return false;
            }
            if (typeof MediaRecorder === 'undefined') {
                showToast?.('Voice recording is not supported on this browser/device.');
                return false;
            }

            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            recordingStreamRef.current = stream;
            discardRecordingRef.current = false;
            const preferredMimeType =
                MediaRecorder.isTypeSupported?.('audio/webm;codecs=opus')
                    ? 'audio/webm;codecs=opus'
                    : MediaRecorder.isTypeSupported?.('audio/webm')
                        ? 'audio/webm'
                        : '';
            const mediaRecorder = preferredMimeType
                ? new MediaRecorder(stream, { mimeType: preferredMimeType })
                : new MediaRecorder(stream);
            mediaRecorderRef.current = mediaRecorder;
            audioChunksRef.current = [];
            recorderSessionActiveRef.current = true;
            
            mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };
            
            mediaRecorder.onstop = async () => {
                const capturedDuration = recordingTimeRef.current;
                clearRecordingTimer();
                resetVoiceCaptureState();
                stopRecordingStream();

                if (discardRecordingRef.current) {
                    audioChunksRef.current = [];
                    revokeVoiceDraftPreviewUrl();
                    return;
                }

                const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                audioChunksRef.current = [];
                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64Audio = reader.result as string;
                    if (!base64Audio) return;
                    revokeVoiceDraftPreviewUrl();
                    stopVoiceDraftPlayback();
                    if (sendAfterFinalizeRef.current && user?.handle && (handle || groupId)) {
                        sendAfterFinalizeRef.current = false;
                        void appendToThread({ audioUrl: base64Audio })
                            .then(() => scrollToBottom())
                            .catch(() => showToast?.('Could not send voice message in this chat'));
                        webVoiceSegmentsRef.current = [];
                        return;
                    }
                    if (previewFinalizeRef.current) {
                        previewFinalizeRef.current = false;
                        const segment = {
                            audioUrl: base64Audio,
                            durationSeconds: Math.max(1, capturedDuration),
                        };
                        const segments = [...webVoiceSegmentsRef.current, segment];
                        webVoiceSegmentsRef.current = segments;
                        setVoiceDraft({
                            audioUrl: base64Audio,
                            durationSeconds: segments.reduce((sum, s) => sum + s.durationSeconds, 0),
                            segments,
                            canContinue: true,
                        });
                        return;
                    }
                    setVoiceDraft({
                        audioUrl: base64Audio,
                        durationSeconds: Math.max(1, capturedDuration),
                    });
                };
                reader.readAsDataURL(audioBlob);
            };
            
            mediaRecorder.start(250);
            setIsRecording(true);
            setRecordingTime(0);
            recordingTimeRef.current = 0;
            
            // Start timer
            recordingTimerRef.current = setInterval(() => {
                recordingTimeRef.current += 1;
                setRecordingTime(recordingTimeRef.current);
            }, 1000);
            return true;
        } catch (error) {
            console.error('Error starting recording:', error);
            resetVoiceCaptureState();
            stopRecordingStream();
            const err = error as { name?: string; message?: string };
            if (err?.name === 'NotAllowedError') {
                showToast?.('Microphone permission denied. Please allow mic access in browser settings.');
            } else if (err?.name === 'NotFoundError') {
                showToast?.('No microphone detected on this device.');
            } else {
                showToast?.('Failed to start recording. Please check microphone permissions.');
            }
            return false;
        }
    };
    
    const handleFinishRecording = () => {
        if (!mediaRecorderRef.current || !isRecordingRef.current) return;
        previewFinalizeRef.current = true;
        discardRecordingRef.current = false;
        if (mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
    };

    const handleCancelRecording = () => {
        if (!mediaRecorderRef.current || !recorderSessionActiveRef.current) {
            revokeVoiceDraftPreviewUrl();
            resetVoiceCaptureState();
            webVoiceSegmentsRef.current = [];
            setVoiceDraft(null);
            return;
        }
        discardRecordingRef.current = true;
        if (mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
        clearRecordingTimer();
        audioChunksRef.current = [];
        revokeVoiceDraftPreviewUrl();
        resetVoiceCaptureState();
        webVoiceSegmentsRef.current = [];
        setVoiceDraft(null);
        stopRecordingStream();
    };

    const continueVoiceRecording = () => {
        if (!voiceDraft?.canContinue || recorderSessionActiveRef.current) return;
        try {
            stopVoiceDraftPlayback();
            revokeVoiceDraftPreviewUrl();
            setVoiceDraft(null);
            void handleStartRecording(true).then((started) => {
                if (!started) return;
            });
        } catch {
            showToast?.('Could not continue voice recording.');
        }
    };

    const discardVoiceDraft = () => {
        stopVoiceDraftPlayback();
        if (recorderSessionActiveRef.current) {
            handleCancelRecording();
            return;
        }
        revokeVoiceDraftPreviewUrl();
        webVoiceSegmentsRef.current = [];
        setVoiceDraft(null);
    };

    const mergeWebVoiceSegments = async (segments: Array<{ audioUrl: string }>) => {
        if (segments.length <= 1) return segments[0]?.audioUrl ?? null;
        const blobs = await Promise.all(
            segments.map(async (segment) => {
                const res = await fetch(segment.audioUrl);
                return res.blob();
            }),
        );
        const merged = new Blob(blobs, { type: blobs[0]?.type || 'audio/webm' });
        return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = () => reject(new Error('Could not merge voice segments'));
            reader.readAsDataURL(merged);
        });
    };

    const sendVoiceDraft = async () => {
        if (!voiceDraft || !user?.handle || (!handle && !groupId)) return;
        try {
            const segments = voiceDraft.segments?.length
                ? voiceDraft.segments
                : [{ audioUrl: voiceDraft.audioUrl, durationSeconds: voiceDraft.durationSeconds }];
            const audioUrl = await mergeWebVoiceSegments(segments);
            if (!audioUrl) {
                showToast?.('Could not prepare voice message');
                return;
            }
            await appendToThread({ audioUrl });
            revokeVoiceDraftPreviewUrl();
            webVoiceSegmentsRef.current = [];
            setVoiceDraft(null);
            setVoiceDraftPlaySeconds(0);
            scrollToBottom();
        } catch {
            showToast?.('Could not send voice message in this chat');
        }
    };

    const seekVoiceDraftPlayback = (seconds: number) => {
        if (!voiceDraft?.audioUrl) return;
        const clamped = Math.max(0, Math.min(voiceDraft.durationSeconds, seconds));
        setVoiceDraftPlaySeconds(clamped);
        const audio = voiceDraftAudioRef.current;
        if (audio) {
            audio.currentTime = clamped;
        }
    };

    const toggleVoiceDraftPlayback = async () => {
        if (!voiceDraft?.audioUrl) return;
        if (isPlayingVoiceDraft) {
            stopVoiceDraftPlayback();
            return;
        }
        try {
            const segments = voiceDraft.segments?.length
                ? voiceDraft.segments
                : [{ audioUrl: voiceDraft.audioUrl, durationSeconds: voiceDraft.durationSeconds }];
            const playbackUrl =
                segments.length > 1 ? await mergeWebVoiceSegments(segments) : voiceDraft.audioUrl;
            if (!playbackUrl) {
                showToast?.('Could not preview voice message');
                return;
            }
            const audio = new Audio(playbackUrl);
            voiceDraftAudioRef.current = audio;
            audio.currentTime = voiceDraftPlaySeconds;
            audio.onended = () => {
                stopVoiceDraftPlayback();
            };
            audio.ontimeupdate = () => {
                setVoiceDraftPlaySeconds(Math.floor(audio.currentTime));
            };
            await audio.play();
            setIsPlayingVoiceDraft(true);
        } catch (error) {
            console.error('Voice preview playback failed:', error);
            showToast?.('Could not preview voice message');
        }
    };

    const handleMicPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (voiceDraftRef.current) return;
        const wasRecording = isRecordingRef.current;
        micPointerStartRef.current = {
            x: event.clientX,
            y: event.clientY,
            at: Date.now(),
            wasRecording,
        };
        setRecordingGestureHint('none');
        event.currentTarget.setPointerCapture(event.pointerId);
        if (!wasRecording) {
            void handleStartRecording();
        }
    };

    const handleMicPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (!isRecordingRef.current) return;
        const dx = event.clientX - micPointerStartRef.current.x;
        if (dx < -72) {
            setRecordingGestureHint('cancel');
        } else {
            setRecordingGestureHint('none');
        }
    };

    const handleMicPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        const { at, wasRecording } = micPointerStartRef.current;
        const heldMs = Date.now() - at;
        const hint = recordingGestureHintRef.current;
        if (hint === 'cancel') {
            handleCancelRecording();
            setRecordingGestureHint('none');
            return;
        }
        if (!isRecordingRef.current) {
            setRecordingGestureHint('none');
            return;
        }
        if (heldMs >= 400) {
            handleFinishRecording();
        } else if (wasRecording) {
            handleFinishRecording();
        }
        setRecordingGestureHint('none');
    };

    React.useEffect(() => {
        return () => {
            clearRecordingTimer();
            stopRecordingStream();
            stopVoiceDraftPlayback();
            revokeVoiceDraftPreviewUrl();
        };
    }, [stopVoiceDraftPlayback]);

    const scrollToBottom = React.useCallback(() => {
        const el = listRef.current;
        if (!el) return;

        // Multiple attempts to ensure scroll happens
        const scroll = () => {
            if (el) {
                el.scrollTop = el.scrollHeight;
            }
        };

        // Try immediately
        scroll();

        // Try after requestAnimationFrame
        requestAnimationFrame(() => {
            scroll();
            // Try again after a small delay to ensure DOM is fully updated
            setTimeout(() => {
                scroll();
            }, 100);
        });
    }, []);

    // Track the last message ID to detect new messages (more reliable than count)
    const lastMessageIdRef = React.useRef<string | null>(null);
    const lastMessageCountRef = React.useRef<number>(0);
    const lastMessageRef = React.useRef<HTMLDivElement | null>(null);
    const isSendingMessageRef = React.useRef<boolean>(false); // Track if we're currently sending a message

    // Auto-scroll to bottom whenever messages change
    // Use useLayoutEffect for immediate DOM updates
    React.useLayoutEffect(() => {
        if (messages.length > 0 && !loading) {
            const currentCount = messages.length;
            const lastMessage = messages[messages.length - 1];
            const currentLastId = lastMessage?.id || null;

            // Scroll if message count changed OR if the last message ID changed (new message added)
            const countChanged = currentCount !== lastMessageCountRef.current;
            const lastIdChanged = currentLastId !== lastMessageIdRef.current;

            // Skip auto-scroll if we're in the middle of sending our own message (to prevent jerking)
            // Only scroll if it's a new message from someone else, or if we're not currently sending
            const shouldScroll = (countChanged || lastIdChanged) && !isSendingMessageRef.current;

            if (shouldScroll) {
                lastMessageCountRef.current = currentCount;
                lastMessageIdRef.current = currentLastId;

                // Simple, smooth scroll to bottom - single attempt to prevent jerking
                requestAnimationFrame(() => {
                    const el = listRef.current;
                    if (!el) return;

                    const lastMsgEl = lastMessageRef.current;
                    if (lastMsgEl) {
                        // Use scrollIntoView for smooth, reliable scrolling
                        lastMsgEl.scrollIntoView({
                            behavior: 'smooth',
                            block: 'end',
                            inline: 'nearest'
                        });
                    } else {
                        // Fallback to scrollTop if no message element
                        el.scrollTop = el.scrollHeight;
                    }
                });
            }
        }
    }, [messages, loading]);

    // Also use MutationObserver to detect DOM changes and scroll
    React.useEffect(() => {
        const el = listRef.current;
        if (!el) return;

        const observer = new MutationObserver(() => {
            // Skip if we're currently sending a message (to prevent jerking)
            if (isSendingMessageRef.current) return;
            
            // When DOM changes, check if we need to scroll
            const scrollHeight = el.scrollHeight;
            const scrollTop = el.scrollTop;
            const clientHeight = el.clientHeight;
            const maxScroll = scrollHeight - clientHeight;

            // Only auto-scroll if user is already near the bottom (within 100px)
            // This prevents interrupting user scrolling but catches new messages
            const isNearBottom = Math.abs(scrollTop - maxScroll) < 100;

            if (isNearBottom && maxScroll > 0) {
                requestAnimationFrame(() => {
                    el.scrollTop = scrollHeight;
                    // Also try scrollIntoView on last message
                    const lastMsgEl = lastMessageRef.current;
                    if (lastMsgEl) {
                        const inputBar = document.querySelector('.fixed.bottom-0.bg-gray-900');
                        const inputBarHeight = inputBar ? inputBar.getBoundingClientRect().height : 80;
                        requestAnimationFrame(() => {
                            const lastMsgRect = lastMsgEl.getBoundingClientRect();
                            const viewportHeight = window.innerHeight;
                            const inputBarTop = viewportHeight - inputBarHeight;

                            // Calculate exact scroll position to place message above input bar
                            const containerRect = el.getBoundingClientRect();

                            // Calculate message position relative to container
                            const messageTopRelative = lastMsgRect.top - containerRect.top + el.scrollTop;
                            const messageBottomRelative = messageTopRelative + lastMsgRect.height;

                            // Calculate visible container height (above input bar)
                            const visibleContainerHeight = inputBarTop - containerRect.top;
                            const padding = 150; // Extra padding above input bar to ensure full visibility (increased significantly)
                            const targetMessageBottom = visibleContainerHeight - padding;

                            // Calculate the exact scroll position needed
                            const targetScrollTop = messageBottomRelative - targetMessageBottom;

                            // Always scroll to ensure message is visible above footer
                            // Force scroll using multiple methods
                            el.scrollTop = targetScrollTop;
                            el.scrollTo({ top: targetScrollTop, behavior: 'instant' });

                            // Also try after a frame to ensure it sticks
                            requestAnimationFrame(() => {
                                el.scrollTop = targetScrollTop;
                                el.scrollTo({ top: targetScrollTop, behavior: 'instant' });
                            });

                            if (targetScrollTop > el.scrollTop) {

                                // Double-check after a delay and make a final adjustment if needed
                                setTimeout(() => {
                                    const finalMsgRect = lastMsgEl.getBoundingClientRect();
                                    const finalContainerRect = el.getBoundingClientRect();
                                    const finalInputBar = document.querySelector('.fixed.bottom-0.bg-gray-900');
                                    const finalInputBarHeight = finalInputBar ? finalInputBar.getBoundingClientRect().height : inputBarHeight;
                                    const finalInputBarTop = window.innerHeight - finalInputBarHeight;
                                    const finalVisibleContainerHeight = finalInputBarTop - finalContainerRect.top;
                                    const finalPadding = 180; // Extra padding for final adjustment to ensure full visibility (increased significantly)
                                    const finalTargetMessageBottom = finalVisibleContainerHeight - finalPadding;

                                    const finalMessageTopRelative = finalMsgRect.top - finalContainerRect.top + el.scrollTop;
                                    const finalMessageBottomRelative = finalMessageTopRelative + finalMsgRect.height;

                                    if (finalMessageBottomRelative > el.scrollTop + finalTargetMessageBottom) {
                                        const finalTargetScrollTop = finalMessageBottomRelative - finalTargetMessageBottom;

                                        // Force scroll using multiple methods
                                        el.scrollTop = finalTargetScrollTop;
                                        el.scrollTo({ top: finalTargetScrollTop, behavior: 'instant' });

                                        // Verify and retry if needed
                                        requestAnimationFrame(() => {
                                            if (Math.abs(el.scrollTop - finalTargetScrollTop) > 1) {
                                                el.scrollTop = finalTargetScrollTop;
                                                el.scrollTo({ top: finalTargetScrollTop, behavior: 'instant' });
                                            }
                                        });
                                    }
                                }, 150);
                            }
                        });
                    }
                });
            }
        });

        observer.observe(el, {
            childList: true,
            subtree: true,
            attributes: false,
            characterData: false
        });

        return () => observer.disconnect();
    }, []);

    React.useEffect(() => {
        async function loadAvatar() {
            if (!handle) return;

            // Get avatar using getAvatarForHandle function
            const avatarUrl = getAvatarForHandle(handle);
            if (avatarUrl) {
                setOtherUserAvatar(avatarUrl);
            } else {
                // If no avatar found, try fetching from API
                try {
                    if (user?.id) {
                        const { fetchUserProfile } = await import('../api/client');
                        const profile = await fetchUserProfile(handle, user.id);
                        if (profile && (profile.avatar_url || profile.avatarUrl)) {
                            setOtherUserAvatar(profile.avatar_url || profile.avatarUrl);
                        }
                        const acctType = String(
                            (profile as any)?.account_type || (profile as any)?.accountType || '',
                        ).trim();
                        setOtherUserAccountType(acctType || null);
                        const lastActive = (profile as { last_active_at?: string | null; lastActiveAt?: string | null } | null)?.last_active_at
                            ?? (profile as { lastActiveAt?: string | null } | null)?.lastActiveAt
                            ?? null;
                        setOtherUserLastActiveAt(lastActive);
                    }
                } catch (error) {
                    console.warn(`Failed to fetch avatar for ${handle}:`, error);
                    // Keep undefined to show fallback initial
                }
            }
        }

        loadAvatar();
    }, [handle, user?.id]);

    // Load "places traveled" for the other user so the DM header
    // location icon behaves like the profile page:
    // - If they have explicit places_traveled, use that.
    // - Otherwise, derive places from their bio text.
    // - Otherwise leave the list empty.
    React.useEffect(() => {
        async function loadOtherUserPlaces() {
            if (!handle || !user?.id) {
                setOtherUserPlacesTraveled(undefined);
                return;
            }

            try {
                let places: string[] = [];
                const hasToken = typeof localStorage !== 'undefined' && !!localStorage.getItem('authToken');

                if (hasToken) {
                    try {
                        const profile = await fetchUserProfile(handle, user.id);

                        const acctType = String(
                            (profile as any)?.account_type || (profile as any)?.accountType || '',
                        ).trim();
                        if (acctType) setOtherUserAccountType(acctType);

                        // 1) Try explicit places_traveled / placesTraveled from API
                        const apiPlaces =
                            (profile as any).places_traveled ||
                            (profile as any).placesTraveled;
                        if (Array.isArray(apiPlaces) && apiPlaces.length > 0) {
                            places = apiPlaces;
                        } else if (typeof (profile as any).bio === 'string') {
                            // 2) Derive from bio text (same parsing as profile page)
                            places = parsePlacesFromBio((profile as any).bio);
                        }
                    } catch (error) {
                        console.warn('Failed to fetch profile for places traveled in DMs:', error);
                    }
                }

                setOtherUserPlacesTraveled(places && places.length > 0 ? places : []);
            } catch (error) {
                console.error('Error loading other user places traveled:', error);
                setOtherUserPlacesTraveled([]);
            }
        }

        loadOtherUserPlaces();
    }, [handle, user?.id]);

    // Check for unviewed stories, stories status, and follow status
    React.useEffect(() => {
        async function checkStoriesAndFollow() {
            if (!handle || !user?.handle || !user?.id) return;
            try {
                // Check unviewed stories
                const hasUnviewed = await userHasUnviewedStoriesByHandle(handle);
                setHasUnviewedStories(hasUnviewed);
                
                // Check if user has any stories (viewed or unviewed)
                const hasStoriesActive = await userHasStoriesByHandle(handle);
                setHasStories(hasStoriesActive);
                
                // Check follow status
                const followedUsers = await getFollowedUsers(user.id);
                const following = followedUsers.includes(handle);
                setIsFollowing(following);
                setShowFollowCheck(following);
            } catch (error) {
                console.error('Error checking stories/follow status:', error);
            }
        }

        checkStoriesAndFollow();

        // Listen for stories viewed event
        const handleStoriesViewed = (event: CustomEvent) => {
            if (event.detail?.userHandle === handle) {
                setHasUnviewedStories(false);
            }
        };

        window.addEventListener('storiesViewed', handleStoriesViewed as EventListener);

        return () => {
            window.removeEventListener('storiesViewed', handleStoriesViewed as EventListener);
        };
    }, [handle, user?.handle, user?.id]);

    // Show the follow checkmark briefly after following, then hide it
    React.useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        if (user?.handle && handle && handle !== user.handle && isFollowing) {
            setShowFollowCheck(true);
            timer = setTimeout(() => {
                setShowFollowCheck(false);
            }, 2500);
        } else {
            setShowFollowCheck(false);
        }

        return () => {
            if (timer) clearTimeout(timer);
        };
    }, [isFollowing, handle, user?.handle]);

    // Check if conversation is muted
    React.useEffect(() => {
        async function checkMuted() {
            if (!handle || !user?.handle) return;
            try {
                const muted = await isConversationMuted(user.handle, handle);
                setIsMuted(muted);
            } catch (error) {
                console.error('Error checking muted status:', error);
            }
        }

        checkMuted();
    }, [handle, user?.handle]);

    // Check if conversation user is blocked
    React.useEffect(() => {
        async function checkBlocked() {
            if (!handle || !user?.handle) return;
            try {
                const blocked = await isUserBlocked(user.handle, handle);
                setIsBlocked(blocked);
            } catch (error) {
                console.error('Error checking blocked status:', error);
            }
        }
        checkBlocked();
    }, [handle, user?.handle]);

    // Listen to Socket.IO events (connection is handled globally in Auth context)
    React.useEffect(() => {
        const socket = getSocket();
        if (socket) {
            // Listen for conversation updates via Socket.IO
            const handleConversationUpdate = (data: any) => {
                if (groupId) {
                    const gid = data.chat_group_id ?? data.chatGroupId;
                    if (String(gid || '') !== String(groupId)) return;
                } else {
                    const participants: string[] = data.participants || [];
                    if (!participants.includes(user?.handle || '') || !participants.includes(handle || '')) return;
                }
                window.dispatchEvent(new CustomEvent('conversationUpdated', { detail: data }));
            };
            
            const handleInboxUnreadChanged = (data: any) => {
                window.dispatchEvent(new CustomEvent('inboxUnreadChanged', { detail: data }));
            };
            
            socket.on('conversationUpdated', handleConversationUpdate);
            socket.on('inboxUnreadChanged', handleInboxUnreadChanged);
            
            return () => {
                socket.off('conversationUpdated', handleConversationUpdate);
                socket.off('inboxUnreadChanged', handleInboxUnreadChanged);
            };
        }
    }, [user?.handle, handle, groupId]);

    // Load conversation from API
    React.useEffect(() => {
        if (!user?.handle) return;
        setThreadCursor(null);
        setThreadHasMore(false);
        setLoadingOlderMessages(false);

        if (groupId) {
            setLoading(true);
            fetchGroupThreadMessagesPage(groupId, null, 50)
                .then(({ groupName, groupAvatarUrl, groupCreatorId: pageCreatorId, groupCreatorHandle: pageCreatorHandle, items, nextCursor, hasMore }) => {
                    if (DEBUG_MESSAGE_PAGING) {
                        console.info('[Messages][group][initial-page]', {
                            groupId,
                            count: items.length,
                            nextCursor,
                            hasMore,
                        });
                    }
                    setGroupDisplayName(groupName);
                    setGroupAvatarUrl(groupAvatarUrl || undefined);
                    if (pageCreatorId) setGroupCreatorId(pageCreatorId);
                    if (pageCreatorHandle) setGroupCreatorHandle(pageCreatorHandle);
                    const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
                    const mapped: MessageUI[] = sorted.map((m) => ({
                        ...m,
                        isFromMe: m.senderHandle === user.handle,
                        senderAvatar:
                            m.senderHandle === user.handle
                                ? (user.avatarUrl || getAvatarForHandle(user.handle))
                                : getAvatarForHandle(m.senderHandle),
                        replyTo: m.replyTo,
                    }));
                    setMessages(mapped);
                    setThreadCursor(nextCursor);
                    setThreadHasMore(hasMore);
                    setLoading(false);
                    lastMessageCountRef.current = mapped.length;
                    lastMessageIdRef.current = mapped.length > 0 ? mapped[mapped.length - 1].id : null;
                    setTimeout(scrollToBottom, 0);
                    markGroupConversationReadById(groupId, user?.handle).catch(() => {});
                    const urls = Array.from(new Set(mapped.map((m) => m.imageUrl).filter(Boolean) as string[]));
                    Promise.all(urls.map(async (u) => [u, await isStoryMediaActive(u)] as const)).then((entries) =>
                        setStoryActiveByUrl(Object.fromEntries(entries)),
                    );
                    const postIds = new Set<string>();
                    mapped.forEach((msg) => {
                        if (msg.postId) postIds.add(msg.postId);
                        else if (msg.text) {
                            const pid = extractPostId(msg.text);
                            if (pid) postIds.add(pid);
                        }
                    });
                    Promise.all(
                        Array.from(postIds).map(async (postId) => {
                            try {
                                const post = await getPostById(postId, user?.id);
                                if (post) setSharedPosts((prev) => ({ ...prev, [postId]: post }));
                            } catch {
                                /* ignore */
                            }
                        }),
                    );
                })
                .catch(() => setLoading(false));

            const onUpdateGroup = (e: any) => {
                const detailGid = e.detail?.chat_group_id ?? e.detail?.chatGroupId;
                if (String(detailGid || '') !== String(groupId)) return;
                const newMessage = e.detail?.message;
                if (newMessage && newMessage.senderHandle === user?.handle) {
                    setMessages((prev) => {
                        const idx = prev.findIndex((m) => m.id === newMessage.id);
                        if (idx >= 0) {
                            const next = [...prev];
                            const existing = next[idx];
                            next[idx] = {
                                ...newMessage,
                                isFromMe: true,
                                senderAvatar: user!.avatarUrl || getAvatarForHandle(user!.handle),
                                replyTo: newMessage.replyTo || existing.replyTo,
                                imageUrl: newMessage.imageUrl || existing.imageUrl,
                            };
                            return next;
                        }
                        return [
                            ...prev,
                            {
                                ...newMessage,
                                isFromMe: true,
                                senderAvatar: user!.avatarUrl || getAvatarForHandle(user!.handle),
                                replyTo: newMessage.replyTo,
                            },
                        ].sort((a, b) => a.timestamp - b.timestamp);
                    });
                    return;
                }
                fetchGroupThreadMessagesPage(groupId, null, 50).then(({ groupAvatarUrl, groupCreatorId: pageCreatorId, groupCreatorHandle: pageCreatorHandle, items, nextCursor, hasMore }) => {
                    setGroupAvatarUrl(groupAvatarUrl || undefined);
                    if (pageCreatorId) setGroupCreatorId(pageCreatorId);
                    if (pageCreatorHandle) setGroupCreatorHandle(pageCreatorHandle);
                    const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
                    setMessages((prev) => {
                        const replyToMap = new Map(prev.map((m) => [m.id, m.replyTo]));
                        return sorted.map((m) => ({
                            ...m,
                            isFromMe: m.senderHandle === user.handle,
                            senderAvatar:
                                m.senderHandle === user.handle
                                    ? (user.avatarUrl || getAvatarForHandle(user.handle))
                                    : getAvatarForHandle(m.senderHandle),
                            replyTo: m.replyTo || replyToMap.get(m.id),
                        }));
                    });
                    setThreadCursor(nextCursor);
                    setThreadHasMore(hasMore);
                    setTimeout(scrollToBottom, 80);
                });
            };
            window.addEventListener('conversationUpdated', onUpdateGroup as any);
            return () => window.removeEventListener('conversationUpdated', onUpdateGroup as any);
        }

        if (!handle) return;

        fetchConversationMessagesPage(user.handle, handle, null, 50).then(({ items, nextCursor, hasMore }) => {
            if (DEBUG_MESSAGE_PAGING) {
                console.info('[Messages][dm][initial-page]', {
                    handle,
                    count: items.length,
                    nextCursor,
                    hasMore,
                });
            }
            // Ensure ascending order by timestamp so latest is at the bottom
            const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
            const mapped: MessageUI[] = sorted.map(m => ({
                ...m,
                isFromMe: m.senderHandle === user.handle,
                senderAvatar: m.senderHandle === user.handle ? (user.avatarUrl || getAvatarForHandle(user.handle)) : getAvatarForHandle(handle),
                replyTo: m.replyTo // Preserve replyTo data
            }));
            
            // Debug: Log all messages to see their structure
            console.log('=== LOADED MESSAGES ===');
            mapped.forEach((m, idx) => {
                console.log(`Message ${idx + 1}:`, {
                    id: m.id,
                    sender: m.senderHandle,
                    text: m.text?.substring(0, 50),
                    postId: m.postId || 'NO POST ID',
                    commentId: m.commentId || 'NO COMMENT ID',
                    commentText: m.commentText || 'NO COMMENT TEXT',
                    isSystemMessage: m.isSystemMessage,
                    hasImage: !!m.imageUrl
                });
            });
            console.log('=== END LOADED MESSAGES ===');
            
            setMessages(mapped);
            setThreadCursor(nextCursor);
            setThreadHasMore(hasMore);
            setLoading(false);
            // Initialize refs
            lastMessageCountRef.current = mapped.length;
            lastMessageIdRef.current = mapped.length > 0 ? mapped[mapped.length - 1].id : null;
            // Scroll to bottom after initial load
            setTimeout(scrollToBottom, 0);
            // Mark as read on open
            markConversationRead(user.handle, handle).catch(() => { });
            const urls = Array.from(new Set(mapped.map(m => m.imageUrl).filter(Boolean) as string[]));
            Promise.all(urls.map(async (u) => [u, await isStoryMediaActive(u)] as const))
                .then(entries => setStoryActiveByUrl(Object.fromEntries(entries)));
            
            // Detect and fetch shared posts (from postId field, URLs in text, and comment notifications)
            const postIds = new Set<string>();
            mapped.forEach(msg => {
                // Check postId field first (most reliable)
                if (msg.postId) {
                    console.log('Found postId in message field:', msg.postId, 'commentText:', msg.commentText);
                    postIds.add(msg.postId);
                }
                // Also check for post URLs in text (fallback)
                else if (msg.text) {
                    const postId = extractPostId(msg.text);
                    if (postId) {
                        console.log('Found post ID in message text:', postId);
                        postIds.add(postId);
                    }
                }
            });
            
            console.log('Fetching posts for IDs:', Array.from(postIds));
            
            // Fetch all detected posts
            Promise.all(Array.from(postIds).map(async (postId) => {
                try {
                    const post = await getPostById(postId, user?.id);
                    if (post) {
                        console.log('Successfully fetched post:', {
                            postId: post.id,
                            userHandle: post.userHandle,
                            hasText: !!post.text,
                            text: post.text?.substring(0, 50),
                            hasMediaUrl: !!post.mediaUrl,
                            mediaUrl: post.mediaUrl,
                            hasMediaItems: !!(post.mediaItems && post.mediaItems.length > 0),
                            mediaItemsCount: post.mediaItems?.length || 0,
                            hasTextStyle: !!post.textStyle,
                            textStyle: post.textStyle
                        });
                        setSharedPosts(prev => ({ ...prev, [postId]: post }));
                    } else {
                        console.warn('Post not found:', postId);
                    }
                } catch (error) {
                    console.error('Failed to fetch shared post:', postId, error);
                }
            }));
        });

        // Live updates
        const onUpdate = (e: any) => {
            const participants: string[] = e.detail?.participants || [];
            if (!participants.includes(user?.handle || '') || !participants.includes(handle || '')) return;

            if (e.detail?.type === 'messagesRead') {
                const reader = String(e.detail.readerHandle ?? e.detail.reader_handle ?? '');
                if (reader && reader !== user?.handle) {
                    setMessages((prev) =>
                        prev.map((m) =>
                            (m.isFromMe || m.senderHandle === user?.handle) && !m.read
                                ? { ...m, read: true }
                                : m,
                        ),
                    );
                }
                return;
            }

            const newMessage = e.detail?.message;
            const isOurMessage = newMessage && newMessage.senderHandle === user?.handle;

            // If it's our own message, we already have it optimistically - just update it if needed
            if (isOurMessage) {
                setMessages(prev => {
                    // Check if message already exists (by ID or by matching temp message)
                    // For images, also match by imageUrl and timestamp
                    const existingIndex = prev.findIndex(m => {
                        if (m.id === newMessage.id) return true;
                        if (m.id.startsWith('temp-') && Math.abs(m.timestamp - newMessage.timestamp) < 2000) {
                            // Match temp messages by timestamp and content
                            if (newMessage.imageUrl && m.imageUrl) {
                                // For images, match by imageUrl (data URLs will be different, so just check both have images)
                                return true;
                            }
                            if (newMessage.text && m.text && m.text === newMessage.text) {
                                return true;
                            }
                            return true; // Match by timestamp alone if close enough
                        }
                        return false;
                    });
                    
                    if (existingIndex >= 0) {
                        // Update existing message without full reload
                        const updated = [...prev];
                        const existing = updated[existingIndex];
                        updated[existingIndex] = {
                            ...newMessage,
                            isFromMe: true,
                            senderAvatar: user!.avatarUrl || getAvatarForHandle(user!.handle),
                            replyTo: newMessage.replyTo || existing.replyTo, // Preserve replyTo
                            imageUrl: newMessage.imageUrl || existing.imageUrl // Preserve imageUrl if new one doesn't have it
                        };
                        // Clear sending flag after a short delay to allow DOM to settle
                        setTimeout(() => {
                            isSendingMessageRef.current = false;
                        }, 200);
                        return updated;
                    }
                    // If not found, check if we already have a message with the same content to avoid duplicates
                    const duplicateIndex = prev.findIndex(m => 
                        m.isFromMe && 
                        Math.abs(m.timestamp - newMessage.timestamp) < 2000 &&
                        ((newMessage.imageUrl && m.imageUrl) || (newMessage.text && m.text && m.text === newMessage.text))
                    );
                    
                    if (duplicateIndex >= 0) {
                        // Update the duplicate instead of adding a new one
                        const updated = [...prev];
                        updated[duplicateIndex] = {
                            ...newMessage,
                            isFromMe: true,
                            senderAvatar: user!.avatarUrl || getAvatarForHandle(user!.handle),
                            replyTo: newMessage.replyTo
                        };
                        setTimeout(() => {
                            isSendingMessageRef.current = false;
                        }, 200);
                        return updated;
                    }
                    
                    // If not found and no duplicate, add it
                    const result = [...prev, {
                        ...newMessage,
                        isFromMe: true,
                        senderAvatar: user!.avatarUrl || getAvatarForHandle(user!.handle),
                        replyTo: newMessage.replyTo
                    }].sort((a, b) => a.timestamp - b.timestamp);
                    // Clear sending flag after a short delay to allow DOM to settle
                    setTimeout(() => {
                        isSendingMessageRef.current = false;
                    }, 200);
                    return result;
                });
                return; // Don't do full reload for our own messages
            }

            // For other people's messages, do full reload
            fetchConversationMessagesPage(user!.handle!, handle!, null, 50).then(({ items, nextCursor, hasMore }) => {
                const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
                
                // Preserve replyTo from existing messages in state
                setMessages(prev => {
                    const replyToMap = new Map(prev.map(m => [m.id, m.replyTo]));
                    
                    const mapped: MessageUI[] = sorted.map(m => ({
                        ...m,
                        isFromMe: m.senderHandle === user!.handle,
                        senderAvatar: m.senderHandle === user!.handle ? (user!.avatarUrl || getAvatarForHandle(user!.handle)) : getAvatarForHandle(handle!),
                        replyTo: m.replyTo || replyToMap.get(m.id) // Use API replyTo or preserve from existing state
                    }));

                    // Reset the refs so the useEffect will detect the change
                    lastMessageCountRef.current = 0;
                    lastMessageIdRef.current = null;
                    
                    // Store mapped for use outside (for story media check)
                    (window as any).__lastMappedMessages = mapped;
                    
                    return mapped;
                });
                
                // Get mapped messages for story media check (use a small delay to ensure state is updated)
                setTimeout(() => {
                    const mapped = (window as any).__lastMappedMessages || sorted.map(m => ({
                        ...m,
                        isFromMe: m.senderHandle === user!.handle,
                        senderAvatar: m.senderHandle === user!.handle ? (user!.avatarUrl || getAvatarForHandle(user!.handle)) : getAvatarForHandle(handle!)
                    }));
                    
                    const urls = Array.from(new Set(mapped.map((m: MessageUI) => m.imageUrl).filter(Boolean) as string[]));
                    Promise.all(urls.map(async (u) => [u, await isStoryMediaActive(u)] as const))
                        .then(entries => setStoryActiveByUrl(Object.fromEntries(entries)));
                }, 10);
                
                // Detect and fetch shared posts in new messages (outside setState to avoid blocking)
                setThreadCursor(nextCursor);
                setThreadHasMore(hasMore);
                const postIds = new Set<string>();
                sorted.forEach(msg => {
                    // Check postId field first (most reliable)
                    if (msg.postId) {
                        postIds.add(msg.postId);
                    }
                    // Also check for post URLs in text (fallback)
                    else if (msg.text) {
                        const postId = extractPostId(msg.text);
                        if (postId) {
                            postIds.add(postId);
                        }
                    }
                });
                
                // Fetch all detected posts
                if (postIds.size > 0) {
                    Promise.all(Array.from(postIds).map(async (postId) => {
                        try {
                            const post = await getPostById(postId);
                            if (post) {
                                setSharedPosts(prev => ({ ...prev, [postId]: post }));
                            }
                        } catch (error) {
                            console.error('Failed to fetch shared post:', postId, error);
                        }
                    }));
                }

                // Force scroll after messages are set - try multiple times for reliability
                const forceScrollRealTime = () => {
                    const el = listRef.current;
                    if (!el) return;

                    const scrollHeight = el.scrollHeight;
                    el.scrollTop = scrollHeight;

                    // Also try scrollIntoView on last message
                    const lastMsgEl = lastMessageRef.current;
                    if (lastMsgEl) {
                        const inputBar = document.querySelector('.fixed.bottom-0.bg-gray-900');
                        const inputBarHeight = inputBar ? inputBar.getBoundingClientRect().height : 80;

                        setTimeout(() => {
                            const lastMsgRect = lastMsgEl.getBoundingClientRect();
                            const viewportHeight = window.innerHeight;
                            const inputBarTop = viewportHeight - inputBarHeight;

                            if (lastMsgRect.bottom > inputBarTop) {
                                const adjustment = lastMsgRect.bottom - inputBarTop + 20;
                                el.scrollTop = el.scrollTop + adjustment;
                            }
                        }, 10);
                    }
                };

                // Try multiple times with delays to ensure it works
                setTimeout(forceScrollRealTime, 50);
                setTimeout(forceScrollRealTime, 150);
                setTimeout(forceScrollRealTime, 300);
            });
        };
        window.addEventListener('conversationUpdated', onUpdate as any);
        return () => window.removeEventListener('conversationUpdated', onUpdate as any);
    }, [handle, groupId, user?.handle, scrollToBottom]);

    const handleSend = async () => {
        if (!messageText.trim()) return;
        if (!user?.handle || (!handle && !groupId)) return;

        // Handle editing existing message
        if (editingMessage) {
            if (groupId) {
                showToast('Editing is not available in group chats');
                setEditingMessage(null);
                setMessageText('');
                closeContextMenu();
                return;
            }
            try {
                const updatedMessage = await editMessage(editingMessage.id, messageText, user.handle, handle!);
                if (updatedMessage) {
                    setMessages(prev => prev.map(msg => 
                        msg.id === editingMessage.id
                            ? { ...msg, text: messageText, edited: true }
                            : msg
                    ));
                    showToast('Message edited');
                } else {
                    showToast('Failed to edit message');
                }
            } catch (error) {
                console.error('Error editing message:', error);
                showToast('Failed to edit message');
            }
            setEditingMessage(null);
            setMessageText('');
            closeContextMenu();
            return;
        }

        // Get postId from pendingSharePostId or extract from text
        const postId = pendingSharePostId || extractPostId(messageText);
        
        if (postId && !sharedPosts[postId]) {
            getPostById(postId, user?.id).then(post => {
                if (post) setSharedPosts(prev => ({ ...prev, [postId]: post }));
            }).catch(() => {});
        }

        // Set flag to prevent auto-scroll during message sending
        isSendingMessageRef.current = true;

        // Optimistically add message to state immediately for instant UI update
        const tempMessage: MessageUI = {
            id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            senderHandle: user.handle,
            text: messageText,
            timestamp: Date.now(),
            isFromMe: true,
            senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
            isSystemMessage: false,
            postId: postId || undefined, // Include postId if available
            replyTo: replyingTo ? {
                messageId: replyingTo.id,
                text: replyingTo.text || '',
                senderHandle: replyingTo.senderHandle,
                imageUrl: replyingTo.imageUrl
            } : undefined
        };

        // Add message immediately to state
        setMessages(prev => {
            const sorted = [...prev, tempMessage].sort((a, b) => a.timestamp - b.timestamp);
            return sorted;
        });
        // Store replyTo data before clearing replyingTo state (use shared post thumbnail for screenshot when replying to shared post)
        const replyToData = replyingTo ? (() => {
            const replyPostId = replyingTo.postId || extractPostId(replyingTo.text || '');
            const replyPost = replyPostId ? sharedPosts[replyPostId] : null;
            const thumbnailUrl = replyingTo.imageUrl || replyPost?.mediaUrl;
            const mediaType = replyPost?.mediaType;
            return {
                messageId: replyingTo.id,
                text: replyingTo.text || '',
                senderHandle: replyingTo.senderHandle,
                imageUrl: thumbnailUrl,
                ...(mediaType && { mediaType })
            };
        })() : undefined;
        
        setMessageText('');
        setPendingSharePostId(null); // Clear pending postId
        setReplyingTo(null); // Clear reply state

        // Don't manually scroll - let the useLayoutEffect handle it after flag is cleared
        // This prevents multiple scrolls causing jerking

        // Then send to API - replace temp message with real one to preserve replyTo
        const tempId = tempMessage.id;
        appendToThread({ 
            text: messageText,
            postId: postId || undefined,
            replyTo: replyToData
        }).then((realMessage) => {
            // Update temp message with real one - the onUpdate handler will handle it, but we update here too for immediate feedback
            setMessages(prev => {
                // Remove temp message
                const filtered = prev.filter(m => m.id !== tempId);
                // Check if real message already exists (from conversationUpdated event)
                const existingIndex = filtered.findIndex(m => m.id === realMessage.id);
                
                if (existingIndex >= 0) {
                    // Update existing message to ensure replyTo is preserved
                    const updated = [...filtered];
                    updated[existingIndex] = {
                        ...updated[existingIndex],
                        replyTo: realMessage.replyTo || updated[existingIndex].replyTo
                    };
                    // Clear sending flag after a short delay to allow DOM to settle
                    setTimeout(() => {
                        isSendingMessageRef.current = false;
                    }, 200);
                    return updated;
                } else {
                    // Add new message
                    const newMessage: MessageUI = {
                        ...realMessage,
                        isFromMe: true,
                        senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
                        replyTo: realMessage.replyTo // Preserve replyTo from API
                    };
                    const sorted = [...filtered, newMessage].sort((a, b) => a.timestamp - b.timestamp);
                    // Clear sending flag after a short delay to allow DOM to settle
                    setTimeout(() => {
                        isSendingMessageRef.current = false;
                    }, 200);
                    return sorted;
                }
            });
        }).catch(error => {
            console.error('Error sending message:', error);
            // Clear flag on error too
            isSendingMessageRef.current = false;
        });
    };

    const handleSendSticker = async (sticker: string) => {
        if (!user?.handle || (!handle && !groupId)) return;

        // Use ref first (set synchronously when opening picker) so we don't lose the message to state timing
        const targetMessage = messageForStickerRef.current ?? messageForSticker;
        messageForStickerRef.current = null;
        setShowStickerPicker(false);
        setMessageForSticker(null);

        const sendStickerAsImage = (imageUrl: string) => {
            const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const tempMessage: MessageUI = {
                id: tempId,
                senderHandle: user.handle,
                imageUrl,
                timestamp: Date.now(),
                isFromMe: true,
                senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
                isSystemMessage: false
            };
            setMessages(prev => {
                const sorted = [...prev, tempMessage].sort((a, b) => a.timestamp - b.timestamp);
                return sorted;
            });
            setTimeout(() => scrollToBottom(), 100);
            appendToThread({ imageUrl }).then((realMessage) => {
                setMessages(prev => {
                    const filtered = prev.filter(m => m.id !== tempId);
                    const existingIndex = filtered.findIndex(m => m.id === realMessage.id);
                    if (existingIndex >= 0) {
                        const updated = [...filtered];
                        updated[existingIndex] = {
                            ...realMessage,
                            isFromMe: true,
                            senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
                            imageUrl: realMessage.imageUrl || updated[existingIndex].imageUrl
                        };
                        return updated;
                    }
                    return [...filtered, { ...realMessage, isFromMe: true, senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle), imageUrl: realMessage.imageUrl }].sort((a, b) => a.timestamp - b.timestamp);
                });
            }).catch(() => {});
        };

        // If opened from long-press "Add sticker": add sticker as reaction and run pop → fly-to-card animation
        if (targetMessage) {
            handleAddReaction(targetMessage.id, sticker);
            setStickerReactionAnimation({ messageId: targetMessage.id, emoji: sticker, phase: 'pop' });
            return;
        }

        // Default: send sticker as text (emoji message)
        const tempMessage: MessageUI = {
            id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            senderHandle: user.handle,
            text: sticker,
            timestamp: Date.now(),
            isFromMe: true,
            senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
            isSystemMessage: false
        };
        setMessages(prev => {
            const sorted = [...prev, tempMessage].sort((a, b) => a.timestamp - b.timestamp);
            return sorted;
        });
        setTimeout(() => scrollToBottom(), 100);
        await appendToThread({ text: sticker });
    };

    const captureVideoPoster = (file: File) =>
        new Promise<string>((resolve) => {
            const url = URL.createObjectURL(file);
            const video = document.createElement('video');
            video.preload = 'auto';
            video.muted = true;
            video.playsInline = true;
            const finish = (poster: string) => {
                URL.revokeObjectURL(url);
                resolve(poster);
            };
            video.onloadeddata = () => {
                try {
                    video.currentTime = Math.min(0.1, Number.isFinite(video.duration) ? video.duration / 2 : 0.1);
                } catch {
                    finish('');
                }
            };
            video.onseeked = () => {
                const canvas = document.createElement('canvas');
                canvas.width = video.videoWidth || 320;
                canvas.height = video.videoHeight || 320;
                const context = canvas.getContext('2d');
                if (!context) {
                    finish('');
                    return;
                }
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                finish(canvas.toDataURL('image/jpeg', 0.8));
            };
            video.onerror = () => finish('');
            video.src = url;
        });

    const readVideoDuration = (file: File) =>
        new Promise<number>((resolve) => {
            const url = URL.createObjectURL(file);
            const video = document.createElement('video');
            video.preload = 'metadata';
            const finish = (value: number) => {
                URL.revokeObjectURL(url);
                resolve(value);
            };
            video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : 0);
            video.onerror = () => finish(0);
            video.src = url;
        });

    const stageDmFile = async (file: File, fromCamera: boolean) => {
        const mime = String(file.type || '').toLowerCase();
        const isVideo = mime.startsWith('video/');
        const isImage = mime.startsWith('image/');
        if (fromCamera && isVideo) {
            const duration = await readVideoDuration(file);
            if (duration > 15.4) {
                showToast?.('Camera clips in chat are limited to 15 seconds.');
                return;
            }
        }
        if (!isImage && !isVideo) {
            if (!user?.handle || (!handle && !groupId)) return;
            const tempId = `temp-${Date.now()}-file`;
            try {
                let hosted = '';
                if (isLaravelApiEnabled()) {
                    const upload = await uploadFile(file);
                    hosted = String(upload?.fileUrl || upload?.url || '').trim();
                    if (!/^https?:\/\//i.test(hosted)) throw new Error('Upload did not return a public file URL.');
                }
                const text = hosted ? `📎 ${file.name}\n${hosted}` : `📎 ${file.name}`;
                setMessages((prev) =>
                    [...prev, {
                        id: tempId,
                        senderHandle: user.handle,
                        text,
                        timestamp: Date.now(),
                        isFromMe: true,
                        senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
                        isSystemMessage: false,
                    }].sort((a, b) => a.timestamp - b.timestamp),
                );
                const realMessage = await appendToThread({ text });
                setMessages((prev) => prev.map((message) => (message.id === tempId ? { ...realMessage, isFromMe: true, senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle) } : message)));
            } catch (error) {
                console.error('Error sending file:', error);
                setMessages((prev) => prev.filter((message) => message.id !== tempId));
                showToast?.('Could not send that file. Try again.');
            }
            return;
        }
        if (!user?.handle || (!handle && !groupId)) return;
        const previewUrl = isVideo ? await captureVideoPoster(file) : undefined;
        setImageCompose({ imageUrl: URL.createObjectURL(file), caption: '', file, previewUrl: previewUrl || undefined });
    };

    const openDmCamera = () => {
        setAttachSheetOpen(false);
        setDmCameraMode('photo');
    };

    const acceptDmCameraCapture = (file: File) => {
        setDmCameraMode(null);
        void stageDmFile(file, true);
    };

    const handlePickedDmFile = (e: React.ChangeEvent<HTMLInputElement>, fromCamera: boolean) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        void stageDmFile(file, fromCamera);
    };

    const handleCancelImageCompose = () => {
        if (imageComposeSendingRef.current) return;
        setImageCompose(null);
    };

    const handleSendImageWithCaption = async () => {
        if (!imageCompose || !user?.handle || (!handle && !groupId) || imageComposeSendingRef.current) return;
        const { imageUrl, caption, file } = imageCompose;
        const sendingVideo = file.type.startsWith('video/');
        imageComposeSendingRef.current = true;
        setImageComposeSending(true);

        try {
            let hostedUrl = imageUrl;
            if (isLaravelApiEnabled()) {
                const upload = await uploadFile(file);
                hostedUrl = String(upload?.fileUrl || upload?.url || '').trim();
                if (!/^https?:\/\//i.test(hostedUrl) || hostedUrl.length > 500) {
                    throw new Error('Upload did not return a public image URL.');
                }
            }
            const realMessage = await appendToThread({ imageUrl: hostedUrl, text: caption.trim() || undefined });
            setImageCompose(null);
            setMessages((prev) => {
                const existingIndex = prev.findIndex((message) => message.id === realMessage.id);
                const nextMessage: MessageUI = {
                    ...realMessage,
                    isFromMe: true,
                    senderAvatar: user.avatarUrl || getAvatarForHandle(user.handle),
                    imageUrl: realMessage.imageUrl || hostedUrl,
                };
                if (existingIndex >= 0) {
                    const updated = [...prev];
                    updated[existingIndex] = nextMessage;
                    return updated;
                }
                return [...prev, nextMessage].sort((a, b) => a.timestamp - b.timestamp);
            });
            setTimeout(() => scrollToBottom(), 100);
        } catch (error) {
            console.error('Error sending image:', error);
            showToast?.(sendingVideo ? 'Could not upload this video. Try again.' : 'Could not send this photo. Try again.');
        } finally {
            imageComposeSendingRef.current = false;
            setImageComposeSending(false);
        }
    };

    const formatTimestamp = (ts: number) => {
        const date = new Date(ts);
        const now = new Date();
        const diff = now.getTime() - date.getTime();
        const daysDiff = Math.floor(diff / (1000 * 60 * 60 * 24));

        if (daysDiff === 0) {
            return 'Today ' + date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        } else if (daysDiff === 1) {
            return 'Yesterday ' + date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        } else {
            const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            return days[date.getDay()] + ' ' + date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        }
    };

    // Handle long-press (mobile) and right-click (desktop)
    const handleMessageLongPress = (msg: MessageUI, e: React.MouseEvent | React.TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();

        setContextMenu({
            message: msg,
            x: e.type === 'touchstart' ? (e as React.TouchEvent).touches[0].clientX : (e as React.MouseEvent).clientX,
            y: e.type === 'touchstart' ? (e as React.TouchEvent).touches[0].clientY : (e as React.MouseEvent).clientY
        });
    };

    const handleMessageContextMenu = (msg: MessageUI, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        setContextMenu({
            message: msg,
            x: e.clientX,
            y: e.clientY
        });
    };

    // Swipe gesture state
    const swipeStartRef = React.useRef<{ x: number; y: number; message: MessageUI | null } | null>(null);
    const [swipeOffset, setSwipeOffset] = React.useState(0);
    const [swipingMessageId, setSwipingMessageId] = React.useState<string | null>(null);

    // Handle long-press start and swipe detection
    const handleTouchStart = (msg: MessageUI, e: React.TouchEvent) => {
        const touch = e.touches[0];
        swipeStartRef.current = { x: touch.clientX, y: touch.clientY, message: msg };
        setSwipingMessageId(msg.id);
        
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
        }
        longPressTimerRef.current = setTimeout(() => {
            handleMessageLongPress(msg, e);
        }, 500); // 500ms for long press
    };

    const handleTouchMove = (e: React.TouchEvent) => {
        if (!swipeStartRef.current) return;
        const touch = e.touches[0];
        const deltaX = touch.clientX - swipeStartRef.current.x;
        const deltaY = Math.abs(touch.clientY - swipeStartRef.current.y);
        
        // Only detect horizontal swipe (more horizontal than vertical)
        if (Math.abs(deltaX) > deltaY && deltaX > 0 && !swipeStartRef.current.message?.isFromMe) {
            // Swipe right on received message = reply
            setSwipeOffset(Math.min(deltaX, 100)); // Max 100px swipe
        }
    };

    // Handle long-press end
    const handleTouchEnd = () => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
        
        // Check if swipe was significant enough to trigger reply
        if (swipeStartRef.current && swipeOffset > 50) {
            setReplyingTo(swipeStartRef.current.message);
            setSwipeOffset(0);
        } else {
            setSwipeOffset(0);
        }
        
        setSwipingMessageId(null);
        swipeStartRef.current = null;
    };

    // Close context menu
    const closeContextMenu = () => {
        setContextMenu(null);
    };

    // Handle context menu actions
    const handleReply = () => {
        if (!contextMenu?.message) return;
        setReplyingTo(contextMenu.message);
        closeContextMenu();
    };

    const handleViewStory = () => {
        if (!contextMenu?.message || !contextMenu.message.storyId) return;
        const storyOwner = contextMenu.message.senderHandle || handle;
        navigate('/stories', {
            state: {
                openUserHandle: storyOwner,
                openStoryId: contextMenu.message.storyId,
                fromDmViewStory: true,
            },
        });
        closeContextMenu();
    };

    const handleForward = async () => {
        if (!contextMenu?.message || !user?.handle) return;
        
        // Get list of conversations to forward to
        const { listConversations } = await import('../api/messages');
        const conversations = await listConversations(user.handle);
        
        // Filter out current conversation
        const otherConversations = conversations.filter((conv) => {
            if (conv.kind === 'group') return false;
            if (groupId) return true;
            return conv.otherHandle !== handle;
        });
        
        setAvailableConversations(otherConversations);
        setForwardingMessage(contextMenu.message);
        closeContextMenu();
    };
    
    const handleForwardToConversation = async (targetHandle: string) => {
        if (!forwardingMessage || !user?.handle) return;
        
        try {
            // Forward the message text (and image if present)
            await appendMessage(user.handle, targetHandle, {
                text: forwardingMessage.text ? `Forwarded: ${forwardingMessage.text}` : undefined,
                imageUrl: forwardingMessage.imageUrl,
                audioUrl: forwardingMessage.audioUrl,
            });
            
            showToast('Message forwarded');
            setForwardingMessage(null);
            setAvailableConversations([]);
        } catch (error) {
            console.error('Error forwarding message:', error);
            showToast('Failed to forward message');
        }
    };

    const handleTranslate = async () => {
        if (!contextMenu?.message || !contextMenu.message.text) return;
        
        const messageId = contextMenu.message.id;
        const text = contextMenu.message.text;
        
        // If already translated, toggle it off
        if (translatedMessages[messageId]) {
            setTranslatedMessages(prev => {
                const next = { ...prev };
                delete next[messageId];
                return next;
            });
            closeContextMenu();
            return;
        }
        
        try {
            const translatedText = await translateText(text);
            
            setTranslatedMessages(prev => ({
                ...prev,
                [messageId]: translatedText
            }));
            
            showToast('Message translated');
        } catch (error) {
            console.error('Translation error:', error);
            showToast('Failed to translate message');
        }
        
        closeContextMenu();
    };
    
    const translateText = async (_text: string): Promise<string> => {
        throw new Error('Translation is not available');
    };

    const handleReport = () => {
        if (!contextMenu?.message) return;
        setReportingMessage(contextMenu.message);
        setReportReason('');
        closeContextMenu();
    };
    
    const handleSubmitReport = async () => {
        if (!reportingMessage || !reportReason.trim() || !user?.handle) return;
        
        try {
            // In production, send report to backend API
            // For now, just log and show success message
            console.log('Reporting message:', {
                messageId: reportingMessage.id,
                senderHandle: reportingMessage.senderHandle,
                reason: reportReason,
                reporterHandle: user.handle
            });
            
            // TODO: Call backend API to report message
            // await apiRequest('/api/messages/report', {
            //     method: 'POST',
            //     body: JSON.stringify({
            //         message_id: reportingMessage.id,
            //         reason: reportReason
            //     })
            // });
            
            showToast('Message reported. Thank you for your feedback.');
            setReportingMessage(null);
            setReportReason('');
        } catch (error) {
            console.error('Error reporting message:', error);
            showToast('Failed to report message');
        }
    };

    // Handle adding reaction to message. The other person gets a notification, not a new chat line.
    const handleAddReaction = (messageId: string, emoji: string) => {
        if (!user?.handle) return;
        const previous = messageReactions;
        
        setMessageReactions(prev => {
            const current = prev[messageId] || [];
            const existingReaction = current.find(r => r.emoji === emoji);
            
            if (existingReaction) {
                // Toggle: if user already reacted, remove; otherwise add
                const userIndex = existingReaction.users.indexOf(user.handle);
                if (userIndex > -1) {
                    // Remove user from reaction
                    const updatedUsers = existingReaction.users.filter(u => u !== user.handle);
                    if (updatedUsers.length === 0) {
                        // Remove reaction entirely if no users left
                        return {
                            ...prev,
                            [messageId]: current.filter(r => r.emoji !== emoji)
                        };
                    }
                    return {
                        ...prev,
                        [messageId]: current.map(r => 
                            r.emoji === emoji 
                                ? { ...r, users: updatedUsers }
                                : r
                        )
                    };
                } else {
                    // Add user to reaction
                    return {
                        ...prev,
                        [messageId]: current.map(r => 
                            r.emoji === emoji 
                                ? { ...r, users: [...r.users, user.handle] }
                                : r
                        )
                    };
                }
            } else {
                // Add new reaction
                return {
                    ...prev,
                    [messageId]: [...current, { emoji, users: [user.handle] }]
                };
            }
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
    };

    // Handle cancel reply
    const handleCancelReply = () => {
        setReplyingTo(null);
    };

    // Handle cancel edit
    const handleCancelEdit = () => {
        setEditingMessage(null);
        setMessageText('');
    };

    // Handle edit message
    const handleEditMessage = () => {
        if (!contextMenu?.message) return;
        setEditingMessage(contextMenu.message);
        setMessageText(contextMenu.message.text || '');
        closeContextMenu();
    };

    const messageSheetArmedRef = React.useRef(false);
    React.useEffect(() => {
        if (!contextMenu) {
            messageSheetArmedRef.current = false;
            return;
        }
        messageSheetArmedRef.current = false;
        const id = window.setTimeout(() => {
            messageSheetArmedRef.current = true;
        }, 350);
        return () => window.clearTimeout(id);
    }, [contextMenu]);

    const dismissMessageSheet = () => {
        if (!messageSheetArmedRef.current) return;
        closeContextMenu();
    };

    const reactToOpenMessage = (emoji: string) => {
        if (!contextMenu?.message) return;
        handleAddReaction(contextMenu.message.id, emoji);
        setStickerReactionAnimation({ messageId: contextMenu.message.id, emoji, phase: 'pop' });
        closeContextMenu();
    };

    const handleCopyMessage = async () => {
        const text = contextMenu?.message?.text;
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            closeContextMenu();
            setChatInfoAlert({
                title: 'Copied',
                message: 'Message text copied to clipboard.',
                icon: 'success',
                confirmButtonText: 'OK',
            });
        } catch {
            closeContextMenu();
            showToast('Could not copy message');
        }
    };

    const handleDeleteMessage = () => {
        const msg = contextMenu?.message;
        if (!msg || !user?.handle || !msg.isFromMe) return;
        closeContextMenu();
        setChatInfoAlert({
            title: 'Delete this message?',
            message: 'It will be removed from this chat for both of you.',
            icon: 'alert',
            confirmButtonText: 'Delete',
            cancelButtonText: 'Cancel',
            showCancelButton: true,
            onConfirm: () => {
                const previous = messages;
                setMessages((prev) => prev.filter((m) => m.id !== msg.id));
                void deleteChatMessage(user.handle, msg.id, {
                    otherHandle: handle,
                    chatGroupId: groupId,
                }).catch(() => {
                    setMessages(previous);
                    setChatInfoAlert({
                        title: 'Delete failed',
                        message: 'Could not delete this message right now.',
                        icon: 'alert',
                        confirmButtonText: 'OK',
                    });
                });
            },
        });
    };

    // Sticker reaction animation: after "pop" phase, find reaction pill and switch to "fly" phase
    useEffect(() => {
        if (!stickerReactionAnimation || stickerReactionAnimation.phase !== 'pop') return;
        const timer = setTimeout(() => {
            const candidates = document.querySelectorAll(`[data-reaction-message-id="${stickerReactionAnimation.messageId}"]`);
            const el = Array.from(candidates).find((n) => n.getAttribute('data-reaction-emoji') === stickerReactionAnimation.emoji);
            if (el) {
                const rect = el.getBoundingClientRect();
                setStickerReactionAnimation((prev) => (prev ? { ...prev, phase: 'fly', targetRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } } : null));
            } else {
                setStickerReactionAnimation(null);
            }
        }, 380);
        return () => clearTimeout(timer);
    }, [stickerReactionAnimation?.messageId, stickerReactionAnimation?.emoji, stickerReactionAnimation?.phase]);

    // Sticker reaction animation: after "fly" phase ends, clear overlay
    useEffect(() => {
        if (!stickerReactionAnimation || stickerReactionAnimation.phase !== 'fly') return;
        const timer = setTimeout(() => setStickerReactionAnimation(null), 420);
        return () => clearTimeout(timer);
    }, [stickerReactionAnimation?.phase, stickerReactionAnimation?.messageId]);

    const loadOlderMessages = React.useCallback(async () => {
        if (loadingOlderMessages || !threadHasMore || !threadCursor || !user?.handle) return;
        if (!groupId && !handle) return;
        const listEl = listRef.current;
        const beforeHeight = listEl?.scrollHeight ?? 0;
        setLoadingOlderMessages(true);
        try {
            let olderItems: ChatMessage[] = [];
            let nextCursor: string | null = null;
            let hasMore = false;
            if (groupId) {
                const page = await fetchGroupThreadMessagesPage(groupId, threadCursor, 50);
                olderItems = page.items;
                nextCursor = page.nextCursor;
                hasMore = page.hasMore;
                if (DEBUG_MESSAGE_PAGING) {
                    console.info('[Messages][group][older-page]', {
                        groupId,
                        count: olderItems.length,
                        requestCursor: threadCursor,
                        nextCursor,
                        hasMore,
                    });
                }
            } else if (handle) {
                const page = await fetchConversationMessagesPage(user.handle, handle, threadCursor, 50);
                olderItems = page.items;
                nextCursor = page.nextCursor;
                hasMore = page.hasMore;
                if (DEBUG_MESSAGE_PAGING) {
                    console.info('[Messages][dm][older-page]', {
                        handle,
                        count: olderItems.length,
                        requestCursor: threadCursor,
                        nextCursor,
                        hasMore,
                    });
                }
            }

            if (olderItems.length > 0) {
                setMessages((prev) => {
                    const mappedOlder: MessageUI[] = olderItems.map((m) => ({
                        ...m,
                        isFromMe: m.senderHandle === user.handle,
                        senderAvatar:
                            m.senderHandle === user.handle
                                ? (user.avatarUrl || getAvatarForHandle(user.handle))
                                : getAvatarForHandle(groupId ? m.senderHandle : (handle as string)),
                        replyTo: m.replyTo,
                    }));
                    const seen = new Set(prev.map((m) => m.id));
                    const merged = [...mappedOlder.filter((m) => !seen.has(m.id)), ...prev];
                    return merged.sort((a, b) => a.timestamp - b.timestamp);
                });
                setThreadCursor(nextCursor);
                setThreadHasMore(hasMore);
                setTimeout(() => {
                    if (!listEl) return;
                    const afterHeight = listEl.scrollHeight;
                    const delta = Math.max(0, afterHeight - beforeHeight);
                    listEl.scrollTop = listEl.scrollTop + delta;
                }, 0);
            } else {
                setThreadCursor(nextCursor);
                setThreadHasMore(hasMore);
            }
        } finally {
            setLoadingOlderMessages(false);
        }
    }, [groupId, handle, loadingOlderMessages, threadHasMore, threadCursor, user?.handle, user?.avatarUrl]);

    const handleListScroll = React.useCallback(
        (el: HTMLDivElement) => {
            if (loading || loadingOlderMessages || !threadHasMore || !threadCursor) return;
            if (el.scrollTop <= 120) {
                loadOlderMessages();
            }
        },
        [loadOlderMessages, loading, loadingOlderMessages, threadHasMore, threadCursor],
    );

    if (loading) {
        return (
            <div className="flex h-full min-h-0 items-center justify-center bg-black text-white">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white"></div>
            </div>
        );
    }

    return (
        <div className="h-full min-h-0 bg-black text-white flex flex-col">
            {/* Header */}
            <div className="shrink-0 z-[120] isolate bg-black">
                <div className="relative z-10 flex items-center px-3 py-2.5">
                    <button
                        onClick={() => navigate(-1)}
                        className="flex h-9 w-9 items-center justify-center"
                        aria-label="Back"
                    >
                        <FiChevronLeft className="h-[26px] w-[26px]" />
                    </button>
                    {isGroupThread && (
                        <div className="ml-1 flex min-w-0 flex-1 items-center gap-2.5">
                            <Avatar src={groupAvatarUrl} name={groupDisplayName} size={36} className="flex-shrink-0" />
                            <div className="min-w-0 flex-1">
                                <span className="block truncate text-base font-semibold text-white">{groupDisplayName}</span>
                                <span className="mt-px block text-xs text-[#9CA3AF]">Group chat</span>
                            </div>
                        </div>
                    )}
                    {handle && !isGroupThread && (
                        <div className="ml-1 flex min-w-0 flex-1 items-center gap-2.5">
                            <div className="relative h-9 w-9 flex-shrink-0 overflow-visible">
                                <Avatar
                                    src={otherUserAvatar}
                                    name={handle.split('@')[0] || handle}
                                    size={36}
                                    hasStory={hasUnviewedStories}
                                    className="cursor-pointer"
                                    onClick={() => {
                                        if (hasUnviewedStories || hasStories) {
                                            navigate('/stories', { state: { openUserHandle: handle } });
                                        } else {
                                            navigate(`/user/${encodeURIComponent(handle)}`);
                                        }
                                    }}
                                />
                                {/* + icon overlay on profile picture to follow (TikTok style) */}
                                {user?.handle && handle !== user.handle && (isFollowing === false || isFollowing === undefined) && (
                                    <button
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            if (isFollowLoading || !user?.id) return;
                                            setIsFollowLoading(true);
                                            
                                            try {
                                                // Check if profile is private and has pending request
                                                const { isProfilePrivate, hasPendingFollowRequest } = await import('../api/privacy');
                                                const profilePrivate = isProfilePrivate(handle);
                                                const hasPending = hasPendingFollowRequest(user.handle, handle);
                                                
                                                // If profile is private and already has pending request, show message
                                                if (profilePrivate && hasPending) {
                                                    Swal.fire(bottomSheet({
                                                        title: 'Follow Request Already Sent',
                                                        message: `You have already sent a follow request to ${handle}. You will be notified when they respond.`,
                                                        icon: 'alert',
                                                    }));
                                                    setIsFollowLoading(false);
                                                    return;
                                                }
                                                
                                                // Update local state first (optimistic update)
                                                const s = getState(user.id);
                                                const wasFollowing = s.follows[handle] === true;
                                                const newFollowingState = !wasFollowing;
                                                s.follows[handle] = newFollowingState;
                                                
                                                // Update UI immediately
                                                setIsFollowing(newFollowingState);
                                                
                                                // Try to call API
                                                try {
                                                    const result = await toggleFollow(handle);
                                                    console.log('Toggle follow result:', result);
                                                    
                                                    // If API call succeeds and returns different state, sync it
                                                    if (result && typeof result.following === 'boolean') {
                                                        s.follows[handle] = result.following;
                                                        setIsFollowing(result.following);
                                                    }
                                                    
                                                    showToast(newFollowingState ? 'Following' : 'Unfollowed');
                                                } catch (apiError) {
                                                    console.warn('API follow failed, using local state:', apiError);
                                                    // If API fails, keep the optimistic update
                                                    // This allows offline functionality
                                                    showToast(newFollowingState ? 'Following' : 'Unfollowed');
                                                }
                                            } catch (error) {
                                                console.error('Error toggling follow:', error);
                                                // Revert optimistic update on unexpected error
                                                const s = getState(user.id);
                                                const currentState = s.follows[handle] === true;
                                                setIsFollowing(currentState);
                                                showToast('Failed to update follow status');
                                            } finally {
                                                setIsFollowLoading(false);
                                            }
                                        }}
                                        disabled={isFollowLoading}
                                        className="absolute -bottom-0.5 -right-0.5 z-30 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-black transition-all duration-200 active:scale-90"
                                        style={{ backgroundColor: sentColor }}
                                        aria-label="Follow user"
                                    >
                                        <FiPlus className="w-3 h-3 text-white" strokeWidth={2.5} />
                                    </button>
                                )}
                                {/* Checkmark icon when following (replaces + icon) */}
                                {user?.handle && handle !== user.handle && isFollowing && showFollowCheck && (
                                    <div className="absolute -bottom-0.5 -right-0.5 z-30 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-black bg-[#22C55E]">
                                        <FiCheck className="w-3 h-3 text-white" strokeWidth={3} />
                                    </div>
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <button
                                    onClick={() => navigate(`/user/${encodeURIComponent(handle)}`)}
                                    className="inline-flex max-w-full items-center gap-1.5 text-left text-base font-semibold text-white"
                                >
                                    <span className="truncate">{handle}</span>
                                    <VerifiedBadge
                                        accountType={
                                            otherUserAccountType ||
                                            messages.find(
                                                (m) =>
                                                    !m.isFromMe &&
                                                    m.senderAccountType &&
                                                    String(m.senderHandle || '').trim().toLowerCase() ===
                                                        String(handle || '').trim().toLowerCase(),
                                            )?.senderAccountType
                                        }
                                        size={15}
                                    />
                                </button>
                                {dmPresenceLabel ? (
                                    <span className="mt-px block truncate text-xs text-[#9CA3AF]">{dmPresenceLabel}</span>
                                ) : null}
                            </div>
                        </div>
                    )}
                    <div className="flex items-center gap-1">
                        {/* Location Icon Button */}
                        {handle && !isGroupThread && (
                            <button
                                className="flex h-9 w-9 items-center justify-center"
                                onClick={() => {
                                    if (!otherUserPlacesTraveled || otherUserPlacesTraveled.length === 0) {
                                        setChatInfoAlert({
                                            title: 'No Places Traveled',
                                            message: `${handle} hasn't added any places they've traveled to their profile yet.`,
                                            icon: 'alert',
                                            showIcon: true,
                                            confirmButtonText: 'OK',
                                        });
                                        return;
                                    }
                                    setChatInfoAlert({
                                        title: 'Places Traveled',
                                        message: otherUserPlacesTraveled.join('\n'),
                                        icon: 'info',
                                        showIcon: true,
                                        confirmButtonText: 'OK',
                                    });
                                }}
                                title="View places traveled"
                                aria-label="Places traveled"
                            >
                                <FiMapPin className="h-[22px] w-[22px]" />
                            </button>
                        )}
                        {isGroupThread && groupId && canInviteGroup ? (
                            <button
                                type="button"
                                className="mr-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-xs font-bold text-black"
                                onClick={() => setInviteMemberOpen(true)}
                                title="Invite people to this group"
                                aria-label="Invite people"
                            >
                                <FiUserPlus className="h-3.5 w-3.5" />
                                Invite
                            </button>
                        ) : null}
                        <button
                            className="flex h-9 w-9 items-center justify-center"
                            onClick={() => setShowChatInfo(true)}
                        >
                            <FiMoreHorizontal className="h-[22px] w-[22px]" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Messages */}
            <div
                ref={listRef}
                onScroll={(e) => handleListScroll(e.currentTarget)}
                className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
            >
                <div className="space-y-1">
                    {loadingOlderMessages && (
                        <div className="flex items-center justify-center py-2">
                            <span className="text-xs text-gray-400">Loading older messages...</span>
                        </div>
                    )}
                    {messages.map((msg, idx) => {
                        const showTimestamp = idx === 0 ||
                            (msg.timestamp - messages[idx - 1].timestamp) > 60000; // gap > 1 minute
                        const isLastMessage = idx === messages.length - 1;
                        const isStoryReplyContext =
                            !!msg.isSystemMessage &&
                            typeof msg.text === 'string' &&
                            msg.text.trim().toLowerCase().startsWith('replying to @') &&
                            msg.text.toLowerCase().includes('story');
                        const previous = idx > 0 ? messages[idx - 1] : null;
                        const prevNeighbor = previous
                            ? {
                                  senderHandle: previous.senderHandle,
                                  isFromMe: previous.isFromMe,
                                  isSystem: !!previous.isSystemMessage,
                              }
                            : null;
                        const isSenderGroupCreator =
                            isGroupThread &&
                            !msg.isSystemMessage &&
                            ((msg.isFromMe && isGroupCreator) ||
                                (Boolean(groupCreatorHandle) &&
                                    String(msg.senderHandle || '').trim().toLowerCase() ===
                                        String(groupCreatorHandle || '').trim().toLowerCase()));
                        const memberAcctType = groupMembers.find(
                            (m) =>
                                String(m.handle || '').trim().toLowerCase() ===
                                String(msg.senderHandle || '').trim().toLowerCase(),
                        )?.account_type;
                        const senderAccountType =
                            accountTypeShownForHandle(
                                msg.senderHandle,
                                msg.senderAccountType || memberAcctType || (!isGroupThread && !msg.isFromMe ? otherUserAccountType : null),
                                user,
                            ) ??
                            msg.senderAccountType ??
                            memberAcctType ??
                            null;
                        const showGroupSender = isGroupSenderRunStart({
                            isGroup: isGroupThread,
                            isFromMe: msg.isFromMe,
                            isSystem: !!msg.isSystemMessage,
                            senderHandle: msg.senderHandle,
                            previous: prevNeighbor,
                        });
                        const showGroupCreatorSelfHeader = isGroupCreatorOutgoingRunStart({
                            isGroup: isGroupThread,
                            isFromMe: msg.isFromMe,
                            isSystem: !!msg.isSystemMessage,
                            isSenderCreator: isSenderGroupCreator,
                            senderHandle: msg.senderHandle,
                            previous: prevNeighbor,
                        });
                        const groupSender = (showGroupSender || showGroupCreatorSelfHeader) && msg.senderHandle ? (
                            <button
                                type="button"
                                className={`mb-0.5 inline-flex max-w-full items-center gap-1 text-left text-[13px] font-semibold leading-4 ${msg.isFromMe ? 'self-end justify-end' : ''}`}
                                style={{ color: msg.isFromMe ? 'rgba(255,255,255,0.68)' : groupSenderColor(msg.senderHandle) }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (!msg.isFromMe) {
                                        navigate(`/user/${encodeURIComponent(msg.senderHandle)}`);
                                    }
                                }}
                            >
                                <span className="truncate">{groupSenderLabel(msg.senderHandle)}</span>
                                <VerifiedBadge accountType={senderAccountType} size={12} />
                                {isGroupThread && isSenderGroupCreator ? (
                                    <span className="shrink-0">
                                        <span className="font-normal text-white/45"> · </span>
                                        <span className="font-semibold text-[#FF4D9A]">Creator</span>
                                    </span>
                                ) : null}
                            </button>
                        ) : null;

                        return (
                            <React.Fragment key={msg.id}>
                                {showTimestamp && msg.isSystemMessage && (
                                    <div className="text-center py-2">
                                        <span className="text-xs text-[#8E8E93]">{formatTimestamp(msg.timestamp)}</span>
                                    </div>
                                )}
                                {msg.isSystemMessage && (
                                    isStoryReplyContext ? (
                                        <div className="flex justify-center">
                                            <div className="max-w-[86%] rounded-2xl border border-cyan-300/30 bg-cyan-500/10 px-3 py-2 text-left">
                                                <p className="text-[11px] uppercase tracking-wide text-cyan-200/90 font-semibold">Story context</p>
                                                <p className="mt-1 text-sm text-white/95 whitespace-pre-wrap">{msg.text}</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="text-center">
                                            <p className="text-white text-sm">{msg.text}</p>
                                        </div>
                                    )
                                )}
                                {!msg.isSystemMessage && (
                                    <div
                                        ref={isLastMessage ? lastMessageRef : null}
                                        data-message-id={msg.id}
                                        className={`flex ${msg.isFromMe ? 'justify-end' : 'justify-start'} ${showTimestamp ? (compactPhone ? 'mt-3' : 'mt-4') : ''}`}
                                    >
                                        {msg.isFromMe ? (
                                            (() => {
                                                // Check postId field first, then extract from text
                                                const postId = msg.postId || (msg.text ? extractPostId(msg.text) : null);
                                                const sharedPost = postId ? sharedPosts[postId] : null;
                                                
                                                // Debug logging
                                                if (postId && !sharedPost) {
                                                    console.log('Post ID detected but not yet loaded:', postId);
                                                }
                                                if (sharedPost) {
                                                    console.log('Rendering SharedPostCard for post:', sharedPost.id, 'isTextOnly:', !sharedPost.mediaUrl && (!sharedPost.mediaItems || sharedPost.mediaItems.length === 0) && sharedPost.text);
                                                }
                                                
                                                // If it's a shared post, render outside the bubble (tappable → Scenes); long-press opens react card
                                                if (sharedPost) {
                                                    return (
                                                        <div className="w-full flex justify-end mb-2" style={{ maxWidth: '100%' }}>
                                                            <div
                                                                className="relative"
                                                                style={{ maxWidth: threadCardMaxWidth, width: '100%' }}
                                                                onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }}
                                                                onTouchStart={(e) => handleTouchStart(msg, e)}
                                                                onTouchMove={handleTouchMove}
                                                                onTouchEnd={handleTouchEnd}
                                                                onTouchCancel={handleTouchEnd}
                                                            >
                                                                <SharedPostCard post={sharedPost} onTap={openScenesForPost} />
                                                                {messageReactions[msg.id] && messageReactions[msg.id].length > 0 && (
                                                                    <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                        {messageReactions[msg.id].map((reaction, idx) => {
                                                                            const isHeart = reaction.emoji === '❤️';
                                                                            return (
                                                                                <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                    {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                    {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                
                                                // Post ID detected but not loaded: show preview card, tap to view in Scenes; long-press opens react card
                                                if (postId && !sharedPost) {
                                                    return (
                                                        <div className="w-full flex justify-end mb-2" style={{ maxWidth: '100%' }}>
                                                            <div
                                                                data-message-bubble-id={msg.id}
                                                                className="relative"
                                                                style={{ maxWidth: threadCardMaxWidth, width: '100%' }}
                                                                onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }}
                                                                onTouchStart={(e) => handleTouchStart(msg, e)}
                                                                onTouchMove={handleTouchMove}
                                                                onTouchEnd={handleTouchEnd}
                                                                onTouchCancel={handleTouchEnd}
                                                            >
                                                                <SharedPostPreviewCard postId={postId} onTap={() => openScenesForPostId(postId)} userId={user?.id} />
                                                                {messageReactions[msg.id] && messageReactions[msg.id].length > 0 && (
                                                                    <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                        {messageReactions[msg.id].map((reaction, idx) => {
                                                                            const isHeart = reaction.emoji === '❤️';
                                                                            return (
                                                                                <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                    {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                    {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                
                                                const storyShare = storyShareFromMessageText(msg.text);
                                                if (storyShare) {
                                                    return (
                                                        <div className="mb-2 flex w-full justify-end">
                                                            <div style={{ width: threadCardMaxWidth, maxWidth: '100%' }}>
                                                                <DmSharedStoryCard
                                                                    handle={storyShare.handle}
                                                                    storyId={storyShare.storyId}
                                                                    onOpen={() =>
                                                                        navigate('/stories', {
                                                                            state: {
                                                                                openUserHandle: storyShare.handle,
                                                                                openStoryId: storyShare.storyId,
                                                                                fromDmViewStory: true,
                                                                            },
                                                                        })
                                                                    }
                                                                />
                                                                {storyShare.caption ? (
                                                                    <p className="mt-1.5 whitespace-pre-wrap rounded-2xl bg-white/10 px-2.5 py-1.5 text-sm text-white">{storyShare.caption}</p>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                    );
                                                }

                                                // Regular message - render in bubble (only if not a post URL)
                                                // Don't show text if it's a post URL (we show SharedPostCard or loading state instead)
                                                if (postId) {
                                                    // Post URL detected - already handled above with SharedPostCard or loading state
                                                    return null;
                                                }
                                                
                                                // Also check if text contains a post URL pattern - if so, don't show the text
                                                // (it might be loading or the postId wasn't set properly)
                                                const hasPostUrlPattern = msg.text && (
                                                    msg.text.includes('/post/') || 
                                                    msg.text.includes('http://') || 
                                                    msg.text.includes('https://')
                                                );
                                                
                                                if (hasPostUrlPattern && !postId) {
                                                    // URL detected but no postId - try to extract it and fetch
                                                    const extractedPostId = extractPostId(msg.text || '');
                                                    if (extractedPostId) {
                                                        // If we already have the post, render it (tappable → Scenes)
                                                        if (sharedPosts[extractedPostId]) {
                                                            return (
                                                                <div className="w-full flex justify-end mb-2" style={{ maxWidth: '100%' }}>
                                                                    <div data-message-bubble-id={msg.id} className="relative" style={{ maxWidth: threadCardMaxWidth, width: '100%' }} onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }} onTouchStart={(e) => handleTouchStart(msg, e)} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}>
                                                                        <SharedPostCard post={sharedPosts[extractedPostId]} onTap={openScenesForPost} />
                                                                        {messageReactions[msg.id]?.length > 0 && (
                                                                            <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                                {messageReactions[msg.id].map((reaction, idx) => {
                                                                                    const isHeart = reaction.emoji === '❤️';
                                                                                    return (
                                                                                        <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                            {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                            {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                        </button>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        }
                                                        if (!sharedPosts[extractedPostId]) {
                                                            getPostById(extractedPostId, user?.id).then(post => { if (post) setSharedPosts(prev => ({ ...prev, [extractedPostId]: post })); }).catch(() => {});
                                                        }
                                                        return (
                                                            <div className="w-full flex justify-end mb-2" style={{ maxWidth: '100%' }}>
                                                                <div data-message-bubble-id={msg.id} className="relative" style={{ maxWidth: threadCardMaxWidth, width: '100%' }} onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }} onTouchStart={(e) => handleTouchStart(msg, e)} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}>
                                                                    <SharedPostPreviewCard postId={extractedPostId} onTap={() => openScenesForPostId(extractedPostId)} userId={user?.id} />
                                                                    {messageReactions[msg.id]?.length > 0 && (
                                                                        <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                            {messageReactions[msg.id].map((reaction, idx) => {
                                                                                const isHeart = reaction.emoji === '❤️';
                                                                                return (
                                                                                    <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                        {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                        {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                    </button>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    }
                                                }
                                                
                                                const isMediaOnlyMessage = Boolean(msg.imageUrl && !msg.text && !msg.audioUrl && !msg.replyTo);
                                                return (
                                                    <div
                                                        className={`ml-auto flex items-end gap-2 ${msg.imageUrl ? 'w-full' : 'max-w-[78%]'}`}
                                                        style={msg.imageUrl ? { width: threadCardMaxWidth, maxWidth: threadCardMaxWidth } : undefined}
                                                    >
                                                        <div className="flex flex-col items-end gap-1 min-w-0 flex-1">
                                                            {showGroupCreatorSelfHeader ? groupSender : null}
                                                            <IMessageDmBubbleShell
                                                                isFromMe
                                                                tailBgClassName=""
                                                                gradientColors={isMediaOnlyMessage ? undefined : sentGradient}
                                                                bubbleClassName={`break-words cursor-pointer select-none relative text-[15px] leading-[21px] antialiased ${
                                                                    isMediaOnlyMessage
                                                                        ? 'bg-transparent p-0 shadow-none'
                                                                        : 'px-3.5 py-2.5'
                                                                }`}
                                                                data-message-bubble-id={msg.id}
                                                                bubbleStyle={{
                                                                maxWidth: '100%',
                                                                wordBreak: 'break-word',
                                                                overflowWrap: 'break-word',
                                                                transform: swipingMessageId === msg.id ? `translateX(${swipeOffset}px)` : 'translateX(0)',
                                                                transition: swipeOffset === 0 ? 'transform 0.2s' : 'none',
                                                                paddingBottom: messageReactions[msg.id] && messageReactions[msg.id].length > 0 ? '20px' : (isMediaOnlyMessage ? '0px' : '10px')
                                                            }}
                                                            onContextMenu={(e) => handleMessageContextMenu(msg, e)}
                                                            onTouchStart={(e) => handleTouchStart(msg, e)}
                                                            onTouchMove={handleTouchMove}
                                                            onTouchEnd={handleTouchEnd}
                                                            onTouchCancel={handleTouchEnd}
                                                            onClick={(e) => {
                                                                // Prevent navigation if message contains a URL
                                                                if (msg.text && (msg.text.includes('http://') || msg.text.includes('https://'))) {
                                                                    e.preventDefault();
                                                                    e.stopPropagation();
                                                                }
                                                            }}
                                                        >
                                                            {/* Reply Preview - screenshot when replying to shared post (MP4/image) */}
                                                            {msg.replyTo && (
                                                                <div className="mb-2 pb-2 border-l-2 border-white/30 pl-2 -mx-2">
                                                                    <div className="flex items-start gap-2">
                                                                        {msg.replyTo.imageUrl && (
                                                                            <div className="w-12 h-12 rounded overflow-hidden flex-shrink-0 border border-white/20 bg-black">
                                                                                <DmImageOrVideoAttachment
                                                                                    url={msg.replyTo.imageUrl}
                                                                                    alt="Reply preview"
                                                                                    className="w-full h-full object-cover"
                                                                                />
                                                                            </div>
                                                                        )}
                                                                        <div className="flex-1 min-w-0">
                                                                            <div className="text-xs text-white/70 font-medium mb-0.5">{msg.replyTo.senderHandle}</div>
                                                                            <div className="text-xs text-white/60 truncate">
                                                                                {msg.replyTo.imageUrl
                                                                                    ? (isLikelyImageUrl(msg.replyTo.imageUrl) ? 'Photo' : 'Video')
                                                                                    : (msg.replyTo.text || 'Message')}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {msg.imageUrl && (
                                                                <div className={`relative overflow-hidden ${
                                                                    isMediaOnlyMessage
                                                                        ? 'rounded-[18px]'
                                                                        : 'mb-2 -mx-2 -mt-2 first:mt-0 rounded-t-2xl rounded-tr-sm'
                                                                }`}>
                                                                    <DmImageOrVideoAttachment
                                                                        url={msg.imageUrl}
                                                                        alt="Sent image"
                                                                        className="block w-full max-w-full max-h-[380px] object-contain bg-black/10"
                                                                    />
                                                                    {msg.imageUrl && wasEverAStory(msg.imageUrl) && storyActiveByUrl[msg.imageUrl] === false && (
                                                                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                                                                            <span className="text-[10px] text-white/90 px-2 py-1 rounded">Story unavailable</span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {msg.audioUrl && (
                                                                <div className="mb-2 -mx-2 -mt-2 first:mt-0 flex items-center gap-2 p-3 bg-black/20 rounded-lg">
                                                                    <button
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            const audio = new Audio(msg.audioUrl);
                                                                            audio.play().catch(err => console.error('Error playing audio:', err));
                                                                        }}
                                                                        className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors"
                                                                    >
                                                                        <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                                            <path fillRule="evenodd" d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.617.793L4.383 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.383l4.617-3.793a1 1 0 011.383.07zM14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-1.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10c0-2.21-.894-4.208-2.343-5.657a1 1 0 010-1.414zm-2.829 2.828a1 1 0 011.415 0A5.983 5.983 0 0115 10a5.984 5.984 0 01-1.757 4.243 1 1 0 01-1.415-1.415A3.984 3.984 0 0013 10a3.983 3.983 0 00-1.172-2.828 1 1 0 010-1.415z" clipRule="evenodd" />
                                                                        </svg>
                                                                    </button>
                                                                    <div className="flex-1">
                                                                        <div className="h-1 bg-white/20 rounded-full overflow-hidden">
                                                                            <div className="h-full bg-white/60 rounded-full" style={{ width: '60%' }}></div>
                                                                        </div>
                                                                        <span className="text-xs text-white/70 mt-1 block">Voice message</span>
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {msg.text && (
                                                                <div>
                                                                    <p className={`select-none text-[15px] leading-[21px] ${dmSentStyle === 'blue' ? 'text-[#111111]' : 'text-white'}`} style={{ WebkitUserSelect: 'none', userSelect: 'none' }}>
                                                                        {translatedMessages[msg.id] || msg.text}
                                                                    </p>
                                                                    {translatedMessages[msg.id] && (
                                                                        <p className="text-white/60 text-xs mt-1 italic select-none" style={{ WebkitUserSelect: 'none', userSelect: 'none' }}>
                                                                            Original: {msg.text}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {/* Reactions - Instagram-style: red heart only, no white bg; pop animation */}
                                                            {messageReactions[msg.id] && messageReactions[msg.id].length > 0 && (
                                                                <div className="absolute bottom-0 right-0 flex items-center gap-0.5 mb-1 mr-1">
                                                                    {messageReactions[msg.id].map((reaction, idx) => {
                                                                        const isHeart = reaction.emoji === '❤️';
                                                                        return (
                                                                            <button
                                                                                key={`${idx}-${reaction.emoji}-${reaction.users.length}-${reaction.users.join('-')}`}
                                                                                data-reaction-message-id={msg.id}
                                                                                data-reaction-emoji={reaction.emoji}
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    handleAddReaction(msg.id, reaction.emoji);
                                                                                }}
                                                                                className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm"
                                                                                title={`${reaction.users.length} ${reaction.users.length === 1 ? 'reaction' : 'reactions'}`}
                                                                            >
                                                                                {isHeart ? (
                                                                                    <span className="inline-flex items-center justify-center text-base leading-none" aria-label="heart">
                                                                                        <svg className="w-4 h-4 text-red-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                                                                            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                                                                                        </svg>
                                                                                    </span>
                                                                                ) : (
                                                                                    <span className="text-sm leading-none">{reaction.emoji}</span>
                                                                                )}
                                                                                {reaction.users.length > 1 && (
                                                                                    <span className="text-[10px] font-medium leading-none text-white">{reaction.users.length}</span>
                                                                                )}
                                                                            </button>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                            </IMessageDmBubbleShell>
                                                            {/* Read receipt and timestamp */}
                                                            <div className={`flex items-center gap-1.5 px-1 ${compactPhone ? 'pt-0.5' : ''}`}>
                                                                <span className={`text-[#8E8E93] ${compactPhone ? 'text-[9px]' : 'text-[10px]'}`}>
                                                                    {formatTimestamp(msg.timestamp)}
                                                                </span>
                                                                {msg.edited && (
                                                                    <span className={`${compactPhone ? 'text-[9px]' : 'text-[10px]'} text-[#8E8E93]/80 italic`}>edited</span>
                                                                )}
                                                                {/* Read receipt - double checkmark (sent), filled (delivered), blue (read) */}
                                                                <div className="flex items-center">
                                                                    <svg className="h-[13px] w-[13px]" style={{ color: msg.read ? sentColor : '#8E8E93' }} fill="currentColor" viewBox="0 0 20 20">
                                                                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                                                    </svg>
                                                                    <svg className="-ml-1.5 h-[13px] w-[13px]" style={{ color: msg.read ? sentColor : '#8E8E93' }} fill="currentColor" viewBox="0 0 20 20">
                                                                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                                                    </svg>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })()
                                        ) : (
                                            (() => {
                                                // Check if this is a comment notification
                                                const commentPostId = msg.postId;
                                                const commentPost = commentPostId ? sharedPosts[commentPostId] : null;
                                                const commentText = msg.commentText;
                                                
                                                // Debug logging
                                                if (commentPostId) {
                                                    console.log('Comment notification detected:', { 
                                                        commentPostId, 
                                                        commentText, 
                                                        hasPost: !!commentPost,
                                                        messageId: msg.id 
                                                    });
                                                }
                                                
                                                // If it's a comment notification with post and comment text, show CommentCard
                                                if (commentPost && commentText) {
                                                    console.log('Rendering CommentCard for:', commentPostId);
                                                    return (
                                                        <div className="flex items-start gap-2 w-full mb-2" style={{ maxWidth: '100%' }}>
                                                            {msg.senderAvatar && (
                                                                <Avatar
                                                                    src={msg.senderAvatar}
                                                                    name={msg.senderHandle}
                                                                    size="sm"
                                                                />
                                                            )}
                                                            <div className="flex-1 min-w-0" style={{ maxWidth: threadCardMaxWidth }}>
                                                                <CommentCard 
                                                                    post={commentPost} 
                                                                    commentText={commentText}
                                                                    commenterHandle={msg.senderHandle}
                                                                />
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                
                                                // If comment post is loading
                                                if (commentPostId && !commentPost) {
                                                    return (
                                                        <div className="flex items-start gap-2 w-full mb-2" style={{ maxWidth: '100%' }}>
                                                            {msg.senderAvatar && (
                                                                <Avatar
                                                                    src={msg.senderAvatar}
                                                                    name={msg.senderHandle}
                                                                    size="sm"
                                                                />
                                                            )}
                                                            <div className="flex-1 min-w-0" style={{ maxWidth: threadCardMaxWidth }}>
                                                                <div className="w-full max-w-md rounded-2xl overflow-hidden bg-gray-800 border border-gray-700 shadow-lg p-4">
                                                                    <div className="flex items-center justify-center py-8">
                                                                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white"></div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                
                                                // Check postId field first, then extract from text
                                                const postId = msg.postId || (msg.text ? extractPostId(msg.text) : null);
                                                const sharedPost = postId ? sharedPosts[postId] : null;
                                                
                                                // Debug logging
                                                if (postId && !sharedPost) {
                                                    console.log('Post ID detected but not yet loaded:', postId, 'from field:', !!msg.postId, 'from text:', !msg.postId);
                                                }
                                                if (sharedPost) {
                                                    console.log('Rendering SharedPostCard for post:', sharedPost.id, 'isTextOnly:', !sharedPost.mediaUrl && (!sharedPost.mediaItems || sharedPost.mediaItems.length === 0) && sharedPost.text);
                                                }
                                                
                                                // If it's a shared post, render outside the bubble (tappable → Scenes); long-press opens react card
                                                if (sharedPost) {
                                                    return (
                                                        <div className="flex items-start gap-2 w-full mb-2" style={{ maxWidth: '100%' }}>
                                                            {msg.senderAvatar && (
                                                                <Avatar
                                                                    src={msg.senderAvatar}
                                                                    name={msg.senderHandle}
                                                                    size="sm"
                                                                />
                                                            )}
                                                            <div data-message-bubble-id={msg.id} className="relative flex-1 min-w-0" style={{ maxWidth: threadCardMaxWidth }} onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }} onTouchStart={(e) => handleTouchStart(msg, e)} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}>
                                                                <SharedPostCard post={sharedPost} onTap={openScenesForPost} />
                                                                {messageReactions[msg.id]?.length > 0 && (
                                                                    <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                        {messageReactions[msg.id].map((reaction, idx) => {
                                                                            const isHeart = reaction.emoji === '❤️';
                                                                            return (
                                                                                <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                    {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                    {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                
                                                // Post ID detected but not loaded: show preview card, tap to view in Scenes; long-press opens react card
                                                if (postId && !sharedPost) {
                                                    return (
                                                        <div className="flex items-start gap-2 w-full mb-2" style={{ maxWidth: '100%' }}>
                                                            {msg.senderAvatar && (
                                                                <Avatar
                                                                    src={msg.senderAvatar}
                                                                    name={msg.senderHandle}
                                                                    size="sm"
                                                                />
                                                            )}
                                                            <div data-message-bubble-id={msg.id} className="relative flex-1 min-w-0" style={{ maxWidth: threadCardMaxWidth }} onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }} onTouchStart={(e) => handleTouchStart(msg, e)} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}>
                                                                <SharedPostPreviewCard postId={postId} onTap={() => openScenesForPostId(postId)} userId={user?.id} />
                                                                {messageReactions[msg.id]?.length > 0 && (
                                                                    <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                        {messageReactions[msg.id].map((reaction, idx) => {
                                                                            const isHeart = reaction.emoji === '❤️';
                                                                            return (
                                                                                <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                    {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                    {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                
                                                
                                                // Regular message - render in bubble (only if not a post URL or comment notification)
                                                // Don't show text if it's a comment notification (we show CommentCard instead)
                                                if (commentPostId && !commentPost) {
                                                    // Still loading, already handled above
                                                    return null;
                                                }
                                                
                                                // Don't show text if it's a post URL (we show SharedPostCard or loading state instead)
                                                if (postId) {
                                                    // Post URL detected - already handled above with SharedPostCard or loading state
                                                    return null;
                                                }
                                                
                                                const incomingStoryShare = storyShareFromMessageText(msg.text);
                                                if (incomingStoryShare) {
                                                    return (
                                                        <div className="mb-2 flex w-full items-start gap-2">
                                                            {msg.senderAvatar ? (
                                                                <Avatar src={msg.senderAvatar} name={msg.senderHandle} size="sm" />
                                                            ) : null}
                                                            <div style={{ width: threadCardMaxWidth, maxWidth: '100%' }}>
                                                                <DmSharedStoryCard
                                                                    handle={incomingStoryShare.handle}
                                                                    storyId={incomingStoryShare.storyId}
                                                                    onOpen={() =>
                                                                        navigate('/stories', {
                                                                            state: {
                                                                                openUserHandle: incomingStoryShare.handle,
                                                                                openStoryId: incomingStoryShare.storyId,
                                                                                fromDmViewStory: true,
                                                                            },
                                                                        })
                                                                    }
                                                                />
                                                                {incomingStoryShare.caption ? (
                                                                    <p className="mt-1.5 whitespace-pre-wrap rounded-2xl bg-white/10 px-2.5 py-1.5 text-sm text-white">{incomingStoryShare.caption}</p>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                    );
                                                }

                                                // Also check if text contains a post URL pattern - if so, don't show the text
                                                // (it might be loading or the postId wasn't set properly)
                                                const hasPostUrlPattern = msg.text && (
                                                    msg.text.includes('/post/') || 
                                                    msg.text.includes('http://') || 
                                                    msg.text.includes('https://')
                                                );
                                                
                                                if (hasPostUrlPattern && !postId) {
                                                    // URL detected but no postId - try to extract it and fetch
                                                    const extractedPostId = extractPostId(msg.text || '');
                                                    if (extractedPostId) {
                                                        // If we already have the post, render it (tappable → Scenes); long-press opens react card
                                                        if (sharedPosts[extractedPostId]) {
                                                            return (
                                                                <div className="flex items-start gap-2 w-full mb-2" style={{ maxWidth: '100%' }}>
                                                                    {msg.senderAvatar && (
                                                                        <Avatar src={msg.senderAvatar} name={msg.senderHandle} size="sm" />
                                                                    )}
                                                                    <div data-message-bubble-id={msg.id} className="relative flex-1 min-w-0" style={{ maxWidth: threadCardMaxWidth }} onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }} onTouchStart={(e) => handleTouchStart(msg, e)} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}>
                                                                        <SharedPostCard post={sharedPosts[extractedPostId]} onTap={openScenesForPost} />
                                                                        {messageReactions[msg.id]?.length > 0 && (
                                                                            <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                                {messageReactions[msg.id].map((reaction, idx) => {
                                                                                    const isHeart = reaction.emoji === '❤️';
                                                                                    return (
                                                                                        <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                            {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                            {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                        </button>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        }
                                                        if (!sharedPosts[extractedPostId]) {
                                                            getPostById(extractedPostId, user?.id).then(post => { if (post) setSharedPosts(prev => ({ ...prev, [extractedPostId]: post })); }).catch(() => {});
                                                        }
                                                        return (
                                                            <div className="flex items-start gap-2 w-full mb-2" style={{ maxWidth: '100%' }}>
                                                                {msg.senderAvatar && (
                                                                    <Avatar src={msg.senderAvatar} name={msg.senderHandle} size="sm" />
                                                                )}
                                                                <div data-message-bubble-id={msg.id} className="relative flex-1 min-w-0" style={{ maxWidth: threadCardMaxWidth }} onContextMenu={(e) => { e.preventDefault(); handleMessageContextMenu(msg, e); }} onTouchStart={(e) => handleTouchStart(msg, e)} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}>
                                                                    <SharedPostPreviewCard postId={extractedPostId} onTap={() => openScenesForPostId(extractedPostId)} userId={user?.id} />
                                                                    {messageReactions[msg.id]?.length > 0 && (
                                                                        <div className="absolute bottom-2 right-2 flex items-center gap-0.5">
                                                                            {messageReactions[msg.id].map((reaction, idx) => {
                                                                                const isHeart = reaction.emoji === '❤️';
                                                                                return (
                                                                                    <button key={`${idx}-${reaction.emoji}`} data-reaction-message-id={msg.id} data-reaction-emoji={reaction.emoji} onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); handleAddReaction(msg.id, reaction.emoji); }} className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm">
                                                                                        {isHeart ? <span className="text-red-500"><svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg></span> : <span className="text-sm">{reaction.emoji}</span>}
                                                                                        {reaction.users.length > 1 && <span className="text-[10px] font-medium text-white">{reaction.users.length}</span>}
                                                                                    </button>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    }
                                                }
                                                
                                                const isMediaOnlyMessage = Boolean(msg.imageUrl && !msg.text && !msg.audioUrl && !msg.replyTo);
                                                return (
                                                    <div
                                                        className={`flex items-end gap-2 ${msg.imageUrl ? 'w-full' : 'max-w-[78%]'}`}
                                                        style={msg.imageUrl ? { width: threadCardMaxWidth, maxWidth: threadCardMaxWidth } : undefined}
                                                    >
                                                        <Avatar
                                                            src={msg.senderAvatar || otherUserAvatar || getAvatarForHandle(msg.senderHandle)}
                                                            name={(msg.senderHandle || handle || '').split('@')[0] || 'User'}
                                                            size={32}
                                                            className="flex-shrink-0"
                                                        />
                                                        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                                                            {groupSender}
                                                            <IMessageDmBubbleShell
                                                                isFromMe={false}
                                                                tailBgClassName=""
                                                                bubbleClassName={`break-words cursor-pointer select-none relative text-[15px] leading-[21px] antialiased ${
                                                                    isMediaOnlyMessage
                                                                        ? 'bg-transparent p-0 shadow-none'
                                                                        : 'border border-white/[0.12] bg-white/[0.08] px-3.5 py-2.5'
                                                                }`}
                                                                data-message-bubble-id={msg.id}
                                                                bubbleStyle={{
                                                                    maxWidth: '100%',
                                                                    wordBreak: 'break-word',
                                                                    overflowWrap: 'break-word',
                                                                    transform: swipingMessageId === msg.id ? `translateX(${swipeOffset}px)` : 'translateX(0)',
                                                                    transition: swipeOffset === 0 ? 'transform 0.2s' : 'none',
                                                                    paddingBottom: messageReactions[msg.id] && messageReactions[msg.id].length > 0 ? '20px' : (isMediaOnlyMessage ? '0px' : '10px')
                                                                }}
                                                                onContextMenu={(e) => handleMessageContextMenu(msg, e)}
                                                                onTouchStart={(e) => handleTouchStart(msg, e)}
                                                                onTouchMove={handleTouchMove}
                                                                onTouchEnd={handleTouchEnd}
                                                                onTouchCancel={handleTouchEnd}
                                                                onClick={(e) => {
                                                                    // Prevent navigation if message contains a URL
                                                                    if (msg.text && (msg.text.includes('http://') || msg.text.includes('https://'))) {
                                                                        e.preventDefault();
                                                                        e.stopPropagation();
                                                                    }
                                                                }}
                                                            >
                                                                {/* Reply Preview - Instagram style */}
                                                                {msg.replyTo && (
                                                                    <div className="mb-2 pb-2 border-l-2 border-white/30 pl-2 -mx-2">
                                                                        <div className="flex items-start gap-2">
                                                                            {msg.replyTo.imageUrl && (
                                                                                <div className="w-12 h-12 rounded overflow-hidden flex-shrink-0 border border-white/20 bg-black">
                                                                                    <DmImageOrVideoAttachment
                                                                                        url={msg.replyTo.imageUrl}
                                                                                        alt="Reply preview"
                                                                                        className="w-full h-full object-cover"
                                                                                    />
                                                                                </div>
                                                                            )}
                                                                            <div className="flex-1 min-w-0">
                                                                                <div className="text-xs text-white/70 font-medium mb-0.5">{msg.replyTo.senderHandle}</div>
                                                                                <div className="text-xs text-white/60 truncate">
                                                                                    {msg.replyTo.imageUrl
                                                                                        ? (isLikelyImageUrl(msg.replyTo.imageUrl) ? 'Photo' : 'Video')
                                                                                        : (msg.replyTo.text || 'Message')}
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                                {msg.imageUrl && (
                                                                    <div className={`relative overflow-hidden ${
                                                                        isMediaOnlyMessage
                                                                            ? 'rounded-[18px]'
                                                                            : 'mb-2 -mx-2 -mt-2 first:mt-0 rounded-t-2xl rounded-tl-sm'
                                                                    }`}>
                                                                        <DmImageOrVideoAttachment
                                                                            url={msg.imageUrl}
                                                                            alt="Received image"
                                                                            className="block w-full max-w-full max-h-[380px] object-contain bg-black/10"
                                                                        />
                                                                        {msg.imageUrl && wasEverAStory(msg.imageUrl) && storyActiveByUrl[msg.imageUrl] === false && (
                                                                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                                                                                <span className="text-[10px] text-white/90 px-2 py-1 rounded">Story unavailable</span>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}
                                                                {msg.audioUrl && (
                                                                    <div className="mb-2 -mx-2 -mt-2 first:mt-0 flex items-center gap-2 p-3 bg-white/10 rounded-lg">
                                                                        <button
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                const audio = new Audio(msg.audioUrl);
                                                                                audio.play().catch(err => console.error('Error playing audio:', err));
                                                                            }}
                                                                            className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors"
                                                                        >
                                                                            <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                                                <path fillRule="evenodd" d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.617.793L4.383 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.383l4.617-3.793a1 1 0 011.383.07zM14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-1.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10c0-2.21-.894-4.208-2.343-5.657a1 1 0 010-1.414zm-2.829 2.828a1 1 0 011.415 0A5.983 5.983 0 0115 10a5.984 5.984 0 01-1.757 4.243 1 1 0 01-1.415-1.415A3.984 3.984 0 0013 10a3.983 3.983 0 00-1.172-2.828 1 1 0 010-1.415z" clipRule="evenodd" />
                                                                            </svg>
                                                                        </button>
                                                                        <div className="flex-1">
                                                                            <div className="h-1 bg-white/20 rounded-full overflow-hidden">
                                                                                <div className="h-full bg-white/60 rounded-full" style={{ width: '60%' }}></div>
                                                                            </div>
                                                                            <span className="text-xs text-white/70 mt-1 block">Voice message</span>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                                {msg.text && !commentPostId && (
                                                                    <div>
                                                                        <p className="select-none text-[15px] leading-[21px] text-white" style={{ WebkitUserSelect: 'none', userSelect: 'none' }}>
                                                                            {translatedMessages[msg.id] || msg.text}
                                                                        </p>
                                                                        {translatedMessages[msg.id] && (
                                                                            <p className="text-white/60 text-xs mt-1 italic select-none" style={{ WebkitUserSelect: 'none', userSelect: 'none' }}>
                                                                                Original: {msg.text}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                )}
                                                                {/* Reactions - Instagram-style: red heart only, no white bg; pop animation */}
                                                                {messageReactions[msg.id] && messageReactions[msg.id].length > 0 && (
                                                                    <div className="absolute bottom-0 right-0 flex items-center gap-0.5 mb-1 mr-1">
                                                                        {messageReactions[msg.id].map((reaction, idx) => {
                                                                            const isHeart = reaction.emoji === '❤️';
                                                                            return (
                                                                                <button
                                                                                    key={`${idx}-${reaction.emoji}-${reaction.users.length}-${reaction.users.join('-')}`}
                                                                                    data-reaction-message-id={msg.id}
                                                                                    data-reaction-emoji={reaction.emoji}
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        handleAddReaction(msg.id, reaction.emoji);
                                                                                    }}
                                                                                    className="rounded-full border border-white/15 bg-[#0B1220] px-1.5 py-0.5 flex items-center gap-1 shadow-sm"
                                                                                    title={`${reaction.users.length} ${reaction.users.length === 1 ? 'reaction' : 'reactions'}`}
                                                                                >
                                                                                    {isHeart ? (
                                                                                        <span className="inline-flex items-center justify-center text-base leading-none" aria-label="heart">
                                                                                            <svg className="w-4 h-4 text-red-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                                                                                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                                                                                            </svg>
                                                                                        </span>
                                                                                    ) : (
                                                                                        <span className="text-sm leading-none">{reaction.emoji}</span>
                                                                                    )}
                                                                                    {reaction.users.length > 1 && (
                                                                                        <span className="text-[10px] font-medium leading-none text-white">{reaction.users.length}</span>
                                                                                    )}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </IMessageDmBubbleShell>
                                                            {/* Timestamp */}
                                                            <div className={`flex items-center gap-1.5 px-1 ${compactPhone ? 'pt-0.5' : ''}`}>
                                                                <span className={`text-[#8E8E93] ${compactPhone ? 'text-[9px]' : 'text-[10px]'}`}>
                                                                    {formatTimestamp(msg.timestamp)}
                                                                </span>
                                                                {msg.edited && (
                                                                    <span className={`${compactPhone ? 'text-[9px]' : 'text-[10px]'} text-[#8E8E93]/80 italic`}>edited</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })()
                                        )}
                                    </div>
                                )}
                            </React.Fragment>
                        );
                    })}
                    
                    {/* Typing Indicator */}
                    {isTyping && (
                        <div className={`flex items-end gap-2 ${compactPhone ? 'max-w-[82%]' : 'max-w-[75%]'}`}>
                            <Avatar
                                src={otherUserAvatar}
                                name={handle || ''}
                                size="sm"
                                className="flex-shrink-0"
                            />
                            <IMessageDmBubbleShell
                                isFromMe={false}
                                tailBgClassName=""
                                bubbleClassName="relative border border-white/[0.12] bg-white/[0.08] px-4 py-3"
                            >
                                <div className="flex items-center gap-1">
                                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                </div>
                            </IMessageDmBubbleShell>
                        </div>
                    )}
                </div>
            </div>

            {/* Input bar — grayscale chrome only (bubbles keep blue/green preference) */}
            <div className="z-20 shrink-0 bg-black pb-[max(8px,env(safe-area-inset-bottom))]">
                {/* Reply Preview - show screenshot/thumbnail when replying to shared post (MP4 or image) */}
                {replyingTo && (() => {
                    const replyPostId = replyingTo.postId || extractPostId(replyingTo.text || '');
                    const replyPost = replyPostId ? sharedPosts[replyPostId] : null;
                    const replyThumbUrl = replyingTo.imageUrl || replyPost?.mediaUrl;
                    const isVideoReply = replyPost?.mediaType === 'video' || isLikelyVideoUrl(replyThumbUrl);
                    return (
                        <div className={`${compactPhone ? 'px-2.5 pt-2.5 pb-2' : 'px-4 pt-3 pb-2'} border-b border-white/10 bg-black`}>
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                    <div className="w-px h-11 rounded-full flex-shrink-0 bg-white/25" />
                                    {replyThumbUrl && (
                                        <div className="w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 border border-white/15 bg-zinc-950">
                                            <DmImageOrVideoAttachment
                                                url={replyThumbUrl}
                                                alt="Reply preview"
                                                className="w-full h-full object-cover"
                                            />
                                        </div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <div className="text-[11px] uppercase tracking-wide text-neutral-500 mb-0.5">Replying to {replyingTo.senderHandle}</div>
                                        <div className="text-sm text-neutral-200 truncate">
                                            {replyThumbUrl ? (isVideoReply ? 'Video' : 'Photo') : (replyingTo.text || 'Message')}
                                        </div>
                                    </div>
                                </div>
                                <button
                                    onClick={handleCancelReply}
                                    type="button"
                                    className="p-2 rounded-full text-neutral-400 hover:bg-white/10 hover:text-white transition-colors flex-shrink-0"
                                >
                                    <FiX className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    );
                })()}
                {/* Edit Preview */}
                {editingMessage && (
                    <div className={`${compactPhone ? 'px-2.5 pt-2.5 pb-2' : 'px-4 pt-3 pb-2'} border-b border-white/10 bg-black`}>
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                                <span className="text-[11px] uppercase tracking-wide text-neutral-500">Editing message</span>
                            </div>
                            <button
                                type="button"
                                onClick={handleCancelEdit}
                                className="p-2 rounded-full text-neutral-400 hover:bg-white/10 hover:text-white transition-colors flex-shrink-0"
                            >
                                <FiX className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                )}
                {/* Image compose: preview + caption before sending */}
                {imageCompose && (
                    <div className={`${compactPhone ? 'px-2.5 py-2' : 'px-3 py-2 sm:px-4'} border-b border-white/10 bg-black`}>
                        <div className="flex items-center gap-3">
                            <div className="flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden border border-white/10 bg-zinc-950">
                                <img
                                    src={imageCompose.previewUrl || imageCompose.imageUrl}
                                    alt="Preview"
                                    className="w-full h-full object-cover"
                                />
                            </div>
                            <div className="flex-1 min-w-0 flex flex-col gap-2">
                                <input
                                    type="text"
                                    value={imageCompose.caption}
                                    onChange={(e) => setImageCompose(prev => prev ? { ...prev, caption: e.target.value } : null)}
                                    placeholder="Add a caption..."
                                    disabled={imageComposeSending}
                                    className={`w-full ${DM_INPUT_FIELD} text-white placeholder:text-neutral-500 px-3 py-2.5 rounded-2xl text-sm border border-white/10 shadow-inner shadow-black/40 focus:outline-none focus:ring-1 focus:ring-white/25 focus:border-white/20 disabled:opacity-60`}
                                    autoFocus
                                />
                                {imageComposeSending ? (
                                    <p className="text-center text-[13px] font-semibold text-white">
                                        {imageCompose.file.type.startsWith('video/')
                                            ? 'Sending your video. This can take a moment.'
                                            : 'Sending…'}
                                    </p>
                                ) : null}
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleSendImageWithCaption}
                                        disabled={imageComposeSending}
                                        className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-black text-sm font-medium hover:bg-neutral-200 transition-colors disabled:opacity-80"
                                    >
                                        {imageComposeSending ? (
                                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/20 border-t-black" />
                                        ) : (
                                            <FiSend className="w-4 h-4" />
                                        )}
                                        {imageComposeSending
                                            ? (imageCompose.file.type.startsWith('video/') ? 'Uploading video…' : 'Uploading…')
                                            : 'Send'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleCancelImageCompose}
                                        disabled={imageComposeSending}
                                        className="p-2 rounded-full text-neutral-400 hover:bg-white/10 hover:text-white transition-colors disabled:opacity-40"
                                        aria-label="Cancel"
                                    >
                                        <FiX className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
                {ENABLE_VOICE_NOTES && voiceDraft ? (
                    <div className={`${compactPhone ? 'px-2.5 py-2' : 'px-3 py-2 sm:px-4'} border-b border-white/10 bg-black`}>
                        <p className="text-[11px] font-semibold text-neutral-500 mb-2 ml-1">Review before sending</p>
                        <div className="flex items-center gap-2 min-h-[44px] px-2.5 py-2 rounded-[24px] border-2 border-white bg-[#09090b]">
                            <button
                                type="button"
                                onClick={discardVoiceDraft}
                                className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-neutral-400 hover:bg-white/10 hover:text-white transition-colors"
                                aria-label="Delete voice note"
                            >
                                <FiTrash2 className="w-5 h-5" />
                            </button>
                            <button
                                type="button"
                                onClick={toggleVoiceDraftPlayback}
                                className="flex-shrink-0 w-9 h-9 rounded-full bg-gradient-to-br from-gray-300 via-yellow-500 to-gray-500 text-white flex items-center justify-center border border-yellow-300"
                                aria-label={isPlayingVoiceDraft ? 'Pause preview' : 'Play preview'}
                            >
                                {isPlayingVoiceDraft ? <FiPause className="w-4 h-4" /> : <FiPlay className="w-4 h-4 ml-0.5" />}
                            </button>
                            <button
                                type="button"
                                className="flex-1 min-w-0 flex flex-col gap-1 py-0.5"
                                onClick={(event) => {
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    const ratio = (event.clientX - rect.left) / rect.width;
                                    seekVoiceDraftPlayback(Math.floor(ratio * voiceDraft.durationSeconds));
                                }}
                                aria-label="Seek voice preview"
                            >
                                <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-yellow-500 transition-[width] duration-150"
                                        style={{
                                            width: voiceDraft.durationSeconds
                                                ? `${Math.min(100, (voiceDraftPlaySeconds / voiceDraft.durationSeconds) * 100)}%`
                                                : '0%',
                                        }}
                                    />
                                </div>
                                <span className="text-[11px] font-semibold text-neutral-400 tabular-nums text-right">
                                    {formatVoiceDuration(
                                        isPlayingVoiceDraft ? voiceDraftPlaySeconds : voiceDraft.durationSeconds,
                                    )}
                                </span>
                            </button>
                            {voiceDraft.canContinue ? (
                                <button
                                    type="button"
                                    onClick={continueVoiceRecording}
                                    className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border border-yellow-500/40 bg-yellow-950/25 text-yellow-200 text-sm font-semibold hover:bg-yellow-950/40 transition-colors"
                                >
                                    <FiMic className="w-4 h-4" />
                                    Record
                                </button>
                            ) : null}
                            <button
                                type="button"
                                onClick={() => { void sendVoiceDraft(); }}
                                className="flex-shrink-0 rounded-full bg-white p-2.5 text-black hover:bg-neutral-200 active:scale-[0.98] transition-all shadow-sm"
                                aria-label="Send voice note"
                            >
                                <FiSend className="w-5 h-5" />
                            </button>
                        </div>
                    </div>
                ) : null}
                {!ENABLE_VOICE_NOTES || !voiceDraft ? (
                <div className="flex flex-col px-2.5 pt-2">
                    <div className="flex min-w-0 items-end gap-1 pb-px">
                        {ENABLE_VOICE_NOTES && isRecording ? (
                            <div className="flex-1 flex items-center min-h-[44px] px-3 rounded-[24px] border-2 border-white bg-[#09090b] gap-3">
                                <button
                                    type="button"
                                    onClick={handleCancelRecording}
                                    className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center border border-white/20 text-neutral-400 hover:bg-white/10 hover:text-white transition-colors"
                                    aria-label="Discard recording"
                                >
                                    <FiTrash2 className="w-4 h-4" />
                                </button>
                                <div className="flex flex-col items-center flex-1">
                                    <div className="flex items-center gap-2">
                                        <span className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
                                        <span className="text-base font-extrabold text-white tabular-nums">
                                            {formatVoiceDuration(recordingTime)}
                                        </span>
                                    </div>
                                    <span className="text-[11px] font-bold text-yellow-500/90">
                                        {recordingGestureHint === 'cancel' ? 'Release to cancel' : 'Tap ■ to stop'}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={openDmCamera}
                                    className="flex h-11 w-11 shrink-0 items-center justify-center"
                                    aria-label="Open camera"
                                >
                                    <span
                                        className="flex h-10 w-10 items-center justify-center rounded-[12px] p-0.5"
                                        style={{
                                            background:
                                                'linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777)',
                                        }}
                                    >
                                        <span className="flex h-full w-full items-center justify-center rounded-[10px] bg-black text-[#F5F5F5]">
                                            <FiCamera className="h-[22px] w-[22px]" />
                                        </span>
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAttachSheetOpen(true)}
                                    className="flex h-11 w-11 shrink-0 items-center justify-center"
                                    aria-label="Attach a file"
                                >
                                    <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-white p-0.5">
                                        <span className="flex h-full w-full items-center justify-center rounded-[10px] bg-black text-[#F5F5F5]">
                                            <FiPaperclip className="h-[22px] w-[22px]" />
                                        </span>
                                    </span>
                                </button>
                                <div className="flex min-h-11 min-w-0 flex-1 items-end rounded-[22px] bg-[#1C1C1E] py-1.5 pl-4 pr-1.5">
                                    <input
                                        type="text"
                                        value={messageText}
                                        onChange={(e) => {
                                            setMessageText(e.target.value);
                                        }}
                                        onKeyPress={(e) => {
                                            if (e.key === 'Enter') {
                                                handleSend();
                                            }
                                        }}
                                        placeholder={editingMessage ? 'Edit message…' : 'Message…'}
                                        className="search-field min-w-0 flex-1 border-0 bg-transparent py-1.5 text-[16px] text-white placeholder:text-[#8E8E93] shadow-none outline-none ring-0 focus:border-0 focus:shadow-none focus:outline-none focus:ring-0 focus-visible:border-0 focus-visible:shadow-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
                                    />
                                    {messageText.trim() && !(ENABLE_VOICE_NOTES && isRecording) ? (
                                        <button
                                            type="button"
                                            onClick={handleSend}
                                            className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3d9b8f] text-white"
                                            aria-label="Send"
                                        >
                                            <FiSend className="h-4 w-4" />
                                        </button>
                                    ) : null}
                                </div>
                            </>
                        )}
                        {ENABLE_VOICE_NOTES ? (
                        <button
                            ref={micCaptureRef}
                            type="button"
                            onPointerDown={handleMicPointerDown}
                            onPointerMove={handleMicPointerMove}
                            onPointerUp={handleMicPointerUp}
                            onPointerCancel={handleMicPointerUp}
                            className={`flex-shrink-0 rounded-full p-2.5 transition-all shadow-sm border touch-none select-none ${
                                isRecording
                                    ? 'bg-yellow-500 text-black border-white'
                                    : 'bg-gradient-to-br from-gray-300 via-yellow-500 to-gray-500 text-white border-yellow-300'
                            }`}
                            aria-label={isRecording ? 'Stop recording' : 'Record voice message'}
                            title={isRecording ? 'Tap to stop' : 'Tap to record'}
                        >
                            {isRecording ? (
                                <FiSquare className="w-5 h-5 sm:w-6 sm:h-6" />
                            ) : (
                                <FiMic className="w-5 h-5 sm:w-6 sm:h-6" />
                            )}
                        </button>
                        ) : null}
                    </div>
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={(e) => handlePickedDmFile(e, false)}
                        accept="image/*,video/*"
                        className="hidden"
                    />
                    <input
                        type="file"
                        ref={cameraInputRef}
                        onChange={(e) => handlePickedDmFile(e, true)}
                        accept="image/*,video/*"
                        capture="environment"
                        className="hidden"
                    />
                    <input
                        type="file"
                        ref={documentInputRef}
                        onChange={(e) => handlePickedDmFile(e, false)}
                        className="hidden"
                    />
                </div>
                ) : null}
            </div>

            {attachSheetOpen ? (
                <div
                    className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
                    onClick={() => setAttachSheetOpen(false)}
                >
                    <div
                        className="w-full max-w-md rounded-t-2xl bg-[#111B21] px-3 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-label="Attach a file"
                    >
                        <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-white/35" />
                        <div className="mb-3 flex justify-around">
                            <button
                                type="button"
                                className="flex w-24 flex-col items-center gap-2 text-[12px] font-medium text-[#E9EDEF]"
                                onClick={() => {
                                    setAttachSheetOpen(false);
                                    fileInputRef.current?.click();
                                }}
                            >
                                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1F2C34] text-[#53BDEB]">
                                    <FiImage className="h-6 w-6" />
                                </span>
                                Gallery
                            </button>
                            <button
                                type="button"
                                className="flex w-24 flex-col items-center gap-2 text-[12px] font-medium text-[#E9EDEF]"
                                onClick={() => {
                                    openDmCamera();
                                }}
                            >
                                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1F2C34] text-[#FF4D9A]">
                                    <FiCamera className="h-6 w-6" />
                                </span>
                                Camera
                            </button>
                            <button
                                type="button"
                                className="flex w-24 flex-col items-center gap-2 text-[12px] font-medium text-[#E9EDEF]"
                                onClick={() => {
                                    setAttachSheetOpen(false);
                                    documentInputRef.current?.click();
                                }}
                            >
                                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1F2C34] text-[#A78BFA]">
                                    <FiFileText className="h-6 w-6" />
                                </span>
                                Document
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}

            {contextMenu?.message && (
                <div
                    className="fixed inset-0 z-50 flex items-end justify-center"
                    style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}
                    onClick={dismissMessageSheet}
                >
                    <div
                        className="w-[min(400px,calc(100%-32px))] max-h-[78%] overflow-hidden rounded-t-3xl border border-b-0 border-white/[0.08] bg-[#03091B]"
                        style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Message actions"
                    >
                        <div className="flex justify-center py-2">
                            <div className="h-1 w-10 rounded-full bg-white/30" />
                        </div>
                        <p className="border-b border-white/10 px-4 pb-2.5 text-center text-xs text-[#9CA3AF]">
                            {formatTimestamp(contextMenu.message.timestamp)}
                        </p>
                        <div className="flex justify-between border-b border-white/10 px-3.5 py-3">
                            {['❤️', '😂', '🔥', '👍', '😮', '😢'].map((emoji) => (
                                <button
                                    key={emoji}
                                    type="button"
                                    aria-label={`React ${emoji}`}
                                    onClick={() => reactToOpenMessage(emoji)}
                                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.08] text-[22px]"
                                >
                                    {emoji}
                                </button>
                            ))}
                        </div>
                        <div className="max-h-80 overflow-y-auto">
                            {contextMenu.message.isFromMe && !isGroupThread ? (
                                <button type="button" onClick={handleEditMessage} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]">
                                    <FiEdit3 className="h-5 w-5" />
                                    <span>Edit</span>
                                </button>
                            ) : null}
                            <button type="button" onClick={handleReply} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]">
                                <FiCornerUpLeft className="h-5 w-5" />
                                <span>Reply</span>
                            </button>
                            {contextMenu.message.storyId ? (
                                <button type="button" onClick={handleViewStory} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]">
                                    <FiImage className="h-5 w-5" />
                                    <span>View story</span>
                                </button>
                            ) : null}
                            <button
                                type="button"
                                onClick={() => {
                                    setMessageForSticker(contextMenu.message);
                                    setShowStickerPicker(true);
                                    closeContextMenu();
                                }}
                                className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]"
                            >
                                <BsEmojiSmile className="h-5 w-5" />
                                <span>Add sticker</span>
                            </button>
                            <button type="button" onClick={handleForward} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]">
                                <FaPaperPlane className="h-5 w-5" />
                                <span>Forward</span>
                            </button>
                            {contextMenu.message.text ? (
                                <button type="button" onClick={() => { void handleCopyMessage(); }} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]">
                                    <FiCopy className="h-5 w-5" />
                                    <span>Copy text</span>
                                </button>
                            ) : null}
                            {contextMenu.message.isFromMe ? (
                                <button type="button" onClick={handleDeleteMessage} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#EF4444]">
                                    <FiTrash2 className="h-5 w-5" />
                                    <span>Delete message</span>
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const target = contextMenu.message.senderHandle || handle;
                                            if (!target) return;
                                            closeContextMenu();
                                            navigate(`/user/${encodeURIComponent(target)}`);
                                        }}
                                        className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#F9FAFB]"
                                    >
                                        <FiUser className="h-5 w-5" />
                                        <span>View profile</span>
                                    </button>
                                    <button type="button" onClick={handleReport} className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left text-base font-medium text-[#EF4444]">
                                        <FiAlertCircle className="h-5 w-5" />
                                        <span>Report</span>
                                    </button>
                                </>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={closeContextMenu}
                            className="mx-4 mt-1 mb-1 w-[calc(100%-32px)] rounded-xl bg-white/[0.08] py-3.5 text-center text-base font-semibold text-[#E5E7EB]"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {/* Sticker Picker Modal */}
            {showStickerPicker && (
                <div
                    className="fixed inset-0 bg-black/80 z-50 flex items-end justify-center"
                    onClick={() => { messageForStickerRef.current = null; setShowStickerPicker(false); setMessageForSticker(null); }}
                >
                    <div
                        className="bg-gray-900 rounded-t-3xl w-full max-w-md max-h-[60vh] overflow-y-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="sticky top-0 bg-gray-900 border-b border-gray-700 px-4 py-3 flex items-center justify-between">
                            <h3 className="text-white font-semibold">Add Sticker</h3>
                            <button
                                onClick={() => { messageForStickerRef.current = null; setShowStickerPicker(false); setMessageForSticker(null); }}
                                className="text-gray-400 hover:text-white"
                            >
                                <FiChevronLeft className="w-6 h-6 rotate-180" />
                            </button>
                        </div>

                        <div className="p-4 grid grid-cols-4 gap-4">
                            {/* Common Emoji Stickers */}
                            {['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😙', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '😵', '🤯', '🤠', '🥳', '🥸', '😎', '🤓', '🧐', '😕', '😟', '🙁', '☹️', '😮', '😯', '😲', '😳', '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖', '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾'].map((emoji) => (
                                <button
                                    key={emoji}
                                    onClick={() => handleSendSticker(emoji)}
                                    className="text-4xl hover:bg-gray-800 rounded-2xl p-4 transition-colors flex items-center justify-center aspect-square"
                                >
                                    {emoji}
                                </button>
                            ))}
                        </div>

                        {/* Additional sticker categories */}
                        <div className="p-4 border-t border-gray-700">
                            <h4 className="text-white font-semibold mb-3">Hearts</h4>
                            <div className="grid grid-cols-6 gap-3">
                                {['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟'].map((emoji) => (
                                    <button
                                        key={emoji}
                                        onClick={() => handleSendSticker(emoji)}
                                        className="text-3xl hover:bg-gray-800 rounded-xl p-3 transition-colors flex items-center justify-center aspect-square"
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="p-4 border-t border-gray-700">
                            <h4 className="text-white font-semibold mb-3">Gestures</h4>
                            <div className="grid grid-cols-6 gap-3">
                                {['👍', '👎', '👊', '✊', '🤛', '🤜', '🤞', '✌️', '🤟', '🤘', '🤙', '👌', '🤌', '🤏', '👇', '☝️', '👆', '👈', '👉', '👋', '🤚', '🖐', '✋', '🖖', '👏', '🙌', '🤲', '🤝', '🙏'].map((emoji) => (
                                    <button
                                        key={emoji}
                                        onClick={() => handleSendSticker(emoji)}
                                        className="text-3xl hover:bg-gray-800 rounded-xl p-3 transition-colors flex items-center justify-center aspect-square"
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Sticker reaction pop → fly-to-card animation */}
            {stickerReactionAnimation && (
                <>
                    <style dangerouslySetInnerHTML={{ __html: [
                        '@keyframes sticker-pop-big{',
                        '0%{transform:translate(-50%,-50%) scale(0.4);opacity:.9}',
                        '70%{transform:translate(-50%,-50%) scale(2.9);opacity:1}',
                        '100%{transform:translate(-50%,-50%) scale(2.5);opacity:1}',
                        '}'
                    ].join('') }} />
                    <div className="fixed inset-0 pointer-events-none z-[100]" aria-hidden>
                        <span
                            className="absolute text-[180px] leading-none select-none"
                            style={(() => {
                                const base: React.CSSProperties = { fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif' };
                                if (stickerReactionAnimation.phase === 'pop') {
                                    return { ...base, left: '50%', top: '50%', transform: 'translate(-50%, -50%) scale(2.5)', animation: 'sticker-pop-big 0.35s ease-out forwards' };
                                }
                                const rect = stickerReactionAnimation.targetRect;
                                if (rect) {
                                    return { ...base, left: rect.left + rect.width / 2, top: rect.top + rect.height / 2, transform: 'translate(-50%, -50%) scale(0.35)', transition: 'transform 0.4s ease-in-out, left 0.4s ease-in-out, top 0.4s ease-in-out' };
                                }
                                return { ...base, left: '50%', top: '50%', transform: 'translate(-50%, -50%) scale(2.5)' };
                            })()}
                        >
                            {stickerReactionAnimation.emoji}
                        </span>
                    </div>
                </>
            )}

            {/* Forward Message Modal */}
            {forwardingMessage && (
                <div
                    className="fixed inset-0 bg-black/80 z-50 flex items-end justify-center"
                    onClick={() => {
                        setForwardingMessage(null);
                        setAvailableConversations([]);
                    }}
                >
                    <div
                        className="bg-gray-900 rounded-t-3xl w-full max-w-md max-h-[60vh] overflow-y-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="sticky top-0 bg-gray-900 border-b border-gray-700 px-4 py-3 flex items-center justify-between">
                            <h3 className="text-white font-semibold">Forward Message</h3>
                            <button
                                onClick={() => {
                                    setForwardingMessage(null);
                                    setAvailableConversations([]);
                                }}
                                className="text-gray-400 hover:text-white"
                            >
                                <FiX className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-4">
                            {availableConversations.length === 0 ? (
                                <div className="text-center text-gray-400 py-8">
                                    No other conversations to forward to
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    {availableConversations.map((conv) => (
                                        <button
                                            key={conv.otherHandle}
                                            onClick={() => handleForwardToConversation(conv.otherHandle)}
                                            className="w-full flex items-center gap-3 p-3 hover:bg-gray-800 rounded-lg transition-colors text-left"
                                        >
                                            <Avatar
                                                name={conv.otherHandle}
                                                src={getAvatarForHandle(conv.otherHandle)}
                                                size="md"
                                            />
                                            <div className="flex-1 min-w-0">
                                                <div className="font-medium text-white truncate">
                                                    {conv.otherHandle}
                                                </div>
                                                {conv.lastMessage && (
                                                    <div className="text-xs text-gray-400 truncate">
                                                        {conv.lastMessage.text || 'Photo'}
                                                    </div>
                                                )}
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Report Message Modal */}
            {reportingMessage && (
                <div
                    className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
                    onClick={() => {
                        setReportingMessage(null);
                        setReportReason('');
                    }}
                >
                    <div
                        className="bg-gray-900 rounded-2xl w-full max-w-md p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-white font-semibold text-lg">Report Message</h3>
                            <button
                                onClick={() => {
                                    setReportingMessage(null);
                                    setReportReason('');
                                }}
                                className="text-gray-400 hover:text-white"
                            >
                                <FiX className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="mb-4">
                            <p className="text-gray-400 text-sm mb-2">
                                Why are you reporting this message?
                            </p>
                            <div className="space-y-2">
                                {[
                                    'Spam',
                                    'Harassment or bullying',
                                    'Inappropriate content',
                                    'False information',
                                    'Other'
                                ].map((reason) => (
                                    <button
                                        key={reason}
                                        onClick={() => setReportReason(reason)}
                                        className={`w-full text-left px-4 py-2 rounded-lg transition-colors ${
                                            reportReason === reason
                                                ? 'bg-blue-600 text-white'
                                                : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
                                        }`}
                                    >
                                        {reason}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => {
                                    setReportingMessage(null);
                                    setReportReason('');
                                }}
                                className="flex-1 px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleSubmitReport}
                                disabled={!reportReason.trim()}
                                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                Report
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showChatInfo && (handle || groupId) && (
                <div
                    className="fixed inset-0 z-50 flex items-end justify-center bg-black/80"
                    onClick={() => setShowChatInfo(false)}
                >
                    <div
                        className="relative w-full max-w-md max-h-[80%] overflow-hidden rounded-t-3xl border border-b-0 border-white/10"
                        style={{
                            backgroundColor: '#03091B',
                            backgroundImage: 'linear-gradient(160deg, #03091B 0%, #071330 42%, #160830 78%, #0A051C 100%)',
                            paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
                        }}
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Chat Info"
                    >
                        <div className="flex items-center justify-between border-b border-white/[0.12] px-4 py-3">
                            <h3 className="text-base font-semibold text-white">Chat Info</h3>
                            <button type="button" onClick={() => setShowChatInfo(false)} aria-label="Close">
                                <FiX className="h-6 w-6 text-white" />
                            </button>
                        </div>
                        <div className="max-h-[480px] overflow-y-auto px-4 pb-7 pt-4">
                            {isGroupThread && groupId ? (
                                <>
                                    <div className="mb-5 flex items-center gap-4">
                                        <Avatar src={groupAvatarUrl} name={groupDisplayName} size={56} />
                                        <div className="min-w-0 flex-1">
                                            <h4 className="truncate text-lg font-semibold text-white">{groupDisplayName}</h4>
                                            <p className="mt-0.5 text-sm text-[#E2E8F0]">Group chat</p>
                                        </div>
                                    </div>
                                    {canInviteGroup ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowChatInfo(false);
                                                setInviteMemberOpen(true);
                                            }}
                                            className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-black"
                                        >
                                            <FiUserPlus className="h-4 w-4" />
                                            Invite people
                                        </button>
                                    ) : (
                                        <p className="mb-2 text-xs leading-[18px] text-[#94A3B8]">
                                            Only a group admin can invite people to this chat.
                                        </p>
                                    )}
                                    {canInviteGroup ? (
                                        editingGroupName ? (
                                            <div className="mb-2">
                                                <input
                                                    value={renameDraft}
                                                    onChange={(e) => setRenameDraft(e.target.value)}
                                                    maxLength={120}
                                                    placeholder="Group name"
                                                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                                                />
                                                <div className="mt-2 flex justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditingGroupName(false)}
                                                        className="px-3 py-2 text-sm font-semibold text-[#94A3B8]"
                                                    >
                                                        Cancel
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={renameBusy}
                                                        onClick={() => {
                                                            if (!groupId) return;
                                                            const next = renameDraft.trim();
                                                            if (!next) return;
                                                            setRenameBusy(true);
                                                            void renameChatGroup(groupId, next)
                                                                .then((saved) => {
                                                                    setGroupDisplayName(saved?.name?.trim() || next);
                                                                    setEditingGroupName(false);
                                                                    window.dispatchEvent(
                                                                        new CustomEvent('conversationUpdated', {
                                                                            detail: { chat_group_id: groupId },
                                                                        }),
                                                                    );
                                                                })
                                                                .catch((error) => {
                                                                    setChatInfoAlert({
                                                                        title: 'Could not rename',
                                                                        message: chatGroupApiError(error, 'Could not rename this group right now.'),
                                                                        icon: 'alert',
                                                                        confirmButtonText: 'OK',
                                                                    });
                                                                })
                                                                .finally(() => setRenameBusy(false));
                                                        }}
                                                        className="rounded-lg bg-white px-3 py-2 text-sm font-bold text-black disabled:opacity-60"
                                                    >
                                                        {renameBusy ? 'Saving...' : 'Save name'}
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRenameDraft(groupDisplayName);
                                                    setEditingGroupName(true);
                                                }}
                                                className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-base font-medium text-white"
                                            >
                                                <FiEdit3 className="h-5 w-5" />
                                                <span>Edit group name</span>
                                            </button>
                                        )
                                    ) : null}
                                    <p className="px-4 pb-1 pt-2 text-xs font-bold text-[#94A3B8]">Members</p>
                                    {groupMembersLoading && groupMembers.length === 0 ? (
                                        <p className="px-4 py-2 text-sm text-[#94A3B8]">Loading members...</p>
                                    ) : (
                                        groupMembers.map((member) => {
                                            const label = member.handle || 'Member';
                                            const roleLabel = member.is_creator ? 'Creator' : member.role === 'admin' ? 'Admin' : '';
                                            const isSelf = !!user?.id && member.user_id === user.id;
                                            return (
                                                <button
                                                    key={member.user_id}
                                                    type="button"
                                                    onClick={() => {
                                                        if (canInviteGroup && !isSelf && !member.is_creator) {
                                                            setManagedMember(member);
                                                            return;
                                                        }
                                                        if (!member.handle) return;
                                                        setShowChatInfo(false);
                                                        navigate(`/user/${encodeURIComponent(member.handle)}`);
                                                    }}
                                                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left"
                                                >
                                                    <Avatar src={member.avatar_url || getAvatarForHandle(label)} name={label.split('@')[0] || 'Member'} size={36} />
                                                    <span className="min-w-0 flex-1">
                                                        <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
                                                            <span className="truncate">{label}</span>
                                                            <VerifiedBadge
                                                                accountType={
                                                                    accountTypeShownForHandle(member.handle, member.account_type, user) ??
                                                                    member.account_type
                                                                }
                                                                size={13}
                                                            />
                                                        </span>
                                                        {roleLabel ? (
                                                            <span
                                                                className={`block text-xs ${
                                                                    member.is_creator
                                                                        ? 'font-semibold text-[#FF4D9A]'
                                                                        : 'text-[#94A3B8]'
                                                                }`}
                                                            >
                                                                {roleLabel}
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                </button>
                                            );
                                        })
                                    )}
                                    {managedMember ? (
                                        <div className="mt-2 rounded-xl border border-white/10 p-2">
                                            <p className="px-2 py-1 text-sm font-semibold text-white">{managedMember.handle}</p>
                                            <button
                                                type="button"
                                                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-white"
                                                onClick={() => {
                                                    if (!managedMember.handle) return;
                                                    setShowChatInfo(false);
                                                    setManagedMember(null);
                                                    navigate(`/user/${encodeURIComponent(managedMember.handle)}`);
                                                }}
                                            >
                                                View profile
                                            </button>
                                            <button
                                                type="button"
                                                disabled={memberActionBusy || !groupId}
                                                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-white disabled:opacity-60"
                                                onClick={() => {
                                                    if (!groupId) return;
                                                    const next = managedMember.role === 'admin' ? 'member' : 'admin';
                                                    setMemberActionBusy(true);
                                                    void setChatGroupMemberRole(groupId, managedMember.user_id, next)
                                                        .then(() => {
                                                            setManagedMember(null);
                                                            return fetchChatGroupMembers(groupId);
                                                        })
                                                        .then((payload) => {
                                                            setGroupMembers(payload.items);
                                                            window.dispatchEvent(
                                                                new CustomEvent('conversationUpdated', {
                                                                    detail: { chat_group_id: groupId },
                                                                }),
                                                            );
                                                        })
                                                        .catch((error) => {
                                                            setChatInfoAlert({
                                                                title: 'Could not update admin',
                                                                message: chatGroupApiError(error, 'Could not change that role right now.'),
                                                                icon: 'alert',
                                                                confirmButtonText: 'OK',
                                                            });
                                                        })
                                                        .finally(() => setMemberActionBusy(false));
                                                }}
                                            >
                                                {managedMember.role === 'admin' ? 'Dismiss as admin' : 'Make group admin'}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={memberActionBusy}
                                                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#EF4444] disabled:opacity-60"
                                                onClick={() => {
                                                    if (!groupId) return;
                                                    const target = managedMember;
                                                    setChatInfoAlert({
                                                        title: `Remove @${target.handle}?`,
                                                        message: 'They will need a new invite to come back.',
                                                        icon: 'alert',
                                                        confirmButtonText: 'Remove',
                                                        cancelButtonText: 'Cancel',
                                                        showCancelButton: true,
                                                        onConfirm: () => {
                                                            setMemberActionBusy(true);
                                                            void removeChatGroupMember(groupId, target.user_id)
                                                                .then(() => fetchChatGroupMembers(groupId))
                                                                .then((payload) => {
                                                                    setManagedMember(null);
                                                                    setGroupMembers(payload.items);
                                                                    window.dispatchEvent(
                                                                        new CustomEvent('conversationUpdated', {
                                                                            detail: { chat_group_id: groupId },
                                                                        }),
                                                                    );
                                                                })
                                                                .catch((error) => {
                                                                    setChatInfoAlert({
                                                                        title: 'Could not remove',
                                                                        message: chatGroupApiError(error, 'Could not remove that person right now.'),
                                                                        icon: 'alert',
                                                                        confirmButtonText: 'OK',
                                                                    });
                                                                })
                                                                .finally(() => setMemberActionBusy(false));
                                                        },
                                                    });
                                                }}
                                            >
                                                Remove from group
                                            </button>
                                        </div>
                                    ) : null}
                                    {isGroupCreator ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (!groupId) return;
                                                setChatInfoAlert({
                                                    title: `Delete "${groupDisplayName}"?`,
                                                    message: 'This removes the group for everyone in it.',
                                                    icon: 'alert',
                                                    confirmButtonText: 'Delete group',
                                                    cancelButtonText: 'Cancel',
                                                    showCancelButton: true,
                                                    onConfirm: () => {
                                                        void (async () => {
                                                            try {
                                                                await deleteChatGroup(groupId);
                                                                setShowChatInfo(false);
                                                                navigate('/inbox');
                                                            } catch (error) {
                                                                setChatInfoAlert({
                                                                    title: 'Could not delete group',
                                                                    message: chatGroupApiError(error, 'Could not delete this group right now.'),
                                                                    icon: 'alert',
                                                                    confirmButtonText: 'OK',
                                                                });
                                                            }
                                                        })();
                                                    },
                                                });
                                            }}
                                            className="mt-2 flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-base font-semibold text-[#EF4444]"
                                        >
                                            <FiTrash2 className="h-5 w-5" />
                                            <span>Delete group</span>
                                        </button>
                                    ) : (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!groupId) return;
                                            setChatInfoAlert({
                                                title: `Leave "${groupDisplayName}"?`,
                                                message: 'You can be invited again later.',
                                                icon: 'info',
                                                confirmButtonText: 'Leave group',
                                                cancelButtonText: 'Cancel',
                                                showCancelButton: true,
                                                onConfirm: () => {
                                                    void (async () => {
                                                        try {
                                                            await leaveChatGroup(groupId);
                                                            setShowChatInfo(false);
                                                            navigate('/inbox');
                                                        } catch (error) {
                                                            console.error('Error leaving group:', error);
                                                            setChatInfoAlert({
                                                                title: 'Action failed',
                                                                message: chatGroupApiError(error, 'Could not leave this group right now.'),
                                                                icon: 'alert',
                                                                confirmButtonText: 'OK',
                                                            });
                                                        }
                                                    })();
                                                },
                                            });
                                        }}
                                        className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-base font-semibold text-[#EF4444]"
                                    >
                                        <FiXCircle className="h-5 w-5" />
                                        <span>Leave Group</span>
                                    </button>
                                    )}
                                </>
                            ) : (
                                <>
                                    <div className="mb-5 flex items-center gap-4">
                                        <Avatar
                                            name={(handle ?? '').split('@')[0] || 'User'}
                                            src={otherUserAvatar || getAvatarForHandle(handle ?? '')}
                                            size={56}
                                        />
                                        <div className="min-w-0 flex-1">
                                            <h4 className="flex items-center gap-1.5 text-lg font-semibold text-white">
                                                <span className="truncate">{handle ?? ''}</span>
                                                {handle ? (
                                                    <VerifiedBadge
                                                        accountType={
                                                            otherUserAccountType ||
                                                            messages.find(
                                                                (m) =>
                                                                    !m.isFromMe &&
                                                                    m.senderAccountType &&
                                                                    String(m.senderHandle || '').trim().toLowerCase() ===
                                                                        String(handle || '').trim().toLowerCase(),
                                                            )?.senderAccountType
                                                        }
                                                        size={15}
                                                    />
                                                ) : null}
                                            </h4>
                                            {dmPresenceLabel ? <p className="mt-0.5 text-sm text-[#E2E8F0]">{dmPresenceLabel}</p> : null}
                                        </div>
                                    </div>
                                    <p className="mb-1 text-xs text-[#94A3B8]">Your sent messages</p>
                                    <p className="mb-2 text-[11px] text-[#94A3B8]">Passport colours from View Profile (saved on this device).</p>
                                    <div className="mb-4 flex rounded-xl border border-[#374151] bg-black/30 p-0.5">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDmSentStyle('blue');
                                                setDmSentBubblePreference('blue');
                                            }}
                                            className="flex-1 rounded-[10px] py-2.5 text-sm font-semibold"
                                            style={dmSentStyle === 'blue' ? { background: 'linear-gradient(135deg, #22C55E, #FFD400, #FF4D9A)', color: '#111111' } : { color: '#9CA3AF' }}
                                        >
                                            Sea glass
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDmSentStyle('green');
                                                setDmSentBubblePreference('green');
                                            }}
                                            className="flex-1 rounded-[10px] py-2.5 text-sm font-semibold"
                                            style={dmSentStyle === 'green' ? { backgroundColor: '#c4a574', color: '#FFFFFF' } : { color: '#9CA3AF' }}
                                        >
                                            Brass
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!handle) return;
                                            setShowChatInfo(false);
                                            navigate(`/user/${encodeURIComponent(handle)}`);
                                        }}
                                        className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-base font-medium text-white"
                                    >
                                        <FiUser className="h-5 w-5" />
                                        <span>View Profile</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!user?.handle || !handle) return;
                                            void (async () => {
                                                try {
                                                    if (isMuted) {
                                                        await unmuteConversation(user.handle, handle);
                                                        setIsMuted(false);
                                                    } else {
                                                        await muteConversation(user.handle, handle);
                                                        setIsMuted(true);
                                                    }
                                                    setShowChatInfo(false);
                                                } catch (error) {
                                                    console.error('Error toggling mute:', error);
                                                    setChatInfoAlert({
                                                        title: 'Action failed',
                                                        message: 'Could not update mute state right now.',
                                                        icon: 'alert',
                                                        confirmButtonText: 'OK',
                                                    });
                                                }
                                            })();
                                        }}
                                        className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-base font-medium text-white"
                                    >
                                        <FiMic className="h-5 w-5" />
                                        <span>{isMuted ? 'Unmute Notifications' : 'Mute Notifications'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!user?.handle || !handle) return;
                                            if (isBlocked) {
                                                void (async () => {
                                                    try {
                                                        await unblockUser(user.handle, handle);
                                                        setIsBlocked(false);
                                                        setShowChatInfo(false);
                                                    } catch (error) {
                                                        console.error('Error unblocking user:', error);
                                                        setChatInfoAlert({
                                                            title: 'Action failed',
                                                            message: 'Could not unblock this user right now.',
                                                            icon: 'alert',
                                                            confirmButtonText: 'OK',
                                                        });
                                                    }
                                                })();
                                                return;
                                            }
                                            setChatInfoAlert({
                                                title: `Block ${handle}?`,
                                                message: "You won't receive messages from them.",
                                                icon: 'alert',
                                                confirmButtonText: 'Block',
                                                cancelButtonText: 'Cancel',
                                                showCancelButton: true,
                                                onConfirm: () => {
                                                    if (!user?.handle || !handle) return;
                                                    void (async () => {
                                                        try {
                                                            await blockUser(user.handle, handle);
                                                            setIsBlocked(true);
                                                            setShowChatInfo(false);
                                                            navigate('/inbox');
                                                        } catch (error) {
                                                            console.error('Error blocking user:', error);
                                                            setChatInfoAlert({
                                                                title: 'Action failed',
                                                                message: 'Could not block this user right now.',
                                                                icon: 'alert',
                                                                confirmButtonText: 'OK',
                                                            });
                                                        }
                                                    })();
                                                },
                                            });
                                        }}
                                        className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-base font-medium text-[#EF4444]"
                                    >
                                        <FiAlertCircle className="h-5 w-5" />
                                        <span>{isBlocked ? 'Unblock User' : 'Block User'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!user?.handle || !handle) return;
                                            setChatInfoAlert({
                                                title: `Delete conversation with ${handle}?`,
                                                message: 'This cannot be undone.',
                                                icon: 'alert',
                                                confirmButtonText: 'Delete',
                                                cancelButtonText: 'Cancel',
                                                showCancelButton: true,
                                                onConfirm: () => {
                                                    if (!user?.handle || !handle) return;
                                                    void (async () => {
                                                        try {
                                                            await deleteConversation(user.handle, handle);
                                                            setShowChatInfo(false);
                                                            navigate('/inbox');
                                                        } catch (error) {
                                                            console.error('Error deleting conversation:', error);
                                                            setChatInfoAlert({
                                                                title: 'Action failed',
                                                                message: 'Could not delete this conversation right now.',
                                                                icon: 'alert',
                                                                confirmButtonText: 'OK',
                                                            });
                                                        }
                                                    })();
                                                },
                                            });
                                        }}
                                        className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-base font-medium text-[#EF4444]"
                                    >
                                        <FiXCircle className="h-5 w-5" />
                                        <span>Delete Conversation</span>
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {isGroupThread && groupId ? (
                <InviteMemberToGroupModal
                    isOpen={inviteMemberOpen}
                    onClose={() => setInviteMemberOpen(false)}
                    groupId={groupId}
                    groupName={groupDisplayName}
                />
            ) : null}

            {/* Scenes modal: tap shared post in DM to view fullscreen; close returns to DM feed */}
            {scenesOpen && selectedPostForScenes && user?.id && (
                <ScenesModal
                    post={selectedPostForScenes}
                    isOpen={scenesOpen}
                    onClose={() => {
                        setScenesOpen(false);
                        setSelectedPostForScenes(null);
                    }}
                    onLike={async () => {
                        try {
                            const updated = await toggleLike(user.id!, selectedPostForScenes.id, selectedPostForScenes);
                            setSelectedPostForScenes(updated);
                            setSharedPosts(prev => ({ ...prev, [updated.id]: updated }));
                        } catch (_) { /* ignore */ }
                    }}
                    onFollow={async () => {
                        try {
                            const { toggleFollow: tf } = await import('../api/client');
                            await tf(selectedPostForScenes.userHandle);
                            setSelectedPostForScenes(prev => prev ? { ...prev, isFollowing: !prev.isFollowing } : null);
                        } catch (_) { /* ignore */ }
                    }}
                    onShare={async () => {}}
                    onOpenComments={() => navigate(`/post/${selectedPostForScenes.id}`)}
                    onReclip={async () => {}}
                />
            )}
            <GazetteerAlertSheet
                visible={chatInfoAlert != null}
                title={chatInfoAlert?.title ?? ''}
                message={chatInfoAlert?.message}
                icon={chatInfoAlert?.icon ?? 'alert'}
                showIcon={chatInfoAlert?.showIcon}
                confirmButtonText={chatInfoAlert?.confirmButtonText ?? 'OK'}
                cancelButtonText={chatInfoAlert?.cancelButtonText}
                showCancelButton={chatInfoAlert?.showCancelButton}
                onConfirm={() => {
                    const action = chatInfoAlert?.onConfirm;
                    setChatInfoAlert(null);
                    action?.();
                }}
                onDismiss={() => setChatInfoAlert(null)}
            />
            <CreateCameraSheet
                visible={dmCameraMode != null}
                mode={dmCameraMode ?? 'photo'}
                canSwitchMode
                maxVideoSeconds={15}
                countdown
                onModeChange={setDmCameraMode}
                onClose={() => setDmCameraMode(null)}
                onCapture={acceptDmCameraCapture}
            />
        </div>
    );
}

