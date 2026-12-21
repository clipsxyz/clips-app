import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type KeyboardEvent,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/Auth';
import PostLinkPreviewCard from '../components/PostLinkPreviewCard.native';
import { useLinkPreview } from '../hooks/useLinkPreview';
import { publishTextStory24 } from '../utils/publishStoryNative';
import { hapticLight, hapticSuccess } from '../utils/hapticsNative';
import {
  extractFirstHttpUrl,
  fallbackLinkPreview,
  isRichLinkPreview,
  linkAttachmentHostLabel,
  normalizeHttpUrl,
} from '../utils/linkPreview';
import { ox } from '../constants/nativeOpticalScale';
import { navigateMainTab } from '../navigation/mainTabs';
import {
  STORY_LINK_SHARE_CANVAS_COLORS,
  STORY_LINK_SHARE_CANVAS_CSS,
} from '../utils/discoverAmbientPalette';

function hostHintFromDraft(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const resolved = normalizeHttpUrl(trimmed);
  if (resolved) return linkAttachmentHostLabel(resolved);
  const extracted = extractFirstHttpUrl(trimmed) || extractFirstHttpUrl(`https://${trimmed}`);
  if (extracted) return linkAttachmentHostLabel(extracted);
  const bare = trimmed.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
  if (bare.includes('.') && bare.length > 2) return bare.replace(/^www\./i, '');
  return null;
}

function linkDraftErrorMessage(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (normalizeHttpUrl(trimmed)) return null;
  const scheme = trimmed.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'http' && scheme !== 'https') {
    return 'Only http and https links are supported.';
  }
  return 'Enter a valid http(s) URL.';
}

