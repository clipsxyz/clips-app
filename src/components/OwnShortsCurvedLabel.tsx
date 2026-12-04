import React, { useEffect, useId, useMemo, useState } from 'react';
import {
    OWN_SHORTS_CANVAS_SIZE,
    ownShortsArcPath,
    ownShortsCurvedLabel,
} from '../utils/ownShortsCurvedLabel';

type Props = {
    hasActiveShorts: boolean;
};

/**
 * Web curved “YOUR SHORTS / ADD SHORTS” label — SVG textPath entrance along the
 * outside of the Shorts chip ring (matches native OwnShortsCurvedLabel).
 */
export default function OwnShortsCurvedLabel({ hasActiveShorts }: Props) {
    const reactId = useId().replace(/:/g, '');
    const pathId = `own-shorts-arc-${reactId}`;
    const label = ownShortsCurvedLabel(hasActiveShorts);
    const arcD = useMemo(() => ownShortsArcPath(), []);
    const [offset, setOffset] = useState('2%');
    const [opacity, setOpacity] = useState(1);

    useEffect(() => {
        const reduce =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduce) {
            setOffset('2%');
            setOpacity(1);
            return;
        }

        let raf = 0;
        const from = 42;
        const to = 2;
        const duration = 920;
        const start = performance.now();

        const tick = (now: number) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - (1 - t) ** 3;
            setOffset(`${from + (to - from) * eased}%`);
            setOpacity(Math.min(1, t / 0.2));
            if (t < 1) raf = window.requestAnimationFrame(tick);
        };

        setOffset(`${from}%`);
        setOpacity(0);
        raf = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(raf);
    }, [label]);

    return (
        <svg
            aria-hidden
            width={OWN_SHORTS_CANVAS_SIZE}
            height={OWN_SHORTS_CANVAS_SIZE}
            viewBox={`0 0 ${OWN_SHORTS_CANVAS_SIZE} ${OWN_SHORTS_CANVAS_SIZE}`}
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible"
            style={{ zIndex: 3 }}
        >
            <defs>
                <path id={pathId} d={arcD} fill="none" />
            </defs>
            <text
                fill="#FFFFFF"
                fontSize="8.5"
                fontWeight="700"
                letterSpacing="1.4"
                style={{ opacity }}
            >
                <textPath href={`#${pathId}`} xlinkHref={`#${pathId}`} startOffset={offset}>
                    {label}
                </textPath>
            </text>
        </svg>
    );
}
