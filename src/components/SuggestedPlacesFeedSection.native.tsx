import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import {
  UEFA_PASSPORT_GRADIENT,
  UEFA_PASSPORT_GRADIENT_LOCATIONS,
} from '../theme/gazetteerAmbientNative';
import Avatar from './Avatar.native';
import { getAvatarForHandle } from '../api/users';
import type { Post } from '../types';
import {
  emitSuggestedPlacesAnalytics,
  primarySuggestionLocation,
  reasonExplanation,
  suggestedAuthorKey,
  type PlaceMatchedPost,
} from '../utils/suggestedPlaces';
import AsyncStorage from '@react-native-async-storage/async-storage';

function normalizeHandleKey(v: string) {
  return String(v || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase();
}

export type SuggestedPlacesFeedSectionProps = {
  bundleKey: string;
  suggestions: PlaceMatchedPost[];
  viewerHandle?: string | null;
  includePosterLocale: boolean;
  onFollowPost?: (post: Post) => void | Promise<void>;
  onOpenProfile: (handle: string) => void;
  onScrollToPost?: (postId: string) => void;
  onAdjust?: () => void;
};

export default function SuggestedPlacesFeedSection({
  bundleKey,
  suggestions,
  viewerHandle = null,
  includePosterLocale,
  onFollowPost,
  onOpenProfile,
  onScrollToPost,
  onAdjust,
}: SuggestedPlacesFeedSectionProps) {
  const [followBusyId, setFollowBusyId] = React.useState<string | null>(null);
  const [followedAuthorKeys, setFollowedAuthorKeys] = React.useState<Set<string>>(new Set());
  const [hiddenAuthorKeys, setHiddenAuthorKeys] = React.useState<Set<string>>(new Set());
  const [expandedWhyAuthorKey, setExpandedWhyAuthorKey] = React.useState<string | null>(null);
  const [lastHidden, setLastHidden] = React.useState<{
    authorKey: string;
    matchedPlace: string;
  } | null>(null);

  const persistPlaceFeedback = React.useCallback(async (storageKey: string, place: string) => {
    try {
      const raw = await AsyncStorage.getItem(storageKey);
      const current = raw ? (JSON.parse(raw) as string[]) : [];
      const next = [...new Set([...current, place.trim()])].slice(0, 40);
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const removePlaceFeedback = React.useCallback(async (storageKey: string, place: string) => {
    try {
      const raw = await AsyncStorage.getItem(storageKey);
      const current = raw ? (JSON.parse(raw) as string[]) : [];
      const target = place.trim().toLowerCase();
      const next = current.filter((p) => String(p).trim().toLowerCase() !== target);
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const visibleSuggestions = React.useMemo(() => {
    const seenAuthors = new Set<string>();
    const out: PlaceMatchedPost[] = [];
    for (const row of suggestions) {
      const authorKey = suggestedAuthorKey(row.post);
      if (!authorKey || authorKey === 'handle:') continue;
      if (seenAuthors.has(authorKey) || hiddenAuthorKeys.has(authorKey)) continue;
      if (row.post.isFollowing && !followedAuthorKeys.has(authorKey)) continue;
      if (
        viewerHandle &&
        normalizeHandleKey(row.post.userHandle) === normalizeHandleKey(viewerHandle)
      ) {
        continue;
      }
      seenAuthors.add(authorKey);
      out.push({
        ...row,
        matchedPlace: primarySuggestionLocation(row.post, row.matchedPlace),
      });
    }
    return out;
  }, [suggestions, hiddenAuthorKeys, viewerHandle, followedAuthorKeys]);

  React.useEffect(() => {
    emitSuggestedPlacesAnalytics({
      action: 'strip_view',
      bundleKey,
      suggestionCount: suggestions.length,
      includePosterRegionalNational: includePosterLocale,
    });
  }, [bundleKey, suggestions.length, includePosterLocale]);

  if (!visibleSuggestions.length) return null;

  return (
    <View style={styles.section} accessibilityLabel="Suggested posts based on your places">
      <LinearGradient
        colors={[...UEFA_PASSPORT_GRADIENT]}
        locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Users from places you like</Text>
          <Text style={styles.subtitle}>Based on newsfeeds you’ve visited.</Text>
        </View>
        {onAdjust ? (
          <TouchableOpacity style={styles.adjustBtn} onPress={onAdjust} accessibilityLabel="Adjust location suggestions">
            <Icon name="options-outline" size={14} color="rgba(255,255,255,0.85)" />
            <Text style={styles.adjustText}>Adjust</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {visibleSuggestions.map(({ post, matchedPlace, reason, confidence }) => {
          const authorKey = suggestedAuthorKey(post);
          const avatar = getAvatarForHandle(post.userHandle);
          const isOwn =
            !!viewerHandle && normalizeHandleKey(post.userHandle) === normalizeHandleKey(viewerHandle);
          const following = !!post.isFollowing || followedAuthorKeys.has(authorKey);
          const busy = followBusyId === authorKey;
          const whyOpen = expandedWhyAuthorKey === authorKey;

          const onFollowClick = async () => {
            if (!onFollowPost || isOwn) return;
            const nextFollowing = !following;
            setFollowedAuthorKeys((prev) => {
              const next = new Set(prev);
              if (nextFollowing) next.add(authorKey);
              else next.delete(authorKey);
              return next;
            });
            setFollowBusyId(authorKey);
            try {
              await onFollowPost(post);
            } catch {
              setFollowedAuthorKeys((prev) => {
                const next = new Set(prev);
                if (nextFollowing) next.delete(authorKey);
                else next.add(authorKey);
                return next;
              });
            } finally {
              setFollowBusyId((cur) => (cur === authorKey ? null : cur));
            }
          };

          return (
            <View key={authorKey} style={styles.card}>
              <TouchableOpacity onPress={() => onOpenProfile(post.userHandle)} activeOpacity={0.85}>
                <View style={styles.avatarWrap}>
                  <Avatar src={avatar} name={post.userHandle} size={94} />
                </View>
                <Text style={styles.handle} numberOfLines={1}>
                  {post.userHandle}
                </Text>
                <Text style={styles.place} numberOfLines={1}>
                  {matchedPlace}
                </Text>
                <Text style={styles.suggestedLabel}>Suggested for you</Text>
              </TouchableOpacity>

              {!isOwn && onFollowPost ? (
                <TouchableOpacity
                  style={styles.actionBtn}
                  disabled={busy}
                  onPress={() => void onFollowClick()}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#000000" />
                  ) : (
                    <Text style={styles.actionBtnText}>
                      {following ? 'Following' : 'Follow'}
                    </Text>
                  )}
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={() => {
                    emitSuggestedPlacesAnalytics({
                      action: 'jump_to_post',
                      postId: String(post.id),
                      matchedPlace,
                      reason,
                      bundleKey,
                    });
                    onScrollToPost?.(String(post.id));
                  }}
                >
                  <Text style={styles.actionBtnText}>Open</Text>
                </TouchableOpacity>
              )}

              <View style={styles.metaRow}>
                <TouchableOpacity
                  style={styles.metaBtn}
                  onPress={() =>
                    setExpandedWhyAuthorKey((cur) => (cur === authorKey ? null : authorKey))
                  }
                >
                  <Icon name="information-circle-outline" size={12} color="rgba(255,255,255,0.75)" />
                  <Text style={styles.metaBtnText}>Why this?</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setHiddenAuthorKeys((prev) => new Set([...prev, authorKey]));
                    void persistPlaceFeedback('clips:suggestedPlacesDislikedPlaces', matchedPlace);
                    setLastHidden({ authorKey, matchedPlace });
                    emitSuggestedPlacesAnalytics({
                      action: 'not_interested_post',
                      postId: String(post.id),
                      matchedPlace,
                      reason,
                      bundleKey,
                    });
                  }}
                >
                  <Text style={styles.notInterested}>Not interested</Text>
                </TouchableOpacity>
              </View>
              {whyOpen ? (
                <Text style={styles.whyText}>{reasonExplanation(reason, matchedPlace, confidence)}</Text>
              ) : null}
            </View>
          );
        })}
      </ScrollView>

      {lastHidden ? (
        <View style={styles.undoRow}>
          <Text style={styles.undoLabel} numberOfLines={1}>
            Hidden suggestions like {lastHidden.matchedPlace}
          </Text>
          <TouchableOpacity
            style={styles.undoBtn}
            onPress={() => {
              setHiddenAuthorKeys((prev) => {
                const next = new Set(prev);
                next.delete(lastHidden.authorKey);
                return next;
              });
              void removePlaceFeedback('clips:suggestedPlacesDislikedPlaces', lastHidden.matchedPlace);
              setLastHidden(null);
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
    marginHorizontal: 12,
    marginBottom: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    backgroundColor: '#000000',
    overflow: 'hidden',
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subtitle: {
    marginTop: 4,
    fontSize: 11,
    color: '#8e8e8e',
    lineHeight: 16,
  },
  adjustBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#363636',
    backgroundColor: 'rgba(255,255,255,0.05)',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  adjustText: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.85)',
  },
  strip: {
    gap: 10,
    paddingBottom: 4,
  },
  card: {
    width: 165,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    backgroundColor: '#000000',
    padding: 10,
  },
  avatarWrap: {
    alignItems: 'center',
    marginBottom: 10,
  },
  handle: {
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  place: {
    marginTop: 2,
    textAlign: 'center',
    fontSize: 12,
    color: '#8e8e8e',
  },
  suggestedLabel: {
    marginTop: 2,
    textAlign: 'center',
    fontSize: 11,
    color: '#8e8e8e',
  },
  actionBtn: {
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    paddingVertical: 8,
    alignItems: 'center',
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#000000',
  },
  metaRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaBtnText: {
    fontSize: 10,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.75)',
  },
  notInterested: {
    fontSize: 10,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.55)',
  },
  whyText: {
    marginTop: 4,
    fontSize: 10,
    lineHeight: 14,
    color: '#b8b8b8',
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
    flex: 1,
    fontSize: 11,
    color: '#bdbdbd',
    marginRight: 8,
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
