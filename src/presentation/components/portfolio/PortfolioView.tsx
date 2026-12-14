import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderOpen,
  Plus,
  Search,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  type AssetCategoryId,
  type LiquidityGroup,
  type PortfolioHolding,
} from '../../../domain/models/asset';
import {
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  type HistoricalReturnsDatabase,
  type HoldingHistoricalPerformance,
} from '../../../domain/models/historical';
import type { CategoryBreakdown } from '../../../domain/models/metrics';
import { evaluatePortfolioHistoricalPerformance } from '../../../domain/services/historicalCalculator';
import {
  getInitialReturnsDatabase,
  syncReturnsDatabaseInBackground,
} from '../../../infrastructure/historical/returnsService';
import { formatEur, formatPercent } from '../../utils/formatters';
import type { HudHighlight } from '../layout/KpiBar';
import { HoldingMobileCard, HoldingRow } from './HoldingRow';

interface PortfolioViewProps {
  readonly selectedCategory: AssetCategoryId | null;
  readonly onSelectCategory: (category: AssetCategoryId | null) => void;
  readonly highlight?: HudHighlight;
  readonly onOpenAddAsset: (defaultCategory?: AssetCategoryId) => void;
  readonly onEditHolding: (holding: PortfolioHolding) => void;
  readonly onNotify: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function buildReturnHint(
  holding: PortfolioHolding,
  perf: HoldingHistoricalPerformance | undefined,
  startYear: number,
  endYear: number,
): string {
  if (!perf) return 'Sin datos';
  if (perf.usesCustomReturn) {
    return holding.category === 'remunerated_account' ? 'TAE' : 'Manual';
  }
  if (holding.category === 'non_remunerated_account') {
    return 'Efectivo';
  }
  if (perf.result.cagrPct === null) {
    return 'Sin histórico';
  }
  if (perf.result.isPartialRange && perf.result.effectiveStartYear !== null) {
    return `Desde ${perf.result.effectiveStartYear}`;
  }
  return `${startYear}–${endYear}`;
}

export function PortfolioView({
  selectedCategory,
  onSelectCategory,
  highlight = null,
  onOpenAddAsset,
  onEditHolding,
  onNotify,
}: PortfolioViewProps) {
  const {
    summary,
    state,
    updateHoldingAmount,
    deleteHolding,
    toggleHideEmptyCategories,
  } = usePortfolio();

  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [returnsDb, setReturnsDb] = useState<HistoricalReturnsDatabase>(() =>
    getInitialReturnsDatabase(),
  );

  useEffect(() => {
    let active = true;
    syncReturnsDatabaseInBackground().then((res) => {
      if (active) setReturnsDb(res.database);
    });
    return () => {
      active = false;
    };
  }, []);

  const returnsRange = useMemo(
    () => ({
      startYear: Math.max(HISTORICAL_MIN_YEAR, HISTORICAL_MAX_YEAR - 10),
      endYear: HISTORICAL_MAX_YEAR,
    }),
    [],
  );

  const performanceByHoldingId = useMemo(() => {
    const evaluated = evaluatePortfolioHistoricalPerformance(
      state.holdings,
      returnsDb,
      returnsRange,
      { applyFees: false, applyInflation: false },
    );
    return new Map(evaluated.items.map((item) => [item.holding.id, item]));
  }, [returnsDb, returnsRange, state.holdings]);

  const privacyMode = state.uiPreferences.privacyMode;
  const hideEmptyCategories = state.uiPreferences.hideEmptyCategories;
  const normalizedQuery = normalizeSearch(searchQuery);

  const activeHighlightGroup: LiquidityGroup | null = useMemo(() => {
    if (!highlight) return null;
    if (highlight.type === 'group') return highlight.group;
    return CATEGORY_METADATA[highlight.category].group;
  }, [highlight]);

  const isCategoryDimmed = (catId: AssetCategoryId): boolean => {
    if (!highlight) return false;
    if (highlight.type === 'category') {
      return highlight.category !== catId;
    }
    return CATEGORY_METADATA[catId].group !== highlight.group;
  };

  const toggleCollapse = (catId: AssetCategoryId) => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [catId]: !prev[catId],
    }));
  };

  const filteredCategories = useMemo(() => {
    return summary.categories
      .filter((cat) => !selectedCategory || cat.category === selectedCategory)
      .map((cat) => {
        if (!normalizedQuery) return cat;

        const matchingHoldings = cat.holdings.filter(({ holding }) => {
          const haystack = normalizeSearch(
            [
              holding.name,
              holding.provider,
              holding.isin,
              holding.ticker,
              holding.platform,
              holding.notes,
              cat.label,
            ]
              .filter(Boolean)
              .join(' '),
          );
          return haystack.includes(normalizedQuery);
        });

        return {
          ...cat,
          holdings: matchingHoldings,
        };
      })
      .filter((cat) => {
        if (normalizedQuery) return cat.holdings.length > 0;
        if (selectedCategory) return true;
        return !hideEmptyCategories || cat.holdings.length > 0;
      });
  }, [
    hideEmptyCategories,
    normalizedQuery,
    selectedCategory,
    summary.categories,
  ]);

  const cashCategories = useMemo(
    () => filteredCategories.filter((c) => c.group === 'cash'),
    [filteredCategories],
  );

  const investmentCategories = useMemo(
    () => filteredCategories.filter((c) => c.group === 'investment'),
    [filteredCategories],
  );

  const cashChipIds = useMemo(
    () =>
      ASSET_CATEGORIES.filter((id) => CATEGORY_METADATA[id].group === 'cash'),
    [],
  );

  const investmentChipIds = useMemo(
    () =>
      ASSET_CATEGORIES.filter(
        (id) => CATEGORY_METADATA[id].group === 'investment',
      ),
    [],
  );

  const handleDeleteHolding = (holding: PortfolioHolding) => {
    deleteHolding(holding.id);
    onNotify(`"${holding.name}" eliminado de tu cartera.`, 'info');
  };

  const renderCategoryChip = (catId: AssetCategoryId) => {
    const meta = CATEGORY_METADATA[catId];
    const catSummary = summary.categories.find((c) => c.category === catId);
    const count = catSummary?.holdings.length ?? 0;
    const isSelected = selectedCategory === catId;
    const dimmed = isCategoryDimmed(catId);

    return (
      <button
        key={catId}
        type="button"
        data-highlight-keep="true"
        onClick={() => onSelectCategory(isSelected ? null : catId)}
        style={{
          borderColor: isSelected ? meta.color : `${meta.color}77`,
        }}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all ${
          isSelected
            ? 'bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-900'
            : 'bg-slate-100/80 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700'
        } ${dimmed ? 'opacity-30' : 'opacity-100'}`}
      >
        <span>{meta.shortLabel}</span>
        {count > 0 && (
          <span className="tabular-nums-pro text-[10px] opacity-75">
            ({count})
          </span>
        )}
      </button>
    );
  };

  const renderCategoryCard = (cat: CategoryBreakdown) => {
    const isCollapsed = Boolean(collapsedCategories[cat.category]);
    const meta = CATEGORY_METADATA[cat.category];
    const dimmed = isCategoryDimmed(cat.category);

    return (
      <article
        key={cat.category}
        style={{
          borderColor: `${cat.color}99`,
        }}
        className={`overflow-hidden rounded-2xl border-2 bg-white shadow-sm transition-opacity duration-200 dark:bg-slate-900/75 ${
          dimmed ? 'opacity-25' : 'opacity-100'
        }`}
      >
        {/* Cabecera de la categoría */}
        <div
          style={{
            borderBottomColor: `${cat.color}33`,
          }}
          className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5"
        >
          <button
            type="button"
            onClick={() => toggleCollapse(cat.category)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span className="text-slate-400">
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {cat.label}
                </h3>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  {cat.group === 'cash' ? 'Efectivo' : 'Inversión'}
                </span>
              </div>
              <p className="hidden truncate text-[11px] text-slate-500 sm:block dark:text-slate-400">
                {meta.description}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="tabular-nums-pro text-sm font-bold text-slate-900 dark:text-white">
                {formatEur(cat.totalEur, privacyMode)}
              </p>
              <p className="tabular-nums-pro text-[11px] text-slate-500 dark:text-slate-400">
                {formatPercent(cat.percentOfTotal)} del total
              </p>
            </div>

            <button
              type="button"
              onClick={() => onOpenAddAsset(cat.category)}
              title={`Añadir activo en ${cat.label}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-500/40 hover:bg-indigo-500/10 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-indigo-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Añadir</span>
            </button>
          </div>
        </div>

        {/* Posiciones: tarjetas en móvil, tabla en escritorio */}
        {!isCollapsed && (
          <>
            {cat.holdings.length === 0 ? (
              <div className="flex flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row dark:text-slate-400">
                <span>Aún no tienes activos registrados en {cat.label}.</span>
                <button
                  type="button"
                  onClick={() => onOpenAddAsset(cat.category)}
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Explorar catálogo de {cat.shortLabel}
                </button>
              </div>
            ) : (
              <>
                {/* Vista móvil nativa */}
                <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800/70">
                  {cat.holdings.map((metric) => {
                    const perf = performanceByHoldingId.get(metric.holding.id);
                    return (
                      <HoldingMobileCard
                        key={metric.holding.id}
                        metric={metric}
                        annualReturnPct={perf?.result.cagrPct ?? null}
                        annualReturnHint={buildReturnHint(
                          metric.holding,
                          perf,
                          returnsRange.startYear,
                          returnsRange.endYear,
                        )}
                        privacyMode={privacyMode}
                        onUpdateAmount={updateHoldingAmount}
                        onEdit={onEditHolding}
                        onDelete={handleDeleteHolding}
                        onNotify={onNotify}
                      />
                    );
                  })}
                </div>

                {/* Vista escritorio */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] uppercase tracking-wider text-slate-500 dark:border-slate-800/80 dark:bg-slate-950/40 dark:text-slate-400">
                        <th className="py-2.5 pr-3 pl-4 font-medium">Activo</th>
                        <th className="px-3 py-2.5 font-medium">Plataforma</th>
                        <th className="px-3 py-2.5 font-medium">Fiscalidad</th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          TER
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          Rent. / año
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          Importe (€)
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          % Cat.
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          % Total
                        </th>
                        <th className="py-2.5 pr-4 pl-2 text-right font-medium">
                          Acciones
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {cat.holdings.map((metric) => {
                        const perf = performanceByHoldingId.get(
                          metric.holding.id,
                        );
                        return (
                          <HoldingRow
                            key={metric.holding.id}
                            metric={metric}
                            annualReturnPct={perf?.result.cagrPct ?? null}
                            annualReturnHint={buildReturnHint(
                              metric.holding,
                              perf,
                              returnsRange.startYear,
                              returnsRange.endYear,
                            )}
                            privacyMode={privacyMode}
                            onUpdateAmount={updateHoldingAmount}
                            onEdit={onEditHolding}
                            onDelete={handleDeleteHolding}
                            onNotify={onNotify}
                          />
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </article>
    );
  };

  return (
    <section aria-label="Gestión detallada de cartera" className="space-y-4">
      {/* Cabecera y barra de herramientas */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            Cartera por Categorías
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Haz clic en cualquier importe para editarlo al vuelo o filtra desde
            los indicadores superiores
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-highlight-keep="true"
            onClick={toggleHideEmptyCategories}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
              hideEmptyCategories
                ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-700 shadow-sm shadow-indigo-500/15 hover:bg-indigo-500/25 dark:border-indigo-400/60 dark:text-indigo-200'
                : 'border-slate-200 bg-white font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {hideEmptyCategories ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span>
              {hideEmptyCategories
                ? 'Mostrar las 10 categorías'
                : 'Ocultar vacías'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenAddAsset(selectedCategory ?? undefined)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-600/25 transition-all hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            <span>Añadir activo</span>
          </button>
        </div>
      </div>

      {/* Buscador + Chips agrupados (Efectivo | Inversiones) */}
      <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm sm:p-4 dark:border-slate-800/90 dark:bg-slate-900/70">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar en tu cartera por nombre, ISIN, ticker, gestora o plataforma..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-2.5 pr-9 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-highlight-keep="true"
            onClick={() => onSelectCategory(null)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
              selectedCategory === null
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            <span>Todas</span>
            <span className="tabular-nums-pro rounded bg-black/15 px-1.5 py-0.5 text-[10px]">
              {state.holdings.length}
            </span>
          </button>

          <span
            aria-hidden="true"
            className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block dark:bg-slate-700"
          />

          {/* Chips de Efectivo */}
          {cashChipIds.map(renderCategoryChip)}

          <span
            aria-hidden="true"
            className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block dark:bg-slate-700"
          />

          {/* Chips de Inversiones */}
          {investmentChipIds.map(renderCategoryChip)}
        </div>
      </div>

      {/* Bloques divididos en 2 secciones: Efectivo y Liquidez -> Inversiones */}
      {filteredCategories.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <FolderOpen className="h-8 w-8 text-slate-400" />
          <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">
            {state.holdings.length === 0
              ? 'Tu cartera aún está vacía'
              : 'No se encontraron activos con ese filtro'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {state.holdings.length === 0
              ? 'Añade tu primera posición para ver aquí únicamente tus categorías con saldo.'
              : 'Prueba a limpiar la búsqueda o añade una nueva posición en tu cartera.'}
          </p>
          {state.holdings.length === 0 && (
            <button
              type="button"
              onClick={() => onOpenAddAsset(selectedCategory ?? undefined)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" />
              <span>Añadir primer activo</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* SECCIÓN 1: EFECTIVO Y LIQUIDEZ */}
          {cashCategories.length > 0 && (
            <div className="space-y-3">
              <div
                className={`flex items-center justify-between gap-2 px-1 transition-opacity duration-200 ${
                  activeHighlightGroup === 'investment'
                    ? 'opacity-30'
                    : 'opacity-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold tracking-wider text-slate-700 uppercase dark:text-slate-200">
                      Efectivo y Liquidez
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Cuentas remuneradas, corrientes y efectivo disponible
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <p className="tabular-nums-pro text-xs font-bold text-emerald-600 sm:text-sm dark:text-emerald-400">
                    {formatEur(summary.kpis.totalCashEur, privacyMode)}
                  </p>
                  <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                    {formatPercent(summary.kpis.cashPercent)} del patrimonio
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {cashCategories.map(renderCategoryCard)}
              </div>
            </div>
          )}

          {/* SECCIÓN 2: INVERSIONES */}
          {investmentCategories.length > 0 && (
            <div className="space-y-3">
              <div
                className={`flex items-center justify-between gap-2 px-1 transition-opacity duration-200 ${
                  activeHighlightGroup === 'cash' ? 'opacity-30' : 'opacity-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-400">
                    <TrendingUp className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold tracking-wider text-slate-700 uppercase dark:text-slate-200">
                      Inversiones
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Ordenadas de núcleo a largo plazo hacia activos satélite y
                      alternativos
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <p className="tabular-nums-pro text-xs font-bold text-violet-600 sm:text-sm dark:text-violet-400">
                    {formatEur(summary.kpis.totalInvestedEur, privacyMode)}
                  </p>
                  <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                    {formatPercent(summary.kpis.investedPercent)} del patrimonio
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {investmentCategories.map(renderCategoryCard)}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}