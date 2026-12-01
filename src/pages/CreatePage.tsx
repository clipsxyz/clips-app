import React, { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import { useAuth } from '../context/Auth';
import { useNavigate, useLocation } from 'react-router-dom';
import { createPost } from '../api/posts';
import PlaceAutocompleteField from '../components/PlaceAutocompleteField';
import type { LocationSuggestion } from '../api/locations';
import { composerPlaceFieldsFromSuggestion } from '../utils/composerPlaceFields';
import { warmPlaceGeocode } from '../utils/pickPlaceFeedScope';
import { FiImage, FiMapPin, FiX, FiZap, FiLayers, FiSmile, FiEdit, FiLoader, FiHome, FiSliders, FiType, FiCircle, FiUser } from 'react-icons/fi';
import Avatar from '../components/Avatar';
import type { Post, StickerOverlay, Sticker } from '../types';
import StickerPicker from '../components/StickerPicker';
import StickerOverlayComponent from '../components/StickerOverlay';
import TextStickerModal from '../components/TextStickerModal';
import UserTaggingModal from '../components/UserTaggingModal';
import { showToast } from '../utils/toast';
import DiscoverAmbientCanvas from '../components/DiscoverAmbientCanvas';

const STICKER_SAFE_ZONE_TOP = 18;
const STICKER_SAFE_ZONE_BOTTOM = 82;

function clampStickerY(y: number): number {
    return Math.max(STICKER_SAFE_ZONE_TOP, Math.min(STICKER_SAFE_ZONE_BOTTOM, y));
}
import { prepareMediaForPost } from '../utils/prepareMediaForPost';

// Debounce hook for performance
function useDebounce<T>(value: T, delay: number): T {
    const [debouncedValue, setDebouncedValue] = useState<T>(value);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);

        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);

    return debouncedValue;
}

