import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { MoveHorizontal, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { ChartZoomWindow } from '../charts/EChartCanvas';

export interface ZoomPresetOption {
  readonly id: string;
  readonly label: string;
  readonly mobileLabel?: string;
  readonly title?: string;
  readonly disabled?: boolean;
  readonly window: ChartZoomWindow;
}

interface TimelineZoomSliderProps {
  readonly window: ChartZoomWindow;
  readonly minSpan: number;
  readonly startLabel: string;
  readonly endLabel: string;
  readonly presets?: readonly ZoomPresetOption[];
  readonly activePresetId?: string | null;
  readonly isDesktop: boolean;
  readonly onChange: (next: ChartZoomWindow) => void;
  readonly onSelectPreset?: (preset: ZoomPresetOption) => void;
}

function clampWindow(
  start: number,
  end: number,
  minSpan: number,
): ChartZoomWindow {
  const safeMin = Math.max(0.05, Math.min(50, minSpan));
  let s = Math.max(0, Math.min(100, start));
  let e = Math.max(0, Math.min(100, end));

  if (e < s) [s, e] = [e, s];

  if (e - s < safeMin) {
    const mid = (s + e) / 2;
    s = mid - safeMin / 2;
    e = mid + safeMin / 2;
  }

  if (s < 0) {
    e = Math.min(100, e - s);
    s = 0;
  }
  if (e > 100) {
    s = Math.max(0, s - (e - 100));
    e = 100;
  }

  return {
    start: Math.round(s * 10000) / 10000,
    end: Math.round(e * 10000) / 10000,
  };
}

export function TimelineZoomSlider({
  window,
  minSpan,
  startLabel,
  endLabel,
  presets = [],
  activePresetId,
  isDesktop,
  onChange,
  onSelectPreset,
}: TimelineZoomSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    initialStart: number;
    initialEnd: number;
  } | null>(null);

  const span = Math.max(minSpan, window.end - window.start);
  const isZoomed = window.start > 0.05 || window.end < 99.95;

  const handleStartInput = (rawStart: number) => {
    const clampedStart = Math.max(0, Math.min(rawStart, window.end - minSpan));
    onChange(clampWindow(clampedStart, window.end, minSpan));
  };

  const handleEndInput = (rawEnd: number) => {
    const clampedEnd = Math.min(100, Math.max(rawEnd, window.start + minSpan));
    onChange(clampWindow(window.start, clampedEnd, minSpan));
  };

  const handleScale = (factor: number) => {
    const mid = (window.start + window.end) / 2;
    const nextSpan = Math.max(minSpan, Math.min(100, span * factor));
    onChange(clampWindow(mid - nextSpan / 2, mid + nextSpan / 2, minSpan));
  };

  const handleBarPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (!isZoomed) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      initialStart: window.start,
      initialEnd: window.end,
    };
  };

  const handleBarPointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragStateRef.current;
    const track = trackRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !track) return;

    const width = track.getBoundingClientRect().width;
    if (width <= 0) return;

    const deltaPct = ((event.clientX - drag.startClientX) / width) * 100;
    const widthSpan = drag.initialEnd - drag.initialStart;

    let nextStart = drag.initialStart + deltaPct;
    let nextEnd = nextStart + widthSpan;

    if (nextStart < 0) {
      nextStart = 0;
      nextEnd = widthSpan;
    } else if (nextEnd > 100) {
      nextEnd = 100;
      nextStart = 100 - widthSpan;
    }

    onChange(clampWindow(nextStart, nextEnd, minSpan));
  };

  const handleBarPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      dragStateRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const thumbClasses =
    'pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent focus:outline-none ' +
    '[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 ' +
    '[&::-webkit-slider-thumb]:cursor-ew-resize [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full ' +
    '[&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-indigo-600 ' +
    '[&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:hover:scale-110 ' +
    'dark:[&::-webkit-slider-thumb]:border-slate-900 dark:[&::-webkit-slider-thumb]:bg-indigo-400 ' +
    '[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 ' +
    '[&::-moz-range-thumb]:cursor-ew-resize [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 ' +
    '[&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-indigo-600 [&::-moz-range-thumb]:shadow-sm ' +
    'dark:[&::-moz-range-thumb]:border-slate-900 dark:[&::-moz-range-thumb]:bg-indigo-400';

  return (
    <div className="mt-1.5 space-y-1 border-t border-slate-100 pt-1.5 sm:mt-2 sm:space-y-1.5 sm:pt-2 dark:border-slate-800/80">
      {/* Cabecera compacta de zoom + botones rápidos + controles con ancho FIJO */}
      <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-1.5">
        <div className="flex min-w-0 items-center gap-1 text-[10px] text-slate-500 sm:gap-1.5 sm:text-[11px] dark:text-slate-400">
          <MoveHorizontal className="h-3 w-3 shrink-0 text-indigo-500" />
          <span className="tabular-nums-pro truncate font-semibold text-slate-700 dark:text-slate-200">
            {startLabel} — {endLabel}
          </span>
          {isDesktop && (
            <span className="hidden text-[10px] text-slate-400 xl:inline dark:text-slate-500">
              · Ctrl + rueda / Ctrl ±
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {presets.length > 0 && (
            <div className="flex items-center gap-0.5 sm:gap-1">
              {presets.map((preset) => {
                const isActive =
                  !preset.disabled &&
                  (activePresetId !== undefined && activePresetId !== null
                    ? activePresetId === preset.id
                    : Math.abs(window.start - preset.window.start) < 0.25 &&
                      Math.abs(window.end - preset.window.end) < 0.25);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={preset.disabled}
                    title={preset.title}
                    onClick={() => {
                      if (preset.disabled) return;
                      if (onSelectPreset) {
                        onSelectPreset(preset);
                      } else {
                        onChange(
                          clampWindow(
                            preset.window.start,
                            preset.window.end,
                            minSpan,
                          ),
                        );
                      }
                    }}
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className="sm:hidden">
                      {preset.mobileLabel ?? preset.label}
                    </span>
                    <span className="hidden sm:inline">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Siempre los 3 botones montados con tamaño fijo -> + y - nunca cambian de posición */}
          <div className="ml-0.5 inline-flex shrink-0 items-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => handleScale(0.65)}
              disabled={span <= minSpan + 0.01}
              title="Acercar zoom (Ctrl +)"
              aria-label="Acercar zoom"
              className="flex h-6 w-6 items-center justify-center text-slate-600 transition-colors hover:bg-slate-200/70 disabled:cursor-not-allowed disabled:opacity-35 sm:h-6 sm:w-7 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleScale(1.55)}
              disabled={!isZoomed}
              title="Alejar zoom (Ctrl -)"
              aria-label="Alejar zoom"
              className="flex h-6 w-6 items-center justify-center border-l border-slate-200 text-slate-600 transition-colors hover:bg-slate-200/70 disabled:cursor-not-allowed disabled:opacity-35 sm:h-6 sm:w-7 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChange({ start: 0, end: 100 })}
              disabled={!isZoomed}
              title="Restablecer zoom (Ctrl 0)"
              aria-label="Restablecer zoom"
              className={`flex h-6 w-6 items-center justify-center border-l border-slate-200 transition-colors disabled:cursor-not-allowed disabled:opacity-30 sm:h-6 sm:w-7 dark:border-slate-700 ${
                isZoomed
                  ? 'text-indigo-600 hover:bg-indigo-500/15 dark:text-indigo-300'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Pista del slider doble con barra central arrastrable */}
      <div className="px-1">
        <div ref={trackRef} className="relative flex h-4 items-center sm:h-5">
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800" />

          {/* Segmento visible (arrastrable para desplazar izquierda/derecha) */}
          <div
            role="presentation"
            onPointerDown={handleBarPointerDown}
            onPointerMove={handleBarPointerMove}
            onPointerUp={handleBarPointerUp}
            onPointerCancel={handleBarPointerUp}
            style={{
              left: `${window.start}%`,
              width: `${Math.max(1.2, window.end - window.start)}%`,
            }}
            title={
              isZoomed
                ? 'Arrastra para deslizar a izquierda o derecha'
                : 'Usa los tiradores para hacer zoom'
            }
            className={`absolute z-10 h-2 touch-none rounded-full bg-gradient-to-r from-indigo-500 to-cyan-500 transition-opacity sm:h-2.5 ${
              isZoomed
                ? 'cursor-grab opacity-95 active:cursor-grabbing'
                : 'opacity-70'
            }`}
          />

          {/* Tirador izquierdo */}
          <input
            type="range"
            min={0}
            max={100}
            step={0.01}
            value={window.start}
            aria-label="Inicio del zoom temporal"
            onChange={(e) => handleStartInput(Number(e.target.value))}
            style={{ zIndex: window.start > 92 ? 25 : 20 }}
            className={thumbClasses}
          />

          {/* Tirador derecho */}
          <input
            type="range"
            min={0}
            max={100}
            step={0.01}
            value={window.end}
            aria-label="Fin del zoom temporal"
            onChange={(e) => handleEndInput(Number(e.target.value))}
            style={{ zIndex: 20 }}
            className={thumbClasses}
          />
        </div>
      </div>
    </div>
  );
}