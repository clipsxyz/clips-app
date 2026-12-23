import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/Auth';
import { createPost } from '../api/posts';
import { consumeDraftAfterPublish, saveOrUpdateDraft } from '../api/drafts';
import { unifiedSearch } from '../api/search';
import { showToast } from '../utils/toast';
import Avatar from '../components/Avatar';
import VerifiedBadge from '../components/VerifiedBadge';
import ComposerLinkPreview from '../components/ComposerLinkPreview';
import Swal from 'sweetalert2';
import { bottomSheet, saveDraftConfirmSheet } from '../utils/swalBottomSheet';
import { FiX, FiSearch, FiLayers } from 'react-icons/fi';
import { MdOutlineShareLocation } from 'react-icons/md';
import { TEXT_ONLY_CANVAS_BG, TEXT_STORY_TEMPLATES, TextStoryTemplate } from '../textStoryTemplates';
import { TEXT_CARD_STYLE_OPTIONS, TEXT_CARD_STYLES, textCardStyleBackground, type TextCardStyleId } from '../utils/textCardStyles';
import { resolveVerifiedAccountType } from '../utils/verifiedBadge';
import { TEXT_ONLY_FEED_POST_MAX_LENGTH, TEXT_POST_BODY_MAX_LENGTH } from '../constants';
import { showUploadOverlay } from '../utils/uploadOverlay';
import PlaceAutocompleteField from '../components/PlaceAutocompleteField';
import type { LocationSuggestion } from '../api/locations';
import { composerPlaceFieldsFromSuggestion } from '../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../utils/pickPlaceFeedScope';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';

