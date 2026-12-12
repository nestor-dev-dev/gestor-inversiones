import { useMemo, useState } from 'react';
import {
  BarChart3,
  LayoutGrid,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  TAX_TREATMENT_LABELS,
  type AssetCategoryId,
} from '../../../domain/models/asset';
import { formatEur, formatPercent, formatTer } from '../../utils/formatters';
import { CategoryDonutChart } from './CategoryDonutChart';
import { CategoryVsCashBarChart } from './CategoryVsCashBarChart';
import { InvestmentVsCashDonutChart } from './InvestmentVsCashDonutChart';
import { VariableChartPlaceholder } from './VariableChartPlaceholder';

type HudChartTab = 'overview' | 'comparison' | 'variable';

interface AnalyticsHudProps {
  readonly selectedCategory: AssetCategoryId | null;
  readonly onSelectCategory: (category: AssetCategoryId | null) => void;
  readonly onGoToPortfolio?: () => void;
}

const HUD_TABS: ReadonlyArray<{
  readonly id: HudChartTab;
  readonly label: string;
  readonly icon: typeof LayoutGrid;
  readonly badge?: string;
}> = [
  { id: 'overview', label: 'Vista General', icon: LayoutGrid },
  { id: 'comparison', label: 'Activos vs. Efectivo', icon: BarChart3 },
  {
    id: 'variable',
    label: 'Gráfico Variable',
    icon: SlidersHorizontal,
    badge: 'Slot libre',
  },
];

export function AnalyticsHud({
  selectedCategory,
  onSelectCategory,
  onGoToPortfolio,
}: AnalyticsHudProps) {
  const { summary, state } = usePortfolio();
  const [activeTab, setActiveTab] = useState<HudChartTab>('overview');

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;

  const handleToggleCategory = (category: AssetCategoryId) => {
    onSelectCategory(selectedCategory === category ? null : category);
  };

  const selectedBreakdown = useMemo(() => {
    if (!selectedCategory) return null;
    return (
      summary.categories.find((c) => c.category === selectedCategory) ?? null
    );
  }, [selectedCategory, summary.categories]);

  return (
    <section aria-label="HUD de análisis gráfico" className="space-y-4">
      {/* Cabecera del HUD con las 3 vistas de gráficos */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            HUD Analítico de Distribución
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Visualización interactiva en tiempo real de tu patrimonio y liquidez
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Selector de vista de gráficos"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900/80"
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
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pestaña 1: Los 3 gráficos clave del Excel */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CategoryDonutChart
                categories={summary.categories}
                totalWealthEur={summary.kpis.totalWealthEur}
                isDark={isDark}
                privacyMode={privacyMode}
                selectedCategory={selectedCategory}
                onSelectCategory={handleToggleCategory}
              />
            </div>

            <div className="lg:col-span-5">
              <InvestmentVsCashDonutChart
                data={summary.investmentVsCash}
                isDark={isDark}
                privacyMode={privacyMode}
              />
            </div>
          </div>

          <CategoryVsCashBarChart
            categories={summary.categories}
            totalWealthEur={summary.kpis.totalWealthEur}
            isDark={isDark}
            privacyMode={privacyMode}
            onSelectCategory={handleToggleCategory}
          />
        </div>
      )}

      {/* Pestaña 2: Vista ampliada de Barras Activos vs. Efectivo */}
      {activeTab === 'comparison' && (
        <CategoryVsCashBarChart
          categories={summary.categories}
          totalWealthEur={summary.kpis.totalWealthEur}
          isDark={isDark}
          privacyMode={privacyMode}
          onSelectCategory={handleToggleCategory}
        />
      )}

      {/* Pestaña 3: Slot reservado para el Gráfico Variable */}
      {activeTab === 'variable' && <VariableChartPlaceholder />}

      {/* Panel rápido de Drill-Down al pulsar una categoría en los gráficos */}
      {selectedBreakdown && activeTab !== 'variable' && (
        <div className="rounded-2xl border border-indigo-500/30 bg-white p-4 shadow-sm dark:bg-slate-900/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className="h-3 w-3 rounded-full"
                style={{ backgroundColor: selectedBreakdown.color }}
              />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Desglose rápido · {selectedBreakdown.label}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatEur(selectedBreakdown.totalEur, privacyMode)} (
                  {formatPercent(selectedBreakdown.percentOfTotal)} del patrimonio total)
                </p>
              </div>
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
                onClick={() => onSelectCategory(null)}
                title="Cerrar desglose"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {selectedBreakdown.holdings.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay posiciones registradas en {CATEGORY_METADATA[selectedBreakdown.category].label}.
            </p>
          ) : (
            <div className="overflow-x-auto">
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
          )}
        </div>
      )}
    </section>
  );
}