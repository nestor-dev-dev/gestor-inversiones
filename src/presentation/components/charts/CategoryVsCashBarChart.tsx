import { useCallback, useMemo } from 'react';
import type { ECElementEvent, EChartsOption } from 'echarts';
import type { AssetCategoryId } from '../../../domain/models/asset';
import type { CategoryBreakdown } from '../../../domain/models/metrics';
import { formatEur, formatPercent } from '../../utils/formatters';
import { EChartCanvas } from './EChartCanvas';

interface CategoryVsCashBarChartProps {
  readonly categories: readonly CategoryBreakdown[];
  readonly totalWealthEur: number;
  readonly isDark: boolean;
  readonly privacyMode: boolean;
  readonly onSelectCategory?: (category: AssetCategoryId) => void;
}

export function CategoryVsCashBarChart({
  categories,
  totalWealthEur,
  isDark,
  privacyMode,
  onSelectCategory,
}: CategoryVsCashBarChartProps) {
  const activeCategories = useMemo(
    () =>
      [...categories]
        .filter((c) => c.totalEur > 0)
        // Orden ascendente para que en barras horizontales la mayor quede arriba
        .sort((a, b) => a.totalEur - b.totalEur),
    [categories],
  );

  const handleElementClick = useCallback(
    (params: ECElementEvent) => {
      if (!onSelectCategory) return;
      const data = params.data as { categoryId?: AssetCategoryId } | undefined;
      if (data?.categoryId) {
        onSelectCategory(data.categoryId);
      }
    },
    [onSelectCategory],
  );

  const option = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const gridLine = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const labels = activeCategories.map((c) => c.shortLabel);

    const investmentSeriesData = activeCategories.map((c) => ({
      value: c.group === 'investment' ? c.totalEur : 0,
      categoryId: c.category,
      percentOfTotal: c.percentOfTotal,
    }));

    const cashSeriesData = activeCategories.map((c) => ({
      value: c.group === 'cash' ? c.totalEur : 0,
      categoryId: c.category,
      percentOfTotal: c.percentOfTotal,
    }));

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 12 },
        formatter: (rawParams: unknown) => {
          const list = Array.isArray(rawParams) ? rawParams : [rawParams];
          const activePoint = list.find(
            (p) => Number((p as { value?: number }).value ?? 0) > 0,
          ) as
            | {
                name?: string;
                seriesName?: string;
                value?: number;
                color?: string;
                data?: { percentOfTotal?: number };
              }
            | undefined;

          if (!activePoint) return '';

          const amount = Number(activePoint.value ?? 0);
          const pct =
            activePoint.data?.percentOfTotal ??
            (totalWealthEur > 0 ? (amount / totalWealthEur) * 100 : 0);

          return `
            <div style="min-width: 190px; padding: 2px 4px;">
              <div style="font-weight:600;margin-bottom:4px;">${activePoint.name ?? ''}</div>
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:11px;color:${textSecondary};">
                <span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${activePoint.color ?? '#6366f1'};"></span>
                <span>${activePoint.seriesName ?? ''}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Importe</span>
                <span>${formatEur(amount, privacyMode)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Peso global</span>
                <strong>${formatPercent(pct)}</strong>
              </div>
            </div>
          `;
        },
      },
      legend: {
        top: 0,
        right: 0,
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: textSecondary, fontSize: 12 },
      },
      grid: {
        left: 10,
        right: privacyMode ? 58 : 112,
        top: 34,
        bottom: 8,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        axisLabel: {
          color: textSecondary,
          fontSize: 11,
          formatter: (val: number) =>
            privacyMode ? '••' : `${val.toLocaleString('es-ES')} €`,
        },
      },
      yAxis: {
        type: 'category',
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: textPrimary,
          fontSize: 12,
          fontWeight: 500,
        },
      },
      series: [
        {
          name: 'Activos de Inversión',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 24,
          itemStyle: {
            color: '#6366f1',
            borderRadius: [0, 6, 6, 0],
          },
          label: {
            show: true,
            position: 'right',
            distance: 8,
            color: textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono, monospace',
            formatter: (raw: unknown) => {
              const p = raw as {
                value?: number;
                data?: { percentOfTotal?: number };
              };
              const val = Number(p.value ?? 0);
              if (val <= 0) return '';
              const pct = formatPercent(p.data?.percentOfTotal ?? 0, 1);
              return privacyMode ? pct : `${formatEur(val, false)} (${pct})`;
            },
          },
          data: investmentSeriesData,
        },
        {
          name: 'Efectivo / Liquidez',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 24,
          itemStyle: {
            color: '#10b981',
            borderRadius: [0, 6, 6, 0],
          },
          label: {
            show: true,
            position: 'right',
            distance: 8,
            color: textSecondary,
            fontSize: 11,
            fontFamily: 'JetBrains Mono, monospace',
            formatter: (raw: unknown) => {
              const p = raw as {
                value?: number;
                data?: { percentOfTotal?: number };
              };
              const val = Number(p.value ?? 0);
              if (val <= 0) return '';
              const pct = formatPercent(p.data?.percentOfTotal ?? 0, 1);
              return privacyMode ? pct : `${formatEur(val, false)} (${pct})`;
            },
          },
          data: cashSeriesData,
        },
      ],
    };
  }, [activeCategories, isDark, privacyMode, totalWealthEur]);

  const dynamicHeight = Math.max(290, activeCategories.length * 44 + 64);

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Importe por Categoría (€): Activos de Inversión vs. Efectivo
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Comparativa directa en euros y peso porcentual diferenciando capital invertido y liquidez
          </p>
        </div>
      </div>

      {activeCategories.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-16 text-xs text-slate-500 dark:text-slate-400">
          No hay categorías con saldo todavía.
        </div>
      ) : (
        <EChartCanvas
          option={option}
          height={dynamicHeight}
          onElementClick={handleElementClick}
        />
      )}
    </div>
  );
}