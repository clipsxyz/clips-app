import type { Post } from '../types';
import type { User } from '../types';
import {
  isFakeMockVideoPosterUrl,
  resolveDemoVideoPosterUri,
} from '../constants/mockFeedVideos';

export const SUGGESTED_FOLLOWER_DISMISSED_KEY = 'clips:suggestedFollowerDismissed';
export const SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY = 'clips:suggestedFollowerHiddenHandles';

/** Minimum posts with image/video required before we show someone in the suggested follower card. */
export const MIN_MEDIA_POSTS_FOR_SUGGESTED_FOLLOWER = 1;

export type SuggestedFollowerPreview = {
  postId: string;
  /** Still frame when available (poster / demo poster). May be an MP4 URL only as last resort. */
  thumbnailUrl: string;
  /** Original video URL when `isVideo` — use for muted strip playback on web. */
  mediaUrl?: string;
  isVideo: boolean;
  views: number;
  /** Gazetteer system-rendered clip with licensed background music baked in. */
  gazetteerMusic: boolean;
};

export type SuggestedFollowerSuggestion = {
  userHandle: string;
  displayName: string;
  avatarUrl?: string;
  contextLabel: string;
  accountType?: 'personal' | 'business' | 'general';
  previews: SuggestedFollowerPreview[];
  /** Licensed bed preview URL for "Sample music" on the card (feed videos stay muted). */
  musicPreviewUrl: string;
  /** Used for follow / optimistic updates. */
  representativePost: Post;
};

const VIDEO_URL_RE = /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i;

function isVideoUrl(url: string): boolean {
  return VIDEO_URL_RE.test(url);
}

function postThumbVisual(p: Post): { url: string; isVideo: boolean; posterUrl?: string } | undefined {
  const items = p.mediaItems?.filter((m) => m.url && m.type !== 'text');
  if (items && items.length > 0) {
    const videoItem =
      items.find((m) => m.type === 'video') || items.find((m) => m.url && isVideoUrl(m.url));
    if (videoItem?.url) {
      return {
        url: videoItem.url,
        isVideo: true,
        posterUrl: videoItem.posterUrl || p.videoPosterUrl || undefined,
      };
    }
    const imgItem = items.find((m) => m.type === 'image');
    if (imgItem?.url) return { url: imgItem.url, isVideo: isVideoUrl(imgItem.url) };
    const first = items[0];
    if (first?.url) {
      return {
        url: first.url,
        isVideo: isVideoUrl(first.url),
        posterUrl: first.posterUrl || p.videoPosterUrl || undefined,
      };
    }
  }
  const url = p.mediaUrl || p.finalVideoUrl;
  if (!url) return undefined;
  const isVideo =
    p.mediaType === 'video' || isVideoUrl(url) || (!!p.finalVideoUrl && url === p.finalVideoUrl);
  return { url, isVideo, posterUrl: p.videoPosterUrl || undefined };
}

/** Featured still or muted clip for a business card. Same choice as the suggested-follower preview. */
export function featuredPreviewFromPost(post: Post): SuggestedFollowerPreview | null {
  const vis = postThumbVisual(post);
  if (!vis) return null;
  const isVideo = vis.isVideo;
  const poster =
    (vis.posterUrl && !isFakeMockVideoPosterUrl(vis.posterUrl) ? vis.posterUrl : undefined) ||
    (isVideo ? resolveDemoVideoPosterUri(vis.url) : undefined);
  return {
    postId: String(post.id),
    thumbnailUrl: poster || vis.url,
    mediaUrl: isVideo ? vis.url : undefined,
    isVideo,
    views: post.stats?.views ?? 0,
    gazetteerMusic: isVideo && postHasGazetteerMusic(post),
  };
}

function normalizeHandle(h: string): string {
  return String(h || '').trim().toLowerCase();
}

