import React from 'react';
import Avatar from './Avatar';
import {
  SHORTS_INDICATOR_RING_COLORS,
  STORY_RING_GAP,
  STORY_RING_GAP_COLOR,
  STORY_RING_SEEN_COLOR,
  STORY_RING_SEEN_WIDTH,
  STORY_RING_WIDTH,
  type StoryRingState,
} from '../utils/storyRingNative';

type Props = {
  size: number;
  src?: string;
  name: string;
  ring?: StoryRingState;
  showRing?: boolean;
  gapColor?: string;
};

export function storyRingPhotoSize(size: number, showRing: boolean): number {
  if (!showRing) return size;
  return Math.max(1, size - (STORY_RING_WIDTH + STORY_RING_GAP) * 2);
}

/** Circular profile ring shared by the web feed and Shorts header. */
export default function ProfileStoryRing({
  size,
  src,
  name,
  ring,
  showRing,
  gapColor = STORY_RING_GAP_COLOR,
}: Props) {
  const state: StoryRingState = ring ?? (showRing ? 'unseen' : 'none');
  const show = state !== 'none';
  const photoSize = storyRingPhotoSize(size, show);
  const photo = <Avatar src={src} name={name} size={photoSize} hideBorder />;
  if (!show) return photo;

  const stroke = state === 'seen' ? STORY_RING_SEEN_WIDTH : STORY_RING_WIDTH;
  const ringPaint =
    state === 'seen'
      ? STORY_RING_SEEN_COLOR
      : `linear-gradient(135deg, ${SHORTS_INDICATOR_RING_COLORS.join(', ')})`;

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: size,
        height: size,
        padding: stroke,
        background: ringPaint,
        boxSizing: 'border-box',
      }}
    >
      <span
        className="flex h-full w-full items-center justify-center rounded-full"
        style={{ background: gapColor, boxSizing: 'border-box' }}
      >
        {photo}
      </span>
    </span>
  );
}
