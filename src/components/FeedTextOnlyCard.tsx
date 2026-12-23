import React from 'react';
import type { StickerOverlay } from '../types';
import Avatar from './Avatar';
import StickerOverlayComponent from './StickerOverlay';
import { isTextCardStyleId, TEXT_CARD_STYLES, textCardStyleBackground } from '../utils/textCardStyles';
import { FEED_TEXT_CARD_FONT_WEB, feedTextCardType } from '../utils/textCardFeedType';
import { isLikelyLightTextColor } from '../utils/feedTextBubble';
import {
  editorialBodyMaxLines,
  formatEditorialCardMeta,
  isEditorialLongCopy,
  shouldClampEditorialTextCard,
  splitEditorialTextCardCopy,
} from '../utils/editorialTextCard';

const DOUBLE_TAP_MS = 300;
const BODY_COLOR = '#F1F5F9';

type Props = {
  text: string;
  cardStyle?: string | null;
  stickers?: StickerOverlay[];
  locationLabel?: string | null;
  locationLocal?: string | null;
  createdAt?: number | string | null;
  sourceTitle?: string | null;
  sourceType?: string | null;
  isCurated?: boolean;
  linkUrl?: string | null;
  avatarUrl?: string | null;
  authorName?: string | null;
  onDoubleLike: () => Promise<void> | void;
  onHeartAnimation?: (clientX: number, clientY: number) => void;
  onOpenLink?: (url: string) => void;
};

