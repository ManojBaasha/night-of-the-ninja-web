import type { House, NinjaCardCategory } from '@notn/shared';

interface IconProps {
  className?: string;
}

/**
 * Distinct non-colour-only SVG icons for every Night phase, card category, and House.
 */
export function CategoryIcon({
  category,
  className = 'h-3.5 w-3.5 shrink-0',
}: { category: NinjaCardCategory } & IconProps) {
  switch (category) {
    case 'SPY':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'MYSTIC':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
          <path d="M17 4v4M15 6h4" />
        </svg>
      );
    case 'TRICKSTER':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
        </svg>
      );
    case 'BLIND_ASSASSIN':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <path d="M2 2l20 20M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 4.2A10 10 0 0 1 22 12c-.7 1.3-1.7 2.5-2.9 3.5M6.6 6.6C4.4 8 2.9 10 2 12c1.8 3.6 5.5 6 10 6 1.5 0 3-.3 4.3-.9" />
        </svg>
      );
    case 'SHINOBI':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <path d="M19 3 5 17M14 4l6 6M3 21l4-4M6 14l4 4" />
        </svg>
      );
    case 'REACTION':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <path d="M12 3 4 7v5c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V7l-8-4Z" />
        </svg>
      );
    case 'REVEAL':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
        </svg>
      );
  }
}

export function HouseIcon({
  house,
  className = 'h-3.5 w-3.5 shrink-0',
}: { house: House } & IconProps) {
  if (house === 'LOTUS') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
        <path d="M12 4c2.2 3.2 2.2 6.8 0 10-2.2-3.2-2.2-6.8 0-10Z" />
        <path d="M12 14c3.5-2.5 6.8-2.5 9 0-3 3.2-6 4.5-9 4.5S6 17.2 3 14c2.2-2.5 5.5-2.5 9 0Z" />
      </svg>
    );
  }
  if (house === 'CRANE') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
        <path d="M3 16 10 10 13 4l3 6 5 2-6 3-3 5-2-5-7 1Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M3 15c4-4 14-4 18 0M7 13l5-7 5 7M12 15v6" />
    </svg>
  );
}

export function ShurikenTokenIcon({ className = 'h-4 w-4 shrink-0' }: IconProps) {
  return (
    <img
      src="/art/ui-token-shuriken-128.webp"
      alt=""
      aria-hidden="true"
      className={`inline-block object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${className}`}
    />
  );
}
