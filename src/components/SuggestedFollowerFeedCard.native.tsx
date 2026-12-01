import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  LayoutChangeEvent,
} from 'react-native';
import CachedImage from './CachedImage.native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Avatar from './Avatar';
import { getAvatarForHandle } from '../api/users';
import type { Post } from '../types';
import type { SuggestedFollowerSuggestion } from '../utils/suggestedFollowerFeed';
import {
    UEFA_PASSPORT_GRADIENT,
    UEFA_PASSPORT_GRADIENT_LOCATIONS,
} from '../theme/gazetteerAmbientNative';
import Video, { type VideoRef } from 'react-native-video';
import {
    isMockDemoVideoPath,
    mockFeedVideoSource,
} from '../constants/mockFeedVideos.native';
import { androidListSafeVideoProps } from '../utils/androidSafeVideoNative';
import { getFeedScrollBusy, subscribeFeedScrollBusy } from '../utils/feedScrollBusyNative';

type Props = {
  suggestion: SuggestedFollowerSuggestion;
  onFollow: (post: Post) => void | Promise<void>;
  onDismiss: () => void;
  onNotInterested: () => void;
  onOpenProfile: (handle: string) => void;
};

function formatViews(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function looksLikeVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url) || isMockDemoVideoPath(url);
}

/** Muted 1s looping preview — motion so the thumb is clearly a video, not a still. */
function SuggestedThumbPreviewVideo({ url }: { url: string }) {
  const videoRef = React.useRef<VideoRef>(null);
  const [feedScrolling, setFeedScrolling] = React.useState(getFeedScrollBusy());
  React.useEffect(() => subscribeFeedScrollBusy(setFeedScrolling), []);

  return (
    <Video
      ref={videoRef}
      source={mockFeedVideoSource(url)}
      style={styles.thumbImage}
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
        if (currentTime > 1) {
          videoRef.current?.seek(0);
        }
      }}
    />
  );
}

function BusinessPreview({
  preview,
  spotlight = false,
}: {
  preview: SuggestedFollowerSuggestion['previews'][number];
  spotlight?: boolean;
}) {
  const videoUrl = preview.mediaUrl || preview.thumbnailUrl;
  const stillIsImage =
    Boolean(preview.thumbnailUrl) &&
    !looksLikeVideoUrl(preview.thumbnailUrl) &&
    !preview.thumbnailUrl.startsWith('/demo-videos/') &&
    !preview.thumbnailUrl.startsWith('#');
  const needsVideoFrame =
    preview.isVideo &&
    Boolean(videoUrl) &&
    (isMockDemoVideoPath(videoUrl) || looksLikeVideoUrl(videoUrl)) &&
    !stillIsImage;

  return (
    <View style={styles.bizHero}>
      {needsVideoFrame ? (
        <SuggestedThumbPreviewVideo url={videoUrl} />
      ) : stillIsImage ? (
        <CachedImage source={{ uri: preview.thumbnailUrl }} style={styles.thumbImage} resizeMode="cover" />
      ) : (
        <View style={[styles.thumbImage, styles.thumbPlaceholder]} />
      )}
      {spotlight ? (
        <LinearGradient
          colors={['rgba(22,17,43,0)', 'rgba(22,17,43,0.72)']}
          style={styles.bizFade}
          pointerEvents="none"
        />
      ) : null}
      <View style={spotlight ? styles.bizViewsPill : styles.viewsOverlay}>
        <Icon name="play" size={spotlight ? 11 : 10} color={spotlight ? '#F5F3FF' : '#fff'} />
        <Text style={spotlight ? styles.bizViewsText : styles.viewsText}>{formatViews(preview.views)}</Text>
      </View>
    </View>
  );
}