function cityTokens(raw: string): string[] {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .split(/[,/·|]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

function cityTokenMatches(token: string, other: string): boolean {
  if (token === other) return true;
  return (
    other.startsWith(`${token} `) ||
    other.endsWith(` ${token}`) ||
    token.startsWith(`${other} `) ||
    token.endsWith(` ${other}`)
  );
}

/** Viewer city and author city name the same place (Lucan / Lucan, or Galway / Galway City). */
function sameCity(viewerCity: string, authorCity: string): boolean {
  const left = cityTokens(viewerCity);
  const right = cityTokens(authorCity);
  if (left.length === 0 || right.length === 0) return false;
  return left.some((token) => right.some((other) => cityTokenMatches(token, other)));
}

/** Same line the suggested-follower card shows, e.g. "Active near Cabra · Dublin". */
export function activityContextLabel(
  user: { local?: string; regional?: string } | null | undefined,
  post: Post,
): string {
  const viewerLocal = (user?.local || '').trim();
  const authorLocal = (post.userLocal || '').trim();
  const regional = (user?.regional || post.userRegional || '').trim();
  if (viewerLocal && authorLocal && sameCity(viewerLocal, authorLocal)) {
    if (regional) return `Active near ${viewerLocal} · ${regional}`;
    return `Near ${viewerLocal}`;
  }
  if (authorLocal && regional) return `Active in ${authorLocal} · ${regional}`;
  if (authorLocal) return `Active in ${authorLocal}`;
  if (regional) return `Trending in ${regional}`;
  return 'Suggested for your feed';
}

/** True when post is a Gazetteer system clip (preview shows licensed music badge). */
export function postHasGazetteerMusic(post: Post): boolean {
  if (post.tags?.includes('gazetteer_suggested')) return true;
  if (post.tags?.includes('gazetteer_music')) return true;
  const withMusic = post as Post & { musicTrackId?: number };
  return Boolean(withMusic.musicTrackId);
}

export function buildSuggestedFollowerFromPosts(
  posts: Post[],
  viewer: User | null | undefined,
  hiddenHandles: Set<string>,
): SuggestedFollowerSuggestion | null {
  if (!viewer) return null;
  const viewerKey = normalizeHandle(viewer.handle);
  const byHandle = new Map<string, Post[]>();

  for (const p of posts) {
    const key = normalizeHandle(p.userHandle);
    if (!key || key === viewerKey) continue;
    if (p.isFollowing) continue;
    if (hiddenHandles.has(key)) continue;
    const list = byHandle.get(key) || [];
    list.push(p);
    byHandle.set(key, list);
  }

  const viewerCity = (viewer.local || '').trim();
  let bestHandle = '';
  let bestPosts: Post[] = [];
  let bestScore = -1;

  for (const [handle, list] of byHandle) {
    const visual = list.filter((p) => postThumbVisual(p));
    if (visual.length < MIN_MEDIA_POSTS_FOR_SUGGESTED_FOLLOWER) continue;
    const views = visual.reduce((sum, p) => sum + (p.stats?.views ?? 0), 0);
    const cityMatch = viewerCity.length > 0 && visual.some((p) => sameCity(viewerCity, p.userLocal || ''));
    // Same city outranks view count, then views and clip count break the tie.
    const score = (cityMatch ? 1_000_000 : 0) + views + visual.length * 10;
    if (score > bestScore) {
      bestScore = score;
      bestHandle = handle;
      bestPosts = visual;
    }
  }

  if (!bestHandle || bestPosts.length < MIN_MEDIA_POSTS_FOR_SUGGESTED_FOLLOWER) return null;

  bestPosts.sort((a, b) => (b.stats?.views ?? 0) - (a.stats?.views ?? 0));
  const rep = bestPosts[0];
  const previews = bestPosts
    .slice(0, 3)
    .map((p) => featuredPreviewFromPost(p))
    .filter((preview): preview is SuggestedFollowerPreview => preview != null);

  return {
    userHandle: rep.userHandle,
    displayName: rep.userHandle,
    avatarUrl: undefined,
    contextLabel: activityContextLabel(viewer, rep),
    accountType: rep.userAccountType,
    previews,
    musicPreviewUrl: '',
    representativePost: rep,
  };
}
