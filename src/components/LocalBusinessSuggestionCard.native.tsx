import React from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Video, { type VideoRef } from 'react-native-video';
import Avatar from './Avatar.native';
import { resolveAvatarForUser } from '../api/users';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import type { Post } from '../types';
import { emitSuggestedPlacesAnalytics } from '../utils/suggestedPlaces';
import { activityContextLabel, featuredPreviewFromPost } from '../utils/suggestedFollowerFeed';
import {
  isMockDemoVideoPath,
  mockFeedVideoSource,
} from '../constants/mockFeedVideos.native';
import { androidListSafeVideoProps } from '../utils/androidSafeVideoNative';
import { getFeedScrollBusy, subscribeFeedScrollBusy } from '../utils/feedScrollBusyNative';

type Props = {
  posts: Post[];
  userLocal?: string;
  useMockBusinesses?: boolean;
  pinnedPaidPostId?: string;
  viewerHandle?: string | null;
  viewerRegional?: string | null;
  onFollowPost?: (post: Post) => void | Promise<void>;
  onHideBusiness?: (businessKey: string) => void;
  onUnhideBusiness?: (businessKey: string) => void;
  onLikeBusiness?: (businessKey: string) => void;
  onOpenProfile: (handle: string) => void;
  onScrollToPost?: (postId: string) => void;
  onStripShown?: () => void;
};

type BusinessCardModel = {
  id: string;
  name: string;
  subtitle: string;
  avatarSrc?: string;
  handle?: string;
  postId?: string;
  post?: Post;
  isFollowing?: boolean;
  isOwn?: boolean;
  canViewProfile?: boolean;
};

function normalizeHandle(v: string | null | undefined): string {
  return String(v || '').replace(/^@/, '').trim().toLowerCase();
}

function looksLikeVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url) || isMockDemoVideoPath(url);
}

