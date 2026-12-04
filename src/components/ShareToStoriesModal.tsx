import React, { useState } from 'react';
import Swal from 'sweetalert2';
import { useAuth } from '../context/Auth';
import { createStory } from '../api/stories';
import { incrementShares } from '../api/posts';
import { showToast } from '../utils/toast';
import { showUploadOverlay } from '../utils/uploadOverlay';
import { bottomSheet } from '../utils/swalBottomSheet';
import type { Post } from '../types';
import { buildSharePostToStoriesPayload } from '../utils/sharePostToStories';
import { generateShareTextImage } from '../utils/generateShareTextImage';

const SHEET_GRADIENT = 'linear-gradient(160deg, #03091B 0%, #071330 42%, #160830 78%, #0A051C 100%)';
/** Same spectrum as the Add Yours badge border. */
const ADD_YOURS_RING = 'linear-gradient(90deg, #22C55E 0%, #FFD400 50%, #FF4D9A 100%)';

interface ShareToStoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
  post: Post;
  /** Called when share succeeds so the feed can update the post's share count immediately */
  onShareSuccess?: (postId: string) => void;
}

const ShareToStoriesModal: React.FC<ShareToStoriesModalProps> = ({ isOpen, onClose, post, onShareSuccess }) => {
  const { user } = useAuth();
  const [isSharing, setIsSharing] = useState(false);

  if (!isOpen) return null;

  const handleShare = async () => {
    if (!user) {
      alert('Please sign in to share clips.');
      return;
    }

    setIsSharing(true);

    // Optimistic: update share count on the card immediately so the number goes up right away
    window.dispatchEvent(new CustomEvent(`shareAdded-${post.id}`));
    onShareSuccess?.(post.id);

    try {
      let payload = buildSharePostToStoriesPayload(post);

      // Canvas fallback for posts with text but no media (non text-only bubble layout).
      if (!payload.mediaUrl && !payload.isTextOnlyShare) {
        const generated = await generateShareTextImage(payload.shareText || '');
        payload = { ...payload, mediaUrl: generated, mediaType: 'image' };
      }

      // Mirror create-page story UX: close immediately and continue upload in mini overlay.
      const overlay = showUploadOverlay({
        thumbUrl: payload.mediaUrl,
        thumbType: payload.mediaType === 'video' ? 'video' : 'image',
        initialMessage: 'Sharing to Shorts...',
        uploadingTitle: 'Preparing story...',
        successTitle: 'Shared to Shorts',
        errorTitle: 'Story share failed',
      });
      onClose();

      // Create the story (include venue and textStyle/template so shared text-only posts keep template on stories)
      await createStory(
        user.id,
        user.handle || '',
        payload.mediaUrl,
        payload.mediaType,
        payload.shareText,
        payload.locationLabel,
        undefined,
        undefined,
        payload.sharedFromPost,
        payload.sharedFromUser,
        payload.textStyle,
        undefined,
        undefined,
        undefined,
        payload.venue,
        payload.videoPosterUrl,
      );

      // Persist share count (mock storage / API) so it stays correct when user returns to feed
      try {
        await incrementShares(user.id, post.id);
      } catch (_) {
        // Ignore; UI already updated optimistically
      }

      // Notify feed/story rails to refresh immediately.
      window.dispatchEvent(new CustomEvent('storyCreated', {
        detail: { userHandle: user.handle }
      }));
      window.dispatchEvent(new CustomEvent('storiesUpdated'));

      overlay.success('The post is now live in Shorts.');
      showToast?.('The post is now live in Shorts.');
      void Swal.fire(
        bottomSheet({
          title: 'Shared to Shorts',
          message: 'The post is now live in Shorts.',
          icon: 'success',
        }),
      );
    } catch (e) {
      console.error('Failed to share to clips:', e);
      showToast?.('Failed to share to Shorts. Please try again.');
      void Swal.fire(
        bottomSheet({
          title: 'Could not share',
          message: 'Failed to share to Shorts. Please try again.',
          icon: 'alert',
        }),
      );
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center bg-black/70 px-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[360px] rounded-2xl p-[1.5px] shadow-2xl shadow-black/50"
        style={{ background: ADD_YOURS_RING }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="overflow-hidden rounded-[14.5px] p-6"
          style={{ background: SHEET_GRADIENT }}
        >
          <div className="mb-5 flex justify-center">
            <div
              className="rounded-full p-[1.5px]"
              style={{ background: ADD_YOURS_RING }}
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/85">
                {/* Match the newsfeed share affordance (✦ / sparkles). */}
                <span aria-hidden className="inline-flex items-center justify-center text-[36px] leading-none text-white">
                  ✦
                </span>
              </div>
            </div>
          </div>

          <p className="mb-2 text-center text-[11px] font-bold uppercase tracking-[1.2px] text-white">
            Gazetteer says
          </p>

          <p className="mb-6 text-center text-lg font-semibold text-white">
            Share this post to Shorts
          </p>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-white/35 bg-transparent px-4 py-3 font-medium text-white transition-colors hover:bg-white/10"
              disabled={isSharing}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleShare}
              disabled={isSharing}
              className="flex-1 rounded-xl bg-white px-4 py-3 font-medium text-black transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSharing ? 'Sharing...' : 'OK'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShareToStoriesModal;

