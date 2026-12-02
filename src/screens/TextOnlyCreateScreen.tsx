import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Avatar from '../components/Avatar.native';
import VerifiedBadge from '../components/VerifiedBadge.native';
import PlaceAutocompleteField from '../components/PlaceAutocompleteField.native';
import type { LocationSuggestion } from '../api/locations';
import { composerPlaceFieldsFromSuggestion } from '../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../utils/pickPlaceFeedScope';
import { TEXT_POST_BODY_MAX_LENGTH } from '../constants';
import { consumeDraftAfterPublish, saveOrUpdateDraft } from '../api/drafts.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import {
  failedToSaveSheet,
  nothingToSaveSheet,
  savedToDraftsSheet,
  type DraftSaveSheetState,
} from '../utils/draftSaveSheetNative';
import { unifiedSearch } from '../api/search';
import { useAuth } from '../context/Auth';
import { navigateMainTab } from '../navigation/mainTabs';
import { TEXT_ONLY_CANVAS_BG, TEXT_ONLY_FEED_TEMPLATES, TEXT_STORY_TEMPLATES, type TextStoryTemplate } from '../textStoryTemplates';
import { TEXT_CARD_STYLE_OPTIONS, TEXT_CARD_STYLES, type TextCardStyleId } from '../utils/textCardStyles';
import { publishTextStory24 } from '../utils/publishStoryNative';
import { gradientColorsFromCss } from '../utils/storyTextStyleNative';
import { hapticLight, hapticSuccess } from '../utils/hapticsNative';
import { addPendingFeedUpload } from '../utils/pendingFeedUploadNative';
import { startBackgroundFeedUpload } from '../utils/runBackgroundFeedUploadNative';
import { showUploadOverlayNative } from '../utils/uploadOverlayNative';
import SchedulePostSheet, { formatScheduleWhen } from '../components/SchedulePostSheet.native';
import { ox } from '../constants/nativeOpticalScale';
import ComposerLinkPreview from '../components/ComposerLinkPreview.native';
import Clipboard from '@react-native-clipboard/clipboard';
import { normalizeHttpUrl } from '../utils/linkPreview';
import { resolveVerifiedAccountType } from '../utils/verifiedBadge';

type TagUser = { handle: string; displayName?: string; avatarUrl?: string };

function TemplateComposerBackground({
  template,
  children,
}: {
  template?: TextStoryTemplate;
  children: React.ReactNode;
}) {
  const background = template?.background || TEXT_ONLY_CANVAS_BG;
  const colors = gradientColorsFromCss(background);
  const isGradient = background.includes('gradient');
  if (isGradient && colors.length >= 2) {
    return (
      <LinearGradient colors={colors} style={styles.composerSurface}>
        {children}
      </LinearGradient>
    );
  }
  return (
        <View style={[styles.composerSurface, { backgroundColor: colors[0] || TEXT_ONLY_CANVAS_BG }]}>
      {children}
    </View>
  );
}

function TextCardComposerBackground({
  styleId,
  children,
}: {
  styleId: TextCardStyleId;
  children: React.ReactNode;
}) {
  const spec = TEXT_CARD_STYLES[styleId];
  if (spec.colors.length >= 2) {
    return (
      <LinearGradient colors={spec.colors} style={styles.composerSurface}>
        {children}
      </LinearGradient>
    );
  }
  return (
    <View
      style={[
        styles.composerSurface,
        styles.charcoalSurface,
        { backgroundColor: spec.colors[0] },
      ]}
    >
      {children}
    </View>
  );
}