/** Editorial quote / newspaper clipping card. Canvas color stays the author's pick. */
export default function FeedTextOnlyCard({
  text,
  cardStyle,
  stickers,
  locationLabel,
  locationLocal,
  createdAt,
  sourceTitle,
  sourceType,
  isCurated,
  linkUrl,
  avatarUrl,
  authorName,
  onDoubleLike,
  onHeartAnimation,
  onOpenLink,
}: Props) {
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const lastTapRef = React.useRef(0);
  const [tapPosition, setTapPosition] = React.useState<{ x: number; y: number } | null>(null);
  const [bodySize, setBodySize] = React.useState({ width: 0, height: 0 });
  const [cardWidth, setCardWidth] = React.useState(0);
  const trimmed = text.trim();
  const card = isTextCardStyleId(cardStyle) ? TEXT_CARD_STYLES[cardStyle] : null;
  const curated = isCurated === true || sourceType === 'rss';
  const copy = curated
    ? splitEditorialTextCardCopy(trimmed, sourceTitle)
    : { headline: null, body: trimmed };

  React.useEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBodySize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [trimmed, cardStyle]);

  React.useEffect(() => {
    const node = cardRef.current;
    if (!node) return;
    const update = () => {
      const width = node.getBoundingClientRect().width;
      if (width > 0) setCardWidth(width);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [trimmed, cardStyle]);

  if (!trimmed) return null;

  function handleClick(e: React.MouseEvent) {
    const now = Date.now();
    if (now - lastTapRef.current < DOUBLE_TAP_MS) {
      const rect = bodyRef.current?.getBoundingClientRect();
      if (rect) {
        setTapPosition({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }
      onHeartAnimation?.(e.clientX, e.clientY);
      void Promise.resolve(onDoubleLike()).catch(() => {});
      window.setTimeout(() => setTapPosition(null), 500);
    }
    lastTapRef.current = now;
  }

  const textColor = card?.textColor || BODY_COLOR;
  const lightInk = isLikelyLightTextColor(textColor);
  const longCopy = isEditorialLongCopy(copy.body, copy.headline);
  const type = feedTextCardType(copy.headline ? `${copy.headline}\n${copy.body}` : copy.body);
  const meta = formatEditorialCardMeta(locationLabel, createdAt, locationLocal);
  const clampBody = shouldClampEditorialTextCard({
    isCurated: curated,
    sourceType,
    headline: copy.headline,
  });
  const bodyMaxLines = editorialBodyMaxLines(Boolean(copy.headline));
  const bodyClampStyle = clampBody
    ? {
        display: '-webkit-box',
        WebkitBoxOrient: 'vertical' as const,
        WebkitLineClamp: bodyMaxLines,
        overflow: 'hidden',
      }
    : {};
  const quoteColor = lightInk ? 'rgba(255,255,255,0.14)' : 'rgba(26,18,6,0.14)';
  const accentColor = lightInk ? 'rgba(255,255,255,0.35)' : 'rgba(26,18,6,0.35)';
  const metaColor = lightInk ? 'rgba(255,255,255,0.65)' : 'rgba(26,18,6,0.65)';
  const ruleColor = lightInk ? 'rgba(255,255,255,0.16)' : 'rgba(26,18,6,0.16)';
  const href = (linkUrl || '').trim();

  const body = (
    <div
      ref={bodyRef}
      className={`relative flex w-full flex-col justify-between ${clampBody ? 'h-full' : ''}`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute left-0 top-2 bottom-9 w-[3px] rounded-sm"
        style={{ background: accentColor }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute left-2.5 -top-1.5 text-[78px] font-bold leading-none"
        style={{ color: quoteColor }}
      >
        “
      </span>
      <div
        className={`relative z-[1] flex flex-col items-stretch justify-start pl-2.5 pr-0.5 pt-7 ${
          clampBody ? 'min-h-0 flex-1 overflow-hidden' : 'flex-1'
        }`}
      >
        {copy.headline ? (
          <>
            <p
              className="m-0 line-clamp-4 w-full text-left text-[20px] font-extrabold leading-[26px] tracking-[-0.02em]"
              style={{ color: textColor, fontFamily: FEED_TEXT_CARD_FONT_WEB }}
            >
              {copy.headline}
            </p>
            <div className="my-2.5 h-px w-full" style={{ background: ruleColor }} />
            <p
              className="m-0 w-full whitespace-pre-wrap break-words text-left font-medium"
              style={{
                color: textColor,
                fontFamily: FEED_TEXT_CARD_FONT_WEB,
                fontSize: Math.min(type.fontSize, 17),
                lineHeight: 1.42,
                ...bodyClampStyle,
              }}
            >
              {copy.body}
            </p>
          </>
        ) : (
          <p
            className="m-0 w-full whitespace-pre-wrap break-words text-left font-medium"
            style={{
              color: textColor,
              fontFamily: FEED_TEXT_CARD_FONT_WEB,
              fontSize: type.fontSize,
              lineHeight: longCopy ? 1.38 : 1.22,
              letterSpacing: '-0.02em',
              ...bodyClampStyle,
            }}
          >
            {copy.body}
          </p>
        )}
      </div>
      {stickers && stickers.length > 0 && bodySize.width > 0
        ? stickers.map((overlay, index) => {
            const feedScale = 0.6;
            let adjustedX = overlay.x;
            let adjustedY = overlay.y;
            if (overlay.x >= 45 && overlay.x <= 55 && overlay.y >= 45 && overlay.y <= 55) {
              const angle = (index / stickers.length) * Math.PI * 2;
              adjustedX = Math.max(15, Math.min(85, 50 + Math.cos(angle) * 30));
              adjustedY = Math.max(15, Math.min(85, 50 + Math.sin(angle) * 30));
            }
            return (
              <StickerOverlayComponent
                key={overlay.id}
                overlay={{ ...overlay, scale: overlay.scale * feedScale, x: adjustedX, y: adjustedY }}
                onUpdate={() => {}}
                onRemove={() => {}}
                isSelected={false}
                onSelect={() => {}}
                containerWidth={bodySize.width}
                containerHeight={bodySize.height}
              />
            );
          })
        : null}
      {tapPosition ? (
        <span
          className="pointer-events-none absolute z-10 text-2xl"
          style={{ left: tapPosition.x, top: tapPosition.y, transform: 'translate(-50%, -50%)' }}
          aria-hidden
        >
          ♥
        </span>
      ) : null}
      <div className="relative z-[2] mt-4 flex shrink-0 items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[18px]"
            style={{
              border: '1.5px solid rgba(255,255,255,0.65)',
              boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
              background: 'rgba(0,0,0,0.18)',
            }}
          >
            <Avatar src={avatarUrl || undefined} name={authorName || 'User'} size={33} hideBorder />
          </span>
          <span
            className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.1em]"
            style={{ color: metaColor, flex: 1 }}
          >
            {meta}
          </span>
        </div>
        {href ? (
          <button
            type="button"
            className="inline-flex shrink-0 items-center rounded-full p-px text-[11px] font-bold text-white"
            style={{ background: 'linear-gradient(90deg, #A78BFA, #7C3AED, #DB2777)' }}
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenLink) onOpenLink(href);
              else window.open(href, '_blank', 'noopener,noreferrer');
            }}
          >
            <span className="inline-flex items-center gap-1 rounded-full bg-black px-2.5 py-1">
              Learn more
              <span aria-hidden>›</span>
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <div
      className="w-full bg-transparent"
      role="button"
      tabIndex={0}
      aria-label="Double tap to like"
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void Promise.resolve(onDoubleLike()).catch(() => {});
        }
      }}
    >
      <div
        ref={cardRef}
        className={`flex w-full flex-col px-6 pb-3.5 pt-5 ${clampBody ? 'overflow-hidden' : ''}`}
        style={{
          ...(clampBody
            ? { aspectRatio: '10 / 11' }
            : {
                aspectRatio: cardWidth > 0 ? undefined : '10 / 11',
                minHeight: cardWidth > 0 ? Math.round((cardWidth * 11) / 10) : undefined,
              }),
          background: card && isTextCardStyleId(cardStyle) ? textCardStyleBackground(cardStyle) : '#121721',
        }}
      >
        {body}
      </div>
    </div>
  );
}
