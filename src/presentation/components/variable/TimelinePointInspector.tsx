import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { AlertTriangle, Eye, EyeOff, Pin, X } from 'lucide-react';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
} from '../../../domain/models/asset';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
} from '../../utils/formatters';
import { EChartCanvas } from '../charts/EChartCanvas';

export interface InspectorAssetSlice {
  readonly id: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly color: string;
  /** Importe real en EUR en ese instante temporal (usado para ambos donuts) */
  readonly valueEur: number;
  readonly valueText: string;
  readonly shareText?: string;
  /** true si está visible en el gráfico; false si está oculto/desactivado */
  readonly enabled?: boolean;
  /** true si el usuario puede activarlo/desactivarlo directamente desde este panel */
  readonly toggleable?: boolean;
}

export interface InspectedPointData {
  readonly title: string;
  readonly badge?: {
    readonly label: string;
    readonly tone: 'today' | 'checkpoint' | 'deficit';
  };
  readonly note?: string;
  readonly deficitWarning?: string;
  readonly totalEur: number;
  readonly totalText?: string;
  readonly rows: readonly InspectorAssetSlice[];
}

interface TimelinePointInspectorProps {
  readonly data: InspectedPointData;
  readonly isPinned: boolean;
  readonly isDark: boolean;
  readonly isDesktop: boolean;
  readonly privacyMode: boolean;
  readonly isCashEnabled?: boolean;
  readonly isInvestmentEnabled?: boolean;
  /** En pantalla completa se acopla en flujo dentro del cajón inferior sin tapar el gráfico */
  readonly fullscreenMode?: boolean;
  readonly onToggleAsset?: (assetId: string) => void;
  readonly onClose: () => void;
}

type FullscreenMobileTab = 'assets' | 'donuts';

