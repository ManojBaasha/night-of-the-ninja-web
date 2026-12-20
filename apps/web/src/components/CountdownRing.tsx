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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${
        paused
          ? 'border-stone-600 bg-stone-900/90 text-stone-300'
          : urgent
            ? 'border-rose-400/70 bg-rose-950/75 text-rose-100'
            : 'border-amber-400/50 bg-stone-950/85 text-amber-100'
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
          stroke={urgent ? '#fb7185' : '#fbbf24'}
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
