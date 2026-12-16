import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';

interface TouchSafeRangeSliderProps {
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly disabled?: boolean;
  readonly ariaLabel: string;
  readonly tone?: 'emerald' | 'amber' | 'indigo';
  readonly size?: 'md' | 'sm';
  readonly onChange: (nextValue: number) => void;
}

const TONE_CLASSES = {
  emerald: {
    fill: 'bg-emerald-500',
    thumb:
      'bg-emerald-500 ring-2 ring-white shadow-sm dark:ring-slate-900',
  },
  amber: {
    fill: 'bg-amber-500',
    thumb:
      'bg-amber-500 ring-2 ring-white shadow-sm dark:ring-slate-900',
  },
  indigo: {
    fill: 'bg-indigo-600 dark:bg-indigo-500',
    thumb:
      'bg-indigo-600 ring-2 ring-white shadow-sm dark:bg-indigo-400 dark:ring-slate-900',
  },
} as const;

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function snapAndClamp(
  raw: number,
  min: number,
  max: number,
  step: number,
): number {
  const safeMax = Math.max(min, max);
  if (safeMax <= min) return min;
  const safeStep = step > 0 ? step : 1;
  const clamped = Math.min(safeMax, Math.max(min, raw));
  const snapped = min + Math.round((clamped - min) / safeStep) * safeStep;
  return roundTo2(Math.min(safeMax, Math.max(min, snapped)));
}

export function TouchSafeRangeSlider({
  min,
  max,
  step = 1,
  value,
  disabled = false,
  ariaLabel,
  tone = 'indigo',
  size = 'md',
  onChange,
}: TouchSafeRangeSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const lastTouchTimeRef = useRef(0);

  const safeMax = Math.max(min, max);
  const clampedValue = Math.min(
    safeMax,
    Math.max(min, Number.isFinite(value) ? value : min),
  );
  const pct =
    safeMax > min
      ? Math.max(0, Math.min(100, ((clampedValue - min) / (safeMax - min)) * 100))
      : 0;

  // Mantiene siempre los props actuales sin reiniciar los listeners táctiles a mitad de arrastre
  const latestRef = useRef({
    min,
    max: safeMax,
    step,
    value: clampedValue,
    disabled,
    onChange,
  });
  latestRef.current = {
    min,
    max: safeMax,
    step,
    value: clampedValue,
    disabled,
    onChange,
  };

  const clientXToValue = (clientX: number): number | null => {
    const track = trackRef.current;
    if (!track) return null;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return null;

    const { min: lo, max: hi, step: st } = latestRef.current;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return snapAndClamp(lo + ratio * (hi - lo), lo, hi, st);
  };

  // Gestos táctiles seguros: solo responde a arrastre horizontal claro; el scroll vertical nunca lo mueve
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    let touchDrag: {
      readonly startX: number;
      readonly startY: number;
      readonly startedOnThumb: boolean;
      axis: 'x' | 'y' | null;
      lastEmitted: number;
    } | null = null;

    const handleTouchStart = (event: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      if (latestRef.current.disabled || event.touches.length !== 1) {
        touchDrag = null;
        return;
      }

      const t = event.touches[0];
      const target = event.target as Node | null;
      const startedOnThumb = Boolean(
        target && thumbRef.current?.contains(target),
      );

      touchDrag = {
        startX: t.clientX,
        startY: t.clientY,
        startedOnThumb,
        axis: null,
        lastEmitted: latestRef.current.value,
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!touchDrag || event.touches.length !== 1) {
        touchDrag = null;
        return;
      }
      if (latestRef.current.disabled) {
        touchDrag = null;
        return;
      }

      lastTouchTimeRef.current = Date.now();
      const t = event.touches[0];
      const dx = t.clientX - touchDrag.startX;
      const dy = t.clientY - touchDrag.startY;
      const threshold = touchDrag.startedOnThumb ? 5 : 8;

      if (touchDrag.axis === null && Math.hypot(dx, dy) >= threshold) {
        touchDrag.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y';
      }

      if (touchDrag.axis === 'x') {
        if (event.cancelable) {
          event.preventDefault();
        }
        event.stopPropagation();

        const nextVal = clientXToValue(t.clientX);
        if (nextVal !== null && nextVal !== touchDrag.lastEmitted) {
          touchDrag.lastEmitted = nextVal;
          latestRef.current.onChange(nextVal);
        }
      }
    };

    const handleTouchEnd = () => {
      lastTouchTimeRef.current = Date.now();
      touchDrag = null;
    };

    track.addEventListener('touchstart', handleTouchStart, { passive: true });
    track.addEventListener('touchmove', handleTouchMove, { passive: false });
    track.addEventListener('touchend', handleTouchEnd, { passive: true });
    track.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      track.removeEventListener('touchstart', handleTouchStart);
      track.removeEventListener('touchmove', handleTouchMove);
      track.removeEventListener('touchend', handleTouchEnd);
      track.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, []);

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    if (Date.now() - lastTouchTimeRef.current < 800) return;

    event.preventDefault();
    thumbRef.current?.focus();

    let lastEmitted = clampedValue;
    const firstVal = clientXToValue(event.clientX);
    if (firstVal !== null && firstVal !== lastEmitted) {
      lastEmitted = firstVal;
      onChange(firstVal);
    }

    const handleMouseMove = (moveEv: globalThis.MouseEvent) => {
      const nextVal = clientXToValue(moveEv.clientX);
      if (nextVal !== null && nextVal !== lastEmitted) {
        lastEmitted = nextVal;
        latestRef.current.onChange(nextVal);
      }
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const safeStep = step > 0 ? step : 1;
    let next: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      next = snapAndClamp(clampedValue + safeStep, min, safeMax, safeStep);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      next = snapAndClamp(clampedValue - safeStep, min, safeMax, safeStep);
    } else if (event.key === 'PageUp') {
      next = snapAndClamp(clampedValue + safeStep * 5, min, safeMax, safeStep);
    } else if (event.key === 'PageDown') {
      next = snapAndClamp(clampedValue - safeStep * 5, min, safeMax, safeStep);
    } else if (event.key === 'Home') {
      next = min;
    } else if (event.key === 'End') {
      next = safeMax;
    }

    if (next !== null) {
      event.preventDefault();
      if (next !== clampedValue) {
        onChange(next);
      }
    }
  };

  const colors = TONE_CLASSES[tone];
  const isSmall = size === 'sm';

  return (
    <div
      ref={trackRef}
      onMouseDown={handleMouseDown}
      className={`relative flex w-full touch-pan-y items-center select-none ${
        isSmall ? 'py-1.5' : 'py-2'
      } ${
        disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
      }`}
    >
      {/* Rail base */}
      <div
        className={`relative w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800 ${
          isSmall ? 'h-1' : 'h-1.5'
        }`}
      >
        <div
          style={{ width: `${pct}%` }}
          className={`h-full rounded-full ${colors.fill}`}
        />
      </div>

      {/* Tirador (thumb) */}
      <div
        ref={thumbRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={safeMax}
        aria-valuenow={clampedValue}
        aria-disabled={disabled}
        onKeyDown={handleKeyDown}
        style={{ left: `${pct}%` }}
        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform focus:outline-none focus-visible:scale-110 ${
          isSmall ? 'h-3.5 w-3.5' : 'h-4 w-4'
        } ${colors.thumb}`}
      />
    </div>
  );
}