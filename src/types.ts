export type User = {
  id: string;
  name: string;
  username?: string; // Backend field
  email: string;
  password: string;
  age?: number;
  interests?: string[];
  local: string;
  regional: string;
  national: string;
  handle: string;
  countryFlag?: string; // Emoji flag for national country
  avatarUrl?: string; // Profile picture URL
  profileBackgroundUrl?: string; // Profile cover/header background image URL
  bio?: string; // Bio/description
  socialLinks?: {
    website?: string;
    x?: string; // Twitter/X
    instagram?: string;
    tiktok?: string;
    podcast?: string;
  };
  placesTraveled?: string[]; // Places the user has traveled to
  favouritePlaces?: string[]; // Places the user marks as favourites
  placeCovers?: {
    traveled?: Record<string, { post_id: string; thumbnail_url: string | null; video_url?: string | null; media_type?: string | null; saved_at?: string | null }>;
    favourites?: Record<string, { post_id: string; thumbnail_url: string | null; video_url?: string | null; media_type?: string | null; saved_at?: string | null }>;
  };
  is_verified?: boolean; // Backend field
  is_private?: boolean; // Backend field - profile privacy setting
  emailDigestEnabled?: boolean; // Inactive "what you missed" digest emails
  // Compliance / consent tracking (client-side; ideally also stored on backend)
  termsAcceptedAt?: string; // ISO timestamp when user agreed to Terms & Conditions
  guidelinesAcceptedAt?: string; // ISO timestamp when user agreed to Community Guidelines
  followers_count?: number; // Backend field
  following_count?: number; // Backend field
  posts_count?: number; // Backend field
  can_view?: boolean; // Whether current user can view this profile
  has_pending_request?: boolean; // Whether current user has pending follow request
  /** Explicit account classification from signup/profile. */
  accountType?: 'personal' | 'business' | 'general';
};

export type PostMediaItem = {
  url: string;
  type: 'image' | 'video' | 'text';
  duration?: number;
  /** Per-slide video poster in carousels (when type is video). */
  posterUrl?: string;
  thumbnailUrl?: string;
  thumbnail_url?: string;
  /**
   * Intrinsic pixel dimensions of this slide, read from MP4/PNG/JPEG metadata by the
   * backend on upload. Lets the feed lay the card out at its final height on first paint
   * instead of guessing and then shifting when `onLoad` arrives. Optional because posts
   * created before the dimensions columns existed have no value; the client falls back to
   * measuring via `naturalSize`.
   */
  width?: number;
  height?: number;
  /** width / height, precomputed server-side. Redundant with width/height but saves the
   *  client a division and makes the contract explicit. Trust width/height when present. */
  aspectRatio?: number;
  effects?: Array<{ type: string; intensity?: number; duration?: number; startTime?: number; [key: string]: any }>;
  text?: string;
  textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string; fontFamily?: string };
};

/**
 * Link attachment rendered under a text-only post or story.
 *
 * Resolved server-side by `GET /api/link-preview` (legacy RN path: `GET /api/v1/parse-link`)
 * or locally by `mapApiLinkPreview` from an already-fetched payload. The backend persists the
 * same payload verbatim in `posts.link_preview` / `stories.link_preview`.
 */
export type LinkPreview = {
  /** Canonical page URL the preview was resolved from. */
  url: string;
  title?: string;
  description?: string;
  /** Primary still image (`image_url` / `thumbnail_url` on the API payload). */
  imageUrl?: string;
  /** Publisher name from Open Graph, e.g. `YouTube`. */
  siteName?: string;
  /** Human-readable label shown on the card, e.g. `YouTube`, `TikTok`, `Instagram`. */
  source: string;
  /** True when `videoUrl` points at a playable file rather than a watch page. */
  isDirectVideo?: boolean;
  /** Direct media URL when the preview can be played inline. */
  videoUrl?: string;
};

