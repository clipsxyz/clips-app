import {
    verifiedBadgeColors,
    VERIFIED_CHECK_PATH,
    VERIFIED_SEAL_PATH,
} from '../utils/verifiedBadge';

type Props = {
    accountType?: string | null;
    size?: number;
    className?: string;
};

/** Instagram / X–style scalloped verified seal (creator = white, business = blue, general = red). */
export default function VerifiedBadge({ accountType, size = 15, className = '' }: Props) {
    const colors = verifiedBadgeColors(accountType);
    const colored = colors.type !== 'personal';

    return (
        <span
            className={`inline-flex shrink-0 items-center justify-center leading-none ${className}`}
            style={{
                width: size,
                height: size,
                filter: colored
                    ? 'drop-shadow(0 0.5px 0.5px rgba(0,0,0,0.22))'
                    : 'drop-shadow(0 0.5px 0.5px rgba(0,0,0,0.28))',
            }}
            title={colors.label}
            aria-label={colors.label}
        >
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
                <path
                    d={VERIFIED_SEAL_PATH}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={colors.strokeWidth}
                />
                <path d={VERIFIED_CHECK_PATH} fill={colors.check} />
            </svg>
        </span>
    );
}
