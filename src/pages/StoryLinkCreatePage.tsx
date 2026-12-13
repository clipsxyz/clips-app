import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiGlobe, FiLink } from 'react-icons/fi';
import { useAuth } from '../context/Auth';
import { createStory } from '../api/stories';
import { showToast } from '../utils/toast';
import { showUploadOverlay } from '../utils/uploadOverlay';
import PostLinkPreviewCard from '../components/PostLinkPreviewCard';
import { useLinkPreview } from '../hooks/useLinkPreview';
import {
    extractFirstHttpUrl,
    fallbackLinkPreview,
    isRichLinkPreview,
    linkAttachmentHostLabel,
} from '../utils/linkPreview';
import {
    STORY_LINK_SHARE_CANVAS_COLORS,
    STORY_LINK_SHARE_CANVAS_CSS,
} from '../utils/discoverAmbientPalette';

function hostHintFromDraft(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const resolved =
        extractFirstHttpUrl(trimmed) || extractFirstHttpUrl(`https://${trimmed}`);
    if (resolved) return linkAttachmentHostLabel(resolved);
    const bare = trimmed.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
    if (bare.includes('.') && bare.length > 2) return bare.replace(/^www\./i, '');
    return null;
}

export default function StoryLinkCreatePage() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [linkUrl, setLinkUrl] = useState('');
    const [caption, setCaption] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const resolvedUrl = useMemo(
        () => extractFirstHttpUrl(linkUrl) || extractFirstHttpUrl(`https://${linkUrl.trim()}`),
        [linkUrl],
    );
    const { preview: fetchedPreview, loading } = useLinkPreview(resolvedUrl || '', { debounceMs: 0 });
    const preview = fetchedPreview || (resolvedUrl ? fallbackLinkPreview(resolvedUrl) : null);
    const canShare = Boolean(resolvedUrl) && !isSubmitting;
    const noteLive = caption.trim();
    const hostHint = useMemo(() => hostHintFromDraft(linkUrl), [linkUrl]);

    const handlePaste = async () => {
        try {
            const clip = await navigator.clipboard.readText();
            const next = (clip || '').trim();
            if (!next) {
                showToast('Copy a link first, then tap Paste.');
                return;
            }
            setLinkUrl(next);
        } catch {
            showToast('Could not read the clipboard.');
        }
    };

    const handleShare = async () => {
        if (!resolvedUrl) {
            showToast('Paste a YouTube, TikTok, Instagram, or web URL.');
            return;
        }
        if (!user) {
            showToast('Please log in to share to your story.');
            return;
        }
        const overlay = showUploadOverlay({ initialMessage: 'Posting to your story…' });
        setIsSubmitting(true);
        try {
            const note = caption.trim();
            const text = note ? `${note}\n${resolvedUrl}` : resolvedUrl;
            await createStory(
                user.id,
                user.handle,
                undefined,
                undefined,
                text,
                undefined,
                '#ffffff',
                'medium',
                undefined,
                undefined,
                { color: '#ffffff', size: 'medium', background: STORY_LINK_SHARE_CANVAS_CSS },
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                'public',
                undefined,
                isRichLinkPreview(fetchedPreview) ? fetchedPreview : undefined,
            );
            window.dispatchEvent(new CustomEvent('storyCreated', { detail: { userHandle: user.handle } }));
            overlay.success('Your story is live for 24 hours.');
            navigate('/feed');
        } catch (error: any) {
            overlay.error(error?.message || 'Could not add this link to your story.');
            showToast(error?.message || 'Share failed.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const glowStops = STORY_LINK_SHARE_CANVAS_COLORS.join(', ');

    return (
        <div className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-black">
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
                <button type="button" onClick={() => navigate(-1)} className="text-white text-base font-medium">
                    Cancel
                </button>
                <h1 className="text-white text-base font-bold">Add link</h1>
                <button
                    type="button"
                    onClick={() => void handleShare()}
                    disabled={!canShare}
                    className={`min-w-[72px] h-[34px] px-4 rounded-full text-sm font-bold ${
                        canShare ? 'bg-white text-gray-900' : 'bg-white/20 text-white/50'
                    }`}
                >
                    {isSubmitting ? '…' : 'Share'}
                </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
                <div
                    className="relative overflow-hidden rounded-[22px] border border-white/10 min-h-[280px] sm:min-h-[340px] px-3.5 py-6 flex flex-col items-center justify-center gap-3.5"
                    style={{
                        background: `
                            radial-gradient(ellipse 80% 70% at 15% 10%, rgba(61,155,143,0.42), transparent 60%),
                            radial-gradient(ellipse 70% 65% at 90% 90%, rgba(201,162,90,0.28), transparent 55%),
                            linear-gradient(135deg, rgba(0,0,0,0.2), rgba(0,0,0,0.55)),
                            linear-gradient(135deg, ${glowStops}),
                            #070B10
                        `,
                    }}
                >
                    {noteLive ? (
                        <p className="relative z-[1] text-center text-white text-[17px] font-semibold leading-6 px-2 drop-shadow">
                            {noteLive}
                        </p>
                    ) : null}

                    {preview ? (
                        <div className="relative z-[1] w-full">
                            <PostLinkPreviewCard preview={preview} />
                        </div>
                    ) : (
                        <div className="relative z-[1] flex flex-col items-center text-center px-3">
                            <div className="w-[68px] h-[68px] rounded-full bg-white/15 border border-white/25 flex items-center justify-center mb-3">
                                <FiLink className="w-8 h-8 text-white" />
                            </div>
                            <p className="text-white text-[22px] font-bold mb-2 tracking-wide">Share a link</p>
                            <p className="text-white/80 text-sm leading-5 max-w-xs">
                                Paste a YouTube, TikTok, Instagram, or web URL. The share card shows on your story.
                            </p>
                            {hostHint ? (
                                <div className="mt-4 inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/25 bg-black/35 px-3 py-2">
                                    <FiGlobe className="w-3.5 h-3.5 text-white/90 shrink-0" />
                                    <span className="truncate text-[13px] font-semibold text-white">{hostHint}</span>
                                </div>
                            ) : null}
                            {loading ? <p className="mt-3 text-white/60 text-sm">Fetching preview…</p> : null}
                        </div>
                    )}
                </div>
            </div>

            <div className="shrink-0 border-t border-white/10 bg-black px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
                <label className="block text-white/80 text-[13px] font-semibold">Link</label>
                <div className="flex items-center gap-2 rounded-[14px] border border-white/15 bg-[#0B141C] pl-3 pr-1.5 min-h-12">
                    <FiLink className="w-4 h-4 text-white/55 shrink-0" />
                    <input
                        value={linkUrl}
                        onChange={(e) => setLinkUrl(e.target.value)}
                        placeholder="https://…"
                        autoCapitalize="none"
                        autoCorrect="off"
                        autoFocus
                        className="flex-1 bg-transparent text-white text-[15px] py-2.5 outline-none placeholder:text-gray-500"
                    />
                    <button
                        type="button"
                        onClick={() => void handlePaste()}
                        className="px-3 py-2 rounded-[10px] bg-[#3d9b8f]/55 text-white text-[13px] font-bold"
                    >
                        Paste
                    </button>
                </div>

                <label className="block text-white/80 text-[13px] font-semibold pt-1">
                    Note (optional)
                </label>
                <input
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Add a line above the card"
                    maxLength={120}
                    className="w-full rounded-[14px] border border-white/15 bg-[#0B141C] text-white text-[15px] px-3.5 py-3 outline-none placeholder:text-gray-500"
                />
            </div>
        </div>
    );
}
