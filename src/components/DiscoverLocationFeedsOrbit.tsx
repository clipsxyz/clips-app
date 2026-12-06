import React from 'react';
import { IoLocation } from 'react-icons/io5';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import Avatar from './Avatar';

function usableHubAvatarUri(raw?: string | null): string | undefined {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return undefined;
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(trimmed)) return undefined;
    if (trimmed.startsWith('data:')) return trimmed;
    return rewriteMediaUrlForClient(trimmed) || trimmed;
}

export type OrbitLocationCard = {
    city: string;
    country?: string;
    coverCandidates: string[];
};

type Props = {
    locations: OrbitLocationCard[];
    onSelectLocation: (city: string) => void;
    onExplore?: () => void;
    /** Authenticated viewer — shown in the hub instead of the pin. */
    viewerAvatarUrl?: string | null;
    viewerName?: string | null;
    viewerHandle?: string | null;
    /** Home place under the avatar (never the featured orbit city). */
    viewerHomeLabel?: string | null;
};

const ORBIT_MS = 18000;

/** Same spectrum as the Create-tab “Add Yours” badge border. */
const ADD_YOURS_RING =
    'linear-gradient(135deg, #22C55E 0%, #FFD400 50%, #FF4D9A 100%)';

function MiniLocationCard({
    location,
    onClick,
}: {
    location: OrbitLocationCard;
    onClick: () => void;
}) {
    const [coverIndex, setCoverIndex] = React.useState(0);
    const activeCover = location.coverCandidates[coverIndex] || '';
    const showCover = Boolean(activeCover);

    React.useEffect(() => {
        setCoverIndex(0);
    }, [location.city, location.coverCandidates.join('|')]);

    return (
        <button
            type="button"
            onClick={onClick}
            className="discover-orbit-card -ml-7 -mt-7 h-14 w-14 overflow-hidden rounded-full p-[1.5px] text-left"
            style={{ backgroundImage: ADD_YOURS_RING }}
            aria-label={`Open ${location.city} location feed`}
        >
            <span className="relative flex h-full w-full flex-col justify-end overflow-hidden rounded-full bg-black">
                {showCover ? (
                    <img
                        key={activeCover}
                        src={activeCover}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                        onError={() => {
                            setCoverIndex((prev) =>
                                prev + 1 < location.coverCandidates.length
                                    ? prev + 1
                                    : location.coverCandidates.length,
                            );
                        }}
                    />
                ) : null}
                <span
                    className="absolute inset-0"
                    style={{
                        backgroundImage:
                            'linear-gradient(180deg, transparent 25%, rgba(0,0,0,0.5) 58%, rgba(0,0,0,0.92) 100%)',
                    }}
                />
                <span className="relative z-[1] px-1 pb-2 text-center text-[8px] font-extrabold leading-tight text-white">
                    {location.city}
                </span>
            </span>
        </button>
    );
}

function formatPlacesSubtitle(cities: string[]): string {
    if (cities.length === 0) return '';
    if (cities.length === 1) return cities[0];
    if (cities.length === 2) return `${cities[0]} and ${cities[1]}`;
    if (cities.length === 3) return `${cities[0]}, ${cities[1]}, and ${cities[2]}`;
    const named = cities.slice(0, 3);
    const rest = cities.length - named.length;
    return `${named[0]}, ${named[1]}, ${named[2]}, and ${rest} other${rest === 1 ? '' : 's'}`;
}