export type Post = {
  id: string;
  publicShareToken?: string;
  user_id?: string; // Backend field
  userHandle: string;
  /** Author setting: whether new comments are accepted on this post. */
  allowComments?: boolean;
  /** Author setting: everyone, followers, or nobody. */
  commentAudience?: 'everyone' | 'followers' | 'nobody';
  /** Author profile picture from API (`avatar_url` / nested `user.avatar_url`). */
  avatarUrl?: string;
  locationLabel: string;
  /** Post-level place hierarchy (not the author's home city). */
  locationLocal?: string;
  locationRegional?: string;
  locationNational?: string;
  /** Venue / place name (e.g. café, stadium); shown in metadata carousel on feed */
  venue?: string;
  /** Named landmark (e.g. Eiffel Tower, River Liffey); optional; carousel + landmark feeds */
  landmark?: string;
  /** Google Places id when the post was tagged to a real place */
  placeId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  sourceGuid?: string;
  sourceUrl?: string;
  sourceType?: string;
  sourceTitle?: string;
  sourcePublisher?: string;
  sourcePublishedAt?: string;
  sourceMetadata?: Record<string, unknown>;
  isCurated?: boolean;
  /**
   * When the user created the post via Create → Shorts / TikTok / Reels gallery flow.
   * Shown as a small label on the feed card (not the same as posting to those apps).
   */
  socialFormat?: 'youtube_shorts' | 'tiktok' | 'instagram_reels';
  tags: string[];
  mediaUrl?: string; // Optional for text-only posts (deprecated, use mediaItems for carousel)
  finalVideoUrl?: string; // Final rendered video URL from backend (after processing)
  /** Stable preview frame used as `<video poster>` in feeds. */
  videoPosterUrl?: string;
  /** JPEG grid thumbnail from API (`thumbnail_url`). */
  thumbnailUrl?: string;
  mediaType?: 'image' | 'video'; // New field to distinguish media types (deprecated, use mediaItems for carousel)
  /** Video framing preference chosen at upload time. */
  videoFrameMode?: 'crop' | 'fit' | 'original';
  /**
   * Intrinsic pixel dimensions of the primary media, from backend metadata. Same purpose
   * as `PostMediaItem.width/height`: lets the feed size the card before the stream is
   * fetched. Absent on legacy posts, which fall back to `naturalSize` measurement.
   */
  width?: number;
  height?: number;
  /** width / height of the primary media. See PostMediaItem.aspectRatio. */
  aspectRatio?: number;
  mediaItems?: PostMediaItem[]; // Multiple media items for carousel with effects/templates, including text-only clips
  /**
   * Dominant colour sampled server-side from the poster / first still image.
   * Tints the feed's ambient canvas behind the floating cards. Optional: text-only posts
   * and posts whose media file is gone have no sample, and the canvas holds its fallback.
   */
  dominantColor?: string;
  /** Raw API spelling, retained alongside the camelCase alias. */
  dominant_color?: string;
  text?: string; // Text content of the post (maps to text_content in DB)
  text_content?: string; // Backend field
  imageText?: string; // Text overlay on images
  caption?: string; // Caption/description for image/video posts
  /** Copy the feed actually paints. Kept in sync with caption/text when a post is edited. */
  captionText?: string;
  /** Link card resolved from the first URL in the text (server-persisted or composer-supplied). */
  linkPreview?: LinkPreview;
  /** Optional explicit http(s) URL shown as a bottom sticker on text-only cards. */
  linkUrl?: string;
  createdAt: number; // Epoch timestamp in milliseconds (like Date.now())
  created_at?: string; // Backend field (ISO string)
  /** published posts are in the feed. scheduled posts stay private until scheduledAt. */
  status?: 'published' | 'scheduled';
  /** Epoch ms. Set when the author chose a future publish time. */
  scheduledAt?: number;
  stats: { likes: number; views: number; comments: number; shares: number; reclips: number };
  isBookmarked: boolean;
  isFollowing: boolean;
  /**
   * Present only when the API actually sent `is_following`.
   * Omitted profile/collection payloads must not be treated as Follow.
   */
  followStateFromApi?: boolean;
  /** Present only when the API sent `original_author_is_following`. */
  originalAuthorFollowStateFromApi?: boolean;
  /** Author's profile is private. The feed follow button uses this before the local privacy cache. */
  authorIsPrivate?: boolean;
  originalAuthorIsPrivate?: boolean;
  /** Viewer has a pending follow request for this post's author. */
  isFollowRequested?: boolean;
  /** Viewer has a pending follow request for a reclip's original author. */
  originalAuthorFollowRequested?: boolean;
  /** True when the post author follows the current user (mutual follow → show DM icon). */
  authorFollowsYou?: boolean;
  userLiked: boolean;
  userReclipped?: boolean;
  /** Client-only: optimistic feed row while compress/upload/create runs in background. */
  clientUploadStatus?: 'uploading' | 'failed';
  /** Local file URI for preview while `clientUploadStatus` is set. */
  clientLocalMediaUri?: string;
  clientUploadError?: string;
  // Backend stat fields
  likes_count?: number; // Backend field
  views_count?: number; // Backend field
  comments_count?: number; // Backend field
  shares_count?: number; // Backend field
  reclips_count?: number; // Backend field
  // Reclip functionality
  isReclipped?: boolean;
  originalPostId?: string;
  original_post_id?: string; // Backend field
  originalUserHandle?: string; // Original poster's handle (for reclipped posts)
  /** Profile photo of the original author. The reclip row's avatarUrl is the reclipper. */
  originalUserAvatarUrl?: string;
  /** Whether the viewer follows the original author. isFollowing on a reclip is the reclipper. */
  originalAuthorIsFollowing?: boolean;
  reclippedBy?: string;
  reclipped_by?: string; // Backend field
  /** Followed people who reclipped this post, newest first. Two or more collapse onto one card. */
  reclipAttributionHandles?: string[];
  is_reclipped?: boolean; // Backend field
  // User location data for filtering
  userLocal?: string;
  userRegional?: string;
  userNational?: string;
  /** Optional author account classification mirrored from backend/user profile. */
  userAccountType?: 'personal' | 'business' | 'general';
  // Boost data
  /** Server classification for the Boost screen tabs. */
  boostStatus?: 'ready' | 'active' | 'ended';
  isBoosted?: boolean;
  boostExpiresAt?: number; // Epoch timestamp when boost expires
  boostStartsAt?: number;
  boostDurationHours?: number;
  boostRadiusKm?: number;
  boostEligibleUsers?: number;
  boostViews?: number;
  boostPaused?: boolean;
  boostGoal?: 'views' | 'profile_visits' | 'messages';
  boostFeedType?: 'local' | 'regional' | 'national';
  /** Euro amount charged for the current boost, when the API knows it. */
  boostSpendEur?: number;
  /** Active boost row, when the feed knows its id. */
  boost?: { id: number };
  // Stickers and templates
  stickers?: StickerOverlay[]; // Stickers applied to the post
  templateId?: string; // Template used to create the post
  /** Visual frame/style for the feed card (e.g. Polaroid, Neon, Glass, Magazine). */
  templateStyle?: 'default' | 'polaroid' | 'neon' | 'glass' | 'magazine';
  // News ticker banner
  bannerText?: string; // Scrolling news ticker banner text
  // Text-only post styling
  textStyle?: {
    color?: string; // Text color
    size?: 'small' | 'medium' | 'large'; // Text size
    background?: string; // Background gradient or color
    fontFamily?: string; // Optional font family for text-only posts
  };
  /** Text-only card template chosen in the composer. */
  cardStyle?: import('./utils/textCardStyles').TextCardStyleId;
  // Tagged users
  taggedUsers?: string[]; // Array of user handles tagged in the post
  // Video captions
  videoCaptionsEnabled?: boolean; // Whether video captions are enabled
  videoCaptionText?: string; // Caption text to display on video
  // Video subtitles
  subtitlesEnabled?: boolean; // Whether video subtitles are enabled
  subtitleText?: string; // Subtitle text to display on video
};

