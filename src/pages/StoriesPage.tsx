import React from 'react';
import { Navigate, useNavigate, useLocation } from 'react-router-dom';
import { parsePublicShareLink } from '../utils/publicShareLink';
import { FiX, FiChevronRight, FiChevronLeft, FiMessageCircle, FiThumbsUp, FiVolume2, FiVolumeX, FiMaximize2, FiSend, FiLink, FiCopy, FiPlus, FiCheck } from 'react-icons/fi';
import Avatar from '../components/Avatar';
import { useAuth } from '../context/Auth';
import { fetchStoryGroups, fetchUserStories, markStoryViewed, incrementStoryViews, addStoryReaction, addStoryReply, fetchFollowedUsersStoryGroups, fetchStoryGroupByHandle, sortStoriesNewestFirst, getLastStoriesLoadSource, fetchStoryInsights, storyViewerIdentities } from '../api/stories';
import {
    deliverStoryReactionToInbox,
    deliverStoryReplyToInbox,
} from '../utils/sendStoryInteractionToInbox';
import Swal from 'sweetalert2';
import { bottomSheet } from '../utils/swalBottomSheet';
import { isProfilePrivate, canSendMessage, createFollowRequest } from '../api/privacy';
import { getFollowedUsers, getPostById, toggleFollowForPost, getState, setFollowState, getFollowState, getAccountTypeForHandle } from '../api/posts';
import { showToast } from '../utils/toast';
import ScenesModal from '../components/ScenesModal';
import { reclipPost } from '../api/posts';
import { getAvatarForHandle, resolveAvatarForUser } from '../api/users';
import VerifiedBadge from '../components/VerifiedBadge';
import { timeAgo } from '../utils/timeAgo';
import { captureVideoFrameDataUrl, captureVideoFrameFromElement } from '../utils/captureVideoFrame';
import { storyHasRenderableMedia } from '../utils/storyMediaNative';
import { storyTextFontSize } from '../utils/storyTextStyleNative';
import { isTextCardStyleId, TEXT_CARD_STYLES, textCardStyleBackground } from '../utils/textCardStyles';
import { FEED_TEXT_CARD_FONT_WEB, feedTextCardType } from '../utils/textCardFeedType';
import { StoryLinkStory } from '../components/stories/StoryLinkCard';
import StoryProfileShareCard from '../components/stories/StoryProfileShareCard';
import { profileShareHandleFromText } from '../utils/profileShareStory';
import { isPastedLinkStory, storyPastedLinkUrl } from '../utils/storyPastedLink';
import { siblingJpegFromVideoUrl } from '../utils/postMedia';
import { toggleFollow, fetchFollowing } from '../api/client';
import { appendMessage } from '../api/messages';
import { buildStoryDmText } from '../utils/dmStoryShare';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { FiUserPlus, FiUserCheck } from 'react-icons/fi';
import type { Story, StoryGroup, Post, StoryViewerIdentity } from '../types';
import { GLOBAL_VIDEO_MUTED_EVENT, getGlobalVideoMuted, setGlobalVideoMuted } from '../utils/globalVideoMute';
import StoriesPopIcon from '../components/StoriesPopIcon';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import GazetteerMenuSheet from '../components/GazetteerMenuSheet';
import {
    STORIES24_LOADING_HOLD_MS,
    STORIES24_SPLASH_EXIT_MS,
    FOLLOWED_SHORTS_EMPTY_TITLE,
    FOLLOWED_SHORTS_EMPTY_BODY,
    FOLLOWED_SHORTS_EMPTY_CTA,
    normalizeStories24Handle,
} from '../utils/stories24Rail';
import { firstUnviewedStoryIndex } from '../utils/storyViewerNav';

function storyHandleKey(handle?: string | null): string {
    return (handle || '').replace(/^@/, '').trim().toLowerCase();
}

function storyOpenStill(raw?: string): string {
    const value = (raw || '').trim();
    if (!value || value === 'public' || value === 'close_friends' || value === 'only_me') return '';
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(value)) return '';
    return value.startsWith('data:') ? value : rewriteMediaUrlForClient(value);
}

/** Play story files through this page's origin. Stored links often point at :8000, which the browser will not play. */
function storyPlaybackUrl(raw?: string | null): string {
    const value = (raw || '').trim();
    if (!value || value === 'public' || value === 'close_friends' || value === 'only_me') return '';
    if (value.startsWith('data:') || value.startsWith('blob:')) return value;
    return rewriteMediaUrlForClient(value);
}

function isVideoPlaybackUrl(raw?: string | null): boolean {
    return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test((raw || '').trim());
}

/** Still behind a shared-post card. Never a video URL — a second player leaves the card blank. */
function sharedPostStillUrl(post?: {
    mediaUrl?: string;
    videoPosterUrl?: string;
    thumbnailUrl?: string;
    mediaItems?: Array<{ url?: string; posterUrl?: string; thumbnailUrl?: string; thumbnail_url?: string }>;
} | null): string {
    if (!post) return '';
    const item = post.mediaItems?.[0];
    const candidates = [
        post.videoPosterUrl,
        post.thumbnailUrl,
        item?.posterUrl,
        item?.thumbnailUrl,
        item?.thumbnail_url,
        siblingJpegFromVideoUrl(post.mediaUrl || item?.url),
    ];
    for (const raw of candidates) {
        const url = storyPlaybackUrl(raw);
        if (!url || isVideoPlaybackUrl(url)) continue;
        return url;
    }
    return '';
}

/** Must match App.tsx `STORIES24_FROM_RAIL_HANDLE_KEY` — rail return + /feed navigation if `location.state` is dropped. */
const STORIES24_FROM_RAIL_HANDLE_KEY = 'clips:stories24OpenedFromRailHandle';

const SHARED_STORY_DEFAULT_GRADIENT = 'linear-gradient(135deg, #0f172a 0%, #111827 52%, #1f2937 100%)';
const sharedStoryPaletteCache = new Map<string, { c1: string; c2: string }>();

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function toHex(value: number): string {
    return clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0');
}

function rgbToHex(r: number, g: number, b: number): string {
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

async function extractPaletteFromImageUrl(imageUrl: string): Promise<{ c1: string; c2: string } | null> {
    if (!imageUrl) return null;
    if (sharedStoryPaletteCache.has(imageUrl)) return sharedStoryPaletteCache.get(imageUrl)!;
    try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = imageUrl;
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
        });
        const canvas = document.createElement('canvas');
        const sampleSize = 80;
        canvas.width = sampleSize;
        canvas.height = sampleSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

        let edgeR = 0;
        let edgeG = 0;
        let edgeB = 0;
        let edgeCount = 0;

        let allR = 0;
        let allG = 0;
        let allB = 0;
        let allCount = 0;

        for (let y = 0; y < sampleSize; y += 2) {
            for (let x = 0; x < sampleSize; x += 2) {
                const idx = (y * sampleSize + x) * 4;
                const alpha = data[idx + 3];
                if (alpha < 30) continue;
                const r = data[idx];
                const g = data[idx + 1];
                const b = data[idx + 2];

                allR += r;
                allG += g;
                allB += b;
                allCount += 1;

                const isEdge = x < 10 || y < 10 || x > sampleSize - 11 || y > sampleSize - 11;
                if (isEdge) {
                    edgeR += r;
                    edgeG += g;
                    edgeB += b;
                    edgeCount += 1;
                }
            }
        }

        if (allCount === 0) return null;
        const baseR = (edgeCount > 0 ? edgeR / edgeCount : allR / allCount);
        const baseG = (edgeCount > 0 ? edgeG / edgeCount : allG / allCount);
        const baseB = (edgeCount > 0 ? edgeB / edgeCount : allB / allCount);
        const avgR = allR / allCount;
        const avgG = allG / allCount;
        const avgB = allB / allCount;

        const colorA = rgbToHex(baseR * 0.58, baseG * 0.58, baseB * 0.58);
        const colorB = rgbToHex(avgR * 0.96 + 18, avgG * 0.96 + 18, avgB * 0.96 + 18);
        const palette = { c1: colorA, c2: colorB };
        sharedStoryPaletteCache.set(imageUrl, palette);
        return palette;
    } catch {
        return null;
    }
}

// Special Gazetteer world highlights configuration (mock stories only for now)
const GAZETTEER_WORLD_USER_ID = 'gazetteer-world';
const GAZETTEER_WORLD_HANDLE = 'Gazetteer@world highlights';

function isGazetteerWorldStoryGroup(group: { userId?: string; userHandle?: string }): boolean {
    return (
        group.userId === GAZETTEER_WORLD_USER_ID ||
        group.userHandle === GAZETTEER_WORLD_HANDLE
    );
}

function createGazetteerWorldStories(): Story[] {
    const now = Date.now();
    const twentyFourHours = 24 * 60 * 60 * 1000;
    const expiresAt = now + twentyFourHours;

    return [
        {
            id: 'gazetteer-world-1',
            userId: GAZETTEER_WORLD_USER_ID,
            userHandle: GAZETTEER_WORLD_HANDLE,
            text: 'World highlights: top Clips24 stories from around the globe today.',
            textStyle: {
                background: 'linear-gradient(145deg, #0f172a, #1d4ed8, #22c55e)',
                color: '#ffffff',
                size: 'medium',
            },
            createdAt: now - 2 * 60 * 60 * 1000,
            expiresAt,
            views: 0,
            hasViewed: false,
            reactions: [],
            replies: [],
        },
        {
            id: 'gazetteer-world-2',
            userId: GAZETTEER_WORLD_USER_ID,
            userHandle: GAZETTEER_WORLD_HANDLE,
            text: 'Gazetteer editors pick today’s must-see stories and news.',
            textStyle: {
                background: 'linear-gradient(145deg, #581c87, #db2777)',
                color: '#ffffff',
                size: 'medium',
            },
            createdAt: now - 4 * 60 * 60 * 1000,
            expiresAt,
            views: 0,
            hasViewed: false,
            reactions: [],
            replies: [],
        },
    ];
}

function withGazetteerWorldGroup(groups: StoryGroup[]): StoryGroup[] {
    // If backend ever creates this user, avoid duplicating it
    if (groups.some(g => g.userId === GAZETTEER_WORLD_USER_ID || g.userHandle === GAZETTEER_WORLD_HANDLE)) {
        return groups;
    }

    const gazetteerStories = createGazetteerWorldStories();

    const gazetteerGroup: StoryGroup = {
        userId: GAZETTEER_WORLD_USER_ID,
        userHandle: GAZETTEER_WORLD_HANDLE,
        name: 'Gazetteer World Highlights',
        avatarUrl: '/gazetteer logo 1/gazetteer logo 1.jpg',
        stories: gazetteerStories,
    };

    return [gazetteerGroup, ...groups];
}

