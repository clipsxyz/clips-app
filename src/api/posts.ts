import raw from '../data/posts.json';
import type { Post, Comment, StickerOverlay } from '../types';
import { evaluateCommentModeration } from '../utils/commentModeration';
import {
  getRuntimeEnv,
  isLaravelApiEnabled,
  isLaravelUnreachableThisSession,
  isViteDevMode,
  markLaravelUnreachable,
} from '../config/runtimeEnv';
import * as apiClient from './client';
import { isMockMode } from './apiMode';
import { getApiBaseUrl, resolvePublicMediaUrl } from './apiBaseUrl';
import { randomUUID } from '../utils/uuid';
import { wasEverAStory } from './stories';
import { getActiveBoostedPostIds, getAllActiveBoostLabels, activateBoost } from './boost';
import { withActiveBoost } from '../utils/boostFeedTracking';
import type { BoostFeedType } from '../components/BoostSelectionModal';
import { postHasVideoMedia } from '../utils/postMedia';
import { isTextOnlyPost } from '../utils/effectiveTextPostStyleNative';
import { normalizeStoredAccountType } from '../utils/verifiedBadge';
import { isTextCardStyleId, TEXT_CARD_STYLE_OPTIONS, type TextCardStyleId } from '../utils/textCardStyles';
import { mapApiLinkPreview } from '../utils/linkPreview';
import { MOCK_FEED_VIDEO_URLS } from '../constants/mockFeedVideos';
import {
  clearFollowRequestTo,
  createFollowRequest,
  hasPendingFollowRequest,
  isProfilePrivate,
  removeFollowRequest,
  setProfilePrivacy,
} from './privacy';
import { setAvatarForHandle } from './users';
import { emitFollowStatusChanged, getFollowStatusCache } from '../hooks/useFollowState';

/**
 * MOCK API - TO SWAP WITH REAL BACKEND
 * 
 * BACKEND ENDPOINTS (Laravel):
 * - GET /api/posts?filter={filter}&cursor={cursor} - Fetch posts (filter: finglas, dublin, ireland, discover)
 * - POST /api/posts - Create new post
 * - PUT /api/posts/{id}/like - Toggle like
 * - PUT /api/posts/{id}/follow - Toggle follow author
 * - POST /api/posts/{id}/comments - Add comment
 * - POST /api/posts/{id}/views - Increment views
 * - POST /api/posts/{id}/shares - Increment shares
 * - POST /api/posts/{id}/reclips - Add reclip
 * - GET /api/users/{handle} - Get user profile
 * 
 * FRONTEND -> BACKEND FIELD MAPPING:
 * - userHandle -> user_handle (in posts table)
 * - text -> text_content (in posts table)
 * - stats.likes -> likes_count
 * - stats.views -> views_count
 * - stats.comments -> comments_count
 * - stats.shares -> shares_count
 * - stats.reclips -> reclips_count
 * - mediaUrl -> media_url
 * - mediaType -> media_type
 * - locationLabel -> location_label
 * - venue -> venue
 * - userLocal/userRegional/userNational -> stored in User model, not in posts
 */

/** Tall portrait for Ava feed demo — exercises 4:5 clamp (must be above init block that maps posts). */
const AVA_DEMO_TALL_MEDIA_URL = 'https://images.unsplash.com/photo-1514996937319-344454492b37?w=1200';

// Helper function to get user location data from handle
function getUserLocationFromHandle(userHandle: string): { local: string; regional: string; national: string } {
  const handleLower = userHandle.toLowerCase();

  // Extract location from handle (check after @ symbol)
  const afterAt = handleLower.split('@')[1] || '';

  if (afterAt.includes('finglas')) {
    return { local: 'Finglas', regional: 'Dublin', national: 'Ireland' };
  } else if (afterAt.includes('artane')) {
    return { local: 'Artane', regional: 'Dublin', national: 'Ireland' };
  } else if (afterAt.includes('dublin')) {
    return { local: 'Dublin', regional: 'Dublin', national: 'Ireland' };
  } else if (afterAt.includes('ireland')) {
    return { local: 'Various', regional: 'Various', national: 'Ireland' };
  } else if (afterAt.includes('ballymun')) {
    return { local: 'Ballymun', regional: 'Dublin', national: 'Ireland' };
  } else if (afterAt.includes('newyork') || afterAt.includes('new york')) {
    return { local: 'New York', regional: 'New York', national: 'USA' };
  } else if (afterAt.includes('london')) {
    return { local: 'London', regional: 'London', national: 'UK' };
  } else if (afterAt.includes('paris')) {
    return { local: 'Paris', regional: 'Paris', national: 'France' };
  } else if (afterAt.includes('tokyo')) {
    return { local: 'Tokyo', regional: 'Tokyo', national: 'Japan' };
  } else if (afterAt.includes('sydney')) {
    return { local: 'Sydney', regional: 'NSW', national: 'Australia' };
  }

  // Fallback: check entire handle (for backward compatibility)
  if (handleLower.includes('finglas')) {
    return { local: 'Finglas', regional: 'Dublin', national: 'Ireland' };
  } else if (handleLower.includes('artane')) {
    return { local: 'Artane', regional: 'Dublin', national: 'Ireland' };
  } else if (handleLower.includes('dublin')) {
    return { local: 'Dublin', regional: 'Dublin', national: 'Ireland' };
  } else if (handleLower.includes('ireland')) {
    return { local: 'Various', regional: 'Various', national: 'Ireland' };
  } else if (handleLower.includes('ballymun')) {
    return { local: 'Ballymun', regional: 'Dublin', national: 'Ireland' };
  } else if (handleLower.includes('newyork') || handleLower.includes('new york')) {
    return { local: 'New York', regional: 'New York', national: 'USA' };
  } else if (handleLower.includes('london')) {
    return { local: 'London', regional: 'London', national: 'UK' };
  } else if (handleLower.includes('paris')) {
    return { local: 'Paris', regional: 'Paris', national: 'France' };
  } else if (handleLower.includes('tokyo')) {
    return { local: 'Tokyo', regional: 'Tokyo', national: 'Japan' };
  } else if (handleLower.includes('sydney')) {
    return { local: 'Sydney', regional: 'NSW', national: 'Australia' };
  }

  // Default - return empty locations
  return { local: '', regional: '', national: '' };
}

/**
 * Shared location lists for all feeds worldwide.
 * Rule: every location feed (city, region, country) shows only posts from authors whose
 * userLocal / userRegional / userNational matches that place. Same logic everywhere.
 */
const LOCATION_COUNTRIES = new Set([
  'ireland', 'uk', 'united kingdom', 'england', 'scotland', 'wales', 'france', 'spain', 'portugal', 'germany',
  'netherlands', 'belgium', 'italy', 'switzerland', 'austria', 'poland', 'czech republic', 'hungary', 'greece',
  'romania', 'sweden', 'norway', 'denmark', 'finland', 'russia', 'turkey', 'japan', 'china', 'south korea',
  'australia', 'new zealand', 'usa', 'united states', 'canada', 'mexico', 'brazil', 'argentina', 'chile',
  'colombia', 'india', 'indonesia', 'thailand', 'vietnam', 'malaysia', 'singapore', 'philippines', 'south africa',
  'egypt', 'nigeria', 'morocco', 'israel', 'uae', 'saudi arabia'
]);
const LOCATION_CITIES = new Set([
  // Ireland
  'dublin', 'cork', 'galway', 'limerick', 'waterford', 'kilkenny', 'belfast',
  // UK & Europe
  'london', 'manchester', 'birmingham', 'edinburgh', 'glasgow', 'liverpool', 'bristol', 'leeds',
  'paris', 'lyon', 'marseille', 'berlin', 'munich', 'hamburg', 'frankfurt', 'cologne',
  'madrid', 'barcelona', 'valencia', 'rome', 'milan', 'naples', 'florence', 'venice',
  'amsterdam', 'rotterdam', 'brussels', 'vienna', 'lisbon', 'porto', 'prague', 'budapest',
  'warsaw', 'krakow', 'bucharest', 'athens', 'dublin', 'zurich', 'geneva',
  'copenhagen', 'stockholm', 'oslo', 'helsinki', 'reykjavik', 'tallinn', 'riga', 'vilnius',
  'moscow', 'saint petersburg', 'istanbul', 'ankara',
  // Americas
  'new york', 'los angeles', 'chicago', 'houston', 'phoenix', 'philadelphia', 'san antonio', 'san diego',
  'san francisco', 'boston', 'seattle', 'miami', 'atlanta', 'denver', 'washington', 'toronto', 'vancouver',
  'montreal', 'calgary', 'mexico city', 'guadalajara', 'monterrey', 'são paulo', 'rio de janeiro',
  'buenos aires', 'lima', 'bogotá', 'bogota', 'santiago', 'caracas',
  // Asia Pacific
  'tokyo', 'osaka', 'kyoto', 'yokohama', 'nagoya', 'seoul', 'busan', 'beijing', 'shanghai', 'guangzhou',
  'shenzhen', 'hong kong', 'taipei', 'singapore', 'bangkok', 'kuala lumpur', 'jakarta', 'manila',
  'ho chi minh city', 'hanoi', 'mumbai', 'delhi', 'bangalore', 'chennai', 'kolkata',
  'sydney', 'melbourne', 'brisbane', 'perth', 'auckland', 'wellington', 'christchurch'
]);

const DUBLIN_LOCAL_AREAS = new Set(['finglas', 'artane', 'ballymun']);

function toLocationLabelCase(value?: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'uk' || lower === 'gb') return 'United Kingdom';
  if (lower === 'usa' || lower === 'us' || lower === 'united states') return 'United States';
  if (lower === 'ca' || lower === 'canada') return 'Canada';
  // Keep this self-contained: module init maps seed posts before REGION_CITIES exists,
  // so calling canonicalRegionKey() here throws a TDZ ReferenceError and blanks the web app.
  if (lower === 'new york' || lower === 'new york state') return 'New York';
  if (lower === 'county dublin' || lower === 'co dublin') return 'County Dublin';
  return trimmed
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function resolveAuthorLocations(input: {
  userHandle?: string;
  userLocal?: string;
  userRegional?: string;
  userNational?: string;
}): { userLocal: string; userRegional: string; userNational: string } {
  const fallback = getUserLocationFromHandle(input.userHandle || '');
  const pick = (...vals: Array<string | undefined>): string => {
    for (const v of vals) {
      const s = (v || '').trim();
      if (s) return s;
    }
    return '';
  };

  let local = pick(input.userLocal, fallback.local);
  let regional = pick(input.userRegional, fallback.regional);
  let national = pick(input.userNational, fallback.national);

  const localLower = local.toLowerCase();
  const regionalLower = regional.toLowerCase();

  if (!regional && local) {
    regional = DUBLIN_LOCAL_AREAS.has(localLower) ? 'Dublin' : local;
  }

  if (!national) {
    if (regionalLower === 'dublin' || DUBLIN_LOCAL_AREAS.has(localLower)) {
      national = 'Ireland';
    } else if (regionalLower === 'new york' || localLower === 'new york') {
      national = 'USA';
    } else if (regionalLower === 'london' || localLower === 'london') {
      national = 'UK';
    } else if (regionalLower === 'paris' || localLower === 'paris') {
      national = 'France';
    } else if (regionalLower === 'tokyo' || localLower === 'tokyo') {
      national = 'Japan';
    } else if (regionalLower === 'sydney' || localLower === 'sydney') {
      national = 'Australia';
    }
  }

  return {
    userLocal: toLocationLabelCase(local),
    userRegional: toLocationLabelCase(regional),
    userNational: toLocationLabelCase(national),
  };
}

// Storage key for posts
const POSTS_STORAGE_KEY = 'clips_app_posts';
const PENDING_CREATED_POST_KEY = 'clips_pending_created_post';

/**
 * Post ids deleted this session. Laravel has already dropped the row, but the local
 * mirrors (the in-memory `posts` array, the localStorage/AsyncStorage copy under
 * POSTS_STORAGE_KEY, and any in-flight optimistic create) still hold it. Without a
 * tombstone the next pull-to-refresh re-injects it and the post "comes back".
 */
const deletedPostIds = new Set<string>();

export function isDeletedPostId(id: string | number | null | undefined): boolean {
  return id != null && deletedPostIds.has(String(id));
}

/** True when this browser still has a user-created copy of the post. */
export function isLocallyCachedPost(id: string | number | null | undefined): boolean {
  if (id == null || isDeletedPostId(id)) return false;
  return getPostsFromStorage().some((p) => String(p.id) === String(id));
}

/** Drop a deleted post from every local mirror so a refresh cannot resurrect it. */
function purgeLocalPost(postId: string): void {
  const id = String(postId);
  deletedPostIds.add(id);

  posts = posts.filter((p) => String(p.id) !== id);

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PENDING_CREATED_POST_KEY);
      if (raw && String(JSON.parse(raw)?.id) === id) {
        localStorage.removeItem(PENDING_CREATED_POST_KEY);
      }
    }
  } catch {
    // Ignore storage failures — the tombstone already covers the session.
  }

  void import('./postsStorage.native')
    .then(async (m) => {
      const pending = await m.consumePendingCreatedPostNative();
      // Only the matching pending create is dropped; put any other one back.
      if (pending && String(pending.id) !== id) await m.markPendingCreatedPostNative(pending);
    })
    .catch(() => {});

  // Rewrite storage from the surviving mirror (not from `posts`) so unrelated
  // persisted posts are not clobbered by a delete that happens before hydration.
  savePostsToStorage(getPostsFromStorage().filter((p) => String(p.id) !== id));
}

/** True when comments/likes should use in-memory mock APIs (not Laravel UUID routes). */
export function isFrontendOnlyPostId(id: string): boolean {
  return isMockPostId(id) || id.startsWith('mock-scenes-');
}

function shouldUseLivePostApi(id: string): boolean {
  // Match the feed: live mode is EXPO_PUBLIC_USE_MOCK=false. Do not use
  // isLaravelApiEnabled() here — a single timeout used to flip that off for
  // the whole session, so likes/comments/shares stayed in memory while Home
  // reloaded zeros from Laravel.
  return !isMockMode() && !isViteDevMode() && !isFrontendOnlyPostId(String(id));
}

/** One comment bucket per Ava demo post (feed may use ava-normal-* or ava-normal-ireland-demo). */
function resolveCommentsPostId(postId: string): string {
  const id = String(postId);
  if (id === 'ava-normal-ireland-demo' || id.startsWith('ava-normal-')) {
    return 'ava-normal-ireland-demo';
  }
  if (id === 'ava-boosted-discover-demo' || id.startsWith('ava-boosted-demo-')) {
    return 'ava-boosted-discover-demo';
  }
  return id;
}

/** Comments created this session, so a reopen still shows them if the refetch lags or misses. */
const postedCommentsByPost = new Map<string, Comment[]>();

function forgetPostedComment(commentId: string): void {
  const target = String(commentId || '').trim();
  if (!target) return;
  for (const [key, rows] of postedCommentsByPost.entries()) {
    const next = rows
      .filter((row) => String(row.id) !== target)
      .map((row) => {
        const replies = (row.replies || []).filter((reply) => String(reply.id) !== target);
        if (replies.length === (row.replies || []).length) return row;
        return {
          ...row,
          replies,
          replyCount: Math.max(0, replies.length),
        };
      });
    postedCommentsByPost.set(key, next);
  }
}

function setCachedCommentCount(postId: string, count: number): void {
  const id = String(postId);
  const next = Math.max(0, Number(count) || 0);
  for (const post of posts) {
    if (String(post.id) !== id || !post.stats) continue;
    post.stats.comments = next;
    post.comments_count = next;
  }
}

function rememberPostedComment(postId: string, comment: Comment): void {
  const key = resolveCommentsPostId(String(postId || comment.postId || ''));
  if (!key || !comment?.id) return;
  const prev = postedCommentsByPost.get(key) || [];
  postedCommentsByPost.set(
    key,
    [comment, ...prev.filter((row) => String(row.id) !== String(comment.id))].slice(0, 50),
  );
}

function rememberPostedReply(postId: string, parentId: string, reply: Comment): void {
  const key = resolveCommentsPostId(String(postId || reply.postId || ''));
  if (!key || !parentId || !reply?.id) return;
  const prev = postedCommentsByPost.get(key) || [];
  const parent = prev.find((row) => String(row.id) === String(parentId));
  if (!parent) return;
  const replies = [
    ...(parent.replies || []).filter((row) => String(row.id) !== String(reply.id)),
    reply,
  ];
  const nextParent: Comment = {
    ...parent,
    replies,
    replyCount: Math.max(parent.replyCount || 0, replies.length),
  };
  postedCommentsByPost.set(
    key,
    prev.map((row) => (String(row.id) === String(parentId) ? nextParent : row)),
  );
}

function mergePostedComments(postId: string, items: Comment[]): Comment[] {
  const key = resolveCommentsPostId(String(postId || ''));
  const extra = (postedCommentsByPost.get(key) || []).filter((row) => !row.parentId);
  if (!extra.length) return items;
  const seen = new Set(items.map((row) => String(row.id)));
  const rememberedById = new Map(extra.map((row) => [String(row.id), row]));
  const merged = items.map((row) => {
    const remembered = rememberedById.get(String(row.id));
    if (!remembered?.replies?.length) return row;
    const replySeen = new Set((row.replies || []).map((reply) => String(reply.id)));
    const missingReplies = remembered.replies.filter((reply) => !replySeen.has(String(reply.id)));
    if (!missingReplies.length) return row;
    const replies = [...(row.replies || []), ...missingReplies];
    return {
      ...row,
      replies,
      replyCount: Math.max(row.replyCount || 0, replies.length),
    };
  });
  const missing = extra.filter((row) => !seen.has(String(row.id)));
  return missing.length ? [...missing, ...merged] : merged;
}

function listTopLevelCommentsForPost(postId: string): Comment[] {
  const resolved = resolveCommentsPostId(postId);
  return comments.filter((c) => {
    if (c.parentId) return false;
    const pid = String(c.postId);
    if (pid === resolved) return true;
    if (resolved === 'ava-normal-ireland-demo' && pid.startsWith('ava-normal-')) return true;
    if (resolved === 'ava-boosted-discover-demo' && pid.startsWith('ava-boosted-demo-')) return true;
    return false;
  });
}

/** Returns true if this id is from mock/seed data (JSON, Artane, Bob, Ava). Only these should be excluded when saving to localStorage. */
function isMockPostId(id: string): boolean {
  if (!id || typeof id !== 'string') return true;
  const s = id as string;
  return (
    s.startsWith('post-') ||           // JSON seed posts (post-1-..., post-2-...)
    s.startsWith('artane-post-') ||
    s.startsWith('bob-post-') ||
    s.startsWith('ava-boosted-demo-') ||
    s.startsWith('ava-normal-') ||      // ava-normal-ireland-demo + ava-normal-*-galway
    s.startsWith('mock-scenes-')
  );
}

// Get posts from localStorage
function getPostsFromStorage(): Post[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const stored = localStorage.getItem(POSTS_STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch (error) {
    console.error('Error reading posts from localStorage:', error);
    return [];
  }
}

// Save posts to localStorage — only user-created posts (exclude all mock/seed posts to avoid unbounded growth and duplicates on reload)
function savePostsToStorage(postsToSave: Post[]): void {
  const userCreatedPosts = postsToSave.filter(p => !isMockPostId(p.id));
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(POSTS_STORAGE_KEY, JSON.stringify(userCreatedPosts));
      console.log('💾 Saved', userCreatedPosts.length, 'user-created posts to localStorage');
    }
  } catch (error) {
    console.error('Error saving posts to localStorage:', error);
  }
  void import('./postsStorage.native')
    .then((m) => m.savePostsToStorageNative(userCreatedPosts))
    .catch(() => {});
}

/** Wipe local feed cache (used when entering live Laravel mode so Sarah/Bob seeds can't linger). */
export async function clearLocalFeedPostsStorage(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(POSTS_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
  try {
    const { clearCorruptPostsStorageNative } = await import('./postsStorage.native');
    await clearCorruptPostsStorageNative();
  } catch {
    /* ignore */
  }
  if (!isMockMode()) {
    posts = posts.filter(
      (p) =>
        !isMockPostId(p.id) &&
        !['sarah@artane', 'bob@ireland', 'ava@galway', 'alice@cork'].includes(
          String(p.userHandle || '').toLowerCase(),
        ),
    );
  }
}

function remapFollowKeyMap(
  follows: Record<string, boolean>,
  oldNorm: string,
  newHandle: string,
): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(follows || {})) {
    const k = String(key || '').replace(/^@/, '').trim();
    if (k.toLowerCase() === oldNorm) {
      next[newHandle] = value;
    } else {
      next[key] = value;
    }
  }
  return next;
}

/**
 * After a passport name/handle change: rewrite denormalized handles in mock posts,
 * comments, and follow maps so the feed and profile stay in sync.
 */
export async function renameUserHandleEverywhere(
  oldHandle: string,
  newHandle: string,
): Promise<void> {
  const oldNorm = String(oldHandle || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase();
  const nextHandle = String(newHandle || '').replace(/^@/, '').trim();
  if (!oldNorm || !nextHandle || oldNorm === nextHandle.toLowerCase()) return;

  const rewrite = (h?: string | null) => {
    if (!h) return h;
    const n = String(h).replace(/^@/, '').trim().toLowerCase();
    return n === oldNorm ? nextHandle : h;
  };

  posts = posts.map((p) => ({
    ...p,
    userHandle: rewrite(p.userHandle) || p.userHandle,
    originalUserHandle: p.originalUserHandle
      ? rewrite(p.originalUserHandle) || p.originalUserHandle
      : p.originalUserHandle,
    taggedUsers: Array.isArray(p.taggedUsers)
      ? p.taggedUsers.map((t) => rewrite(t) || t)
      : p.taggedUsers,
  }));
  savePostsToStorage(posts);

  comments = comments.map((c) => ({
    ...c,
    userHandle: rewrite(c.userHandle) || c.userHandle,
    replies: Array.isArray(c.replies)
      ? c.replies.map((r) => ({
          ...r,
          userHandle: rewrite(r.userHandle) || r.userHandle,
        }))
      : c.replies,
  }));

  for (const [uid, state] of Object.entries(userState)) {
    if (!state?.follows) continue;
    state.follows = remapFollowKeyMap(state.follows, oldNorm, nextHandle);
    saveFollowsToStorage(uid, state.follows);
  }

  try {
    const { renameStoryHandlesEverywhere } = await import('./stories');
    renameStoryHandlesEverywhere(oldHandle, nextHandle);
  } catch {
    /* stories module optional in some environments */
  }

  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent('userHandleChanged', {
          detail: { oldHandle, newHandle: nextHandle },
        }),
      );
    }
  } catch {
    /* ignore */
  }
  try {
    const { DeviceEventEmitter } = await import('react-native');
    DeviceEventEmitter.emit('userHandleChanged', { oldHandle, newHandle: nextHandle });
  } catch {
    /* web */
  }
}

/** Persist Sponsored / boost tier on a post (legal disclosure). Used by mock + Stripe activate flows. */
export function markPostAsBoosted(
  postId: string,
  feedType: 'local' | 'regional' | 'national',
): void {
  const id = String(postId);
  const idx = posts.findIndex((p) => String(p.id) === id);
  if (idx < 0) return;
  posts[idx] = {
    ...posts[idx],
    isBoosted: true,
    boostFeedType: feedType,
  };
  savePostsToStorage(posts);
}


function markPendingCreatedPost(post: Post): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PENDING_CREATED_POST_KEY, JSON.stringify(post));
    }
  } catch {
    // Ignore storage failures; post creation should still succeed.
  }
  void import('./postsStorage.native')
    .then((m) => m.markPendingCreatedPostNative(post))
    .catch(() => {});
}

