import React from 'react';
import Svg, { Path } from 'react-native-svg';

type Props = {
    size?: number;
    color?: string;
};

/**
 * Footer Create glyph: pinpoint dotted open arc + single slanted pencil
 * poking through the top-right gap.
 */
export default function CreatePencilCircleIcon({ size = 30, color = '#FFFFFF' }: Props) {
    return (
        <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
            {/*
              Open dotted arc: from ~3 o'clock clockwise to ~12:30.
              Leaves the top-right quadrant open for the pencil.
            */}
            <Path
                d="M24 14 A10 10 0 1 1 14.6 4.05"
                stroke={color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeDasharray="0.1 4.2"
                fill="none"
            />
            {/*
              Single tapered pencil: nib near center (13,15), body out through
              the top-right gap (~22,6). No ferrule crossbar.
            */}
            <Path
                d="M13 15.2 L14.15 13.55 L20.55 7.15 L22 6.2 L21.05 7.65 L14.65 14.05 L12.55 15.9 Z"
                stroke={color}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
            />
        </Svg>
    );
}
