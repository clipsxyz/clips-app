import React from 'react';
import type { AvatarPresetDef } from '../../avatars/avatarPresets';

type Props = {
    preset: AvatarPresetDef;
    size: number;
    className?: string;
    layer?: 'full' | 'backdrop' | 'head';
    winkLeft?: boolean;
};

function Eyes({
    winkLeft,
    leftCx = 48,
    rightCx = 80,
    cy = 68,
    r = 4.5,
}: {
    winkLeft: boolean;
    leftCx?: number;
    rightCx?: number;
    cy?: number;
    r?: number;
}) {
    return (
        <>
            {winkLeft ? (
                <path
                    d={`M${leftCx - 6} ${cy} Q${leftCx} ${cy + 4} ${leftCx + 6} ${cy}`}
                    stroke="#1A1008"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    fill="none"
                />
            ) : (
                <>
                    <circle cx={leftCx} cy={cy} r={r} fill="#1A1008" />
                    <circle cx={leftCx + 1.5} cy={cy - 1.5} r={1.4} fill="#FFFFFF" />
                </>
            )}
            <circle cx={rightCx} cy={cy} r={r} fill="#1A1008" />
            <circle cx={rightCx + 1.5} cy={cy - 1.5} r={1.4} fill="#FFFFFF" />
        </>
    );
}

function BearHead({ preset, winkLeft }: { preset: AvatarPresetDef; winkLeft: boolean }) {
    const p = preset.palette;
    return (
        <>
            <circle cx="34" cy="38" r="18" fill={p.fur} />
            <circle cx="34" cy="38" r="10" fill={p.belly} />
            <circle cx="94" cy="38" r="18" fill={p.fur} />
            <circle cx="94" cy="38" r="10" fill={p.belly} />
            <ellipse cx="64" cy="72" rx="42" ry="40" fill={p.fur} />
            <ellipse cx="64" cy="82" rx="26" ry="22" fill={p.belly} />
            <ellipse cx="64" cy="78" rx="16" ry="12" fill={p.muzzle} />
            <ellipse cx="64" cy="80" rx="7" ry="5" fill={p.nose} />
            <Eyes winkLeft={winkLeft} />
            <ellipse cx="46" cy="78" rx="6" ry="3.5" fill={p.blush} />
            <ellipse cx="82" cy="78" rx="6" ry="3.5" fill={p.blush} />
            <path
                d="M56 88 Q64 94 72 88"
                stroke={p.furDark}
                strokeWidth={2}
                strokeLinecap="round"
                fill="none"
                opacity={0.55}
            />
        </>
    );
}

function FoxHead({ preset, winkLeft }: { preset: AvatarPresetDef; winkLeft: boolean }) {
    const p = preset.palette;
    const tip = p.accent || '#FFFFFF';
    return (
        <>
            <path d="M22 58 L34 18 L52 48 Z" fill={p.fur} />
            <path d="M106 58 L94 18 L76 48 Z" fill={p.fur} />
            <path d="M28 52 L34 28 L44 46 Z" fill={tip} opacity={0.9} />
            <path d="M100 52 L94 28 L84 46 Z" fill={tip} opacity={0.9} />
            <ellipse cx="64" cy="72" rx="40" ry="38" fill={p.fur} />
            <ellipse cx="64" cy="84" rx="24" ry="18" fill={p.belly} />
            <ellipse cx="64" cy="80" rx="14" ry="11" fill={p.muzzle} />
            <ellipse cx="64" cy="82" rx="5" ry="4" fill={p.nose} />
            <Eyes winkLeft={winkLeft} cy={66} />
            <ellipse cx="46" cy="76" rx="6" ry="3.5" fill={p.blush} />
            <ellipse cx="82" cy="76" rx="6" ry="3.5" fill={p.blush} />
            <path
                d="M56 90 Q64 95 72 90"
                stroke={p.furDark}
                strokeWidth={2}
                strokeLinecap="round"
                fill="none"
                opacity={0.5}
            />
        </>
    );
}

function CatHead({ preset, winkLeft }: { preset: AvatarPresetDef; winkLeft: boolean }) {
    const p = preset.palette;
    return (
        <>
            <path d="M28 56 L36 16 L54 46 Z" fill={p.fur} />
            <path d="M100 56 L92 16 L74 46 Z" fill={p.fur} />
            <path d="M34 48 L38 26 L48 44 Z" fill={p.belly} />
            <path d="M94 48 L90 26 L80 44 Z" fill={p.belly} />
            <ellipse cx="64" cy="72" rx="40" ry="38" fill={p.fur} />
            <ellipse cx="64" cy="84" rx="22" ry="16" fill={p.belly} />
            <ellipse cx="64" cy="78" rx="12" ry="9" fill={p.muzzle} />
            <ellipse cx="64" cy="80" rx="4.5" ry="3.5" fill={p.nose} />
            <Eyes winkLeft={winkLeft} r={4.2} />
            <path d="M20 74 L40 76" stroke={p.furDark} strokeWidth={1.4} strokeLinecap="round" opacity={0.45} />
            <path d="M22 82 L40 80" stroke={p.furDark} strokeWidth={1.4} strokeLinecap="round" opacity={0.45} />
            <path d="M108 74 L88 76" stroke={p.furDark} strokeWidth={1.4} strokeLinecap="round" opacity={0.45} />
            <path d="M106 82 L88 80" stroke={p.furDark} strokeWidth={1.4} strokeLinecap="round" opacity={0.45} />
            <ellipse cx="46" cy="76" rx="5.5" ry="3.2" fill={p.blush} />
            <ellipse cx="82" cy="76" rx="5.5" ry="3.2" fill={p.blush} />
        </>
    );
}

