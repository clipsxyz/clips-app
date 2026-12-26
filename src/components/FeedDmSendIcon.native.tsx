import React from 'react';
import Svg, { Path } from 'react-native-svg';

/** Open-ring send arrow matching the newsfeed DM composer glyph. */
export default function FeedDmSendIcon({
    size = 18,
    color = '#000000',
    strokeWidth = 2.15,
}: {
    size?: number;
    color?: string;
    strokeWidth?: number;
}) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <Path
                d="M5.35 17.35A8.55 8.55 0 1 1 18.15 16.55L12.15 21.55"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <Path
                d="M12.15 21.55L7.85 14.55L15.55 8.35"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <Path
                d="M11.35 8.35H15.55V12.45"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </Svg>
    );
}
