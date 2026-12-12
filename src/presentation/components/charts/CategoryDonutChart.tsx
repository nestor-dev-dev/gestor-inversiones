import { useCallback, useMemo } from 'react';
import type { ECElementEvent, EChartsOption } from 'echarts';
import type { AssetCategoryId } from '../../../domain/models/asset';
import type { CategoryBreakdown } from '../../../domain/models/metrics';
import { formatCompactEur, formatEur, formatPercent } from '../../utils/formatters';
import { EChartCanvas } from './EChartCanvas';

interface CategoryDonutChartProps {
  readonly categories: readonly CategoryBreakdown[];
  readonly totalWealthEur: number;
  readonly isDark: boolean;
  readonly privacyMode: boolean;
  readonly selectedCategory?: AssetCategoryId | null;
  readonly onSelectCategory?: (category: AssetCategoryId) => void;
}

export function CategoryDonutChart({
  categories,
  totalWealthEur,
  isDark,
  privacyMode,
  selectedCategory = null,
  onSelectCategory,
}: CategoryDonutChartProps) {
  const activeCategories = useMemo(
    () =>
      [...categories]
        .filter((c) => c.totalEur > 0)
        .sort((a, b) => b.totalEur - a.totalEur),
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
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 12 },
        formatter: (rawParams: unknown) => {
          const item = rawParams as {
            name?: string;
            value?: number;
            percent?: number;
            color?: string;
          };
          const amount = formatEur(Number(item.value ?? 0), privacyMode);
          const pct = formatPercent(Number(item.percent ?? 0));
          return `
            <div style="min-width: 170px; padding: 2px 4px;">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
                <span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${item.color ?? '#6366f1'};"></span>
                <strong style="font-weight:600;">${item.name ?? ''}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Importe</span>
                <span>${amount}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Peso</span>
                <strong>${pct}</strong>
              </div>
            </div>
          `;
        },
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
        itemGap: 14,
        textStyle: {
          color: textSecondary,
          fontSize: 12,
        },
        pageIconColor: textPrimary,
        pageIconInactiveColor: borderCol,
        pageTextStyle: { color: textSecondary },
      },
      graphic: [
        {
          type: 'group',
          left: 'center',
          top: '39%',
          children: [
            {
              type: 'text',
              style: {
                text: 'PATRIMONIO',
                textAlign: 'center',
                fill: textSecondary,
                fontSize: 10,
                fontWeight: 600,
                fontFamily: 'Inter, sans-serif',
              },
              top: 0,
              left: 'center',
            },
            {
              type: 'text',
              style: {
                text: formatCompactEur(totalWealthEur, privacyMode),
                textAlign: 'center',
                fill: textPrimary,
                fontSize: 20,
                fontWeight: 700,
                fontFamily: 'JetBrains Mono, monospace',
              },
              top: 18,
              left: 'center',
            },
          ],
        },
      ],
      series: [
        {
          name: 'Distribución por Categoría',
          type: 'pie',
          radius: ['56%', '78%'],
          center: ['50%', '43%'],
          avoidLabelOverlap: true,
          padAngle: 2,
          itemStyle: {
            borderRadius: 6,
            borderColor: isDark ? '#020617' : '#ffffff',
            borderWidth: 2,
          },
          label: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 6,
          },
          data: activeCategories.map((cat) => ({
            value: cat.totalEur,
            name: cat.shortLabel,
            categoryId: cat.category,
            selected: selectedCategory === cat.category,
            itemStyle: {
              color: cat.color,
              opacity:
                selectedCategory && selectedCategory !== cat.category ? 0.45 : 1,
            },
          })),
        },
      ],
    };
  }, [activeCategories, isDark, privacyMode, selectedCategory, totalWealthEur]);

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Distribución por Categoría
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Haz clic en cualquier sector para explorar sus activos
          </p>
        </div>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {activeCategories.length} activas
        </span>
      </div>

      {activeCategories.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-16 text-xs text-slate-500 dark:text-slate-400">
          Añade posiciones para visualizar la distribución por categoría.
        </div>
      ) : (
        <EChartCanvas
          option={option}
          height={310}
          onElementClick={handleElementClick}
        />
      )}
    </div>
  );
}