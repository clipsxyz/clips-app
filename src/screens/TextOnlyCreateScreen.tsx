import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type KeyboardEvent,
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
import UserTaggingModalNative from '../components/UserTaggingModal.native';
import {
  PLACE_SEARCH_DEBOUNCE_MS,
  PLACE_SEARCH_MIN_CHARS,
  searchLocalGazetteer,
  searchLocations,
  type LocationSuggestion,
} from '../api/locations';
import {
  composerFieldLabelFromSuggestion,
  composerPlaceFieldsFromSuggestion,
} from '../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../utils/pickPlaceFeedScope';
import { TEXT_ONLY_FEED_POST_MAX_LENGTH, TEXT_POST_BODY_MAX_LENGTH } from '../constants';
import { consumeDraftAfterPublish, saveOrUpdateDraft } from '../api/drafts.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import GazetteerMenuSheet from '../components/GazetteerMenuSheet.native';
import {
  failedToSaveSheet,
  nothingToSaveSheet,
  savedToDraftsSheet,
  type DraftSaveSheetState,
} from '../utils/draftSaveSheetNative';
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
import { getVisitedFeedPlaces } from '../utils/visitedFeedPlaces';

type PlacePickMode = 'location' | 'venue' | 'landmark';

/** Same page canvas as Discover: black hero, soft violet at the bottom. */
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

const PLACE_MODE_CHIPS: Array<{ id: PlacePickMode; label: string; icon: string }> = [
  { id: 'location', label: 'Location', icon: 'location-outline' },
  { id: 'venue', label: 'Venue', icon: 'business-outline' },
  { id: 'landmark', label: 'Landmark', icon: 'flag-outline' },
];
const QUICK_VENUES = [
  'Wembley Stadium',
  '3Arena',
  'Phoenix Park Cafe',
  'Madison Square Garden',
  'O2 Arena',
  'Croke Park',
  'Aviva Stadium',
];
const QUICK_LANDMARKS = [
  'Eiffel Tower',
  'Colosseum',
  'Big Ben',
  'Statue of Liberty',
  'Christ the Redeemer',
];

function uniquePlaces(values: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const value = String(raw || '').trim();
    if (value.length < 2) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

type TextAlignMode = 'center' | 'left';
type TextFontStyleId = 'clean' | 'serif' | 'bold';
type PublishDestination = 'feed' | 'shorts';
type ComposeStep = 'write' | 'review';

const TEXT_FONT_STYLES: Array<{
  id: TextFontStyleId;
  label: string;
  fontFamily: string;
  fontWeight: '500' | '600' | '800';
}> = [
  {
    id: 'clean',
    label: 'Clean Sans',
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif',
    fontWeight: '600',
  },
  {
    id: 'serif',
    label: 'Serif',
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    fontWeight: '500',
  },
  {
    id: 'bold',
    label: 'Bold',
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif-medium',
    fontWeight: '800',
  },
];

/** TikTok-like: large display type for short posts, scales down toward the feed cap.
 *  Coarse buckets reduce paste / focus thrashing. */
function textDisplayFontSize(charCount: number): number {
  const n = Math.max(0, charCount);
  if (n <= 48) return ox(34);
  if (n <= 140) return ox(24);
  if (n <= 280) return ox(18);
  return ox(15);
}

function TemplateComposerBackground({
  template,
  children,
  fill,
}: {
  template?: TextStoryTemplate;
  children: React.ReactNode;
  fill?: boolean;
}) {
  const background = template?.background || TEXT_ONLY_CANVAS_BG;
  const colors = gradientColorsFromCss(background);
  const isGradient = background.includes('gradient');
  const fillBg = isGradient && colors.length >= 2 ? (
    <LinearGradient
      colors={colors}
      style={StyleSheet.absoluteFillObject}
      pointerEvents="none"
    />
  ) : (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFillObject,
        { backgroundColor: colors[0] || TEXT_ONLY_CANVAS_BG },
      ]}
    />
  );
  return (
    <View
      style={[
        styles.composerSurface,
        styles.composerSurfaceInCard,
        fill && styles.composerSurfaceFill,
      ]}
    >
      {fillBg}
      <View style={fill ? styles.composerContentFill : styles.composerContent}>
        {children}
      </View>
    </View>
  );
}

function TextCardComposerBackground({
  styleId,
  children,
  fill,
}: {
  styleId: TextCardStyleId;
  children: React.ReactNode;
  fill?: boolean;
}) {
  const spec = TEXT_CARD_STYLES[styleId];
  const fillBg =
    spec.colors.length >= 2 ? (
      <LinearGradient
        colors={spec.colors}
        style={StyleSheet.absoluteFillObject}
        pointerEvents="none"
      />
    ) : (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: spec.colors[0] }]}
      />
    );
  return (
    <View
      style={[
        styles.composerSurface,
        styles.composerSurfaceInCard,
        fill && styles.composerSurfaceFill,
      ]}
    >
      {fillBg}
      <View style={fill ? styles.composerContentFill : styles.composerContent}>
        {children}
      </View>
    </View>
  );
}

