import React from 'react';
import { createPortal } from 'react-dom';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiHome, FiUser, FiUserPlus, FiUserX, FiUserMinus, FiPlayCircle, FiPlusSquare, FiSearch, FiZap, FiThumbsUp, FiMessageSquare, FiShare2, FiMapPin, FiRepeat, FiBookmark, FiEye, FiHeart, FiTrendingUp, FiBarChart2, FiMoreHorizontal, FiList, FiVolume2, FiVolumeX, FiPlus, FiCheck, FiCamera, FiBell, FiBarChart, FiHelpCircle, FiX, FiClock, FiSend, FiChevronDown, FiCompass, FiGlobe, FiNavigation, FiFlag, FiSlash, FiMaximize2, FiRefreshCw } from 'react-icons/fi';
import { IoChatbubblesOutline, IoSparklesOutline } from 'react-icons/io5';
import { GiGreekTemple } from 'react-icons/gi';
import { LuFlame, LuPlus } from 'react-icons/lu';
import { VscLiveShare } from 'react-icons/vsc';
import AddToStorySheet from './components/AddToStorySheet';
import GazetteerMenuSheet from './components/GazetteerMenuSheet';
import ProfileGridTapCard, { type ProfileGridTapOrigin } from './components/ProfileGridTapCard';
import FeedPostNewsTicker from './components/FeedPostNewsTicker';
import FeedTextOnlyCard from './components/FeedTextOnlyCard';
import { DOUBLE_TAP_THRESHOLD, ANIMATION_DURATIONS } from './constants';
import TopBar from './components/TopBar';
import CommentsModal from './components/CommentsModal';
import ShareModal from './components/ShareModal';
import ScenesModal from './components/ScenesModal';
import CreateModal from './components/CreateModal';
import AboutProfileModal from './components/AboutProfileModal';
import InterestsFeedCard from './components/InterestsFeedCard';
import SuggestedFollowerFeedCard from './components/SuggestedFollowerFeedCard';
import { INTERESTS_ONBOARDING_DISMISSED_KEY, MAX_INTEREST_SELECTIONS } from './constants/interestOptions';
import {
  SUGGESTED_FOLLOWER_DISMISSED_KEY,
  SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY,
  buildSuggestedFollowerFromPosts,
  type SuggestedFollowerSuggestion,
} from './utils/suggestedFollowerFeed';
import {
  isStories24AddYoursHandle,
  orderStories24RailItems,
  railCoverFromStories,
  rankStories24RailItems,
  resolveStories24OpenTarget,
  STORIES24_RAIL_MAX_CARDS,
  stories24RailItemIsSeen,
} from './utils/stories24Rail';
import { storyRailLinkLabel } from './utils/storyLinkBrand';
import {
  getFeedNewPostsPollMs,
  getHeaderCountsPollMs,
  getInboxUnreadPollMs,
  getStoriesRailPollMs,
} from './utils/backgroundPollMs';
import TaggedUsersBottomSheet from './components/TaggedUsersBottomSheet';
import TaggedAvatars from './components/TaggedAvatars';
import Avatar from './components/Avatar';
import { useAuth } from './context/Auth';
import { getAvatarForHandle } from './api/users';
import VerifiedBadge from './components/VerifiedBadge';
import { useOnline } from './hooks/useOnline';
import { getUnreadTotal, appendMessage, blockUser } from './api/messages';
import { getUnreadNotificationCount } from './api/notifications';
import { inboxBadgeFromEventPayload, inboxBadgeTotal, loadInboxUnreadParts } from './utils/inboxUnread';
import { getStoryInsightsForUser } from './api/stories';
import { PLACE_SEARCH_DEBOUNCE_MS, PLACE_SEARCH_MIN_CHARS, searchLocations, type LocationSuggestion } from './api/locations';
import { resolvePlaceFeedSelection } from './utils/pickPlaceFeedScope';
import { fetchPostsPage, fetchPostsByUser, toggleFollowForPost, toggleLike, addComment, incrementViews, markPostsSeen, incrementShares, reclipPost, decorateForUser, unifyLoadedFeedFollow, getState, setFollowState, setReclipState, getFollowState, hasExplicitFollowState, deletePost, getAvaNormalPost, isDevMockFeedVideoPost, isLocallyCachedPost, postMatchesLocationTab, posts as postsStore, consumePendingCreatedPost, peekPendingCreatedPost, postCreatedAtMs } from './api/posts';
import { emitFollowStatusChanged, onFollowStatusChanged, useFollowState } from './hooks/useFollowState';
import { fetchPostLikers, toggleFollowFromLikesSheet, type PostLiker } from './api/postLikers';
import { updatePost, checkFollowsMe, updateAuthProfile } from './api/client';
import { getApiBaseUrl, rewriteMediaUrlForClient } from './api/apiBaseUrl';
import { hasPendingFollowRequest } from './api/privacy';
import { userHasUnviewedStoriesByHandle, userHasStoriesByHandle, wasEverAStory, fetchFollowedUsersStoryGroups } from './api/stories';
import { enqueue, drain } from './utils/mutationQueue';
import { loadFeed, saveFeed, clearFeed } from './utils/feedCache';
import { getPostBodyText, isTextOnlyPost } from './utils/effectiveTextPostStyleNative';
import { extractFirstHttpUrl, normalizeHttpUrl } from './utils/linkPreview';
import { MOCK_FEED_VIDEO_REMOTE_FALLBACK, resolveMockFeedVideoUrl } from './constants/mockFeedVideos';
import { getStableUserId } from './utils/userId';
import {
  filterPostsByContentPrefs,
  loadFeedContentPrefsWeb,
  muteFeedAuthorWeb,
  blockFeedAuthorWeb,
  hideFeedPostWeb,
  markNotInterestedFeedPostWeb,
  isFeedAuthorMutedWeb,
  isFeedAuthorBlockedWeb,
  type FeedContentPrefs,
} from './utils/feedContentPrefsWeb';
import { normalizeFeedHandle } from './utils/feedContentPrefsCore';
import { timeAgo } from './utils/timeAgo';
import { getCuratedPostLabel, isCuratedPost, reclipAttributionParts } from './utils/feedPostMeta';
import {
  findPlaceMatchedPosts,
  suggestedPlacesBundleKey,
  emitSuggestedPlacesAnalytics,
  type PlaceMatchedPost,
} from './utils/suggestedPlaces';
import {
  getVisitedFeedPlaces,
  hydrateVisitedFeedPlacesFromWeb,
  recordVisitedFeedPlace,
  subscribeVisitedFeedPlaces,
} from './utils/visitedFeedPlaces';
import SuggestedPlacesFeedSection from './components/SuggestedPlacesFeedSection';
import LocalBusinessSuggestionCard from './components/LocalBusinessSuggestionCard';
import { getActiveAds, trackAdImpression, trackAdClick } from './api/ads';
import { getActiveBoost, getBoostTimeRemaining, getBoostAnalytics, getBoostWindow } from './api/boost';
import { boostReachProgress, boostTimeProgress, formatBoostRemaining, formatBoostWindow } from './utils/boostProgress';
import BoostSelectionModal from './components/BoostSelectionModal';
import ActiveBoostStatusCard from './components/ActiveBoostStatusCard';
import SavePostModal from './components/SavePostModal';
import GazetteerAlertSheet from './components/GazetteerAlertSheet';
import PostMenuModal from './components/PostMenuModal';
import CreateGroupModal from './components/CreateGroupModal';
import PickGroupToInviteFeedUserModal from './components/PickGroupToInviteFeedUserModal';
import EditPostModal from './components/EditPostModal';
import ShareToStoriesModal from './components/ShareToStoriesModal';
import OwnShortsCurvedLabel from './components/OwnShortsCurvedLabel';
import RecentShortsPromoCard from './components/RecentShortsPromoCard';
import {
  OWN_SHORTS_CANVAS_SIZE,
  OWN_SHORTS_CHIP_SIZE,
} from './utils/ownShortsCurvedLabel';
import { getCollectionsForPost, savePostToDefaultCollection, unsavePost } from './api/collections';
import type { Post, Ad, StickerOverlay } from './types';
import { selectLocalBusinessStrip } from './utils/feedStreamInjection';
import { fetchPaidDelivery, paidSlotPostsFromDelivery } from './utils/paidFeedSlots';
import StickerOverlayComponent from './components/StickerOverlay';
import EffectWrapper from './components/EffectWrapper';
import type { EffectConfig } from './utils/effects';
import ProgressiveImage from './components/ProgressiveImage';
import ZoomableMedia from './components/ZoomableMedia';
import ImageFullscreenViewer from './components/ImageFullscreenViewer';
import { FEED_UI } from './constants/feedUiTokens';
import { feedCardAspectRatio } from './utils/mediaAspectRatio';
import Swal from 'sweetalert2';
import { bottomSheet } from './utils/swalBottomSheet';
import { confirmPrivateAccountFollow } from './components/GazetteerSheetHost';
import { showToast } from './utils/toast';
import { markFeedPostArchived, isFeedPostArchived, setPostNotificationsPref, hasPostNotificationsPref } from './utils/feedPostPrefs';
import { TEXT_STORY_TEMPLATES } from './textStoryTemplates';
import { IMessageDmBubbleShell } from './components/IMessageDmBubbleShell';
import { DM_RECEIVED_BG } from './constants/dmImessageTheme';
import {
  extractHexColorsFromCss,
  formatTextOnlyFeedByline,
  isLikelyLightTextColor,
  resolveTextCardTailFill,
} from './utils/feedTextBubble';
import { GLOBAL_VIDEO_MUTED_EVENT, getGlobalVideoMuted, setGlobalVideoMuted } from './utils/globalVideoMute';
import { FEED_AUDIO_HOLD_EVENT, isFeedAudioHeld } from './utils/feedAudioHold';
import { postHasVideoMedia, siblingJpegFromVideoUrl } from './utils/postMedia';

// Global map to store video playback times per post ID for seamless transitions
const videoTimesMap = new Map<string, number>();
const videoMutedMap = new Map<string, boolean>();
const FEED_ACTIVE_VIDEO_EVENT = 'feedActiveVideoChanged';
const FEED_AUTOPLAY_PREF_KEY = 'clips:feedAutoplayPref';
const FEED_AUTOPLAY_PREF_EVENT = 'feedAutoplayPrefChanged';
let lastFeedAutoplayAtMs = 0;
/** How much of each feed video is inside the feed scroller. Only the most visible one plays. */
const feedVideoVisibility = new Map<string, number>();

type Tab = string; // Dynamic based on user location

function BottomNav({ onCreateClick, onInboxClick }: { onCreateClick: () => void; onInboxClick?: () => void }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { user } = useAuth();
  const [inboxBadgeCount, setInboxBadgeCount] = React.useState(0);
  const [showContributeCue, setShowContributeCue] = React.useState(false);
  const [showContributeBurst, setShowContributeBurst] = React.useState(false);

  React.useEffect(() => {
    if (!user?.handle) {
      setInboxBadgeCount(0);
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      try {
        const parts = await loadInboxUnreadParts(user.handle);
        if (!cancelled) setInboxBadgeCount(inboxBadgeTotal(parts));
      } catch {
        if (!cancelled) setInboxBadgeCount(0);
      }
    };
    void refresh();
    const interval = window.setInterval(() => {
      void refresh();
    }, 12000);
    const onUpdate = () => {
      void refresh();
    };
    const onInboxUnread = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        | { handle?: string; messages?: number; groups?: number; notifications?: number }
        | undefined;
      if (detail?.handle && detail.handle !== user.handle) return;
      const immediate = inboxBadgeFromEventPayload(detail);
      if (immediate != null) {
        setInboxBadgeCount(immediate);
        return;
      }
      void refresh();
    };
    window.addEventListener('notificationsUpdated', onUpdate as EventListener);
    window.addEventListener('notificationCreated', onUpdate as EventListener);
    window.addEventListener('inboxUnreadChanged', onInboxUnread as EventListener);
    window.addEventListener('focus', onUpdate as EventListener);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('notificationsUpdated', onUpdate as EventListener);
      window.removeEventListener('notificationCreated', onUpdate as EventListener);
      window.removeEventListener('inboxUnreadChanged', onInboxUnread as EventListener);
      window.removeEventListener('focus', onUpdate as EventListener);
    };
  }, [user?.handle]);

  React.useEffect(() => {
    if (loc.pathname !== '/feed') {
      setShowContributeCue(false);
      setShowContributeBurst(false);
      return;
    }
    const appears = window.setTimeout(() => setShowContributeCue(true), 550);
    const bursts = window.setTimeout(() => setShowContributeBurst(true), 3550);
    const hides = window.setTimeout(() => {
      setShowContributeCue(false);
      setShowContributeBurst(false);
    }, 4300);
    return () => {
      window.clearTimeout(appears);
      window.clearTimeout(bursts);
      window.clearTimeout(hides);
    };
  }, [loc.pathname]);

  // Get user initials for fallback
  const getUserInitials = (name: string): string => {
    const names = name.trim().split(' ');
    if (names.length === 1) {
      return names[0].charAt(0).toUpperCase();
    }
    return (names[0].charAt(0) + names[names.length - 1].charAt(0)).toUpperCase();
  };

  const userInitials = user?.name ? getUserInitials(user.name) : 'U';

  const handleHomeClick = () => {
    // Reset feed state while FeedPageWrapper is still mounted (same-route tap). When navigating
    // from another route, listener may not exist yet â€” mount uses fresh state; this still helps /feedâ†’/feed.
    window.dispatchEvent(new CustomEvent('resetFeed'));
    nav('/feed');
  };

  // Helper to create square icon container (Uber Eats style)
  const createSquareIcon = (icon: React.ReactNode, isActive: boolean) => {
    return (
      <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 ${
        isActive 
          ? 'bg-gray-900 dark:bg-gray-100' 
          : 'bg-transparent border border-white'
      }`}>
        <div className={isActive ? 'text-white dark:text-gray-900' : 'text-white'}>
          {icon}
        </div>
      </div>
    );
  };

  const item = (path: string, label: string, icon: React.ReactNode, onClick?: () => void, isCustomIcon?: boolean) => {
    const active = loc.pathname === path;
    const showContributeBadge = loc.pathname === '/feed' && path === '/create' && showContributeCue;
    const showInboxBadge = path === '/inbox' && inboxBadgeCount > 0;
    
    // For custom icons (like profile), render as-is but wrap in square container
    if (isCustomIcon) {
      return (
        <button
          onClick={onClick || (() => nav(path))}
          className="flex flex-col items-center justify-center flex-1 py-1.5 px-1 transition-all duration-200 active:scale-95"
          aria-current={active ? 'page' : undefined}
          title={label}
        >
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 ${
            active 
              ? 'bg-gray-900 dark:bg-gray-100' 
              : 'bg-transparent border border-white'
          }`}>
            {icon}
          </div>
          <span className={`text-[10px] mt-1 font-medium transition-colors ${
            active 
              ? 'text-gray-900 dark:text-white' 
              : 'text-white'
          }`}>
            {label}
          </span>
        </button>
      );
    }

    return (
      <button
        onClick={onClick || (() => nav(path))}
        className="flex flex-col items-center justify-center flex-1 py-1.5 px-1 transition-all duration-200 active:scale-95"
        aria-current={active ? 'page' : undefined}
        title={label}
      >
        <div className="relative">
          {createSquareIcon(icon, active)}
          {showInboxBadge && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] leading-4 font-bold text-center">
              {inboxBadgeCount > 9 ? '9+' : inboxBadgeCount}
            </span>
          )}
          {showContributeBadge && (
            <span className={`contribute-badge-pop absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-2xl bg-gradient-to-r from-[#22C55E] via-[#FFD400] to-[#FF4D9A] p-[1.5px] ${showContributeBurst ? 'contribute-badge-burst' : ''}`}>
              <span className="inline-flex items-center gap-1 rounded-[14px] bg-black px-3.5 py-1 text-[11px] font-bold text-white">
                <FiMapPin className="w-3.5 h-3.5" />
                <span>Add Yours</span>
              </span>
              <span className="absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 bg-black rotate-45 rounded-[2px]" />
            </span>
          )}
          {showContributeBadge && showContributeBurst && (
            <span className="absolute -top-3 left-1/2 -translate-x-1/2 pointer-events-none">
              <span className="contribute-confetti c1" />
              <span className="contribute-confetti c2" />
              <span className="contribute-confetti c3" />
              <span className="contribute-confetti c4" />
              <span className="contribute-confetti c5" />
              <span className="contribute-confetti c6" />
            </span>
          )}
        </div>
        <span className={`text-[10px] mt-1 font-medium transition-colors ${
          active 
            ? 'text-gray-900 dark:text-white' 
            : 'text-white'
        }`}>
          {label}
        </span>
      </button>
    );
  };

  // Profile picture icon - square with rounded corners (Uber Eats style)
  const profileIcon = (
    <div className="w-full h-full rounded-lg overflow-hidden bg-gray-700 dark:bg-gray-600 flex items-center justify-center relative">
      {user?.avatarUrl ? (
        <img
          src={user.avatarUrl}
          alt="Profile"
          className="w-full h-full object-cover"
          onError={(e) => {
            const img = e.target as HTMLImageElement;
            img.style.display = 'none';
            const fallback = img.parentElement?.querySelector('.profile-fallback');
            if (fallback) {
              (fallback as HTMLElement).style.display = 'flex';
            }
          }}
        />
      ) : null}
      <span className="profile-fallback text-white text-xs font-semibold absolute inset-0 flex items-center justify-center" style={{ display: user?.avatarUrl ? 'none' : 'flex' }}>
        {userInitials}
      </span>
    </div>
  );

  return (
    <nav aria-label="Primary navigation" className="fixed bottom-0 inset-x-0 bg-gradient-to-t from-black/60 via-black/40 to-transparent z-40 pb-safe backdrop-blur-sm">
      <div className="mx-auto max-w-md flex items-center justify-around px-2 py-0.5">
        {item('/feed', 'Home', <FiHome size={16} />, handleHomeClick)}
        {item('/boost', 'Boost', <LuFlame size={16} strokeWidth={2.4} />)}
        {item('/create', 'Create', <FiPlusSquare size={16} />, onCreateClick)}
        {item('/search', 'Search', <FiSearch size={16} />)}
        {item('/inbox', 'Inbox', <FiMessageSquare size={16} />, onInboxClick || (() => nav('/inbox')))}
      </div>
    </nav>
  );
}

export default function App() {
  const navigate = useNavigate();
  const loc = useLocation();
  const [activeTab, setActiveTab] = React.useState<string>('Ireland');
  const [customLocation, setCustomLocation] = React.useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = React.useState(false);
  const [showAboutProfileModal, setShowAboutProfileModal] = React.useState(false);

  // After sign-up, show About your profile card when landing on feed
  React.useEffect(() => {
    if (loc.pathname === '/feed' && (loc.state as { fromSignup?: boolean })?.fromSignup) {
      setShowAboutProfileModal(true);
      navigate('/feed', { replace: true, state: {} });
    }
  }, [loc.pathname, loc.state, navigate]);

  // Determine current filter - custom location overrides tabs
  const currentFilter = customLocation || activeTab;

  const isLoginPage = loc.pathname === '/login';
  const isClipPage = loc.pathname === '/clip';
  const isFeedPage = loc.pathname === '/feed';
  const isCreateFullscreen =
    loc.pathname === '/create/instant' || loc.pathname === '/create/gallery-preview';
  const isDiscoverPage = loc.pathname === '/discover';
  const isDmThread = loc.pathname.startsWith('/messages');
  const isFullViewportPage = isLoginPage || isClipPage || isCreateFullscreen || isDiscoverPage || isDmThread;

  // Feed uses an inner scroll area; lock document scroll so iOS rubber-band doesnâ€™t shift fixed chrome
  React.useEffect(() => {
    if (!isFeedPage) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
    };
  }, [isFeedPage]);

  return (
    <>
      <main
        id="main"
        className={`mx-auto ${
          isLoginPage
            ? 'w-full max-w-none border-0 shadow-none rounded-none'
            : 'max-w-md md:shadow-card md:rounded-2xl md:border md:border-gray-200 md:dark:border-gray-800'
        } ${
          isFullViewportPage
            ? 'h-screen min-h-[100dvh] overflow-hidden flex flex-col'
            : isFeedPage
              ? 'h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col pb-[calc(56px+theme(spacing.safe))]'
              : 'min-h-screen pb-[calc(56px+theme(spacing.safe))]'
        }`}
        style={
          isLoginPage
            ? {
                background: 'linear-gradient(180deg, #000000 0%, #23104F 100%)',
                backgroundColor: '#000000',
              }
            : { backgroundColor: isFeedPage || isDmThread || loc.pathname.startsWith('/post/') ? '#000000' : '#030712' }
        }
      >
        {loc.pathname !== '/login'
          && loc.pathname !== '/feed'
          && loc.pathname !== '/profile'
          && loc.pathname !== '/clip'
          && loc.pathname !== '/stories'
          && loc.pathname !== '/boost'
          && loc.pathname !== '/search'
          && !loc.pathname.startsWith('/user/')
          && !loc.pathname.startsWith('/create/text-only')
          && loc.pathname !== '/create/instant'
          && loc.pathname !== '/create/gallery-preview'
          && loc.pathname !== '/create/story-link'
          && !loc.pathname.startsWith('/post/')
          && loc.pathname !== '/settings/playback'
          && loc.pathname !== '/settings/phone'
          && !loc.pathname.startsWith('/collection/')
          && !isDiscoverPage
          && !isDmThread
          && <TopBar activeTab={currentFilter} onLocationChange={setCustomLocation} />}
        <div
          className={
            isFullViewportPage || isFeedPage
              ? 'flex-1 min-h-0 overflow-hidden flex flex-col'
              : undefined
          }
        >
          <Outlet context={{ activeTab, setActiveTab, customLocation, setCustomLocation }} />
        </div>
        {loc.pathname !== '/discover'
          && loc.pathname !== '/create/filters'
          && loc.pathname !== '/create/instant'
          && loc.pathname !== '/create/gallery-preview'
          && loc.pathname !== '/create/text-only'
          && loc.pathname !== '/create/text-only/details'
          && loc.pathname !== '/create/story-link'
          && loc.pathname !== '/payment'
          && loc.pathname !== '/clip'
          && loc.pathname !== '/create'
          && loc.pathname !== '/template-editor'
          && loc.pathname !== '/settings/playback'
          && loc.pathname !== '/settings/phone'
          && loc.pathname !== '/login'
          && !isDmThread && (
            <BottomNav
            onCreateClick={() => navigate('/create/instant')}
            onInboxClick={() => navigate('/inbox')}
          />
          )}
      </main>

      {/* Create Modal */}
      <CreateModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onNavigate={(path) => navigate(path)}
      />

      {/* About your profile card (after sign-up only) */}
      <AboutProfileModal
        isOpen={showAboutProfileModal}
        onClose={() => setShowAboutProfileModal(false)}
        onCreateProfile={() => navigate('/profile')}
      />
    </>
  );
}

/** Promote-style badge (flame + bottom-center plus) â€” tab size or hero for modals */
function BoostPromoteBadge({ size = 'sm', active }: { size?: 'sm' | 'lg'; active?: boolean }) {
  const isLg = size === 'lg';
  return (
    <span
      className={`relative inline-flex flex-col items-center ${
        isLg ? '' : `${active ? 'scale-[1.05]' : ''} transition-transform duration-200`
      }`}
      aria-hidden
    >
      <span
        className={`relative z-[1] flex shrink-0 items-center justify-center rounded-full border-2 border-white ${
          isLg
            ? 'h-[4.5rem] w-[4.5rem] shadow-[0_8px_36px_rgba(212,175,55,0.55)]'
            : 'h-7 w-7 shadow-[0_2px_8px_rgba(212,175,55,0.45)]'
        }`}
        style={{ background: 'linear-gradient(135deg, #f6e27a 0%, #d4af37 24%, #f4f4f4 48%, #bfc5cc 72%, #ffe8a3 100%)' }}
      >
        <LuFlame className="text-[#111111]" size={isLg ? 34 : 16} strokeWidth={isLg ? 2.2 : 2.4} aria-hidden />
      </span>
      <span
        className={`relative z-[2] flex shrink-0 items-center justify-center rounded-full border-2 border-white ${
          isLg
            ? '-mt-4 h-10 w-10 shadow-[0_4px_20px_rgba(191,197,204,0.45)]'
            : '-mt-2 h-4 w-4'
        }`}
        style={{ background: 'linear-gradient(135deg, #f4f4f4 0%, #d5d9de 45%, #bfc5cc 100%)' }}
      >
        <LuPlus className="text-[#111111]" size={isLg ? 20 : 10} strokeWidth={3} aria-hidden />
      </span>
    </span>
  );
}

function FeedBoostTabBadge({ active }: { active?: boolean }) {
  return <BoostPromoteBadge size="sm" active={active} />;
}

function PillTabs(props: {
  active: Tab;
  onChange: (t: Tab) => void;
  onClearCustom?: () => void;
  onSearchLocation?: (
    location: string,
    filterType: 'location' | 'venue' | 'landmark',
    meta?: { label?: string; placeId?: string | null; scope?: string }
  ) => void;
  customLocation?: string | null;
  customLocationLabel?: string | null;
  customLocationPlaceId?: string | null;
  customFilterType?: 'location' | 'venue' | 'landmark' | null;
  userLocal?: string;
  userRegional?: string;
  userNational?: string;
  clipsCount?: number;
  onOpenStories24?: () => void;
}) {
  type HeaderSuggestion = {
    name: string;
    type: 'location' | 'venue' | 'landmark';
    country?: string;
    filter?: string;
    label?: string;
    placeId?: string | null;
    scope?: string;
  };
  const navigate = useNavigate();
  const { user } = useAuth();
  const isMountedRef = React.useRef(false);
  const [notificationCount, setNotificationCount] = React.useState(0);
  const [insightsCount, setInsightsCount] = React.useState(0);
  const [showBoostPrompt, setShowBoostPrompt] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [showFeedSwitchCue, setShowFeedSwitchCue] = React.useState(false);
  const [showFeedSwitchBurst, setShowFeedSwitchBurst] = React.useState(false);
  const [locationQuery, setLocationQuery] = React.useState('');
  const [locationSuggestions, setLocationSuggestions] = React.useState<HeaderSuggestion[]>([]);
  const [usingFallbackSuggestions, setUsingFallbackSuggestions] = React.useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = React.useState(false);
  const [searchHintIndex, setSearchHintIndex] = React.useState(0);
  const [searchInputFocused, setSearchInputFocused] = React.useState(false);
  const [isInFullscreen, setIsInFullscreen] = React.useState(false);
  const [showGazetteerTitle, setShowGazetteerTitle] = React.useState(true);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const searchHints = React.useMemo(
    () => ['Search any city', 'Search any country', 'Search any region'],
    []
  );
  const fallbackPlaces = React.useMemo(
    () => [
      'Brazil', 'France', 'Germany', 'Italy', 'Spain', 'Portugal', 'Ireland', 'United Kingdom', 'USA',
      'Canada', 'Australia', 'India', 'Japan', 'South Korea', 'Mexico', 'Netherlands',
      'Paris', 'London', 'Dublin', 'Berlin', 'Madrid', 'Rome', 'Lisbon', 'Amsterdam', 'Tokyo',
      'Sao Paulo', 'Rio de Janeiro', 'New York', 'Los Angeles', 'Toronto', 'Sydney',
    ],
    []
  );
  const fallbackVenues = React.useMemo(
    () => ['Wembley Stadium', '3Arena', 'Phoenix Park Cafe', 'Madison Square Garden', 'O2 Arena', 'Louvre Cafe', 'Croke Park', 'Aviva Stadium'],
    []
  );
  const fallbackLandmarks = React.useMemo(
    () => ['Eiffel Tower', 'Colosseum', 'Big Ben', 'Statue of Liberty', 'Christ the Redeemer'],
    []
  );

  // Use user location from props or context, with fallback to defaults
  const local = props.userLocal || user?.local || 'Finglas';
  const regional = props.userRegional || user?.regional || 'Dublin';
  const national = props.userNational || user?.national || 'Ireland';

  // Track notification and insights counts
  React.useEffect(() => {
    if (!user?.handle) return;

    const updateCounts = async () => {
      try {
        // Update notification count
        const notifCount = await getUnreadNotificationCount(user.handle!);
        setNotificationCount(notifCount);

        // Update insights count
        const insights = await getStoryInsightsForUser(user.handle!);
        setInsightsCount(insights.length);

      } catch (error) {
        console.error('Error fetching counts:', error);
      }
    };

    // Initialize counts
    updateCounts();

    // Poll for updates every 10 seconds
    const interval = setInterval(updateCounts, getHeaderCountsPollMs());

    // Listen for notification updates
    const handleNotificationUpdate = (_event: CustomEvent) => {
      // Some emitters may provide handle casing/format inconsistently.
      // Always refresh counts when notifications update.
      updateCounts();
    };

    // Listen for new notifications being created
    const handleNotificationCreated = (_event: CustomEvent) => {
      updateCounts();
    };

    window.addEventListener('notificationsUpdated', handleNotificationUpdate as EventListener);
    window.addEventListener('notificationCreated', handleNotificationCreated as EventListener);

    return () => {
      clearInterval(interval);
      window.removeEventListener('notificationsUpdated', handleNotificationUpdate as EventListener);
      window.removeEventListener('notificationCreated', handleNotificationCreated as EventListener);
    };
  }, [user?.handle]);

  const hasAnyNotifications = notificationCount > 0 || insightsCount > 0;
  const passportInitials = ((user?.name || user?.handle || 'U').trim().split(/\s+/).map((s) => s[0]).slice(0, 2).join('') || 'U').toUpperCase();
  const passportPhoto = rewriteMediaUrlForClient(
    String(user?.avatarUrl || (user as { avatar_url?: string } | null)?.avatar_url || ''),
  );
  const [passportPhotoFailed, setPassportPhotoFailed] = React.useState(false);
  React.useEffect(() => {
    setPassportPhotoFailed(false);
  }, [passportPhoto]);
  const activeLabel = props.customLocationLabel || props.customLocation || props.active;
  const headerLabel = showGazetteerTitle ? 'Gazetteer' : activeLabel;

  React.useEffect(() => {
    const timeout = window.setTimeout(() => setShowGazetteerTitle(false), 2000);
    return () => window.clearTimeout(timeout);
  }, []);

  // Peek badge (same motion as footer Create “Add Yours”) so the feed control reads as tappable.
  React.useEffect(() => {
    const appears = window.setTimeout(() => setShowFeedSwitchCue(true), 700);
    const bursts = window.setTimeout(() => setShowFeedSwitchBurst(true), 3400);
    const hides = window.setTimeout(() => {
      setShowFeedSwitchCue(false);
      setShowFeedSwitchBurst(false);
    }, 4100);
    return () => {
      window.clearTimeout(appears);
      window.clearTimeout(bursts);
      window.clearTimeout(hides);
    };
  }, []);

  React.useEffect(() => {
    if (!menuOpen) return;
    setLocationQuery('');
    setLocationSuggestions([]);
  }, [menuOpen, props.customLocation]);

  React.useEffect(() => {
    if (!menuOpen) return;
    if (searchInputFocused || locationQuery.trim().length > 0) return;
    const timer = window.setInterval(() => {
      setSearchHintIndex((prev) => (prev + 1) % searchHints.length);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [menuOpen, searchInputFocused, locationQuery, searchHints.length]);

  React.useEffect(() => {
    if (!menuOpen) {
      setLocationSuggestions([]);
      setUsingFallbackSuggestions(false);
      setLoadingSuggestions(false);
      return;
    }
    const raw = locationQuery.trim();
    const parsedVenue = raw.match(/^venue\b\s*:?\s*(.*)$/i);
    const parsedLandmark = raw.match(/^landmark\b\s*:?\s*(.*)$/i);
    const venueIntent = /^venue\b/i.test(raw) || /\b(cafe|coffee|bar|pub|restaurant|hotel|stadium|arena|mall|club|gym)\b/i.test(raw);
    const landmarkIntent = /^landmark\b/i.test(raw) || /\b(landmark|tower|bridge|monument|statue|temple|cathedral|museum|palace)\b/i.test(raw);
    const preferredType: 'location' | 'venue' | 'landmark' = venueIntent ? 'venue' : landmarkIntent ? 'landmark' : 'location';
    const q = (parsedVenue?.[1] || parsedLandmark?.[1] || raw).trim();
    if (q.length < PLACE_SEARCH_MIN_CHARS) {
      if (parsedVenue || parsedLandmark || preferredType === 'venue' || preferredType === 'landmark') {
        const seedSource = preferredType === 'venue' ? fallbackVenues : fallbackLandmarks;
        const seeded = seedSource.slice(0, 6).map((name) => ({
          name,
          type: preferredType,
        }));
        setUsingFallbackSuggestions(true);
        setLocationSuggestions(seeded);
        setLoadingSuggestions(false);
        return;
      }
      setLocationSuggestions([]);
      setUsingFallbackSuggestions(false);
      setLoadingSuggestions(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        setLoadingSuggestions(true);
        const modeForApi = parsedVenue ? 'venue' : parsedLandmark ? 'landmark' : 'all';
        const res = await searchLocations(q, 6, modeForApi);
        if (!cancelled) {
          const allApiSuggestions = Array.isArray(res) ? res : [];
          const mappedApi: HeaderSuggestion[] = allApiSuggestions.map((s) => {
            const sel = resolvePlaceFeedSelection(s as LocationSuggestion);
            const t = String((s as any)?.type || '').toLowerCase();
            const kind: 'location' | 'venue' | 'landmark' = t.includes('venue')
              ? 'venue'
              : t.includes('landmark')
                ? 'landmark'
                : 'location';
            return {
              name: s.name,
              country: (s as any).country,
              type: kind,
              filter: sel.filter,
              label: sel.label,
              placeId: sel.placeId,
              scope: sel.scope,
            };
          });
          const fallbackCombined: HeaderSuggestion[] = [
            ...fallbackPlaces.map((name) => ({ name, type: 'location' as const })),
            ...fallbackVenues.map((name) => ({ name, type: 'venue' as const })),
            ...fallbackLandmarks.map((name) => ({ name, type: 'landmark' as const })),
          ];
          const filteredFallback = fallbackCombined.filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
          const merged = [...mappedApi, ...filteredFallback];
          const deduped = merged.filter((item, idx) => merged.findIndex((x) => x.name.toLowerCase() === item.name.toLowerCase()) === idx);
          const ordered = [...deduped].sort((a, b) => {
            const aBoost = a.type === preferredType ? 1 : 0;
            const bBoost = b.type === preferredType ? 1 : 0;
            return bBoost - aBoost;
          }).slice(0, 6);
          if (ordered.length > 0) {
            setUsingFallbackSuggestions(false);
            setLocationSuggestions(ordered);
          } else {
            const fallback = [...fallbackPlaces, ...fallbackVenues, ...fallbackLandmarks]
              .filter((name) => name.toLowerCase().includes(q.toLowerCase()))
              .slice(0, 6)
              .map((name) => ({
                name,
                type: fallbackVenues.includes(name) ? 'venue' as const : fallbackLandmarks.includes(name) ? 'landmark' as const : 'location' as const,
              }));
            setUsingFallbackSuggestions(fallback.length > 0);
            setLocationSuggestions(fallback);
          }
        }
      } catch {
        if (!cancelled) {
          const fallback = [...fallbackPlaces, ...fallbackVenues, ...fallbackLandmarks]
            .filter((name) => name.toLowerCase().includes(q.toLowerCase()))
            .slice(0, 6)
            .map((name) => ({
              name,
              type: fallbackVenues.includes(name) ? 'venue' as const : fallbackLandmarks.includes(name) ? 'landmark' as const : 'location' as const,
            }));
          setUsingFallbackSuggestions(fallback.length > 0);
          setLocationSuggestions(fallback);
        }
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [menuOpen, locationQuery, fallbackPlaces, fallbackVenues, fallbackLandmarks]);

  React.useEffect(() => {
    const syncFullscreenState = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        mozFullScreenElement?: Element | null;
        msFullscreenElement?: Element | null;
      };
      const activeFullscreenEl =
        doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement ||
        null;
      setIsInFullscreen(Boolean(activeFullscreenEl));
    };

    syncFullscreenState();
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
    document.addEventListener('mozfullscreenchange', syncFullscreenState as EventListener);
    document.addEventListener('MSFullscreenChange', syncFullscreenState as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
      document.removeEventListener('mozfullscreenchange', syncFullscreenState as EventListener);
      document.removeEventListener('MSFullscreenChange', syncFullscreenState as EventListener);
    };
  }, []);

  if (isInFullscreen) return null;

  const activeFeedKey = props.customLocation
    ? null
    : props.active === 'Following'
      ? 'following'
      : props.active === local
        ? 'nearby'
        : props.active === regional
          ? 'regional'
          : props.active === national
            ? 'national'
            : null;

  const menuItems: Array<{
    key: string;
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      key: 'following',
      label: 'Following',
      icon: <FiUserPlus className="h-[22px] w-[22px]" />,
      onClick: () => {
        props.onChange('Following');
        window.dispatchEvent(new CustomEvent('setFollowingTab'));
        props.onClearCustom?.();
        setMenuOpen(false);
      },
    },
    {
      key: 'nearby',
      label: 'Nearby',
      icon: <FiNavigation className="h-[22px] w-[22px]" />,
      onClick: () => {
        props.onChange(local);
        props.onClearCustom?.();
        setMenuOpen(false);
      },
    },
    {
      key: 'regional',
      label: regional,
      icon: <FiMapPin className="h-[22px] w-[22px]" />,
      onClick: () => {
        props.onChange(regional);
        props.onClearCustom?.();
        setMenuOpen(false);
      },
    },
    {
      key: 'national',
      label: national,
      icon: <FiGlobe className="h-[22px] w-[22px]" />,
      onClick: () => {
        props.onChange(national);
        props.onClearCustom?.();
        setMenuOpen(false);
      },
    },
    {
      key: 'discover',
      label: 'Discover',
      icon: <FiCompass className="h-[22px] w-[22px]" />,
      onClick: () => {
        setMenuOpen(false);
        navigate('/discover');
      },
    },
  ];

  const submitLocationSearch = () => {
    const raw = locationQuery.trim();
    if (!raw) return;
    let filterType: 'location' | 'venue' | 'landmark' = 'location';
    let next = raw;
    if (/^venue\s*:/i.test(raw)) {
      filterType = 'venue';
      next = raw.replace(/^venue\s*:/i, '').trim();
    } else if (/^landmark\s*:/i.test(raw)) {
      filterType = 'landmark';
      next = raw.replace(/^landmark\s*:/i, '').trim();
    } else if (/\b(cafe|coffee|bar|pub|restaurant|hotel|stadium|arena|mall|club|gym)\b/i.test(raw)) {
      filterType = 'venue';
    } else if (/\b(landmark|tower|bridge|monument|statue|temple|cathedral|museum|palace)\b/i.test(raw)) {
      filterType = 'landmark';
    }
    if (!next) return;
    props.onSearchLocation?.(next, filterType, { label: next, placeId: null });
    setMenuOpen(false);
  };

  return (
    <div role="tablist" aria-label="Locations" className="z-[140] bg-black py-1 relative isolate">
      {/* Not sticky: /feed uses an inner scroll container so this chrome stays pinned */}
      <div className="relative px-3 z-10">
        <div className="relative grid grid-cols-[auto_1fr_auto] items-center gap-2">
          <button
            type="button"
            aria-label="Discover"
            title="Discover"
            onClick={() => navigate('/discover')}
            className="inline-flex flex-col items-center justify-center gap-0.5 shrink-0 text-white focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/15 bg-white/5">
              <FiCompass className="h-5 w-5 text-white" aria-hidden />
            </span>
            <span className="text-[10px] font-medium leading-3 text-white">Discover</span>
          </button>

          <div ref={menuRef} className="relative flex justify-center">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              aria-label="Change feed"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="relative inline-flex max-w-full items-center gap-2 rounded-[10px] border border-white/30 bg-transparent px-3 py-1.5 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
            >
              {showFeedSwitchCue && !menuOpen ? (
                <span
                  className={`contribute-badge-pop pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#A78BFA] via-[#7C3AED] to-[#DB2777] p-[1.5px] ${showFeedSwitchBurst ? 'contribute-badge-burst' : ''}`}
                >
                  <span className="inline-flex items-center gap-1 rounded-[10px] bg-black px-2.5 py-1 text-[11px] font-bold text-white">
                    <FiMapPin className="h-3 w-3 text-white" />
                    <span>Switch feed</span>
                  </span>
                  <span className="absolute left-1/2 -bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 rounded-[1px] bg-black" />
                </span>
              ) : null}
              <span className="shrink-0" aria-hidden>
                {props.customFilterType === 'venue' ? (
                  <FiHome className="h-4 w-4 text-white" />
                ) : props.customFilterType === 'landmark' ? (
                  <GiGreekTemple className="h-4 w-4 text-white" />
                ) : (
                  <FiMapPin className="h-4 w-4 text-white" />
                )}
              </span>
              <span className="h-2 w-2 shrink-0 rounded-full bg-white" aria-hidden />
              <span
                className="max-w-[160px] truncate"
                style={{
                  fontSize: '18px',
                  fontWeight: 700,
                  lineHeight: '1.1',
                  fontFamily: 'Urbanist, "Instagram Sans", Inter, sans-serif',
                  color: '#E5E7EB',
                }}
              >
                {headerLabel}
              </span>
              <FiChevronDown
                className={`h-4 w-4 text-white/90 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                aria-hidden
              />
            </button>

            {menuOpen && createPortal(
              <div
                className="fixed inset-0 z-[220] flex items-end justify-center px-4"
                role="dialog"
                aria-modal="true"
                aria-label="Change feed"
              >
                <button
                  type="button"
                  className="absolute inset-0 bg-black/70"
                  aria-label="Dismiss"
                  onClick={() => setMenuOpen(false)}
                />
                <div
                  className="relative w-full max-w-[400px] overflow-hidden rounded-t-3xl p-[1.5px] animate-[feedSwitchSheetUp_280ms_cubic-bezier(0.22,1,0.36,1)_both]"
                  style={{ backgroundImage: 'linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777)' }}
                >
                  <div
                    className="relative z-10 rounded-t-[22.5px] pb-[max(1rem,env(safe-area-inset-bottom))]"
                    style={{ backgroundColor: '#0B0711' }}
                  >
                  <div className="mx-auto mt-2 mb-1.5 h-1 w-10 rounded-full bg-[#C084FC]" aria-hidden />
                  <div className="relative flex min-h-10 items-center justify-end px-3">
                    <button
                      type="button"
                      aria-label="Close"
                      onClick={() => setMenuOpen(false)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[rgba(196,181,253,0.35)] bg-[rgba(124,58,237,0.22)] text-white"
                    >
                      <FiX className="h-6 w-6" strokeWidth={2.2} />
                    </button>
                  </div>
                  <p className="mb-2.5 px-5 text-center text-xs font-semibold uppercase tracking-[1.2px] text-[#E9D5FF]">
                    Switch feed
                  </p>
                  <h3 className="px-5 text-center text-lg font-semibold text-white">
                    Choose a feed
                  </h3>
                  <p className="mb-3.5 mt-1.5 px-5 text-center text-sm leading-5 text-[#E2E8F0]">
                    Following, Nearby, city, country, or Discover
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitLocationSearch();
                    }}
                    className="px-4"
                  >
                    <div className="flex items-center gap-2 rounded-full border border-[rgba(196,181,253,0.45)] bg-[rgba(124,58,237,0.14)] px-3.5 py-3">
                      <FiSearch className="h-[18px] w-[18px] text-white" aria-hidden />
                      <input
                        type="text"
                        value={locationQuery}
                        onChange={(e) => setLocationQuery(e.target.value)}
                        placeholder={searchHints[searchHintIndex]}
                        onFocus={() => setSearchInputFocused(true)}
                        onBlur={() => setSearchInputFocused(false)}
                        className="w-full border-0 bg-transparent text-base text-white placeholder:text-[#94A3B8] outline-none ring-0 shadow-none focus:border-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
                        style={{ WebkitAppearance: 'none', appearance: 'none', boxShadow: 'none', WebkitTapHighlightColor: 'transparent' }}
                        aria-label="Search location feed"
                      />
                    </div>
                    <div className="px-1 pb-2.5 pt-2 text-xs text-[#94A3B8]">
                      Tip: use venue: or landmark:
                    </div>
                  </form>
                  <div className="max-h-[360px] overflow-y-auto pb-2.5">
                    {locationQuery.trim().length >= 2 && (
                      <div className="px-4 pb-2">
                        {loadingSuggestions ? (
                          <div className="px-2 py-1.5 text-xs text-white/60">Searching places...</div>
                        ) : locationSuggestions.length > 0 ? (
                          <div className="overflow-hidden rounded-xl border border-white/10 bg-black/20">
                            {locationSuggestions.map((s, idx) => (
                              <button
                                key={`${s.name}-${idx}`}
                                type="button"
                                onClick={() => {
                                  const raw = locationQuery.trim();
                                  const mode: 'location' | 'venue' | 'landmark' = s.type || (/^venue\s*:/i.test(raw)
                                    ? 'venue'
                                    : /^landmark\s*:/i.test(raw)
                                      ? 'landmark'
                                      : /\b(cafe|coffee|bar|pub|restaurant|hotel|stadium|arena|mall|club|gym)\b/i.test(raw)
                                        ? 'venue'
                                        : /\b(landmark|tower|bridge|monument|statue|temple|cathedral|museum|palace)\b/i.test(raw)
                                          ? 'landmark'
                                          : 'location');
                                  setLocationQuery(s.name);
                                  const filter = s.filter ?? s.name;
                                  props.onSearchLocation?.(filter, mode, {
                                    label: s.label ?? s.name,
                                    placeId: s.placeId ?? null,
                                    scope: s.scope,
                                  });
                                  setMenuOpen(false);
                                }}
                                className="w-full px-3 py-2.5 text-left hover:bg-white/10 transition-colors"
                              >
                                <span className="text-sm text-white/90">{s.name}</span>
                                {s.type === 'venue' ? (
                                  <span className="ml-1 text-xs text-emerald-300/80">· venue</span>
                                ) : s.type === 'landmark' ? (
                                  <span className="ml-1 text-xs text-amber-300/80">· landmark</span>
                                ) : usingFallbackSuggestions ? (
                                  <span className="ml-1 text-xs text-white/45">· quick suggestion</span>
                                ) : s.country ? (
                                  <span className="ml-1 text-xs text-white/55">· {s.country}</span>
                                ) : null}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="px-2 py-1.5 text-xs text-white/50">No matches yet</div>
                        )}
                      </div>
                    )}
                    {props.customLocation && (
                      <div
                        className="mx-3 mb-2.5 rounded-2xl p-px"
                        style={{ backgroundImage: 'linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777)' }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            props.onClearCustom?.();
                            setMenuOpen(false);
                          }}
                          className="flex min-h-[52px] w-full items-center gap-4 rounded-[15px] bg-black px-3 py-4 text-left text-[15px] font-semibold text-white"
                        >
                          <FiHome className="h-[22px] w-[22px] shrink-0" />
                          <span className="min-w-0 flex-1 truncate">Back to home feed</span>
                          <span className="h-[22px] w-[22px] shrink-0" />
                        </button>
                      </div>
                    )}
                    {menuItems.map((item) => {
                      const selected = item.key === activeFeedKey;
                      return (
                        <div
                          key={item.key}
                          className="mx-3 mb-2.5 rounded-2xl p-px"
                          style={{ backgroundImage: 'linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777)' }}
                        >
                          <button
                            type="button"
                            onClick={item.onClick}
                            aria-pressed={selected}
                            className={`flex min-h-[52px] w-full items-center gap-4 rounded-[15px] px-3 py-4 text-left text-[15px] ${
                              selected
                                ? 'bg-[rgba(124,58,237,0.28)] font-bold text-[#E9D5FF]'
                                : 'bg-black font-semibold text-white/75'
                            }`}
                          >
                            <span className={`shrink-0 ${selected ? 'text-[#E9D5FF]' : 'text-white/75'}`}>{item.icon}</span>
                            <span className="min-w-0 flex-1 truncate">{item.label}</span>
                            <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center">
                              {selected ? <FiCheck className="h-[22px] w-[22px] text-[#C084FC]" /> : null}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  </div>
                </div>
              </div>,
              document.body
            )}
          </div>

          <div className="flex items-center justify-end gap-0.5">
            <button
              type="button"
              aria-label="My Passport"
              title="My Passport"
              onClick={() => navigate('/profile')}
              className="relative inline-flex flex-col items-center justify-center gap-0.5 text-white focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0"
            >
              <span className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] bg-[#374151]">
                {passportPhoto && !passportPhotoFailed ? (
                  <img
                    src={passportPhoto}
                    alt="My Passport"
                    className="h-full w-full object-cover"
                    onError={() => setPassportPhotoFailed(true)}
                  />
                ) : (
                  <span className="text-xs font-bold text-white">{passportInitials.slice(0, 1)}</span>
                )}
                <span className="pointer-events-none absolute inset-0 rounded-[10px] border border-white/30" aria-hidden />
              </span>
              <span className="text-[10px] font-medium leading-3 text-white">Passport</span>
            </button>
          </div>
        </div>
      </div>

      {showBoostPrompt && createPortal(
        <div
          className="fixed inset-0 z-[11000] isolate flex items-center justify-center bg-black/75 backdrop-blur-sm px-4"
          role="presentation"
          onClick={() => setShowBoostPrompt(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="boost-prompt-title"
            className="relative w-full max-w-sm overflow-hidden rounded-2xl border border-white/20 bg-[#0a0f18] shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-[#FE2C55]/25 blur-3xl"
              aria-hidden
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/[0.06] to-transparent" aria-hidden />

            <div className="relative px-5 pb-5 pt-8 text-center">
              <div className="relative mx-auto mb-5 flex w-full justify-center">
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 h-32 w-32 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#FE2C55]/20 blur-2xl"
                  aria-hidden
                />
                <BoostPromoteBadge size="lg" />
              </div>

              <h2 id="boost-prompt-title" className="text-lg font-bold tracking-tight text-white">
                Boost your posts
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-white/70">
                Promote to reach more people in the feed.
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-white/50">
                More views, faster discovery, and a stronger chance to trend with your audience.
              </p>
              <div className="mt-4 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2.5 text-left">
                <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-white/75">Boost benefits</p>
                <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-white/70">
                  <li>Target by KM radius and preview estimated reach before payment.</li>
                  <li>Auto-matches local/regional/national tier from your selected radius.</li>
                  <li>Business accounts can appear in local business suggested cards.</li>
                </ul>
              </div>

              <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowBoostPrompt(false);
                    navigate('/boost');
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/80 bg-gradient-to-r from-[#f6e27a] via-[#d4af37] to-[#d8dde3] px-4 py-3 text-sm font-semibold text-[#111827] shadow-[0_8px_24px_rgba(212,175,55,0.35)] transition-all hover:brightness-105 active:scale-[0.99]"
                >
                  <span className="relative inline-flex h-4 w-4" aria-hidden>
                    <FiZap className="absolute inset-0 h-4 w-4 text-[#d7dde3]" />
                    <FiZap className="absolute inset-0 h-4 w-4 text-[#d4af37]" style={{ clipPath: 'inset(48% 0 0 0)' }} />
                  </span>
                  <span>Open Boost</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBoostPrompt(false)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/5 px-4 py-3 text-sm font-semibold text-white/90 transition-colors hover:bg-white/10"
                >
                  <span>Not now</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}


function FollowButton({ initial, onToggle }: { initial: boolean; onToggle: () => Promise<void> }) {
  const [following, setFollowing] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);

  async function onClick() {
    if (busy) return;
    setBusy(true);
    setFollowing(v => !v);
    try {
      await onToggle();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={onClick}
      disabled={busy}
      aria-pressed={following}
      aria-label={following ? 'Unfollow user' : 'Follow user'}
      title={following ? 'Unfollow' : 'Follow'}
      className={`px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-60 transition-all duration-200 active:scale-[.98] flex items-center justify-center gap-2
        ${following
          ? 'bg-gray-100 border border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200'
          : 'bg-gray-900 text-white hover:bg-gray-800 dark:bg-gray-700 dark:hover:bg-gray-600'}`}
    >
      {following ? (
        <>
          <FiCheck className="w-4 h-4" />
          <span>Following</span>
        </>
      ) : (
        <span>Follow +</span>
      )}
    </button>
  );
}

function BoostButton({ postId, onBoost, stretch, knownBoosted }: { postId: string; onBoost: () => Promise<void>; stretch?: boolean; knownBoosted?: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const [isBoosted, setIsBoosted] = React.useState(!!knownBoosted);
  const [timeRemaining, setTimeRemaining] = React.useState(0);

  // When parent knows we just boosted (e.g. returned from payment), show Boosted immediately
  React.useEffect(() => {
    if (knownBoosted) {
      setIsBoosted(true);
      getBoostTimeRemaining(postId).then(setTimeRemaining);
    }
  }, [postId, knownBoosted]);

  // Check boost status
  React.useEffect(() => {
    async function checkBoostStatus() {
      const boost = await getActiveBoost(postId);
      if (boost && boost.isActive) {
        setIsBoosted(true);
        const remaining = await getBoostTimeRemaining(postId);
        setTimeRemaining(remaining);
      } else if (!knownBoosted) {
        setIsBoosted(false);
        setTimeRemaining(0);
      }
    }

    checkBoostStatus();

    // Re-check when boost is activated elsewhere (e.g. after payment success)
    const onBoostActivated = (e: CustomEvent<{ postId: string }>) => {
      if (e.detail?.postId === postId) checkBoostStatus();
    };
    window.addEventListener('boostActivated', onBoostActivated as EventListener);

    // Check every minute to update status
    const interval = setInterval(checkBoostStatus, 60000);

    return () => {
      clearInterval(interval);
      window.removeEventListener('boostActivated', onBoostActivated as EventListener);
    };
  }, [postId, knownBoosted]);

  // Format time remaining
  const formatTimeRemaining = (ms: number): string => {
    if (ms <= 0) return '';
    const hours = Math.floor(ms / (1000 * 60 * 60));
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  async function onClick() {
    if (busy || isBoosted) return; // Don't allow clicking if already boosted
    setBusy(true);
    try {
      await onBoost();
    } finally {
      setBusy(false);
    }
  }

  const stretchCls = stretch ? 'flex-1 justify-center min-w-0' : '';
  if (isBoosted) {
    return (
      <button
        disabled
        aria-label="Post is boosted"
        title={`Boosted - ${formatTimeRemaining(timeRemaining)} remaining`}
        className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-200 bg-red-600 text-white dark:bg-red-500 flex items-center gap-2 cursor-not-allowed opacity-90 shadow-lg ${stretchCls}`}
      >
        <FiZap className="w-4 h-4 flex-shrink-0" />
        <span>Boosted</span>
      </button>
    );
  }

  return (
    <button
      onClick={onClick}
      disabled={busy}
      aria-label="Boost post"
      title="Boost this post"
      className={`rounded-xl p-[1px] bg-gradient-to-r from-sky-500 to-blue-600 disabled:opacity-60 transition-all duration-200 active:scale-[0.98] shadow-lg hover:shadow-xl ${stretchCls}`}
    >
      <div className="flex items-center justify-center gap-2 rounded-[11px] bg-black/75 px-4 py-2 min-h-[2.25rem]">
        <FiZap className="w-4 h-4 flex-shrink-0 text-sky-300" />
        <span
          className="text-sm font-semibold truncate inline-block"
          style={{
            background: 'linear-gradient(90deg, rgba(255, 255, 255, 0.3) 0%, rgba(255, 255, 255, 1) 50%, rgba(255, 255, 255, 0.3) 100%)',
            backgroundSize: '200% 100%',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            color: 'transparent',
            animation: 'shimmer 3s linear infinite',
          }}
        >
          Boost
        </span>
      </div>
    </button>
  );
}

function PostHeader({
  post,
  onFollow,
  onOpenDM,
  isOverlaid = false,
  onMenuClick,
  variant = 'default',
  children,
  textOnlyFooter,
}: {
  post: Post;
  onFollow?: () => Promise<void>;
  onOpenDM?: (handle: string) => void;
  isOverlaid?: boolean;
  onMenuClick?: () => void;
  variant?: 'default' | 'textOnlyFeed';
  /** Main text card; for `textOnlyFeed` use `textOnlyFooter` for tagged users etc. */
  children?: React.ReactNode;
  /** Below the card row on text-only feed posts (e.g. tagged avatars). */
  textOnlyFooter?: React.ReactNode;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [hasStory, setHasStory] = React.useState(false);
  const [hasAnyStory, setHasAnyStory] = React.useState(false);
  const titleId = `post-title-${post.id}`;
  const userId = getStableUserId(user);
  const isReclippedPost = Boolean(post.isReclipped && post.originalUserHandle);
  const profileTargetHandle = isReclippedPost ? post.originalUserHandle! : post.userHandle;
  const reclipperLabel = (post.userHandle || '').replace(/^@/, '').trim();
  const reclipperAvatar = post.avatarUrl || getAvatarForHandle(post.userHandle);

  // The name on the card is the original author when this row is a reclip.
  const isCurrentUser = user?.handle === post.userHandle;
  const subjectIsViewer = !!user?.handle && user.handle === profileTargetHandle;
  const rawAvatar = subjectIsViewer
    ? user?.avatarUrl || (user as { avatar_url?: string } | null)?.avatar_url || post.originalUserAvatarUrl || post.avatarUrl
    : (isReclippedPost ? post.originalUserAvatarUrl : post.avatarUrl) || getAvatarForHandle(profileTargetHandle);
  const avatarSrc = rawAvatar ? rewriteMediaUrlForClient(rawAvatar) : undefined;

  // Check if user has unviewed stories using API
  React.useEffect(() => {
    async function checkStory() {
      try {
        let result;
        const anyStory = await userHasStoriesByHandle(profileTargetHandle);
        setHasAnyStory(anyStory);
        if (isCurrentUser) {
          // For current user, check if they have any stories at all
          result = anyStory;
        } else {
          // For other users, check if current user has unviewed stories
          result = await userHasUnviewedStoriesByHandle(profileTargetHandle);
        }
        setHasStory(result);
      } catch (error) {
        console.error('Error checking story:', error);
      }
    }

    checkStory();
  }, [profileTargetHandle, isCurrentUser]);

  // Listen for stories viewed event
  React.useEffect(() => {
    function handleStoriesViewed(event: CustomEvent) {
      if (event.detail?.userHandle === profileTargetHandle) {
        // Re-check if user still has unviewed stories
        userHasUnviewedStoriesByHandle(profileTargetHandle)
          .then(setHasStory)
          .catch(console.error);
        userHasStoriesByHandle(profileTargetHandle)
          .then(setHasAnyStory)
          .catch(console.error);
      }
    }

    function handleStoryCreated(event: CustomEvent) {
      // Re-check story status when a new story is created
      if (event.detail?.userHandle === profileTargetHandle) {
        userHasStoriesByHandle(profileTargetHandle).then(setHasAnyStory).catch(console.error);
        if (isCurrentUser) {
          userHasStoriesByHandle(profileTargetHandle).then(setHasStory).catch(console.error);
        } else {
          userHasUnviewedStoriesByHandle(profileTargetHandle).then(setHasStory).catch(console.error);
        }
      }
    }

    window.addEventListener('storiesViewed', handleStoriesViewed as EventListener);
    window.addEventListener('storyCreated', handleStoryCreated as EventListener);
    return () => {
      window.removeEventListener('storiesViewed', handleStoriesViewed as EventListener);
      window.removeEventListener('storyCreated', handleStoryCreated as EventListener);
    };
  }, [profileTargetHandle, isCurrentUser]);

  // Small profile action card (visit profile / follow / view stories)
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const avatarAnchorRef = React.useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = React.useState<{ top: number; left: number } | null>(null);

  const openAvatarTarget = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setProfileMenuOpen((open) => !open);
  };

  const handleVisitProfile = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setProfileMenuOpen(false);
    navigate(`/user/${profileTargetHandle}`, { state: { sourcePostId: post.id } });
  };

  const handleViewStories = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setProfileMenuOpen(false);
    navigate('/stories', {
      state: {
        openUserHandle: profileTargetHandle,
        soloMode: true,
        skipStories24RailReturn: true,
        fromStories24Rail: false,
      },
    });
  };

  const handleBlockFromQuickActions = async (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (subjectIsViewer || !user?.handle || !profileTargetHandle) return;
    const result = await Swal.fire(bottomSheet({
      title: `Block ${profileTargetHandle}?`,
      message: "You won't see their posts in your current session and they won't be able to DM you.",
      icon: 'alert',
      showCancelButton: true,
      confirmButtonText: 'Block',
      cancelButtonText: 'Cancel',
    }));
    if (!result.isConfirmed) return;
    try {
      await blockUser(user.handle, profileTargetHandle);
      window.dispatchEvent(new CustomEvent('feedUserBlocked', { detail: { handle: profileTargetHandle } }));
      setProfileMenuOpen(false);
      showToast('User blocked');
    } catch (err) {
      console.error('Failed to block user from feed quick actions:', err);
      Swal.fire(bottomSheet({ title: 'Could not block user', message: 'Please try again.', icon: 'alert' }));
    }
  };

  const handleReportFromQuickActions = async (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (subjectIsViewer) return;
    setProfileMenuOpen(false);
    const { openReportPost } = await import('./utils/reportPostSession');
    const viewerId = user ? getStableUserId(user) : '';
    openReportPost({
      postId: post.id,
      authorHandle: post.userHandle,
      onHide: async () => {
        if (viewerId) await hideFeedPostWeb(viewerId, post.id);
        onHidePost?.(post.id);
      },
      onMute: async () => {
        if (viewerId) await muteFeedAuthorWeb(viewerId, post.userHandle);
        onMuteAuthor?.(post.userHandle);
      },
      onBlock: async () => {
        if (viewerId) await blockFeedAuthorWeb(viewerId, post.userHandle);
        if (user?.handle) {
          try {
            await blockUser(user.handle, post.userHandle);
          } catch {
            /* DM block map is best-effort */
          }
        }
        onBlockAuthor?.(post.userHandle);
      },
    });
  };

  // Re-check active stories when the quick-actions card opens, so visibility stays accurate.
  React.useEffect(() => {
    if (!profileMenuOpen) return;
    userHasStoriesByHandle(profileTargetHandle)
      .then(setHasAnyStory)
      .catch(() => setHasAnyStory(false));
  }, [profileMenuOpen, profileTargetHandle]);

  // Live follow state. The feed post object often stays stale after a follow,
  // so the header subscribes to the shared follow bus instead of a one-time read.
  const serverFollowing = isReclippedPost
    ? post.originalAuthorIsFollowing === true
    : !!post.isFollowing;
  const serverRequested = isReclippedPost
    ? post.originalAuthorFollowRequested === true
    : post.isFollowRequested === true;
  const liveFollow = useFollowState({
    handle: profileTargetHandle,
    isFollowing: serverFollowing,
    hasPendingRequest:
      serverRequested || hasPendingFollowRequest(user?.handle || '', profileTargetHandle),
  });
  const isFollowingThisUser = liveFollow.isFollowing;

  // Mutual follow = both follow each other → show DM icon (use feed data or check-follows-me API)
  const authorFollowsYou = Boolean(post.authorFollowsYou);
  const [followsMeFromApi, setFollowsMeFromApi] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!isFollowingThisUser || authorFollowsYou) return;
    const handle = String(post.userHandle || '')
      .trim()
      .replace(/^@+/, '');
    const cached = (window as any).__followsMeCache?.[handle];
    if (cached === true || cached === false) {
      setFollowsMeFromApi(cached);
      return;
    }
    checkFollowsMe(handle)
      .then((r) => {
        (window as any).__followsMeCache = (window as any).__followsMeCache || {};
        (window as any).__followsMeCache[handle] = r.follows_me;
        setFollowsMeFromApi(r.follows_me);
      })
      .catch(() => setFollowsMeFromApi(false));
  }, [isFollowingThisUser, authorFollowsYou, post.userHandle]);
  const isMutualFollow = isFollowingThisUser && (authorFollowsYou || followsMeFromApi === true);

  const socialSourceLabel =
    post.socialFormat === 'youtube_shorts'
      ? 'YouTube Shorts'
      : post.socialFormat === 'tiktok'
        ? 'TikTok'
        : post.socialFormat === 'instagram_reels'
          ? 'Instagram Reels'
          : null;
  const curatedLabel = getCuratedPostLabel(post);

  // Text colors based on whether header is overlaid on media
  const textColorClass = "text-white drop-shadow-md";
  const subtextColorClass = isOverlaid
    ? "text-white/90 drop-shadow-md"
    : "text-[#9CA3AF]";
  const separatorColorClass = isOverlaid
    ? "text-white/70"
    : "text-[#9CA3AF]";
  // Add Yours badge border spectrum on the chip ring; readout stays white/readable.
  const reclipColorClass = isOverlaid
    ? 'text-white/95 drop-shadow-md'
    : 'text-[#E5E7EB]';

  React.useEffect(() => {
    if (!profileMenuOpen) {
      setMenuPos(null);
      return;
    }
    const place = () => {
      const el = avatarAnchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 224;
      const menuHeight = 240;
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - menuWidth - 12);
      let top = rect.bottom + 6;
      if (top + menuHeight > window.innerHeight - 12) {
        top = rect.top - menuHeight - 6;
      }
      top = Math.min(Math.max(12, top), window.innerHeight - menuHeight - 12);
      setMenuPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [profileMenuOpen]);

  const followRequested = !subjectIsViewer && !isFollowingThisUser && liveFollow.hasPendingRequest;
  const quickActionClass = 'flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-[#F9FAFB]';
  const profileQuickMenu = profileMenuOpen ? (
    <>
      {createPortal(
        <button
          type="button"
          aria-label="Dismiss"
          className="fixed inset-0 z-[180] bg-black/35"
          onClick={() => setProfileMenuOpen(false)}
        />,
        document.body,
      )}
      {menuPos ? createPortal(
      <div
        className="fixed z-[190] w-56 overflow-hidden rounded-[14px] border border-white/[0.08] shadow-[0_6px_10px_rgba(0,0,0,0.35)]"
        style={{
          top: menuPos.top,
          left: menuPos.left,
          background: 'linear-gradient(160deg, #03091B 0%, #071330 42%, #160830 78%, #0A051C 100%)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.8px] text-white/60">Quick actions</p>
          <button
            type="button"
            aria-label="Close quick actions"
            className="text-white/85"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setProfileMenuOpen(false);
            }}
          >
            <FiX className="h-[18px] w-[18px]" />
          </button>
        </div>
        <button type="button" className={quickActionClass} onClick={handleVisitProfile}>
          <FiUser className="h-[18px] w-[18px] shrink-0 text-white" />
          <span>Visit profile</span>
        </button>
        {!subjectIsViewer && onFollow ? (
          <button
            type="button"
            className={quickActionClass}
            onClick={async (e) => {
              e.stopPropagation();
              e.preventDefault();
              setProfileMenuOpen(false);
              try {
                if (isReclippedPost) {
                  await toggleFollowForPost(userId, post.id, profileTargetHandle, user?.handle);
                } else {
                  await onFollow();
                }
              } catch (error) {
                console.error('Error in onFollow from quick actions:', error);
              }
            }}
          >
            {isFollowingThisUser ? (
              <FiUserMinus className="h-[18px] w-[18px] shrink-0 text-white" />
            ) : followRequested ? (
              <FiClock className="h-[18px] w-[18px] shrink-0 text-white" />
            ) : (
              <FiUserPlus className="h-[18px] w-[18px] shrink-0 text-white" />
            )}
            <span>{isFollowingThisUser ? 'Unfollow' : followRequested ? 'Requested' : 'Follow'}</span>
          </button>
        ) : null}
        {hasAnyStory ? (
          <button type="button" className={quickActionClass} onClick={handleViewStories}>
            <FiPlayCircle className="h-[18px] w-[18px] shrink-0 text-white" />
            <span>View stories</span>
          </button>
        ) : null}
        {!isReclippedPost && !subjectIsViewer && isMutualFollow && isFollowingThisUser && onOpenDM ? (
          <button
            type="button"
            className={quickActionClass}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setProfileMenuOpen(false);
              onOpenDM(profileTargetHandle);
            }}
          >
            <FiMessageSquare className="h-[18px] w-[18px] shrink-0 text-white" />
            <span>Message</span>
          </button>
        ) : null}
        {!subjectIsViewer ? (
          <button type="button" className={quickActionClass} onClick={handleBlockFromQuickActions}>
            <FiSlash className="h-[18px] w-[18px] shrink-0 text-[#FCA5A5]" />
            <span className="text-[#FCA5A5]">Block user</span>
          </button>
        ) : null}
        {!subjectIsViewer ? (
          <button type="button" className={quickActionClass} onClick={handleReportFromQuickActions}>
            <FiFlag className="h-[18px] w-[18px] shrink-0 text-[#FDE68A]" />
            <span className="text-[#FDE68A]">Report</span>
          </button>
        ) : null}
      </div>,
      document.body,
      ) : null}
    </>
  ) : null;

  // Colored ring only while this author still has Shorts the viewer hasn't watched
  // (own profile: `hasStory` is "any active Short"; others: unviewed only).
  const showShortsRing = hasStory;
  const feedAvatar = (
    <span
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-transparent"
      style={
        showShortsRing
          ? {
              boxSizing: 'border-box',
              padding: 2.5,
              background:
                'linear-gradient(#03091B, #03091B) padding-box, linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777) border-box',
            }
          : undefined
      }
    >
      <Avatar
        src={avatarSrc}
        name={profileTargetHandle.split('@')[0]}
        size={showShortsRing ? 25 : 'sm'}
        hideBorder
        hasStory={false}
        onClick={openAvatarTarget}
      />
    </span>
  );

  const followPillLabel = isFollowingThisUser ? 'Following' : followRequested ? 'Requested' : 'Follow';
  const followPill = !subjectIsViewer && onFollow ? (
    <button
      type="button"
      aria-label={followPillLabel}
      aria-pressed={isFollowingThisUser}
      onClick={async (e) => {
        e.stopPropagation();
        e.preventDefault();
        try {
          if (isReclippedPost) {
            await toggleFollowForPost(userId, post.id, profileTargetHandle, user?.handle);
          } else {
            await onFollow();
          }
        } catch (error) {
          console.error('Error in onFollow from header pill:', error);
        }
      }}
      className="shrink-0 rounded-lg border border-white/50 bg-transparent px-3.5 py-1.5 text-[13px] font-semibold leading-none text-white outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
    >
      {followPillLabel}
    </button>
  ) : null;

  if (variant === "textOnlyFeed" && children != null) {
    const avatarBlock = (
      <div
        ref={avatarAnchorRef}
        className="relative shrink-0 pb-0.5"
        data-feed-author-handle={post.userHandle}
        data-feed-dm-anchor={post.id}
      >
        {feedAvatar}
      </div>
    );
    const dmComposeInline =
      !isReclippedPost && !isCurrentUser && isMutualFollow && onOpenDM ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            onOpenDM(post.userHandle);
          }}
          className="ml-1 inline-flex shrink-0 items-center justify-center rounded-md p-0.5 text-white transition-opacity hover:opacity-80 active:scale-95"
          style={{
            touchAction: 'manipulation',
            WebkitTapHighlightColor: 'transparent',
          }}
          aria-label="Message user"
        >
          <IoChatbubblesOutline className="h-[15px] w-[15px]" />
        </button>
      ) : null;

    return (
      <div
        className="relative w-full"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="relative z-40 px-2.5 py-2">
          {isReclippedPost && (
            <div className="mb-1 inline-flex max-w-full rounded-[10px] bg-gradient-to-r from-[#22C55E] via-[#FFD400] to-[#FF4D9A] p-[1.5px]">
              <div className={`inline-flex max-w-full items-center gap-1.5 rounded-[8.5px] bg-black/85 px-2 py-0.5 text-xs ${reclipColorClass}`}>
                {reclipperAvatar ? (
                  <img src={reclipperAvatar} alt="" className="h-4 w-4 rounded-full object-cover" />
                ) : null}
                <FiRepeat className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {reclipAttributionParts(post.reclipAttributionHandles).label || `${reclipperLabel} reclipped`}
                </span>
                {reclipAttributionParts(post.reclipAttributionHandles).rest.length > 0 ? (
                  <details className="relative shrink-0">
                    <summary className="cursor-pointer list-none">more</summary>
                    <div className="absolute left-0 top-full z-50 mt-1 min-w-[8rem] rounded-md bg-black px-2 py-1 shadow-lg">
                      {reclipAttributionParts(post.reclipAttributionHandles).rest.map((name) => (
                        <div key={name} className="truncate py-0.5">{name}</div>
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center">
              {avatarBlock}
              <div className="ml-2.5 flex min-w-0 items-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setProfileMenuOpen((open) => !open);
                  }}
                  className="min-w-0 text-left transition-opacity hover:opacity-80"
                >
                  <span id={titleId} className={`flex items-center gap-1 text-sm font-semibold leading-[18px] ${textColorClass}`}>
                    <span className="inline-block max-w-[min(52vw,14rem)] truncate align-bottom">
                      {isReclippedPost ? post.originalUserHandle : post.userHandle}
                    </span>
                    <VerifiedBadge
                      accountType={isCurrentUser ? user?.accountType : post.userAccountType}
                      size={14}
                    />
                  </span>
                </button>
                {dmComposeInline}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {followPill}
              {onMenuClick ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onMenuClick();
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  className={`relative z-50 flex items-center justify-center rounded-full p-2 outline-none ring-0 transition-all focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 active:scale-[.98] ${
                    isOverlaid
                      ? 'text-white hover:opacity-70'
                      : 'text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
                  }`}
                  aria-label="Post options"
                  title="Post options"
                >
                  <FiList className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>
          {socialSourceLabel || curatedLabel ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {socialSourceLabel ? (
                <span
                  className={`inline-flex self-start rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-tight ${
                    isOverlaid
                      ? 'border border-white/25 bg-white/15 text-white/95'
                      : 'border border-gray-200/80 bg-gray-100 text-gray-700 dark:border-white/15 dark:bg-white/10 dark:text-gray-200'
                  }`}
                >
                  {socialSourceLabel}
                </span>
              ) : null}
              {curatedLabel ? (
                <span
                  title={post.sourcePublisher || curatedLabel}
                  className="inline-flex self-start rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-tight"
                  style={{ borderColor: 'rgba(216, 180, 254, 0.18)', backgroundColor: 'rgba(30, 19, 68, 0.72)', color: '#D8B4FE' }}
                >
                  {curatedLabel}
                </span>
              ) : null}
            </div>
          ) : null}
          {profileQuickMenu}
        </div>
        <div className="relative z-0 w-full min-w-0">{children}</div>
        {textOnlyFooter != null ? (
          <div className="mt-1 flex w-full min-w-0 justify-start px-4">{textOnlyFooter}</div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-14 items-center justify-between bg-black px-2.5 py-2">
      {/* Scrim effect - only show when overlaid on media */}
      {isOverlaid && (
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/35 to-transparent pointer-events-none z-0" />
      )}

      {/* Content layer - above scrim */}
      <div className="relative z-10 flex items-start justify-between w-full">
        <div className="flex items-center flex-1 min-w-0 pr-2">
          <div
            ref={avatarAnchorRef}
            className="relative overflow-visible"
            data-feed-author-handle={post.userHandle}
            data-feed-dm-anchor={post.id}
          >
            {feedAvatar}
          </div>
          <div className="ml-2.5 flex-1 min-w-0 flex flex-col gap-0" onClick={(e) => e.stopPropagation()}>
            {/* Show reclip indicator if this is a reclipped post */}
            {isReclippedPost && (
              <div className="mb-1 inline-flex max-w-full rounded-[10px] bg-gradient-to-r from-[#22C55E] via-[#FFD400] to-[#FF4D9A] p-[1.5px]">
                <div className={`inline-flex max-w-full items-center gap-1.5 rounded-[8.5px] bg-black/85 px-2 py-0.5 text-xs ${reclipColorClass}`}>
                  {reclipperAvatar ? (
                    <img src={reclipperAvatar} alt="" className="h-4 w-4 rounded-full object-cover" />
                  ) : null}
                  <FiRepeat className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {reclipAttributionParts(post.reclipAttributionHandles).label || `${reclipperLabel} reclipped`}
                  </span>
                  {reclipAttributionParts(post.reclipAttributionHandles).rest.length > 0 ? (
                    <details className="relative shrink-0">
                      <summary className="cursor-pointer list-none">more</summary>
                      <div className="absolute left-0 top-full z-50 mt-1 min-w-[8rem] rounded-md bg-black px-2 py-1 shadow-lg">
                        {reclipAttributionParts(post.reclipAttributionHandles).rest.map((name) => (
                          <div key={name} className="truncate py-0.5">{name}</div>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </div>
              </div>
            )}
            <div className="flex min-w-0 items-center">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setProfileMenuOpen((open) => !open);
                }}
                className={`min-w-0 text-left transition-opacity ${isOverlaid ? 'hover:opacity-80' : 'hover:opacity-70'}`}
              >
                <h3 id={titleId} className={`text-sm font-semibold flex items-center leading-[18px] ${textColorClass}`} style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
                  <span className="truncate max-w-[min(52vw,14rem)] inline-block align-bottom">{isReclippedPost ? post.originalUserHandle : post.userHandle}</span>
                  <span className="ml-1 inline-flex shrink-0">
                    <VerifiedBadge
                      accountType={
                        isCurrentUser ? user?.accountType : post.userAccountType
                      }
                      size={14}
                    />
                  </span>
                </h3>
              </button>
              {!isReclippedPost && !isCurrentUser && isMutualFollow && onOpenDM ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onOpenDM(post.userHandle);
                  }}
                  className="ml-1 inline-flex shrink-0 items-center justify-center rounded-md p-0.5 text-white transition-opacity hover:opacity-80 active:scale-95"
                  style={{
                    touchAction: 'manipulation',
                    WebkitTapHighlightColor: 'transparent',
                  }}
                  aria-label="Message user"
                >
                  <IoChatbubblesOutline className="h-[15px] w-[15px]" />
                </button>
              ) : null}
            </div>
            {socialSourceLabel || curatedLabel ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                {socialSourceLabel ? (
                  <span
                    className={`inline-flex self-start text-[10px] font-semibold tracking-tight rounded-md px-1.5 py-0.5 ${
                      isOverlaid
                        ? 'bg-white/15 text-white/95 border border-white/25'
                        : 'bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-200 border border-gray-200/80 dark:border-white/15'
                    }`}
                  >
                    {socialSourceLabel}
                  </span>
                ) : null}
                {curatedLabel ? (
                  <span
                    title={post.sourcePublisher || curatedLabel}
                    className="inline-flex self-start rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-tight"
                    style={{ borderColor: 'rgba(216, 180, 254, 0.18)', backgroundColor: 'rgba(30, 19, 68, 0.72)', color: '#D8B4FE' }}
                  >
                    {curatedLabel}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        <div className="relative z-10 flex shrink-0 items-center gap-1">
          {followPill}
          {onMenuClick && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                onMenuClick();
              }}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="relative z-50 flex min-h-[40px] min-w-[40px] items-center justify-center p-2 text-[#9CA3AF] outline-none ring-0 transition-all hover:text-white focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 active:scale-[.98]"
              aria-label="Post options"
              title="Post options"
            >
              <FiList className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {profileQuickMenu}
    </div>
  );
}

function TagRow({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 px-4 pb-3">
      {tags.slice(0, 5).map((t, i) => (
        <span
          key={i}
          className="px-2.5 py-1 rounded-full text-xs font-medium bg-gradient-to-r from-purple-100 to-pink-100 dark:from-purple-900/30 dark:to-pink-900/30 text-purple-700 dark:text-purple-300 border border-purple-200/50 dark:border-purple-700/50"
        >
          #{t}
        </span>
      ))}
    </div>
  );
}

function TextCard({
  text,
  onDoubleLike,
  onHeartAnimation,
  textStyle,
  stickers,
  isFromViewer = false,
  feedHeadlineByline,
  feedCardTitleId,
}: {
  text: string;
  onDoubleLike: () => Promise<void>;
  /** Same as Media: viewport coords so FeedCard can run HeartDropAnimation toward the like button. */
  onHeartAnimation?: (clientX: number, clientY: number) => void;
  textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string; fontFamily?: string };
  stickers?: StickerOverlay[];
  /** Your post: iMessage â€œsentâ€ bubble (blue/green) on the right; others: gray bubble on the left. */
  isFromViewer?: boolean;
  /** Byline inside the card (feed â€œnews cardâ€ layout). */
  feedHeadlineByline?: string;
  /** Set on the byline for `aria-labelledby` on the feed article. */
  feedCardTitleId?: string;
}) {
  const [tapPosition, setTapPosition] = React.useState<{ x: number; y: number } | null>(null);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const lastTap = React.useRef<number>(0);
  const touchHandled = React.useRef<boolean>(false);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = React.useState({ width: 0, height: 0 });

  React.useEffect(() => {
    if (containerRef.current) {
      const updateSize = () => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
          setContainerSize({ width: rect.width, height: rect.height });
        }
      };
      updateSize();
      const resizeObserver = new ResizeObserver(updateSize);
      resizeObserver.observe(containerRef.current);
      return () => resizeObserver.disconnect();
    }
  }, []);

  const shouldTruncate = text.length > 100;
  const displayText = shouldTruncate && !isExpanded ? text.substring(0, 100) + '...' : text;

  const backgrounds = [
    '#1e3a8a',
    '#1e40af',
    '#1d4ed8',
    '#2563eb',
    '#3b82f6',
    '#1e293b',
    '#0f172a',
    '#1a202c',
  ];

  const selectedBackground =
    textStyle?.background ||
    backgrounds[text.length % backgrounds.length];

  const getTextSizeClass = () => {
    const size = textStyle?.size || 'medium';
    switch (size) {
      case 'small':
        return 'text-sm';
      case 'large':
        return 'text-xl';
      case 'medium':
      default:
        return 'text-base';
    }
  };

  const textColor = textStyle?.color || 'white';
  const textFontFamily =
    textStyle?.fontFamily ||
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const newsFeedCard = !!feedHeadlineByline?.trim();
  const bylineColor = isLikelyLightTextColor(textColor)
    ? 'rgba(15, 23, 42, 0.92)'
    : 'rgba(30, 41, 55, 0.9)';

  /** Inline tail color â€” match template / gradient first color; else DM sent/received fallback. */
  const tailBgColor = resolveTextCardTailFill(selectedBackground, isFromViewer);

  function getTapPosition(e: React.MouseEvent | React.TouchEvent): { x: number; y: number } | null {
    if (!containerRef.current) return null;
    const rect = containerRef.current.getBoundingClientRect();
    let clientX: number;
    let clientY: number;
    if ('touches' in e && e.changedTouches?.length) {
      clientX = e.changedTouches[0].clientX;
      clientY = e.changedTouches[0].clientY;
    } else if ('clientX' in e) {
      clientX = e.clientX;
      clientY = e.clientY;
    } else return null;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function getHeartClientPoint(e?: React.MouseEvent | React.TouchEvent): { x: number; y: number } | null {
    if (!e) return null;
    if ('touches' in e && e.changedTouches?.length) {
      return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    }
    if ('clientX' in e) return { x: e.clientX, y: e.clientY };
    return null;
  }

  function handleTap(e?: React.MouseEvent | React.TouchEvent) {
    const now = Date.now();
    const timeSinceLastTap = now - lastTap.current;

    if (timeSinceLastTap < 300) {
      const pos = e ? getTapPosition(e) : null;
      setTapPosition(
        pos ??
          (containerRef.current
            ? { x: containerRef.current.offsetWidth / 2, y: containerRef.current.offsetHeight / 2 }
            : null),
      );
      const client = getHeartClientPoint(e);
      if (onHeartAnimation && client) {
        window.setTimeout(() => {
          onHeartAnimation(client.x, client.y);
        }, 50);
      }
      onDoubleLike().catch(() => {});
      window.setTimeout(() => {
        setTapPosition(null);
      }, 500);
    }
    lastTap.current = now;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    touchHandled.current = true;
    handleTap(e);
    window.setTimeout(() => {
      touchHandled.current = false;
    }, 300);
  }

  function handleClick(e: React.MouseEvent) {
    if (touchHandled.current) {
      e.preventDefault();
      return;
    }
    handleTap(e);
  }

  function handleMoreClick(e: React.MouseEvent) {
    e.stopPropagation();
    setIsExpanded(!isExpanded);
  }

  return (
    <div className="mt-1 px-0 select-none w-full max-w-full relative">
      <div className={`flex w-full ${isFromViewer ? 'justify-end' : 'justify-start'}`}>
        <div ref={containerRef} className="min-w-0 max-w-[min(100%,30rem)]">
        <IMessageDmBubbleShell
          layout="feed"
          isFromMe
          tailBgClassName={DM_RECEIVED_BG}
          tailBackgroundColor={tailBgColor}
          showTail
          bubbleClassName={`break-words cursor-pointer select-none relative overflow-visible leading-relaxed font-normal antialiased ${getTextSizeClass()} min-w-0 text-left ${
            newsFeedCard
              ? 'px-4 pt-3.5 pb-3 rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.35)] ring-1 ring-white/10'
              : 'px-4 py-3'
          }`}
          bubbleStyle={{
            background: selectedBackground,
            color: textColor,
            fontFamily: textFontFamily,
            wordBreak: 'break-word',
            overflowWrap: 'anywhere',
            maxWidth: '100%',
            boxSizing: 'border-box',
          }}
          role="button"
          tabIndex={0}
          aria-label="Double tap or press to like"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onDoubleLike();
            }
          }}
          onClick={handleClick}
          onTouchEnd={handleTouchEnd}
        >
          {newsFeedCard ? (
            <div className="whitespace-pre-wrap w-full">
              <span
                id={feedCardTitleId}
                className="mb-2 block text-left font-extrabold uppercase tracking-[0.12em] text-[10px] leading-tight sm:text-[11px]"
                style={{ color: bylineColor, fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}
              >
                {feedHeadlineByline}
              </span>
              <div className="whitespace-pre-wrap font-semibold leading-snug sm:leading-relaxed">{displayText}</div>
            </div>
          ) : (
            <div className="whitespace-pre-wrap w-full">{displayText}</div>
          )}
          {shouldTruncate && (
            <div className="mt-2 flex justify-start">
              <button
                type="button"
                onClick={handleMoreClick}
                className="text-sm font-medium transition-opacity hover:opacity-90 focus:outline-none focus:ring-0 underline underline-offset-2"
                style={{ color: textColor, outline: 'none', border: 'none', background: 'none', opacity: 0.9 }}
                aria-label={isExpanded ? 'Show less' : 'Show more'}
              >
                {isExpanded ? 'Show less' : 'Show more'}
              </button>
            </div>
          )}

          {stickers && stickers.length > 0 && containerSize.width > 0 && (
            <>
              {stickers.map((overlay, index) => {
                const feedScale = 0.6;
                let adjustedX = overlay.x;
                let adjustedY = overlay.y;
                if (overlay.x >= 45 && overlay.x <= 55 && overlay.y >= 45 && overlay.y <= 55) {
                  const total = stickers.length;
                  const angle = (index / total) * Math.PI * 2;
                  adjustedX = 50 + Math.cos(angle) * 30;
                  adjustedY = 50 + Math.sin(angle) * 30;
                  adjustedX = Math.max(15, Math.min(85, adjustedX));
                  adjustedY = Math.max(15, Math.min(85, adjustedY));
                }
                const adjustedOverlay = {
                  ...overlay,
                  scale: overlay.scale * feedScale,
                  x: adjustedX,
                  y: adjustedY,
                };
                return (
                  <StickerOverlayComponent
                    key={overlay.id}
                    overlay={adjustedOverlay}
                    onUpdate={() => {}}
                    onRemove={() => {}}
                    isSelected={false}
                    onSelect={() => {}}
                    containerWidth={containerSize.width}
                    containerHeight={containerSize.height}
                  />
                );
              })}
            </>
          )}

          {tapPosition && (
            <div
              className="absolute pointer-events-none z-50"
              style={{
                left: `${tapPosition.x}px`,
                top: `${tapPosition.y}px`,
                transform: 'translate(-50%, -50%)',
                width: 0,
                height: 0,
              }}
            >
              <div
                className="absolute z-0"
                style={{
                  left: '50%',
                  top: '50%',
                  width: '200px',
                  height: '200px',
                  transform: 'translate(-50%, -50%)',
                  animation: 'shortsThumbGlow 0.5s ease-out forwards',
                }}
              >
                <ShortsLikeBurstLines />
              </div>
              <div
                className="absolute flex items-center justify-center z-10"
                style={{
                  left: '50%',
                  top: '50%',
                  width: '96px',
                  height: '96px',
                  marginLeft: '-48px',
                  marginTop: '-48px',
                  animation: 'heartPopUp 0.5s cubic-bezier(0.34, 1.4, 0.64, 1) forwards',
                }}
              >
                <svg className="w-full h-full flex-shrink-0" viewBox="0 0 24 24" fill="none" style={{ filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.4))' }}>
                  <path
                    fill="#ffffff"
                    d="M2 9H5V21H2C1.45 21 1 20.55 1 20V10C1 9.45 1.45 9 2 9ZM7.29 7.71L13.69 1.31C13.87 1.13 14.15 1.11 14.35 1.26L15.2 1.9C15.68 2.26 15.9 2.88 15.75 3.47L14.6 8H21C22.1 8 23 8.9 23 10V12.1C23 12.36 22.95 12.62 22.85 12.87L19.76 20.38C19.6 20.76 19.24 21 18.83 21H8C7.45 21 7 20.55 7 20V8.41C7 8.15 7.11 7.89 7.29 7.71Z"
                  />
                </svg>
              </div>
            </div>
          )}
        </IMessageDmBubbleShell>
        </div>
      </div>
    </div>
  );
}

// Compact text tile for Boost "Instagram tile grid" mode (no speech bubble stripes).
function TileTextCard({
  text,
  onDoubleLike,
  textStyle,
}: {
  text: string;
  onDoubleLike: () => Promise<void>;
  textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string; fontFamily?: string };
}) {
  const [isBurst, setIsBurst] = React.useState(false);
  const lastTap = React.useRef<number>(0);

  const backgrounds = [
    '#1e3a8a',
    '#1e40af',
    '#1d4ed8',
    '#2563eb',
    '#3b82f6',
    '#1e293b',
    '#0f172a',
    '#1a202c',
  ];
  const selectedBackground = textStyle?.background || backgrounds[Math.abs(text.length) % backgrounds.length];
  const textColor = textStyle?.color || 'white';
  const fontFamily = textStyle?.fontFamily || 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const shouldTruncate = text.length > 120;
  const displayText = shouldTruncate ? text.substring(0, 120) + '...' : text;

  const triggerBurst = () => {
    setIsBurst(true);
    window.setTimeout(() => setIsBurst(false), 280);
  };

  const handleTap = async (e?: React.MouseEvent | React.TouchEvent) => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      triggerBurst();
      onDoubleLike().catch(() => {});
      e?.stopPropagation?.();
    }
    lastTap.current = now;
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden rounded-xl"
      style={{
        background: selectedBackground,
      }}
      role="button"
      tabIndex={0}
      aria-label="Open post"
      onClick={(e) => {
        void handleTap(e);
      }}
      onTouchEnd={(e) => {
        void handleTap(e);
      }}
    >
      {isBurst && (
        <div className="absolute inset-0 bg-white/10 animate-[pulse_280ms_ease-out]" aria-hidden />
      )}

      <div
        className="absolute inset-0 p-3 flex"
        style={{
          fontFamily,
          color: textColor,
          alignItems: 'flex-start',
        }}
      >
        <p className="text-[13px] font-semibold leading-snug line-clamp-4 drop-shadow-sm">
          {displayText}
        </p>
      </div>
    </div>
  );
}

function CaptionText({ caption }: { caption: string }) {
  const navigate = useNavigate();
  const [isExpanded, setIsExpanded] = React.useState(false);
  const hasMore = caption.length > 120 || caption.includes('\n');
  const handleRegex = /\b[A-Za-z0-9._-]+@[A-Za-z0-9_-]+\b/g;

  const captionNodes = React.useMemo(() => {
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    let match: RegExpExecArray | null;
    let key = 0;
    while ((match = handleRegex.exec(caption)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (start > cursor) {
        nodes.push(<React.Fragment key={`text-${key++}`}>{caption.slice(cursor, start)}</React.Fragment>);
      }
      const handle = match[0];
      nodes.push(
        <button
          key={`handle-${key++}`}
          type="button"
          className="inline p-0 m-0 bg-transparent border-none text-[#7A8AF0] hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/user/${encodeURIComponent(handle)}`);
          }}
          title={`View ${handle}`}
          aria-label={`View ${handle} profile`}
        >
          {handle}
        </button>
      );
      cursor = end;
    }
    if (cursor < caption.length) {
      nodes.push(<React.Fragment key={`text-${key++}`}>{caption.slice(cursor)}</React.Fragment>);
    }
    return nodes;
  }, [caption, navigate]);

  return (
    <div className="text-gray-100 text-[13px] leading-snug">
      <p className={isExpanded ? 'whitespace-pre-wrap' : 'whitespace-pre-wrap line-clamp-2'}>{captionNodes}</p>
      {hasMore && (
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="mt-1.5 text-white/90 text-[11px] font-medium hover:underline focus:outline-none focus:ring-0 focus:border-0"
        >
          {isExpanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

// Bottom caption overlay with scrim - shows only first line with "more" icon
function BottomCaptionOverlay({ caption, onExpand }: { caption: string; onExpand?: () => void }) {
  // Split caption into lines and check if there's more than one line
  const lines = caption.split('\n').filter(line => line.trim().length > 0);
  const hasMoreLines = lines.length > 1;
  const firstLine = lines[0] || caption;

  // Also check if first line is too long (more than ~60 chars for single line display)
  const isFirstLineLong = firstLine.length > 60;
  const displayText = isFirstLineLong ? firstLine.substring(0, 60) + '...' : firstLine;
  const hasMore = hasMoreLines || isFirstLineLong;

  return (
    <div className="absolute bottom-0 left-0 right-0 z-20 pointer-events-none">
      {/* Scrim effect - gradient overlay for better readability */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/45 to-transparent pointer-events-none z-0" />

      {/* Content layer - above scrim */}
      <div className="relative z-10 px-3 pb-3 pt-5 pointer-events-auto">
        <div className="flex items-start gap-2">
          <p className="text-white text-[13px] leading-snug line-clamp-1 flex-1 drop-shadow-md">
            {displayText}
          </p>
          {hasMore && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onExpand?.();
              }}
              className="flex-shrink-0 p-1 text-white/90 hover:text-white transition-colors drop-shadow-md"
              aria-label="Show more"
            >
              <FiMoreHorizontal className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Radiating green, gold, and pink lines for the double-tap like burst. */
function ShortsLikeBurstLines() {
  const cx = 50;
  const cy = 50;
  const count = 36;
  const strokes = ['#22C55E', '#FFD400', '#FF4D9A'];
  const widths = [2.2, 2, 1.8];
  const lines = React.useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const angle = (i * 360) / count * (Math.PI / 180);
      const r = 38 + (i % 3) * 4;
      const x2 = cx + r * Math.cos(angle);
      const y2 = cy + r * Math.sin(angle);
      return { x2, y2, stroke: strokes[i % 3], strokeWidth: widths[i % 3] };
    });
  }, []);
  return (
    <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
      <g strokeLinecap="round">
        {lines.map((l, i) => (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={l.x2}
            y2={l.y2}
            stroke={l.stroke}
            strokeWidth={l.strokeWidth}
          />
        ))}
      </g>
    </svg>
  );
}

function Media({ url, mediaType, text, imageText, stickers, mediaItems, onDoubleLike, onOpenScenes, onOpenImageFullscreen, onCarouselIndexChange, activeCarouselIndex, onHeartAnimation, taggedUsers, onShowTaggedUsers, templateId: _templateId, videoCaptionsEnabled: _videoCaptionsEnabled, videoCaptionText: _videoCaptionText, subtitlesEnabled, subtitleText: _subtitleText, postUserHandle, postLocationLabel, postAuthorAvatarUrl, postCreatedAt, postId, postUserAccountType, videoPosterUrl, priority = false, tileMode = false }: { url?: string; mediaType?: 'image' | 'video'; text?: string; imageText?: string; stickers?: StickerOverlay[]; mediaItems?: Array<{ url: string; type: 'image' | 'video' | 'text'; duration?: number; effects?: Array<any>; text?: string; textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string } }>; onDoubleLike: () => Promise<void>; onOpenScenes?: () => void; onOpenImageFullscreen?: (rect: DOMRect) => void; onCarouselIndexChange?: (index: number) => void; activeCarouselIndex?: number; onHeartAnimation?: (tapX: number, tapY: number) => void; taggedUsers?: string[]; onShowTaggedUsers?: () => void; templateId?: string; videoCaptionsEnabled?: boolean; videoCaptionText?: string; subtitlesEnabled?: boolean; subtitleText?: string; postUserHandle?: string; postLocationLabel?: string; postAuthorAvatarUrl?: string; postCreatedAt?: string; postId?: string; postUserAccountType?: string | null; videoPosterUrl?: string; priority?: boolean; tileMode?: boolean }) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [burst, setBurst] = React.useState(false);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  // Only the clip near the screen should download. Every mounted mp4 was
  // taking a connection, so cards further down stayed on the loader.
  const [mountVideoSrc, setMountVideoSrc] = React.useState(priority);
  const mountVideoSrcRef = React.useRef(priority);
  mountVideoSrcRef.current = mountVideoSrc;
  const [hasError, setHasError] = React.useState(false);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [showControls, setShowControls] = React.useState(false);
  const [isMuted, setIsMuted] = React.useState(getGlobalVideoMuted);
  const [, setIsPaused] = React.useState(false);
  const autoplayTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [progress, setProgress] = React.useState(0); // 0..1 for video progress
  const [aspectRatio, setAspectRatio] = React.useState<number | null>(null); // width/height ratio
  const [carouselFrameAspectRatio, setCarouselFrameAspectRatio] = React.useState<number | null>(null); // lock frame to first carousel item
  const imageSizeByUrlRef = React.useRef(new Map<string, { width: number; height: number }>());
  const [imageSizeTick, setImageSizeTick] = React.useState(0);
  const rememberStillSize = React.useCallback((src: string | undefined, width: number, height: number) => {
    if (!src || !(width > 0) || !(height > 0)) return;
    const prev = imageSizeByUrlRef.current.get(src);
    if (prev && prev.width === width && prev.height === height) return;
    imageSizeByUrlRef.current.set(src, { width, height });
    setImageSizeTick((n) => n + 1);
  }, []);
  const [tapPosition, setTapPosition] = React.useState<{ x: number; y: number } | null>(null);
  const lastTap = React.useRef<number>(0);
  const touchHandled = React.useRef<boolean>(false);
  const singleTapTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartPointRef = React.useRef<{ x: number; y: number } | null>(null);
  const touchMovedRef = React.useRef(false);
  const loadedMediaUrlsRef = React.useRef(new Set<string>());
  /** Avoid opening Scenes twice when both touchend and click fire (mobile). */
  const openScenesCooldownRef = React.useRef(0);
  const isProcessingDoubleTap = React.useRef<boolean>(false);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const carouselVideoRefs = React.useRef<Array<HTMLVideoElement | null>>([]);
  const feedVideoInViewRef = React.useRef(false);
  const feedPlayCountRef = React.useRef(0);
  const feedTwoPlayHoldRef = React.useRef(false);
  const [feedTwoPlayHold, setFeedTwoPlayHold] = React.useState(false);
  const imageRef = React.useRef<HTMLImageElement>(null);
  const observerRef = React.useRef<IntersectionObserver | null>(null);
  const mediaContainerRef = React.useRef<HTMLDivElement>(null);
  const carouselTrackRef = React.useRef<HTMLDivElement>(null);
  const carouselScrollSkipRef = React.useRef(false);
  const carouselLastEmittedRef = React.useRef(0);
  const carouselScrollRafRef = React.useRef<number | null>(null);
  const [containerSize, setContainerSize] = React.useState({ width: 0, height: 0 });


  // Old clips are stored as http://192.168.x.x:8000 or localhost:8000. The phone
  // page is on :5173, and that port is the one that can fetch the file.
  const rewriteMediaUrl = React.useCallback((u: string): string => {
    if (!u || typeof u !== 'string') return u;
    if (u.startsWith('blob:')) return resolveMockFeedVideoUrl(u);
    return resolveMockFeedVideoUrl(rewriteMediaUrlForClient(u));
  }, []);

  // Determine if we have multiple media items (carousel); rewrite URLs for network (e.g. phone)
  const rawItems: Array<{ url: string; type: 'image' | 'video' | 'text'; duration?: number; effects?: Array<any>; text?: string; textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string } }> = mediaItems && mediaItems.length > 0 ? mediaItems : (url ? [{ url, type: (mediaType || 'image') as 'image' | 'video' }] : []);
  const items = React.useMemo(
    () => rawItems.map((it) => (it.url ? { ...it, url: rewriteMediaUrl(it.url) } : it)),
    [mediaItems, url, mediaType, rewriteMediaUrl]
  );
  const [currentIndex, setCurrentIndex] = React.useState(0);
  const hasMultipleItems = items.length > 1;
  const currentItem = items[currentIndex];
  const currentIndexRef = React.useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const hasFeedVideo = items.some((item) => item.type === 'video' && !!item.url);
  const feedPoster = React.useMemo(() => {
    const fromItem = currentItem?.type === 'video'
      ? (currentItem as { posterUrl?: string }).posterUrl
      : '';
    const raw = fromItem
      || videoPosterUrl
      || siblingJpegFromVideoUrl(currentItem?.type === 'video' ? currentItem.url : undefined);
    return raw ? rewriteMediaUrl(raw) : '';
  }, [currentItem, videoPosterUrl, rewriteMediaUrl]);
  const imageOnlyItems = React.useMemo(
    () => items.filter((it) => it.type === 'image' && it.url),
    [items]
  );
  const openImageFullscreen = React.useCallback(() => {
    if (imageOnlyItems.length === 0 || !onOpenImageFullscreen) return;
    const el = mediaContainerRef.current;
    if (el) {
      onOpenImageFullscreen(el.getBoundingClientRect());
    } else {
      onOpenImageFullscreen(new DOMRect(0, 0, window.innerWidth, window.innerHeight));
    }
  }, [imageOnlyItems.length, onOpenImageFullscreen]);
  const [lowBandwidthMode, setLowBandwidthMode] = React.useState(false);
  const [autoplayPref, setAutoplayPref] = React.useState<'always' | 'wifi' | 'never'>(() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FEED_AUTOPLAY_PREF_KEY) : null;
      if (raw === 'always' || raw === 'wifi' || raw === 'never') return raw;
    } catch {
      /* ignore */
    }
    return 'wifi';
  });

  React.useEffect(() => {
    setCarouselFrameAspectRatio(null);
    carouselLastEmittedRef.current = 0;
    setCurrentIndex(0);
    if (carouselTrackRef.current) {
      carouselTrackRef.current.scrollLeft = 0;
    }
  }, [items.length, items[0]?.url, items[0]?.type, postId]);

  React.useEffect(() => {
    const conn = (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean; addEventListener?: (type: string, cb: () => void) => void; removeEventListener?: (type: string, cb: () => void) => void } }).connection
      : undefined);
    const readLowBandwidth = () => {
      const et = conn?.effectiveType || '';
      const saveData = !!conn?.saveData;
      const slowNetwork = et === 'slow-2g' || et === '2g';
      setLowBandwidthMode(saveData || slowNetwork);
    };
    readLowBandwidth();
    if (conn?.addEventListener) {
      conn.addEventListener('change', readLowBandwidth);
      return () => conn.removeEventListener?.('change', readLowBandwidth);
    }
    return;
  }, []);

  React.useEffect(() => {
    const handlePrefChanged = (ev: Event) => {
      const next = (ev as CustomEvent<{ pref?: string }>).detail?.pref;
      if (next === 'always' || next === 'wifi' || next === 'never') {
        setAutoplayPref(next);
      }
    };
    window.addEventListener(FEED_AUTOPLAY_PREF_EVENT, handlePrefChanged as EventListener);
    return () => window.removeEventListener(FEED_AUTOPLAY_PREF_EVENT, handlePrefChanged as EventListener);
  }, []);

  // Preload adjacent carousel media so swipe transitions feel instant.
  React.useEffect(() => {
    if (!hasMultipleItems) return;
    const next = items[currentIndex + 1];
    const prev = items[currentIndex - 1];
    [next, prev].forEach((candidate) => {
      if (!candidate?.url) return;
      if (candidate.type === 'image') {
        const img = new Image();
        img.src = candidate.url;
      } else if (candidate.type === 'video' && mountVideoSrc) {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.src = candidate.url;
      }
    });
  }, [hasMultipleItems, currentIndex, items, mountVideoSrc]);

  // Thumbnail rail tap: scroll feed carousel track (not index-swap — avoids flash on mobile).
  React.useEffect(() => {
    if (!hasMultipleItems) return;
    if (typeof activeCarouselIndex !== 'number') return;
    const safeIndex = Math.max(0, Math.min(activeCarouselIndex, items.length - 1));
    if (safeIndex === carouselLastEmittedRef.current) return;
    const track = carouselTrackRef.current;
    if (track && track.clientWidth > 0) {
      carouselScrollSkipRef.current = true;
      track.scrollTo({ left: safeIndex * track.clientWidth, behavior: 'auto' });
      requestAnimationFrame(() => {
        carouselScrollSkipRef.current = false;
      });
    }
    carouselLastEmittedRef.current = safeIndex;
    if (safeIndex !== currentIndex) setCurrentIndex(safeIndex);
  }, [activeCarouselIndex, hasMultipleItems, items.length, postId]);

  const onCarouselTrackScroll = React.useCallback(() => {
    if (carouselScrollSkipRef.current) return;
    if (carouselScrollRafRef.current != null) return;
    carouselScrollRafRef.current = requestAnimationFrame(() => {
      carouselScrollRafRef.current = null;
      const track = carouselTrackRef.current;
      if (!track) return;
      const w = track.clientWidth;
      if (!w) return;
      const idx = Math.round(track.scrollLeft / w);
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      if (clamped === currentIndex) return;
      carouselLastEmittedRef.current = clamped;
      setCurrentIndex(clamped);
      onCarouselIndexChange?.(clamped);
    });
  }, [currentIndex, items.length, onCarouselIndexChange]);

  // Update container size for stickers
  React.useEffect(() => {
    if (mediaContainerRef.current && stickers && stickers.length > 0) {
      const updateSize = () => {
        const rect = mediaContainerRef.current?.getBoundingClientRect();
        if (rect) {
          setContainerSize({ width: rect.width, height: rect.height });
        }
      };
      updateSize();
      window.addEventListener('resize', updateSize);
      const observer = new ResizeObserver(updateSize);
      if (mediaContainerRef.current) {
        observer.observe(mediaContainerRef.current);
      }
      return () => {
        window.removeEventListener('resize', updateSize);
        observer.disconnect();
      };
    }
  }, [stickers, url, currentIndex]);

  // Video control functions
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _togglePlayPause = () => {
    if (videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play().catch((error) => {
          console.error('Error playing video:', error);
        });
        setIsPlaying(true);
        setShowControls(false);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
        setShowControls(true);
      }
    }
  };

  // Removed duplicate handleVideoClick and handleVideoTouch - using unified handleTap instead

  const toggleMute = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setIsMuted(prev => {
      const newMuted = !prev;
      setGlobalVideoMuted(newMuted);
      // Update video element directly for immediate feedback
      if (videoRef.current) {
        videoRef.current.muted = newMuted;
      }
      // Store mute state for seamless transition to Scenes
      if (postId && videoMutedMap) {
        videoMutedMap.set(postId, newMuted);
      }
      return newMuted;
    });
  };

  React.useEffect(() => {
    const onGlobalMutedChanged = (event: Event) => {
      const muted = (event as CustomEvent<{ muted?: boolean }>).detail?.muted;
      if (typeof muted === 'boolean') setIsMuted(muted);
    };
    window.addEventListener(GLOBAL_VIDEO_MUTED_EVENT, onGlobalMutedChanged as EventListener);
    return () => window.removeEventListener(GLOBAL_VIDEO_MUTED_EVENT, onGlobalMutedChanged as EventListener);
  }, []);

  const toggleGlobalMute = React.useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      setGlobalVideoMuted(next);
      return next;
    });
  }, []);

  // Restore video time when video loads (if returning from Scenes)
  React.useEffect(() => {
    if (currentItem?.type === 'video' && videoRef.current && postId && videoTimesMap) {
      const savedTime = videoTimesMap.get(postId);
      if (savedTime !== undefined && savedTime > 0) {
        const handleLoadedData = () => {
          if (videoRef.current && savedTime < videoRef.current.duration) {
            videoRef.current.currentTime = savedTime;
          }
        };
        videoRef.current.addEventListener('loadeddata', handleLoadedData);
        // Also try to set immediately if already loaded
        if (videoRef.current.readyState >= 2 && savedTime < videoRef.current.duration) {
          videoRef.current.currentTime = savedTime;
        }
        return () => {
          if (videoRef.current) {
            videoRef.current.removeEventListener('loadeddata', handleLoadedData);
          }
        };
      }
    }
  }, [currentItem?.type, postId]);

  // Listen for resume video events (when returning from Scenes)
  React.useEffect(() => {
    if (!postId || currentItem?.type !== 'video') return;
    
    const handleResume = (e: CustomEvent) => {
      try {
        const v = videoRef.current;
        if (!v || e.detail?.time == null) return;
        const resumeTime = Number(e.detail.time);
        if (!Number.isFinite(resumeTime)) return;
        videoTimesMap.set(postId, resumeTime);
        const duration = Number(v.duration);
        if (Number.isFinite(duration) && resumeTime < duration) {
          v.currentTime = resumeTime;
          const checkAndPlay = () => {
            try {
              const v2 = videoRef.current;
              if (v2?.paused && !isFeedAudioHeld()) {
                const rect = v2.getBoundingClientRect();
                const isInView = rect.top < window.innerHeight && rect.bottom > 0;
                if (isInView) {
                  v2.play().catch(() => {});
                  setIsPlaying(true);
                }
              }
            } catch (_) {}
          };
          checkAndPlay();
          setTimeout(checkAndPlay, 200);
        }
      } catch (err) {
        console.warn('Resume video handler error:', err);
      }
    };
    
    window.addEventListener(`resumeVideo-${postId}`, handleResume as EventListener);
    return () => {
      window.removeEventListener(`resumeVideo-${postId}`, handleResume as EventListener);
    };
  }, [postId, currentItem?.type]);

  // Listen for Scenes opening to pause feed video smoothly
  React.useEffect(() => {
    if (!postId || currentItem?.type !== 'video') return;
    
    const handleScenesOpening = () => {
      // Pause feed video when Scenes opens (after a brief delay for smooth transition)
      setTimeout(() => {
        if (videoRef.current && !videoRef.current.paused) {
          // Save current time
          if (postId && videoTimesMap) {
            videoTimesMap.set(postId, videoRef.current.currentTime);
          }
          videoRef.current.pause();
          setIsPlaying(false);
        }
      }, 150); // Small delay to allow Scenes video to sync
    };
    
    window.addEventListener(`scenesOpening-${postId}`, handleScenesOpening as EventListener);
    return () => {
      window.removeEventListener(`scenesOpening-${postId}`, handleScenesOpening as EventListener);
    };
  }, [postId, currentItem?.type]);

  // Keep only one feed video actively playing at a time.
  React.useEffect(() => {
    if (!postId || currentItem?.type !== 'video') return;
    const handleActiveVideoChange = (ev: Event) => {
      const activePostId = (ev as CustomEvent<{ postId?: string }>).detail?.postId;
      if (!activePostId || String(activePostId) === String(postId)) return;
      const v = videoRef.current;
      if (!v || v.paused) return;
      try {
        if (postId && videoTimesMap) {
          videoTimesMap.set(postId, v.currentTime);
        }
        v.pause();
        setIsPlaying(false);
      } catch (err) {
        console.warn('Error pausing non-active feed video:', err);
      }
    };
    window.addEventListener(FEED_ACTIVE_VIDEO_EVENT, handleActiveVideoChange as EventListener);
    return () => {
      window.removeEventListener(FEED_ACTIVE_VIDEO_EVENT, handleActiveVideoChange as EventListener);
    };
  }, [postId, currentItem?.type]);

  const pauseCarouselExcept = React.useCallback((activeIndex: number) => {
    carouselVideoRefs.current.forEach((el, index) => {
      if (!el || index === activeIndex) return;
      try {
        el.pause();
      } catch {
        /* ignore */
      }
    });
  }, []);

  const playActiveFeedVideo = React.useCallback(() => {
    const activeIndex = currentIndexRef.current;
    const active = hasMultipleItems
      ? carouselVideoRefs.current[activeIndex] || null
      : videoRef.current;
    if (active) videoRef.current = active;
    pauseCarouselExcept(activeIndex);
    if (!feedVideoInViewRef.current || items[activeIndex]?.type !== 'video' || !active) return;
    if (feedTwoPlayHoldRef.current) {
      active.pause();
      setIsPlaying(false);
      return;
    }
    if (isFeedAudioHeld()) {
      active.pause();
      setIsPlaying(false);
      return;
    }
    const allowAutoplay = autoplayPref === 'always' || (autoplayPref === 'wifi' && !lowBandwidthMode);
    if (!allowAutoplay) return;
    active.preload = 'auto';
    active.muted = isMuted;
    const resumeMuted = () => {
      if (active.muted) return;
      active.muted = true;
      active.play().catch(() => {});
    };
    active.play().then(() => {
      if (active.paused) resumeMuted();
    }).catch((err) => {
      if (err?.name === 'NotAllowedError') {
        resumeMuted();
        return;
      }
      if (err?.name !== 'NotSupportedError' && !String(err?.message || '').includes('no supported source')) {
        console.warn('Video play failed:', err);
      }
    });
    setIsPlaying(true);
  }, [autoplayPref, hasMultipleItems, isMuted, items, lowBandwidthMode, pauseCarouselExcept]);

  React.useEffect(() => {
    const node = mediaContainerRef.current;
    if (!hasFeedVideo || !node) return;
    const scrollRoot = node.closest('.overflow-y-auto') as HTMLElement | null;
    const obs = new IntersectionObserver((entries) => {
      const near = entries.some((entry) => entry.isIntersecting);
      mountVideoSrcRef.current = near;
      setMountVideoSrc(near);
      if (near) return;
      const v = videoRef.current;
      if (!v) return;
      try { v.pause(); } catch { /* ignore */ }
      v.removeAttribute('src');
      // Empty load aborts the download so a later card can use the connection.
      try { v.load(); } catch { /* ignore */ }
    }, { root: scrollRoot, rootMargin: '70% 0px', threshold: 0 });
    obs.observe(node);
    return () => obs.disconnect();
  }, [hasFeedVideo, postId]);

  // Intersection Observer for auto-play (wrapped in try/catch for mobile â€“ avoids "Something went wrong" on phone)
  React.useEffect(() => {
    const root = mediaContainerRef.current;
    if (!hasFeedVideo || !root) return;
    try {
      const scrollRoot = root.closest('.overflow-y-auto') as HTMLElement | null;
      observerRef.current = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            try {
              if (postId) {
                if (entry.isIntersecting) feedVideoVisibility.set(postId, entry.intersectionRatio);
                else feedVideoVisibility.delete(postId);
              }
              let bestId = '';
              let bestRatio = 0;
              feedVideoVisibility.forEach((ratio, id) => {
                if (ratio > bestRatio) {
                  bestRatio = ratio;
                  bestId = id;
                }
              });
              const minRatio = lowBandwidthMode ? 0.5 : 0.2;
              const isMostVisible = !!postId && bestId === postId && bestRatio >= minRatio;
              if (isMostVisible) {
                feedVideoInViewRef.current = true;
                const activeIndex = currentIndexRef.current;
                const v = hasMultipleItems
                  ? carouselVideoRefs.current[activeIndex] || videoRef.current
                  : videoRef.current;
                if (v) videoRef.current = v;
                if (v && items[activeIndex]?.type === 'video') {
                  const duration = Number(v.duration);
                  const validDuration = Number.isFinite(duration) && duration > 0;
                  if (postId && videoTimesMap && validDuration) {
                    const savedTime = videoTimesMap.get(postId);
                    if (savedTime !== undefined && savedTime > 0 && savedTime < duration) {
                      v.currentTime = savedTime;
                    }
                  }
                  const allowAutoplay =
                    autoplayPref === 'always' || (autoplayPref === 'wifi' && !lowBandwidthMode);
                  const visibilityGate = true;
                  pauseCarouselExcept(activeIndex);
                  if (v) v.preload = 'auto';
                  if (feedTwoPlayHoldRef.current) {
                    v.pause();
                    setIsPlaying(false);
                  } else if (allowAutoplay && visibilityGate) {
                    const now = Date.now();
                    const sinceLast = now - lastFeedAutoplayAtMs;
                    const minGapMs = 320;
                    const delayMs = sinceLast >= minGapMs ? 0 : (minGapMs - sinceLast);
                    if (autoplayTimerRef.current) {
                      clearTimeout(autoplayTimerRef.current);
                      autoplayTimerRef.current = null;
                    }
                    autoplayTimerRef.current = setTimeout(() => {
                      if (isFeedAudioHeld()) {
                        v.pause();
                        setIsPlaying(false);
                        autoplayTimerRef.current = null;
                        return;
                      }
                      window.dispatchEvent(new CustomEvent(FEED_ACTIVE_VIDEO_EVENT, { detail: { postId } }));
                      v.preload = 'auto';
                      v.play().catch((err) => {
                        if (err?.name === 'NotAllowedError' && !v.muted) {
                          v.muted = true;
                          v.play().catch(() => {});
                          return;
                        }
                        // NotSupportedError = no/invalid src; expected for placeholder or failed loads
                        if (err?.name !== 'NotSupportedError' && !String(err?.message || '').includes('no supported source')) {
                          console.warn('Video play failed:', err);
                        }
                      });
                      lastFeedAutoplayAtMs = Date.now();
                      setIsPlaying(true);
                      autoplayTimerRef.current = null;
                    }, delayMs);
                  }
                }
              } else {
                feedVideoInViewRef.current = false;
                feedPlayCountRef.current = 0;
                feedTwoPlayHoldRef.current = false;
                setFeedTwoPlayHold(false);
                pauseCarouselExcept(-1);
                const v = videoRef.current;
                if (v) {
                  if (autoplayTimerRef.current) {
                    clearTimeout(autoplayTimerRef.current);
                    autoplayTimerRef.current = null;
                  }
                  if (postId && videoTimesMap) {
                    videoTimesMap.set(postId, v.currentTime);
                  }
                  v.pause();
                  setIsPlaying(false);
                  setShowControls(false);
                }
              }
            } catch (err) {
              console.warn('IntersectionObserver callback error (mobile):', err);
            }
          });
        },
        { root: scrollRoot || null, threshold: [0.2, 0.5, 0.9] }
      );
      observerRef.current.observe(root);
    } catch (err) {
      console.warn('IntersectionObserver setup error:', err);
    }

    return () => {
      if (postId) feedVideoVisibility.delete(postId);
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
      if (autoplayTimerRef.current) {
        clearTimeout(autoplayTimerRef.current);
        autoplayTimerRef.current = null;
      }
    };
  }, [hasFeedVideo, hasMultipleItems, items, postId, lowBandwidthMode, autoplayPref, pauseCarouselExcept]);

  // Add yours / camera roll sits over the feed. Keep the clip quiet until that picker closes.
  React.useEffect(() => {
    if (currentItem?.type !== 'video') return;
    const onHold = (event: Event) => {
      const held = (event as CustomEvent<{ held?: boolean }>).detail?.held === true;
      if (held) {
        if (autoplayTimerRef.current) {
          clearTimeout(autoplayTimerRef.current);
          autoplayTimerRef.current = null;
        }
        carouselVideoRefs.current.forEach((el) => {
          try {
            el?.pause();
          } catch {
            /* ignore */
          }
        });
        videoRef.current?.pause();
        setIsPlaying(false);
        return;
      }
      if (feedVideoInViewRef.current) playActiveFeedVideo();
    };
    window.addEventListener(FEED_AUDIO_HOLD_EVENT, onHold as EventListener);
    return () => window.removeEventListener(FEED_AUDIO_HOLD_EVENT, onHold as EventListener);
  }, [currentItem?.type, playActiveFeedVideo]);

  // Swiping a carousel moves the playable file. Play the slide in view and stop the others.
  React.useEffect(() => {
    if (!hasMultipleItems) return;
    const active = carouselVideoRefs.current[currentIndex] || null;
    if (active) videoRef.current = active;
    pauseCarouselExcept(currentIndex);
    if (feedVideoInViewRef.current && currentItem?.type === 'video') {
      playActiveFeedVideo();
    }
  }, [currentIndex, currentItem?.type, hasMultipleItems, pauseCarouselExcept, playActiveFeedVideo]);

  // Sync video muted state with isMuted state
  React.useEffect(() => {
    if (videoRef.current && currentItem?.type === 'video') {
      videoRef.current.muted = isMuted;
      // Store mute state for seamless transition to Scenes
      if (postId && videoMutedMap) {
        videoMutedMap.set(postId, isMuted);
      }
    }
  }, [isMuted, currentItem?.type, postId]);

  // Video event handlers
  const handleVideoLoad = () => {
    setIsLoading(false);
    setHasError(false);
    // Get video dimensions to calculate aspect ratio
    if (videoRef.current) {
      const video = videoRef.current;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        // Keep this as height/width so image + video sizing use one consistent axis.
        const nextRatio = video.videoHeight / video.videoWidth;
        setAspectRatio(nextRatio);
        if (hasMultipleItems && currentIndex === 0) {
          setCarouselFrameAspectRatio(nextRatio);
        }
      }
    }
  };

  const handleVideoError = (_e: React.SyntheticEvent<HTMLVideoElement>) => {
    if (!mountVideoSrcRef.current) return;
    const v = videoRef.current;
    const src = v?.currentSrc || v?.src || currentItem?.url || '';
    if (
      v &&
      src.includes('/demo-videos/') &&
      !src.includes(MOCK_FEED_VIDEO_REMOTE_FALLBACK)
    ) {
      v.src = MOCK_FEED_VIDEO_REMOTE_FALLBACK;
      v.load();
      setIsLoading(true);
      setHasError(false);
      return;
    }
    setIsLoading(false);
    setHasError(true);
  };

  // Image load handler to detect aspect ratio with Instagram clamping
  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    setIsLoading(false);
    setHasError(false);
    const img = e.currentTarget;
    if (currentItem?.url) {
      loadedMediaUrlsRef.current.add(currentItem.url);
    }
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      rememberStillSize(currentItem?.url, img.naturalWidth, img.naturalHeight);
      rememberStillSize(img.currentSrc || img.src, img.naturalWidth, img.naturalHeight);
    }
  };

  const handleImageError = () => {
    setIsLoading(false);
    setHasError(true);
  };

  const handleVideoPlay = () => {
    setIsPlaying(true);
    setIsPaused(false);
    setShowControls(false);
    if (postId) {
      window.dispatchEvent(new CustomEvent('feedVideoPlaying', { detail: { postId } }));
    }
  };

  const handleVideoPause = () => {
    setIsPlaying(false);
    setIsPaused(true);
    setShowControls(true);
  };

  async function handleTap(e?: React.MouseEvent | React.TouchEvent) {
    // Prevent processing if already handling a double tap
    if (isProcessingDoubleTap.current) {
      return;
    }

    const now = Date.now();
    const timeSinceLastTap = now - lastTap.current;

    // Clear any pending single tap action
    if (singleTapTimer.current) {
      clearTimeout(singleTapTimer.current);
      singleTapTimer.current = null;
    }

    if (timeSinceLastTap < DOUBLE_TAP_THRESHOLD) {
      // Double tap detected
      isProcessingDoubleTap.current = true;

      // Get tap position relative to media container
      let tapX = 0;
      let tapY = 0;
      let clientX = 0;
      let clientY = 0;

      if (mediaContainerRef.current && e) {
        const rect = mediaContainerRef.current.getBoundingClientRect();

        if ('touches' in e && e.touches.length > 0) {
          // Touch event - use touch position
          clientX = e.touches[0].clientX;
          clientY = e.touches[0].clientY;
        } else if ('changedTouches' in e && e.changedTouches.length > 0) {
          // Touch end event - use changedTouches
          clientX = e.changedTouches[0].clientX;
          clientY = e.changedTouches[0].clientY;
        } else if ('clientX' in e) {
          // Mouse event
          clientX = e.clientX;
          clientY = e.clientY;
        } else {
          // Fallback to center
          clientX = rect.left + rect.width / 2;
          clientY = rect.top + rect.height / 2;
        }

        tapX = clientX - rect.left;
        tapY = clientY - rect.top;
      } else {
        // Fallback to center if no event or container
        if (mediaContainerRef.current) {
          const rect = mediaContainerRef.current.getBoundingClientRect();
          tapX = rect.width / 2;
          tapY = rect.height / 2;
          clientX = rect.left + tapX;
          clientY = rect.top + tapY;
        }
      }

      // Set tap position for heart animation
      setTapPosition({ x: tapX, y: tapY });

      // Trigger heart animation callback
      if (onHeartAnimation) {
        onHeartAnimation(clientX, clientY);
      }

      // Show burst animation (clear on timer so UI never waits on API)
      setBurst(true);
      onDoubleLike().catch(error => console.error('Error in double tap like:', error));

      setTimeout(() => {
        setBurst(false);
      }, ANIMATION_DURATIONS.HEART_BURST);

      setTimeout(() => {
        setTapPosition(null);
        isProcessingDoubleTap.current = false;
      }, ANIMATION_DURATIONS.HEART_POPUP);
    } else {
      // Single tap - wait to see if it's actually a double tap
      singleTapTimer.current = setTimeout(() => {
        // Only process single tap if no second tap came within threshold
        if (!isProcessingDoubleTap.current) {
          // One tap opens fullscreen. Photos use the still viewer; videos open Scenes.
          if (currentItem?.type === 'image') {
            openImageFullscreen();
          } else if (currentItem?.type === 'video') {
            handleOpenScenesPress();
          }
        }
        singleTapTimer.current = null;
      }, DOUBLE_TAP_THRESHOLD);
    }

    // Always update lastTap for next potential double-tap
    lastTap.current = now;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    // Carousel uses native horizontal scroll on the track (mobile Chrome feed).
    if (touchMovedRef.current) {
      touchMovedRef.current = false;
      touchStartPointRef.current = null;
      return;
    }
    try {
      e.preventDefault(); // Can throw on mobile if listener is passive
    } catch (_) {
      // Ignore â€“ some mobile browsers don't allow preventDefault in passive touch
    }
    touchHandled.current = true;
    try {
      handleTap(e);
    } catch (err) {
      console.warn('Media handleTap error (touch):', err);
    }
    setTimeout(() => {
      touchHandled.current = false;
    }, 400);
    touchStartPointRef.current = null;
  }

  function handleClick(e: React.MouseEvent) {
    if (touchHandled.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    try {
      handleTap(e);
    } catch (err) {
      console.warn('Media handleTap error (click):', err);
    }
  }

  // Set loading to false after timeout (fallback if image doesn't load)
  React.useEffect(() => {
    if (currentItem?.type === 'image' && isLoading) {
      const timeout = setTimeout(() => {
        console.warn('Image load timeout, setting loading to false');
        setIsLoading(false);
      }, 10000); // 10 second timeout
      return () => clearTimeout(timeout);
    }
  }, [currentItem?.type, isLoading]);

  React.useEffect(() => {
    return () => {
      if (singleTapTimer.current) {
        clearTimeout(singleTapTimer.current);
        singleTapTimer.current = null;
      }
      // Reset double tap processing state
      isProcessingDoubleTap.current = false;
      // Clear tap position
      setTapPosition(null);
      setBurst(false);
    };
  }, [currentIndex]); // Reset when switching media items

  // Reset video state when switching items (single-item only; carousel uses scroll track).
  React.useEffect(() => {
    if (hasMultipleItems) return;
    setAspectRatio(null);
    if (currentItem?.type === 'video' && videoRef.current) {
      const video = videoRef.current;
      setIsPlaying(false);
      setIsPaused(false);
      setShowControls(false);
      setProgress(0);
      // Do not call load() here. That aborted the fetch, and with the spinner
      // waiting on loaded data the card stayed on the spinner.
      if (video.readyState >= 1 && !video.error) {
        setIsLoading(false);
        setHasError(false);
      } else {
        setIsLoading(true);
      }
    } else if (currentItem?.type === 'image') {
      const url = currentItem.url;
      if (hasMultipleItems && url && loadedMediaUrlsRef.current.has(url)) {
        setIsLoading(false);
        setHasError(false);
        setIsPlaying(false);
        setShowControls(false);
        setProgress(0);
        return;
      }
      // Check if image is already loaded (cached images)
      setTimeout(() => {
        if (imageRef.current && imageRef.current.complete && imageRef.current.naturalWidth > 0) {
          setIsLoading(false);
          rememberStillSize(url, imageRef.current.naturalWidth, imageRef.current.naturalHeight);
        } else {
          setIsLoading(true);
        }
      }, 0);
      setIsPlaying(false);
      setShowControls(false);
      setProgress(0);
    }
  }, [currentIndex, currentItem?.type, currentItem?.url, hasMultipleItems]);

  React.useEffect(() => {
    loadedMediaUrlsRef.current.clear();
    setCarouselFrameAspectRatio(null);
  }, [postId]);

  // Check if image is already loaded (for cached images)
  React.useEffect(() => {
    if (currentItem?.type === 'image' && imageRef.current) {
      // Check immediately if image is already loaded
      if (imageRef.current.complete && imageRef.current.naturalWidth > 0) {
        setIsLoading(false);
        rememberStillSize(currentItem.url, imageRef.current.naturalWidth, imageRef.current.naturalHeight);
      }
    }
  }, [currentItem?.url, currentItem?.type, aspectRatio]);

  // If this is a text-only post, render TextCard
  if (text && !url && (!mediaItems || mediaItems.length === 0)) {
    // textStyle will be passed from the post object
    return null; // Will be handled by FeedCard
  }

  // If no media at all, return null
  if (!currentItem) {
    return null;
  }

  function handleNext() {
    if (hasMultipleItems && currentIndex < items.length - 1) {
      setCurrentIndex((prev) => {
        const nextIndex = prev + 1;
        return nextIndex < items.length ? nextIndex : prev;
      });
    }
  }

  function handlePrevious() {
    if (hasMultipleItems) {
      setCurrentIndex((prev) => (prev - 1 + items.length) % items.length);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function _handleDotClick(index: number) {
    setCurrentIndex(index);
  }

  // Calculate container style with Instagram aspect ratio clamping
  const containerStyle: React.CSSProperties = React.useMemo(() => {
    const FEED_TARGET_ASPECT = 5 / 4; // Instagram portrait max in height/width terms
    const FEED_MIN_ASPECT = 3 / 4; // avoid tiny landscape cards in feed
    if (tileMode) {
      return {
        width: '100%',
        height: '100%',
        maxHeight: 'none',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
      };
    }

    // Stills follow the phone card: portrait capped at 4:5, landscape at its own ratio,
    // unknown at 16:9. Height comes from the card width, not the browser window.
    if (currentItem?.type === 'image') {
      const still = currentItem.url ? imageSizeByUrlRef.current.get(currentItem.url) : undefined;
      const ratio = feedCardAspectRatio(still?.width, still?.height);
      return {
        width: '100%',
        aspectRatio: String(ratio),
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
        backgroundColor: '#000000',
      };
    }

    const FEED_VIDEO_LANDSCAPE_ASPECT = 9 / 16;
    const activeAspectRatio = hasMultipleItems
      ? (carouselFrameAspectRatio ?? aspectRatio)
      : aspectRatio;
    if (currentItem?.type === 'video') {
      const isLandscape = activeAspectRatio != null && activeAspectRatio < 1;
      const feedAspect = isLandscape ? FEED_VIDEO_LANDSCAPE_ASPECT : FEED_TARGET_ASPECT;
      return {
        width: '100%',
        aspectRatio: String(1 / feedAspect),
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box'
      };
    }

    // Portrait-first feed policy for remaining media:
    // - keep tall media at 4:5 max
    // - keep normal/square media near natural height
    // - lift very wide media to at least 3:4 so cards still feel immersive
    if (activeAspectRatio) {
      const feedAspect = Math.min(Math.max(activeAspectRatio, FEED_MIN_ASPECT), FEED_TARGET_ASPECT);
      return {
        width: '100%',
        aspectRatio: String(1 / feedAspect),
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box'
      };
    }

    // Default while loading: Instagram-like 4:5 frame.
    return {
      aspectRatio: '4/5',
      width: '100%',
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxSizing: 'border-box'
    };
  }, [aspectRatio, carouselFrameAspectRatio, hasMultipleItems, currentItem?.type, currentItem?.url, imageSizeTick]);

  const replayFeedClip = React.useCallback(() => {
    feedPlayCountRef.current = 0;
    feedTwoPlayHoldRef.current = false;
    setFeedTwoPlayHold(false);
    const v = videoRef.current;
    if (!v) return;
    try {
      v.currentTime = 0;
    } catch {
      /* ignore */
    }
    v.play().catch(() => {});
    setIsPlaying(true);
  }, []);

  const handleFeedVideoEnded = React.useCallback((e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const active = videoRef.current;
    if (active && v !== active) return;
    if (!feedVideoInViewRef.current || feedTwoPlayHoldRef.current) return;
    const next = feedPlayCountRef.current + 1;
    feedPlayCountRef.current = next;
    if (next < 2) {
      try {
        v.currentTime = 0;
        v.play().catch(() => {});
      } catch {
        /* player may already be released */
      }
      return;
    }
    feedTwoPlayHoldRef.current = true;
    setFeedTwoPlayHold(true);
    const endAt = v.duration > 0.2 ? Math.max(0, v.duration - 0.05) : 0;
    try {
      if (endAt > 0) v.currentTime = endAt;
    } catch {
      /* keep the frame the video already stopped on */
    }
    try {
      v.pause();
    } catch {
      /* ignore */
    }
    setIsPlaying(false);
  }, []);

  const handleOpenScenesPress = React.useCallback(() => {
    const now = Date.now();
    if (now - openScenesCooldownRef.current < 450) return;
    openScenesCooldownRef.current = now;
    if (singleTapTimer.current) {
      clearTimeout(singleTapTimer.current);
      singleTapTimer.current = null;
    }
    if (videoRef.current && postId) {
      const currentTime = videoRef.current.currentTime;
      videoTimesMap.set(postId, currentTime);
      window.dispatchEvent(new CustomEvent(`storeVideoTime-${postId}`, {
        detail: { time: currentTime },
      }));
    }
    onOpenScenes?.();
  }, [onOpenScenes, postId]);

  return (
    <div className={tileMode ? 'mx-0 my-0 select-none w-full h-full' : 'mx-0 my-0 select-none'}>
      <div
        ref={mediaContainerRef}
        data-feed-post-media={postId || undefined}
        role="button"
        tabIndex={0}
        aria-label="Open media. Double tap or press to like"
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onDoubleLike();
          } else if (hasMultipleItems && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            if (e.key === 'ArrowLeft') handlePrevious();
            else handleNext();
          }
        }}
        onClick={handleClick}
        onTouchStart={(e) => {
          // Don't handle touch start if it's a pinch gesture (2 touches) - let zoom component handle it
          if (e.touches.length === 2) {
            return;
          }
          const t = e.touches[0];
          touchStartPointRef.current = { x: t.clientX, y: t.clientY };
          touchMovedRef.current = false;
        }}
        onTouchMove={(e) => {
          // Don't handle touch move if it's a pinch gesture (2 touches) - let zoom component handle it
          if (e.touches.length === 2) {
            return;
          }
          const start = touchStartPointRef.current;
          const t = e.touches[0];
          if (!start || !t) return;
          const dx = Math.abs(t.clientX - start.x);
          const dy = Math.abs(t.clientY - start.y);
          // Small buffer avoids false positives from micro-jitter.
          if (dx > 10 || dy > 10) {
            touchMovedRef.current = true;
          }
        }}
        onTouchEnd={(e) => {
          // Only handle touch end if not a pinch gesture (2 touches)
          if (e.touches.length === 0 || e.changedTouches.length === 1) {
            handleTouchEnd(e);
          }
        }}
        className={
          tileMode
            ? 'feed-post-media-surface relative w-full h-full max-h-none rounded-xl overflow-hidden bg-gray-900 shadow-none'
            : 'feed-post-media-surface relative w-full overflow-hidden bg-gray-900'
        }
        style={containerStyle}
      >
        {hasMultipleItems ? (
          <div
            ref={carouselTrackRef}
            className="flex w-full h-full overflow-x-auto snap-x snap-mandatory scrollbar-hide"
            style={{
              touchAction: 'pan-x pan-y',
              WebkitOverflowScrolling: 'touch',
              overscrollBehaviorX: 'contain',
            }}
            onScroll={onCarouselTrackScroll}
          >
            {items.map((item, slideIndex) => {
              const slideEffects = item.effects || [];
              const hasValidVideoSrc =
                item.type === 'video' && item.url && item.url.trim().length > 0;
              let slideElement: React.ReactNode = hasValidVideoSrc ? (
                <video
                  key={item.url}
                  ref={(node) => {
                    carouselVideoRefs.current[slideIndex] = node;
                    if (slideIndex === currentIndexRef.current) videoRef.current = node;
                  }}
                  src={mountVideoSrc && Math.abs(slideIndex - currentIndex) <= 1 ? item.url : undefined}
                  className="w-full h-full"
                  style={{ objectFit: 'cover' }}
                  poster={feedPoster || undefined}
                  preload={mountVideoSrc ? 'metadata' : 'none'}
                  playsInline
                  muted={isMuted}
                  draggable={false}
                  onContextMenu={(e) => e.preventDefault()}
                  controlsList="nodownload noremoteplayback"
                  onEnded={handleFeedVideoEnded}
                  onLoadedMetadata={() => {
                    if (slideIndex !== currentIndexRef.current) return;
                    handleVideoLoad();
                  }}
                  onLoadedData={(e) => {
                    if (slideIndex !== currentIndexRef.current) return;
                    handleVideoLoad();
                    if (feedVideoInViewRef.current && e.currentTarget.paused) {
                      playActiveFeedVideo();
                    }
                  }}
                  onCanPlay={(e) => {
                    if (slideIndex !== currentIndexRef.current) return;
                    if (feedVideoInViewRef.current && e.currentTarget.paused) {
                      playActiveFeedVideo();
                    }
                  }}
                  onError={handleVideoError}
                />
              ) : item.type === 'video' ? (
                <div className="w-full h-full flex items-center justify-center bg-gray-900">
                  <span className="text-gray-500 text-sm">Video unavailable</span>
                </div>
              ) : (
                <ProgressiveImage
                  src={item.url}
                  alt=""
                  priority={priority && slideIndex === 0}
                  className="w-full h-full"
                  fit={(() => {
                    const size = imageSizeByUrlRef.current.get(item.url);
                    return size && size.width / size.height > 1 ? 'contain' : 'cover';
                  })()}
                  position="center"
                  onLoad={(e) => {
                    if (item.url) loadedMediaUrlsRef.current.add(item.url);
                    if (e?.currentTarget && e.currentTarget.naturalWidth > 0) {
                      rememberStillSize(item.url, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
                    }
                    if (e) handleImageLoad(e);
                  }}
                  onError={handleImageError}
                />
              );
              slideEffects.forEach((effect: EffectConfig) => {
                slideElement = (
                  <EffectWrapper key={`${effect.type}-${slideIndex}`} effect={effect} isActive={true}>
                    {slideElement}
                  </EffectWrapper>
                );
              });
              return (
                <div
                  key={`${postId}-feed-carousel-${slideIndex}-${item.url}`}
                  className="relative w-full h-full shrink-0 grow-0 basis-full snap-center overflow-hidden"
                >
                  {slideElement}
                </div>
              );
            })}
          </div>
        ) : (() => {
          // Get effects for current media item
          const itemEffects = currentItem.effects || [];

          // Handle text-only clips - display as Twitter card preview
          if (currentItem.type === 'text') {
            // Extract text from data URL or use text property
            let textContent = '';
            let textStyle: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string } | undefined;

            if ((currentItem as any).text) {
              textContent = (currentItem as any).text;
              textStyle = (currentItem as any).textStyle;
            } else if (currentItem.url && currentItem.url.startsWith('data:text/plain;base64,')) {
              try {
                const base64Text = currentItem.url.split(',')[1];
                textContent = atob(base64Text);
                textStyle = (currentItem as any).textStyle || { color: '#ffffff', size: 'medium', background: '#000000' };
              } catch (e) {
                console.error('Error decoding text from data URL:', e);
                textContent = 'Text content';
              }
            }

            // Display as Twitter card preview (white card with black text box)
            return (
              <div className="w-full h-full flex items-center justify-center p-4 bg-black">
                <div className="w-full max-w-md rounded-2xl overflow-hidden bg-white border border-gray-200 shadow-2xl" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
                  {/* Post Header */}
                  <div className="flex items-start justify-between px-4 pt-4 pb-3 border-b border-gray-200">
                    <div className="flex items-center gap-3 flex-1">
                      <Avatar
                        src={postUserHandle ? getAvatarForHandle(postUserHandle) : undefined}
                        name={postUserHandle ? postUserHandle.split('@')[0] : 'User'}
                        size="sm"
                      />
                      <div className="flex-1">
                        <h3 className="font-semibold flex items-center gap-1.5 text-gray-900 text-sm">
                          <span>{postUserHandle || 'User'}</span>
                          {postUserHandle && (
                            <VerifiedBadge
                              accountType={postUserAccountType}
                              size={14}
                            />
                          )}
                        </h3>
                        {postCreatedAt && (
                          <div className="text-xs text-gray-600 mt-0.5">
                            <span>{timeAgo(typeof postCreatedAt === 'string' ? parseInt(postCreatedAt) : postCreatedAt)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Text Content - Twitter card style (white card with black text box) */}
                  <div className="p-4 w-full overflow-hidden" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
                    <div className="p-4 rounded-lg bg-black overflow-hidden w-full" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
                      <div className="text-base leading-relaxed whitespace-pre-wrap font-normal text-white break-words w-full" style={{ wordBreak: 'break-word', overflowWrap: 'anywhere', maxWidth: '100%', boxSizing: 'border-box' }}>
                        {textContent}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          // Full-frame video in the feed — contain so vertical overlays are not cropped.
          const hasValidVideoSrc = currentItem.type === 'video' && currentItem.url && currentItem.url.trim().length > 0;
          let mediaElement = hasValidVideoSrc ? (
            <video
              key={currentItem.url}
              ref={videoRef}
              src={mountVideoSrc ? currentItem.url : undefined}
              className="w-full h-full"
              style={{ objectFit: 'cover' }}
              poster={feedPoster || undefined}
              preload={mountVideoSrc ? 'metadata' : 'none'}
              playsInline
              muted={isMuted}
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              controlsList="nodownload noremoteplayback"
              onLoadedMetadata={handleVideoLoad}
              onLoadedData={(e) => {
                handleVideoLoad();
                if (feedVideoInViewRef.current && e.currentTarget.paused) {
                  playActiveFeedVideo();
                }
              }}
              onCanPlay={(e) => {
                if (feedVideoInViewRef.current && e.currentTarget.paused) {
                  playActiveFeedVideo();
                }
              }}
              onError={handleVideoError}
              onPlay={handleVideoPlay}
              onPause={handleVideoPause}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (v && v.duration > 0) {
                  setProgress(v.currentTime / v.duration);
                }
              }}
              onEnded={handleFeedVideoEnded}
            >
              {/* Enable built-in captions if subtitles are enabled */}
              {subtitlesEnabled && (
                <track kind="captions" srcLang="en" label="English" default />
              )}
            </video>
          ) : currentItem.type === 'video' ? (
            // Video with no/invalid src - show error state
            <div className="w-full h-full flex items-center justify-center bg-gray-900">
              <span className="text-gray-500 text-sm">Video unavailable</span>
            </div>
          ) : (
            <ProgressiveImage
              src={currentItem.url}
              alt=""
              priority={priority}
              className="w-full h-full"
              fit={(() => {
                const size = imageSizeByUrlRef.current.get(currentItem.url);
                return size && size.width / size.height > 1 ? 'contain' : 'cover';
              })()}
              position="center"
              onLoad={(e) => {
                // ProgressiveImage passes the event, use it directly
                if (e) {
                  handleImageLoad(e);
                }
              }}
              onError={handleImageError}
            />
          );

          // Apply effects in reverse order (last effect wraps everything)
          itemEffects.forEach((effect: EffectConfig) => {
            mediaElement = (
              <EffectWrapper key={effect.type} effect={effect} isActive={true}>
                {mediaElement}
              </EffectWrapper>
            );
          });

          return (
            <div className="relative w-full h-full">
              <ZoomableMedia>
                {mediaElement}
              </ZoomableMedia>

              {/* Loading Spinner */}
              {isLoading && mountVideoSrc && !feedPoster && (
                <div className="absolute inset-0 flex items-center justify-center bg-gray-900 bg-opacity-50 z-50">
                  <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                </div>
              )}

              {/* Error State */}
              {hasError && (
                <div className="absolute inset-0 flex items-center justify-center bg-gray-900/80 z-50">
                  <div className="text-center text-white px-4">
                    <div className="text-sm font-medium">
                      {currentItem.type === 'video' ? 'Video could not play' : `Failed to load ${currentItem.type}`}
                    </div>
                    <div className="text-xs text-gray-400 mt-1">
                      {currentItem.type === 'video' ? 'Showing cover image · check connection' : 'Check your connection'}
                    </div>
                  </div>
                </div>
              )}

            </div>
          );
        })()}

        {/* Sticker Overlays */}
        {stickers && stickers.length > 0 && containerSize.width > 0 && (
          <>
            {stickers.map((overlay) => (
              <StickerOverlayComponent
                key={overlay.id}
                overlay={overlay}
                onUpdate={() => { }} // Read-only in feed
                onRemove={() => { }} // Read-only in feed
                isSelected={false} // Read-only in feed
                onSelect={() => { }} // Read-only in feed
                containerWidth={containerSize.width}
                containerHeight={containerSize.height}
              />
            ))}
          </>
        )}

        {feedTwoPlayHold && currentItem?.type === 'video' ? (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center px-6"
            style={{ background: 'rgba(0,0,0,0.42)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="w-[255px] rounded-[22px] p-[1.5px]"
              style={{ background: 'linear-gradient(90deg, #22C55E, #FFD400, #FF4D9A)' }}
            >
              <div className="rounded-[20.5px] bg-black px-3.5 pb-2 pt-2.5">
                <div className="mb-2 flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-[1.2px] text-white">
                  {postAuthorAvatarUrl ? (
                    <img src={postAuthorAvatarUrl} alt="" className="h-4 w-4 shrink-0 rounded-full object-cover" />
                  ) : null}
                  <FiMapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">{postLocationLabel || 'Gazetteer'}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    handleOpenScenesPress();
                  }}
                  className="flex h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-black text-sm font-semibold text-white"
                >
                  <FiMaximize2 size={15} />
                  Watch Full Screen
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    replayFeedClip();
                  }}
                  className="mt-1.5 flex w-full items-center justify-center gap-1.5 bg-transparent py-1.5 text-[13px] font-medium text-white"
                >
                  <FiRefreshCw size={14} />
                  Replay Clip
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {currentItem?.type === 'video' ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              toggleGlobalMute();
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
              e.preventDefault();
              toggleGlobalMute();
            }}
            className="absolute bottom-3 right-3 z-30 flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/55 bg-black/70 text-white"
            aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            title={isMuted ? 'Unmute video' : 'Mute video'}
          >
            {isMuted ? <FiVolumeX size={13} /> : <FiVolume2 size={13} />}
          </button>
        ) : null}

        {/* Tagged Users Icon - Bottom of image/video */}
        {(() => {
          const hasTaggedUsers = taggedUsers && Array.isArray(taggedUsers) && taggedUsers.length > 0;
          const hasHandler = !!onShowTaggedUsers;
          const shouldShow = hasTaggedUsers && hasHandler;

          if (hasTaggedUsers && !hasHandler) {
            console.warn('Media: taggedUsers exists but onShowTaggedUsers is missing', { taggedUsers, onShowTaggedUsers });
          }
          if (shouldShow) {
            console.log('Media: Showing tag icon', { taggedUsers, count: taggedUsers.length });
          }

          return shouldShow;
        })() ? (
          <div className="absolute bottom-3 left-3 z-30">
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                // Clear any pending single tap timer to prevent onOpenScenes from firing
                if (singleTapTimer.current) {
                  clearTimeout(singleTapTimer.current);
                  singleTapTimer.current = null;
                }
                onShowTaggedUsers?.();
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                e.preventDefault();
                // Clear any pending single tap timer to prevent onOpenScenes from firing
                if (singleTapTimer.current) {
                  clearTimeout(singleTapTimer.current);
                  singleTapTimer.current = null;
                }
                onShowTaggedUsers?.();
              }}
              className="relative flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/15 bg-black/70 text-white"
              aria-label="View tagged users"
              title={`View ${taggedUsers?.length || 0} tagged ${(taggedUsers?.length || 0) === 1 ? 'person' : 'people'}`}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                className="text-white"
                fill="currentColor"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M12 12C14.21 12 16 10.21 16 8C16 5.79 14.21 4 12 4C9.79 4 8 5.79 8 8C8 10.21 9.79 12 12 12ZM12 14C9.33 14 4 15.34 4 18V20H20V18C20 15.34 14.67 14 12 14Z"
                  fill="currentColor"
                />
              </svg>
              {(taggedUsers?.length || 0) > 1 ? (
                <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#7A8AF0] px-0.5 text-[8px] font-bold leading-none text-white">
                  {(taggedUsers?.length || 0) > 9 ? '9+' : taggedUsers?.length}
                </span>
              ) : null}
            </button>
          </div>
        ) : null}
        {/* Image Text Overlay */}
        {imageText && currentItem?.type === 'image' && (
          <div className="absolute bottom-4 left-4 right-4 z-10">
            <div
              className="px-3 py-2 text-lg font-bold drop-shadow-lg"
              style={{
                background: 'linear-gradient(45deg, #ff6b6b, #4ecdc4, #45b7d1, #96ceb4, #feca57, #ff9ff3)',
                backgroundSize: '300% 300%',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
                animation: 'gradientShift 3s ease-in-out infinite'
              }}
            >
              {imageText}
            </div>
          </div>
        )}
        {/* Double-tap like pop-up - white thumb with green, gold, and pink lines */}
        {tapPosition && (
          <div
            className="absolute pointer-events-none z-50"
            style={{
              left: `${tapPosition.x}px`,
              top: `${tapPosition.y}px`,
              transform: 'translate(-50%, -50%)',
              width: 0,
              height: 0,
            }}
          >
            {/* Radiating lines burst (red & pink) from center - behind thumb */}
            <div
              className="absolute z-0"
              style={{
                left: '50%',
                top: '50%',
                width: '200px',
                height: '200px',
                transform: 'translate(-50%, -50%)',
                animation: 'shortsThumbGlow 0.5s ease-out forwards',
              }}
            >
              <ShortsLikeBurstLines />
            </div>
            {/* Big white thumbs-up icon (center) - on top, always visible */}
            <div
              className="absolute flex items-center justify-center z-10"
              style={{
                left: '50%',
                top: '50%',
                width: '96px',
                height: '96px',
                marginLeft: '-48px',
                marginTop: '-48px',
                animation: 'heartPopUp 0.5s cubic-bezier(0.34, 1.4, 0.64, 1) forwards',
              }}
            >
              <svg className="w-full h-full flex-shrink-0" viewBox="0 0 24 24" fill="none" style={{ filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.4))' }}>
                {/* Material-style thumbs up: arm + thumb/fist so it reads clearly */}
                <path
                  fill="#ffffff"
                  d="M2 9H5V21H2C1.45 21 1 20.55 1 20V10C1 9.45 1.45 9 2 9ZM7.29 7.71L13.69 1.31C13.87 1.13 14.15 1.11 14.35 1.26L15.2 1.9C15.68 2.26 15.9 2.88 15.75 3.47L14.6 8H21C22.1 8 23 8.9 23 10V12.1C23 12.36 22.95 12.62 22.85 12.87L19.76 20.38C19.6 20.76 19.24 21 18.83 21H8C7.45 21 7 20.55 7 20V8.41C7 8.15 7.11 7.89 7.29 7.71Z"
                />
              </svg>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Thumb drop animation component - animates from tap position to like button
function HeartDropAnimation({ startX, startY, targetElement, onComplete }: { startX: number; startY: number; targetElement: HTMLElement; onComplete: () => void }) {
  const [progress, setProgress] = React.useState(0);
  const [endPosition, setEndPosition] = React.useState<{ x: number; y: number } | null>(null);
  const heartRef = React.useRef<HTMLDivElement>(null);
  const animationFrameRef = React.useRef<number | null>(null);
  const startTimeRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!targetElement) return;

    // Get target position (like button center)
    try {
      const rect = targetElement.getBoundingClientRect();
      const targetX = rect.left + rect.width / 2;
      const targetY = rect.top + rect.height / 2;
      setEndPosition({ x: targetX, y: targetY });
      startTimeRef.current = Date.now();

      // Animate using requestAnimationFrame
      const animate = () => {
        if (!startTimeRef.current) return;

        const elapsed = Date.now() - startTimeRef.current;
        const duration = 800; // 800ms
        const t = Math.min(elapsed / duration, 1);

        // Ease-in function
        const eased = t * t;
        setProgress(eased);

        if (t < 1) {
          animationFrameRef.current = requestAnimationFrame(animate);
        } else {
          onComplete();
        }
      };

      animationFrameRef.current = requestAnimationFrame(animate);

      return () => {
        if (animationFrameRef.current) {
          cancelAnimationFrame(animationFrameRef.current);
        }
      };
    } catch (error) {
      console.error('Error calculating heart animation target:', error);
      onComplete();
    }
  }, [targetElement, onComplete]);

  if (!endPosition) return null;

  const deltaX = endPosition.x - startX;
  const deltaY = endPosition.y - startY;
  const currentX = startX + deltaX * progress;
  const currentY = startY + deltaY * progress;
  const scale = 0.9 - (progress * 0.4); // Scale from 0.9 down toward ~0.5
  const opacity = 1 - progress;

  return (
    <div
      ref={heartRef}
      className="fixed pointer-events-none z-[9999]"
      style={{
        left: `${currentX}px`,
        top: `${currentY}px`,
        transform: `translate(-50%, -50%) scale(${scale})`,
        opacity: opacity,
        transition: 'none'
      }}
    >
      <svg className="w-10 h-10 drop-shadow-lg" viewBox="0 0 24 24" fill="none">
        <path
          fill="#ffffff"
          d="M2 9H5V21H2C1.45 21 1 20.55 1 20V10C1 9.45 1.45 9 2 9ZM7.29 7.71L13.69 1.31C13.87 1.13 14.15 1.11 14.35 1.26L15.2 1.9C15.68 2.26 15.9 2.88 15.75 3.47L14.6 8H21C22.1 8 23 8.9 23 10V12.1C23 12.36 22.95 12.62 22.85 12.87L19.76 20.38C19.6 20.76 19.24 21 18.83 21H8C7.45 21 7 20.55 7 20V8.41C7 8.15 7.11 7.89 7.29 7.71Z"
        />
      </svg>
    </div>
  );
}

function EngagementBar({
  post,
  onLike,
  onShare: _onShare,
  onOpenComments,
  onReclip,
  onSave,
  onUnsave,
  currentUserHandle,
  currentUserId,
  showMetricsIcon,
  showBoostButton,
  onBoost,
  onToggleMetrics,
  isMetricsOpen,
  likeButtonRef,
  variant = 'default',
  knownBoosted,
  onShareSuccess
}: {
  post: Post;
  onLike: () => Promise<void>;
  onShare: () => Promise<void>;
  onOpenComments: () => void;
  onReclip: () => Promise<void>;
  onSave?: () => void;
  onUnsave?: () => void;
  currentUserHandle?: string;
  currentUserId?: string;
  showMetricsIcon?: boolean;
  showBoostButton?: boolean;
  onBoost?: () => Promise<void>;
  onToggleMetrics?: () => void;
  isMetricsOpen?: boolean;
  likeButtonRef?: React.RefObject<HTMLButtonElement | null>;
  /** 'boost' = boost page: long boost button + analytics tab only */
  variant?: 'default' | 'boost';
  /** When true, boost button shows Boosted immediately */
  knownBoosted?: boolean;
  /** Called when share to stories succeeds so feed can update share count */
  onShareSuccess?: (postId: string) => void;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [isSaved, setIsSaved] = React.useState(false);
  const [showShareToStoriesModal, setShowShareToStoriesModal] = React.useState(false);
  const [showReclipConfirm, setShowReclipConfirm] = React.useState(false);

  // Check if post is saved
  React.useEffect(() => {
    async function checkIfSaved() {
      if (currentUserId && onSave) {
        try {
          const collections = await getCollectionsForPost(currentUserId, post.id);
          setIsSaved(collections.length > 0);
        } catch (error) {
          console.error('Error checking if post is saved:', error);
        }
      }
    }
    checkIfSaved();
  }, [currentUserId, post.id, onSave]);

  // Listen for save events
  React.useEffect(() => {
    if (!onSave) return;

    const handlePostSaved = () => {
      if (currentUserId) {
        getCollectionsForPost(currentUserId, post.id)
          .then(collections => setIsSaved(collections.length > 0))
          .catch(console.error);
      }
    };

    window.addEventListener(`postSaved-${post.id}`, handlePostSaved);
    return () => {
      window.removeEventListener(`postSaved-${post.id}`, handlePostSaved);
    };
  }, [post.id, currentUserId, onSave]);
  const [liked, setLiked] = React.useState(post.userLiked);
  const [likes, setLikes] = React.useState(post.stats.likes);
  const [views, setViews] = React.useState(post.stats.views);
  const [comments, setComments] = React.useState(post.stats.comments);
  const [shares, setShares] = React.useState(post.stats.shares);
  const [reclips, setReclips] = React.useState(post.stats.reclips);
  const [userReclipped, setUserReclipped] = React.useState(post.userReclipped || false);
  const [busy, setBusy] = React.useState(false);
  const likeCooldownRef = React.useRef(0);

  // Likes sheet (Instagram-style: "Likes and plays" bottom card)
  const [showLikesSheet, setShowLikesSheet] = React.useState(false);
  const [likers, setLikers] = React.useState<PostLiker[]>([]);
  const [likersFollowing, setLikersFollowing] = React.useState<Set<string>>(new Set());
  const [likersLoading, setLikersLoading] = React.useState(false);
  const [sheetLikes, setSheetLikes] = React.useState(0);
  const [sheetViews, setSheetViews] = React.useState(0);
  const [likerQuery, setLikerQuery] = React.useState('');

  const handleToggleFollowFromLikes = React.useCallback(
    async (handle: string) => {
      if (!user) return;
      const uid = user.id;
      const isFollowing = likersFollowing.has(handle);
      const next = !isFollowing;

      setLikersFollowing((prev) => {
        const nextSet = new Set(prev);
        if (next) nextSet.add(handle);
        else nextSet.delete(handle);
        return nextSet;
      });

      try {
        await toggleFollowFromLikesSheet(uid, handle, next);
      } catch {
        setLikersFollowing((prev) => {
          const nextSet = new Set(prev);
          if (next) nextSet.delete(handle);
          else nextSet.add(handle);
          return nextSet;
        });
      }
    },
    [likersFollowing, user]
  );

  const visibleLikers = React.useMemo(() => {
    const needle = likerQuery.trim().toLowerCase();
    if (!needle) return likers;
    return likers.filter((row) => {
      const name = (row.display_name || '').toLowerCase();
      return row.handle.toLowerCase().includes(needle) || name.includes(needle);
    });
  }, [likerQuery, likers]);

  const openLikesSheet = React.useCallback(() => {
    if (!user || likes <= 0) return;
    setLikerQuery('');
    setShowLikesSheet(true);
    setLikersLoading(true);
    void fetchPostLikers(post.id, user.id, likes, views)
      .then((result) => {
        setLikers(result.items);
        setSheetLikes(result.likes_count);
        setSheetViews(result.views_count);
        const followingSet = new Set<string>();
        result.items.forEach((row) => {
          if (row.is_following) followingSet.add(row.handle);
        });
        setLikersFollowing(followingSet);
      })
      .catch(() => {
        setLikers([]);
        setSheetLikes(likes);
        setSheetViews(views);
      })
      .finally(() => setLikersLoading(false));
  }, [likes, views, user, post.id]);

  // Sync with post data changes (including shares so counter updates when post is refreshed)
  React.useEffect(() => {
    setLiked(post.userLiked);
    setLikes(post.stats.likes);
    setViews(post.stats.views);
    setComments(post.stats.comments);
    setShares(post.stats.shares);
    setReclips(post.stats.reclips);
    setUserReclipped(post.userReclipped || false);
  }, [post.userLiked, post.stats.likes, post.stats.views, post.stats.comments, post.stats.shares, post.stats.reclips, post.userReclipped]);

  // Listen for engagement updates
  React.useEffect(() => {
    const handleCommentAdded = () => {
      setComments(prev => prev + 1);
    };

    const handleShareAdded = () => {
      setShares(prev => prev + 1);
    };

    const handleReclipAdded = (event: Event) => {
      const d = (event as CustomEvent).detail;
      if (typeof d?.reclips === 'number') setReclips(d.reclips);
      else setReclips((prev) => prev + 1);
      setUserReclipped(true); // so the reclip icon turns green
    };

    const handleViewAdded = () => {
      setViews(prev => prev + 1);
    };

    const handleLikeToggled = (event: CustomEvent) => {
      setLiked(event.detail.liked);
      setLikes(event.detail.likes);
    };

    // Listen for all engagement events
    window.addEventListener(`commentAdded-${post.id}`, handleCommentAdded);
    window.addEventListener(`shareAdded-${post.id}`, handleShareAdded);
    window.addEventListener(`reclipAdded-${post.id}`, handleReclipAdded as EventListener);
    window.addEventListener(`viewAdded-${post.id}`, handleViewAdded);
    window.addEventListener(`likeToggled-${post.id}`, handleLikeToggled as EventListener);

    // Listen for post updates (text/location/venue/landmark edits)
    const handlePostUpdated = ((e: CustomEvent) => {
      const { text, location, venue, landmark } = e.detail;
      window.dispatchEvent(new CustomEvent(`updatePostInFeed-${post.id}`, {
        detail: { text, location, venue, landmark }
      }));
    }) as EventListener;
    window.addEventListener(`postUpdated-${post.id}`, handlePostUpdated);

    return () => {
      window.removeEventListener(`commentAdded-${post.id}`, handleCommentAdded);
      window.removeEventListener(`shareAdded-${post.id}`, handleShareAdded);
      window.removeEventListener(`reclipAdded-${post.id}`, handleReclipAdded as EventListener);
      window.removeEventListener(`viewAdded-${post.id}`, handleViewAdded);
      window.removeEventListener(`likeToggled-${post.id}`, handleLikeToggled as EventListener);
      window.removeEventListener(`postUpdated-${post.id}`, handlePostUpdated);
    };
  }, [post.id]);

  function likeClick() {
    const now = Date.now();
    if (now < likeCooldownRef.current) return;
    likeCooldownRef.current = now + 400;
    onLike().catch(err => console.warn('Like error:', err));
  }

  function reclipClick() {
    if (busy || post.userHandle === currentUserHandle) return;
    setShowReclipConfirm(true);
  }

  function confirmReclip() {
    setShowReclipConfirm(false);
    setBusy(true);
    onReclip().finally(() => setBusy(false));
  }

  async function shareClick() {
    if (busy) return;
    // ShareToStoriesModal already has OK/Cancel buttons, so no need for additional confirmation
    setShowShareToStoriesModal(true);
  }

  // Instagram-style: 24px icons (Instagram uses ~24â€“28px for feed actions), white on dark bar
  const iconSize = 'w-6 h-6'; // 24px â€“ Instagram feed action size
  const iconGap = 'gap-1'; // denser Instagram-like spacing
  const rowGap = 'gap-4';

  if (variant === 'boost') {
    return (
      <div className="px-3 pb-3 pt-2 border-t min-w-0" style={{ borderColor: '#030712' }}>
        <div className="flex items-center gap-3">
          {showBoostButton && onBoost && (
            <BoostButton postId={post.id} onBoost={onBoost} stretch knownBoosted={knownBoosted} />
          )}
          {onToggleMetrics && (
            <button
              className={`flex items-center justify-center w-10 h-10 rounded-lg transition-colors ${isMetricsOpen ? 'bg-brand-600/30 text-brand-400' : 'bg-white/10 text-white hover:bg-white/15'}`}
              onClick={onToggleMetrics}
              aria-label="View analytics"
              title="View analytics"
            >
              <FiBarChart2 className="w-5 h-5" />
            </button>
          )}
        </div>
        <ShareToStoriesModal
          isOpen={showShareToStoriesModal}
          onClose={() => setShowShareToStoriesModal(false)}
          post={post}
          onShareSuccess={(postId) => {
            setShares(prev => prev + 1);
            onShareSuccess?.(postId);
          }}
        />
      </div>
    );
  }

  return (
    <>
      <div className="px-3 pb-2.5 pt-2 border-t min-w-0" style={{ borderColor: '#030712' }}>
        <div className="flex items-center justify-between min-w-0">
        {/* Left group: Like, Comment, Share to Stories, Reclip, Save */}
        <div className={`flex items-center min-w-0 flex-shrink ${rowGap}`}>
          {/* Like */}
          <button
            ref={likeButtonRef}
            className={`flex items-center ${iconGap} min-h-[40px] px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50 flex-shrink-0`}
            onClick={likeClick}
            aria-pressed={liked}
            aria-label={liked ? 'Unlike' : 'Like'}
            title={liked ? 'Unlike' : 'Like'}
          >
            {/* YouTube Shorts-style: thumbs up, white outline when not liked, full white when liked */}
            <span className={`inline-block ${iconSize}`}>
              <svg className="w-full h-full text-white" viewBox="0 0 24 24" fill={liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={liked ? 0 : 1.5} strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 9H5V21H2C1.45 21 1 20.55 1 20V10C1 9.45 1.45 9 2 9ZM7.29 7.71L13.69 1.31C13.87 1.13 14.15 1.11 14.35 1.26L15.2 1.9C15.68 2.26 15.9 2.88 15.75 3.47L14.6 8H21C22.1 8 23 8.9 23 10V12.1C23 12.36 22.95 12.62 22.85 12.87L19.76 20.38C19.6 20.76 19.24 21 18.83 21H8C7.45 21 7 20.55 7 20V8.41C7 8.15 7.11 7.89 7.29 7.71Z" />
              </svg>
            </span>
            <span
              className="text-xs text-white tabular-nums"
              onClick={(e) => {
                e.stopPropagation();
                openLikesSheet();
              }}
            >
              {likes}
            </span>
          </button>

          {/* Comments */}
          <button
            className={`flex items-center ${iconGap} min-h-[40px] px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50 flex-shrink-0`}
            onClick={onOpenComments}
            aria-label="Comments"
            title="Comments"
          >
            <FiMessageSquare className={`${iconSize} text-white`} />
            <span className="text-xs text-white tabular-nums">{comments}</span>
          </button>

          {/* Share to stories â€” Instagram-style dashed ring + plus */}
          <button
            className={`flex items-center ${iconGap} min-h-[40px] px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50 flex-shrink-0`}
            onClick={shareClick}
            aria-label="Share post to stories"
            title="Share post to stories"
          >
            <span aria-hidden className="inline-flex h-6 w-6 items-center justify-center text-[22px] leading-none text-white">✦</span>
            <span className="text-xs text-white tabular-nums">{shares}</span>
          </button>

          {/* Reclip */}
          <button
            className={`flex items-center ${iconGap} min-h-[40px] px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50 flex-shrink-0 ${
              post.userHandle === currentUserHandle ? 'opacity-30 cursor-not-allowed' : ''
            }`}
            onClick={reclipClick}
            disabled={post.userHandle === currentUserHandle}
            aria-label={post.userHandle === currentUserHandle ? 'Cannot reclip your own post' : 'Reclip post'}
            title={post.userHandle === currentUserHandle ? 'Cannot reclip your own post' : 'Reclip post'}
          >
            {userReclipped ? (
              <div
                className="p-[1.5px] rounded-full"
                style={{ background: 'linear-gradient(135deg,#A78BFA,#7C3AED,#DB2777)' }}
              >
                <div className="w-6 h-6 rounded-full bg-black flex items-center justify-center">
                  <FiRepeat className="w-3.5 h-3.5 text-white" />
                </div>
              </div>
            ) : (
              <FiRepeat className={`${iconSize} text-gray-400`} />
            )}
            <span className="text-xs text-gray-300 tabular-nums">{reclips}</span>
          </button>

          {/* Save */}
          <button
            className={`flex items-center ${iconGap} min-h-[40px] px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50 flex-shrink-0 ${
              !onSave && !onUnsave ? 'opacity-40 cursor-not-allowed' : ''
            }`}
            onClick={() => {
              if (isSaved && onUnsave) {
                onUnsave();
                return;
              }
              onSave?.();
            }}
            disabled={!onSave && !onUnsave}
            aria-label={isSaved ? 'Saved' : 'Save post'}
            title={isSaved ? 'Saved' : 'Save post'}
          >
            <FiBookmark className={`${iconSize} ${isSaved ? 'fill-white text-white' : 'text-white'}`} />
            <span className="text-xs text-white tabular-nums">{isSaved ? 'Saved' : 'Save'}</span>
          </button>

        </div>

        {/* Right group: Share/DM (paper plane), Metrics â€“ kept inset from edge (Instagram: bookmark on right) */}
        <div className={`flex items-center flex-shrink-0 ${rowGap}`}>
          {/* Share â€“ VS Code Live Share style icon (VscLiveShare) */}
          <button
            className={`flex items-center gap-1 min-h-[40px] px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50`}
            onClick={() => _onShare?.()}
            aria-label={`Share post, ${shares} shares`}
            title="Share post"
          >
            <VscLiveShare className="w-6 h-6 text-white" />
            <span className="text-xs text-white tabular-nums">{shares}</span>
          </button>

          {showBoostButton && onBoost && (
            <BoostButton postId={post.id} onBoost={onBoost} knownBoosted={knownBoosted} />
          )}

          {showMetricsIcon && onToggleMetrics && (
            <button
              className={`flex items-center justify-center w-11 h-11 rounded-full transition-opacity hover:opacity-70 active:opacity-50`}
              onClick={onToggleMetrics}
              aria-label="Toggle metrics"
              title="View metrics"
            >
              <FiBarChart2 className={`w-6 h-6 ${isMetricsOpen ? 'text-brand-400' : 'text-white'}`} />
            </button>
          )}
        </div>
        </div>
        <ShareToStoriesModal
          isOpen={showShareToStoriesModal}
          onClose={() => setShowShareToStoriesModal(false)}
          post={post}
          onShareSuccess={(postId) => {
            setShares(prev => prev + 1);
            onShareSuccess?.(postId);
          }}
        />
        {showReclipConfirm && (
          <div
            className="fixed inset-0 z-[260] flex items-end justify-center bg-black/55 px-4 pb-6"
            onClick={() => setShowReclipConfirm(false)}
          >
            <div
              className="w-full max-w-[min(400px,calc(100vw-32px))] overflow-hidden rounded-t-[20px] border border-b-0 border-white/15 px-5 pb-6 pt-6 text-center"
              style={{ background: 'linear-gradient(160deg, #03091B 0%, #071330 42%, #160830 78%, #0A051C 100%)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[1.2px] text-white">Gazetteer says</p>
              <h3 className="text-lg font-semibold text-white">Reshare this to followers?</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#D1E4FF]">
                This post will be shared to your followers in their Following feed.
              </p>
              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowReclipConfirm(false)}
                  className="flex-1 rounded-xl border border-white/35 py-3 text-sm font-semibold text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmReclip}
                  className="flex-1 rounded-xl bg-white py-3 text-sm font-semibold text-black"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showLikesSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55"
          onClick={() => setShowLikesSheet(false)}
        >
          <div
            className="flex max-h-[78%] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-b-0 border-white/[0.08] text-white"
            style={{
              background: 'linear-gradient(160deg, #03091B 0%, #071330 42%, #160830 78%, #0A051C 100%)',
              paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
            }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Reactions"
          >
            <div className="flex min-h-0 flex-1 flex-col px-4 pt-3">
              <div className="mb-3 flex shrink-0 justify-center">
                <div className="h-1 w-10 rounded-full bg-white/30" />
              </div>
              <h2 className="mb-4 shrink-0 text-center text-[17px] font-semibold text-white">Reactions</h2>
              <div className="mb-3.5 flex shrink-0 items-center justify-center gap-7 text-[15px] font-semibold text-[#F9FAFB]">
                <span className="inline-flex items-center gap-1.5">
                  <FiHeart className="h-[18px] w-[18px]" />
                  {sheetLikes.toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FiEye className="h-[18px] w-[18px]" />
                  {sheetViews.toLocaleString()}
                </span>
              </div>
              <div className="-mx-4 mb-3.5 shrink-0 border-t border-white/10" />
              <p className="mb-3 shrink-0 text-base font-semibold text-white">Liked by</p>
              <label className="mb-2 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-white/[0.08] px-3">
                <FiSearch className="h-4 w-4 text-[#9CA3AF]" />
                <input
                  value={likerQuery}
                  onChange={(e) => setLikerQuery(e.target.value)}
                  placeholder="Search"
                  className="w-full bg-transparent text-[15px] text-white outline-none placeholder:text-[#9CA3AF]"
                  aria-label="Search likes"
                />
              </label>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {likersLoading ? (
                  <div className="py-8 text-center text-xs text-[#9CA3AF]">Loading…</div>
                ) : visibleLikers.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#9CA3AF]">
                    {likerQuery.trim() ? 'No matches' : 'No likes yet.'}
                  </div>
                ) : (
                  visibleLikers.map((row) => {
                    const isFollowing = likersFollowing.has(row.handle);
                    const subtitle =
                      row.display_name && row.display_name.trim().toLowerCase() !== row.handle.toLowerCase()
                        ? row.display_name
                        : '';
                    return (
                      <div
                        key={row.handle}
                        className="flex items-center justify-between gap-3 py-2"
                      >
                        <button
                          type="button"
                          className="flex min-w-0 items-center gap-3 text-left"
                          onClick={() => {
                            setShowLikesSheet(false);
                            navigate(`/user/${encodeURIComponent(row.handle)}`);
                          }}
                        >
                          <Avatar
                            name={row.display_name || row.handle}
                            src={row.avatar_url || getAvatarForHandle(row.handle)}
                            size={44}
                            hideBorder
                          />
                          <div className="min-w-0">
                            <div className="truncate text-[15px] font-semibold text-white">
                              {row.handle}
                            </div>
                            {subtitle ? (
                              <div className="truncate text-[13px] text-[#9CA3AF]">{subtitle}</div>
                            ) : null}
                          </div>
                        </button>
                        {user && user.handle !== row.handle && (
                          <button
                            type="button"
                            onClick={() => void handleToggleFollowFromLikes(row.handle)}
                            className={`min-w-[96px] rounded-xl px-3.5 py-2 text-sm font-semibold text-white ${
                              isFollowing
                                ? 'border border-white/30 bg-transparent'
                                : 'bg-[#3d9b8f]'
                            }`}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function BoostMetrics({ post, isOpen }: { post: Post; isOpen: boolean }) {
  const [isBoosted, setIsBoosted] = React.useState(false);
  const [timeRemaining, setTimeRemaining] = React.useState(0);
  const [feedType, setFeedType] = React.useState<string>('');

  React.useEffect(() => {
    async function checkBoost() {
      const boost = await getActiveBoost(post.id);
      if (boost && boost.isActive) {
        setIsBoosted(true);
        const remaining = await getBoostTimeRemaining(post.id);
        setTimeRemaining(remaining);

        // Get feed type label
        switch (boost.feedType) {
          case 'local':
            setFeedType('Local Newsfeed');
            break;
          case 'regional':
            setFeedType('Regional Newsfeed');
            break;
          case 'national':
            setFeedType('National Newsfeed');
            break;
        }
      } else {
        setIsBoosted(false);
      }
    }

    checkBoost();
    const interval = setInterval(checkBoost, 60000); // Check every minute
    return () => clearInterval(interval);
  }, [post.id]);

  const formatTimeRemaining = (ms: number): string => {
    if (ms <= 0) return '';
    const hours = Math.floor(ms / (1000 * 60 * 60));
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  if (!isBoosted) return null;

  return (
    <div className={`mx-4 mb-4 rounded-xl p-[2px] transition-all duration-300 overflow-hidden shadow-sm ${isOpen ? 'max-h-[500px] opacity-100' : 'max-h-0 opacity-0 p-0 mb-0'}`} style={{ background: 'linear-gradient(135deg, #3b82f6, #a855f7)' }}>
      <div className="p-4 bg-white dark:bg-gray-900 rounded-[10px] h-full">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <FiTrendingUp className="w-5 h-5 text-brand-600 dark:text-brand-400" />
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Boost Metrics</h3>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
          <span className="px-2 py-1 bg-brand-100 dark:bg-brand-900 rounded-full text-brand-700 dark:text-brand-300 font-medium">
            {feedType}
          </span>
          <span className="text-gray-500 dark:text-gray-500">
            {formatTimeRemaining(timeRemaining)} left
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiEye className="w-4 h-4" />
            <span className="text-xs font-medium">Views</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {post.stats.views.toLocaleString()}
          </span>
        </div>

        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiThumbsUp className="w-4 h-4" />
            <span className="text-xs font-medium">Likes</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {post.stats.likes.toLocaleString()}
          </span>
        </div>

        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiMessageSquare className="w-4 h-4" />
            <span className="text-xs font-medium">Comments</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {post.stats.comments.toLocaleString()}
          </span>
        </div>

        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiShare2 className="w-4 h-4" />
            <span className="text-xs font-medium">Shares</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {post.stats.shares.toLocaleString()}
          </span>
        </div>

        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiRepeat className="w-4 h-4" />
            <span className="text-xs font-medium">Reclips</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {post.stats.reclips.toLocaleString()}
          </span>
        </div>
      </div>
      </div>
    </div>
  );
}

function PostAnalyticsCard({ post, isOpen }: { post: Post; isOpen: boolean }) {
  return (
    <div className={`mx-4 mb-4 rounded-xl p-[2px] transition-all duration-300 overflow-hidden shadow-sm ${isOpen ? 'max-h-[500px] opacity-100' : 'max-h-0 opacity-0 p-0 mb-0'}`} style={{ background: 'linear-gradient(135deg, #3b82f6, #a855f7)' }}>
      <div className="p-4 bg-white dark:bg-gray-900 rounded-[10px] h-full">
      <div className="flex items-center gap-2 mb-3">
        <FiBarChart2 className="w-5 h-5 text-brand-600 dark:text-brand-400" />
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">Post Analytics</h3>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiEye className="w-4 h-4" />
            <span className="text-xs font-medium">Views</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">{post.stats.views.toLocaleString()}</span>
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiThumbsUp className="w-4 h-4" />
            <span className="text-xs font-medium">Likes</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">{post.stats.likes.toLocaleString()}</span>
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiMessageSquare className="w-4 h-4" />
            <span className="text-xs font-medium">Comments</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">{post.stats.comments.toLocaleString()}</span>
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiShare2 className="w-4 h-4" />
            <span className="text-xs font-medium">Shares</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">{post.stats.shares.toLocaleString()}</span>
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-1">
            <FiRepeat className="w-4 h-4" />
            <span className="text-xs font-medium">Reclips</span>
          </div>
          <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">{post.stats.reclips.toLocaleString()}</span>
        </div>
      </div>
      </div>
    </div>
  );
}

export const FeedCard = React.memo(function FeedCard({ post, onLike, onFollow, onShare, onOpenComments, onView, onReclip, onOpenScenes, showBoostIcon, onBoost, onBoostTileOpen, onDelete, onOpenDM, onShareSuccess, priority = false, engagementVariant = 'default', knownBoosted, onMuteAuthor, onBlockAuthor, onHidePost, onNotInterestedPost }: {
  post: Post;
  onLike: () => Promise<void>;
  onFollow?: () => Promise<void>;
  onShare: () => Promise<void>;
  onOpenComments: () => void;
  onView: () => Promise<void>;
  onReclip: () => Promise<void>;
  onOpenScenes: () => void;
  showBoostIcon?: boolean;
  onBoost?: () => Promise<void>;
  /** Boost grid: open the clip card instead of starting boost immediately. */
  onBoostTileOpen?: (origin: { top: number; left: number; width: number; height: number }) => void;
  onDelete?: () => Promise<void>;
  /** Open in-feed DM compose sheet (mutual follow only). */
  onOpenDM?: (handle: string) => void;
  /** Called when post is shared to stories so feed can update share count */
  onShareSuccess?: (postId: string) => void;
  priority?: boolean;
  /** 'boost' = boost page layout: long boost button + analytics tab only */
  engagementVariant?: 'default' | 'boost';
  /** When true, boost button shows Boosted immediately (e.g. just returned from payment) */
  knownBoosted?: boolean;
  /** Remove muted/blocked author posts from parent feed list */
  onMuteAuthor?: (handle: string) => void;
  onBlockAuthor?: (handle: string) => void;
  onHidePost?: (postId: string) => void;
  onNotInterestedPost?: (postId: string) => void;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const titleId = `post-title-${post.id}`;
  const [isMetricsOpen, setIsMetricsOpen] = React.useState(false);
  const [isBoosted, setIsBoosted] = React.useState(false);
  const [saveModalOpen, setSaveModalOpen] = React.useState(false);
  const [removeSavedOpen, setRemoveSavedOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);
  const [inviteToGroupOpen, setInviteToGroupOpen] = React.useState(false);
  const [editModalOpen, setEditModalOpen] = React.useState(false);
  const [isSaved, setIsSaved] = React.useState(false);
  const [hasPostNotifications, setHasPostNotifications] = React.useState(false);
  const [isQuickSaving, setIsQuickSaving] = React.useState(false);
  const [carouselIndex, setCarouselIndex] = React.useState(0);
  const [imageFullscreenOpen, setImageFullscreenOpen] = React.useState(false);
  const [imageFullscreenOrigin, setImageFullscreenOrigin] = React.useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [showTaggedUsersModal, setShowTaggedUsersModal] = React.useState(false);
  const [heartAnimation, setHeartAnimation] = React.useState<{ startX: number; startY: number } | null>(null);
  const carouselThumbRailRef = React.useRef<HTMLDivElement | null>(null);
  const rewriteMediaUrlForThumbs = React.useCallback((u?: string): string => {
    if (!u || typeof u !== 'string') return '';
    if (u.startsWith('blob:')) return resolveMockFeedVideoUrl(u);
    return resolveMockFeedVideoUrl(rewriteMediaUrlForClient(u));
  }, []);
  const carouselThumbItems = React.useMemo(
    () =>
      (post.mediaItems || []).filter((item) => item?.type === 'image' || item?.type === 'video').map((item) => ({
        ...item,
        url: rewriteMediaUrlForThumbs(item.url),
      })),
    [post.mediaItems, rewriteMediaUrlForThumbs]
  );
  const imageFullscreenSlides = React.useMemo(() => {
    const raw =
      post.mediaItems && post.mediaItems.length > 0
        ? post.mediaItems
        : post.mediaUrl
          ? [{ url: post.mediaUrl, type: (post.mediaType || 'image') as 'image' | 'video' }]
          : [];
    return raw
      .filter((it) => it.type === 'image' && it.url)
      .map((it) => ({ url: rewriteMediaUrlForThumbs(it.url) }));
  }, [post.mediaItems, post.mediaUrl, post.mediaType, rewriteMediaUrlForThumbs]);
  const imageFullscreenStartIndex = React.useMemo(() => {
    const raw =
      post.mediaItems && post.mediaItems.length > 0
        ? post.mediaItems
        : post.mediaUrl
          ? [{ url: post.mediaUrl, type: (post.mediaType || 'image') as 'image' | 'video' }]
          : [];
    const active = raw[carouselIndex];
    if (!active || active.type !== 'image' || !active.url) return 0;
    const activeUrl = rewriteMediaUrlForThumbs(active.url);
    const idx = imageFullscreenSlides.findIndex((s) => s.url === activeUrl);
    return idx >= 0 ? idx : 0;
  }, [post.mediaItems, post.mediaUrl, post.mediaType, carouselIndex, imageFullscreenSlides, rewriteMediaUrlForThumbs]);

  const handleOpenImageFullscreen = React.useCallback((rect: DOMRect) => {
    setImageFullscreenOrigin({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
    setImageFullscreenOpen(true);
  }, []);

  const handleCloseImageFullscreen = React.useCallback(() => {
    setImageFullscreenOpen(false);
    setImageFullscreenOrigin(null);
  }, []);

  const handleImageFullscreenComment = React.useCallback(() => {
    onOpenComments();
  }, [onOpenComments]);

  const handleImageFullscreenReclip = React.useCallback(async () => {
    if (post.userHandle === user?.handle || post.userReclipped) return;
    const result = await Swal.fire(bottomSheet({
      title: 'Reshare this to followers?',
      message: 'This post will be shared to your followers in their Following feed.',
      showCancelButton: true,
      confirmButtonText: 'OK',
      cancelButtonText: 'Cancel',
    }));
    if (!result.isConfirmed) return;
    await onReclip();
  }, [post.userHandle, post.userReclipped, user?.handle, onReclip]);

  React.useEffect(() => {
    if (!carouselThumbRailRef.current || carouselThumbItems.length <= 1) return;
    const rail = carouselThumbRailRef.current;
    const activeThumb = rail.querySelector<HTMLButtonElement>(`[data-carousel-thumb-index="${carouselIndex}"]`);
    if (!activeThumb) return;
    const targetLeft = activeThumb.offsetLeft - rail.clientWidth / 2 + activeThumb.clientWidth / 2;
    rail.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [carouselIndex, carouselThumbItems.length]);
  const displayCaption = React.useMemo(() => {
    const pick = (...vals: Array<unknown>): string => {
      for (const v of vals) {
        if (typeof v === 'string') {
          const s = v.trim();
          if (s.length > 0) return s;
        }
      }
      return '';
    };
    return pick(
      (post as any).captionText,
      post.caption,
      post.text,
      post.imageText,
      (post as any).text_content,
      (post as any).caption_text,
      (post as any).captionText
    );
  }, [post.caption, post.text, post.imageText, post]);
  const likeButtonRef = React.useRef<HTMLButtonElement>(null);
  const articleRef = React.useRef<HTMLElement>(null);

  // Debug: Log taggedUsers for template posts
  React.useEffect(() => {
    if (post.taggedUsers && post.taggedUsers.length > 0) {
      console.log('FeedCard - post has taggedUsers:', post.taggedUsers, 'post.id:', post.id.substring(0, 30), 'templateId:', post.templateId);
    } else if (post.templateId) {
      console.log('FeedCard - template post but NO taggedUsers:', { postId: post.id.substring(0, 30), templateId: post.templateId, taggedUsers: post.taggedUsers });
    }
  }, [post.taggedUsers, post.id, post.templateId]);

  // Check if post is boosted to show metrics icon
  React.useEffect(() => {
    async function checkBoost() {
      const boost = await getActiveBoost(post.id);
      setIsBoosted(boost !== null && boost.isActive);
    }
    if (showBoostIcon) {
      checkBoost();
      const interval = setInterval(checkBoost, 60000);
      return () => clearInterval(interval);
    }
  }, [post.id, showBoostIcon]);

  // Check if post is saved
  React.useEffect(() => {
    async function checkIfSaved() {
      if (user?.id) {
        try {
          const collections = await getCollectionsForPost(user.id, post.id);
          setIsSaved(collections.length > 0);
        } catch (error) {
          console.error('Error checking if post is saved:', error);
        }
      }
    }
    checkIfSaved();
  }, [user?.id, post.id]);

  // Listen for save events
  React.useEffect(() => {
    if (!user?.id) return;

    const handlePostSaved = () => {
      getCollectionsForPost(user.id, post.id)
        .then(collections => setIsSaved(collections.length > 0))
        .catch(console.error);
    };

    window.addEventListener(`postSaved-${post.id}`, handlePostSaved);
    return () => {
      window.removeEventListener(`postSaved-${post.id}`, handlePostSaved);
    };
  }, [post.id, user?.id]);

  React.useEffect(() => {
    if (!user?.id) {
      setHasPostNotifications(false);
      return;
    }
    const viewerId = getStableUserId(user);
    setHasPostNotifications(hasPostNotificationsPref(viewerId, post.id));
  }, [user, post.id]);

  React.useEffect(() => {
    const onPref = (e: Event) => {
      const ce = e as CustomEvent<{ postId?: string; enabled?: boolean }>;
      if (ce.detail?.postId !== post.id) return;
      setHasPostNotifications(!!ce.detail?.enabled);
    };
    window.addEventListener('postNotificationPrefChanged', onPref as EventListener);
    return () => window.removeEventListener('postNotificationPrefChanged', onPref as EventListener);
  }, [post.id]);

  // Public view count on first look. Ranking "seen" waits 1.5s, or starts when the video plays.
  React.useEffect(() => {
    const el = articleRef.current;
    if (!el) return;
    let dwell: ReturnType<typeof setTimeout> | null = null;
    let viewSent = false;
    let seenSent = false;
    const markSeen = () => {
      if (seenSent) return;
      seenSent = true;
      if (dwell) {
        clearTimeout(dwell);
        dwell = null;
      }
      void markPostsSeen([post.id]).catch(() => {
        seenSent = false;
      });
    };
    const onPlaying = (event: Event) => {
      const id = (event as CustomEvent<{ postId?: string }>).detail?.postId;
      if (id === post.id) markSeen();
    };
    window.addEventListener('feedVideoPlaying', onPlaying);
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        if (visible && !viewSent) {
          viewSent = true;
          try {
            onView();
          } catch (err) {
            console.warn('onView error:', err);
          }
        }
        if (visible && !seenSent && !dwell) {
          dwell = setTimeout(markSeen, 1500);
        } else if (!visible && dwell) {
          clearTimeout(dwell);
          dwell = null;
        }
      },
      { threshold: 0.5 }
    );
    try {
      observer.observe(el);
    } catch (err) {
      console.warn('View observer observe error:', err);
    }
    return () => {
      if (dwell) clearTimeout(dwell);
      window.removeEventListener('feedVideoPlaying', onPlaying);
      observer.disconnect();
    };
  }, [post.id]);

  // Check if post has media
  const hasMedia = !!(post.mediaUrl || (post.mediaItems && post.mediaItems.length > 0));
  const isTextOnly = isTextOnlyPost(post);
  const isTileBoostMode = engagementVariant === 'boost';
  const viewerIsAuthor =
    !!user?.handle &&
    post.userHandle.replace(/^@/, '').trim().toLowerCase() ===
      user.handle.replace(/^@/, '').trim().toLowerCase();

  const handleQuickSaveFromMenu = React.useCallback(async () => {
    if (!user?.id || isQuickSaving) return;
    setIsQuickSaving(true);
    try {
      if (isSaved) {
        await unsavePost(user.id, post.id);
        setIsSaved(false);
        window.dispatchEvent(new CustomEvent(`postSaved-${post.id}`));
        showToast('Removed from saved');
      } else {
        await savePostToDefaultCollection(user.id, post.id, post);
        setIsSaved(true);
        window.dispatchEvent(new CustomEvent(`postSaved-${post.id}`));
        showToast('Saved', 2600, {
          actionLabel: 'Save to collection',
          onAction: () => setSaveModalOpen(true),
        });
      }
    } catch (error) {
      console.error('Error saving or unsaving post:', error);
      showToast(isSaved ? 'Could not unsave post' : 'Could not save post');
    } finally {
      setIsQuickSaving(false);
    }
  }, [user?.id, isQuickSaving, post.id, post, isSaved]);

  // If this is a text-only post with a templateId, derive style from TEXT_STORY_TEMPLATES
  const templateForText = post.templateId
    ? TEXT_STORY_TEMPLATES.find((t) => t.id === post.templateId)
    : undefined;

  let effectiveTextStyle: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string; fontFamily?: string } | undefined =
    post.textStyle;

  if (templateForText) {
    effectiveTextStyle = {
      background: templateForText.background,
      color: templateForText.textColor,
      size: templateForText.textSize,
      fontFamily: templateForText.fontFamily,
      ...(post.textStyle || {}),
    };
  }

  return (
    <article
      ref={articleRef}
      data-feed-post-id={String(post.id)}
      aria-labelledby={titleId}
      className={`animate-[cardBounce_0.6s_ease-out] relative ${
        isTileBoostMode
          ? `mx-0 w-full overflow-hidden aspect-[9/16] rounded-[20px] mb-0 border-2 ${
              isBoosted || knownBoosted ? 'border-white' : 'border-transparent'
            }`
          : 'mx-0 my-0 w-full overflow-hidden rounded-none border-x-0 border-t-0 border-b border-white/10'
      }`}
      style={{ backgroundColor: '#000000' }}
    >
      {/* overflow-visible: PostHeader quick-actions (absolute) must not be clipped by the card */}
      {!isTileBoostMode && <TagRow tags={Array.isArray(post.tags) ? post.tags : []} />}
      {!isTileBoostMode && post.isBoosted && (
        <div className="px-4 pt-2 pb-1.5 flex items-center gap-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/20 text-amber-400 border border-amber-500/40">
            Sponsored
          </span>
          {post.boostFeedType && (
            <span className="text-xs text-gray-500 dark:text-gray-400 capitalize">Â· {post.boostFeedType} boost</span>
          )}
        </div>
      )}
      {hasMedia && !isTileBoostMode && !isTextOnly && (
        <PostHeader
          post={post}
          onFollow={onFollow}
          onOpenDM={onOpenDM}
          isOverlaid={false}
          onMenuClick={() => setMenuOpen(true)}
        />
      )}
      <div
        className={isTileBoostMode ? 'relative w-full h-full overflow-hidden' : 'relative w-full overflow-visible'}
        style={{ maxWidth: '100%', boxSizing: 'border-box' }}
      >
        {/* Boost icon corner (boost feed tile mode) */}
        {showBoostIcon && isTileBoostMode && (
          <div className="absolute top-2 right-2 z-30 pointer-events-none">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white shadow-[0_6px_18px_rgba(212,175,55,0.45)]"
              style={{ background: 'linear-gradient(135deg, #f6e27a 0%, #d4af37 24%, #f4f4f4 48%, #bfc5cc 72%, #ffe8a3 100%)' }}
            >
              <LuFlame className="text-[#111111]" size={18} strokeWidth={2.4} aria-hidden />
            </div>
          </div>
        )}

        {/* In boost tile mode the whole tile is the action (so tapping it opens Boost modal). */}
        {isTileBoostMode && (onBoostTileOpen || onBoost) && (
          <button
            type="button"
            className="absolute inset-0 z-20 bg-transparent"
            aria-label={onBoostTileOpen ? 'Open post' : 'Boost this post'}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (onBoostTileOpen) {
                const rect = articleRef.current?.getBoundingClientRect();
                onBoostTileOpen(
                  rect
                    ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
                    : { top: 0, left: 0, width: 0, height: 0 },
                );
                return;
              }
              void onBoost?.();
            }}
          />
        )}
        {isTileBoostMode && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-2">
            <span
              className={`inline-flex items-center rounded-lg border px-2 py-1 text-[10px] font-bold text-white ${
                isBoosted || knownBoosted
                  ? 'border-white/75 bg-white/20'
                  : 'border-white/30 bg-black/70'
              }`}
            >
              {isBoosted || knownBoosted ? 'Boosting' : 'Tap to boost'}
            </span>
          </div>
        )}
        {isTextOnly ? (
        isTileBoostMode ? (
          <TileTextCard text={post.text || ''} onDoubleLike={onLike} textStyle={effectiveTextStyle} />
        ) : (
          <PostHeader
            post={post}
            onFollow={onFollow}
            onOpenDM={onOpenDM}
            isOverlaid={true}
            onMenuClick={() => setMenuOpen(true)}
            variant="textOnlyFeed"
            textOnlyFooter={
              post.taggedUsers && post.taggedUsers.length > 0 ? (
                <TaggedAvatars
                  taggedUserHandles={post.taggedUsers}
                  onShowTaggedUsers={() => setShowTaggedUsersModal(true)}
                />
              ) : undefined
            }
          >
            <FeedTextOnlyCard
              text={getPostBodyText(post)}
              cardStyle={post.cardStyle}
              stickers={post.stickers}
              locationLabel={post.locationLabel}
              locationLocal={post.locationLocal}
              createdAt={post.createdAt}
              avatarUrl={(() => {
                const reclip = Boolean(post.isReclipped && post.originalUserHandle);
                const raw =
                  (reclip ? post.originalUserAvatarUrl : post.avatarUrl) ||
                  getAvatarForHandle(reclip ? post.originalUserHandle : post.userHandle);
                return raw ? rewriteMediaUrlForClient(raw) : undefined;
              })()}
              authorName={(post.isReclipped && post.originalUserHandle
                ? post.originalUserHandle
                : post.userHandle
              )
                .replace(/^@/, '')
                .split('@')[0]}
              sourceTitle={post.sourceTitle}
              sourceType={post.sourceType}
              isCurated={isCuratedPost(post)}
              linkUrl={
                normalizeHttpUrl(post.linkUrl) ||
                normalizeHttpUrl(post.sourceUrl) ||
                normalizeHttpUrl(post.linkPreview?.url) ||
                normalizeHttpUrl(extractFirstHttpUrl(getPostBodyText(post)) || null)
              }
              onDoubleLike={onLike}
              onHeartAnimation={(clientX, clientY) => {
                setTimeout(() => {
                  setHeartAnimation({ startX: clientX, startY: clientY });
                }, 50);
              }}
            />
          </PostHeader>
        )
        ) : (
          <>
          <Media
            url={post.mediaUrl}
            mediaType={post.mediaType}
            text={isTileBoostMode ? undefined : post.text}
            imageText={isTileBoostMode ? undefined : post.imageText}
            stickers={post.stickers}
            mediaItems={post.mediaItems}
            onDoubleLike={onLike}
            onOpenScenes={isTileBoostMode ? undefined : onOpenScenes}
            onOpenImageFullscreen={isTileBoostMode ? undefined : handleOpenImageFullscreen}
            postId={post.id}
            onCarouselIndexChange={setCarouselIndex}
            onHeartAnimation={(clientX, clientY) => {
              // Small delay to ensure EngagementBar ref is set
              setTimeout(() => {
                setHeartAnimation({ startX: clientX, startY: clientY });
              }, 50);
            }}
            taggedUsers={isTileBoostMode ? undefined : (post.taggedUsers ?? [])}
            onShowTaggedUsers={isTileBoostMode ? undefined : () => setShowTaggedUsersModal(true)}
            templateId={post.templateId}
            videoCaptionsEnabled={post.videoCaptionsEnabled}
            videoCaptionText={post.videoCaptionText}
            subtitlesEnabled={post.subtitlesEnabled}
            subtitleText={post.subtitleText}
            postUserHandle={post.userHandle}
            postLocationLabel={
              [
                post.locationRegional,
                post.locationNational,
                post.userRegional,
                post.userNational,
                post.locationLocal,
                post.locationLabel,
              ]
                .map((value) => String(value || '').replace(/^(venue:|landmark:)/i, '').trim())
                .find(Boolean) || 'Gazetteer'
            }
            postAuthorAvatarUrl={(() => {
              const reclip = Boolean(post.isReclipped && post.originalUserHandle);
              const raw = (reclip ? post.originalUserAvatarUrl : post.avatarUrl) || getAvatarForHandle(reclip ? post.originalUserHandle : post.userHandle);
              return raw ? rewriteMediaUrlForClient(raw) : undefined;
            })()}
            postCreatedAt={post.createdAt?.toString()}
            postUserAccountType={post.userAccountType}
            videoPosterUrl={post.videoPosterUrl}
            priority={priority}
            tileMode={isTileBoostMode}
            activeCarouselIndex={carouselIndex}
          />
          {hasMedia && !isTileBoostMode && !isTextOnly ? (
            <div
              className="pointer-events-none absolute left-0 right-0 top-0 z-[6] h-9"
              style={{ background: 'linear-gradient(180deg, #000000 0%, rgba(0,0,0,0) 100%)' }}
            />
          ) : null}
          </>
        )}
      </div>
      {!isTileBoostMode && (
        <FeedPostNewsTicker post={post} carouselIndex={carouselIndex} />
      )}
      {!isTileBoostMode && carouselThumbItems.length > 1 ? (
        <div className="px-3 py-2 bg-black/95 border-t border-white/10">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold text-white/85 tracking-wide uppercase">Carousel</span>
            <span className="text-xs font-medium text-white/80">
              {carouselIndex + 1} / {carouselThumbItems.length}
            </span>
          </div>
          <div ref={carouselThumbRailRef} className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
            {carouselThumbItems.map((item, index) => {
              const isActive = index === carouselIndex;
              return (
                <button
                  key={`${post.id}-thumb-${index}`}
                  data-carousel-thumb-index={index}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCarouselIndex(index);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`relative w-14 h-14 shrink-0 overflow-hidden rounded-lg border transition-all ${
                    isActive ? 'border-white shadow-[0_0_0_1px_rgba(255,255,255,0.55)]' : 'border-white/25'
                  }`}
                  aria-label={`Show carousel item ${index + 1}`}
                  title={`Item ${index + 1}`}
                >
                  {item.type === 'video' ? (
                    <>
                      <video
                        src={item.url}
                        className="w-full h-full object-cover pointer-events-none"
                        muted
                        playsInline
                        preload="metadata"
                      />
                      <div className="absolute inset-0 bg-black/20 pointer-events-none" />
                      <div className="absolute right-1 bottom-1 text-white text-[9px] font-bold bg-black/60 rounded px-1">VID</div>
                    </>
                  ) : (
                    <img src={item.url} alt="" className="w-full h-full object-cover pointer-events-none" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {/* Caption + engagement are intentionally hidden for tile-grid boost posts (phone Instagram style). */}
      {!isTileBoostMode && (
        <>
          {(post.mediaUrl || (post.mediaItems && post.mediaItems.length > 0)) && (
            <div className="px-3 py-2.5">
              {displayCaption.length > 0 && (
                <CaptionText caption={displayCaption} />
              )}
            </div>
          )}
          <EngagementBar
            post={post}
            onLike={onLike}
            onShare={onShare}
            onOpenComments={onOpenComments}
            onReclip={onReclip}
            onSave={() => setSaveModalOpen(true)}
            onUnsave={() => setRemoveSavedOpen(true)}
            currentUserHandle={user?.handle}
            currentUserId={user?.id}
            showMetricsIcon={showBoostIcon && isBoosted}
            // Only show the blue Boost button where explicitly enabled (e.g. Boost page),
            // not on normal news feed cards.
            showBoostButton={false}
            onBoost={onBoost}
            onToggleMetrics={() => setIsMetricsOpen(!isMetricsOpen)}
            isMetricsOpen={isMetricsOpen}
            likeButtonRef={likeButtonRef}
            variant={'default'}
            knownBoosted={knownBoosted}
            onShareSuccess={onShareSuccess}
          />
        </>
      )}
      {/* Heart animation from tap to like button - rendered after EngagementBar so ref is set */}
      {!isTileBoostMode && heartAnimation && (() => {
        const el = likeButtonRef.current;
        return el ? (
          <HeartDropAnimation
            key={`heart-${post.id}-${heartAnimation.startX}-${heartAnimation.startY}`}
            startX={heartAnimation.startX}
            startY={heartAnimation.startY}
            targetElement={el}
            onComplete={() => setHeartAnimation(null)}
          />
        ) : null;
      })()}
      {/* News Ticker Banner */}
      {!isTileBoostMode && post.bannerText && (
        <div className="h-7 bg-black dark:bg-black overflow-hidden border-t border-gray-700 dark:border-gray-700">
          <div className="news-ticker-container h-full flex items-center">
            <div className="news-ticker-text text-white dark:text-white font-semibold text-xs whitespace-nowrap">
              {post.bannerText} â€¢ {post.bannerText} â€¢ {post.bannerText} â€¢ {post.bannerText}
            </div>
          </div>
        </div>
      )}
      {!isTileBoostMode && (
        showBoostIcon && <BoostMetrics post={post} isOpen={isMetricsOpen} />
      )}
      {user && (
        <>
          <PostMenuModal
            post={post}
            userId={user.id}
            isOpen={menuOpen}
            onClose={() => setMenuOpen(false)}
            onShare={onShare}
            onReport={async () => {
              const { openReportPost } = await import('./utils/reportPostSession');
              const viewerId = user ? getStableUserId(user) : '';
              openReportPost({
                postId: post.id,
                authorHandle: post.userHandle,
                onHide: async () => {
                  if (viewerId) await hideFeedPostWeb(viewerId, post.id);
                  onHidePost?.(post.id);
                },
                onMute: async () => {
                  if (viewerId) await muteFeedAuthorWeb(viewerId, post.userHandle);
                  onMuteAuthor?.(post.userHandle);
                },
                onBlock: async () => {
                  if (viewerId) await blockFeedAuthorWeb(viewerId, post.userHandle);
                  try {
                    await blockUser(user.handle, post.userHandle);
                  } catch {
                    /* DM block map is best-effort */
                  }
                  onBlockAuthor?.(post.userHandle);
                },
              });
              setMenuOpen(false);
            }}
            onUnfollow={onFollow ? async () => { await onFollow(); } : undefined}
            onMute={async () => {
              const viewerId = user ? getStableUserId(user) : '';
              if (!viewerId) return;
              await muteFeedAuthorWeb(viewerId, post.userHandle);
              onMuteAuthor?.(post.userHandle);
              showToast(`${post.userHandle} muted`);
              setMenuOpen(false);
            }}
            onBlock={async () => {
              const viewerId = user ? getStableUserId(user) : '';
              if (!viewerId) return;
              await blockFeedAuthorWeb(viewerId, post.userHandle);
              try {
                await blockUser(user!.handle, post.userHandle);
              } catch {
                /* DM block map is best-effort */
              }
              onBlockAuthor?.(post.userHandle);
              showToast(`${post.userHandle} blocked`);
              setMenuOpen(false);
            }}
            onHide={() => {
              const viewerId = user ? getStableUserId(user) : '';
              if (!viewerId) return;
              void hideFeedPostWeb(viewerId, post.id).then(() => {
                onHidePost?.(post.id);
                showToast('Post hidden');
                setMenuOpen(false);
              });
            }}
            onNotInterested={() => {
              const viewerId = user ? getStableUserId(user) : '';
              if (!viewerId) return;
              void markNotInterestedFeedPostWeb(viewerId, post.id).then(() => {
                onNotInterestedPost?.(post.id);
                showToast('We will show fewer posts like this');
                setMenuOpen(false);
              });
            }}
            onDelete={onDelete}
            onEdit={() => {
              setMenuOpen(false);
              setEditModalOpen(true);
            }}
            onArchive={async () => {
              const viewerId = getStableUserId(user);
              markFeedPostArchived(viewerId, post.id);
              showToast('Post archived');
            }}
            onBoost={onBoost}
            onReclip={onReclip}
            onTurnOnNotifications={() => {
              const viewerId = getStableUserId(user);
              setPostNotificationsPref(viewerId, post.id, true);
              setHasPostNotifications(true);
              showToast('Youâ€™ll get notifications about this post');
            }}
            onTurnOffNotifications={() => {
              const viewerId = getStableUserId(user);
              setPostNotificationsPref(viewerId, post.id, false);
              setHasPostNotifications(false);
              showToast('Post notifications off');
            }}
            isCurrentUser={user.handle === post.userHandle}
            isFollowing={post.isFollowing === true}
            isSaved={isSaved}
            isMuted={user ? isFeedAuthorMutedWeb(getStableUserId(user), post.userHandle) : false}
            isBlocked={user ? isFeedAuthorBlockedWeb(getStableUserId(user), post.userHandle) : false}
            hasNotifications={hasPostNotifications}
            onOpenSave={handleQuickSaveFromMenu}
            onCreateGroup={
              user?.id && user?.handle === post.userHandle
                ? () => {
                    setMenuOpen(false);
                    setCreateGroupOpen(true);
                  }
                : undefined
            }
            onInviteToGroup={
              user?.id && user.handle !== post.userHandle
                ? () => setInviteToGroupOpen(true)
                : undefined
            }
          />
          <PickGroupToInviteFeedUserModal
            isOpen={inviteToGroupOpen}
            onClose={() => setInviteToGroupOpen(false)}
            inviteeHandle={post.userHandle}
          />
          <CreateGroupModal
            isOpen={createGroupOpen}
            onClose={() => setCreateGroupOpen(false)}
            onCreated={(g) => {
              setCreateGroupOpen(false);
              navigate(`/messages/group/${encodeURIComponent(g.id)}`, {
                state: { communityCreated: true, communityCreatedName: g.name },
              });
            }}
          />
          <GazetteerAlertSheet
            visible={removeSavedOpen}
            variant="card"
            showIcon={false}
            title="Remove from Saved and Collections?"
            message="Removing this will also remove it from all collections."
            confirmButtonText="Remove from saved"
            cancelButtonText="Cancel"
            showCancelButton
            onConfirm={() => {
              setRemoveSavedOpen(false);
              if (!user?.id) return;
              void unsavePost(user.id, post.id)
                .then(() => {
                  setIsSaved(false);
                  window.dispatchEvent(new CustomEvent(`postSaved-${post.id}`));
                })
                .catch((err) => {
                  console.error('Unsave failed:', err);
                });
            }}
            onDismiss={() => setRemoveSavedOpen(false)}
          />
          <SavePostModal
            post={post}
            userId={user.id}
            isOpen={saveModalOpen}
            onClose={() => setSaveModalOpen(false)}
          />
          <EditPostModal
            post={post}
            isOpen={editModalOpen}
            onClose={() => setEditModalOpen(false)}
            onSave={async (text: string, location: string, venue: string, landmark: string) => {
              try {
                await updatePost(post.id, {
                  text,
                  location,
                  venue: venue || undefined,
                  landmark: landmark || undefined,
                });
              } catch (err: any) {
                const isConnectionError =
                  err?.message === 'CONNECTION_REFUSED' ||
                  err?.name === 'ConnectionRefused' ||
                  err?.message?.includes('Failed to fetch') ||
                  err?.message?.includes('ERR_CONNECTION_REFUSED') ||
                  err?.message?.includes('NetworkError');

                if (isConnectionError) {
                  console.warn('Backend not available, updating post locally');
                  window.dispatchEvent(new CustomEvent(`updatePostInFeed-${post.id}`, {
                    detail: { text, location, venue, landmark }
                  }));
                  return;
                }
                throw err;
              }
              window.dispatchEvent(new CustomEvent(`postUpdated-${post.id}`, {
                detail: { text, location, venue, landmark }
              }));
            }}
          />
        </>
      )}
      {/* Tagged Users Bottom Sheet */}
      {post.taggedUsers && post.taggedUsers.length > 0 && (
        <TaggedUsersBottomSheet
          isOpen={showTaggedUsersModal}
          onClose={() => setShowTaggedUsersModal(false)}
          taggedUserHandles={post.taggedUsers}
        />
      )}
      {imageFullscreenSlides.length > 0 && (
        <ImageFullscreenViewer
          images={imageFullscreenSlides}
          initialIndex={imageFullscreenStartIndex}
          isOpen={imageFullscreenOpen}
          originRect={imageFullscreenOrigin}
          onClose={handleCloseImageFullscreen}
          onMenu={() => setMenuOpen(true)}
          engagement={{
            postId: post.id,
            likes: post.stats.likes,
            comments: post.stats.comments,
            shares: post.stats.shares,
            reclips: post.stats.reclips,
            views: post.stats.views,
            userLiked: post.userLiked,
            userReclipped: !!post.userReclipped,
            userHandle: post.userHandle,
            currentUserHandle: user?.handle,
            isFollowing: !!post.isFollowing,
            caption: displayCaption,
            authorAvatarUrl:
              (user?.handle === post.userHandle
                ? user?.avatarUrl || (user as { avatar_url?: string } | null)?.avatar_url || post.avatarUrl
                : post.avatarUrl) || getAvatarForHandle(post.userHandle),
            viewerAvatarUrl: user?.avatarUrl,
            viewerName: user?.name || user?.handle,
            onLike,
            onComment: handleImageFullscreenComment,
            onReclip: handleImageFullscreenReclip,
            onShare,
            onFollow,
            onVisitProfile: () => {
              handleCloseImageFullscreen();
              navigate(`/user/${encodeURIComponent(post.userHandle)}`, {
                state: { sourcePostId: post.id },
              });
            },
          }}
        />
      )}
    </article>
  );
});

const AdCard = React.memo(function AdCard({ ad, onImpression, onClick }: {
  ad: Ad;
  onImpression: () => Promise<void>;
  onClick: () => Promise<void>;
}) {
  const titleId = `ad-title-${ad.id}`;
  const [hasBeenViewed, setHasBeenViewed] = React.useState(false);
  const articleRef = React.useRef<HTMLElement>(null);

  // Track impressions when ad comes into viewport (using epoch time)
  React.useEffect(() => {
    if (hasBeenViewed) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !hasBeenViewed) {
            setHasBeenViewed(true);
            observer.disconnect();
            onImpression();
          }
        });
      },
      { threshold: 0.5 }
    );

    if (articleRef.current) {
      observer.observe(articleRef.current);
    }

    return () => observer.disconnect();
  }, [hasBeenViewed, onImpression]);

  const handleClick = async () => {
    await onClick();
    if (ad.linkUrl) {
      window.open(ad.linkUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <article ref={articleRef} aria-labelledby={titleId} className="mx-0 mb-4 rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 animate-[cardBounce_0.6s_ease-out]" style={{ backgroundColor: '#030712' }}>
      {/* Ad Header */}
      <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Sponsored</span>
          <span className="text-xs text-gray-400">Â·</span>
          <span className="text-xs text-gray-600 dark:text-gray-300">{ad.advertiserHandle}</span>
        </div>
        {ad.createdAt && (
          <span className="text-xs text-gray-400">{timeAgo(ad.createdAt)}</span>
        )}
      </div>

      {/* Ad Content */}
      <div className="relative">
        <Media
          url={ad.mediaUrl}
          mediaType={ad.mediaType}
          onDoubleLike={async () => { }}
          onOpenScenes={() => { }}
        />
        <button
          onClick={handleClick}
          className="absolute bottom-4 left-1/2 transform -translate-x-1/2 bg-brand-600 hover:bg-brand-700 text-white px-6 py-2 rounded-full font-semibold shadow-lg transition-colors"
        >
          {ad.callToAction || 'Learn More'}
        </button>
      </div>

      {/* Ad Description */}
      {ad.description && (
        <div className="px-4 py-3">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-1">{ad.title}</h3>
          <p className="text-sm text-gray-600 dark:text-gray-300">{ad.description}</p>
        </div>
      )}
    </article>
  );
});

type Stories24RailItem = {
  handle: string;
  title: string;
  /** `username@location` for rail caption (no extra @). */
  subtitle?: string;
  thumb?: string;
  previewVideoUrl?: string;
  coverColors?: string[];
  avatarUrl?: string;
  storyId?: string;
  storyIds?: string[];
  hasViewed?: boolean;
};

const STORIES24_RAIL_RETURN_KEY = 'clips:stories24RailReturn';
/** Persisted handle when opening /stories from feed rail â€” survives `location.state` loss on some mobile browsers. Keep in sync with StoriesPage. */
const STORIES24_FROM_RAIL_HANDLE_KEY = 'clips:stories24OpenedFromRailHandle';
const STORIES24_FEED_SCROLL_Y_KEY = 'clips:stories24FeedScrollY';
const STORIES24_RESTORE_FEED_SCROLL_FLAG = 'clips:stories24RestoreFeedScroll';
/** Expand: confident ease-out (streaming-style). Collapse: slight overshoot so the card â€œdropsâ€ back. */
const STORIES24_EXPAND_MS = 560;
const STORIES24_COLLAPSE_MS = 720;
const STORIES24_COLLAPSE_EASING = 'cubic-bezier(0.34, 1.28, 0.32, 1)';

/**
 * Imperative DOM + useLayoutEffect only: avoids React async state so the shrink actually runs on Android WebView.
 * rAF retry until the rail card exists (no reliance on feedPostCount / React memo timing).
 */
function Stories24RailCollapseOverlay() {
  const location = useLocation();

  React.useLayoutEffect(() => {
    if (location.pathname !== '/feed') return;

    let cancelled = false;
    let rafId = 0;
    let safetyId = 0;
    let outerNode: HTMLDivElement | null = null;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

    const cleanupDom = () => {
      if (outerNode?.parentNode) outerNode.remove();
      outerNode = null;
    };

    const tryRun = () => {
      if (cancelled) return;

      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem(STORIES24_RAIL_RETURN_KEY);
      } catch {
        return;
      }
      if (!raw) return;

      if (typeof performance !== 'undefined' && performance.now() - t0 > 3200) {
        return;
      }

      let handle = '';
      let previewVideoUrl: string | undefined;
      let previewThumb: string | undefined;
      try {
        const parsed = JSON.parse(raw) as {
          handle?: string;
          previewVideoUrl?: string;
          previewThumb?: string;
        };
        handle = parsed.handle || '';
        previewVideoUrl = parsed.previewVideoUrl;
        previewThumb = parsed.previewThumb;
      } catch {
        try {
          sessionStorage.removeItem(STORIES24_RAIL_RETURN_KEY);
        } catch {
          /* ignore */
        }
        return;
      }
      if (!handle) return;

      const sel = `[data-stories24-card="${encodeURIComponent(handle)}"]`;
      const cardEl = document.querySelector(sel) as HTMLElement | null;
      if (!cardEl) {
        rafId = window.requestAnimationFrame(tryRun);
        return;
      }

      cardEl.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const cr = cardEl.getBoundingClientRect();
      const rect = { top: cr.top, left: cr.left, width: cr.width, height: cr.height };
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (rect.width < 8 || rect.height < 8) {
        rafId = window.requestAnimationFrame(tryRun);
        return;
      }

      try {
        sessionStorage.removeItem(STORIES24_RAIL_RETURN_KEY);
      } catch {
        /* ignore */
      }

      const outer = document.createElement('div');
      outerNode = outer;
      outer.setAttribute('data-stories24-collapse-root', '1');
      outer.setAttribute('aria-hidden', 'true');
      outer.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:2147483647',
        'pointer-events:none',
        'background:rgba(0,0,0,0.28)',
        'transform:translateZ(0)',
        '-webkit-transform:translateZ(0)',
      ].join(';');

      const shell = document.createElement('div');
      const durMs = STORIES24_COLLAPSE_MS;
      const ease = STORIES24_COLLAPSE_EASING;
      shell.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        `width:${vw}px`,
        `height:${vh}px`,
        'overflow:hidden',
        'box-sizing:border-box',
        'transform-origin:0 0',
        '-webkit-transform-origin:0 0',
        'will-change:transform',
        '-webkit-will-change:transform',
        '-webkit-transform:translate(0,0) scale(1,1)',
        'transform:translate(0,0) scale(1,1)',
        'backface-visibility:hidden',
        '-webkit-backface-visibility:hidden',
        'background:#101b2f',
        'box-shadow:0 24px 72px rgba(0,0,0,0.55)',
      ].join(';');

      const tint = document.createElement('div');
      tint.style.cssText =
        'position:absolute;inset:0;pointer-events:none;background:linear-gradient(135deg,rgba(100,116,139,0.25),rgba(56,189,248,0.2),rgba(99,102,241,0.25))';
      shell.appendChild(tint);

      // Static image only during shrink â€” video inside a transform-animated shell often no-ops the animation on Android/WebKit.
      if (previewThumb) {
        const img = document.createElement('img');
        img.src = previewThumb;
        img.alt = '';
        img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
        shell.appendChild(img);
      }

      const veil = document.createElement('div');
      veil.style.cssText = 'position:absolute;inset:0;background:rgba(0,0,0,0.12);pointer-events:none';
      shell.appendChild(veil);

      outer.appendChild(shell);
      document.body.appendChild(outer);

      const tx = rect.left;
      const ty = rect.top;
      const sx = rect.width / vw;
      const sy = rect.height / vh;
      const endTransform = `translate(${tx}px,${ty}px) scale(${sx},${sy})`;

      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let removed = false;
      function onEnd(ev: TransitionEvent) {
        if (ev.target !== shell) return;
        if (ev.propertyName !== 'transform' && ev.propertyName !== '-webkit-transform') return;
        remove();
      }
      function remove() {
        if (removed) return;
        removed = true;
        shell.removeEventListener('transitionend', onEnd);
        outer.remove();
        outerNode = null;
      }

      const applyEnd = () => {
        shell.style.transition = `transform ${durMs}ms ${ease},-webkit-transform ${durMs}ms ${ease}`;
        shell.style.webkitTransition = `-webkit-transform ${durMs}ms ${ease}`;
        void shell.offsetHeight;
        shell.style.webkitTransform = endTransform;
        shell.style.transform = endTransform;
      };

      shell.addEventListener('transitionend', onEnd);

      if (reducedMotion) {
        applyEnd();
        safetyId = window.setTimeout(remove, 100);
      } else {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(applyEnd);
        });
        safetyId = window.setTimeout(remove, durMs + 280);
      }
    };

    tryRun();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(safetyId);
      cleanupDom();
    };
  }, [location.pathname, location.key]);

  return null;
}

/** Same violet → purple → pink as the Your Shorts chip ring. */
const STORIES24_OWN_SHORTS_RING = 'linear-gradient(135deg, #A78BFA, #7C3AED, #DB2777)';
/** Idle rail cards — quiet outline until scrolled into the front slot. */
const STORIES24_CARD_BORDER =
  'linear-gradient(#03091B, #03091B) padding-box, linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)) border-box';
/** Front-slot card only — purple Shorts spectrum. */
const STORIES24_LIT_BORDER =
  `linear-gradient(#03091B, #03091B) padding-box, ${STORIES24_OWN_SHORTS_RING} border-box`;

/** Full-bleed still, then the video first frame, then text-card colors. Independent of caption. */
function Stories24RailCardWash({
  still,
  previewSrc,
  coverColors,
}: {
  still: string;
  previewSrc: string;
  coverColors?: string[];
}) {
  const [stillFailed, setStillFailed] = React.useState(false);
  React.useEffect(() => {
    setStillFailed(false);
  }, [still]);
  const showStill = !!still && !stillFailed;
  if (showStill) {
    return (
      <img
        src={still}
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        onError={() => setStillFailed(true)}
      />
    );
  }
  if (previewSrc) {
    return (
      <video
        src={previewSrc}
        muted
        playsInline
        preload="metadata"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
    );
  }
  if (coverColors && coverColors.length >= 2) {
    return (
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(135deg, ${coverColors[0]}, ${coverColors[coverColors.length - 1]})`,
        }}
        aria-hidden
      />
    );
  }
  return null;
}

/** Horizontal Stories 24 strip — short cards and a spectrum border on the front card. */
function Stories24FeedRail({
  stories24Items,
  navigate,
  onBeforeOpenStoryFromRail,
  previewVideosPaused: _previewVideosPaused = false,
}: {
  stories24Items: Stories24RailItem[];
  navigate: ReturnType<typeof useNavigate>;
  /** Snapshot main feed scroll so /feed can restore after remount (route switch unmounts the feed). */
  onBeforeOpenStoryFromRail?: () => void;
  /** Pause rail MP4 previews while the main feed is scrolling or tab is hidden. */
  previewVideosPaused?: boolean;
}) {
  const [expandingStory, setExpandingStory] = React.useState<{
    item: Stories24RailItem;
    railHandles: string[];
    rect: { top: number; left: number; width: number; height: number };
    phase: 'start' | 'expand';
  } | null>(null);
  const openStoryFromRail = React.useCallback((storyItem: Stories24RailItem, railHandles: string[]) => {
    onBeforeOpenStoryFromRail?.();
    try {
      sessionStorage.setItem(STORIES24_FROM_RAIL_HANDLE_KEY, storyItem.handle);
    } catch {
      /* ignore */
    }
    navigate('/stories', {
      state: {
        openUserHandle: storyItem.handle,
        railHandles,
        fromStories24Rail: true,
        previewVideoUrl: storyItem.previewVideoUrl,
        previewThumb: storyItem.thumb,
      },
    });
  }, [navigate, onBeforeOpenStoryFromRail]);

  const handleStoryCardTap = React.useCallback((_e: React.MouseEvent<HTMLButtonElement>, storyItem: Stories24RailItem) => {
    const railHandles = stories24Items
      .map((item) => item.handle)
      .filter((handle) => handle && !isStories24AddYoursHandle(handle));
    openStoryFromRail(storyItem, railHandles);
  }, [openStoryFromRail, stories24Items]);

  React.useEffect(() => {
    if (!expandingStory) return;
    let frame = 0;
    if (expandingStory.phase === 'start') {
      frame = window.requestAnimationFrame(() => {
        setExpandingStory((prev) => prev ? { ...prev, phase: 'expand' } : null);
      });
    }
    const timer = window.setTimeout(() => {
      openStoryFromRail(expandingStory.item, expandingStory.railHandles);
      setExpandingStory(null);
    }, STORIES24_EXPAND_MS);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [expandingStory, openStoryFromRail]);

  const { user } = useAuth();
  const [addToStoryOpen, setAddToStoryOpen] = React.useState(false);
  const [ownShortsMenuOpen, setOwnShortsMenuOpen] = React.useState(false);
  const viewerHandleKey = (user?.handle || '').trim().toLowerCase();
  const orderedItems = React.useMemo(
    () => orderStories24RailItems(stories24Items, user?.handle),
    [stories24Items, user?.handle],
  );
  const ownStoryItem = React.useMemo(
    () =>
      viewerHandleKey
        ? orderedItems.find((item) => item.handle.trim().toLowerCase() === viewerHandleKey) ?? null
        : null,
    [orderedItems, viewerHandleKey],
  );
  const hasOwnActiveShorts = !!ownStoryItem;
  const displayCards = React.useMemo(
    () =>
      rankStories24RailItems(orderedItems).filter(({ item }) => {
        if (isStories24AddYoursHandle(item.handle)) return false;
        if (viewerHandleKey && item.handle.trim().toLowerCase() === viewerHandleKey) return false;
        return true;
      }),
    [orderedItems, viewerHandleKey],
  );
  const hasMoreStories =
    orderedItems.filter((item) => {
      if (isStories24AddYoursHandle(item.handle)) return false;
      if (viewerHandleKey && item.handle.trim().toLowerCase() === viewerHandleKey) return false;
      return true;
    }).length > STORIES24_RAIL_MAX_CARDS;
  const railSlotCount = displayCards.length + (hasMoreStories ? 1 : 0);
  const OWN_SHORTS_SLOT_W = OWN_SHORTS_CANVAS_SIZE + 4;
  const [focusedCardIndex, setFocusedCardIndex] = React.useState(0);
  const focusedCardIndexRef = React.useRef(0);
  const onRailScroll = React.useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      if (railSlotCount <= 0) return;
      const adjustedX = Math.max(0, event.currentTarget.scrollLeft - OWN_SHORTS_SLOT_W);
      const next = Math.max(
        0,
        Math.min(railSlotCount - 1, Math.round(adjustedX / 230)),
      );
      if (next === focusedCardIndexRef.current) return;
      focusedCardIndexRef.current = next;
      setFocusedCardIndex(next);
    },
    [railSlotCount],
  );
  const litCardIndex = Math.min(focusedCardIndex, Math.max(0, railSlotCount - 1));

  if (stories24Items.length === 0) return null;

  const handleOwnShortsPress = () => {
    setOwnShortsMenuOpen(true);
  };

  const viewOwnShorts = () => {
    if (!ownStoryItem) return;
    const railHandles = stories24Items
      .map((item) => item.handle)
      .filter((handle) => handle && !isStories24AddYoursHandle(handle));
    openStoryFromRail(ownStoryItem, railHandles);
  };

  const openViewAll = () => {
    const stories = orderedItems.filter((item) => {
      if (isStories24AddYoursHandle(item.handle)) return false;
      if (viewerHandleKey && item.handle.trim().toLowerCase() === viewerHandleKey) return false;
      return true;
    });
    const next = stories[STORIES24_RAIL_MAX_CARDS] || stories[0];
    if (!next) return;
    openStoryFromRail(
      next,
      stories.map((item) => item.handle),
    );
  };

  return (
    <div className="w-full py-1">
      <AddToStorySheet visible={addToStoryOpen} onDismiss={() => setAddToStoryOpen(false)} />
      <GazetteerMenuSheet
        visible={ownShortsMenuOpen}
        tone="shorts"
        title="Your Shorts"
        subtitle="View what you posted, or add a new one."
        cancelLabel="Cancel"
        onDismiss={() => setOwnShortsMenuOpen(false)}
        options={[
          {
            label: 'View',
            icon: <FiEye className="h-5 w-5" />,
            onPress: viewOwnShorts,
          },
          {
            label: 'Add',
            icon: <FiPlus className="h-5 w-5" />,
            onPress: () => setAddToStoryOpen(true),
          },
        ]}
      />
      <div
        className="flex items-center gap-2.5 overflow-x-auto scrollbar-hide pl-3 pr-4"
        onScroll={onRailScroll}
      >
          <button
            type="button"
            onClick={handleOwnShortsPress}
            className="relative flex shrink-0 items-center justify-center overflow-visible"
            style={{ width: OWN_SHORTS_CANVAS_SIZE, height: Math.max(72, OWN_SHORTS_CANVAS_SIZE) }}
            aria-label="Your Shorts"
            title="Your Shorts"
          >
            <span
              className="relative flex items-center justify-center overflow-visible"
              style={{ width: OWN_SHORTS_CANVAS_SIZE, height: OWN_SHORTS_CANVAS_SIZE }}
            >
              {hasOwnActiveShorts ? (
                <span
                  className="relative flex items-center justify-center rounded-full p-0.5"
                  style={{
                    width: OWN_SHORTS_CHIP_SIZE,
                    height: OWN_SHORTS_CHIP_SIZE,
                    background: 'linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777)',
                  }}
                >
                  <span className="flex h-full w-full items-center justify-center rounded-full bg-black/85">
                    <IoSparklesOutline className="h-[22px] w-[22px] text-white" />
                  </span>
                  <span className="absolute right-0.5 top-0.5 z-[2] h-2.5 w-2.5 rounded-full border border-[rgba(11,7,17,0.9)] bg-[#C084FC]" />
                </span>
              ) : (
                <span
                  className="flex items-center justify-center rounded-full border border-white/20 bg-white/[0.08]"
                  style={{ width: OWN_SHORTS_CHIP_SIZE, height: OWN_SHORTS_CHIP_SIZE }}
                >
                  <IoSparklesOutline className="h-[22px] w-[22px] text-white" />
                </span>
              )}
              <OwnShortsCurvedLabel hasActiveShorts={hasOwnActiveShorts} />
            </span>
          </button>
          {displayCards.length === 0 ? (
            <button
              type="button"
              onClick={() => navigate('/discover')}
              className="flex h-[72px] w-[220px] shrink-0 items-center gap-2.5 rounded-xl border border-[rgba(168,85,247,0.25)] bg-white/[0.03] px-3 py-2.5 text-left"
              aria-label="Shorts from people you follow appear here. Find people to follow."
              title="Find people to follow"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[rgba(168,85,247,0.2)] bg-[rgba(168,85,247,0.08)]">
                <FiUserPlus className="h-4 w-4 text-[rgba(196,181,253,0.7)]" />
              </span>
              <span className="min-w-0 flex-1 text-[12px] font-semibold leading-4 text-white">
                Shorts from people you follow appear here
              </span>
            </button>
          ) : null}
          {displayCards.map(({ item }) => {
            const seen = stories24RailItemIsSeen(item);
            const avatarRaw = item.avatarUrl || getAvatarForHandle(item.handle);
            const avatarSrc = avatarRaw ? rewriteMediaUrlForClient(avatarRaw) : undefined;
            const rawTitle = (item.title || '').trim();
            const linkLabel = storyRailLinkLabel(rawTitle);
            const caption = linkLabel
              ? linkLabel
              : rawTitle && !['shared a post', 'new story', 'add yours'].includes(rawTitle.toLowerCase())
                ? rawTitle
                : '';
            const displayHandle = item.handle.replace(/^@/, '').includes('@')
              ? item.handle.replace(/^@/, '')
              : `@${item.handle.replace(/^@/, '')}`;
            const cardLabel = caption || displayHandle;
            const cardMeta = caption ? item.subtitle || displayHandle : '';
            const stillRaw = (item.thumb || '').trim();
            const still =
              stillRaw &&
              stillRaw !== 'public' &&
              stillRaw !== 'close_friends' &&
              stillRaw !== 'only_me' &&
              !/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(stillRaw)
                ? stillRaw.startsWith('data:')
                  ? stillRaw
                  : rewriteMediaUrlForClient(stillRaw)
                : '';
            const previewRaw = (item.previewVideoUrl || '').trim();
            const previewSrc = previewRaw ? rewriteMediaUrlForClient(previewRaw) || previewRaw : '';
            return (
              <div key={item.handle} className="flex shrink-0 items-center">
                <button
                  type="button"
                  data-stories24-card={encodeURIComponent(item.handle)}
                  onClick={(e) => handleStoryCardTap(e, item)}
                  className="relative flex h-[72px] w-[220px] items-center overflow-hidden rounded-xl border border-[rgba(255,255,255,0.12)] bg-[#03091B] px-2.5 py-2 text-left"
                >
                  <Stories24RailCardWash still={still} previewSrc={previewSrc} coverColors={item.coverColors} />
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{ background: 'linear-gradient(90deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.46) 52%, rgba(0,0,0,0.16) 100%)' }}
                    aria-hidden
                  />
                  <span
                    className="relative z-[1] flex shrink-0 items-center justify-center rounded-full"
                    style={{
                      padding: 1.5,
                      background: seen
                        ? 'rgba(255,255,255,0.28)'
                        : 'linear-gradient(135deg, #A78BFA, #7C3AED, #DB2777)',
                    }}
                  >
                    <span className="flex items-center justify-center rounded-full bg-[#03091B] p-[2px]">
                      <Avatar
                        src={avatarSrc}
                        name={displayHandle.replace(/^@/, '').split('@')[0] || 'User'}
                        size={36}
                        hideBorder
                      />
                    </span>
                  </span>
                  <span className={`relative z-[1] ml-2.5 min-w-0 flex-1 ${caption ? '' : 'flex flex-col justify-center'}`}>
                    <span className="block text-[13px] font-semibold leading-4 text-white line-clamp-2">{cardLabel}</span>
                    {cardMeta ? (
                      <span className="mt-0.5 block truncate text-[11px] font-medium leading-[13px] text-[rgba(255,255,255,0.6)]">
                        {cardMeta}
                      </span>
                    ) : null}
                  </span>
                </button>
              </div>
            );
          })}
          {hasMoreStories ? (
            <div className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={openViewAll}
                className="flex h-[72px] w-[220px] items-center justify-center overflow-hidden rounded-xl border-2 border-transparent bg-[#03091B] text-[15px] font-bold text-white"
                style={{
                  background:
                    displayCards.length === litCardIndex
                      ? STORIES24_LIT_BORDER
                      : STORIES24_CARD_BORDER,
                }}
              >
                View all
              </button>
            </div>
          ) : null}
      </div>
      {expandingStory &&
        createPortal(
          <div className="fixed inset-0 z-[140] pointer-events-none">
            <div
              className="absolute overflow-hidden bg-black shadow-[0_20px_60px_rgba(0,0,0,0.45)] transition-[top,left,width,height,border-radius,box-shadow] ease-[cubic-bezier(0.16,1,0.3,1)] will-change-[top,left,width,height,border-radius]"
              style={{
                transitionDuration: `${STORIES24_EXPAND_MS}ms`,
                top: expandingStory.phase === 'start' ? expandingStory.rect.top : 0,
                left: expandingStory.phase === 'start' ? expandingStory.rect.left : 0,
                width: expandingStory.phase === 'start' ? expandingStory.rect.width : window.innerWidth,
                height: expandingStory.phase === 'start' ? expandingStory.rect.height : window.innerHeight,
                borderRadius: expandingStory.phase === 'start' ? 16 : 0,
              }}
            >
              <div className="absolute inset-0 bg-gradient-to-b from-black to-[#23104F]" />
              {/* Do not use a video element here — mobile compositors break parent expand animation. */}
              {(() => {
                const raw = (expandingStory.item.thumb || '').trim();
                const openStill =
                  raw &&
                  raw !== 'public' &&
                  raw !== 'close_friends' &&
                  raw !== 'only_me' &&
                  !/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(raw)
                    ? raw.startsWith('data:')
                      ? raw
                      : rewriteMediaUrlForClient(raw)
                    : '';
                return openStill ? (
                  <img
                    src={openStill}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : null;
              })()}
              <div className="absolute inset-0 bg-black/20" />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

function FeedPageWrapper() {
  const { user, login } = useAuth();
  const userId = getStableUserId(user);
  const online = useOnline();
  const routerLocation = useLocation();
  const navigate = useNavigate();
  const requestTokenRef = React.useRef(0);
  /** Tracks route transitions so we can clear stuck loaders when re-entering /feed from elsewhere. */
  const wasOnFeedPathRef = React.useRef(false);

  // Initialize active tab based on user's national location, with fallback
  const defaultNational = user?.national || 'Ireland';
  const [active, setActive] = React.useState<Tab>(defaultNational);
  const applyCustomLocationFromHeader = React.useCallback((
    location: string,
    filterType: 'location' | 'venue' | 'landmark' = 'location',
    meta?: { label?: string; placeId?: string | null; scope?: string; parentFilter?: string | null }
  ) => {
    const filter = location.trim();
    if (!filter) return;
    const label = (meta?.label ?? filter).trim() || filter;
    const placeId = meta?.placeId?.trim() || null;
    const scope = meta?.scope?.trim() || '';
    const parentFilter = meta?.parentFilter?.trim() || null;

    setShowFollowingFeed(false);
    // Leaving `active === 'Following'` used to force discover via currentFilter; exit Following tab for UX + consistency.
    setActive((prev) => (prev === 'Following' ? (user?.national || defaultNational) : prev));
    recordVisitedFeedPlace(filter, label);
    setCustomLocation(filter);
    setCustomLocationLabel(label);
    setCustomLocationPlaceId(placeId);
    setCustomFilterType(filterType);
    setCustomParentFilter(parentFilter);
    setPages([]);
    setCursor(0);
    setEnd(false);
    setError(null);
    pagesLoadedForFilterRef.current = null;
    requestTokenRef.current++;

    try {
      sessionStorage.removeItem('pendingLocation');
      sessionStorage.removeItem('pendingLocationLabel');
      sessionStorage.removeItem('pendingLocationScope');
      sessionStorage.removeItem('pendingLocationPlaceId');
      sessionStorage.removeItem('pendingFilterType');
      sessionStorage.removeItem('pendingParentFilter');
      window.dispatchEvent(
        new CustomEvent('locationChange', {
          detail: {
            location: filter,
            locationLabel: label,
            locationScope: scope || undefined,
            placeId,
            filterType,
            parentFilter,
          },
        })
      );
    } catch {
      /* ignore */
    }

    const params = new URLSearchParams({ location: filter, label });
    if (scope) params.set('scope', scope);
    if (filterType === 'venue' || filterType === 'landmark') {
      params.set('type', filterType);
    }
    if (placeId) params.set('place_id', placeId);
    if (parentFilter) params.set('parent', parentFilter);
    navigate(`/feed?${params.toString()}`, { replace: true });
  }, [user?.national, defaultNational, navigate]);

  const clearCustomLocationFromHeader = React.useCallback(() => {
    try {
      const params = new URLSearchParams(routerLocation.search);
      if (params.has('location') || params.has('type') || params.has('label') || params.has('scope') || params.has('place_id') || params.has('parent')) {
        params.delete('location');
        params.delete('label');
        params.delete('scope');
        params.delete('type');
        params.delete('place_id');
        params.delete('parent');
        const nextSearch = params.toString();
        navigate(nextSearch ? `/feed?${nextSearch}` : '/feed', { replace: true });
      }
    } catch {
      // ignore URL parsing errors
    }
    setCustomLocation(null);
    setCustomLocationLabel(null);
    setCustomLocationPlaceId(null);
    setCustomFilterType(null);
    setCustomParentFilter(null);
    setPages([]);
    setCursor(0);
    setEnd(false);
    setError(null);
  }, [routerLocation.search, navigate]);

  /** Reset to the user's national home feed and strip Discover location from state + URL. */
  const goHomeFeed = React.useCallback(() => {
    setShowFollowingFeed(false);
    setActive(user?.national || defaultNational);
    setCustomLocation(null);
    setCustomLocationLabel(null);
    setCustomLocationPlaceId(null);
    setCustomFilterType(null);
    setCustomParentFilter(null);
    setPages([]);
    setCursor(0);
    setEnd(false);
    setLoading(false);
    setError(null);
    pagesLoadedForFilterRef.current = null;
    requestTokenRef.current++;
    try {
      sessionStorage.removeItem('pendingLocation');
      sessionStorage.removeItem('pendingLocationLabel');
      sessionStorage.removeItem('pendingLocationScope');
      sessionStorage.removeItem('pendingLocationPlaceId');
      sessionStorage.removeItem('pendingFilterType');
      sessionStorage.removeItem('pendingParentFilter');
    } catch {
      /* ignore */
    }
    try {
      const params = new URLSearchParams(routerLocation.search);
      if (params.has('location') || params.has('type') || params.has('label') || params.has('scope') || params.has('place_id') || params.has('parent')) {
        params.delete('location');
        params.delete('label');
        params.delete('place_id');
        params.delete('scope');
        params.delete('type');
        params.delete('parent');
        const nextSearch = params.toString();
        navigate(nextSearch ? `/feed?${nextSearch}` : '/feed', { replace: true });
      }
    } catch {
      /* ignore */
    }
  }, [user?.national, defaultNational, routerLocation.search, navigate]);


  // Update active tab when user location changes
  React.useEffect(() => {
    if (user?.national) {
      // If current active tab is one of the old location tabs, update to new national
      const oldTabs = ['Finglas', 'Dublin', 'Ireland'];
      if (oldTabs.includes(active)) {
        setActive(user.national);
      }
    }
  }, [user?.national, user?.regional, user?.local]);

  // Listen for location updates from profile page
  React.useEffect(() => {
    const handleLocationUpdate = (event: CustomEvent) => {
      const { national, regional, local } = event.detail;
      // Update active tab if it was one of the old location tabs
      const oldTabs = ['Finglas', 'Dublin', 'Ireland'];
      if (oldTabs.includes(active)) {
        setActive(national || 'Ireland');
      }
    };
    window.addEventListener('locationUpdated', handleLocationUpdate as EventListener);
    return () => window.removeEventListener('locationUpdated', handleLocationUpdate as EventListener);
  }, [active]);
  const [customLocation, setCustomLocation] = React.useState<string | null>(null);
  const [customLocationLabel, setCustomLocationLabel] = React.useState<string | null>(null);
  const [customLocationPlaceId, setCustomLocationPlaceId] = React.useState<string | null>(null);
  const [customFilterType, setCustomFilterType] = React.useState<'location' | 'venue' | 'landmark' | null>(null);
  const [customParentFilter, setCustomParentFilter] = React.useState<string | null>(null);
  const [pages, setPages] = React.useState<Post[][]>([]);
  const feedContentPrefsRef = React.useRef<FeedContentPrefs>({
    mutedHandles: new Set(),
    blockedHandles: new Set(),
    hiddenPostIds: new Set(),
    notInterestedPostIds: new Set(),
  });
  const [feedPrefsVersion, setFeedPrefsVersion] = React.useState(0);
  const [ads, setAds] = React.useState<Ad[]>([]);
  const [cursor, setCursor] = React.useState<string | number | null>(0);
  // null means the feed has no further page. Treating it as page 1 reloaded the
  // cached first page at the bottom and dropped every later card, including text-only posts.
  const isFirstPageCursor = cursor === 0 || cursor === '0' || cursor === '';
  const [loading, setLoading] = React.useState(false);
  const [end, setEnd] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const locationBorderOverlayRef = React.useRef<HTMLDivElement>(null);
  const prevCustomLocationRef = React.useRef<string | null>(null);
  const [commentsModalOpen, setCommentsModalOpen] = React.useState(false);
  const [selectedPostId, setSelectedPostId] = React.useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = React.useState(false);
  const [selectedPostForShare, setSelectedPostForShare] = React.useState<Post | null>(null);
  const [scenesOpen, setScenesOpen] = React.useState(false);
  const [selectedPostForScenes, setSelectedPostForScenes] = React.useState<Post | null>(null);
  const [initialVideoTime, setInitialVideoTime] = React.useState<number | null>(null);
  const [initialMutedState, setInitialMutedState] = React.useState<boolean | null>(null);
  const [boostModalOpen, setBoostModalOpen] = React.useState(false);
  const [selectedPostForBoost, setSelectedPostForBoost] = React.useState<Post | null>(null);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [hasInbox, setHasInbox] = React.useState(false);
  const [interestsDraft, setInterestsDraft] = React.useState<string[]>([]);
  const [interestsSaving, setInterestsSaving] = React.useState(false);
  const [interestsCardDismissed, setInterestsCardDismissed] = React.useState(false);
  const [suggestedFollowerDismissed, setSuggestedFollowerDismissed] = React.useState(() => {
    try {
      return localStorage.getItem(SUGGESTED_FOLLOWER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [hiddenFollowerHandles, setHiddenFollowerHandles] = React.useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  // In-feed DM sheet (TikTok-style: compose without leaving feed)
  const [dmSheetOpen, setDmSheetOpen] = React.useState(false);
  const [dmSheetRecipientHandle, setDmSheetRecipientHandle] = React.useState<string | null>(null);
  const [dmSheetAnchorPostId, setDmSheetAnchorPostId] = React.useState<string | null>(null);
  const [dmSheetMessage, setDmSheetMessage] = React.useState('');
  const [dmSheetKeyboardInset, setDmSheetKeyboardInset] = React.useState(0);
  const [feedDmDeliveryFx, setFeedDmDeliveryFx] = React.useState<{
    kind: 'message';
    toHandle: string;
    startX: number;
    startY: number;
    targetX: number;
    targetY: number;
    phase: 'start' | 'fly';
  } | null>(null);
  const [storiesRailItems, setStoriesRailItems] = React.useState<Stories24RailItem[]>([]);

  React.useEffect(() => {
    const onFeedUserBlocked = (event: CustomEvent<{ handle?: string }>) => {
      const blockedHandle = String(event.detail?.handle || '').trim().toLowerCase();
      if (!blockedHandle) return;

      setPages((prev) => prev.map((page) => page.filter((p) => String(p.userHandle || '').trim().toLowerCase() !== blockedHandle)));
      setStoriesRailItems((prev) => prev.filter((item) => String(item.handle || '').trim().toLowerCase() !== blockedHandle));

      setSelectedPostForScenes((prev) =>
        prev && String(prev.userHandle || '').trim().toLowerCase() === blockedHandle ? null : prev
      );
    };

    window.addEventListener('feedUserBlocked', onFeedUserBlocked as EventListener);
    return () => window.removeEventListener('feedUserBlocked', onFeedUserBlocked as EventListener);
  }, []);

  React.useEffect(() => {
    const removePostFromPages = (event: Event) => {
      const postId = String((event as CustomEvent<{ postId?: string }>).detail?.postId || '');
      if (!postId) return;
      setPages((prev) => prev.map((page) => page.filter((p) => p.id !== postId)));
    };
    window.addEventListener('feedPostArchived', removePostFromPages as EventListener);
    window.addEventListener('feedPostDeleted', removePostFromPages as EventListener);
    return () => {
      window.removeEventListener('feedPostArchived', removePostFromPages as EventListener);
      window.removeEventListener('feedPostDeleted', removePostFromPages as EventListener);
    };
  }, []);

  const readSuggestedPlacesPrefs = React.useCallback(() => {
    if (typeof window === 'undefined') {
      return { dismissAll: false, dismissedBundles: [] as string[], includePosterLocale: false };
    }
    try {
      const dismissAll = sessionStorage.getItem('clips:suggestedPlacesDismissAll') === '1';
      const raw = sessionStorage.getItem('clips:suggestedPlacesDismissedBundles');
      const dismissedBundles = raw ? (JSON.parse(raw) as string[]) : [];
      const includePosterLocale = localStorage.getItem('clips:suggestedPlacesIncludePosterLocale') === '1';
      return { dismissAll, dismissedBundles, includePosterLocale };
    } catch {
      return { dismissAll: false, dismissedBundles: [] as string[], includePosterLocale: false };
    }
  }, []);

  const [suggestedPlacesPrefs, setSuggestedPlacesPrefs] = React.useState(() => readSuggestedPlacesPrefs());
  const BUSINESS_SUGGESTION_LAST_SHOWN_KEY = 'clips:businessSuggestionLastShown';
  const BUSINESS_HIDDEN_KEY = 'clips:hiddenBusinessSuggestions';
  const BUSINESS_LIKED_KEY = 'clips:likedBusinessSuggestions';
  const BUSINESS_STRIP_LAST_INSERTED_KEY = 'clips:businessStripLastInsertedAt';
  const BUSINESS_STRIP_MIN_INTERVAL_MS = 8 * 60 * 1000; // 8 min pacing
  const [promotedLocalBusinesses, setPromotedLocalBusinesses] = React.useState<Post[]>([]);
  const [businessStripEligible, setBusinessStripEligible] = React.useState(() => {
    try {
      const last = Number(sessionStorage.getItem(BUSINESS_STRIP_LAST_INSERTED_KEY) || '0');
      return Date.now() - last >= BUSINESS_STRIP_MIN_INTERVAL_MS;
    } catch {
      return true;
    }
  });
  const previewSuggestedCardsFromQuery = React.useMemo(() => {
    try {
      return new URLSearchParams(routerLocation.search).get('mockcards') === '1';
    } catch {
      return false;
    }
  }, [routerLocation.search]);
  const previewSuggestedCards = React.useMemo(() => {
    const irelandFeed = !customLocation && active.trim().toLowerCase() === 'ireland';
    return previewSuggestedCardsFromQuery || irelandFeed;
  }, [previewSuggestedCardsFromQuery, customLocation, active]);
  const [suggestedCardsV2LocalOverride, setSuggestedCardsV2LocalOverride] = React.useState<boolean | null>(() => {
    try {
      const raw = localStorage.getItem('clips:enableSuggestedCardsV2');
      if (raw === '1') return true;
      if (raw === '0') return false;
    } catch {
      /* ignore */
    }
    return null;
  });
  const suggestedCardsV2Enabled = React.useMemo(() => {
    try {
      const params = new URLSearchParams(routerLocation.search);
      if (params.get('suggestcardsv2') === '0') return false;
      if (params.get('suggestcardsv2') === '1') return true;
      if (suggestedCardsV2LocalOverride === false) return false;
      if (suggestedCardsV2LocalOverride === true) return true;
    } catch {
      /* ignore */
    }
    return true;
  }, [routerLocation.search, suggestedCardsV2LocalOverride]);

  const setSuggestedPlacesIncludePosterLocale = React.useCallback((enabled: boolean) => {
    try {
      localStorage.setItem('clips:suggestedPlacesIncludePosterLocale', enabled ? '1' : '0');
    } catch {
      /* ignore */
    }
    emitSuggestedPlacesAnalytics({ action: 'toggle_poster_locale', enabled });
    setSuggestedPlacesPrefs((prev) => ({ ...prev, includePosterLocale: enabled }));
  }, []);

  const markBusinessSuggestionShown = React.useCallback((businessKey: string) => {
    if (!businessKey) return;
    try {
      const raw = localStorage.getItem(BUSINESS_SUGGESTION_LAST_SHOWN_KEY);
      const current = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      current[businessKey] = Date.now();
      localStorage.setItem(BUSINESS_SUGGESTION_LAST_SHOWN_KEY, JSON.stringify(current));
    } catch {
      /* ignore */
    }
  }, []);

  const hideBusinessSuggestion = React.useCallback((businessKey: string) => {
    if (!businessKey) return;
    try {
      const raw = localStorage.getItem(BUSINESS_HIDDEN_KEY);
      const current = raw ? (JSON.parse(raw) as string[]) : [];
      const key = businessKey.trim().toLowerCase();
      const next = [...new Set([...current, key])].slice(0, 100);
      localStorage.setItem(BUSINESS_HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const unhideBusinessSuggestion = React.useCallback((businessKey: string) => {
    if (!businessKey) return;
    try {
      const raw = localStorage.getItem(BUSINESS_HIDDEN_KEY);
      const current = raw ? (JSON.parse(raw) as string[]) : [];
      const key = businessKey.trim().toLowerCase();
      const next = current.filter((k) => String(k).trim().toLowerCase() !== key);
      localStorage.setItem(BUSINESS_HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const likeBusinessSuggestion = React.useCallback((businessKey: string) => {
    if (!businessKey) return;
    try {
      const raw = localStorage.getItem(BUSINESS_LIKED_KEY);
      const current = raw ? (JSON.parse(raw) as string[]) : [];
      const key = businessKey.trim().toLowerCase();
      const next = [...new Set([...current, key])].slice(0, 100);
      localStorage.setItem(BUSINESS_LIKED_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const markBusinessStripInserted = React.useCallback(() => {
    try {
      sessionStorage.setItem(BUSINESS_STRIP_LAST_INSERTED_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
    setBusinessStripEligible(false);
  }, []);

  /** Laravel: server-ranked place suggestions; `undefined` = use client-side matcher (mock or API error). */
  const [serverPlaceSuggestions, setServerPlaceSuggestions] = React.useState<PlaceMatchedPost[] | undefined>(undefined);
  const [visitedFeedsRevision, setVisitedFeedsRevision] = React.useState(0);
  const placesTraveledKey = React.useMemo(
    () => JSON.stringify(user?.placesTraveled ?? []),
    [user?.placesTraveled]
  );
  const visitedFeedsKey = React.useMemo(
    () => JSON.stringify(getVisitedFeedPlaces()),
    [visitedFeedsRevision]
  );

  React.useEffect(() => {
    hydrateVisitedFeedPlacesFromWeb();
    return subscribeVisitedFeedPlaces(() => setVisitedFeedsRevision((n) => n + 1));
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('authToken') : null;
    const useLaravel =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_USE_LARAVEL_API !== 'false' && !!token;

    if (!useLaravel || !user || customLocation) {
      setServerPlaceSuggestions(undefined);
      return () => {
        cancelled = true;
      };
    }

    const visitedFeeds = getVisitedFeedPlaces();
    const listedPlaces = Array.isArray(user.placesTraveled) ? user.placesTraveled : [];
    const placesForMatch = [
      ...new Set([...visitedFeeds, ...listedPlaces].map((p) => String(p).trim()).filter(Boolean)),
    ];

    void import('./api/posts').then(({ fetchSuggestedPostsByPlaces, transformLaravelPost, decorateForUser }) => {
      fetchSuggestedPostsByPlaces({
        limit: 9,
        include_poster_regional: suggestedPlacesPrefs.includePosterLocale,
        // Visited newsfeed locations are the primary match signal for this strip.
        places_traveled: placesForMatch.length > 0 ? placesForMatch : undefined,
      })
        .then((res) => {
          if (cancelled) return;
          const rows = res.suggestions || [];
          const visitedNorm = new Set(
            getVisitedFeedPlaces().map((place) => place.toLowerCase().replace(/\s+/g, ' ').trim()),
          );
          const mapped: PlaceMatchedPost[] = rows.map((row) => {
            const matched = String(row.matched_place || '').trim();
            const matchedNorm = matched.toLowerCase().replace(/\s+/g, ' ').trim();
            const fromVisited =
              matchedNorm &&
              [...visitedNorm].some(
                (sig) =>
                  sig === matchedNorm ||
                  (sig.length >= 3 && matchedNorm.includes(sig)) ||
                  (matchedNorm.length >= 3 && sig.includes(matchedNorm)),
              );
            return {
              post: decorateForUser(userId, transformLaravelPost(row.post as Record<string, unknown>)),
              matchedPlace: matched,
              reason: fromVisited
                ? 'feed_visited'
                : row.reason === 'places_traveled'
                  ? 'places_traveled'
                  : 'home_area',
            };
          });
          setServerPlaceSuggestions(mapped);
        })
        .catch(() => {
          if (!cancelled) setServerPlaceSuggestions(undefined);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [user, userId, customLocation, suggestedPlacesPrefs.includePosterLocale, placesTraveledKey, visitedFeedsKey]);

  const dmSheetInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const DM_SHEET_TEXTAREA_MIN_PX = 44;
  const DM_SHEET_TEXTAREA_MAX_PX = 160;
  const adjustDmSheetTextareaHeight = React.useCallback(() => {
    const el = dmSheetInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const h = Math.min(
      DM_SHEET_TEXTAREA_MAX_PX,
      Math.max(DM_SHEET_TEXTAREA_MIN_PX, el.scrollHeight),
    );
    el.style.height = `${h}px`;
  }, []);

  function escapeFeedDmSelector(value: string) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function startFeedDmDeliveryFx(toHandle: string, anchorPostId: string | null) {
    let avatarEl: HTMLElement | null = null;
    try {
      if (anchorPostId) {
        avatarEl = document.querySelector(
          `[data-feed-dm-anchor="${escapeFeedDmSelector(anchorPostId)}"]`,
        ) as HTMLElement | null;
      }
      if (!avatarEl) {
        avatarEl = document.querySelector(
          `[data-feed-author-handle="${escapeFeedDmSelector(toHandle)}"]`,
        ) as HTMLElement | null;
      }
    } catch {
      avatarEl = null;
    }
    const avatarRect = avatarEl?.getBoundingClientRect();
    const startX = window.innerWidth / 2;
    const startY = window.innerHeight - 112;
    const targetX = avatarRect ? avatarRect.left + avatarRect.width / 2 : 40;
    const targetY = avatarRect ? avatarRect.top + avatarRect.height / 2 : 42;

    setFeedDmDeliveryFx({
      kind: 'message',
      toHandle,
      startX,
      startY,
      targetX,
      targetY,
      phase: 'start',
    });

    window.setTimeout(() => {
      setFeedDmDeliveryFx((prev) => (prev ? { ...prev, phase: 'fly' } : null));
    }, 14);
    window.setTimeout(() => {
      setFeedDmDeliveryFx(null);
    }, 4300);
  }

  function sendDmFromSheet() {
    const text = dmSheetMessage.trim();
    if (!text || !user?.handle || !dmSheetRecipientHandle) return;
    const recipient = dmSheetRecipientHandle;
    const anchorId = dmSheetAnchorPostId;
    appendMessage(user.handle, recipient, { text, sourcePostId: anchorId ?? undefined })
      .then(() => {
        setDmSheetMessage('');
        setDmSheetOpen(false);
        setDmSheetRecipientHandle(null);
        setDmSheetAnchorPostId(null);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => startFeedDmDeliveryFx(recipient, anchorId));
        });
      })
      .catch((err) => console.error('Send DM failed:', err));
  }
  React.useEffect(() => {
    if (!dmSheetOpen) return;
    adjustDmSheetTextareaHeight();
  }, [dmSheetOpen, dmSheetMessage, adjustDmSheetTextareaHeight]);

  // Keep DM sheet above the on-screen keyboard (iOS / mobile Chrome visual viewport)
  React.useEffect(() => {
    if (!dmSheetOpen) {
      setDmSheetKeyboardInset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setDmSheetKeyboardInset(inset);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      setDmSheetKeyboardInset(0);
    };
  }, [dmSheetOpen]);

  React.useEffect(() => {
    if (!dmSheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [dmSheetOpen]);

  const pagesLoadedForFilterRef = React.useRef<string | null>(null);
  // When we clear Following feed after a follow, cursor stays 0 so the load effect doesn't re-run. This forces a refetch.
  const [discoverRefreshTrigger, setDiscoverRefreshTrigger] = React.useState(0);

  const feedScrollRef = React.useRef<HTMLDivElement | null>(null);
  const feedEndSentinelRef = React.useRef<HTMLDivElement | null>(null);
  const feedPagingRef = React.useRef(false);
  const [feedScrolling, setFeedScrolling] = React.useState(false);
  const [feedAddStoryOpen, setFeedAddStoryOpen] = React.useState(false);
  const feedScrollIdleTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [feedTabVisible, setFeedTabVisible] = React.useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible',
  );
  React.useEffect(() => {
    const onVisibility = () => {
      setFeedTabVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const requestNextFeedPageRef = React.useRef<() => void>(() => {});
  const markFeedScrolling = React.useCallback(() => {
    setFeedScrolling(true);
    if (feedScrollIdleTimerRef.current) clearTimeout(feedScrollIdleTimerRef.current);
    feedScrollIdleTimerRef.current = setTimeout(() => setFeedScrolling(false), 180);
    requestNextFeedPageRef.current();
  }, []);
  const snapshotStories24FeedScrollForRail = React.useCallback(() => {
    try {
      const y = feedScrollRef.current?.scrollTop ?? 0;
      sessionStorage.setItem(STORIES24_FEED_SCROLL_Y_KEY, String(y));
      sessionStorage.setItem(STORIES24_RESTORE_FEED_SCROLL_FLAG, '1');
    } catch {
      /* ignore */
    }
  }, []);

  const pullStartYRef = React.useRef<number | null>(null);
  const pullDistanceRef = React.useRef(0);
  const pullEligibleRef = React.useRef(false);
  // Internal state for Following feed (separate from tabs)
  const [showFollowingFeed, setShowFollowingFeed] = React.useState(false);

  const emptyFeedPlaceLabel = React.useMemo(() => {
    const custom = String(customLocationLabel || customLocation || '')
      .replace(/^(venue:|landmark:)/i, '')
      .trim();
    if (custom) return custom;
    const tab = String(active || '').trim();
    if (tab && tab.toLowerCase() !== 'following') return tab;
    return user?.local || user?.regional || 'your area';
  }, [active, customLocation, customLocationLabel, user?.local, user?.regional]);

  const isLocalFeed = React.useMemo(() => {
    if (showFollowingFeed || active === 'Following') return true;
    const bare = String(customLocation || active || '')
      .replace(/^(venue:|landmark:)/i, '')
      .trim()
      .toLowerCase();
    if (!bare || bare === 'discover' || bare === 'following') return true;
    const homes = [user?.local, user?.regional, user?.national]
      .map((place) => String(place || '').trim().toLowerCase())
      .filter(Boolean);
    if (homes.length === 0) return !customLocation;
    return homes.some((home) => bare === home);
  }, [active, customLocation, showFollowingFeed, user?.local, user?.regional, user?.national]);

  const shareGazetteer = React.useCallback(async () => {
    const apiOrigin = getApiBaseUrl().replace(/\/api\/?$/, '');
    const handle = String(user?.handle || '').replace(/^@/, '').trim();
    const inviteUrl = handle
      ? `${apiOrigin}/invite/${encodeURIComponent(handle)}`
      : apiOrigin;
    const message = `Join me on Gazetteer.\n\n${inviteUrl}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Share Gazetteer', text: message, url: inviteUrl });
        return;
      }
    } catch {
      return;
    }
    try {
      await navigator.clipboard.writeText(message);
    } catch {
      /* ignore */
    }
  }, [user?.handle]);

  /**
   * PillTabs tab selection: keep `active`, `showFollowingFeed`, pagination, and URL in sync in one gesture.
   * If `showFollowingFeed` only flipped in useEffect, one render still had Following=true + active=Ireland â†’ currentFilter stayed discover.
   */
  const handleFeedTabChange = React.useCallback(
    (t: Tab) => {
      setActive(t);
      setShowFollowingFeed(t === 'Following');
      setCustomLocation(null);
      setCustomLocationLabel(null);
      setCustomFilterType(null);
      setCustomParentFilter(null);
      setPages([]);
      setCursor(0);
      setEnd(false);
      setLoading(false);
      setError(null);
      pagesLoadedForFilterRef.current = null;
      requestTokenRef.current++;
      try {
        const params = new URLSearchParams(routerLocation.search);
        if (params.has('location') || params.has('type') || params.has('label') || params.has('scope') || params.has('parent')) {
          params.delete('location');
          params.delete('label');
          params.delete('scope');
          params.delete('type');
          params.delete('parent');
          const qs = params.toString();
          navigate(qs ? `/feed?${qs}` : '/feed', { replace: true });
        }
      } catch {
        /* ignore */
      }
    },
    [navigate, routerLocation.search],
  );

  const handleFeedPullStart = React.useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    // Keep native behavior for non-main feeds; this fallback is for main newsfeed only.
    if (customLocation || showFollowingFeed) return;
    const rail = feedScrollRef.current;
    if (!rail || rail.scrollTop > 0) {
      pullEligibleRef.current = false;
      pullStartYRef.current = null;
      pullDistanceRef.current = 0;
      return;
    }
    pullEligibleRef.current = true;
    pullStartYRef.current = e.touches[0]?.clientY ?? null;
    pullDistanceRef.current = 0;
  }, [customLocation, showFollowingFeed]);

  const handleFeedPullMove = React.useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (!pullEligibleRef.current || pullStartYRef.current == null) return;
    const currentY = e.touches[0]?.clientY ?? pullStartYRef.current;
    pullDistanceRef.current = currentY - pullStartYRef.current;
  }, []);

  const handleFeedPullEnd = React.useCallback(() => {
    const shouldRefresh =
      pullEligibleRef.current &&
      pullDistanceRef.current > 72 &&
      !customLocation &&
      !showFollowingFeed;

    pullEligibleRef.current = false;
    pullStartYRef.current = null;
    pullDistanceRef.current = 0;

    if (shouldRefresh) {
      window.location.reload();
    }
  }, [customLocation, showFollowingFeed]);

  // Listen for setFollowingTab event from TopBar (must align `active` + flags or useEffect([active]) clears Following mode)
  React.useEffect(() => {
    const handleSetFollowingTab = () => {
      setActive('Following');
      setShowFollowingFeed(true);
      setCustomLocation(null);
      setCustomFilterType(null);
      setCustomParentFilter(null);
      setPages([]);
      setCursor(0);
      setEnd(false);
      setLoading(false);
      setError(null);
      pagesLoadedForFilterRef.current = null;
      requestTokenRef.current++;
    };
    window.addEventListener('setFollowingTab', handleSetFollowingTab);
    return () => window.removeEventListener('setFollowingTab', handleSetFollowingTab);
  }, []);

  // Reset showFollowingFeed when clicking any tab (except Discover and Following)
  React.useEffect(() => {
    // When active tab changes to Following, set showFollowingFeed to true
    if (active === 'Following') {
      setShowFollowingFeed(true);
    } else {
      // Reset following feed for all other tabs
      setShowFollowingFeed(false);
    }
  }, [active]);

  // Listen for resetFeed event from Home button
  React.useEffect(() => {
    const handleResetFeed = () => goHomeFeed();
    window.addEventListener('resetFeed', handleResetFeed);
    return () => window.removeEventListener('resetFeed', handleResetFeed);
  }, [goHomeFeed]);

  // Listen for unread messages count
  React.useEffect(() => {
    if (!user?.handle) return;

    const updateUnreadCount = async () => {
      try {
        const count = await getUnreadTotal(user.handle!);
        setUnreadCount(count);
        setHasInbox(count > 0);
      } catch (error) {
        console.error('Error fetching unread count:', error);
      }
    };

    // Initialize unread count
    updateUnreadCount();

    // Poll for updates every 10 seconds
    const interval = setInterval(updateUnreadCount, getInboxUnreadPollMs());

    // Listen for unread changes
    const handleUnreadChanged = (event: CustomEvent) => {
      const handle = event.detail?.handle;
      const unread = event.detail?.unread ?? 0;
      if (handle === user.handle) {
        setHasInbox(unread > 0);
        setUnreadCount(unread);
      }
    };

    window.addEventListener('inboxUnreadChanged', handleUnreadChanged as EventListener);

    return () => {
      clearInterval(interval);
      window.removeEventListener('inboxUnreadChanged', handleUnreadChanged as EventListener);
    };
  }, [user?.handle]);

  // Custom Gazetteer / URL location must win over Following: `active` can stay `'Following'` after a header
  // search while `showFollowingFeed` was cleared â€” old logic kept `currentFilter` on `discover` forever.
  const currentFilter =
    customLocation != null && String(customLocation).trim() !== ''
      ? customFilterType === 'venue'
        ? `venue:${customLocation}`
        : customFilterType === 'landmark'
          ? `landmark:${customLocation}`
          : customLocation
      : active === 'Following' || showFollowingFeed
        ? 'discover'
        : active;

  const currentFilterRef = React.useRef(currentFilter);
  currentFilterRef.current = currentFilter;

  React.useLayoutEffect(() => {
    const onFeed = routerLocation.pathname === '/feed';
    if (onFeed && !wasOnFeedPathRef.current) {
      setLoading(false);
      requestTokenRef.current++;
    }
    wasOnFeedPathRef.current = onFeed;
  }, [routerLocation.pathname]);

  React.useEffect(() => {
    if (routerLocation.pathname !== '/feed') return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setLoading((busy) => (busy ? false : busy));
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [routerLocation.pathname]);

  // Read location from URL query (?location=...) when arriving from Discover
  React.useEffect(() => {
    const params = new URLSearchParams(routerLocation.search);
    const q = params.get('location');
    const label = params.get('label');
    const type = params.get('type');
    console.log('URL params changed, location param:', q, 'type:', type, 'current customLocation:', customLocation, 'pathname:', routerLocation.pathname);

    // Only process location changes when we're on the feed page
    if (routerLocation.pathname !== '/feed') {
      // If we're not on feed page and have a custom location, clear it
      if (customLocation) {
        console.log('Not on feed page, clearing customLocation...');
        setCustomLocation(null);
        setCustomLocationLabel(null);
        setCustomLocationPlaceId(null);
        setCustomFilterType(null);
        setCustomParentFilter(null);
        setPages([]);
        setCursor(0);
        setEnd(false);
        setError(null);
      }
      return;
    }

    const home = params.get('home');
    if (home === 'local' || home === 'regional' || home === 'national') {
      const tab =
        home === 'local'
          ? (user?.local || 'Finglas')
          : home === 'regional'
            ? (user?.regional || 'Dublin')
            : (user?.national || defaultNational);
      setShowFollowingFeed(false);
      setActive(tab);
      setCustomLocation(null);
      setCustomLocationLabel(null);
      setCustomLocationPlaceId(null);
      setCustomFilterType(null);
      setCustomParentFilter(null);
      setPages([]);
      setCursor(0);
      setEnd(false);
      setError(null);
      params.delete('home');
      params.delete('location');
      params.delete('label');
      params.delete('scope');
      params.delete('type');
      params.delete('place_id');
      params.delete('parent');
      const next = params.toString();
      navigate(next ? `/feed?${next}` : '/feed', { replace: true });
      return;
    }

    if (q) {
      const placeIdParam = params.get('place_id');
      const parentParam = params.get('parent');
      console.log('URL provided location:', q, 'setting customLocation...');
      console.log('About to call setCustomLocation, will update from:', customLocation, 'to:', q);
      setShowFollowingFeed(false);
      setActive((prev) => (prev === 'Following' ? (user?.national || defaultNational) : prev));
      setCustomLocation(q);
      setCustomLocationLabel(label?.trim() || q);
      setCustomLocationPlaceId(placeIdParam?.trim() || null);
      setCustomParentFilter(parentParam?.trim() || null);
      setCustomFilterType(
        type === 'venue' ? 'venue' : type === 'landmark' ? 'landmark' : 'location'
      );
      console.log('setCustomLocation called, customLocation should now be:', q);
      // Also reset pages immediately when changing location
      setPages([]);
      setCursor(0);
      setEnd(false);
      setError(null);
    } else if (customLocation) {
      // URL param was cleared AND we're on feed page, clear customLocation too
      console.log('URL param cleared on feed page, clearing customLocation...');
      setCustomLocation(null);
      setCustomLocationLabel(null);
      setCustomLocationPlaceId(null);
      setCustomFilterType(null);
      setCustomParentFilter(null);
      setPages([]);
      setCursor(0);
      setEnd(false);
      setError(null);
    }
  }, [routerLocation.search, routerLocation.pathname, user?.local, user?.regional, user?.national, defaultNational, navigate]); // Don't include customLocation to avoid infinite loops

  // Reset feed only when tab/location (currentFilter) changes
  React.useEffect(() => {
    pagesLoadedForFilterRef.current = null;
    setPages([]);
    setCursor(0);
    setEnd(false);
    setLoading(false);
    requestTokenRef.current++;
  }, [currentFilter]);

  // Cache-first for location feeds; Following (discover) always fetches fresh so we never show wrong posts
  React.useEffect(() => {
    const params = new URLSearchParams(routerLocation.search);
    const pendingUrlLocation = params.get('location');
    if (pendingUrlLocation && !customLocation) return;
    if (!isFirstPageCursor || !userId) return;

    const isDiscover = currentFilter.toLowerCase() === 'discover';
    if (isDiscover) {
      loadMore(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        // In mock mode, skip cache and always fetch fresh so new posts appear immediately
        const useMock = (import.meta as any).env?.VITE_USE_LARAVEL_API === 'false';
        const pendingCreated = peekPendingCreatedPost();
        // A just-created post must not be buried under a stale IndexedDB page — that made
        // profile show the post while the newsfeed kept the previous cache.
        if (useMock || pendingCreated) {
          await clearFeed(userId, currentFilter).catch(() => {});
        }
        if (pendingCreated && !cancelled) {
          pagesLoadedForFilterRef.current = currentFilter;
          setPages([[decorateForUser(userId, pendingCreated)]]);
        }
        const cached = useMock || pendingCreated ? null : await loadFeed(userId, currentFilter);
        if (cancelled) return;
        const hasCache = cached && cached.length > 0;
        if (hasCache) {
          pagesLoadedForFilterRef.current = currentFilter;
          setPages(cached);
          loadMore(true);
        } else {
          loadMore(false);
        }
      } catch {
        if (!cancelled) loadMore(false);
      }
    })();
    return () => { cancelled = true; };
  }, [cursor, currentFilter, userId, routerLocation.search, customLocation, discoverRefreshTrigger]);

  // Sync with TopBar dropdown and Discover page
  React.useEffect(() => {
    const handleLocationChange = (event: CustomEvent) => {
      const location = event.detail.location;
      const locationLabel = event.detail.locationLabel || location;
      const filterType = event.detail.filterType as 'location' | 'venue' | 'landmark' | undefined;
      const placeId = typeof event.detail.placeId === 'string' ? event.detail.placeId : null;
      const parentFilter =
        typeof event.detail.parentFilter === 'string' ? event.detail.parentFilter.trim() : null;
      console.log('Feed received location change:', location);
      setShowFollowingFeed(false);
      setActive((prev) => (prev === 'Following' ? (user?.national || defaultNational) : prev));
      setCustomLocation(location);
      setCustomLocationLabel(locationLabel);
      setCustomLocationPlaceId(placeId?.trim() || null);
      setCustomFilterType(filterType || 'location');
      setCustomParentFilter(parentFilter || null);
      setPages([]);
      setCursor(0);
      setEnd(false);
      setError(null);

      // If we're not on the feed page yet, navigate to it
      if (window.location.pathname !== '/feed') {
        console.log('Navigating to feed page...');
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    };

    window.addEventListener('locationChange', handleLocationChange as EventListener);

    let pendingTimer: number | undefined;
    // Check for pending location from Discover page
    const pendingLocation = sessionStorage.getItem('pendingLocation');
    const pendingLocationLabel = sessionStorage.getItem('pendingLocationLabel');
    const pendingLocationPlaceId = sessionStorage.getItem('pendingLocationPlaceId');
    const pendingFilterType = sessionStorage.getItem('pendingFilterType') as 'location' | 'venue' | 'landmark' | null;
    const pendingParentFilter = sessionStorage.getItem('pendingParentFilter');
    console.log('Checking for pending location, found:', pendingLocation);
    if (pendingLocation) {
      console.log('Feed found pending location:', pendingLocation, 'setting customLocation...');
      sessionStorage.removeItem('pendingLocation');
      sessionStorage.removeItem('pendingLocationLabel');
      sessionStorage.removeItem('pendingLocationScope');
      sessionStorage.removeItem('pendingLocationPlaceId');
      sessionStorage.removeItem('pendingFilterType');
      sessionStorage.removeItem('pendingParentFilter');
      pendingTimer = window.setTimeout(() => {
        console.log('Actually setting customLocation to:', pendingLocation);
        setShowFollowingFeed(false);
        setActive((prev) => (prev === 'Following' ? (user?.national || defaultNational) : prev));
        setCustomLocation(pendingLocation);
        setCustomLocationLabel(pendingLocationLabel || pendingLocation);
        setCustomLocationPlaceId(pendingLocationPlaceId?.trim() || null);
        setCustomFilterType(pendingFilterType || 'location');
        setCustomParentFilter(pendingParentFilter?.trim() || null);
        setPages([]);
        setCursor(0);
        setEnd(false);
        setError(null);
      }, 100);
    }

    return () => {
      window.removeEventListener('locationChange', handleLocationChange as EventListener);
      if (pendingTimer != null) window.clearTimeout(pendingTimer);
    };
  }, [user?.national, defaultNational]);

  // Drain mutations when back online
  React.useEffect(() => {
    if (!online) return;
    drain(async (m) => {
      if (m.type === 'like' && m.postId) await toggleLike(m.userId, m.postId);
      if (m.type === 'follow' && m.postId) await toggleFollowForPost(m.userId, m.postId);
      if (m.type === 'comment' && m.postId) await addComment(m.postId, m.userId, m.text!);
      if (m.type === 'view' && m.postId) await incrementViews(m.userId, m.postId);
      if (m.type === 'share' && m.postId) await incrementShares(m.userId, m.postId);
      if (m.type === 'reclip' && m.postId) await reclipPost(m.userId, m.postId, m.userHandle!);
    });
  }, [online]);

  const handleOpenComments = (postId: string) => {
    setSelectedPostId(postId);
    setCommentsModalOpen(true);
  };

  const handleCloseComments = () => {
    setCommentsModalOpen(false);
    setSelectedPostId(null);
  };

  async function loadMore(silent = false) {
    if (feedPagingRef.current || loading || end) {
      return;
    }
    feedPagingRef.current = true;
    const cursorForRequest = cursor ?? 0;
    if (!silent) setLoading(true);
    setError(null);
    try {
      requestTokenRef.current++;
      const filterForRequest = currentFilter;
      const page = await fetchPostsPage(
        filterForRequest,
        cursorForRequest,
        // Web used to request 5; ranked Ireland pages buried the author's own
        // just-seen creates past that cut while profile still listed them.
        isFirstPageCursor ? 12 : 8,
        userId,
        user?.local || '',
        user?.regional || '',
        user?.national || '',
        user?.handle || '',
        customParentFilter,
      );
      // After await, `currentFilter` in this closure is stale; use the ref updated every render.
      if (filterForRequest !== currentFilterRef.current) {
        console.warn('Dropping stale page for filter', filterForRequest, 'current filter is now:', currentFilterRef.current);
        return;
      }
      setPages(prev => {
        // In mock mode, always use fresh fetch result so new posts appear. (Previously we kept stale cache, which hid new posts.)
        const existingIds = isFirstPageCursor ? new Set<string>() : new Set(prev.flat().map(p => p.id));
        const newChunk = page.items.filter(x => !existingIds.has(x.id));
        const seenInChunk = new Set<string>();
        const dedupedChunk = newChunk.filter(x => {
          if (seenInChunk.has(x.id)) return false;
          seenInChunk.add(x.id);
          return true;
        });
        // Keep very recent locally-injected posts if a concurrent first-page fetch omitted them —
        // but only when they belong on THIS location feed (never leak Finglas → Rome/Berlin).
        const recentInjected = isFirstPageCursor
          ? prev.flat().filter((p) => {
              const createdAt = postCreatedAtMs(p);
              const ageMs = Date.now() - createdAt;
              if (!(createdAt > 0 && ageMs >= 0 && ageMs < 120_000 && !dedupedChunk.some((x) => String(x.id) === String(p.id)))) {
                return false;
              }
              // A post only stays if this browser still has the copy it just created.
              // The indexed feed cache is not that copy, so a delete on the phone drops it.
              if (!isLocallyCachedPost(p.id)) return false;
              const tab = String(filterForRequest || currentFilterRef.current || '').trim();
              if (!tab || tab.toLowerCase() === 'discover' || tab.toLowerCase() === 'following') {
                return true;
              }
              const myHandle = String(user?.handle || '')
                .trim()
                .replace(/^@+/, '')
                .toLowerCase();
              const postHandle = String(p.userHandle || '')
                .trim()
                .replace(/^@+/, '')
                .toLowerCase();
              // Keep the viewer's own just-created card even when the open place tab
              // would otherwise filter it out (untagged posts still show on profile).
              if (myHandle && postHandle && myHandle === postHandle) return true;
              return postMatchesLocationTab(p, tab);
            })
          : [];
        const mergedFirst = recentInjected.length > 0 ? [...recentInjected, ...dedupedChunk] : dedupedChunk;
        const next = isFirstPageCursor ? [mergedFirst] : [...prev, dedupedChunk];
        if (isFirstPageCursor) {
          pagesLoadedForFilterRef.current = filterForRequest;
          if (!page.fromMock) saveFeed(userId, currentFilter, next).catch(() => {});
        }
        return next;
      });
      setCursor(page.nextCursor);
      setEnd(page.nextCursor === null);
    } catch (e: any) {
      console.error('loadMore error:', e);
      setError(e?.message ?? 'Failed to load posts.');
    } finally {
      feedPagingRef.current = false;
      if (!silent) setLoading(false);
    }
  }

  requestNextFeedPageRef.current = () => {
    if (feedPagingRef.current || end || pages.length === 0) return;
    const root = feedScrollRef.current;
    if (!root) return;
    const remain = root.scrollHeight - root.scrollTop - root.clientHeight;
    const lead = Math.max(root.clientHeight * 2, 1400);
    if (remain > lead) return;
    void loadMore(true);
  };

  React.useEffect(() => {
    requestNextFeedPageRef.current();
  }, [pages, end]);

  // Track most recent post ID for polling
  const latestPostIdRef = React.useRef<string | null>(null);

  // Listen for new posts and refresh feed
  React.useEffect(() => {
    const handlePostCreated = (event: Event) => {
      const detail = (event as CustomEvent<{ skipFeedReset?: boolean; post?: Post }>).detail;
      // Create flows that already inject via localPostCreated / navigate state must not
      // wipe the feed first — that race made brand-new web posts disappear.
      if (detail?.skipFeedReset || detail?.post) {
        // Drop the stale IndexedDB page so the next load merges the new post from API/pending.
        void clearFeed(userId, currentFilter).catch(() => {});
        if (detail.post) {
          pagesLoadedForFilterRef.current = currentFilter;
          setPages((prev) => {
            const flattened = prev.flat().filter((p) => String(p.id) !== String(detail.post!.id));
            return [[decorateForUser(userId, detail.post!), ...flattened]];
          });
        }
        return;
      }
      // Reset feed state and force the initial-load effect to re-run even when cursor is already 0.
      setPages([]);
      setCursor(0);
      setEnd(false);
      setLoading(false);
      setError(null);
      latestPostIdRef.current = null;
      pagesLoadedForFilterRef.current = null;
      setDiscoverRefreshTrigger((t) => t + 1);
    };

    window.addEventListener('postCreated', handlePostCreated);
    return () => window.removeEventListener('postCreated', handlePostCreated);
  }, [userId, currentFilter]);

  // One follow flag per author. A tap, a profile change, or a feed refresh updates every
  // card for that person, including cards that were off screen.
  React.useEffect(() => {
    return onFollowStatusChanged((payload) => {
      const lower = String(payload.handle || '')
        .trim()
        .replace(/^@+/, '')
        .toLowerCase();
      if (!lower) return;
      setPages((prev) =>
        prev.map((page) =>
          page.map((p) =>
            String(p.userHandle || '')
              .trim()
              .replace(/^@+/, '')
              .toLowerCase() === lower
              ? { ...p, isFollowing: payload.isFollowing === true }
              : p,
          ),
        ),
      );
    });
  }, []);

  // Sync feed when user follows/unfollows from profile (or elsewhere) so newsfeed cards stay correct
  React.useEffect(() => {
    const handler = (e: CustomEvent<{ handle: string; isFollowing: boolean }>) => {
      const { handle: targetHandle, isFollowing } = e.detail || {};
      if (!targetHandle) return;
      const lower = targetHandle.toLowerCase();
      setPages(prev => prev.map(page => page.map(p => 
        p.userHandle && p.userHandle.toLowerCase() === lower ? { ...p, isFollowing } : p
      )));
    };
    window.addEventListener('followToggled', handler as EventListener);
    return () => window.removeEventListener('followToggled', handler as EventListener);
  }, []);

  // When landing on the feed (e.g. back from profile after unfollow), re-apply current follow state so UI matches
  const syncedFollowStateOnFeedRef = React.useRef(false);
  React.useEffect(() => {
    if (routerLocation.pathname !== '/feed') {
      syncedFollowStateOnFeedRef.current = false;
      return;
    }
    if (!userId || pages.length === 0) return;
    if (syncedFollowStateOnFeedRef.current) return;
    syncedFollowStateOnFeedRef.current = true;
    const follows = getState(userId).follows || {};
    setPages(prev => prev.map(page => page.map(p => {
      const authorFollow = hasExplicitFollowState(follows, p.userHandle)
        ? getFollowState(follows, p.userHandle)
        : p.isFollowing === true;
      const originalFollow = p.originalUserHandle && hasExplicitFollowState(follows, p.originalUserHandle)
        ? getFollowState(follows, p.originalUserHandle)
        : p.originalAuthorIsFollowing === true;
      return {
        ...p,
        isFollowing: authorFollow,
        ...(p.originalUserHandle ? { originalAuthorIsFollowing: originalFollow } : {}),
      };
    })));
  }, [routerLocation.pathname, userId, pages.length]);

  // Poll for new posts every 10 seconds
  React.useEffect(() => {
    // Only poll if we have posts loaded and are on the feed page
    if (pages.length === 0 || loading) return;
    if (window.location.pathname !== '/feed') return;

    // Update latest post ID from current posts
    const allPosts = pages.flat();
    if (allPosts.length > 0) {
      // First post is the newest (posts are sorted newest first)
      const firstPostId = allPosts[0].id;
      if (latestPostIdRef.current === null || firstPostId !== latestPostIdRef.current) {
        latestPostIdRef.current = firstPostId;
      }
    }

    const pollInterval = setInterval(async () => {
      // Skip if already loading or not on feed page
      if (loading || end || window.location.pathname !== '/feed') return;

      try {
        // Fetch first page to check for new posts
        const page = await fetchPostsPage(currentFilter, 0, 5, userId, user?.local || '', user?.regional || '', user?.national || '', user?.handle || '', customParentFilter);

        if (page.items.length > 0) {
          const newestPostId = page.items[0].id;

          // If we have a different first post ID, there are new posts
          if (latestPostIdRef.current === null || newestPostId !== latestPostIdRef.current) {
            console.log('New posts detected! Refreshing feed...', {
              newestPostId,
              currentLatest: latestPostIdRef.current
            });
            latestPostIdRef.current = newestPostId;

            // Reset and reload feed
            setPages([]);
            setCursor(0);
            setEnd(false);
            setLoading(false);
            setError(null);

            // Load fresh data using the same pattern as loadMore
            const filterForRequest = currentFilter;
            const pageFresh = await fetchPostsPage(filterForRequest, 0, 5, userId, user?.local || '', user?.regional || '', user?.national || '', user?.handle || '', customParentFilter);
            const next = [pageFresh.items];
            setPages(next);
            setCursor(pageFresh.nextCursor);
            setEnd(pageFresh.nextCursor === null);
            saveFeed(userId, currentFilter, next).catch(() => {});

            // Scroll to top smoothly to show new posts
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            const freshIds = new Set(page.items.map((p) => String(p.id)));
            setPages((prev) => {
              const first = prev[0] ?? [];
              const removedIds = first
                .filter((p) => !freshIds.has(String(p.id)))
                .map((p) => String(p.id));
              if (removedIds.length === 0) return prev;
              const removed = new Set(removedIds);
              const rest = prev
                .slice(1)
                .map((group) => group.filter((p) => !removed.has(String(p.id)) && !freshIds.has(String(p.id))))
                .filter((group) => group.length > 0);
              const next = [page.items, ...rest];
              saveFeed(userId, currentFilter, next).catch(() => {});
              return next;
            });
          }
        }
      } catch (e) {
        console.error('Error polling for new posts:', e);
      }
    }, getFeedNewPostsPollMs());

    return () => clearInterval(pollInterval);
  }, [pages.length, loading, end, currentFilter, customParentFilter, userId, user?.local, user?.regional, user?.national]);


  // Easing function for smooth animation (ease-out cubic)
  const easeOutCubic = (t: number): number => {
    return 1 - Math.pow(1 - t, 3);
  };

  // Animate border reveal when customLocation changes
  React.useEffect(() => {
    const currentLocation = customLocation;
    const prevLocation = prevCustomLocationRef.current;
    
    // Only animate if location actually changed and is not null
    if (currentLocation !== prevLocation && currentLocation) {
      const overlay = locationBorderOverlayRef.current;
      if (overlay) {
        // Reset overlay to start position
        overlay.style.maskImage = 'conic-gradient(from 0deg, black 360deg)';
        overlay.style.webkitMaskImage = 'conic-gradient(from 0deg, black 360deg)';
        
        // Start animation
        const duration = 1800; // 1.8 seconds for smoother feel
        const startTime = Date.now();
        
        const animate = () => {
          const elapsed = Date.now() - startTime;
          const rawProgress = Math.min(elapsed / duration, 1);
          // Apply easing for smoother animation
          const easedProgress = easeOutCubic(rawProgress);
          const angle = easedProgress * 360;
          
          // Create mask that reveals progressively going around
          const mask = `conic-gradient(from 0deg, transparent 0deg, transparent ${angle}deg, black ${angle}deg, black 360deg)`;
          overlay.style.maskImage = mask;
          overlay.style.webkitMaskImage = mask;
          
          if (rawProgress < 1) {
            requestAnimationFrame(animate);
          } else {
            // Animation complete - make overlay fully transparent so border is fully visible
            overlay.style.maskImage = 'conic-gradient(from 0deg, transparent 0deg, transparent 360deg)';
            overlay.style.webkitMaskImage = 'conic-gradient(from 0deg, transparent 0deg, transparent 360deg)';
          }
        };
        
        requestAnimationFrame(animate);
      }
    }
    
    prevCustomLocationRef.current = currentLocation;
  }, [customLocation]);

  // Listen for post updates from EditPostModal
  React.useEffect(() => {
    const listeners: Array<{ postId: string; handler: EventListener }> = [];

    // Create a listener for each post in the feed
    const setupListeners = () => {
      // Clean up old listeners
      listeners.forEach(({ postId, handler }) => {
        window.removeEventListener(`updatePostInFeed-${postId}`, handler);
      });
      listeners.length = 0;

      // Add listeners for all posts in the feed
      pages.flat().forEach(post => {
        const handler = ((e: CustomEvent) => {
          const { text, location, venue, landmark } = e.detail;
          updateOne(post.id, p => ({
            ...p,
            text: text !== undefined ? text : p.text,
            text_content: text !== undefined ? text : p.text_content,
            caption: text !== undefined ? text : p.caption,
            captionText: text !== undefined ? text : p.captionText,
            imageText: text !== undefined && !p.mediaUrl ? text : p.imageText,
            locationLabel: location !== undefined ? location : p.locationLabel,
            venue: venue !== undefined ? venue : p.venue,
            landmark: landmark !== undefined ? landmark : p.landmark
          }), (newPages) => {
            saveFeed(userId, currentFilter, newPages).catch(() => {});
          });
        }) as EventListener;

        window.addEventListener(`updatePostInFeed-${post.id}`, handler);
        listeners.push({ postId: post.id, handler });
      });
    };

    setupListeners();

    return () => {
      listeners.forEach(({ postId, handler }) => {
        window.removeEventListener(`updatePostInFeed-${postId}`, handler);
      });
    };
  }, [pages, userId, currentFilter]);

  function updateOne(id: string, updater: (p: Post) => Post, onUpdated?: (newPages: Post[][]) => void) {
    const idStr = String(id);
    setPages(cur => {
      const updated = cur.map(group => group.map(p => {
        if (String(p.id) === idStr) {
          const next = updater({ ...p });
          // Never lose id (incrementViews etc can return minimal objects without id)
          const preserved = {
            ...p,
            ...next,
            id: next.id ?? p.id,
            isBoosted: next.isBoosted ?? p.isBoosted,
            boostFeedType: next.boostFeedType ?? p.boostFeedType,
            stats: next.stats && typeof next.stats.likes === 'number' ? next.stats : (p.stats || next.stats),
          };
          return preserved;
        }
        return p;
      }));

      if (onUpdated) onUpdated(updated);
      return updated;
    });
  }

  React.useEffect(() => {
    return onFollowStatusChanged((payload) => {
      const lower = String(payload.handle || '').trim().replace(/^@+/, '').toLowerCase();
      if (!lower) return;
      const isFollowing = payload.isFollowing === true;
      setPages((cur) =>
        cur.map((group) =>
          group.map((p) => {
            const handle = String(p.userHandle || '').trim().replace(/^@+/, '').toLowerCase();
            return handle === lower ? { ...p, isFollowing } : p;
          }),
        ),
      );
    });
  }, []);

  function updateOneAndSuggestedStrip(id: string, updater: (p: Post) => Post, onUpdated?: (newPages: Post[][]) => void) {
    updateOne(id, updater, onUpdated);
    const idStr = String(id);
    setServerPlaceSuggestions((prev) =>
      prev?.map((row) => {
        if (String(row.post.id) !== idStr) return row;
        const next = updater({ ...row.post } as Post);
        const preserved = {
          ...row.post,
          ...next,
          id: next.id ?? row.post.id,
          isBoosted: next.isBoosted ?? row.post.isBoosted,
          boostFeedType: next.boostFeedType ?? row.post.boostFeedType,
          stats: next.stats && typeof next.stats.likes === "number" ? next.stats : (row.post.stats || next.stats),
        };
        return { ...row, post: preserved };
      })
    );
  }

  // When returning from payment after boosting, mark the post so the Sponsored label shows (incl. text-only posts)
  React.useEffect(() => {
    const state = routerLocation.state as { boostSuccess?: boolean; postId?: string; feedType?: 'local' | 'regional' | 'national' } | null;
    if (routerLocation.pathname !== '/feed' || !state?.boostSuccess || !state.postId || !state.feedType) return;
    updateOne(state.postId, p => ({ ...p, isBoosted: true, boostFeedType: state.feedType! }));
    navigate('/feed', { replace: true, state: {} });
  }, [routerLocation.pathname, routerLocation.state]);

  // Deterministic injection path: when create flows navigate to /feed with createdPost / createdPostId.
  React.useEffect(() => {
    const state = routerLocation.state as {
      createdPost?: Post;
      createdPostId?: string;
      forceRefreshAt?: number;
    } | null;
    if (routerLocation.pathname !== '/feed') return;
    const createdPost =
      state?.createdPost ||
      (state?.createdPostId
        ? postsStore.find((p) => String(p.id) === String(state.createdPostId))
        : undefined) ||
      (state?.createdPostId || state?.createdPost ? consumePendingCreatedPost() : null);
    if (!createdPost) return;
    if (!postsStore.some((p) => String(p.id) === String(createdPost.id))) {
      postsStore.unshift(createdPost);
    }
    // Always pin the viewer's own just-created post on the open tab. Location feeds
    // omit untagged posts from the API, which made profile show the post while the
    // newsfeed stayed empty after create.
    const decorated = decorateForUser(userId, createdPost);
    pagesLoadedForFilterRef.current = currentFilter;
    setPages((prev) => {
      const flattened = prev.flat();
      const withoutDuplicate = flattened.filter((p) => String(p.id) !== String(createdPost.id));
      return [[decorated, ...withoutDuplicate]];
    });
    navigate('/feed', { replace: true, state: {} });
  }, [routerLocation.pathname, routerLocation.state, currentFilter, userId]);

  // Immediate UI injection for locally-created posts (mobile browser reliability)
  React.useEffect(() => {
    const onLocalPostCreated = (event: Event) => {
      const customEvent = event as CustomEvent<{ post?: Post }>;
      const createdPost = customEvent.detail?.post;
      if (!createdPost) return;

      // Keep shared store warm in case persistence is delayed/fails on phone.
      if (!postsStore.some((p) => String(p.id) === String(createdPost.id))) {
        postsStore.unshift(createdPost);
      }

      if (routerLocation.pathname === '/feed') {
        const decorated = decorateForUser(userId, createdPost);
        // Mark this filter as loaded so the flat memo does not hide injected posts.
        pagesLoadedForFilterRef.current = currentFilter;
        setPages((prev) => {
          const flattened = prev.flat();
          const withoutDuplicate = flattened.filter((p) => String(p.id) !== String(createdPost.id));
          return [[decorated, ...withoutDuplicate]];
        });
      }
    };

    window.addEventListener('localPostCreated', onLocalPostCreated as EventListener);
    return () => window.removeEventListener('localPostCreated', onLocalPostCreated as EventListener);
  }, [routerLocation.pathname, userId, currentFilter]);

  // Last-resort recovery: consume pending created post from storage whenever feed opens.
  React.useEffect(() => {
    if (routerLocation.pathname !== '/feed') return;
    const pending = consumePendingCreatedPost();
    if (!pending) return;
    if (!postsStore.some((p) => String(p.id) === String(pending.id))) {
      postsStore.unshift(pending);
    }
    const decorated = decorateForUser(userId, pending);
    pagesLoadedForFilterRef.current = currentFilter;
    setPages((prev) => {
      const flattened = prev.flat();
      const withoutDuplicate = flattened.filter((p) => String(p.id) !== String(pending.id));
      return [[decorated, ...withoutDuplicate]];
    });
  }, [routerLocation.pathname, currentFilter, userId]);

  React.useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void loadFeedContentPrefsWeb(userId).then((prefs) => {
      if (cancelled) return;
      feedContentPrefsRef.current = prefs;
      setFeedPrefsVersion((v) => v + 1);
      setPages((prev) =>
        prev
          .map((page) =>
            filterPostsByContentPrefs(page, prefs, {
              isProtectedDevMockVideo: isDevMockFeedVideoPost,
            }),
          )
          .filter((page) => page.length > 0),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const applyFeedContentPrefsToPages = React.useCallback(() => {
    setPages((prev) =>
      prev
        .map((page) =>
          filterPostsByContentPrefs(page, feedContentPrefsRef.current, {
            isProtectedDevMockVideo: isDevMockFeedVideoPost,
          }),
        )
        .filter((page) => page.length > 0),
    );
    setFeedPrefsVersion((v) => v + 1);
  }, []);

  const hideAuthorFromFeed = React.useCallback(
    (handle: string) => {
      const normalized = normalizeFeedHandle(handle);
      if (!normalized) return;
      feedContentPrefsRef.current.mutedHandles.add(normalized);
      applyFeedContentPrefsToPages();
    },
    [applyFeedContentPrefsToPages],
  );

  const blockAuthorFromFeed = React.useCallback(
    (handle: string) => {
      const normalized = normalizeFeedHandle(handle);
      if (!normalized) return;
      feedContentPrefsRef.current.blockedHandles.add(normalized);
      applyFeedContentPrefsToPages();
    },
    [applyFeedContentPrefsToPages],
  );

  const hidePostFromFeed = React.useCallback(
    (postId: string) => {
      const id = String(postId || '').trim();
      if (!id) return;
      feedContentPrefsRef.current.hiddenPostIds.add(id);
      applyFeedContentPrefsToPages();
    },
    [applyFeedContentPrefsToPages],
  );

  const markPostNotInterestedInFeed = React.useCallback(
    (postId: string) => {
      const id = String(postId || '').trim();
      if (!id) return;
      feedContentPrefsRef.current.notInterestedPostIds.add(id);
      applyFeedContentPrefsToPages();
    },
    [applyFeedContentPrefsToPages],
  );

  // Fetch ads when filter changes
  React.useEffect(() => {
    async function loadAds() {
      try {
        const userLocation = user?.local || user?.regional || user?.national || '';
        const userTags: string[] = []; // Could be extracted from user interests
        const activeAds = await getActiveAds(userLocation, userTags);
        setAds(activeAds);
      } catch (err) {
        console.error('Error loading ads:', err);
      }
    }

    if (user) {
      loadAds();
    }
  }, [currentFilter, user]);

  // Merge posts and ads; only show posts when they were loaded for the current filter (stops wrong feed flashing on Following)
  // Re-decorate posts with current user state so isFollowing/likes/bookmarks stay correct after cache load or tab switch
  const flat = React.useMemo(() => {
    if (pagesLoadedForFilterRef.current !== currentFilter) return [];
    const flattened = pages.flat();

    // Optional layout QA tile. Live web must not invent Ava just because Vite is in dev mode.
    const showAvaFeedDemo = import.meta.env.VITE_FEED_DEMO_AVA === 'true';
    const avaDemoId = 'ava-normal-ireland-demo';
    const avaDemoPost = getAvaNormalPost();
    const withAvaDemo =
      showAvaFeedDemo &&
      postMatchesLocationTab(avaDemoPost, currentFilter) &&
      !flattened.some((p) => String(p.id) === avaDemoId)
        ? [avaDemoPost, ...flattened]
        : flattened;

    // Dedupe by id (normalize to string so 123 and "123" are the same). Prefer the copy with isBoosted so "Sponsored" shows.
    const idKey = (p: Post) => String(p.id);
    const bestByKey = new Map<string, Post>();
    for (const p of withAvaDemo) {
      const key = idKey(p);
      const existing = bestByKey.get(key);
      if (!existing || (p.isBoosted && !existing.isBoosted)) bestByKey.set(key, p);
    }
    const seen = new Set<string>();
    const uniquePosts = withAvaDemo.filter((p) => {
      const key = idKey(p);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((p) => bestByKey.get(idKey(p))!);

    // Apply current follow/like/bookmark state so UI is correct after cache or tab switch.
    // Then give each account one label, so a later post cannot say Follow while an earlier one says Following.
    const decoratedPosts = unifyLoadedFeedFollow(
      uniquePosts.map((p) => decorateForUser(userId, p, { allowDowngrade: false })),
      {
        followingFeed: currentFilter.toLowerCase() === 'discover',
        viewerHandle: user?.handle,
        userId,
      },
    );
    const visiblePosts = filterPostsByContentPrefs(decoratedPosts, feedContentPrefsRef.current, {
      isProtectedDevMockVideo: isDevMockFeedVideoPost,
    });

    // Keep the server's ranked order. Ads follow the posts.
    const feedItems: Array<{ type: 'post' | 'ad'; item: Post | Ad; createdAt: number }> = [
      ...visiblePosts.map(p => ({ type: 'post' as const, item: p, createdAt: p.createdAt || 0 })),
      ...ads.map(a => ({ type: 'ad' as const, item: a, createdAt: a.createdAt || 0 }))
    ];

    return feedItems;
  }, [pages, ads, userId, user?.handle, currentFilter, feedPrefsVersion]);

  const homeBusinessScope =
    customLocation || showFollowingFeed || active === 'Following'
      ? 'following'
      : String(currentFilter || '').trim().toLowerCase() === String(user?.local || '').trim().toLowerCase()
        ? 'local'
        : String(currentFilter || '').trim().toLowerCase() === String(user?.regional || '').trim().toLowerCase()
          ? 'regional'
          : String(currentFilter || '').trim().toLowerCase() === String(user?.national || '').trim().toLowerCase()
            ? 'national'
            : null;

  React.useEffect(() => {
    if (user?.accountType !== 'business' || !user.id) return;
    void updateAuthProfile({ account_type: 'business', is_business: true }).catch(() => undefined);
  }, [user?.id, user?.accountType]);

  React.useEffect(() => {
    if (!user?.id || (homeBusinessScope !== 'local' && homeBusinessScope !== 'regional' && homeBusinessScope !== 'national')) {
      setPromotedLocalBusinesses([]);
      return;
    }
    let cancelled = false;
    void fetchPaidDelivery('business')
      .then((rows) => {
        if (!cancelled) setPromotedLocalBusinesses(paidSlotPostsFromDelivery(rows));
      })
      .catch(() => {
        if (!cancelled) setPromotedLocalBusinesses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, homeBusinessScope]);

  /** Insert suggested-place strips between posts (skipped on custom venue/location feeds). */
  const flatWithSuggested = React.useMemo(() => {
    if (!suggestedCardsV2Enabled) return flat;
    if (customLocation) return flat;
    if (!user) return flat;
    // ?mockcards=1 keeps the dedicated preview strips. Ireland still ranks real businesses.
    if (previewSuggestedCardsFromQuery) return flat;

    const posts = flat
      .filter((x): x is { type: 'post'; item: Post; createdAt: number } => x.type === 'post')
      .map((x) => x.item);
    const suggestionPool = posts.length > 5 ? posts.slice(2) : posts;

    const seededHash = (input: string): number => {
      let h = 2166136261;
      for (let i = 0; i < input.length; i += 1) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    };
    const shuffle = <T,>(arr: T[], seedInput: string): T[] => {
      const next = [...arr];
      let seed = seededHash(seedInput) || 1;
      const rand = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return ((seed >>> 0) % 10000) / 10000;
      };
      for (let i = next.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    };
    const todayKey = new Date().toISOString().slice(0, 10);
    const seedBase = `${user?.id || 'anon'}:${active}:${todayKey}`;

    const matchedRaw =
      serverPlaceSuggestions !== undefined
        ? serverPlaceSuggestions
        : findPlaceMatchedPosts(user, suggestionPool, {
            max: 9,
            excludeOwn: true,
            includePosterRegionalNational: suggestedPlacesPrefs.includePosterLocale,
          });
    const matched = shuffle(matchedRaw, `${seedBase}:places`);

    const readBusinessLastShown = (): Record<string, number> => {
      try {
        const raw = localStorage.getItem(BUSINESS_SUGGESTION_LAST_SHOWN_KEY);
        return raw ? (JSON.parse(raw) as Record<string, number>) : {};
      } catch {
        return {};
      }
    };
    const readHiddenBusinesses = (): Set<string> => {
      try {
        const raw = localStorage.getItem(BUSINESS_HIDDEN_KEY);
        const arr = raw ? (JSON.parse(raw) as string[]) : [];
        return new Set(arr.map((s) => String(s).trim().toLowerCase()).filter(Boolean));
      } catch {
        return new Set<string>();
      }
    };
    const readLikedBusinesses = (): Set<string> => {
      try {
        const raw = localStorage.getItem(BUSINESS_LIKED_KEY);
        const arr = raw ? (JSON.parse(raw) as string[]) : [];
        return new Set(arr.map((s) => String(s).trim().toLowerCase()).filter(Boolean));
      } catch {
        return new Set<string>();
      }
    };
    const tabName = String(currentFilter || '').trim().toLowerCase();
    const homeFeedScope =
      customLocation || showFollowingFeed || active === 'Following'
        ? 'following'
        : tabName && tabName === String(user?.local || '').trim().toLowerCase()
          ? 'local'
          : tabName && tabName === String(user?.regional || '').trim().toLowerCase()
            ? 'regional'
            : tabName && tabName === String(user?.national || '').trim().toLowerCase()
              ? 'national'
              : null;
    const businessStrip = selectLocalBusinessStrip({
      posts,
      promotedPosts: promotedLocalBusinesses,
      user,
      seedBase,
      hiddenBusinesses: readHiddenBusinesses(),
      likedBusinesses: readLikedBusinesses(),
      businessLastShown: readBusinessLastShown(),
      homeFeedScope,
    });
    const localBusinessCandidates = businessStrip.posts;
    const paidPinnedId = businessStrip.pinnedPaidPostId;

    type StreamRow =
      | { type: 'post'; item: Post; createdAt: number }
      | { type: 'ad'; item: Ad; createdAt: number }
      | { type: 'local_business'; item: { posts: Post[]; pinnedPaidPostId?: string }; createdAt: number }
      | { type: 'suggested'; item: { suggestions: typeof matched }; createdAt: number };

    const bundlesRaw: { suggestions: typeof matched }[] = [];
    for (let i = 0; i < matched.length; i += 3) {
      bundlesRaw.push({ suggestions: matched.slice(i, i + 3) });
    }

    let bundles = bundlesRaw;
    // Ireland keeps its places preview in the feed render. Business cards still rank here.
    if (previewSuggestedCards || suggestedPlacesPrefs.dismissAll) {
      bundles = [];
    } else if (suggestedPlacesPrefs.dismissedBundles.length > 0) {
      const dismissed = new Set(suggestedPlacesPrefs.dismissedBundles);
      bundles = bundlesRaw.filter((b) => !dismissed.has(suggestedPlacesBundleKey(b.suggestions)));
    }

    const out: StreamRow[] = [];
    let bundleIdx = 0;
    let postCount = 0;
    /** First strip after 3rd post, then every 5 posts (8, 13, â€¦) so suggestions surface without long scroll. */
    const shouldInsertSuggestedStrip = (count: number, bundleIndex: number) =>
      bundleIndex < bundles.length && count === 3 + bundleIndex * 5;

    for (const it of flat) {
      out.push(it as StreamRow);
      if (it.type === 'post') {
        postCount += 1;
        if (businessStripEligible && localBusinessCandidates.length > 0 && postCount === 2) {
          out.push({
            type: 'local_business',
            item: { posts: localBusinessCandidates.slice(0, 8), pinnedPaidPostId: paidPinnedId },
            createdAt: 0,
          });
        }
        if (shouldInsertSuggestedStrip(postCount, bundleIdx)) {
          out.push({
            type: 'suggested',
            item: bundles[bundleIdx],
            createdAt: 0,
          });
          bundleIdx += 1;
        }
      }
    }
    if (businessStripEligible && localBusinessCandidates.length > 0 && !out.some((r) => r.type === 'local_business')) {
      out.unshift({
        type: 'local_business',
        item: { posts: localBusinessCandidates.slice(0, 8), pinnedPaidPostId: paidPinnedId },
        createdAt: 0,
      });
    }
    return out;
  }, [flat, user, customLocation, suggestedPlacesPrefs, serverPlaceSuggestions, previewSuggestedCards, previewSuggestedCardsFromQuery, userId, businessStripEligible, suggestedCardsV2Enabled, active, currentFilter, showFollowingFeed, promotedLocalBusinesses]);

  React.useEffect(() => {
    setInterestsDraft(user?.interests ?? []);
    setInterestsCardDismissed(false);
  }, [user?.id]);

  const showInterestsFeedCard = React.useMemo(() => {
    if (!user || interestsCardDismissed) return false;
    if ((user.interests?.length ?? 0) >= MAX_INTEREST_SELECTIONS) return false;
    try {
      if (localStorage.getItem(INTERESTS_ONBOARDING_DISMISSED_KEY) === '1') return false;
    } catch {
      /* ignore */
    }
    return true;
  }, [user, interestsCardDismissed]);

  const suggestedFollowerSuggestion = React.useMemo((): SuggestedFollowerSuggestion | null => {
    if (!user || customLocation || suggestedFollowerDismissed) return null;
    const posts = flatWithSuggested
      .filter((x): x is { type: 'post'; item: Post; createdAt: number } => x.type === 'post')
      .map((x) => x.item);
    return buildSuggestedFollowerFromPosts(posts, user, hiddenFollowerHandles);
  }, [flatWithSuggested, user, customLocation, suggestedFollowerDismissed, hiddenFollowerHandles]);

  const showSuggestedFollowerCard = Boolean(suggestedFollowerSuggestion);

  const flatForRender = React.useMemo(() => {
    type ExtraRow =
      | { type: 'interests_onboarding'; item: null; createdAt: 0 }
      | { type: 'suggested_follower'; item: SuggestedFollowerSuggestion; createdAt: 0 };
    const out: Array<(typeof flatWithSuggested)[number] | ExtraRow> = [];
    let postCount = 0;
    let interestsInserted = false;
    let followerInserted = false;
    for (const item of flatWithSuggested) {
      out.push(item);
      if (item.type === 'post') {
        postCount += 1;
        if (!interestsInserted && showInterestsFeedCard && postCount === 4) {
          out.push({ type: 'interests_onboarding', item: null, createdAt: 0 });
          interestsInserted = true;
        }
        if (
          !followerInserted &&
          showSuggestedFollowerCard &&
          suggestedFollowerSuggestion &&
          postCount === 3
        ) {
          const followerIsBusiness =
            suggestedFollowerSuggestion.accountType === 'business' ||
            suggestedFollowerSuggestion.representativePost.userAccountType === 'business';
          const businessStripInFeed = flatWithSuggested.some((row) => row.type === 'local_business');
          if (!(followerIsBusiness && businessStripInFeed)) {
            out.push({ type: 'suggested_follower', item: suggestedFollowerSuggestion, createdAt: 0 });
            followerInserted = true;
          }
        }
      }
    }
    return out;
  }, [flatWithSuggested, showInterestsFeedCard, showSuggestedFollowerCard, suggestedFollowerSuggestion]);

  const saveInterests = React.useCallback(
    (next: string[]) => {
      if (!user) return;
      login({ ...user, interests: next });
      void updateAuthProfile({ interests: next }).catch(() => undefined);
      try {
        localStorage.removeItem(INTERESTS_ONBOARDING_DISMISSED_KEY);
      } catch {
        /* ignore */
      }
    },
    [login, user],
  );

  const previewLocalBusinessPosts = React.useMemo(() => {
    const posts = flat
      .filter((x): x is { type: 'post'; item: Post; createdAt: number } => x.type === 'post')
      .map((x) => x.item);
    const business = posts.filter((p) => {
      return p.userAccountType === 'business';
    });
    const source = business.length > 0 ? business : posts;
    const shuffled = [...source];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, 8);
  }, [flat]);

  const previewSuggestedPlaces = React.useMemo<PlaceMatchedPost[]>(() => {
    const posts = flat
      .filter((x): x is { type: 'post'; item: Post; createdAt: number } => x.type === 'post')
      .map((x) => x.item);
    if (!user || posts.length === 0) return [];
    const matched = findPlaceMatchedPosts(user, posts, {
      max: 3,
      excludeOwn: true,
      includePosterRegionalNational: suggestedPlacesPrefs.includePosterLocale,
    });
    if (matched.length > 0) {
      const shuffledMatched = [...matched];
      for (let i = shuffledMatched.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffledMatched[i], shuffledMatched[j]] = [shuffledMatched[j], shuffledMatched[i]];
      }
      return shuffledMatched.slice(0, 3);
    }
    const shuffledPosts = [...posts];
    for (let i = shuffledPosts.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledPosts[i], shuffledPosts[j]] = [shuffledPosts[j], shuffledPosts[i]];
    }
    const seenAuthors = new Set<string>();
    const fallback: PlaceMatchedPost[] = [];
    for (const post of shuffledPosts) {
      if (fallback.length >= 3) break;
      if (post.isFollowing) continue;
      const authorKey = String(post.user_id || post.userId || post.userHandle || '')
        .trim()
        .toLowerCase();
      if (!authorKey || seenAuthors.has(authorKey)) continue;
      if (
        user.handle &&
        String(post.userHandle || '').replace(/^@/, '').trim().toLowerCase() ===
          String(user.handle).replace(/^@/, '').trim().toLowerCase()
      ) {
        continue;
      }
      seenAuthors.add(authorKey);
      fallback.push({
        post,
        matchedPlace:
          [post.userLocal, post.userRegional, post.userNational]
            .map((part) => String(part || '').trim())
            .filter(Boolean)
            .join(', ') ||
          post.venue ||
          post.landmark ||
          post.locationLabel ||
          user.local ||
          'Your area',
        reason: 'home_area' as const,
        confidence: 'medium' as const,
      });
    }
    return fallback;
  }, [flat, user, suggestedPlacesPrefs.includePosterLocale]);

  // Video posts only â€” Scenes carousel must not include still images
  const postsOnly = React.useMemo(() => {
    return flat
      .filter((f) => f.type === 'post')
      .map((f) => f.item as Post)
      .filter((p) => postHasVideoMedia(p));
  }, [flat]);

  /** Canvas thumb for text-only stories â€” matches the ~112Ã—156 rail card aspect so object-cover doesnâ€™t crop badly. */
  const generateTextStoryPreview = React.useCallback(
    async (
      text: string,
      opts?: {
        textStyle?: { color?: string; background?: string; size?: 'small' | 'medium' | 'large' };
        byline?: string;
      },
    ): Promise<string | undefined> => {
      const safeText = (text || '').trim();
      if (!safeText) return undefined;
      try {
        const W = 448;
        const H = 624; // 112:156 (Stories 24 rail card)
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;

        const bgCss = opts?.textStyle?.background || '';
        const hexes = extractHexColorsFromCss(bgCss);
        if (hexes.length >= 2) {
          const g = ctx.createLinearGradient(0, 0, W, H);
          const stops = hexes.slice(0, 6);
          stops.forEach((hex, i) => {
            g.addColorStop(i / Math.max(1, stops.length - 1), hex);
          });
          ctx.fillStyle = g;
        } else if (hexes.length === 1) {
          ctx.fillStyle = hexes[0];
        } else {
          const g = ctx.createLinearGradient(0, 0, W, H);
          g.addColorStop(0, '#1e3a8a');
          g.addColorStop(0.55, '#2563eb');
          g.addColorStop(1, '#172554');
          ctx.fillStyle = g;
        }
        ctx.fillRect(0, 0, W, H);

        const bodyColor = opts?.textStyle?.color || '#ffffff';
        const bylineStr = (opts?.byline || '').trim();
        let contentTop = 32;
        if (bylineStr) {
          ctx.fillStyle = isLikelyLightTextColor(bodyColor)
            ? 'rgba(15, 23, 42, 0.92)'
            : 'rgba(30, 41, 55, 0.92)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.font = 'bold 11px system-ui, -apple-system, "Segoe UI", sans-serif';
          const upper = bylineStr.toUpperCase();
          const short = upper.length > 40 ? `${upper.slice(0, 38)}â€¦` : upper;
          ctx.fillText(short, W / 2, contentTop);
          contentTop += 20;
        }

        ctx.fillStyle = bodyColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const size = opts?.textStyle?.size || 'medium';
        let fontSize = size === 'small' ? 17 : size === 'large' ? 24 : 20;
        const maxWidth = W - 28;
        const words = safeText.slice(0, 180).split(/\s+/);

        const buildLines = (): string[] => {
          const lines: string[] = [];
          ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
          let line = '';
          for (const word of words) {
            const next = line ? `${line} ${word}` : word;
            if (ctx.measureText(next).width > maxWidth) {
              if (line) lines.push(line);
              line = word;
            } else {
              line = next;
            }
          }
          if (line) lines.push(line);
          return lines;
        };

        let lines = buildLines();
        const maxLines = bylineStr ? 7 : 8;
        while (lines.length > maxLines && fontSize > 13) {
          fontSize -= 1;
          lines = buildLines();
        }

        const lineHeight = fontSize * 1.3;
        const totalH = lines.length * lineHeight;
        const startY = Math.min(contentTop + 20, Math.max(contentTop + 12, (H - totalH) / 2));
        let y = startY;
        for (const line of lines) {
          ctx.fillText(line, W / 2, y);
          y += lineHeight;
        }

        return canvas.toDataURL('image/png');
      } catch {
        return undefined;
      }
    },
    [],
  );

  React.useEffect(() => {
    if (!user?.id || routerLocation.pathname !== '/feed') {
      setStoriesRailItems([]);
      return;
    }

    let cancelled = false;
    const loadStoriesRail = async () => {
      try {
        const { getFollowedUsers } = await import('./api/posts');
        const followedUserHandles = await getFollowedUsers(user.id);
        const groups = await fetchFollowedUsersStoryGroups(
          user.id,
          followedUserHandles || [],
        );
        if (cancelled) return;

        const nextItems: Stories24RailItem[] = [];
        for (const group of groups) {
          const sortedStories = [...(group.stories || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          const latest = sortedStories[0];
          if (!latest) continue;

          const latestMediaType = latest.mediaType;
          const cover = railCoverFromStories(sortedStories);
          let thumb = cover.thumb;
          const text =
            cover.words
            || (latest.sharedFromPost ? 'Shared a post' : '');
          const linkLabel = storyRailLinkLabel(text);
          const titleSource = linkLabel || text;
          const title = titleSource.length > 42 ? `${titleSource.slice(0, 40)}…` : titleSource;
          const subtitle = formatTextOnlyFeedByline(group.userHandle, latest.location);

          // A pasted link stays a short site name. Painting the address on the card is what spilled the URL across the rail.
          if (!thumb && latestMediaType !== 'video' && !linkLabel && text) {
            thumb = await generateTextStoryPreview(text, {
              textStyle: {
                color: latest.textStyle?.color ?? latest.textColor,
                background: latest.textStyle?.background,
                size: latest.textStyle?.size ?? latest.textSize,
              },
              byline: subtitle,
            });
          }

          if (thumb && !thumb.startsWith('data:')) {
            thumb = rewriteMediaUrlForClient(thumb);
          }

          const storyIds = sortedStories.map((story) => story.id).filter(Boolean);
          const isOwnStory =
            !!user.handle &&
            group.userHandle.trim().toLowerCase() === user.handle.trim().toLowerCase();
          const storyAvatar = (latest as { avatarUrl?: string }).avatarUrl;
          const avatarRaw = isOwnStory
            ? user.avatarUrl || group.avatarUrl || storyAvatar
            : group.avatarUrl || storyAvatar || getAvatarForHandle(group.userHandle);
          const avatarUrl = avatarRaw ? rewriteMediaUrlForClient(avatarRaw) : undefined;
          nextItems.push({
            handle: group.userHandle,
            title,
            subtitle,
            thumb,
            avatarUrl,
            previewVideoUrl: cover.previewVideoUrl,
            coverColors: cover.coverColors,
            storyId: latest.id,
            storyIds,
            hasViewed: sortedStories.length > 0 && sortedStories.every((story) => story.hasViewed),
          });
          if (nextItems.length >= 12) break;
        }

        setStoriesRailItems(nextItems);
      } catch (err) {
        if (!cancelled) {
          console.warn('Failed to load Stories 24 rail items:', err);
        }
      }
    };

    loadStoriesRail();
    const storiesRailPollMs = getStoriesRailPollMs();
    const interval =
      storiesRailPollMs != null ? setInterval(loadStoriesRail, storiesRailPollMs) : null;
    const refreshStoriesRail = () => { loadStoriesRail(); };
    window.addEventListener('storyCreated', refreshStoriesRail as EventListener);
    window.addEventListener('storiesUpdated', refreshStoriesRail as EventListener);
    window.addEventListener('storiesViewed', refreshStoriesRail as EventListener);
    // Same follow graph as before: rail still uses getFollowedUsers + fetchFollowedUsersStoryGroups.
    // Refresh immediately when follow/unfollow changes so new rings appear without waiting for the 12s poll.
    window.addEventListener('followToggled', refreshStoriesRail as EventListener);

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
      window.removeEventListener('storyCreated', refreshStoriesRail as EventListener);
      window.removeEventListener('storiesUpdated', refreshStoriesRail as EventListener);
      window.removeEventListener('storiesViewed', refreshStoriesRail as EventListener);
      window.removeEventListener('followToggled', refreshStoriesRail as EventListener);
    };
  }, [user?.id, routerLocation.pathname, generateTextStoryPreview]);

  const stories24Items = React.useMemo(() => {
    // Only real 24h stories belong here. Do NOT derive cards from feed posts â€” a newsfeed
    // post is not a story; showing it made the rail preview match the feed but /stories had nothing.
    const mergedByHandle = new Map<string, Stories24RailItem>();
    for (const item of storiesRailItems) mergedByHandle.set(item.handle.trim().toLowerCase(), item);
    const baseItems = Array.from(mergedByHandle.values());
    const normalizedUserHandle = (user?.handle || '').trim().toLowerCase();
    const userItemIndex = baseItems.findIndex((item) => item.handle.trim().toLowerCase() === normalizedUserHandle);

    const ordered = userItemIndex > 0
      ? [baseItems[userItemIndex], ...baseItems.filter((_, idx) => idx !== userItemIndex)]
      : [...baseItems];

    // If user has no active story in rail, prepend "Add yours" card.
    if (normalizedUserHandle && userItemIndex === -1) {
      ordered.unshift({
        handle: '__add_yours__',
        title: 'Add yours',
      });
    }

    return orderStories24RailItems(ordered, user?.handle).slice(0, 41);
  }, [storiesRailItems, user?.handle]);

  const openStories24FromHeader = React.useCallback(async (opts?: { skipRailReturn?: boolean }) => {
    const skipRailReturn = opts?.skipRailReturn === true;
    let items = orderStories24RailItems(stories24Items, user?.handle);
    let target = resolveStories24OpenTarget(items);

    // The mid-feed card can be tapped before the rail has cards. Load stories first,
    // then open the player. Navigating with no story drops onto the old Clips 24 list.
    if (!target && user?.id) {
      try {
        const { buildStories24RailItems } = await import('./utils/stories24Rail');
        const built = await buildStories24RailItems(user.id, user.handle, user.avatarUrl);
        if (built.length > 0) {
          setStoriesRailItems(built);
          items = orderStories24RailItems(built, user?.handle);
          target = resolveStories24OpenTarget(items);
        }
      } catch (err) {
        console.warn('Stories24 header: failed to refresh rail items', err);
      }
    }

    snapshotStories24FeedScrollForRail();

    if (!target) {
      navigate('/stories', {
        state: {
          fromStories24Rail: true,
          ...(skipRailReturn ? { skipStories24RailReturn: true } : {}),
        },
      });
      return;
    }

    try {
      sessionStorage.setItem(STORIES24_FROM_RAIL_HANDLE_KEY, target.item.handle);
    } catch {
      /* ignore */
    }
    navigate('/stories', {
      state: {
        openUserHandle: target.item.handle,
        railHandles: target.railHandles,
        fromStories24Rail: true,
        previewVideoUrl: target.item.previewVideoUrl,
        previewThumb: target.item.thumb,
        ...(skipRailReturn ? { skipStories24RailReturn: true } : {}),
      },
    });
  }, [stories24Items, user?.id, user?.handle, user?.avatarUrl, navigate, snapshotStories24FeedScrollForRail]);

  // Human-readable feed label for Scenes carousel header
  const feedLabelForScenes = React.useMemo(() => {
    const f = currentFilter?.toLowerCase() || '';
    if (f === 'discover') return 'Following';
    return currentFilter ? String(currentFilter).charAt(0).toUpperCase() + String(currentFilter).slice(1) : '';
  }, [currentFilter]);

  // Route /feed â†’ /stories unmounts this page; on return, restore inner scroll so the shrink-back lands on the same place (not scroll 0).
  React.useLayoutEffect(() => {
    if (!user || routerLocation.pathname !== '/feed') return;
    let pending = false;
    try {
      pending = sessionStorage.getItem(STORIES24_RESTORE_FEED_SCROLL_FLAG) === '1';
    } catch {
      return;
    }
    if (!pending) return;
    if (flat.length === 0) return;

    const raw = sessionStorage.getItem(STORIES24_FEED_SCROLL_Y_KEY);
    const top = raw != null ? parseInt(raw, 10) : 0;
    if (!Number.isFinite(top) || top < 0) {
      try {
        sessionStorage.removeItem(STORIES24_RESTORE_FEED_SCROLL_FLAG);
        sessionStorage.removeItem(STORIES24_FEED_SCROLL_Y_KEY);
      } catch {
        /* ignore */
      }
      return;
    }
    const rail = feedScrollRef.current;
    if (!rail) return;
    rail.scrollTop = top;
    try {
      sessionStorage.removeItem(STORIES24_RESTORE_FEED_SCROLL_FLAG);
      sessionStorage.removeItem(STORIES24_FEED_SCROLL_Y_KEY);
    } catch {
      /* ignore */
    }
  }, [user, routerLocation.pathname, routerLocation.key, flat.length]);

  const followInFlightRef = React.useRef(new Set<string>());

  function markHandleFollowRequested(handle: string) {
    const lower = handle.trim().toLowerCase();
    if (!lower) return;
    emitFollowStatusChanged({
      handle,
      isFollowing: false,
      hasPendingRequest: true,
    });
    setPages((prev) =>
      prev.map((page) =>
        page.map((post) => {
          const author = String(post.userHandle || '').trim().toLowerCase();
          const original = String(post.originalUserHandle || '').trim().toLowerCase();
          if (author === lower) {
            return { ...post, isFollowing: false, isFollowRequested: true, authorIsPrivate: true };
          }
          if (original === lower) {
            return {
              ...post,
              originalAuthorIsFollowing: false,
              originalAuthorFollowRequested: true,
              originalAuthorIsPrivate: true,
            };
          }
          return post;
        }),
      ),
    );
  }

  async function handleMainFeedFollow(p: Post): Promise<void> {
          const followKey = String(p.userHandle || '').trim().toLowerCase();
          if (followKey && followInFlightRef.current.has(followKey)) return;
          if (followKey) followInFlightRef.current.add(followKey);
          const finishFollow = () => {
            if (followKey) followInFlightRef.current.delete(followKey);
          };
          try {
          await runMainFeedFollow(p);
          } finally {
            finishFollow();
          }
  }

  async function runMainFeedFollow(p: Post): Promise<void> {
          if (!online) {
            updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: !post.isFollowing }));
            setFollowState(userId, p.userHandle, !p.isFollowing);
            await enqueue({ type: 'follow', postId: p.id, userId });
                if (showFollowingFeed || currentFilter.toLowerCase() === 'discover') {
                  setPages([]);
                  setCursor(0);
                  setEnd(false);
                  setError(null);
                  requestTokenRef.current++;
                  setDiscoverRefreshTrigger(t => t + 1);
                }
                return;
              }

              const wasFollowing = p.isFollowing;
              const { isProfilePrivate, setProfilePrivacy } = await import('./api/privacy');
              const { toggleFollow } = await import('./api/client');
              const { createFollowRequest, hasPendingFollowRequest, removeFollowRequest } = await import('./api/privacy');
              const { createNotification } = await import('./api/notifications');
              const { getFollowedUsers } = await import('./api/posts');
              const profilePrivate = p.authorIsPrivate === true || isProfilePrivate(p.userHandle);
              const alreadyRequested = Boolean(
                p.isFollowRequested ||
                  (user?.handle && hasPendingFollowRequest(user.handle, p.userHandle)),
              );
              if (!wasFollowing && alreadyRequested) return;
              if (!wasFollowing && profilePrivate && !alreadyRequested) {
                const confirmed = await confirmPrivateAccountFollow();
                if (!confirmed) return;
              } else if (!wasFollowing) {
                setFollowState(userId, p.userHandle, true);
                updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: true }));
              }

              // Mock-only: keep follow state local, refresh Following feed, no API call (avoids delay and state overwrite)
              const useLaravelApi =
                typeof import.meta !== 'undefined' &&
                import.meta.env?.VITE_USE_LARAVEL_API !== 'false' &&
                import.meta.env?.VITE_DEV_MODE !== 'true';
              if (!useLaravelApi) {
                const newFollowing = !wasFollowing;
                setFollowState(userId, p.userHandle, newFollowing);
                updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: newFollowing }));
                window.dispatchEvent(new CustomEvent('followToggled', { detail: { handle: p.userHandle, isFollowing: newFollowing } }));
                if (showFollowingFeed || currentFilter.toLowerCase() === 'discover') {
                  setPages([]);
                  setCursor(0);
                  setEnd(false);
                  setError(null);
                  requestTokenRef.current++;
                  setDiscoverRefreshTrigger(t => t + 1);
                }
                return;
              }
              
              let isActuallyFollowing = p.isFollowing;
              if (user?.id) {
                try {
                  const followedUsers = await getFollowedUsers(user.id);
                  isActuallyFollowing = followedUsers.includes(p.userHandle);
                  if (isActuallyFollowing && user.handle) removeFollowRequest(user.handle, p.userHandle);
                } catch (error) {
                  console.warn('Error checking followed users:', error);
                }
              }
              
              if (isActuallyFollowing && wasFollowing) {
                if (user?.handle) removeFollowRequest(user.handle, p.userHandle);
                const updated = await toggleFollowForPost(userId, p.id, p.userHandle);
                updateOneAndSuggestedStrip(p.id, _post => ({ ...updated }));
                setFollowState(userId, p.userHandle, !!updated.isFollowing);
                return;
              }
              
              // Check for pending requests only if not already following
              let hasPending = hasPendingFollowRequest(user?.handle || '', p.userHandle);
              
              // If there's a pending request but user is not actually following, check if it's stale
              // (older than 1 hour) and clear it to allow a fresh request
              if (hasPending && !isActuallyFollowing && user?.handle) {
                const { getFollowRequests } = await import('./api/privacy');
                const requests = getFollowRequests();
                const matchingRequest = requests.find(
                  req => req.fromHandle === user.handle && req.toHandle === p.userHandle && req.status === 'pending'
                );
                
                if (matchingRequest && matchingRequest.timestamp) {
                  const oneHourAgo = Date.now() - (60 * 60 * 1000);
                  // If request is older than 1 hour, it's stale - clear it
                  if (matchingRequest.timestamp < oneHourAgo) {
                    console.log('Found stale follow request (older than 1 hour), clearing it:', {
                      fromHandle: user.handle,
                      toHandle: p.userHandle,
                      age: Math.floor((Date.now() - matchingRequest.timestamp) / (1000 * 60 * 60)) + ' hours'
                    });
                    removeFollowRequest(user.handle, p.userHandle);
                    hasPending = false; // Reset the flag
                  }
                }
              }
              
              // Debug logging
              console.log('+ icon clicked - Follow check:', {
                userHandle: user?.handle,
                postUserHandle: p.userHandle,
                profilePrivate,
                hasPending,
                isFollowing: p.isFollowing,
                isActuallyFollowing
              });
              
              if (profilePrivate && hasPending && user?.handle) {
                return;
              } else if (profilePrivate && !hasPending && user?.handle) {
                // Private profile - create follow request
                console.log('Private profile detected, creating follow request:', {
                  userHandle: user.handle,
                  targetHandle: p.userHandle,
                  hasPending
                });
                
                // Double-check that there's no pending request right before creating
                const doubleCheckPending = hasPendingFollowRequest(user?.handle || '', p.userHandle);
                if (doubleCheckPending) {
                  return;
                }
                
                try {
                  const result = await toggleFollow(p.userHandle);

                  if (result?.status === 'pending' && user?.handle) {
                    setProfilePrivacy(p.userHandle, true);
                    createFollowRequest(user.handle, p.userHandle);
                    markHandleFollowRequested(p.userHandle);
                  } else if (result?.status === 'accepted' || result?.following === true) {
                    // Public profile - follow immediately (backend is authoritative)
                    const newFollowingState = true;
                    setFollowState(userId, p.userHandle, newFollowingState);
                    updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: newFollowingState }));
                  }
                } catch (apiError: any) {
                  const isConnectionError = 
                    apiError?.message === 'CONNECTION_REFUSED' ||
                    apiError?.name === 'ConnectionRefused' ||
                    apiError?.message?.includes('Failed to fetch');
                  
                  if (isConnectionError && profilePrivate && user?.handle) {
                    console.log('Connection error detected, using mock fallback for private profile');
                    // Check again if request was created between the initial check and now
                    const recheckPending = hasPendingFollowRequest(user.handle, p.userHandle);
                    if (recheckPending) {
                      return;
                    }
                    
                    // Mock fallback for private profile - create new request
                    console.log('Mock fallback: Creating new follow request for', p.userHandle);
                    if (user?.handle) {
                      try {
                        createFollowRequest(user.handle, p.userHandle);
                        console.log('Follow request created successfully in localStorage');
                      } catch (error) {
                        console.error('Error creating follow request:', error);
                      }
                      
                      try {
                        await createNotification({
                          type: 'follow_request',
                          fromHandle: user.handle,
                          toHandle: p.userHandle,
                          message: `${user.handle} wants to follow you`
                        });
                      } catch (error) {
                        console.warn('Failed to create follow request notification:', error);
                      }

                      markHandleFollowRequested(p.userHandle);
                    }
                  } else {
                    // For other errors, fall back to normal follow
                    const updated = await toggleFollowForPost(userId, p.id, p.userHandle);
                    updateOneAndSuggestedStrip(p.id, _post => ({ ...updated }));
                  }
                }
              } else {
                // The pill said Follow, so this tap must end on Following.
                // The server route is a toggle: if a follow already existed it removes it
                // and the pill snaps back. When that happens, follow again.
                try {
                  let result = await toggleFollow(p.userHandle);
                  const removedExistingFollow =
                    result?.status === 'unfollowed' ||
                    (result?.following === false && result?.status !== 'pending');
                  if (removedExistingFollow) {
                    result = await toggleFollow(p.userHandle);
                  }
                  const pending = result?.status === 'pending';
                  const nowFollowing = pending
                    ? false
                    : result?.following === true || result?.status === 'accepted' || result?.status !== 'unfollowed';
                  if (pending && user?.handle) {
                    setProfilePrivacy(p.userHandle, true);
                    createFollowRequest(user.handle, p.userHandle);
                    markHandleFollowRequested(p.userHandle);
                  } else {
                    setFollowState(userId, p.userHandle, nowFollowing);
                  }
                  const lower = p.userHandle.trim().toLowerCase();
                  setPages((prev) =>
                    prev.map((page) =>
                      page.map((post) =>
                        post.userHandle && post.userHandle.trim().toLowerCase() === lower
                          ? { ...post, isFollowing: nowFollowing, isFollowRequested: pending }
                          : post,
                      ),
                    ),
                  );
                } catch (apiError: any) {
                  const isConnectionError =
                    apiError?.message === 'CONNECTION_REFUSED' ||
                    apiError?.name === 'ConnectionRefused' ||
                    apiError?.message?.includes('Failed to fetch');
                  const is404 = apiError?.status === 404;

                  if (isConnectionError) {
                    try {
                      const updated = await toggleFollowForPost(userId, p.id, p.userHandle);
                      updateOneAndSuggestedStrip(p.id, _post => ({ ...updated }));
                      setFollowState(userId, p.userHandle, !!updated.isFollowing);
                    } catch {
                      // Keep optimistic follow (e.g. post not in global list when feed from cache)
                      setFollowState(userId, p.userHandle, true);
                      updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: true }));
                    }
                  } else if (is404 || apiError?.status >= 400) {
                    setFollowState(userId, p.userHandle, true);
                    updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: true }));
                  } else {
                    // Any other error (e.g. CORS, timeout on phone): persist follow locally so + works on phone too
                    try {
                      const updated = await toggleFollowForPost(userId, p.id, p.userHandle);
                      updateOneAndSuggestedStrip(p.id, _post => ({ ...updated }));
                      setFollowState(userId, p.userHandle, !!updated.isFollowing);
                    } catch {
                      setFollowState(userId, p.userHandle, true);
                      updateOneAndSuggestedStrip(p.id, post => ({ ...post, isFollowing: true }));
                    }
                  }
                }
              }
  }

  // Not logged in
  if (!user) {
    return <Navigate to="/landing" replace />;
  }

  return (
    <div
      key={`${currentFilter}-${customLocation || 'default'}`}
      id={`panel-${active}`}
      role="tabpanel"
      aria-labelledby={`tab-${active}`}
      className="flex flex-col h-full min-h-0"
    >
      <Stories24RailCollapseOverlay />
      {/* Pinned chrome: only the list below scrolls (stable header + footer on mobile) */}
      <div className="shrink-0 pt-[env(safe-area-inset-top)]">
      <div className="h-4" />

      {/* Offline banner */}
      {!online && (
        <div className="mx-3 mt-2 rounded-md bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs">
          You're offline. Actions will sync when back online.
        </div>
      )}

      <PillTabs
        active={active}
        onChange={handleFeedTabChange}
        onClearCustom={clearCustomLocationFromHeader}
        onSearchLocation={applyCustomLocationFromHeader}
        customLocation={customLocation}
        customLocationLabel={customLocationLabel}
        customLocationPlaceId={customLocationPlaceId}
        customFilterType={customFilterType}
        userLocal={user?.local}
        userRegional={user?.regional}
        userNational={user?.national}
        clipsCount={(() => {
          const uid = getStableUserId(user);
          const userState = getState(uid);
          return pages.flat().filter(p => {
            const isFollowing = getFollowState(userState.follows, p.userHandle);
            if (!isFollowing) return false;
            // Check if this post's media was from a story
            return p.mediaUrl && wasEverAStory(p.mediaUrl);
          }).length;
        })()}
        onOpenStories24={openStories24FromHeader}
      />
      <div className="h-4" />

      {error && (
        <div className="mx-4 my-3 p-3 rounded-md border border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">{error}</span>
            <button
              onClick={() => { setError(null); loadMore(); }}
              className="px-3 py-1.5 rounded bg-red-600 text-white text-sm hover:bg-red-500"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      </div>

      <div
        ref={feedScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-y-auto pb-2"
        style={{ WebkitOverflowScrolling: 'touch' }}
        onScroll={markFeedScrolling}
        onTouchStart={handleFeedPullStart}
        onTouchMove={handleFeedPullMove}
        onTouchEnd={handleFeedPullEnd}
        onTouchCancel={handleFeedPullEnd}
      >
      {stories24Items.length > 0 ? (
        <Stories24FeedRail
          stories24Items={stories24Items}
          navigate={navigate}
          onBeforeOpenStoryFromRail={snapshotStories24FeedScrollForRail}
          previewVideosPaused={feedScrolling || !feedTabVisible}
        />
      ) : null}
      {(() => {
        let postCounter = 0;

        return flatForRender.map((feedItem, index) => {
          if (feedItem.type === 'suggested_follower') {
            const sug = feedItem.item;
            return (
              <SuggestedFollowerFeedCard
                key={`suggested-follower-${sug.userHandle}`}
                suggestion={sug}
                onFollow={handleMainFeedFollow}
                onDismiss={() => {
                  try {
                    localStorage.setItem(SUGGESTED_FOLLOWER_DISMISSED_KEY, '1');
                  } catch {
                    /* ignore */
                  }
                  setSuggestedFollowerDismissed(true);
                }}
                onNotInterested={() => {
                  const key = String(sug.userHandle || '').trim().toLowerCase();
                  setHiddenFollowerHandles((prev) => {
                    const next = new Set(prev);
                    next.add(key);
                    try {
                      localStorage.setItem(
                        SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY,
                        JSON.stringify([...next]),
                      );
                    } catch {
                      /* ignore */
                    }
                    return next;
                  });
                }}
              />
            );
          }
          if (feedItem.type === 'interests_onboarding') {
            return (
              <InterestsFeedCard
                key="interests-onboarding-feed-card"
                selected={interestsDraft}
                saving={interestsSaving}
                onToggle={(interest) => {
                  setInterestsDraft((prev) => {
                    const next = prev.includes(interest)
                      ? prev.filter((i) => i !== interest)
                      : prev.length < MAX_INTEREST_SELECTIONS
                        ? [...prev, interest]
                        : prev;
                    if (next.length === MAX_INTEREST_SELECTIONS) {
                      void saveInterests(next);
                    }
                    return next;
                  });
                }}
                onSave={() => {
                  if (!interestsDraft.length) return;
                  setInterestsSaving(true);
                  saveInterests(interestsDraft);
                  setInterestsSaving(false);
                }}
                onSkip={() => {
                  try {
                    localStorage.setItem(INTERESTS_ONBOARDING_DISMISSED_KEY, '1');
                  } catch {
                    /* ignore */
                  }
                  setInterestsCardDismissed(true);
                }}
              />
            );
          }
          if (feedItem.type === 'suggested') {
            const sug = feedItem.item.suggestions;
            const bKey = suggestedPlacesBundleKey(sug);
            return (
              <SuggestedPlacesFeedSection
                key={`suggested-places-${bKey}-${index}`}
                bundleKey={bKey}
                suggestions={sug}
                viewerHandle={user?.handle ?? null}
                includePosterLocale={suggestedPlacesPrefs.includePosterLocale}
                onFollowPost={handleMainFeedFollow}
              />
            );
          }
          if (feedItem.type === 'local_business') {
            const localPosts = feedItem.item.posts;
            const pinnedPaidPostId = feedItem.item.pinnedPaidPostId;
            markBusinessStripInserted();
            if (pinnedPaidPostId) {
              markBusinessSuggestionShown(`${userId}:${pinnedPaidPostId}`);
            }
            return (
              <LocalBusinessSuggestionCard
                key={`local-business-${index}`}
                posts={localPosts}
                userLocal={user?.local}
                viewerRegional={user?.regional}
                pinnedPaidPostId={pinnedPaidPostId}
                viewerHandle={user?.handle ?? null}
                onFollowPost={handleMainFeedFollow}
                onHideBusiness={hideBusinessSuggestion}
                onUnhideBusiness={unhideBusinessSuggestion}
                onLikeBusiness={likeBusinessSuggestion}
              />
            );
          }
          if (feedItem.type === 'ad') {
            const ad = feedItem.item as Ad;
            return (
              <AdCard
                key={ad.id}
                ad={ad}
                onImpression={async () => {
                  try {
                    await trackAdImpression(ad.id, userId);
                  } catch (err) {
                    console.error('Error tracking ad impression:', err);
                  }
                }}
                onClick={async () => {
                  try {
                    await trackAdClick(ad.id, userId);
                  } catch (err) {
                    console.error('Error tracking ad click:', err);
                  }
                }}
              />
            );
          }

          const p = feedItem.item as Post;
          if (isFeedPostArchived(userId, p.id)) {
            return null;
          }
          postCounter += 1;
          const showViewStoriesCard =
            postCounter >= 8 && (postCounter - 8) % 10 === 0;
          const showPreviewBusinessAfterThisPost =
            suggestedCardsV2Enabled &&
            previewSuggestedCardsFromQuery &&
            !customLocation &&
            previewLocalBusinessPosts.length > 0 &&
            postCounter === 2;
          const showPreviewPlacesAfterThisPost =
            suggestedCardsV2Enabled &&
            previewSuggestedCards &&
            !customLocation &&
            previewSuggestedPlaces.length > 0 &&
            postCounter === 4;

          // Priority loading: first 1-3 posts with media get priority
          const hasMedia = !!(p.mediaUrl || (p.mediaItems && p.mediaItems.length > 0));
          const priorityPostsCount = flatWithSuggested.slice(0, index + 1).filter(item => {
            if (item.type === 'ad' || item.type === 'suggested' || item.type === 'local_business') return false;
            const post = item.item as Post;
            return !!(post.mediaUrl || (post.mediaItems && post.mediaItems.length > 0));
          }).length;
          const isPriority = hasMedia && priorityPostsCount <= 3;

          return (
            <React.Fragment key={p.id ? `post-wrap-${p.id}-${index}` : `post-wrap-${index}`}>
              <FeedCard
                post={p}
                priority={isPriority}
                onMuteAuthor={hideAuthorFromFeed}
                onBlockAuthor={blockAuthorFromFeed}
                onHidePost={hidePostFromFeed}
                onNotInterestedPost={markPostNotInterestedInFeed}
                onLike={async () => {
              if (!online) {
                updateOne(p.id, post => ({ ...post, userLiked: !post.userLiked }));
                await enqueue({ type: 'like', postId: p.id, userId });
                return;
              }
              const nextLiked = !p.userLiked;
              const nextLikes = Math.max(0, p.stats.likes + (nextLiked ? 1 : -1));
              updateOne(p.id, post => ({
                ...post,
                userLiked: nextLiked,
                stats: { ...post.stats, likes: nextLikes }
              }));
              window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                detail: { liked: nextLiked, likes: nextLikes }
              }));

              try {
                const updated = await toggleLike(userId, p.id, p);
                updateOne(p.id, _post => ({ ...updated }));
                window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                  detail: { liked: updated.userLiked, likes: updated.stats.likes }
                }));
              } catch (err) {
                console.warn('Like failed, reverting:', err);
                updateOne(p.id, post => ({
                  ...post,
                  userLiked: p.userLiked,
                  stats: { ...post.stats, likes: p.stats.likes }
                }));
                window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                  detail: { liked: p.userLiked, likes: p.stats.likes }
                }));
              }
            }}
            onFollow={() => handleMainFeedFollow(p)}
            onShare={async () => {
              setSelectedPostForShare(p);
              setShareModalOpen(true);
            }}
            onOpenComments={() => handleOpenComments(p.id)}
            onView={async () => {
              if (!p?.id) return;
              // Skip view tracking for frontend-only mock posts (mock-scenes-*) â€“ they don't exist in the API
              if (p.id.startsWith('mock-scenes-')) return;
              if (!online) {
                await enqueue({ type: 'view', postId: p.id, userId });
                return;
              }
              try {
                const updated = await incrementViews(userId, p.id);
                if (updated.userHandle === 'Unknown') return;
                // Merge only stats.views - never replace full post (API returns minimal { success, views })
                updateOne(p.id, post => ({
                  ...post,
                  stats: updated.stats && typeof updated.stats.views === 'number'
                    ? { ...post.stats, views: updated.stats.views }
                    : post.stats
                }));
                window.dispatchEvent(new CustomEvent(`viewAdded-${p.id}`));
              } catch (err) {
                console.warn('incrementViews error:', err);
              }
            }}
            onReclip={async () => {
              if (p.userHandle === user?.handle || p.userReclipped) return;
              const newReclipsCount = (p.stats.reclips ?? 0) + 1;
              const optimisticPost = { ...p, userReclipped: true, stats: { ...p.stats, reclips: newReclipsCount } };
              setReclipState(userId, p.id, true);
              updateOne(p.id, () => optimisticPost);
              window.dispatchEvent(new CustomEvent(`reclipAdded-${p.id}`, { detail: { reclips: newReclipsCount } }));
              if (!online) {
                await enqueue({ type: 'reclip', postId: p.id, userId, userHandle: user?.handle || 'Unknown@Unknown' });
                return;
              }
              try {
                const { originalPost: updatedOriginalPost } = await reclipPost(userId, p.id, user?.handle || 'Unknown@Unknown');
                const finalReclips = Math.max(
                  newReclipsCount,
                  updatedOriginalPost.stats?.reclips ?? 0
                );
                updateOne(p.id, (prev) => ({
                  ...prev,
                  userReclipped: true,
                  stats: { ...prev.stats, reclips: finalReclips },
                }));
                window.dispatchEvent(new CustomEvent(`reclipAdded-${p.id}`, { detail: { reclips: finalReclips } }));
              } catch (err) {
                console.warn('Reclip failed (UI already updated):', err);
              }
            }}
            onOpenScenes={() => {
              if (!postHasVideoMedia(p)) return;
              // Get current video time from the videoTimesMap for seamless transition
              const currentTime = videoTimesMap.get(p.id);
              setInitialVideoTime(currentTime !== undefined ? currentTime : null);
              // Get current mute state from the videoMutedMap for seamless transition
              const currentMuted = videoMutedMap.get(p.id);
              setInitialMutedState(currentMuted !== undefined ? currentMuted : null);
              setSelectedPostForScenes(p);
              setScenesOpen(true);
              // Dispatch event to pause feed video smoothly
              window.dispatchEvent(new CustomEvent(`scenesOpening-${p.id}`));
            }}
            showBoostIcon={user?.handle === p.userHandle && !p.originalUserHandle}
            onBoost={async () => {
              setSelectedPostForBoost(p);
              setBoostModalOpen(true);
            }}
            onDelete={user?.handle === p.userHandle && !p.originalUserHandle ? async () => {
              const result = await Swal.fire(bottomSheet({
                title: 'Delete post?',
                message: "This can't be undone.",
                icon: 'alert',
                showCancelButton: true,
                confirmButtonText: 'Delete',
                cancelButtonText: 'Cancel',
              }));
              if (!result.isConfirmed) return;
              try {
                await deletePost(userId, p.id, user?.handle);
                setPages(cur => cur.map(group => group.filter(x => x.id !== p.id)));
              } catch (err) {
                console.error('Delete post failed:', err);
                await Swal.fire(bottomSheet({
                  title: 'Could not delete post',
                  message: err instanceof Error ? err.message : 'Please try again.',
                  icon: 'alert',
                }));
              }
            } : undefined}
            onOpenDM={user?.handle ? (handle) => {
              setDmSheetRecipientHandle(handle);
              setDmSheetAnchorPostId(p.id);
              setDmSheetMessage('');
              setDmSheetOpen(true);
              setTimeout(() => dmSheetInputRef.current?.focus(), 100);
            } : undefined}
                onShareSuccess={(postId) => updateOne(postId, p => ({ ...p, stats: { ...p.stats, shares: p.stats.shares + 1 } }))}
              />
              {showViewStoriesCard && (
                <RecentShortsPromoCard
                  creators={stories24Items
                    .filter((row) => !isStories24AddYoursHandle(row.handle))
                    .map((row) => ({
                      handle: row.handle,
                      // Prefer handle for labels — `title` is the Short caption, not a name.
                      name: row.handle,
                      avatarUrl: row.avatarUrl,
                    }))}
                  fallbackAvatarUrl={user?.avatarUrl || getAvatarForHandle(user?.handle)}
                  fallbackName={(user?.handle || '').replace(/^@/, '').split('@')[0] || 'You'}
                  viewerHandle={user?.handle}
                  onAddYours={() => setFeedAddStoryOpen(true)}
                  onViewShorts={() => openStories24FromHeader({ skipRailReturn: true })}
                />
              )}
              {showPreviewBusinessAfterThisPost && (
                <LocalBusinessSuggestionCard
                  key={`preview-local-business-after-${p.id}`}
                  posts={previewLocalBusinessPosts}
                  userLocal={user?.local}
                  viewerRegional={user?.regional}
                  useMockBusinesses
                  viewerHandle={user?.handle ?? null}
                  onFollowPost={handleMainFeedFollow}
                  onHideBusiness={hideBusinessSuggestion}
                  onUnhideBusiness={unhideBusinessSuggestion}
                  onLikeBusiness={likeBusinessSuggestion}
                />
              )}
              {showPreviewPlacesAfterThisPost && (
                <SuggestedPlacesFeedSection
                  key={`preview-suggested-places-after-${p.id}`}
                  bundleKey="preview-suggestions"
                  suggestions={previewSuggestedPlaces}
                  viewerHandle={user?.handle ?? null}
                  includePosterLocale={suggestedPlacesPrefs.includePosterLocale}
                  onFollowPost={handleMainFeedFollow}
                />
              )}
            </React.Fragment>
          );
        });
      })()}

      {(loading || (pages.length === 0 && !end)) && (
        <div className="space-y-4 py-4">
          {[1, 2].map((i) => (
            <div key={i} className="animate-pulse overflow-hidden bg-black">
              <div className="h-4 w-40 rounded bg-white/10 m-3" />
              <div className="aspect-[4/5] bg-white/5" />
            </div>
          ))}
        </div>
      )}

      {end && flat.length === 0 && (
        <div className="p-8 text-center text-gray-600 dark:text-gray-300">
          {showFollowingFeed || currentFilter.toLowerCase() === 'discover' ? (
            <>
              <div className="text-lg font-semibold mb-1">Your Following feed</div>
              <div className="text-gray-600 text-sm">This feed shows posts from people you follow. You are not following anyone yet, so it is empty. Follow accounts and their posts will show up here.</div>
            </>
          ) : customLocation ? (
            <div className="max-w-md mx-auto rounded-2xl border border-gray-800 bg-gradient-to-b from-black/80 via-black/70 to-black/90 px-5 py-6 shadow-lg">
              <div className="mb-3 text-sm font-medium uppercase tracking-wide text-gray-400">
                {isLocalFeed ? 'Your home feed' : 'This feed'}
              </div>
              <div className="text-xl font-semibold mb-2 text-white">
                {isLocalFeed
                  ? `No posts in your ${emptyFeedPlaceLabel} feed yet`
                  : `No posts in ${emptyFeedPlaceLabel} yet`}
              </div>
              <div className="text-sm text-gray-400 mb-4">
                {isLocalFeed
                  ? 'Pull down to refresh, or be the first to post here.'
                  : 'Pull down to refresh, or share Gazetteer with friends.'}
              </div>
              <div className="flex flex-col items-center gap-3">
                {isLocalFeed ? (
                  <button
                    type="button"
                    onClick={() => navigate('/create/instant')}
                    className="inline-flex items-center justify-center px-4 py-2.5 rounded-full text-sm font-semibold bg-gradient-to-r from-red-500 via-yellow-400 to-red-500 text-black hover:brightness-110 transition-all"
                  >
                    Create a clip in this feed
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => { void shareGazetteer(); }}
                      className="inline-flex items-center justify-center px-4 py-2.5 rounded-full text-sm font-semibold bg-gradient-to-r from-red-500 via-yellow-400 to-red-500 text-black hover:brightness-110 transition-all"
                    >
                      Share Gazetteer
                    </button>
                    <button
                      type="button"
                      onClick={() => goHomeFeed()}
                      className="inline-flex items-center justify-center px-4 py-2.5 rounded-full text-sm font-medium text-gray-300 hover:text-white hover:bg-white/5 border border-white/40 transition-colors"
                    >
                      Back to your home feed
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="max-w-md mx-auto rounded-2xl border border-gray-800 bg-gradient-to-b from-black/80 via-black/70 to-black/90 px-5 py-6 shadow-lg">
              <div className="mb-3 text-sm font-medium uppercase tracking-wide text-gray-400">
                Your home feed
              </div>
              <div className="text-xl font-semibold mb-2 text-white">
                {`No posts in your ${emptyFeedPlaceLabel} feed yet`}
              </div>
              <div className="text-sm text-gray-400 mb-4">
                Pull down to refresh, or be the first to post here.
              </div>
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => navigate('/create/instant')}
                  className="inline-flex items-center justify-center px-4 py-2.5 rounded-full text-sm font-semibold bg-gradient-to-r from-red-500 via-yellow-400 to-red-500 text-black hover:brightness-110 transition-all"
                >
                  Create a clip in this feed
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!end && pages.length > 0 && (
        <div ref={feedEndSentinelRef} className="h-10" aria-hidden />
      )}

      {end && flat.length > 0 && (
        <div className="p-4 text-center text-xs text-gray-500 dark:text-gray-400">You're all caught up.</div>
      )}

      </div>

      <AddToStorySheet visible={feedAddStoryOpen} onDismiss={() => setFeedAddStoryOpen(false)} />

      {/* In-feed DM sheet: outside scroll so position:fixed works reliably on iOS */}
      {dmSheetOpen && dmSheetRecipientHandle && user?.handle && (
        <div
          className="fixed inset-0 z-[100] flex flex-col justify-end"
          style={{ paddingBottom: dmSheetKeyboardInset }}
          role="dialog"
          aria-label="New message"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-[3px]"
            onClick={() => {
              setDmSheetOpen(false);
              setDmSheetRecipientHandle(null);
              setDmSheetAnchorPostId(null);
              setDmSheetMessage('');
            }}
            aria-hidden="true"
          />
          <div
            className="relative z-10 mx-auto w-full max-w-lg rounded-t-[1.25rem] border border-white/15 border-b-0 bg-black shadow-[0_-12px_48px_rgba(0,0,0,0.65)] flex flex-col max-h-[78vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center pt-2 pb-1">
              <div className="h-1 w-10 rounded-full bg-white/25" aria-hidden />
            </div>
            <div className="flex items-center gap-3 px-4 pb-3 pt-1 border-b border-white/10">
              <Avatar
                src={getAvatarForHandle(dmSheetRecipientHandle)}
                name={dmSheetRecipientHandle.split('@')[0] || dmSheetRecipientHandle}
                size="sm"
                className="!ring-2 !ring-white/20"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-white truncate tracking-tight">
                  {dmSheetRecipientHandle.split('@')[0] || 'User'}
                </p>
                <p className="text-xs text-neutral-400 truncate">{dmSheetRecipientHandle}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDmSheetOpen(false);
                  setDmSheetRecipientHandle(null);
                  setDmSheetAnchorPostId(null);
                  setDmSheetMessage('');
                }}
                className="shrink-0 p-2 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                aria-label="Close"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>
            <div className="px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] flex flex-col gap-2 bg-black">
              <label className="sr-only" htmlFor="dm-sheet-input">
                Message
              </label>
              <div className="flex items-end gap-2">
                <textarea
                  id="dm-sheet-input"
                  ref={dmSheetInputRef}
                  value={dmSheetMessage}
                  onChange={(e) => {
                    setDmSheetMessage(e.target.value);
                    requestAnimationFrame(() => adjustDmSheetTextareaHeight());
                  }}
                  placeholder="Messageâ€¦"
                  rows={1}
                  className="flex-1 min-h-[44px] max-h-40 rounded-2xl bg-neutral-950 border border-white px-4 py-2.5 text-[15px] leading-snug text-white placeholder:text-neutral-500 resize-none overflow-y-auto focus:outline-none focus:ring-0 focus:border-white"
                  style={{ height: `${DM_SHEET_TEXTAREA_MIN_PX}px` }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendDmFromSheet();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={sendDmFromSheet}
                  disabled={!dmSheetMessage.trim()}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-black border border-white/90 hover:bg-neutral-200 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  aria-label="Send message"
                >
                  <FiSend className="w-5 h-5" aria-hidden />
                </button>
              </div>
              <p className="text-[11px] text-neutral-500 px-1">
                <span className="text-neutral-400">Enter</span> to send Â· <span className="text-neutral-400">Shift+Enter</span> new line
              </p>
            </div>
          </div>
        </div>
      )}

      {feedDmDeliveryFx && (
        <>
          <style dangerouslySetInnerHTML={{ __html: `
            @keyframes feed-dm-delivery-drop {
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
                left: feedDmDeliveryFx.startX,
                top: feedDmDeliveryFx.startY,
                transform: 'translate(-50%, -50%) scale(1)',
                opacity: 1,
                ['--dx' as string]: `${feedDmDeliveryFx.targetX - feedDmDeliveryFx.startX}px`,
                ['--dy' as string]: `${feedDmDeliveryFx.targetY - feedDmDeliveryFx.startY}px`,
                animation: feedDmDeliveryFx.phase === 'fly'
                  ? 'feed-dm-delivery-drop 3.8s cubic-bezier(0.16,1,0.3,1) forwards'
                  : 'none',
              }}
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-cyan-500/90 text-white">
                  <FiSend className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-white">Message sent</p>
                  <p className="text-[10px] text-cyan-100/90 truncate">@{feedDmDeliveryFx.toHandle}</p>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Comments Modal */}
      {selectedPostId && (
        <CommentsModal
          postId={selectedPostId}
          isOpen={commentsModalOpen}
          onClose={handleCloseComments}
        />
      )}

      {/* Share Modal */}
      {selectedPostForShare && (
        <ShareModal
          post={selectedPostForShare}
          isOpen={shareModalOpen}
          onClose={() => {
            setShareModalOpen(false);
            setSelectedPostForShare(null);
          }}
          onShareSuccess={(postId) =>
            updateOne(postId, (p) => ({
              ...p,
              stats: { ...p.stats, shares: p.stats.shares + 1 },
            }))
          }
        />
      )}

      {/* Boost Selection Modal */}
      {boostModalOpen && selectedPostForBoost && (
        <BoostSelectionModal
          post={selectedPostForBoost}
          isOpen={boostModalOpen}
          onClose={() => {
            setBoostModalOpen(false);
            setSelectedPostForBoost(null);
          }}
          onSelect={(feedType, price, meta) => {
            // Navigate to payment page with full post (same as Boost page) so PaymentPage can boost
            navigate('/payment', {
              state: {
                post: selectedPostForBoost,
                feedType,
                price,
                goal: meta?.goal,
                durationHours: meta?.durationHours,
                estimatedReach: meta?.estimatedReach,
                radiusKm: meta?.radiusKm,
                eligibleUsersCount: meta?.eligibleUsersCount,
                action: meta?.action,
                placements: meta?.placements,
              }
            });
            setBoostModalOpen(false);
            setSelectedPostForBoost(null);
          }}
        />
      )}

      {/* Scenes Modal (fullscreen) */}
      {selectedPostForScenes && (() => {
        const p = selectedPostForScenes;
        return (
          <ScenesModal
            post={p}
            isOpen={scenesOpen}
            initialVideoTime={initialVideoTime}
            initialMutedState={initialMutedState}
            posts={postsOnly.length > 0 ? postsOnly : undefined}
            feedLabel={feedLabelForScenes || undefined}
            onPostChange={postsOnly.length > 0 ? (newIndex: number, savedVideoTime?: number) => {
              const oldPost = selectedPostForScenes;
              if (oldPost && savedVideoTime != null) {
                videoTimesMap.set(oldPost.id, savedVideoTime);
              }
              const nextPost = postsOnly[newIndex];
              if (nextPost) {
                setSelectedPostForScenes(nextPost);
                setInitialVideoTime(videoTimesMap.get(nextPost.id) ?? null);
                setInitialMutedState(videoMutedMap.get(nextPost.id) ?? null);
              }
            } : undefined}
            onClose={(savedTime) => {
              // Save video time when closing Scenes
              if (savedTime !== null && savedTime !== undefined) {
                videoTimesMap.set(p.id, savedTime);
              }
              setScenesOpen(false);
              setSelectedPostForScenes(null);
              setInitialVideoTime(null);
              setInitialMutedState(null);
              // Dispatch event to resume video in feed
              window.dispatchEvent(new CustomEvent(`resumeVideo-${p.id}`, {
                detail: { time: savedTime }
              }));
            }}
            onLike={async () => {
              if (!online) {
                const optimisticPost = { ...p, userLiked: !p.userLiked };
                updateOne(p.id, post => ({ ...post, userLiked: !post.userLiked }));
                if (selectedPostForScenes?.id === p.id) setSelectedPostForScenes(optimisticPost);
                window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                  detail: { liked: optimisticPost.userLiked, likes: p.stats.likes }
                }));
                await enqueue({ type: 'like', postId: p.id, userId });
                return;
              }
              const nextLiked = !p.userLiked;
              const nextLikes = Math.max(0, p.stats.likes + (nextLiked ? 1 : -1));
              const optimistic = { ...p, userLiked: nextLiked, stats: { ...p.stats, likes: nextLikes } };
              updateOne(p.id, _ => optimistic);
              if (selectedPostForScenes?.id === p.id) setSelectedPostForScenes(optimistic);
              window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                detail: { liked: nextLiked, likes: nextLikes }
              }));
              try {
                const updated = await toggleLike(userId, p.id, p);
                updateOne(p.id, _post => ({ ...updated }));
                if (selectedPostForScenes?.id === p.id) setSelectedPostForScenes(updated);
                window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                  detail: { liked: updated.userLiked, likes: updated.stats.likes }
                }));
              } catch (err) {
                console.warn('Like failed, reverting:', err);
                updateOne(p.id, post => ({ ...post, userLiked: p.userLiked, stats: { ...post.stats, likes: p.stats.likes } }));
                if (selectedPostForScenes?.id === p.id) setSelectedPostForScenes(p);
                window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                  detail: { liked: p.userLiked, likes: p.stats.likes }
                }));
              }
            }}
            onFollow={async () => {
              const { isProfilePrivate, setProfilePrivacy, createFollowRequest, hasPendingFollowRequest } = await import('./api/privacy');
              const { toggleFollow } = await import('./api/client');

              const profilePrivate = p.authorIsPrivate === true || isProfilePrivate(p.userHandle);

              // Private profile: the card asks them to follow, then the server notifies the owner.
              if (profilePrivate && user?.handle) {
                const hasPending = p.isFollowRequested === true || hasPendingFollowRequest(user.handle, p.userHandle);
                if (hasPending) {
                  return false;
                }

                const confirmed = await confirmPrivateAccountFollow();
                if (!confirmed) return false;
                const result = await toggleFollow(p.userHandle);
                if (result?.status === 'pending') {
                  setProfilePrivacy(p.userHandle, true);
                  createFollowRequest(user.handle, p.userHandle);
                  markHandleFollowRequested(p.userHandle);
                }
                return false;
              }

              // PUBLIC PROFILES â€“ in mock-only mode skip API and use local follow state
              const useLaravelApi = typeof import.meta !== 'undefined' && import.meta.env?.VITE_USE_LARAVEL_API !== 'false';
              if (!useLaravelApi) {
                const updated = await toggleFollowForPost(userId, p.id, p.userHandle);
                updateOne(p.id, post => ({ ...post, isFollowing: updated.isFollowing }));
                setSelectedPostForScenes(prev => (prev && prev.id === p.id) ? { ...prev, isFollowing: updated.isFollowing } : prev);
                if (showFollowingFeed || currentFilter.toLowerCase() === 'discover') {
                  const doRefresh = () => {
                    setPages([]);
                    setCursor(0);
                    setEnd(false);
                    setError(null);
                    requestTokenRef.current++;
                    setDiscoverRefreshTrigger(t => t + 1);
                  };
                  if (selectedPostForScenes) setTimeout(doRefresh, 100);
                  else doRefresh();
                }
                return;
              }

              if (!online) {
                updateOne(p.id, post => ({ ...post, isFollowing: !post.isFollowing }));
                setFollowState(userId, p.userHandle, !p.isFollowing);
                await enqueue({ type: 'follow', postId: p.id, userId });
                return;
              }

              try {
                const result = await toggleFollow(p.userHandle);
                const newFollowingState =
                  result?.status === 'accepted' || result?.following === true;

                setFollowState(userId, p.userHandle, newFollowingState);
                // Update main feed copy
                updateOne(p.id, post => ({ ...post, isFollowing: newFollowingState }));
                // Update Scenes modal copy only when it's the same post (never set to null)
                setSelectedPostForScenes(prev => (prev && prev.id === p.id) ? { ...prev, isFollowing: newFollowingState } : prev);
              } catch (apiError: any) {
                const isConnectionError =
                  apiError?.message === 'CONNECTION_REFUSED' ||
                  apiError?.name === 'ConnectionRefused' ||
                  apiError?.message?.includes('Failed to fetch');

                if (isConnectionError) {
                  // Backend not available â€“ fall back to mock follow toggling
                  const updated = await toggleFollowForPost(userId, p.id, p.userHandle);
                  updateOne(p.id, post => ({ ...post, isFollowing: updated.isFollowing }));
                  setSelectedPostForScenes(prev => (prev && prev.id === p.id) ? { ...prev, isFollowing: updated.isFollowing } : prev);
                } else {
                  throw apiError;
                }
              }

              // Defer feed refresh so Scenes modal doesn't see empty feed and stay responsive
              if (showFollowingFeed || currentFilter.toLowerCase() === 'discover') {
                const doRefresh = () => {
                  setPages([]);
                  setCursor(0);
                  setEnd(false);
                  setError(null);
                  requestTokenRef.current++;
                  setDiscoverRefreshTrigger(t => t + 1);
                };
                if (selectedPostForScenes) setTimeout(doRefresh, 100);
                else doRefresh();
              }
            }}
            onShare={async () => {
              setSelectedPostForShare(p);
              setShareModalOpen(true);
            }}
            onOpenComments={() => handleOpenComments(p.id)}
            onBoost={async () => {
              setSelectedPostForBoost(p);
              setBoostModalOpen(true);
            }}
            
            onReclip={async () => {
              if (p.userHandle === user?.handle) return;
              if (p.userReclipped) return;

              const newReclipsCount = (p.stats.reclips ?? 0) + 1;
              const optimisticPost = { ...p, userReclipped: true, stats: { ...p.stats, reclips: newReclipsCount } };

              // Optimistic update first so the button goes green immediately (no delay)
              setReclipState(userId, p.id, true);
              updateOne(p.id, () => optimisticPost);
              setSelectedPostForScenes(prev => (prev && prev.id === p.id) ? optimisticPost : prev);
              window.dispatchEvent(new CustomEvent(`reclipAdded-${p.id}`, { detail: { reclips: newReclipsCount } }));

              if (!online) {
                await enqueue({ type: 'reclip', postId: p.id, userId, userHandle: user?.handle || 'Unknown@Unknown' });
                return;
              }
              try {
                const { originalPost: updatedOriginalPost, reclippedPost } = await reclipPost(userId, p.id, user?.handle || 'Unknown@Unknown');
                const finalReclips = Math.max(newReclipsCount, updatedOriginalPost.stats?.reclips ?? 0);
                const merged = { ...optimisticPost, stats: { ...optimisticPost.stats, reclips: finalReclips } };
                updateOne(p.id, () => merged);
                setSelectedPostForScenes(prev => (prev && prev.id === p.id) ? merged : prev);
                window.dispatchEvent(new CustomEvent(`reclipAdded-${p.id}`, { detail: { reclips: finalReclips } }));
              } catch (err) {
                console.warn('Reclip API failed (UI already updated):', err);
              }
            }}
          />
        );
      })()}
    </div>
  );
}

function BoostPageWrapper() {
  const { user } = useAuth();
  const userId = getStableUserId(user);
  const online = useOnline();
  const navigate = useNavigate();
  const [posts, setPosts] = React.useState<Post[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const locationBorderOverlayRef = React.useRef<HTMLDivElement>(null);
  const prevCustomLocationRef = React.useRef<string | null>(null);
  const [commentsModalOpen, setCommentsModalOpen] = React.useState(false);
  const [selectedPostId, setSelectedPostId] = React.useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = React.useState(false);
  const [selectedPostForShare, setSelectedPostForShare] = React.useState<Post | null>(null);
  const [scenesOpen, setScenesOpen] = React.useState(false);
  const [selectedPostForScenes, setSelectedPostForScenes] = React.useState<Post | null>(null);
  const selectedPostForScenesBoostRef = React.useRef<Post | null>(null);
  React.useEffect(() => {
    selectedPostForScenesBoostRef.current = selectedPostForScenes;
  }, [selectedPostForScenes]);
  const [boostModalOpen, setBoostModalOpen] = React.useState(false);
  const [boostDraft, setBoostDraft] = React.useState<{
    action: 'extend' | 'create';
    radiusKm: number;
    durationHours: 6 | 12 | 24 | 72;
    goal?: 'views' | 'profile_visits' | 'messages';
  } | null>(null);
  const [selectedPostForBoost, setSelectedPostForBoost] = React.useState<Post | null>(null);
  const [boostTap, setBoostTap] = React.useState<{ post: Post; origin: ProfileGridTapOrigin } | null>(null);
  const selectedPostForBoostRef = React.useRef<Post | null>(null);
  React.useEffect(() => {
    selectedPostForBoostRef.current = selectedPostForBoost;
  }, [selectedPostForBoost]);
  const [recentlyBoostedPostId, setRecentlyBoostedPostId] = React.useState<string | null>(null);
  const [recentlyBoostedFeedType, setRecentlyBoostedFeedType] = React.useState<'local' | 'regional' | 'national' | null>(null);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [hasInbox, setHasInbox] = React.useState(false);
  const [boostFilter, setBoostFilter] = React.useState<'all' | 'ready' | 'active' | 'ended'>('all');
  const [boostSort, setBoostSort] = React.useState<'best' | 'recent'>('recent');
  const [insightsRange, setInsightsRange] = React.useState<'24h' | '7d' | 'all'>('24h');
  const boostInsightsCacheRef = React.useRef<Map<string, { data: any; ts: number }>>(new Map());

  React.useEffect(() => {
    const onDeleted = (event: Event) => {
      const postId = String((event as CustomEvent<{ postId?: string }>).detail?.postId || '');
      if (!postId) return;
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      if (selectedPostForScenesBoostRef.current?.id === postId) {
        setScenesOpen(false);
        setSelectedPostForScenes(null);
      }
      if (selectedPostForBoostRef.current?.id === postId) {
        setBoostModalOpen(false);
        setSelectedPostForBoost(null);
      }
    };
    window.addEventListener('feedPostDeleted', onDeleted as EventListener);
    return () => window.removeEventListener('feedPostDeleted', onDeleted as EventListener);
  }, []);

  // Load only the current user's posts (no mock users)
  React.useEffect(() => {
    async function loadUserPosts() {
      if (!user?.handle) return;

      setLoading(true);
      setError(null);
      try {
        const userPosts = await fetchPostsByUser(user.handle, 50);
        const createdOnly = userPosts.filter(p => !p.originalUserHandle);
        const decorated = createdOnly.map(p => decorateForUser(userId, p));
        decorated.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        setPosts(decorated);
      } catch (err) {
        console.error('Error loading user posts:', err);
        setError('Failed to load your posts');
      } finally {
        setLoading(false);
      }
    }

    loadUserPosts();
  }, [user?.handle, userId]);

  // Refresh boost status when returning from payment or creating new post
  const location = useLocation();
  React.useEffect(() => {
    const locationState = location.state as { boostSuccess?: boolean; postId?: string; feedType?: 'local' | 'regional' | 'national' } | null;

    const handleBoostSuccess = () => {
      if (!user?.handle) return;
      fetchPostsByUser(user.handle, 50)
        .then(userPosts => {
          const createdOnly = userPosts.filter(p => !p.originalUserHandle);
          let result = createdOnly.map(p => decorateForUser(userId, p));
          result.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
          // Mark the boosted post so Sponsored label and disabled Boost button show
          if (locationState?.postId && locationState?.feedType) {
            result = result.map(p =>
              p.id === locationState.postId ? { ...p, isBoosted: true as const, boostFeedType: locationState.feedType } : p
            );
          }
          setPosts(result);
        })
        .catch(console.error);
    };

    // Check if we're returning from a successful boost
    if (locationState?.boostSuccess && locationState?.postId) {
      setRecentlyBoostedPostId(locationState.postId);
      if (locationState.feedType) setRecentlyBoostedFeedType(locationState.feedType);
      handleBoostSuccess();
      // Clear the state to prevent re-triggering
      window.history.replaceState({ ...locationState, boostSuccess: false }, '');
      // Clear knownBoosted after 30s (async check will have run by then)
      const t = setTimeout(() => {
        setRecentlyBoostedPostId(null);
        setRecentlyBoostedFeedType(null);
      }, 30000);
      return () => clearTimeout(t);
    }

    // Check if we're coming from create page with a new post to boost
    const loc = location.state as { newPost?: Post; showBoostModal?: boolean } | null;
    if (loc?.newPost && loc?.showBoostModal) {
      // Set the new post for boost modal
      setSelectedPostForBoost(loc.newPost);
      setBoostModalOpen(true);
      // Clear the state to prevent re-triggering
      window.history.replaceState({ ...loc, showBoostModal: false }, '');
    }

    const focusLoc = location.state as { focusPostId?: string } | null;
    const focusPostId = focusLoc?.focusPostId;
    if (focusPostId && !loading) {
      const focusPost = posts.find((x) => x.id === focusPostId) || null;
      if (focusPost) {
        setSelectedPostForBoost(focusPost);
        setBoostModalOpen(true);
      }
      window.history.replaceState({ ...(focusLoc || {}), focusPostId: undefined }, '');
    }
  }, [location.state, user?.handle, userId, posts, loading]);

  // Ensure boosted post gets Sponsored label when returning from payment (backup if refetch missed it)
  React.useEffect(() => {
    if (recentlyBoostedPostId && recentlyBoostedFeedType) {
      const needsUpdate = posts.some(p => p.id === recentlyBoostedPostId && !p.isBoosted);
      if (needsUpdate) {
        setPosts(cur => cur.map(p =>
          p.id === recentlyBoostedPostId ? { ...p, isBoosted: true, boostFeedType: recentlyBoostedFeedType } : p
        ));
      }
    }
  }, [recentlyBoostedPostId, recentlyBoostedFeedType, posts]);

  const handleOpenComments = (postId: string) => {
    setSelectedPostId(postId);
    setCommentsModalOpen(true);
  };

  const handleCloseComments = () => {
    setCommentsModalOpen(false);
    setSelectedPostId(null);
  };

  function updateOne(id: string, updater: (p: Post) => Post) {
    setPosts(cur => cur.map(p => {
      if (p.id !== id) return p;
      const next = updater({ ...p });
      return { ...next, isBoosted: next.isBoosted ?? p.isBoosted, boostFeedType: next.boostFeedType ?? p.boostFeedType };
    }));
  }

  const classifyBoostStatus = React.useCallback((p: Post): 'ready' | 'active' | 'ended' => {
    if (p.isBoosted) return 'active';
    if (p.boostFeedType && !p.isBoosted) return 'ended';
    return 'ready';
  }, []);

  const filteredBoostPosts = React.useMemo(() => {
    if (boostFilter === 'all') return posts;
    return posts.filter((p) => classifyBoostStatus(p) === boostFilter);
  }, [posts, boostFilter, classifyBoostStatus]);

  const qualityScore = React.useCallback((p: Post): number => {
    const views = Math.max(1, p.stats.views || 1);
    const engagement = (p.stats.likes + p.stats.comments + p.stats.shares) / views;
    const recencyBoost = Math.max(0, 1 - ((Date.now() - (p.createdAt || 0)) / (1000 * 60 * 60 * 24 * 14)));
    return engagement * 100 + recencyBoost * 10 + Math.log10(views + 10);
  }, []);

  const sortedBoostPosts = React.useMemo(() => {
    const next = [...filteredBoostPosts];
    if (boostSort === 'recent') {
      next.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      return next;
    }
    next.sort((a, b) => qualityScore(b) - qualityScore(a));
    return next;
  }, [filteredBoostPosts, boostSort, qualityScore]);

  const boostSummary = React.useMemo(() => {
    const active = posts.filter((p) => classifyBoostStatus(p) === 'active').length;
    const ready = posts.filter((p) => classifyBoostStatus(p) === 'ready').length;
    const ended = posts.filter((p) => classifyBoostStatus(p) === 'ended').length;
    return { active, ready, ended, total: posts.length };
  }, [posts, classifyBoostStatus]);

  const sparklineBars = React.useCallback((values: number[]): string => {
    if (!values.length) return 'â€”';
    const bars = ['â–', 'â–‚', 'â–ƒ', 'â–„', 'â–…', 'â–†', 'â–‡', 'â–ˆ'];
    const max = Math.max(...values, 1);
    return values.map((v) => {
      const idx = Math.min(bars.length - 1, Math.floor((v / max) * (bars.length - 1)));
      return bars[idx];
    }).join('');
  }, []);

  const getBoostInsightsCached = React.useCallback(async (postId: string) => {
    const key = `${insightsRange}:${postId}`;
    const cached = boostInsightsCacheRef.current.get(key);
    const ttlMs = 60 * 1000;
    if (cached && Date.now() - cached.ts < ttlMs) {
      return cached.data;
    }
    const data = await getBoostAnalytics(postId, insightsRange);
    boostInsightsCacheRef.current.set(key, { data, ts: Date.now() });
    return data;
  }, [insightsRange]);

  React.useEffect(() => {
    // Prefetch a small set of visible posts so "View insights" feels instant.
    sortedBoostPosts.slice(0, 8).forEach((p) => {
      void getBoostInsightsCached(p.id).catch(() => {});
    });
  }, [sortedBoostPosts, getBoostInsightsCached]);

  const handleViewBoostInsights = React.useCallback(async (post: Post) => {
    const firstMediaItem = Array.isArray(post.mediaItems) && post.mediaItems.length > 0
      ? post.mediaItems.find((m) => (m.type === 'image' || m.type === 'video') && !!m.url) ?? post.mediaItems[0]
      : null;
    const previewUrl = firstMediaItem?.url || post.mediaUrl || '';
    const previewType = (firstMediaItem?.type || post.mediaType || 'text') as 'image' | 'video' | 'text';
    const previewHandle = post.userHandle || 'Post';
    const previewText = (post.text || post.caption || post.imageText || '').trim();
    const previewTextSafe = previewText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    const renderInsightsSheet = (data: any, loading = false) => {
      const metrics = data?.analytics ?? {
        impressions: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        profileVisits: 0,
        messageStarts: 0,
      };
      const spend = typeof data?.spendEur === 'number' ? `â‚¬${data.spendEur.toFixed(2)}` : 'â‚¬0.00';
      const trendValues = (metrics as any)?.trend?.impressions?.map((t: any) => Number(t.value) || 0) ?? [];
      const trendSpark = sparklineBars(trendValues);
      const statusClass = data?.isActive
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
        : 'bg-gray-500/20 text-gray-300 border-gray-400/30';

      return bottomSheet({
        title: 'Boost insights',
        html: `
          <div class="mt-2 text-left space-y-2.5">
            ${loading ? '<div class="rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">Updating with latest analyticsâ€¦</div>' : ''}
            <div class="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div class="flex items-center gap-2.5">
                <div class="w-12 h-12 rounded-lg overflow-hidden border border-white/15 bg-black/30 shrink-0">
                  ${
                    previewUrl
                      ? previewType === 'video'
                        ? `<video src="${previewUrl}" class="w-full h-full object-cover" muted playsinline></video>`
                        : `<img src="${previewUrl}" class="w-full h-full object-cover" alt="Post preview" />`
                      : previewTextSafe
                        ? `<div class="w-full h-full px-1.5 py-1.5 bg-gradient-to-br from-slate-700 to-slate-900 flex items-center justify-center">
                            <p class="text-[9px] leading-tight text-center text-white/90 line-clamp-3">${previewTextSafe}</p>
                          </div>`
                        : `<div class="w-full h-full flex items-center justify-center text-[10px] text-gray-300 font-semibold">POST</div>`
                  }
                </div>
                <div class="min-w-0">
                  <p class="text-[10px] uppercase tracking-[0.12em] text-gray-400 font-semibold">Selected post</p>
                  <p class="text-xs text-gray-100 font-medium truncate">${previewHandle}</p>
                </div>
              </div>
            </div>
            ${(() => {
              const starts = data?.startsAt ? new Date(data.startsAt).getTime() : NaN;
              const expires = data?.expiresAt ? new Date(data.expiresAt).getTime() : NaN;
              if (!Number.isFinite(starts) || !Number.isFinite(expires)) return '';
              const remaining = Math.max(0, expires - Date.now());
              const active = !!data?.isActive && remaining > 0;
              const timePct = Math.round((active ? boostTimeProgress(starts, expires) : 1) * 100);
              const views = Number(data?.viewsDelivered ?? metrics.impressions) || 0;
              const reach = Number(data?.eligibleUsersCount) || 0;
              const reachPct = Math.round(boostReachProgress(views, reach) * 100);
              const windowLabel = formatBoostWindow(Number(data?.durationHours) || 6);
              return `
                <div class="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <p class="text-[11px] uppercase tracking-[0.12em] text-emerald-300 font-semibold">${active ? 'Active boost' : 'Boost ended'}</p>
                  <p class="mt-1 text-sm font-semibold text-white">${active ? `${formatBoostRemaining(remaining)} remaining of ${windowLabel}` : 'This boost has finished'}</p>
                  <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div class="h-full rounded-full bg-sky-400" style="width:${timePct}%"></div></div>
                  <p class="mt-2 text-xs text-gray-300">${views.toLocaleString()} views${reach > 0 ? ` of ${reach.toLocaleString()} estimated` : ''}</p>
                  ${reach > 0 ? `<div class="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10"><div class="h-full rounded-full bg-violet-400" style="width:${reachPct}%"></div></div>` : ''}
                </div>
              `;
            })()}
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusClass}">
                ${data?.hasBoost ? (data?.isActive ? 'Active boost' : 'Boost ended') : 'No boost record yet'}
              </span>
              ${(data?.analytics?.sourceMatchedEventsCount ?? 0) > 0
                ? '<span class="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">Source matched</span>'
                : ''}
            </div>
            <div class="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] uppercase tracking-[0.12em] text-gray-400 font-semibold">Trend (${insightsRange})</span>
                <span class="text-[12px] font-semibold text-sky-200">${trendSpark}</span>
              </div>
            </div>
            <div class="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <p class="text-[11px] uppercase tracking-[0.12em] text-gray-400 font-semibold mb-2">Delivery</p>
              <div class="space-y-1.5 text-sm text-gray-100">
                <div class="flex items-center justify-between"><span>Impressions</span><span class="font-semibold">${metrics.impressions}</span></div>
                <div class="flex items-center justify-between"><span>Profile visits</span><span class="font-semibold">${metrics.profileVisits}</span></div>
                <div class="flex items-center justify-between"><span>Message starts</span><span class="font-semibold">${metrics.messageStarts}</span></div>
              </div>
            </div>
            <div class="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <p class="text-[11px] uppercase tracking-[0.12em] text-gray-400 font-semibold mb-2">Engagement</p>
              <div class="space-y-1.5 text-sm text-gray-100">
                <div class="flex items-center justify-between"><span>Likes</span><span class="font-semibold">${metrics.likes}</span></div>
                <div class="flex items-center justify-between"><span>Comments</span><span class="font-semibold">${metrics.comments}</span></div>
                <div class="flex items-center justify-between"><span>Shares</span><span class="font-semibold">${metrics.shares}</span></div>
              </div>
            </div>
            <div class="rounded-xl border border-sky-400/30 bg-sky-500/10 p-2.5">
              <div class="flex items-center justify-between gap-2 text-sm">
                <span class="text-sky-200 font-medium">Spend</span>
                <span class="text-white font-semibold">${spend}</span>
              </div>
            </div>
          </div>
        `,
        icon: 'info',
        confirmButtonText: 'Close',
      });
    };

    const quickData = {
      hasBoost: !!post.isBoosted || !!post.boostFeedType,
      isActive: !!post.isBoosted,
      spendEur: 0,
      analytics: {
        impressions: Number(post.stats.views || 0),
        likes: Number(post.stats.likes || 0),
        comments: Number(post.stats.comments || 0),
        shares: Number(post.stats.shares || 0),
        profileVisits: 0,
        messageStarts: 0,
        sourceMatchedEventsCount: 0,
        trend: { impressions: [] },
      },
    };

    void Swal.fire(renderInsightsSheet(quickData, true));

    try {
      const data = await getBoostInsightsCached(post.id);
      if (Swal.isVisible()) {
        Swal.update(renderInsightsSheet(data, false));
      }
    } catch (err) {
      if (Swal.isVisible()) {
        Swal.update(bottomSheet({
          title: 'Could not load insights',
          message: err instanceof Error ? err.message : 'Please try again.',
          icon: 'alert',
          confirmButtonText: 'Close',
        }));
      }
    }
  }, [getBoostInsightsCached, insightsRange, sparklineBars]);

  const beginBoost = React.useCallback(async (post: Post) => {
    setBoostTap(null);
    const windowState = await getBoostWindow(post.id);
    if (windowState.isActive) {
      setBoostDraft(null);
      await Swal.fire(bottomSheet({
        title: 'Already boosted',
        message: 'This boost is still running. Use Extend boost on the post to add more time.',
        icon: 'alert',
      }));
      return;
    }
    if (windowState.hasBoost) {
      const hours = windowState.durationHours;
      setBoostDraft({
        action: 'create',
        radiusKm: windowState.radiusKm && windowState.radiusKm > 0 ? windowState.radiusKm : 2,
        durationHours: hours === 12 || hours === 24 || hours === 72 ? hours : 6,
        goal: windowState.goal,
      });
    } else {
      setBoostDraft(null);
    }
    setSelectedPostForBoost(post);
    setBoostModalOpen(true);
  }, []);

  // Not logged in
  if (!user) {
    return <Navigate to="/landing" replace />;
  }

  if (loading) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-4 w-40 bg-gray-200 dark:bg-gray-800 rounded" />
          <div className="h-4 w-24 bg-gray-200 dark:bg-gray-800 rounded" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="text-red-600 dark:text-red-400">{error}</div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col min-h-0 flex-1 pb-2"
      style={{ background: 'linear-gradient(180deg, #000000 0%, #23104F 100%)', backgroundColor: '#000000' }}
    >
      {/* Pinned header â€“ posts scroll underneath (z-30 above card overlays) */}
      <div className="sticky top-0 z-30 isolate shrink-0 bg-black px-3 py-3 border-b border-white/10">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Your Posts</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">Boost your posts to reach more people.</p>
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Active boosts: <span className="text-white font-semibold">{boostSummary.active}</span></span>
            <span>Ready: <span className="text-white font-semibold">{boostSummary.ready}</span></span>
            <span>Ended: <span className="text-white font-semibold">{boostSummary.ended}</span></span>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
          {([
            { id: 'all' as const, label: `All (${boostSummary.total})` },
            { id: 'ready' as const, label: `Ready (${boostSummary.ready})` },
            { id: 'active' as const, label: `Active (${boostSummary.active})` },
            { id: 'ended' as const, label: `Ended (${boostSummary.ended})` },
          ]).map((chip) => {
            const active = boostFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setBoostFilter(chip.id)}
                className={`shrink-0 min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-white text-black border-white'
                    : 'bg-black/40 text-gray-300 border-white/20 hover:bg-white/10'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {([
            { id: 'best' as const, label: 'Best' },
            { id: 'recent' as const, label: 'Recent' },
          ]).map((opt) => {
            const active = boostSort === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBoostSort(opt.id)}
                className={`min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-white text-black border-white'
                    : 'bg-black/40 text-gray-300 border-white/20 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          {([
            { id: '24h' as const, label: '24h' },
            { id: '7d' as const, label: '7d' },
            { id: 'all' as const, label: 'All' },
          ]).map((opt) => {
            const active = insightsRange === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setInsightsRange(opt.id)}
                className={`min-h-[30px] px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-sky-500/30 text-sky-100 border-sky-400/50'
                    : 'bg-black/40 text-gray-300 border-white/20 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative z-0">
      {filteredBoostPosts.length === 0 ? (
        <div className="p-6 text-center">
          <p className="text-gray-600 dark:text-gray-400">
            {posts.length === 0 ? "You haven't created any posts yet." : 'No posts in this filter yet.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 px-4 pb-6">
          {sortedBoostPosts.map(p => {
            return (
              <div key={p.id} className="min-w-0">
              <FeedCard
                post={p}
                showBoostIcon={true}
                engagementVariant="boost"
                knownBoosted={recentlyBoostedPostId === p.id || !!p.isBoosted}
                onBoostTileOpen={(origin) => setBoostTap({ post: p, origin })}
                onLike={async () => {
                  if (!online) {
                    updateOne(p.id, post => ({ ...post, userLiked: !post.userLiked }));
                    await enqueue({ type: 'like', postId: p.id, userId });
                    return;
                  }
                  const nextLiked = !p.userLiked;
                  const nextLikes = Math.max(0, p.stats.likes + (nextLiked ? 1 : -1));
                  updateOne(p.id, post => ({
                    ...post,
                    userLiked: nextLiked,
                    stats: { ...post.stats, likes: nextLikes }
                  }));
                  window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                    detail: { liked: nextLiked, likes: nextLikes }
                  }));
                  try {
                    const updated = await toggleLike(userId, p.id, p);
                    updateOne(p.id, _post => ({ ...updated }));
                    window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                      detail: { liked: updated.userLiked, likes: updated.stats.likes }
                    }));
                  } catch (err) {
                    console.warn('Like failed, reverting:', err);
                    updateOne(p.id, post => ({
                      ...post,
                      userLiked: p.userLiked,
                      stats: { ...post.stats, likes: p.stats.likes }
                    }));
                    window.dispatchEvent(new CustomEvent(`likeToggled-${p.id}`, {
                      detail: { liked: p.userLiked, likes: p.stats.likes }
                    }));
                  }
                }}
                onShare={async () => {
                  setSelectedPostForShare(p);
                  setShareModalOpen(true);
                }}
                onOpenComments={() => handleOpenComments(p.id)}
                onView={async () => {
                  if (!p?.id) return;
                  if (p.id.startsWith('mock-scenes-')) return;
                  if (!online) {
                    await enqueue({ type: 'view', postId: p.id, userId });
                    return;
                  }
                  try {
                    const updated = await incrementViews(userId, p.id);
                    if (updated.userHandle === 'Unknown') return;
                    updateOne(p.id, post => ({
                      ...post,
                      stats: updated.stats && typeof updated.stats.views === 'number'
                        ? { ...post.stats, views: updated.stats.views }
                        : post.stats
                    }));
                    window.dispatchEvent(new CustomEvent(`viewAdded-${p.id}`));
                  } catch (err) {
                    console.warn('incrementViews error:', err);
                  }
                }}
                onReclip={async () => {
                  console.log('Cannot reclip your own post');
                }}
                onOpenScenes={() => {
                  if (!postHasVideoMedia(p)) return;
                  setSelectedPostForScenes(p);
                  setScenesOpen(true);
                }}
                onDelete={async () => {
                  const result = await Swal.fire(bottomSheet({
                    title: 'Delete post?',
                    message: "This can't be undone.",
                    icon: 'alert',
                    showCancelButton: true,
                    confirmButtonText: 'Delete',
                    cancelButtonText: 'Cancel',
                  }));
                  if (!result.isConfirmed) return;
                  try {
                    await deletePost(userId, p.id, user?.handle);
                    setPosts(cur => cur.filter(x => x.id !== p.id));
                  } catch (err) {
                    console.error('Delete post failed:', err);
                    await Swal.fire(bottomSheet({
                      title: 'Could not delete post',
                      message: err instanceof Error ? err.message : 'Please try again.',
                      icon: 'alert',
                    }));
                  }
                }}
                onShareSuccess={(postId) => updateOne(postId, p => ({ ...p, stats: { ...p.stats, shares: p.stats.shares + 1 } }))}
              />
              {(classifyBoostStatus(p) === 'active' || classifyBoostStatus(p) === 'ended') ? (
                <ActiveBoostStatusCard
                  postId={p.id}
                  onExtend={(draft) => {
                    setSelectedPostForBoost(p);
                    setBoostDraft(draft);
                    setBoostModalOpen(true);
                  }}
                  onBoostAgain={(draft) => {
                    setSelectedPostForBoost(p);
                    setBoostDraft(draft);
                    setBoostModalOpen(true);
                  }}
                />
              ) : null}
              <button
                type="button"
                onClick={() => { void handleViewBoostInsights(p); }}
                className="mt-1.5 w-full min-h-[28px] rounded-lg border border-sky-400/35 bg-sky-500/10 text-[11px] font-bold text-sky-300 hover:bg-sky-500/20"
              >
                Insights
              </button>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {boostTap ? (
        <ProfileGridTapCard
          post={boostTap.post}
          origin={boostTap.origin}
          profileHandle={boostTap.post.userHandle || user.handle || ''}
          onClose={() => setBoostTap(null)}
          actions={[
            {
              label: 'Boost',
              icon: <LuFlame size={20} />,
              onPress: () => {
                void beginBoost(boostTap.post);
              },
            },
          ]}
        />
      ) : null}

      {/* Modals */}
      {commentsModalOpen && selectedPostId && (
        <CommentsModal
          postId={selectedPostId}
          isOpen={commentsModalOpen}
          onClose={handleCloseComments}
        />
      )}

      {shareModalOpen && selectedPostForShare && (
        <ShareModal
          post={selectedPostForShare}
          isOpen={shareModalOpen}
          onClose={() => {
            setShareModalOpen(false);
            setSelectedPostForShare(null);
          }}
          onShareSuccess={(postId) =>
            updateOne(postId, (p) => ({
              ...p,
              stats: { ...p.stats, shares: p.stats.shares + 1 },
            }))
          }
        />
      )}

      {scenesOpen && selectedPostForScenes && (
        <ScenesModal
          post={selectedPostForScenes}
          isOpen={scenesOpen}
          onClose={() => {
            setScenesOpen(false);
            setSelectedPostForScenes(null);
          }}
          onLike={async () => {
            if (!online) {
              updateOne(selectedPostForScenes.id, post => ({ ...post, userLiked: !post.userLiked }));
              await enqueue({ type: 'like', postId: selectedPostForScenes.id, userId });
              return;
            }
            const nextLiked = !selectedPostForScenes.userLiked;
            const nextLikes = Math.max(0, selectedPostForScenes.stats.likes + (nextLiked ? 1 : -1));
            const optimistic = { ...selectedPostForScenes, userLiked: nextLiked, stats: { ...selectedPostForScenes.stats, likes: nextLikes } };
            updateOne(selectedPostForScenes.id, _ => optimistic);
            setSelectedPostForScenes(optimistic);
            window.dispatchEvent(new CustomEvent(`likeToggled-${selectedPostForScenes.id}`, {
              detail: { liked: nextLiked, likes: nextLikes }
            }));
            try {
              const updated = await toggleLike(userId, selectedPostForScenes.id, selectedPostForScenes);
              updateOne(selectedPostForScenes.id, _post => ({ ...updated }));
              setSelectedPostForScenes(updated);
              window.dispatchEvent(new CustomEvent(`likeToggled-${selectedPostForScenes.id}`, {
                detail: { liked: updated.userLiked, likes: updated.stats.likes }
              }));
            } catch (err) {
              console.warn('Like failed, reverting:', err);
              updateOne(selectedPostForScenes.id, post => ({ ...post, userLiked: selectedPostForScenes.userLiked, stats: { ...post.stats, likes: selectedPostForScenes.stats.likes } }));
              setSelectedPostForScenes(selectedPostForScenes);
              window.dispatchEvent(new CustomEvent(`likeToggled-${selectedPostForScenes.id}`, {
                detail: { liked: selectedPostForScenes.userLiked, likes: selectedPostForScenes.stats.likes }
              }));
            }
          }}
          onFollow={async () => {
            // User's own posts, so no follow action needed
          }}
          onShare={async () => {
            setSelectedPostForShare(selectedPostForScenes);
            setShareModalOpen(true);
          }}
          onOpenComments={() => handleOpenComments(selectedPostForScenes.id)}
          onBoost={() => { setSelectedPostForBoost(selectedPostForScenes); setBoostModalOpen(true); }}
          onReclip={async () => {
            // Users can't reclip their own posts
            console.log('Cannot reclip your own post');
          }}
        />
      )}

      {/* Boost Selection Modal */}
      {boostModalOpen && selectedPostForBoost && (
        <BoostSelectionModal
          isOpen={boostModalOpen}
          post={selectedPostForBoost}
          checkoutAction={boostDraft?.action === 'extend' ? 'extend' : 'create'}
          initialRadiusKm={boostDraft?.radiusKm}
          initialDurationHours={boostDraft?.durationHours}
          initialGoal={boostDraft?.goal}
          startStep={boostDraft ? 3 : 1}
          onClose={() => {
            setBoostModalOpen(false);
            setSelectedPostForBoost(null);
            setBoostDraft(null);
          }}
          onSelect={(feedType, price, meta) => {
            setBoostModalOpen(false);
            // Navigate to payment page with post and boost details
            navigate('/payment', {
              state: {
                post: selectedPostForBoost,
                feedType,
                price,
                goal: meta?.goal,
                durationHours: meta?.durationHours,
                estimatedReach: meta?.estimatedReach,
                radiusKm: meta?.radiusKm,
                eligibleUsersCount: meta?.eligibleUsersCount,
                action: meta?.action,
                placements: meta?.placements,
              }
            });
          }}
        />
      )}
    </div>
  );
}

// Expose to router
(App as any).FeedPage = FeedPageWrapper;
(App as any).BoostPage = BoostPageWrapper;

// Export for direct import
export { FeedPageWrapper, BoostPageWrapper };

