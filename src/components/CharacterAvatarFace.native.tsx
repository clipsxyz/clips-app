import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

export type CharacterBaseId = 'round' | 'soft' | 'sharp' | 'bold';
export type CharacterHairId = 'short' | 'wavy' | 'bun' | 'fade';
export type CharacterAccessoryId = 'none' | 'glasses' | 'shades' | 'earrings';
export type CharacterBackdropId = 'violet' | 'neon' | 'dusk' | 'mint' | 'badge';

export type CharacterAvatarConfig = {
    base: CharacterBaseId;
    hair: CharacterHairId;
    accessory: CharacterAccessoryId;
    backdrop: CharacterBackdropId;
};

export const DEFAULT_CHARACTER_AVATAR: CharacterAvatarConfig = {
    base: 'round',
    hair: 'short',
    accessory: 'none',
    backdrop: 'violet',
};

export const CHARACTER_BASES: Array<{ id: CharacterBaseId; label: string; skin: string }> = [
    { id: 'round', label: 'Round', skin: '#F5C7A9' },
    { id: 'soft', label: 'Soft', skin: '#E0A67C' },
    { id: 'sharp', label: 'Sharp', skin: '#C68642' },
    { id: 'bold', label: 'Bold', skin: '#8D5524' },
];

export const CHARACTER_HAIR: Array<{ id: CharacterHairId; label: string; color: string }> = [
    { id: 'short', label: 'Short', color: '#1F2937' },
    { id: 'wavy', label: 'Wavy', color: '#7C2D12' },
    { id: 'bun', label: 'Bun', color: '#111827' },
    { id: 'fade', label: 'Fade', color: '#374151' },
];

export const CHARACTER_ACCESSORIES: Array<{ id: CharacterAccessoryId; label: string }> = [
    { id: 'none', label: 'None' },
    { id: 'glasses', label: 'Glasses' },
    { id: 'shades', label: 'Shades' },
    { id: 'earrings', label: 'Earrings' },
];

export const CHARACTER_BACKDROPS: Array<{
    id: CharacterBackdropId;
    label: string;
    colors: [string, string];
}> = [
    { id: 'violet', label: 'Violet', colors: ['#4C1D95', '#7C3AED'] },
    { id: 'neon', label: 'Neon', colors: ['#0E7490', '#DB2777'] },
    { id: 'dusk', label: 'Dusk', colors: ['#1E1B4B', '#9D174D'] },
    { id: 'mint', label: 'Mint', colors: ['#064E3B', '#34D399'] },
    { id: 'badge', label: 'Badge', colors: ['#312E81', '#F472B6'] },
];

type Props = {
    config: CharacterAvatarConfig;
    size: number;
};