export default function TextOnlyPostPage() {
    const { user } = useAuth();
    const composerAvatarSrc = rewriteMediaUrlForClient(
        String(user?.avatarUrl || (user as { avatar_url?: string } | null)?.avatar_url || ''),
    ) || undefined;
    const navigate = useNavigate();
    const location = useLocation();
    const textInputRef = useRef<HTMLTextAreaElement>(null);
    const locationState = location.state as any;
    const [text, setText] = useState<string>(
        String(locationState?.text || '').slice(
            0,
            locationState?.isClip === true ? TEXT_POST_BODY_MAX_LENGTH : TEXT_ONLY_FEED_POST_MAX_LENGTH,
        ),
    );
    const [isSavingDraft, setIsSavingDraft] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [locationText, setLocationText] = useState<string>(locationState?.location || '');
    const [venueText, setVenueText] = useState<string>(locationState?.venue || '');
    const [landmarkText, setLandmarkText] = useState<string>(locationState?.landmark || '');
    const [taggedUsers, setTaggedUsers] = useState<string[]>(locationState?.taggedUsers || []);
    const [showLocationSheet, setShowLocationSheet] = useState(false);
    const [tagSearchQuery, setTagSearchQuery] = useState('');
    const [tagSearchUsers, setTagSearchUsers] = useState<Array<{ handle: string; display_name?: string; avatar_url?: string }>>([]);
    const [tagSearchLoading, setTagSearchLoading] = useState(false);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(locationState?.templateId || null);
    const [textCardStyle, setTextCardStyle] = useState<TextCardStyleId>('solid-black');
    const [showTemplatePicker, setShowTemplatePicker] = useState(false);
    const [showTemplateCue, setShowTemplateCue] = useState(false);
    const [showTemplateBurst, setShowTemplateBurst] = useState(false);

    const activeTemplate: TextStoryTemplate | undefined = selectedTemplateId
        ? TEXT_STORY_TEMPLATES.find((t) => t.id === selectedTemplateId)
        : undefined;

    const isClip = locationState?.isClip === true;
    const bodyMaxLength = isClip ? TEXT_POST_BODY_MAX_LENGTH : TEXT_ONLY_FEED_POST_MAX_LENGTH;

    // Auto-expand textarea height as the user types, similar to Bluesky's composer
    useEffect(() => {
        const el = textInputRef.current;
        if (!el) return;
        el.style.height = '0px';
        const nextHeight = Math.min(el.scrollHeight, 400); // cap height so page layout stays usable
        el.style.height = `${nextHeight}px`;
    }, [text]);

    useEffect(() => {
        const appears = window.setTimeout(() => setShowTemplateCue(true), 500);
        const bursts = window.setTimeout(() => setShowTemplateBurst(true), 3400);
        const hides = window.setTimeout(() => {
            setShowTemplateCue(false);
            setShowTemplateBurst(false);
        }, 4300);
        return () => {
            window.clearTimeout(appears);
            window.clearTimeout(bursts);
            window.clearTimeout(hides);
        };
    }, []);

    useEffect(() => {
        if (!tagSearchQuery.trim()) {
            setTagSearchUsers([]);
            return;
        }
        const q = tagSearchQuery.trim().replace(/^@/, '');
        const t = setTimeout(async () => {
            setTagSearchLoading(true);
            try {
                const result = await unifiedSearch({ q, types: 'users', usersLimit: 20 });
                const items = result.sections?.users?.items ?? [];
                const queryLower = q.toLowerCase();
                const filtered = items.filter((u: any) => {
                    const h = (u.handle || '').toLowerCase();
                    const n = (u.display_name || u.handle || '').toLowerCase();
                    return h.includes(queryLower) || n.includes(queryLower);
                });
                setTagSearchUsers(filtered);
            } catch {
                setTagSearchUsers([]);
            } finally {
                setTagSearchLoading(false);
            }
        }, 200);
        return () => clearTimeout(t);
    }, [tagSearchQuery]);
    const clipId = locationState?.clipId;
    const templateId = locationState?.templateId;

    const handleCancel = async () => {
        // If there's no text at all, just leave without prompting
        if (!text.trim()) {
            if (isClip) {
                navigate('/template-editor', { state: { template: { id: templateId } } });
            } else {
                navigate('/feed');
            }
            return;
        }

        await Swal.fire(
            saveDraftConfirmSheet(async (action) => {
                if (action === 'save') {
                    await handleSaveToDrafts();
                    return;
                }

                if (action === 'discard') {
                    setText('');
                    setLocationText('');
                    setVenueText('');
                    setLandmarkText('');
                    setTaggedUsers([]);
                    setSelectedTemplateId(null);
                    return;
                }

                // keep editing: do nothing
            })
        );
    };

    const handleSaveToDrafts = async () => {
        if (!text.trim()) {
            showToast('Add some text to save a draft.');
            return;
        }
        if (isSavingDraft) return;
        setIsSavingDraft(true);
        showToast('Saving draft...');
        try {
            await saveOrUpdateDraft(
                {
                    videoUrl: '',
                    videoDuration: 0,
                    isTextOnly: true,
                    textBody: text.trim(),
                    location: locationText.trim() || undefined,
                    venue: venueText.trim() || undefined,
                    taggedUsers: taggedUsers.length > 0 ? taggedUsers : undefined,
                    textTemplateId: selectedTemplateId || undefined,
                },
                locationState?.draftId,
            );
            await new Promise<void>((r) => setTimeout(r, 50));
            await Swal.fire(bottomSheet({
                title: 'Saved to Drafts!',
                message: 'You can find it in your profile. Tap a draft to continue and post.',
                icon: 'success',
                confirmButtonText: 'Done',
            }));
            navigate('/feed');
        } catch (e) {
            console.error(e);
            showToast('Failed to save draft. Please try again.');
        } finally {
            setIsSavingDraft(false);
        }
    };

    const handleOpenLocationSheet = () => setShowLocationSheet(true);
    const addTaggedUser = (handle: string) => {
        if (!taggedUsers.includes(handle)) setTaggedUsers([...taggedUsers, handle]);
        setTagSearchQuery('');
        setTagSearchUsers([]);
    };
    const removeTaggedUser = (handle: string) => setTaggedUsers(taggedUsers.filter((h) => h !== handle));

    const handlePost = async () => {
        if (!text.trim()) return;

        if (isClip) {
            const savedState = sessionStorage.getItem('templateEditorState');
            let templateToPass = null;
            if (savedState) {
                try {
                    const state = JSON.parse(savedState);
                    templateToPass = state.template;
                } catch (_e) {}
            }
            navigate('/template-editor', {
                state: {
                    template: templateToPass || { id: templateId },
                    textClipData: {
                        text: text.trim(),
                        textStyle: { color: '#ffffff', size: 'medium', background: '#1e3a8a' },
                        clipId: clipId
                    },
                    clipId: clipId
                }
            });
            return;
        }

        if (!user) {
            showToast('Please log in to create a post');
            return;
        }

        // Show TikTok-style mini overlay while posting, then land on feed with the new post injected.
        // (Do not navigate before createPost finishes — that races postCreated clearing an empty cursor=0 feed.)
        const cardSpec = TEXT_CARD_STYLES[textCardStyle];
        const overlay = showUploadOverlay({
            initialMessage: 'Posting to Gazetteer…',
            background: isClip
                ? (activeTemplate ? activeTemplate.background : '#000000')
                : textCardStyleBackground(textCardStyle),
            label: activeTemplate ? activeTemplate.name?.charAt(0).toUpperCase() || 'Aa' : 'Aa',
        });

        setIsSubmitting(true);
        try {
            const selectedTemplate: TextStoryTemplate | undefined =
                selectedTemplateId ? TEXT_STORY_TEMPLATES.find((t) => t.id === selectedTemplateId) : undefined;

            const textStyle: { color: string; size: 'small' | 'medium' | 'large'; background: string } = isClip
                ? (selectedTemplate
                    ? {
                        color: selectedTemplate.textColor,
                        size: selectedTemplate.textSize,
                        background: selectedTemplate.background,
                    }
                    : { color: '#ffffff', size: 'medium', background: '#000000' })
                : {
                    color: cardSpec.textColor,
                    size: 'medium',
                    background: textCardStyleBackground(textCardStyle),
                };

            const newPost = await createPost(
                user.id,
                user.handle,
                text.trim().slice(0, bodyMaxLength), // text
                locationText.trim(), // location
                undefined, // imageUrl
                undefined, // mediaType
                undefined, // imageText
                undefined, // caption
                user.local,
                user.regional,
                user.national,
                undefined, // stickers
                selectedTemplate ? selectedTemplate.id : undefined, // templateId
                undefined, // mediaItems
                undefined, // bannerText
                textStyle, // textStyle
                taggedUsers.length > 0 ? taggedUsers : undefined, // taggedUsers
                undefined, // videoCaptionsEnabled
                undefined, // videoCaptionText
                undefined, // subtitlesEnabled
                undefined, // subtitleText
                undefined, // editTimeline
                undefined, // reserved optional slot
                venueText.trim() || undefined, // venue
                landmarkText.trim() || undefined, // landmark
                undefined, // socialFormat
                undefined, // videoFrameMode
                undefined, // videoPosterUrl
                undefined, // placeId
                undefined, // latitude
                undefined, // longitude
                undefined, // mediaWidth
                undefined, // mediaHeight
                isClip ? undefined : textCardStyle,
            );

            try {
                await consumeDraftAfterPublish(locationState?.draftId);
            } catch (err) {
                console.warn('Could not remove posted draft', err);
            }
            window.dispatchEvent(new CustomEvent('localPostCreated', {
                detail: { post: newPost },
            }));
            window.dispatchEvent(new CustomEvent('postCreated'));
            showToast('Post created successfully!');
            overlay.success('Your post is now live on the feed.');
            // Prefer id-only route state so large payloads (images) never blow History state limits.
            navigate('/feed', {
                state: {
                    createdPostId: newPost.id,
                    forceRefreshAt: Date.now(),
                },
            });
        } catch (error) {
            console.error('Error creating post:', error);
            showToast('Failed to create post. Please try again.');
            overlay.error('Could not post. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const canPost = text.trim().length > 0;

    return (
        <div className="min-h-screen flex flex-col pt-14" style={{ pointerEvents: 'auto', backgroundColor: TEXT_ONLY_CANVAS_BG }}>
            {/* Header: Cancel | Location + Drafts + Post. Template picker stays on the clip flow. */}
            <div className="fixed top-0 left-0 right-0 z-30 border-b border-white/10" style={{ backgroundColor: TEXT_ONLY_CANVAS_BG }}>
                <div className="flex items-center justify-between px-4 h-14">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={handleCancel}
                            className="text-white font-medium text-base hover:opacity-80 transition-opacity"
                            aria-label="Cancel"
                        >
                            Cancel
                        </button>
                        {isClip ? (
                        <div className="relative">
                            {showTemplateCue && (
                                <span className={`contribute-badge-pop absolute top-full mt-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-2xl border border-white/80 bg-gradient-to-r from-[#f6e27a] via-[#d4af37] to-[#d8dde3] text-[#111827] text-[11px] font-bold px-3.5 py-1 shadow-[0_8px_20px_rgba(212,175,55,0.42)] ${showTemplateBurst ? 'contribute-badge-burst' : ''}`}>
                                    <span>Try template</span>
                                </span>
                            )}
                            <button
                                onClick={() => setShowTemplatePicker(true)}
                                className={`p-1.5 rounded-full text-white transition-colors border border-white/40 ${selectedTemplateId ? 'bg-white/10' : 'hover:bg-white/10'}`}
                                aria-label="Choose template"
                            >
                                <FiLayers className="w-5 h-5" />
                            </button>
                        </div>
                        ) : null}
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={handleOpenLocationSheet}
                            className="p-2 rounded-full text-white hover:bg-white/10 transition-colors"
                            aria-label="Add location, venue, and landmark"
                        >
                            <MdOutlineShareLocation className="w-6 h-6 text-white" />
                        </button>
                        <button
                            onClick={handleSaveToDrafts}
                            disabled={!text.trim() || isSavingDraft}
                            className="text-white font-medium text-base hover:opacity-80 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            {isSavingDraft ? 'Saving...' : 'Drafts'}
                        </button>
                        <button
                            onClick={handlePost}
                            disabled={!canPost || isSubmitting}
                            className="px-5 py-2 rounded-full text-sm font-semibold border border-white text-white hover:bg-white hover:text-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-white"
                        >
                            {isSubmitting ? 'Posting...' : isClip ? 'Add to Post' : 'Post'}
                        </button>
                    </div>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto pb-6">
                {isClip ? (
                <div className="flex gap-3 px-4 pt-4">
                    <div className="flex-shrink-0 pt-1">
                        <Avatar
                            src={composerAvatarSrc}
                            name={user?.name || 'User'}
                            size="md"
                        />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div
                            className="px-3 py-2"
                            style={{
                                background: activeTemplate ? activeTemplate.background : '#000000',
                            }}
                        >
                            <textarea
                                ref={textInputRef}
                                value={text}
                                onChange={(e) => setText(e.target.value.slice(0, bodyMaxLength))}
                                placeholder="What's up?"
                                maxLength={bodyMaxLength}
                                className="w-full bg-transparent text-[17px] leading-snug resize-none border-none outline-none min-h-[96px] py-2 placeholder:text-gray-400 focus:outline-none focus:ring-0"
                                rows={1}
                                autoFocus={!isClip}
                                style={{
                                    pointerEvents: 'auto',
                                    width: '100%',
                                    overflow: 'hidden',
                                    color: activeTemplate ? activeTemplate.textColor : '#ffffff',
                                    fontFamily: activeTemplate?.fontFamily || 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                                    border: 'none',
                                    outline: 'none',
                                    boxShadow: 'none',
                                }}
                            />
                        </div>
                    </div>
                </div>
                ) : (
                <div
                    className="flex w-full flex-col items-center px-7 pb-8 pt-7"
                    style={{
                        minHeight: 280,
                        background: textCardStyleBackground(textCardStyle),
                        borderTop: TEXT_CARD_STYLES[textCardStyle].bordered ? '1px solid rgba(255,255,255,0.14)' : undefined,
                        borderBottom: TEXT_CARD_STYLES[textCardStyle].bordered ? '1px solid rgba(255,255,255,0.14)' : undefined,
                    }}
                >
                    <div className="mb-[18px] flex items-center justify-center gap-3.5">
                        {TEXT_CARD_STYLE_OPTIONS.map((option) => {
                            const selected = textCardStyle === option.id;
                            const ring = option.textColor === '#FFFFFF' ? '#FFFFFF' : '#1A1206';
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    onClick={() => setTextCardStyle(option.id)}
                                    aria-label={`${option.label} card style`}
                                    aria-pressed={selected}
                                    className="flex h-9 w-9 items-center justify-center rounded-full border-2 p-[3px]"
                                    style={{ borderColor: selected ? ring : 'transparent' }}
                                >
                                    <span
                                        className="block h-full w-full rounded-full"
                                        style={{
                                            background: option.colors.length >= 2
                                                ? `linear-gradient(135deg, ${option.colors[0]} 0%, ${option.colors[1]} 100%)`
                                                : option.colors[0],
                                            border: option.colors.length < 2
                                                ? '1px solid rgba(255,255,255,0.28)'
                                                : option.textColor !== '#FFFFFF'
                                                    ? '1px solid rgba(26,18,6,0.35)'
                                                    : undefined,
                                        }}
                                    />
                                </button>
                            );
                        })}
                    </div>
                    <div className="rounded-full border-2 border-white bg-white p-0.5">
                        <Avatar
                            src={composerAvatarSrc}
                            name={user?.name || user?.handle || 'User'}
                            size={88}
                            hideBorder
                        />
                    </div>
                    <div className="mt-4 mb-3 flex max-w-full items-center justify-center gap-1.5 px-2">
                        <span
                            className="max-w-[80%] truncate text-[17px] font-bold"
                            style={{ color: TEXT_CARD_STYLES[textCardStyle].textColor }}
                        >
                            {(user?.handle || user?.name || 'You').replace(/^@+/, '')}
                        </span>
                        <VerifiedBadge accountType={resolveVerifiedAccountType(user?.accountType)} size={16} />
                    </div>
                    <div className="w-full rounded-xl border border-white px-3 py-2.5">
                        <textarea
                            ref={textInputRef}
                            value={text}
                            onChange={(e) => setText(e.target.value.slice(0, bodyMaxLength))}
                            placeholder="What's up?"
                            maxLength={bodyMaxLength}
                            className="w-full resize-none border-none bg-transparent text-center text-[16px] font-normal leading-[1.38] outline-none placeholder:text-[#9CA3AF] focus:outline-none focus:ring-0"
                            rows={3}
                            autoFocus
                            style={{
                                pointerEvents: 'auto',
                                minHeight: 88,
                                color: TEXT_CARD_STYLES[textCardStyle].textColor,
                                border: 'none',
                                outline: 'none',
                                boxShadow: 'none',
                            }}
                        />
                    </div>
                </div>
                )}
                <div className="px-4 pt-2">
                    {!isClip ? <ComposerLinkPreview text={text} /> : null}
                    <div className="mt-1 flex justify-end">
                        <span className={`text-xs ${text.length > bodyMaxLength - 20 ? (text.length >= bodyMaxLength ? 'text-red-400' : 'text-amber-400') : 'text-gray-500'}`}>
                            {text.length}/{bodyMaxLength}
                        </span>
                    </div>
                </div>
            </div>

            {/* Location + details bottom sheet (with user search dropdown for tagging) */}
            {showLocationSheet && (
                <div className="fixed inset-0 z-50 flex items-end bg-black/60" onClick={() => setShowLocationSheet(false)}>
                    <div
                        className="w-full max-h-[85vh] overflow-y-auto overflow-x-visible bg-black rounded-t-2xl border-t border-white/10"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="sticky top-0 bg-black border-b border-white/10 px-4 py-3 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-white">Add details</h2>
                            <button
                                onClick={() => setShowLocationSheet(false)}
                                className="p-2 rounded-full text-white hover:bg-white/10"
                                aria-label="Close"
                            >
                                <FiX className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-4 space-y-6 pb-8">
                            <div>
                                <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Location</label>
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
                                    inputClassName="w-full px-3 py-2.5 rounded-lg bg-black border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-white/30"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Venue</label>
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
                                    inputClassName="w-full px-3 py-2.5 rounded-lg bg-black border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-white/30"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Landmark</label>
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
                                    inputClassName="w-full px-3 py-2.5 rounded-lg bg-black border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-white/30"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Tag people</label>
                                <div className="relative">
                                    <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                                    <input
                                        type="text"
                                        value={tagSearchQuery}
                                        onChange={(e) => setTagSearchQuery(e.target.value)}
                                        placeholder="Search by name or handle (e.g. sarah)"
                                        className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-black border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-white/30"
                                        autoComplete="off"
                                    />
                                    {tagSearchQuery.trim() && (
                                        <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg bg-black border border-white/15 shadow-xl z-10">
                                            {tagSearchLoading ? (
                                                <div className="py-4 text-center text-gray-400 text-sm">Searching...</div>
                                            ) : tagSearchUsers.length === 0 ? (
                                                <div className="py-4 text-center text-gray-400 text-sm">No users found</div>
                                            ) : (
                                                tagSearchUsers.map((u) => {
                                                    const isTagged = taggedUsers.includes(u.handle);
                                                    return (
                                                        <button
                                                            key={u.handle}
                                                            type="button"
                                                            onClick={() => !isTagged && addTaggedUser(u.handle)}
                                                            disabled={isTagged}
                                                            className={`w-full flex items-center gap-3 px-3 py-2.5 text-left ${isTagged ? 'opacity-50 cursor-not-allowed' : 'hover:bg-white/10'}`}
                                                        >
                                                            <Avatar src={u.avatar_url} name={u.display_name || u.handle} size="sm" />
                                                            <div className="flex-1 min-w-0">
                                                                <div className="text-white font-medium truncate">{u.display_name || u.handle}</div>
                                                                <div className="text-gray-400 text-xs truncate">@{u.handle}</div>
                                                            </div>
                                                            {isTagged && <span className="text-xs text-gray-500">Tagged</span>}
                                                        </button>
                                                    );
                                                })
                                            )}
                                        </div>
                                    )}
                                </div>
                                {taggedUsers.length > 0 && (
                                    <div className="flex flex-wrap gap-2 mt-2">
                                        {taggedUsers.map((handle) => (
                                            <span
                                                key={handle}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 text-white text-sm"
                                            >
                                                @{handle}
                                                <button type="button" onClick={() => removeTaggedUser(handle)} className="hover:bg-white/20 rounded-full p-0.5">
                                                    <FiX className="w-3 h-3" />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="p-4 pt-2 pb-6">
                            <button
                                onClick={() => setShowLocationSheet(false)}
                                className="w-full py-3 rounded-xl bg-white text-black font-semibold text-sm"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Template picker bottom sheet (reuses story text templates for feed postcards) */}
            {showTemplatePicker && (
                <div className="fixed inset-0 z-40 flex items-end bg-black/60" onClick={() => setShowTemplatePicker(false)}>
                    <div
                        className="w-full max-h-[75vh] overflow-y-auto bg-[#020617] rounded-t-2xl border-t border-white/10"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="sticky top-0 bg-[#020617] border-b border-white/10 px-4 py-3 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-white">Choose a template</h2>
                            <button
                                onClick={() => setShowTemplatePicker(false)}
                                className="p-2 rounded-full text-white hover:bg-white/10"
                                aria-label="Close template picker"
                            >
                                <FiX className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {TEXT_STORY_TEMPLATES.map((tpl) => {
                                const isSelected = selectedTemplateId === tpl.id;
                                return (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedTemplateId(tpl.id);
                                            setShowTemplatePicker(false);
                                        }}
                                        className={`flex flex-col items-center gap-1 rounded-xl border px-2 pt-2 pb-2.5 transition-colors ${
                                            isSelected ? 'border-white bg-white/10' : 'border-white/10 hover:border-white/60 hover:bg-white/5'
                                        }`}
                                    >
                                        <div
                                            className="w-full h-24 rounded-lg flex items-center justify-center text-xs font-semibold text-center px-2"
                                            style={{ background: tpl.background, color: tpl.textColor, fontFamily: tpl.fontFamily }}
                                        >
                                            Aa
                                        </div>
                                        <span className="text-xs text-white/90">{tpl.name}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