export default function CreatePage() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const locationState = useLocation().state as {
        videoUrl?: string;
        mediaType?: 'image' | 'video';
        filtered?: boolean;
        filterInfo?: {
            active: string;
            brightness: number;
            contrast: number;
            saturation: number;
            hue: number;
            exportFailed: boolean;
        };
        editedMedia?: any; // EditedMedia from video editor
        mediaItems?: Array<{ url: string; type: 'image' | 'video'; duration?: number }>; // Media items from video editor
        templateMediaItems?: Array<{ url: string; type: 'image' | 'video'; duration?: number }>; // Media items from template editor
        templateStickers?: StickerOverlay[]; // Stickers from template editor
        templateId?: string; // Template ID
        templateText?: string; // Text from template editor
        templateLocation?: string; // Location from template editor
        templateBannerText?: string; // Banner text from template editor
        templateTaggedUsers?: string[]; // Tagged users from template editor
        trimStart?: number; // Trim start time in seconds (from InstantCreatePage)
        trimEnd?: number; // Trim end time in seconds (from InstantCreatePage)
        videoDuration?: number; // Original video duration
        clips?: Array<{ // Multi-clip support
            id: string;
            url: string;
            duration: number;
            trimStart: number;
            trimEnd: number;
            speed: number;
            reverse: boolean;
        }>;
        transitions?: Array<{ // Transitions between clips
            type: 'none' | 'fade' | 'swipe' | 'zoom';
            duration: number;
        }>;
        voiceoverUrl?: string; // Voiceover audio URL
        greenScreenEnabled?: boolean; // Green screen enabled
        greenScreenBackgroundUrl?: string; // Background URL for green screen
    } | null;
    const MAX_VIDEO_SECONDS = 90;
    const [text, setText] = useState(''); // Main text - used for text-only posts OR captions for image posts
    const [location, setLocation] = useState('');
    const [venue, setVenue] = useState('');
    const [landmark, setLandmark] = useState('');
    const [placeId, setPlaceId] = useState<string | undefined>(undefined);
    const [placeLatitude, setPlaceLatitude] = useState<number | undefined>(undefined);
    const [placeLongitude, setPlaceLongitude] = useState<number | undefined>(undefined);
    const [selectedMedia, setSelectedMedia] = useState<string | null>(null);
    const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
    const [imageText, setImageText] = useState(''); // Text overlay for images
    const [bannerText, setBannerText] = useState(''); // News ticker banner text
    const [isUploading, setIsUploading] = useState(false);
    const [filteredFromFlow, setFilteredFromFlow] = useState(false);
    const [wantsToBoost, setWantsToBoost] = useState(false);
    const [createdPost, setCreatedPost] = useState<Post | null>(null);
    const [stickers, setStickers] = useState<StickerOverlay[]>([]);
    const [showStickerPicker, setShowStickerPicker] = useState(false);
    const [showTextStickerModal, setShowTextStickerModal] = useState(false);
    const [selectedStickerOverlay, setSelectedStickerOverlay] = useState<string | null>(null);
    const [isProcessingMedia, setIsProcessingMedia] = useState(false);
    const [showFilters, setShowFilters] = useState(false);
    const [showAdjustments, setShowAdjustments] = useState(false);
    const [activeFilter, setActiveFilter] = useState<string>('none');
    const [filterBrightness, setFilterBrightness] = useState(1.0);
    const [filterContrast, setFilterContrast] = useState(1.0);
    const [filterSaturation, setFilterSaturation] = useState(1.0);
    const [filterHue, setFilterHue] = useState(0);
    const [showUserTagging, setShowUserTagging] = useState(false);
    /** Location / venue / landmark — same fields as text-only “Add details” sheet (Gallery + Instant Create land here). */
    const [showLocationMetaSheet, setShowLocationMetaSheet] = useState(false);
    const [taggedUsers, setTaggedUsers] = useState<string[]>([]);
    const pickerRailRef = useRef<HTMLDivElement | null>(null);
    const pickerRafRef = useRef<number | null>(null);
    const [isPickerDragging, setIsPickerDragging] = useState(false);
    const [centeredPickerAction, setCenteredPickerAction] = useState<'filters' | 'stickers' | 'location' | 'text'>('filters');
    const [pulsingPickerAction, setPulsingPickerAction] = useState<'filters' | 'stickers' | 'location' | 'text' | null>(null);
    const pulseTimerRef = useRef<number | null>(null);
    const prevCenteredPickerRef = useRef<'filters' | 'stickers' | 'location' | 'text' | null>(null);
    const mediaContainerRef = useRef<HTMLDivElement>(null);
    const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
    const captionRef = useRef<HTMLTextAreaElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const pickerActions = useMemo(() => ([
        { id: 'filters' as const, title: 'Filters', icon: FiSliders },
        { id: 'stickers' as const, title: 'Stickers', icon: FiSmile },
        { id: 'location' as const, title: 'Location details', icon: FiMapPin },
        { id: 'text' as const, title: 'Text post', icon: FiType },
    ]), []);

    const centerPickerAction = useCallback((actionId: 'filters' | 'stickers' | 'location' | 'text', smooth = true) => {
        const rail = pickerRailRef.current;
        if (!rail) return;
        const target = rail.querySelector<HTMLButtonElement>(`[data-picker-action="${actionId}"]`);
        if (!target) return;
        const desiredLeft = target.offsetLeft - (rail.clientWidth / 2) + (target.clientWidth / 2);
        rail.scrollTo({ left: Math.max(0, desiredLeft), behavior: smooth ? 'smooth' : 'auto' });
    }, []);

    const updateCenteredPickerAction = useCallback(() => {
        const rail = pickerRailRef.current;
        if (!rail) return;
        const railRect = rail.getBoundingClientRect();
        const centerX = railRect.left + (railRect.width / 2);
        let closestId: 'filters' | 'stickers' | 'location' | 'text' | null = null;
        let closestDist = Number.POSITIVE_INFINITY;
        const nodes = rail.querySelectorAll<HTMLButtonElement>('[data-picker-action]');
        nodes.forEach((node) => {
            const id = node.dataset.pickerAction as 'filters' | 'stickers' | 'location' | 'text' | undefined;
            if (!id) return;
            const rect = node.getBoundingClientRect();
            const itemCenter = rect.left + (rect.width / 2);
            const dist = Math.abs(itemCenter - centerX);
            if (dist < closestDist) {
                closestDist = dist;
                closestId = id;
            }
        });
        if (closestId) setCenteredPickerAction(closestId);
    }, []);

    // Debounce text inputs for better performance
    const debouncedText = useDebounce(text, 300);

    // Cleanup object URLs when component unmounts or media changes
    useEffect(() => {
        return () => {
            // Cleanup object URL if it's a blob URL to prevent memory leaks
            if (selectedMedia && selectedMedia.startsWith('blob:')) {
                URL.revokeObjectURL(selectedMedia);
            }
        };
    }, [selectedMedia]);

    useEffect(() => {
        const t = window.setTimeout(() => {
            centerPickerAction(centeredPickerAction, false);
            updateCenteredPickerAction();
        }, 0);
        return () => window.clearTimeout(t);
    }, [centerPickerAction, centeredPickerAction, updateCenteredPickerAction]);

    useEffect(() => {
        const rail = pickerRailRef.current;
        if (!rail) return;
        const onScroll = () => {
            if (pickerRafRef.current != null) cancelAnimationFrame(pickerRafRef.current);
            pickerRafRef.current = requestAnimationFrame(updateCenteredPickerAction);
        };
        rail.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            rail.removeEventListener('scroll', onScroll);
            if (pickerRafRef.current != null) cancelAnimationFrame(pickerRafRef.current);
        };
    }, [updateCenteredPickerAction]);

    useEffect(() => {
        if (!centeredPickerAction) return;
        if (prevCenteredPickerRef.current === null) {
            prevCenteredPickerRef.current = centeredPickerAction;
            return;
        }
        if (prevCenteredPickerRef.current !== centeredPickerAction) {
            setPulsingPickerAction(centeredPickerAction);
            if (pulseTimerRef.current != null) window.clearTimeout(pulseTimerRef.current);
            pulseTimerRef.current = window.setTimeout(() => setPulsingPickerAction(null), 220);
        }
        prevCenteredPickerRef.current = centeredPickerAction;
    }, [centeredPickerAction]);

    useEffect(() => () => {
        if (pulseTimerRef.current != null) window.clearTimeout(pulseTimerRef.current);
    }, []);

    // Force video to load in Edge when media changes
    useEffect(() => {
        if (mediaType === 'video' && videoRef.current && selectedMedia) {
            const video = videoRef.current;
            // Edge sometimes needs explicit load() call
            if (video.readyState === 0) {
                video.load();
            }
            // Also try to ensure video is visible
            video.style.display = 'block';
            video.style.visibility = 'visible';
            video.style.opacity = '1';
        }
    }, [selectedMedia, mediaType]);

    // Optimize container size calculation with useMemo
    useEffect(() => {
        if (mediaContainerRef.current && selectedMedia) {
            const updateSize = () => {
                const rect = mediaContainerRef.current?.getBoundingClientRect();
                if (rect) {
                    setContainerSize({ width: rect.width, height: rect.height });
                }
            };
            updateSize();
            const resizeObserver = new ResizeObserver(updateSize);
            resizeObserver.observe(mediaContainerRef.current);
            return () => resizeObserver.disconnect();
        }
    }, [selectedMedia]);

    // Memoize CSS filter calculation
    const cssFilter = useMemo(() => {
        const info = locationState?.filterInfo;
        if (!info) return '';
        const parts: string[] = [];
        if (info.active === 'bw') parts.push('grayscale(1)');
        else if (info.active === 'sepia') parts.push('sepia(0.8)');
        else if (info.active === 'vivid') parts.push(`saturate(${1.6 * (info.saturation || 1)}) contrast(${1.1 * (info.contrast || 1)})`);
        else if (info.active === 'cool') parts.push(`hue-rotate(200deg) saturate(${1.2 * (info.saturation || 1)})`);
        if (info.brightness && info.brightness !== 1) parts.push(`brightness(${info.brightness})`);
        if (info.contrast && info.contrast !== 1) parts.push(`contrast(${info.contrast})`);
        if (info.saturation && info.saturation !== 1) parts.push(`saturate(${info.saturation})`);
        if (info.hue && info.hue !== 0) parts.push(`hue-rotate(${info.hue * 360}deg)`);
        return parts.join(' ');
    }, [locationState?.filterInfo]);

    // Fallback: if export failed earlier, re-export with Canvas 2D here
    const ensureFilteredVideoIfNeeded = useCallback(async (originalUrl: string): Promise<string> => {
        const info = locationState?.filterInfo;
        if (!info || !info.exportFailed) return originalUrl;
        try {
            const v = document.createElement('video');
            v.src = originalUrl;
            v.crossOrigin = 'anonymous';
            v.muted = true;
            v.playsInline = true;
            await new Promise<void>((resolve) => {
                if (v.readyState >= 1) return resolve();
                const on = () => { v.removeEventListener('loadedmetadata', on); resolve(); };
                v.addEventListener('loadedmetadata', on);
                setTimeout(() => { v.removeEventListener('loadedmetadata', on); resolve(); }, 1500);
            });
            const srcW = v.videoWidth || 720;
            const srcH = v.videoHeight || 1280;
            const longSide = Math.max(srcW, srcH);
            const scale = longSide > 720 ? 720 / longSide : 1;
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(srcW * scale);
            canvas.height = Math.round(srcH * scale);
            const ctx = canvas.getContext('2d');
            if (!ctx) return originalUrl;
            const filterStr = cssFilter;
            const stream = canvas.captureStream(24);
            let mimeType = 'video/webm;codecs=vp9';
            if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = 'video/webm;codecs=vp8';
            if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = 'video/webm';
            const mr = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1200000 });
            const chunks: BlobPart[] = [];
            mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
            const done = new Promise<void>((resolve) => { mr.onstop = () => resolve(); });

            let last = -1;
            const draw = () => {
                if (v.ended) { if (mr.state !== 'inactive') mr.stop(); return; }
                if (v.currentTime !== last) {
                    ctx.filter = filterStr || 'none';
                    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                    last = v.currentTime;
                }
                requestAnimationFrame(draw);
            };

            v.currentTime = 0;
            v.loop = false;
            mr.start(500);
            await v.play();
            requestAnimationFrame(draw);
            const safety = setTimeout(() => { if (mr.state === 'recording') mr.stop(); }, 8000);
            await done;
            clearTimeout(safety);
            if (chunks.length === 0) return originalUrl;
            const blob = new Blob(chunks, { type: mimeType });
            if (blob.size < 1000) return originalUrl;
            return URL.createObjectURL(blob);
        } catch {
            return originalUrl;
        }
    }, [cssFilter]);

    // Prefill from Instant Filters flow, Video Editor, or Template Editor
    useEffect(() => {
        (async () => {
            // Handle template media items from template editor
            if (locationState?.templateMediaItems && locationState.templateMediaItems.length > 0) {
                setIsProcessingMedia(true);
                try {
                    // Use the first media item for preview
                    const firstItem = locationState.templateMediaItems[0];
                    setSelectedMedia(firstItem.url);
                    setMediaType(firstItem.type);
                    setFilteredFromFlow(false);

                    // Set text and location if provided from template
                    if (locationState.templateText) {
                        setText(locationState.templateText);
                    }
                    if (locationState.templateLocation) {
                        setLocation(locationState.templateLocation);
                    }
                    const templateVenue = (locationState as { templateVenue?: string }).templateVenue;
                    if (templateVenue) setVenue(templateVenue);

                    // Set stickers if provided from template
                    if (locationState.templateStickers && locationState.templateStickers.length > 0) {
                        setStickers(locationState.templateStickers);
                    }

                    // Set taggedUsers if provided from template
                    if (locationState.templateTaggedUsers && locationState.templateTaggedUsers.length > 0) {
                        setTaggedUsers(locationState.templateTaggedUsers);
                    }

                    // Set bannerText if provided from template
                    if (locationState.templateBannerText) {
                        setBannerText(locationState.templateBannerText);
                    }

                    // Focus caption for quick posting
                    setTimeout(() => captionRef.current?.focus(), 0);
                } catch (error) {
                    console.error('Error processing template media:', error);
                    showToast('Failed to load template media. Please try again.');
                } finally {
                    setIsProcessingMedia(false);
                }
            }
            // Handle edited media from video editor
            else if (locationState?.editedMedia && locationState?.mediaItems && locationState.mediaItems.length > 0) {
                setIsProcessingMedia(true);
                try {
                    // Use the first media item from edited media
                    const firstItem = locationState.mediaItems[0];
                    setSelectedMedia(firstItem.url);
                    setMediaType(firstItem.type);
                    setFilteredFromFlow(false);
                    // Focus caption for quick posting
                    setTimeout(() => captionRef.current?.focus(), 0);
                } catch (error) {
                    console.error('Error processing edited media:', error);
                    showToast('Failed to load edited media. Please try again.');
                } finally {
                    setIsProcessingMedia(false);
                }
            }
            // Handle video from Instant Filters flow
            else if (locationState?.videoUrl) {
                setIsProcessingMedia(true);
                try {
                    let url = locationState.videoUrl;
                    const incomingMediaType = locationState?.mediaType === 'image' ? 'image' : 'video';
                    // Only run video filter/export pipeline for actual videos.
                    if (incomingMediaType === 'video') {
                        // If export failed upstream, try to produce a filtered video here.
                        url = await ensureFilteredVideoIfNeeded(url);
                    }
                    setSelectedMedia(url);
                    setMediaType(incomingMediaType);
                    setFilteredFromFlow(!!locationState.filtered || !!locationState.filterInfo);
                    // Focus caption for quick posting
                    setTimeout(() => captionRef.current?.focus(), 0);
                } catch (error) {
                    console.error('Error processing video:', error);
                    showToast('Failed to load video. Please try again.');
                } finally {
                    setIsProcessingMedia(false);
                }
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [locationState?.videoUrl, locationState?.mediaType, locationState?.editedMedia, locationState?.mediaItems]);

    // Helper function to transcode video for Edge compatibility
    const transcodeVideoForEdge = useCallback(async (file: File): Promise<string> => {
        return new Promise((resolve, reject) => {
            const video = document.createElement('video');
            const url = URL.createObjectURL(file);
            video.src = url;
            video.muted = true;
            video.playsInline = true;

            video.onloadedmetadata = async () => {
                try {
                    const width = video.videoWidth || 720;
                    const height = video.videoHeight || 1280;
                    const scale = Math.max(width, height) > 1080 ? 1080 / Math.max(width, height) : 1;
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.round(width * scale);
                    canvas.height = Math.round(height * scale);
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        URL.revokeObjectURL(url);
                        reject(new Error('Could not get canvas context'));
                        return;
                    }

                    const stream = canvas.captureStream(30);
                    // Use H.264 for better Edge compatibility
                    let mimeType = 'video/webm;codecs=vp8';
                    if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
                        mimeType = 'video/webm;codecs=vp9';
                    }
                    const mr = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2500000 });
                    const chunks: BlobPart[] = [];
                    mr.ondataavailable = (e) => {
                        if (e.data && e.data.size > 0) chunks.push(e.data);
                    };
                    const done = new Promise<void>((resolve) => {
                        mr.onstop = () => resolve();
                    });

                    let lastTime = -1;
                    const draw = () => {
                        if (video.ended) {
                            if (mr.state !== 'inactive') mr.stop();
                            return;
                        }
                        if (video.currentTime !== lastTime) {
                            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                            lastTime = video.currentTime;
                        }
                        requestAnimationFrame(draw);
                    };

                    video.currentTime = 0;
                    mr.start(100);
                    await video.play();
                    requestAnimationFrame(draw);

                    const duration = video.duration || 10;
                    const safety = setTimeout(() => {
                        if (mr.state === 'recording') mr.stop();
                    }, Math.min(30000, duration * 2000));

                    await done;
                    clearTimeout(safety);
                    URL.revokeObjectURL(url);

                    if (chunks.length === 0) {
                        reject(new Error('No video data recorded'));
                        return;
                    }

                    const blob = new Blob(chunks, { type: mimeType });
                    const transcodedUrl = URL.createObjectURL(blob);
                    resolve(transcodedUrl);
                } catch (error) {
                    URL.revokeObjectURL(url);
                    reject(error);
                }
            };

            video.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Failed to load video'));
            };

            // Timeout after 5 seconds
            setTimeout(() => {
                if (video.readyState === 0) {
                    URL.revokeObjectURL(url);
                    reject(new Error('Video loading timeout'));
                }
            }, 5000);
        });
    }, []);

    const handleMediaSelect = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            // Validate file size (max 50MB)
            const maxSize = 50 * 1024 * 1024; // 50MB
            if (file.size > maxSize) {
                showToast('File size too large. Please select a file under 50MB.');
                if (fileInputRef.current) {
                    fileInputRef.current.value = '';
                }
                return;
            }

            setIsProcessingMedia(true);

            // Determine if it's an image or video
            const isVideo = file.type.startsWith('video/');
            const isImage = file.type.startsWith('image/');

            // Use URL.createObjectURL for videos (better Edge support) and FileReader for images
            if (isVideo) {
                try {
                    // First, try direct blob URL
                    const url = URL.createObjectURL(file);

                    // Check if we're in Edge browser
                    const isEdge = /Edg/.test(navigator.userAgent);

                    // For Edge, check if video can actually render (not just load metadata)
                    if (isEdge) {
                        const testVideo = document.createElement('video');
                        testVideo.src = url;
                        testVideo.muted = true;
                        testVideo.playsInline = true;

                        const canRender = await new Promise<boolean>((resolve) => {
                            const timeout = setTimeout(() => {
                                testVideo.removeEventListener('loadeddata', onLoadedData);
                                testVideo.removeEventListener('error', onError);
                                URL.revokeObjectURL(url);
                                resolve(false);
                            }, 4000);

                            const onLoadedData = () => {
                                // Check if video actually has video dimensions (means it rendered)
                                const hasVideo = testVideo.videoWidth > 0 && testVideo.videoHeight > 0;
                                clearTimeout(timeout);
                                testVideo.removeEventListener('error', onError);
                                URL.revokeObjectURL(url);
                                resolve(hasVideo);
                            };

                            const onError = () => {
                                clearTimeout(timeout);
                                testVideo.removeEventListener('loadeddata', onLoadedData);
                                URL.revokeObjectURL(url);
                                resolve(false);
                            };

                            testVideo.addEventListener('loadeddata', onLoadedData);
                            testVideo.addEventListener('error', onError);
                        });

                        if (!canRender) {
                            // Edge can't render this video, transcode it
                            console.log('Edge cannot render video, transcoding for compatibility...');
                            showToast('Converting video for Edge compatibility...');
                            URL.revokeObjectURL(url);
                            const transcodedUrl = await transcodeVideoForEdge(file);
                            setSelectedMedia(transcodedUrl);
                            setMediaType('video');
                            setIsProcessingMedia(false);
                            showToast('Video converted successfully');
                            return;
                        }
                    }

                    // Edge can render it, or we're not in Edge - use it directly
                    setSelectedMedia(url);
                    setMediaType('video');
                    setIsProcessingMedia(false);
                } catch (error) {
                    console.error('Error processing video:', error);
                    showToast('Failed to process video. Please try a different format.');
                    setIsProcessingMedia(false);
                }
            } else if (isImage) {
                // Use FileReader for images
                const reader = new FileReader();
                reader.onload = (e) => {
                    setSelectedMedia(e.target?.result as string);
                    setMediaType('image');
                    setIsProcessingMedia(false);
                };
                reader.onerror = () => {
                    showToast('Failed to load file. Please try again.');
                    setIsProcessingMedia(false);
                };
                reader.readAsDataURL(file);
            } else {
                showToast('Unsupported file type. Please select an image or video.');
                setIsProcessingMedia(false);
            }
        }
    }, [transcodeVideoForEdge]);

    const handleSubmit = useCallback(async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!text.trim() && !selectedMedia) {
            showToast('Please add text or media to your post.');
            return;
        }
        if (!user) {
            showToast('Please log in to create a post.');
            return;
        }

        setIsUploading(true);
        try {
            // Build editTimeline only for multi-clip (no video editing/trim for single video)
            let editTimeline: any = undefined;
            if (mediaType === 'video' && selectedMedia) {
                const clips = locationState?.clips;
                // Only use edit pipeline for multiple clips; single video is posted as-is with stickers/filters only
                if (clips && clips.length > 1) {
                    // Multi-clip timeline
                    const timelineClips = [];
                    let currentStartTime = 0;
                    let totalDuration = 0;
                    
                    for (const clip of clips) {
                        const clipDuration = Math.min((clip.trimEnd - clip.trimStart) / clip.speed, 90 - totalDuration);
                        if (clipDuration <= 0) break; // Stop if we've hit the 90s limit
                        
                        timelineClips.push({
                            id: clip.id,
                            mediaUrl: clip.url,
                            type: 'video',
                            startTime: currentStartTime,
                            duration: clipDuration,
                            trimStart: clip.trimStart,
                            trimEnd: clip.trimEnd,
                            speed: clip.speed,
                            reverse: clip.reverse,
                            originalDuration: clip.duration
                        });
                        
                        currentStartTime += clipDuration;
                        totalDuration += clipDuration;
                        
                        if (totalDuration >= 90) break; // Enforce 90s max
                    }
                    
                    // Include transitions from locationState
                    const transitions = locationState?.transitions || [];
                    
                    // Include stickers as overlays with timing
                    const overlays = (stickers || []).map(sticker => ({
                        id: sticker.id,
                        type: 'sticker' as const,
                        stickerId: sticker.stickerId,
                        sticker: sticker.sticker,
                        x: sticker.x,
                        y: sticker.y,
                        scale: sticker.scale,
                        rotation: sticker.rotation,
                        opacity: sticker.opacity,
                        startTime: sticker.startTime ?? 0, // Start time in seconds
                        endTime: sticker.endTime ?? totalDuration, // End time in seconds
                        // Text content if it's a text sticker
                        textContent: (sticker as any).textContent,
                        textColor: (sticker as any).textColor,
                        fontSize: (sticker as any).fontSize
                    }));

                    editTimeline = {
                        clips: timelineClips,
                        transitions: transitions.map((t, index) => ({
                            id: `transition-${index}`,
                            type: t.type,
                            duration: t.duration,
                            fromClipIndex: index,
                            toClipIndex: index + 1
                        })),
                        overlays: overlays,
                        totalDuration: totalDuration
                    };
                }
                // Single video: no editTimeline (no trim); stickers and filters only
            }

            // For media with blob URLs, we need a persistent URL before sending to Laravel:
            // - Videos: upload the blob to the backend (/upload/single) and use the returned fileUrl.
            // - Images: convert blob URL to a data URL BEFORE calling createPost.
            let persistentMediaUrl = selectedMedia;
            let videoPosterUrl: string | undefined;
            if (selectedMedia) {
                try {
                    const prepared = await prepareMediaForPost({
                        mediaUrl: selectedMedia,
                        mediaType,
                        useBackendUpload: true,
                        appOrigin: window.location.origin,
                    });
                    persistentMediaUrl = prepared.mediaUrl;
                    videoPosterUrl = prepared.videoPosterUrl;
                } catch (error) {
                    console.error('❌ Failed to prepare media for post:', error);
                    showToast('Failed to prepare media. Please try again.');
                    setIsUploading(false);
                    return;
                }
            }

            const newPost = await createPost(
                user.id,
                user.handle,
                text.trim(),
                location.trim(),
                persistentMediaUrl || undefined,
                mediaType || undefined,
                imageText.trim() || undefined,
                persistentMediaUrl ? text.trim() : undefined, // Use text as caption if media is selected
                user.local,
                user.regional,
                user.national,
                stickers.length > 0 ? stickers : undefined, // Pass stickers
                locationState?.templateId || undefined, // templateId
                locationState?.templateMediaItems || locationState?.mediaItems || undefined, // Pass mediaItems from template or video editor if available
                bannerText.trim() || undefined, // Pass banner text
                undefined, // textStyle
                taggedUsers.length > 0 ? taggedUsers : undefined, // taggedUsers
                undefined, // videoCaptionsEnabled
                undefined, // videoCaptionText
                undefined, // subtitlesEnabled
                undefined, // subtitleText
                editTimeline, // Pass editTimeline for hybrid pipeline
                undefined, // reserved optional slot
                venue.trim() || undefined, // Venue for metadata carousel
                landmark.trim() || undefined, // Named landmark for carousel + landmark feeds
                undefined, // socialFormat
                undefined, // videoFrameMode
                videoPosterUrl,
                placeId,
                placeLatitude,
                placeLongitude,
            );

            // Dispatch event to refresh feed with render job info if available
            const renderJobId = (newPost as any).renderJobId || (newPost as any).render_job_id;
            
            // Get video URL from selectedMedia or from editTimeline clips
            let videoUrl = selectedMedia;
            if (!videoUrl && editTimeline?.clips && editTimeline.clips.length > 0) {
                videoUrl = editTimeline.clips[0].mediaUrl || editTimeline.clips[0].url;
            }
            
            console.log('=== POST CREATED EVENT DEBUG ===');
            console.log('renderJobId:', renderJobId);
            console.log('postId:', newPost.id);
            console.log('videoUrl:', videoUrl);
            console.log('selectedMedia:', selectedMedia);
            console.log('hasEditTimeline:', !!editTimeline);
            console.log('clipsCount:', editTimeline?.clips?.length || 0);
            console.log('newPost object:', newPost);
            
            if (renderJobId) {
                const eventDetail = {
                    postId: newPost.id,
                    renderJobId: renderJobId,
                    videoUrl: videoUrl || selectedMedia || '', // Use selectedMedia as fallback
                };
                
                console.log('Dispatching postCreated event with detail:', eventDetail);
                window.dispatchEvent(new CustomEvent('postCreated', {
                    detail: eventDetail
                }));
                console.log('✅ postCreated event dispatched successfully');
            } else {
                console.warn('❌ No renderJobId found, PiP will not show');
                console.warn('newPost keys:', Object.keys(newPost));
                console.warn('newPost renderJobId:', (newPost as any).renderJobId);
                console.warn('newPost render_job_id:', (newPost as any).render_job_id);
            }
            showToast('Post created successfully!');

            // If user wants to boost, navigate to boost selection
            if (wantsToBoost) {
                setCreatedPost(newPost);
                // Navigate to boost page with the new post
                navigate('/boost', {
                    state: {
                        newPost: newPost,
                        showBoostModal: true
                    }
                });
            } else {
                // Notify feed/profile listeners immediately so UI can render the new post
                // even if background refresh or persistence is delayed on mobile browsers.
                // Reset form
                setText('');
                setLocation('');
                setVenue('');
                setLandmark('');
                setPlaceId(undefined);
                setPlaceLatitude(undefined);
                setPlaceLongitude(undefined);
                setSelectedMedia(null);
                setMediaType(null);
                setImageText('');
                setBannerText('');
                setStickers([]);
                setTaggedUsers([]);

                navigate('/feed', {
                    state: {
                        createdPost: newPost,
                        createdPostId: newPost.id,
                        forceRefreshAt: Date.now(),
                    },
                });
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('localPostCreated', {
                        detail: { post: newPost },
                    }));
                    window.dispatchEvent(new CustomEvent('postCreated', {
                        detail: { skipFeedReset: true, post: newPost },
                    }));
                }
            }
        } catch (error: any) {
            console.error('Error creating post:', error);
            // Show more detailed error message
            const errorMessage = error?.message || error?.error || 'Failed to create post. Please try again.';
            console.error('Full error details:', {
                message: errorMessage,
                name: error?.name,
                stack: error?.stack,
                response: error?.response,
                status: error?.status
            });
            
            // If it's a connection error, the mock fallback should have worked
            // If we still get an error, something else went wrong in the mock fallback
            if (error?.name === 'ConnectionRefused' || error?.message?.includes('CONNECTION_REFUSED')) {
                // This shouldn't happen - mock fallback should handle connection errors
                console.error('❌ Mock fallback failed after connection error - this is unexpected');
                showToast('Backend not accessible. Please check your connection.');
            } else {
                showToast(errorMessage);
            }
        } finally {
            setIsUploading(false);
        }
    }, [text, selectedMedia, user, location, venue, landmark, placeId, placeLatitude, placeLongitude, mediaType, imageText, stickers, bannerText, wantsToBoost, navigate, locationState, taggedUsers]);

    const removeMedia = useCallback(() => {
        // Cleanup object URL if it's a blob URL
        if (selectedMedia && selectedMedia.startsWith('blob:')) {
            URL.revokeObjectURL(selectedMedia);
        }
        setSelectedMedia(null);
        setMediaType(null);
        setImageText('');
        setStickers([]);
        setSelectedStickerOverlay(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }, [selectedMedia]);

    const handleSelectSticker = useCallback((sticker: Sticker) => {
        const newOverlay: StickerOverlay = {
            id: `sticker-${Date.now()}-${Math.random()}`,
            stickerId: sticker.id,
            sticker,
            x: 50,
            y: clampStickerY(50),
            scale: 1,
            rotation: 0,
            opacity: 1
        };

        setStickers(prev => [...prev, newOverlay]);
        setSelectedStickerOverlay(newOverlay.id);
    }, []);

    const handleAddTextSticker = useCallback((text: string, fontSize: 'small' | 'medium' | 'large', color: string) => {
        const textSticker: Sticker = {
            id: `text-sticker-${Date.now()}`,
            name: text,
            category: 'Text',
            emoji: undefined,
            url: undefined,
            isTrending: false
        };

        const newOverlay: StickerOverlay = {
            id: `sticker-${Date.now()}-${Math.random()}`,
            stickerId: textSticker.id,
            sticker: textSticker,
            x: 50,
            y: clampStickerY(50),
            scale: fontSize === 'small' ? 0.8 : fontSize === 'medium' ? 1 : 1.2,
            rotation: 0,
            opacity: 1
        };

        (newOverlay as any).textContent = text;
        (newOverlay as any).textColor = color;
        (newOverlay as any).fontSize = fontSize;

        setStickers(prev => [...prev, newOverlay]);
        setSelectedStickerOverlay(newOverlay.id);
    }, []);

    const handleUpdateSticker = useCallback((overlayId: string, updated: StickerOverlay) => {
        const constrainedOverlay = {
            ...updated,
            y: clampStickerY(updated.y),
        };
        setStickers(prev => prev.map(s => s.id === overlayId ? constrainedOverlay : s));
    }, []);

    const handleRemoveSticker = useCallback((overlayId: string) => {
        setStickers(prev => prev.filter(s => s.id !== overlayId));
        if (selectedStickerOverlay === overlayId) {
            setSelectedStickerOverlay(null);
        }
    }, [selectedStickerOverlay]);


    // Memoize computed values for performance
    const canSubmit = useMemo(() => {
        return (text.trim().length > 0 || selectedMedia !== null) && !isUploading && !isProcessingMedia;
    }, [text, selectedMedia, isUploading, isProcessingMedia]);

    // Build CSS filter string from current filter settings
    const currentFilterStyle = useMemo(() => {
        let filter = '';

        // Apply filter type
        if (activeFilter === 'bw') {
            filter = 'grayscale(1)';
        } else if (activeFilter === 'sepia') {
            filter = 'sepia(0.8)';
        } else if (activeFilter === 'vivid') {
            filter = `saturate(${1.6 * filterSaturation}) contrast(${1.1 * filterContrast})`;
        } else if (activeFilter === 'cool') {
            filter = `hue-rotate(200deg) saturate(${1.2 * filterSaturation})`;
        } else if (activeFilter === 'warm') {
            filter = `hue-rotate(-20deg) saturate(${1.1 * filterSaturation})`;
        }

        // Apply adjustments
        if (filterBrightness !== 1) filter += ` brightness(${filterBrightness})`;
        if (filterContrast !== 1) filter += ` contrast(${filterContrast})`;
        if (filterSaturation !== 1 && activeFilter !== 'vivid' && activeFilter !== 'cool' && activeFilter !== 'warm') {
            filter += ` saturate(${filterSaturation})`;
        }
        if (filterHue !== 0) filter += ` hue-rotate(${filterHue}deg)`;

        return filter ? { filter } : {};
    }, [activeFilter, filterBrightness, filterContrast, filterSaturation, filterHue]);

    const videoFilterStyle = useMemo(() => {
        if (!locationState?.filterInfo?.exportFailed) return currentFilterStyle;
        const filterInfo = locationState.filterInfo;
        if (!filterInfo) return currentFilterStyle;

        let filter = '';
        if (filterInfo.active === 'bw') {
            filter = 'grayscale(1)';
        } else if (filterInfo.active === 'sepia') {
            filter = 'sepia(0.8)';
        } else if (filterInfo.active === 'vivid') {
            filter = `saturate(${1.6 * filterInfo.saturation}) contrast(${1.1 * filterInfo.contrast})`;
        } else if (filterInfo.active === 'cool') {
            filter = `hue-rotate(200deg) saturate(${1.2 * filterInfo.saturation})`;
        }

        if (filterInfo.brightness !== 1) filter += ` brightness(${filterInfo.brightness})`;
        if (filterInfo.contrast !== 1) filter += ` contrast(${filterInfo.contrast})`;
        if (filterInfo.saturation !== 1) filter += ` saturate(${filterInfo.saturation})`;

        return filter ? { filter } : currentFilterStyle;
    }, [locationState?.filterInfo, currentFilterStyle]);

    return (
        <div className="relative min-h-screen overflow-hidden bg-[#060d16]">
            <DiscoverAmbientCanvas variant="passport" />
            <div className="relative z-10 min-h-screen transition-colors duration-200">
            {/* Header - Enhanced with better animations */}
            <div className="sticky top-0 z-40 border-b border-white/10 bg-black/35 backdrop-blur-md">
                <div className="mx-auto max-w-md px-3 h-14 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate('/feed')}
                            className="p-2 -ml-2 text-gray-200 hover:text-white hover:bg-white/10 rounded-full transition-all duration-200 active:scale-95"
                            aria-label="Go to Home Feed"
                            title="Home"
                        >
                            <FiHome className="w-5 h-5" />
                        </button>
                    </div>
                    <h1 className="font-semibold text-base text-gray-100">New Post</h1>
                    <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setShowLocationMetaSheet(true)}
                        className="p-2 rounded-full text-gray-300 hover:bg-white/10 transition-all"
                        aria-label="Add location, venue, and landmark"
                        title="Location & details"
                    >
                        <FiMapPin className="w-5 h-5" />
                    </button>
                    <button
                        onClick={handleSubmit}
                        disabled={!canSubmit}
                        className={`px-4 py-2 text-sm font-semibold rounded-full transition-all duration-200 ${canSubmit
                            ? 'bg-brand-500 text-white hover:bg-brand-600 active:scale-95 shadow-md hover:shadow-lg'
                            : 'bg-gray-200 dark:bg-gray-800 text-gray-400 dark:text-gray-600 cursor-not-allowed'
                            }`}
                    >
                        {isUploading ? (
                            <span className="flex items-center gap-2">
                                <FiLoader className="w-4 h-4 animate-spin" />
                                Posting...
                            </span>
                        ) : (
                            'Share'
                        )}
                    </button>
                    </div>
                </div>
            </div>

            {/* Content - Enhanced spacing and animations */}
            <div className="mx-auto max-w-md pb-24">
                {/* User Info - Enhanced with better styling */}
                <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10 bg-black/25 backdrop-blur-sm">
                    <Avatar
                        src={user?.avatarUrl}
                        name={user?.name || 'User'}
                        size="sm"
                    />
                    <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">
                            {user?.name || 'User'}
                        </div>
                        {user?.handle && (
                            <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                @{user.handle}
                            </div>
                        )}
                    </div>
                </div>

                {/* Caption Input (only after media is selected) */}
                {selectedMedia && (
                    <div className="px-4 py-4 border-b border-gray-100 dark:border-gray-800">
                        <textarea
                            ref={captionRef}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            placeholder="Write a caption..."
                            className="w-full min-h-[60px] text-gray-900 dark:text-gray-100 bg-transparent border-none resize-none placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none text-[15px] leading-relaxed transition-all duration-200"
                            maxLength={500}
                            rows={2}
                        />
                        <div className="flex justify-end mt-2">
                            <span className={`text-xs transition-colors duration-200 ${text.length > 450
                                ? 'text-red-500 dark:text-red-400'
                                : 'text-gray-400 dark:text-gray-500'
                                }`}>
                                {text.length}/500
                            </span>
                        </div>
                    </div>
                )}

                {/* (Template card-style selector removed – revert to original layout) */}

                {/* Media Upload Placeholder - Enhanced with better styling */}
                {!selectedMedia && !isProcessingMedia && (
                    <div className="px-4 py-4 border-t border-gray-100 dark:border-gray-800 animate-in fade-in duration-300">
                        <div className="grid grid-cols-2 gap-3">
                            {/* Add Photo or Video */}
                            <button
                                type="button"
                                onClick={() => {
                                    // Programmatically trigger file input on mobile
                                    if (fileInputRef.current) {
                                        fileInputRef.current.click();
                                    }
                                }}
                                className="flex flex-col items-center gap-2 p-4 rounded-xl cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-all duration-200 group border-2 border-dashed border-gray-200 dark:border-gray-700 hover:border-brand-400 dark:hover:border-brand-500"
                            >
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*,video/*"
                                    onChange={handleMediaSelect}
                                    className="hidden"
                                />
                                <div className="p-3 rounded-xl bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-800 dark:to-gray-700 group-hover:from-brand-100 group-hover:to-brand-200 dark:group-hover:from-brand-900 dark:group-hover:to-brand-800 transition-all duration-200">
                                    <FiImage className="w-6 h-6 text-gray-600 dark:text-gray-400 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors" />
                                </div>
                                <div className="text-center">
                                    <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">Add Photo or Video</div>
                                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Tap to select</div>
                                </div>
                            </button>

                            {/* Templates Button */}
                            <button
                                onClick={() => navigate('/templates')}
                                className="flex flex-col items-center gap-2 p-4 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-all duration-200 group border-2 border-dashed border-gray-200 dark:border-gray-700 hover:border-brand-400 dark:hover:border-brand-500"
                                aria-label="Templates"
                            >
                                <div className="p-3 rounded-xl bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-800 dark:to-gray-700 group-hover:from-brand-100 group-hover:to-brand-200 dark:group-hover:from-brand-900 dark:group-hover:to-brand-800 transition-all duration-200">
                                    <FiLayers className="w-6 h-6 text-gray-600 dark:text-gray-400 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors" />
                                </div>
                                <div className="text-center">
                                    <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">Templates</div>
                                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Use a template</div>
                                </div>
                            </button>
                        </div>
                    </div>
                )}


                {/* Loading state for media processing */}
                {isProcessingMedia && (
                    <div className="px-4 py-8 flex flex-col items-center justify-center border-t border-gray-100 dark:border-gray-800">
                        <FiLoader className="w-8 h-8 text-brand-500 animate-spin mb-3" />
                        <p className="text-sm text-gray-600 dark:text-gray-400">Processing media...</p>
                    </div>
                )}

                {/* Media Preview - Enhanced with better animations */}
                {selectedMedia && !isProcessingMedia && (
                    <div className="border-t border-gray-100 dark:border-gray-800 animate-in fade-in slide-in-from-bottom-4 duration-300">
                        <div
                            ref={mediaContainerRef}
                            className="relative bg-black overflow-hidden"
                            onClick={(e) => {
                                // Deselect sticker when clicking on media
                                if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'VIDEO' || (e.target as HTMLElement).tagName === 'IMG') {
                                    setSelectedStickerOverlay(null);
                                }
                            }}
                        >
                            {filteredFromFlow && (
                                <span className="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-purple-600 text-white shadow-lg backdrop-blur-sm">
                                    Filtered
                                </span>
                            )}
                            {mediaType === 'image' ? (
                                <div className="relative w-full aspect-square overflow-hidden bg-black">
                                    <img
                                        src={selectedMedia}
                                        alt="Selected"
                                        className="w-full h-full object-contain transition-opacity duration-300"
                                        loading="eager"
                                        style={currentFilterStyle}
                                    />
                                    {/* Sticker Overlays */}
                                    {stickers.map((overlay) => (
                                        <StickerOverlayComponent
                                            key={overlay.id}
                                            overlay={overlay}
                                            onUpdate={(updated) => handleUpdateSticker(overlay.id, updated)}
                                            onRemove={() => handleRemoveSticker(overlay.id)}
                                            isSelected={selectedStickerOverlay === overlay.id}
                                            onSelect={() => setSelectedStickerOverlay(overlay.id)}
                                            containerWidth={containerSize.width || 400}
                                            containerHeight={containerSize.height || 256}
                                        />
                                    ))}
                                    {/* Text Overlay Preview */}
                                    {imageText && (
                                        <div className="absolute bottom-4 left-4 right-4 z-10">
                                            <div className="bg-black/70 text-white px-3 py-2 rounded-lg text-sm font-medium backdrop-blur-sm">
                                                {imageText}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ) : mediaType === 'video' ? (
                                <div className="relative w-full aspect-square overflow-hidden bg-black" style={{ position: 'relative', minHeight: '400px' }}>
                                    <video
                                        ref={videoRef}
                                        src={selectedMedia}
                                        controls
                                        playsInline
                                        className="w-full h-full transition-opacity duration-300"
                                        preload="auto"
                                        onLoadedMetadata={(e) => {
                                            const duration = e.currentTarget.duration || 0;
                                            console.log('Video metadata loaded', {
                                                videoWidth: e.currentTarget.videoWidth,
                                                videoHeight: e.currentTarget.videoHeight,
                                                duration,
                                                readyState: e.currentTarget.readyState,
                                                clientWidth: e.currentTarget.clientWidth,
                                                clientHeight: e.currentTarget.clientHeight
                                            });
                                            if (duration > MAX_VIDEO_SECONDS) {
                                                showToast(`Videos must be ${MAX_VIDEO_SECONDS} seconds or less. Please trim your video before uploading.`);
                                                // Remove media that exceeds the limit
                                                removeMedia();
                                                return;
                                            }
                                            // Ensure video is visible in Edge - force reflow
                                            const video = e.currentTarget;
                                            video.style.display = 'block';
                                            video.style.visibility = 'visible';
                                            video.style.opacity = '1';
                                            // Force Edge to repaint
                                            void video.offsetHeight;
                                            video.style.transform = 'translateZ(0)';
                                        }}
                                        onLoadedData={(e) => {
                                            console.log('Video data loaded', e.currentTarget.readyState);
                                            const video = e.currentTarget;
                                            video.style.display = 'block';
                                            video.style.visibility = 'visible';
                                        }}
                                        onCanPlay={(e) => {
                                            console.log('Video can play', e.currentTarget.readyState);
                                            const video = e.currentTarget;
                                            video.style.display = 'block';
                                            video.style.visibility = 'visible';
                                        }}
                                        onError={(e) => {
                                            const err = e.currentTarget.error;
                                            console.error('Video error:', err);
                                            showToast('Video could not be loaded. It may be unsupported or the file is missing.');
                                            removeMedia();
                                        }}
                                        onLoadStart={() => {
                                            console.log('Video load started');
                                        }}
                                        style={{
                                            ...(videoFilterStyle.filter ? videoFilterStyle : currentFilterStyle),
                                            objectFit: 'cover',
                                            width: '100%',
                                            height: '100%',
                                            minWidth: '100%',
                                            minHeight: '100%',
                                            display: 'block',
                                            visibility: 'visible',
                                            opacity: '1',
                                            backgroundColor: 'transparent',
                                            position: 'relative',
                                            zIndex: 1
                                        }}
                                    />
                                    {/* Sticker Overlays */}
                                    {stickers.map((overlay) => (
                                        <StickerOverlayComponent
                                            key={overlay.id}
                                            overlay={overlay}
                                            onUpdate={(updated) => handleUpdateSticker(overlay.id, updated)}
                                            onRemove={() => handleRemoveSticker(overlay.id)}
                                            isSelected={selectedStickerOverlay === overlay.id}
                                            onSelect={() => setSelectedStickerOverlay(overlay.id)}
                                            containerWidth={containerSize.width || 400}
                                            containerHeight={containerSize.height || 256}
                                        />
                                    ))}
                                </div>
                            ) : null}
                            <button
                                onClick={removeMedia}
                                className="absolute top-4 right-4 p-2.5 bg-black/70 backdrop-blur-md text-white rounded-full hover:bg-black/90 transition-all duration-200 shadow-xl hover:shadow-2xl hover:scale-110 active:scale-95 z-10 border border-white/20"
                                aria-label="Remove media"
                            >
                                <FiX className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                )}

                {/* Image Text Overlay Input - Enhanced */}
                {selectedMedia && mediaType === 'image' && (
                    <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
                        <input
                            type="text"
                            value={imageText}
                            onChange={(e) => setImageText(e.target.value)}
                            placeholder="Add text to image..."
                            className="w-full px-4 py-2.5 text-sm text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-brand-500 focus:border-transparent placeholder-gray-400 dark:placeholder-gray-500 transition-all duration-200 shadow-sm"
                            maxLength={100}
                        />
                        <div className="flex items-center justify-between mt-2">
                            <span className="text-xs text-gray-500 dark:text-gray-400">Text overlay</span>
                            <span className={`text-xs transition-colors duration-200 ${imageText.length > 90
                                ? 'text-red-500 dark:text-red-400'
                                : 'text-gray-400 dark:text-gray-500'
                                }`}>
                                {imageText.length}/100
                            </span>
                        </div>
                    </div>
                )}


                {/* Location / venue / landmark: tap pin in header to open sheet (same pattern as Text-only flow). */}
                {(location.trim() || venue.trim() || landmark.trim()) ? (
                    <button
                        type="button"
                        onClick={() => setShowLocationMetaSheet(true)}
                        className="w-full px-4 py-3 border-t border-gray-100 dark:border-gray-800 text-left flex items-start gap-2 hover:bg-gray-50 dark:hover:bg-gray-900/40 transition-colors"
                    >
                        <FiMapPin className="w-4 h-4 text-gray-400 dark:text-gray-500 mt-0.5 flex-shrink-0" />
                        <div className="min-w-0">
                            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-0.5">Location & details</div>
                            <div className="text-sm text-gray-800 dark:text-gray-200 truncate">
                                {[location, venue, landmark].filter(Boolean).join(' · ') || 'Tap header pin to add'}
                            </div>
                        </div>
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => setShowLocationMetaSheet(true)}
                        className="w-full px-4 py-3 border-t border-gray-100 dark:border-gray-800 text-left flex items-center gap-2 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-900/40 transition-colors"
                    >
                        <FiMapPin className="w-4 h-4 flex-shrink-0" />
                        <span className="text-sm font-medium">Add location, venue & landmark</span>
                    </button>
                )}

                {/* Tag People - Enhanced */}
                <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-800">
                    <button
                        type="button"
                        onClick={() => setShowUserTagging(true)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-200"
                    >
                        <div className="p-2 rounded-lg bg-gray-100 dark:bg-gray-800">
                            <FiUser className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                        </div>
                        <div className="flex-1 text-left">
                            <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                                Tag People
                            </div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                                {taggedUsers.length > 0
                                    ? `${taggedUsers.length} ${taggedUsers.length === 1 ? 'person' : 'people'} tagged`
                                    : 'Tag someone in your post'
                                }
                            </div>
                        </div>
                        {taggedUsers.length > 0 && (
                            <div className="flex items-center gap-1">
                                {taggedUsers.slice(0, 2).map((handle) => (
                                    <div key={handle} className="w-6 h-6 rounded-full bg-brand-500 text-white text-xs flex items-center justify-center font-semibold">
                                        {handle.charAt(0).toUpperCase()}
                                    </div>
                                ))}
                                {taggedUsers.length > 2 && (
                                    <div className="w-6 h-6 rounded-full bg-gray-300 dark:bg-gray-600 text-gray-700 dark:text-gray-300 text-xs flex items-center justify-center font-semibold">
                                        +{taggedUsers.length - 2}
                                    </div>
                                )}
                            </div>
                        )}
                    </button>
                </div>

                {/* Boost Option - Enhanced */}
                <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-800">
                    <label className="flex items-center gap-3 cursor-pointer group p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-200">
                        <input
                            type="checkbox"
                            checked={wantsToBoost}
                            onChange={(e) => setWantsToBoost(e.target.checked)}
                            className="w-5 h-5 rounded border-gray-300 dark:border-gray-600 text-brand-600 focus:ring-brand-500 focus:ring-2 transition-all duration-200 cursor-pointer"
                        />
                        <div className="flex items-center gap-2.5 flex-1">
                            <div className={`p-2 rounded-lg transition-all duration-200 ${wantsToBoost
                                ? 'bg-brand-100 dark:bg-brand-900/30'
                                : 'bg-gray-100 dark:bg-gray-800'
                                }`}>
                                <FiZap className={`w-4 h-4 transition-colors duration-200 ${wantsToBoost
                                    ? 'text-brand-600 dark:text-brand-400'
                                    : 'text-gray-400 dark:text-gray-500'
                                    }`} />
                            </div>
                            <div>
                                <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                                    Boost this post
                                </div>
                                <div className="text-xs text-gray-500 dark:text-gray-400">
                                    Reach more people
                                </div>
                                <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                    Starting at €4.99
                                </div>
                            </div>
                        </div>
                    </label>
                </div>

            </div>

            {/* Sticker Picker Modal - Outside content div */}
            {selectedMedia && (
                <div>
                    <StickerPicker
                        isOpen={showStickerPicker}
                        onClose={() => setShowStickerPicker(false)}
                        onSelectSticker={handleSelectSticker}
                        onAddText={() => setShowTextStickerModal(true)}
                    />
                    <TextStickerModal
                        isOpen={showTextStickerModal}
                        onClose={() => setShowTextStickerModal(false)}
                        onConfirm={(text, fontSize, color) => {
                            handleAddTextSticker(text, fontSize, color);
                            setShowTextStickerModal(false);
                        }}
                    />
                </div>
            )}

            {/* User Tagging Modal */}
            <UserTaggingModal
                isOpen={showUserTagging}
                onClose={() => setShowUserTagging(false)}
                onSelectUser={(handle, _displayName) => {
                    if (!taggedUsers.includes(handle)) {
                        setTaggedUsers([...taggedUsers, handle]);
                    }
                }}
                taggedUsers={taggedUsers}
            />

            {/* Location / venue / landmark — same “card” pattern as Text-only composer */}
            {showLocationMetaSheet && (
                <div className="fixed inset-0 z-[100] flex items-end bg-black/50 dark:bg-black/60" onClick={() => setShowLocationMetaSheet(false)}>
                    <div
                        className="w-full max-h-[85vh] overflow-y-auto overflow-x-visible bg-white dark:bg-black rounded-t-2xl border-t border-gray-200 dark:border-white/10 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="sticky top-0 z-10 bg-white dark:bg-black border-b border-gray-100 dark:border-white/10 px-4 py-3 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Add details</h2>
                            <button
                                type="button"
                                onClick={() => setShowLocationMetaSheet(false)}
                                className="p-2 rounded-full text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10"
                                aria-label="Close"
                            >
                                <FiX className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-4 space-y-6 pb-8">
                            <div className="relative z-0">
                                <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Location</label>
                                <PlaceAutocompleteField
                                    mode="location"
                                    value={location}
                                    onChange={setLocation}
                                    onSelectSuggestion={(s: LocationSuggestion) => {
                                        warmPlaceGeocode(s);
                                        const fields = composerPlaceFieldsFromSuggestion(s);
                                        setLocation(fields.location);
                                        if (fields.venue) setVenue(fields.venue);
                                        if (fields.landmark) setLandmark(fields.landmark);
                                        setPlaceId(fields.placeId);
                                        setPlaceLatitude(fields.latitude);
                                        setPlaceLongitude(fields.longitude);
                                    }}
                                    placeholder="Add location (city, region, country)"
                                    inputClassName="w-full px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-black border border-gray-200 dark:border-white/15 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-white/30 dark:focus:ring-white/30"
                                />
                            </div>
                            <div className="relative z-0">
                                <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Venue</label>
                                <PlaceAutocompleteField
                                    mode="venue"
                                    value={venue}
                                    onChange={setVenue}
                                    onSelectSuggestion={(s: LocationSuggestion) => {
                                        warmPlaceGeocode(s);
                                        const fields = composerPlaceFieldsFromSuggestion(s);
                                        if (fields.location) setLocation(fields.location);
                                        setVenue(fields.venue || fields.location);
                                        if (fields.landmark) setLandmark(fields.landmark);
                                        setPlaceId(fields.placeId);
                                        setPlaceLatitude(fields.latitude);
                                        setPlaceLongitude(fields.longitude);
                                    }}
                                    placeholder="Add venue (e.g. café, stadium)"
                                    inputClassName="w-full px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-black border border-gray-200 dark:border-white/15 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-white/30 dark:focus:ring-white/30"
                                />
                            </div>
                            <div className="relative z-0">
                                <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Landmark</label>
                                <PlaceAutocompleteField
                                    mode="landmark"
                                    value={landmark}
                                    onChange={setLandmark}
                                    onSelectSuggestion={(s: LocationSuggestion) => {
                                        warmPlaceGeocode(s);
                                        const fields = composerPlaceFieldsFromSuggestion(s);
                                        if (fields.location) setLocation(fields.location);
                                        if (fields.venue) setVenue(fields.venue);
                                        setLandmark(fields.landmark || fields.location);
                                        setPlaceId(fields.placeId);
                                        setPlaceLatitude(fields.latitude);
                                        setPlaceLongitude(fields.longitude);
                                    }}
                                    placeholder="Add landmark (e.g. Phoenix Park, river)"
                                    inputClassName="w-full px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-black border border-gray-200 dark:border-white/15 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-white/30 dark:focus:ring-white/30"
                                />
                            </div>
                        </div>
                        <div className="p-4 pt-0 pb-6">
                            <button
                                type="button"
                                onClick={() => setShowLocationMetaSheet(false)}
                                className="w-full py-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-semibold text-sm"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Footer - centered snap action picker (matched to Gallery preview spacing/scrim) */}
            <div className="fixed bottom-0 left-0 right-0 z-40 translate-y-[-3px]">
                <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 -top-16 h-24 bg-gradient-to-t from-black/72 via-black/38 to-transparent"
                />
                <div className="bg-black/25 backdrop-blur-[1px] border-t border-white/20 shadow-lg">
                <div className="mx-auto max-w-md px-3 py-1.5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0) + 0.4rem)' }}>
                    <div
                        ref={pickerRailRef}
                        className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1"
                        style={{ scrollSnapType: 'x mandatory' }}
                        onPointerDown={() => setIsPickerDragging(true)}
                        onPointerUp={() => window.setTimeout(() => setIsPickerDragging(false), 80)}
                        onPointerCancel={() => setIsPickerDragging(false)}
                        onPointerLeave={() => setIsPickerDragging(false)}
                    >
                        <div className="shrink-0 w-[38%]" aria-hidden />
                        {pickerActions.map((action) => {
                            const Icon = action.icon as React.ComponentType<{ className?: string }>;
                            const isCentered = centeredPickerAction === action.id;
                            const isPulsing = pulsingPickerAction === action.id;
                            return (
                                <button
                                    key={action.id}
                                    data-picker-action={action.id}
                                    onClick={() => {
                                        if (isPickerDragging) return;
                                        if (!isCentered) {
                                            centerPickerAction(action.id, true);
                                            return;
                                        }
                                        if (action.id === 'filters') {
                                            if (selectedMedia) setShowFilters(true);
                                            else showToast('Please select media first to apply filters');
                                            return;
                                        }
                                        if (action.id === 'stickers') {
                                            if (selectedMedia) setShowStickerPicker(true);
                                            else showToast('Please select media first to add stickers');
                                            return;
                                        }
                                        if (action.id === 'location') {
                                            setShowLocationMetaSheet(true);
                                            return;
                                        }
                                        navigate('/create/text-only');
                                    }}
                                    title={action.title}
                                    aria-label={action.title}
                                    className="relative shrink-0 w-[62px] h-[62px] flex items-center justify-center transition-transform duration-200"
                                    style={{
                                        scrollSnapAlign: 'center',
                                        transform: `scale(${isCentered ? (isPulsing ? 1.15 : 1.10) : 0.86})`,
                                        opacity: isCentered ? 1 : 0.45,
                                    }}
                                >
                                    <div
                                        className={`${isCentered ? 'p-[4px]' : 'p-[2px]'} rounded-full transition-all duration-200 ${
                                            isCentered
                                                ? (isPulsing
                                                    ? 'shadow-[0_0_40px_rgba(255,255,255,0.75)]'
                                                    : 'shadow-[0_0_30px_rgba(255,255,255,0.55)]')
                                                : ''
                                        }`}
                                        style={{
                                            background: isCentered
                                                ? 'linear-gradient(135deg, #ffffff 0%, #f2f2f2 38%, #d9dde2 70%, #c0c6cd 100%)'
                                                : 'rgba(120,120,120,0.55)'
                                        }}
                                    >
                                        <div
                                            className={`${isCentered ? 'w-12 h-12' : 'w-10 h-10'} rounded-full flex items-center justify-center transition-all duration-200`}
                                            style={{
                                                background: '#000000'
                                            }}
                                        >
                                            <Icon className={`${isCentered ? 'w-5.5 h-5.5 text-white' : 'w-5 h-5 text-white'}`} />
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                        <div className="shrink-0 w-[38%]" aria-hidden />
                    </div>
                </div>
                </div>
            </div>

            {/* Filters Modal - Fixed Layout */}
            {showFilters && selectedMedia && (
                <div className="fixed inset-0 z-50 bg-black/20 backdrop-blur-sm flex flex-col animate-in fade-in duration-200">
                    {/* Header - Fixed at top */}
                    <div className="flex-shrink-0 px-4 pt-4 pb-3 border-b border-white/10 bg-black/30 backdrop-blur-md">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xl font-bold text-white">Filters</h2>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setShowAdjustments(!showAdjustments)}
                                    className="p-2 rounded-full hover:bg-gray-800 transition-colors"
                                    aria-label="Toggle Adjustments"
                                    title="Adjustments"
                                >
                                    <FiSliders className={`w-5 h-5 text-gray-400 transition-transform ${showAdjustments ? 'text-brand-400 rotate-90' : ''}`} />
                                </button>
                                <button
                                    onClick={() => setShowFilters(false)}
                                    className="p-2 rounded-full hover:bg-gray-800 transition-colors"
                                    aria-label="Close"
                                >
                                    <FiX className="w-6 h-6 text-gray-400" />
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Main Content - Full screen preview with bottom filter bar */}
                    <div className="flex-1 relative overflow-hidden min-h-0">
                        {/* Preview - Full screen background */}
                        <div className="absolute inset-0 flex items-center justify-center bg-black">
                            <div className="relative w-full h-full max-w-full max-h-full">
                                {mediaType === 'image' ? (
                                    <img
                                        src={selectedMedia}
                                        alt="Filter preview"
                                        className="w-full h-full object-contain"
                                        style={currentFilterStyle}
                                    />
                                ) : (
                                    <video
                                        src={selectedMedia}
                                        className="w-full h-full"
                                        style={{
                                            ...currentFilterStyle,
                                            objectFit: 'cover',
                                            width: '100%',
                                            height: '100%',
                                            display: 'block'
                                        }}
                                        playsInline
                                        muted
                                        loop
                                        autoPlay
                                    />
                                )}
                            </div>
                        </div>

                        {/* Filter Icons Bar - Bottom overlay */}
                        <div className="absolute bottom-4 left-0 right-0 z-10 px-4">
                            <div className="p-2">
                                <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
                                    {[
                                        { id: 'none', name: 'None' },
                                        { id: 'bw', name: 'B&W' },
                                        { id: 'sepia', name: 'Sepia' },
                                        { id: 'vivid', name: 'Vivid' },
                                        { id: 'cool', name: 'Cool' },
                                        { id: 'warm', name: 'Warm' }
                                    ].map((filter) => (
                                        <button
                                            key={filter.id}
                                            onClick={() => setActiveFilter(filter.id)}
                                            className={`flex flex-col items-center justify-center gap-1 px-2 py-1.5 transition-all flex-shrink-0 ${activeFilter === filter.id
                                                ? 'scale-110'
                                                : ''
                                                }`}
                                        >
                                            <div className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${activeFilter === filter.id
                                                ? 'bg-brand-500 border-2 border-white/50 shadow-lg'
                                                : 'bg-white/10 border border-white/20 hover:bg-white/20'
                                                }`}>
                                                {filter.id === 'none' && <FiCircle className="w-4 h-4 text-white" />}
                                                {filter.id === 'bw' && <div className="w-4 h-4 rounded-full bg-gradient-to-br from-white to-gray-400" />}
                                                {filter.id === 'sepia' && <div className="w-4 h-4 rounded-full bg-gradient-to-br from-amber-200 to-amber-800" />}
                                                {filter.id === 'vivid' && <div className="w-4 h-4 rounded-full bg-gradient-to-br from-pink-400 via-purple-500 to-blue-500" />}
                                                {filter.id === 'cool' && <div className="w-4 h-4 rounded-full bg-gradient-to-br from-cyan-300 to-blue-600" />}
                                                {filter.id === 'warm' && <div className="w-4 h-4 rounded-full bg-gradient-to-br from-orange-300 to-red-500" />}
                                            </div>
                                            <span className="text-[10px] font-medium whitespace-nowrap text-white/80">{filter.name}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Adjustments Panel - Bottom overlay, toggled by icon */}
                        {showAdjustments && (
                            <div className="absolute bottom-20 left-0 right-0 z-10 px-4">
                                <div className="bg-black/70 backdrop-blur-lg rounded-2xl p-4 border border-white/20 max-h-[200px] overflow-y-auto">
                                    <div className="space-y-3">
                                        {/* Brightness */}
                                        <div>
                                            <div className="flex items-center justify-between mb-1.5">
                                                <label className="text-xs text-white font-medium">Brightness</label>
                                                <span className="text-xs text-white/80 bg-black/50 px-2 py-0.5 rounded">{Math.round(filterBrightness * 100)}%</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="0.5"
                                                max="1.5"
                                                step="0.01"
                                                value={filterBrightness}
                                                onChange={(e) => setFilterBrightness(parseFloat(e.target.value))}
                                                className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-brand-500"
                                            />
                                        </div>

                                        {/* Contrast */}
                                        <div>
                                            <div className="flex items-center justify-between mb-1.5">
                                                <label className="text-xs text-white font-medium">Contrast</label>
                                                <span className="text-xs text-white/80 bg-black/50 px-2 py-0.5 rounded">{Math.round(filterContrast * 100)}%</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="0.5"
                                                max="1.5"
                                                step="0.01"
                                                value={filterContrast}
                                                onChange={(e) => setFilterContrast(parseFloat(e.target.value))}
                                                className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-brand-500"
                                            />
                                        </div>

                                        {/* Saturation */}
                                        <div>
                                            <div className="flex items-center justify-between mb-1.5">
                                                <label className="text-xs text-white font-medium">Saturation</label>
                                                <span className="text-xs text-white/80 bg-black/50 px-2 py-0.5 rounded">{Math.round(filterSaturation * 100)}%</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="0"
                                                max="2"
                                                step="0.01"
                                                value={filterSaturation}
                                                onChange={(e) => setFilterSaturation(parseFloat(e.target.value))}
                                                className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-brand-500"
                                            />
                                        </div>

                                        {/* Hue */}
                                        <div>
                                            <div className="flex items-center justify-between mb-1.5">
                                                <label className="text-xs text-white font-medium">Hue</label>
                                                <span className="text-xs text-white/80 bg-black/50 px-2 py-0.5 rounded">{Math.round(filterHue)}°</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="-180"
                                                max="180"
                                                step="1"
                                                value={filterHue}
                                                onChange={(e) => setFilterHue(parseInt(e.target.value))}
                                                className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-brand-500"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Footer Actions - Fixed at bottom */}
                    <div className="flex-shrink-0 px-4 py-4 border-t border-white/10 bg-black/30 backdrop-blur-md flex gap-3">
                        <button
                            onClick={() => {
                                setActiveFilter('none');
                                setFilterBrightness(1.0);
                                setFilterContrast(1.0);
                                setFilterSaturation(1.0);
                                setFilterHue(0);
                            }}
                            className="flex-1 px-4 py-3 rounded-xl bg-white/10 font-semibold hover:bg-white/20 transition-colors backdrop-blur-sm border border-white/20"
                            style={{
                                backgroundImage: 'linear-gradient(135deg, #ffffff 0%, #eceff3 32%, #d7dde5 62%, #ffffff 100%)',
                                backgroundSize: '200% 100%',
                                WebkitBackgroundClip: 'text',
                                backgroundClip: 'text',
                                WebkitTextFillColor: 'transparent',
                                color: 'transparent',
                                animation: 'shimmer 6s linear infinite'
                            }}
                        >
                            Reset
                        </button>
                        <button
                            onClick={() => setShowFilters(false)}
                            className="flex-1 px-4 py-3 rounded-xl bg-brand-500/80 font-semibold hover:bg-brand-500 transition-colors backdrop-blur-sm border border-white/20"
                            style={{
                                backgroundImage: 'linear-gradient(135deg, #ffffff 0%, #eceff3 32%, #d7dde5 62%, #ffffff 100%)',
                                backgroundSize: '200% 100%',
                                WebkitBackgroundClip: 'text',
                                backgroundClip: 'text',
                                WebkitTextFillColor: 'transparent',
                                color: 'transparent',
                                animation: 'shimmer 6s linear infinite'
                            }}
                        >
                            Done
                        </button>
                    </div>
                </div>
            )}
            </div>
        </div>
    );
}