function BunnyHead({ preset, winkLeft }: { preset: AvatarPresetDef; winkLeft: boolean }) {
    const p = preset.palette;
    const inner = p.accent || p.belly;
    return (
        <>
            <ellipse cx="42" cy="22" rx="12" ry="28" fill={p.fur} />
            <ellipse cx="86" cy="22" rx="12" ry="28" fill={p.fur} />
            <ellipse cx="42" cy="24" rx="6" ry="18" fill={inner} />
            <ellipse cx="86" cy="24" rx="6" ry="18" fill={inner} />
            <ellipse cx="64" cy="76" rx="38" ry="36" fill={p.fur} />
            <ellipse cx="64" cy="88" rx="22" ry="16" fill={p.belly} />
            <ellipse cx="64" cy="82" rx="12" ry="9" fill={p.muzzle} />
            <ellipse cx="64" cy="84" rx="4" ry="3.2" fill={p.nose} />
            <Eyes winkLeft={winkLeft} cy={70} />
            <ellipse cx="48" cy="80" rx="5.5" ry="3.2" fill={p.blush} />
            <ellipse cx="80" cy="80" rx="5.5" ry="3.2" fill={p.blush} />
            <path
                d="M58 92 Q64 96 70 92"
                stroke={p.furDark}
                strokeWidth={1.8}
                strokeLinecap="round"
                fill="none"
                opacity={0.5}
            />
        </>
    );
}

function OwlHead({ preset, winkLeft }: { preset: AvatarPresetDef; winkLeft: boolean }) {
    const p = preset.palette;
    const beak = p.accent || p.nose;
    return (
        <>
            <ellipse cx="40" cy="36" rx="14" ry="10" fill={p.furDark} opacity={0.85} />
            <ellipse cx="88" cy="36" rx="14" ry="10" fill={p.furDark} opacity={0.85} />
            <ellipse cx="64" cy="72" rx="42" ry="40" fill={p.fur} />
            <ellipse cx="64" cy="86" rx="26" ry="20" fill={p.belly} />
            <circle cx="48" cy="66" r="14" fill={p.muzzle} />
            <circle cx="80" cy="66" r="14" fill={p.muzzle} />
            <Eyes winkLeft={winkLeft} leftCx={48} rightCx={80} cy={66} r={5.5} />
            <path d="M58 78 L64 88 L70 78 Z" fill={beak} />
            <ellipse cx="40" cy="84" rx="5" ry="3" fill={p.blush} />
            <ellipse cx="88" cy="84" rx="5" ry="3" fill={p.blush} />
        </>
    );
}

function HeadForSpecies({ preset, winkLeft }: { preset: AvatarPresetDef; winkLeft: boolean }) {
    switch (preset.species) {
        case 'fox':
            return <FoxHead preset={preset} winkLeft={winkLeft} />;
        case 'cat':
            return <CatHead preset={preset} winkLeft={winkLeft} />;
        case 'bunny':
            return <BunnyHead preset={preset} winkLeft={winkLeft} />;
        case 'owl':
            return <OwlHead preset={preset} winkLeft={winkLeft} />;
        case 'bear':
        default:
            return <BearHead preset={preset} winkLeft={winkLeft} />;
    }
}

/** Soft plush character still / layered art for the animated idle loop. */
export default function PlushBearPresetArt({
    preset,
    size,
    className,
    layer = 'full',
    winkLeft = false,
}: Props) {
    const { palette: p } = preset;
    const [bg0, bg1] = p.backdrop;
    const gradId = `plush-bg-${preset.slug}-${layer}`;

    const backdrop = (
        <>
            <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor={bg0} />
                    <stop offset="100%" stopColor={bg1} />
                </linearGradient>
            </defs>
            <circle cx="64" cy="64" r="64" fill={`url(#${gradId})`} />
        </>
    );

    const head = <HeadForSpecies preset={preset} winkLeft={winkLeft} />;

    const content =
        layer === 'backdrop' ? backdrop : layer === 'head' ? head : (
            <>
                {backdrop}
                {head}
            </>
        );

    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 128 128"
            width={size}
            height={size}
            className={className}
            role="img"
            aria-label={preset.label}
            style={{ display: 'block', width: size, height: size }}
        >
            {content}
        </svg>
    );
}