export type Comment = {
  id: string;
  post_id?: string; // Backend field
  postId: string;
  user_id?: string; // Backend field
  userHandle: string;
  /** Author photo from the comment payload (`user.avatar_url`). */
  avatarUrl?: string;
  text: string;
  text_content?: string; // Backend field
  createdAt: number;
  created_at?: string; // Backend field
  likes: number;
  likes_count?: number; // Backend field
  userLiked: boolean;
  replies?: Comment[];
  parent_id?: string; // Backend field
  parentId?: string; // For nested replies
  replyCount?: number; // Total number of replies
  replies_count?: number; // Backend field
  moderationState?: 'visible' | 'hidden_by_filter';
  moderationReason?: string;
  /** True when this comment or reply was written by the post's author. */
  isCreator?: boolean;
};

export type StoryReaction = {
  id: string;
  userId: string;
  userHandle: string;
  emoji: string;
  createdAt: number;
};

export type StoryReply = {
  id: string;
  userId: string;
  userHandle: string;
  text: string;
  createdAt: number;
};

export type StoryViewerIdentity = {
  userId?: string;
  handle: string;
  username?: string;
  name?: string;
  avatarUrl?: string;
  viewedAt?: number;
};

export type Story = {
  id: string;
  userId: string;
  userHandle: string;
  mediaUrl?: string; // Optional for text-only stories
  mediaType?: 'image' | 'video'; // Optional for text-only stories
  text?: string;
  textColor?: string;
  textSize?: 'small' | 'medium' | 'large';
  textStyle?: {
    color?: string;
    size?: 'small' | 'medium' | 'large';
    background?: string;
  };
  stickers?: StickerOverlay[]; // Stickers/GIFs applied to the story
  taggedUsers?: string[]; // Array of user handles tagged in the story
  taggedUsersPositions?: Array<{ handle: string; x: number; y: number }>; // Positions of tagged users
  createdAt: number;
  expiresAt: number; // Timestamp when story expires (24 hours from creation)
  location?: string;
  venue?: string; // Venue / place name (metadata carousel on story view)
  views: number;
  viewerHandles?: string[]; // Distinct viewer handles for owner insights
  viewers?: StoryViewerIdentity[];
  uniqueViewers?: number;
  hasViewed: boolean;
  reactions: StoryReaction[];
  replies: StoryReply[];
  userReaction?: string; // Current user's reaction emoji
  sharedFromPost?: string; // Original post ID if this story is shared from a post
  sharedFromUser?: string; // Original post author if this story is shared from a post
  /** Still frame for Stories 24 rail / hold screens (shared video posts). */
  videoPosterUrl?: string;
  audience?: 'public' | 'close_friends' | 'only_me';
  /** Viewer already follows this story's author. */
  isFollowing?: boolean;
  /**
   * Link card resolved at story creation (`stories.link_preview`).
   * Prefer this in the viewer so the thumbnail card paints on frame 1.
   */
  linkPreview?: LinkPreview;
};