export function consumePendingCreatedPost(): Post | null {
  try {
    const raw = localStorage.getItem(PENDING_CREATED_POST_KEY);
    if (!raw) return null;
    localStorage.removeItem(PENDING_CREATED_POST_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Post;
  } catch {
    return null;
  }
}

/** Read without clearing — feed cache loads must not race-consume the pending create. */
export function peekPendingCreatedPost(): Post | null {
  try {
    const raw = localStorage.getItem(PENDING_CREATED_POST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Post;
  } catch {
    return null;
  }
}

/** Epoch ms for age gates — accepts number or ISO string (Number(iso) is NaN). */
export function postCreatedAtMs(post: { createdAt?: number | string } | null | undefined): number {
  const raw = post?.createdAt;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 1e11) return asNum;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

// Create a persistent posts array that won't be reset
export let posts: Post[] = [];
let postsInitialized = false;

// Initialize posts only once
if (!postsInitialized) {
  console.log('Initializing posts array...');
  const now = Date.now();
  // Generate timestamps spread over the last 7 days for variety
  const jsonPosts = (raw as any[]).map((p, index) => {
    const location = getUserLocationFromHandle(p.userHandle);
    // Extract timestamp from ID if it exists, otherwise generate one
    const timestampMatch = p.id?.match(/\d{13}/);
    const createdAt = timestampMatch
      ? parseInt(timestampMatch[0], 10)
      : now - (index * 3600000); // Spread posts over hours (1 hour apart)

    return {
      ...p,
      id: `post-${p.id}-${index}-${createdAt}-${Math.random().toString(36).substr(2, 9)}`,
      createdAt: createdAt,
      ...location
    } as Post;
  });

  // Load user-created posts from localStorage (only non-mock posts should be stored; old saves may have contained mock data)
  // and normalize any legacy location fields so feed matching is consistent.
  const storedUserCreatedPosts = getPostsFromStorage().filter(p => !isMockPostId(p.id));
  const userCreatedPosts = storedUserCreatedPosts.map((p) => ({
    ...p,
    ...resolveAuthorLocations({
      userHandle: p.userHandle,
      userLocal: p.userLocal,
      userRegional: p.userRegional,
      userNational: p.userNational,
    }),
  }));
  const hasLocationMigrationChanges = userCreatedPosts.some((p, index) => {
    const original = storedUserCreatedPosts[index];
    return (
      (p.userLocal || '') !== (original?.userLocal || '') ||
      (p.userRegional || '') !== (original?.userRegional || '') ||
      (p.userNational || '') !== (original?.userNational || '')
    );
  });
  if (hasLocationMigrationChanges) {
    // One-time migration pass for existing local posts.
    savePostsToStorage(userCreatedPosts);
  }
  console.log('📂 Loaded', userCreatedPosts.length, 'user-created posts from localStorage');

  // Merge: user-created posts first (newest), then JSON posts — mock posts are never loaded from storage
  // Live mode: never seed Sarah/Bob/Ava/json demos into memory (they leak into feeds).
  if (!isMockMode()) {
    posts = [...userCreatedPosts].filter(
      (p) =>
        !isMockPostId(p.id) &&
        !['sarah@artane', 'bob@ireland', 'ava@galway', 'alice@cork'].includes(
          String(p.userHandle || '').toLowerCase(),
        ),
    );
    postsInitialized = true;
    console.log('[posts] live mode — skipped mock seed posts, kept', posts.length, 'local posts');
  } else {
  posts = [...userCreatedPosts, ...jsonPosts];
  postsInitialized = true;

  // Add mock posts for test user from Artane
  const artaneNow = Date.now();

  // Add mock posts for another user (Bob@Ireland) so they appear in Ireland feed for testing
  const bobPosts: Post[] = [
    {
      id: `bob-post-1-${artaneNow - 5400000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Bob@Ireland',
      locationLabel: 'Cork, Ireland',
      tags: [],
      text: 'Exploring the beautiful streets of Cork today! The architecture here is incredible. Love discovering new places around Ireland. 🇮🇪',
      createdAt: artaneNow - 5400000, // 1.5 hours ago
      stats: { likes: 34, views: 198, comments: 7, shares: 3, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Cork',
      userRegional: 'Cork',
      userNational: 'Ireland',
      mediaUrl: undefined,
      mediaType: undefined
    } as Post,
    {
      id: `bob-post-2-${artaneNow - 9000000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Bob@Ireland',
      locationLabel: 'Galway, Ireland',
      tags: [],
      mediaUrl: 'https://images.unsplash.com/photo-1514996937319-344454492b37?w=800',
      mediaType: 'image',
      caption: 'Amazing sunset over Galway Bay! The west of Ireland never disappoints.',
      createdAt: artaneNow - 9000000, // 2.5 hours ago
      stats: { likes: 56, views: 289, comments: 11, shares: 2, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Galway',
      userRegional: 'Galway',
      userNational: 'Ireland'
    } as Post
  ];

  const artanePosts: Post[] = [
    {
      id: `artane-post-1-${artaneNow}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Sarah@Artane',
      locationLabel: 'Artane, Dublin',
      tags: [],
      text: 'Beautiful sunny day in Artane! The community here is amazing. Love living in this part of Dublin. The parks, the people, everything about this area makes it special. 📍',
      createdAt: artaneNow - 1800000, // 30 minutes ago
      stats: { likes: 23, views: 156, comments: 5, shares: 2, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    } as Post,
    {
      id: `artane-post-2-${artaneNow - 3600000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Sarah@Artane',
      locationLabel: 'Artane, Dublin',
      tags: [],
      text: 'Just had the most amazing brunch at the local cafe! The Irish breakfast is unbeatable. Highly recommend this spot if you ever find yourself in the area. Full of flavour and the service is top-notch! 🍳🥓',
      createdAt: artaneNow - 3600000, // 1 hour ago
      stats: { likes: 45, views: 312, comments: 12, shares: 8, reclips: 3 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    } as Post,
    {
      id: `artane-post-3-${artaneNow - 7200000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Sarah@Artane',
      locationLabel: 'Artane, Dublin',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.escapes,
      mediaType: 'video',
      caption: 'Stunning views from Howth Hill looking back towards Dublin',
      createdAt: artaneNow - 7200000, // 2 hours ago
      stats: { likes: 67, views: 445, comments: 8, shares: 4, reclips: 2 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    },
    {
      id: `artane-post-4-${artaneNow - 86400000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Sarah@Artane',
      locationLabel: 'Dublin City Centre',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.fun,
      mediaType: 'video',
      caption: 'Walking through the vibrant streets of Dublin',
      createdAt: artaneNow - 86400000, // 1 day ago
      stats: { likes: 89, views: 678, comments: 15, shares: 7, reclips: 5 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    },
    {
      id: `artane-post-5-${artaneNow - 172800000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Sarah@Artane',
      locationLabel: 'Artane, Dublin',
      tags: [],
      text: 'Life in Dublin is never boring. There\'s always something happening, someone to meet, a new place to discover. Grateful to call this city home. The energy here is infectious! 🌟',
      createdAt: artaneNow - 172800000, // 2 days ago
      stats: { likes: 34, views: 189, comments: 6, shares: 3, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    } as Post,
    {
      id: `artane-post-6-${artaneNow - 259200000}-${Math.random().toString(36).substr(2, 9)}`,
      userHandle: 'Sarah@Artane',
      locationLabel: 'Phoenix Park, Dublin',
      venue: 'Phoenix Park',
      landmark: 'Phoenix Park',
      tags: [],
      mediaUrl: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=800',
      mediaType: 'image',
      caption: 'Perfect morning walk in Phoenix Park! The deer are out and about 🦌',
      createdAt: artaneNow - 259200000, // 3 days ago
      stats: { likes: 42, views: 287, comments: 7, shares: 4, reclips: 2 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    }
  ];

  // Mock post from Ava@galway that is boosted (so you can see "Sponsored" in the feed)
  const avaBoostedPost: Post = {
    id: `ava-boosted-demo-${artaneNow - 7200000}-galway`,
    userHandle: 'Ava@galway',
    locationLabel: 'Galway, Ireland',
    tags: [],
    mediaUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=800',
    mediaType: 'image',
    caption: 'Sunset by the Corrib — boosted post so you can see how Sponsored looks in the feed! 🌅',
    createdAt: artaneNow - 7200000, // 2 hours ago
    stats: { likes: 128, views: 892, comments: 24, shares: 12, reclips: 8 },
    isBookmarked: false,
    isFollowing: false,
    userLiked: false,
    userLocal: 'Galway',
    userRegional: 'Galway',
    userNational: 'Ireland',
  } as Post;

  // Normal (non-sponsored) mock post from Ava@galway – use a tall portrait image so feed can demonstrate 4:5 clamping
  const avaNormalPost: Post = {
    id: `ava-normal-${artaneNow - 3600000}-galway`,
    userHandle: 'Ava@galway',
    locationLabel: 'Galway City, Ireland',
    tags: [],
    // Very tall portrait photo to exercise Instagram-style aspect clamping in the feed
    mediaUrl: 'https://images.unsplash.com/photo-1514996937319-344454492b37?w=1200',
    mediaType: 'image',
    caption: 'Morning walk around Galway — love this city! ☕️',
    createdAt: artaneNow - 3600000, // 1 hour ago
    stats: { likes: 42, views: 156, comments: 6, shares: 2, reclips: 0 },
    isBookmarked: false,
    isFollowing: false,
    userLiked: false,
    userLocal: 'Galway City',
    userRegional: 'Galway',
    userNational: 'Ireland',
  } as Post;

  // Venue-tagged post for “suggested for your places” (e.g. match Dublin / 3Arena in travels or bio)
  const venueArenaDemoPost: Post = {
    id: `venue-3arena-demo-${artaneNow - 1800000}`,
    userHandle: 'Sarah@Artane',
    locationLabel: 'North Wall, Dublin',
    venue: '3Arena',
    tags: ['music', 'dublin'],
    mediaUrl: 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?w=800',
    mediaType: 'image',
    caption: 'Unreal show at 3Arena last night 🎤',
    createdAt: artaneNow - 1800000,
    stats: { likes: 61, views: 512, comments: 14, shares: 5, reclips: 2 },
    isBookmarked: false,
    isFollowing: false,
    userLiked: false,
    userLocal: 'Artane',
    userRegional: 'Dublin',
    userNational: 'Ireland',
  } as Post;

  // Extra Finglas locals so the home (local) tab has more than Alice's videos
  const finglasPosts: Post[] = [
    {
      id: `finglas-post-1-${artaneNow - 2400000}`,
      userHandle: 'Alice@Finglas',
      locationLabel: 'Finglas Village',
      tags: [],
      mediaUrl: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?q=80&w=800',
      mediaType: 'image',
      caption: 'Saturday market haul — strawberries were perfect',
      createdAt: artaneNow - 2400000,
      stats: { likes: 38, views: 201, comments: 6, shares: 2, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Finglas',
      userRegional: 'Dublin',
      userNational: 'Ireland',
    } as Post,
    {
      id: `finglas-post-2-${artaneNow - 10800000}`,
      userHandle: 'Alice@Finglas',
      locationLabel: 'Finglas, Dublin',
      tags: [],
      text: 'Anyone else hear the buskers on the main street tonight? Absolute class. Community vibes on point. 🎸',
      createdAt: artaneNow - 10800000,
      stats: { likes: 19, views: 97, comments: 8, shares: 1, reclips: 0 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Finglas',
      userRegional: 'Dublin',
      userNational: 'Ireland',
      mediaUrl: undefined,
      mediaType: undefined,
    } as Post,
    {
      id: `finglas-post-3-${artaneNow - 15000000}`,
      userHandle: 'Bob@Finglas',
      locationLabel: 'Jamestown Road',
      tags: [],
      mediaUrl: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?q=80&w=800',
      mediaType: 'image',
      caption: 'New coffee spot near the roundabout — 10/10 flat white',
      createdAt: artaneNow - 15000000,
      stats: { likes: 52, views: 310, comments: 11, shares: 4, reclips: 2 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Finglas',
      userRegional: 'Dublin',
      userNational: 'Ireland',
    } as Post,
  ];

  posts = [...posts, ...artanePosts, ...bobPosts, ...finglasPosts, avaBoostedPost, avaNormalPost, venueArenaDemoPost];

  // Dedupe by id (keep first occurrence) so corrupted localStorage or old saves don't leave thousands of duplicates
  const seenIds = new Set<string>();
  posts = posts.filter(p => {
    const id = String(p.id);
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });

  // Ensure Ava's non-sponsored demo post always uses a tall portrait image (same URL as getAvaNormalPost)
  posts = posts.map((p) => {
    if (p.userHandle === 'Ava@galway' && !p.isBoosted) {
      return {
        ...p,
        mediaUrl: AVA_DEMO_TALL_MEDIA_URL,
        mediaType: 'image',
      };
    }
    return p;
  });
  console.log('Posts initialized:', posts.length, 'unique posts');

  // Activate boost for Ava's post so it appears as Sponsored in Dublin (regional) feed
  activateBoost(avaBoostedPost.id, 'ava-mock-user', 'regional', 5).catch(() => { });
  } // end isMockMode() seed
} else {
  console.log('Posts array already initialized, length:', posts.length);
}

// Mock comment data storage (without replies)
let comments: Comment[] = [
  {
    id: 'comment-1',
    postId: '1',
    userHandle: 'Alice@Dublin',
    text: 'This looks amazing! Where is this taken?',
    createdAt: Date.now() - 3600000, // 1 hour ago
    likes: 3,
    userLiked: false,
    replies: [
      {
        id: 'reply-1',
        postId: '1',
        userHandle: 'Bob@Finglas',
        text: 'It\'s at Phoenix Park! Great spot for photos.',
        createdAt: Date.now() - 3000000, // 50 minutes ago
        likes: 1,
        userLiked: false,
        parentId: 'comment-1'
      },
      {
        id: 'reply-2',
        postId: '1',
        userHandle: 'Charlie@Ireland',
        text: 'I was there last week, beautiful place!',
        createdAt: Date.now() - 2400000, // 40 minutes ago
        likes: 0,
        userLiked: false,
        parentId: 'comment-1'
      }
    ],
    replyCount: 2,
  },
  {
    id: 'comment-2',
    postId: '1',
    userHandle: 'Bob@Finglas',
    text: 'Great shot! 📸',
    createdAt: Date.now() - 1800000, // 30 minutes ago
    likes: 1,
    userLiked: false,
    replies: [],
    replyCount: 0,
  },
  {
    id: 'comment-3',
    postId: '2',
    userHandle: 'Charlie@Ireland',
    text: 'That brunch looks delicious! What cafe is this?',
    createdAt: Date.now() - 7200000, // 2 hours ago
    likes: 0,
    userLiked: false,
    replies: [
      {
        id: 'reply-3',
        postId: '2',
        userHandle: 'Alice@Dublin',
        text: 'It\'s The Fumbally! Best brunch in Dublin.',
        createdAt: Date.now() - 6000000, // 1 hour 40 minutes ago
        likes: 2,
        userLiked: false,
        parentId: 'comment-3'
      }
    ],
    replyCount: 1,
  },
  {
    id: 'ava-demo-comment-1',
    postId: 'ava-normal-ireland-demo',
    userHandle: 'Bob@Finglas',
    text: 'Galway looks gorgeous — need to visit again!',
    createdAt: Date.now() - 5400000,
    likes: 4,
    userLiked: false,
    replies: [],
    replyCount: 0,
  },
  {
    id: 'ava-demo-comment-2',
    postId: 'ava-normal-ireland-demo',
    userHandle: 'Charlie@Ireland',
    text: 'That café on Quay Street is unreal ☕️',
    createdAt: Date.now() - 4200000,
    likes: 2,
    userLiked: false,
    replies: [],
    replyCount: 0,
  },
  {
    id: 'ava-demo-comment-3',
    postId: 'ava-normal-ireland-demo',
    userHandle: 'Alice@Dublin',
    text: 'Love this shot Ava!',
    createdAt: Date.now() - 3000000,
    likes: 1,
    userLiked: false,
    replies: [],
    replyCount: 0,
  },
];

type UserState = {
  likes: Record<string, boolean>;
  bookmarks: Record<string, boolean>;
  follows: Record<string, boolean>;
  reclips: Record<string, boolean>;
  lastViewed: Record<string, number>; // Post ID -> Epoch timestamp of last view
};

const userState: Record<string, UserState> = {};

const FOLLOWS_STORAGE_KEY = (uid: string) => `clips_app_follows_${uid}`;

function loadFollowsFromStorage(userId: string): Record<string, boolean> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FOLLOWS_STORAGE_KEY(userId)) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (_) {}
  return {};
}

function saveFollowsToStorage(userId: string, follows: Record<string, boolean>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FOLLOWS_STORAGE_KEY(userId), JSON.stringify(follows));
    }
  } catch (_) {}
  void import('./postsStorage.native')
    .then((m) => m.saveFollowsToStorageNative(userId, follows))
    .catch(() => {});
}

/**
 * Replace the local follow graph with GET /users/{handle}/following.
 * Cards, Stories, and the Following feed then agree with Passport / SQLite.
 */
export async function syncFollowsFromServer(userId: string, handle: string): Promise<void> {
  const uid = typeof userId === 'string' ? userId : String(userId);
  const owner = String(handle || '').trim();
  if (!uid || !owner || !isLaravelApiEnabled()) return;
  try {
    const handles: string[] = [];
    let cursor: string | number | null = 0;
    for (let page = 0; page < 20; page += 1) {
      const res = (await apiClient.fetchFollowing(owner, cursor, 50)) as {
        items?: Array<{ handle?: string }>;
        nextCursor?: string | number | null;
      };
      const items = Array.isArray(res?.items) ? res.items : [];
      for (const item of items) {
        const nextHandle = String(item?.handle || '').trim();
        if (nextHandle) handles.push(nextHandle);
      }
      if (res?.nextCursor == null || res.nextCursor === '') break;
      cursor = res.nextCursor;
    }
    const s = getState(uid);
    const previous = { ...s.follows };
    const next: Record<string, boolean> = {};
    for (const followed of handles) {
      setFollowStateKey(next, followed, true);
    }
    // A follow tap in the last 20s wins over this hydrate so the pill does not flicker.
    for (const key of followChangedAt.keys()) {
      const changedAt = followChangedAt.get(key) || 0;
      if (Date.now() - changedAt >= RECENT_FOLLOW_CHANGE_MS) continue;
      setFollowStateKey(next, key, getFollowState(previous, key));
    }
    s.follows = next;
    saveFollowsToStorage(uid, s.follows);
    const seen = new Set<string>();
    for (const followed of handles) {
      const key = normFollowHandle(followed);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      emitFollowStatusChanged({ handle: followed, isFollowing: true, skipStoriesRefresh: true });
    }
    for (const [prevHandle, wasFollowing] of Object.entries(previous)) {
      if (!wasFollowing) continue;
      const key = normFollowHandle(prevHandle);
      if (!key || seen.has(key)) continue;
      // A following-list response that started before the tap must not paint Follow.
      if (recentLocalFollowChange(prevHandle)) continue;
      emitFollowStatusChanged({ handle: prevHandle, isFollowing: false, skipStoriesRefresh: true });
    }
  } catch {
    // Keep the hydrated local graph if the following list is unreachable.
  }
}

/** RN: pull follows for a userId into the in-memory localStorage shim (call early on startup). */
export async function hydrateFollowsStorage(userId: string): Promise<void> {
  const uid = typeof userId === 'string' ? userId : String(userId);
  if (!uid) return;
  try {
    const m = await import('./postsStorage.native');
    const follows = await m.getFollowsFromStorageNative(uid);
    if (follows && Object.keys(follows).length > 0) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FOLLOWS_STORAGE_KEY(uid), JSON.stringify(follows));
      }
      // Keep getState() cache in sync — it may already exist before AsyncStorage resolves.
      if (userState[uid]) {
        userState[uid].follows = { ...follows, ...userState[uid].follows };
      }
    }
  } catch {
    // web / unavailable
  }
}

/** Drop in-memory likes/follows/etc so the next getState() reloads from storage. */
export function clearUserState(userId?: string): void {
  if (userId != null && String(userId)) {
    delete userState[String(userId)];
  } else {
    for (const key of Object.keys(userState)) {
      delete userState[key];
    }
  }
  // Drop per-viewer “already on Shorts” locks so account switches never leak.
  void import('../utils/sharePostToStories')
    .then((mod) => mod.clearLiveSharedPosts())
    .catch(() => undefined);
}

/** Follows for Following feed: storage + in-memory (RN has no localStorage, so taps live in userState). */
function getFollowsForDiscover(userId: string): Record<string, boolean> {
  const uid = typeof userId === 'string' ? userId : String(userId);
  const fromUid = loadFollowsFromStorage(uid);
  const fromTestUser = loadFollowsFromStorage('test-user');
  const fromAnon = loadFollowsFromStorage('anon');
  let fromStoredUser: Record<string, boolean> = {};
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('user') : null;
    if (raw) {
      const u = JSON.parse(raw);
      const storedId = u?.id != null ? String(u.id) : null;
      if (storedId && storedId !== uid && storedId !== 'test-user' && storedId !== 'anon') {
        fromStoredUser = loadFollowsFromStorage(storedId);
      }
    }
  } catch (_) {}
  const fromMemory = userState[uid]?.follows || {};
  return { ...fromAnon, ...fromTestUser, ...fromStoredUser, ...fromUid, ...fromMemory };
}

export function getState(userId: string): UserState {
  const uid = typeof userId === 'string' ? userId : String(userId);
  if (!userState[uid]) {
    let follows = loadFollowsFromStorage(uid);
    // Merge follows from alternate keys so we don't lose them when userId changes (e.g. test-user → signed-up user).
    // Live Laravel accounts must not inherit leftover anon/test-user ticks: those stale
    // Following labels made cards look followed while /posts?filter=Following stayed empty.
    const liveLaravelAccount =
      isLaravelApiEnabled() && uid !== 'anon' && uid !== 'test-user';
    if (uid !== 'anon' && !liveLaravelAccount) {
      const anonFollows = loadFollowsFromStorage('anon');
      if (Object.keys(anonFollows).length > 0) {
        follows = { ...anonFollows, ...follows };
        saveFollowsToStorage(uid, follows);
        try {
          if (typeof localStorage !== 'undefined') localStorage.removeItem(FOLLOWS_STORAGE_KEY('anon'));
        } catch (_) {}
        void import('./postsStorage.native')
          .then((m) => m.removeFollowsFromStorageNative('anon'))
          .catch(() => {});
      }
      // Merge from 'test-user' so follows made before signup don't vanish (test-user is the default pre-login user)
      if (uid !== 'test-user') {
        const testUserFollows = loadFollowsFromStorage('test-user');
        if (Object.keys(testUserFollows).length > 0) {
          follows = { ...testUserFollows, ...follows };
          saveFollowsToStorage(uid, follows);
          try {
            if (typeof localStorage !== 'undefined') localStorage.removeItem(FOLLOWS_STORAGE_KEY('test-user'));
          } catch (_) {}
          void import('./postsStorage.native')
            .then((m) => m.removeFollowsFromStorageNative('test-user'))
            .catch(() => {});
        }
      }
    }
    userState[uid] = {
      likes: {},
      bookmarks: {},
      follows,
      reclips: {},
      lastViewed: {}
    };
  }
  return userState[uid];
}

const delay = (ms = 0) => new Promise(r => setTimeout(r, ms));

export type Page = {
  items: Post[];
  nextCursor: string | number | null;
  fromMock?: boolean;
  /** True when Laravel was skipped because the backend was unreachable this session. */
  laravelBypassed?: boolean;
};

function isFirstFeedPageCursor(cursor: string | number | null): boolean {
  if (cursor === null) return true;
  if (cursor === 0 || cursor === '0' || cursor === '') return true;
  return false;
}

function normFollowHandle(handle: string | null | undefined): string {
  if (handle == null) return '';
  return String(handle)
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

/** Case-insensitive lookup so "Bob@Cork", "@bob@cork" and "bob@cork" are the same user. */
export function getFollowState(follows: Record<string, boolean>, handle: string | undefined): boolean {
  const want = normFollowHandle(handle);
  if (!want) return false;
  const key = Object.keys(follows).find((k) => normFollowHandle(k) === want);
  return key ? !!follows[key] : false;
}

/** True when this handle has an explicit local follow entry (including unfollow → false). */
export function hasExplicitFollowState(
  follows: Record<string, boolean>,
  handle: string | undefined,
): boolean {
  const want = normFollowHandle(handle);
  if (!want) return false;
  return Object.keys(follows).some((k) => normFollowHandle(k) === want);
}

/** Laravel may send booleans or SQLite 0/1. Missing/null means the payload omitted the flag. */
function readApiFollowFlag(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (raw === true || raw === 1 || raw === '1' || raw === 'true') return true;
  if (raw === false || raw === 0 || raw === '0' || raw === 'false') return false;
  return Boolean(raw);
}

/** When the viewer last tapped follow/unfollow. A feed response that started earlier must not undo it. */
const followChangedAt = new Map<string, number>();
const RECENT_FOLLOW_CHANGE_MS = 20000;

function recentLocalFollowChange(handle: string | null | undefined): boolean {
  const key = normFollowHandle(handle);
  if (!key) return false;
  const changedAt = followChangedAt.get(key) || 0;
  return changedAt > 0 && Date.now() - changedAt < RECENT_FOLLOW_CHANGE_MS;
}

/** Set follow state; merges with existing key if same handle (case-insensitive) to avoid duplicates.
 *  Unfollow stores `false` (does not delete) so decorateForUser won't fall back to a stale post.isFollowing. */
function setFollowStateKey(follows: Record<string, boolean>, handle: string, isFollowing: boolean): void {
  const want = normFollowHandle(handle);
  const existingKey = Object.keys(follows).find((k) => normFollowHandle(k) === want);
  if (existingKey) {
    follows[existingKey] = isFollowing;
    return;
  }
  follows[handle] = isFollowing;
}

// Get list of user handles that the current user follows
export async function getFollowedUsers(userId: string): Promise<string[]> {
  await delay();
  const s = getState(userId);
  return Object.keys(s.follows).filter(handle => s.follows[handle] === true);
}

// Explicitly set follow state for a given handle. Persists to localStorage.
export function setFollowState(userId: string, handle: string, isFollowing: boolean): void {
  const uid = typeof userId === 'string' ? userId : String(userId);
  const key = normFollowHandle(handle);
  if (key) followChangedAt.set(key, Date.now());
  const s = getState(uid);
  setFollowStateKey(s.follows, handle, isFollowing);
  saveFollowsToStorage(uid, s.follows);
  emitFollowStatusChanged({ handle, isFollowing });
}

function stampStoredPostFollowFlags(handle: string, following: boolean): void {
  const handleKey = String(handle || '')
    .trim()
    .toLowerCase();
  if (!handleKey) return;
  for (const post of posts) {
    if (typeof post.userHandle === 'string' && post.userHandle.toLowerCase() === handleKey) {
      post.isFollowing = following;
      post.followStateFromApi = following;
    }
    if (
      typeof post.originalUserHandle === 'string' &&
      post.originalUserHandle.toLowerCase() === handleKey
    ) {
      post.originalAuthorIsFollowing = following;
      post.originalAuthorFollowStateFromApi = following;
    }
  }
}

/** Set whether the user has reclipped a post (so decorateForUser shows green). Used for optimistic UI. */
export function setReclipState(userId: string, postId: string, reclipped: boolean): void {
  const s = getState(userId);
  if (reclipped) s.reclips[postId] = true;
  else delete s.reclips[postId];
}

/** Look up personal/business from an in-memory post by author handle. */
export function getAccountTypeForHandle(
  handle: string | undefined | null,
): 'personal' | 'business' | 'general' | undefined {
  const norm = String(handle || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase();
  if (!norm) return undefined;
  const match = posts.find((p) => {
    const h = String(p.userHandle || '')
      .replace(/^@/, '')
      .trim()
      .toLowerCase();
    return h === norm;
  });
  return normalizeStoredAccountType(match?.userAccountType);
}

/** Stamp a changed account type onto posts already held in memory for that author. */
export function rememberAccountTypeForHandle(
  handle: string | undefined | null,
  accountType: 'personal' | 'business' | 'general',
): void {
  const norm = String(handle || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase();
  if (!norm) return;
  for (const post of posts) {
    const author = String(post.userHandle || '')
      .replace(/^@/, '')
      .trim()
      .toLowerCase();
    if (author === norm) post.userAccountType = accountType;
  }
}

/**
 * Keep a hydrated post in the in-memory store (e.g. collection snapshots) so comments/likes
 * and getPostById keep working after navigation.
 */
export function upsertLocalPost(post: Post): Post {
  if (!post?.id) return post;
  const idx = posts.findIndex((p) => String(p.id) === String(post.id));
  if (idx >= 0) {
    posts[idx] = { ...posts[idx], ...post, id: posts[idx].id };
    return posts[idx];
  }
  posts.unshift(post);
  return post;
}

/** Live in-memory post snapshot (for feed pins / fullscreen after like). */
export function getLocalPostById(postId: string | undefined | null): Post | undefined {
  if (postId == null || postId === '') return undefined;
  const idKey = String(postId);
  return posts.find((p) => String(p.id) === idKey);
}

/**
 * One author has one follow flag. If any post in this response is Following,
 * the others in the same response follow that instead of flipping the pill back.
 */
function unifyAuthorFollowFlags(items: Post[]): Post[] {
  const followed = new Set<string>();
  for (const item of items) {
    if (item.isFollowing !== true) continue;
    const key = normFollowHandle(item.userHandle);
    if (key) followed.add(key);
  }
  if (followed.size === 0) return items;
  return items.map((item) => {
    const key = normFollowHandle(item.userHandle);
    if (!key || !followed.has(key) || item.isFollowing === true) return item;
    return { ...item, isFollowing: true };
  });
}

/**
 * One account, one follow label, across every loaded card.
 * A later page must not paint Follow on someone an earlier card already shows as Following.
 * In the Following feed the post author is followed, which is why the post is there,
 * unless the viewer just unfollowed them.
 */
export function unifyLoadedFeedFollow(
  posts: Post[],
  options?: { followingFeed?: boolean; viewerHandle?: string | null; userId?: string },
): Post[] {
  const userId = options?.userId || '';
  const viewer = normFollowHandle(options?.viewerHandle);
  const turnedOff = (handle: string) => viewerTurnedFollowOff(userId, handle);
  const followed = new Set<string>();
  for (const post of posts) {
    const author = normFollowHandle(post.userHandle);
    if (author && post.isFollowing === true && !turnedOff(author)) followed.add(author);
    const original = normFollowHandle(post.originalUserHandle);
    if (original && post.originalAuthorIsFollowing === true && !turnedOff(original)) followed.add(original);
    if (options?.followingFeed && author && author !== viewer && !turnedOff(author)) {
      followed.add(author);
    }
  }
  if (followed.size === 0) return posts;
  return posts.map((post) => {
    const author = normFollowHandle(post.userHandle);
    const original = normFollowHandle(post.originalUserHandle);
    let next = post;
    if (author && followed.has(author) && post.isFollowing !== true) {
      next = { ...next, isFollowing: true };
      emitFollowStatusChanged({ handle: post.userHandle, isFollowing: true });
    }
    if (original && followed.has(original) && next.originalAuthorIsFollowing !== true) {
      next = { ...next, originalAuthorIsFollowing: true };
      emitFollowStatusChanged({ handle: post.originalUserHandle || '', isFollowing: true });
    }
    return next;
  });
}

function viewerTurnedFollowOff(userId: string, handle: string): boolean {
  const key = normFollowHandle(handle);
  if (!key || !followChangedAt.has(key)) return false;
  return !getFollowState(getState(userId).follows, handle);
}

// The server follow flag on a fetched post is the same graph the profile page uses.
// A stale local unfollow must not keep the feed card on Follow, and a stale local
// follow must not stick after the server says it is gone. A later page must not
// clear a follow the viewer just set, or that an earlier post by the same person
// already confirmed. That local map is also what the Stories 24 rail uses.
export function decorateForUser(
  userId: string,
  p: Post,
  options?: { fetchedAt?: number; allowDowngrade?: boolean },
): Post {
  const s = getState(userId);
  const fromLocal = getFollowState(s.follows, p.userHandle);
  // Omitted is_following is unknown, not Follow. Profile posts used to arrive without
  // the flag, map to false, and then wipe a real follow for that author.
  const apiFollowKnown = typeof p.followStateFromApi === 'boolean';
  const fromApi = apiFollowKnown ? p.followStateFromApi === true : p.isFollowing === true;
  const key = normFollowHandle(p.userHandle);
  const changedAt = key ? followChangedAt.get(key) || 0 : 0;
  const stalePayload = options?.fetchedAt != null && changedAt > options.fetchedAt;
  // A tap stamps followChangedAt. The in-memory post can still carry the previous
  // is_following flag, and decorateForUser after follow/unfollow must not write
  // that stale flag back over the tap — that made Unfollow look like a no-op.
  const recentLocalChange = recentLocalFollowChange(p.userHandle);
  let isFollowing = fromApi;
  if (!apiFollowKnown) {
    // Payload omitted the flag: keep a stored follow, otherwise keep the post prop.
    isFollowing = fromLocal || p.isFollowing === true;
  } else if (stalePayload || recentLocalChange) {
    isFollowing = fromLocal;
  } else if (key && fromApi !== fromLocal) {
    // Explicit is_following:false is the server graph. Later pages used to keep a
    // stale local Following tick, which left cards checked while Following was empty.
    setFollowStateKey(s.follows, p.userHandle, fromApi);
    saveFollowsToStorage(userId, s.follows);
    emitFollowStatusChanged({ handle: p.userHandle, isFollowing: fromApi });
    isFollowing = fromApi;
  }
  let originalAuthorIsFollowing = p.originalAuthorIsFollowing;
  if (p.isReclipped && p.originalUserHandle) {
    const originalApiKnown = typeof p.originalAuthorFollowStateFromApi === 'boolean';
    const originalFromApi = originalApiKnown
      ? p.originalAuthorFollowStateFromApi === true
      : p.originalAuthorIsFollowing === true;
    const originalFromLocal = getFollowState(s.follows, p.originalUserHandle);
    const originalRecentChange = recentLocalFollowChange(p.originalUserHandle);
    if (!originalApiKnown) {
      // Keep the stored original-author follow when the payload omitted the flag.
      originalAuthorIsFollowing =
        originalFromLocal || p.originalAuthorIsFollowing === true;
    } else if (originalRecentChange) {
      originalAuthorIsFollowing = originalFromLocal;
    } else if (originalFromApi !== originalFromLocal) {
      setFollowStateKey(s.follows, p.originalUserHandle, originalFromApi);
      saveFollowsToStorage(userId, s.follows);
      emitFollowStatusChanged({ handle: p.originalUserHandle, isFollowing: originalFromApi });
      originalAuthorIsFollowing = originalFromApi;
    } else {
      originalAuthorIsFollowing = originalFromApi;
    }
  }
  const idKey = String(p.id);
  const localLiked = Object.prototype.hasOwnProperty.call(s.likes, idKey)
    ? !!s.likes[idKey]
    : Object.prototype.hasOwnProperty.call(s.likes, String(p.id))
      ? !!s.likes[String(p.id)]
      : undefined;
  const decorated = {
    ...p,
    userLiked: localLiked !== undefined ? localLiked : p.userLiked === true,
    isBookmarked: !!s.bookmarks[idKey] || !!s.bookmarks[p.id],
    isFollowing,
    originalAuthorIsFollowing,
    userReclipped:
      Object.prototype.hasOwnProperty.call(s.reclips, idKey) ||
      Object.prototype.hasOwnProperty.call(s.reclips, p.id)
        ? !!(s.reclips[idKey] || s.reclips[p.id])
        : p.userReclipped === true,
    // Explicitly preserve taggedUsers, textStyle, stickers, etc.
    taggedUsers: p.taggedUsers || undefined, // Preserve taggedUsers even if empty array
    textStyle: p.textStyle,
    stickers: p.stickers,
    mediaItems: p.mediaItems,
    templateId: p.templateId // Also preserve templateId
  };
  // Preserve taggedUsers for template posts (used by Media for tag display)
  return decorated;
}

export function mergeEngagementStats(
  incoming?: Post['stats'],
  previous?: Post['stats'],
): Post['stats'] {
  const a = incoming ?? { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 };
  const b = previous ?? { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 };
  return {
    likes: Math.max(Number(a.likes) || 0, Number(b.likes) || 0),
    views: Math.max(Number(a.views) || 0, Number(b.views) || 0),
    comments: Math.max(Number(a.comments) || 0, Number(b.comments) || 0),
    shares: Math.max(Number(a.shares) || 0, Number(b.shares) || 0),
    // Prefer the incoming count so an unreclip can move the counter back down.
    reclips: a.reclips != null ? Number(a.reclips) || 0 : Number(b.reclips) || 0,
  };
}

/** After a live fetch, adopt server likes without wiping a just-tapped like when the API omitted the viewer flag. */
function syncLocalLikesFromApi(
  userId: string,
  rows: Post[],
  opts?: { allowUnlike?: boolean },
): void {
  if (!userId || !Array.isArray(rows) || rows.length === 0) return;
  const s = getState(userId);
  for (const p of rows) {
    const id = String(p.id);
    if (p.userLiked === true) s.likes[id] = true;
    else if (opts?.allowUnlike) s.likes[id] = false;
  }
}

function normalizeCaptionFields<T extends Post>(post: T): T {
  const pick = (...vals: Array<unknown>): string | undefined => {
    for (const v of vals) {
      if (typeof v === 'string') {
        const s = v.trim();
        if (s.length > 0) return s;
      }
    }
    return undefined;
  };

  const normalized = { ...post } as T & { captionText?: string; text_content?: string; caption_text?: string };
  const display = pick(
    normalized.caption,
    normalized.text,
    normalized.imageText,
    normalized.captionText,
    normalized.text_content,
    normalized.caption_text
  );
  if (display) {
    normalized.caption = normalized.caption && normalized.caption.trim().length > 0 ? normalized.caption : display;
    normalized.text = normalized.text && normalized.text.trim().length > 0 ? normalized.text : display;
    normalized.captionText = display;
  }
  return normalized as T;
}

/** Rewrite localhost / 127.0.0.1 media so a physical phone can load files from the Mac. */
function rewriteMediaUrlForNetwork(url: string): string {
  if (!url || typeof url !== 'string') return url;
  return resolvePublicMediaUrl(url) || url;
}

function laravelBoostFields(
  response: any,
): Pick<Post, 'isBoosted' | 'boostFeedType' | 'boostSpendEur'> {
  const until = response?.boosted_until || response?.boostedUntil;
  let isBoosted = Boolean(response?.is_boosted ?? response?.isBoosted);
  if (until) {
    const ts = new Date(until).getTime();
    if (Number.isFinite(ts)) isBoosted = ts > Date.now();
  }
  const raw = String(response?.boost_feed_type || response?.boostFeedType || response?.boost_tier || response?.boostTier || '');
  const boostFeedType: Post['boostFeedType'] | undefined =
    raw === 'premium' || raw === 'regional'
      ? 'regional'
      : raw === 'featured' || raw === 'national'
        ? 'national'
        : raw === 'standard' || raw === 'local'
          ? 'local'
          : undefined;
  const spendRaw = Number(response?.spend_eur ?? response?.spendEur ?? response?.boost_price);
  return {
    isBoosted,
    boostFeedType: isBoosted ? boostFeedType : undefined,
    boostSpendEur: Number.isFinite(spendRaw) && spendRaw > 0 ? spendRaw : undefined,
  };
}

// Transform Laravel API post response to frontend Post format
export function transformLaravelPost(response: any): Post {
  const finalVideoUrl = response.final_video_url || response.finalVideoUrl;
  const originalMediaUrl =
    response.video_url ||
    response.videoUrl ||
    response.media_url ||
    response.mediaUrl ||
    '';
  const mediaItems = response.media_items || response.mediaItems;
  // Still-image posts often have media only in media_items; ensure we have a single mediaUrl for display
  const firstItem = Array.isArray(mediaItems) && mediaItems.length > 0 ? mediaItems[0] : null;
  const firstItemUrl = firstItem && (firstItem.url != null) ? String(firstItem.url).trim() : '';
  const firstItemType = firstItem && (firstItem.type === 'video' || firstItem.type === 'image') ? firstItem.type : null;
  const explicitLinkUrl = String(response.link_url || response.linkUrl || '').trim();
  // Explicit Learn-more sticker posts stay text-only — do not promote OG preview images to media.
  const linkPreviewImage = explicitLinkUrl
    ? ''
    : (response.link_preview && (response.link_preview.image_url || response.link_preview.imageUrl)) ||
      (response.linkPreview && (response.linkPreview.image_url || response.linkPreview.imageUrl)) ||
      '';
  const stillImageCandidate = String(
    response.image_url ||
      response.imageUrl ||
      response.thumbnail_url ||
      response.thumbnailUrl ||
      response.poster_url ||
      response.posterUrl ||
      linkPreviewImage ||
      '',
  ).trim();
  let resolvedMediaUrl = (finalVideoUrl || originalMediaUrl || firstItemUrl) || '';
  let resolvedMediaType: 'image' | 'video' | undefined =
    response.media_type || response.mediaType || firstItemType || undefined;
  // Curated RSS often stores the still on thumbnail_url / link_preview while media_url is empty.
  // Promote that still so RN feed cards render as image cards instead of text-only.
  if (!resolvedMediaUrl && stillImageCandidate) {
    resolvedMediaUrl = stillImageCandidate;
    if (!resolvedMediaType || resolvedMediaType === 'image') {
      resolvedMediaType = 'image';
    }
  } else if (
    resolvedMediaUrl &&
    (!resolvedMediaType || resolvedMediaType === 'image') &&
    !/\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(resolvedMediaUrl)
  ) {
    resolvedMediaType = resolvedMediaType || 'image';
  }
  resolvedMediaUrl = rewriteMediaUrlForNetwork(resolvedMediaUrl);
  const resolvedVideoFrameMode = (response.video_frame_mode || response.videoFrameMode || 'crop') as Post['videoFrameMode'];
  const firstItemPoster =
    firstItem && (firstItem.poster_url || firstItem.posterUrl || firstItem.thumbnail_url || firstItem.thumbnailUrl);
  const resolvedVideoPosterUrl =
    response.thumbnail_url ||
    response.thumbnailUrl ||
    response.video_poster_url ||
    response.videoPosterUrl ||
    response.poster_url ||
    response.posterUrl ||
    stillImageCandidate ||
    (typeof firstItemPoster === 'string' ? firstItemPoster : undefined) ||
    undefined;
  const rewrittenPoster = resolvedVideoPosterUrl
    ? rewriteMediaUrlForNetwork(String(resolvedVideoPosterUrl))
    : undefined;

  // Rewrite mediaItems URLs for network access
  let processedMediaItems = mediaItems;
  if (Array.isArray(mediaItems) && mediaItems.length > 0) {
    processedMediaItems = mediaItems.map((item: any) => {
      if (!item) return item;
      const rawPoster =
        item.poster_url || item.posterUrl || item.thumbnail_url || item.thumbnailUrl;
      const posterUrl =
        rawPoster && typeof rawPoster === 'string'
          ? rewriteMediaUrlForNetwork(String(rawPoster))
          : undefined;
      const rewritten: Record<string, unknown> = { ...item };
      for (const key of ['url', 'video_url', 'videoUrl', 'media_url'] as const) {
        const value = item[key];
        if (typeof value === 'string' && value.trim()) {
          rewritten[key] = rewriteMediaUrlForNetwork(value.trim());
        }
      }
      return {
        ...rewritten,
        ...(posterUrl ? { posterUrl, thumbnailUrl: posterUrl, thumbnail_url: posterUrl } : {}),
      };
    });
  } else if (resolvedMediaUrl && resolvedMediaType === 'image') {
    processedMediaItems = [
      {
        url: resolvedMediaUrl,
        type: 'image' as const,
        thumbnailUrl: rewrittenPoster || resolvedMediaUrl,
        thumbnail_url: rewrittenPoster || resolvedMediaUrl,
      },
    ];
  }

  // If we've already seen this post locally (e.g. just after createPost),
  // prefer any existing venue we stored there so venue survives even when
  // some API endpoints omit it.
  const existing = posts.find((p) => String(p.id) === String(response.id));

  const normalizedLocations = resolveAuthorLocations({
    userHandle: response.user_handle || response.userHandle,
    // Author passport only — never fall back to post place tags (check-ins ≠ home city).
    userLocal:
      response.user?.local ||
      response.user?.location_local ||
      response.userLocal ||
      response.user_local ||
      existing?.userLocal,
    userRegional:
      response.user?.regional ||
      response.user?.location_regional ||
      response.userRegional ||
      response.user_regional ||
      existing?.userRegional,
    userNational:
      response.user?.national ||
      response.user?.location_national ||
      response.userNational ||
      response.user_national ||
      existing?.userNational,
  });

  const rawAvatar =
    response.avatar_url ||
    response.avatarUrl ||
    response.user?.avatar_url ||
    response.user?.avatarUrl ||
    existing?.avatarUrl ||
    undefined;
  const resolvedAvatarUrl =
    typeof rawAvatar === 'string' && rawAvatar.trim()
      ? rewriteMediaUrlForNetwork(String(rawAvatar).trim())
      : undefined;
  if (resolvedAvatarUrl) {
    const handle = response.user_handle || response.userHandle;
    if (handle) {
      setAvatarForHandle(String(handle), resolvedAvatarUrl);
    }
  }

  const mappedHandle = response.user_handle || response.userHandle;
  const authorPrivate = response.author_is_private ?? response.authorIsPrivate;
  if (typeof authorPrivate === 'boolean' && mappedHandle && isProfilePrivate(String(mappedHandle)) !== authorPrivate) {
    setProfilePrivacy(String(mappedHandle), authorPrivate);
  }
  const originalPrivate = response.original_author_is_private ?? response.originalAuthorIsPrivate;
  const originalHandle = response.original_user_handle || response.originalUserHandle;
  if (typeof originalPrivate === 'boolean' && originalHandle && isProfilePrivate(String(originalHandle)) !== originalPrivate) {
    setProfilePrivacy(String(originalHandle), originalPrivate);
  }
  const pendingFollow = readApiFollowFlag(response.has_pending_follow ?? response.hasPendingFollow);
  const followingFlag = readApiFollowFlag(response.is_following ?? response.isFollowing);
  const followingAuthor = followingFlag ?? existing?.isFollowing === true;
  // Feed headers read this cache, not the decorated post. A USA/location page that
  // left the server before the tap still carries is_following:false and used to
  // emit Follow over the tick the viewer just got.
  if (mappedHandle && followingFlag !== undefined && !recentLocalFollowChange(String(mappedHandle))) {
    if (followingAuthor || pendingFollow === false) clearFollowRequestTo(String(mappedHandle));
    emitFollowStatusChanged({
      handle: String(mappedHandle),
      isFollowing: followingAuthor,
      hasPendingRequest: !followingAuthor && pendingFollow === true,
      skipStoriesRefresh: true,
    });
  } else if (
    mappedHandle &&
    pendingFollow === true &&
    !recentLocalFollowChange(String(mappedHandle))
  ) {
    emitFollowStatusChanged({
      handle: String(mappedHandle),
      isFollowing: followingAuthor,
      hasPendingRequest: !followingAuthor,
      skipStoriesRefresh: true,
    });
  }
  const originalPending = readApiFollowFlag(
    response.original_author_has_pending_follow ?? response.originalAuthorHasPendingFollow,
  );
  const originalFollowingFlag = readApiFollowFlag(
    response.original_author_is_following ?? response.originalAuthorIsFollowing,
  );
  const originalFollowing = originalFollowingFlag ?? existing?.originalAuthorIsFollowing === true;
  if (
    originalHandle &&
    originalFollowingFlag !== undefined &&
    !recentLocalFollowChange(String(originalHandle))
  ) {
    if (originalFollowing || originalPending === false) clearFollowRequestTo(String(originalHandle));
    emitFollowStatusChanged({
      handle: String(originalHandle),
      isFollowing: originalFollowing,
      hasPendingRequest: !originalFollowing && originalPending === true,
      skipStoriesRefresh: true,
    });
  }

  return {
    id: response.id,
    publicShareToken: response.public_share_token || response.publicShareToken,
    userHandle: response.user_handle || response.userHandle,
    avatarUrl: resolvedAvatarUrl,
    locationLabel: response.location_label || response.locationLabel || 'Unknown Location',
    locationLocal: response.location_local || response.locationLocal || existing?.locationLocal,
    locationRegional: response.location_regional || response.locationRegional || existing?.locationRegional,
    locationNational: response.location_national || response.locationNational || existing?.locationNational,
    venue:
      response.venue != null
        ? String(response.venue).trim() || undefined
        : existing?.venue || undefined,
    landmark: existing?.landmark || response.landmark || undefined,
    placeId: response.place_id || response.placeId || existing?.placeId || null,
    latitude:
      typeof response.latitude === 'number'
        ? response.latitude
        : existing?.latitude ?? null,
    longitude:
      typeof response.longitude === 'number'
        ? response.longitude
        : existing?.longitude ?? null,
    sourceGuid: response.source_guid || response.sourceGuid || existing?.sourceGuid,
    sourceUrl: response.source_url || response.sourceUrl || existing?.sourceUrl,
    sourceType: response.source_type || response.sourceType || existing?.sourceType,
    sourceTitle: response.source_title || response.sourceTitle || existing?.sourceTitle,
    sourcePublisher: response.source_publisher || response.sourcePublisher || existing?.sourcePublisher,
    sourcePublishedAt:
      response.source_published_at || response.sourcePublishedAt || existing?.sourcePublishedAt,
    sourceMetadata: response.source_metadata || response.sourceMetadata || existing?.sourceMetadata,
    isCurated: Boolean(response.is_curated ?? response.isCurated ?? existing?.isCurated),
    socialFormat: (response.social_format || response.socialFormat) as Post['socialFormat'] | undefined,
    tags: response.tags || [],
    // Use final_video_url if available, else media_url, else first media_items item (for still-image posts)
    mediaUrl: resolvedMediaUrl,
    finalVideoUrl: rewriteMediaUrlForNetwork(finalVideoUrl || '') || undefined,
    videoPosterUrl: rewrittenPoster || undefined,
    thumbnailUrl: rewrittenPoster || undefined,
    mediaType: resolvedMediaType,
    ...laravelBoostFields(response),
    videoFrameMode: resolvedVideoFrameMode,
    mediaItems: processedMediaItems ?? mediaItems,
    // Intrinsic media dimensions, backfilled server-side for posts created before the
    // media-dimensions migration. Without these the feed has no way to size a card until
    // the video fires onLoad, so every legacy landscape clip first paints as a 1:1 square
    // and then visibly reflows. Both key spellings are accepted because the API returns
    // snake_case alongside the camelCase alias. Absent on rows that were never backfilled
    // (text-only posts, or media whose file is missing) -- the card then measures
    // naturalSize at runtime and falls back to RATIO_FALLBACK.
width: response.width ?? existing?.width,
      height: response.height ?? existing?.height,
      aspectRatio: response.aspect_ratio ?? response.aspectRatio ?? existing?.aspectRatio,
      // Dominant colour sampled server-side from the poster/first still image, used to tint
      // the feed's ambient canvas behind the floating cards. Both key spellings accepted
      // because the API returns snake_case alongside the camelCase alias. Absent on rows
      // with no sampleable media (text-only posts, media whose file is gone) -- the canvas
      // then holds its fallback rather than guessing.
      dominantColor: response.dominant_color ?? response.dominantColor ?? existing?.dominantColor,
    // Some endpoints may return caption but omit text_content/text (or vice versa).
    // Keep both mapped so feed/fullscreen always have display copy.
    text: response.text_content || response.text || response.caption || existing?.text,
    imageText: response.image_text || response.imageText,
    caption: response.caption || response.text_content || response.text || existing?.caption,
      // Link card resolved server-side (stored in `posts.link_preview`) or supplied by the
      // composer. Both key spellings accepted; keep any value we already had locally when the
      // endpoint omits it (e.g. paginated feed responses that strip heavy fields).
      linkPreview:
        mapApiLinkPreview(response.link_preview ?? response.linkPreview) || existing?.linkPreview,
      linkUrl: (() => {
        const raw = response.link_url ?? response.linkUrl ?? existing?.linkUrl;
        return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
      })(),
    createdAt: (() => {
      const raw = response.created_at || response.createdAt;
      const ts = raw ? new Date(raw).getTime() : Date.now();
      return Number.isFinite(ts) ? ts : Date.now();
    })(),
    status: response.status === 'scheduled' ? 'scheduled' : 'published',
    scheduledAt: (() => {
      const raw = response.scheduled_at || response.scheduledAt;
      if (typeof raw !== 'string' || !raw.trim()) return undefined;
      const ts = new Date(raw).getTime();
      return Number.isFinite(ts) ? ts : undefined;
    })(),
    stats: mergeEngagementStats(
      {
        likes: Number(response.likes_count ?? response.stats?.likes ?? 0) || 0,
        views: Number(response.views_count ?? response.stats?.views ?? 0) || 0,
        comments: Number(response.comments_count ?? response.stats?.comments ?? 0) || 0,
        shares: Number(response.shares_count ?? response.stats?.shares ?? 0) || 0,
        reclips: Number(response.reclips_count ?? response.stats?.reclips ?? 0) || 0,
      },
      existing?.stats,
    ),
    isBookmarked: response.is_bookmarked || false,
    isFollowing: followingAuthor,
    followStateFromApi: followingFlag,
    authorIsPrivate: typeof authorPrivate === 'boolean' ? authorPrivate : undefined,
    originalAuthorIsPrivate: typeof originalPrivate === 'boolean' ? originalPrivate : undefined,
    isFollowRequested: pendingFollow === true,
    originalAuthorFollowRequested: originalPending === true,
    allowComments: response.allow_comments ?? response.allowComments,
    commentAudience: response.comment_audience || response.commentAudience,
    authorFollowsYou: Boolean(response.author_follows_you ?? response.authorFollowsYou),
    userLiked: response.user_liked || false,
    userReclipped: response.user_reclipped || false,
    isReclipped: Boolean(response.is_reclipped ?? response.isReclipped),
    originalPostId: response.original_post_id || response.originalPostId || undefined,
    originalUserHandle: response.original_user_handle || response.originalUserHandle || undefined,
    originalUserAvatarUrl: (() => {
      const raw = response.original_user_avatar_url || response.originalUserAvatarUrl;
      if (typeof raw !== 'string' || !raw.trim()) return undefined;
      const url = rewriteMediaUrlForNetwork(raw.trim());
      const author = response.original_user_handle || response.originalUserHandle;
      if (author && url) setAvatarForHandle(String(author), url);
      return url || undefined;
    })(),
    originalAuthorIsFollowing: originalFollowing,
    originalAuthorFollowStateFromApi: originalFollowingFlag,
    reclippedBy: response.reclipped_by || response.reclippedBy || undefined,
    reclipAttributionHandles: Array.isArray(response.reclip_attribution_handles)
      ? response.reclip_attribution_handles.filter((name: unknown) => typeof name === 'string' && name.trim())
      : Array.isArray(response.reclipAttributionHandles)
        ? response.reclipAttributionHandles.filter((name: unknown) => typeof name === 'string' && name.trim())
        : undefined,
    stickers: response.stickers,
    templateId: response.template_id || response.templateId,
    bannerText: response.banner_text || response.bannerText,
    textStyle: response.text_style || response.textStyle,
    cardStyle: response.card_style || response.cardStyle,
    taggedUsers: response.taggedUsers || response.tagged_users,
    videoCaptionsEnabled: response.video_captions_enabled || response.videoCaptionsEnabled,
    videoCaptionText: response.video_caption_text || response.videoCaptionText,
    subtitlesEnabled: response.subtitles_enabled || response.subtitlesEnabled,
    subtitleText: response.subtitle_text || response.subtitleText,
    ...normalizedLocations,
    userAccountType:
      normalizeStoredAccountType(response.user?.account_type) ||
      normalizeStoredAccountType(response.user_account_type) ||
      normalizeStoredAccountType(response.userAccountType) ||
      (response.user?.is_business === true || response.is_business === true ? 'business' : undefined),
    renderJobId: response.render_job_id || response.renderJobId,
  } as Post;
}

/** Laravel: POST /api/posts/suggested-by-places (Sanctum). */
export async function fetchSuggestedPostsByPlaces(params: {
  limit?: number;
  include_poster_regional?: boolean;
  places_traveled?: string[];
}): Promise<{
  suggestions: Array<{ matched_place: string; reason: string; post: Record<string, unknown> }>;
  meta?: { count?: number; include_poster_regional?: boolean };
}> {
  const { apiRequest } = await import('./client');
  const body: Record<string, unknown> = {
    limit: params.limit ?? 12,
    include_poster_regional: !!params.include_poster_regional,
  };
  if (params.places_traveled && params.places_traveled.length > 0) {
    body.places_traveled = params.places_traveled;
  }
  return apiRequest('/posts/suggested-by-places', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Mock Sarah / Bob / Alice video posts for Scenes + feed testing – merged into first page when in mock mode. */
function getMockScenesVideoPosts(): Post[] {
  const now = Date.now();
  return [
    {
      id: 'mock-scenes-sarah-1',
      userHandle: 'Sarah@Artane',
      locationLabel: 'Artane, Dublin',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.escapes,
      mediaType: 'video',
      caption: 'Stunning views from Howth Hill looking back towards Dublin',
      createdAt: now - 7200000,
      stats: { likes: 67, views: 445, comments: 8, shares: 4, reclips: 2 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    },
    {
      id: 'mock-scenes-sarah-2',
      userHandle: 'Sarah@Artane',
      locationLabel: 'Dublin City Centre',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.fun,
      mediaType: 'video',
      caption: 'Walking through the vibrant streets of Dublin',
      createdAt: now - 86400000,
      stats: { likes: 89, views: 678, comments: 15, shares: 7, reclips: 5 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Artane',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    },
    {
      id: 'mock-scenes-bob-1',
      userHandle: 'Bob@Ireland',
      locationLabel: 'Galway, Ireland',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.joyrides,
      mediaType: 'video',
      caption: 'Amazing sunset over Galway Bay!',
      createdAt: now - 9000000,
      stats: { likes: 56, views: 289, comments: 11, shares: 2, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Galway',
      userRegional: 'Galway',
      userNational: 'Ireland'
    },
    {
      id: 'mock-scenes-alice-1',
      userHandle: 'Alice@Finglas',
      locationLabel: 'Finglas, Dublin',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.blazes,
      mediaType: 'video',
      caption: 'Evening walk around Finglas village — golden hour hits different',
      createdAt: now - 5400000,
      stats: { likes: 41, views: 220, comments: 9, shares: 3, reclips: 1 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Finglas',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    },
    {
      id: 'mock-scenes-alice-2',
      userHandle: 'Alice@Finglas',
      locationLabel: 'Tolka Valley Park',
      tags: [],
      mediaUrl: MOCK_FEED_VIDEO_URLS.elephants,
      mediaType: 'video',
      caption: 'Park loop before work — birds were loud today 🐦',
      createdAt: now - 43200000,
      stats: { likes: 28, views: 164, comments: 4, shares: 1, reclips: 0 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      userLocal: 'Finglas',
      userRegional: 'Dublin',
      userNational: 'Ireland'
    },
  ];
}

/** Demo MP4 feed cards — never hide via mute/hide/not-interested prefs. */
export function isDevMockFeedVideoPost(post: Post): boolean {
  const id = String(post.id || '');
  if (id.startsWith('mock-scenes-')) return true;
  if (id.startsWith('artane-post-') && postHasVideoMedia(post)) return true;
  return false;
}

/** Stable mock-scenes-* posts plus in-memory seed videos (Sarah/Bob Artane posts). */
function collectDevMockVideoPostCandidates(): Post[] {
  const byId = new Map<string, Post>();
  const add = (p: Post) => {
    const id = String(p.id);
    if (!byId.has(id)) byId.set(id, p);
  };
  for (const p of getMockScenesVideoPosts()) add(p);
  for (const p of posts) {
    if (!postHasVideoMedia(p)) continue;
    if (isMockPostId(p.id) || String(p.id).startsWith('mock-scenes-')) add(p);
  }
  return [...byId.values()];
}

function devMockVideosForDiscoverTab(userId: string): Post[] {
  const all = collectDevMockVideoPostCandidates();
  const follows = getFollowsForDiscover(userId);
  const followsSarah = getFollowState(follows, 'Sarah@Artane');
  const followsBob =
    getFollowState(follows, 'Bob@Ireland') || getFollowState(follows, 'Bob@Finglas');
  const followsAlice = getFollowState(follows, 'Alice@Finglas');
  // Following feed: only people you actually follow (no “dump all demos in mock” shortcut).
  if (!followsSarah && !followsBob && !followsAlice) return [];
  return all.filter((p) => {
    const h = (p.userHandle || '').toLowerCase();
    if (followsSarah && h.includes('sarah')) return true;
    if (followsBob && h.includes('bob')) return true;
    if (followsAlice && h.includes('alice')) return true;
    return false;
  });
}

/** Which demo MP4 posts belong on this tab (respect author location — no Artane→Finglas leak). */
function collectDevMockVideoPostsForTab(tab: string, userId: string): Post[] {
  const t = tab.toLowerCase();
  if (t === 'clips') return [];
  if (t === 'discover') return devMockVideosForDiscoverTab(userId);
  const all = collectDevMockVideoPostCandidates();
  // Always match author location to the tab (Finglas ≠ Artane).
  return all.filter((p) => postMatchesLocationTab(p, tab));
}

/** Prepend demo MP4 cards on feed page 0 (location tabs + Following when you follow Sarah/Bob). */
function prependDevMockVideoPostsForFirstPage(items: Post[], tab: string, userId: string): Post[] {
  const t = tab.toLowerCase();
  if (t === 'clips') return items;

  const candidates = collectDevMockVideoPostsForTab(tab, userId);

  if (!candidates.length) return items;

  const existingIds = new Set(items.map((p) => String(p.id)));
  const toPrepend = candidates.filter((p) => !existingIds.has(String(p.id)));
  return toPrepend.length > 0 ? [...toPrepend, ...items] : items;
}

/** Ava's normal (non-sponsored) mock post for Ireland feed. Stable id for dedupe. */
export function getAvaNormalPost(): Post {
  const ts = Date.now() - 3600000;
  return {
    id: 'ava-normal-ireland-demo',
    userHandle: 'Ava@galway',
    locationLabel: 'Galway City, Ireland',
    tags: [],
    mediaUrl: AVA_DEMO_TALL_MEDIA_URL,
    mediaType: 'image',
    caption: 'Morning walk around Galway — love this city! ☕️',
    createdAt: ts,
    stats: { likes: 42, views: 156, comments: 6, shares: 2, reclips: 0 },
    isBookmarked: false,
    isFollowing: false,
    userLiked: false,
    userLocal: 'Galway City',
    userRegional: 'Galway',
    userNational: 'Ireland',
  } as Post;
}

/** Ava's sponsored (boosted) post for Following feed so laptop shows it when user follows Ava. */
function getAvaBoostedPost(): Post {
  const ts = Date.now() - 7200000;
  return {
    id: 'ava-boosted-discover-demo',
    userHandle: 'Ava@galway',
    locationLabel: 'Galway, Ireland',
    tags: [],
    mediaUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=800',
    mediaType: 'image',
    caption: 'Sunset by the Corrib — boosted post so you can see how Sponsored looks in the feed! 🌅',
    createdAt: ts,
    stats: { likes: 128, views: 892, comments: 24, shares: 12, reclips: 8 },
    isBookmarked: false,
    isFollowing: false,
    userLiked: false,
    userLocal: 'Galway',
    userRegional: 'Galway',
    userNational: 'Ireland',
  } as Post;
}

/**
 * Map feed tab to boost feed type for promoted posts. Returns null for discover (no boosted injection).
 * Uses shared worldwide location lists.
 */
function tabToBoostFeedType(tab: string): BoostFeedType | null {
  const t = tab.toLowerCase();
  if (t === 'discover') return null;
  if (t === 'ireland') return 'national';
  if (t === 'dublin') return 'regional';
  if (t === 'finglas') return 'local';
  if (LOCATION_COUNTRIES.has(t)) return 'national';
  if (LOCATION_CITIES.has(t)) return 'regional';
  return 'local';
}

/** Deduplicate feed items by post id so the same post never appears twice. Normalize id to string so 123 and "123" are the same. When duplicates exist, keep the copy that has isBoosted so "Sponsored" shows. */
function dedupeItemsById(items: Post[]): Post[] {
  const idKey = (p: Post) => String(p.id);
  const byId = new Map<string, Post>();
  for (const p of items) {
    const key = idKey(p);
    const existing = byId.get(key);
    if (!existing || (p.isBoosted && !existing.isBoosted)) byId.set(key, p);
  }
  const seen = new Set<string>();
  return items.filter(p => {
    const key = idKey(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(p => byId.get(idKey(p))!);
}

function escapeLocationQueryRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when a post tag field names the feed place as its own token, not a substring of another city. */
function locationFieldMatchesQuery(raw: unknown, query: string): boolean {
  const value = String(raw || '').trim().toLowerCase();
  const q = query.trim().toLowerCase();
  if (!value || !q || q.length < 2) return false;
  if (value === q) return true;
  const parts = value.split(/[,/·|]+/).map((part) => part.trim()).filter(Boolean);
  for (const part of parts) {
    if (
      part === q ||
      part === `county ${q}` ||
      part === `co. ${q}` ||
      part === `co ${q}` ||
      part.startsWith(`${q} `) ||
      part.endsWith(` ${q}`)
    ) {
      return true;
    }
  }
  return new RegExp(`(?:^|[\\s,./·|])${escapeLocationQueryRe(q)}(?:[\\s,./·]|$)`).test(value);
}

const COUNTRY_CITIES: Record<string, string[]> = {
  ireland: ['dublin', 'cork', 'galway', 'limerick', 'waterford', 'kilkenny', 'belfast', 'finglas', 'artane', 'ballymun', 'oranmore'],
  spain: ['madrid', 'barcelona', 'valencia', 'seville', 'sevilla', 'malaga', 'bilbao', 'granada'],
  uk: ['london', 'manchester', 'birmingham', 'edinburgh', 'glasgow', 'liverpool', 'bristol', 'leeds', 'cardiff', 'belfast'],
  'united kingdom': ['london', 'manchester', 'birmingham', 'edinburgh', 'glasgow', 'liverpool', 'bristol', 'leeds', 'cardiff', 'belfast'],
  england: ['london', 'manchester', 'birmingham', 'liverpool', 'bristol', 'leeds'],
  scotland: ['edinburgh', 'glasgow'],
  wales: ['cardiff'],
  france: ['paris', 'lyon', 'marseille'],
  germany: ['berlin', 'munich', 'hamburg', 'frankfurt', 'cologne'],
  italy: ['rome', 'milan', 'naples', 'florence', 'venice'],
  usa: ['new york', 'los angeles', 'chicago', 'houston', 'miami', 'boston', 'seattle', 'florida', 'washington', 'texas', 'california'],
  'united states': ['new york', 'los angeles', 'chicago', 'houston', 'miami', 'boston', 'seattle', 'florida', 'washington', 'texas', 'california'],
  canada: ['toronto', 'vancouver', 'montreal', 'calgary', 'ottawa'],
  japan: ['tokyo', 'osaka', 'kyoto', 'yokohama', 'nagoya'],
  australia: ['sydney', 'melbourne', 'brisbane', 'perth'],
};

/** State/region → contained cities so California includes Los Angeles posts. */
const REGION_CITIES: Record<string, string[]> = {
  california: [
    'los angeles',
    'san francisco',
    'san diego',
    'san jose',
    'sacramento',
    'oakland',
    'fresno',
    'long beach',
    'anaheim',
    'santa monica',
    'manhattan beach',
    'pasadena',
    'burbank',
    'irvine',
    'berkeley',
  ],
  texas: ['houston', 'dallas', 'austin', 'san antonio', 'fort worth', 'el paso'],
  florida: ['miami', 'orlando', 'tampa', 'jacksonville', 'fort lauderdale'],
  'new york': ['new york', 'new york city', 'brooklyn', 'manhattan', 'queens', 'buffalo', 'rochester'],
  washington: ['seattle', 'spokane', 'tacoma', 'bellevue'],
  illinois: ['chicago', 'springfield', 'naperville'],
  massachusetts: ['boston', 'cambridge', 'worcester'],
  georgia: ['atlanta', 'savannah', 'augusta'],
  dublin: ['dublin', 'finglas', 'artane', 'ballymun', 'swords', 'tallaght'],
};

/**
 * Region aliases for feed matching. USPS 2-letter codes are omitted on purpose —
 * CA/GA/… collide with ISO country codes (Canada, Gabon). Use full names + cities.
 */
const REGION_ALIASES: Record<string, string[]> = {
  california: ['california', 'calif'],
  texas: ['texas'],
  florida: ['florida'],
  'new york': ['new york', 'new york state'],
  washington: ['washington', 'washington state'],
  illinois: ['illinois'],
  massachusetts: ['massachusetts', 'mass'],
  georgia: ['georgia'],
  dublin: ['dublin', 'co dublin', 'county dublin'],
  'county dublin': ['dublin', 'co dublin', 'county dublin'],
};

/** US state abbrev → region key; only apply when country context is US. */
const US_STATE_ABBREVS: Record<string, string> = {
  ca: 'california',
  tx: 'texas',
  fl: 'florida',
  ny: 'new york',
  wa: 'washington',
  il: 'illinois',
  ma: 'massachusetts',
  ga: 'georgia',
};

function canonicalRegionKey(query: string, countryIso2?: string | null): string | null {
  const key = query.trim().toLowerCase();
  if (!key) return null;
  if (REGION_CITIES[key] || REGION_ALIASES[key]) return key;
  for (const [region, aliases] of Object.entries(REGION_ALIASES)) {
    if (aliases.includes(key)) return region;
  }
  if ((countryIso2 || '').toUpperCase() === 'US' && US_STATE_ABBREVS[key]) {
    return US_STATE_ABBREVS[key];
  }
  return null;
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  ireland: ['ireland', 'éire', 'eire', 'ie'],
  spain: ['spain', 'españa', 'espana'],
  uk: ['uk', 'united kingdom', 'great britain', 'britain', 'gb'],
  'united kingdom': ['uk', 'united kingdom', 'great britain', 'britain', 'gb'],
  usa: ['usa', 'us', 'united states'],
  'united states': ['usa', 'us', 'united states'],
  canada: ['canada', 'ca'],
  japan: ['japan', 'jp'],
  australia: ['australia', 'au'],
};

function resolveCountryKey(query: string): string | null {
  const key = query.trim().toLowerCase();
  if (!key) return null;
  if (COUNTRY_ALIASES[key] || LOCATION_COUNTRIES.has(key)) return key === 'usa' ? 'united states' : key;
  for (const [country, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (aliases.includes(key)) {
      return country === 'usa' ? 'united states' : country;
    }
  }
  return null;
}

function countryAliases(query: string): string[] {
  const country = resolveCountryKey(query);
  if (!country) return [];
  return COUNTRY_ALIASES[country] ?? COUNTRY_ALIASES[query] ?? [country];
}

function isCountryFeedQuery(query: string): boolean {
  return resolveCountryKey(query) !== null;
}

function authorProfileFields(p: Post): Array<string | undefined> {
  // Include post place tags so curated RSS cards (empty author profile) still
  // match California / USA / Los Angeles feeds.
  return [
    p.userLocal,
    p.userRegional,
    p.userNational,
    p.locationLocal,
    p.locationRegional,
    p.locationNational,
  ];
}

function authorCityFields(p: Post): Array<string | undefined> {
  return [p.userLocal, p.userRegional, p.locationLocal, p.locationRegional];
}

function authorProfileMatchesQuery(p: Post, query: string): boolean {
  return authorProfileFields(p).some((field) => locationFieldMatchesQuery(field, query));
}

function authorCityMatchesQuery(p: Post, query: string): boolean {
  return authorCityFields(p).some((field) => locationFieldMatchesQuery(field, query));
}

/** Structured post place tags only (not venue/landmark/label — tourist tags stay off country feeds). */
function postPlaceTagFields(p: Post): string[] {
  return [p.locationLocal, p.locationRegional, p.locationNational, (p as { locationIso2?: string }).locationIso2]
    .map((v) => (v || '').trim())
    .filter(Boolean);
}

function postPlaceTagsMatchQuery(p: Post, query: string): boolean {
  return postPlaceTagFields(p).some((field) => locationFieldMatchesQuery(field, query));
}

function isCuratedPostForLocation(p: Post): boolean {
  const rec = p as Post & {
    isCurated?: boolean;
    is_curated?: boolean;
    sourceType?: string;
    source_type?: string;
  };
  return (
    rec.isCurated === true ||
    rec.is_curated === true ||
    (rec.sourceType || rec.source_type || '').trim().toLowerCase() === 'rss'
  );
}

function isRepublicOfIrelandAuthor(p: Post): boolean {
  if (isCuratedPostForLocation(p)) return false;
  const norm = (v?: string) => (v || '').trim().toLowerCase();
  const roiNationals = new Set(['ireland', 'eire', 'éire', 'republic of ireland']);
  const userNational = norm(p.userNational);
  const userLocal = norm(p.userLocal);
  const userRegional = norm(p.userRegional);
  if (!roiNationals.has(userNational)) return false;
  if (userLocal.includes('northern ireland') || userRegional.includes('northern ireland')) {
    return false;
  }
  return true;
}

function isUnitedKingdomOrNorthernIrelandPost(p: Post): boolean {
  // Organic posts by Republic of Ireland residents stay on the Ireland national
  // feed even when tagged with a UK place (e.g. Manchester / London / Belfast),
  // matching Paris / California tags and the Local / Regional feeds.
  if (isRepublicOfIrelandAuthor(p)) return false;
  const norm = (v?: string) => (v || '').trim().toLowerCase();
  const ukNationals = new Set([
    'united kingdom',
    'uk',
    'gb',
    'great britain',
    'britain',
    'northern ireland',
  ]);
  const postNational = norm(p.locationNational);
  const postIso2 = norm((p as { locationIso2?: string }).locationIso2);
  if (ukNationals.has(postNational) || postIso2 === 'gb') return true;
  const niFields = [
    norm(p.locationLocal),
    norm(p.locationRegional),
    norm(p.locationNational),
    norm(p.locationLabel),
  ];
  if (niFields.some((f) => f.includes('northern ireland'))) return true;
  const explicitRoi =
    postNational === 'ireland' ||
    postNational === 'republic of ireland' ||
    postNational === 'eire' ||
    postNational === 'éire' ||
    postIso2 === 'ie';
  if (!explicitRoi) {
    const userNational = norm(p.userNational);
    const userLocal = norm(p.userLocal);
    const userRegional = norm(p.userRegional);
    if (
      ukNationals.has(userNational) ||
      userLocal.includes('northern ireland') ||
      userRegional.includes('northern ireland')
    ) {
      return true;
    }
  }
  return false;
}

function postMatchesCountryFeed(p: Post, query: string): boolean {
  const country = resolveCountryKey(query) ?? query.trim().toLowerCase();
  if (country === 'ireland' && isUnitedKingdomOrNorthernIrelandPost(p)) {
    return false;
  }
  const aliases = countryAliases(query);
  if (aliases.some((alias) => authorProfileMatchesQuery(p, alias))) {
    return true;
  }
  // Recovered / place-tagged posts: match Ireland even when the author passport is California.
  if (aliases.some((alias) => postPlaceTagsMatchQuery(p, alias))) {
    return true;
  }
  const cities = COUNTRY_CITIES[country] ?? COUNTRY_CITIES[query] ?? [];
  if (cities.some((city) => authorCityMatchesQuery(p, city) || postPlaceTagsMatchQuery(p, city))) {
    return true;
  }
  // United States → California → Los Angeles containment.
  return cities.some((child) => {
    const regionCities = REGION_CITIES[child];
    return !!regionCities?.some(
      (city) => authorCityMatchesQuery(p, city) || postPlaceTagsMatchQuery(p, city),
    );
  });
}

function postMatchesRegionFeed(p: Post, query: string): boolean {
  const region = canonicalRegionKey(query) ?? query.trim().toLowerCase();
  const aliases = REGION_ALIASES[region] ?? [region];
  if (aliases.some((alias) => authorCityMatchesQuery(p, alias) || authorProfileMatchesQuery(p, alias))) {
    return true;
  }
  if (aliases.some((alias) => postPlaceTagsMatchQuery(p, alias))) {
    return true;
  }
  const cities = REGION_CITIES[region] ?? [];
  return cities.some((city) => authorCityMatchesQuery(p, city) || postPlaceTagsMatchQuery(p, city));
}

const FEED_TEXT_CARD_STYLE_IDS = TEXT_CARD_STYLE_OPTIONS.map((o) => o.id);

/** Assign distinct cardStyle variants so consecutive text-only cards do not look identical. */
export function diversifyTextOnlyCardStyles(posts: Post[]): Post[] {
  let prevStyle: TextCardStyleId | null = null;
  return posts.map((post, index) => {
    if (!isTextOnlyPost(post)) {
      prevStyle = null;
      return post;
    }
    let style = isTextCardStyleId(post.cardStyle) ? post.cardStyle : null;
    if (!style || style === prevStyle) {
      let pick = FEED_TEXT_CARD_STYLE_IDS[index % FEED_TEXT_CARD_STYLE_IDS.length];
      if (pick === prevStyle) {
        pick = FEED_TEXT_CARD_STYLE_IDS[(index + 1) % FEED_TEXT_CARD_STYLE_IDS.length];
      }
      style = pick;
    }
    prevStyle = style;
    return style === post.cardStyle ? post : { ...post, cardStyle: style };
  });
}

/** Discover / Switch Feed: author signup location only. venue:/landmark: stay post-tag (Search). */
export function postMatchesLocationTab(p: Post, tab: string): boolean {
  const t = tab.toLowerCase();
  const normalize = (v?: string) => (v || '').trim().toLowerCase();
  const primaryTag = (v?: string) =>
    normalize(v)
      .split(',')[0]
      .trim()
      .replace(/\s+(railway station|train station|bus station|metro station|airport|international airport|station)$/i, '')
      .trim();
  const placeTagMatches = (stored: string | undefined, query: string): boolean => {
    const s = primaryTag(stored);
    const q = primaryTag(query);
    if (!s || !q || q.length < 2) return false;
    return s === q || s.includes(q) || q.includes(s);
  };

  // Match Laravel venue:/landmark: feeds: check both tag columns so a venue-tagged
  // Madison Square Garden post still appears on a landmark:… empty-alert deep link.
  const isVenueFeed = t.startsWith('venue:');
  const venueQuery = isVenueFeed ? t.slice('venue:'.length).trim() : '';
  if (isVenueFeed) {
    return (
      placeTagMatches((p as { venue?: string }).venue, venueQuery) ||
      placeTagMatches((p as { landmark?: string }).landmark, venueQuery)
    );
  }
  const isLandmarkFeed = t.startsWith('landmark:');
  const landmarkQuery = isLandmarkFeed ? t.slice('landmark:'.length).trim() : '';
  if (isLandmarkFeed) {
    return (
      placeTagMatches((p as { landmark?: string }).landmark, landmarkQuery) ||
      placeTagMatches((p as { venue?: string }).venue, landmarkQuery)
    );
  }
  if (t === 'discover') return false;
  const query = t.trim().toLowerCase();
  if (!query) return false;
  if (isCountryFeedQuery(query)) {
    return postMatchesCountryFeed(p, query);
  }
  if (canonicalRegionKey(query) || REGION_CITIES[query]) {
    return postMatchesRegionFeed(p, query);
  }
  return authorCityMatchesQuery(p, query);
}

export async function fetchPostsPage(
  tab: string,
  cursor: string | number | null,
  limit = 5,
  userId = 'me',
  _userLocal = '',
  _userRegional = '',
  _userNational = '',
  _currentUserHandle = '',
  parentFilter: string | null = null,
): Promise<Page> {
  const t = tab.toLowerCase();
  const isVenueFeed = t.startsWith('venue:');
  const isLandmarkFeed = t.startsWith('landmark:');
  const isCustomLocationFeed =
    !isVenueFeed &&
    !isLandmarkFeed &&
    t !== 'discover' &&
    t !== 'finglas' &&
    t !== 'dublin' &&
    t !== 'ireland';
  // When mock is on, use local seed feed (Sarah/Bob demos).
  // Live mode: hit Laravel for all tabs including Following/discover — no mock seed.
  const mockMode = isMockMode();
  const useLaravelAPI = !mockMode;
  console.log('[fetchPostsPage/posts]', {
    IS_MOCK: mockMode,
    EXPO_PUBLIC_USE_MOCK: getRuntimeEnv('EXPO_PUBLIC_USE_MOCK'),
    tab,
    t,
    useLaravelAPI,
    cursor,
    limit,
    parentFilter,
    userId,
  });

  if (useLaravelAPI) {
    try {
      // Map frontend tab names to Laravel filter values
      let filter: string;
      if (t === 'discover') {
        filter = 'Following';
      } else if (isVenueFeed || isLandmarkFeed) {
        filter = tab;
      } else if (t === 'finglas') {
        filter = 'Finglas';
      } else if (t === 'dublin') {
        filter = 'Dublin';
      } else if (t === 'ireland') {
        filter = 'Ireland';
      } else {
        // Preserve casing ("Wembley Park") — do not force title-case that mangled multi-word places.
        filter = tab;
      }

      console.log('[fetchPostsPage/posts] calling live Laravel feed via apiClient.fetchPostsPage', {
        filter,
        parentFilter,
        apiCursor: cursor ?? 0,
        limit,
      });

      const apiCursor = cursor ?? 0;
      const feedFetchedAt = Date.now();
      // Only send userId if it looks like a UUID (backend requires uuid|exists:users,id)
      const uuidLike = typeof userId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
      const feedTypeApi = tabToBoostFeedType(t);
      // Venue/landmark loads should not wait on boost IDs — posts alone are enough for first paint.
      const boostedPromise =
        isVenueFeed || isLandmarkFeed
          ? Promise.resolve(new Set<string>())
          : feedTypeApi
            ? getActiveBoostedPostIds(feedTypeApi).then((ids) => new Set(ids))
            : t === 'discover'
              ? Promise.all([getActiveBoostedPostIds('local'), getActiveBoostedPostIds('regional'), getActiveBoostedPostIds('national')]).then(([a, b, c]) => new Set([...a, ...b, ...c]))
              : Promise.resolve(new Set<string>());
      const [boostedSetApi, response] = await Promise.all([
        boostedPromise,
        apiClient.fetchPostsPage(
          apiCursor,
          limit,
          filter,
          uuidLike ? userId : undefined,
          parentFilter,
        ) as Promise<{
          items?: any[];
          nextCursor?: string | number | null;
          fallback_filter?: string;
        }>,
      ]);

      // Defensive: ensure items is an array (API may return unexpected shape on error)
      const rawItems = Array.isArray(response?.items) ? response.items : [];
      console.log('[fetchPostsPage/posts] live response item count=', rawItems.length, {
        nextCursor: response?.nextCursor ?? null,
      });
      let transformedItems: Post[] = rawItems
        .map((item: any) => {
          try {
            return transformLaravelPost(item);
          } catch (err) {
            console.warn('Skipping malformed post:', item?.id, err);
            return null;
          }
        })
        .filter((x: Post | null): x is Post => x !== null);

      // Break consecutive identical text-only templates on the client too.
      transformedItems = diversifyTextOnlyCardStyles(transformedItems);

      // When Laravel falls back to the parent city for an empty venue, match that city —
      // not the venue: tag — or the client would discard the whole page and walk cursors.
      const fallbackFilter = String(response?.fallback_filter || '').trim();
      const guardTab =
        (isVenueFeed || isLandmarkFeed) && fallbackFilter
          ? fallbackFilter
          : tab;

      // Guard location / venue / landmark feeds from server over-broad matches.
      if (
        t === 'finglas' ||
        t === 'dublin' ||
        t === 'ireland' ||
        isCustomLocationFeed ||
        isVenueFeed ||
        isLandmarkFeed
      ) {
        transformedItems = transformedItems.filter((p) => postMatchesLocationTab(p, guardTab));
      }

      // Live mode: the server list is the feed. A copy kept in this browser must not
      // put a post back after it was deleted on another device.
      let items = [...transformedItems];

      const uuidRe =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const isFirstPage = cursor == null || cursor === 0 || cursor === '0' || cursor === '';
      const storedLocal = getPostsFromStorage();
      const serverIds = new Set(transformedItems.map((p) => String(p.id)));
      const belongsOnTab = (p: Post) =>
        t === 'discover' ? true : postMatchesLocationTab(p, guardTab);
      const isUserPost = (p: Post) => {
        if (isDeletedPostId(p.id) || isMockPostId(p.id) || isDevMockFeedVideoPost(p)) return false;
        if (!uuidRe.test(String(p.id))) return false;
        const h = String(p.userHandle || '').toLowerCase();
        return h !== 'sarah@artane' && h !== 'bob@ireland' && h !== 'ava@galway' && h !== 'alice@cork';
      };

      // Ranked location feeds are NOT chronological. A post missing from page 1 is often
      // still live (just scored below the cut) — especially the viewer's own "seen" posts.
      // Do not purge local copies just because this page omitted them.
      const survivingLocal = storedLocal;

      // Pin the viewer's own recent posts that belong on this tab but missed the ranked
      // first page (profile grid shows them; other users still see them as unseen).
      const now = Date.now();
      const myHandle = String(_currentUserHandle || '')
        .trim()
        .replace(/^@+/, '')
        .toLowerCase();
      const OWN_PIN_MS = 48 * 60 * 60 * 1000;
      const recentLocal = survivingLocal.filter((p) => {
        if (!isUserPost(p) || serverIds.has(String(p.id))) return false;
        const createdAt = postCreatedAtMs(p);
        const ageMs = now - createdAt;
        if (!(createdAt > 0 && ageMs >= 0 && ageMs < OWN_PIN_MS)) return false;
        const postHandle = String(p.userHandle || '')
          .trim()
          .replace(/^@+/, '')
          .toLowerCase();
        const isOwn = !!myHandle && postHandle === myHandle;
        if (isOwn) return belongsOnTab(p) || ageMs < 120_000;
        if (!belongsOnTab(p)) return false;
        return ageMs < 120_000;
      });
      const apiIds = new Set(items.map((p) => String(p.id)));
      const dedupedLocal = recentLocal
        .filter((p) => !apiIds.has(String(p.id)))
        .sort((a, b) => postCreatedAtMs(b) - postCreatedAtMs(a));
      items = [...dedupedLocal, ...items];

      // Badge active boosts matching the current feed scope only (avoid sequential 3x HTTP
      // waterfall after /posts and stop non-local boosts from stamping unrelated feeds).
      const tBoost0 = performance.now();
      const scopedBoostLabels = new Map<string, 'local' | 'regional' | 'national'>();
      if (t === 'discover') {
        const allBoostLabels = await getAllActiveBoostLabels();
        for (const [id, ft] of allBoostLabels.entries()) scopedBoostLabels.set(id, ft);
      } else if (feedTypeApi) {
        for (const id of boostedSetApi) scopedBoostLabels.set(String(id), feedTypeApi);
      }
      console.log(
        `[FEED_PERF:boostWaterfall] ms=${(performance.now() - tBoost0).toFixed(1)} scope=${feedTypeApi ?? t} count=${scopedBoostLabels.size}`,
      );
      if (scopedBoostLabels.size > 0) {
        items = items.map((p) => {
          const label = scopedBoostLabels.get(String(p.id));
          if (!label && !p.isBoosted) return p;
          return withActiveBoost({
            ...p,
            isBoosted: true as const,
            boostFeedType: p.boostFeedType ?? label ?? feedTypeApi ?? 'regional',
          });
        });
      }

      // Decorate every item with local follow/like state so + vs check and heart stay correct (e.g. Following feed)
      const uid = userId || 'me';
      syncLocalLikesFromApi(uid, items, { allowUnlike: true });
      const allowFollowDowngrade = isFirstFeedPageCursor(cursor);
      items = unifyAuthorFollowFlags(items).map((p) =>
        decorateForUser(uid, p, { fetchedAt: feedFetchedAt, allowDowngrade: allowFollowDowngrade }),
      );
      items = unifyLoadedFeedFollow(items, {
        followingFeed: t === 'discover',
        viewerHandle: _currentUserHandle,
        userId: uid,
      });

      return {
        items: items.map(normalizeCaptionFields),
        nextCursor: response?.nextCursor ?? null,
        fromMock: false
      };
    } catch (error: any) {
      console.log('[fetchPostsPage/posts] live feed failed — no mock fallback', {
        name: error?.name,
        message: error?.message,
        status: error?.status,
      });
      throw error;
    }
  } else {
    console.log('[fetchPostsPage/posts] using mock feed path (IS_MOCK=true)', {
      IS_MOCK: mockMode,
      tab: t,
    });
  }

  // Mock implementation — only when EXPO_PUBLIC_USE_MOCK=true
  try {
    // React Native: hydrate user-created posts from AsyncStorage.
    // Note: index.js installs an in-memory localStorage shim, so typeof localStorage
    // is never 'undefined' on RN — always attempt the native hydrate.
    try {
      const { getPostsFromStorageNative } = await import('./postsStorage.native');
      const storedNative = (await getPostsFromStorageNative()).filter((p) => !isMockPostId(p.id));
      if (storedNative.length > 0) {
        const seenNative = new Set(posts.map((p) => String(p.id)));
        for (const p of storedNative) {
          if (!seenNative.has(String(p.id)) && !isDeletedPostId(p.id)) {
            posts.push(p);
            seenNative.add(String(p.id));
          }
        }
      }
    } catch {
      // ignore
    }

    // Reload only user-created posts from localStorage (exclude mock ids to avoid duplicates)
  const userCreatedPosts = getPostsFromStorage()
    .filter(p => !isMockPostId(p.id))
    .map((p) => ({
      ...p,
      ...resolveAuthorLocations({
        userHandle: p.userHandle,
        userLocal: p.userLocal,
        userRegional: p.userRegional,
        userNational: p.userNational,
      }),
    }));
    // Always keep mock/seed posts (Sarah MP4 demos, JSON seed) even when localStorage has user posts.
    const mockSeedPosts = posts.filter((p) => isMockPostId(p.id));
    const nonMockPosts = posts.filter((p) => !isMockPostId(p.id));
    const userCreatedIds = new Set(userCreatedPosts.map((p) => String(p.id)));
    const seen = new Set<string>();
    posts = [...userCreatedPosts, ...mockSeedPosts, ...nonMockPosts.filter((p) => !userCreatedIds.has(String(p.id)))].filter(
      (p) => {
        const id = String(p.id);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      },
    );

    await delay(0);

    // Filter by tab: Discover = following only (+ your own); location tabs = post tag only.
    const norm = (h?: string) => (h || '').trim().toLowerCase();
    const filtered = posts.filter(p => {
      if (p.isReclipped && t !== 'discover') return false;

      const isOwn = !!_currentUserHandle && norm(p.userHandle) === norm(_currentUserHandle) && !p.isReclipped;
      if (isOwn && t === 'discover') return true;

      if (t === 'discover') {
        const follows = getFollowsForDiscover(userId);
        const isFollowing = getFollowState(follows, p.userHandle);
        const isOwnAuthor = !!_currentUserHandle && norm(p.userHandle) === norm(_currentUserHandle);
        const isMyReclip = isOwnAuthor && p.isReclipped === true;
        return isFollowing || isOwnAuthor || isMyReclip;
      }

      if (t.toLowerCase() === 'clips') {
        const isFollowing = getFollowState(getState(userId).follows || {}, p.userHandle);
        if (!isFollowing) return false;
        return !!(p.mediaUrl && wasEverAStory(p.mediaUrl));
      }

      return postMatchesLocationTab(p, t);
    });


    // Sort by newest first using explicit createdAt epoch timestamps
    let sorted = filtered.slice().sort((a, b) => {
      const tsA = a.createdAt || 0;
      const tsB = b.createdAt || 0;
      return tsB - tsA;
    });

    // Guarantee Ava's normal mock post appears in Ireland feed (mock path) if not already in list
    if (t === 'ireland') {
      const hasAvaNormal = sorted.some(p => p.id.startsWith('ava-normal-') && p.userHandle === 'Ava@galway');
      if (!hasAvaNormal) {
        const avaNormal = getAvaNormalPost();
        if (postMatchesLocationTab(avaNormal, t)) {
          sorted = [avaNormal, ...sorted];
        }
      }
    }

    // Following (discover) mock path: ensure key mock users you've followed (Ava, Bob) appear
    if (t === 'discover' && (cursor === null || cursor === 0)) {
      const follows = getFollowsForDiscover(userId);

      // Ava
      const followsAva = getFollowState(follows, 'Ava@galway');
      const hasAva = sorted.some(
        p => p.id === 'ava-normal-ireland-demo' || (p.userHandle && p.userHandle.toLowerCase() === 'ava@galway')
      );
      if (followsAva && !hasAva) {
        const avaNormal = getAvaNormalPost();
        sorted = [avaNormal, ...sorted];
        if (!posts.find((p) => p.id === avaNormal.id)) posts.push(avaNormal);
      }

      // Bob
      const followsBob = getFollowState(follows, 'Bob@Ireland');
      const hasBob = sorted.some(
        p => p.userHandle && p.userHandle.toLowerCase() === 'bob@ireland'
      );
      if (followsBob && !hasBob) {
        const bobPost = posts.find(
          p => p.userHandle && p.userHandle.toLowerCase() === 'bob@ireland'
        );
        if (bobPost) {
          sorted = [decorateForUser(userId, bobPost), ...sorted];
        }
      }
    }

    const start = typeof cursor === 'number' ? cursor : 0;
    const isFirstPage = start === 0;
    const sortedWithMock = isFirstPage
      ? prependDevMockVideoPostsForFirstPage(sorted, tab, userId)
      : sorted;

    const slice = sortedWithMock.slice(start, start + limit).map(p => decorateForUser(userId, p));

    // Instagram-style: inject paid boosted posts into the feed (one every 3 organic)
    // Only show a boosted post in a location feed if the AUTHOR's location matches that tab (e.g. Ava boosted for regional → show in Galway, not Dublin)
    const feedType = tabToBoostFeedType(tab);
    let items = slice;
    let boostedIdsSet: Set<string> = new Set();
    if (feedType) {
      const boostedIds = await getActiveBoostedPostIds(feedType);
      boostedIdsSet = new Set(boostedIds);
    } else if (t === 'discover') {
      const [localIds, regionalIds, nationalIds] = await Promise.all([
        getActiveBoostedPostIds('local'),
        getActiveBoostedPostIds('regional'),
        getActiveBoostedPostIds('national')
      ]);
      boostedIdsSet = new Set([...localIds, ...regionalIds, ...nationalIds]);
    }
    if (feedType) {
      const existingIds = new Set(slice.map(p => p.id));
      const boostedPosts: Post[] = [];
      for (const id of Array.from(boostedIdsSet)) {
        if (existingIds.has(id)) continue;
        const p = await getPostById(id);
        if (!p) continue;
        // Only inject into this tab if the post's explicit place tag matches the tab
        if (!postMatchesLocationTab(p, tab)) continue;
        const decorated = decorateForUser(userId, { ...p, isBoosted: true, boostFeedType: feedType });
        boostedPosts.push(decorated);
      }
      if (boostedPosts.length > 0) {
        const merged: Post[] = [];
        let o = 0, b = 0;
        while (o < slice.length || b < boostedPosts.length) {
          const insertBoostedAt = merged.length === 1 || ((merged.length - 1) % 3 === 0 && merged.length >= 1);
          if (b < boostedPosts.length && insertBoostedAt) {
            merged.push(boostedPosts[b++]);
          } else if (o < slice.length) {
            merged.push(slice[o++]);
          } else {
            merged.push(boostedPosts[b++]);
          }
        }
        items = merged;
      }
    }
    // Mark ANY actively boosted post as Sponsored (legal disclosure) on every feed tab.
    const allBoostLabels = await getAllActiveBoostLabels();
    for (const id of boostedIdsSet) {
      if (!allBoostLabels.has(String(id))) {
        allBoostLabels.set(String(id), (feedType ?? 'regional') as any);
      }
    }
    if (allBoostLabels.size > 0) {
      items = items.map((p) => {
        const label = allBoostLabels.get(String(p.id));
        if (!label && !p.isBoosted) return p;
        return withActiveBoost({
          ...p,
          isBoosted: true as const,
          boostFeedType: p.boostFeedType ?? label ?? feedType ?? 'regional',
        });
      });
    }
    // Dev/test: inject Ava's Galway demo on first page only when this tab matches her author location (mock path).
    if (isFirstPage && postMatchesLocationTab(getAvaNormalPost(), tab)) {
      const hasAvaNormalInItems = items.some(p => p.id.startsWith('ava-normal-') && p.userHandle === 'Ava@galway');
      if (!hasAvaNormalInItems) {
        const avaNormal = getAvaNormalPost();
        const decorated = decorateForUser(userId, { ...avaNormal, isBoosted: false, boostFeedType: undefined });
        items = [decorated, ...items];
      }
    }
    items = dedupeItemsById(items);
    items = unifyLoadedFeedFollow(items, {
      followingFeed: t === 'discover',
      viewerHandle: _currentUserHandle,
      userId,
    });

    // Final mock-path guard: location feeds never return cards tagged for another place.
    if (isCustomLocationFeed || t === 'finglas' || t === 'dublin' || t === 'ireland') {
      const before = items.length;
      items = items.filter((p) => postMatchesLocationTab(p, tab));
      if (items.length < before && typeof console !== 'undefined') {
        console.warn(
          `[location-guard] fetchPostsPage dropped ${before - items.length} leak(s) from "${tab}"`,
        );
      }
    }

    const next = start + slice.length < sortedWithMock.length ? start + slice.length : null;

    return {
      items: items.map(normalizeCaptionFields),
      nextCursor: next,
      fromMock: true,
      laravelBypassed: isLaravelUnreachableThisSession(),
    };
  } catch (error) {
    console.error('Error in fetchPostsPage:', error);
    const msg = error instanceof Error ? error.message : String(error ?? '');
    const looksLikeCorruptJson =
      error instanceof SyntaxError ||
      /JSON\s*Parse|Unexpected .* position|at position \d+/i.test(msg);
    // Only wipe posts storage on corrupt JSON — never on unrelated mock errors.
    if (looksLikeCorruptJson) {
      try {
        const { clearCorruptPostsStorageNative } = await import('./postsStorage.native');
        await clearCorruptPostsStorageNative();
      } catch {
        /* ignore */
      }
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(POSTS_STORAGE_KEY);
        }
      } catch {
        /* ignore */
      }
    }
    const seed = posts
      .filter((p) => isMockPostId(p.id))
      .slice(0, Math.max(1, limit))
      .map((p) => decorateForUser(userId, p))
      .map(normalizeCaptionFields);
    if (seed.length > 0) {
      return {
        items: seed,
        nextCursor: null,
        fromMock: true,
      };
    }
    return { items: [], nextCursor: null, fromMock: true };
  }
}

export async function toggleLike(userId: string, id: string, currentPost?: Post): Promise<Post> {
  // In dev/mock mode, skip backend entirely and update the in-memory posts only.
  const livePost = shouldUseLivePostApi(id);

  if (livePost) {
    try {
      const response = await apiClient.toggleLike(id);
      const liked =
        typeof response?.user_liked === 'boolean'
          ? response.user_liked
          : typeof response?.liked === 'boolean'
            ? response.liked
            : undefined;
      const parsedCount = Number(response?.likes_count ?? response?.likesCount);
      const hasCount = Number.isFinite(parsedCount);
      const base =
        currentPost ||
        posts.find((x) => String(x.id) === String(id));
      // Like endpoint returns { liked, likes_count, id } — not a full post.
      if (base && liked !== undefined) {
        const nextLikes = hasCount
          ? Math.max(0, parsedCount)
          : Math.max(0, (base.stats?.likes ?? 0) + (liked === base.userLiked ? 0 : liked ? 1 : -1));
        const s = getState(userId);
        s.likes[String(id)] = liked;
        const next: Post = {
          ...base,
          userLiked: liked,
          stats: { ...base.stats, likes: nextLikes },
        };
        const idx = posts.findIndex((x) => String(x.id) === String(id));
        if (idx >= 0) {
          posts[idx] = { ...posts[idx], ...next };
          if (!isMockPostId(String(id))) savePostsToStorage(posts);
        }
        return decorateForUser(userId, next);
      }
      if (response?.id && (response.user_handle || response.userHandle)) {
        return transformLaravelPost(response);
      }
      throw new Error('Invalid like response');
    } catch (error: any) {
      if (error?.name !== 'ConnectionRefused' && !error?.message?.includes('CONNECTION_REFUSED')) {
        console.warn('Laravel like failed:', error);
      }
      // Live posts must not fall through to mock likes — that leaves a filled icon with count 0.
      throw error;
    }
  }

  // Pure mock implementation — apply like state synchronously so rapid taps can't all read "unliked".
  const s = getState(userId);
  const idKey = String(id);
  let p = posts.find((x) => String(x.id) === idKey);
  // Trust persisted like map (not a possibly-stale UI snapshot) so own posts can't +1 forever.
  const was = !!s.likes[idKey] || !!s.likes[id] || !!s.likes[String(id)];
  const nextLiked = !was;
  s.likes[idKey] = nextLiked;
  s.likes[String(id)] = nextLiked;

  const baseLikes = Math.max(
    0,
    Number(p?.stats?.likes) || 0,
    Number(currentPost?.stats?.likes) || 0,
  );
  const nextLikes = Math.max(0, baseLikes + (was ? -1 : 1));

  if (!p && currentPost) {
    p = upsertLocalPost({
      ...currentPost,
      id: currentPost.id ?? id,
      userLiked: nextLiked,
      stats: { ...currentPost.stats, likes: nextLikes },
    });
  }
  if (!p) {
    throw new Error('Post not found');
  }

  p.stats = { ...p.stats, likes: nextLikes };
  // Persist user-created posts so fullscreen / feed reload keep the count (mock Sarah posts stay in RAM).
  if (!isMockPostId(String(p.id))) {
    savePostsToStorage(posts);
  }

  await delay(150);
  return decorateForUser(userId, p);
}

/**
 * Delete a post. Only the post owner can delete (enforced by UI and backend).
 * Live mode: a confirmed (or already-gone) delete purges every local mirror; a real
 * server failure is re-thrown instead of being swallowed, because silently falling
 * through to the mock path would drop the card locally while Laravel still has it.
 */
export async function deletePost(_userId: string, postId: string, userHandle?: string): Promise<void> {
  const useLaravelAPI = isLaravelApiEnabled();

  if (useLaravelAPI) {
    try {
      await apiClient.deletePost(postId);
      purgeLocalPost(postId);
      return;
    } catch (error: any) {
      const status = Number(error?.status || 0);
      // Already gone server-side: treat as success so the card stays away.
      if (status === 404) {
        purgeLocalPost(postId);
        return;
      }
      console.warn('Laravel API delete failed:', status, error?.message || error);
      throw error;
    }
  }

  await delay(200);
  const p = posts.find(x => x.id === postId);
  // Mock/owner check only applies when the post is in the local store.
  if (p && userHandle != null && p.userHandle !== userHandle) {
    throw new Error('You can only delete your own posts');
  }
  purgeLocalPost(postId);
}

export async function toggleBookmark(userId: string, id: string): Promise<Post> {
  await delay(150);
  const s = getState(userId);
  s.bookmarks[id] = !s.bookmarks[id];
  const p = posts.find(x => x.id === id)!;
  return decorateForUser(userId, p);
}

export async function toggleFollowForPost(
    userId: string,
    id: string,
    userHandle?: string,
    viewerHandle?: string,
  ): Promise<Post> {
    const updated = await runToggleFollowForPost(userId, id, userHandle, viewerHandle);
    const handle = (typeof userHandle === 'string' && userHandle.trim()) || updated.userHandle;
    const viewer = typeof viewerHandle === 'string' ? viewerHandle.trim() : '';
    const authorUserId = (updated as { user_id?: string }).user_id;
    // Broadcast so headers / quick menus / DM gates update globally.
    emitFollowStatusChanged({
        userId: authorUserId,
        handle,
        isFollowing: updated.isFollowing === true,
        hasPendingRequest: Boolean(
            viewer && isProfilePrivate(handle) && hasPendingFollowRequest(viewer, handle),
        ),
    });
    return updated;
  }

  async function runToggleFollowForPost(
    userId: string,
    id: string,
    userHandle?: string,
    viewerHandle?: string,
  ): Promise<Post> {
    await delay(150);
  let p = posts.find(x => x.id === id);
  // Feed/Scenes demo videos (mock-scenes-*) often aren't in the in-memory store —
  // upsert so callers that merge the returned post keep mediaUrl / slides.
  if (!p && String(id).startsWith('mock-scenes-')) {
    const mock = getMockScenesVideoPosts().find((x) => x.id === id);
    if (mock) {
      p = { ...mock, stats: { ...mock.stats } };
      posts.push(p);
    }
  }
  const handle = (typeof userHandle === 'string' && userHandle.trim()) || p?.userHandle;
  if (!handle) {
    throw new Error('Post not found');
  }
  const handleLower = handle.toLowerCase();
  const cachedFollow = getFollowStatusCache(handle);
  const postFollowing =
    p && String(p.originalUserHandle || '').trim().toLowerCase() === handleLower
      ? p.originalAuthorIsFollowing === true
      : p && String(p.userHandle || '').trim().toLowerCase() === handleLower
        ? p.isFollowing === true
        : false;
  // Match the feed pill: live cache, then the stored graph, then the post flag.
  // A leftover stored Following must not turn a Follow tap into Unfollow when the
  // live cache / server flag already says the viewer is not following this author.
  const liveFollowing = cachedFollow
    ? cachedFollow.isFollowing === true
    : postFollowing;
  const wasFollowing = liveFollowing;
  const viewer = typeof viewerHandle === 'string' ? viewerHandle.trim() : '';

  // Private accounts: follow → request (not instant follow). Matches View Profile / Scenes.
  if (!wasFollowing && isProfilePrivate(handle)) {
    // Without a viewer handle we must not silently auto-follow private accounts.
    if (!viewer) {
      setFollowState(userId, handle, false);
      if (p) return { ...decorateForUser(userId, p), isFollowing: false };
      return {
        id,
        userHandle: handle,
        locationLabel: '',
        tags: [],
        createdAt: Date.now(),
        stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
        isBookmarked: false,
        isFollowing: false,
        userLiked: false,
      } as Post;
    }

    // Second tap on a pending request cancels it (matches View Profile / Search / Stories).
    if (hasPendingFollowRequest(viewer, handle)) {
      removeFollowRequest(viewer, handle);
      setFollowState(userId, handle, false);
      if (isLaravelApiEnabled()) {
        await apiClient.toggleFollow(handle);
      }
      if (p) return { ...decorateForUser(userId, p), isFollowing: false };
      return {
        id,
        userHandle: handle,
        locationLabel: '',
        tags: [],
        createdAt: Date.now(),
        stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
        isBookmarked: false,
        isFollowing: false,
        userLiked: false,
      } as Post;
    }

    if (isLaravelApiEnabled()) {
      try {
        // If local state lost a pending request but the server still has one,
        // the first toggle cancels it (unfollowed). Retry once so "Follow" still
        // means send/re-send a request instead of silently clearing the server row.
        let result = await apiClient.toggleFollow(handle);
        if (result?.status === 'unfollowed' || (result?.following === false && result?.status !== 'pending')) {
          result = await apiClient.toggleFollow(handle);
        }
        if (result?.status === 'pending') {
          setProfilePrivacy(handle, true);
          if (viewer) createFollowRequest(viewer, handle);
          setFollowState(userId, handle, false);
          emitFollowStatusChanged({
            handle,
            isFollowing: false,
            hasPendingRequest: true,
          });
          if (p) return { ...decorateForUser(userId, p), isFollowing: false, isFollowRequested: true };
          return {
            id,
            userHandle: handle,
            locationLabel: '',
            tags: [],
            createdAt: Date.now(),
            stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
            isBookmarked: false,
            isFollowing: false,
            userLiked: false,
          } as Post;
        }
        if (result?.status === 'accepted' || result?.following === true) {
          setFollowState(userId, handle, true);
          removeFollowRequest(viewer, handle);
          stampStoredPostFollowFlags(handle, true);
          if (p) return decorateForUser(userId, p);
          return {
            id,
            userHandle: handle,
            locationLabel: '',
            tags: [],
            createdAt: Date.now(),
            stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
            isBookmarked: false,
            isFollowing: true,
            userLiked: false,
          } as Post;
        }
      } catch (error) {
        throw error;
      }
    }

    createFollowRequest(viewer, handle);
    setFollowState(userId, handle, false);
    if (p) return { ...decorateForUser(userId, p), isFollowing: false };
    return {
      id,
      userHandle: handle,
      locationLabel: '',
      tags: [],
      createdAt: Date.now(),
      stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
    } as Post;
  }

  const nextFollowing = !wasFollowing;

  // Follow is per-author: keep every in-memory post for this handle aligned
  // and return the post/minimal shape reflecting the resolved follow state.
  const applyFollowState = (following: boolean): Post => {
    const handleKey = handle.toLowerCase();
    stampStoredPostFollowFlags(handle, following);

    if (p) {
      p.isFollowing = following;
      p.followStateFromApi = following;
      if (
        typeof p.originalUserHandle === 'string' &&
        p.originalUserHandle.toLowerCase() === handleKey
      ) {
        p.originalAuthorIsFollowing = following;
        p.originalAuthorFollowStateFromApi = following;
      }
      return { ...decorateForUser(userId, p), isFollowing: following };
    }
    // Post not in global list (e.g. from cache or API-only) – return minimal shape so UI stays in sync
    return {
      id,
      userHandle: handle,
      locationLabel: '',
      tags: [],
      createdAt: Date.now(),
      stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
      isBookmarked: false,
      isFollowing: following,
      userLiked: false
    } as Post;
  };

  // Persist the public follow/unfollow to the server so profile views, DM gates
  // and other devices agree with the feed. Mirrors followOrRequest() semantics.
  if (isLaravelApiEnabled()) {
    try {
      let result = await apiClient.toggleFollow(handle);
      // Intending to follow: if the server still had a row, the first toggle
      // removes it. Retry once so the pill ends on Following / Requested.
      if (nextFollowing && (result?.status === 'unfollowed' || result?.following === false) && result?.status !== 'pending') {
        result = await apiClient.toggleFollow(handle);
      }
      if (result?.status === 'pending') {
        setProfilePrivacy(handle, true);
        if (viewer) createFollowRequest(viewer, handle);
        setFollowState(userId, handle, false);
        emitFollowStatusChanged({
          handle,
          isFollowing: false,
          hasPendingRequest: true,
        });
        const requested = applyFollowState(false);
        return { ...requested, isFollowRequested: true };
      }
      if (typeof result?.following === 'boolean') {
        setFollowState(userId, handle, result.following);
        if (viewer) removeFollowRequest(viewer, handle);
        return applyFollowState(result.following);
      }
    } catch (error) {
      throw error;
    }
  }

  setFollowState(userId, handle, nextFollowing);
  if (!nextFollowing && viewer) {
    removeFollowRequest(viewer, handle);
  }
  return applyFollowState(nextFollowing);
}

const SEEN_POST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Ranking memory only. A glance does not count; the feed calls this after a real look or playback. */
export async function markPostsSeen(postIds: string[]): Promise<void> {
  const ids = [...new Set(postIds.map((id) => String(id || '').trim()))].filter((id) => SEEN_POST_ID.test(id));
  if (!ids.length || !ids.some((id) => shouldUseLivePostApi(id))) return;
  await apiClient.markPostsSeen(ids);
}

export async function incrementViews(userId: string, id: string): Promise<Post> {
  // Frontend-only mock posts (e.g. mock-scenes-*) don't exist in the API – skip to avoid 500
  if (id.startsWith('mock-scenes-')) {
    await delay(0);
    return { id, userHandle: 'Unknown', locationLabel: '', tags: [], createdAt: Date.now(), stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 }, isBookmarked: false, isFollowing: false, userLiked: false };
  }

  if (shouldUseLivePostApi(id)) {
    const response = await apiClient.incrementView(id);
    const nextViews =
      typeof response?.views === 'number'
        ? Math.max(0, Number(response.views))
        : typeof response?.views_count === 'number'
          ? Math.max(0, Number(response.views_count))
          : undefined;
    const base = posts.find((x) => String(x.id) === String(id));
    if (base && nextViews !== undefined) {
      const next: Post = { ...base, stats: { ...base.stats, views: nextViews } };
      const idx = posts.findIndex((x) => String(x.id) === String(id));
      if (idx >= 0) posts[idx] = next;
      return decorateForUser(userId, next);
    }
    if (response && typeof response.views === 'number' && (response.id == null || response.user_handle == null)) {
      return { id, stats: { likes: 0, views: response.views, comments: 0, shares: 0, reclips: 0 } } as Post;
    }
    return transformLaravelPost(response);
  }

  // Ava demo posts can be referenced by multiple ids across tabs/surfaces.
  // Normalize to an existing in-memory post id to avoid noisy "not found" logs.
  let resolvedId = id;
  if (id === 'ava-normal-ireland-demo' || id.startsWith('ava-normal-')) {
    const ava = posts.find((p) => p.id === id) || posts.find((p) => String(p.id).startsWith('ava-normal-'));
    if (ava?.id) resolvedId = ava.id;
  } else if (id === 'ava-boosted-discover-demo' || id.startsWith('ava-boosted-demo-')) {
    const avaBoosted = posts.find((p) => p.id === id) || posts.find((p) => String(p.id).startsWith('ava-boosted-demo-'));
    if (avaBoosted?.id) resolvedId = avaBoosted.id;
  }

  // Mock implementation (fallback)
  await delay(100);
  const p = posts.find(x => x.id === resolvedId);
  if (!p) {
    console.error('Post not found for incrementViews:', id);
    console.log('Available post IDs:', posts.map(post => post.id));
    // Don't throw error, just return a dummy post to prevent crashes
    return {
      id,
      userHandle: 'Unknown',
      locationLabel: 'Unknown Location',
      tags: [],
      mediaUrl: '',
      createdAt: Date.now(),
      stats: { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false
    };
  }

  // Track when user last viewed this post (epoch timestamp)
  const s = getState(userId);
  const now = Date.now();

  // Check if post was viewed recently (within last 5 minutes)
  // This prevents double-counting if user scrolls back up
  const lastViewTime = s.lastViewed[id] || 0;
  const fiveMinutesAgo = now - (5 * 60 * 1000);

  // Only increment view count if not viewed recently
  if (lastViewTime < fiveMinutesAgo || !lastViewTime) {
    p.stats.views += 1;
  }

  // Always update the last viewed timestamp (epoch time)
  s.lastViewed[id] = now; // Store epoch timestamp of last view

  return decorateForUser(userId, p);
}

/**
 * Get the timestamp when a user last viewed a post
 * @param userId - User ID
 * @param postId - Post ID
 * @returns Epoch timestamp in milliseconds, or null if never viewed
 */
export function getLastViewedTime(userId: string, postId: string): number | null {
  const s = getState(userId);
  return s.lastViewed[postId] || null;
}

/**
 * Check if a post was viewed recently (within specified time window)
 * Useful for preventing showing the same post again immediately
 * @param userId - User ID
 * @param postId - Post ID
 * @param timeWindowMs - Time window in milliseconds (default: 5 minutes)
 * @returns true if viewed within time window, false otherwise
 */
export function wasViewedRecently(userId: string, postId: string, timeWindowMs: number = 5 * 60 * 1000): boolean {
  const lastViewTime = getLastViewedTime(userId, postId);
  if (!lastViewTime) return false;

  const now = Date.now();
  const timeSinceView = now - lastViewTime;
  return timeSinceView < timeWindowMs;
}

export async function incrementShares(userId: string, id: string): Promise<Post> {
  if (shouldUseLivePostApi(id)) {
    const response = await apiClient.sharePost(id);
    return transformLaravelPost(response);
  }

  // Mock implementation (fallback)
  await delay(100);
  const idStr = String(id);
  const normalizedIdStr = idStr
    .trim()
    .replace(/\s+/g, '-')
    // Common typo seen in mock scenes IDs.
    .replace('srarh', 'sarah');
  const p =
    posts.find(x => String(x.id) === idStr) ||
    posts.find(x => String(x.id) === normalizedIdStr);
  if (!p) {
    // Try storage (user-created posts may exist only there if feed just reloaded)
    const fromStorage = getPostsFromStorage();
    const inStorage =
      fromStorage.find(x => String(x.id) === idStr) ||
      fromStorage.find(x => String(x.id) === normalizedIdStr);
    if (inStorage) {
      inStorage.stats = inStorage.stats || { likes: 0, views: 0, comments: 0, shares: 0, reclips: 0 };
      inStorage.stats.shares += 1;
      const updated = fromStorage.map(x =>
        String(x.id) === idStr || String(x.id) === normalizedIdStr ? inStorage : x
      );
      savePostsToStorage(updated);
      return decorateForUser(userId, inStorage);
    }
    // Frontend-only mock scenes IDs may be stale/misspelled in some paths.
    // Don't hard-fail share UX when this optimistic increment cannot resolve a mock post.
    if (idStr.startsWith('mock-scenes-') || normalizedIdStr.startsWith('mock-scenes-')) {
      const mockCandidates = posts.filter(x => String(x.id).startsWith('mock-scenes-'));
      if (mockCandidates.length > 0) {
        const suffix = normalizedIdStr.match(/-(\d+)$/)?.[1];
        const fallback =
          (suffix
            ? mockCandidates.find(x => String(x.id).endsWith(`-${suffix}`))
            : undefined) || mockCandidates[0];
        return decorateForUser(userId, fallback);
      }
      // As a last resort, no-op fallback to avoid noisy errors in RN share flow.
      return decorateForUser(userId, posts[0]);
    }
    console.error('Post not found for incrementShares:', id);
    throw new Error(`Post with id ${id} not found`);
  }
  p.stats.shares += 1;
  if (!isMockPostId(p.id)) {
    savePostsToStorage(posts.filter(px => !isMockPostId(px.id)));
  }
  return decorateForUser(userId, p);
}

export async function incrementReclips(userId: string, id: string): Promise<Post> {
  // Try Laravel API first, fallback to mock if it fails
  const useLaravelAPI = isLaravelApiEnabled();

  if (useLaravelAPI) {
    try {
      const response = await apiClient.reclipPost(id);
      return transformLaravelPost(response);
    } catch (error: any) {
      if (error?.name !== 'ConnectionRefused' && !error?.message?.includes('CONNECTION_REFUSED')) {
        console.warn('Laravel reclip increment failed:', error);
      }
      throw error;
    }
  }

  // Mock implementation (fallback)
  await delay(100);
  const p = posts.find(x => x.id === id);
  if (!p) {
    console.error('Post not found for incrementReclips:', id);
    throw new Error(`Post with id ${id} not found`);
  }
  p.stats.reclips += 1;
  return decorateForUser(userId, p);
}

export async function reclipPost(userId: string, originalPostId: string, userHandle: string): Promise<{ originalPost: Post; reclippedPost: Post | null }> {
  const useLaravelAPI =
    isLaravelApiEnabled() &&
    !String(originalPostId).startsWith('mock-scenes-') &&
    !isMockPostId(originalPostId);

  if (useLaravelAPI) {
    try {
      const response = await apiClient.reclipPost(originalPostId);
      const s = getState(userId);
      s.reclips[originalPostId] = true;
      const reclippedPost = transformLaravelPost(response);

      // Laravel returns the new reclipped row; the feed card is the *original* post.
      const originalRaw = response?.original_post ?? response?.originalPost;
      let originalPost: Post;
      if (originalRaw && String(originalRaw.id) === String(originalPostId)) {
        originalPost = transformLaravelPost(originalRaw);
      } else {
        const cached = posts.find((x) => x.id === originalPostId);
        const nextReclips = (cached?.stats?.reclips ?? 0) + 1;
        originalPost = cached
          ? { ...cached, stats: { ...cached.stats, reclips: nextReclips } }
          : {
              ...reclippedPost,
              id: originalPostId,
              stats: { ...reclippedPost.stats, reclips: (reclippedPost.stats?.reclips ?? 0) + 1 },
            };
      }

      const idx = posts.findIndex((x) => x.id === originalPostId);
      if (idx >= 0) {
        posts[idx] = {
          ...posts[idx],
          stats: { ...posts[idx].stats, reclips: originalPost.stats.reclips },
        };
      }

      return { originalPost: decorateForUser(userId, originalPost), reclippedPost };
    } catch (error: any) {
      throw error;
    }
  }

  await delay(200);

  // Demo / feed-only posts (e.g. mock-scenes-*) are often not in the in-memory `posts`
  // store — resolve + upsert so Scenes reclip works in mock mode.
  let originalPost = posts.find((x) => x.id === originalPostId) ?? null;
  if (!originalPost) {
    if (String(originalPostId).startsWith('mock-scenes-')) {
      const mock = getMockScenesVideoPosts().find((p) => p.id === originalPostId);
      if (mock) {
        originalPost = { ...mock, stats: { ...mock.stats } };
        posts.push(originalPost);
      }
    }
  }
  if (!originalPost) {
    const resolved = await getPostById(originalPostId, userId);
    if (resolved) {
      originalPost = { ...resolved, stats: { ...resolved.stats } };
      if (!posts.find((x) => x.id === originalPostId)) {
        posts.push(originalPost);
      } else {
        originalPost = posts.find((x) => x.id === originalPostId)!;
      }
    }
  }
  if (!originalPost) {
    console.error('Original post not found for reclipPost (mock):', originalPostId);
    throw new Error(`Original post with id ${originalPostId} not found`);
  }

  // Prevent users from reclipping their own posts (case-insensitive)
  const norm = (h?: string) => String(h || '').trim().toLowerCase();
  if (norm(originalPost.userHandle) === norm(userHandle)) {
    console.log('Cannot reclip your own post:', originalPostId);
    throw new Error('Cannot reclip your own post');
  }

  // Check if user has already reclipped this post
  const s = getState(userId);
  if (s.reclips[originalPostId]) {
    console.log('User has already reclipped this post:', originalPostId);
    return { originalPost: decorateForUser(userId, originalPost), reclippedPost: null };
  }

  // Track that user has reclipped this post
  s.reclips[originalPostId] = true;

  // Increment reclip count on original post
  originalPost.stats.reclips += 1;

  // Create a new reclipped post
  const reclippedPost: Post = {
    ...originalPost,
    id: `reclip-${userId}-${originalPostId}-${Date.now()}`,
    userHandle: userHandle,
    originalUserHandle: originalPost.userHandle,
    isReclipped: true,
    originalPostId: originalPostId,
    reclippedBy: userId,
    isBookmarked: false,
    isFollowing: false,
    userLiked: false,
    userReclipped: false,
    stats: { ...originalPost.stats }
  };

  posts.push(reclippedPost);
  savePostsToStorage(posts);

  return {
    originalPost: decorateForUser(userId, originalPost),
    reclippedPost: decorateForUser(userId, reclippedPost)
  };
}

export async function unreclipPost(
  userId: string,
  originalPostId: string,
  userHandle: string,
): Promise<{ originalPost: Post }> {
  const useLaravelAPI =
    isLaravelApiEnabled() &&
    !String(originalPostId).startsWith('mock-scenes-') &&
    !isMockPostId(originalPostId);

  if (useLaravelAPI) {
    const response = await apiClient.unreclipPost(originalPostId);
    const s = getState(userId);
    delete s.reclips[originalPostId];
    const originalRaw = response?.original_post ?? response?.originalPost ?? response;
    const originalPost = transformLaravelPost(originalRaw);
    const idx = posts.findIndex((x) => String(x.id) === String(originalPostId));
    if (idx >= 0) {
      posts[idx] = {
        ...posts[idx],
        stats: {
          ...posts[idx].stats,
          reclips: originalPost.stats?.reclips ?? Math.max(0, (posts[idx].stats?.reclips ?? 1) - 1),
        },
      };
    }
    posts = posts.filter(
      (p) =>
        !(
          p.isReclipped &&
          String(p.originalPostId) === String(originalPostId) &&
          String(p.userHandle || '').toLowerCase() === String(userHandle || '').toLowerCase()
        ),
    );
    savePostsToStorage(posts);
    return { originalPost: decorateForUser(userId, { ...originalPost, userReclipped: false }) };
  }

  await delay(200);
  const originalPost = posts.find((x) => String(x.id) === String(originalPostId));
  if (!originalPost) {
    throw new Error(`Original post with id ${originalPostId} not found`);
  }
  const norm = (h?: string) => String(h || '').trim().toLowerCase();
  if (norm(originalPost.userHandle) === norm(userHandle)) {
    throw new Error('Cannot reclip your own post');
  }
  const s = getState(userId);
  if (s.reclips[originalPostId]) {
    delete s.reclips[originalPostId];
    originalPost.stats.reclips = Math.max(0, (originalPost.stats.reclips || 0) - 1);
  }
  posts = posts.filter(
    (p) =>
      !(
        p.isReclipped &&
        String(p.originalPostId) === String(originalPostId) &&
        String(p.userHandle || '').toLowerCase() === String(userHandle || '').toLowerCase()
      ),
  );
  savePostsToStorage(posts);
  return { originalPost: decorateForUser(userId, originalPost) };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Comment API functions (without replies)
// Optional userId: when provided and we fetch from Laravel, we get user_liked etc. and decorate.
export async function getPostById(postId: string, userId?: string): Promise<Post | null> {
  await delay(0);
  if (isDeletedPostId(postId)) return null;
  const local = posts.find(p => p.id === postId);
  if (local) {
    const boostLabels = await getAllActiveBoostLabels().catch(() => new Map<string, BoostFeedType>());
    const feedType = boostLabels.get(String(local.id));
    const stamped = feedType || local.isBoosted
      ? { ...local, isBoosted: true as const, boostFeedType: local.boostFeedType ?? feedType ?? 'regional' }
      : local;
    return userId ? decorateForUser(userId, stamped) : stamped;
  }

  // Frontend-only mock posts (mock-scenes-*, Ava demo, etc.) – resolve locally, never call Laravel (API expects UUID)
  if (postId.startsWith('mock-scenes-')) {
    const mockPosts = getMockScenesVideoPosts();
    const mock = mockPosts.find(p => p.id === postId);
    if (mock) return userId ? decorateForUser(userId, mock) : mock;
    return null;
  }

  if (isMockPostId(postId)) {
    if (postId === 'ava-normal-ireland-demo' || postId.startsWith('ava-normal-')) {
      const avaPost = getAvaNormalPost();
      if (!posts.find((p) => p.id === avaPost.id)) {
        posts.push(avaPost);
      }
      return userId ? decorateForUser(userId, avaPost) : avaPost;
    }
    if (postId === 'ava-boosted-discover-demo' || postId.startsWith('ava-boosted-demo-')) {
      const boosted = getAvaBoostedPost();
      if (!posts.find((p) => p.id === boosted.id)) {
        posts.push(boosted);
      }
      return userId ? decorateForUser(userId, boosted) : boosted;
    }
    return null;
  }

  // Laravel post ID must be a UUID – don't call API for non-UUID IDs (avoids 400 Bad Request)
  if (!UUID_REGEX.test(postId)) return null;

  const useLaravelAPI = isLaravelApiEnabled();
  if (!useLaravelAPI) return null;

  try {
    const uuidLike = typeof userId === 'string' && UUID_REGEX.test(userId);
    const response = await apiClient.fetchPost(postId, uuidLike ? userId : undefined);
    const transformed = transformLaravelPost(response);
    const boostLabels = await getAllActiveBoostLabels().catch(() => new Map<string, BoostFeedType>());
    const feedType = boostLabels.get(String(transformed.id));
    const stamped = feedType || transformed.isBoosted
      ? { ...transformed, isBoosted: true as const, boostFeedType: transformed.boostFeedType ?? feedType ?? 'regional' }
      : transformed;
    if (!posts.find(p => p.id === stamped.id)) {
      posts.push(stamped);
    }
    if (userId) {
      return decorateForUser(userId, stamped);
    }
    markPendingCreatedPost(stamped);
    return stamped;
  } catch (e: any) {
    if (e?.status !== 404 && e?.message && !e.message.includes('404')) {
      console.warn('getPostById API fallback failed:', postId, e);
    }
    return null;
  }
}

export async function getPublicPostByToken(token: string): Promise<Post | null> {
  await delay(0);
  if (!token) return null;

  const mockMatch = posts.find((p) => p.publicShareToken === token);
  const useLaravelAPI = isLaravelApiEnabled();
  if (!useLaravelAPI) return mockMatch ?? null;

  try {
    const response = await apiClient.fetchPublicPostByToken(token);
    const transformed = transformLaravelPost(response);
    if (!posts.find(p => p.id === transformed.id)) {
      posts.push(transformed);
    }
    return transformed;
  } catch (e: any) {
    if (e?.status !== 404 && e?.message && !e.message.includes('404')) {
      console.warn('getPublicPostByToken failed:', token, e);
    }
    return mockMatch ?? null;
  }
}

/** Resolve a shared link by public token or post id (used by web + native public post screens). */
export async function loadSharedPost(options: {
  token?: string;
  postId?: string;
  userId?: string;
}): Promise<Post | null> {
  const { token, postId, userId } = options;
  if (token) return getPublicPostByToken(token);
  if (postId) return getPostById(postId, userId);
  return null;
}

export async function regeneratePublicShareToken(postId: string): Promise<{ token: string; url: string } | null> {
  const useLaravelAPI = isLaravelApiEnabled();
  if (!useLaravelAPI || !postId) return null;
  try {
    const response = await apiClient.regeneratePostShareToken(postId);
    const token = response?.public_share_token || response?.publicShareToken;
    const url = response?.public_share_url || response?.publicShareUrl;
    if (!token || !url) return null;
    const existing = posts.find((p) => String(p.id) === String(postId));
    if (existing) {
      existing.publicShareToken = token;
    }
    return { token, url };
  } catch (error) {
    console.warn('regeneratePublicShareToken failed:', postId, error);
    return null;
  }
}

export async function fetchComments(postId: string): Promise<Comment[]> {
  const resolvedPostId = resolveCommentsPostId(postId);
  if (shouldUseLivePostApi(resolvedPostId)) {
    const response = await apiClient.fetchComments(postId);
    const rows = Array.isArray(response) ? response : Array.isArray(response?.items) ? response.items : [];
    return rows.map(mapLaravelCommentToComment);
  }
  await delay(200);
  return listTopLevelCommentsForPost(postId);
}

export type CommentsPage = {
  items: Comment[];
  nextCursor: string | null;
  hasMore: boolean;
  /** Full comment total for this post id, including replies. Matches the footer. */
  commentsCount?: number;
};

/** The id the footer counter is stored on. Never a parent, reel, or original-post id. */
export function commentThreadPostId(
  postOrId: string | number | { id?: string | number | null } | null | undefined,
): string {
  if (postOrId == null) return '';
  if (typeof postOrId === 'string' || typeof postOrId === 'number') return String(postOrId);
  return String(postOrId.id ?? '');
}

function bumpCachedCommentCount(postId: string, delta: number): void {
  const id = String(postId);
  for (const post of posts) {
    if (String(post.id) !== id || !post.stats) continue;
    const next = Math.max(0, (Number(post.stats.comments) || 0) + delta);
    post.stats.comments = next;
    post.comments_count = next;
  }
}

export type HiddenCommentReviewItem = {
  id: string;
  postId: string;
  userHandle: string;
  text: string;
  createdAt: number;
  moderationReason?: string;
  isReply?: boolean;
  parentId?: string;
};

function readIsCreator(raw: any): boolean | undefined {
  const value = raw?.is_creator ?? raw?.isCreator;
  if (value === undefined || value === null) return undefined;
  return Boolean(value);
}

/** True when this comment or reply was written by the post author. */
export function commentWrittenByPostAuthor(
  comment: { isCreator?: boolean; userHandle?: string },
  postAuthorHandle?: string,
): boolean {
  if (comment.isCreator === true) return true;
  if (comment.isCreator === false) return false;
  const left = String(comment.userHandle || '').replace(/^@/, '').trim().toLowerCase();
  const right = String(postAuthorHandle || '').replace(/^@/, '').trim().toLowerCase();
  return left !== '' && left === right;
}

function commentAvatarFromRaw(raw: any): string | undefined {
  const url =
    raw?.avatar_url ||
    raw?.avatarUrl ||
    raw?.user?.avatar_url ||
    raw?.user?.avatarUrl;
  return typeof url === 'string' && url.trim() ? url.trim() : undefined;
}

function mapLaravelCommentToComment(raw: any): Comment {
  const mappedReplies: Comment[] = Array.isArray(raw?.replies)
    ? raw.replies.map((r: any) => {
        const replyHandle = r.user_handle || r.userHandle || r.user?.handle || '';
        const replyAvatar = commentAvatarFromRaw(r);
        if (replyHandle && replyAvatar) setAvatarForHandle(replyHandle, replyAvatar);
        return {
        id: r.id,
        postId: r.post_id || r.postId || raw.post_id || raw.postId || '',
        userHandle: replyHandle,
        avatarUrl: replyAvatar,
        text: r.text_content || r.text || '',
        createdAt: (() => {
          const ts = r.created_at || r.createdAt;
          const val = ts ? new Date(ts).getTime() : Date.now();
          return Number.isFinite(val) ? val : Date.now();
        })(),
        likes: Number(r.likes_count ?? r.likes ?? 0) || 0,
        userLiked: !!(r.user_liked ?? r.userLiked),
        isCreator: readIsCreator(r),
        parentId: r.parent_id || r.parentId || raw.id,
      };
      })
    : [];

  const handle = raw.user_handle || raw.userHandle || raw.user?.handle || '';
  const avatarUrl = commentAvatarFromRaw(raw);
  if (handle && avatarUrl) setAvatarForHandle(handle, avatarUrl);

  return {
    id: raw.id,
    postId: raw.post_id || raw.postId || '',
    userHandle: handle,
    avatarUrl,
    text: raw.text_content || raw.text || '',
    createdAt: (() => {
      const ts = raw.created_at || raw.createdAt;
      const val = ts ? new Date(ts).getTime() : Date.now();
      return Number.isFinite(val) ? val : Date.now();
    })(),
    likes: Number(raw.likes_count ?? raw.likes ?? 0) || 0,
    userLiked: !!(raw.user_liked ?? raw.userLiked),
    isCreator: readIsCreator(raw),
    replies: mappedReplies,
    replyCount: Number(raw.replies_count ?? raw.replyCount ?? mappedReplies.length) || 0,
  };
}

export async function fetchCommentsPage(
  postId: string,
  cursor: string | null = null,
  limit: number = 30,
  repliesLimit: number = 5,
  userId?: string,
): Promise<CommentsPage> {
  const resolvedPostId = resolveCommentsPostId(postId);
  // Demo / seed posts (e.g. Ava@galway) are not in Laravel — always use in-memory comments.
  if (isFrontendOnlyPostId(resolvedPostId)) {
    const all = await fetchComments(resolvedPostId);
    if (!cursor) {
      const slice = all.slice(0, limit);
      const hasMore = all.length > limit;
      return {
        items: slice,
        nextCursor: hasMore ? 'mock:1' : null,
        hasMore,
      };
    }
    return { items: [], nextCursor: null, hasMore: false };
  }

  const useLaravelAPI = isLaravelApiEnabled();
  if (useLaravelAPI) {
    const threadId = resolvedPostId;
    try {
      const response = await apiClient.fetchCommentsPage(threadId, cursor, limit, userId, repliesLimit);
      const itemsRaw = Array.isArray(response?.items)
        ? response.items
        : Array.isArray(response)
          ? response
          : [];
      const commentsCount = Number(response?.commentsCount);
      const knownCount = Number.isFinite(commentsCount) ? commentsCount : undefined;
      if (itemsRaw.length === 0 && (knownCount ?? 0) > 0) {
        console.warn('[comments] empty list while comments_count > 0', {
          route: `/comments/post/${threadId}`,
          query: {
            postId: threadId,
            cursor,
            limit,
            repliesLimit,
            userId: userId || null,
            paged: true,
          },
          commentsCount: knownCount,
        });
      }
      const mapped = itemsRaw.map(mapLaravelCommentToComment);
      return {
        items: cursor ? mapped : mergePostedComments(threadId, mapped),
        nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null,
        hasMore: !!response?.hasMore,
        commentsCount: knownCount,
      };
    } catch (error: any) {
      if (error?.name !== 'ConnectionRefused' && !error?.message?.includes('CONNECTION_REFUSED')) {
        console.warn('fetchCommentsPage API failed:', error);
      }
      const remembered = mergePostedComments(threadId, listTopLevelCommentsForPost(threadId));
      return { items: remembered, nextCursor: null, hasMore: false };
    }
  }

  const all = await fetchComments(postId);
  if (!cursor) {
    const slice = all.slice(0, limit);
    const hasMore = all.length > limit;
    return {
      items: slice,
      nextCursor: hasMore ? 'mock:1' : null,
      hasMore,
    };
  }
  return { items: [], nextCursor: null, hasMore: false };
}

export function mapLaravelProfilePosts(raw: unknown): Post[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item: any) => {
      try {
        if (item && typeof item.userHandle === 'string' && item.userHandle.trim() && item.stats) {
          return item as Post;
        }
        return transformLaravelPost(item);
      } catch (err) {
        console.warn('[mapLaravelProfilePosts] skip malformed post', item?.id, err);
        return null;
      }
    })
    .filter((x: Post | null): x is Post => x !== null);
}

export async function fetchPostsByUser(
  userHandle: string,
  limit = 30,
  viewerUserId?: string,
  tab: string = 'all',
): Promise<Post[]> {
  // Live mode: profile grid comes from Laravel GET /users/{handle|id}/posts?tab=all|videos|photos|text|reclips
  if (!isMockMode()) {
    try {
      const identifier = String(userHandle || '').trim();
      console.log('[fetchPostsByUser] live fetch', { identifier, limit, tab, viewerUserId });
      const payload = await apiClient.fetchUserPosts(identifier, {
        viewerId: viewerUserId,
        postsLimit: limit,
        tab: tab || 'all',
      });
      const transformed = mapLaravelProfilePosts(payload?.posts).filter(
        (p) => !isDeletedPostId(p.id),
      );
      console.log('[fetchPostsByUser] live ok', {
        handle: payload?.handle || identifier,
        posts_count: payload?.posts_count ?? payload?.postsCount,
        items: transformed.length,
      });

      try {
        for (const p of transformed) {
          if (isDeletedPostId(p.id)) continue;
          const idx = posts.findIndex((existing) => String(existing.id) === String(p.id));
          if (idx >= 0) {
            const prev = posts[idx];
            posts[idx] = {
              ...prev,
              ...p,
              stats: mergeEngagementStats(p.stats, prev.stats),
              userLiked: p.userLiked === true || prev.userLiked === true,
              isFollowing:
                p.followStateFromApi === undefined && prev.isFollowing === true
                  ? true
                  : p.isFollowing,
              originalAuthorIsFollowing:
                p.originalAuthorFollowStateFromApi === undefined && prev.originalAuthorIsFollowing === true
                  ? true
                  : p.originalAuthorIsFollowing,
            };
          } else posts.unshift(p);
        }
        if (transformed.length > 0) savePostsToStorage(posts);
      } catch {
        /* ignore cache sync */
      }

      const uid = viewerUserId || 'me';
      syncLocalLikesFromApi(uid, transformed, { allowUnlike: Boolean(viewerUserId) });
      const boostLabels = await getAllActiveBoostLabels().catch(() => new Map<string, BoostFeedType>());
      return transformed.slice(0, limit).map((p) => {
        const cached = posts.find((existing) => String(existing.id) === String(p.id));
        const feedType = boostLabels.get(String(p.id));
        const decorated = decorateForUser(uid, {
          ...p,
          stats: mergeEngagementStats(p.stats, cached?.stats),
          userLiked: p.userLiked === true || cached?.userLiked === true,
        });
        if (!feedType && !decorated.isBoosted && !cached?.isBoosted) return decorated;
        return {
          ...decorated,
          isBoosted: true,
          boostFeedType: decorated.boostFeedType ?? cached?.boostFeedType ?? feedType ?? 'regional',
        };
      });
    } catch (error: any) {
      console.error('[fetchPostsByUser] live error', {
        name: error?.name,
        message: error?.message,
        status: error?.status,
        response: error?.response,
      });
      throw error;
    }
  }

  await delay(150);

  // Keep in-memory list synchronized with persisted user-created posts so profile/my feed
  // can always see newly created posts even after route transitions on mobile browsers.
  try {
    const persisted = getPostsFromStorage().filter(p => !isMockPostId(p.id) && !isDeletedPostId(p.id));
    if (persisted.length > 0) {
      const byId = new Map<string, Post>();
      for (const p of posts) byId.set(String(p.id), p);
      for (const p of persisted) {
        if (!byId.has(String(p.id))) {
          posts.unshift(p);
          byId.set(String(p.id), p);
        }
      }
    }
  } catch {
    // Ignore storage sync errors and proceed with in-memory posts.
  }
  const handle = userHandle.trim().toLowerCase();
  const tabKey = String(tab || 'all').trim().toLowerCase();
  const filtered = posts.filter((p) => {
    if (isDeletedPostId(p.id)) return false;
    if (tabKey === 'reclips') {
      return p.isReclipped === true && p.userHandle.toLowerCase() === handle;
    }
    return p.userHandle.toLowerCase() === handle && p.isReclipped !== true;
  });
  // newest first (ids include timestamp; also fallback to original order)
  const sorted = filtered.slice().reverse();
  return sorted.slice(0, limit);
}

/** Profile Reclips grid: GET /users/{handle|id}/posts?tab=reclips */
export async function fetchUserReclipsPage(
  userHandle: string,
  limit = 30,
  viewerUserId?: string,
  cursor?: string | number | null,
): Promise<{ posts: Post[]; nextCursor: string | null; hasMore: boolean }> {
  if (!isMockMode()) {
    const identifier = String(userHandle || '').trim();
    const payload = await apiClient.fetchUserPosts(identifier, {
      viewerId: viewerUserId,
      postsLimit: limit,
      postsCursor: cursor,
      tab: 'reclips',
    });
    const transformed = mapLaravelProfilePosts(payload?.posts).filter(
      (p) => !isDeletedPostId(p.id),
    );
    return {
      posts: transformed.slice(0, limit),
      nextCursor: payload?.postsNextCursor ? String(payload.postsNextCursor) : null,
      hasMore: Boolean(payload?.postsHasMore),
    };
  }

  const postsForTab = await fetchPostsByUser(userHandle, limit, viewerUserId, 'reclips');
  return { posts: postsForTab, nextCursor: null, hasMore: false };
}

export async function addComment(postId: string, userHandle: string, text: string): Promise<Comment> {
  const resolvedPostId = resolveCommentsPostId(postId);

  if (shouldUseLivePostApi(resolvedPostId)) {
    const response = await apiClient.addComment(resolvedPostId, text);
    bumpCachedCommentCount(String(response?.post_id || response?.postId || resolvedPostId), 1);
    const moderation = evaluateCommentModeration(response?.text || response?.text_content || text);
    const rawTs = response?.created_at || response?.createdAt;
    const createdAtMs = rawTs ? new Date(rawTs).getTime() : Date.now();
    const savedHandle = response.user_handle || response.userHandle || userHandle;
    const savedAvatar = commentAvatarFromRaw(response);
    if (savedHandle && savedAvatar) setAvatarForHandle(savedHandle, savedAvatar);
    const saved: Comment = {
      id: response.id,
      postId: response.post_id || response.postId || resolvedPostId,
      userHandle: savedHandle,
      avatarUrl: savedAvatar,
      text: response.text || response.text_content || text,
      userLiked: false,
      createdAt: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
      likes: response.likes_count || response.likes || 0,
      isCreator: readIsCreator(response),
      moderationState: moderation.level === 'hide' ? 'hidden_by_filter' : 'visible',
      moderationReason: moderation.matched[0]
    };
    rememberPostedComment(saved.postId, saved);
    return saved;
  }

  // Mock implementation (fallback)
  await delay(300);
  console.log('addComment called:', { postId, userHandle, text, postsCount: posts.length });
  const moderation = evaluateCommentModeration(text);

  const comment: Comment = {
    id: randomUUID(),
    postId: resolvedPostId,
    userHandle,
    text,
    createdAt: Date.now(),
    likes: 0,
    userLiked: false,
    moderationState: moderation.level === 'hide' ? 'hidden_by_filter' : 'visible',
    moderationReason: moderation.matched[0],
  };
  comments.push(comment);
  rememberPostedComment(resolvedPostId, comment);

  // Update post comment count
  let post =
    posts.find((p) => p.id === postId) ||
    posts.find((p) => p.id === resolvedPostId);
  if (!post && (resolvedPostId === 'ava-normal-ireland-demo' || resolvedPostId.startsWith('ava-normal-'))) {
    const avaPost = getAvaNormalPost();
    if (!posts.find((p) => p.id === avaPost.id)) posts.push(avaPost);
    post = avaPost;
  } else if (!post && (resolvedPostId === 'ava-boosted-discover-demo' || resolvedPostId.startsWith('ava-boosted-demo-'))) {
    const boostedPost = getAvaBoostedPost();
    if (!posts.find((p) => p.id === boostedPost.id)) posts.push(boostedPost);
    post = boostedPost;
  }
  console.log('Post lookup result:', {
    postId,
    found: !!post,
    postUserHandle: post?.userHandle,
    commenterHandle: userHandle,
    isOwnPost: post?.userHandle === userHandle
  });

  if (post) {
    if (resolvedPostId === 'ava-normal-ireland-demo') {
      for (const p of posts) {
        if (p.id === resolvedPostId || String(p.id).startsWith('ava-normal-')) {
          p.stats.comments += 1;
        }
      }
    } else if (resolvedPostId === 'ava-boosted-discover-demo') {
      for (const p of posts) {
        if (p.id === resolvedPostId || String(p.id).startsWith('ava-boosted-demo-')) {
          p.stats.comments += 1;
        }
      }
    } else {
      post.stats.comments += 1;
    }

    // Notify post owner in Inbox → Notifs (not Messages / DM).
    // Skip for frontend-only demo posts and own posts.
    if (post.userHandle !== userHandle && !isFrontendOnlyPostId(resolvedPostId)) {
      try {
        const { createNotification } = await import('./notifications');
        await createNotification({
          type: 'comment',
          fromHandle: userHandle,
          toHandle: post.userHandle,
          message: text,
          postId: resolvedPostId,
          commentId: comment.id,
        });
      } catch (error) {
        console.error('Failed to create comment notification:', error);
      }
    }
  } else {
    console.warn('Post not found for comment:', postId, 'Available post IDs:', posts.map(p => p.id).slice(0, 5));
  }

  return comment;
}

export async function toggleCommentLike(commentId: string, current?: Comment): Promise<Comment> {
  // Laravel-backed comments never live in the in-memory `comments` array, so the
  // old lookup threw "Comment not found" for every real comment. Callers pass the
  // comment they are toggling so we can both target the API and rebuild the row.
  const base = current ?? comments.find(c => c.id === commentId);
  const useLive =
    !!base &&
    !String(commentId).startsWith('temp') &&
    shouldUseLivePostApi(resolveCommentsPostId(base.postId));

  if (useLive) {
    const result = await apiClient.toggleCommentLike(commentId);
    const liked = !!(result?.liked ?? result?.user_liked);
    const priorLikes = typeof base!.likes === 'number' ? base!.likes : 0;
    const delta = (liked ? 1 : 0) - (base!.userLiked ? 1 : 0);
    const next: Comment = {
      ...base!,
      userLiked: liked,
      likes: Math.max(0, priorLikes + delta),
    };
    // Keep any in-memory mirror consistent for mock/fallback readers.
    const mirror = comments.find(c => c.id === commentId);
    if (mirror && mirror !== next) {
      mirror.userLiked = liked;
      mirror.likes = next.likes;
    }
    return next;
  }

  await delay(100);
  const comment = comments.find(c => c.id === commentId) ?? base;
  if (!comment) {
    throw new Error('Comment not found');
  }

  // Toggle the like state
  comment.userLiked = !comment.userLiked;
  comment.likes = (comment.likes || 0) + (comment.userLiked ? 1 : -1);

  return comment;
}

export async function toggleReplyLike(
  parentCommentId: string,
  replyId: string,
  parent?: Comment,
): Promise<Comment> {
  const baseParent = parent ?? comments.find(c => c.id === parentCommentId);
  const baseReply = baseParent?.replies?.find(r => r.id === replyId);
  const useLive =
    !!baseParent &&
    !!baseReply &&
    !String(replyId).startsWith('temp') &&
    shouldUseLivePostApi(resolveCommentsPostId(baseParent.postId));

  if (useLive) {
    // Replies share the comments table + `/{id}/like` endpoint on the backend.
    const result = await apiClient.toggleCommentLike(replyId);
    const liked = !!(result?.liked ?? result?.user_liked);
    const priorLikes = typeof baseReply!.likes === 'number' ? baseReply!.likes : 0;
    const delta = (liked ? 1 : 0) - (baseReply!.userLiked ? 1 : 0);
    const updatedReply: Comment = {
      ...baseReply!,
      userLiked: liked,
      likes: Math.max(0, priorLikes + delta),
    };
    return {
      ...baseParent!,
      replies: (baseParent!.replies || []).map(r => (r.id === replyId ? updatedReply : r)),
    };
  }

  await delay(100);
  const parentComment = comments.find(c => c.id === parentCommentId) ?? baseParent;
  if (!parentComment || !parentComment.replies) {
    throw new Error('Parent comment or replies not found');
  }

  const reply = parentComment.replies.find(r => r.id === replyId);
  if (!reply) {
    throw new Error('Reply not found');
  }

  // Ensure likes is a number (in case API or old data omitted it)
  const currentLikes = typeof reply.likes === 'number' ? reply.likes : 0;
  reply.userLiked = !reply.userLiked;
  reply.likes = currentLikes + (reply.userLiked ? 1 : -1);

  return parentComment;
}

export async function addReply(postId: string, parentId: string, userHandle: string, text: string): Promise<Comment> {
  const resolvedPostId = resolveCommentsPostId(postId);
  if (shouldUseLivePostApi(resolvedPostId)) {
    const response = await apiClient.addReply(parentId, text);
    const savedPostId = String(response?.post_id || response?.postId || resolvedPostId);
    bumpCachedCommentCount(savedPostId, 1);
    const moderation = evaluateCommentModeration(response?.text || response?.text_content || text);
    const savedReplyHandle = response.user_handle || response.userHandle || userHandle;
    const savedReplyAvatar = commentAvatarFromRaw(response);
    if (savedReplyHandle && savedReplyAvatar) setAvatarForHandle(savedReplyHandle, savedReplyAvatar);
    const savedReply: Comment = {
      id: response.id,
      postId: savedPostId,
      userHandle: savedReplyHandle,
      avatarUrl: savedReplyAvatar,
      text: response.text || response.text_content || text,
      userLiked: false,
      createdAt: (() => {
        const val = new Date(response.created_at || response.createdAt || Date.now()).getTime();
        return Number.isFinite(val) ? val : Date.now();
      })(),
      likes: Number(response.likes_count || response.likes || 0) || 0,
      isCreator: readIsCreator(response),
      parentId: response.parent_id || response.parentId || parentId,
      moderationState: moderation.level === 'hide' ? 'hidden_by_filter' : 'visible',
      moderationReason: moderation.matched[0],
    };
    rememberPostedReply(savedPostId, String(savedReply.parentId || parentId), savedReply);
    return savedReply;
  }

  await delay(300);
  const moderation = evaluateCommentModeration(text);
  const reply: Comment = {
    id: randomUUID(),
    postId,
    userHandle,
    text,
    createdAt: Date.now(),
    likes: 0,
    userLiked: false,
    parentId,
    moderationState: moderation.level === 'hide' ? 'hidden_by_filter' : 'visible',
    moderationReason: moderation.matched[0],
  };

  // Add reply to the parent comment
  const parentComment = comments.find(c => c.id === parentId);
  if (parentComment) {
    if (!parentComment.replies) {
      parentComment.replies = [];
    }
    parentComment.replies.push(reply);
    parentComment.replyCount = (parentComment.replyCount || 0) + 1;
    bumpCachedCommentCount(resolvedPostId, 1);

    // Instagram-style: reply-to-comment → Activity/Notifs for the parent author (not a DM).
    const parentAuthor = String(parentComment.userHandle || '').trim();
    if (parentAuthor && parentAuthor.toLowerCase() !== String(userHandle || '').trim().toLowerCase()) {
      try {
        const { createNotification } = await import('./notifications');
        await createNotification({
          type: 'reply',
          fromHandle: userHandle,
          toHandle: parentAuthor,
          message: text,
          postId,
          commentId: reply.id,
        });
      } catch (error) {
        console.error('Failed to create comment-reply notification:', error);
      }
    }
  }

  return reply;
}

export async function fetchHiddenCommentsForOwner(ownerHandle: string): Promise<HiddenCommentReviewItem[]> {
  await delay(80);
  const normalizedOwner = String(ownerHandle || '').trim().toLowerCase();
  if (!normalizedOwner) return [];
  const ownerPostIds = new Set(
    posts
      .filter((p) => String(p.userHandle || '').trim().toLowerCase() === normalizedOwner)
      .map((p) => String(p.id))
  );
  if (ownerPostIds.size === 0) return [];

  const out: HiddenCommentReviewItem[] = [];
  for (const comment of comments) {
    if (!ownerPostIds.has(String(comment.postId))) continue;
    if (comment.moderationState === 'hidden_by_filter') {
      out.push({
        id: comment.id,
        postId: comment.postId,
        userHandle: comment.userHandle,
        text: comment.text,
        createdAt: comment.createdAt,
        moderationReason: comment.moderationReason,
        isReply: false,
      });
    }
    for (const reply of comment.replies || []) {
      if (reply.moderationState !== 'hidden_by_filter') continue;
      out.push({
        id: reply.id,
        postId: reply.postId,
        userHandle: reply.userHandle,
        text: reply.text,
        createdAt: reply.createdAt,
        moderationReason: reply.moderationReason,
        isReply: true,
        parentId: comment.id,
      });
    }
  }

  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function approveHiddenComment(commentId: string): Promise<boolean> {
  await delay(80);
  const target = String(commentId || '').trim();
  if (!target) return false;

  for (const comment of comments) {
    if (comment.id === target) {
      comment.moderationState = 'visible';
      comment.moderationReason = undefined;
      return true;
    }
    for (const reply of comment.replies || []) {
      if (reply.id === target) {
        reply.moderationState = 'visible';
        reply.moderationReason = undefined;
        return true;
      }
    }
  }
  return false;
}

export async function deleteHiddenComment(commentId: string): Promise<boolean> {
  await delay(80);
  const target = String(commentId || '').trim();
  if (!target) return false;

  const topLevelIndex = comments.findIndex((c) => c.id === target);
  if (topLevelIndex >= 0) {
    const targetComment = comments[topLevelIndex];
    comments.splice(topLevelIndex, 1);
    const post = posts.find((p) => String(p.id) === String(targetComment.postId));
    if (post?.stats && typeof post.stats.comments === 'number') {
      post.stats.comments = Math.max(0, post.stats.comments - 1);
    }
    return true;
  }

  for (const parent of comments) {
    const replies = parent.replies || [];
    const replyIndex = replies.findIndex((r) => r.id === target);
    if (replyIndex >= 0) {
      replies.splice(replyIndex, 1);
      parent.replyCount = Math.max(0, (parent.replyCount || 0) - 1);
      return true;
    }
  }

  return false;
}

export async function setCommentModerationState(
  commentId: string,
  state: 'visible' | 'hidden_by_filter',
  reason?: string
): Promise<boolean> {
  await delay(80);
  const target = String(commentId || '').trim();
  if (!target) return false;

  for (const comment of comments) {
    if (comment.id === target) {
      comment.moderationState = state;
      comment.moderationReason = state === 'hidden_by_filter' ? (reason || 'manual_moderation') : undefined;
      return true;
    }
    for (const reply of comment.replies || []) {
      if (reply.id === target) {
        reply.moderationState = state;
        reply.moderationReason = state === 'hidden_by_filter' ? (reason || 'manual_moderation') : undefined;
        return true;
      }
    }
  }
  return false;
}

function findKnownCommentPostId(commentId: string): string | null {
  const target = String(commentId || '').trim();
  const local = comments.find((comment) => String(comment.id) === target);
  if (local?.postId) return String(local.postId);
  for (const comment of comments) {
    const reply = (comment.replies || []).find((row) => String(row.id) === target);
    if (reply?.postId) return String(reply.postId);
  }
  for (const rows of postedCommentsByPost.values()) {
    for (const row of rows) {
      if (String(row.id) === target && row.postId) return String(row.postId);
      const reply = (row.replies || []).find((item) => String(item.id) === target);
      if (reply?.postId) return String(reply.postId);
    }
  }
  return null;
}

export async function deleteCommentById(commentId: string): Promise<boolean> {
  const target = String(commentId || '').trim();
  if (!target) return false;

  const knownPostId = findKnownCommentPostId(target);
  const live =
    !target.startsWith('temp-') &&
    (knownPostId ? shouldUseLivePostApi(knownPostId) : !isMockMode() && !isViteDevMode());

  if (live) {
    try {
      const response = await apiClient.deleteComment(target);
      forgetPostedComment(target);
      const postId = String(response?.postId || response?.post_id || '').trim();
      const commentsCount = Number(response?.commentsCount ?? response?.comments_count);
      if (postId && Number.isFinite(commentsCount)) {
        setCachedCommentCount(postId, commentsCount);
      } else if (postId) {
        bumpCachedCommentCount(postId, -1);
      }
      return response?.deleted !== false;
    } catch (error) {
      console.warn('deleteCommentById API failed:', error);
      return false;
    }
  }

  const ok = await deleteHiddenComment(target);
  if (ok) forgetPostedComment(target);
  return ok;
}

function collectFeedBroadcastRooms(input: {
  placeId?: string;
  location?: string;
  userLocal?: string;
  userRegional?: string;
  userNational?: string;
}): string[] {
  const rooms = new Set<string>();
  const place = (input.placeId || '').trim().toLowerCase();
  if (place) rooms.add(`place:${place}`);
  [input.location, input.userLocal, input.userRegional, input.userNational].forEach((value) => {
    const loc = (value || '').trim().toLowerCase();
    if (loc) rooms.add(`loc:${loc}`);
  });
  return Array.from(rooms);
}

function broadcastNewFeedPost(
  post: Post,
  rooms: {
    placeId?: string;
    location?: string;
    userLocal?: string;
    userRegional?: string;
    userNational?: string;
  },
): void {
  void import('../services/socketio')
    .then(({ emitNewFeedPost }) => {
      emitNewFeedPost(post, collectFeedBroadcastRooms(rooms));
    })
    .catch(() => {
      // Optional realtime channel.
    });
}

export async function createPost(
  userId: string,
  userHandle: string,
  text: string,
  location: string,
  imageUrl?: string,
  mediaType?: 'image' | 'video',
  imageText?: string,
  caption?: string,
  userLocal?: string,
  userRegional?: string,
  userNational?: string,
  stickers?: StickerOverlay[],
  templateId?: string,
  mediaItems?: Array<{ url: string; type: 'image' | 'video' | 'text'; duration?: number; posterUrl?: string; width?: number; height?: number; text?: string; textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string } }>, // Multiple media items for carousel, including text-only clips
  bannerText?: string, // News ticker banner text
  textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string }, // Text style for text-only posts
  taggedUsers?: string[], // Array of user handles tagged in the post
  videoCaptionsEnabled?: boolean, // Whether video captions are enabled
  videoCaptionText?: string, // Caption text to display on video
  subtitlesEnabled?: boolean, // Whether video subtitles are enabled
  subtitleText?: string, // Subtitle text to display on video
  editTimeline?: any, // Edit timeline for hybrid editing pipeline (clips, trims, transitions, etc.)
  musicTrackId?: number, // Library music track ID
  venue?: string, // Venue / place name for metadata carousel
  landmark?: string, // Named landmark (e.g. River Liffey) for carousel + landmark feeds
  socialFormat?: 'youtube_shorts' | 'tiktok' | 'instagram_reels', // Create → Shorts / TikTok / Reels upload flow
  videoFrameMode?: 'crop' | 'fit' | 'original',
  videoPosterUrl?: string,
  placeId?: string,
  latitude?: number,
  longitude?: number,
  /** Intrinsic pixel size of the primary media, from the picker/composer. Forwarded so the
   *  server persists width/height/aspect_ratio and the feed lays the card out on first paint. */
  mediaWidth?: number,
  mediaHeight?: number,
  cardStyle?: import('../utils/textCardStyles').TextCardStyleId,
  scheduledAt?: string,
  linkUrl?: string,
): Promise<Post> {
  const currentUserAccountType = (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('user') : null;
      const parsed = raw ? JSON.parse(raw) : null;
      return normalizeStoredAccountType(parsed?.accountType);
    } catch {
      return undefined;
    }
  })();

  // Live migration: use EXPO_PUBLIC_USE_MOCK (via isMockMode), not the RN localhost gate alone.
  // A dynamic import of ./client on RN can throw LoadBundleFromServerRequestError outside any catch
  // and mark the upload failed — keep the try/catch around the create call.
  if (!isMockMode()) {
    try {
      console.log('[createPost/posts] live create', {
        userHandle,
        mediaType,
        hasMediaUrl: Boolean(imageUrl),
        mediaItems: mediaItems?.length ?? 0,
        location,
      });
      const response = await apiClient.createPost({
        text: text || undefined,
        location: location || undefined,
        placeId: placeId || undefined,
        latitude: typeof latitude === 'number' ? latitude : undefined,
        longitude: typeof longitude === 'number' ? longitude : undefined,
        venue: venue || undefined,
        landmark: landmark || undefined,
        socialFormat: socialFormat || undefined,
        mediaUrl: imageUrl || undefined,
        mediaType: mediaType || undefined,
        width: mediaWidth ?? mediaItems?.[0]?.width,
        height: mediaHeight ?? mediaItems?.[0]?.height,
        videoFrameMode: videoFrameMode || undefined,
        videoPosterUrl: videoPosterUrl || undefined,
        caption: caption || undefined,
        imageText: imageText || undefined,
        bannerText: bannerText || undefined,
        stickers: stickers || undefined,
        templateId: templateId || undefined,
        mediaItems: mediaItems || undefined,
        textStyle: textStyle || undefined,
        card_style: cardStyle || undefined,
        taggedUsers: taggedUsers || undefined,
        videoCaptionsEnabled: videoCaptionsEnabled || undefined,
        videoCaptionText: videoCaptionText || undefined,
        subtitlesEnabled: subtitlesEnabled || undefined,
        subtitleText: subtitleText || undefined,
        editTimeline: editTimeline || undefined,
        musicTrackId: musicTrackId || undefined,
        scheduledAt: scheduledAt || undefined,
        scheduled_at: scheduledAt || undefined,
        linkUrl: linkUrl || undefined,
        link_url: linkUrl || undefined,
      });
      console.log('[createPost/posts] live create ok', {
        id: response?.id,
        user_id: response?.user_id,
        user_handle: response?.user_handle || response?.userHandle,
      });

      // Transform Laravel response using the same helper we use for feeds
      // so media URLs are rewritten correctly for phone (localhost → device IP, etc.)
      let transformed = transformLaravelPost(response);

      // Ensure we preserve/override location from the current user when available,
      // and always keep the venue/landmark that the creator entered so the metadata carousel
      // and feeds can rely on them even if the API omits them.
      const pickNonEmptyString = (...vals: Array<unknown>): string | undefined => {
        for (const v of vals) {
          if (typeof v === 'string') {
            const s = v.trim();
            if (s.length > 0) return s;
          }
        }
        return undefined;
      };

      const normalizedCreatedLocations = resolveAuthorLocations({
        userHandle,
        userLocal: userLocal ?? transformed.userLocal,
        userRegional: userRegional ?? transformed.userRegional,
        userNational: userNational ?? transformed.userNational,
      });

      transformed = {
        ...transformed,
        // Preserve user-entered copy even if API response omits it on create.
        text: pickNonEmptyString(transformed.text, text),
        caption: pickNonEmptyString(transformed.caption, caption, text),
        ...normalizedCreatedLocations,
        userAccountType: transformed.userAccountType ?? currentUserAccountType,
        venue: venue || transformed.venue,
        landmark: landmark || transformed.landmark,
        socialFormat: socialFormat ?? transformed.socialFormat,
        videoFrameMode: videoFrameMode ?? transformed.videoFrameMode ?? 'crop',
        videoPosterUrl: videoPosterUrl ?? transformed.videoPosterUrl,
        mediaItems: transformed.mediaItems ?? mediaItems ?? undefined,
        // Keep the known intrinsic size on the locally-cached post so the just-created card
        // also lays out at its final height without waiting for `onLoad`.
        width: transformed.width ?? mediaWidth ?? mediaItems?.[0]?.width,
        height: transformed.height ?? mediaHeight ?? mediaItems?.[0]?.height,
      };
      (transformed as any).captionText = pickNonEmptyString((transformed as any).captionText, caption, text);

      // Also store newly created posts in the local in-memory array + localStorage
      // so Boost page and mock-mode feeds can see them immediately.
      try {
        posts.unshift(transformed);
        savePostsToStorage(posts);
      } catch (e) {
        console.warn('Failed to cache created post locally:', e);
      }
      // Feed opens after create often race a full refresh — keep a pending copy so
      // /feed can inject the card even when localPostCreated fired off the feed route.
      markPendingCreatedPost(transformed);

      void import('../utils/profilePostNotifyPrefs').then(({ notifySubscribersOfCreatorPost }) =>
        notifySubscribersOfCreatorPost(userHandle, transformed.id),
      );

      void broadcastNewFeedPost(transformed, {
        placeId,
        location,
        userLocal: userLocal ?? transformed.userLocal,
        userRegional: userRegional ?? transformed.userRegional,
        userNational: userNational ?? transformed.userNational,
      });

      return transformed;
    } catch (error: any) {
      const createUrl = `${getApiBaseUrl().replace(/\/$/, '')}/posts`;
      console.error('[createPost/posts] Error creating post via API:', error);
      console.error('[createPost/posts] Error details:', {
        url: createUrl,
        name: error?.name,
        message: error?.message,
        status: error?.status,
        response: error?.response,
      });

      const msg = String(error?.message || '');
      const isConnectionError =
        error?.name === 'ConnectionRefused' ||
        error?.name === 'LoadBundleFromServerRequestError' ||
        msg.includes('CONNECTION_REFUSED') ||
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        msg.includes('Could not load bundle') ||
        msg.includes('Network request failed') ||
        (error?.name === 'TypeError' && msg.includes('fetch'));

      const isAuthError =
        msg.includes('Authentication required') ||
        msg.includes('Unauthenticated') ||
        error?.status === 401;

      // Live mode: do not silently create a local-only post (profile would stay at 0 Posts).
      if (!isMockMode()) {
        if (isConnectionError) markLaravelUnreachable();
        throw error;
      }

      if (isConnectionError) {
        markLaravelUnreachable();
        console.log('⚠️ API connection failed, using mock fallback for post creation');
        await delay(500);
      } else if (isAuthError) {
        console.log('⚠️ API requires authentication, using mock fallback for post creation');
        await delay(500);
      } else {
        console.error('❌ API error (not connection/auth), falling back to mock createPost:', error);
        await delay(500);
      }
    }
  }

  // Mock create (local-only) — used when API is off or after API failure.
  {
    // Helper function to convert blob URL to data URL for persistence
    async function convertBlobToDataUrl(blobUrl: string): Promise<string> {
      if (!blobUrl.startsWith('blob:')) {
        return blobUrl; // Not a blob URL, return as-is
      }

      try {
        console.log('Converting blob URL to data URL for persistence:', blobUrl.substring(0, 50));
        const response = await fetch(blobUrl);
        const blob = await response.blob();
        const reader = new FileReader();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        console.log('Converted blob URL to data URL', {
          originalSize: blob.size,
          dataUrlSize: dataUrl.length,
          isDataUrl: dataUrl.startsWith('data:')
        });
        return dataUrl;
      } catch (error) {
        console.error('Failed to convert blob URL to data URL:', error);
        // Return a placeholder or the original URL
        return blobUrl; // Fallback to original (will fail later, but at least we tried)
      }
    }

    // Create a lightweight thumbnail data URL from a video blob.
    // This avoids keeping the full video blob around (which expires after refresh),
    // while still letting the UI render an image tile reliably.
    async function extractVideoBlobToThumbnailDataUrl(blobUrl: string): Promise<string | null> {
      if (!blobUrl.startsWith('blob:')) return blobUrl;
      if (typeof document === 'undefined') return null;

      return new Promise<string | null>((resolve) => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.src = blobUrl;

        const cleanup = () => {
          video.pause();
          // Remove listeners
          video.onloadedmetadata = null;
          video.onerror = null;
          video.onseeked = null;
        };

        const finish = (dataUrl: string | null) => {
          cleanup();
          resolve(dataUrl);
        };

        video.onerror = () => finish(null);

        video.onloadedmetadata = () => {
          try {
            const duration = Number(video.duration);
            if (!Number.isFinite(duration) || duration <= 0) {
              return finish(null);
            }
            // Grab an early frame to avoid blank thumbnails.
            const targetTime = Math.min(0.2, Math.max(0, duration - 0.05));
            video.currentTime = targetTime;

            video.onseeked = () => {
              try {
                const vw = video.videoWidth;
                const vh = video.videoHeight;
                if (!vw || !vh) return finish(null);

                // Keep the thumbnail reasonably small for memory.
                const maxDim = 720;
                const scale = Math.min(1, maxDim / Math.max(vw, vh));
                const w = Math.max(1, Math.round(vw * scale));
                const h = Math.max(1, Math.round(vh * scale));

                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) return finish(null);

                ctx.drawImage(video, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
                finish(dataUrl);
              } catch {
                finish(null);
              }
            };
          } catch {
            finish(null);
          }
        };
      });
    }

    // Get location from user data if provided, otherwise infer from handle
    const locationData = resolveAuthorLocations({ userHandle, userLocal, userRegional, userNational });

    const postCreatedAt = Date.now(); // Epoch timestamp in milliseconds

    // Convert blob URLs to data URLs for persistence
    // Only convert if we have a valid blob URL (not empty/undefined)
    // For videos, keep blob URLs as-is (like stories) to avoid memory issues on mobile
    let persistentImageUrl = imageUrl;
    let effectiveMediaType: 'image' | 'video' | undefined = mediaType;
    let effectiveVideoPosterUrl = videoPosterUrl;
    if (imageUrl && imageUrl.trim() !== '' && imageUrl.startsWith('blob:')) {
      // For videos, skip conversion to avoid memory issues on mobile
      if (mediaType === 'video') {
        // Convert video blob -> thumbnail image so the tile grid renders reliably.
        try {
          const thumb = await extractVideoBlobToThumbnailDataUrl(imageUrl);
          if (thumb) {
            persistentImageUrl = thumb;
            effectiveVideoPosterUrl = effectiveVideoPosterUrl || thumb;
            effectiveMediaType = 'image';
          } else {
            // If thumbnail extraction fails, keep blob (may break after refresh).
            persistentImageUrl = imageUrl;
            effectiveMediaType = 'video';
          }
        } catch {
          persistentImageUrl = imageUrl;
          effectiveMediaType = 'video';
        }
      } else {
        // For images, convert to data URL
        try {
          persistentImageUrl = await convertBlobToDataUrl(imageUrl);
        } catch (error) {
          console.error('Failed to convert blob URL, using original:', error);
          persistentImageUrl = imageUrl; // Fallback to original
        }
      }
    }

    // Convert blob URLs in mediaItems to data URLs
    // For videos, keep blob URLs as-is (like stories) to avoid memory issues on mobile
    let persistentMediaItems = mediaItems;
    if (mediaItems && mediaItems.length > 0) {
      persistentMediaItems = await Promise.all(
        mediaItems.map(async (item) => {
          if (item.url && item.url.trim() !== '' && item.url.startsWith('blob:')) {
            // For videos in mock mode: replace with thumbnail image for stable rendering.
            if (item.type === 'video') {
              try {
                const thumb = await extractVideoBlobToThumbnailDataUrl(item.url);
                if (thumb) {
                  if (!effectiveVideoPosterUrl) effectiveVideoPosterUrl = thumb;
                  return { ...item, url: thumb, type: 'image' as const };
                }
              } catch {
                // ignore, fall back to original below
              }
              return item; // If thumbnail fails, fall back to original blob.
            } else {
              // For images and text, convert to data URL
              try {
                const dataUrl = await convertBlobToDataUrl(item.url);
                return { ...item, url: dataUrl };
              } catch (error) {
                console.error('Failed to convert blob URL in mediaItems, using original:', error);
                return item; // Fallback to original
              }
            }
          }
          return item;
        })
      );
    }

    // If mediaItems provided, use that; otherwise fall back to single mediaUrl
    // Only create mediaItems if we have actual media (not for text-only posts)
    const finalMediaItems = persistentMediaItems && persistentMediaItems.length > 0
      ? persistentMediaItems
      : persistentImageUrl && persistentImageUrl.trim() !== ''
        ? [{ url: persistentImageUrl, type: effectiveMediaType || 'image' }]
        : undefined;

    const newPost: Post = {
      id: `${randomUUID()}-${postCreatedAt}`,
      userHandle,
      locationLabel: location || 'Unknown Location',
      venue: venue || undefined,
      landmark: landmark || undefined,
      tags: [],
      // Only set mediaUrl if we have actual media (not empty string for text-only posts)
      mediaUrl: persistentImageUrl && persistentImageUrl.trim() !== '' ? persistentImageUrl : undefined,
      finalVideoUrl: undefined, // Will be set when render job completes
      videoPosterUrl: effectiveVideoPosterUrl || undefined,
      mediaType: effectiveMediaType || undefined, // thumbnail-friendly type in mock mode
      videoFrameMode: videoFrameMode || 'crop',
      mediaItems: finalMediaItems, // New: support multiple media items (with persistent URLs)
      text: text || undefined, // Store the text content
      imageText: imageText || undefined, // Store the image text overlay
      caption: caption || undefined, // Store the caption for image/video posts
      createdAt: postCreatedAt, // Epoch timestamp in milliseconds
      stats: {
        likes: 0,
        views: 0,
        comments: 0,
        shares: 0,
        reclips: 0
      },
      isBookmarked: false,
      isFollowing: false,
      userLiked: false,
      stickers: stickers || undefined, // Store stickers
      templateId: templateId || undefined, // Store template ID
      bannerText: bannerText || undefined, // Store news ticker banner text
      textStyle: textStyle || undefined, // Store text style for text-only posts
      cardStyle: cardStyle || undefined,
      linkUrl: linkUrl || undefined,
      taggedUsers: taggedUsers || undefined, // Store tagged users
      videoCaptionsEnabled: videoCaptionsEnabled || undefined, // Store video captions enabled state
      videoCaptionText: videoCaptionText || undefined, // Store video caption text
      subtitlesEnabled: subtitlesEnabled || undefined, // Store video subtitles enabled state
      subtitleText: subtitleText || undefined, // Store video subtitle text
      socialFormat: socialFormat || undefined,
      userAccountType: currentUserAccountType,
      ...locationData
    };
    (newPost as any).captionText = caption || text || undefined;

    // Add to posts array (at the beginning for newest first)
    posts.unshift(newPost);

    // Save to localStorage for persistence
    savePostsToStorage(posts);

    markPendingCreatedPost(newPost);
    void import('../utils/profilePostNotifyPrefs').then(({ notifySubscribersOfCreatorPost }) =>
        notifySubscribersOfCreatorPost(userHandle, newPost.id),
    );
    const decorated = decorateForUser(userId, newPost);
    broadcastNewFeedPost(decorated, {
      placeId,
      location,
      userLocal: userLocal ?? locationData?.userLocal,
      userRegional: userRegional ?? locationData?.userRegional,
      userNational: userNational ?? locationData?.userNational,
    });
    return decorated;
  }
}

export type SearchResults = {
  locations: string[];
  users: string[];
};

export async function searchPostsAndUsers(query: string): Promise<SearchResults> {
  await delay(150);
  const q = query.trim().toLowerCase();
  if (!q) return { locations: [], users: [] };

  const locSet = new Set<string>();
  const userSet = new Set<string>();

  // Collect from posts
  posts.forEach(p => {
    if (p.locationLabel && p.locationLabel.toLowerCase().includes(q)) {
      locSet.add(p.locationLabel);
    }
    if (p.userHandle.toLowerCase().includes(q)) {
      userSet.add(p.userHandle);
    }
  });

  // Prefix-first sorting
  const sortPref = (a: string, b: string) => {
    const aPrefix = a.toLowerCase().startsWith(q) ? 0 : 1;
    const bPrefix = b.toLowerCase().startsWith(q) ? 0 : 1;
    if (aPrefix !== bPrefix) return aPrefix - bPrefix;
    return a.localeCompare(b);
  };

  const locations = Array.from(locSet).sort(sortPref).slice(0, 10);
  const users = Array.from(userSet).sort(sortPref).slice(0, 10);

  return { locations, users };
}