import { CalendarRange } from 'lucide-react';
import type { YearRange } from '../../../domain/models/historical';

interface DualYearRangeSliderProps {
  readonly minYear: number;
  readonly maxYear: number;
  readonly value: YearRange;
  readonly onChange: (next: YearRange) => void;
}

const PRESET_SPANS = [
  { label: '5a', years: 5 },
  { label: '10a', years: 10 },
  { label: '15a', years: 15 },
  { label: '20a', years: 20 },
] as const;

export function DualYearRangeSlider({
  minYear,
  maxYear,
  value,
  onChange,
}: DualYearRangeSliderProps) {
  const safeSpan = Math.max(1, maxYear - minYear);
  const startPercent = ((value.startYear - minYear) / safeSpan) * 100;
  const endPercent = ((value.endYear - minYear) / safeSpan) * 100;
  const yearsCount = value.endYear - value.startYear + 1;

  const handleStartChange = (rawYear: number) => {
    const clamped = Math.max(minYear, Math.min(rawYear, value.endYear));
    onChange({ startYear: clamped, endYear: value.endYear });
  };

  const handleEndChange = (rawYear: number) => {
    const clamped = Math.min(maxYear, Math.max(rawYear, value.startYear));
    onChange({ startYear: value.startYear, endYear: clamped });
  };

  const applyPresetSpan = (spanYears: number) => {
    const startYear = Math.max(minYear, maxYear - spanYears + 1);
    onChange({ startYear, endYear: maxYear });
  };

  const isFullRange = value.startYear === minYear && value.endYear === maxYear;

  const thumbClasses =
    'pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent focus:outline-none ' +
    '[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 ' +
    '[&::-webkit-slider-thumb]:cursor-grab [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full ' +
    '[&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-indigo-600 ' +
    '[&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:hover:scale-110 ' +
    '[&::-webkit-slider-thumb]:active:cursor-grabbing dark:[&::-webkit-slider-thumb]:border-slate-900 dark:[&::-webkit-slider-thumb]:bg-indigo-400 ' +
    '[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 ' +
    '[&::-moz-range-thumb]:cursor-grab [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 ' +
    '[&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-indigo-600 [&::-moz-range-thumb]:shadow-md ' +
    'dark:[&::-moz-range-thumb]:border-slate-900 dark:[&::-moz-range-thumb]:bg-indigo-400';

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm sm:p-4 dark:border-slate-800/90 dark:bg-slate-900/75">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
            <CalendarRange className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-900 dark:text-white">
              Ventana histórica de rentabilidad
            </p>
            <p className="tabular-nums-pro text-[11px] text-slate-500 dark:text-slate-400">
              <strong className="font-semibold text-indigo-600 dark:text-indigo-300">
                {value.startYear} – {value.endYear}
              </strong>{' '}
              · {yearsCount} {yearsCount === 1 ? 'año' : 'años'} (EUR)
            </p>
          </div>
        </div>

        {/* Accesos rápidos */}
        <div className="flex flex-wrap items-center gap-1">
          {PRESET_SPANS.map((preset) => {
            const targetStart = Math.max(minYear, maxYear - preset.years + 1);
            const active =
              value.startYear === targetStart && value.endYear === maxYear;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPresetSpan(preset.years)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onChange({ startYear: minYear, endYear: maxYear })}
            className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
              isFullRange
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Desde {minYear}
          </button>
        </div>
      </div>

      {/* Pista del slider doble */}
      <div className="px-1 pt-1">
        <div className="relative flex h-7 items-center">
          {/* Carril base */}
          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800" />

          {/* Segmento activo entre ambos tiradores */}
          <div
            style={{
              left: `${startPercent}%`,
              width: `${Math.max(0, endPercent - startPercent)}%`,
            }}
            className="pointer-events-none absolute h-2 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-500"
          />

          {/* Tirador año inicio */}
          <input
            type="range"
            min={minYear}
            max={maxYear}
            step={1}
            value={value.startYear}
            aria-label="Año de inicio"
            onChange={(e) => handleStartChange(Number(e.target.value))}
            style={{ zIndex: value.startYear >= maxYear - 2 ? 4 : 3 }}
            className={thumbClasses}
          />

          {/* Tirador año fin */}
          <input
            type="range"
            min={minYear}
            max={maxYear}
            step={1}
            value={value.endYear}
            aria-label="Año de fin"
            onChange={(e) => handleEndChange(Number(e.target.value))}
            style={{ zIndex: 3 }}
            className={thumbClasses}
          />
        </div>

        {/* Etiquetas extremas y puntos de referencia */}
        <div className="tabular-nums-pro mt-1 flex items-center justify-between text-[10px] font-medium text-slate-400 dark:text-slate-500">
          <span>{minYear}</span>
          <span className="hidden sm:inline">
            {Math.round(minYear + safeSpan * 0.25)}
          </span>
          <span>{Math.round(minYear + safeSpan * 0.5)}</span>
          <span className="hidden sm:inline">
            {Math.round(minYear + safeSpan * 0.75)}
          </span>
          <span>{maxYear}</span>
        </div>
      </div>
    </div>
  );
}