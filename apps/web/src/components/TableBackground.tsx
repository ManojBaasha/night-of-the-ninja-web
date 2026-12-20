interface TableBackgroundProps {
  mood?: 'night' | 'dawn';
}

export function TableBackground({ mood = 'night' }: TableBackgroundProps) {
  const prefix = mood === 'dawn' ? 'bg-dawn' : 'bg-night';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0b0d14]"
    >
      <picture className="block h-full w-full">
        <source
          media="(orientation: portrait)"
          type="image/webp"
          srcSet={`/art/${prefix}-portrait-640.webp 640w, /art/${prefix}-portrait-1080.webp 1080w`}
          sizes="100vw"
        />
        <source
          media="(orientation: landscape)"
          type="image/webp"
          srcSet={`/art/${prefix}-landscape-960.webp 960w, /art/${prefix}-landscape-1920.webp 1920w`}
          sizes="100vw"
        />
        <img
          src={`/art/${prefix}-landscape-1920.webp`}
          alt=""
          className="h-full w-full object-cover opacity-90 transition-opacity duration-500"
        />
      </picture>
      {/* Subtle vignette for contrast while keeping the cut-paper scenery rich */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/15 to-black/55" />
    </div>
  );
}