export type StoryGroup = {
  userId: string;
  userHandle: string;
  avatarUrl?: string;
  name: string;
  stories: Story[];
  /** Viewer already follows this author. */
  isFollowing?: boolean;
};

export type AdAccount = {
  id: string;
  name: string;
  timezone: string; // e.g., "America/New_York", "Europe/London", "Asia/Tokyo"
  dailyBudget: number; // Daily budget in currency units
  currency: string; // e.g., "USD", "EUR", "GBP"
  lastBudgetReset: number; // Epoch timestamp of last budget reset
  createdAt: number; // Epoch timestamp when account was created
};

export type Ad = {
  id: string;
  adAccountId: string;
  advertiserHandle: string; // e.g., "Brand@Dublin"
  title: string;
  description?: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  callToAction?: string; // e.g., "Learn More", "Shop Now"
  linkUrl?: string; // URL to redirect on click
  // Scheduling (epoch timestamps)
  scheduledStart?: number; // Epoch timestamp - when ad should start showing
  scheduledEnd?: number; // Epoch timestamp - when ad should stop showing
  createdAt: number; // Epoch timestamp when ad was created
  // Budget tracking (epoch timestamps)
  dailyBudget: number;
  spentToday: number; // Amount spent today (resets at midnight in ad account timezone)
  lastBudgetReset: number; // Epoch timestamp of last budget reset
  // Stats (all tracked with epoch timestamps)
  stats: {
    impressions: number; // Total impressions
    clicks: number; // Total clicks
    conversions: number; // Total conversions
    spend: number; // Total spend
  };
  // Event timestamps (for attribution)
  events: {
    impressions: number[]; // Array of epoch timestamps when ad was shown
    clicks: number[]; // Array of epoch timestamps when ad was clicked
    conversions: number[]; // Array of epoch timestamps when conversions happened
  };
  // Targeting
  targetLocations?: string[]; // e.g., ["Dublin", "Ireland"]
  targetTags?: string[]; // e.g., ["food", "travel"]
  isActive: boolean;
};

export type CollectionLatestPost = {
  id?: string;
  thumbnailUrl?: string;
  thumbnail_url?: string;
  mediaUrl?: string;
  media_url?: string;
  mediaType?: string;
  media_type?: string;
  text?: string;
  text_content?: string;
  cardStyle?: string;
  card_style?: string;
};