async function readClipboardText(): Promise<string> {
  let clip = await Clipboard.getString();
  if (!String(clip || '').trim()) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    clip = await Clipboard.getString();
  }
  return String(clip || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

export default function StoryLinkCreateScreen({ navigation }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [linkUrl, setLinkUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [urlTouched, setUrlTouched] = useState(false);
  const noteInputRef = useRef<TextInput>(null);
  const compactAndroid = Platform.OS === 'android' && windowHeight <= 840;

  const resolvedUrl = useMemo(() => normalizeHttpUrl(linkUrl), [linkUrl]);
  const urlError = linkDraftErrorMessage(linkUrl);
  const { preview: fetchedPreview, loading } = useLinkPreview(resolvedUrl || '', { debounceMs: 0 });
  const preview = fetchedPreview || (resolvedUrl ? fallbackLinkPreview(resolvedUrl) : null);
  const canShare = Boolean(resolvedUrl) && !isSubmitting;
  const noteLive = caption.trim();
  const hostHint = useMemo(() => hostHintFromDraft(linkUrl), [linkUrl]);
  const keyboardOpen = keyboardHeight > 0;
  const showUrlError = Boolean(urlError) && (urlTouched || linkUrl.trim().length >= 4);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e: KeyboardEvent) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    };
    const onHide = () => setKeyboardHeight(0);
    const subShow = Keyboard.addListener(showEvent, onShow);
    const subHide = Keyboard.addListener(hideEvent, onHide);
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  const applyLinkDraft = useCallback((raw: string) => {
    const trimmed = raw
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .trim();
    const normalized = normalizeHttpUrl(trimmed);
    setLinkUrl(normalized || trimmed);
    setUrlTouched(Boolean(trimmed) && !normalized);
  }, []);

  const handlePaste = useCallback(async () => {
    try {
      const clip = await readClipboardText();
      if (!clip) {
        gazetteerAlert('Clipboard empty', 'Copy a link first, then tap Paste.');
        return;
      }
      applyLinkDraft(clip);
      hapticLight();
    } catch {
      gazetteerAlert('Paste failed', 'Could not read your clipboard.');
    }
  }, [applyLinkDraft]);

  const handleClose = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('InstantCreate');
  }, [navigation]);

  const handleShare = useCallback(async () => {
    if (!resolvedUrl) {
      gazetteerAlert('Add a link', 'Paste a YouTube, TikTok, Instagram, or web URL.');
      return;
    }
    if (!user) {
      gazetteerAlert('Login required', 'Please log in to share to your story.');
      return;
    }
    const note = caption.trim();
    const text = note ? `${note}\n${resolvedUrl}` : resolvedUrl;
    setIsSubmitting(true);
    try {
      await publishTextStory24({
        userId: user.id,
        userHandle: user.handle,
        text,
        textStyle: {
          color: '#ffffff',
          size: 'medium',
          background: STORY_LINK_SHARE_CANVAS_CSS,
        },
        // Only send a rich composer preview (real thumb / title). Sparse Instagram
        // chips must not short-circuit Laravel's scrape into a permanent fallback card.
        linkPreview: isRichLinkPreview(fetchedPreview) ? fetchedPreview ?? undefined : undefined,
      });
      hapticSuccess();
      navigateMainTab(navigation, 'Home', { forceRefreshAt: Date.now() });
    } catch (err: any) {
      gazetteerAlert('Share failed', err?.message || 'Could not add this link to your story.');
    } finally {
      setIsSubmitting(false);
    }
  }, [caption, fetchedPreview, navigation, resolvedUrl, user]);

  const bodyPadBottom = keyboardOpen ? ox(8) : Math.max(insets.bottom, ox(12));
  const stageMaxHeight = compactAndroid
    ? Math.round(windowHeight * (keyboardOpen ? 0.28 : 0.4))
    : undefined;

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
      >
        <View
          style={[
            styles.body,
            {
              paddingBottom: bodyPadBottom,
            },
          ]}
        >
          <View style={[styles.header, { paddingTop: Math.max(insets.top, ox(12)) }]}>
            <TouchableOpacity onPress={handleClose} hitSlop={10} accessibilityLabel="Cancel">
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Shorts</Text>
            <TouchableOpacity
              style={[styles.shareBtn, canShare && styles.shareBtnActive]}
              onPress={() => {
                if (!resolvedUrl) {
                  setUrlTouched(true);
                  return;
                }
                void handleShare();
              }}
              disabled={isSubmitting}
              accessibilityLabel="Share to Shorts"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#111827" />
              ) : (
                <Text style={[styles.shareBtnText, !canShare && styles.shareBtnTextDisabled]}>
                  Share to Shorts
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollBody}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
          <View
            style={[
              styles.stageSlot,
              keyboardOpen ? styles.stageSlotCompact : styles.stageSlotExpanded,
              compactAndroid ? styles.stageSlotAndroid : null,
              stageMaxHeight ? { maxHeight: stageMaxHeight } : null,
            ]}
          >
            <View style={styles.stageShell}>
              <LinearGradient
                colors={['#070B10', '#0C1218', '#101820']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={[...STORY_LINK_SHARE_CANVAS_COLORS]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.stageGlowMain}
              />
              <LinearGradient
                colors={['rgba(124,58,237,0.48)', 'transparent']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.85, y: 0.9 }}
                style={styles.stageGlowTeal}
              />
              <LinearGradient
                colors={['transparent', 'rgba(219,39,119,0.36)']}
                start={{ x: 0.2, y: 0.1 }}
                end={{ x: 1, y: 1 }}
                style={styles.stageGlowGold}
              />

              <View
                style={[
                  styles.stageContent,
                  keyboardOpen || compactAndroid ? styles.stageContentCompact : null,
                ]}
              >
                {noteLive ? (
                  <Text
                    style={[styles.noteOnStage, (keyboardOpen || compactAndroid) && styles.noteOnStageCompact]}
                    numberOfLines={keyboardOpen ? 2 : 3}
                  >
                    {noteLive}
                  </Text>
                ) : null}

                {preview ? (
                  <View style={styles.cardWrap}>
                    <PostLinkPreviewCard preview={preview} compact={keyboardOpen || compactAndroid} />
                  </View>
                ) : (
                  <View style={styles.emptyCard}>
                    <View
                      style={[
                        styles.emptyIcon,
                        (keyboardOpen || compactAndroid) && styles.emptyIconCompact,
                      ]}
                    >
                      <Icon
                        name="link-outline"
                        size={keyboardOpen || compactAndroid ? ox(26) : ox(34)}
                        color="#FFFFFF"
                      />
                    </View>
                    <Text
                      style={[
                        styles.emptyTitle,
                        (keyboardOpen || compactAndroid) && styles.emptyTitleCompact,
                      ]}
                    >
                      Share a link
                    </Text>
                    {!keyboardOpen && !compactAndroid ? (
                      <Text style={styles.emptyBody}>
                        Paste a YouTube, TikTok, Instagram, or web URL. The share card shows on
                        your Shorts.
                      </Text>
                    ) : null}
                    {hostHint ? (
                      <View
                        style={[styles.urlPill, keyboardOpen && styles.urlPillCompact]}
                      >
                        <Icon
                          name="globe-outline"
                          size={ox(14)}
                          color="rgba(255,255,255,0.9)"
                        />
                        <Text style={styles.urlPillText} numberOfLines={1}>
                          {hostHint}
                        </Text>
                      </View>
                    ) : null}
                    {loading ? (
                      <ActivityIndicator
                        style={styles.emptySpinner}
                        color="rgba(255,255,255,0.75)"
                      />
                    ) : null}
                  </View>
                )}
              </View>
            </View>
          </View>

          <View
            style={[
              styles.composer,
              keyboardOpen ? styles.composerCompact : null,
            ]}
          >
            <Text style={[styles.label, keyboardOpen && styles.labelCompact]}>Link</Text>
            <View style={[styles.urlRow, keyboardOpen && styles.urlRowCompact]}>
              <Icon name="link-outline" size={ox(18)} color="rgba(255,255,255,0.55)" />
              <TextInput
                value={linkUrl}
                onChangeText={(next) => {
                  setLinkUrl(next);
                  if (urlTouched && normalizeHttpUrl(next)) setUrlTouched(false);
                }}
                onBlur={() => {
                  if (linkUrl.trim()) applyLinkDraft(linkUrl);
                  else setUrlTouched(false);
                }}
                placeholder="https://…"
                placeholderTextColor="#6B7280"
                style={[styles.urlInput, keyboardOpen && styles.inputCompact]}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
                keyboardType="url"
                returnKeyType="next"
                onSubmitEditing={() => {
                  if (linkUrl.trim()) applyLinkDraft(linkUrl);
                  noteInputRef.current?.focus();
                }}
                blurOnSubmit={false}
              />
              <TouchableOpacity
                style={styles.pasteBtn}
                onPress={() => void handlePaste()}
                accessibilityRole="button"
                accessibilityLabel="Paste from clipboard"
              >
                <Text style={styles.pasteBtnText}>Paste</Text>
              </TouchableOpacity>
            </View>
            {showUrlError ? (
              <Text style={styles.urlError}>{urlError}</Text>
            ) : (
              <Text style={styles.urlHint}>Paste a link or type a domain like example.com</Text>
            )}

            <Text
              style={[
                styles.label,
                styles.noteLabel,
                keyboardOpen && styles.labelCompact,
                keyboardOpen && styles.noteLabelCompact,
              ]}
            >
              Note (optional)
            </Text>
            <TextInput
              ref={noteInputRef}
              value={caption}
              onChangeText={setCaption}
              placeholder="Add a line above the card"
              placeholderTextColor="#6B7280"
              style={[styles.noteInput, keyboardOpen && styles.inputCompact]}
              maxLength={120}
              returnKeyType="done"
            />
          </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  flex: { flex: 1 },
  body: { flex: 1, minHeight: 0 },
  scrollBody: { flexGrow: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ox(16),
    paddingBottom: ox(10),
  },
  cancelText: { color: '#FFFFFF', fontSize: ox(16), fontWeight: '500' },
  headerTitle: { color: '#FFFFFF', fontSize: ox(16), fontWeight: '700' },
  shareBtn: {
    minWidth: ox(118),
    height: ox(34),
    paddingHorizontal: ox(12),
    borderRadius: ox(17),
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareBtnActive: { backgroundColor: '#FFFFFF' },
  shareBtnText: { color: '#111827', fontSize: ox(13), fontWeight: '700' },
  shareBtnTextDisabled: { color: 'rgba(255,255,255,0.45)' },
  stageSlot: {
    flexGrow: 1,
    minHeight: ox(220),
    paddingHorizontal: ox(16),
  },
  stageSlotExpanded: {
    paddingBottom: ox(12),
  },
  stageSlotCompact: {
    paddingBottom: ox(6),
    minHeight: ox(148),
  },
  stageSlotAndroid: {
    minHeight: ox(168),
  },
  stageShell: {
    flex: 1,
    minHeight: ox(160),
    borderRadius: ox(22),
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  stageGlowMain: {
    ...StyleSheet.absoluteFill,
    opacity: 0.22,
  },
  stageGlowTeal: {
    position: 'absolute',
    top: -ox(40),
    left: -ox(30),
    width: '78%',
    height: '70%',
    borderRadius: ox(180),
  },
  stageGlowGold: {
    position: 'absolute',
    right: -ox(36),
    bottom: -ox(48),
    width: '70%',
    height: '65%',
    borderRadius: ox(180),
  },
  stageContent: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: ox(14),
    paddingVertical: ox(22),
    justifyContent: 'center',
    gap: ox(14),
  },
  stageContentCompact: {
    paddingVertical: ox(10),
    gap: ox(8),
  },
  noteOnStage: {
    color: '#FFFFFF',
    fontSize: ox(17),
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: ox(24),
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    paddingHorizontal: ox(8),
  },
  noteOnStageCompact: {
    fontSize: ox(15),
    lineHeight: ox(20),
  },
  cardWrap: { width: '100%', maxHeight: '100%' },
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: ox(14),
  },
  emptyIcon: {
    width: ox(68),
    height: ox(68),
    borderRadius: ox(34),
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: ox(12),
  },
  emptyIconCompact: {
    width: ox(48),
    height: ox(48),
    borderRadius: ox(24),
    marginBottom: ox(6),
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: ox(22),
    fontWeight: '700',
    marginBottom: ox(8),
    letterSpacing: 0.2,
  },
  emptyTitleCompact: {
    fontSize: ox(17),
    marginBottom: ox(0),
  },
  emptyBody: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: ox(14),
    lineHeight: ox(20),
    textAlign: 'center',
  },
  urlPill: {
    marginTop: ox(16),
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(6),
    paddingHorizontal: ox(12),
    paddingVertical: ox(8),
    borderRadius: ox(999),
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  urlPillCompact: {
    marginTop: ox(8),
    paddingVertical: ox(5),
  },
  urlPillText: {
    color: '#FFFFFF',
    fontSize: ox(13),
    fontWeight: '600',
    flexShrink: 1,
  },
  emptySpinner: { marginTop: ox(14) },
  composer: {
    flexShrink: 0,
    paddingHorizontal: ox(16),
    paddingTop: ox(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
    backgroundColor: '#000000',
    gap: ox(8),
  },
  composerCompact: {
    paddingTop: ox(6),
    gap: ox(4),
  },
  label: { color: 'rgba(255,255,255,0.78)', fontSize: ox(13), fontWeight: '600' },
  labelCompact: { fontSize: ox(12) },
  noteLabel: { marginTop: ox(4) },
  noteLabelCompact: { marginTop: ox(2) },
  urlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ox(8),
    borderRadius: ox(14),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#0B141C',
    paddingLeft: ox(12),
    paddingRight: ox(6),
    minHeight: ox(48),
  },
  urlRowCompact: {
    minHeight: ox(42),
  },
  urlInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: ox(15),
    paddingVertical: ox(10),
  },
  inputCompact: {
    fontSize: ox(14),
    paddingVertical: ox(7),
  },
  pasteBtn: {
    paddingHorizontal: ox(12),
    paddingVertical: ox(8),
    borderRadius: ox(10),
    backgroundColor: 'rgba(61,155,143,0.55)',
  },
  pasteBtnText: { color: '#FFFFFF', fontSize: ox(13), fontWeight: '700' },
  urlHint: {
    color: 'rgba(255,255,255,0.48)',
    fontSize: ox(12),
    lineHeight: ox(16),
    marginTop: ox(-2),
  },
  urlError: {
    color: '#FCA5A5',
    fontSize: ox(12),
    lineHeight: ox(16),
    marginTop: ox(-2),
  },
  noteInput: {
    borderRadius: ox(14),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#0B141C',
    color: '#FFFFFF',
    fontSize: ox(15),
    paddingHorizontal: ox(14),
    paddingVertical: ox(12),
    minHeight: ox(44),
  },
});