export default function StoriesPage() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const shareFromUrl = parsePublicShareLink(location.pathname, location.search);
    const openUserHandle =
        location.state?.openUserHandle ||
        (shareFromUrl?.kind === 'story' ? shareFromUrl.handle : undefined);
    const openStoryId =
        location.state?.openStoryId ||
        (shareFromUrl?.kind === 'story' ? shareFromUrl.storyId : undefined);
    const fromDmViewStory = location.state?.fromDmViewStory === true;
    const fromStories24Rail = location.state?.fromStories24Rail === true;
    const skipStories24RailReturn = location.state?.skipStories24RailReturn === true;
    const soloMode = location.state?.soloMode === true;
    const railHandles = Array.isArray(location.state?.railHandles)
        ? (location.state.railHandles as string[])
        : [];
    const railHandlesKey = railHandles.join('|');

    /** True if we opened from Stories 24 rail (state or session handle match — avoids navigate(-1) → Inbox on mobile). */
    const stories24OpenFromFeedRail =
        fromStories24Rail ||
        (!skipStories24RailReturn &&
            typeof openUserHandle === 'string' &&
            (() => {
                try {
                    const stored = sessionStorage.getItem(STORIES24_FROM_RAIL_HANDLE_KEY);
                    if (!stored) return false;
                    return stored.trim().toLowerCase() === openUserHandle.trim().toLowerCase();
                } catch {
                    return false;
                }
            })());

    type Stories24NavState = { previewVideoUrl?: string; previewThumb?: string } | undefined;

    /** Signals feed rail to run the “drop back” shrink into the card (must match App.tsx `STORIES24_RAIL_RETURN_KEY`). Uses a JPEG frame for video so the overlay matches the static-image-only collapse path. */
    const persistStories24RailReturnAnimation = React.useCallback(
        async (storySnapshot: Story | undefined, navState: Stories24NavState) => {
            if (!openUserHandle || !stories24OpenFromFeedRail || skipStories24RailReturn) return;
            const previewVideoUrl = navState?.previewVideoUrl;
            let previewThumb = navState?.previewThumb;
            const mediaUrl = storySnapshot?.mediaUrl;
            const isVideo =
                storySnapshot?.mediaType === 'video' ||
                (!!mediaUrl && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(mediaUrl));

            if (!previewThumb && isVideo) {
                const fromPlayer = videoRef.current ? captureVideoFrameFromElement(videoRef.current) : undefined;
                previewThumb = fromPlayer ?? (mediaUrl ? await captureVideoFrameDataUrl(mediaUrl) : undefined);
            }

            try {
                sessionStorage.setItem(
                    'clips:stories24RailReturn',
                    JSON.stringify({
                        handle: openUserHandle,
                        previewVideoUrl,
                        previewThumb,
                    })
                );
            } catch {
                /* ignore */
            }
        },
        [openUserHandle, skipStories24RailReturn, stories24OpenFromFeedRail]
    );

    function clearStories24RailSessionHandle() {
        try {
            sessionStorage.removeItem(STORIES24_FROM_RAIL_HANDLE_KEY);
        } catch {
            /* ignore */
        }
    }

    const [storyGroups, setStoryGroups] = React.useState<StoryGroup[]>([]);
    const [currentGroupIndex, setCurrentGroupIndex] = React.useState(0);
    const [currentStoryIndex, setCurrentStoryIndex] = React.useState(0);
    const currentGroupIndexRef = React.useRef(0);
    const currentStoryIndexRef = React.useRef(0);
    const storyGroupsRef = React.useRef<StoryGroup[]>([]);
    
    // Keep refs in sync with state
    React.useEffect(() => {
        currentGroupIndexRef.current = currentGroupIndex;
    }, [currentGroupIndex]);
    
    React.useEffect(() => {
        currentStoryIndexRef.current = currentStoryIndex;
    }, [currentStoryIndex]);

    React.useEffect(() => {
        storyGroupsRef.current = storyGroups;
    }, [storyGroups]);
    const [loading, setLoading] = React.useState(true);
    const [viewingStories, setViewingStories] = React.useState(false);

    const stories24ContentReady = !loading && viewingStories;
    // Snappy Shorts splash (~480ms vibe + short exit) — never a multi-second roadblock.
    const feedCardHasNothingToPlay =
        skipStories24RailReturn &&
        !loading &&
        !viewingStories &&
        !storyGroups.some((group) => (group.stories || []).some(storyHasRenderableMedia));
    const [stories24HoldMinReady, setStories24HoldMinReady] = React.useState(false);
    const [stories24SplashExiting, setStories24SplashExiting] = React.useState(false);
    const [stories24SplashDone, setStories24SplashDone] = React.useState(false);

    React.useEffect(() => {
        const shouldHold =
            stories24OpenFromFeedRail &&
            (Boolean(openUserHandle) || skipStories24RailReturn) &&
            !feedCardHasNothingToPlay;
        if (!shouldHold) {
            setStories24HoldMinReady(false);
            setStories24SplashExiting(false);
            setStories24SplashDone(false);
            return;
        }
        setStories24HoldMinReady(false);
        setStories24SplashExiting(false);
        setStories24SplashDone(false);
        const t = window.setTimeout(() => setStories24HoldMinReady(true), STORIES24_LOADING_HOLD_MS);
        return () => window.clearTimeout(t);
    }, [
        feedCardHasNothingToPlay,
        openUserHandle,
        skipStories24RailReturn,
        stories24OpenFromFeedRail,
        location.key,
    ]);

    // Wait for the vibe hold + content, then play-to-pop out.
    const stories24SplashCanExit =
        stories24OpenFromFeedRail &&
        (Boolean(openUserHandle) || skipStories24RailReturn) &&
        stories24ContentReady &&
        stories24HoldMinReady &&
        !feedCardHasNothingToPlay;

    React.useEffect(() => {
        // Do not depend on stories24SplashExiting — flipping it true used to re-run
        // this effect, clear the dismiss timeout, and leave the splash stuck forever.
        if (!stories24SplashCanExit || stories24SplashDone) return;
        setStories24SplashExiting(true);
        const t = window.setTimeout(() => {
            setStories24SplashDone(true);
            setStories24SplashExiting(false);
        }, STORIES24_SPLASH_EXIT_MS);
        return () => window.clearTimeout(t);
    }, [stories24SplashCanExit, stories24SplashDone]);

    const showStories24HoldScreen =
        stories24OpenFromFeedRail &&
        (Boolean(openUserHandle) || skipStories24RailReturn) &&
        !feedCardHasNothingToPlay &&
        !stories24SplashDone;
    const openingStill = storyOpenStill(
        (location.state as { previewThumb?: string } | null)?.previewThumb,
    );

    const [autoOpeningStory, setAutoOpeningStory] = React.useState<boolean>(!!openUserHandle);
    const [progress, setProgress] = React.useState(0);
    const [paused, setPaused] = React.useState(false);
    const [isMuted, setIsMuted] = React.useState(getGlobalVideoMuted);
    const [hasVideo, setHasVideo] = React.useState(false);
    const [showEmojiPicker, setShowEmojiPicker] = React.useState(false);
    const [showReplyComposer, setShowReplyComposer] = React.useState(false);
    const [replyText, setReplyText] = React.useState('');
    const [showStoryShareModal, setShowStoryShareModal] = React.useState(false);
    const [storyDmOpen, setStoryDmOpen] = React.useState(false);
    const [storyDmContacts, setStoryDmContacts] = React.useState<Array<{ handle: string; avatarUrl?: string }>>([]);
    const [storyDmLoading, setStoryDmLoading] = React.useState(false);
    const [storyDmQuery, setStoryDmQuery] = React.useState('');
    const [storyDmSelected, setStoryDmSelected] = React.useState<string[]>([]);
    const [storyDmNote, setStoryDmNote] = React.useState('');
    const [storyDmSending, setStoryDmSending] = React.useState(false);

    React.useEffect(() => {
        if (showStoryShareModal) return;
        setStoryDmOpen(false);
        setStoryDmQuery('');
        setStoryDmSelected([]);
        setStoryDmNote('');
        setStoryDmSending(false);
    }, [showStoryShareModal]);

    React.useEffect(() => {
        if (!showStoryShareModal || !storyDmOpen || !user?.id) return;
        let cancelled = false;
        setStoryDmLoading(true);
        const mine = (user.handle || '').trim().toLowerCase();
        const apply = (next: Array<{ handle: string; avatarUrl?: string }>) => {
            if (cancelled) return;
            setStoryDmContacts(next.filter((contact) => contact.handle.trim().toLowerCase() !== mine));
        };
        const fromLocal = () => {
            getFollowedUsers(user.id)
                .then((handles) => apply(handles.map((handle) => ({ handle, avatarUrl: getAvatarForHandle(handle) }))))
                .catch(() => apply([]))
                .finally(() => {
                    if (!cancelled) setStoryDmLoading(false);
                });
        };
        if (isLaravelApiEnabled() && user.handle) {
            fetchFollowing(user.handle, 0, 100)
                .then((res: { items?: Array<{ handle?: string; user_handle?: string }> }) => {
                    const apiUsers = res?.items ?? [];
                    return getFollowedUsers(user.id).then((localHandles) => {
                        const byHandle = new Map<string, { handle: string; avatarUrl?: string }>();
                        for (const row of apiUsers) {
                            const handle = String(row?.handle ?? row?.user_handle ?? '').trim();
                            if (!handle) continue;
                            byHandle.set(handle.toLowerCase(), {
                                handle,
                                avatarUrl: resolveAvatarForUser(handle, row),
                            });
                        }
                        for (const handle of localHandles) {
                            const key = handle.toLowerCase();
                            if (byHandle.has(key)) continue;
                            byHandle.set(key, { handle, avatarUrl: getAvatarForHandle(handle) });
                        }
                        apply([...byHandle.values()]);
                    });
                })
                .catch(() => fromLocal())
                .finally(() => {
                    if (!cancelled) setStoryDmLoading(false);
                });
        } else {
            fromLocal();
        }
        return () => {
            cancelled = true;
        };
    }, [showStoryShareModal, storyDmOpen, user?.id, user?.handle]);
    const [showInsightsSheet, setShowInsightsSheet] = React.useState(false);
    const [insightsStoryId, setInsightsStoryId] = React.useState<string | null>(null);
    const [insightsTab, setInsightsTab] = React.useState<'viewers' | 'replies'>('viewers');
    const [viewerFollowMap, setViewerFollowMap] = React.useState<Record<string, boolean>>({});
    const [viewerFollowLoadingHandle, setViewerFollowLoadingHandle] = React.useState<string | null>(null);
    const [insightsViewers, setInsightsViewers] = React.useState<StoryViewerIdentity[]>([]);
    const [insightsUniqueViewers, setInsightsUniqueViewers] = React.useState<number | null>(null);
    const [showControls, setShowControls] = React.useState(true);
    const [showScenesModal, setShowScenesModal] = React.useState(false);
    const [fullPost, setFullPost] = React.useState<Post | null>(null);
    const [originalPost, setOriginalPost] = React.useState<Post | null>(null);
    const [sharedPostFetchFailed, setSharedPostFetchFailed] = React.useState(false);
    const [showSharedPostModal, setShowSharedPostModal] = React.useState(false);
    const [sharedStoryBackdrop, setSharedStoryBackdrop] = React.useState<{
        gradient: string;
        imageUrl?: string;
    }>({ gradient: SHARED_STORY_DEFAULT_GRADIENT });
    const [isFollowingStoryUser, setIsFollowingStoryUser] = React.useState<boolean>(false);
    const [isFollowLoading, setIsFollowLoading] = React.useState<boolean>(false);
    const [showStoryProfileCard, setShowStoryProfileCard] = React.useState(false);

    // Metadata carousel for story viewer: location → venue → audience → timestamp
    // For shared posts, use originalPost's location/venue so carousel matches the newsfeed card
    const currentStoryForMeta = storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex];
    const storyMetadataItems = React.useMemo(() => {
        const s = currentStoryForMeta;
        if (!s) return [];
        const isSharedPost = s.sharedFromPost && originalPost?.id === s.sharedFromPost;
        const locationLabel = isSharedPost && originalPost?.locationLabel ? originalPost.locationLabel.trim() : (s.location && s.location.trim()) || '';
        const locationOnCanvas = (s.stickers || []).some((overlay) => {
            if (overlay?.sticker?.category !== 'Location') return false;
            return String(overlay.textContent || overlay.sticker?.name || '').trim().length > 0;
        });
        const venueLabel = isSharedPost && originalPost?.venue ? originalPost.venue.trim() : (s.venue && s.venue.trim()) || '';
        const out: Array<{ label: string; type: 'location' | 'venue' | 'audience' | 'timestamp' }> = [];
        if (locationLabel && !locationOnCanvas) out.push({ label: locationLabel, type: 'location' });
        if (venueLabel) out.push({ label: venueLabel, type: 'venue' });
        const audienceLabel =
            s.audience === 'close_friends'
                ? 'Friends'
                : s.audience === 'only_me'
                    ? 'Private'
                    : 'Public';
        out.push({ label: audienceLabel, type: 'audience' });
        if (typeof s.createdAt === 'number' && !Number.isNaN(s.createdAt)) out.push({ label: getTimeAgo(s.createdAt), type: 'timestamp' });
        return out;
    }, [currentStoryForMeta, originalPost?.id, originalPost?.locationLabel, originalPost?.venue, currentStoryForMeta?.location, currentStoryForMeta?.venue, currentStoryForMeta?.createdAt, currentStoryForMeta?.audience]);
    const [storyMetadataIndex, setStoryMetadataIndex] = React.useState(0);
    React.useEffect(() => {
        setStoryMetadataIndex(0);
    }, [currentGroupIndex, currentStoryIndex]);
    React.useEffect(() => {
        if (storyMetadataItems.length <= 1) return;
        const t = setInterval(() => {
            setStoryMetadataIndex((i) => (i + 1) % storyMetadataItems.length);
        }, 3000);
        return () => clearInterval(t);
    }, [storyMetadataItems.length]);
    const [localReactionByStoryId, setLocalReactionByStoryId] = React.useState<Record<string, string>>({});
    const [deliveryFx, setDeliveryFx] = React.useState<{
        kind: 'message' | 'like';
        toHandle: string;
        startX: number;
        startY: number;
        targetX: number;
        targetY: number;
        phase: 'start' | 'fly';
    } | null>(null);
    const videoRef = React.useRef<HTMLVideoElement | null>(null);
    const elapsedTimeRef = React.useRef<number>(0);
    const pausedRef = React.useRef<boolean>(false);
    const nextStoryTimeoutRef = React.useRef<number | null>(null);
    const lastStoryIdRef = React.useRef<string | null>(null); // Track last story ID to preserve timer
    const hasEnteredStoryViewerRef = React.useRef(false);
    /** Open each requested person once. Re-running on every story list refresh reset the top bar to 0. */
    const autoOpenedStoryKeyRef = React.useRef('');
    const lastMuteToggleAtRef = React.useRef<number>(0);
    const lastLikeTapAtRef = React.useRef<number>(0);

    // Swipe gesture tracking for story navigation
    const swipeStartXRef = React.useRef<number | null>(null);
    const swipeStartYRef = React.useRef<number | null>(null);
    const mentionTouchStartRef = React.useRef<{ x: number; y: number } | null>(null);
    const mentionTouchMovedRef = React.useRef(false);
    const holdPauseTimerRef = React.useRef<number | null>(null);
    const holdPauseActiveRef = React.useRef(false);
    /** Finger-up after a hold or a swipe must not also count as a next/previous tap. */
    const suppressStoryTapUntilRef = React.useRef(0);
    const userSkippingRef = React.useRef(false);
    const [userSlideClass, setUserSlideClass] = React.useState('');

    // Keep ref in sync with state
    React.useEffect(() => {
        pausedRef.current = paused;
    }, [paused]);

    React.useEffect(() => {
        let cancelled = false;
        const story = storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex];
        if (!viewingStories || !story?.sharedFromPost || !originalPost) {
            setSharedStoryBackdrop({ gradient: SHARED_STORY_DEFAULT_GRADIENT });
            return;
        }
        const still = sharedPostStillUrl(originalPost);
        if (!still) {
            setSharedStoryBackdrop({ gradient: SHARED_STORY_DEFAULT_GRADIENT });
            return;
        }
        void extractPaletteFromImageUrl(still).then((palette) => {
            if (cancelled) return;
            if (!palette) {
                setSharedStoryBackdrop({
                    gradient: SHARED_STORY_DEFAULT_GRADIENT,
                    imageUrl: still,
                });
                return;
            }
            setSharedStoryBackdrop({
                gradient: `linear-gradient(135deg, ${palette.c1} 0%, ${palette.c2} 100%)`,
                imageUrl: still,
            });
        });
        return () => {
            cancelled = true;
        };
    }, [viewingStories, storyGroups, currentGroupIndex, currentStoryIndex, originalPost?.id, originalPost?.mediaUrl, originalPost?.mediaItems, originalPost?.videoPosterUrl, originalPost?.thumbnailUrl]);

    React.useEffect(() => {
        const onGlobalMutedChanged = (event: Event) => {
            const muted = (event as CustomEvent<{ muted?: boolean }>).detail?.muted;
            if (typeof muted === 'boolean') setIsMuted(muted);
        };
        window.addEventListener(GLOBAL_VIDEO_MUTED_EVENT, onGlobalMutedChanged as EventListener);
        return () => window.removeEventListener(GLOBAL_VIDEO_MUTED_EVENT, onGlobalMutedChanged as EventListener);
    }, []);

    // Pause playback while message composer is active.
    React.useEffect(() => {
        if (!viewingStories) return;
        if (showReplyComposer) {
            setPaused(true);
            pausedRef.current = true;
        } else {
            // Keep paused if delivery animation or profile card is still active.
            resumeStoryIfAllowed();
        }
    }, [showReplyComposer, viewingStories, deliveryFx, showStoryProfileCard]);

    React.useEffect(() => {
        if (viewingStories) {
            hasEnteredStoryViewerRef.current = true;
        }
    }, [viewingStories]);

    React.useEffect(() => {
        if (!openUserHandle) return;
        if (!hasEnteredStoryViewerRef.current) return;
        if (viewingStories) return;
        // Only force /feed for feed-rail opens; otherwise this races closeStories() → navigate(-1) (e.g. Inbox).
        if (!stories24OpenFromFeedRail) return;

        let cancelled = false;
        const navState = location.state as Stories24NavState;
        const storySnapshot = storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex];

        void (async () => {
            await persistStories24RailReturnAnimation(storySnapshot, navState);
            if (cancelled) return;
            clearStories24RailSessionHandle();
            if (skipStories24RailReturn) {
                navigate(-1);
            } else {
                navigate('/feed', { replace: true });
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [
        openUserHandle,
        viewingStories,
        navigate,
        persistStories24RailReturnAnimation,
        skipStories24RailReturn,
        stories24OpenFromFeedRail,
        storyGroups,
        currentGroupIndex,
        currentStoryIndex,
        location.state,
    ]);

    React.useEffect(() => {
        setShowStoryProfileCard(false);
    }, [currentGroupIndex, currentStoryIndex]);

    React.useEffect(() => () => {
        if (holdPauseTimerRef.current != null) {
            window.clearTimeout(holdPauseTimerRef.current);
        }
    }, []);

    // Load stories function  
    const loadStories = React.useCallback(async () => {
        if (!user?.id) {
            setLoading(false);
            return;
        }
        try {
            // If opening from feed rail (or deep link with handles), merge these — fetch in parallel with main feed so playback starts sooner.
            const requestedHandles = Array.from(
                new Set(
                    [
                        ...railHandles,
                        ...(openUserHandle ? [openUserHandle] : [])
                    ]
                        .map((h) => (h || '').trim())
                        .filter(Boolean)
                )
            );

            const followedUserHandles = await getFollowedUsers(user.id);

            const [mainGroups, requestedGroupsResults] = await Promise.all([
                fetchFollowedUsersStoryGroups(user.id, followedUserHandles),
                requestedHandles.length > 0
                    ? Promise.all(requestedHandles.map((handle) => fetchStoryGroupByHandle(handle)))
                    : Promise.resolve([] as (StoryGroup | null)[]),
            ]);

            let groups = mainGroups;
            if (requestedHandles.length > 0) {
                for (const storyGroup of requestedGroupsResults) {
                    if (!storyGroup) continue;
                    const existingGroupIndex = groups.findIndex(g => g.userHandle === storyGroup.userHandle);
                    if (existingGroupIndex === -1) {
                        groups.push(storyGroup);
                    } else {
                        groups[existingGroupIndex] = storyGroup;
                    }
                }
            }

            if (import.meta.env.DEV) {
                console.info('[Stories] load source:', getLastStoriesLoadSource(), {
                    groups: groups.length,
                    requestedHandles: requestedHandles.length,
                });
            }

            // Add avatar URLs to all story groups
            const groupsWithAvatars = await Promise.all(groups.map(async (group) => {
                // If it's the current user, use their avatar from context
                if (group.userId === user.id && user.avatarUrl) {
                    return { ...group, avatarUrl: user.avatarUrl };
                }
                
                // Try to get avatar from getAvatarForHandle first (for mock data)
                let avatarUrl = getAvatarForHandle(group.userHandle);
                
                // If not found in mock data, try fetching from backend API
                if (!avatarUrl) {
                    try {
                        const { fetchUserProfile } = await import('../api/client');
                        const profile = await fetchUserProfile(group.userHandle, user.id);
                        // Check both avatar_url (snake_case from API) and avatarUrl (camelCase)
                        if (profile && (profile.avatar_url || profile.avatarUrl)) {
                            avatarUrl = profile.avatar_url || profile.avatarUrl;
                        }
                    } catch (error) {
                        // If API call fails, fall back to undefined (will show initial letter)
                        console.warn(`Failed to fetch avatar for ${group.userHandle}:`, error);
                    }
                }
                
                // Log for debugging
                if (!avatarUrl) {
                    console.log(`No avatar found for ${group.userHandle}`);
                }
                
                return { ...group, avatarUrl };
            }));

            const soloHandle = soloMode && typeof openUserHandle === 'string'
                ? openUserHandle.replace(/^@/, '').trim().toLowerCase()
                : '';
            const scopedGroups = soloHandle
                ? groupsWithAvatars.filter(
                    (group) => (group.userHandle || '').replace(/^@/, '').trim().toLowerCase() === soloHandle,
                )
                : groupsWithAvatars;

            // Always inject Gazetteer world highlights as a mock story group (first position).
            // A solo open stays on the tapped author and does not roll into that group.
            let finalGroups = soloHandle ? scopedGroups : withGazetteerWorldGroup(scopedGroups);

            // Keep feed rail playback order when provided.
            if (requestedHandles.length > 0) {
                const orderMap = new Map<string, number>(
                    requestedHandles.map((h, idx) => [storyHandleKey(h), idx])
                );
                finalGroups = [...finalGroups].sort((a, b) => {
                    const aRank = orderMap.get(storyHandleKey(a.userHandle));
                    const bRank = orderMap.get(storyHandleKey(b.userHandle));
                    if (aRank === undefined && bRank === undefined) return 0;
                    if (aRank === undefined) return 1;
                    if (bRank === undefined) return -1;
                    return aRank - bRank;
                });
            }

            setStoryGroups(finalGroups);
        } catch (error) {
            console.error('Error loading stories:', error);
        } finally {
            setLoading(false);
        }
    }, [user?.id, user?.avatarUrl, openUserHandle, railHandlesKey, soloMode]);

    // Load story groups when user is available
    React.useEffect(() => {
        loadStories();
    }, [loadStories]);

    // Check if current user is following the story owner
    React.useEffect(() => {
        const checkFollowStatus = async () => {
            const currentGroup = storyGroups[currentGroupIndex];
            if (!user?.id || !currentGroup?.userHandle || currentGroup.userHandle === user.handle) {
                setIsFollowingStoryUser(false);
                return;
            }

            try {
                const followedUsers = await getFollowedUsers(user.id);
                setIsFollowingStoryUser(followedUsers.includes(currentGroup.userHandle));
            } catch (error) {
                console.error('Error checking follow status:', error);
                setIsFollowingStoryUser(false);
            }
        };

        if (viewingStories && storyGroups.length > 0 && currentGroupIndex >= 0) {
            checkFollowStatus();
        }
    }, [viewingStories, currentGroupIndex, storyGroups, user?.id, user?.handle]);

    // Auto-open specific user's stories if requested
    React.useEffect(() => {
        const feedCardOpen = skipStories24RailReturn && stories24OpenFromFeedRail;
        if (!openUserHandle && !feedCardOpen) {
            autoOpenedStoryKeyRef.current = '';
            return;
        }
        if (storyGroups.length === 0) return;
        const key = feedCardOpen && !openUserHandle
            ? 'feed-card'
            : `${String(openUserHandle || '').trim().toLowerCase()}|${openStoryId || ''}`;
        if (autoOpenedStoryKeyRef.current === key) return;
        const target = storyHandleKey(typeof openUserHandle === 'string' ? openUserHandle : '');
        const targetGroup = target
            ? storyGroups.find(g => storyHandleKey(g.userHandle) === target)
            : undefined;
        if (targetGroup) {
            autoOpenedStoryKeyRef.current = key;
            startViewingStories(targetGroup, openStoryId);
            return;
        }
        // View Shorts: open the first followed (or own) playlist — never Gazetteer@world.
        if (feedCardOpen) {
            const viewerKey = storyHandleKey(user?.handle);
            const firstFollowed = storyGroups.find(
                (group) =>
                    !isGazetteerWorldStoryGroup(group) &&
                    storyHandleKey(group.userHandle) !== viewerKey &&
                    (group.stories || []).some(storyHasRenderableMedia),
            );
            const firstOwnOrAny = storyGroups.find(
                (group) =>
                    !isGazetteerWorldStoryGroup(group) &&
                    (group.stories || []).some(storyHasRenderableMedia),
            );
            const firstPlayable = firstFollowed || firstOwnOrAny;
            if (firstPlayable) {
                autoOpenedStoryKeyRef.current = key;
                startViewingStories(firstPlayable);
                return;
            }
        }
        setAutoOpeningStory(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openUserHandle, openStoryId, storyGroups, skipStories24RailReturn, stories24OpenFromFeedRail]);

    React.useEffect(() => {
        setAutoOpeningStory(!!openUserHandle);
    }, [openUserHandle]);

    // Handle starting to view stories for a specific user
    async function startViewingStories(group: StoryGroup, preferredStoryId?: string) {
        if (!group || !user?.id) return;

        // Special handling for Gazetteer world highlights - use local mock stories only
        if (group.userId === GAZETTEER_WORLD_USER_ID || group.userHandle === GAZETTEER_WORLD_HANDLE) {
            const groupIndex = storyGroups.findIndex(
                g => g.userId === GAZETTEER_WORLD_USER_ID || g.userHandle === GAZETTEER_WORLD_HANDLE
            );
            if (groupIndex === -1) return;
            const initialStoryIndex = preferredStoryId
                ? Math.max(0, (group.stories || []).findIndex((story) => story.id === preferredStoryId))
                : 0;

            setCurrentGroupIndex(groupIndex);
            currentGroupIndexRef.current = groupIndex;
            setCurrentStoryIndex(initialStoryIndex);
            currentStoryIndexRef.current = initialStoryIndex;
            setViewingStories(true);
            setAutoOpeningStory(false);
            setProgress(0);
            setPaused(false);
            setIsMuted(getGlobalVideoMuted());
            elapsedTimeRef.current = 0;
            return;
        }

        const openGroupNow = (stories: Story[]) => {
            if (!stories.length) return false;
            const initialStoryIndex = preferredStoryId
                ? Math.max(0, stories.findIndex((story) => story.id === preferredStoryId))
                : 0;
            const prev = storyGroupsRef.current;
            const wantedHandle = storyHandleKey(group.userHandle);
            let groupIndex = prev.findIndex(
                (g) => g.userId === group.userId || storyHandleKey(g.userHandle) === wantedHandle,
            );
            const nextGroup = { ...group, stories, avatarUrl: group.avatarUrl };
            const updated = [...prev];
            if (groupIndex === -1) {
                updated.push(nextGroup);
                groupIndex = updated.length - 1;
            } else {
                updated[groupIndex] = nextGroup;
            }
            storyGroupsRef.current = updated;
            currentGroupIndexRef.current = groupIndex;
            currentStoryIndexRef.current = initialStoryIndex;
            setStoryGroups(updated);
            setCurrentGroupIndex(groupIndex);
            setCurrentStoryIndex(initialStoryIndex);
            setViewingStories(true);
            setAutoOpeningStory(false);
            setProgress(0);
            setPaused(false);
            pausedRef.current = false;
            setIsMuted(getGlobalVideoMuted());
            elapsedTimeRef.current = 0;
            return true;
        };

        const readyNow = (group.stories || []).filter(storyHasRenderableMedia);
        if (readyNow.length > 0) {
            openGroupNow(group.stories || []);
        }

        const followedUserHandles = await getFollowedUsers(user.id);
        const fetchedStories = await fetchUserStories(
            user.id,
            group.userId,
            followedUserHandles || [],
            group.userHandle,
        );
        const fetchedRenderable = (fetchedStories || []).filter(storyHasRenderableMedia);
        const groupRenderable = (group.stories || []).filter(storyHasRenderableMedia);
        const stories =
            fetchedRenderable.length > 0
                ? fetchedStories
                : groupRenderable.length > 0
                  ? group.stories
                  : fetchedStories && fetchedStories.length > 0
                    ? fetchedStories
                    : group.stories || [];
        if (!stories || stories.length === 0) return;

        const currentId = storyGroupsRef.current[currentGroupIndexRef.current]?.stories?.[currentStoryIndexRef.current]?.id;
        const alreadyWatching = readyNow.length > 0 && !!currentId && stories.some((story) => story.id === currentId);
        if (alreadyWatching) {
            setStoryGroups((prev) => prev.map((existing) => (
                existing.userId === group.userId || existing.userHandle === group.userHandle
                    ? { ...existing, stories, avatarUrl: group.avatarUrl || existing.avatarUrl }
                    : existing
            )));
            return;
        }
        openGroupNow(stories);
    }

    // Close story viewer
    async function closeStories() {
        const navState = location.state as Stories24NavState;
        const storySnapshot = storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex];

        // Persist collapse payload before unmounting the viewer so `videoRef` can still be snapshotted.
        if (openUserHandle) {
            await persistStories24RailReturnAnimation(storySnapshot, navState);
        }

        setViewingStories(false);
        setProgress(0);
        setPaused(false);
        setIsMuted(getGlobalVideoMuted());
        elapsedTimeRef.current = 0;

        // Always navigate back to feed when stories finish
        // If we came from feed (via avatar click), use navigate(-1)
        // Otherwise, navigate to /feed
        if (openUserHandle) {
            // Dispatch event to refresh story indicators
            window.dispatchEvent(new CustomEvent('storiesViewed', {
                detail: { userHandle: openUserHandle }
            }));
            // Feed rail: always /feed (session handle matches if `location.state` was dropped on mobile).
            // Inbox followed-stories rail: same open format, but return to inbox (not feed).
            if (stories24OpenFromFeedRail) {
                clearStories24RailSessionHandle();
                if (skipStories24RailReturn) {
                    navigate(-1);
                } else {
                    navigate('/feed', { replace: true });
                }
            } else {
                navigate(-1);
            }
        } else {
            // Navigate to feed if we came from sharing a post or other source
            navigate('/feed');
        }
    }

    function resetStoryPlayback() {
        setProgress(0);
        setIsMuted(getGlobalVideoMuted());
        elapsedTimeRef.current = 0;
        setPaused(false);
        pausedRef.current = false;
    }

    // Next story in this person's set, then the next person, then close.
    function nextStory() {
        if (fromDmViewStory) {
            closeStories();
            return;
        }
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        const storyIndex = currentStoryIndexRef.current;
        const currentGroup = groups[groupIndex];
        if (!currentGroup?.stories?.length) return;

        if (storyIndex < currentGroup.stories.length - 1) {
            const nextIndex = storyIndex + 1;
            currentStoryIndexRef.current = nextIndex;
            setCurrentStoryIndex(nextIndex);
            resetStoryPlayback();
            return;
        }
        if (groupIndex < groups.length - 1) {
            const nextGroup = groupIndex + 1;
            currentGroupIndexRef.current = nextGroup;
            currentStoryIndexRef.current = 0;
            setCurrentGroupIndex(nextGroup);
            setCurrentStoryIndex(0);
            resetStoryPlayback();
            return;
        }
        closeStories();
    }

    // Swipe = skip to another user. Edge taps = step Shorts within the current user.
    const SWIPE_THRESHOLD_PX = 48;
    const SWIPE_AXIS_RATIO = 1.15;

    function handleSwipeStart(e: React.TouchEvent | React.MouseEvent) {
        if (!viewingStories || userSkippingRef.current) return;
        const target = e.target as HTMLElement;
        // Never start a skip-user swipe on Watch / share / reply / other controls.
        const isInteractiveArea = !!target.closest(
            '[data-story-interactive],button,input,textarea,select,a,[role="button"],[contenteditable="true"]',
        );
        if (isInteractiveArea) {
            swipeStartXRef.current = null;
            swipeStartYRef.current = null;
            return;
        }
        const point = 'touches' in e ? e.touches[0] : (e as React.MouseEvent);
        swipeStartXRef.current = point.clientX;
        swipeStartYRef.current = point.clientY;
    }

    function handleSwipeEnd(e: React.TouchEvent | React.MouseEvent) {
        if (!viewingStories || userSkippingRef.current) return;
        if (swipeStartXRef.current === null || swipeStartYRef.current === null) return;

        const point = 'changedTouches' in e ? e.changedTouches[0] : (e as React.MouseEvent);
        const dx = point.clientX - swipeStartXRef.current;
        const dy = point.clientY - swipeStartYRef.current;

        swipeStartXRef.current = null;
        swipeStartYRef.current = null;

        // Primarily horizontal swipes only — vertical scrolls / accidental drags ignore.
        if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_AXIS_RATIO) {
            return;
        }

        suppressStoryTap(420);
        if (dx < 0) {
            // Swipe left -> skip remaining Shorts; open next user's first unviewed.
            skipToAdjacentUser('next');
        } else {
            // Swipe right -> previous user.
            skipToAdjacentUser('prev');
        }
    }

    function suppressStoryTap(ms = 320) {
        suppressStoryTapUntilRef.current = Date.now() + ms;
    }

    function storyTapSuppressed() {
        return holdPauseActiveRef.current || Date.now() < suppressStoryTapUntilRef.current;
    }

    function handleStoryEdgeTap(direction: 'next' | 'prev', e: React.MouseEvent) {
        e.stopPropagation();
        e.preventDefault();
        if (storyTapSuppressed() || userSkippingRef.current) return;
        if (direction === 'next') nextStory();
        else previousStory();
    }

    function handleSwipeCancel() {
        swipeStartXRef.current = null;
        swipeStartYRef.current = null;
    }

    function handleHoldPauseStart(e?: React.PointerEvent) {
        const target = e?.target as HTMLElement | null;
        if (target?.closest('[data-story-interactive], [data-story-edge], button, a, input, textarea')) return;
        if (holdPauseTimerRef.current != null) window.clearTimeout(holdPauseTimerRef.current);
        holdPauseTimerRef.current = window.setTimeout(() => {
            holdPauseActiveRef.current = true;
            setPaused(true);
            pausedRef.current = true;
        }, 180);
    }

    function handleHoldPauseEnd() {
        if (holdPauseTimerRef.current != null) {
            window.clearTimeout(holdPauseTimerRef.current);
            holdPauseTimerRef.current = null;
        }
        if (!holdPauseActiveRef.current) return;
        holdPauseActiveRef.current = false;
        suppressStoryTap();
        if (showReplyComposer || showInsightsSheet || deliveryFx || showStoryProfileCard) return;
        setPaused(false);
        pausedRef.current = false;
    }

    function stopStoryControlPropagation(e: React.SyntheticEvent) {
        e.stopPropagation();
    }

    function triggerLikeAction() {
        const now = Date.now();
        if (now - lastLikeTapAtRef.current < 260) return;
        lastLikeTapAtRef.current = now;
        startDeliveryFx('like', currentGroup?.userHandle || 'story');
        handleReaction('👍');
    }

    function triggerMuteAction() {
        const now = Date.now();
        // Guard against accidental chained mute event right after tapping Like on mobile.
        if (now - lastLikeTapAtRef.current < 420) return;
        if (now - lastMuteToggleAtRef.current < 260) return;
        lastMuteToggleAtRef.current = now;
        setIsMuted((prev) => {
            const next = !prev;
            setGlobalVideoMuted(next);
            return next;
        });
    }

    function resumeStoryIfAllowed() {
        if (!showReplyComposer && !deliveryFx && !showStoryProfileCard) {
            setPaused(false);
            pausedRef.current = false;
        }
    }

    function handleStoryAvatarTap(e: React.SyntheticEvent) {
        e.stopPropagation();
        const nextOpen = !showStoryProfileCard;
        setShowStoryProfileCard(nextOpen);
        if (nextOpen) {
            setPaused(true);
            pausedRef.current = true;
        } else {
            resumeStoryIfAllowed();
        }
    }

    async function handleStoryFollowQuickToggle() {
        if (!currentGroup?.userHandle || !user?.id || isFollowLoading) return;
        const handle = currentGroup.userHandle;
        setIsFollowLoading(true);
        try {
            const result = await toggleFollow(handle);
            const resolvedFollowing =
                typeof result?.following === 'boolean'
                    ? result.following
                    : result?.status === 'accepted'
                        ? true
                        : result?.status === 'unfollowed'
                            ? false
                            : !isFollowingStoryUser;
            setIsFollowingStoryUser(resolvedFollowing);
            setFollowState(user.id, handle, resolvedFollowing);
            showToast?.(resolvedFollowing ? 'Following' : 'Unfollowed');
        } catch (error) {
            console.warn('Follow toggle fallback in story card:', error);
            const fallback = !isFollowingStoryUser;
            setIsFollowingStoryUser(fallback);
            setFollowState(user.id, handle, fallback);
            showToast?.(fallback ? 'Following' : 'Unfollowed');
        } finally {
            setIsFollowLoading(false);
        }
    }

    function startDeliveryFx(kind: 'message' | 'like', toHandle: string) {
        const avatarEl = document.querySelector('[data-story-header-avatar="true"]') as HTMLElement | null;
        const avatarRect = avatarEl?.getBoundingClientRect();
        const startX = window.innerWidth / 2;
        const startY = window.innerHeight - 112;
        const targetX = avatarRect ? avatarRect.left + avatarRect.width / 2 : 40;
        const targetY = avatarRect ? avatarRect.top + avatarRect.height / 2 : 42;

        // Hold story playback while confirmation travels to avatar.
        setPaused(true);
        pausedRef.current = true;

        setDeliveryFx({
            kind,
            toHandle,
            startX,
            startY,
            targetX,
            targetY,
            phase: 'start',
        });

        window.setTimeout(() => {
            setDeliveryFx((prev) => (prev ? { ...prev, phase: 'fly' } : null));
        }, 14);
        window.setTimeout(() => {
            setDeliveryFx(null);
            // Resume only after animation fully completes and composer isn't open.
            if (!showReplyComposer) {
                setPaused(false);
                pausedRef.current = false;
            }
        }, 4300);
    }

    // Navigate to previous story (within same user)
    function previousStory() {
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        const storyIndex = currentStoryIndexRef.current;

        if (storyIndex > 0) {
            const prevIndex = storyIndex - 1;
            currentStoryIndexRef.current = prevIndex;
            setCurrentStoryIndex(prevIndex);
            resetStoryPlayback();
            return;
        }
        if (groupIndex > 0) {
            const prevGroupIndex = groupIndex - 1;
            const prevGroup = groups[prevGroupIndex];
            const prevIndex = Math.max(0, (prevGroup?.stories?.length || 1) - 1);
            currentGroupIndexRef.current = prevGroupIndex;
            currentStoryIndexRef.current = prevIndex;
            setCurrentGroupIndex(prevGroupIndex);
            setCurrentStoryIndex(prevIndex);
            resetStoryPlayback();
        }
    }

    /** Jump to another author's playlist (horizontal swipe). Lands on first unviewed Short. */
    function commitUserSkip(direction: 'next' | 'prev') {
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        if (direction === 'next') {
            if (groupIndex >= groups.length - 1) {
                closeStories();
                return;
            }
            const nextGroupIndex = groupIndex + 1;
            const nextIndex = firstUnviewedStoryIndex(groups[nextGroupIndex]?.stories);
            currentGroupIndexRef.current = nextGroupIndex;
            currentStoryIndexRef.current = nextIndex;
            setCurrentGroupIndex(nextGroupIndex);
            setCurrentStoryIndex(nextIndex);
        } else {
            if (groupIndex <= 0) return;
            const prevGroupIndex = groupIndex - 1;
            const prevIndex = firstUnviewedStoryIndex(groups[prevGroupIndex]?.stories);
            currentGroupIndexRef.current = prevGroupIndex;
            currentStoryIndexRef.current = prevIndex;
            setCurrentGroupIndex(prevGroupIndex);
            setCurrentStoryIndex(prevIndex);
        }
        resetStoryPlayback();
    }

    function skipToAdjacentUser(direction: 'next' | 'prev') {
        if (userSkippingRef.current) return;
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        if (direction === 'next' && groupIndex >= groups.length - 1) {
            closeStories();
            return;
        }
        if (direction === 'prev' && groupIndex <= 0) return;

        userSkippingRef.current = true;
        suppressStoryTap(480);
        const outClass =
            direction === 'next' ? 'story-user-slide-out-left' : 'story-user-slide-out-right';
        const inClass =
            direction === 'next' ? 'story-user-slide-in-right' : 'story-user-slide-in-left';
        setUserSlideClass(outClass);
        window.setTimeout(() => {
            commitUserSkip(direction);
            setUserSlideClass(inClass);
            window.setTimeout(() => {
                setUserSlideClass('');
                userSkippingRef.current = false;
            }, 220);
        }, 200);
    }

    // Navigate to next user's stories (Instagram style - skip remaining stories from current user)
    function nextUserStories() {
        skipToAdjacentUser('next');
    }

    // Navigate to previous user's stories (Instagram style)
    function previousUserStories() {
        skipToAdjacentUser('prev');
    }

    // Handle reaction (like/emoji) with local optimistic update.
    // Avoid full story-group reload here because it can cause mobile interaction side effects.
    async function handleReaction(emoji: string) {
        if (!currentStory || !user?.id || !user?.handle) return;
        const storyId = currentStory.id;
        const keepMuted = isMuted;
        // Optimistic local UI update to avoid remounting media/video tree.
        setLocalReactionByStoryId((prev) => ({ ...prev, [storyId]: emoji }));
        try {
            await addStoryReaction(storyId, user.id, user.handle, emoji);
            setShowEmojiPicker(false);
            setIsMuted(keepMuted);
            const toHandle = currentGroup?.userHandle;
            if (
                toHandle &&
                toHandle.trim().toLowerCase() !== user.handle.trim().toLowerCase()
            ) {
                try {
                    await deliverStoryReactionToInbox({
                        fromHandle: user.handle,
                        toHandle,
                        story: currentStory,
                        originalPost,
                        emoji,
                    });
                } catch (inboxError) {
                    console.warn('Story reaction inbox delivery failed:', inboxError);
                }
            }
        } catch (error) {
            console.error('Error adding reaction:', error);
            // Revert optimistic reaction on failure.
            setLocalReactionByStoryId((prev) => {
                const next = { ...prev };
                delete next[storyId];
                return next;
            });
        }
    }

    async function handleStoryLinkTap(rawUrl?: string) {
        if (!rawUrl) return;
        const withProtocol = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        const result = await Swal.fire(
            bottomSheet({
            title: 'Visit link?',
            message: 'You are about to open this link in a new tab.',
            icon: 'alert',
            showCancelButton: true,
            confirmButtonText: 'Visit link',
            cancelButtonText: 'Cancel',
            })
        );
        if (result.isConfirmed) {
            window.open(withProtocol, '_blank', 'noopener,noreferrer');
        }
    }

    // Handle reply
    /** Resolve media URL for DM preview — story may only have `sharedFromPost` until the card loads. */
    function getEffectiveStoryMediaUrlForReply(story: Story | undefined): string | undefined {
        if (!story) return undefined;
        const fromStory = (story.mediaUrl || '').trim();
        if (fromStory) return fromStory;
        if (story.sharedFromPost && originalPost) {
            const fromPost = (originalPost.mediaUrl || '').trim();
            if (fromPost) return fromPost;
            const item = originalPost.mediaItems?.find((m) => m?.type === 'image' || m?.type === 'video');
            return (item?.url || '').trim() || undefined;
        }
        return undefined;
    }

    /** JPEG/data URL for videos when capture works; otherwise raw mp4 URL so DM can render `<video>`. */
    async function generateStoryReplyThumbnail(): Promise<{ previewUrl: string } | undefined> {
        try {
            const group = storyGroups[currentGroupIndex];
            const story = group?.stories?.[currentStoryIndex];
            if (!story) return undefined;

            const mediaUrl = getEffectiveStoryMediaUrlForReply(story);
            if (!mediaUrl) return undefined;

            const looksLikeVideoUrl = /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(mediaUrl);
            const isVideoFromOriginal =
                !!originalPost &&
                (originalPost.mediaType === 'video' || originalPost.mediaItems?.[0]?.type === 'video');
            const isVideoStory =
                story.mediaType === 'video' || looksLikeVideoUrl || (story.sharedFromPost && isVideoFromOriginal);

            if (isVideoStory) {
                if (videoRef.current) {
                    const fromPlayer = captureVideoFrameFromElement(videoRef.current);
                    if (fromPlayer) return { previewUrl: fromPlayer };
                }
                const fromRemote = await captureVideoFrameDataUrl(mediaUrl);
                if (fromRemote) return { previewUrl: fromRemote };
                // CORS or decode failure: send the video URL; Messages uses <video> for .mp4 in DMs.
                return { previewUrl: mediaUrl };
            }

            if (!mediaUrl.startsWith('blob:')) {
                return { previewUrl: mediaUrl };
            }

            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
                el.src = mediaUrl;
            });
            if (!img.width || !img.height) return undefined;
            const canvas = document.createElement('canvas');
            canvas.width = Math.min(720, img.width);
            canvas.height = Math.round((canvas.width / img.width) * img.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) return undefined;
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return { previewUrl: canvas.toDataURL('image/jpeg', 0.82) };
        } catch (error) {
            console.warn('Failed to generate story reply thumbnail:', error);
        }
        return undefined;
    }

    async function handleReply() {
        if (!currentStory || !user?.id || !user?.handle || !replyText.trim()) return;
        try {
            await addStoryReply(currentStory.id, user.id, user.handle, replyText);
            // Instagram-style: also land in the story owner's Messages inbox.
            const toHandle = currentGroup?.userHandle;
            const isSelfStory =
                !!toHandle &&
                !!user.handle &&
                toHandle.trim().toLowerCase() === user.handle.trim().toLowerCase();
            if (toHandle && !isSelfStory) {
                try {
                    await deliverStoryReplyToInbox({
                        fromHandle: user.handle,
                        toHandle,
                        story: currentStory,
                        originalPost,
                        replyText: replyText.trim(),
                    });
                } catch (inboxError) {
                    console.warn('Story reply inbox delivery failed:', inboxError);
                }
                startDeliveryFx('message', toHandle);
            }
            setReplyText('');
            setShowReplyComposer(false);
            // Do not unpause here; delivery animation controls resume timing.
        } catch (error) {
            console.error('Error adding reply:', error);
        }
    }

    // Fetch original post if this is a shared text-only post
    React.useEffect(() => {
        const currentGroup = storyGroups[currentGroupIndex];
        if (!currentGroup || !currentGroup.stories) return;
        const currentStory = currentGroup.stories[currentStoryIndex];

        // Check if this is a shared post - if it has sharedFromPost, fetch the original
        if (currentStory?.sharedFromPost) {
            setSharedPostFetchFailed(false);
            console.log('Fetching original post for shared story:', currentStory.sharedFromPost);
            let cancelled = false;
            const timeoutId = window.setTimeout(() => {
                if (!cancelled) {
                    console.warn('getPostById timeout for shared story');
                    setOriginalPost(null);
                    setSharedPostFetchFailed(true);
                }
            }, 8000);
            getPostById(currentStory.sharedFromPost)
                .then((post) => {
                    if (cancelled) return;
                    window.clearTimeout(timeoutId);
                    if (post) {
                        console.log('Original post fetched:', {
                            id: post.id,
                            hasText: !!post.text,
                            hasMediaUrl: !!post.mediaUrl,
                            mediaUrl: post.mediaUrl,
                            hasMediaItems: !!(post.mediaItems && post.mediaItems.length > 0)
                        });
                        setOriginalPost(post);
                    } else {
                        console.warn('Original post not found:', currentStory.sharedFromPost);
                        setOriginalPost(null);
                        setSharedPostFetchFailed(true);
                    }
                })
                .catch((error) => {
                    if (!cancelled) {
                        window.clearTimeout(timeoutId);
                        console.error('Failed to fetch original post:', error);
                        setOriginalPost(null);
                        setSharedPostFetchFailed(true);
                    }
                });
            return () => {
                cancelled = true;
                window.clearTimeout(timeoutId);
            };
        } else {
            setOriginalPost(null);
            setSharedPostFetchFailed(false);
        }
    }, [currentGroupIndex, currentStoryIndex, storyGroups]);

    const progressStoryId = viewingStories
        ? storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex]?.id
        : undefined;

    // Track story view progress. Keyed on the story id so a list refresh does not restart the bar.
    React.useEffect(() => {
        if (!viewingStories || !progressStoryId || showScenesModal || showSharedPostModal) return;

        const currentStory = storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex];
        if (!currentStory) return;

        if (lastStoryIdRef.current !== progressStoryId) {
            elapsedTimeRef.current = 0;
            setProgress(0);
            lastStoryIdRef.current = progressStoryId;
        }

        if (user?.id && currentStory.userId !== GAZETTEER_WORLD_USER_ID) {
            markStoryViewed(currentStory.id, user.id, user.handle).catch(console.error);
            incrementStoryViews(currentStory.id).catch(console.error);
        }

        // Progress bar animation (15 seconds per story)
        const duration = 15000;
        const interval = 50;

        const timer = setInterval(() => {
            if (pausedRef.current || showScenesModal) {
                return;
            }

            elapsedTimeRef.current += interval;
            const newProgress = Math.min((elapsedTimeRef.current / duration) * 100, 100);
            setProgress(newProgress);

            if (newProgress >= 100) {
                if (pausedRef.current) {
                    return;
                }
                clearInterval(timer);
                elapsedTimeRef.current = 0; // Reset for next story

                // Clear any existing scheduled navigation
                if (nextStoryTimeoutRef.current !== null) {
                    clearTimeout(nextStoryTimeoutRef.current);
                }

                // Schedule a small delay before moving to the next story
                nextStoryTimeoutRef.current = window.setTimeout(() => {
                    if (!pausedRef.current) {
                        nextStory();
                    }
                    nextStoryTimeoutRef.current = null;
                }, 300);
            }
        }, interval);

        return () => clearInterval(timer);
    }, [viewingStories, progressStoryId, user?.id, showScenesModal, showSharedPostModal]);

    React.useEffect(() => {
        if (!viewingStories) return;
        const endHold = () => {
            if (holdPauseTimerRef.current != null) {
                window.clearTimeout(holdPauseTimerRef.current);
                holdPauseTimerRef.current = null;
            }
            if (!holdPauseActiveRef.current) return;
            holdPauseActiveRef.current = false;
            suppressStoryTapUntilRef.current = Date.now() + 320;
            pausedRef.current = false;
            setPaused(false);
        };
        window.addEventListener('pointerup', endHold);
        window.addEventListener('pointercancel', endHold);
        return () => {
            window.removeEventListener('pointerup', endHold);
            window.removeEventListener('pointercancel', endHold);
        };
    }, [viewingStories]);

    // Auto-hide controls on inactivity
    React.useEffect(() => {
        if (!viewingStories) return;

        let hideTimer: number | undefined;

        const resetTimer = () => {
            setShowControls(true);
            if (hideTimer) window.clearTimeout(hideTimer);
            hideTimer = window.setTimeout(() => setShowControls(false), 2000);
        };

        // Show immediately when entering
        resetTimer();

        const onInteract = () => resetTimer();
        window.addEventListener('mousemove', onInteract);
        window.addEventListener('touchstart', onInteract, { passive: true } as any);
        window.addEventListener('keydown', onInteract);

        return () => {
            if (hideTimer) window.clearTimeout(hideTimer);
            window.removeEventListener('mousemove', onInteract);
            window.removeEventListener('touchstart', onInteract as any);
            window.removeEventListener('keydown', onInteract);
        };
    }, [viewingStories]);

    // Keyboard navigation
    React.useEffect(() => {
        if (!viewingStories) return;

        function handleKeyDown(e: KeyboardEvent) {
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName?.toLowerCase();
            if (tag === 'input' || tag === 'textarea' || (target as any)?.isContentEditable) {
                return; // Don't hijack keys while typing
            }
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                previousStory();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                nextStory();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeStories();
            } else if (e.key === ' ') {
                e.preventDefault();
                setPaused(v => !v);
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [viewingStories, currentGroupIndex, currentStoryIndex, storyGroups]);

    React.useEffect(() => {
        const styleId = 'stories-no-save-callout-style';
        if (document.getElementById(styleId)) return;
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .stories-media-surface img,
            .stories-media-surface video {
                -webkit-user-drag: none !important;
                -webkit-touch-callout: none !important;
                user-select: none !important;
                -webkit-user-select: none !important;
            }
            .stories-media-surface [data-story-interactive],
            .stories-media-surface button,
            .stories-media-surface a,
            .stories-media-surface input,
            .stories-media-surface textarea {
                pointer-events: auto;
            }
        `;
        document.head.appendChild(style);
        return () => {
            style.remove();
        };
    }, []);

    // Control video playback based on paused state
    React.useEffect(() => {
        if (!viewingStories || !videoRef.current) return;

        try {
            const currentGroup = storyGroups[currentGroupIndex];
            const currentStory = currentGroup?.stories?.[currentStoryIndex];

            if (currentStory?.mediaType === 'video') {
                if (paused) {
                    Promise
                        .resolve(videoRef.current.pause())
                        .catch(() => { /* ignore */ });
                } else {
                    Promise
                        .resolve(videoRef.current.play())
                        .catch(() => { /* ignore */ });
                }
            }
        } catch (error) {
            console.error('Error controlling video:', error);
        }
    }, [paused, viewingStories, currentGroupIndex, currentStoryIndex, storyGroups]);

    // Sync video muted state with isMuted state (for both regular and shared post videos)
    React.useEffect(() => {
        if (!viewingStories || !videoRef.current) return;

        try {
            const currentGroup = storyGroups[currentGroupIndex];
            const currentStory = currentGroup?.stories?.[currentStoryIndex];
            
            // Check if current story is a video (regular or shared post)
            const isVideo = currentStory?.mediaType === 'video' || 
                           (currentStory?.sharedFromPost && originalPost && 
                            (originalPost.mediaType === 'video' || originalPost.mediaItems?.[0]?.type === 'video'));
            
            if (isVideo && videoRef.current) {
                const video = videoRef.current;
                const shouldBeMuted = isMuted;
                
                // Force update muted state immediately
                video.muted = shouldBeMuted;
                
                // If unmuting, ensure video is playing and audio is enabled
                if (!shouldBeMuted) {
                    // Aggressively set muted to false multiple times
                    video.muted = false;
                    
                    // Ensure video is playing
                    if (video.paused) {
                        video.play().then(() => {
                            // After play succeeds, ensure muted is still false
                            if (videoRef.current) {
                                videoRef.current.muted = false;
                            }
                        }).catch(console.error);
                    } else {
                        // Video is already playing, just ensure muted is false
                        video.muted = false;
                    }
                    
                    // Use multiple timeouts to ensure the muted state sticks
                    const timeout1 = setTimeout(() => {
                        if (videoRef.current && !shouldBeMuted) {
                            videoRef.current.muted = false;
                        }
                    }, 50);
                    
                    const timeout2 = setTimeout(() => {
                        if (videoRef.current && !shouldBeMuted) {
                            videoRef.current.muted = false;
                            if (videoRef.current.paused) {
                                videoRef.current.play().catch(console.error);
                            }
                        }
                    }, 150);
                    
                    return () => {
                        clearTimeout(timeout1);
                        clearTimeout(timeout2);
                    };
                }
            }
        } catch (error) {
            console.error('Error syncing video muted state:', error);
        }
    }, [isMuted, viewingStories, currentGroupIndex, currentStoryIndex, storyGroups, originalPost]);

    // Also sync when originalPost loads (for shared posts)
    React.useEffect(() => {
        if (!viewingStories || !videoRef.current || !originalPost) return;

        const currentGroup = storyGroups[currentGroupIndex];
        const currentStory = currentGroup?.stories?.[currentStoryIndex];
        
        // Check if this is a shared post video
        if (currentStory?.sharedFromPost && 
            (originalPost.mediaType === 'video' || originalPost.mediaItems?.[0]?.type === 'video')) {
            // Sync muted state when originalPost loads
            if (videoRef.current) {
                const video = videoRef.current;
                const shouldBeMuted = isMuted;
                
                video.muted = shouldBeMuted;
                
                // If unmuting, ensure video is playing and audio is enabled
                if (!shouldBeMuted) {
                    // Double-check muted is false
                    video.muted = false;
                    
                    // Ensure video is playing
                    if (video.paused) {
                        video.play().catch(console.error);
                    }
                    
                    // Use a small delay to ensure the muted state is applied (capture current value)
                    const timeoutId = setTimeout(() => {
                        if (videoRef.current && videoRef.current.muted !== false) {
                            videoRef.current.muted = false;
                            if (videoRef.current.paused) {
                                videoRef.current.play().catch(console.error);
                            }
                        }
                    }, 100);
                    
                    return () => clearTimeout(timeoutId);
                }
            }
        }
    }, [originalPost, isMuted, viewingStories, currentGroupIndex, currentStoryIndex, storyGroups]);


    // Sort story groups: new (unviewed) stories first, then by latest (most recent) last
    const sortedGroups = React.useMemo(() => {
        return [...storyGroups].filter(group => group.stories && group.stories.length > 0).sort((a, b) => {
            // Check if groups have unviewed stories
            const aHasUnviewed = a.stories.some(s => !s.hasViewed);
            const bHasUnviewed = b.stories.some(s => !s.hasViewed);
            
            // Unviewed stories come first
            if (aHasUnviewed && !bHasUnviewed) return -1;
            if (!aHasUnviewed && bHasUnviewed) return 1;
            
            // Within same category (both unviewed or both viewed), sort by latest story
            // Most recent first for unviewed, most recent last for viewed
            const aLatest = a.stories.length > 0 ? Math.max(...a.stories.map(s => s.createdAt)) : 0;
            const bLatest = b.stories.length > 0 ? Math.max(...b.stories.map(s => s.createdAt)) : 0;
            
            if (aHasUnviewed && bHasUnviewed) {
                // Both unviewed: newest first
                return bLatest - aLatest;
            } else {
                // Both viewed: oldest first (newest last)
                return aLatest - bLatest;
            }
        });
    }, [storyGroups]);

    // Helper function to get time ago text (hoisted so it can be used above)
    function getTimeAgo(timestamp: number) {
        const seconds = Math.floor((Date.now() - timestamp) / 1000);

        if (seconds < 60) return 'Active now';
        if (seconds < 3600) return `Active ${Math.floor(seconds / 60)}m ago`;
        if (seconds < 86400) return `Active ${Math.floor(seconds / 3600)}h ago`;
        if (seconds < 604800) return `Active ${Math.floor(seconds / 86400)}d ago`;
        return `Active ${Math.floor(seconds / 604800)}w ago`;
    }

    // Build a shareable URL for the current story
    const getCurrentStoryShareUrl = () => {
        if (!currentGroup || !currentStory) return window.location.href;
        try {
            const base = window.location.origin;
            const handle = encodeURIComponent(currentGroup.userHandle);
            const storyId = encodeURIComponent(currentStory.id);
            return `${base}/stories?user=${handle}&story=${storyId}`;
        } catch {
            return window.location.href;
        }
    };

    React.useEffect(() => {
        if (showInsightsSheet) {
            setPaused(true);
            pausedRef.current = true;
            return;
        }
        setPaused(false);
        pausedRef.current = false;
    }, [showInsightsSheet]);

    React.useEffect(() => {
        if (!showInsightsSheet || insightsTab !== 'viewers' || !user?.id) return;
        const loadViewerFollowState = async () => {
            try {
                const followed = await getFollowedUsers(user.id);
                const followedSet = new Set((followed || []).map((h) => (h || '').toLowerCase()));
                const nextMap: Record<string, boolean> = {};
                const handles = Array.from(
                    new Set(
                        (insightsViewers.length > 0
                            ? insightsViewers
                            : storyViewerIdentities(currentStoryForMeta)
                        )
                            .map((row) => row.handle)
                            .filter(Boolean),
                    ),
                );
                handles.forEach((handle) => {
                    const normalized = (handle || '').toLowerCase();
                    nextMap[handle] = normalized === (user.handle || '').toLowerCase() || followedSet.has(normalized);
                });
                setViewerFollowMap(nextMap);
            } catch (error) {
                console.error('Failed to load viewer follow state:', error);
            }
        };
        loadViewerFollowState();
    }, [showInsightsSheet, insightsTab, user?.id, user?.handle, currentStoryForMeta?.id, insightsViewers, (currentStoryForMeta?.viewerHandles || []).join('|')]);

    React.useEffect(() => {
        if (!showInsightsSheet) {
            setInsightsViewers([]);
            setInsightsUniqueViewers(null);
            return;
        }
        const id = insightsStoryId || currentStoryForMeta?.id;
        if (!id) return;
        let cancelled = false;
        void fetchStoryInsights(id).then((payload) => {
            if (cancelled || payload.viewers.length === 0) return;
            setInsightsViewers(payload.viewers);
            setInsightsUniqueViewers(payload.uniqueViewers || payload.viewers.length);
        });
        return () => {
            cancelled = true;
        };
    }, [showInsightsSheet, insightsStoryId, currentStoryForMeta?.id]);

    // Guard: don't render if no user (share links are handled by AppGate → PublicStoryPage)
    if (!user) {
        return <Navigate to="/landing" replace />;
    }

    // Feed rail → Stories: popping Stories icon (share-sheet style) while stories load (~2.6s min).
    if (showStories24HoldScreen) {
        return (
            <div
                className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-black px-6"
                role="status"
                aria-live="polite"
                aria-label="Opening Shorts"
            >
                <div className="absolute inset-0 bg-gradient-to-b from-black to-[#23104F]" />
                {openingStill ? (
                    <img src={openingStill} alt="" className="absolute inset-0 h-full w-full object-cover" />
                ) : null}
                <div className="absolute inset-0 bg-black/25" />
                <div className="relative z-[2] flex flex-col items-center text-center max-w-sm">
                    <StoriesPopIcon size={80} exiting={stories24SplashExiting} />
                    <p className="mt-6 text-sm font-medium text-white/70">Opening Shorts…</p>
                    <p className="mt-1 text-[11px] text-white/35">Shorts</p>
                </div>
            </div>
        );
    }

    if (loading && openUserHandle && !stories24OpenFromFeedRail) {
        return (
            <div
                className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-black px-6"
                role="status"
                aria-live="polite"
                aria-label="Opening Short"
            >
                <div className="absolute inset-0 bg-gradient-to-b from-black to-[#23104F]" />
                {openingStill ? (
                    <img src={openingStill} alt="" className="absolute inset-0 h-full w-full object-cover" />
                ) : null}
                <div className="absolute inset-0 bg-black/25" />
                <div className="relative z-[2] flex flex-col items-center text-center max-w-sm">
                    <StoriesPopIcon size={72} />
                    <p className="mt-6 text-sm font-medium text-white/70">Opening Short…</p>
                </div>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <div className="text-center">
                    <div className="w-12 h-12 border-4 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                    <p className="text-gray-600 dark:text-gray-400">Loading clips...</p>
                </div>
            </div>
        );
    }

    const currentGroup = storyGroups[currentGroupIndex];
    const currentStory = currentGroup?.stories?.[currentStoryIndex];
    const currentStoryText = (
        currentStory?.text
        || (currentStory as any)?.text_content
        || (((currentStory as any)?.mediaItems || []).find((m: any) => m?.type === 'text')?.text)
        || ''
    ).trim();
    // Keep the centered link card tappable — wide edge hit areas were stealing Visit presses.
    const pastedLinkStory = isPastedLinkStory(currentStory);
    const storyEdgeTapClass = pastedLinkStory ? 'w-[12%]' : 'w-[30%]';
    const profileShareHandle = currentStory?.mediaType === 'video'
        ? null
        : profileShareHandleFromText(currentStoryText);
    // Image/MP4 (or any story with real media): author is already on the post card or in the frame—no extra "Shared from" bar.
    // Text-only shares: keep the explicit credit (no handle on a full-bleed image like a reposted clip).
    const isCurrentStoryVisualShare =
        !!currentStory?.mediaUrl || currentStory?.mediaType === 'image' || currentStory?.mediaType === 'video';
    const hasOriginalPostWithImageOrVideo = Boolean(
        originalPost &&
            ((originalPost.mediaUrl && originalPost.mediaUrl.trim() !== '') ||
                (originalPost.mediaItems && originalPost.mediaItems.length > 0))
    );
    const showExtraSharedFromBar =
        !isCurrentStoryVisualShare && !(currentStory?.sharedFromPost && hasOriginalPostWithImageOrVideo);
    const sharedStoryAuthor = (currentStory?.sharedFromUser || '').trim();
    const sharedStoryAuthorDisplay = sharedStoryAuthor.startsWith('@') ? sharedStoryAuthor.slice(1) : sharedStoryAuthor;
    const textShareShowsAuthor = Boolean(
        currentStory?.sharedFromPost &&
            originalPost &&
            !hasOriginalPostWithImageOrVideo &&
            (originalPost.text || '').trim() &&
            (originalPost.userHandle || '').trim(),
    );
    const showSharedStoryCredit =
        !!sharedStoryAuthor &&
        sharedStoryAuthor !== currentGroup?.userHandle &&
        showExtraSharedFromBar &&
        !textShareShowsAuthor;
    const isCurrentStoryVideo = Boolean(
        currentStory &&
            (currentStory.mediaType === 'video' ||
                (!!currentStory.mediaUrl && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(currentStory.mediaUrl)) ||
                (currentStory.sharedFromPost &&
                    originalPost &&
                    (originalPost.mediaType === 'video' || originalPost.mediaItems?.[0]?.type === 'video')))
    );
    const isViewingOwnStory = !!(currentGroup && user && (currentGroup.userId === user.id || currentGroup.userHandle === user.handle));
    const storyViewsCount = Number(currentStory?.views || 0);
    const storyRepliesCount = Number(currentStory?.replies?.length || 0);
    const storyReactionsCount = Number(currentStory?.reactions?.length || 0);
    const storyViewers =
        insightsViewers.length > 0 ? insightsViewers : storyViewerIdentities(currentStory);
    const storyViewerHandles = Array.from(new Set(storyViewers.map((row) => row.handle).filter(Boolean)));
    const storyUniqueViewers = insightsUniqueViewers ?? currentStory?.uniqueViewers ?? storyViewerHandles.length;
    const storyInsightsKind =
        currentStory?.mediaType === 'video'
            ? 'Video story'
            : (currentStory?.mediaUrl || '').trim()
              ? 'Photo story'
              : 'Text story';
    const hasStories = storyGroups.length > 0;

    // Story viewing UI
    if (viewingStories && currentStory && currentGroup && currentGroup.stories) {
        return (
            <>
                <div className="fixed inset-0 z-50 bg-black">
                    {/* Thin segmented progress — one segment per Short for this author */}
                    <div
                        className="pointer-events-none absolute top-0 left-0 right-0 z-50 px-2 pt-2 pb-1"
                        role="progressbar"
                        aria-label={`Short ${currentStoryIndex + 1} of ${currentGroup.stories.length}`}
                    >
                        <div className="flex gap-1">
                            {currentGroup.stories.map((story, idx) => {
                                const width = idx < currentStoryIndex ? 100 : idx === currentStoryIndex ? progress : 0;
                                return (
                                    <div key={story.id} className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/30">
                                        <div className="h-full rounded-full bg-white" style={{ width: `${width}%` }} />
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Story Media - Full screen Instagram style */}
                    <div
                        className="absolute inset-0 flex items-center justify-center"
                        onMouseDown={handleSwipeStart}
                        onMouseUp={handleSwipeEnd}
                        onMouseLeave={handleSwipeCancel}
                        onTouchStart={handleSwipeStart}
                        onTouchEnd={handleSwipeEnd}
                        onTouchCancel={handleSwipeCancel}
                        onPointerDown={handleHoldPauseStart}
                        onPointerUp={handleHoldPauseEnd}
                        onPointerCancel={handleHoldPauseEnd}
                        onPointerLeave={handleHoldPauseEnd}
                        onContextMenu={(e) => e.preventDefault()}
                        onDragStart={(e) => e.preventDefault()}
                        style={{
                            userSelect: 'none',
                            WebkitUserSelect: 'none',
                            WebkitTouchCallout: 'none',
                        }}
                    >
                        <button
                            type="button"
                            data-story-edge="prev"
                            aria-label="Previous Short"
                            className={`absolute inset-y-0 left-0 z-30 cursor-pointer bg-transparent ${storyEdgeTapClass}`}
                            onClick={(e) => handleStoryEdgeTap('prev', e)}
                        />
                        <button
                            type="button"
                            data-story-edge="next"
                            aria-label="Next Short"
                            className={`absolute inset-y-0 right-0 z-30 cursor-pointer bg-transparent ${storyEdgeTapClass}`}
                            onClick={(e) => handleStoryEdgeTap('next', e)}
                        />
                        <div
                            className={`pointer-events-none relative z-20 flex h-full w-full items-center justify-center stories-media-surface ${userSlideClass}`}
                        >
                            <div className="relative w-full h-full overflow-hidden bg-black">
                                {(() => {
                                    if (currentStory?.sharedFromPost && !originalPost && !sharedPostFetchFailed) {
                                        // Loading state while fetching original post
                                        return (
                                            <div className="w-full h-full flex items-center justify-center">
                                                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white"></div>
                                            </div>
                                        );
                                    }
                                    
                                    // Fallback: shared post but fetch failed or post not found – show story's own media (video/image we stored when creating the story)
                                    if (currentStory?.sharedFromPost && !originalPost && sharedPostFetchFailed && currentStory.mediaUrl) {
                                        const isVideo = currentStory.mediaType === 'video' || isVideoPlaybackUrl(currentStory.mediaUrl);
                                        const playback = storyPlaybackUrl(currentStory.mediaUrl);
                                        const still = isVideo ? storyPlaybackUrl(siblingJpegFromVideoUrl(currentStory.mediaUrl)) : playback;
                                        return (
                                            <div
                                                className="relative flex h-full w-full items-center justify-center px-7"
                                                style={{
                                                    background: sharedStoryBackdrop.gradient || SHARED_STORY_DEFAULT_GRADIENT,
                                                }}
                                            >
                                                {still ? (
                                                    <img
                                                        src={still}
                                                        alt=""
                                                        aria-hidden
                                                        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-60"
                                                    />
                                                ) : null}
                                                <div className="pointer-events-none absolute inset-0 bg-black/35" />
                                                <div className="relative z-10 w-full max-w-[300px] overflow-hidden rounded-xl bg-white shadow-[0_10px_28px_rgba(0,0,0,0.35)]">
                                                    <div className="relative aspect-[4/5] w-full overflow-hidden bg-neutral-900">
                                                        {isVideo ? (
                                                            <video
                                                                ref={videoRef}
                                                                src={playback}
                                                                poster={still || undefined}
                                                                className="absolute inset-0 h-full w-full object-cover"
                                                                autoPlay
                                                                loop
                                                                muted={isMuted}
                                                                playsInline
                                                                onLoadedData={() => {
                                                                    const video = videoRef.current;
                                                                    if (!video) return;
                                                                    video.muted = isMuted;
                                                                    if (video.paused) video.play().catch(() => {});
                                                                }}
                                                            />
                                                        ) : (
                                                            <img
                                                                src={playback}
                                                                alt="Shared clip"
                                                                className="absolute inset-0 h-full w-full object-cover"
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    }
                                    
                                    if (currentStory?.sharedFromPost && originalPost) {
                                        // This is a shared post - ALWAYS show the original post format, not the generated image
                                        // Check if it has media or is text-only
                                        const hasRealMedia = Boolean((originalPost.mediaUrl && originalPost.mediaUrl.trim() !== '') || (originalPost.mediaItems && originalPost.mediaItems.length > 0));
                                        
                                        if (hasRealMedia) {
                                            const mediaIsVideo = originalPost.mediaType === 'video' || originalPost.mediaItems?.[0]?.type === 'video' || isVideoPlaybackUrl(originalPost.mediaUrl);
                                            const mediaUrl = storyPlaybackUrl(originalPost.mediaUrl || originalPost.mediaItems?.[0]?.url);
                                            const still = sharedPostStillUrl(originalPost);
                                            const sharedCaptionSnippet = (
                                                originalPost.caption ||
                                                originalPost.text ||
                                                (originalPost as any).captionText ||
                                                ''
                                            ).trim();

                                            return (
                                                <div
                                                    className="relative flex h-full w-full items-center justify-center px-7"
                                                    style={{
                                                        background: sharedStoryBackdrop.gradient || SHARED_STORY_DEFAULT_GRADIENT,
                                                    }}
                                                >
                                                    {still ? (
                                                        <img
                                                            src={still}
                                                            alt=""
                                                            aria-hidden
                                                            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-60"
                                                        />
                                                    ) : null}
                                                    <div className="pointer-events-none absolute inset-0 bg-black/35" />
                                                    <div
                                                        className="pointer-events-auto relative z-10 w-full max-w-[300px] cursor-pointer overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_10px_28px_rgba(0,0,0,0.35)]"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setShowSharedPostModal(true);
                                                        }}
                                                    >
                                                        <div className="flex items-center gap-2 bg-white px-3 py-2">
                                                            <Avatar
                                                                src={getAvatarForHandle(originalPost.userHandle)}
                                                                name={originalPost.userHandle.split('@')[0]}
                                                                size={28}
                                                            />
                                                            <span className="truncate text-[13px] font-medium text-gray-900">
                                                                {originalPost.userHandle}
                                                            </span>
                                                        </div>
                                                        <div className="relative aspect-[4/5] w-full overflow-hidden bg-neutral-900">
                                                            {mediaIsVideo ? (
                                                                <video
                                                                    ref={videoRef}
                                                                    src={mediaUrl}
                                                                    poster={still || undefined}
                                                                    className="absolute inset-0 h-full w-full object-cover"
                                                                    autoPlay
                                                                    loop
                                                                    muted={isMuted}
                                                                    playsInline
                                                                    onLoadedData={() => {
                                                                        const video = videoRef.current;
                                                                        if (!video) return;
                                                                        video.muted = isMuted;
                                                                        if (video.paused) video.play().catch(() => {});
                                                                    }}
                                                                    onCanPlay={() => {
                                                                        const video = videoRef.current;
                                                                        if (!video) return;
                                                                        video.muted = isMuted;
                                                                        if (video.paused) video.play().catch(() => {});
                                                                    }}
                                                                />
                                                            ) : (
                                                                <img
                                                                    src={mediaUrl}
                                                                    alt="Shared post"
                                                                    className="absolute inset-0 h-full w-full object-cover"
                                                                />
                                                            )}
                                                        </div>
                                                        {sharedCaptionSnippet ? (
                                                            <div className="bg-white px-3 pb-2.5 pt-2">
                                                                <p className="line-clamp-3 text-[12px] leading-4 text-gray-900">
                                                                    <span className="font-bold">{originalPost.userHandle}</span>
                                                                    {' '}
                                                                    {sharedCaptionSnippet}
                                                                </p>
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                </div>
                                            );
                                        } else if (originalPost.text) {
                                            const cardId = isTextCardStyleId(originalPost.cardStyle)
                                                ? originalPost.cardStyle
                                                : null;
                                            const type = feedTextCardType(originalPost.text);
                                            const textColor = cardId ? TEXT_CARD_STYLES[cardId].textColor : '#F1F5F9';
                                            const authorHandle = (originalPost.userHandle || '').replace(/^@/, '').trim();
                                            return (
                                                <div
                                                    role="button"
                                                    tabIndex={0}
                                                    className="relative flex h-full w-full flex-col items-center justify-center px-7 text-center"
                                                    style={{
                                                        background: cardId ? textCardStyleBackground(cardId) : '#121721',
                                                        paddingTop: 'max(5.5rem, env(safe-area-inset-top))',
                                                        paddingBottom: 'max(6.5rem, env(safe-area-inset-bottom))',
                                                    }}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setShowSharedPostModal(true);
                                                    }}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter' || e.key === ' ') {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            setShowSharedPostModal(true);
                                                        }
                                                    }}
                                                >
                                                    <span
                                                        className="whitespace-pre-wrap break-words font-semibold"
                                                        style={{
                                                            color: textColor,
                                                            fontFamily: FEED_TEXT_CARD_FONT_WEB,
                                                            fontSize: type.fontSize,
                                                            lineHeight: 1.25,
                                                            letterSpacing: '-0.02em',
                                                        }}
                                                    >
                                                        {originalPost.text}
                                                    </span>
                                                    {authorHandle ? (
                                                        <button
                                                            type="button"
                                                            className="mt-6 inline-flex max-w-full items-center gap-2"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                const handle = originalPost.userHandle;
                                                                setViewingStories(false);
                                                                setTimeout(() => {
                                                                    navigate(`/user/${encodeURIComponent(handle)}`);
                                                                }, 100);
                                                            }}
                                                        >
                                                            <img
                                                                src={originalPost.avatarUrl || getAvatarForHandle(originalPost.userHandle)}
                                                                alt={authorHandle}
                                                                className="h-7 w-7 rounded-full object-cover"
                                                            />
                                                            <span className="truncate text-[15px] font-bold" style={{ color: textColor }}>
                                                                {authorHandle}
                                                            </span>
                                                        </button>
                                                    ) : null}
                                                </div>
                                            );
                                        } else {
                                            // Fallback for shared post that doesn't match media or text-only
                                            return (
                                                <div className="w-full h-full flex items-center justify-center">
                                                    <p className="text-white">Shared post</p>
                                                </div>
                                            );
                                        }
                                    }
                                    
                                    // Not a shared post - show regular story content
                                    if (profileShareHandle && currentStory?.mediaUrl) {
                                        return (
                                            <StoryProfileShareCard
                                                handle={profileShareHandle}
                                                avatarUrl={currentStory.mediaUrl}
                                                sharerName={currentStory.userHandle || currentGroup?.userHandle}
                                                onViewProfile={() => {
                                                    const handle = profileShareHandle;
                                                    setViewingStories(false);
                                                    setTimeout(() => {
                                                        navigate(`/user/${encodeURIComponent(handle)}`);
                                                    }, 100);
                                                }}
                                            />
                                        );
                                    }
                                    const pastedLink = storyPastedLinkUrl(currentStory);
                                    if (pastedLinkStory && pastedLink) {
                                        return (
                                            <StoryLinkStory
                                                text={currentStoryText || pastedLink}
                                                authorAvatar={currentGroup?.avatarUrl}
                                                authorName={currentGroup?.userHandle}
                                                textColor={
                                                    currentStory?.textStyle?.color ||
                                                    currentStory?.textColor ||
                                                    '#ffffff'
                                                }
                                                fontSize={storyTextFontSize(
                                                    currentStory?.textStyle?.size || currentStory?.textSize,
                                                )}
                                                initialPreview={currentStory?.linkPreview}
                                            />
                                        );
                                    }

                                    if (currentStory?.mediaUrl) {
                                        return currentStory.mediaType === 'video' ? (
                                            <video
                                                ref={videoRef}
                                                src={storyPlaybackUrl(currentStory.mediaUrl)}
                                                className="w-full h-full object-cover"
                                                autoPlay
                                                loop
                                                muted={isMuted}
                                                playsInline
                                                onLoadedData={() => {
                                                    const video = videoRef.current;
                                                    if (!video) return;
                                                    video.muted = isMuted;
                                                    if (video.paused) video.play().catch(() => {});
                                                }}
                                                onCanPlay={() => {
                                                    const video = videoRef.current;
                                                    if (!video) return;
                                                    video.muted = isMuted;
                                                    if (video.paused) video.play().catch(() => {});
                                                }}
                                                onPlay={() => {
                                                    // Ensure muted state is correct when video plays
                                                    if (videoRef.current && !isMuted) {
                                                        videoRef.current.muted = false;
                                                    }
                                                }}
                                            />
                                        ) : (
                                            <img
                                                src={storyPlaybackUrl(currentStory.mediaUrl)}
                                                alt=""
                                                className="w-full h-full object-cover select-none"
                                                draggable={false}
                                            />
                                        );
                                    }

                                    // Text-only story — full-screen template background + centered text (pre–speech-bubble stories UX)
                                    if (currentStoryText) {
                                        const taggedUsersPositions = currentStory?.taggedUsersPositions as
                                            | Array<{ handle: string; x: number; y: number }>
                                            | undefined;
                                        const sizeClass =
                                            currentStory?.textStyle?.size === 'small' || currentStory?.textSize === 'small'
                                                ? 'text-sm'
                                                : currentStory?.textStyle?.size === 'large' || currentStory?.textSize === 'large'
                                                  ? 'text-xl'
                                                  : 'text-base';

                                        return (
                                            <div
                                                className="relative flex h-full w-full items-center justify-center p-4"
                                                style={{
                                                    background: currentStory?.textStyle?.background || '#1a1a1a',
                                                }}
                                            >
                                                <div className="relative w-full max-w-md">
                                                    <div
                                                        className={`${sizeClass} whitespace-pre-wrap px-6 py-8 font-normal leading-relaxed`}
                                                        style={{
                                                            color:
                                                                currentStory?.textStyle?.color ||
                                                                currentStory?.textColor ||
                                                                '#ffffff',
                                                            overflowWrap: 'anywhere',
                                                            wordBreak: 'break-word',
                                                        }}
                                                    >
                                                        {currentStoryText}
                                                    </div>
                                                    {taggedUsersPositions && taggedUsersPositions.length > 0 && (
                                                        <>
                                                            {taggedUsersPositions.map((taggedUser) => (
                                                                <div
                                                                    key={taggedUser.handle}
                                                                    className="absolute"
                                                                    style={{
                                                                        left: `${taggedUser.x}%`,
                                                                        top: `${taggedUser.y}%`,
                                                                        transform: 'translate(-50%, -50%)',
                                                                        zIndex: 20,
                                                                        pointerEvents: 'auto',
                                                                    }}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        e.preventDefault();
                                                                        setViewingStories(false);
                                                                        setTimeout(() => {
                                                                            navigate(
                                                                                `/user/${encodeURIComponent(taggedUser.handle)}`,
                                                                            );
                                                                        }, 100);
                                                                    }}
                                                                >
                                                                    <div
                                                                        className="cursor-pointer rounded-full bg-white/20 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm hover:bg-white/30"
                                                                        style={{
                                                                            color:
                                                                                currentStory?.textStyle?.color ||
                                                                                currentStory?.textColor ||
                                                                                '#ffffff',
                                                                            textShadow: '1px 1px 2px rgba(0,0,0,0.5)',
                                                                        }}
                                                                    >
                                                                        @{taggedUser.handle}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </>
                                                    )}
                                                    {currentStory?.taggedUsers &&
                                                        currentStory.taggedUsers.length > 0 &&
                                                        !taggedUsersPositions && (
                                                            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 px-6">
                                                                {currentStory.taggedUsers.map((handle) => (
                                                                    <button
                                                                        key={handle}
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            e.preventDefault();
                                                                            setViewingStories(false);
                                                                            setTimeout(() => {
                                                                                navigate(
                                                                                    `/user/${encodeURIComponent(handle)}`,
                                                                                );
                                                                            }, 100);
                                                                        }}
                                                                        className="rounded-full bg-white/20 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm hover:bg-white/30"
                                                                        style={{
                                                                            color:
                                                                                currentStory?.textStyle?.color ||
                                                                                currentStory?.textColor ||
                                                                                '#ffffff',
                                                                            textShadow: '1px 1px 2px rgba(0,0,0,0.5)',
                                                                        }}
                                                                    >
                                                                        @{handle}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                </div>
                                            </div>
                                        );
                                    }

                                    // Fallback - should never reach here, but ensures something always renders
                                    return (
                                        <div
                                            className="w-full h-full flex items-center justify-center p-4"
                                            style={{
                                                background: '#1a1a1a'
                                            }}
                                        >
                                            <p className="text-white">Story</p>
                                        </div>
                                    );
                                })()}

                                {/* Sticker Overlays for all stories (but never on re-shared posts from feed) */}
                                {currentStory?.stickers && currentStory.stickers.length > 0 && !currentStory?.sharedFromPost && (
                                    <>
                                        {(() => {
                                            const seenLocations = new Set<string>();
                                            return currentStory.stickers.map((overlay) => {
                                            // Render link stickers (clickable)
                                            if (overlay.linkUrl) {
                                                const scale = overlay.scale || 1;
                                                const linkLabel = (() => {
                                                    const explicit = (overlay.linkName || overlay.textContent || '').trim();
                                                    if (explicit) return explicit;
                                                    try {
                                                        return new URL(overlay.linkUrl || '').hostname.replace(/^www\./i, '');
                                                    } catch {
                                                        return 'Shop now';
                                                    }
                                                })();
                                                return (
                                                    <button
                                                        key={overlay.id}
                                                        type="button"
                                                        className="absolute pointer-events-auto cursor-pointer"
                                                        style={{
                                                            left: `${overlay.x}%`,
                                                            top: `${overlay.y}%`,
                                                            transform: `translate(-50%, -50%) scale(${scale}) rotate(${overlay.rotation}deg)`,
                                                            opacity: overlay.opacity,
                                                            zIndex: 20
                                                        }}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleStoryLinkTap(overlay.linkUrl);
                                                        }}
                                                    >
                                                        <div
                                                            className="inline-flex items-center gap-1.5 rounded-[10px] bg-white px-3 py-2 shadow-[0_8px_22px_rgba(0,0,0,0.22)]"
                                                            style={{ maxWidth: '14rem' }}
                                                        >
                                                            <FiLink className="h-3.5 w-3.5 shrink-0 text-[#111111]" />
                                                            <span className="truncate text-sm font-semibold text-[#111111]">
                                                                {linkLabel}
                                                            </span>
                                                        </div>
                                                    </button>
                                                );
                                            }
                                            
                                            // Render text stickers (text and location)
                                            if (overlay.textContent && !overlay.linkUrl) {
                                                const scale = overlay.scale || 1;
                                                const isLocation = overlay.sticker.category === 'Location';
                                                if (isLocation) {
                                                    const locationKey = String(overlay.textContent).trim().toLowerCase();
                                                    if (seenLocations.has(locationKey)) return null;
                                                    seenLocations.add(locationKey);
                                                    return (
                                                        <div
                                                            key={overlay.id}
                                                            className="absolute pointer-events-none"
                                                            style={{
                                                                left: `${overlay.x}%`,
                                                                top: `${overlay.y}%`,
                                                                transform: `translate(-50%, -50%) scale(${scale}) rotate(${overlay.rotation}deg)`,
                                                                opacity: overlay.opacity,
                                                                zIndex: 20,
                                                            }}
                                                        >
                                                            <div className="inline-flex max-w-[78vw] items-center gap-1.5 rounded-lg bg-black/60 px-3 py-1.5">
                                                                <svg className="h-3.5 w-3.5 shrink-0 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                                    <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                                                                </svg>
                                                                <span className="truncate text-sm font-semibold text-white">{overlay.textContent}</span>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                const fontSize = overlay.fontSize === 'small' ? 'text-sm' :
                                                    overlay.fontSize === 'large' ? 'text-3xl' : 'text-xl';
                                                return (
                                                    <div
                                                        key={overlay.id}
                                                        className="absolute pointer-events-none"
                                                        style={{
                                                            left: `${overlay.x}%`,
                                                            top: `${overlay.y}%`,
                                                            transform: `translate(-50%, -50%) scale(${scale}) rotate(${overlay.rotation}deg)`,
                                                            opacity: overlay.opacity,
                                                            zIndex: 20
                                                        }}
                                                    >
                                                        <div
                                                            className={`text-center font-semibold ${fontSize}`}
                                                            style={{
                                                                color: overlay.textColor || '#FFFFFF',
                                                                textShadow: '0 1px 6px rgba(0,0,0,0.65)',
                                                                whiteSpace: 'pre-wrap',
                                                                overflowWrap: 'anywhere',
                                                                wordBreak: 'break-word',
                                                                lineHeight: 1.25,
                                                                letterSpacing: '-0.01em',
                                                                maxWidth: 'min(82vw, 24rem)'
                                                            }}
                                                        >
                                                            {overlay.textContent}
                                                        </div>
                                                    </div>
                                                );
                                            }
                                            
                                            // Render emoji stickers
                                            if (overlay.sticker.emoji) {
                                                return (
                                            <div
                                                key={overlay.id}
                                                className="absolute"
                                                style={{
                                                    left: `${overlay.x}%`,
                                                    top: `${overlay.y}%`,
                                                    transform: `translate(-50%, -50%) scale(${overlay.scale}) rotate(${overlay.rotation}deg)`,
                                                    opacity: overlay.opacity,
                                                    zIndex: 20
                                                }}
                                            >
                                                    <span className="text-4xl" style={{ fontSize: `${50 * overlay.scale}px` }}>
                                                        {overlay.sticker.emoji}
                                                    </span>
                                                    </div>
                                                );
                                            }
                                            
                                            // Render image/GIF stickers
                                            if (overlay.sticker.url) {
                                                return (
                                                    <div
                                                        key={overlay.id}
                                                        className="absolute"
                                                        style={{
                                                            left: `${overlay.x}%`,
                                                            top: `${overlay.y}%`,
                                                            transform: `translate(-50%, -50%) scale(${overlay.scale}) rotate(${overlay.rotation}deg)`,
                                                            opacity: overlay.opacity,
                                                            zIndex: 20
                                                        }}
                                                    >
                                                    <img
                                                        src={overlay.sticker.url}
                                                        alt=""
                                                        className="max-w-[100px] max-h-[100px]"
                                                        style={{ pointerEvents: 'none' }}
                                                    />
                                            </div>
                                                );
                                            }
                                            
                                            return null;
                                        });
                                        })()}
                                    </>
                                )}

                                {/* Tagged Users Display for media stories */}
                                {currentStory?.taggedUsersPositions && currentStory.taggedUsersPositions.length > 0 && (
                                    <>
                                        {currentStory.taggedUsersPositions.map((taggedUser) => (
                                            <div
                                                key={taggedUser.handle}
                                                className="absolute"
                                                style={{
                                                    left: `${taggedUser.x}%`,
                                                    top: `${taggedUser.y}%`,
                                                    transform: 'translate(-50%, -50%)',
                                                    zIndex: 25,
                                                    pointerEvents: 'auto'
                                                }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    e.preventDefault();
                                                    setViewingStories(false);
                                                    setTimeout(() => {
                                                        navigate(`/user/${encodeURIComponent(taggedUser.handle)}`);
                                                    }, 100);
                                                }}
                                            >
                                                <div className="px-3 py-1.5 bg-white/20 backdrop-blur-sm rounded-full text-white text-sm font-medium hover:bg-white/30 transition-colors cursor-pointer border border-white/30"
                                                    style={{
                                                        textShadow: '1px 1px 2px rgba(0,0,0,0.5)'
                                                    }}
                                                >
                                                    @{taggedUser.handle}
                                                </div>
                                            </div>
                                        ))}
                                    </>
                                )}

                                {/* Fallback: If no positions but taggedUsers array exists, show at bottom */}
                                {currentStory?.taggedUsers && currentStory.taggedUsers.length > 0 && (!currentStory.taggedUsersPositions || currentStory.taggedUsersPositions.length === 0) && (
                                    <div className="absolute bottom-20 left-0 right-0 flex flex-wrap items-center justify-center gap-2 px-6 z-20">
                                        {currentStory.taggedUsers.map((handle) => (
                                            <button
                                                key={handle}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    e.preventDefault();
                                                    setViewingStories(false);
                                                    setTimeout(() => {
                                                        navigate(`/user/${encodeURIComponent(handle)}`);
                                                    }, 100);
                                                }}
                                                className="px-3 py-1.5 bg-white/20 backdrop-blur-sm rounded-full text-white text-sm font-medium hover:bg-white/30 transition-colors border border-white/30"
                                                style={{
                                                    textShadow: '1px 1px 2px rgba(0,0,0,0.5)'
                                                }}
                                            >
                                                @{handle}
                                            </button>
                                        ))}
                                    </div>
                                )}

                            </div>
                        </div>
                    </div>


                    {/* Header with user info - Instagram style */}
                    <div className="absolute top-3 left-0 right-0 px-4 z-50" data-story-interactive>
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 flex-1 min-w-0 pr-2">
                                <div 
                                    className="flex items-center gap-3 cursor-pointer hover:opacity-80 transition-opacity flex-1 min-w-0"
                                    data-story-header-avatar="true"
                                    onClick={handleStoryAvatarTap}
                                >
                                    <div className="relative">
                                        <Avatar
                                            src={currentGroup?.avatarUrl}
                                            name={currentGroup?.name || 'User'}
                                            size="sm"
                                        />
                                        {currentGroup?.userHandle && user?.handle && currentGroup.userHandle !== user.handle && !isFollowingStoryUser && (
                                            <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-cyan-500 border border-black/50">
                                                <FiPlus className="w-2.5 h-2.5 text-white" />
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-0.5 min-w-0">
                                        <div className="flex items-center gap-1.5 min-w-0 max-w-[min(55vw,16rem)]">
                                            <p className="text-white font-semibold text-sm truncate max-w-full">{currentGroup?.userHandle}</p>
                                            <VerifiedBadge
                                                accountType={
                                                    currentGroup?.userHandle &&
                                                    user?.handle === currentGroup.userHandle
                                                        ? user?.accountType
                                                        : getAccountTypeForHandle(currentGroup?.userHandle)
                                                }
                                                size={13}
                                            />
                                        </div>
                                        {/* Metadata carousel: location → venue → timestamp (collapsible for cleaner header) */}
                                        {storyMetadataItems.length > 0 ? (() => {
                                            const current = storyMetadataItems[storyMetadataIndex];
                                            if (!current) {
                                                return currentStory?.createdAt ? (
                                                    <p className="text-white/70 text-xs">{getTimeAgo(currentStory.createdAt)}</p>
                                                ) : null;
                                            }
                                            return (
                                                <div
                                                    className="min-w-0 max-w-[160px] overflow-hidden"
                                                    title={storyMetadataItems.map((m) => m.label).join(' · ')}
                                                >
                                                    <div
                                                        key={storyMetadataIndex}
                                                        className="truncate text-xs font-medium text-white/80 metadata-carousel-slide-left"
                                                    >
                                                        {current.label}
                                                    </div>
                                                </div>
                                            );
                                        })() : currentStory?.createdAt ? (
                                            <p className="text-white/70 text-xs">{getTimeAgo(currentStory.createdAt)}</p>
                                        ) : null}
                                    </div>
                                </div>
                                
                                {/* Follow/Following button */}
                                {false && currentGroup?.userHandle && user?.handle && currentGroup.userHandle !== user?.handle && (
                                    <button
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            if (!currentGroup?.userHandle || isFollowLoading || !user?.id) return;
                                            
                                            const handle = currentGroup.userHandle;
                                            const wasFollowing = isFollowingStoryUser;
                                            // Optimistic update: show new state immediately
                                            setIsFollowingStoryUser(!wasFollowing);
                                            setFollowState(user?.id || '', handle, !wasFollowing);
                                            setIsFollowLoading(true);
                                            
                                            const useLaravelApi = typeof import.meta !== 'undefined' && import.meta.env?.VITE_USE_LARAVEL_API !== 'false';
                                            // Mock-only: no API call, update local state and finish (no delay)
                                            if (!useLaravelApi) {
                                                window.dispatchEvent(new CustomEvent('followToggled', { detail: { handle, isFollowing: !wasFollowing } }));
                                                setIsFollowLoading(false);
                                                if (!wasFollowing) showToast?.('Following');
                                                else showToast?.('Unfollowed');
                                                return;
                                            }
                                            
                                            try {
                                                const followedUsers = await getFollowedUsers(user.id);
                                                const isCurrentlyFollowing = followedUsers.some((h: string) => h.toLowerCase() === handle.toLowerCase());
                                                const profilePrivate = isProfilePrivate(handle);
                                                
                                                // Private profile + trying to follow = request only, do not add to follow list
                                                if (profilePrivate && !isCurrentlyFollowing && user?.handle) {
                                                    createFollowRequest(user.handle, handle);
                                                    setFollowState(user.id, handle, false);
                                                    setIsFollowingStoryUser(false);
                                                    Swal.fire(bottomSheet({
                                                        title: 'Follow Request Sent',
                                                        message: 'Your follow request has been sent. You will be notified when they accept.',
                                                        icon: 'alert',
                                                    }));
                                                    return;
                                                }
                                                
                                                // Call API to toggle follow (handle encoding is done inside toggleFollow)
                                                console.log('Toggling follow for handle:', handle);
                                                const result = await toggleFollow(handle);
                                                console.log('Toggle follow result:', result);
                                                
                                                // Update state based on response
                                                if (result.status === 'unfollowed') {
                                                    setIsFollowingStoryUser(false);
                                                    showToast?.('Unfollowed');
                                                } else if (result.status === 'pending') {
                                                    setIsFollowingStoryUser(false);
                                                    Swal.fire(bottomSheet({
                                                        title: 'Follow Request Sent',
                                                        message: 'Your follow request has been sent.',
                                                        icon: 'success',
                                                    }));
                                                } else if (result.status === 'accepted' || result.following === true) {
                                                    setIsFollowingStoryUser(true);
                                                    showToast?.('Following');
                                                } else {
                                                    // Fallback: toggle based on current state if response is unclear
                                                    setIsFollowingStoryUser(!isCurrentlyFollowing);
                                                }
                                                
                                                // Refresh follow status to ensure accuracy
                                                setTimeout(async () => {
                                                    try {
                                                        const updatedFollowedUsers = await getFollowedUsers(user.id);
                                                        setIsFollowingStoryUser(updatedFollowedUsers.some((h: string) => h.toLowerCase() === handle.toLowerCase()));
                                                    } catch (refreshError) {
                                                        console.error('Error refreshing follow status:', refreshError);
                                                    }
                                                }, 500);
                                                
                                            } catch (error: any) {
                                                console.error('Error toggling follow:', error);
                                                
                                                // Check if it's a connection error
                                                const isConnectionError = 
                                                    error?.message === 'CONNECTION_REFUSED' ||
                                                    error?.name === 'ConnectionRefused' ||
                                                    error?.message?.includes('Failed to fetch') ||
                                                    error?.message?.includes('ERR_CONNECTION_REFUSED') ||
                                                    error?.message?.includes('NetworkError');
                                                
                                                if (isConnectionError) {
                                                    console.log('Backend not available, using local state fallback');
                                                    const userState = getState(user.id);
                                                    const wasFollowing = getFollowState(userState.follows || {}, handle);
                                                    const profilePrivate = isProfilePrivate(handle);
                                                    
                                                    // Private profile + trying to follow = request only, do not add to follow list
                                                    if (profilePrivate && !wasFollowing && user?.handle) {
                                                        createFollowRequest(user.handle, handle);
                                                        setFollowState(user.id, handle, false);
                                                        setIsFollowingStoryUser(false);
                                                        Swal.fire(bottomSheet({
                                                            title: 'Follow Request Sent',
                                                            message: 'Your follow request has been sent. You will be notified when they accept.',
                                                            icon: 'alert',
                                                        }));
                                                        return;
                                                    }
                                                    
                                                    try {
                                                        const newFollowingState = !wasFollowing;
                                                        setFollowState(user.id, handle, newFollowingState);
                                                        const userPost = currentStory?.sharedFromPost ? originalPost : null;
                                                        if (userPost?.id) {
                                                            await toggleFollowForPost(user.id, userPost.id, handle);
                                                        }
                                                        setIsFollowingStoryUser(newFollowingState);
                                                        if (newFollowingState) {
                                                            showToast?.('Following');
                                                        } else {
                                                            showToast?.('Unfollowed');
                                                        }
                                                        window.dispatchEvent(new CustomEvent('followToggled', {
                                                            detail: { handle: handle, isFollowing: newFollowingState }
                                                        }));
                                                    } catch (fallbackError) {
                                                        console.error('Error in fallback follow toggle:', fallbackError);
                                                        showToast?.('Backend not available. Please start the backend server.');
                                                    }
                                                } else {
                                                    showToast?.('Failed to update follow status. Please try again.');
                                                }
                                            } finally {
                                                setIsFollowLoading(false);
                                            }
                                        }}
                                        disabled={isFollowLoading}
                                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all duration-200 disabled:opacity-50 flex items-center gap-1.5 ${
                                            isFollowingStoryUser
                                                ? 'bg-white/20 text-white border border-white/30 hover:bg-white/30'
                                                : 'bg-blue-500 text-white hover:bg-blue-600'
                                        }`}
                                    >
                                        {isFollowingStoryUser ? (
                                            <>
                                                <FiUserCheck className="w-3.5 h-3.5" />
                                                <span>Following</span>
                                            </>
                                        ) : (
                                            <>
                                                <FiUserPlus className="w-3.5 h-3.5" />
                                                <span>Follow</span>
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    {isCurrentStoryVideo && (
                                        <button
                                            type="button"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onPointerUp={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                triggerMuteAction();
                                            }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                            }}
                                            className="pointer-events-auto p-2 rounded-full bg-black/45 border border-white/20"
                                            aria-label={isMuted ? 'Unmute story' : 'Mute story'}
                                        >
                                            {isMuted ? (
                                                <FiVolumeX className="w-5 h-5 text-white" />
                                            ) : (
                                                <FiVolume2 className="w-5 h-5 text-white" />
                                            )}
                                        </button>
                                    )}
                                    <button
                                        onClick={closeStories}
                                        className="pointer-events-auto p-2"
                                    >
                                        <FiX className="w-6 h-6 text-white" />
                                    </button>
                                </div>
                        </div>
                    </div>

                    {showSharedStoryCredit && currentStoryText && (
                        <div className="absolute bottom-[7.9rem] left-1/2 -translate-x-1/2 z-[75] inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/60 px-3 py-1 text-xs text-white/90 backdrop-blur-md">
                            <img
                                src={getAvatarForHandle(sharedStoryAuthor)}
                                alt={sharedStoryAuthorDisplay}
                                className="h-5 w-5 rounded-full object-cover border border-white/30"
                            />
                            <span>Shared from <span className="font-semibold">{sharedStoryAuthorDisplay}</span></span>
                        </div>
                    )}

                    {showStoryProfileCard && (
                        <div className="absolute top-16 left-4 z-[70]" data-story-interactive>
                            <div className="w-[220px] rounded-2xl border border-white/20 bg-black/70 backdrop-blur-md p-2 shadow-2xl">
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (currentGroup?.userHandle) {
                                            setViewingStories(false);
                                            setTimeout(() => {
                                                navigate(`/user/${encodeURIComponent(currentGroup.userHandle)}`);
                                            }, 100);
                                        }
                                    }}
                                    className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-white hover:bg-white/10 transition-colors"
                                >
                                    View profile
                                </button>
                                {currentGroup?.userHandle && user?.handle && currentGroup.userHandle !== user.handle && (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleStoryFollowQuickToggle();
                                        }}
                                        disabled={isFollowLoading}
                                        className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-cyan-200 hover:bg-white/10 transition-colors disabled:opacity-50"
                                    >
                                        {isFollowingStoryUser ? 'Unfollow' : 'Follow'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowStoryProfileCard(false);
                                        resumeStoryIfAllowed();
                                    }}
                                    className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-white/80 hover:bg-white/10 transition-colors"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Story Text - Only show for original stories (not feed re-shares),
                        and only if media is not a generated text image (data URL) */}
                    {currentStoryText && !profileShareHandle && !currentStory?.sharedFromPost && currentStory?.mediaUrl && !currentStory.mediaUrl.startsWith('data:image') && (
                        <div className="absolute bottom-32 left-0 right-0 px-4 z-[55] pointer-events-none">
                            <div className="backdrop-blur-md bg-black/30 rounded-2xl px-4 py-3 border border-white/10 shadow-lg max-w-md mx-auto pointer-events-auto">
                                <p
                                    className={`font-semibold text-center ${currentStory?.textSize === 'small' ? 'text-sm' :
                                        currentStory?.textSize === 'large' ? 'text-2xl' :
                                            'text-lg'
                                        } break-words whitespace-pre-wrap`}
                                    style={{
                                        color: currentStory?.textColor || 'white',
                                        textShadow: '1px 1px 2px rgba(0,0,0,0.5)',
                                        overflowWrap: 'anywhere',
                                        wordBreak: 'break-word',
                                    }}
                                >
                                    {(() => {
                                        // Parse mentions (@handle) and make them clickable
                                        const text = currentStoryText || '';
                                        const parts: (string | React.ReactNode)[] = [];
                                        // Match @handle (including @ in handle like @Sarah@Artane)
                                        // Updated regex to match @ followed by word characters, @, and more word characters
                                        const mentionRegex = /@([\w@]+)/g;
                                        let lastIndex = 0;
                                        let match;

                                        while ((match = mentionRegex.exec(text)) !== null) {
                                            // Add text before the mention
                                            if (match.index > lastIndex) {
                                                parts.push(text.substring(lastIndex, match.index));
                                            }
                                            
                                            // Check if this mention is in taggedUsers
                                            const handle = match[1]; // This will be "Sarah@Artane" from "@Sarah@Artane"
                                            const isTagged = currentStory.taggedUsers?.includes(handle);
                                            
                                            // Debug logging
                                            if (import.meta.env.DEV) {
                                                console.log('Story mention check:', {
                                                    text,
                                                    handle,
                                                    taggedUsers: currentStory.taggedUsers,
                                                    isTagged
                                                });
                                            }
                                            
                                            if (isTagged) {
                                                // Make it a clickable link
                                                parts.push(
                                                    <span
                                                        key={match.index}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            e.preventDefault();
                                                            console.log('Clicked mention:', handle);
                                                            // Close stories first, then navigate
                                                            setViewingStories(false);
                                                            setTimeout(() => {
                                                                navigate(`/user/${encodeURIComponent(handle)}`);
                                                            }, 100);
                                                        }}
                                                        onTouchStart={(e) => {
                                                            e.stopPropagation();
                                                            const touch = e.touches[0];
                                                            mentionTouchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
                                                            mentionTouchMovedRef.current = false;
                                                        }}
                                                        onTouchMove={(e) => {
                                                            e.stopPropagation();
                                                            const start = mentionTouchStartRef.current;
                                                            const touch = e.touches[0];
                                                            if (!start || !touch) return;
                                                            const dx = Math.abs(touch.clientX - start.x);
                                                            const dy = Math.abs(touch.clientY - start.y);
                                                            if (dx > 10 || dy > 10) {
                                                                mentionTouchMovedRef.current = true;
                                                            }
                                                        }}
                                                        onTouchEnd={(e) => {
                                                            e.stopPropagation();
                                                            if (mentionTouchMovedRef.current) {
                                                                mentionTouchMovedRef.current = false;
                                                                mentionTouchStartRef.current = null;
                                                                return;
                                                            }
                                                            e.preventDefault();
                                                            console.log('Touched mention:', handle);
                                                            // Close stories first, then navigate
                                                            setViewingStories(false);
                                                            setTimeout(() => {
                                                                navigate(`/user/${encodeURIComponent(handle)}`);
                                                            }, 100);
                                                            mentionTouchStartRef.current = null;
                                                        }}
                                                        onMouseDown={(e) => {
                                                            e.stopPropagation();
                                                        }}
                                                        className="underline hover:opacity-80 active:opacity-60 transition-opacity cursor-pointer font-semibold inline-block"
                                                        style={{
                                                            color: currentStory?.textColor || 'white',
                                                            textShadow: '1px 1px 2px rgba(0,0,0,0.5)',
                                                            pointerEvents: 'auto',
                                                            zIndex: 1000,
                                                            position: 'relative'
                                                        }}
                                                    >
                                                        @{handle}
                                                    </span>
                                                );
                                            } else {
                                                // Just show as text if not tagged
                                                parts.push(`@${handle}`);
                                            }
                                            
                                            lastIndex = match.index + match[0].length;
                                        }
                                        
                                        // Add remaining text
                                        if (lastIndex < text.length) {
                                            parts.push(text.substring(lastIndex));
                                        }
                                        
                                        return parts.length > 0 ? parts : text;
                                    })()}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Bottom Action Bar - Instagram Style */}
                    <div className="absolute bottom-0 left-0 right-0 z-[60] pointer-events-none px-4 pt-8 pb-5" data-story-interactive>
                        <div
                            className="flex items-center gap-2 max-w-md mx-auto pointer-events-auto"
                            style={{ flexWrap: 'nowrap' }}
                            onClickCapture={stopStoryControlPropagation}
                        >
                            {isViewingOwnStory ? (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const id = currentStory?.id;
                                        if (!id) return;
                                        setInsightsStoryId(id);
                                        setShowInsightsSheet(true);
                                    }}
                                    className="flex-1 rounded-full border border-white/30 bg-black/60 backdrop-blur-md px-4 py-3 text-center text-[13px] font-semibold text-white/95"
                                >
                                    {storyViewsCount} views • Tap for insights
                                </button>
                            ) : showReplyComposer ? (
                                <div className="flex-1 flex items-center gap-1.5">
                                    <input
                                        type="text"
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        placeholder={`Reply to ${currentGroup?.userHandle || 'story'}`}
                                        className="flex-1 rounded-full px-3 py-2 text-white placeholder-white/70 text-xs border-2 border-white min-w-0 bg-black/45 focus:bg-black/65 focus:text-white focus:placeholder-white/65 focus:border-white focus:outline-none focus:ring-1 focus:ring-white/45 appearance-none"
                                        style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', caretColor: '#ffffff' }}
                                        autoFocus
                                    />
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleReply();
                                        }}
                                        onTouchEnd={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            handleReply();
                                        }}
                                        disabled={!replyText.trim()}
                                        className="px-2.5 py-2 rounded-full bg-white text-black text-xs font-semibold disabled:opacity-50"
                                    >
                                        Send
                                    </button>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setShowReplyComposer(false);
                                            setReplyText('');
                                            setPaused(false);
                                            pausedRef.current = false;
                                        }}
                                        onTouchEnd={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            setShowReplyComposer(false);
                                            setReplyText('');
                                            setPaused(false);
                                            pausedRef.current = false;
                                        }}
                                        className="px-2.5 py-2 rounded-full bg-white/10 text-white text-xs font-semibold"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    onPointerUp={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        if (isViewingOwnStory) return;
                                        setShowReplyComposer(true);
                                    }}
                                    onTouchEnd={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setShowReplyComposer(true);
                                    }}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                    }}
                                    className="flex-1 bg-white/10 rounded-full px-3 py-2 text-left text-white/80 text-xs font-bold border-2 border-white min-w-0"
                                >
                                    Send message
                                </button>
                            )}
                            
                            {!isViewingOwnStory ? (
                            <button
                                type="button"
                                onPointerUp={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    triggerLikeAction();
                                }}
                                onTouchEnd={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    triggerLikeAction();
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                }}
                                className="p-1.5 flex-shrink-0"
                            >
                                <FiThumbsUp className={`w-5 h-5 ${(localReactionByStoryId[currentStory?.id || ''] || currentStory?.userReaction) ? 'text-cyan-400' : 'text-white'}`} />
                            </button>
                            ) : null}

                            {/* Share Button */}
                            <button
                                type="button"
                                onPointerUp={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    setShowStoryShareModal(true);
                                }}
                                onTouchEnd={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    setShowStoryShareModal(true);
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                }}
                                className="p-1.5 flex-shrink-0"
                            >
                                <FiSend className="w-5 h-5 text-white" />
                            </button>

                        </div>
                    </div>

                    {/* Swipe navigation is handled on the main media container */}
                </div>

                {deliveryFx && (
                    <>
                        <style dangerouslySetInnerHTML={{ __html: `
                            @keyframes story-delivery-drop {
                                0% {
                                    transform: translate(-50%, -50%) scale(1);
                                    opacity: 1;
                                }
                                22% {
                                    transform: translate(-50%, -62%) scale(1.08);
                                    opacity: 1;
                                }
                                74% {
                                    transform: translate(calc(-50% + var(--dx) * 0.82), calc(-50% + var(--dy) * 0.82 - 10px)) scale(0.66);
                                    opacity: 0.9;
                                }
                                100% {
                                    transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(0.3);
                                    opacity: 0.06;
                                }
                            }
                        `}} />
                        <div className="fixed inset-0 pointer-events-none z-[95]">
                            <div
                                className="absolute rounded-2xl border border-cyan-300/40 bg-black/70 backdrop-blur-md px-3 py-2 shadow-[0_10px_30px_rgba(6,182,212,0.25)]"
                                style={{
                                    left: deliveryFx.startX,
                                    top: deliveryFx.startY,
                                    transform: 'translate(-50%, -50%) scale(1)',
                                    opacity: 1,
                                    ['--dx' as string]: `${deliveryFx.targetX - deliveryFx.startX}px`,
                                    ['--dy' as string]: `${deliveryFx.targetY - deliveryFx.startY}px`,
                                    animation: deliveryFx.phase === 'fly'
                                        ? 'story-delivery-drop 3.8s cubic-bezier(0.16,1,0.3,1) forwards'
                                        : 'none',
                                }}
                            >
                                <div className="flex items-center gap-2">
                                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-cyan-500/90 text-white">
                                        {deliveryFx.kind === 'message' ? (
                                            <FiSend className="w-3.5 h-3.5" />
                                        ) : (
                                            <FiThumbsUp className="w-3.5 h-3.5" />
                                        )}
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-[11px] font-semibold text-white">
                                            {deliveryFx.kind === 'message' ? 'Message sent' : 'Like sent'}
                                        </p>
                                        <p className="text-[10px] text-cyan-100/90 truncate">@{deliveryFx.toHandle}</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </>
                )}

                


                {/* Question Answer Modal removed */}

                {/* Story Share Sheet - for WhatsApp, Copy Link, etc. */}
                {showStoryShareModal && currentStory && (
                    <div
                        className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm flex items-end"
                        onClick={() => setShowStoryShareModal(false)}
                    >
                        <div
                            className="w-full bg-gray-900 text-white rounded-t-3xl p-4 pb-6 animate-in slide-in-from-bottom duration-300"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-3">
                                {storyDmOpen ? (
                                    <button
                                        type="button"
                                        onClick={() => setStoryDmOpen(false)}
                                        className="p-2 rounded-full hover:bg-gray-800 transition-colors"
                                        aria-label="Back"
                                    >
                                        <FiChevronLeft className="w-5 h-5 text-gray-300" />
                                    </button>
                                ) : (
                                    <span className="w-9" />
                                )}
                                <h3 className="text-base font-semibold">{storyDmOpen ? 'Send in a message' : 'Share story'}</h3>
                                <button
                                    onClick={() => setShowStoryShareModal(false)}
                                    className="p-2 rounded-full hover:bg-gray-800 transition-colors"
                                >
                                    <FiX className="w-5 h-5 text-gray-300" />
                                </button>
                            </div>

                            {storyDmOpen ? (
                                <div className="space-y-2">
                                    <input
                                        type="text"
                                        value={storyDmQuery}
                                        onChange={(e) => setStoryDmQuery(e.target.value)}
                                        placeholder="Search people you follow"
                                        className="search-field w-full rounded-xl border-0 bg-gray-800 px-3 py-2.5 text-sm text-white placeholder:text-gray-400 outline-none"
                                    />
                                    <div className="max-h-64 overflow-y-auto">
                                        {storyDmLoading ? (
                                            <p className="px-1 py-4 text-sm text-gray-400">Loading people…</p>
                                        ) : storyDmContacts.filter((contact) => contact.handle.toLowerCase().includes(storyDmQuery.trim().toLowerCase())).length === 0 ? (
                                            <p className="px-1 py-4 text-sm text-gray-400">Follow someone to send this story in a message.</p>
                                        ) : (
                                            storyDmContacts
                                                .filter((contact) => contact.handle.toLowerCase().includes(storyDmQuery.trim().toLowerCase()))
                                                .map((contact) => {
                                                    const selected = storyDmSelected.includes(contact.handle);
                                                    return (
                                                    <button
                                                        key={contact.handle}
                                                        type="button"
                                                        disabled={storyDmSending}
                                                        onClick={() => {
                                                            setStoryDmSelected((prev) => (
                                                                prev.includes(contact.handle)
                                                                    ? prev.filter((item) => item !== contact.handle)
                                                                    : [...prev, contact.handle]
                                                            ));
                                                        }}
                                                        className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-gray-800 disabled:opacity-60"
                                                    >
                                                        <Avatar src={contact.avatarUrl} name={contact.handle.split('@')[0]} size="sm" />
                                                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                                                            {contact.handle.split('@')[0] || contact.handle}
                                                        </span>
                                                        {selected ? (
                                                            <FiCheck className="h-4 w-4 shrink-0 text-white" />
                                                        ) : (
                                                            <span className="h-4 w-4 shrink-0 rounded-full border border-white/40" />
                                                        )}
                                                    </button>
                                                    );
                                                })
                                        )}
                                    </div>
                                    {storyDmSelected.length > 0 ? (
                                        <div className="border-t border-white/10 pt-3">
                                            <p className="mb-2 truncate text-xs text-gray-300">
                                                To: {storyDmSelected.map((item) => item.split('@')[0]).join(', ')}
                                            </p>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={storyDmNote}
                                                    onChange={(e) => setStoryDmNote(e.target.value)}
                                                    placeholder="Include message..."
                                                    className="search-field min-w-0 flex-1 rounded-full border-0 bg-gray-800 px-3 py-2 text-sm text-white placeholder:text-gray-400 outline-none"
                                                />
                                                <button
                                                    type="button"
                                                    disabled={storyDmSending || !user?.handle}
                                                    onClick={() => {
                                                        if (!user?.handle) {
                                                            showToast?.('Sign in to send this story in a message.');
                                                            return;
                                                        }
                                                        const url = getCurrentStoryShareUrl();
                                                        const author = currentGroup?.userHandle || '';
                                                        const text = buildStoryDmText(storyDmNote, author, url);
                                                        const recipients = [...storyDmSelected];
                                                        setStoryDmSending(true);
                                                        void (async () => {
                                                            try {
                                                                for (const recipientHandle of recipients) {
                                                                    await appendMessage(user.handle, recipientHandle, { text });
                                                                }
                                                                showToast?.(
                                                                    recipients.length === 1
                                                                        ? `Story sent to ${recipients[0].split('@')[0] || recipients[0]}`
                                                                        : `Story sent to ${recipients.length} people`,
                                                                );
                                                                setShowStoryShareModal(false);
                                                            } catch (err) {
                                                                console.error('Send story to DM failed:', err);
                                                                showToast?.('Could not send. Please try again.');
                                                            } finally {
                                                                setStoryDmSending(false);
                                                            }
                                                        })();
                                                    }}
                                                    className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
                                                >
                                                    {storyDmSending ? 'Sending…' : 'Send'}
                                                </button>
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            ) : (
                            <div className="space-y-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!user?.handle) {
                                            showToast?.('Sign in to send this story in a message.');
                                            return;
                                        }
                                        setStoryDmOpen(true);
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl bg-gray-800 hover:bg-gray-700 transition-colors"
                                >
                                    <span className="w-8 h-8 rounded-full bg-green-500 flex items-center justify-center">
                                        <FiMessageCircle className="w-4 h-4" />
                                    </span>
                                    <div className="flex-1 text-left">
                                        <div className="text-sm font-semibold">Direct message</div>
                                        <div className="text-xs text-gray-400">Send this story in a chat</div>
                                    </div>
                                </button>
                                {/* Copy Link */}
                                <button
                                    onClick={async () => {
                                        try {
                                            const url = getCurrentStoryShareUrl();
                                            await navigator.clipboard.writeText(url);
                                            showToast?.('Story link copied');
                                            setShowStoryShareModal(false);
                                        } catch (err) {
                                            console.error('Failed to copy story link:', err);
                                        }
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl bg-gray-800 hover:bg-gray-700 transition-colors"
                                >
                                    <span className="w-8 h-8 rounded-full bg-gray-700 flex items-center justify-center text-sm font-semibold">
                                        <FiLink className="w-4 h-4" />
                                    </span>
                                    <div className="flex-1 text-left">
                                        <div className="text-sm font-semibold">Copy link</div>
                                        <div className="text-xs text-gray-400">Share story link</div>
                                    </div>
                                </button>

                                {/* WhatsApp */}
                                <button
                                    onClick={() => {
                                        try {
                                            const url = encodeURIComponent(getCurrentStoryShareUrl());
                                            const text = encodeURIComponent(`Check out this story by @${currentGroup?.userHandle || ''}`);
                                            const shareUrl = `https://wa.me/?text=${text}%20${url}`;
                                            window.open(shareUrl, '_blank', 'width=600,height=400');
                                            setShowStoryShareModal(false);
                                        } catch (err) {
                                            console.error('Failed to open WhatsApp share:', err);
                                        }
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl bg-gray-800 hover:bg-gray-700 transition-colors"
                                >
                                    <span className="w-8 h-8 rounded-full bg-green-500 flex items-center justify-center text-sm font-bold">
                                        W
                                    </span>
                                    <div className="flex-1 text-left">
                                        <div className="text-sm font-semibold">WhatsApp</div>
                                        <div className="text-xs text-gray-400">Share via WhatsApp</div>
                                    </div>
                                </button>

                                {/* Facebook */}
                                <button
                                    onClick={() => {
                                        try {
                                            const url = encodeURIComponent(getCurrentStoryShareUrl());
                                            const shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${url}`;
                                            window.open(shareUrl, '_blank', 'width=600,height=400');
                                            setShowStoryShareModal(false);
                                        } catch (err) {
                                            console.error('Failed to open Facebook share:', err);
                                        }
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl bg-gray-800 hover:bg-gray-700 transition-colors"
                                >
                                    <span className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-sm font-bold">
                                        f
                                    </span>
                                    <div className="flex-1 text-left">
                                        <div className="text-sm font-semibold">Facebook</div>
                                        <div className="text-xs text-gray-400">Share to Facebook</div>
                                    </div>
                                </button>

                                {/* X (Twitter) */}
                                <button
                                    onClick={() => {
                                        try {
                                            const url = encodeURIComponent(getCurrentStoryShareUrl());
                                            const text = encodeURIComponent(`Check out this story by @${currentGroup?.userHandle || ''}`);
                                            const shareUrl = `https://twitter.com/intent/tweet?text=${text}&url=${url}`;
                                            window.open(shareUrl, '_blank', 'width=600,height=400');
                                            setShowStoryShareModal(false);
                                        } catch (err) {
                                            console.error('Failed to open Twitter share:', err);
                                        }
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl bg-gray-800 hover:bg-gray-700 transition-colors"
                                >
                                    <span className="w-8 h-8 rounded-full bg-black flex items-center justify-center text-sm font-bold">
                                        X
                                    </span>
                                    <div className="flex-1 text-left">
                                        <div className="text-sm font-semibold">X (Twitter)</div>
                                        <div className="text-xs text-gray-400">Share to X</div>
                                    </div>
                                </button>

                                {/* Email */}
                                <button
                                    onClick={() => {
                                        try {
                                            const url = encodeURIComponent(getCurrentStoryShareUrl());
                                            const subject = encodeURIComponent('Check out this story');
                                            const body = encodeURIComponent(`Have a look at this story by @${currentGroup?.userHandle || ''}:\n\n${getCurrentStoryShareUrl()}`);
                                            const shareUrl = `mailto:?subject=${subject}&body=${body}`;
                                            window.location.href = shareUrl;
                                            setShowStoryShareModal(false);
                                        } catch (err) {
                                            console.error('Failed to open email share:', err);
                                        }
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl bg-gray-800 hover:bg-gray-700 transition-colors"
                                >
                                    <span className="w-8 h-8 rounded-full bg-red-500 flex items-center justify-center text-sm font-bold">
                                        @
                                    </span>
                                    <div className="flex-1 text-left">
                                        <div className="text-sm font-semibold">Email</div>
                                        <div className="text-xs text-gray-400">Share via email</div>
                                    </div>
                                </button>
                            </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Owner Insights Sheet */}
                {showInsightsSheet && isViewingOwnStory && currentStory && (insightsStoryId || currentStory.id) && (
                    <div
                        className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-end"
                        onClick={() => {
                            setShowInsightsSheet(false);
                            setInsightsStoryId(null);
                        }}
                    >
                        <div
                            className="relative w-full bg-gray-900 text-white rounded-t-3xl pt-5 pb-6 animate-in slide-in-from-bottom duration-300 max-h-[75vh] overflow-y-auto"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="w-12 h-1.5 bg-white/25 rounded-full mx-auto" />
                            <div className="flex flex-col gap-1 px-4 pr-12 mt-5">
                                <h3 className="text-base font-semibold">Story Insights</h3>
                                <p className="text-[13px] leading-[18px] text-white/80">
                                    {storyViewsCount} total views / Unique viewers: {storyUniqueViewers}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowInsightsSheet(false);
                                    setInsightsStoryId(null);
                                }}
                                className="absolute top-4 right-4 z-10 p-2 rounded-full hover:bg-gray-800 transition-colors"
                            >
                                <FiX className="w-5 h-5 text-gray-300" />
                            </button>

                            <div className="flex items-center gap-3 mb-4 mt-4 px-4">
                                {(currentStory.mediaUrl || '').trim() && currentStory.mediaType !== 'video' ? (
                                    <img
                                        src={storyPlaybackUrl(currentStory.mediaUrl)}
                                        alt=""
                                        className="w-14 h-14 rounded-lg object-cover bg-white/10 shrink-0"
                                    />
                                ) : (
                                    <div className="w-14 h-14 rounded-lg bg-white/10 shrink-0 flex items-center justify-center text-[10px] font-semibold text-white/80 px-1 text-center leading-tight">
                                        {storyInsightsKind}
                                    </div>
                                )}
                                <div className="flex flex-col min-w-0">
                                    <div className="text-sm font-semibold text-white">{storyInsightsKind}</div>
                                    <div className="text-xs text-white/75">
                                        {storyViewsCount} views • {storyReactionsCount} reactions • {storyRepliesCount} replies
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 mb-4 px-4">
                                <button
                                    onClick={() => setInsightsTab('viewers')}
                                    className={`px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                                        insightsTab === 'viewers'
                                            ? 'bg-white text-black'
                                            : 'bg-gray-800 text-white/90 hover:bg-gray-700'
                                    }`}
                                >
                                    Viewers ({storyViewsCount})
                                </button>
                                <button
                                    onClick={() => setInsightsTab('replies')}
                                    className={`px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                                        insightsTab === 'replies'
                                            ? 'bg-white text-black'
                                            : 'bg-gray-800 text-white/90 hover:bg-gray-700'
                                    }`}
                                >
                                    Replies ({storyRepliesCount})
                                </button>
                            </div>

                            {insightsTab === 'viewers' ? (
                                <div className="space-y-2 px-4">
                                    {storyViewers.length === 0 ? (
                                        <div className="rounded-2xl border border-white/10 bg-black/30 p-4 text-sm text-white/70">
                                            No viewer identities yet.
                                        </div>
                                    ) : (
                                        storyViewers.map((viewer) => {
                                            const handle = viewer.handle;
                                            const label = viewer.name || viewer.username || handle;
                                            return (
                                            <button
                                                key={`${handle}-${viewer.viewedAt || ''}`}
                                                type="button"
                                                onClick={() => {
                                                    setShowInsightsSheet(false);
                                                    setViewingStories(false);
                                                    setTimeout(() => {
                                                        navigate(`/user/${encodeURIComponent(handle)}`);
                                                    }, 100);
                                                }}
                                                className="w-full text-left rounded-2xl border border-white/10 bg-black/30 px-3 py-2.5 flex items-center gap-2.5 hover:bg-black/45 transition-colors"
                                            >
                                                <Avatar
                                                    name={label}
                                                    src={viewer.avatarUrl || getAvatarForHandle(handle)}
                                                    size="sm"
                                                />
                                                <span className="flex-1 min-w-0">
                                                    <span className="block text-sm font-semibold text-white truncate">{label}</span>
                                                    <span className="block text-[11px] text-white/60 truncate">
                                                        {handle !== label ? `${handle} · ` : ''}
                                                        {viewer.viewedAt ? timeAgo(viewer.viewedAt) : 'Viewed'}
                                                    </span>
                                                </span>
                                                {user?.handle && handle.toLowerCase() !== user.handle.toLowerCase() && (
                                                    <button
                                                        onClick={async (e) => {
                                                            e.stopPropagation();
                                                            if (!user?.id || viewerFollowLoadingHandle) return;
                                                            const prev = !!viewerFollowMap[handle];
                                                            setViewerFollowLoadingHandle(handle);
                                                            setViewerFollowMap((m) => ({ ...m, [handle]: !prev }));
                                                            try {
                                                                const result = await toggleFollow(handle);
                                                                const next =
                                                                    result?.status === 'unfollowed'
                                                                        ? false
                                                                        : result?.status === 'accepted' || result?.following === true
                                                                            ? true
                                                                            : !prev;
                                                                setViewerFollowMap((m) => ({ ...m, [handle]: next }));
                                                                showToast?.(next ? 'Following' : 'Unfollowed');
                                                            } catch (error) {
                                                                setViewerFollowMap((m) => ({ ...m, [handle]: prev }));
                                                                console.error('Failed to toggle viewer follow:', error);
                                                                showToast?.('Could not update follow status');
                                                            } finally {
                                                                setViewerFollowLoadingHandle(null);
                                                            }
                                                        }}
                                                        disabled={viewerFollowLoadingHandle === handle}
                                                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                                                            viewerFollowMap[handle]
                                                                ? 'bg-white/20 text-white border border-white/30'
                                                                : 'bg-blue-500 text-white hover:bg-blue-600'
                                                        }`}
                                                    >
                                                        {viewerFollowLoadingHandle === handle
                                                            ? '...'
                                                            : viewerFollowMap[handle]
                                                                ? 'Following'
                                                                : 'Follow'}
                                                    </button>
                                                )}
                                            </button>
                                            );
                                        })
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-2 px-4">
                                    {(currentStory.replies || []).length === 0 ? (
                                        <div className="rounded-2xl border border-white/10 bg-black/30 p-4 text-sm text-white/70">
                                            No replies yet.
                                        </div>
                                    ) : (
                                        (currentStory.replies || []).map((reply) => (
                                            <div key={reply.id} className="rounded-2xl border border-white/10 bg-black/30 px-3 py-2.5">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-sm font-semibold text-white">{reply.userHandle}</span>
                                                    <span className="text-[11px] text-white/60">{timeAgo(reply.createdAt)}</span>
                                                </div>
                                                <p className="mt-1 text-sm text-white/85">{reply.text}</p>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Scenes Modal for Shared Posts */}
                {showScenesModal && fullPost && (
                    <ScenesModal
                        post={fullPost}
                        isOpen={showScenesModal}
                        onClose={() => {
                            setShowScenesModal(false);
                            setFullPost(null);
                            // Resume story progress when closing ScenesModal
                            // The progress timer will automatically resume since showScenesModal is now false
                        }}
                        onLike={async () => {
                            // Mock like handler for scenes
                        }}
                        onFollow={async () => {
                            if (!fullPost || !user?.id || !user?.handle) return;
                            const handle = fullPost.userHandle;
                            const profilePrivate = isProfilePrivate(handle);
                            if (profilePrivate) {
                                createFollowRequest(user.handle, handle);
                                setFollowState(user.id, handle, false);
                                await Swal.fire(bottomSheet({
                                    title: 'Follow Request Sent',
                                    message: 'Your follow request has been sent. You will be notified when they accept.',
                                    icon: 'alert',
                                }));
                                return false;
                            }
                            const userPost = fullPost.id ? await getPostById(fullPost.id) : null;
                            if (userPost) await toggleFollowForPost(user.id, fullPost.id);
                            return;
                        }}
                        onShare={async () => {
                            // Mock share handler for scenes
                        }}
                        onOpenComments={() => {
                            // Mock comments handler for scenes
                        }}
                        onReclip={async () => {
                            if (!fullPost || !user?.id || !user?.handle) return;
                            // Use the same backend reclip logic as the main feed
                            await reclipPost(user.id, fullPost.id, user.handle);
                        }}
                    />
                )}

                <GazetteerMenuSheet
                    visible={Boolean(showSharedPostModal && originalPost && currentStory?.sharedFromPost)}
                    title="View original post"
                    subtitle={originalPost ? `This story was shared from a post by ${originalPost.userHandle}` : undefined}
                    cancelLabel="Cancel"
                    onDismiss={() => setShowSharedPostModal(false)}
                    options={originalPost ? [
                        {
                            label: 'View full post',
                            onPress: () => {
                                setFullPost(originalPost);
                                setShowScenesModal(true);
                            },
                        },
                        {
                            label: 'View profile',
                            onPress: () => {
                                const handle = originalPost.userHandle;
                                setViewingStories(false);
                                setTimeout(() => {
                                    navigate(`/user/${encodeURIComponent(handle)}`);
                                }, 100);
                            },
                        },
                    ] : []}
                />
            </>
        );
    }

    {/* Non–feed-rail opens: show spinner while auto-open / closing. Feed rail uses plain black above (no second loader). */}
    if (openUserHandle && (autoOpeningStory || !viewingStories) && !stories24OpenFromFeedRail) {
        return (
            <div className="fixed inset-0 z-50 bg-black flex items-center justify-center">
                <div className="text-center">
                    <div className="w-10 h-10 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
                    <p className="text-sm text-gray-300">{autoOpeningStory ? 'Opening Short…' : 'Closing Short…'}</p>
                </div>
            </div>
        );
    }

    const viewerKey = normalizeStories24Handle(user?.handle || '');
    const followedActiveGroups = storyGroups.filter((group) => {
        if (isGazetteerWorldStoryGroup(group)) return false;
        if (!(group.stories || []).some(storyHasRenderableMedia)) return false;
        const handleKey = normalizeStories24Handle(group.userHandle);
        if (viewerKey && handleKey === viewerKey) return false;
        return true;
    });
    const showFollowedShortsEmpty =
        stories24OpenFromFeedRail &&
        !loading &&
        !viewingStories &&
        !openUserHandle &&
        followedActiveGroups.length === 0;

    if (showFollowedShortsEmpty) {
        const returnToNewsfeed = () => {
            clearStories24RailSessionHandle();
            if (skipStories24RailReturn) {
                navigate(-1);
            } else {
                navigate('/feed', { replace: true });
            }
        };
        return (
            <div
                className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-black"
                role="status"
                aria-live="polite"
                aria-label={FOLLOWED_SHORTS_EMPTY_TITLE}
            >
                <div className="absolute inset-0 bg-gradient-to-b from-black to-[#23104F]" />
                <button
                    type="button"
                    onClick={returnToNewsfeed}
                    className="relative z-[2] ml-auto mr-4 mt-4 rounded-full p-2 text-white/70 hover:bg-white/10"
                    aria-label="Close"
                >
                    <FiX className="h-5 w-5" />
                </button>
                <div className="relative z-[2] flex flex-1 flex-col items-center justify-center px-7 text-center">
                    <h1 className="mb-2.5 text-[22px] font-bold text-white">
                        {FOLLOWED_SHORTS_EMPTY_TITLE}
                    </h1>
                    <p className="mb-7 max-w-[320px] text-[15px] leading-[22px] text-white/60">
                        {FOLLOWED_SHORTS_EMPTY_BODY}
                    </p>
                    <button
                        type="button"
                        onClick={returnToNewsfeed}
                        className="inline-flex h-[46px] items-center justify-center rounded-full bg-white px-7 text-[15px] font-bold text-[#111]"
                    >
                        {FOLLOWED_SHORTS_EMPTY_CTA}
                    </button>
                </div>
            </div>
        );
    }

    // Story list UI
    return (
        <div className="min-h-screen bg-black text-white">
            {/* Sticky Header - pinned to top */}
            <div className="sticky top-0 z-40 bg-black pt-3 px-4 pb-3 border-b border-gray-800/50">
                <div className="flex items-center justify-between">
                    <h1 className="text-lg font-semibold text-white">Clips 24</h1>
                    <button
                        onClick={() => {
                            void (async () => {
                                const navState = location.state as Stories24NavState;
                                await persistStories24RailReturnAnimation(
                                    storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex],
                                    navState
                                );
                                clearStories24RailSessionHandle();
                                if (skipStories24RailReturn) {
                                    navigate(-1);
                                } else {
                                    navigate('/feed', { replace: true });
                                }
                            })();
                        }}
                        className="p-1.5 rounded-full hover:bg-gray-800 transition-colors"
                    >
                        <FiX className="w-5 h-5 text-gray-400" />
                    </button>
                </div>
            </div>

            {/* Scrollable content area */}
            <div className="px-4 pt-8 pb-4">
            {loading ? (
                <div className="text-center py-12">
                    <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-green-500 via-blue-500 to-blue-600 flex items-center justify-center mx-auto mb-4">
                        <div className="w-12 h-12 rounded-full bg-gray-950 flex items-center justify-center">
                            <div className="w-8 h-8 border-2 border-white/30 rounded-full flex items-center justify-center">
                                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                            </div>
                        </div>
                    </div>
                    <h3 className="text-lg font-semibold text-white mb-2">
                        Loading clips...
                    </h3>
                </div>
            ) : (
                <div className="grid grid-cols-4 gap-2">
                    {/* Gazetteer world highlights - always first for everyone */}
                    {(() => {
                        const gazetteerGroup = storyGroups.find(
                            g => g.userId === GAZETTEER_WORLD_USER_ID || g.userHandle === GAZETTEER_WORLD_HANDLE
                        );
                        if (!gazetteerGroup || !gazetteerGroup.stories || gazetteerGroup.stories.length === 0) return null;

                        const hasUnviewed = gazetteerGroup.stories.some(s => !s.hasViewed);

                        return (
                            <button
                                key="gazetteer-world-highlights"
                                onClick={() => startViewingStories(gazetteerGroup)}
                                className={`relative aspect-[9/16] rounded-lg overflow-hidden bg-gray-900 group cursor-pointer border focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-black ${
                                    hasUnviewed ? 'border-transparent' : 'border-gray-700'
                                }`}
                                style={
                                    hasUnviewed
                                        ? {
                                              background: '#FFFFFF',
                                              padding: '1px',
                                          }
                                        : {}
                                }
                            >
                                <div
                                    className={`relative w-full h-full rounded-lg overflow-hidden ${
                                        hasUnviewed ? 'bg-gray-900' : ''
                                    }`}
                                >
                                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
                                        <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-white/40 shadow-lg mb-3">
                                            <img
                                                src="/gazetteer logo 1/gazetteer logo 1.jpg"
                                                alt="Gazetteer World Highlights"
                                                className="w-full h-full object-cover"
                                            />
                                        </div>
                                        <p className="text-[11px] font-semibold text-white text-center px-2 leading-tight">
                                            Gazetteer@world highlights
                                        </p>
                                        <p className="mt-1 text-[9px] text-emerald-300 text-center px-3 leading-tight">
                                            World stories curated for everyone
                                        </p>
                                    </div>
                                </div>
                            </button>
                        );
                    })()}

                    {/* Current user's card - always first after Gazetteer */}
                    {(() => {
                        // Always show user's card, even if not in sortedGroups
                        const currentUserGroup = sortedGroups.find(g => g.userId === user?.id || g.userHandle === user?.handle) 
                            || (user ? {
                                userId: user.id,
                                userHandle: user.handle || '',
                                name: user.name || user.handle || 'You',
                                avatarUrl: user.avatarUrl || null,
                                stories: []
                            } as StoryGroup : null);
                        const hasStories = currentUserGroup && currentUserGroup.stories && currentUserGroup.stories.length > 0;
                        
                        if (!user || !currentUserGroup) return null;
                        
                        // Extract location for current user
                        const userLocationMatch = user?.handle?.match(/@(.+)/);
                        const userLocation = userLocationMatch ? userLocationMatch[1] : '';
                        const userDisplayName = user?.handle?.split('@')[0] || '';
                        const getUserLocationColor = (loc: string): string => {
                            if (!loc) return 'rgb(140, 40, 255)';
                            let hash = 0;
                            for (let i = 0; i < loc.length; i++) {
                                hash = loc.charCodeAt(i) + ((hash << 5) - hash);
                            }
                            const hue = Math.abs(hash % 360);
                            const saturation = 65 + (Math.abs(hash) % 20);
                            const lightness = 50 + (Math.abs(hash) % 15);
                            return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
                        };
                        const userLocationColor = getUserLocationColor(userLocation || user?.handle || '');
                        
                        return (
                            <button
                                key="current-user-card"
                                onClick={() => {
                                    if (hasStories && currentUserGroup) {
                                        startViewingStories(currentUserGroup);
                                    } else {
                                        navigate('/clip');
                                    }
                                }}
                                className="relative aspect-[9/16] rounded-lg overflow-hidden bg-gray-800 group cursor-pointer border border-gray-700 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-black"
                            >
                                <div className="relative w-full h-full rounded-lg overflow-hidden bg-gray-800">
                                    {hasStories && currentUserGroup ? (
                                        <>
                                            {/* Show latest story thumbnail if user has stories */}
                                            <div className="absolute inset-0">
                                                {(() => {
                                                    const latestStory = currentUserGroup.stories.reduce((latest, current) =>
                                                        current.createdAt > latest.createdAt ? current : latest
                                                    );
                                                    // Use the same StoryThumbnail component logic
                                                    const thumbnailUrl = storyPlaybackUrl(latestStory.mediaUrl);
                                                    if (thumbnailUrl) {
                                                        return latestStory.mediaType === 'video' ? (
                                                            <video
                                                                src={thumbnailUrl}
                                                                className="w-full h-full object-cover"
                                                                muted
                                                                playsInline
                                                                preload="metadata"
                                                            />
                                                        ) : (
                                                            <img
                                                                src={thumbnailUrl}
                                                                alt="Your clip"
                                                                className="w-full h-full object-cover"
                                                                loading="lazy"
                                                            />
                                                        );
                                                    } else if (latestStory.text) {
                                                        return (
                                                            <div
                                                                className="w-full h-full flex items-center justify-center p-4"
                                                                style={{
                                                                    background: latestStory.textStyle?.background || '#1a1a1a'
                                                                }}
                                                            >
                                                                <div
                                                                    className="text-xs leading-relaxed whitespace-pre-wrap font-normal text-center line-clamp-4"
                                                                    style={{
                                                                        color: latestStory.textStyle?.color || '#ffffff'
                                                                    }}
                                                                >
                                                                    {latestStory.text}
                                                                </div>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                })()}
                                            </div>
                                            {/* Profile picture overlay */}
                                            <div className="absolute inset-0 flex items-center justify-center z-20">
                                                <div 
                                                    className="relative w-16 h-16 rounded-full overflow-hidden border-4 shadow-lg"
                                                    style={{
                                                        borderColor: userLocationColor,
                                                        boxShadow: `0 0 0 2px rgba(0, 0, 0, 0.3), 0 4px 12px rgba(0, 0, 0, 0.4)`
                                                    }}
                                                >
                                                    {user?.avatarUrl ? (
                                                        <img
                                                            src={user.avatarUrl}
                                                            alt={user.handle || 'You'}
                                                            className="w-full h-full object-cover"
                                                        />
                                                    ) : (
                                                        <div 
                                                            className="w-full h-full flex items-center justify-center"
                                                            style={{ backgroundColor: userLocationColor + '40' }}
                                                        >
                                                            <span className="text-xl text-white font-bold">
                                                                {userDisplayName.charAt(0).toUpperCase()}
                                                            </span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            {/* Add card - no stories */}
                                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-800">
                                                {/* Profile picture */}
                                                <div className="relative mb-3">
                                                    <div 
                                                        className="relative w-10 h-10 rounded-full overflow-hidden border-2 shadow-lg"
                                                        style={{
                                                            borderColor: userLocationColor,
                                                            boxShadow: `0 0 0 2px rgba(0, 0, 0, 0.3), 0 4px 12px rgba(0, 0, 0, 0.4)`
                                                        }}
                                                    >
                                                        {user?.avatarUrl ? (
                                                            <img
                                                                src={user.avatarUrl}
                                                                alt={user.handle || 'You'}
                                                                className="w-full h-full object-cover"
                                                            />
                                                        ) : (
                                                            <div 
                                                                className="w-full h-full flex items-center justify-center"
                                                                style={{ backgroundColor: userLocationColor + '40' }}
                                                            >
                                                                <span className="text-sm text-white font-bold">
                                                                    {userDisplayName.charAt(0).toUpperCase()}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                {/* Plus icon in center */}
                                                <div className="relative w-10 h-10 rounded-full bg-green-500 border-2 border-gray-800 flex items-center justify-center shadow-lg">
                                                    <FiPlus className="w-5 h-5 text-white font-bold" />
                                                </div>
                                            </div>
                                        </>
                                    )}
                                    
                                    {/* Username at bottom */}
                                    <div className={`absolute bottom-0 left-0 right-0 rounded-b-lg z-20 ${
                                        hasStories 
                                            ? 'p-2 bg-gradient-to-t from-black/90 via-black/70 to-transparent' 
                                            : 'p-1.5 bg-gradient-to-t from-black/60 via-black/40 to-transparent'
                                    }`}>
                                        <p className="text-white text-[10px] font-medium text-center truncate leading-tight">
                                            {user?.handle || 'You'}
                                        </p>
                                    </div>
                                </div>
                            </button>
                        );
                    })()}
                    
                    {/* Other users' story cards */}
                    {sortedGroups
                        .filter(
                            group =>
                                group.userId !== user?.id &&
                                group.userHandle !== user?.handle &&
                                group.userId !== GAZETTEER_WORLD_USER_ID &&
                                group.userHandle !== GAZETTEER_WORLD_HANDLE
                        )
                        .map((group) => {
                        if (!group.stories || group.stories.length === 0) return null;

                        const isUnviewed = group.stories.some(s => !s.hasViewed);
                        const latestStory = group.stories.reduce((latest, current) =>
                            current.createdAt > latest.createdAt ? current : latest
                        );
                        
                        // Extract location from userHandle (e.g., "Sarah@Artane" -> "Artane")
                        const locationMatch = group.userHandle.match(/@(.+)/);
                        const location = locationMatch ? locationMatch[1] : '';
                        const displayName = group.userHandle.split('@')[0];
                        const usernameLocation = location ? `${displayName}@${location}` : group.userHandle;
                        
                        // Generate gazetteer-style color based on location
                        const getLocationColor = (loc: string): string => {
                            if (!loc) return 'rgb(140, 40, 255)'; // Default purple
                            
                            // Create a consistent color based on location string
                            let hash = 0;
                            for (let i = 0; i < loc.length; i++) {
                                hash = loc.charCodeAt(i) + ((hash << 5) - hash);
                            }
                            
                            // Generate a vibrant color palette
                            const hue = Math.abs(hash % 360);
                            const saturation = 65 + (Math.abs(hash) % 20); // 65-85%
                            const lightness = 50 + (Math.abs(hash) % 15); // 50-65%
                            
                            return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
                        };
                        
                        const locationColor = getLocationColor(location || group.userHandle);
                        
                        // Profile Picture Component with error handling
                        const ProfilePicture = React.memo(({ group, locationColor }: { group: StoryGroup; locationColor: string }) => {
                            const [imageError, setImageError] = React.useState(false);
                            
                            return (
                                <div 
                                    className="relative w-16 h-16 rounded-full overflow-hidden border-4 shadow-lg"
                                    style={{
                                        borderColor: locationColor,
                                        boxShadow: `0 0 0 2px rgba(0, 0, 0, 0.3), 0 4px 12px rgba(0, 0, 0, 0.4)`
                                    }}
                                >
                                    {group.avatarUrl && !imageError ? (
                                        <img
                                            src={group.avatarUrl}
                                            alt={group.name}
                                            className="w-full h-full object-cover"
                                            onError={() => setImageError(true)}
                                        />
                                    ) : (
                                        <div 
                                            className="w-full h-full flex items-center justify-center"
                                            style={{ backgroundColor: locationColor + '40' }}
                                        >
                                            <span className="text-xl text-white font-bold">
                                                {group.name.charAt(0).toUpperCase()}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            );
                        });
                        ProfilePicture.displayName = 'ProfilePicture';
                        
                        // Check if this is a shared post - if so, we need to fetch and show the original post format
                        const StoryThumbnail = React.memo(({ story }: { story: Story }) => {
                            const [originalPost, setOriginalPost] = React.useState<Post | null>(null);
                            const [loading, setLoading] = React.useState(false);
                            
                            React.useEffect(() => {
                                if (story.sharedFromPost) {
                                    setLoading(true);
                                    getPostById(story.sharedFromPost)
                                        .then((post) => {
                                            if (post) {
                                                setOriginalPost(post);
                                            }
                                            setLoading(false);
                                        })
                                        .catch(() => {
                                            setLoading(false);
                                        });
                                }
                            }, [story.sharedFromPost]);
                            
                            // If it's a shared post, show the original post format
                            if (story.sharedFromPost && originalPost) {
                                const hasRealMedia = Boolean((originalPost.mediaUrl && originalPost.mediaUrl.trim() !== '') || (originalPost.mediaItems && originalPost.mediaItems.length > 0));
                                
                                if (hasRealMedia) {
                                    // Shared post with media
                                    return originalPost.mediaType === 'video' || originalPost.mediaItems?.[0]?.type === 'video' ? (
                                        <video
                                            src={storyPlaybackUrl(originalPost.mediaUrl || originalPost.mediaItems?.[0]?.url)}
                                            className="w-full h-full object-cover"
                                            muted
                                            playsInline
                                            preload="metadata"
                                        />
                                    ) : (
                                        <img
                                            src={storyPlaybackUrl(originalPost.mediaUrl || originalPost.mediaItems?.[0]?.url)}
                                            alt="Shared post"
                                            className="w-full h-full object-cover"
                                            loading="lazy"
                                        />
                                    );
                                } else if (originalPost.text) {
                                    // Shared text-only post - show compact preview without header
                                    return (
                                        <div className="w-full h-full flex items-center justify-center p-2 bg-black">
                                            <div className="w-full max-w-full rounded-lg overflow-hidden bg-white border border-gray-200 shadow-lg">
                                                {/* Text Content - compact style without header */}
                                                <div className="p-2 bg-white">
                                                    <div className="p-2 rounded bg-black">
                                                        <div className="text-[9px] leading-tight text-white line-clamp-5 whitespace-pre-wrap break-words">
                                                            {originalPost.text}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }
                            }
                            
                            if (story.sharedFromPost && loading) {
                                return (
                                    <div className="w-full h-full flex items-center justify-center bg-gray-900">
                                        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-white"></div>
                                    </div>
                                );
                            }
                            
                            // Not a shared post - show regular story thumbnail
                            const thumbnailUrl = storyPlaybackUrl(story.mediaUrl);
                            
                            if (thumbnailUrl) {
                                return story.mediaType === 'video' ? (
                                    <video
                                        src={thumbnailUrl}
                                        className="w-full h-full object-cover"
                                        muted
                                        playsInline
                                        preload="metadata"
                                    />
                                ) : (
                                    <img
                                        src={thumbnailUrl}
                                        alt={`${group.userHandle} clip`}
                                        className="w-full h-full object-cover"
                                        loading="lazy"
                                        onError={(e) => {
                                            const target = e.target as HTMLImageElement;
                                            // Use a simple data URI as fallback instead of external service
                                            if (!target.src.startsWith('data:')) {
                                                // Create a simple gray placeholder using data URI
                                                const canvas = document.createElement('canvas');
                                                canvas.width = 400;
                                                canvas.height = 600;
                                                const ctx = canvas.getContext('2d');
                                                if (ctx) {
                                                    ctx.fillStyle = '#1a1a1a';
                                                    ctx.fillRect(0, 0, 400, 600);
                                                    ctx.fillStyle = '#ffffff';
                                                    ctx.font = '24px Arial';
                                                    ctx.textAlign = 'center';
                                                    ctx.textBaseline = 'middle';
                                                    ctx.fillText(displayName || 'Story', 200, 300);
                                                    target.src = canvas.toDataURL();
                                                } else {
                                                    // If canvas not available, just hide the image
                                                    target.style.display = 'none';
                                                }
                                            }
                                        }}
                                    />
                                );
                            } else if (story.text) {
                                // Text-only story (directly created, not shared) - show with gradient background
                                return (
                                    <div
                                        className="w-full h-full flex items-center justify-center p-4 rounded-lg"
                                        style={{
                                            background: story.textStyle?.background || '#1a1a1a'
                                        }}
                                    >
                                        <div
                                            className="text-xs leading-relaxed whitespace-pre-wrap font-normal text-center line-clamp-4"
                                            style={{
                                                color: story.textStyle?.color || '#ffffff'
                                            }}
                                        >
                                            {story.text}
                                        </div>
                                    </div>
                                );
                            } else {
                                // Fallback placeholder
                                return (
                                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-800 to-gray-900">
                                        <Avatar
                                            src={group.avatarUrl}
                                            name={group.name}
                                            size="lg"
                                        />
                                    </div>
                                );
                            }
                        });
                        
                        StoryThumbnail.displayName = 'StoryThumbnail';
                        
                        return (
                            <button
                                key={group.userId}
                                onClick={() => startViewingStories(group)}
                                className={`relative aspect-[9/16] rounded-lg overflow-hidden bg-gray-900 group cursor-pointer border focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-black ${
                                    isUnviewed 
                                        ? 'border-transparent' 
                                        : 'border-white'
                                }`}
                                style={isUnviewed ? {
                                    background: 'linear-gradient(to right, rgb(255, 140, 0) 5%, rgb(248, 0, 50) 25%, rgb(255, 0, 160) 45%, rgb(140, 40, 255) 65%, rgb(0, 35, 255) 82%, rgb(25, 160, 255) 96%)',
                                    padding: '2px'
                                } : {}}
                            >
                                <div className={`relative w-full h-full rounded-lg overflow-hidden ${isUnviewed ? 'bg-gray-900' : ''}`}>
                                    {/* Improved Thumbnail */}
                                    <div className="absolute inset-0">
                                        <StoryThumbnail story={latestStory} />
                                    </div>
                                    
                                    {/* Overlay on hover */}
                                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors rounded-lg z-10" />

                                    {/* Centered Profile Picture with Gazetteer Border */}
                                    <div className="absolute inset-0 flex items-center justify-center z-20">
                                        <ProfilePicture group={group} locationColor={locationColor} />
                                    </div>

                                    {/* Username at bottom */}
                                    <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/90 via-black/70 to-transparent rounded-b-lg z-20">
                                        <p className="text-white text-[10px] font-medium text-center truncate leading-tight">
                                            {usernameLocation}
                                        </p>
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}
            </div>
        </div>
    );
}

