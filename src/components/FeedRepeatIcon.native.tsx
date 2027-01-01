import React from 'react';
import Svg, { Path } from 'react-native-svg';

/** Compact centred check, same weight and colour as the two arrows. */
const TICK_PATH = 'M9.05 12.15 11.2 14.2 15.15 9.75';

/**
 * Looping reclip arrows. Each head keeps only the outer barb
 * (the line facing out); the inner barb into the centre is omitted.
 */
export default function FeedRepeatIcon({
    size = 24,
    color = '#FFFFFF',
    strokeWidth = 2,
    checked = false,
}: {
    size?: number;
    color?: string;
    strokeWidth?: number;
    /** Tick between the two arrows after a reclip. */
    checked?: boolean;
}) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <Path
                d="M17 1 21 5H7a4 4 0 0 0-4 4v2"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <Path
                d="M7 23 3 19h14a4 4 0 0 0 4-4v-2"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            {checked ? (
                <Path
                    d={TICK_PATH}
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            ) : null}
        </Svg>
    );
}
