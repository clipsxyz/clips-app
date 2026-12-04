import { FiPlay } from 'react-icons/fi';

type Props = {
    size?: number;
    className?: string;
    /** When true, play badge pops/scales up and fades out into the story frame. */
    exiting?: boolean;
};

/** Gazetteer Shorts splash — loud Stories vibe (web CSS keyframes). */
export default function StoriesPopIcon({ size = 72, className = '', exiting = false }: Props) {
    const playSize = Math.round(size * 0.4);
    const stage = Math.round(size * 2.6);
    const cards = [
        { x: -0.92, y: -0.28, rotate: -22, w: 0.42, h: 0.58, delay: 0 },
        { x: 0.88, y: -0.22, rotate: 20, w: 0.4, h: 0.56, delay: 0.04 },
        { x: -0.68, y: 0.62, rotate: -14, w: 0.36, h: 0.5, delay: 0.08 },
        { x: 0.62, y: 0.58, rotate: 16, w: 0.36, h: 0.5, delay: 0.12 },
    ];

    return (
        <div
            className={`stories-pop-stage ${exiting ? 'stories-pop-stage--exit' : ''} ${className}`}
            style={{ width: stage, height: stage }}
            aria-hidden
        >
            <span className="stories-pop-glow" style={{ width: size * 2.15, height: size * 2.15 }} />

            {[0, 1, 2].map((index) => (
                <span
                    key={`base-${index}`}
                    className={`stories-pop-ring-base stories-pop-ring-base--${index}`}
                    style={{
                        width: size * (1.15 + index * 0.22),
                        height: size * (1.15 + index * 0.22),
                    }}
                />
            ))}

            {[0, 1, 2].map((index) => (
                <span
                    key={`ring-${index}`}
                    className={`stories-pop-ring stories-pop-ring--${index}`}
                    style={{
                        width: size * (1.12 + index * 0.1),
                        height: size * (1.12 + index * 0.1),
                        animationDelay: `${index * 0.14}s`,
                    }}
                />
            ))}

            {cards.map((card, index) => {
                const w = size * card.w;
                const h = size * card.h;
                return (
                    <span
                        key={`card-${index}`}
                        className="stories-pop-card"
                        style={{
                            width: w,
                            height: h,
                            borderRadius: Math.max(8, w * 0.18),
                            left: `calc(50% + ${card.x * size}px)`,
                            top: `calc(50% + ${card.y * size}px)`,
                            transform: `translate(-50%, -50%) rotate(${card.rotate}deg)`,
                            animationDelay: `${card.delay}s`,
                        }}
                    >
                        <span className="stories-pop-card-ticks" aria-hidden>
                            <i />
                            <i />
                            <i />
                        </span>
                    </span>
                );
            })}

            <span className="stories-pop-orbit" style={{ width: size * 1.64, height: size * 1.64 }}>
                <span className="stories-pop-sparkle" />
            </span>

            <div
                className="stories-pop-icon inline-flex items-center justify-center rounded-full"
                style={{
                    width: size,
                    height: size,
                    background: 'linear-gradient(135deg, #0a0a0a 0%, #3d3d3d 48%, #f5f5f5 100%)',
                    border: '3px solid #ffffff',
                }}
            >
                <FiPlay
                    className="text-white ml-0.5 drop-shadow-sm"
                    style={{ width: playSize, height: playSize }}
                />
            </div>
        </div>
    );
}
