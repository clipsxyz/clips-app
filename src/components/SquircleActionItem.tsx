import React from 'react';

export function formatRailCount(n: number | undefined): string {
    const v = Math.max(0, Number(n) || 0);
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
    return String(v);
}

type SquircleActionItemProps = {
    label: string;
    accessibilityLabel: string;
    onPress: () => void;
    children: React.ReactNode;
    /** Warm pastel fill for the primary like badge. */
    highlight?: boolean;
    /** Shorts-spectrum ring — used when the viewer has already reclipped. */
    reclipped?: boolean;
    disabled?: boolean;
    buttonRef?: React.Ref<HTMLButtonElement>;
};

/** Full-screen video action badge. Scales to 0.86 while pressed. */
export default function SquircleActionItem({
    label,
    accessibilityLabel,
    onPress,
    children,
    highlight = false,
    reclipped = false,
    disabled = false,
    buttonRef,
}: SquircleActionItemProps) {
    // Already-reclipped stays fully opaque so the active state stays readable.
    const faded = disabled && !reclipped;
    const locked = disabled || reclipped;

    return (
        <div className="flex flex-col items-center">
            <button
                ref={buttonRef}
                type="button"
                aria-label={accessibilityLabel}
                aria-pressed={reclipped || undefined}
                disabled={locked}
                onClick={(e) => {
                    e.stopPropagation();
                    if (!locked) onPress();
                }}
                className={`transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.86] disabled:cursor-not-allowed ${
                    faded ? 'opacity-40' : ''
                }`}
            >
                {reclipped ? (
                    <span
                        className="flex h-11 w-11 items-center justify-center rounded-[13px] p-[2px]"
                        style={{
                            background: 'linear-gradient(135deg, #A78BFA, #7C3AED, #DB2777)',
                        }}
                    >
                        <span className="flex h-full w-full items-center justify-center rounded-[11px] bg-[#0B0C0E]">
                            {children}
                        </span>
                    </span>
                ) : (
                    <span
                        className={`flex h-11 w-11 items-center justify-center rounded-[13px] ${
                            highlight ? 'bg-[#FFF5B8]' : 'bg-white'
                        }`}
                    >
                        {children}
                    </span>
                )}
            </button>
            <span
                className={`mt-[5px] text-center text-[12px] font-bold leading-none ${
                    reclipped ? 'text-[#C084FC]' : 'text-white'
                }`}
            >
                {label}
            </span>
        </div>
    );
}
