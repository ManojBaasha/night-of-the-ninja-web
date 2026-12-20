import { useEffect, useRef } from 'react';

interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  label: string;
  valueTestId?: string;
  onChange: (nextValue: number) => void;
}

/**
 * Cut-paper numeric stepper with large touch-friendly − / + buttons,
 * hold-to-repeat acceleration, min/max clamping, and zero browser number spinners.
 */
export function NumberStepper({
  value,
  min,
  max,
  step = 1,
  unit,
  disabled = false,
  label,
  valueTestId,
  onChange,
}: NumberStepperProps) {
  const valueRef = useRef(value);
  valueRef.current = value;

  const holdTimeoutRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const activePointerRef = useRef(false);

  const stopHold = () => {
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  useEffect(() => stopHold, []);

  const applyDelta = (delta: number) => {
    if (disabled) return;
    const clamped = Math.max(min, Math.min(max, valueRef.current + delta));
    if (clamped !== valueRef.current) {
      valueRef.current = clamped;
      onChange(clamped);
    } else {
      stopHold();
    }
  };

  const startHold = (delta: number) => {
    if (disabled) return;
    activePointerRef.current = true;
    applyDelta(delta);
    stopHold();
    holdTimeoutRef.current = window.setTimeout(() => {
      holdIntervalRef.current = window.setInterval(() => {
        applyDelta(delta);
      }, 90);
    }, 360);
  };

  const canDec = !disabled && value > min;
  const canInc = !disabled && value < max;

  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 items-center gap-1 select-none"
    >
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={!canDec}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          startHold(-step);
        }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        onClick={() => {
          // Keyboard activation (Enter/Space) fires click without pointerdown
          if (activePointerRef.current) {
            activePointerRef.current = false;
            return;
          }
          applyDelta(-step);
        }}
        className="btn-tab h-8 w-8 text-sm leading-none sm:h-7 sm:w-7"
      >
        −
      </button>

      <span
        data-testid={valueTestId}
        className="min-w-11 rounded-md border border-night-rim/65 bg-night-deep/80 px-1.5 py-1 text-center font-mono text-xs font-extrabold tabular-nums text-moon-cream shadow-inner"
      >
        {value}
        {unit ?? ''}
      </span>

      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={!canInc}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          startHold(step);
        }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        onClick={() => {
          if (activePointerRef.current) {
            activePointerRef.current = false;
            return;
          }
          applyDelta(step);
        }}
        className="btn-tab h-8 w-8 text-sm leading-none sm:h-7 sm:w-7"
      >
        +
      </button>
    </div>
  );
}
