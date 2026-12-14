import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, LayoutGrid, RotateCcw, X } from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  TAX_TREATMENT_LABELS,
  type AssetCategoryId,
  type LiquidityGroup,
} from '../../../domain/models/asset';
import type {
  CategoryBreakdown,
  InvestmentVsCashSummary,
} from '../../../domain/models/metrics';
import {
  loadWorkspaceUiState,
  patchWorkspaceUiState,
  type AnalyticsHudTab,
} from '../../../infrastructure/storage/workspaceUiRepository';
import { formatEur, formatPercent, formatTer } from '../../utils/formatters';
import type { HudHighlight } from '../layout/KpiBar';
import { CategoryDonutChart } from './CategoryDonutChart';
import { CategoryVsCashBarChart } from './CategoryVsCashBarChart';
import { InvestmentVsCashDonutChart } from './InvestmentVsCashDonutChart';

interface AnalyticsHudProps {
  readonly selectedCategory?: AssetCategoryId | null;
  readonly onSelectCategory?: (category: AssetCategoryId | null) => void;
  readonly highlight?: HudHighlight;
  readonly onHighlightChange?: (next: HudHighlight) => void;
  readonly onGoToPortfolio?: () => void;
}

const HUD_TABS: ReadonlyArray<{
  readonly id: AnalyticsHudTab;
  readonly label: string;
  readonly icon: typeof LayoutGrid;
}> = [
  { id: 'overview', label: 'Vista General', icon: LayoutGrid },
  { id: 'comparison', label: 'Activos vs. Efectivo', icon: BarChart3 },
];

