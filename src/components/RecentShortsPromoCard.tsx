import React, { useMemo } from 'react';
import { FiPlus } from 'react-icons/fi';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import { getAvatarForHandle } from '../api/users';
import { SHORTS_INDICATOR_RING_COLORS } from '../utils/storyRingNative';
import Avatar from './Avatar';

export type RecentShortsCreator = {
    handle: string;
    name?: string;
    avatarUrl?: string | null;
};

type Props = {
    creators: RecentShortsCreator[];
    fallbackAvatarUrl?: string | null;
    fallbackName?: string;
    viewerHandle?: string | null;
    onAddYours: () => void;
    onViewShorts: () => void;
};

const RING = 176;
const RING_PAD = 3;
const INNER = RING - RING_PAD * 2;
/** 12 clock-hand ticks per revolution (30° each). */
const ORBIT_TICKS = 12;
const TICK_SNAP_MS = 90;
const TICK_HOLD_MS = 1200;
const ORBIT_MS = ORBIT_TICKS * (TICK_SNAP_MS + TICK_HOLD_MS);
const MAX_ORBIT = 4;
/** Base avatar size; scale grows at 12 o'clock and shrinks toward 6. */
const ORBIT_BASE_SIZE = 50;
const SCALE_AT_TOP = 1.3;
const SCALE_AT_BOTTOM = 0.68;
const ORBIT_RADIUS = INNER / 2 - 40;
/** Same spectrum as the Switch feed sheet / menu edge borders. */
const SWITCH_FEED_RING =
    'linear-gradient(135deg, #A78BFA 0%, #7C3AED 50%, #DB2777 100%)';
const BORDER_PAD = 2;

function scaleAtSpin(spinFrac: number, seatAngleDeg: number): number {
    const worldDeg = seatAngleDeg + spinFrac * 360;
    const t = Math.cos(((worldDeg + 90) * Math.PI) / 180);
    return SCALE_AT_BOTTOM + (SCALE_AT_TOP - SCALE_AT_BOTTOM) * ((t + 1) / 2);
}

/** Stepped keyframes: snap to each 30° mark, then hold — clock-hand ticks. */
function buildClockTickKeyframes(direction: 1 | -1): string {
    const lines = ['0% { transform: rotate(0deg); }'];
    const stepFrac = 1 / ORBIT_TICKS;
    const snapFrac = TICK_SNAP_MS / (TICK_SNAP_MS + TICK_HOLD_MS);
    for (let i = 1; i <= ORBIT_TICKS; i += 1) {
        const deg = direction * (i / ORBIT_TICKS) * 360;
        const stepStart = (i - 1) * stepFrac * 100;
        const snapEnd = stepStart + snapFrac * stepFrac * 100;
        const stepEnd = i * stepFrac * 100;
        lines.push(`${snapEnd.toFixed(3)}% { transform: rotate(${deg}deg); }`);
        lines.push(
            i < ORBIT_TICKS
                ? `${stepEnd.toFixed(3)}% { transform: rotate(${deg}deg); }`
                : `100% { transform: rotate(${deg}deg); }`,
        );
    }
    return lines.join('\n');
}

/** Scale peaks at 12 o'clock; steps in sync with the orbit ticks. */
function buildTopScaleKeyframes(seatAngleDeg: number): string {
    const lines = [`0% { transform: scale(${scaleAtSpin(0, seatAngleDeg)}); }`];
    const stepFrac = 1 / ORBIT_TICKS;
    const snapFrac = TICK_SNAP_MS / (TICK_SNAP_MS + TICK_HOLD_MS);
    for (let i = 1; i <= ORBIT_TICKS; i += 1) {
        const scale = scaleAtSpin(i / ORBIT_TICKS, seatAngleDeg);
        const stepStart = (i - 1) * stepFrac * 100;
        const snapEnd = stepStart + snapFrac * stepFrac * 100;
        const stepEnd = i * stepFrac * 100;
        lines.push(`${snapEnd.toFixed(3)}% { transform: scale(${scale}); }`);
        lines.push(
            i < ORBIT_TICKS
                ? `${stepEnd.toFixed(3)}% { transform: scale(${scale}); }`
                : `100% { transform: scale(${scale}); }`,
        );
    }
    return lines.join('\n');
}