export default function TextOnlyCreateScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const isLinkPost = !!route.params?.linkPost;
  const isStory24 = !!route.params?.story24 || isLinkPost;

  const [text, setText] = useState(String(route.params?.text || route.params?.textBody || ''));
  const [locationText, setLocationText] = useState(String(route.params?.location || ''));
  const [venueText, setVenueText] = useState(String(route.params?.venue || ''));
  const [landmarkText, setLandmarkText] = useState(String(route.params?.landmark || ''));
  const [taggedUsers, setTaggedUsers] = useState<string[]>(
    Array.isArray(route.params?.taggedUsers)
      ? route.params.taggedUsers.map((h: string) => String(h).replace(/^@+/, ''))
      : [],
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    route.params?.textTemplateId || route.params?.templateId || null,
  );
  const [textCardStyle, setTextCardStyle] = useState<TextCardStyleId>('solid-black');
  const [showLocationSheet, setShowLocationSheet] = useState(false);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showTemplateCue, setShowTemplateCue] = useState(false);
  const cueScale = useSharedValue(0.6);
  const cueOpacity = useSharedValue(0);
  const cueTranslateY = useSharedValue(6);
  const [tagSearchQuery, setTagSearchQuery] = useState('');
  const [tagSearchUsers, setTagSearchUsers] = useState<TagUser[]>([]);
  const [tagSearchLoading, setTagSearchLoading] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftAlert, setDraftAlert] = useState<DraftSaveSheetState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [attachedLinkUrl, setAttachedLinkUrl] = useState<string | null>(() => {
    const initial = typeof route.params?.linkUrl === 'string' ? normalizeHttpUrl(route.params.linkUrl) : null;
    return initial;
  });
  const [showLinkSheet, setShowLinkSheet] = useState(false);
  const [linkDraft, setLinkDraft] = useState(attachedLinkUrl || '');
  const [linkDraftError, setLinkDraftError] = useState<string | null>(null);

  const activeTemplate = useMemo(
    () => (selectedTemplateId ? TEXT_STORY_TEMPLATES.find((t) => t.id === selectedTemplateId) : undefined),
    [selectedTemplateId],
  );

  const draftResumeKey = route.params?.draftResumeKey as string | undefined;
  useEffect(() => {
    if (!route.params?.fromDraft && !draftResumeKey) return;
    if (route.params?.text != null) setText(String(route.params.text));
    if (route.params?.location != null) setLocationText(String(route.params.location));
    if (route.params?.venue != null) setVenueText(String(route.params.venue));
    if (route.params?.landmark != null) setLandmarkText(String(route.params.landmark));
    if (Array.isArray(route.params?.taggedUsers)) {
      setTaggedUsers(route.params.taggedUsers.map((handle: string) => String(handle).replace(/^@+/, '')));
    }
    if (route.params?.textTemplateId || route.params?.templateId) {
      setSelectedTemplateId(route.params.textTemplateId || route.params.templateId || null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftResumeKey]);

  useEffect(() => {
    const appears = setTimeout(() => setShowTemplateCue(true), 500);
    const hides = setTimeout(() => setShowTemplateCue(false), 4300);
    return () => {
      clearTimeout(appears);
      clearTimeout(hides);
    };
  }, []);

  useEffect(() => {
    if (!showTemplateCue) return;
    cueScale.value = 0.6;
    cueOpacity.value = 0;
    cueTranslateY.value = 6;
    cueScale.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
    cueOpacity.value = withTiming(1, { duration: 420 });
    cueTranslateY.value = withTiming(0, { duration: 420, easing: Easing.out(Easing.cubic) });

    const burstTimer = setTimeout(() => {
      cueScale.value = withTiming(1.35, { duration: 220, easing: Easing.out(Easing.quad) });
      cueOpacity.value = withTiming(0, { duration: 220 });
      cueTranslateY.value = withTiming(-4, { duration: 220 });
    }, 2900);

    return () => clearTimeout(burstTimer);
  }, [showTemplateCue, cueOpacity, cueScale, cueTranslateY]);

  const templateCueStyle = useAnimatedStyle(() => ({
    opacity: cueOpacity.value,
    transform: [
      { translateY: cueTranslateY.value },
      { scale: cueScale.value },
    ],
  }));

  useEffect(() => {
    if (!showLocationSheet) return;
    const q = tagSearchQuery.trim().replace(/^@/, '');
    if (!q) {
      setTagSearchUsers([]);
      setTagSearchLoading(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setTagSearchLoading(true);
      try {
        const result = await unifiedSearch({ q, types: 'users', usersLimit: 20 });
        const items = ((result as any)?.sections?.users?.items || []) as any[];
        const queryLower = q.toLowerCase();
        const mapped = items
          .map((u) => ({
            handle: String(u?.handle || '').trim(),
            displayName: String(u?.display_name || u?.displayName || u?.handle || '').trim() || undefined,
            avatarUrl: u?.avatar_url || u?.avatarUrl,
          }))
          .filter((u) => u.handle)
          .filter((u) => {
            const handleLower = u.handle.toLowerCase();
            const nameLower = (u.displayName || '').toLowerCase();
            return handleLower.includes(queryLower) || nameLower.includes(queryLower);
          })
          .slice(0, 20);
        if (!cancelled) setTagSearchUsers(mapped);
      } catch {
        if (!cancelled) setTagSearchUsers([]);
      } finally {
        if (!cancelled) setTagSearchLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showLocationSheet, tagSearchQuery]);

  const canPost = text.trim().length > 0;

  const finishToFeed = useCallback(() => {
    if (isStory24) {
      navigation.navigate('Stories', { forceRefreshAt: Date.now() });
      return;
    }
    navigateMainTab(navigation, 'Home', { forceRefreshAt: Date.now() });
  }, [isStory24, navigation]);

  const buildTextStyle = useCallback(() => {
    if (activeTemplate) {
      return {
        color: activeTemplate.textColor,
        size: activeTemplate.textSize,
        background: activeTemplate.background,
        fontFamily: activeTemplate.fontFamily,
      };
    }
    return { color: '#ffffff', size: 'medium' as const, background: TEXT_ONLY_CANVAS_BG };
  }, [activeTemplate]);

  const handleSaveToDrafts = async () => {
    if (!text.trim()) {
      setDraftAlert(nothingToSaveSheet('Add some text to save a draft.'));
      return;
    }
    if (isSavingDraft) return;
    setIsSavingDraft(true);
    try {
      const resumedDraftId = typeof route.params?.draftId === 'string' ? route.params.draftId : '';
      await saveOrUpdateDraft(
        {
          videoUrl: '',
          videoDuration: 0,
          isTextOnly: true,
          textBody: text.trim(),
          location: locationText.trim() || undefined,
          venue: venueText.trim() || undefined,
          landmark: landmarkText.trim() || undefined,
          taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
          textTemplateId: selectedTemplateId || undefined,
        },
        resumedDraftId,
      );
      hapticLight();
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      setDraftAlert(savedToDraftsSheet(finishToFeed));
    } catch (err: any) {
      setDraftAlert(failedToSaveSheet(err?.message));
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handlePost = async () => {
    if (!canPost) return;
    if (!user) {
      gazetteerAlert('Login required', 'Please log in to create a post.');
      return;
    }
    const textStyle = buildTextStyle();
    const locationLabel =
      locationText.trim() || user.regional || user.local || user.national || 'Unknown';

    if (isStory24) {
      setIsSubmitting(true);
      try {
        await publishTextStory24({
          userId: user.id,
          userHandle: user.handle,
          text: text.trim(),
          location: locationText.trim() || undefined,
          venue: venueText.trim() || undefined,
          landmark: landmarkText.trim() || undefined,
          taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
          textStyle,
        });
        const resumedDraftId = typeof route.params?.draftId === 'string' ? route.params.draftId : '';
        await consumeDraftAfterPublish(resumedDraftId);
        hapticSuccess();
        finishToFeed();
      } catch (err: any) {
        gazetteerAlert('Post failed', err?.message || 'Failed to create story. Please try again.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setIsSubmitting(true);
    const tempId = `pending-text-${Date.now()}`;
    const previewColors = gradientColorsFromCss(textStyle.background);
    addPendingFeedUpload({
      tempId,
      userId: user.id,
      userHandle: user.handle,
      text: text.trim(),
      location: locationLabel,
      localMediaUri: null,
      localThumbUri: null,
      mediaType: null,
      videoCoverTime: 0,
      filterForExport: null,
      userLocal: user.local,
      userRegional: user.regional,
      userNational: user.national,
      taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
      venue: venueText.trim() || undefined,
      landmark: landmarkText.trim() || undefined,
      isTextOnly: true,
      textStyle,
      templateId: selectedTemplateId || undefined,
      cardStyle: isStory24 ? undefined : textCardStyle,
      scheduledAt: scheduledAt ? scheduledAt.toISOString() : undefined,
      linkUrl: attachedLinkUrl || undefined,
    });
    showUploadOverlayNative({
      jobId: tempId,
      initialMessage: scheduledAt
        ? 'It will appear on the feed at the time you chose.'
        : 'Posting to Gazetteer…',
      uploadingTitle: scheduledAt ? 'Scheduling your post…' : undefined,
      successTitle: scheduledAt ? 'Scheduled' : undefined,
      textThumbBackground: previewColors[0] || TEXT_ONLY_CANVAS_BG,
      textThumbLabel: activeTemplate?.name?.charAt(0).toUpperCase() || 'Aa',
    });
    hapticLight();
    const resumedDraftId = typeof route.params?.draftId === 'string' ? route.params.draftId : '';
    try {
      await consumeDraftAfterPublish(resumedDraftId);
    } catch (err) {
      console.warn('Could not remove posted draft', err);
    }
    startBackgroundFeedUpload(tempId);
    setIsSubmitting(false);
    if (scheduledAt) {
      const when = formatScheduleWhen(scheduledAt);
      gazetteerAlert(
        'Scheduled',
        `It will not appear on the newsfeed until ${when}.`,
        [{ text: 'OK', onPress: finishToFeed }],
      );
      return;
    }
    finishToFeed();
  };

  const handleCancel = () => {
    if (!text.trim()) {
      navigation.goBack();
      return;
    }
    gazetteerAlert('Leave composer?', 'Save your text as a draft or discard changes.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => navigation.goBack(),
      },
      { text: 'Save draft', onPress: () => void handleSaveToDrafts() },
    ]);
  };

  const addTaggedUser = (handle: string) => {
    const normalized = handle.replace(/^@+/, '').trim();
    if (!normalized || taggedUsers.includes(normalized)) return;
    setTaggedUsers((prev) => [...prev, normalized]);
    setTagSearchQuery('');
    setTagSearchUsers([]);
  };

  const removeTaggedUser = (handle: string) => {
    setTaggedUsers((prev) => prev.filter((h) => h !== handle));
  };

  const inputColor = !isStory24
    ? TEXT_CARD_STYLES[textCardStyle].textColor
    : activeTemplate?.textColor || '#FFFFFF';
  const inputFontSize = 16;
  const composerHandle = (user?.handle || user?.name || 'You').replace(/^@+/, '');

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
          <View style={styles.headerLeft}>
            <TouchableOpacity onPress={handleCancel} hitSlop={8}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            {isStory24 ? (
            <View style={styles.templateBtnWrap}>
              {showTemplateCue ? (
                <Animated.View style={[styles.templateCueBubble, templateCueStyle]} pointerEvents="none">
                  <LinearGradient
                    colors={['#f6e27a', '#d4af37', '#d8dde3']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.templateCueGradient}
                  >
                    <Text style={styles.templateCueText} numberOfLines={1}>
                      Try template
                    </Text>
                  </LinearGradient>
                  <View style={styles.templateCueTail} />
                </Animated.View>
              ) : null}
              <TouchableOpacity
                style={[styles.templateBtn, selectedTemplateId && styles.templateBtnActive]}
                onPress={() => setShowTemplatePicker(true)}
                accessibilityLabel="Choose template"
              >
                <Icon name="layers-outline" size={ox(20)} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            ) : null}
          </View>
          <View style={styles.headerRight}>
            {!isStory24 ? (
              <TouchableOpacity
                style={[styles.headerIconBtn, attachedLinkUrl ? styles.headerIconBtnActive : null]}
                onPress={() => {
                  setLinkDraft(attachedLinkUrl || '');
                  setLinkDraftError(null);
                  setShowLinkSheet(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={attachedLinkUrl ? 'Edit attached link' : 'Add link'}
              >
                <Icon
                  name={attachedLinkUrl ? 'link' : 'link-outline'}
                  size={ox(22)}
                  color={attachedLinkUrl ? '#FDE68A' : '#FFFFFF'}
                />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => setShowLocationSheet(true)}
              accessibilityLabel="Add location, venue, and landmark"
            >
              <Icon name="location-outline" size={ox(24)} color="#FFFFFF" />
            </TouchableOpacity>
            {isStory24 ? null : (
              <TouchableOpacity
                onPress={() => setScheduleSheetOpen(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Schedule post"
              >
                <Icon name="time-outline" size={ox(22)} color="#FFFFFF" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => void handleSaveToDrafts()}
              disabled={!canPost || isSavingDraft}
            >
              <Text style={[styles.draftsText, (!canPost || isSavingDraft) && styles.headerDisabled]}>
                {isSavingDraft ? 'Saving...' : 'Drafts'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.postBtn, canPost && !isSubmitting && styles.postBtnActive]}
              onPress={() => void handlePost()}
              onLongPress={() => {
                if (isStory24 || isSubmitting) return;
                setScheduleSheetOpen(true);
              }}
              delayLongPress={350}
              disabled={!canPost || isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[styles.postBtnText, !canPost && styles.headerDisabled]}>
                  {isStory24 ? 'Post story' : scheduledAt ? 'Schedule' : 'Post'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {!isStory24 && scheduledAt ? (
          <View style={styles.scheduleBadge}>
            <Icon name="time-outline" size={14} color="#111111" />
            <Text style={styles.scheduleBadgeText}>
              {scheduledAt.toLocaleString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </Text>
            <TouchableOpacity
              onPress={() => setScheduledAt(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear schedule"
            >
              <Icon name="close" size={16} color="#111111" />
            </TouchableOpacity>
          </View>
        ) : null}
        <SchedulePostSheet
          visible={scheduleSheetOpen && !isStory24}
          initial={scheduledAt}
          onClose={() => setScheduleSheetOpen(false)}
          onConfirm={(when) => {
            setScheduledAt(when);
            setScheduleSheetOpen(false);
          }}
        />

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="always"
        >
          {isStory24 ? (
          <TemplateComposerBackground template={activeTemplate}>
            <View style={styles.previewAvatarRing}>
              <Avatar
                src={user?.avatarUrl}
                name={user?.name || user?.handle || 'User'}
                handle={user?.handle}
                size={ox(88)}
              />
            </View>
            <View style={styles.previewHandleRow}>
              <Text style={[styles.previewHandle, { color: inputColor }]} numberOfLines={1}>
                {composerHandle}
              </Text>
              <VerifiedBadge accountType={resolveVerifiedAccountType(user?.accountType)} size={16} />
            </View>
            <View style={styles.bodyFrame}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={
                isLinkPost
                  ? 'Paste a YouTube, TikTok, Instagram, or web link'
                  : "What's up?"
              }
              placeholderTextColor={inputColor === '#FFFFFF' || !activeTemplate ? '#9CA3AF' : `${inputColor}99`}
              style={[
                styles.textInput,
                {
                  color: inputColor,
                  fontSize: inputFontSize,
                  lineHeight: Math.round(inputFontSize * 1.38),
                },
              ]}
              multiline
              maxLength={TEXT_POST_BODY_MAX_LENGTH}
              autoFocus
              textAlign="center"
              textAlignVertical="top"
            />
            </View>
          </TemplateComposerBackground>
          ) : (
          <TextCardComposerBackground styleId={textCardStyle}>
            <View style={styles.styleRow}>
              {TEXT_CARD_STYLE_OPTIONS.map((option) => {
                const selected = textCardStyle === option.id;
                return (
                  <TouchableOpacity
                    key={option.id}
                    onPress={() => {
                      hapticLight();
                      setTextCardStyle(option.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${option.label} card style`}
                    accessibilityState={{ selected }}
                    style={[
                      styles.styleChip,
                      selected && {
                        borderColor: option.textColor === '#FFFFFF' ? '#FFFFFF' : '#1A1206',
                      },
                    ]}
                  >
                    {option.colors.length >= 2 ? (
                      <LinearGradient
                        colors={option.colors}
                        style={[
                          styles.styleSwatch,
                          option.textColor !== '#FFFFFF' && styles.styleSwatchDarkEdge,
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          styles.styleSwatch,
                          styles.styleSwatchBordered,
                          { backgroundColor: option.colors[0] },
                        ]}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.previewAvatarRing}>
              <Avatar
                src={user?.avatarUrl}
                name={user?.name || user?.handle || 'User'}
                handle={user?.handle}
                size={ox(88)}
              />
            </View>
            <View style={styles.previewHandleRow}>
              <Text style={[styles.previewHandle, { color: inputColor }]} numberOfLines={1}>
                {composerHandle}
              </Text>
              <VerifiedBadge accountType={resolveVerifiedAccountType(user?.accountType)} size={16} />
            </View>
            <View style={styles.bodyFrame}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="What's up?"
              placeholderTextColor="#9CA3AF"
              style={[
                styles.textInput,
                {
                  color: inputColor,
                  fontSize: inputFontSize,
                  lineHeight: Math.round(inputFontSize * 1.38),
                },
              ]}
              multiline
              maxLength={TEXT_POST_BODY_MAX_LENGTH}
              autoFocus
              textAlign="center"
              textAlignVertical="top"
            />
            </View>
            {attachedLinkUrl ? (
              <TouchableOpacity
                style={styles.composerLearnMore}
                onPress={() => {
                  setLinkDraft(attachedLinkUrl);
                  setLinkDraftError(null);
                  setShowLinkSheet(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit attached link"
                activeOpacity={0.88}
              >
                <LinearGradient
                  colors={['#22C55E', '#FFD400', '#FF4D9A']}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={styles.composerLearnMoreEdge}
                >
                  <View style={styles.composerLearnMoreFill}>
                    <Icon name="open-outline" size={ox(15)} color="#FFFFFF" />
                    <Text style={styles.composerLearnMoreText}>Learn more</Text>
                    <Icon name="chevron-forward" size={ox(15)} color="#FFFFFF" />
                  </View>
                </LinearGradient>
              </TouchableOpacity>
            ) : null}
          </TextCardComposerBackground>
          )}
          <View style={styles.previewMeta}>
            <ComposerLinkPreview text={text} />
            {isLinkPost ? (
              <Text style={styles.linkHint}>
                We’ll fetch a cover, title, and source badge for your story.
              </Text>
            ) : null}
            <View style={styles.counterRow}>
              <Text
                style={[
                  styles.counterText,
                  text.length > TEXT_POST_BODY_MAX_LENGTH - 50
                    ? text.length >= TEXT_POST_BODY_MAX_LENGTH
                      ? styles.counterDanger
                      : styles.counterWarn
                    : null,
                ]}
              >
                {text.length}/{TEXT_POST_BODY_MAX_LENGTH}
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={showLinkSheet && !isStory24}
        animationType="slide"
        transparent
        onRequestClose={() => setShowLinkSheet(false)}
      >
        <View style={styles.sheetOverlay}>
          <TouchableOpacity style={styles.sheetDismiss} onPress={() => setShowLinkSheet(false)} />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Add link</Text>
              <TouchableOpacity onPress={() => setShowLinkSheet(false)} hitSlop={8}>
                <Icon name="close" size={ox(22)} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={styles.sheetBody}>
              <Text style={styles.fieldLabel}>URL</Text>
              <TextInput
                value={linkDraft}
                onChangeText={(next) => {
                  setLinkDraft(next);
                  if (linkDraftError) setLinkDraftError(null);
                }}
                placeholder="Paste https://…"
                placeholderTextColor="#6B7280"
                style={styles.linkSheetInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                textContentType="URL"
                autoFocus
                returnKeyType="done"
              />
              {linkDraftError ? <Text style={styles.linkSheetError}>{linkDraftError}</Text> : null}
              <View style={styles.linkSheetActions}>
                <TouchableOpacity
                  style={styles.linkSheetSecondaryBtn}
                  onPress={() => {
                    void (async () => {
                      try {
                        const clip = (await Clipboard.getString()).trim();
                        if (!clip) {
                          gazetteerAlert('Clipboard empty', 'Copy a link first, then tap Paste.');
                          return;
                        }
                        setLinkDraft(clip);
                        setLinkDraftError(null);
                        hapticLight();
                      } catch {
                        gazetteerAlert('Paste failed', 'Could not read your clipboard.');
                      }
                    })();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Paste from clipboard"
                >
                  <Icon name="clipboard-outline" size={ox(16)} color="#FFFFFF" />
                  <Text style={styles.linkSheetSecondaryText}>Paste</Text>
                </TouchableOpacity>
                {attachedLinkUrl ? (
                  <TouchableOpacity
                    style={styles.linkSheetSecondaryBtn}
                    onPress={() => {
                      setAttachedLinkUrl(null);
                      setLinkDraft('');
                      setLinkDraftError(null);
                      setShowLinkSheet(false);
                      hapticLight();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Clear link"
                  >
                    <Icon name="trash-outline" size={ox(16)} color="#FCA5A5" />
                    <Text style={[styles.linkSheetSecondaryText, styles.linkSheetDangerText]}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <TouchableOpacity
                style={[
                  styles.linkSheetSaveBtn,
                  normalizeHttpUrl(linkDraft) ? styles.linkSheetSaveBtnActive : null,
                ]}
                onPress={() => {
                  const normalized = normalizeHttpUrl(linkDraft);
                  if (!normalized) {
                    setLinkDraftError('Enter a valid http(s) URL.');
                    return;
                  }
                  setAttachedLinkUrl(normalized);
                  setLinkDraft(normalized);
                  setLinkDraftError(null);
                  setShowLinkSheet(false);
                  hapticLight();
                }}
                accessibilityRole="button"
                accessibilityLabel="Save link"
              >
                <Text
                  style={[
                    styles.linkSheetSaveText,
                    normalizeHttpUrl(linkDraft) ? styles.linkSheetSaveTextActive : null,
                  ]}
                >
                  Save link
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showLocationSheet}
        animationType="slide"
        transparent
        onRequestClose={() => setShowLocationSheet(false)}
      >
        <View style={styles.sheetOverlay}>
          <TouchableOpacity style={styles.sheetDismiss} onPress={() => setShowLocationSheet(false)} />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Add details</Text>
              <TouchableOpacity onPress={() => setShowLocationSheet(false)} hitSlop={8}>
                <Icon name="close" size={ox(22)} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.sheetBody}>
              <Text style={styles.fieldLabel}>Location</Text>
              <PlaceAutocompleteField
                mode="location"
                value={locationText}
                onChange={setLocationText}
                onSelectSuggestion={(s: LocationSuggestion) => {
                  warmPlaceGeocode(s);
                  const fields = composerPlaceFieldsFromSuggestion(s);
                  setLocationText(fields.location);
                  if (fields.venue) setVenueText(fields.venue);
                  if (fields.landmark) setLandmarkText(fields.landmark);
                }}
                placeholder="Add location (city, region, country)"
                showIcon={false}
                bare
              />

              <Text style={styles.fieldLabel}>Venue</Text>
              <PlaceAutocompleteField
                mode="venue"
                value={venueText}
                onChange={setVenueText}
                onSelectSuggestion={(s: LocationSuggestion) => {
                  warmPlaceGeocode(s);
                  const fields = composerPlaceFieldsFromSuggestion(s);
                  if (fields.location) setLocationText(fields.location);
                  setVenueText(fields.venue || fields.location);
                  if (fields.landmark) setLandmarkText(fields.landmark);
                }}
                placeholder="Add venue (e.g. café, stadium)"
                showIcon={false}
                bare
              />

              <Text style={styles.fieldLabel}>Landmark</Text>
              <PlaceAutocompleteField
                mode="landmark"
                value={landmarkText}
                onChange={setLandmarkText}
                onSelectSuggestion={(s: LocationSuggestion) => {
                  warmPlaceGeocode(s);
                  const fields = composerPlaceFieldsFromSuggestion(s);
                  if (fields.location) setLocationText(fields.location);
                  if (fields.venue) setVenueText(fields.venue);
                  setLandmarkText(fields.landmark || fields.location);
                }}
                placeholder="Add landmark (e.g. Phoenix Park, river)"
                showIcon={false}
                bare
              />

              <Text style={styles.fieldLabel}>Tag people</Text>
              <View style={styles.tagSearchRow}>
                <Icon name="search" size={ox(16)} color="#6B7280" />
                <TextInput
                  value={tagSearchQuery}
                  onChangeText={setTagSearchQuery}
                  placeholder="Search by name or handle (e.g. sarah)"
                  placeholderTextColor="#6B7280"
                  style={styles.tagSearchInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              {tagSearchQuery.trim() ? (
                <View style={styles.tagResults}>
                  {tagSearchLoading ? (
                    <Text style={styles.tagMeta}>Searching...</Text>
                  ) : tagSearchUsers.length === 0 ? (
                    <Text style={styles.tagMeta}>No users found</Text>
                  ) : (
                    tagSearchUsers.map((u) => {
                      const isTagged = taggedUsers.includes(u.handle);
                      return (
                        <TouchableOpacity
                          key={u.handle}
                          style={[styles.tagUserRow, isTagged && styles.tagUserRowDisabled]}
                          disabled={isTagged}
                          onPress={() => addTaggedUser(u.handle)}
                        >
                          <Avatar
                            src={u.avatarUrl}
                            name={u.displayName || u.handle}
                            size={ox(36)}
                          />
                          <View style={styles.tagUserCopy}>
                            <Text style={styles.tagUserName}>{u.displayName || u.handle}</Text>
                            <Text style={styles.tagUserHandle}>@{u.handle}</Text>
                          </View>
                          {isTagged ? <Text style={styles.taggedLabel}>Tagged</Text> : null}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              ) : null}
              {taggedUsers.length > 0 ? (
                <View style={styles.tagChips}>
                  {taggedUsers.map((handle) => (
                    <TouchableOpacity
                      key={handle}
                      style={styles.tagChip}
                      onPress={() => removeTaggedUser(handle)}
                    >
                      <Text style={styles.tagChipText}>@{handle}</Text>
                      <Icon name="close" size={ox(14)} color="#FFFFFF" />
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </ScrollView>
            <TouchableOpacity style={styles.sheetDoneBtn} onPress={() => setShowLocationSheet(false)}>
              <Text style={styles.sheetDoneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showTemplatePicker}
        animationType="slide"
        transparent
        onRequestClose={() => setShowTemplatePicker(false)}
      >
        <View style={styles.sheetOverlay}>
          <TouchableOpacity style={styles.sheetDismiss} onPress={() => setShowTemplatePicker(false)} />
          <View style={[styles.templateSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Choose a template</Text>
              <TouchableOpacity onPress={() => setShowTemplatePicker(false)} hitSlop={8}>
                <Icon name="close" size={ox(22)} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <FlatList
              data={isStory24 ? TEXT_STORY_TEMPLATES : TEXT_ONLY_FEED_TEMPLATES}
              keyExtractor={(item) => item.id}
              numColumns={2}
              columnWrapperStyle={styles.templateGridRow}
              contentContainerStyle={styles.templateGrid}
              renderItem={({ item }) => {
                const isSelected = selectedTemplateId === item.id;
                const previewColors = gradientColorsFromCss(item.background);
                return (
                  <TouchableOpacity
                    style={[styles.templateCard, isSelected && styles.templateCardActive]}
                    onPress={() => {
                      setSelectedTemplateId(item.id);
                      setShowTemplatePicker(false);
                    }}
                  >
                    {item.background.includes('gradient') ? (
                      <LinearGradient
                        colors={previewColors}
                        style={styles.templatePreview}
                      >
                        <Text style={[styles.templateAa, { color: item.textColor }]}>Aa</Text>
                      </LinearGradient>
                    ) : (
                      <View style={[styles.templatePreview, { backgroundColor: previewColors[0] }]}>
                        <Text style={[styles.templateAa, { color: item.textColor }]}>Aa</Text>
                      </View>
                    )}
                    <Text style={styles.templateName} numberOfLines={1}>
                      {item.name}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
      <GazetteerAlertSheet
        visible={draftAlert != null}
        title={draftAlert?.title ?? ''}
        message={draftAlert?.message}
        icon={draftAlert?.icon ?? 'alert'}
        confirmButtonText={draftAlert?.confirmButtonText ?? 'OK'}
        onConfirm={() => {
          const action = draftAlert?.onConfirm;
          setDraftAlert(null);
          action?.();
        }}
        onDismiss={() => setDraftAlert(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: TEXT_ONLY_CANVAS_BG,
  },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ox(16),
    paddingBottom: ox(12),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
    backgroundColor: TEXT_ONLY_CANVAS_BG,
    overflow: 'visible',
    zIndex: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(12),
    flexShrink: 1,
    overflow: 'visible',
    zIndex: 20,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(10),
    flexShrink: 0,
  },
  scheduleBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: ox(16),
    marginTop: ox(10),
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
  },
  scheduleBadgeText: {
    color: '#111111',
    fontSize: ox(13),
    fontWeight: '700',
  },
  cancelText: {
    color: '#FFFFFF',
    fontSize: ox(16),
    fontWeight: '500',
  },
  templateBtnWrap: {
    position: 'relative',
    width: ox(34),
    height: ox(34),
    overflow: 'visible',
    zIndex: 30,
  },
  templateCueBubble: {
    position: 'absolute',
    top: 38,
    left: -40,
    width: 114,
    alignItems: 'center',
    zIndex: 40,
    shadowColor: '#d4af37',
    shadowOpacity: 0.42,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  templateCueGradient: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: ox(16),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.8)',
    paddingHorizontal: ox(14),
    paddingVertical: ox(5),
  },
  templateCueText: {
    color: '#111827',
    fontSize: ox(11),
    fontWeight: '700',
    flexShrink: 0,
    includeFontPadding: false,
  },
  templateCueTail: {
    width: 8,
    height: 8,
    backgroundColor: '#d8dde3',
    transform: [{ rotate: '45deg' }],
    marginTop: ox(-4),
    borderRadius: ox(2),
  },
  templateBtn: {
    width: ox(34),
    height: ox(34),
    borderRadius: ox(17),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  templateBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  headerIconBtn: {
    padding: ox(6),
    borderRadius: ox(999),
  },
  headerIconBtnActive: {
    backgroundColor: 'rgba(253,230,138,0.16)',
  },
  draftsText: {
    color: '#FFFFFF',
    fontSize: ox(16),
    fontWeight: '500',
  },
  headerDisabled: {
    opacity: 0.4,
  },
  postBtn: {
    paddingHorizontal: ox(18),
    paddingVertical: ox(8),
    borderRadius: ox(999),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    minWidth: ox(64),
    alignItems: 'center',
  },
  postBtnActive: {
    borderColor: '#FFFFFF',
  },
  postBtnText: {
    color: '#FFFFFF',
    fontSize: ox(14),
    fontWeight: '600',
  },
  scrollContent: {
    paddingBottom: ox(24),
  },
  previewAvatarRing: {
    padding: 2,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
  },
  previewHandleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ox(6),
    marginTop: ox(16),
    marginBottom: ox(12),
    maxWidth: '100%',
    paddingHorizontal: ox(8),
  },
  previewHandle: {
    fontSize: ox(17),
    fontWeight: '700',
    maxWidth: '80%',
  },
  bodyFrame: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: ox(12),
    paddingVertical: ox(10),
  },
  composerSurface: {
    position: 'relative',
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: ox(28),
    paddingTop: ox(28),
    paddingBottom: ox(72),
    minHeight: ox(300),
    overflow: 'hidden',
  },
  charcoalSurface: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  styleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ox(14),
    marginBottom: ox(18),
  },
  styleChip: {
    width: ox(36),
    height: ox(36),
    borderRadius: ox(18),
    padding: ox(3),
    borderWidth: 2,
    borderColor: 'transparent',
  },
  styleChipSelected: {
    borderColor: '#FFFFFF',
  },
  styleSwatch: {
    width: '100%',
    height: '100%',
    borderRadius: ox(14),
  },
  styleSwatchBordered: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  styleSwatchDarkEdge: {
    borderWidth: 1,
    borderColor: 'rgba(26,18,6,0.35)',
  },
  textInput: {
    width: '100%',
    minHeight: ox(88),
    padding: 0,
    margin: 0,
    fontWeight: '400',
  },
  previewMeta: {
    paddingHorizontal: ox(16),
    paddingTop: ox(8),
  },
  composerLearnMore: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: ox(18),
    alignSelf: 'center',
    maxWidth: ox(168),
    marginHorizontal: 'auto',
  },
  composerLearnMoreEdge: {
    borderRadius: ox(999),
    padding: 1.5,
  },
  composerLearnMoreFill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ox(6),
    minHeight: ox(40),
    paddingHorizontal: ox(14),
    paddingVertical: ox(9),
    borderRadius: ox(999),
    backgroundColor: '#000000',
  },
  composerLearnMoreText: {
    color: '#FFFFFF',
    fontSize: ox(14),
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  linkSheetInput: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: ox(10),
    paddingHorizontal: ox(12),
    paddingVertical: ox(12),
    color: '#FFFFFF',
    fontSize: ox(15),
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  linkSheetError: {
    marginTop: ox(6),
    color: '#FCA5A5',
    fontSize: ox(12),
    fontWeight: '600',
  },
  linkSheetActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(10),
    marginTop: ox(14),
  },
  linkSheetSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(6),
    paddingHorizontal: ox(12),
    paddingVertical: ox(9),
    borderRadius: ox(999),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  linkSheetSecondaryText: {
    color: '#FFFFFF',
    fontSize: ox(13),
    fontWeight: '600',
  },
  linkSheetDangerText: {
    color: '#FCA5A5',
  },
  linkSheetSaveBtn: {
    marginTop: ox(16),
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: ox(13),
    borderRadius: ox(999),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    opacity: 0.55,
  },
  linkSheetSaveBtnActive: {
    opacity: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  linkSheetSaveText: {
    color: '#FFFFFF',
    fontSize: ox(15),
    fontWeight: '700',
  },
  linkSheetSaveTextActive: {
    color: '#111827',
  },
  counterRow: {
    alignItems: 'flex-end',
    marginTop: ox(4),
  },
  linkHint: {
    marginTop: ox(8),
    fontSize: ox(12),
    lineHeight: ox(16),
    color: 'rgba(255,255,255,0.55)',
  },
  counterText: {
    color: '#6B7280',
    fontSize: ox(12),
  },
  counterWarn: { color: '#FBBF24' },
  counterDanger: { color: '#F87171' },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheetDismiss: {
    flex: 1,
  },
  sheet: {
    maxHeight: '85%',
    backgroundColor: TEXT_ONLY_CANVAS_BG,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  templateSheet: {
    maxHeight: '75%',
    backgroundColor: TEXT_ONLY_CANVAS_BG,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ox(16),
    paddingVertical: ox(14),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  sheetTitle: {
    color: '#FFFFFF',
    fontSize: ox(18),
    fontWeight: '600',
  },
  sheetBody: {
    padding: ox(16),
    gap: ox(8),
    paddingBottom: ox(8),
  },
  fieldLabel: {
    color: '#9CA3AF',
    fontSize: ox(11),
    fontWeight: '700',
    letterSpacing: ox(0.6),
    textTransform: 'uppercase',
    marginTop: ox(8),
    marginBottom: ox(4),
  },
  tagSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(8),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: ox(10),
    paddingHorizontal: ox(12),
    paddingVertical: ox(10),
    backgroundColor: TEXT_ONLY_CANVAS_BG,
  },
  tagSearchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: ox(14),
    padding: 0,
  },
  tagResults: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: ox(10),
    overflow: 'hidden',
    marginTop: ox(4),
    maxHeight: 192,
  },
  tagMeta: {
    color: '#9CA3AF',
    fontSize: ox(14),
    textAlign: 'center',
    padding: ox(16),
  },
  tagUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(10),
    paddingHorizontal: ox(12),
    paddingVertical: ox(10),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  tagUserRowDisabled: {
    opacity: 0.5,
  },
  tagUserCopy: { flex: 1, minWidth: 0 },
  tagUserName: { color: '#FFFFFF', fontSize: ox(15), fontWeight: '600' },
  tagUserHandle: { color: '#9CA3AF', fontSize: ox(12), marginTop: ox(2) },
  taggedLabel: { color: '#6B7280', fontSize: ox(12) },
  tagChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: ox(8),
    marginTop: ox(8),
  },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(6),
    paddingHorizontal: ox(10),
    paddingVertical: ox(6),
    borderRadius: ox(999),
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  tagChipText: { color: '#FFFFFF', fontSize: ox(13) },
  sheetDoneBtn: {
    marginHorizontal: ox(16),
    marginTop: ox(8),
    paddingVertical: ox(14),
    borderRadius: ox(12),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  sheetDoneText: {
    color: '#000000',
    fontSize: ox(14),
    fontWeight: '700',
  },
  templateGrid: {
    padding: ox(16),
    gap: ox(12),
  },
  templateGridRow: {
    gap: ox(12),
  },
  templateCard: {
    flex: 1,
    borderRadius: ox(12),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: ox(8),
    alignItems: 'center',
    gap: ox(6),
  },
  templateCardActive: {
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  templatePreview: {
    width: '100%',
    height: ox(96),
    borderRadius: ox(8),
    alignItems: 'center',
    justifyContent: 'center',
  },
  templateAa: {
    fontSize: ox(12),
    fontWeight: '700',
  },
  templateName: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: ox(12),
    textAlign: 'center',
  },
});