export function AnalyticsHud({
  selectedCategory = null,
  onSelectCategory,
  highlight,
  onHighlightChange,
  onGoToPortfolio,
}: AnalyticsHudProps) {
  const { summary, state } = usePortfolio();
  const [initialUi] = useState(() => loadWorkspaceUiState());

  const [activeTab, setActiveTab] = useState<AnalyticsHudTab>(
    initialUi.analyticsHudTab,
  );
  const [hiddenCategories, setHiddenCategories] = useState<
    readonly AssetCategoryId[]
  >(initialUi.analyticsHiddenCategories);

  // Persiste subpestaña y categorías ocultas tras F5
  useEffect(() => {
    patchWorkspaceUiState({
      analyticsHudTab: activeTab,
      analyticsHiddenCategories: hiddenCategories,
    });
  }, [activeTab, hiddenCategories]);

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;

  const effectiveHighlight: HudHighlight = useMemo(() => {
    if (highlight !== undefined) return highlight;
    if (selectedCategory) {
      return { type: 'category', category: selectedCategory };
    }
    return null;
  }, [highlight, selectedCategory]);

  const activeCategory: AssetCategoryId | null =
    effectiveHighlight?.type === 'category'
      ? effectiveHighlight.category
      : null;

  const hiddenSet = useMemo(
    () => new Set<AssetCategoryId>(hiddenCategories),
    [hiddenCategories],
  );

  const excludedCategoryLabels = useMemo(
    () =>
      summary.nonEmptyCategories
        .filter((c) => hiddenSet.has(c.category))
        .map((c) => c.shortLabel),
    [hiddenSet, summary.nonEmptyCategories],
  );

  const hiddenActiveCount = excludedCategoryLabels.length;

  // Recalcula totales y pesos visibles para sincronizar Inversión vs. Efectivo y las barras
  const { visibleCategories, visibleTotalWealthEur, visibleInvestmentVsCash } =
    useMemo<{
      visibleCategories: readonly CategoryBreakdown[];
      visibleTotalWealthEur: number;
      visibleInvestmentVsCash: InvestmentVsCashSummary;
    }>(() => {
      if (hiddenActiveCount === 0) {
        return {
          visibleCategories: summary.categories,
          visibleTotalWealthEur: summary.kpis.totalWealthEur,
          visibleInvestmentVsCash: summary.investmentVsCash,
        };
      }

      const rawVisible = summary.categories.filter(
        (c) => !hiddenSet.has(c.category),
      );

      let total = 0;
      let invested = 0;
      let cash = 0;

      for (const cat of rawVisible) {
        total += cat.totalEur;
        if (cat.group === 'cash') {
          cash += cat.totalEur;
        } else {
          invested += cat.totalEur;
        }
      }

      const recalculatedCategories: CategoryBreakdown[] = rawVisible.map(
        (cat) => ({
          ...cat,
          percentOfTotal: total > 0 ? (cat.totalEur / total) * 100 : 0,
        }),
      );

      return {
        visibleCategories: recalculatedCategories,
        visibleTotalWealthEur: total,
        visibleInvestmentVsCash: {
          investedEur: invested,
          investedPercent: total > 0 ? (invested / total) * 100 : 0,
          cashEur: cash,
          cashPercent: total > 0 ? (cash / total) * 100 : 0,
        },
      };
    }, [hiddenActiveCount, hiddenSet, summary]);

  const handleToggleHiddenCategory = useCallback(
    (catId: AssetCategoryId) => {
      setHiddenCategories((prev) => {
        const willHide = !prev.includes(catId);
        if (willHide && activeCategory === catId) {
          onHighlightChange?.(null);
          onSelectCategory?.(null);
        }
        return willHide ? [...prev, catId] : prev.filter((id) => id !== catId);
      });
    },
    [activeCategory, onHighlightChange, onSelectCategory],
  );

  const handleShowAllCategories = useCallback(() => {
    setHiddenCategories([]);
  }, []);

  const handleToggleCategory = (category: AssetCategoryId) => {
    const isSame = activeCategory === category;
    if (onHighlightChange) {
      onHighlightChange(isSame ? null : { type: 'category', category });
    }
    if (onSelectCategory) {
      onSelectCategory(isSame ? null : category);
    }
  };

  const handleToggleGroup = (group: LiquidityGroup) => {
    const isSame =
      effectiveHighlight?.type === 'group' &&
      effectiveHighlight.group === group;
    if (onHighlightChange) {
      onHighlightChange(isSame ? null : { type: 'group', group });
    }
    if (onSelectCategory) {
      onSelectCategory(null);
    }
  };

  const handleClearHighlight = () => {
    onHighlightChange?.(null);
    onSelectCategory?.(null);
  };

  const selectedBreakdown = useMemo(() => {
    if (!activeCategory) return null;
    return (
      summary.categories.find((c) => c.category === activeCategory) ?? null
    );
  }, [activeCategory, summary.categories]);

  const isInvestmentDrilldown = selectedBreakdown?.group === 'investment';

  const drilldownPanel = selectedBreakdown ? (
    <div
      data-highlight-keep="true"
      style={{ borderColor: `${selectedBreakdown.color}88` }}
      className="rounded-2xl border-2 bg-white p-4 shadow-sm dark:bg-slate-900/80"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Desglose rápido · {selectedBreakdown.label}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {formatEur(selectedBreakdown.totalEur, privacyMode)} (
            {formatPercent(selectedBreakdown.percentOfTotal)} del patrimonio
            total)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onGoToPortfolio && (
            <button
              type="button"
              onClick={onGoToPortfolio}
              className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
            >
              Gestionar en Cartera
            </button>
          )}
          <button
            type="button"
            onClick={handleClearHighlight}
            title="Cerrar desglose"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {selectedBreakdown.holdings.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
          No hay posiciones registradas en{' '}
          {CATEGORY_METADATA[selectedBreakdown.category].label}.
        </p>
      ) : (
        <>
          {/* Tarjetas nativas en móvil */}
          <div className="space-y-2 md:hidden">
            {selectedBreakdown.holdings.map((item) => (
              <div
                key={item.holding.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.holding.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.holding.platform}
                      {item.holding.isin ? ` · ${item.holding.isin}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums-pro text-xs font-bold text-slate-900 dark:text-white">
                      {formatEur(item.holding.amountEur, privacyMode)}
                    </p>
                    <p className="tabular-nums-pro text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                      {formatPercent(item.percentOfTotal)}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 pt-2 text-[11px] dark:border-slate-800/70">
                  <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {TAX_TREATMENT_LABELS[item.holding.taxTreatment]}
                  </span>
                  <span className="tabular-nums-pro text-slate-500 dark:text-slate-400">
                    TER {formatTer(item.holding.ter)} ·{' '}
                    {formatPercent(item.percentOfCategory)} cat.
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Tabla completa en escritorio */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="pb-2 pr-3 font-medium">Activo</th>
                  <th className="pb-2 pr-3 font-medium">Plataforma</th>
                  <th className="pb-2 pr-3 font-medium">Fiscalidad</th>
                  <th className="pb-2 pr-3 text-right font-medium">TER</th>
                  <th className="pb-2 pr-3 text-right font-medium">Importe</th>
                  <th className="pb-2 pr-3 text-right font-medium">% Cat.</th>
                  <th className="pb-2 text-right font-medium">% Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {selectedBreakdown.holdings.map((item) => (
                  <tr
                    key={item.holding.id}
                    className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {item.holding.name}
                      </p>
                      {(item.holding.isin || item.holding.ticker) && (
                        <p className="tabular-nums-pro text-[11px] text-slate-500 dark:text-slate-400">
                          {[item.holding.isin, item.holding.ticker]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {item.holding.platform}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {TAX_TREATMENT_LABELS[item.holding.taxTreatment]}
                      </span>
                    </td>
                    <td className="tabular-nums-pro py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">
                      {formatTer(item.holding.ter)}
                    </td>
                    <td className="tabular-nums-pro py-2.5 pr-3 text-right font-semibold text-slate-900 dark:text-white">
                      {formatEur(item.holding.amountEur, privacyMode)}
                    </td>
                    <td className="tabular-nums-pro py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">
                      {formatPercent(item.percentOfCategory)}
                    </td>
                    <td className="tabular-nums-pro py-2.5 text-right font-medium text-indigo-600 dark:text-indigo-300">
                      {formatPercent(item.percentOfTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  ) : null;

  return (
    <section aria-label="HUD de análisis gráfico" className="space-y-4">
      {/* Cabecera del HUD: título siempre arriba de las pestañas */}
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            HUD Analítico de Distribución
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Visualización interactiva en tiempo real de tu patrimonio y liquidez
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Selector de vista de gráficos"
            data-highlight-keep="true"
            className="inline-flex w-full items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-fit dark:border-slate-800 dark:bg-slate-900/80"
          >
            {HUD_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all sm:flex-initial ${
                    isActive
                      ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {activeTab === 'comparison' && hiddenActiveCount > 0 && (
            <button
              type="button"
              data-highlight-keep="true"
              onClick={handleShowAllCategories}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                Activar todas ({hiddenActiveCount}{' '}
                {hiddenActiveCount === 1 ? 'oculta' : 'ocultas'})
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Pestaña 1: Los 3 gráficos clave sincronizados */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CategoryDonutChart
                categories={summary.categories}
                totalWealthEur={summary.kpis.totalWealthEur}
                isDark={isDark}
                privacyMode={privacyMode}
                highlight={effectiveHighlight}
                hiddenCategories={hiddenCategories}
                onToggleHiddenCategory={handleToggleHiddenCategory}
                onShowAllCategories={handleShowAllCategories}
                onSelectCategory={handleToggleCategory}
                onClearHighlight={handleClearHighlight}
              />
            </div>

            <div className="lg:col-span-5">
              <InvestmentVsCashDonutChart
                data={visibleInvestmentVsCash}
                isDark={isDark}
                privacyMode={privacyMode}
                highlight={effectiveHighlight}
                excludedLabels={excludedCategoryLabels}
                onResetExcluded={handleShowAllCategories}
                onSelectGroup={handleToggleGroup}
                onClearHighlight={handleClearHighlight}
              />
            </div>
          </div>

          <CategoryVsCashBarChart
            categories={visibleCategories}
            totalWealthEur={visibleTotalWealthEur}
            isDark={isDark}
            privacyMode={privacyMode}
            highlight={effectiveHighlight}
            onSelectCategory={handleToggleCategory}
            investmentDrilldownSlot={
              isInvestmentDrilldown ? drilldownPanel : null
            }
          />
        </div>
      )}

      {/* Pestaña 2: Vista ampliada de Tablas de Barras Inversión vs. Efectivo */}
      {activeTab === 'comparison' && (
        <CategoryVsCashBarChart
          categories={visibleCategories}
          totalWealthEur={visibleTotalWealthEur}
          isDark={isDark}
          privacyMode={privacyMode}
          highlight={effectiveHighlight}
          onSelectCategory={handleToggleCategory}
          investmentDrilldownSlot={
            isInvestmentDrilldown ? drilldownPanel : null
          }
        />
      )}

      {/* En escritorio siempre debajo de las tablas; en móvil solo para Efectivo */}
      {drilldownPanel && (
        <div className={isInvestmentDrilldown ? 'hidden lg:block' : 'block'}>
          {drilldownPanel}
        </div>
      )}
    </section>
  );
}