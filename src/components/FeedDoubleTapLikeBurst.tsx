import React from 'react';
import { IoLocation } from 'react-icons/io5';

/** Same duration as the Follow pill location-pin burst. */
export const FEED_LIKE_LOCATION_BURST_MS = 2400;
const THUMB_SIZE = 96;
const BURST_SIZE = 220;
/** Start at the thumb rim so the Follow-sized flight is visible beside the icon. */
const PIN_ORIGIN = 40;
const PINS = [
    { angle: -150, radius: 34, size: 13, tilt: -16 },
    { angle: -95, radius: 38, size: 14, tilt: -6 },
    { angle: -40, radius: 32, size: 12, tilt: 14 },
    { angle: 25, radius: 34, size: 13, tilt: 18 },
    { angle: 95, radius: 30, size: 11, tilt: -12 },
    { angle: 155, radius: 40, size: 15, tilt: 8 },
] as const;

const THUMB_PATH =
    'M2 9H5V21H2C1.45 21 1 20.55 1 20V10C1 9.45 1.45 9 2 9ZM7.29 7.71L13.69 1.31C13.87 1.13 14.15 1.11 14.35 1.26L15.2 1.9C15.68 2.26 15.9 2.88 15.75 3.47L14.6 8H21C22.1 8 23 8.9 23 10V12.1C23 12.36 22.95 12.62 22.85 12.87L19.76 20.38C19.6 20.76 19.24 21 18.83 21H8C7.45 21 7 20.55 7 20V8.41C7 8.15 7.11 7.89 7.29 7.71Z';

function pinOpacity(t: number): number {
    if (t <= 0) return 0;
    if (t < 0.06) return t / 0.06;
    if (t < 0.82) return 1;
    return 1 - (t - 0.82) / 0.18;
}

function LikePin({
    progress,
    angle,
    radius,
    size,
    tilt,
}: {
    progress: number;
    angle: number;
    radius: number;
    size: number;
    tilt: number;
}) {
    const rad = (angle * Math.PI) / 180;
    const arc = Math.sin(Math.PI * progress) * 8;
    const dist = PIN_ORIGIN + radius * progress;
    return (
        <span
            aria-hidden
            style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: size,
                height: size,
                marginLeft: -size / 2,
                marginTop: -size / 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pinOpacity(progress),
                transform: `translate(${Math.cos(rad) * dist}px, ${Math.sin(rad) * dist - arc}px) rotate(${tilt * progress}deg) scale(${0.55 + progress * 0.55})`,
                filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.45))',
                zIndex: 30,
            }}
        >
            <IoLocation size={size} color="#FFFFFF" />
        </span>
    );
}

type Props = {
    x: number;
    y: number;
};

/** Double-tap like: white thumb plus the Follow location-pin burst. */
export default function FeedDoubleTapLikeBurst({ x, y }: Props) {
    const [progress, setProgress] = React.useState(0);

    React.useEffect(() => {
        const start = performance.now();
        let frame = 0;
        const tick = (now: number) => {
            const next = Math.min(1, (now - start) / FEED_LIKE_LOCATION_BURST_MS);
            setProgress(next);
            if (next < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, []);

    return (
        <div
            className="absolute pointer-events-none z-50"
            style={{
                left: x - BURST_SIZE / 2,
                top: y - BURST_SIZE / 2,
                width: BURST_SIZE,
                height: BURST_SIZE,
                overflow: 'visible',
            }}
        >
            {PINS.map((pin, index) => (
                <LikePin
                    key={index}
                    progress={progress}
                    angle={pin.angle}
                    radius={pin.radius}
                    size={pin.size}
                    tilt={pin.tilt}
                />
            ))}
            <div
                className="absolute flex items-center justify-center"
                style={{
                    left: '50%',
                    top: '50%',
                    width: THUMB_SIZE,
                    height: THUMB_SIZE,
                    marginLeft: -THUMB_SIZE / 2,
                    marginTop: -THUMB_SIZE / 2,
                    zIndex: 40,
                    animation: 'heartPopUp 0.5s cubic-bezier(0.34, 1.4, 0.64, 1) forwards',
                }}
            >
                <svg
                    className="h-full w-full flex-shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    style={{ filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.4))' }}
                >
                    <path fill="#ffffff" d={THUMB_PATH} />
                </svg>
            </div>
        </div>
    );
}