export const TimelinePointInspector = memo(function TimelinePointInspector({
  data,
  isPinned,
  isDark,
  isDesktop,
  privacyMode,
  isCashEnabled = true,
  isInvestmentEnabled = true,
  fullscreenMode = false,
  onToggleAsset,
  onClose,
}: TimelinePointInspectorProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [containerMaxHeightPx, setContainerMaxHeightPx] = useState<number>(420);
  const [mobileFsTab, setMobileFsTab] = useState<FullscreenMobileTab>('assets');

  // En modo normal calcula la altura máxima disponible; en fullscreen la fija el cajón padre
  useEffect(() => {
    if (fullscreenMode) return;
    let rafId = 0;

    const updateMaxHeight = () => {
      rafId = 0;
      const el = wrapperRef.current;
      if (!el || typeof window === 'undefined') return;

      const vv = window.visualViewport;
      let effectiveBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;

      let ancestor = el.parentElement;
      while (
        ancestor &&
        ancestor !== document.body &&
        ancestor !== document.documentElement
      ) {
        const oy = window.getComputedStyle(ancestor).overflowY;
        if (
          oy === 'auto' ||
          oy === 'scroll' ||
          oy === 'hidden' ||
          oy === 'clip'
        ) {
          effectiveBottom = Math.min(
            effectiveBottom,
            ancestor.getBoundingClientRect().bottom,
          );
          break;
        }
        ancestor = ancestor.parentElement;
      }

      const top = el.getBoundingClientRect().top;
      const available = Math.floor(effectiveBottom - top - 10);
      const safeMax = Math.max(
        110,
        Math.min(isDesktop ? 620 : 560, available),
      );
      setContainerMaxHeightPx((prev) =>
        Math.abs(prev - safeMax) >= 4 ? safeMax : prev,
      );
    };

    const scheduleUpdate = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateMaxHeight);
    };

    scheduleUpdate();
    window.addEventListener('resize', scheduleUpdate);
    window.visualViewport?.addEventListener('resize', scheduleUpdate);

    let observer: ResizeObserver | undefined;
    if (
      typeof ResizeObserver !== 'undefined' &&
      wrapperRef.current?.parentElement
    ) {
      observer = new ResizeObserver(scheduleUpdate);
      observer.observe(wrapperRef.current.parentElement);
    }

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
      window.visualViewport?.removeEventListener('resize', scheduleUpdate);
      observer?.disconnect();
    };
  }, [fullscreenMode, isDesktop]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<AssetCategoryId, number>();
    for (const row of data.rows) {
      if (row.enabled === false || row.valueEur <= 0) continue;
      totals.set(row.category, (totals.get(row.category) ?? 0) + row.valueEur);
    }

    const total = [...totals.values()].reduce((s, v) => s + v, 0);
    return [...totals.entries()]
      .map(([category, amountEur]) => {
        const meta = CATEGORY_METADATA[category];
        return {
          category,
          label: meta.shortLabel,
          color: meta.color,
          amountEur,
          pct: total > 0 ? (amountEur / total) * 100 : 0,
        };
      })
      .sort((a, b) => b.amountEur - a.amountEur);
  }, [data.rows]);

  const investVsCash = useMemo(() => {
    let investedEur = 0;
    let cashEur = 0;
    for (const row of data.rows) {
      if (row.enabled === false || row.valueEur <= 0) continue;
      if (CATEGORY_METADATA[row.category].group === 'cash') {
        cashEur += row.valueEur;
      } else {
        investedEur += row.valueEur;
      }
    }
    const total = investedEur + cashEur;
    return {
      investedEur,
      cashEur,
      total,
      investedPct: total > 0 ? (investedEur / total) * 100 : 0,
      cashPct: total > 0 ? (cashEur / total) * 100 : 0,
    };
  }, [data.rows]);

  const isCompactFullscreenDonut = fullscreenMode;
  const donutRadius: [string, string] = isCompactFullscreenDonut
    ? ['63%', '88%']
    : ['58%', '84%'];
  const donutCenterFontSize = isCompactFullscreenDonut
    ? isDesktop
      ? 11
      : 10
    : 13;

  const categoryDonutOption = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    return {
      backgroundColor: 'transparent',
      animation: false,
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 11 },
        formatter: (raw: unknown) => {
          const p = raw as { name?: string; value?: number; percent?: number };
          return `
            <div style="font-family:JetBrains Mono,monospace;font-size:11px;">
              <strong>${p.name ?? ''}</strong><br/>
              ${formatEur(Number(p.value ?? 0), privacyMode)} (${(p.percent ?? 0).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%)
            </div>
          `;
        },
      },
      title: {
        text: formatCompactEur(investVsCash.total, privacyMode),
        subtext: 'TOTAL',
        left: 'center',
        top: isCompactFullscreenDonut ? '36%' : '39%',
        itemGap: 1,
        textStyle: {
          fontSize: donutCenterFontSize,
          fontWeight: 700,
          color: textPrimary,
          fontFamily: 'JetBrains Mono, monospace',
        },
        subtextStyle: {
          fontSize: isCompactFullscreenDonut ? 7.5 : 8,
          fontWeight: 600,
          color: textSecondary,
        },
      },
      series: [
        {
          name: 'Categorías',
          type: 'pie',
          radius: donutRadius,
          center: ['50%', '50%'],
          padAngle: categoryBreakdown.length > 1 ? 2 : 0,
          itemStyle: {
            borderRadius: 4,
            borderColor: surfaceBg,
            borderWidth: 1.5,
          },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 3 },
          data: categoryBreakdown.map((item) => ({
            name: item.label,
            value: item.amountEur,
            itemStyle: { color: item.color },
          })),
        },
      ],
    };
  }, [
    categoryBreakdown,
    donutCenterFontSize,
    donutRadius,
    investVsCash.total,
    isCompactFullscreenDonut,
    isDark,
    privacyMode,
  ]);

  const investVsCashDonutOption = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const slices: Array<{
      name: string;
      value: number;
      itemStyle: { color: string };
    }> = [];
    if (isInvestmentEnabled && investVsCash.investedEur > 0) {
      slices.push({
        name: 'Inversión',
        value: investVsCash.investedEur,
        itemStyle: { color: '#8b5cf6' },
      });
    }
    if (isCashEnabled && investVsCash.cashEur > 0) {
      slices.push({
        name: 'Efectivo',
        value: investVsCash.cashEur,
        itemStyle: { color: '#10b981' },
      });
    }

    const showCashCenter = !isInvestmentEnabled && isCashEnabled;

    return {
      backgroundColor: 'transparent',
      animation: false,
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 11 },
        formatter: (raw: unknown) => {
          const p = raw as { name?: string; value?: number; percent?: number };
          return `
            <div style="font-family:JetBrains Mono,monospace;font-size:11px;">
              <strong>${p.name ?? ''}</strong><br/>
              ${formatEur(Number(p.value ?? 0), privacyMode)} (${(p.percent ?? 0).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%)
            </div>
          `;
        },
      },
      title: {
        text: formatPercent(
          showCashCenter ? investVsCash.cashPct : investVsCash.investedPct,
          1,
        ),
        subtext: showCashCenter ? 'EFECTIVO' : 'INVERTIDO',
        left: 'center',
        top: isCompactFullscreenDonut ? '36%' : '39%',
        itemGap: 1,
        textStyle: {
          fontSize: isCompactFullscreenDonut ? donutCenterFontSize + 1 : 14,
          fontWeight: 700,
          color: textPrimary,
          fontFamily: 'JetBrains Mono, monospace',
        },
        subtextStyle: {
          fontSize: isCompactFullscreenDonut ? 7.5 : 8,
          fontWeight: 600,
          color: textSecondary,
        },
      },
      series: [
        {
          name: 'Inversión vs Efectivo',
          type: 'pie',
          radius: donutRadius,
          center: ['50%', '50%'],
          padAngle: slices.length > 1 ? 2 : 0,
          itemStyle: {
            borderRadius: 4,
            borderColor: surfaceBg,
            borderWidth: 1.5,
          },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 3 },
          data: slices,
        },
      ],
    };
  }, [
    donutCenterFontSize,
    donutRadius,
    investVsCash,
    isCashEnabled,
    isCompactFullscreenDonut,
    isDark,
    isInvestmentEnabled,
    privacyMode,
  ]);

  const hasPositiveTotal = investVsCash.total > 0;
  const hasAnyToggleable = Boolean(
    onToggleAsset && data.rows.some((r) => r.toggleable !== false),
  );

  const renderAssetRow = (row: InspectorAssetSlice, compact: boolean) => {
    const isEnabled = row.enabled !== false;
    const canToggle = Boolean(onToggleAsset && row.toggleable !== false);

    const inner = (
      <>
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full transition-opacity ${
              isEnabled ? 'opacity-100' : 'opacity-35'
            }`}
            style={{ backgroundColor: row.color }}
          />
          <span
            className={`truncate ${
              isEnabled
                ? 'font-medium text-slate-700 dark:text-slate-200'
                : 'text-slate-400 line-through dark:text-slate-500'
            }`}
          >
            {row.name}
          </span>
        </span>

        <div className="flex shrink-0 items-center gap-1">
          {isEnabled ? (
            <>
              <span className="tabular-nums-pro font-semibold text-slate-900 dark:text-slate-100">
                {row.valueText}
              </span>
              {row.shareText && (
                <span
                  title="Peso sobre el total de activos seleccionados en este punto"
                  className="tabular-nums-pro rounded bg-slate-100 px-1 py-0 text-[9px] font-medium text-slate-600 sm:text-[10px] dark:bg-slate-800 dark:text-slate-300"
                >
                  {row.shareText}
                </span>
              )}
            </>
          ) : (
            <span className="rounded bg-slate-200/80 px-1.5 py-0 text-[9px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Oculto
            </span>
          )}
          {canToggle &&
            (isEnabled ? (
              <Eye className="h-3 w-3 shrink-0 text-indigo-500/75 dark:text-indigo-400/75" />
            ) : (
              <EyeOff className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
            ))}
        </div>
      </>
    );

    const padClass = compact ? 'px-2 py-1 text-[10.5px]' : 'px-2 py-1 text-[11px]';

    if (canToggle) {
      return (
        <button
          key={row.id}
          type="button"
          aria-pressed={isEnabled}
          title={
            isEnabled
              ? `Ocultar ${row.name} del gráfico`
              : `Mostrar ${row.name} en el gráfico`
          }
          onClick={() => onToggleAsset?.(row.id)}
          className={`flex w-full items-center justify-between gap-2 rounded-lg border text-left transition-colors active:scale-[0.99] ${padClass} ${
            isEnabled
              ? 'border-slate-200/80 bg-white hover:border-indigo-400/60 hover:bg-indigo-500/8 dark:border-slate-800 dark:bg-slate-900/75 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10'
              : 'border-dashed border-slate-200/70 bg-transparent opacity-65 hover:border-slate-300 hover:opacity-100 dark:border-slate-800/80 dark:hover:border-slate-700'
          }`}
        >
          {inner}
        </button>
      );
    }

    return (
      <div
        key={row.id}
        className={`flex items-center justify-between gap-2 rounded-lg border border-transparent ${padClass}`}
      >
        {inner}
      </div>
    );
  };

  return (
    <div
      ref={wrapperRef}
      role="status"
      aria-live="polite"
      data-chart-inspector="true"
      data-highlight-keep="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={
        fullscreenMode ? undefined : { maxHeight: `${containerMaxHeightPx}px` }
      }
      className={
        fullscreenMode
          ? 'flex h-full w-full flex-col overflow-hidden rounded-xl border border-indigo-500/35 bg-slate-50/90 dark:border-slate-700/90 dark:bg-slate-950/75'
          : 'absolute top-full right-0 left-0 z-30 mt-1.5 flex flex-col overflow-hidden rounded-2xl border border-indigo-500/40 bg-white/98 shadow-2xl dark:border-slate-700 dark:bg-slate-900/98'
      }
    >
      {/* Cabecera fija */}
      <div
        className={`flex shrink-0 touch-none items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 select-none dark:border-slate-800 dark:bg-slate-900/90 ${
          fullscreenMode ? 'px-2.5 py-1' : 'px-3 py-2'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="tabular-nums-pro text-xs font-bold text-slate-900 dark:text-white">
              {data.title}
            </span>
            {data.badge && (
              <span
                className={`rounded-full px-1.5 py-0 text-[9px] font-bold ${
                  data.badge.tone === 'deficit'
                    ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                    : data.badge.tone === 'today'
                      ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                      : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                }`}
              >
                {data.badge.label}
              </span>
            )}
            {isPinned ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-500/15 px-1.5 py-0 text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                <Pin className="h-2.5 w-2.5" />
                Fijado
              </span>
            ) : (
              isDesktop && (
                <span className="hidden text-[10px] text-slate-400 xl:inline dark:text-slate-500">
                  · Clic en el gráfico para fijar y activar/desactivar activos
                </span>
              )
            )}
            {data.note && (
              <span className="hidden truncate text-[10px] text-slate-500 sm:inline dark:text-slate-400">
                · {data.note}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* En móvil fullscreen: conmutador rápido Activos | Donuts para ver ambos sin cortes */}
            {fullscreenMode && !isDesktop && hasPositiveTotal && (
              <div
                role="tablist"
                aria-label="Vista del inspector"
                className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileFsTab === 'assets'}
                  onClick={() => setMobileFsTab('assets')}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    mobileFsTab === 'assets'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Activos
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileFsTab === 'donuts'}
                  onClick={() => setMobileFsTab('donuts')}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    mobileFsTab === 'donuts'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Donuts
                </button>
              </div>
            )}

            {data.totalText && (
              <span className="tabular-nums-pro shrink-0 text-xs font-bold text-indigo-600 dark:text-cyan-300">
                Total: {data.totalText}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar detalle del punto"
          className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* CUERPO: Layout horizontal equilibrado en Pantalla Completa vs. apilado en modo normal */}
      {fullscreenMode ? (
        isDesktop ? (
          /* PC PANTALLA COMPLETA: 3 columnas horizontales que ocupan 100% de la altura sin cortar nada */
          <div className="grid min-h-0 flex-1 grid-cols-12 gap-2 p-2">
            {/* Columna 1: Lista compacta de activos con scroll propio */}
            <div
              className={`flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain pr-0.5 ${
                hasPositiveTotal
                  ? 'col-span-4 xl:col-span-5'
                  : 'col-span-12'
              }`}
            >
              {data.deficitWarning && (
                <div className="flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-500/12 px-2 py-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-3 w-3 shrink-0 text-rose-500" />
                  <span className="truncate">{data.deficitWarning}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-1 xl:grid-cols-2">
                {data.rows.map((row) => renderAssetRow(row, true))}
              </div>
            </div>

            {/* Columna 2: Distribución por Categoría (Donut + leyenda a la derecha) */}
            {hasPositiveTotal && (
              <div className="col-span-4 flex min-h-0 flex-col rounded-xl border border-slate-200/80 bg-white/90 p-2 dark:border-slate-800 dark:bg-slate-900/75">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <h4 className="truncate text-[11px] font-semibold text-slate-900 dark:text-white">
                    Distribución por Categoría
                  </h4>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {categoryBreakdown.length} activas
                  </span>
                </div>

                <div className="flex min-h-0 flex-1 items-center gap-2">
                  <div className="h-[132px] w-[132px] shrink-0">
                    <EChartCanvas
                      option={categoryDonutOption}
                      height={132}
                    />
                  </div>

                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
                    {categoryBreakdown.map((item) => (
                      <div
                        key={item.category}
                        className="tabular-nums-pro flex items-center justify-between gap-1.5 rounded-md border border-slate-200/70 bg-slate-50/80 px-1.5 py-0.5 text-[10px] dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                            {item.label}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold text-slate-500 dark:text-slate-300">
                          {item.pct < 0.1
                            ? '<0,1%'
                            : formatPercent(item.pct, 1)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Columna 3: Inversión vs. Efectivo (Donut + tarjetas apiladas a la derecha) */}
            {hasPositiveTotal && (
              <div className="col-span-4 xl:col-span-3 flex min-h-0 flex-col rounded-xl border border-slate-200/80 bg-white/90 p-2 dark:border-slate-800 dark:bg-slate-900/75">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <h4 className="truncate text-[11px] font-semibold text-slate-900 dark:text-white">
                    Inversión vs. Efectivo
                  </h4>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    Selección
                  </span>
                </div>

                <div className="flex min-h-0 flex-1 items-center gap-2">
                  <div className="h-[132px] w-[132px] shrink-0">
                    <EChartCanvas
                      option={investVsCashDonutOption}
                      height={132}
                    />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div
                      className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                        isInvestmentEnabled
                          ? 'border-violet-500/25 bg-violet-500/10'
                          : 'border-violet-500/20 bg-violet-500/5 opacity-35'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" />
                        <span className="truncate">Inversión</span>
                      </div>
                      {isInvestmentEnabled ? (
                        <div className="tabular-nums-pro mt-0.5 flex items-baseline justify-between gap-1">
                          <span className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                            {formatCompactEur(
                              investVsCash.investedEur,
                              privacyMode,
                            )}
                          </span>
                          <span className="shrink-0 text-[9px] text-slate-500 dark:text-slate-400">
                            {formatPercent(investVsCash.investedPct, 1)}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500">
                          Oculto
                        </p>
                      )}
                    </div>

                    <div
                      className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                        isCashEnabled
                          ? 'border-emerald-500/25 bg-emerald-500/10'
                          : 'border-emerald-500/20 bg-emerald-500/5 opacity-35'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                        <span className="truncate">Efectivo</span>
                      </div>
                      {isCashEnabled ? (
                        <div className="tabular-nums-pro mt-0.5 flex items-baseline justify-between gap-1">
                          <span className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                            {formatCompactEur(
                              investVsCash.cashEur,
                              privacyMode,
                            )}
                          </span>
                          <span className="shrink-0 text-[9px] text-slate-500 dark:text-slate-400">
                            {formatPercent(investVsCash.cashPct, 1)}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500">
                          Oculto
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* MÓVIL PANTALLA COMPLETA: Vista limpia por pestaña (Activos o Donuts lado a lado sin recortes) */
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y p-2">
            {mobileFsTab === 'donuts' && hasPositiveTotal ? (
              <div className="grid h-full grid-cols-2 gap-2">
                <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white/90 p-1.5 dark:border-slate-800 dark:bg-slate-900/75">
                  <div className="flex items-center justify-between gap-1">
                    <h4 className="truncate text-[10px] font-semibold text-slate-900 dark:text-white">
                      Categorías
                    </h4>
                    <span className="shrink-0 text-[9px] text-slate-400">
                      {categoryBreakdown.length}
                    </span>
                  </div>
                  <EChartCanvas option={categoryDonutOption} height={102} />
                  <div className="flex flex-wrap justify-center gap-1">
                    {categoryBreakdown.slice(0, 3).map((item) => (
                      <span
                        key={item.category}
                        className="tabular-nums-pro inline-flex items-center gap-0.5 text-[9px] font-medium text-slate-600 dark:text-slate-300"
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>{formatPercent(item.pct, 0)}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white/90 p-1.5 dark:border-slate-800 dark:bg-slate-900/75">
                  <h4 className="truncate text-[10px] font-semibold text-slate-900 dark:text-white">
                    Inversión vs. Efectivo
                  </h4>
                  <EChartCanvas
                    option={investVsCashDonutOption}
                    height={102}
                  />
                  <div className="tabular-nums-pro flex items-center justify-center gap-2 text-[9px] font-semibold">
                    <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
                      {formatPercent(investVsCash.investedPct, 0)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {formatPercent(investVsCash.cashPct, 0)}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {data.deficitWarning && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-rose-500/12 px-2 py-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="h-3 w-3 shrink-0 text-rose-500" />
                    <span>{data.deficitWarning}</span>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {data.rows.map((row) => renderAssetRow(row, true))}
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        /* MODO NORMAL (desplegable debajo de la gráfica) */
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain touch-pan-y p-3 pb-6">
          {data.deficitWarning && (
            <div className="flex items-center gap-1.5 rounded-lg bg-rose-500/12 px-2.5 py-1.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
              <span>{data.deficitWarning}</span>
            </div>
          )}

          {/* Desglose por activo (orden fijo: pulsa para activar o desactivar sin moverlo de sitio) */}
          <div className="space-y-1.5">
            {hasAnyToggleable && (
              <p className="text-[10px] text-slate-400 dark:text-slate-500">
                Pulsa un activo para activarlo o desactivarlo en el gráfico
              </p>
            )}

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {data.rows.map((row) => renderAssetRow(row, false))}
            </div>
          </div>

          {/* Ambas ruedas (Donut 1: Distribución por Categoría · Donut 2: Inversión vs. Efectivo) */}
          {hasPositiveTotal && (
            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2 dark:border-slate-800">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-1 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold text-slate-900 dark:text-white">
                    Distribución por Categoría
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    {categoryBreakdown.length} activas
                  </span>
                </div>

                <EChartCanvas option={categoryDonutOption} height={145} />

                <div className="mt-1.5 flex flex-wrap gap-1">
                  {categoryBreakdown.map((item) => (
                    <span
                      key={item.category}
                      className="tabular-nums-pro inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span>{item.label}</span>
                      <span className="text-slate-400">
                        {item.pct < 0.1 ? '<0,1%' : formatPercent(item.pct, 1)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-1 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold text-slate-900 dark:text-white">
                    Inversión vs. Efectivo
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    Sobre selección
                  </span>
                </div>

                <EChartCanvas option={investVsCashDonutOption} height={145} />

                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <div
                    className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                      isInvestmentEnabled
                        ? 'border-violet-500/25 bg-violet-500/10'
                        : 'border-violet-500/20 bg-violet-500/5 opacity-35'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                      <span className="h-2 w-2 rounded-full bg-violet-500" />
                      <span>Inversión</span>
                    </div>
                    {isInvestmentEnabled ? (
                      <>
                        <p className="tabular-nums-pro mt-0.5 truncate text-[11px] font-bold text-slate-900 dark:text-white">
                          {formatCompactEur(
                            investVsCash.investedEur,
                            privacyMode,
                          )}
                        </p>
                        <p className="tabular-nums-pro text-[9px] text-slate-500 dark:text-slate-400">
                          {formatPercent(investVsCash.investedPct, 1)}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Desactivado
                        </p>
                        <p className="text-[9px] text-slate-400 dark:text-slate-500">
                          Oculto en selección
                        </p>
                      </>
                    )}
                  </div>

                  <div
                    className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                      isCashEnabled
                        ? 'border-emerald-500/25 bg-emerald-500/10'
                        : 'border-emerald-500/20 bg-emerald-500/5 opacity-35'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span>Efectivo</span>
                    </div>
                    {isCashEnabled ? (
                      <>
                        <p className="tabular-nums-pro mt-0.5 truncate text-[11px] font-bold text-slate-900 dark:text-white">
                          {formatCompactEur(investVsCash.cashEur, privacyMode)}
                        </p>
                        <p className="tabular-nums-pro text-[9px] text-slate-500 dark:text-slate-400">
                          {formatPercent(investVsCash.cashPct, 1)}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Desactivado
                        </p>
                        <p className="text-[9px] text-slate-400 dark:text-slate-500">
                          Oculto en selección
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});