function formatViews(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function MutedPreviewVideo({ url }: { url: string }) {
  const videoRef = React.useRef<VideoRef>(null);
  const [feedScrolling, setFeedScrolling] = React.useState(getFeedScrollBusy());
  React.useEffect(() => subscribeFeedScrollBusy(setFeedScrolling), []);

  return (
    <Video
      ref={videoRef}
      source={mockFeedVideoSource(url)}
      style={styles.coverFill}
      resizeMode="cover"
      paused={feedScrolling}
      muted
      repeat
      controls={false}
      playInBackground={false}
      playWhenInactive={false}
      ignoreSilentSwitch="obey"
      {...androidListSafeVideoProps()}
      pointerEvents="none"
      onProgress={({ currentTime }) => {
        if (currentTime > 1) videoRef.current?.seek(0);
      }}
    />
  );
}

function FeaturedCover({
  post,
  avatarSrc,
  name,
}: {
  post?: Post;
  avatarSrc?: string;
  name: string;
}) {
  const [stillFailed, setStillFailed] = React.useState(false);
  const preview = post ? featuredPreviewFromPost(post) : null;
  const videoUrl = preview?.mediaUrl || preview?.thumbnailUrl || '';
  const stillIsImage =
    Boolean(preview?.thumbnailUrl) &&
    !looksLikeVideoUrl(preview!.thumbnailUrl) &&
    !preview!.thumbnailUrl.startsWith('/demo-videos/') &&
    !preview!.thumbnailUrl.startsWith('#');
  const needsVideo =
    Boolean(preview?.isVideo) &&
    Boolean(videoUrl) &&
    (isMockDemoVideoPath(videoUrl) || looksLikeVideoUrl(videoUrl));
  const stillUri = stillIsImage ? resolvePublicMediaUrl(preview!.thumbnailUrl) || preview!.thumbnailUrl : '';

  const badge =
    preview && (needsVideo || (stillIsImage && !stillFailed && stillUri)) ? (
      <View style={styles.viewsBadge}>
        <Icon name="play" size={11} color="#F5F3FF" />
        <Text style={styles.viewsBadgeText}>{formatViews(preview.views)}</Text>
      </View>
    ) : null;

  const frame = (media: React.ReactNode) => (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {media}
      <LinearGradient
        colors={['rgba(22,17,43,0)', 'rgba(22,17,43,0.72)']}
        style={styles.coverFade}
        pointerEvents="none"
      />
      {badge}
    </View>
  );

  if (needsVideo) {
    const playable = isMockDemoVideoPath(videoUrl) ? videoUrl : resolvePublicMediaUrl(videoUrl) || videoUrl;
    return frame(<MutedPreviewVideo url={playable} />);
  }
  if (stillIsImage && !stillFailed && stillUri) {
    return frame(
      <Image
        source={{ uri: stillUri }}
        style={styles.cover}
        resizeMode="cover"
        onError={() => setStillFailed(true)}
      />,
    );
  }
  return frame(
    <View style={styles.coverFallback}>
      <Avatar src={avatarSrc} name={name} size={72} />
    </View>,
  );
}

function SpotlightBusinessCard({
  card,
  cardWidth,
  isSponsored,
  onOpen,
  onHide,
  onFollow,
}: {
  card: BusinessCardModel;
  cardWidth: number;
  isSponsored: boolean;
  onOpen: () => void;
  onHide?: () => void;
  onFollow?: (post: Post) => void | Promise<void>;
}) {
  const [followed, setFollowed] = React.useState(Boolean(card.isFollowing));
  const [followBusy, setFollowBusy] = React.useState(false);
  const handleLabel = card.handle || card.name;
  const placeLabel = isSponsored ? 'Sponsored' : card.subtitle;

  const toggleFollow = async () => {
    if (followBusy || !card.post || !onFollow) return;
    const next = !followed;
    setFollowed(next);
    setFollowBusy(true);
    try {
      await onFollow(card.post);
    } catch {
      setFollowed(!next);
    } finally {
      setFollowBusy(false);
    }
  };

  return (
    <View style={[styles.card, { width: cardWidth }]}>
      <View style={styles.coverTap}>
        <TouchableOpacity
          onPress={onOpen}
          disabled={!card.canViewProfile}
          style={StyleSheet.absoluteFill}
          activeOpacity={0.9}
        >
          <FeaturedCover post={card.post} avatarSrc={card.avatarSrc} name={card.name} />
        </TouchableOpacity>
        {!card.isOwn && card.handle && onHide ? (
          <TouchableOpacity
            style={styles.dismiss}
            onPress={onHide}
            accessibilityLabel="Dismiss"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name="close" size={16} color="#F5F3FF" />
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.identity}>
        <TouchableOpacity
          onPress={onOpen}
          disabled={!card.canViewProfile}
          style={styles.identityMain}
          activeOpacity={0.85}
        >
          <Avatar src={card.avatarSrc} name={card.name} size={38} hideBorder />
          <View style={styles.identityText}>
            <Text style={styles.cardName} numberOfLines={1}>
              {handleLabel}
            </Text>
            <Text style={styles.cardSubtitle} numberOfLines={1}>
              {isSponsored ? placeLabel : `📍 ${placeLabel}`}
            </Text>
          </View>
        </TouchableOpacity>
        {card.post && onFollow ? (
          <TouchableOpacity
            onPress={() => { void toggleFollow(); }}
            disabled={followBusy}
            style={styles.followPill}
            accessibilityLabel={followed ? 'Following' : 'Follow'}
          >
            <Text style={styles.followPillText}>
              {followed ? 'Following' : 'Follow'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

function mockBusinessAvatar(name: string): string {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0d1318&color=8ab4ff&rounded=true&bold=true&size=256&format=png`;
}

export default function LocalBusinessSuggestionCard({
  posts,
  userLocal,
  useMockBusinesses = false,
  pinnedPaidPostId,
  viewerHandle = null,
  viewerRegional = null,
  onFollowPost,
  onHideBusiness,
  onUnhideBusiness,
  onLikeBusiness: _onLikeBusiness,
  onOpenProfile,
  onScrollToPost,
  onStripShown,
}: Props) {
  const [locallyHiddenBusinesses, setLocallyHiddenBusinesses] = React.useState<Set<string>>(new Set());
  const [lastHiddenBusiness, setLastHiddenBusiness] = React.useState<string | null>(null);
  const seenImpressionsRef = React.useRef<Set<string>>(new Set());
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.max(280, screenWidth - 32);

  React.useEffect(() => {
    onStripShown?.();
  }, [onStripShown]);

  const fallbackLocal = userLocal || 'your area';

  const mockBusinesses: BusinessCardModel[] = React.useMemo(
    () => [
      { id: 'mock-biz-1', name: `${fallbackLocal} Coffee Co`, subtitle: `Suggested in ${fallbackLocal}` },
      { id: 'mock-biz-2', name: `${fallbackLocal} Fitness Hub`, subtitle: `Suggested in ${fallbackLocal}` },
      { id: 'mock-biz-3', name: `${fallbackLocal} Hair Studio`, subtitle: `Suggested in ${fallbackLocal}` },
      { id: 'mock-biz-4', name: `${fallbackLocal} Pizza Kitchen`, subtitle: `Suggested in ${fallbackLocal}` },
    ],
    [fallbackLocal],
  );

  const businessCards: BusinessCardModel[] = React.useMemo(() => {
    if (!posts.length) return [];

    const isBusinessAuthor = (post: Post) => post.userAccountType === 'business';

    if (useMockBusinesses) {
      const viewer = normalizeHandle(viewerHandle);
      const businessSources = posts.filter((post) => {
        const handle = normalizeHandle(post.userHandle);
        if (!handle || handle === viewer) return false;
        return isBusinessAuthor(post);
      });
      return mockBusinesses.map((mock, idx) => {
        const source = businessSources.length > 0 ? businessSources[idx % businessSources.length] : undefined;
        return {
          ...mock,
          avatarSrc: mockBusinessAvatar(mock.name),
          handle: source?.userHandle,
          postId: source ? String(source.id) : undefined,
          post: source,
          isFollowing: false,
          isOwn: false,
          canViewProfile: Boolean(source?.userHandle),
        };
      });
    }
    const bestByHandle = new Map<string, Post>();
    for (const post of posts.filter(isBusinessAuthor)) {
      const key = normalizeHandle(post.userHandle);
      if (!key) continue;
      const current = bestByHandle.get(key);
      if (!current) {
        bestByHandle.set(key, post);
        continue;
      }
      const nextHasMedia = Boolean(featuredPreviewFromPost(post));
      const currentHasMedia = Boolean(featuredPreviewFromPost(current));
      const nextViews = post.stats?.views ?? 0;
      const currentViews = current.stats?.views ?? 0;
      if ((nextHasMedia && !currentHasMedia) || (nextHasMedia === currentHasMedia && nextViews > currentViews)) {
        bestByHandle.set(key, post);
      }
    }
    return [...bestByHandle.values()]
      .slice(0, 8)
      .map((post) => {
        const own = normalizeHandle(post.userHandle) === normalizeHandle(viewerHandle);
        return {
          id: String(post.id),
          name: post.venue || post.landmark || post.userHandle,
          subtitle: activityContextLabel({ local: userLocal, regional: viewerRegional || undefined }, post),
          avatarSrc: resolveAvatarForUser(post.userHandle, post),
          handle: post.userHandle,
          postId: String(post.id),
          post,
          isFollowing: post.isFollowing,
          isOwn: own,
          canViewProfile: Boolean(post.userHandle) && !own,
        };
      });
  }, [useMockBusinesses, mockBusinesses, posts, userLocal, viewerHandle, viewerRegional]);

  const visibleBusinessCards = React.useMemo(
    () =>
      businessCards.filter((card) => {
        if (!card.canViewProfile) return false;
        const key = normalizeHandle(card.handle);
        return !key || !locallyHiddenBusinesses.has(key);
      }),
    [businessCards, locallyHiddenBusinesses],
  );

  React.useEffect(() => {
    if (!posts.length) return;
    for (const card of visibleBusinessCards) {
      if (seenImpressionsRef.current.has(card.id)) continue;
      seenImpressionsRef.current.add(card.id);
      const isSponsored = Boolean(pinnedPaidPostId && card.postId && card.postId === pinnedPaidPostId);
      emitSuggestedPlacesAnalytics({
        action: 'business_card_impression',
        businessKey: card.id,
        postId: card.postId,
      });
      if (isSponsored && card.postId) {
        emitSuggestedPlacesAnalytics({
          action: 'business_card_sponsored_impression',
          businessKey: card.id,
          postId: card.postId,
        });
      }
    }
  }, [visibleBusinessCards, pinnedPaidPostId, posts.length]);

  if (!posts.length) {
    return (
      <View style={styles.section}>
        <Text style={styles.title}>Local businesses you might like</Text>
        <Text style={styles.emptyText}>No strong local business matches yet. Check back soon.</Text>
      </View>
    );
  }

  const openCard = (card: BusinessCardModel) => {
    if (!card.canViewProfile) return;
    emitSuggestedPlacesAnalytics({
      action: 'business_card_profile_open',
      businessKey: card.id,
      postId: card.postId,
    });
    if (card.handle) {
      onOpenProfile(card.handle);
    } else if (card.postId) {
      onScrollToPost?.(card.postId);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Local businesses you might like</Text>

      {visibleBusinessCards.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyCardText}>No business profiles available right now.</Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {visibleBusinessCards.map((card) => {
            const isSponsored = Boolean(pinnedPaidPostId && card.postId && card.postId === pinnedPaidPostId);
            return (
              <SpotlightBusinessCard
                key={card.id}
                card={card}
                cardWidth={cardWidth}
                isSponsored={isSponsored}
                onOpen={() => openCard(card)}
                onFollow={onFollowPost}
                onHide={
                  !card.isOwn && card.handle && onHideBusiness
                    ? () => {
                        const key = normalizeHandle(card.handle);
                        if (!key) return;
                        emitSuggestedPlacesAnalytics({
                          action: 'business_card_hide',
                          businessKey: key,
                          postId: card.postId,
                        });
                        setLocallyHiddenBusinesses((prev) => new Set([...prev, key]));
                        setLastHiddenBusiness(key);
                        onHideBusiness(key);
                      }
                    : undefined
                }
              />
            );
          })}
        </ScrollView>
      )}

      {lastHiddenBusiness ? (
        <View style={styles.undoRow}>
          <Text style={styles.undoLabel}>Business hidden</Text>
          <TouchableOpacity
            style={styles.undoBtn}
            onPress={() => {
              const key = lastHiddenBusiness;
              setLocallyHiddenBusinesses((prev) => {
                const next = new Set(prev);
                next.delete(key);
                return next;
              });
              emitSuggestedPlacesAnalytics({
                action: 'business_card_undo_hide',
                businessKey: key,
              });
              onUnhideBusiness?.(key);
              setLastHiddenBusiness(null);
            }}
          >
            <Text style={styles.undoBtnText}>Undo</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: 8,
    backgroundColor: 'transparent',
  },
  title: {
    marginHorizontal: 16,
    marginBottom: 10,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  emptyText: {
    marginTop: 8,
    fontSize: 12,
    color: '#8e8e8e',
  },
  emptyCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  emptyCardText: {
    fontSize: 12,
    color: '#bdbdbd',
  },
  strip: {
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  card: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#16112B',
    borderWidth: 1,
    borderColor: 'rgba(216, 180, 254, 0.18)',
  },
  coverTap: {
    height: 320,
    backgroundColor: '#1E1344',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
  },
  coverFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 78,
  },
  cover: {
    ...StyleSheet.absoluteFillObject,
  },
  coverFill: {
    width: '100%',
    height: '100%',
  },
  viewsBadge: {
    position: 'absolute',
    left: 10,
    bottom: 12,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(22,17,43,0.46)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.38)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  viewsBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F5F3FF',
  },
  coverFallback: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  dismiss: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 3,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.38)',
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: '#16112B',
  },
  identityMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  identityText: {
    flex: 1,
  },
  cardName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#F5F3FF',
  },
  cardSubtitle: {
    marginTop: 2,
    fontSize: 12,
    color: '#C4B5FD',
  },
  followPill: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  followPillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  undoRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#363636',
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  undoLabel: {
    fontSize: 11,
    color: '#bdbdbd',
  },
  undoBtn: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#4c4c4c',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  undoBtnText: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.9)',
  },
});