const RING_GRADIENT = `linear-gradient(135deg, ${SHORTS_INDICATOR_RING_COLORS.join(', ')})`;

function handleKey(raw?: string | null): string {
    return (raw || '').replace(/^@/, '').trim().toLowerCase();
}

function usableAvatarUri(raw?: string | null): string | undefined {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(trimmed)) return undefined;
    if (trimmed.startsWith('data:')) return trimmed;
    if (/^preset:[a-z0-9_-]+$/i.test(trimmed)) return trimmed;
    return rewriteMediaUrlForClient(trimmed) || trimmed;
}

function displayName(creator: RecentShortsCreator): string {
    const fromHandle = creator.handle.replace(/^@/, '').split('@')[0]?.trim();
    if (fromHandle && fromHandle.toLowerCase() !== 'you') return fromHandle;
    const named = (creator.name || '').replace(/^@/, '').split('@')[0]?.trim();
    if (
        named &&
        named.length <= 28 &&
        !['shared a post', 'new story', 'add yours'].includes(named.toLowerCase())
    ) {
        return named;
    }
    return fromHandle || 'User';
}

export function formatRecentShortsSubtitle(names: string[]): string {
    if (names.length === 0) return 'Share a Short that lasts 24 hours';
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
    return `${names[0]}, ${names[1]}, and ${names.length - 2} others`;
}