/** Fully illustrated avatar — no selfie required. Composited 100% on-device. */
export default function CharacterAvatarFace({ config, size }: Props) {
    const radius = size / 2;
    const skin = CHARACTER_BASES.find((b) => b.id === config.base)?.skin || '#F5C7A9';
    const hair = CHARACTER_HAIR.find((h) => h.id === config.hair)?.color || '#1F2937';
    const backdrop = CHARACTER_BACKDROPS.find((b) => b.id === config.backdrop)?.colors || [
        '#4C1D95',
        '#7C3AED',
    ];
    const cx = radius;
    const cy = radius;
    const faceR = size * 0.32;
    const faceY = size * 0.52;

    return (
        <View
            key={`char-${config.base}-${config.hair}-${config.accessory}-${config.backdrop}-${size}`}
            collapsable={false}
            style={[styles.root, { width: size, height: size, borderRadius: radius }]}
        >
            <LinearGradient colors={backdrop} style={StyleSheet.absoluteFill} />

            {config.backdrop === 'badge' ? (
                <View style={[styles.badgeRing, { borderRadius: radius, borderWidth: size * 0.045 }]} />
            ) : null}

            <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                {/* Shoulders */}
                <Ellipse cx={cx} cy={size * 0.92} rx={size * 0.34} ry={size * 0.16} fill="#312E81" />
                <Ellipse cx={cx} cy={size * 0.9} rx={size * 0.28} ry={size * 0.12} fill="#4C1D95" />

                {/* Hair back */}
                {config.hair === 'wavy' ? (
                    <Path
                        d={`M ${cx - faceR * 1.15} ${faceY - faceR * 0.2}
                            Q ${cx} ${faceY - faceR * 1.55} ${cx + faceR * 1.15} ${faceY - faceR * 0.2}
                            Q ${cx + faceR * 1.3} ${faceY + faceR * 0.9} ${cx + faceR * 0.9} ${faceY + faceR}
                            Q ${cx} ${faceY + faceR * 0.35} ${cx - faceR * 0.9} ${faceY + faceR}
                            Q ${cx - faceR * 1.3} ${faceY + faceR * 0.9} ${cx - faceR * 1.15} ${faceY - faceR * 0.2} Z`}
                        fill={hair}
                    />
                ) : null}
                {config.hair === 'bun' ? (
                    <Circle cx={cx} cy={faceY - faceR * 1.15} r={faceR * 0.42} fill={hair} />
                ) : null}

                {/* Face */}
                {config.base === 'sharp' ? (
                    <Path
                        d={`M ${cx} ${faceY - faceR}
                            L ${cx + faceR * 0.92} ${faceY - faceR * 0.2}
                            L ${cx + faceR * 0.7} ${faceY + faceR * 0.85}
                            L ${cx} ${faceY + faceR}
                            L ${cx - faceR * 0.7} ${faceY + faceR * 0.85}
                            L ${cx - faceR * 0.92} ${faceY - faceR * 0.2} Z`}
                        fill={skin}
                    />
                ) : (
                    <Ellipse
                        cx={cx}
                        cy={faceY}
                        rx={faceR * (config.base === 'bold' ? 1.05 : 0.95)}
                        ry={faceR * (config.base === 'soft' ? 1.08 : 1)}
                        fill={skin}
                    />
                )}

                {/* Hair front */}
                {config.hair === 'short' || config.hair === 'fade' ? (
                    <Path
                        d={`M ${cx - faceR * 0.98} ${faceY - faceR * 0.15}
                            Q ${cx} ${faceY - faceR * 1.35} ${cx + faceR * 0.98} ${faceY - faceR * 0.15}
                            Q ${cx + faceR * 0.7} ${faceY - faceR * 0.55} ${cx} ${faceY - faceR * 0.45}
                            Q ${cx - faceR * 0.7} ${faceY - faceR * 0.55} ${cx - faceR * 0.98} ${faceY - faceR * 0.15} Z`}
                        fill={hair}
                    />
                ) : null}
                {config.hair === 'bun' ? (
                    <Path
                        d={`M ${cx - faceR * 0.95} ${faceY - faceR * 0.1}
                            Q ${cx} ${faceY - faceR * 1.2} ${cx + faceR * 0.95} ${faceY - faceR * 0.1}
                            L ${cx + faceR * 0.7} ${faceY - faceR * 0.35}
                            Q ${cx} ${faceY - faceR * 0.7} ${cx - faceR * 0.7} ${faceY - faceR * 0.35} Z`}
                        fill={hair}
                    />
                ) : null}
                {config.hair === 'wavy' ? (
                    <Path
                        d={`M ${cx - faceR * 0.9} ${faceY - faceR * 0.25}
                            Q ${cx - faceR * 0.4} ${faceY - faceR * 0.9} ${cx} ${faceY - faceR * 0.55}
                            Q ${cx + faceR * 0.4} ${faceY - faceR * 0.95} ${cx + faceR * 0.9} ${faceY - faceR * 0.25}
                            Q ${cx + faceR * 0.35} ${faceY - faceR * 0.5} ${cx} ${faceY - faceR * 0.35}
                            Q ${cx - faceR * 0.35} ${faceY - faceR * 0.5} ${cx - faceR * 0.9} ${faceY - faceR * 0.25} Z`}
                        fill={hair}
                    />
                ) : null}

                {/* Eyes */}
                <Ellipse cx={cx - faceR * 0.35} cy={faceY - faceR * 0.05} rx={faceR * 0.12} ry={faceR * 0.1} fill="#111827" />
                <Ellipse cx={cx + faceR * 0.35} cy={faceY - faceR * 0.05} rx={faceR * 0.12} ry={faceR * 0.1} fill="#111827" />
                <Circle cx={cx - faceR * 0.32} cy={faceY - faceR * 0.08} r={faceR * 0.035} fill="#FFFFFF" />
                <Circle cx={cx + faceR * 0.38} cy={faceY - faceR * 0.08} r={faceR * 0.035} fill="#FFFFFF" />

                {/* Smile */}
                <Path
                    d={`M ${cx - faceR * 0.28} ${faceY + faceR * 0.35}
                        Q ${cx} ${faceY + faceR * 0.55} ${cx + faceR * 0.28} ${faceY + faceR * 0.35}`}
                    stroke="#9A3412"
                    strokeWidth={Math.max(2, size * 0.012)}
                    fill="transparent"
                    strokeLinecap="round"
                />

                {/* Accessories */}
                {config.accessory === 'glasses' ? (
                    <>
                        <Rect
                            x={cx - faceR * 0.55}
                            y={faceY - faceR * 0.2}
                            width={faceR * 0.4}
                            height={faceR * 0.28}
                            rx={faceR * 0.08}
                            stroke="#111827"
                            strokeWidth={2}
                            fill="rgba(255,255,255,0.15)"
                        />
                        <Rect
                            x={cx + faceR * 0.15}
                            y={faceY - faceR * 0.2}
                            width={faceR * 0.4}
                            height={faceR * 0.28}
                            rx={faceR * 0.08}
                            stroke="#111827"
                            strokeWidth={2}
                            fill="rgba(255,255,255,0.15)"
                        />
                        <Path
                            d={`M ${cx - faceR * 0.15} ${faceY - faceR * 0.06} L ${cx + faceR * 0.15} ${faceY - faceR * 0.06}`}
                            stroke="#111827"
                            strokeWidth={2}
                        />
                    </>
                ) : null}
                {config.accessory === 'shades' ? (
                    <>
                        <Rect
                            x={cx - faceR * 0.58}
                            y={faceY - faceR * 0.22}
                            width={faceR * 0.44}
                            height={faceR * 0.3}
                            rx={faceR * 0.1}
                            fill="#0F172A"
                        />
                        <Rect
                            x={cx + faceR * 0.14}
                            y={faceY - faceR * 0.22}
                            width={faceR * 0.44}
                            height={faceR * 0.3}
                            rx={faceR * 0.1}
                            fill="#0F172A"
                        />
                        <Path
                            d={`M ${cx - faceR * 0.14} ${faceY - faceR * 0.07} L ${cx + faceR * 0.14} ${faceY - faceR * 0.07}`}
                            stroke="#0F172A"
                            strokeWidth={3}
                        />
                    </>
                ) : null}
                {config.accessory === 'earrings' ? (
                    <>
                        <Circle cx={cx - faceR * 0.95} cy={faceY + faceR * 0.15} r={faceR * 0.08} fill="#FBBF24" />
                        <Circle cx={cx + faceR * 0.95} cy={faceY + faceR * 0.15} r={faceR * 0.08} fill="#FBBF24" />
                    </>
                ) : null}
            </Svg>

            <View style={[styles.tag, { bottom: size * 0.06 }]}>
                <Text style={[styles.tagText, { fontSize: Math.max(9, size * 0.05) }]}>CHARACTER</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        overflow: 'hidden',
        backgroundColor: '#312E81',
    },
    badgeRing: {
        ...StyleSheet.absoluteFill,
        borderColor: '#F472B6',
    },
    tag: {
        position: 'absolute',
        alignSelf: 'center',
        left: '50%',
        marginLeft: -48,
        width: 96,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: 'rgba(11,7,17,0.75)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)',
        alignItems: 'center',
    },
    tagText: {
        color: '#E9D5FF',
        fontWeight: '800',
        letterSpacing: 1,
    },
});
