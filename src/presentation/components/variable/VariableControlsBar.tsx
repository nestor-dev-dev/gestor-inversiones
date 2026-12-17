import { useState } from 'react';
import {
  Flame,
  Layers,
  Percent,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import {
  CATEGORY_METADATA,
  getDefaultSpreadPct,
  resolveConfiguredSpreadPct,
  type PortfolioHolding,
} from '../../../domain/models/asset';
import { DEFAULT_INFLATION_RATE_PCT } from '../../../domain/models/historical';
import { resolveConfiguredFeePct } from '../../../domain/services/historicalCalculator';

interface VariableControlsBarProps {
  readonly holdings: readonly PortfolioHolding[];
  readonly isAccumulated: boolean;
  readonly onToggleAccumulated: () => void;
  readonly applyFees: boolean;
  readonly onToggleFees: () => void;
  readonly feeOverrides: Readonly<Record<string, number>>;
  readonly onChangeFeeOverride: (holdingId: string, nextPct: number) => void;
  readonly onResetFeeOverrides: () => void;
  readonly spreadOverrides?: Readonly<Record<string, number>>;
  readonly onChangeSpreadOverride?: (holdingId: string, nextPct: number) => void;
  readonly onResetSpreadOverrides?: () => void;
  readonly applyInflation: boolean;
  readonly onToggleInflation: () => void;
  readonly inflationRatePct: number;
  readonly onChangeInflationRate: (nextPct: number) => void;
}

type OpenSettingsPanel = 'fees' | 'inflation' | null;

const INFLATION_PRESETS = [1.5, 2, 2.5, 3, 4] as const;
const EMPTY_OVERRIDES: Readonly<Record<string, number>> = {};

export function VariableControlsBar({
  holdings,
  isAccumulated,
  onToggleAccumulated,
  applyFees,
  onToggleFees,
  feeOverrides,
  onChangeFeeOverride,
  onResetFeeOverrides,
  spreadOverrides = EMPTY_OVERRIDES,
  onChangeSpreadOverride,
  onResetSpreadOverrides,
  applyInflation,
  onToggleInflation,
  inflationRatePct,
  onChangeInflationRate,
}: VariableControlsBarProps) {
  const [openPanel, setOpenPanel] = useState<OpenSettingsPanel>(null);

  const overridesCount = new Set([
    ...Object.keys(feeOverrides),
    ...Object.keys(spreadOverrides),
  ]).size;

  const togglePanel = (panel: Exclude<OpenSettingsPanel, null>) => {
    setOpenPanel((prev) => (prev === panel ? null : panel));
  };

  const handleResetAllFees = () => {
    onResetFeeOverrides();
    onResetSpreadOverrides?.();
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm sm:p-3.5 dark:border-slate-800/90 dark:bg-slate-900/75">
      {/* Fila principal de 3 controles */}
      <div className="flex flex-wrap items-center gap-2">
        {/* 1. Check Acumular */}
        <label
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all select-none ${
            isAccumulated
              ? 'border-indigo-500/50 bg-indigo-500/12 text-indigo-700 dark:border-indigo-400/50 dark:text-indigo-200'
              : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300 dark:hover:bg-slate-800/80'
          }`}
        >
          <input
            type="checkbox"
            checked={isAccumulated}
            onChange={onToggleAccumulated}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-indigo-600"
          />
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>Acumular</span>
        </label>

        {/* 2. Check Quitar comisiones (TER anual + Spread) + Botón de ajuste por activo */}
        <div
          className={`inline-flex items-center overflow-hidden rounded-xl border transition-all ${
            applyFees
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-800 dark:border-amber-400/50 dark:text-amber-200'
              : 'border-slate-200 bg-slate-50/80 text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300'
          }`}
        >
          <label className="inline-flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs font-medium select-none">
            <input
              type="checkbox"
              checked={applyFees}
              onChange={onToggleFees}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-amber-500"
            />
            <Percent className="h-3.5 w-3.5 shrink-0" />
            <span>Quitar comisiones</span>
          </label>
          <button
            type="button"
            onClick={() => togglePanel('fees')}
            title="Ajustar TER anual y spread por operación de cada activo"
            aria-expanded={openPanel === 'fees'}
            className={`inline-flex items-center gap-1 border-l px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
              openPanel === 'fees'
                ? 'border-amber-500/40 bg-amber-500/20 text-amber-900 dark:text-amber-100'
                : 'border-slate-200/80 text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 dark:border-slate-700/80 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ajustar</span>
            {overridesCount > 0 && (
              <span className="tabular-nums-pro rounded-full bg-amber-500/25 px-1.5 py-0 text-[10px] font-bold">
                {overridesCount}
              </span>
            )}
          </button>
        </div>

        {/* 3. Check Ajustar a la inflación + Botón de ajuste de tasa */}
        <div
          className={`inline-flex items-center overflow-hidden rounded-xl border transition-all ${
            applyInflation
              ? 'border-rose-500/50 bg-rose-500/10 text-rose-800 dark:border-rose-400/50 dark:text-rose-200'
              : 'border-slate-200 bg-slate-50/80 text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300'
          }`}
        >
          <label className="inline-flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs font-medium select-none">
            <input
              type="checkbox"
              checked={applyInflation}
              onChange={onToggleInflation}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-rose-500"
            />
            <Flame className="h-3.5 w-3.5 shrink-0" />
            <span>Ajustar a la inflación</span>
          </label>
          <button
            type="button"
            onClick={() => togglePanel('inflation')}
            title="Configurar tasa anual de inflación"
            aria-expanded={openPanel === 'inflation'}
            className={`tabular-nums-pro inline-flex items-center gap-1 border-l px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
              openPanel === 'inflation'
                ? 'border-rose-500/40 bg-rose-500/20 text-rose-900 dark:text-rose-100'
                : 'border-slate-200/80 text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 dark:border-slate-700/80 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>
              {inflationRatePct.toLocaleString('es-ES', {
                maximumFractionDigits: 2,
              })}
              %
            </span>
          </button>
        </div>
      </div>

      {/* Subpanel desplegable: Ajuste de TER anual y Spread por operación */}
      {openPanel === 'fees' && (
        <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Comisiones por activo: TER anual y Spread por operación
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {applyFees
                  ? 'El TER anual se descuenta cada año sobre el saldo; el Spread se descuenta 1 vez al comprar, vender o traspasar.'
                  : 'Activa la casilla «Quitar comisiones» para ver el impacto de TER y Spread en los gráficos.'}
              </p>
            </div>

            {overridesCount > 0 && (
              <button
                type="button"
                onClick={handleResetAllFees}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-200"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restaurar</span>
              </button>
            )}
          </div>

          {holdings.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No hay posiciones en tu cartera todavía.
            </p>
          ) : (
            <div className="max-h-60 divide-y divide-slate-200/70 overflow-y-auto rounded-lg border border-slate-200/80 bg-white/80 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/70">
              {/* Cabecera de columnas en escritorio */}
              <div className="hidden items-center justify-between gap-2 bg-slate-50/90 px-3 py-1.5 text-[10px] font-semibold tracking-wide text-slate-400 uppercase sm:flex dark:bg-slate-950/60 dark:text-slate-500">
                <span>Activo</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="w-20 text-right">TER / año</span>
                  {onChangeSpreadOverride && (
                    <span className="w-20 text-right">Spread / op.</span>
                  )}
                </div>
              </div>

              {holdings.map((holding) => {
                const catMeta = CATEGORY_METADATA[holding.category];
                const currentFee = resolveConfiguredFeePct(
                  holding,
                  feeOverrides,
                );
                const currentSpread = resolveConfiguredSpreadPct(
                  holding,
                  spreadOverrides,
                );
                const baseSpread =
                  holding.spreadPct ??
                  getDefaultSpreadPct(holding.category, holding.platform);
                const isOverridden =
                  holding.id in feeOverrides || holding.id in spreadOverrides;

                return (
                  <div
                    key={holding.id}
                    className="flex flex-col justify-between gap-2 px-3 py-2 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: catMeta.color }}
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                          {holding.name}
                        </p>
                        <p className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                          {catMeta.shortLabel} · TER{' '}
                          {(holding.ter ?? 0).toLocaleString('es-ES', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                          % · Spread{' '}
                          {baseSpread.toLocaleString('es-ES', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                          %{isOverridden ? ' (editado)' : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-2">
                      {/* Input TER anual */}
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-medium text-slate-400 sm:hidden">
                          TER
                        </span>
                        <div className="relative">
                          <input
                            type="number"
                            min={0}
                            max={10}
                            step={0.05}
                            value={currentFee}
                            aria-label={`TER anual para ${holding.name}`}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              onChangeFeeOverride(
                                holding.id,
                                Number.isFinite(parsed) && parsed >= 0
                                  ? Math.min(10, parsed)
                                  : 0,
                              );
                            }}
                            className="tabular-nums-pro w-20 rounded-lg border border-slate-300 bg-white py-1 pr-6 pl-2 text-right text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                          <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
                            %
                          </span>
                        </div>
                      </div>

                      {/* Input Spread por operación */}
                      {onChangeSpreadOverride && (
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-medium text-slate-400 sm:hidden">
                            Spr.
                          </span>
                          <div className="relative">
                            <input
                              type="number"
                              min={0}
                              max={25}
                              step={0.05}
                              value={currentSpread}
                              aria-label={`Spread por operación para ${holding.name}`}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                onChangeSpreadOverride(
                                  holding.id,
                                  Number.isFinite(parsed) && parsed >= 0
                                    ? Math.min(25, parsed)
                                    : 0,
                                );
                              }}
                              className="tabular-nums-pro w-20 rounded-lg border border-slate-300 bg-white py-1 pr-6 pl-2 text-right text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            />
                            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
                              %
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Subpanel desplegable: Ajuste de inflación */}
      {openPanel === 'inflation' && (
        <div className="space-y-2.5 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Inflación anual estimada (% / año)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {applyInflation
                  ? 'Expresa los resultados en poder adquisitivo real de hoy (fórmula de Fisher).'
                  : 'Activa la casilla «Ajustar a la inflación» para descontarla en los gráficos.'}
              </p>
            </div>

            {inflationRatePct !== DEFAULT_INFLATION_RATE_PCT && (
              <button
                type="button"
                onClick={() => onChangeInflationRate(DEFAULT_INFLATION_RATE_PCT)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/25 dark:text-rose-200"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Por defecto ({DEFAULT_INFLATION_RATE_PCT}%)</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-28">
              <input
                type="number"
                min={0}
                max={20}
                step={0.1}
                value={inflationRatePct}
                aria-label="Inflación anual en porcentaje"
                onChange={(e) => {
                  const parsed = Number(e.target.value);
                  onChangeInflationRate(
                    Number.isFinite(parsed) && parsed >= 0
                      ? Math.min(20, parsed)
                      : 0,
                  );
                }}
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-7 pl-2.5 text-right text-xs font-bold text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs font-semibold text-slate-400">
                %
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {INFLATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeInflationRate(preset)}
                  className={`tabular-nums-pro rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    inflationRatePct === preset
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.toLocaleString('es-ES')}%
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}