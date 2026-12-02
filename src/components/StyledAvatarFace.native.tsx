import React, { useMemo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, {
    Circle,
    Defs,
    Line,
    LinearGradient as SvgLinearGradient,
    Stop,
} from 'react-native-svg';
import {
    getPhotoAvatarStyle,
    PHOTO_AVATAR_STYLES,
    type PhotoAvatarStyleId,
} from '../utils/avatarStylePresets';

export type AvatarStyleId = PhotoAvatarStyleId;
export type AvatarStyleOption = { id: AvatarStyleId; label: string };

export const AVATAR_STYLE_OPTIONS: AvatarStyleOption[] = PHOTO_AVATAR_STYLES.map((row) => ({
    id: row.id,
    label: row.label,
}));

type Props = {
    uri: string;
    styleId: AvatarStyleId;
    size: number;
    gradKey?: string;
};

function DotField({
    size,
    color,
    step,
    maxR,
}: {
    size: number;
    color: string;
    step: number;
    maxR: number;
}) {
    const dots = useMemo(() => {
        const nodes: React.ReactNode[] = [];
        for (let y = step / 2; y < size; y += step) {
            for (let x = step / 2; x < size; x += step) {
                const r = 1 + ((x + y) % 5) * (maxR / 5);
                nodes.push(
                    <View
                        key={`${x}-${y}`}
                        style={{
                            position: 'absolute',
                            left: x - r,
                            top: y - r,
                            width: r * 2,
                            height: r * 2,
                            borderRadius: r,
                            backgroundColor: color,
                        }}
                    />,
                );
            }
        }
        return nodes;
    }, [size, color, step, maxR]);
    return <View style={StyleSheet.absoluteFill}>{dots}</View>;
}

/**
 * Live photo avatar canvas. Every styleId returns a fully distinct tree so the
 * circular preview always changes when the chip selection changes (New Arch safe).
 */
export default function StyledAvatarFace({ uri, styleId, size, gradKey = 'main' }: Props) {
    const preset = getPhotoAvatarStyle(styleId);
    const radius = size / 2;
    const ring = Math.max(6, Math.round(size * 0.05));
    const labelSize = Math.max(11, Math.round(size * 0.08));
    const neonGrad = `neon-${gradKey}-${size}`;
    const badgeGrad = `badge-${gradKey}-${size}`;

    return (
        <View
            // Remount entire native subtree whenever the active style changes.
            key={`face-${styleId}-${size}-${gradKey}`}
            collapsable={false}
            style={[
                styles.root,
                {
                    width: size,
                    height: size,
                    borderRadius: radius,
                    backgroundColor: preset.plateColor,
                },
            ]}
        >
            <Image
                key={`img-${styleId}-${uri.slice(-24)}`}
                source={{ uri }}
                resizeMode="cover"
                style={[styles.photo, { opacity: preset.photoOpacity }]}
            />

            {styleId === 'comic_ink' ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none" collapsable={false}>
                    <View style={[styles.wash, { backgroundColor: 'rgba(0,0,0,0.35)' }]} />
                    <DotField size={size} color="rgba(0,0,0,0.75)" step={Math.max(7, size / 16)} maxR={3.2} />
                    <DotField size={size} color="rgba(255,255,255,0.28)" step={Math.max(11, size / 11)} maxR={2} />
                    <View style={[styles.inkBarTop, { height: size * 0.12 }]} />
                    <View style={[styles.inkBarBottom, { height: size * 0.16 }]} />
                    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                        <Circle
                            cx={radius}
                            cy={radius}
                            r={radius - ring / 2}
                            stroke="#111111"
                            strokeWidth={ring + 4}
                            fill="transparent"
                        />
                        <Circle
                            cx={radius}
                            cy={radius}
                            r={radius - ring - 6}
                            stroke="#FFFFFF"
                            strokeWidth={2}
                            fill="transparent"
                        />
                        <Line x1={size * 0.08} y1={size * 0.2} x2={size * 0.28} y2={size * 0.1} stroke="#111" strokeWidth={3} />
                        <Line x1={size * 0.72} y1={size * 0.1} x2={size * 0.94} y2={size * 0.22} stroke="#111" strokeWidth={3} />
                    </Svg>
                    <View style={[styles.stamp, { backgroundColor: '#F8FAFC', borderColor: '#111' }]}>
                        <Text style={[styles.stampText, { color: '#111', fontSize: labelSize }]}>INK</Text>
                    </View>
                </View>
            ) : null}

            {styleId === 'pop_poster' ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none" collapsable={false}>
                    <LinearGradient
                        colors={['rgba(236,72,153,0.7)', 'rgba(250,204,21,0.35)', 'rgba(56,189,248,0.65)']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={StyleSheet.absoluteFill}
                    />
                    <View style={[styles.posterStripe, { top: size * 0.18, backgroundColor: '#FDE047' }]} />
                    <View style={[styles.posterStripe, { top: size * 0.26, backgroundColor: '#22D3EE', width: '70%' }]} />
                    <View style={[styles.posterFooter, { height: size * 0.22 }]}>
                        <Text style={[styles.posterFooterText, { fontSize: labelSize }]}>POP</Text>
                    </View>
                    <View
                        style={[
                            styles.ringBorder,
                            {
                                borderRadius: radius,
                                borderWidth: ring,
                                borderColor: '#FDE047',
                            },
                        ]}
                    />
                </View>
            ) : null}

            {styleId === 'neon_duo' ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none" collapsable={false}>
                    <View style={styles.splitRow}>
                        <View style={[styles.splitHalf, { backgroundColor: 'rgba(34,211,238,0.55)' }]} />
                        <View style={[styles.splitHalf, { backgroundColor: 'rgba(232,121,249,0.55)' }]} />
                    </View>
                    {Array.from({ length: Math.floor(size / 5) }).map((_, i) => (
                        <View
                            key={`scan-${i}`}
                            style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                top: i * 5,
                                height: 1,
                                backgroundColor: 'rgba(0,0,0,0.35)',
                            }}
                        />
                    ))}
                    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                        <Defs>
                            <SvgLinearGradient id={neonGrad} x1="0%" y1="0%" x2="100%" y2="0%">
                                <Stop offset="0%" stopColor="#22D3EE" />
                                <Stop offset="50%" stopColor="#A855F7" />
                                <Stop offset="100%" stopColor="#E879F9" />
                            </SvgLinearGradient>
                        </Defs>
                        <Circle
                            cx={radius}
                            cy={radius}
                            r={radius - ring / 2}
                            stroke={`url(#${neonGrad})`}
                            strokeWidth={ring + 2}
                            fill="transparent"
                        />
                    </Svg>
                    <View style={[styles.stamp, { backgroundColor: 'rgba(15,5,40,0.9)', borderColor: '#22D3EE' }]}>
                        <Text style={[styles.stampText, { color: '#22D3EE', fontSize: labelSize }]}>NEON</Text>
                    </View>
                </View>
            ) : null}

            {styleId === 'retro_frame' ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none" collapsable={false}>
                    <View style={[styles.wash, { backgroundColor: 'rgba(146, 84, 22, 0.48)' }]} />
                    <DotField size={size} color="rgba(60,30,10,0.4)" step={Math.max(9, size / 14)} maxR={2.4} />
                    <View
                        style={[
                            styles.ringBorder,
                            { borderRadius: radius, borderWidth: ring + 4, borderColor: '#D6B27C' },
                        ]}
                    />
                    <View
                        style={[
                            styles.ringBorder,
                            {
                                borderRadius: radius - 10,
                                margin: 10,
                                borderWidth: 3,
                                borderColor: '#F8E7C1',
                            },
                        ]}
                    />
                    <View
                        style={[
                            styles.ringBorder,
                            {
                                borderRadius: radius - 20,
                                margin: 20,
                                borderWidth: 2,
                                borderColor: 'rgba(90,40,10,0.75)',
                            },
                        ]}
                    />
                    <View style={[styles.stamp, { backgroundColor: 'rgba(60,30,10,0.92)', borderColor: '#F8E7C1' }]}>
                        <Text style={[styles.stampText, { color: '#F8E7C1', fontSize: labelSize }]}>RETRO</Text>
                    </View>
                </View>
            ) : null}

            {styleId === 'gazetteer_badge' ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none" collapsable={false}>
                    <LinearGradient
                        colors={['rgba(124,58,237,0.45)', 'rgba(219,39,119,0.28)', 'rgba(34,197,94,0.3)']}
                        style={StyleSheet.absoluteFill}
                    />
                    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                        <Defs>
                            <SvgLinearGradient id={badgeGrad} x1="0%" y1="0%" x2="100%" y2="100%">
                                <Stop offset="0%" stopColor="#22C55E" />
                                <Stop offset="50%" stopColor="#FFD400" />
                                <Stop offset="100%" stopColor="#FF4D9A" />
                            </SvgLinearGradient>
                        </Defs>
                        <Circle
                            cx={radius}
                            cy={radius}
                            r={radius - ring / 2}
                            stroke={`url(#${badgeGrad})`}
                            strokeWidth={ring + 4}
                            fill="transparent"
                        />
                        <Circle
                            cx={radius}
                            cy={radius}
                            r={radius - ring - 8}
                            stroke="rgba(255,255,255,0.9)"
                            strokeWidth={2}
                            fill="transparent"
                        />
                    </Svg>
                    <View
                        style={[
                            styles.crest,
                            {
                                width: size * 0.34,
                                height: size * 0.34,
                                borderRadius: size * 0.17,
                                bottom: size * 0.08,
                                marginLeft: -(size * 0.17),
                            },
                        ]}
                    >
                        <LinearGradient colors={['#7C3AED', '#DB2777']} style={StyleSheet.absoluteFill}>
                            <View style={styles.crestInner}>
                                <Text style={{ color: '#FFF', fontWeight: '900', fontSize: size * 0.16 }}>G</Text>
                            </View>
                        </LinearGradient>
                    </View>
                    <View style={[styles.ribbon, { bottom: size * 0.04, minWidth: size * 0.46, marginLeft: -(size * 0.23) }]}>
                        <Text style={[styles.ribbonText, { fontSize: Math.max(8, size * 0.045) }]}>GAZETTEER</Text>
                    </View>
                </View>
            ) : null}

            {/* Always-on style chip so selection changes are unmistakable even on tiny thumbs */}
            {preset.accentLabel ? (
                <View
                    style={[
                        styles.cornerTag,
                        {
                            backgroundColor: preset.plateColor,
                            borderColor: preset.accentColor,
                        },
                    ]}
                    pointerEvents="none"
                >
                    <Text style={{ color: preset.accentColor, fontSize: Math.max(8, size * 0.05), fontWeight: '800' }}>
                        {preset.accentLabel}
                    </Text>
                </View>
            ) : null}

            <View
                pointerEvents="none"
                style={[
                    styles.edgeTint,
                    {
                        borderRadius: radius,
                        borderColor: preset.accentColor || 'rgba(255,255,255,0.15)',
                        borderWidth: styleId === 'original' ? 0 : 2,
                    },
                ]}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        overflow: 'hidden',
    },
    photo: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
    },
    wash: {
        ...StyleSheet.absoluteFill,
    },
    inkBarTop: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        backgroundColor: 'rgba(0,0,0,0.75)',
    },
    inkBarBottom: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: 'rgba(0,0,0,0.82)',
    },
    stamp: {
        position: 'absolute',
        alignSelf: 'center',
        left: '50%',
        marginLeft: -36,
        width: 72,
        bottom: '12%',
        paddingVertical: 4,
        borderRadius: 4,
        borderWidth: 2,
        alignItems: 'center',
        transform: [{ rotate: '-7deg' }],
    },
    stampText: {
        fontWeight: '900',
        letterSpacing: 1.5,
    },
    posterStripe: {
        position: 'absolute',
        left: 0,
        height: 10,
        width: '100%',
        opacity: 0.9,
    },
    posterFooter: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(15,5,30,0.92)',
        alignItems: 'center',
        justifyContent: 'center',
        borderTopWidth: 3,
        borderTopColor: '#FDE047',
    },
    posterFooterText: {
        color: '#FDE047',
        fontWeight: '900',
        letterSpacing: 4,
    },
    ringBorder: {
        ...StyleSheet.absoluteFill,
    },
    splitRow: {
        ...StyleSheet.absoluteFill,
        flexDirection: 'row',
    },
    splitHalf: {
        flex: 1,
    },
    crest: {
        position: 'absolute',
        left: '50%',
        overflow: 'hidden',
        borderWidth: 3,
        borderColor: '#FFFFFF',
    },
    crestInner: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    ribbon: {
        position: 'absolute',
        left: '50%',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 4,
        backgroundColor: 'rgba(11,7,17,0.92)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        alignItems: 'center',
    },
    ribbonText: {
        color: '#F5D0FE',
        fontWeight: '800',
        letterSpacing: 1.2,
    },
    cornerTag: {
        position: 'absolute',
        top: 8,
        right: 8,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
    },
    edgeTint: {
        ...StyleSheet.absoluteFill,
    },
});
