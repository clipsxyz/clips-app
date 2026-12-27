import React from 'react';
import ProfileStoryRing from './ProfileStoryRing';
import { useStoryRingState } from '../hooks/useHasActiveStories';
import type { StoryRingState } from '../utils/storyRingNative';
import { isHandleStoryRingSeen } from '../utils/storyViewedStore';

type Props = {
  handle: string;
  src?: string;
  name: string;
  size: number;
  viewerId?: string;
  isCurrentUser?: boolean;
  initialUnseen?: boolean;
  probe?: boolean;
  onClick?: (hasStory: boolean) => void;
};

/** Feed/header photo: gradient while Shorts are unwatched, grey once watched, none otherwise. */
export default function StoryRingAvatar({
  handle,
  src,
  name,
  size,
  viewerId,
  isCurrentUser,
  initialUnseen,
  probe = true,
  onClick,
}: Props) {
  const ring = useStoryRingState(handle, {
    viewerId,
    isCurrentUser,
    initialUnseen,
    enabled: probe,
  });
  const state: StoryRingState = probe
    ? ring.state
    : initialUnseen
      ? isHandleStoryRingSeen(handle)
        ? 'seen'
        : 'unseen'
      : 'none';
  const hasStory = probe ? ring.hasStory : state !== 'none';
  const body = <ProfileStoryRing src={src} name={name} size={size} ring={state} />;

  if (!onClick) return body;

  return (
    <button
      type="button"
      className="inline-flex shrink-0 items-center justify-center"
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onClick(hasStory);
      }}
      aria-label={hasStory ? `View ${name} Shorts` : `View ${name} profile`}
    >
      {body}
    </button>
  );
}