export default function TextOnlyCreateScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const isLinkPost = !!route.params?.linkPost;
  /** Forced Shorts path from deep links / link posts — destination toggle is hidden. */
  const forcedStory24 = !!route.params?.story24 || isLinkPost;
  const [publishDestination, setPublishDestination] = useState<PublishDestination>(
    forcedStory24 ? 'shorts' : 'feed',
  );
  const isStory24 = forcedStory24 || publishDestination === 'shorts';
  const bodyMaxLength = isStory24 ? TEXT_POST_BODY_MAX_LENGTH : TEXT_ONLY_FEED_POST_MAX_LENGTH;

  const [text, setText] = useState(
    String(route.params?.text || route.params?.textBody || '').slice(
      0,
      forcedStory24 || route.params?.story24 ? TEXT_POST_BODY_MAX_LENGTH : TEXT_ONLY_FEED_POST_MAX_LENGTH,
    ),
  );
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
  const [textAlign, setTextAlign] = useState<TextAlignMode>('center');
  const [fontStyleId, setFontStyleId] = useState<TextFontStyleId>('clean');
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);
  const [composeStep, setComposeStep] = useState<ComposeStep>('write');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [showLocationSheet, setShowLocationSheet] = useState(false);
  const [showTagPeopleSheet, setShowTagPeopleSheet] = useState(false);
  const [locationQuery, setLocationQuery] = useState('');
  const [locationResults, setLocationResults] = useState<LocationSuggestion[]>([]);
  const [locationSearching, setLocationSearching] = useState(false);
  const [placeMode, setPlaceMode] = useState<PlacePickMode>('location');
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showTemplateCue, setShowTemplateCue] = useState(false);
  const cueScale = useSharedValue(0.6);
  const cueOpacity = useSharedValue(0);
  const cueTranslateY = useSharedValue(6);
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
    if (route.params?.text != null) setText(String(route.params.text).slice(0, bodyMaxLength));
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
    setText((prev) => (prev.length > bodyMaxLength ? prev.slice(0, bodyMaxLength) : prev));
  }, [bodyMaxLength]);

  useEffect(() => {
    const appears = setTimeout(() => setShowTemplateCue(true), 500);
    const hides = setTimeout(() => setShowTemplateCue(false), 4300);
    return () => {
      clearTimeout(appears);
      clearTimeout(hides);
    };
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e: KeyboardEvent) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    };
    const onHide = () => {
      setKeyboardHeight(0);
    };
    const subShow = Keyboard.addListener(showEvent, onShow);
    const subHide = Keyboard.addListener(hideEvent, onHide);
    return () => {
      subShow.remove();
      subHide.remove();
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
    if (!showLocationSheet) return undefined;
    const q = locationQuery.trim();
    if (q.length < PLACE_SEARCH_MIN_CHARS) {
      setLocationResults([]);
      setLocationSearching(false);
      return undefined;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    setLocationSearching(true);
    setLocationResults(searchLocalGazetteer(q, 20, placeMode));
    const timer = setTimeout(() => {
      void searchLocations(q, 20, placeMode, ctrl.signal)
        .then((rows) => {
          if (!cancelled) setLocationResults(rows);
        })
        .catch(() => {
          if (!cancelled) setLocationResults(searchLocalGazetteer(q, 20, placeMode));
        })
        .finally(() => {
          if (!cancelled) setLocationSearching(false);
        });
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [locationQuery, placeMode, showLocationSheet]);

  const canPost = text.trim().length > 0;

  const finishToFeed = useCallback(() => {
    // Always land on the newsfeed after post/draft — never the legacy Shorts list.
    navigateMainTab(navigation, 'Home', { forceRefreshAt: Date.now() });
  }, [navigation]);

  const activeFont = TEXT_FONT_STYLES.find((f) => f.id === fontStyleId) || TEXT_FONT_STYLES[0];
  // Debounce auto-size so paste doesn't instantly change fontSize/lineHeight
  // (Android TextInput often blanks / clips the whole card on that remasure).
  const [displayFontSize, setDisplayFontSize] = useState(() =>
    textDisplayFontSize(String(route.params?.text || route.params?.textBody || '').trim().length),
  );
  useEffect(() => {
    const next = textDisplayFontSize(text.trim().length);
    if (next === displayFontSize) return;
    const t = setTimeout(() => setDisplayFontSize(next), 180);
    return () => clearTimeout(t);
  }, [text, displayFontSize]);

  const buildTextStyle = useCallback(() => {
    if (activeTemplate) {
      return {
        color: activeTemplate.textColor,
        size: activeTemplate.textSize,
        background: activeTemplate.background,
        fontFamily: activeTemplate.fontFamily || activeFont.fontFamily,
        align: textAlign,
      };
    }
    const card = TEXT_CARD_STYLES[textCardStyle];
    return {
      color: card.textColor,
      size: 'medium' as const,
      background:
        card.colors.length >= 2
          ? `linear-gradient(135deg, ${card.colors[0]} 0%, ${card.colors[1]} 100%)`
          : card.colors[0],
      fontFamily: activeFont.fontFamily,
      align: textAlign,
    };
  }, [activeFont.fontFamily, activeTemplate, textAlign, textCardStyle]);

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
          text: text.trim().slice(0, bodyMaxLength),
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
      text: text.trim().slice(0, bodyMaxLength),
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
    setLeaveSheetOpen(true);
  };

  const addTaggedUser = (handle: string) => {
    const normalized = handle.replace(/^@+/, '').trim();
    if (!normalized || taggedUsers.includes(normalized)) return;
    setTaggedUsers((prev) => [...prev, normalized]);
  };

  const inputColor = !isStory24
    ? TEXT_CARD_STYLES[textCardStyle].textColor
    : activeTemplate?.textColor || '#FFFFFF';
  const composerHandle = (user?.handle || user?.name || 'You').replace(/^@+/, '');
  const placeBadge =
    [locationText, venueText, landmarkText].map((s) => s.trim()).filter(Boolean).join(' · ') ||
    null;
  const peopleBadge =
    taggedUsers.length === 0
      ? null
      : taggedUsers.map((h) => `@${h.replace(/^@/, '')}`).join(', ');
  const locationChips = useMemo(
    () =>
      uniquePlaces([
        ...getVisitedFeedPlaces(),
        user?.local,
        user?.regional,
        user?.national,
        ...(Array.isArray(user?.placesTraveled) ? user.placesTraveled : []),
      ]).slice(0, 12),
    [user],
  );
  const scheduledLabel = scheduledAt
    ? scheduledAt.toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;
  // AndroidManifest uses adjustResize — window already shrinks above the keyboard.
  // Do NOT add keyboardHeight as padding/margin on Android (that creates a dead grey gap).
  const keyboardOpen = keyboardHeight > 0;
  const themeOptions = isStory24 ? TEXT_STORY_TEMPLATES.slice(0, 12) : TEXT_CARD_STYLE_OPTIONS;

  const cycleFontStyle = () => {
    const idx = TEXT_FONT_STYLES.findIndex((f) => f.id === fontStyleId);
    setFontStyleId(TEXT_FONT_STYLES[(idx + 1) % TEXT_FONT_STYLES.length].id);
    hapticLight();
  };

  const cycleAlign = () => {
    setTextAlign((prev) => (prev === 'center' ? 'left' : 'center'));
    hapticLight();
  };

  const goToReview = () => {
    if (!canPost) return;
    Keyboard.dismiss();
    setComposeStep('review');
    hapticLight();
  };

  const closeLocationSheet = () => {
    Keyboard.dismiss();
    setShowLocationSheet(false);
    setLocationQuery('');
    setLocationResults([]);
    setLocationSearching(false);
    setPlaceMode('location');
  };

  const applyPlacePick = (suggestion: LocationSuggestion, mode: PlacePickMode) => {
    warmPlaceGeocode(suggestion);
    const typed = mode === 'location' ? suggestion : { ...suggestion, type: mode };
    const fields = composerPlaceFieldsFromSuggestion(typed);
    if (mode === 'location') {
      setLocationText(fields.location || composerFieldLabelFromSuggestion(suggestion, 'location'));
    } else if (mode === 'venue') {
      setVenueText(composerFieldLabelFromSuggestion(typed, 'venue'));
      if (!locationText.trim() && fields.location) setLocationText(fields.location);
    } else {
      setLandmarkText(composerFieldLabelFromSuggestion(typed, 'landmark'));
      if (!locationText.trim() && fields.location) setLocationText(fields.location);
    }
    setLocationQuery('');
    setLocationResults([]);
    setLocationSearching(false);
  };

  const applyQuickPlace = (name: string, mode: PlacePickMode) => {
    if (mode === 'location') setLocationText(name);
    else if (mode === 'venue') setVenueText(name);
    else setLandmarkText(name);
    setLocationQuery('');
    setLocationResults([]);
  };

  const commitLinkDraft = (raw: string) => {
    const normalized = normalizeHttpUrl(raw);
    if (!normalized) {
      setLinkDraftError('Enter a valid http(s) URL.');
      return false;
    }
    setAttachedLinkUrl(normalized);
    setLinkDraft(normalized);
    setLinkDraftError(null);
    return true;
  };

  const closeLinkSheet = () => {
    if (linkDraft.trim()) {
      if (!commitLinkDraft(linkDraft)) return;
    } else {
      setAttachedLinkUrl(null);
      setLinkDraftError(null);
    }
    setShowLinkSheet(false);
  };

  const renderThemeStrip = (compact?: boolean) => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.themeStrip, compact && styles.themeStripCompact]}
      keyboardShouldPersistTaps="always"
    >
      {themeOptions.map((option: any) => {
        const id = option.id as string;
        const selected = isStory24 ? selectedTemplateId === id : textCardStyle === id;
        const colors = isStory24 ? gradientColorsFromCss(option.background) : option.colors;
        const swatchText = option.textColor || '#FFFFFF';
        return (
          <TouchableOpacity
            key={id}
            onPress={() => {
              hapticLight();
              if (isStory24) setSelectedTemplateId(id);
              else setTextCardStyle(id as TextCardStyleId);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={[
              compact ? styles.themeThumbCompact : styles.themeThumb,
              selected && styles.themeThumbSelected,
            ]}
          >
            {colors.length >= 2 ? (
              <LinearGradient colors={colors} style={styles.themeThumbFill}>
                <Text style={[styles.themeThumbAa, { color: swatchText }]}>Aa</Text>
              </LinearGradient>
            ) : (
              <View style={[styles.themeThumbFill, { backgroundColor: colors[0] }]}>
                <Text style={[styles.themeThumbAa, { color: swatchText }]}>Aa</Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  const cardShellFallback =
    (isStory24
      ? gradientColorsFromCss(activeTemplate?.background || TEXT_ONLY_CANVAS_BG)[0]
      : TEXT_CARD_STYLES[textCardStyle].colors[0]) || '#1f1f1f';

  const renderStyledCard = (editable: boolean, opts?: { fill?: boolean }) => {
    const fill = !!opts?.fill;
    const header = (
      <View style={styles.cardHeaderBlock} collapsable={false}>
        <View style={styles.previewAvatarRing}>
          <Avatar
            src={user?.avatarUrl}
            name={user?.name || user?.handle || 'User'}
            handle={user?.handle}
            size={editable ? ox(56) : ox(64)}
          />
        </View>
        <View style={styles.previewHandleRow}>
          <Text style={[styles.previewHandle, { color: inputColor }]} numberOfLines={1}>
            {composerHandle}
          </Text>
          <VerifiedBadge accountType={resolveVerifiedAccountType(user?.accountType)} size={14} />
        </View>
      </View>
    );
    // Android: avoid setting lineHeight on TextInput — it often blanks text after paste.
    const editorTextStyle = {
      color: inputColor,
      fontSize: displayFontSize,
      ...(Platform.OS === 'ios'
        ? { lineHeight: Math.round(displayFontSize * 1.28) }
        : null),
      fontFamily: activeFont.fontFamily,
      fontWeight: activeFont.fontWeight,
      textAlign,
    } as const;
    const editor = editable ? (
      <TextInput
        value={text}
        onChangeText={(value) => setText(value.slice(0, bodyMaxLength))}
        placeholder={
          isLinkPost ? 'Paste a YouTube, TikTok, Instagram, or web link' : 'Start writing…'
        }
        placeholderTextColor={
          inputColor === '#FFFFFF' || !activeTemplate
            ? 'rgba(255,255,255,0.45)'
            : `${inputColor}99`
        }
        style={[styles.textInput, fill && styles.textInputFill, editorTextStyle]}
        multiline
        // Fill mode: scroll inside the input so paste can't push avatar/handle off-card.
        scrollEnabled={fill}
        maxLength={bodyMaxLength}
        autoFocus={composeStep === 'write'}
        textAlign={textAlign}
        textAlignVertical="top"
        underlineColorAndroid="transparent"
        importantForAutofill="no"
      />
    ) : (
      <Text
        style={[
          styles.reviewBodyText,
          {
            color: inputColor,
            fontSize: displayFontSize,
            lineHeight: Math.round(displayFontSize * 1.28),
            fontFamily: activeFont.fontFamily,
            fontWeight: activeFont.fontWeight,
            textAlign,
          },
        ]}
      >
        {text.trim()}
      </Text>
    );
    const learnMore =
      !isStory24 && attachedLinkUrl ? (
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
      ) : null;

    // Fill/write: pin avatar+handle above the editor so paste auto-scroll can't
    // bury them under a solid theme-colored (often black) empty region.
    const body = fill ? (
      <View style={styles.cardInnerFill}>
        {header}
        {editor}
        {learnMore}
        <View style={styles.previewMeta}>
          <ComposerLinkPreview text={text} />
          {isLinkPost ? (
            <Text style={styles.linkHint}>
              We’ll fetch a cover, title, and source badge for your story.
            </Text>
          ) : null}
        </View>
      </View>
    ) : (
      <View style={[styles.cardInner, !editable && styles.cardInnerReview]}>
        {header}
        {editor}
        {learnMore}
      </View>
    );

    return (
      <View
        style={[
          styles.cardShell,
          fill && styles.cardShellFill,
          { backgroundColor: cardShellFallback },
        ]}
        collapsable={false}
      >
        {isStory24 ? (
          <TemplateComposerBackground template={activeTemplate} fill={fill}>
            {body}
          </TemplateComposerBackground>
        ) : (
          <TextCardComposerBackground styleId={textCardStyle} fill={fill}>
            {body}
          </TextCardComposerBackground>
        )}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        style={styles.flex}
        // iOS only — Android adjustResize already shrinks the window above the keyboard.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={Platform.OS === 'ios'}
        keyboardVerticalOffset={0}
      >
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
          {composeStep === 'review' ? (
            <TouchableOpacity
              onPress={() => {
                setComposeStep('write');
                hapticLight();
              }}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Back</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={handleCancel} hitSlop={8} accessibilityRole="button">
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          )}
          <View style={styles.headerRight}>
            {composeStep === 'write' && isStory24 ? (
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
                  <Icon name="layers-outline" size={ox(18)} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            ) : null}
            <TouchableOpacity
              onPress={() => void handleSaveToDrafts()}
              disabled={!canPost || isSavingDraft}
            >
              <Text style={[styles.draftsText, (!canPost || isSavingDraft) && styles.headerDisabled]}>
                {isSavingDraft ? 'Saving…' : 'Drafts'}
              </Text>
            </TouchableOpacity>
            {composeStep === 'write' ? (
              <TouchableOpacity
                style={[styles.postBtn, canPost && styles.postBtnActive]}
                onPress={goToReview}
                disabled={!canPost}
              >
                <Text
                  style={[
                    styles.postBtnText,
                    canPost && styles.postBtnTextActive,
                    !canPost && styles.headerDisabled,
                  ]}
                >
                  Next
                </Text>
              </TouchableOpacity>
            ) : (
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
                  <ActivityIndicator size="small" color="#111111" />
                ) : (
                  <Text
                    style={[
                      styles.postBtnText,
                      canPost && styles.postBtnTextActive,
                      !canPost && styles.headerDisabled,
                    ]}
                  >
                    {isStory24 ? 'Post Short' : scheduledAt ? 'Schedule' : 'Post'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>

        {composeStep === 'review' && !isStory24 && scheduledAt ? (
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

        {composeStep === 'write' ? (
          <View style={styles.writeStage}>
            <View style={styles.writeCardFrame}>{renderStyledCard(true, { fill: true })}</View>

            <View
              style={[
                styles.keyboardAccessory,
                {
                  // Flush to keyboard when open; safe-area only when closed.
                  paddingBottom: keyboardOpen ? 0 : Math.max(insets.bottom, 8),
                },
              ]}
            >
              {/* Write step: text tools only — Theme / Location / Tag live on Review. */}
              <View style={styles.accessoryRow}>
                <TouchableOpacity
                  style={styles.accessoryPill}
                  onPress={cycleFontStyle}
                  accessibilityRole="button"
                  accessibilityLabel={`Font ${activeFont.label}`}
                >
                  <Text style={styles.accessoryAa}>Aa</Text>
                  <Text style={styles.accessoryPillText}>{activeFont.label}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.accessoryPill}
                  onPress={cycleAlign}
                  accessibilityRole="button"
                  accessibilityLabel="Align"
                >
                  <Icon
                    name={textAlign === 'center' ? 'menu-outline' : 'text-outline'}
                    size={ox(14)}
                    color="#FFFFFF"
                  />
                  <Text style={styles.accessoryPillText}>
                    {textAlign === 'center' ? 'Center' : 'Left'}
                  </Text>
                </TouchableOpacity>
                <Text
                  style={[
                    styles.accessoryCounter,
                    text.length > bodyMaxLength - 20
                      ? text.length >= bodyMaxLength
                        ? styles.counterDanger
                        : styles.counterWarn
                      : null,
                  ]}
                >
                  {text.length}/{bodyMaxLength}
                </Text>
                <View style={styles.accessorySpacer} />
                <TouchableOpacity
                  style={styles.accessoryDonePill}
                  onPress={() => Keyboard.dismiss()}
                  accessibilityRole="button"
                  accessibilityLabel="Hide keyboard"
                >
                  <Text style={styles.accessoryDonePillText}>⌄</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[
              styles.reviewScrollContent,
              { paddingBottom: Math.max(insets.bottom, 20) + ox(24) },
            ]}
            keyboardShouldPersistTaps="always"
          >
            {renderStyledCard(false)}

            {!forcedStory24 ? (
              <View style={styles.destSegment} accessibilityRole="tablist">
                <TouchableOpacity
                  style={[
                    styles.destSegmentTab,
                    publishDestination === 'feed' && styles.destSegmentTabOn,
                  ]}
                  onPress={() => {
                    setPublishDestination('feed');
                    hapticLight();
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: publishDestination === 'feed' }}
                >
                  <Icon
                    name="newspaper-outline"
                    size={ox(15)}
                    color={publishDestination === 'feed' ? '#111111' : '#9CA3AF'}
                  />
                  <Text
                    style={[
                      styles.destSegmentText,
                      publishDestination === 'feed' && styles.destSegmentTextOn,
                    ]}
                  >
                    Newsfeed
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.destSegmentTab,
                    publishDestination === 'shorts' && styles.destSegmentTabOn,
                  ]}
                  onPress={() => {
                    setPublishDestination('shorts');
                    hapticLight();
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: publishDestination === 'shorts' }}
                >
                  <Icon
                    name="sparkles-outline"
                    size={ox(15)}
                    color={publishDestination === 'shorts' ? '#111111' : '#9CA3AF'}
                  />
                  <Text
                    style={[
                      styles.destSegmentText,
                      publishDestination === 'shorts' && styles.destSegmentTextOn,
                    ]}
                  >
                    Shorts
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.metaGroup}>
              <TouchableOpacity
                style={styles.metaRow}
                onPress={() => setShowTagPeopleSheet(true)}
                accessibilityRole="button"
                accessibilityLabel="Tag people"
              >
                <Icon name="person-add-outline" size={22} color="#FFFFFF" />
                <View style={styles.metaRowBody}>
                  <Text style={styles.metaRowLabel}>Tag people</Text>
                  {peopleBadge ? (
                    <Text style={styles.metaRowMeta} numberOfLines={1}>
                      {peopleBadge}
                    </Text>
                  ) : null}
                </View>
                <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.metaRow}
                onPress={() => {
                  setLocationQuery('');
                  setLocationResults([]);
                  setPlaceMode('location');
                  setShowLocationSheet(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Add location"
              >
                <Icon name="location-outline" size={22} color="#FFFFFF" />
                <View style={styles.metaRowBody}>
                  <Text style={styles.metaRowLabel}>Add location</Text>
                  {placeBadge ? (
                    <Text style={styles.metaRowMeta} numberOfLines={1}>
                      {placeBadge}
                    </Text>
                  ) : null}
                </View>
                <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
              </TouchableOpacity>
              {locationChips.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                  keyboardShouldPersistTaps="handled"
                >
                  {locationChips.map((chip) => {
                    const on = locationText.trim().toLowerCase() === chip.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={chip}
                        style={[styles.chip, on && styles.chipOn]}
                        onPress={() => setLocationText(chip)}
                        accessibilityRole="button"
                        accessibilityLabel={chip}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                          {chip}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : null}
              {!isStory24 ? (
                <TouchableOpacity
                  style={styles.metaRow}
                  onPress={() => {
                    setLinkDraft(attachedLinkUrl || '');
                    setLinkDraftError(null);
                    setShowLinkSheet(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Learn more link"
                >
                  <Icon name="link-outline" size={22} color="#FFFFFF" />
                  <View style={styles.metaRowBody}>
                    <Text style={styles.metaRowLabel}>Learn more link</Text>
                    {attachedLinkUrl ? (
                      <Text style={styles.metaRowMeta} numberOfLines={1}>
                        {attachedLinkUrl}
                      </Text>
                    ) : null}
                  </View>
                  <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                </TouchableOpacity>
              ) : null}
              {!isStory24 ? (
                <TouchableOpacity
                  style={styles.metaRow}
                  onPress={() => setScheduleSheetOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Schedule post"
                >
                  <Icon name="time-outline" size={22} color="#FFFFFF" />
                  <View style={styles.metaRowBody}>
                    <Text style={styles.metaRowLabel}>Schedule post</Text>
                    {scheduledLabel ? (
                      <Text style={styles.metaRowMeta} numberOfLines={1}>
                        {scheduledLabel}
                      </Text>
                    ) : null}
                  </View>
                  {scheduledLabel ? (
                    <TouchableOpacity
                      onPress={() => setScheduledAt(null)}
                      hitSlop={8}
                      accessibilityLabel="Clear schedule"
                    >
                      <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                    </TouchableOpacity>
                  ) : (
                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                  )}
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.reviewThemeBlock}>
              <View style={styles.metaRow}>
                <Icon name="color-palette-outline" size={22} color="#FFFFFF" />
                <View style={styles.metaRowBody}>
                  <Text style={styles.metaRowLabel}>Style</Text>
                </View>
              </View>
              {renderThemeStrip(true)}
            </View>

            <View style={styles.previewMeta}>
              <ComposerLinkPreview text={text} />
            </View>
          </ScrollView>
        )}
      </KeyboardAvoidingView>

      <Modal
        visible={showLinkSheet && !isStory24}
        transparent
        animationType="slide"
        onRequestClose={closeLinkSheet}
      >
        <Pressable style={styles.matteScrim} onPress={closeLinkSheet}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.matteAvoid}
          >
            <Pressable
              style={[styles.matteSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}
              onPress={() => undefined}
            >
              <View style={styles.matteHandle} />
              <View style={styles.matteHeader}>
                <Text style={styles.matteTitle}>Learn more link</Text>
                <TouchableOpacity onPress={closeLinkSheet} accessibilityLabel="Close">
                  <Text style={styles.matteDone}>Done</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.matteHint}>
                Attach a URL so a Learn more sticker appears under your caption.
              </Text>
              <TextInput
                value={linkDraft}
                onChangeText={(next) => {
                  setLinkDraft(next);
                  if (linkDraftError) setLinkDraftError(null);
                  const normalized = normalizeHttpUrl(next);
                  if (normalized) setAttachedLinkUrl(normalized);
                  else if (!next.trim()) setAttachedLinkUrl(null);
                }}
                onBlur={() => {
                  if (linkDraft.trim()) commitLinkDraft(linkDraft);
                }}
                placeholder="Paste https://…"
                placeholderTextColor="rgba(255,255,255,0.4)"
                style={styles.matteLinkInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="done"
              />
              {linkDraftError ? <Text style={styles.matteLinkError}>{linkDraftError}</Text> : null}
              <View style={styles.matteLinkActions}>
                <TouchableOpacity
                  style={styles.matteLinkBtn}
                  onPress={() => {
                    void (async () => {
                      try {
                        const clip = (await Clipboard.getString()).trim();
                        if (!clip) {
                          gazetteerAlert('Clipboard empty', 'Copy a link first, then tap Paste.');
                          return;
                        }
                        setLinkDraft(clip);
                        commitLinkDraft(clip);
                        hapticLight();
                      } catch {
                        gazetteerAlert('Paste failed', 'Could not read your clipboard.');
                      }
                    })();
                  }}
                >
                  <Text style={styles.matteLinkBtnText}>Paste</Text>
                </TouchableOpacity>
                {attachedLinkUrl || linkDraft ? (
                  <TouchableOpacity
                    style={styles.matteLinkBtn}
                    onPress={() => {
                      setAttachedLinkUrl(null);
                      setLinkDraft('');
                      setLinkDraftError(null);
                    }}
                  >
                    <Text style={styles.matteLinkBtnText}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      <Modal
        visible={showLocationSheet}
        animationType="slide"
        onRequestClose={closeLocationSheet}
        statusBarTranslucent
      >
        <LinearGradient
          colors={[...DISCOVER_CANVAS_COLORS]}
          locations={[...DISCOVER_CANVAS_LOCATIONS]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.locationRoot}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={[styles.locationBody, { paddingBottom: Math.max(insets.bottom, 12) }]}
          >
            <View style={[styles.locationHeader, { paddingTop: Math.max(insets.top, 10) }]}>
              <TouchableOpacity
                style={styles.locationHeaderBtn}
                onPress={closeLocationSheet}
                accessibilityRole="button"
                accessibilityLabel="Close location picker"
              >
                <Icon name="close" size={24} color="#FFFFFF" />
              </TouchableOpacity>
              <Text style={styles.locationHeaderTitle}>
                {placeMode === 'venue'
                  ? 'Select a venue'
                  : placeMode === 'landmark'
                    ? 'Select a landmark'
                    : 'Select a location'}
              </Text>
              <TouchableOpacity
                style={styles.locationHeaderBtn}
                onPress={closeLocationSheet}
                accessibilityRole="button"
                accessibilityLabel="Done selecting location"
              >
                <Text style={styles.locationHeaderDone}>Done</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.locationSearchWrap}>
              <Icon name="search" size={18} color="#8E8E93" />
              <TextInput
                value={locationQuery}
                onChangeText={setLocationQuery}
                placeholder={
                  placeMode === 'venue'
                    ? 'Search for a venue...'
                    : placeMode === 'landmark'
                      ? 'Search for a landmark...'
                      : 'Search for a location...'
                }
                placeholderTextColor="#8E8E93"
                style={styles.locationSearchInput}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
              />
            </View>
            <View style={styles.placeModeRow}>
              {PLACE_MODE_CHIPS.map((chip) => {
                const on = placeMode === chip.id;
                return (
                  <TouchableOpacity
                    key={chip.id}
                    style={[styles.placeModeChip, on && styles.placeModeChipOn]}
                    onPress={() => {
                      setPlaceMode(chip.id);
                      setLocationResults([]);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={chip.label}
                  >
                    <Icon name={chip.icon} size={15} color={on ? '#111111' : '#FFFFFF'} />
                    <Text style={[styles.placeModeText, on && styles.placeModeTextOn]}>{chip.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.locationList}>
              {locationText.trim() || venueText.trim() || landmarkText.trim() ? (
                <View style={styles.selectedPlaces}>
                  {locationText.trim() ? (
                    <TouchableOpacity
                      style={styles.selectedPlaceRow}
                      onPress={() => setLocationText('')}
                    >
                      <Text style={styles.selectedPlaceLabel}>Location</Text>
                      <Text style={styles.selectedPlaceValue} numberOfLines={1}>
                        {locationText.trim()}
                      </Text>
                      <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                    </TouchableOpacity>
                  ) : null}
                  {venueText.trim() ? (
                    <TouchableOpacity
                      style={styles.selectedPlaceRow}
                      onPress={() => setVenueText('')}
                    >
                      <Text style={styles.selectedPlaceLabel}>Venue</Text>
                      <Text style={styles.selectedPlaceValue} numberOfLines={1}>
                        {venueText.trim()}
                      </Text>
                      <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                    </TouchableOpacity>
                  ) : null}
                  {landmarkText.trim() ? (
                    <TouchableOpacity
                      style={styles.selectedPlaceRow}
                      onPress={() => setLandmarkText('')}
                    >
                      <Text style={styles.selectedPlaceLabel}>Landmark</Text>
                      <Text style={styles.selectedPlaceValue} numberOfLines={1}>
                        {landmarkText.trim()}
                      </Text>
                      <Icon name="close" size={16} color="rgba(255,255,255,0.55)" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
              {locationQuery.trim().length < PLACE_SEARCH_MIN_CHARS
                ? (placeMode === 'venue'
                    ? QUICK_VENUES
                    : placeMode === 'landmark'
                      ? QUICK_LANDMARKS
                      : locationChips
                  ).map((chip) => (
                    <TouchableOpacity
                      key={chip}
                      style={styles.locationRow}
                      onPress={() => applyQuickPlace(chip, placeMode)}
                    >
                      <Icon
                        name={
                          placeMode === 'venue'
                            ? 'business-outline'
                            : placeMode === 'landmark'
                              ? 'flag-outline'
                              : 'location-outline'
                        }
                        size={22}
                        color="#FFFFFF"
                      />
                      <View style={styles.locationCopy}>
                        <Text style={styles.locationTitle}>{chip}</Text>
                      </View>
                    </TouchableOpacity>
                  ))
                : null}
              {locationSearching && locationResults.length === 0 ? (
                <ActivityIndicator color="#FFFFFF" style={styles.locationLoader} />
              ) : null}
              {locationQuery.trim().length >= PLACE_SEARCH_MIN_CHARS &&
              !locationSearching &&
              locationResults.length === 0 ? (
                <Text style={styles.locationEmpty}>No places found</Text>
              ) : null}
              {locationResults.map((row, index) => {
                const title = row.display_name || row.name.split(',')[0];
                const meta = [row.city, row.country].filter(Boolean).join(', ');
                const iconName =
                  placeMode === 'venue'
                    ? 'business-outline'
                    : placeMode === 'landmark'
                      ? 'flag-outline'
                      : 'location-outline';
                return (
                  <TouchableOpacity
                    key={`${row.place_id || row.type}-${row.name}-${index}`}
                    style={styles.locationRow}
                    onPress={() => applyPlacePick(row, placeMode)}
                  >
                    <Icon name={iconName} size={22} color="#FFFFFF" />
                    <View style={styles.locationCopy}>
                      <Text style={styles.locationTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      {meta && meta.toLowerCase() !== title.toLowerCase() ? (
                        <Text style={styles.locationMeta} numberOfLines={1}>
                          {meta}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </KeyboardAvoidingView>
        </LinearGradient>
      </Modal>

      <UserTaggingModalNative
        visible={showTagPeopleSheet}
        onClose={() => setShowTagPeopleSheet(false)}
        taggedUsers={taggedUsers}
        presentation="fullscreen"
        onTaggedUsersChange={setTaggedUsers}
        onSelectUser={(handle) => addTaggedUser(handle)}
      />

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
      <GazetteerMenuSheet
        visible={leaveSheetOpen}
        title="Leave composer?"
        subtitle="Save your text as a draft or discard changes."
        cancelLabel="Keep editing"
        onDismiss={() => setLeaveSheetOpen(false)}
        options={[
          {
            label: 'Discard',
            destructive: true,
            icon: 'trash-outline',
            onPress: () => navigation.goBack(),
          },
          {
            label: 'Save draft',
            icon: 'folder-outline',
            onPress: () => void handleSaveToDrafts(),
          },
        ]}
      />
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
    backgroundColor: '#1f1f1f',
  },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ox(16),
    paddingBottom: ox(12),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    backgroundColor: '#1f1f1f',
    overflow: 'visible',
    zIndex: 10,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(12),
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
    minWidth: ox(64),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  postBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  postBtnText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: ox(14),
    fontWeight: '700',
  },
  postBtnTextActive: {
    color: '#111111',
  },
  writeStage: {
    flex: 1,
  },
  writeCardFrame: {
    flex: 1,
    marginHorizontal: ox(16),
    marginVertical: ox(10),
    minHeight: 0,
  },
  reviewScrollContent: {
    paddingTop: ox(12),
  },
  themeStrip: {
    paddingHorizontal: ox(12),
    gap: ox(8),
    alignItems: 'center',
  },
  themeStripCompact: {
    paddingVertical: ox(8),
  },
  themeThumb: {
    width: ox(40),
    height: ox(52),
    borderRadius: ox(10),
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  themeThumbCompact: {
    width: ox(36),
    height: ox(44),
    borderRadius: ox(8),
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  themeThumbSelected: {
    borderColor: '#FFFFFF',
  },
  themeThumbFill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeThumbAa: {
    fontSize: ox(12),
    fontWeight: '700',
  },
  cardShell: {
    marginHorizontal: ox(16),
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 10 },
      },
      android: { elevation: 8 },
    }),
  },
  cardShellFill: {
    flex: 1,
    marginHorizontal: 0,
    marginVertical: 0,
    minHeight: 0,
  },
  cardInner: {
    width: '100%',
    alignItems: 'center',
    minHeight: ox(220),
    paddingBottom: ox(20),
  },
  cardInnerFill: {
    flex: 1,
    width: '100%',
    minHeight: 0,
    alignItems: 'center',
  },
  cardInnerReview: {
    minHeight: ox(280),
    paddingBottom: ox(28),
  },
  cardHeaderBlock: {
    alignItems: 'center',
    width: '100%',
    flexShrink: 0,
    zIndex: 2,
  },
  reviewBodyText: {
    width: '100%',
  },
  keyboardAccessory: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.12)',
    backgroundColor: '#171717',
  },
  accessoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(10),
    paddingHorizontal: ox(12),
    paddingVertical: ox(10),
    width: '100%',
  },
  accessorySpacer: {
    flex: 1,
    minWidth: ox(8),
  },
  accessoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(6),
    paddingHorizontal: ox(12),
    paddingVertical: ox(8),
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    flexShrink: 0,
  },
  accessoryPillText: {
    color: '#FFFFFF',
    fontSize: ox(12),
    fontWeight: '600',
  },
  accessoryAa: {
    color: '#FFFFFF',
    fontSize: ox(13),
    fontWeight: '800',
  },
  accessoryCounter: {
    color: '#9CA3AF',
    fontSize: ox(12),
    fontWeight: '600',
    marginLeft: ox(2),
    flexShrink: 0,
  },
  accessoryDonePill: {
    minWidth: ox(40),
    height: ox(34),
    paddingHorizontal: ox(12),
    borderRadius: ox(17),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    flexShrink: 0,
  },
  accessoryDonePillText: {
    color: '#FFFFFF',
    fontSize: ox(16),
    fontWeight: '700',
    marginTop: -2,
  },
  reviewThemeBlock: {
    marginTop: 4,
    paddingBottom: 8,
  },
  previewAvatarRing: {
    padding: 0,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    backgroundColor: 'transparent',
  },
  previewHandleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ox(6),
    marginTop: ox(12),
    marginBottom: ox(16),
    maxWidth: '100%',
    paddingHorizontal: ox(8),
  },
  previewHandle: {
    fontSize: ox(15),
    fontWeight: '700',
    maxWidth: '80%',
  },
  composerSurface: {
    position: 'relative',
    width: '100%',
    minHeight: ox(220),
  },
  composerSurfaceFill: {
    flex: 1,
    minHeight: 0,
    alignSelf: 'stretch',
  },
  composerSurfaceInCard: {
    borderRadius: 24,
    overflow: 'hidden',
  },
  composerContent: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: ox(22),
    paddingTop: ox(22),
    paddingBottom: ox(22),
    zIndex: 1,
  },
  composerContentFill: {
    flex: 1,
    width: '100%',
    minHeight: 0,
    alignItems: 'center',
    paddingHorizontal: ox(22),
    paddingTop: ox(22),
    paddingBottom: ox(16),
    zIndex: 1,
  },
  textInput: {
    width: '100%',
    minHeight: ox(96),
    padding: 0,
    margin: 0,
    // Avoid Android focus flash remounting the surface.
    backgroundColor: 'transparent',
  },
  textInputFill: {
    flex: 1,
    alignSelf: 'stretch',
    width: '100%',
    minHeight: ox(120),
  },
  destSegment: {
    marginHorizontal: ox(16),
    marginTop: ox(14),
    flexDirection: 'row',
    backgroundColor: '#16181D',
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  destSegmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ox(6),
    paddingVertical: ox(10),
    borderRadius: 10,
  },
  destSegmentTabOn: {
    backgroundColor: '#FFFFFF',
  },
  destSegmentText: {
    color: '#9CA3AF',
    fontSize: ox(13),
    fontWeight: '600',
  },
  destSegmentTextOn: {
    color: '#111111',
    fontWeight: '700',
  },
  metaGroup: {
    marginTop: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    gap: 12,
  },
  metaRowBody: {
    flex: 1,
  },
  metaRowLabel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '500',
  },
  metaRowMeta: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    marginTop: 2,
  },
  chipRow: {
    paddingHorizontal: 16,
    paddingBottom: 4,
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#2A2A2C',
    maxWidth: 180,
  },
  chipOn: {
    backgroundColor: '#FFFFFF',
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '500',
  },
  chipTextOn: {
    color: '#111111',
  },
  previewMeta: {
    paddingHorizontal: ox(16),
    paddingTop: ox(12),
  },
  composerLearnMore: {
    marginTop: ox(18),
    alignSelf: 'center',
    maxWidth: ox(168),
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
  detailInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 14,
    paddingVertical: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    color: '#FFFFFF',
    fontSize: ox(14),
  },
  tagSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(8),
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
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
  sheetClearBtn: {
    alignSelf: 'flex-start',
    marginTop: ox(8),
    paddingVertical: ox(8),
    paddingHorizontal: ox(4),
  },
  sheetClearText: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: ox(13),
    fontWeight: '600',
  },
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
  matteScrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  matteAvoid: {
    justifyContent: 'flex-end',
  },
  matteSheet: {
    backgroundColor: '#1C1C1E',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 8,
    maxHeight: '78%',
  },
  matteHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.35)',
    marginBottom: 12,
  },
  matteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  matteTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  matteDone: {
    color: '#6C8CFF',
    fontSize: 16,
    fontWeight: '700',
  },
  matteHint: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13,
    marginBottom: 12,
  },
  matteLinkInput: {
    color: '#FFFFFF',
    fontSize: 16,
    backgroundColor: '#2A2A2C',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  matteLinkError: {
    color: '#FCA5A5',
    fontSize: 13,
    marginTop: 8,
  },
  matteLinkActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    marginBottom: 8,
  },
  matteLinkBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  matteLinkBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  locationRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  locationBody: {
    flex: 1,
  },
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  locationHeaderBtn: {
    minWidth: 56,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  locationHeaderDone: {
    color: '#6C8CFF',
    fontSize: 16,
    fontWeight: '700',
  },
  locationSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#2C2C2E',
    gap: 8,
  },
  locationSearchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 16,
    paddingVertical: 11,
  },
  placeModeRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  placeModeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: '#2A2A2C',
  },
  placeModeChipOn: {
    backgroundColor: '#FFFFFF',
  },
  placeModeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  placeModeTextOn: {
    color: '#111111',
  },
  selectedPlaces: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    backgroundColor: '#1C1C1E',
    overflow: 'hidden',
  },
  selectedPlaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectedPlaceLabel: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    fontWeight: '700',
    width: 72,
  },
  selectedPlaceValue: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  locationList: {
    flex: 1,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  locationCopy: {
    flex: 1,
  },
  locationTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  locationMeta: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 13,
    marginTop: 2,
  },
  locationLoader: {
    marginTop: 24,
  },
  locationEmpty: {
    color: '#8E8E93',
    textAlign: 'center',
    paddingVertical: 24,
    fontSize: 14,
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