export default function SuggestedFollowerFeedCard({
  suggestion,
  onFollow,
  onNotInterested,
  onOpenProfile,
}: Props) {
  const [followBusy, setFollowBusy] = React.useState(false);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [thumbWidth, setThumbWidth] = React.useState(100);
  const avatar = suggestion.avatarUrl || getAvatarForHandle(suggestion.userHandle);
  const previewCount = suggestion.previews.length;
  const isBusiness =
    suggestion.accountType === 'business' ||
    suggestion.representativePost.userAccountType === 'business';

  const onThumbRowLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    const gap = 8;
    const n = Math.max(1, previewCount);
    setThumbWidth(Math.floor((w - gap * (n - 1)) / n));
  };

  const handleFollow = async () => {
    setFollowBusy(true);
    try {
      await onFollow(suggestion.representativePost);
    } finally {
      setFollowBusy(false);
    }
  };

  const [businessFollowed, setBusinessFollowed] = React.useState(false);

  const toggleBusinessFollow = async () => {
    if (followBusy) return;
    const next = !businessFollowed;
    setBusinessFollowed(next);
    setFollowBusy(true);
    try {
      await onFollow(suggestion.representativePost);
    } catch {
      setBusinessFollowed(!next);
    } finally {
      setFollowBusy(false);
    }
  };

  if (isBusiness) {
    const hero = suggestion.previews[0];
    const openProfile = () => onOpenProfile(suggestion.userHandle);
    return (
      <View style={styles.bizSection}>
        <Text style={styles.bizSectionTitle}>Local businesses you might like</Text>
        <View style={styles.bizCard}>
          <View style={styles.bizCover}>
            <TouchableOpacity
              activeOpacity={0.92}
              onPress={openProfile}
              style={StyleSheet.absoluteFill}
            >
              {hero ? (
                <BusinessPreview preview={hero} spotlight />
              ) : (
                <View style={styles.bizCoverFallback}>
                  <Avatar src={avatar} name={suggestion.displayName} size={72} />
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onNotInterested}
              style={styles.bizDismiss}
              accessibilityLabel="Not interested"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Icon name="close" size={16} color="#F5F3FF" />
            </TouchableOpacity>
          </View>
          <View style={styles.bizIdentity}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={openProfile}
              style={styles.bizIdentityMain}
            >
              <Avatar src={avatar} name={suggestion.displayName} size={38} hideBorder />
              <View style={styles.bizIdentityText}>
                <Text style={styles.bizName} numberOfLines={1}>
                  {suggestion.userHandle}
                </Text>
                <Text style={styles.bizContext} numberOfLines={1}>
                  {`📍 ${suggestion.contextLabel}`}
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { void toggleBusinessFollow(); }}
              disabled={followBusy}
              style={styles.bizFollow}
              accessibilityLabel={businessFollowed ? 'Following' : 'Follow'}
            >
              <Text style={styles.bizFollowText}>
                {businessFollowed ? 'Following' : 'Follow'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <LinearGradient
        colors={[...UEFA_PASSPORT_GRADIENT]}
        locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.content}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => setInfoOpen((v) => !v)} accessibilityLabel="Info">
          <Icon name="information-circle-outline" size={20} color="rgba(232,238,242,0.62)" />
        </TouchableOpacity>

        {infoOpen ? (
          <View style={styles.infoBox}>
            <Text style={styles.infoText}>
              Gazetteer only suggests people who have posted in your area. Clips play muted in the feed, like other
              posts.
            </Text>
          </View>
        ) : null}

        <TouchableOpacity style={styles.profileBlock} onPress={() => onOpenProfile(suggestion.userHandle)}>
          <Avatar src={avatar} name={suggestion.displayName} size="xl" />
          <Text style={styles.handle}>{suggestion.userHandle}</Text>
          <Text style={styles.context}>{suggestion.contextLabel}</Text>
          <View style={styles.badgeRow}>
            <Icon name="business-outline" size={12} color="#FFFFFF" />
            <Text style={styles.badgeText}>Suggested by Gazetteer</Text>
          </View>
        </TouchableOpacity>

        <View
          style={[styles.thumbRow, previewCount === 1 && styles.thumbRowSingle]}
          onLayout={onThumbRowLayout}
        >
          {suggestion.previews.map((preview) => {
            const videoUrl = preview.mediaUrl || preview.thumbnailUrl;
            const stillIsImage =
              Boolean(preview.thumbnailUrl) &&
              !looksLikeVideoUrl(preview.thumbnailUrl) &&
              !preview.thumbnailUrl.startsWith('/demo-videos/') &&
              !preview.thumbnailUrl.startsWith('#');
            const needsVideoFrame =
              preview.isVideo &&
              Boolean(videoUrl) &&
              (isMockDemoVideoPath(videoUrl) || looksLikeVideoUrl(videoUrl)) &&
              !stillIsImage;
            return (
            <TouchableOpacity
              key={preview.postId}
              onPress={() => onOpenProfile(suggestion.userHandle)}
              style={[
                styles.thumb,
                {
                  width: previewCount === 1 ? Math.min(thumbWidth, 140) : thumbWidth,
                },
              ]}
            >
              {needsVideoFrame ? (
                <SuggestedThumbPreviewVideo url={videoUrl} />
              ) : stillIsImage ? (
                <CachedImage
                  source={{ uri: preview.thumbnailUrl }}
                  style={styles.thumbImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={[styles.thumbImage, styles.thumbPlaceholder]} />
              )}
              <View style={styles.viewsOverlay}>
                <Icon name="play" size={10} color="#fff" />
                <Text style={styles.viewsText}>{formatViews(preview.views)}</Text>
              </View>
              {preview.gazetteerMusic ? (
                <View style={styles.musicBadge}>
                  <Text style={styles.musicBadgeText}>♪ Gazetteer</Text>
                </View>
              ) : null}
            </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.secondaryBtn} onPress={onNotInterested}>
            <Text style={styles.secondaryBtnText}>Not interested</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.primaryBtnWrap} onPress={handleFollow} disabled={followBusy}>
            <LinearGradient
              colors={[...UEFA_PASSPORT_GRADIENT]}
              locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {followBusy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>Follow</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 10,
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    backgroundColor: '#000000',
    overflow: 'hidden',
    minHeight: 300,
  },
  bizSection: {
    marginBottom: 8,
  },
  bizSectionTitle: {
    marginHorizontal: 16,
    marginBottom: 10,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bizCard: {
    marginHorizontal: 16,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#16112B',
    borderWidth: 1,
    borderColor: 'rgba(216, 180, 254, 0.18)',
  },
  bizCover: {
    height: 320,
    backgroundColor: '#1E1344',
    overflow: 'hidden',
  },
  bizCoverFallback: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E1344',
  },
  bizFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 78,
  },
  bizDismiss: {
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
  bizViewsPill: {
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
  bizViewsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F5F3FF',
  },
  bizHero: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
    backgroundColor: '#1E1344',
  },
  bizIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: '#16112B',
  },
  bizIdentityMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bizIdentityText: {
    flex: 1,
  },
  bizName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#F5F3FF',
  },
  bizContext: {
    marginTop: 2,
    fontSize: 12,
    color: '#C4B5FD',
  },
  bizFollow: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  bizFollowText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
    minHeight: 300,
  },
  iconBtn: {
    position: 'absolute',
    top: 8,
    left: 8,
    zIndex: 10,
    padding: 6,
  },
  infoBox: {
    marginTop: 36,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    padding: 10,
  },
  infoText: {
    fontSize: 11,
    color: 'rgba(232,238,242,0.78)',
    lineHeight: 16,
  },
  profileBlock: {
    alignItems: 'center',
    marginTop: 32,
    marginBottom: 12,
  },
  handle: {
    marginTop: 10,
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  context: {
    marginTop: 4,
    fontSize: 12,
    color: 'rgba(232,238,242,0.62)',
    textAlign: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  badgeText: {
    fontSize: 10,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  thumbRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  thumbRowSingle: {
    justifyContent: 'center',
  },
  thumb: {
    aspectRatio: 3 / 4,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbPlaceholder: {
    backgroundColor: '#121212',
  },
  viewsOverlay: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  viewsText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#fff',
  },
  musicBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(35, 16, 79, 0.92)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  musicBadgeText: {
    fontSize: 8,
    fontWeight: '700',
    color: '#fff',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#E5E7EB',
    fontSize: 14,
    fontWeight: '600',
  },
  primaryBtnWrap: {
    flex: 1,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});