export type Collection = {
  id: string;
  userId: string;
  name: string;
  isPrivate: boolean;
  thumbnailUrl?: string; // Still cover (API also sends cover_url / thumbnail_url)
  coverUrl?: string;
  cover_url?: string;
  thumbnail_url?: string;
  latestPost?: CollectionLatestPost;
  postIds: string[]; // Array of post IDs in this collection
  createdAt: number; // Epoch timestamp when collection was created
  updatedAt: number; // Epoch timestamp when collection was last updated
};

export type TemplateClip = {
  id: string;
  duration: number; // Duration in milliseconds
  startTime?: number; // Start time in the audio track (ms)
  placeholderUrl?: string; // Placeholder video/image URL
  mediaType: 'image' | 'video';
  transition?: 'cut' | 'fade' | 'slide' | 'zoom';
  effects?: Array<{
    type: string;
    intensity?: number;
    duration?: number;
    startTime?: number;
    [key: string]: any;
  }>;
};

export type VideoTemplate = {
  id: string;
  name: string;
  category: string; // e.g., "For You", "Viral Song", "Meme", "AI", "Aesthetic"
  thumbnailUrl: string; // Preview thumbnail
  audioUrl?: string; // Audio track URL
  audioDuration?: number; // Total audio duration in ms
  clips: TemplateClip[]; // Array of clips with timing
  usageCount: number; // Number of videos created with this template
  createdAt: number; // When template was created
  isTrending?: boolean; // Whether template is currently trending
  description?: string; // Template description
};

export type Sticker = {
  id: string;
  name: string;
  category: string; // e.g., "Emoji", "Trending", "Reactions", "Decorative", "Text"
  url?: string; // Image URL for custom stickers
  emoji?: string; // Emoji character for emoji stickers
  isAnimated?: boolean; // Whether sticker is animated
  isTrending?: boolean; // Whether sticker is currently trending
  usageCount?: number; // Number of times sticker has been used
};

export type StickerOverlay = {
  id: string;
  stickerId: string;
  sticker: Sticker;
  x: number; // X position as percentage (0-100)
  y: number; // Y position as percentage (0-100)
  scale: number; // Scale factor (0.5 - 2.0)
  rotation: number; // Rotation in degrees (0-360)
  opacity: number; // Opacity (0-1)
  startTime?: number; // Start time in video (ms) - for video stickers
  endTime?: number; // End time in video (ms) - for video stickers
  textContent?: string; // Text content for text stickers
  textColor?: string; // Text color
  fontSize?: 'small' | 'medium' | 'large'; // Font size
  /** Built-in system font preset for Shorts captions. Optional for older payloads. */
  fontStyle?: 'classic' | 'poster' | 'bubble' | 'editor' | 'mono' | 'italic';
  /** Caption pill behind the text. Optional for older payloads. */
  textBackground?: 'none' | 'solid' | 'translucent';
  /** Caption alignment. Optional for older payloads. */
  textAlign?: 'left' | 'center' | 'right';
  /** Optional Sky Sports-style kicker above the caption headline. */
  captionKicker?: string;
  linkUrl?: string; // URL for link stickers
  linkName?: string; // Display name/description for link stickers
  linkStyle?: 'light' | 'dark' | 'gradient'; // Visual style for link stickers
};

// Video editing types
export type MediaClip = {
  id: string;
  mediaUrl: string;
  type: 'image' | 'video';
  startTime: number; // Position in timeline (seconds)
  duration: number; // Duration in timeline (seconds)
  trimStart: number; // Trim from start (seconds)
  trimEnd: number; // Trim from end (seconds)
  speed: number; // 0.5x, 1x, 2x, etc.
  reverse: boolean;
  filter?: string; // Filter ID
  effects?: string[]; // Effect IDs
  originalDuration?: number; // Original media duration (for videos)
};

export type Transition = {
  id: string;
  fromClipId: string;
  toClipId: string;
  type: 'fade' | 'slide' | 'zoom' | 'none';
  duration: number; // Transition duration in seconds
};

export type EditedMedia = {
  clips: MediaClip[];
  transitions: Transition[];
  totalDuration: number; // Total timeline duration in seconds
};