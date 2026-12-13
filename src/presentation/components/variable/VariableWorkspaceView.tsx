import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  History,
  Info,
  Plus,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  type PortfolioHolding,
} from '../../../domain/models/asset';
import {
  DEFAULT_FUTURE_HORIZON_YEARS,
  DEFAULT_INFLATION_RATE_PCT,
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  type HistoricalReturnsDatabase,
  type VariableChartMode,
  type YearRange,
} from '../../../domain/models/historical';
import {
  buildSeriesFreshnessSummary,
  calculateFutureProjection,
  calculateHistoricalStackedProjection,
  evaluatePortfolioHistoricalPerformance,
} from '../../../domain/services/historicalCalculator';
import {
  getInitialReturnsDatabase,
  syncReturnsDatabaseInBackground,
} from '../../../infrastructure/historical/returnsService';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
  formatTer,
} from '../../utils/formatters';
import { EChartCanvas } from '../charts/EChartCanvas';
import { DataFreshnessPopover } from './DataFreshnessPopover';
import { DualYearRangeSlider } from './DualYearRangeSlider';
import { VariableControlsBar } from './VariableControlsBar';

interface VariableWorkspaceViewProps {
  readonly onOpenAddAsset?: () => void;
  readonly onNotify?: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

/**
 * Paleta de respaldo para distinguir visualmente varios activos de la misma categoría
 * cuando se apilan en capas o se comparan en el mismo gráfico.
 */
const SECONDARY_SERIES_PALETTE = [
  '#6366f1',
  '#0ea5e9',
  '#14b8a6',
  '#f59e0b',
  '#ec4899',
  '#a855f7',
  '#22c55e',
  '#fb7185',
  '#38bdf8',
  '#eab308',
  '#c084fc',
  '#34d399',
] as const;

function formatSignedPct(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return 'Sin datos';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

function truncateName(name: string, maxLen = 24): string {
  return name.length > maxLen ? `${name.slice(0, maxLen - 2)}…` : name;
}

function buildHoldingColors(
  holdings: readonly PortfolioHolding[],
): ReadonlyMap<string, string> {
  const usedColors = new Set<string>();
  const map = new Map<string, string>();
  let fallbackCursor = 0;

  for (const h of holdings) {
    const baseColor = CATEGORY_METADATA[h.category].color;
    if (!usedColors.has(baseColor)) {
      usedColors.add(baseColor);
      map.set(h.id, baseColor);
      continue;
    }

    let picked: string | undefined;
    for (let i = 0; i < SECONDARY_SERIES_PALETTE.length; i += 1) {
      const candidate =
        SECONDARY_SERIES_PALETTE[
          (fallbackCursor + i) % SECONDARY_SERIES_PALETTE.length
        ];
      if (!usedColors.has(candidate)) {
        picked = candidate;
        fallbackCursor =
          (fallbackCursor + i + 1) % SECONDARY_SERIES_PALETTE.length;
        break;
      }
    }

    const finalColor =
      picked ??
      SECONDARY_SERIES_PALETTE[
        fallbackCursor % SECONDARY_SERIES_PALETTE.length
      ];
    fallbackCursor += 1;
    usedColors.add(finalColor);
    map.set(h.id, finalColor);
  }

  return map;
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

  // HUD de 2 gráficos: Futuro (principal / default) vs Pasado (secundario)
  const [chartMode, setChartMode] = useState<VariableChartMode>('future');
  // Check Acumular: default ON en Futuro, default OFF en Pasado
  const [accumulateFuture, setAccumulateFuture] = useState(true);
  const [accumulatePast, setAccumulatePast] = useState(false);

  // Controles compartidos para ambos gráficos
  const [applyFees, setApplyFees] = useState(false);
  const [feeOverrides, setFeeOverrides] = useState<
    Readonly<Record<string, number>>
  >({});
  const [applyInflation, setApplyInflation] = useState(false);
  const [inflationRatePct, setInflationRatePct] = useState(
    DEFAULT_INFLATION_RATE_PCT,
  );

  // Toggles explícitos por activo (si no está en el mapa: inversiones ON, efectivo OFF)
  const [enabledOverrides, setEnabledOverrides] = useState<
    Readonly<Record<string, boolean>>
  >({});

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true,
  );

  // Mide dinámicamente la altura del bloque sticky del gráfico para congelar debajo la cabecera de la lista
  const chartStickyWrapperRef = useRef<HTMLDivElement | null>(null);
  const [stickyChartHeight, setStickyChartHeight] = useState(0);

  const minYear = Math.min(HISTORICAL_MIN_YEAR, database.minYear);
  const maxYear = Math.max(HISTORICAL_MAX_YEAR, database.maxYear);
  const futureStartYear = new Date().getFullYear();
  const futureHorizonYears = DEFAULT_FUTURE_HORIZON_YEARS;

  const [yearRange, setYearRange] = useState<YearRange>(() => ({
    startYear: Math.max(HISTORICAL_MIN_YEAR, HISTORICAL_MAX_YEAR - 10),
    endYear: HISTORICAL_MAX_YEAR,
  }));

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;
  const isAccumulated =
    chartMode === 'future' ? accumulateFuture : accumulatePast;

  // Detecta escritorio vs móvil para ajustar altura del canvas sin duplicar ECharts
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Observa la altura real del bloque sticky del gráfico (PC y móvil)
  useEffect(() => {
    const el = chartStickyWrapperRef.current;
    if (!el) return;

    const updateHeight = () => {
      setStickyChartHeight(Math.round(el.getBoundingClientRect().height));
    };

    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [isDesktop, chartMode, isAccumulated, state.holdings.length]);

  // Comprobación automática mensual en segundo plano (máximo 1 vez cada 30 días)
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

  const isHoldingEnabled = useCallback(
    (holding: PortfolioHolding): boolean => {
      if (holding.id in enabledOverrides) {
        return enabledOverrides[holding.id];
      }
      // Por defecto: cuentas de efectivo desactivadas, inversiones activadas
      return CATEGORY_METADATA[holding.category].group !== 'cash';
    },
    [enabledOverrides],
  );

  const enabledHoldingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const h of state.holdings) {
      if (isHoldingEnabled(h)) {
        ids.add(h.id);
      }
    }
    return ids;
  }, [isHoldingEnabled, state.holdings]);

  const handleToggleHolding = useCallback(
    (holding: PortfolioHolding) => {
      const currentlyEnabled = isHoldingEnabled(holding);
      setEnabledOverrides((prev) => ({
        ...prev,
        [holding.id]: !currentlyEnabled,
      }));
    },
    [isHoldingEnabled],
  );

  const handleSelectInvestmentsOnly = useCallback(() => {
    const next: Record<string, boolean> = {};
    for (const h of state.holdings) {
      next[h.id] = CATEGORY_METADATA[h.category].group !== 'cash';
    }
    setEnabledOverrides(next);
  }, [state.holdings]);

  const handleSelectAllHoldings = useCallback(() => {
    const next: Record<string, boolean> = {};
    for (const h of state.holdings) {
      next[h.id] = true;
    }
    setEnabledOverrides(next);
  }, [state.holdings]);

  const handleClearAllHoldings = useCallback(() => {
    const next: Record<string, boolean> = {};
    for (const h of state.holdings) {
      next[h.id] = false;
    }
    setEnabledOverrides(next);
  }, [state.holdings]);

  const handleToggleAccumulated = useCallback(() => {
    if (chartMode === 'future') {
      setAccumulateFuture((prev) => !prev);
    } else {
      setAccumulatePast((prev) => !prev);
    }
  }, [chartMode]);

  const handleChangeFeeOverride = useCallback(
    (holdingId: string, nextPct: number) => {
      setFeeOverrides((prev) => ({ ...prev, [holdingId]: nextPct }));
    },
    [],
  );

  const handleResetFeeOverrides = useCallback(() => {
    setFeeOverrides({});
  }, []);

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
        {
          applyFees,
          feeOverrides,
          applyInflation,
          inflationRatePct,
        },
      ),
    [
      applyFees,
      applyInflation,
      database,
      feeOverrides,
      inflationRatePct,
      state.holdings,
      yearRange,
    ],
  );

  const holdingColors = useMemo(
    () =>
      buildHoldingColors(performanceSummary.items.map((item) => item.holding)),
    [performanceSummary.items],
  );

  const futureProjection = useMemo(
    () =>
      calculateFutureProjection(performanceSummary.items, enabledHoldingIds, {
        startYear: futureStartYear,
        horizonYears: futureHorizonYears,
      }),
    [
      enabledHoldingIds,
      futureHorizonYears,
      futureStartYear,
      performanceSummary.items,
    ],
  );

  const pastStackedProjection = useMemo(
    () =>
      calculateHistoricalStackedProjection(
        performanceSummary.items,
        enabledHoldingIds,
        yearRange,
      ),
    [enabledHoldingIds, performanceSummary.items, yearRange],
  );

  // Construye las opciones de ECharts para cualquiera de los 4 estados (Futuro/Pasado x Acumular ON/OFF)
  const chartOption = useMemo<EChartsOption>((): EChartsOption => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const gridLine = isDark
      ? 'rgba(148, 163, 184, 0.12)'
      : 'rgba(15, 23, 42, 0.08)';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';
    // Línea Total muy llamativa y distinta al resto de colores de activos
    const totalLineColor = isDark ? '#ffffff' : '#0f172a';

    // MODO APILADO (Acumular ON — tanto en Futuro como en Pasado)
    if (isAccumulated) {
      const projection =
        chartMode === 'future' ? futureProjection : pastStackedProjection;

      const stackedSeries = projection.assetSeries.map((curve) => {
        const color =
          holdingColors.get(curve.holdingId) ??
          CATEGORY_METADATA[curve.category].color;

        return {
          name: truncateName(curve.name),
          type: 'line' as const,
          stack: 'wealth-stack',
          smooth: 0.2,
          showSymbol: false,
          symbolSize: 5,
          lineStyle: { width: 1.5, color },
          itemStyle: { color },
          areaStyle: {
            color,
            opacity: isDark ? 0.42 : 0.34,
          },
          emphasis: { focus: 'series' as const },
          data: [...curve.valuesEur],
        };
      });

      const totalSeries = {
        name: 'Total Acumulado',
        type: 'line' as const,
        smooth: 0.2,
        showSymbol: false,
        symbolSize: 6,
        z: 20,
        lineStyle: {
          width: 3.2,
          color: totalLineColor,
          shadowBlur: 10,
          shadowColor: isDark
            ? 'rgba(255, 255, 255, 0.4)'
            : 'rgba(15, 23, 42, 0.22)',
        },
        itemStyle: { color: totalLineColor },
        data: [...projection.totalValuesEur],
      };

      const option: EChartsOption = {
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'axis',
          confine: true,
          backgroundColor: surfaceBg,
          borderColor: borderCol,
          borderWidth: 1,
          textStyle: { color: textPrimary, fontSize: 11 },
          formatter: (rawParams: unknown) => {
            const list = Array.isArray(rawParams) ? rawParams : [rawParams];
            const first = list[0] as { axisValueLabel?: string } | undefined;
            const totalItem = list.find(
              (p) =>
                (p as { seriesName?: string }).seriesName === 'Total Acumulado',
            ) as { value?: number } | undefined;

            const assetRows = list
              .filter(
                (p) =>
                  (p as { seriesName?: string }).seriesName !==
                  'Total Acumulado',
              )
              .reverse()
              .map((raw) => {
                const p = raw as {
                  seriesName?: string;
                  value?: number;
                  color?: string;
                };
                return `
                  <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;font-size:11px;">
                    <span style="display:flex;align-items:center;gap:6px;color:${textSecondary};max-width:165px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                      <span style="width:7px;height:7px;border-radius:9999px;background:${p.color ?? '#8b5cf6'};flex-shrink:0;"></span>
                      ${p.seriesName ?? ''}
                    </span>
                    <span>${formatEur(Number(p.value ?? 0), privacyMode)}</span>
                  </div>
                `;
              })
              .join('');

            const totalRow = totalItem
              ? `
                <div style="display:flex;justify-content:space-between;gap:14px;margin-bottom:6px;padding-bottom:5px;border-bottom:1px solid ${borderCol};font-family:JetBrains Mono,monospace;">
                  <strong style="color:${textPrimary};">Total</strong>
                  <strong style="color:${isDark ? '#38bdf8' : '#4f46e5'};">${formatEur(Number(totalItem.value ?? 0), privacyMode)}</strong>
                </div>
              `
              : '';

            return `
              <div style="min-width:195px;padding:2px 4px;">
                <div style="font-weight:700;margin-bottom:4px;">Año ${first?.axisValueLabel ?? ''}</div>
                ${totalRow}
                ${assetRows}
              </div>
            `;
          },
        },
        legend: {
          show: isDesktop && projection.assetSeries.length <= 7,
          top: 0,
          left: 0,
          textStyle: { color: textSecondary, fontSize: 10 },
        },
        grid: {
          left: 8,
          right: 12,
          top: isDesktop && projection.assetSeries.length <= 7 ? 30 : 12,
          bottom: 4,
          containLabel: true,
        },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: projection.years.map(String),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: textSecondary, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
          axisLabel: {
            color: textSecondary,
            fontSize: 10,
            formatter: (val: number) => formatCompactEur(val, privacyMode),
          },
        },
        series: [...stackedSeries, totalSeries],
      };

      return option;
    }

    // MODO INDIVIDUAL — FUTURO (líneas en EUR sin apilar)
    if (chartMode === 'future') {
      const series = futureProjection.assetSeries.map((curve) => {
        const color =
          holdingColors.get(curve.holdingId) ??
          CATEGORY_METADATA[curve.category].color;

        return {
          name: truncateName(curve.name),
          type: 'line' as const,
          smooth: 0.2,
          showSymbol: false,
          symbolSize: 5,
          lineStyle: { width: 2.2, color },
          itemStyle: { color },
          data: [...curve.valuesEur],
        };
      });

      const option: EChartsOption = {
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'axis',
          confine: true,
          backgroundColor: surfaceBg,
          borderColor: borderCol,
          borderWidth: 1,
          textStyle: { color: textPrimary, fontSize: 11 },
          valueFormatter: (val) =>
            typeof val === 'number' ? formatEur(val, privacyMode) : '—',
        },
        legend: {
          show: isDesktop && series.length <= 7,
          top: 0,
          left: 0,
          textStyle: { color: textSecondary, fontSize: 10 },
        },
        grid: {
          left: 8,
          right: 12,
          top: isDesktop && series.length <= 7 ? 30 : 12,
          bottom: 4,
          containLabel: true,
        },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: futureProjection.years.map(String),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: textSecondary, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
          axisLabel: {
            color: textSecondary,
            fontSize: 10,
            formatter: (val: number) => formatCompactEur(val, privacyMode),
          },
        },
        series,
      };

      return option;
    }

    // MODO INDIVIDUAL — PASADO (Base 100 histórico por activo habilitado)
    const years: number[] = [];
    for (let y = yearRange.startYear; y <= yearRange.endYear; y += 1) {
      years.push(y);
    }

    const enabledHistoryItems = performanceSummary.items.filter(
      (item) =>
        enabledHoldingIds.has(item.holding.id) &&
        item.result.yearlyPoints.length > 0,
    );

    const series = enabledHistoryItems.map((item) => {
      const pointByYear = new Map(
        item.result.yearlyPoints.map((pt) => [pt.year, pt.indexValue]),
      );
      const color =
        holdingColors.get(item.holding.id) ??
        CATEGORY_METADATA[item.holding.category].color;

      return {
        name: truncateName(item.holding.name),
        type: 'line' as const,
        smooth: 0.2,
        showSymbol: years.length <= 12,
        symbolSize: 5,
        connectNulls: false,
        lineStyle: { width: 2.2, color },
        itemStyle: { color },
        data: years.map((y) => pointByYear.get(y) ?? null),
      };
    });

    const option: EChartsOption = {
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
        show: isDesktop && series.length <= 7,
        top: 0,
        left: 0,
        textStyle: { color: textSecondary, fontSize: 10 },
      },
      grid: {
        left: 8,
        right: 12,
        top: isDesktop && series.length <= 7 ? 30 : 12,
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

    return option;
  }, [
    chartMode,
    enabledHoldingIds,
    futureProjection,
    holdingColors,
    isAccumulated,
    isDark,
    isDesktop,
    pastStackedProjection,
    performanceSummary.items,
    privacyMode,
    yearRange.endYear,
    yearRange.startYear,
  ]);

  // Evita series fantasma en ECharts al cambiar de modo, apilado o conjunto de activos
  const chartRenderKey = `${chartMode}-${isAccumulated ? 'stack' : 'line'}-${[
    ...enabledHoldingIds,
  ]
    .sort()
    .join(',')}`;

  const hasEnabledAssets = enabledHoldingIds.size > 0;
  const activeFinalTotalEur =
    chartMode === 'future'
      ? futureProjection.finalTotalEur
      : pastStackedProjection.finalTotalEur;

  // Media ponderada de crecimiento + % del patrimonio total actualmente seleccionado
  const {
    activeSelectionWeightedCagr,
    selectedAmountEur,
    selectedShareOfTotalPct,
  } = useMemo(() => {
    let weightedSum = 0;
    let coveredAmount = 0;
    let totalSelected = 0;

    for (const item of performanceSummary.items) {
      if (!enabledHoldingIds.has(item.holding.id)) continue;
      const amount = Math.max(0, item.holding.amountEur);
      totalSelected += amount;

      const exactRate = item.result.exactCagrPct;
      if (exactRate !== null && amount > 0) {
        coveredAmount += amount;
        weightedSum += amount * exactRate;
      }
    }

    return {
      activeSelectionWeightedCagr:
        coveredAmount > 0 ? weightedSum / coveredAmount : null,
      selectedAmountEur: totalSelected,
      selectedShareOfTotalPct:
        performanceSummary.totalAmountEur > 0
          ? (totalSelected / performanceSummary.totalAmountEur) * 100
          : 0,
    };
  }, [
    enabledHoldingIds,
    performanceSummary.items,
    performanceSummary.totalAmountEur,
  ]);

  const selectionCagrBadgeTone =
    activeSelectionWeightedCagr === null
      ? 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
      : activeSelectionWeightedCagr > 0.05
        ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
        : activeSelectionWeightedCagr < -0.05
          ? 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300'
          : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';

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
            Zona reservada · Simulador
          </span>
          <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            Simulador de Aportaciones y Horizonte
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Aquí irán tus controles de horizonte dinámico (actualmente{' '}
            <strong>{futureHorizonYears} años</strong>), aportaciones periódicas,
            retiradas y escenarios personalizados.
          </p>
        </div>
      </div>

      {/* Resumen matemático de la selección actual */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/50">
          <p className="text-[10px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
            CAGR Ponderado
          </p>
          <p className="tabular-nums-pro mt-1 text-base font-bold text-slate-900 dark:text-white">
            {formatSignedPct(activeSelectionWeightedCagr)}
          </p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Media inicial ({enabledHoldingIds.size} activos)
          </p>
        </div>

        <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3">
          <p className="text-[10px] font-medium tracking-wider text-violet-600 uppercase dark:text-violet-300">
            Proyección {futureStartYear + futureHorizonYears}
          </p>
          <p className="tabular-nums-pro mt-1 truncate text-base font-bold text-violet-700 dark:text-violet-200">
            {formatCompactEur(futureProjection.finalTotalEur, privacyMode)}
          </p>
          <p className="tabular-nums-pro text-[10px] text-slate-400 dark:text-slate-500">
            {futureProjection.effectivePortfolioCagrPct !== null
              ? `Comp. ${formatSignedPct(futureProjection.effectivePortfolioCagrPct, 1)}/año`
              : applyInflation
                ? 'En € reales de hoy'
                : 'En € nominales'}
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
            Gráfico Variable · Futuro y Pasado (EUR)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Proyecta tu patrimonio a {futureHorizonYears} años con la
            rentabilidad media histórica o revisa su comportamiento pasado
          </p>
        </div>
      </div>

      {/* Layout 3 zonas:
          - PC (lg+): Izquierda sticky (4 cols) | Derecha (8 cols) con Gráfica sticky + Controles + Slider + Lista con cabecera congelada
          - Móvil (<lg): Gráfica sticky -> Controles -> Slider -> Lista con cabecera congelada -> Datos reservados */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        {/* Columna izquierda fija en PC */}
        <div
          style={{
            top: 'calc(var(--sticky-header-height, 0px) + 0.5rem)',
          }}
          className="hidden lg:sticky lg:col-span-4 lg:block"
        >
          {reservedParametersPanel}
        </div>

        {/* Columna derecha en PC / Flujo principal en móvil */}
        <div className="space-y-4 lg:col-span-8">
          {/* ZONA PRINCIPAL: GRÁFICA FIJA ARRIBA (fondo opaco para evitar filtraciones al scrollear) */}
          <div
            ref={chartStickyWrapperRef}
            style={{ top: 'var(--sticky-header-height, 0px)' }}
            className="sticky z-20 -mx-1 -mt-1 bg-slate-50 px-1 pt-1 pb-2 dark:bg-slate-950"
          >
            <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm sm:p-4 dark:border-slate-800/90 dark:bg-slate-900">
              {/* HUD alternador Futuro / Pasado + Puntito de frescura arriba a la derecha */}
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Selector de modo de gráfico"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={chartMode === 'future'}
                    onClick={() => setChartMode('future')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all sm:px-3 sm:text-xs ${
                      chartMode === 'future'
                        ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                    <span>Futuro ({futureHorizonYears}a)</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={chartMode === 'past'}
                    onClick={() => setChartMode('past')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all sm:px-3 sm:text-xs ${
                      chartMode === 'past'
                        ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    <History className="h-3.5 w-3.5 shrink-0" />
                    <span>Pasado</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {hasEnabledAssets && isAccumulated && (
                    <span className="tabular-nums-pro hidden rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                      Total{' '}
                      {chartMode === 'future'
                        ? futureStartYear + futureHorizonYears
                        : yearRange.endYear}
                      : {formatCompactEur(activeFinalTotalEur, privacyMode)}
                    </span>
                  )}

                  <DataFreshnessPopover
                    summary={freshnessSummary}
                    isSyncing={isSyncing}
                    onForceRefresh={handleForceRefresh}
                  />
                </div>
              </div>

              <p className="mb-1.5 hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                {chartMode === 'future'
                  ? isAccumulated
                    ? `Capital acumulado desde hoy (${futureStartYear}–${futureStartYear + futureHorizonYears}) ordenado de menor a mayor rentabilidad + Total`
                    : `Evolución individual esperada en EUR desde hoy (${futureStartYear}–${futureStartYear + futureHorizonYears})`
                  : isAccumulated
                    ? `Simulación acumulada en EUR sobre tu capital actual (${yearRange.startYear}–${yearRange.endYear})`
                    : `Comparativa histórica Base 100 (${yearRange.startYear}–${yearRange.endYear})`}
                {applyFees ? ' · Netas de comisiones' : ''}
                {applyInflation
                  ? ` · Ajustado a inflación (${inflationRatePct}%)`
                  : ''}
              </p>

              {state.holdings.length === 0 ? (
                <div className="flex h-[170px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center lg:h-[260px] dark:border-slate-800 dark:bg-slate-950/40">
                  <Sparkles className="h-6 w-6 text-indigo-400" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Añade activos a tu cartera para proyectar su evolución en
                    EUR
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
              ) : !hasEnabledAssets ? (
                <div className="flex h-[170px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center lg:h-[260px] dark:border-slate-800 dark:bg-slate-950/40">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Activa al menos un activo en la lista inferior para verlo en
                    el gráfico
                  </p>
                  <button
                    type="button"
                    onClick={handleSelectInvestmentsOnly}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <span>Activar inversiones</span>
                  </button>
                </div>
              ) : (
                <EChartCanvas
                  key={chartRenderKey}
                  option={chartOption}
                  height={isDesktop ? 260 : 170}
                />
              )}
            </div>
          </div>

          {/* Barra de casillas debajo del gráfico: Acumular, Quitar comisiones (+⚙️), Inflación (+⚙️) */}
          <VariableControlsBar
            holdings={performanceSummary.items.map((i) => i.holding)}
            isAccumulated={isAccumulated}
            onToggleAccumulated={handleToggleAccumulated}
            applyFees={applyFees}
            onToggleFees={() => setApplyFees((prev) => !prev)}
            feeOverrides={feeOverrides}
            onChangeFeeOverride={handleChangeFeeOverride}
            onResetFeeOverrides={handleResetFeeOverrides}
            applyInflation={applyInflation}
            onToggleInflation={() => setApplyInflation((prev) => !prev)}
            inflationRatePct={inflationRatePct}
            onChangeInflationRate={setInflationRatePct}
          />

          {/* Slider doble 1990–2026 */}
          <DualYearRangeSlider
            minYear={minYear}
            maxYear={maxYear}
            value={yearRange}
            onChange={setYearRange}
          />

          {/* ZONA INFERIOR: LISTA DE ACTIVOS CON BANNER CONGELADO DE ESQUINAS SIEMPRE REDONDEADAS */}
          <div>
            {/* Máscara sticky del color de fondo: evita que los bordes/filas sobresalgan por las esquinas redondeadas */}
            <div
              style={{
                top: `calc(var(--sticky-header-height, 0px) + ${Math.max(0, stickyChartHeight - 1)}px)`,
              }}
              className="sticky z-10 bg-slate-50 dark:bg-slate-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs dark:border-slate-800/90 dark:bg-slate-900">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Activos en los Gráficos y Rentabilidad Media (
                      {yearRange.startYear}–{yearRange.endYear})
                    </h3>

                    {/* Pastillas en vivo: Media ponderada + % de cartera seleccionado */}
                    {performanceSummary.items.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          title="Media anual ponderada (CAGR) de los activos marcados"
                          className={`tabular-nums-pro inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${selectionCagrBadgeTone}`}
                        >
                          {activeSelectionWeightedCagr !== null &&
                            activeSelectionWeightedCagr > 0.05 && (
                              <TrendingUp className="h-3 w-3 shrink-0" />
                            )}
                          {activeSelectionWeightedCagr !== null &&
                            activeSelectionWeightedCagr < -0.05 && (
                              <TrendingDown className="h-3 w-3 shrink-0" />
                            )}
                          <span>
                            Media:{' '}
                            {activeSelectionWeightedCagr !== null
                              ? `${formatSignedPct(activeSelectionWeightedCagr)}/año`
                              : '—'}
                          </span>
                        </span>

                        <span
                          title={`${formatEur(selectedAmountEur, privacyMode)} de ${formatEur(performanceSummary.totalAmountEur, privacyMode)}`}
                          className={`tabular-nums-pro inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            selectedShareOfTotalPct > 0
                              ? 'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {formatPercent(selectedShareOfTotalPct, 1)} del total
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Marca o desmarca cada activo para incluirlo en ambos
                    gráficos (efectivo desactivado por defecto)
                  </p>
                </div>

                {performanceSummary.items.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={handleSelectInvestmentsOnly}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      Solo inversiones
                    </button>
                    <button
                      type="button"
                      onClick={handleSelectAllHoldings}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      Todos
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAllHoldings}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      Ninguno
                    </button>
                  </div>
                )}
              </div>
            </div>

            {performanceSummary.items.length === 0 ? (
              <div className="rounded-b-2xl border-x border-b border-slate-200/90 bg-white p-6 text-center text-xs text-slate-500 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/75 dark:text-slate-400">
                Aún no tienes posiciones en tu cartera.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-hidden rounded-b-2xl border-x border-b border-slate-200/90 bg-white shadow-sm dark:divide-slate-800/70 dark:border-slate-800/90 dark:bg-slate-900/75">
                {performanceSummary.items.map((item) => {
                  const catMeta = CATEGORY_METADATA[item.holding.category];
                  const lineColor =
                    holdingColors.get(item.holding.id) ?? catMeta.color;
                  const checked = enabledHoldingIds.has(item.holding.id);
                  const cagr = item.result.cagrPct;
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
                    <label
                      key={item.holding.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-all select-none ${
                        checked
                          ? 'bg-white hover:bg-slate-50/90 dark:bg-transparent dark:hover:bg-slate-800/40'
                          : 'bg-slate-50/50 opacity-55 hover:opacity-80 dark:bg-slate-950/35'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleHolding(item.holding)}
                          aria-label={`Mostrar ${item.holding.name} en los gráficos`}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-indigo-600"
                        />

                        <span
                          className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: lineColor }}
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
                            {applyFees && item.terAppliedPct > 0 && (
                              <span className="tabular-nums-pro rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                                Com. -{formatTer(item.terAppliedPct)}
                              </span>
                            )}
                            {applyInflation && item.inflationAppliedPct > 0 && (
                              <span className="tabular-nums-pro rounded bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-700 dark:text-rose-300">
                                Infl. -{item.inflationAppliedPct}%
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
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* En móvil (<lg), la zona reservada aparece debajo de la lista */}
          <div className="lg:hidden">{reservedParametersPanel}</div>
        </div>
      </div>
    </section>
  );
}