export default function RecentShortsPromoCard({
    creators,
    fallbackAvatarUrl,
    fallbackName = 'You',
    viewerHandle,
    onAddYours,
    onViewShorts,
}: Props) {
    const viewerKey = handleKey(viewerHandle || fallbackName);

    const orbitPeople = useMemo(() => {
        const seen = new Set<string>();
        const list: RecentShortsCreator[] = [];
        for (const creator of creators) {
            const key = handleKey(creator.handle);
            if (!key || seen.has(key)) continue;
            if (viewerKey && key === viewerKey) continue;
            seen.add(key);
            list.push(creator);
            if (list.length >= MAX_ORBIT) break;
        }
        if (list.length === 1 && (fallbackAvatarUrl || viewerHandle || fallbackName)) {
            list.push({
                handle: viewerHandle || fallbackName,
                name: fallbackName,
                avatarUrl: fallbackAvatarUrl,
            });
        }
        return list;
    }, [creators, viewerKey, fallbackAvatarUrl, fallbackName, viewerHandle]);

    const realCreators = orbitPeople.filter((p) => handleKey(p.handle) !== viewerKey);
    const showEmptyRing = realCreators.length === 0;
    const subtitle = formatRecentShortsSubtitle(realCreators.map(displayName));

    return (
        <div
            className="mx-4 my-3 flex min-h-[318px] flex-col items-center justify-center rounded-[20px] bg-black px-4 pb-[18px] pt-5"
            role="group"
            aria-label="Recent shorts"
        >
            <style>{`
                @keyframes recent-shorts-orbit-tick {
                    ${buildClockTickKeyframes(1)}
                }
                @keyframes recent-shorts-orbit-face-tick {
                    ${buildClockTickKeyframes(-1)}
                }
                ${orbitPeople
                    .map((_, index) => {
                        const count = Math.max(orbitPeople.length, 1);
                        const angleDeg = -90 + (index / count) * 360;
                        return `@keyframes recent-shorts-orbit-scale-${index} {
                    ${buildTopScaleKeyframes(angleDeg)}
                }`;
                    })
                    .join('\n')}
                .recent-shorts-orbit-arm {
                    transform-origin: 50% 50%;
                    animation: recent-shorts-orbit-tick ${ORBIT_MS}ms linear infinite;
                    will-change: transform;
                }
                .recent-shorts-orbit-face {
                    transform-origin: 50% 50%;
                    animation: recent-shorts-orbit-face-tick ${ORBIT_MS}ms linear infinite;
                    will-change: transform;
                }
                .recent-shorts-orbit-scale {
                    transform-origin: 50% 50%;
                    animation-duration: ${ORBIT_MS}ms;
                    animation-timing-function: linear;
                    animation-iteration-count: infinite;
                    will-change: transform;
                }
                @media (prefers-reduced-motion: reduce) {
                    .recent-shorts-orbit-arm,
                    .recent-shorts-orbit-face,
                    .recent-shorts-orbit-scale {
                        animation: none !important;
                    }
                }
            `}</style>

            <div
                className="mb-4 shrink-0 rounded-full p-[3px]"
                style={{ width: RING, height: RING, backgroundImage: RING_GRADIENT }}
            >
                <div
                    className="relative overflow-hidden rounded-full bg-black"
                    style={{ width: INNER, height: INNER }}
                >
                    {showEmptyRing ? (
                        <div className="flex h-full items-center justify-center px-[18px] text-center">
                            <div>
                                <p className="mb-1.5 text-[15px] font-bold text-white">
                                    No Shorts right now
                                </p>
                                <p className="text-[12px] font-medium leading-4 text-white/55">
                                    Nobody you follow has uploaded a Short in the last 24 hours
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div
                            className="recent-shorts-orbit-arm absolute inset-0"
                            style={{ width: INNER, height: INNER }}
                        >
                            {orbitPeople.map((person, index) => {
                                const count = Math.max(orbitPeople.length, 1);
                                // 12 o'clock start; seats advance clockwise with the arm.
                                const angleDeg = -90 + (index / count) * 360;
                                const size = ORBIT_BASE_SIZE;
                                const rad = (angleDeg * Math.PI) / 180;
                                const x = Math.cos(rad) * ORBIT_RADIUS;
                                const y = Math.sin(rad) * ORBIT_RADIUS;
                                const src =
                                    usableAvatarUri(person.avatarUrl) ||
                                    usableAvatarUri(getAvatarForHandle(person.handle));
                                return (
                                    <span
                                        key={`${person.handle}-${index}`}
                                        className="absolute"
                                        style={{
                                            left: INNER / 2,
                                            top: INNER / 2,
                                            width: size,
                                            height: size,
                                            marginLeft: -size / 2,
                                            marginTop: -size / 2,
                                            transform: `translate(${x}px, ${y}px)`,
                                            zIndex: index + 1,
                                        }}
                                    >
                                        <span className="recent-shorts-orbit-face flex h-full w-full items-center justify-center">
                                            <span
                                                className="recent-shorts-orbit-scale flex h-full w-full items-center justify-center"
                                                style={{
                                                    animationName: `recent-shorts-orbit-scale-${index}`,
                                                }}
                                            >
                                                <span
                                                    className="flex items-center justify-center rounded-full p-[2px]"
                                                    style={{
                                                        width: size,
                                                        height: size,
                                                        backgroundImage: SWITCH_FEED_RING,
                                                    }}
                                                >
                                                    <span
                                                        className="flex items-center justify-center overflow-hidden rounded-full bg-[#111]"
                                                        style={{
                                                            width: size - BORDER_PAD * 2,
                                                            height: size - BORDER_PAD * 2,
                                                        }}
                                                    >
                                                        <Avatar
                                                            src={src}
                                                            name={displayName(person)}
                                                            size={size - BORDER_PAD * 2}
                                                            hideBorder
                                                        />
                                                    </span>
                                                </span>
                                            </span>
                                        </span>
                                    </span>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            <p className="mb-1 text-center text-[20px] font-bold text-white">Recent shorts</p>
            <p className="mb-4 line-clamp-2 min-h-[36px] w-full px-3 text-center text-[14px] leading-[18px] text-[#A1A1A1]">
                {showEmptyRing ? 'Share a Short that lasts 24 hours' : subtitle}
            </p>

            <div className="flex w-full max-w-[340px] items-center justify-center gap-2.5">
                <button
                    type="button"
                    onClick={onAddYours}
                    className="inline-flex h-[42px] flex-1 items-center justify-center gap-1 rounded-full border border-white/35 bg-white/[0.08] px-3.5 text-[14px] font-bold text-white"
                    aria-label="Add yours"
                >
                    <FiPlus className="h-4 w-4" />
                    Add yours
                </button>
                <button
                    type="button"
                    onClick={onViewShorts}
                    className="inline-flex h-[42px] flex-1 items-center justify-center rounded-full bg-white px-3.5 text-[14px] font-bold text-[#111]"
                    aria-label="View Shorts"
                >
                    View Shorts
                </button>
            </div>
        </div>
    );
}
