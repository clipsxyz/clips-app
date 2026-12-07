import { useEffect, useState } from 'react';
import type { Post } from '../types';
import { checkFollowsMe } from '../api/client';
import { useFollowState } from './useFollowState';

function truthyFlag(value: unknown): boolean {
    return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * Mutual follow = viewer follows author AND author follows viewer.
 * Uses the live follow bus (same as the Follow button) so a just-completed
 * follow-back shows the newsfeed DM affordance without waiting for a refetch.
 */
export function useMutualFollow(post: Post, isCurrentUser: boolean): boolean {
    const [followsMeFromApi, setFollowsMeFromApi] = useState<boolean | null>(null);
    const authorFollowsYou = truthyFlag(post.authorFollowsYou);
    const { isFollowing } = useFollowState({
        userId: post.user_id ?? post.userId,
        handle: post.userHandle,
        isFollowing: truthyFlag(post.isFollowing),
    });

    useEffect(() => {
        if (isCurrentUser || !isFollowing || authorFollowsYou) {
            setFollowsMeFromApi(null);
            return;
        }
        const handle = String(post.userHandle || '')
            .trim()
            .replace(/^@+/, '');
        if (!handle) {
            setFollowsMeFromApi(false);
            return;
        }
        let cancelled = false;
        checkFollowsMe(handle)
            .then((res) => {
                if (!cancelled) setFollowsMeFromApi(res.follows_me === true);
            })
            .catch(() => {
                if (!cancelled) setFollowsMeFromApi(false);
            });
        return () => {
            cancelled = true;
        };
    }, [post.userHandle, isCurrentUser, isFollowing, authorFollowsYou]);

    return isFollowing && (authorFollowsYou || followsMeFromApi === true);
}
