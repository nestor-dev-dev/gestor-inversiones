import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  Info,
  Plus,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import { CATEGORY_METADATA } from '../../../domain/models/asset';
import {
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  type HistoricalReturnsDatabase,
  type HoldingHistoricalPerformance,
  type YearRange,
} from '../../../domain/models/historical';
import {
  buildSeriesFreshnessSummary,
  evaluatePortfolioHistoricalPerformance,
} from '../../../domain/services/historicalCalculator';
import {
  getInitialReturnsDatabase,
  syncReturnsDatabaseInBackground,
} from '../../../infrastructure/historical/returnsService';
import { formatEur, formatPercent, formatTer } from '../../utils/formatters';
import { EChartCanvas } from '../charts/EChartCanvas';
import { DataFreshnessPopover } from './DataFreshnessPopover';
import { DualYearRangeSlider } from './DualYearRangeSlider';

interface VariableWorkspaceViewProps {
  readonly onOpenAddAsset?: () => void;
  readonly onNotify?: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

const CHART_PALETTE = [
  '#8b5cf6',
  '#06b6d4',
  '#f7931a',
  '#059669',
  '#ef4444',
  '#d946ef',
  '#9a7e0e',
  '#3b82f6',
] as const;

function formatSignedPct(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return 'Sin datos';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function VariableWorkspaceView({
  onOpenAddAsset,
  onNotify,
}: VariableWorkspaceViewProps) {
  const { state } = usePortfolio();

  const [database, setDatabase] = useState<HistoricalReturnsDatabase>(() =>
    getInitialReturnsDatabase(),
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [selectedHoldingId, setSelectedHoldingId] = useState<string | null>(
    null,
  );
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true,
  );

  const minYear = Math.min(HISTORICAL_MIN_YEAR, database.minYear);
  const maxYear = Math.max(HISTORICAL_MAX_YEAR, database.maxYear);

  const [yearRange, setYearRange] = useState<YearRange>(() => ({
    startYear: Math.max(HISTORICAL_MIN_YEAR, HISTORICAL_MAX_YEAR - 10),
    endYear: HISTORICAL_MAX_YEAR,
  }));

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;

  // Detecta escritorio vs móvil para ajustar altura del canvas sin duplicar instancias ECharts
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Comprobación automática en segundo plano (máximo 1 vez cada 30 días)
  useEffect(() => {
    let active = true;
    setIsSyncing(true);
    syncReturnsDatabaseInBackground()
      .then((res) => {
        if (!active) return;
        setDatabase(res.database);
      })
      .finally(() => {
        if (active) setIsSyncing(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleForceRefresh = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res = await syncReturnsDatabaseInBackground({ force: true });
      setDatabase(res.database);
      if (res.updatedFromServer || res.updatedFromLiveFallback) {
        onNotify?.('Base histórica en EUR actualizada correctamente.', 'success');
      } else {
        onNotify?.(
          'Tus datos históricos en EUR ya están en la última versión disponible.',
          'info',
        );
      }
    } finally {
      setIsSyncing(false);
    }
  }, [onNotify]);

  const freshnessSummary = useMemo(
    () => buildSeriesFreshnessSummary(database),
    [database],
  );

  const performanceSummary = useMemo(
    () =>
      evaluatePortfolioHistoricalPerformance(
        state.holdings,
        database,
        yearRange,
      ),
    [database, state.holdings, yearRange],
  );

  // Si la posición seleccionada fue eliminada, limpiamos selección
  const activeSelectedHolding = useMemo(
    () =>
      selectedHoldingId
        ? performanceSummary.items.find(
            (i) => i.holding.id === selectedHoldingId,
          ) ?? null
        : null,
    [performanceSummary.items, selectedHoldingId],
  );

  // Gráfica histórica Base 100 para las posiciones principales (o la seleccionada) en el bracket
  const chartOption = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const gridLine = isDark
      ? 'rgba(148, 163, 184, 0.12)'
      : 'rgba(15, 23, 42, 0.08)';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const years: number[] = [];
    for (let y = yearRange.startYear; y <= yearRange.endYear; y += 1) {
      years.push(y);
    }

    const chartTargets: readonly HoldingHistoricalPerformance[] =
      activeSelectedHolding
        ? [activeSelectedHolding]
        : performanceSummary.items
            .filter((item) => item.result.yearlyPoints.length > 0)
            .slice(0, 5);

    const series = chartTargets.map((item, idx) => {
      const pointByYear = new Map(
        item.result.yearlyPoints.map((pt) => [pt.year, pt.indexValue]),
      );
      const catColor = CATEGORY_METADATA[item.holding.category].color;
      const color =
        chartTargets.length === 1
          ? catColor
          : CHART_PALETTE[idx % CHART_PALETTE.length];

      return {
        name:
          item.holding.name.length > 26
            ? `${item.holding.name.slice(0, 24)}…`
            : item.holding.name,
        type: 'line' as const,
        smooth: 0.2,
        showSymbol: years.length <= 12,
        symbolSize: 5,
        connectNulls: false,
        lineStyle: {
          width: chartTargets.length === 1 ? 3 : 2,
          color,
        },
        itemStyle: { color },
        areaStyle:
          chartTargets.length === 1
            ? {
                color,
                opacity: isDark ? 0.14 : 0.1,
              }
            : undefined,
        data: years.map((y) => pointByYear.get(y) ?? null),
      };
    });

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 11 },
        valueFormatter: (val) =>
          typeof val === 'number'
            ? `${val.toLocaleString('es-ES', { maximumFractionDigits: 1 })} (Base 100)`
            : '—',
      },
      legend: {
        show: isDesktop && chartTargets.length > 1,
        top: 0,
        left: 0,
        textStyle: { color: textSecondary, fontSize: 11 },
      },
      grid: {
        left: 6,
        right: 12,
        top: isDesktop && chartTargets.length > 1 ? 34 : 14,
        bottom: 4,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: years.map(String),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: textSecondary, fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        axisLabel: {
          color: textSecondary,
          fontSize: 10,
          formatter: (val: number) => `${Math.round(val)}`,
        },
      },
      series,
    };
  }, [
    activeSelectedHolding,
    isDark,
    isDesktop,
    performanceSummary.items,
    yearRange.endYear,
    yearRange.startYear,
  ]);

  const hasChartSeries = performanceSummary.items.some(
    (item) => item.result.yearlyPoints.length > 0,
  );

  const reservedParametersPanel = (
    <aside
      aria-label="Panel de datos y parámetros (zona reservada)"
      className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-4 shadow-sm sm:p-5 dark:border-slate-700/90 dark:bg-slate-900/55"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
          <SlidersHorizontal className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <span className="inline-flex rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
            Zona reservada · Fase 2
          </span>
          <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            Parámetros de Simulación y Escenarios
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Este panel izquierdo queda reservado para tus futuros controles de
            proyección (aportaciones periódicas, horizonte futuro, inflación,
            retiradas y escenarios personalizados).
          </p>
        </div>
      </div>

      {/* Resumen rápido de rentabilidad ponderada en el bracket actual */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/50">
          <p className="text-[10px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
            CAGR Cartera Total
          </p>
          <p className="tabular-nums-pro mt-1 text-base font-bold text-slate-900 dark:text-white">
            {formatSignedPct(performanceSummary.weightedCagrAllPct)}
          </p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Incluyendo efectivo
          </p>
        </div>

        <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3">
          <p className="text-[10px] font-medium tracking-wider text-violet-600 uppercase dark:text-violet-300">
            CAGR Solo Invertido
          </p>
          <p className="tabular-nums-pro mt-1 text-base font-bold text-violet-700 dark:text-violet-200">
            {formatSignedPct(performanceSummary.weightedCagrInvestedPct)}
          </p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Ponderado por peso
          </p>
        </div>
      </div>
    </aside>
  );

  return (
    <section
      aria-label="Espacio de trabajo del Gráfico Variable"
      className="space-y-4"
    >
      {/* Cabecera de sección */}
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            Gráfico Variable · Pasado y Futuro (EUR)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Analiza la rentabilidad anual media compuesta (CAGR) de tus activos
            en cualquier ventana histórica
          </p>
        </div>
      </div>

      {/* Layout principal:
          - PC (lg+): Izquierda (4 cols) = Datos reservados | Derecha (8 cols) = Gráfica + Slider + Mis Activos
          - Móvil (<lg): Gráfica fija arriba (sticky ~1/4 pantalla) -> Slider -> Mis Activos -> Datos reservados */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        {/* Columna izquierda en escritorio (zona reservada) */}
        <div className="hidden lg:col-span-4 lg:block">
          {reservedParametersPanel}
        </div>

        {/* Columna derecha en escritorio / Flujo completo en móvil */}
        <div className="space-y-4 lg:col-span-8">
          {/* ZONA PRINCIPAL: GRÁFICA (sticky en móvil justo debajo del header, normal en PC) */}
          <div
            style={
              !isDesktop
                ? { top: 'var(--sticky-header-height, 0px)' }
                : undefined
            }
            className="z-20 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-sm backdrop-blur-md max-lg:sticky sm:p-4 dark:border-slate-800/90 dark:bg-slate-900/95"
          >
            {/* Cabecera de la gráfica + puntito de frescura arriba a la derecha */}
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="truncate text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
                    {activeSelectedHolding
                      ? activeSelectedHolding.holding.name
                      : `Evolución Histórica Base 100 (${yearRange.startYear}–${yearRange.endYear})`}
                  </h3>
                  {activeSelectedHolding && (
                    <button
                      type="button"
                      onClick={() => setSelectedHoldingId(null)}
                      className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-500/25 dark:text-indigo-300"
                    >
                      Ver top 5
                    </button>
                  )}
                </div>
                <p className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                  {activeSelectedHolding
                    ? `Serie EUR · ${activeSelectedHolding.seriesLabel}`
                    : 'Pulsa cualquier activo abajo para aislar su curva en el gráfico'}
                </p>
              </div>

              {/* Puntito de estado en esquina superior derecha encima de la gráfica */}
              <DataFreshnessPopover
                summary={freshnessSummary}
                isSyncing={isSyncing}
                onForceRefresh={handleForceRefresh}
              />
            </div>

            {!hasChartSeries ? (
              <div className="flex h-[165px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center lg:h-[300px] dark:border-slate-800 dark:bg-slate-950/40">
                <Sparkles className="h-6 w-6 text-indigo-400" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Añade activos a tu cartera para visualizar su evolución en EUR
                </p>
                {onOpenAddAsset && (
                  <button
                    type="button"
                    onClick={onOpenAddAsset}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Añadir activo</span>
                  </button>
                )}
              </div>
            ) : (
              <EChartCanvas
                option={chartOption}
                height={isDesktop ? 310 : 165}
              />
            )}
          </div>

          {/* Slider doble 1990–2026 */}
          <DualYearRangeSlider
            minYear={minYear}
            maxYear={maxYear}
            value={yearRange}
            onChange={setYearRange}
          />

          {/* ZONA INFERIOR: MIS ACTIVOS ACTUALES + RENTABILIDAD ANUAL MEDIA (CAGR) */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800/90 dark:bg-slate-900/75">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Rentabilidad Anual Media de tus Activos (
                  {yearRange.startYear}–{yearRange.endYear})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Incluye inversiones (netas de TER), cuentas remuneradas y
                  cuentas no remuneradas (0,00%)
                </p>
              </div>

              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {performanceSummary.items.length}{' '}
                {performanceSummary.items.length === 1
                  ? 'posición'
                  : 'posiciones'}
              </span>
            </div>

            {performanceSummary.items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Aún no tienes posiciones en tu cartera.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {performanceSummary.items.map((item) => {
                  const catMeta = CATEGORY_METADATA[item.holding.category];
                  const cagr = item.result.cagrPct;
                  const isSelected = selectedHoldingId === item.holding.id;
                  const weightPct =
                    performanceSummary.totalAmountEur > 0
                      ? (item.holding.amountEur /
                          performanceSummary.totalAmountEur) *
                        100
                      : 0;

                  const cagrToneClass =
                    cagr === null
                      ? 'text-slate-400 dark:text-slate-500'
                      : cagr > 0.05
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : cagr < -0.05
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-300';

                  return (
                    <button
                      key={item.holding.id}
                      type="button"
                      onClick={() =>
                        setSelectedHoldingId((prev) =>
                          prev === item.holding.id ? null : item.holding.id,
                        )
                      }
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-indigo-500/10 dark:bg-indigo-500/15'
                          : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: catMeta.color }}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
                              {item.holding.name}
                            </p>
                            {item.usesCustomReturn && (
                              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                                Manual
                              </span>
                            )}
                          </div>

                          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {catMeta.shortLabel} · {item.holding.platform} ·{' '}
                            {formatEur(item.holding.amountEur, privacyMode)} (
                            {formatPercent(weightPct, 1)})
                          </p>

                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                            <span className="truncate">{item.seriesLabel}</span>
                            {item.terAppliedPct > 0 && (
                              <span className="tabular-nums-pro rounded bg-slate-100 px-1.5 py-0.5 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                TER -{formatTer(item.terAppliedPct)}
                              </span>
                            )}
                            {item.result.isPartialRange &&
                              item.result.effectiveStartYear !== null && (
                                <span
                                  title="Este activo nació después del año de inicio seleccionado"
                                  className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300"
                                >
                                  <Info className="h-2.5 w-2.5" />
                                  Desde {item.result.effectiveStartYear} (
                                  {item.result.yearsCount}a)
                                </span>
                              )}
                          </div>
                        </div>
                      </div>

                      {/* Rentabilidad anual media (CAGR) + Acumulada */}
                      <div className="shrink-0 text-right">
                        <div
                          className={`tabular-nums-pro flex items-center justify-end gap-1 text-sm font-bold sm:text-base ${cagrToneClass}`}
                        >
                          {cagr !== null && cagr > 0.05 && (
                            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                          )}
                          {cagr !== null && cagr < -0.05 && (
                            <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{formatSignedPct(cagr)}</span>
                        </div>
                        <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                          {cagr !== null ? 'media / año' : 'sin histórico'}
                        </p>
                        {item.result.totalReturnPct !== null && (
                          <p className="tabular-nums-pro text-[10px] text-slate-400 dark:text-slate-500">
                            Acum. {formatSignedPct(item.result.totalReturnPct, 1)}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* En móvil (<lg), el panel reservado de parámetros aparece debajo de la lista */}
          <div className="lg:hidden">{reservedParametersPanel}</div>
        </div>
      </div>
    </section>
  );
}