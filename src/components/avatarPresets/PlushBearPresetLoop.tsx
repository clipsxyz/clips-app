import React, { useEffect, useState } from 'react';
import type { AvatarPresetDef } from '../../avatars/avatarPresets';
import PlushBearPresetArt from './PlushBearPresetArt';

type Props = {
    preset: AvatarPresetDef;
    size: number;
    /** Muse-like idle when true; otherwise poster still. */
    animate?: boolean;
};

/**
 * Bundled plush character loop (bear/fox/cat/bunny/owl): CSS head sway + bob + wink.
 */
export default function PlushBearPresetLoop({ preset, size, animate = false }: Props) {
    const [winkLeft, setWinkLeft] = useState(false);
    const swayPx = Math.max(1.5, size * 0.035);
    const bobPx = Math.max(1.5, size * 0.028);

    useEffect(() => {
        if (!animate) {
            setWinkLeft(false);
            return;
        }
        let winkOff: ReturnType<typeof setTimeout> | undefined;
        const winkOn = window.setInterval(() => {
            setWinkLeft(true);
            winkOff = window.setTimeout(() => setWinkLeft(false), 220);
        }, 3600);
        return () => {
            window.clearInterval(winkOn);
            if (winkOff) window.clearTimeout(winkOff);
        };
    }, [animate]);

    return (
        <div
            style={{
                width: size,
                height: size,
                borderRadius: '50%',
                overflow: 'hidden',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
        >
            {animate ? (
                <>
                    <div style={{ position: 'absolute', inset: 0 }}>
                        <PlushBearPresetArt preset={preset} size={size} layer="backdrop" />
                    </div>
                    <div
                        className="plush-bear-head"
                        style={{ width: size, height: size, transformOrigin: '50% 72%' }}
                    >
                        <PlushBearPresetArt
                            preset={preset}
                            size={size}
                            layer="head"
                            winkLeft={winkLeft}
                        />
                    </div>
                    <style>{`
                        @keyframes plush-bear-sway {
                            0%, 100% { transform: translate(${0}px, 0) rotate(0deg); }
                            20% { transform: translate(${swayPx}px, ${-bobPx * 0.4}px) rotate(10deg); }
                            40% { transform: translate(0, ${-bobPx}px) rotate(0deg); }
                            60% { transform: translate(${-swayPx}px, ${-bobPx * 0.4}px) rotate(-10deg); }
                            80% { transform: translate(0, 0) rotate(0deg); }
                        }
                        .plush-bear-head {
                            animation: plush-bear-sway 3.5s ease-in-out infinite;
                        }
                        @media (prefers-reduced-motion: reduce) {
                            .plush-bear-head { animation: none; }
                        }
                    `}</style>
                </>
            ) : (
                <PlushBearPresetArt preset={preset} size={size} layer="full" />
            )}
        </div>
    );
}
