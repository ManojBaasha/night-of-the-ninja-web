interface CountdownRingProps {
  secondsLeft: number;
  totalSeconds: number;
  paused?: boolean;
}

export function CountdownRing({
  secondsLeft,
  totalSeconds,
  paused = false,
}: CountdownRingProps) {
  const safeTotal = Math.max(1, totalSeconds);
  const ratio = Math.max(0, Math.min(1, secondsLeft / safeTotal));
  const radius = 12;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);
  const urgent = !paused && secondsLeft <= 5;

  return (
    <div
      data-testid="countdown-ring"
      aria-label={paused ? 'Timer paused' : `${secondsLeft} seconds remaining`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 shadow-sm ${
        paused
          ? 'border-night-rim bg-night-slate/90 text-moon-muted'
          : urgent
            ? 'border-seal-crimson bg-seal-crimson/35 text-moon-cream'
            : 'border-gold-seal/65 bg-night-indigo/90 text-moon-cream'
      }`}
    >
      <svg viewBox="0 0 30 30" className="h-5 w-5 -rotate-90" aria-hidden="true">
        <circle
          cx="15"
          cy="15"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="3"
        />
        <circle
          cx="15"
          cy="15"
          r={radius}
          fill="none"
          stroke={urgent ? '#e06c75' : '#c8a256'}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-200 ease-linear"
        />
      </svg>
      <span className="font-mono text-xs font-bold tabular-nums">
        {paused ? 'II' : `${secondsLeft}s`}
      </span>
    </div>
  );
}