/** Floating orbiting location circles — scale up at the top (web). */
export default function DiscoverLocationFeedsOrbit({
    locations,
    onSelectLocation,
    onExplore,
    viewerAvatarUrl,
    viewerName,
    viewerHandle,
    viewerHomeLabel,
}: Props) {
    const orbitLocations = React.useMemo(
        () => (locations || []).filter((item) => item.city.trim().length > 0).slice(0, 6),
        [locations],
    );

    const placesSubtitle = React.useMemo(
        () => formatPlacesSubtitle(orbitLocations.map((item) => item.city)),
        [orbitLocations],
    );

    if (orbitLocations.length === 0) return null;

    const featured = orbitLocations[0];
    const count = orbitLocations.length;
    const hubName =
        (viewerName || viewerHandle || '').replace(/^@/, '').split('@')[0]?.trim() || 'You';
    const hubLabel = String(viewerHomeLabel || '').trim() || hubName;
    const hubAvatarUri = usableHubAvatarUri(viewerAvatarUrl);
    const showViewerAvatar = Boolean(hubAvatarUri || viewerName || viewerHandle);
    const handleExplore = () => {
        if (onExplore) onExplore();
        else onSelectLocation(hubLabel || featured.city);
    };

    return (
        <div className="mb-5 overflow-visible px-3 pb-1 pt-5 text-center">
            <style>{`
                @keyframes discover-feeds-orbit-spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
                @keyframes discover-feeds-orbit-counter {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(-360deg); }
                }
                @keyframes discover-feeds-orbit-pulse {
                    0%, 100% { transform: scale(1); }
                    50% { transform: scale(1.03); }
                }
                @keyframes discover-orbit-top-scale {
                    0%, 100% { transform: scale(1.36); }
                    50% { transform: scale(0.84); }
                }
                .discover-feeds-orbit-stage {
                    animation: discover-feeds-orbit-pulse 2.4s ease-in-out infinite;
                }
                .discover-feeds-orbit-arm {
                    animation: discover-feeds-orbit-spin ${ORBIT_MS}ms linear infinite;
                }
                .discover-orbit-scale {
                    animation: discover-orbit-top-scale ${ORBIT_MS}ms linear infinite;
                }
                .discover-orbit-card {
                    animation: discover-feeds-orbit-counter ${ORBIT_MS}ms linear infinite;
                }
                @media (prefers-reduced-motion: reduce) {
                    .discover-feeds-orbit-stage,
                    .discover-feeds-orbit-arm,
                    .discover-orbit-scale,
                    .discover-orbit-card {
                        animation: none !important;
                    }
                }
            `}</style>

            <div className="discover-feeds-orbit-stage relative mx-auto mb-[18px] flex h-[290px] w-[220px] items-center justify-center overflow-visible">
                <button
                    type="button"
                    onClick={handleExplore}
                    className="relative z-[2] flex h-[72px] w-[72px] flex-col items-center justify-center gap-0.5 rounded-full bg-black px-1.5"
                    aria-label={`Open ${hubLabel} location feed`}
                >
                    {showViewerAvatar ? (
                        <Avatar
                            src={hubAvatarUri}
                            name={hubName}
                            handle={viewerHandle || undefined}
                            size={36}
                            hideBorder
                        />
                    ) : (
                        <IoLocation size={26} className="text-white" />
                    )}
                    <span className="max-w-[60px] truncate text-[9px] font-extrabold text-white">
                        {hubLabel}
                    </span>
                </button>
                <div className="discover-feeds-orbit-arm absolute inset-0">
                    {orbitLocations.map((location, index) => {
                        const angle = (index / count) * 360 - 90;
                        const peak = ((count - (index % count)) % count) / count;
                        const delayMs = -peak * ORBIT_MS;
                        return (
                            <div
                                key={location.city}
                                className="absolute left-1/2 top-1/2"
                                style={{
                                    transform: `rotate(${angle}deg) translate(80px) rotate(${-angle}deg)`,
                                }}
                            >
                                <div
                                    className="discover-orbit-scale"
                                    style={{ animationDelay: `${delayMs}ms` }}
                                >
                                    <MiniLocationCard
                                        location={location}
                                        onClick={() => onSelectLocation(location.city)}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            <p className="mb-1.5 text-[20px] font-bold text-white">Location feeds</p>
            <p className="mb-1 px-4 text-sm font-medium leading-[19px] text-white/70">
                {placesSubtitle}
            </p>
        </div>
    );
}
