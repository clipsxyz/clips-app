import React from 'react';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import {
    extractAvatarPresetId,
    getAvatarPreset,
    shouldAnimateAvatarPreset,
} from '../avatars/avatarPresets';
import type { AvatarProps } from './avatarProps';
import { getAvatarInitials, resolveAvatarDimensions } from './avatarProps';
import PlushBearPresetLoop from './avatarPresets/PlushBearPresetLoop';

export default function Avatar({
    src,
    name,
    size = 'md',
    className = '',
    hasStory = false,
    hideBorder = false,
    cornerRadius,
    animate,
    onClick,
}: AvatarProps) {
    const initials = getAvatarInitials(name);
    const preset = getAvatarPreset(src);
    const isPreset = !!preset || !!extractAvatarPresetId(src);
    const photoSrc = !isPreset && src ? rewriteMediaUrlForClient(src) : '';
    const [photoFailed, setPhotoFailed] = React.useState(false);
    React.useEffect(() => {
        setPhotoFailed(false);
    }, [photoSrc]);
    const showPhoto = Boolean(photoSrc) && !photoFailed;
    const isNumericSize = typeof size === 'number';
    const { dim, fontSize } = isNumericSize ? resolveAvatarDimensions(size) : { dim: 0, fontSize: 14 };

    const sizeClasses = {
        sm: 'w-8 h-8 text-xs',
        md: 'w-10 h-10 text-sm',
        lg: 'w-12 h-12 text-base',
        xl: 'w-16 h-16 text-lg',
    } as const;

    const sizeClass = !isNumericSize && typeof size === 'string' && size in sizeClasses
        ? sizeClasses[size as keyof typeof sizeClasses]
        : '';

    const artSize = isNumericSize
        ? dim
        : size === 'sm'
          ? 32
          : size === 'lg'
            ? 48
            : size === 'xl'
              ? 64
              : 40;

    const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const playPresetIdle =
        !!preset && !reduceMotion && shouldAnimateAvatarPreset(size, animate);

    const avatarContent = preset ? (
        <PlushBearPresetLoop preset={preset} size={artSize} animate={playPresetIdle} />
    ) : (
        <>
            {showPhoto ? (
                <img
                    src={photoSrc}
                    alt={`${name}'s profile picture`}
                    className="w-full h-full object-cover rounded-full"
                    onError={() => setPhotoFailed(true)}
                />
            ) : null}
            <div
                className={`absolute inset-0 rounded-full flex items-center justify-center font-bold text-white ${
                    showPhoto ? 'opacity-0' : 'opacity-100'
                } transition-opacity duration-200`}
                style={{ background: '#000000', ...(isNumericSize ? { fontSize } : {}) }}
            >
                {initials}
            </div>
        </>
    );

    const baseClassName = isNumericSize
        ? `${className} ${onClick ? 'cursor-pointer hover:scale-105 transition-transform' : ''} relative rounded-full`
        : `${sizeClass} ${className} ${onClick ? 'cursor-pointer hover:scale-105 transition-transform' : ''}`;

    const handleClick = onClick
        ? (e: React.MouseEvent<HTMLButtonElement>) => onClick(e)
        : undefined;

    // White outline when there's an unviewed active story, subtle translucent otherwise.
    const borderColor = hasStory ? '#7C3AED' : 'rgba(255, 255, 255, 0.15)';
    // Opt-in squircle: overrides the `rounded-full` classes so the inner image and
    // the story ring share a matching rounded-square radius.
    const outerRadius = cornerRadius != null ? cornerRadius : undefined;
    const innerRadius = cornerRadius != null ? Math.max(0, cornerRadius - 2) : undefined;

    const inner = (
        <div
            className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-black"
            style={innerRadius != null ? { borderRadius: innerRadius } : undefined}
        >
            {avatarContent}
        </div>
    );

    const outerStyle = {
        border: hideBorder ? 'none' : `${hasStory ? 1 : 2}px solid ${borderColor}`,
        ...(isNumericSize ? { width: dim, height: dim } : {}),
        ...(outerRadius != null ? { borderRadius: outerRadius } : {}),
    };

    if (onClick) {
        return (
            <button
                type="button"
                onClick={handleClick}
                className={`${baseClassName} relative rounded-full overflow-hidden`}
                style={outerStyle}
            >
                {inner}
            </button>
        );
    }

    return (
        <div
            className={`${baseClassName} relative rounded-full overflow-hidden`}
            style={outerStyle}
        >
            {inner}
        </div>
    );
}
