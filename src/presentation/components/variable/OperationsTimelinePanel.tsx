import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  Globe,
  Landmark,
  Pencil,
  PieChart,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import { findCatalogProductById } from '../../../data/catalog';
import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  TAX_TREATMENT_LABELS,
  type AssetCategoryId,
  type CatalogProduct,
  type CatalogProviderVariant,
  type TaxTreatment,
} from '../../../domain/models/asset';
import {
  DEFAULT_CHAIN_OFFSET_YEARS,
  DEFAULT_CUSTOM_TAX_RATE_PCT,
  MAX_HORIZON_YEARS,
  SALARY_CASH_ID,
  SALARY_CASH_NAME,
  type CashAccountRef,
  type DateAnchorMode,
  type FutureOperation,
  type OperationAssetLine,
  type OperationDateSpec,
  type OperationFrequency,
  type OperationKind,
  type OperationTaxMode,
  type OperationTaxOverride,
  type ProjectedBalanceSnapshot,
  type ResolvedOperationWindow,
  type SaleOperationMetrics,
  type SellAllocationMode,
  type SellAmountBasis,
  type TransferOperationMetrics,
  type TransferValueMode,
} from '../../../domain/models/simulation';
import { DEFAULT_TAX_CONFIG } from '../../../domain/models/tax';
import {
  getLocalTodayDateKey,
  isValidDateKey,
} from '../../../domain/services/checkpointService';
import {
  addMonthsToDateKey,
  buildTimelineLayoutLanes,
  computeCashflowTotals,
  doesOperationPayTaxes,
  estimateAssetBalancesAtDate,
  getDefaultStartSpecForNewOperation,
  getOperationTotalAmountEur,
  getTransferSourceLines,
  resolveTransferDestMode,
  resolveTransferSourceMode,
  signedMonthsBetweenDateKeys,
  validatePeriodicBuyBudget,
} from '../../../domain/services/simulationEngine';
import {
  detectOperationTaxability,
  resolveTaxDefinition,
} from '../../../domain/services/taxEngine';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
  formatTer,
} from '../../utils/formatters';
import { CatalogAssetPickerModal } from './CatalogAssetPickerModal';

const CATALOG_SELECTION_KEY = '__catalog_asset__';
const CUSTOM_SELECTION_KEY = '__custom_asset__';

interface OperationsTimelinePanelProps {
  readonly privacyMode: boolean;
  readonly isDesktop?: boolean;
  readonly effectiveHorizonYears: number;
  readonly minRequiredHorizonYears: number;
  readonly resolvedOperations: Readonly<Record<string, ResolvedOperationWindow>>;
  readonly saleMetricsByOpId: Readonly<Record<string, SaleOperationMetrics>>;
  readonly transferMetricsByOpId?: Readonly<
    Record<string, TransferOperationMetrics>
  >;
  readonly preTransferBalancesByOpId?: Readonly<
    Record<string, Readonly<Record<string, number>>>
  >;
  readonly projectedBalancesTimeline?: readonly ProjectedBalanceSnapshot[];
  readonly onOpenTaxSettings?: () => void;
  readonly onNotify?: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

interface DraftCatalogSelection {
  readonly assetId: string;
  readonly assetName: string;
  readonly category: AssetCategoryId;
  readonly catalogProductId: string;
  readonly catalogVariantId?: string;
  readonly provider?: string;
  readonly isin?: string;
  readonly ticker?: string;
  readonly ter?: number;
  readonly taxTreatment: TaxTreatment;
}

interface DraftLine {
  readonly id: string;
  readonly selectionKey: string;
  readonly catalogSelection?: DraftCatalogSelection;
  readonly customName: string;
  readonly customCategory: AssetCategoryId;
  readonly customReturnText: string;
  /** Importe en EUR (para buy/sell o bloque de transfer en modo 'eur') */
  readonly amountText: string;
  /** Porcentaje 0–100 (para bloque de transfer en modo 'percent') */
  readonly percentText: string;
}

interface DraftCashAccount {
  readonly selectionKey: string;
  readonly customName: string;
  readonly customReturnText: string;
}

interface OperationEditorState {
  readonly mode: 'create' | 'edit';
  readonly operationId?: string;
  readonly name: string;
  readonly frequency: OperationFrequency;
  readonly kind: OperationKind;
  readonly startMode: DateAnchorMode;
  readonly startExactDate: string;
  readonly startRelativeYears: string;
  readonly endMode: DateAnchorMode;
  readonly endExactDate: string;
  readonly endRelativeYears: string;
  readonly adjustForInflation: boolean;
  readonly taxOverride: OperationTaxOverride;
  readonly taxMode: OperationTaxMode;
  readonly customTaxRateText: string;
  readonly sellAllocationMode: SellAllocationMode;
  readonly amountBasis: SellAmountBasis;
  readonly totalAmountText: string;
  readonly transferSourceMode: TransferValueMode;
  readonly transferDestMode: TransferValueMode;
  readonly sourceLines: readonly DraftLine[];
  readonly lines: readonly DraftLine[];
  readonly cashAccount: DraftCashAccount;
  readonly expenseAmountText: string;
  readonly notes: string;
}

interface CatalogPickerTarget {
  readonly lineId: string;
  readonly initialCategory: AssetCategoryId;
  readonly previousSelectionKey: string;
  readonly removeLineOnCancel: boolean;
}

const KIND_META: Record<
  OperationKind,
  {
    readonly label: string;
    readonly cardBgClass: string;
    readonly dotColor: string;
  }
> = {
  buy: {
    label: 'Compra',
    cardBgClass:
      'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15',
    dotColor: '#10b981',
  },
  sell: {
    label: 'Venta',
    cardBgClass:
      'border-orange-500/55 bg-orange-500/10 hover:bg-orange-500/15',
    dotColor: '#f97316',
  },
  transfer: {
    label: 'Transferencia',
    cardBgClass: 'border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/15',
    dotColor: '#06b6d4',
  },
  expense: {
    label: 'Gasto',
    cardBgClass: 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15',
    dotColor: '#f43f5e',
  },
};

const FREQUENCY_LABELS: Record<OperationFrequency, string> = {
  once: 'Única',
  monthly: 'Mensual',
  annual: 'Anual',
};

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parsePositiveNumber(raw: string): number {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? roundTo2(parsed) : 0;
}

function parseOptionalNumber(raw: string): number | undefined {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? roundTo2(parsed) : undefined;
}

function formatDateShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    month: 'short',
    year: 'numeric',
  });
}

function formatDateFull(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatRelativeHint(targetDate: string, todayDate: string): string {
  if (!isValidDateKey(targetDate)) return '';
  const monthsDiff = signedMonthsBetweenDateKeys(todayDate, targetDate);
  if (monthsDiff === 0) return 'Hoy';
  const years = Math.round((Math.abs(monthsDiff) / 12) * 10) / 10;
  if (monthsDiff < 0) {
    return years < 1
      ? `hace ${Math.abs(monthsDiff)}m`
      : `hace ${years.toLocaleString('es-ES')}a`;
  }
  return years < 1
    ? `en ${monthsDiff}m`
    : `en ${years.toLocaleString('es-ES')}a`;
}

function rgbToRgba(rgb: string, alpha: number): string {
  const match = rgb.match(/\d+/g);
  if (!match || match.length < 3) return rgb;
  return `rgba(${match[0]}, ${match[1]}, ${match[2]}, ${alpha})`;
}

export function OperationsTimelinePanel({
  privacyMode,
  isDesktop = false,
  effectiveHorizonYears,
  minRequiredHorizonYears,
  resolvedOperations,
  saleMetricsByOpId,
  transferMetricsByOpId = {},
  preTransferBalancesByOpId = {},
  projectedBalancesTimeline = [],
  onOpenTaxSettings,
  onNotify,
}: OperationsTimelinePanelProps) {
  const {
    state,
    simulationPlan,
    setSimulationHorizonYears,
    addFutureOperation,
    updateFutureOperation,
    deleteFutureOperation,
  } = usePortfolio();

  const todayKey = getLocalTodayDateKey();
  const operations = simulationPlan.operations;
  const activeTaxDef = useMemo(
    () => resolveTaxDefinition(simulationPlan.taxConfig ?? DEFAULT_TAX_CONFIG),
    [simulationPlan.taxConfig],
  );
  const cashflowTotals = useMemo(
    () => computeCashflowTotals(simulationPlan.cashflow),
    [simulationPlan.cashflow],
  );

  const [editor, setEditor] = useState<OperationEditorState | null>(null);
  const [catalogPicker, setCatalogPicker] =
    useState<CatalogPickerTarget | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedOpId, setExpandedOpId] = useState<string | null>(null);
  const detailRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const ignoreScrollUntilRef = useRef<number>(0);

  useEffect(() => {
    if (!editor || catalogPicker !== null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditor(null);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [catalogPicker, editor]);

  // Limpia el resaltado de bloque/fila Gantt al tocar fuera o al scrollear manualmente
  useEffect(() => {
    if (expandedOpId === null) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('[data-op-highlight-keep="true"]')) {
        return;
      }
      setExpandedOpId(null);
    };

    const handleScroll = () => {
      if (Date.now() < ignoreScrollUntilRef.current) return;
      setExpandedOpId(null);
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('scroll', handleScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener(
        'pointerdown',
        handleOutsidePointerDown,
        true,
      );
      window.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, [expandedOpId]);

  const investmentHoldings = useMemo(
    () =>
      state.holdings.filter(
        (h) => CATEGORY_METADATA[h.category].group === 'investment',
      ),
    [state.holdings],
  );

  const cashHoldings = useMemo(
    () =>
      state.holdings.filter(
        (h) =>
          h.category === 'remunerated_account' ||
          h.category === 'non_remunerated_account',
      ),
    [state.holdings],
  );

  // Activos futuros ya definidos en otras operaciones (que aún no están en cartera)
  const plannedSimAssets = useMemo<readonly OperationAssetLine[]>(() => {
    const portfolioIds = new Set(state.holdings.map((h) => h.id));
    const map = new Map<string, OperationAssetLine>();

    for (const op of operations) {
      const candidates: OperationAssetLine[] = [
        ...op.lines,
        ...getTransferSourceLines(op),
      ];
      for (const line of candidates) {
        if (
          line.assetId === SALARY_CASH_ID ||
          portfolioIds.has(line.assetId) ||
          map.has(line.assetId)
        ) {
          continue;
        }
        map.set(line.assetId, line);
      }
    }

    return [...map.values()];
  }, [operations, state.holdings]);

  const ganttItems = useMemo(
    () =>
      buildTimelineLayoutLanes(
        operations,
        resolvedOperations,
        effectiveHorizonYears,
      ),
    [effectiveHorizonYears, operations, resolvedOperations],
  );

  const timelineHeightPx = useMemo(
    () => Math.max(270, Math.min(460, Math.round(effectiveHorizonYears * 8.2))),
    [effectiveHorizonYears],
  );

  const axisMarks = useMemo(() => {
    const startYear = Number(todayKey.slice(0, 4));
    const steps = 4;
    const marks: Array<{ readonly pct: number; readonly label: string }> = [];
    for (let i = 0; i <= steps; i += 1) {
      const pct = (i / steps) * 100;
      const offsetYears = Math.round((effectiveHorizonYears * i) / steps);
      marks.push({
        pct,
        label: i === 0 ? 'Hoy' : String(startYear + offsetYears),
      });
    }
    return marks;
  }, [effectiveHorizonYears, todayKey]);

  const buildDefaultLine = (
    defaultAmount = '200',
    defaultPercent = '100',
    preferredAssetId?: string,
  ): DraftLine => {
    const fallbackHolding = investmentHoldings[0] ?? state.holdings[0];
    return {
      id: createId('line'),
      selectionKey:
        preferredAssetId ??
        (fallbackHolding ? fallbackHolding.id : CUSTOM_SELECTION_KEY),
      customName: '',
      customCategory: 'equity_funds',
      customReturnText: '',
      amountText: defaultAmount,
      percentText: defaultPercent,
    };
  };

  const buildDefaultSourceLine = (
    defaultPercent = '20',
    defaultAmount = '10000',
    excludeIds: ReadonlySet<string> = new Set(),
  ): DraftLine => {
    const candidate =
      investmentHoldings.find((h) => !excludeIds.has(h.id)) ??
      state.holdings.find((h) => !excludeIds.has(h.id)) ??
      investmentHoldings[0] ??
      state.holdings[0];

    return {
      id: createId('src'),
      selectionKey: candidate ? candidate.id : SALARY_CASH_ID,
      customName: '',
      customCategory: candidate?.category ?? 'equity_funds',
      customReturnText: '',
      amountText: defaultAmount,
      percentText: defaultPercent,
    };
  };

  const resolveLastOperationAnchorDate = (): string => {
    if (operations.length === 0) return todayKey;
    const lastOp = operations[operations.length - 1];
    const lastRes = resolvedOperations[lastOp.id];
    if (!lastRes) return todayKey;
    if (lastOp.frequency !== 'once' && lastOp.end?.mode === 'next_operation') {
      const base = lastRes.startDate > todayKey ? lastRes.startDate : todayKey;
      return addMonthsToDateKey(base, DEFAULT_CHAIN_OFFSET_YEARS * 12);
    }
    return lastRes.endDate;
  };

  const openCreateEditor = () => {
    const defaultStart = getDefaultStartSpecForNewOperation(
      operations,
      todayKey,
      effectiveHorizonYears,
    );
    const suggestedBuy = Math.max(
      50,
      Math.min(
        300,
        Math.floor(cashflowTotals.monthlyInvertibleEur / 50) * 50 || 200,
      ),
    );
    const suggestedRetire =
      Math.round(cashflowTotals.monthlyExpensesEur) || 1500;

    const firstSource = buildDefaultSourceLine('20', '10000');
    const secondHolding =
      investmentHoldings.find((h) => h.id !== firstSource.selectionKey) ??
      state.holdings.find((h) => h.id !== firstSource.selectionKey);

    setFormError(null);
    setCatalogPicker(null);
    setEditor({
      mode: 'create',
      name: '',
      frequency: 'monthly',
      kind: 'buy',
      startMode: defaultStart.mode,
      startExactDate: defaultStart.exactDate ?? todayKey,
      startRelativeYears: String(defaultStart.relativeYears ?? 0),
      endMode: 'next_operation',
      endExactDate: addMonthsToDateKey(todayKey, 120),
      endRelativeYears: '10',
      adjustForInflation: true,
      taxOverride: 'auto',
      taxMode: 'spain_brackets',
      customTaxRateText: String(DEFAULT_CUSTOM_TAX_RATE_PCT),
      sellAllocationMode: 'proportional',
      amountBasis: 'net',
      totalAmountText: String(suggestedRetire),
      transferSourceMode: 'percent',
      transferDestMode: 'percent',
      sourceLines: [firstSource],
      lines: [
        buildDefaultLine(String(suggestedBuy), '100', secondHolding?.id),
      ],
      cashAccount: {
        selectionKey: cashHoldings[0]?.id ?? SALARY_CASH_ID,
        customName: '',
        customReturnText: '2.5',
      },
      expenseAmountText: '500',
      notes: '',
    });
  };

  const openEditEditor = (op: FutureOperation) => {
    const resolved = resolvedOperations[op.id];
    const transferSourceMode =
      op.kind === 'transfer' ? resolveTransferSourceMode(op) : 'percent';
    const transferDestMode =
      op.kind === 'transfer' ? resolveTransferDestMode(op) : 'percent';
    const transferMetric = transferMetricsByOpId[op.id];

    const mapLineToDraft = (
      l: OperationAssetLine,
      fallbackPercent = '100',
    ): DraftLine => {
      const existsInPortfolio =
        l.assetId === SALARY_CASH_ID ||
        state.holdings.some((h) => h.id === l.assetId);
      const existsInPlanned =
        !existsInPortfolio &&
        plannedSimAssets.some((a) => a.assetId === l.assetId);

      const percentStr =
        l.percent !== undefined ? String(l.percent) : fallbackPercent;

      if (existsInPortfolio || existsInPlanned) {
        return {
          id: l.id,
          selectionKey: l.assetId,
          customName: '',
          customCategory: l.category,
          customReturnText:
            l.customAnnualReturnPct !== undefined
              ? String(l.customAnnualReturnPct)
              : '',
          amountText: String(l.amountEur),
          percentText: percentStr,
        };
      }

      if (l.catalogProductId) {
        const product = findCatalogProductById(l.catalogProductId);
        const matchedVariant = product?.variants.find(
          (v) =>
            v.officialName === l.assetName ||
            l.assetId.endsWith(`-${v.id}`),
        );

        return {
          id: l.id,
          selectionKey: CATALOG_SELECTION_KEY,
          catalogSelection: {
            assetId: l.assetId,
            assetName: l.assetName,
            category: l.category,
            catalogProductId: l.catalogProductId,
            catalogVariantId: matchedVariant?.id,
            provider: matchedVariant?.provider,
            isin: matchedVariant?.isin,
            ticker: matchedVariant?.ticker,
            ter: l.ter ?? matchedVariant?.ter,
            taxTreatment:
              l.taxTreatment ??
              matchedVariant?.taxTreatment ??
              CATEGORY_METADATA[l.category].defaultTaxTreatment,
          },
          customName: '',
          customCategory: l.category,
          customReturnText: '',
          amountText: String(l.amountEur),
          percentText: percentStr,
        };
      }

      return {
        id: l.id,
        selectionKey: CUSTOM_SELECTION_KEY,
        customName: l.assetName,
        customCategory: l.category,
        customReturnText:
          l.customAnnualReturnPct !== undefined
            ? String(l.customAnnualReturnPct)
            : '',
        amountText: String(l.amountEur),
        percentText: percentStr,
      };
    };

    const mapCashToDraft = (ref?: CashAccountRef): DraftCashAccount => {
      if (!ref || ref.accountId === SALARY_CASH_ID) {
        return {
          selectionKey: SALARY_CASH_ID,
          customName: '',
          customReturnText: '2.5',
        };
      }
      const exists = cashHoldings.some((h) => h.id === ref.accountId);
      if (exists) {
        return {
          selectionKey: ref.accountId,
          customName: '',
          customReturnText: '2.5',
        };
      }
      return {
        selectionKey:
          ref.category === 'remunerated_account'
            ? '__new_rem__'
            : '__new_non_rem__',
        customName: ref.accountName,
        customReturnText:
          ref.customAnnualReturnPct !== undefined
            ? String(ref.customAnnualReturnPct)
            : '2.5',
      };
    };

    const rawSources = getTransferSourceLines(op);
    const totalDestEur = op.lines.reduce((s, l) => s + l.amountEur, 0);

    const mappedSources: DraftLine[] =
      rawSources.length > 0
        ? rawSources.map((srcLine) => {
            const metricSrc = transferMetric?.sources.find(
              (s) => s.assetId === srcLine.assetId,
            );
            const fallbackAmount =
              srcLine.amountEur > 0
                ? srcLine.amountEur
                : rawSources.length === 1 && totalDestEur > 0
                  ? totalDestEur
                  : (metricSrc?.amountEur ?? 0);
            const fallbackPct =
              srcLine.percent !== undefined
                ? String(srcLine.percent)
                : metricSrc
                  ? String(roundTo2(metricSrc.percent))
                  : '20';

            return mapLineToDraft(
              { ...srcLine, amountEur: fallbackAmount },
              fallbackPct,
            );
          })
        : [buildDefaultSourceLine('20', '10000')];

    const mappedDestLines: DraftLine[] =
      op.lines.length > 0
        ? op.lines.map((l) => {
            const metricDst = transferMetric?.destinations.find(
              (d) => d.assetId === l.assetId,
            );
            const fallbackPct =
              l.percent !== undefined
                ? String(l.percent)
                : totalDestEur > 0
                  ? String(roundTo2((l.amountEur / totalDestEur) * 100))
                  : metricDst
                    ? String(roundTo2(metricDst.percent))
                    : String(roundTo2(100 / op.lines.length));
            const fallbackAmt =
              l.amountEur > 0 ? l.amountEur : (metricDst?.amountEur ?? 0);
            return mapLineToDraft(
              { ...l, amountEur: fallbackAmt },
              fallbackPct,
            );
          })
        : [buildDefaultLine()];

    const inferredTaxOverride: OperationTaxOverride =
      op.taxOverride ??
      (op.applyTaxes === undefined
        ? 'auto'
        : op.applyTaxes
          ? 'taxable'
          : 'exempt');

    const inferredSellMode: SellAllocationMode =
      op.sellAllocationMode ??
      (op.kind === 'sell' && op.lines.length === 0 ? 'proportional' : 'custom');

    const inferredTotalText = String(
      op.totalAmountEur ??
        (op.lines.reduce((s, l) => s + l.amountEur, 0) ||
          Math.round(cashflowTotals.monthlyExpensesEur) ||
          1500),
    );

    const exactStartDate =
      op.start.mode === 'exact' && op.start.exactDate
        ? op.start.exactDate
        : (resolved?.startDate ?? todayKey);

    const endIsNextOp = op.end?.mode === 'next_operation';
    const exactEndDate =
      op.end?.mode === 'exact' && op.end.exactDate
        ? op.end.exactDate
        : (resolved?.endDate ?? addMonthsToDateKey(exactStartDate, 120));

    setFormError(null);
    setCatalogPicker(null);
    setEditor({
      mode: 'edit',
      operationId: op.id,
      name: op.name,
      frequency: op.frequency,
      kind: op.kind,
      startMode: 'exact',
      startExactDate: exactStartDate,
      startRelativeYears: '0',
      endMode: endIsNextOp ? 'next_operation' : 'exact',
      endExactDate: exactEndDate,
      endRelativeYears: '10',
      adjustForInflation: op.adjustForInflation,
      taxOverride: inferredTaxOverride,
      taxMode: op.taxMode ?? 'spain_brackets',
      customTaxRateText: String(
        op.customTaxRatePct ?? DEFAULT_CUSTOM_TAX_RATE_PCT,
      ),
      sellAllocationMode: inferredSellMode,
      amountBasis: op.amountBasis ?? 'net',
      totalAmountText: inferredTotalText,
      transferSourceMode,
      transferDestMode,
      sourceLines: mappedSources,
      lines: mappedDestLines,
      cashAccount: mapCashToDraft(op.cashAccount),
      expenseAmountText: String(op.expenseAmountEur ?? 500),
      notes: op.notes ?? '',
    });
  };

  const previewStartDate = useMemo(() => {
    if (!editor) return todayKey;
    if (editor.startMode === 'exact') {
      return isValidDateKey(editor.startExactDate)
        ? editor.startExactDate
        : todayKey;
    }
    if (editor.startMode === 'relative_years') {
      const yrs = Math.min(
        MAX_HORIZON_YEARS,
        parsePositiveNumber(editor.startRelativeYears),
      );
      return addMonthsToDateKey(todayKey, Math.round(yrs * 12));
    }
    return resolveLastOperationAnchorDate();
  }, [editor, operations, resolvedOperations, todayKey]);

  const previewEndDate = useMemo(() => {
    if (!editor || editor.frequency === 'once') return null;
    if (editor.endMode === 'next_operation') return null;
    if (editor.endMode === 'exact') {
      return isValidDateKey(editor.endExactDate)
        ? editor.endExactDate
        : addMonthsToDateKey(previewStartDate, 120);
    }
    const yrs = Math.min(
      MAX_HORIZON_YEARS,
      parsePositiveNumber(editor.endRelativeYears),
    );
    return addMonthsToDateKey(todayKey, Math.round(yrs * 12));
  }, [editor, previewStartDate, todayKey]);

  // Saldos proyectados en la fecha exacta del traspaso (usando foto pre-traspaso al editar)
  const estimatedBalancesAtTransferDate = useMemo<
    Readonly<Record<string, number>>
  >(() => {
    if (!editor || editor.kind !== 'transfer') return {};
    if (
      editor.mode === 'edit' &&
      editor.operationId &&
      preTransferBalancesByOpId[editor.operationId] &&
      resolvedOperations[editor.operationId]?.startDate === previewStartDate
    ) {
      return preTransferBalancesByOpId[editor.operationId];
    }
    return estimateAssetBalancesAtDate(
      projectedBalancesTimeline,
      previewStartDate,
    );
  }, [
    editor,
    preTransferBalancesByOpId,
    previewStartDate,
    projectedBalancesTimeline,
    resolvedOperations,
  ]);

  // Estimación en vivo de importes y porcentajes (con switches independientes en Orígenes y Destinos)
  const transferPreview = useMemo(() => {
    if (!editor || editor.kind !== 'transfer') return null;

    const isSourcePct = editor.transferSourceMode === 'percent';
    const isDestPct = editor.transferDestMode === 'percent';

    const sourceRows = editor.sourceLines.map((line) => {
      const projectedBalanceEur =
        estimatedBalancesAtTransferDate[line.selectionKey] ?? 0;
      const pctInput = Math.min(100, parsePositiveNumber(line.percentText));
      const eurInput = parsePositiveNumber(line.amountText);

      const estimatedEur = isSourcePct
        ? roundTo2(projectedBalanceEur * (pctInput / 100))
        : eurInput;
      const estimatedPct = isSourcePct
        ? pctInput
        : projectedBalanceEur > 0
          ? roundTo2((eurInput / projectedBalanceEur) * 100)
          : null;

      return {
        id: line.id,
        projectedBalanceEur,
        estimatedEur,
        estimatedPct,
        exceedsBalance:
          !isSourcePct &&
          projectedBalanceEur > 0 &&
          eurInput > projectedBalanceEur + 0.01,
      };
    });

    const totalSourceEur = roundTo2(
      sourceRows.reduce((sum, r) => sum + r.estimatedEur, 0),
    );

    const destPercentSum = roundTo2(
      editor.lines.reduce(
        (sum, l) => sum + parsePositiveNumber(l.percentText),
        0,
      ),
    );
    const destEurSum = roundTo2(
      editor.lines.reduce(
        (sum, l) => sum + parsePositiveNumber(l.amountText),
        0,
      ),
    );

    const destRows = editor.lines.map((line) => {
      const pctInput = parsePositiveNumber(line.percentText);
      const eurInput = parsePositiveNumber(line.amountText);
      const sharePct = isDestPct
        ? pctInput
        : destEurSum > 0
          ? roundTo2((eurInput / destEurSum) * 100)
          : 0;
      const estimatedEur = isDestPct
        ? roundTo2(totalSourceEur * (pctInput / 100))
        : isSourcePct
          ? roundTo2(totalSourceEur * (sharePct / 100))
          : eurInput;

      return {
        id: line.id,
        estimatedEur,
        sharePct,
      };
    });

    return {
      sourceById: new Map(sourceRows.map((r) => [r.id, r])),
      destById: new Map(destRows.map((r) => [r.id, r])),
      totalSourceEur,
      destPercentSum,
      destEurSum,
      isPercentSumValid: Math.abs(destPercentSum - 100) <= 0.1,
      eurDiff: roundTo2(totalSourceEur - destEurSum),
      requiresExactEurMatch: !isSourcePct && !isDestPct,
    };
  }, [editor, estimatedBalancesAtTransferDate]);

  const handleSelectGanttBlock = (opId: string) => {
    ignoreScrollUntilRef.current = Date.now() + 700;
    setExpandedOpId(opId);
    const targetRow = detailRowRefs.current[opId];
    if (!targetRow) return;

    if (isDesktop) {
      targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const styles = getComputedStyle(targetRow);
    const headerHeight =
      parseFloat(styles.getPropertyValue('--sticky-header-height')) || 0;
    const chartHeight =
      parseFloat(styles.getPropertyValue('--sticky-chart-height')) || 0;
    const desiredTop =
      targetRow.getBoundingClientRect().top +
      window.scrollY -
      headerHeight -
      chartHeight -
      14;

    window.scrollTo({
      top: Math.max(0, desiredTop),
      behavior: 'smooth',
    });
  };

  const handleFrequencyChange = (freq: OperationFrequency) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev) return null;
      const nextKind: OperationKind =
        freq !== 'once' && prev.kind === 'transfer' ? 'buy' : prev.kind;
      return {
        ...prev,
        frequency: freq,
        kind: nextKind,
      };
    });
  };

  const handleKindChange = (kind: OperationKind) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev) return null;
      if (kind === 'transfer') {
        const nextSources =
          prev.sourceLines.length > 0
            ? prev.sourceLines
            : [buildDefaultSourceLine('20', '10000')];
        const nextDests =
          prev.lines.length > 0
            ? prev.lines.map((l, idx) => ({
                ...l,
                percentText:
                  prev.lines.length === 1
                    ? '100'
                    : l.percentText ||
                      String(roundTo2(100 / prev.lines.length)),
                amountText: idx === 0 && !l.amountText ? '10000' : l.amountText,
              }))
            : [buildDefaultLine('10000', '100')];
        return {
          ...prev,
          kind,
          taxOverride: 'auto',
          adjustForInflation: false,
          sourceLines: nextSources,
          lines: nextDests,
        };
      }
      return {
        ...prev,
        kind,
        taxOverride: 'auto',
      };
    });
  };

  const handleSwitchTransferSourceMode = (nextMode: TransferValueMode) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.transferSourceMode === nextMode) return prev;

      if (nextMode === 'eur') {
        const convertedSources = prev.sourceLines.map((line) => {
          const bal = estimatedBalancesAtTransferDate[line.selectionKey] ?? 0;
          const pct = Math.min(100, parsePositiveNumber(line.percentText));
          const eur =
            bal > 0
              ? roundTo2(bal * (pct / 100))
              : parsePositiveNumber(line.amountText);
          return {
            ...line,
            amountText: String(eur > 0 ? eur : 1000),
          };
        });
        return {
          ...prev,
          transferSourceMode: 'eur',
          sourceLines: convertedSources,
        };
      }

      const convertedSources = prev.sourceLines.map((line) => {
        const bal = estimatedBalancesAtTransferDate[line.selectionKey] ?? 0;
        const eur = parsePositiveNumber(line.amountText);
        const pct =
          bal > 0
            ? Math.min(100, roundTo2((eur / bal) * 100))
            : Math.min(100, parsePositiveNumber(line.percentText) || 20);
        return {
          ...line,
          percentText: String(pct),
        };
      });

      return {
        ...prev,
        transferSourceMode: 'percent',
        adjustForInflation: false,
        sourceLines: convertedSources,
      };
    });
  };

  const handleSwitchTransferDestMode = (nextMode: TransferValueMode) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.transferDestMode === nextMode) return prev;

      // Calcula el bote actual de orígenes para pre-rellenar al cambiar Destinos entre % y €
      const potEur = roundTo2(
        prev.sourceLines.reduce((sum, sLine) => {
          if (prev.transferSourceMode === 'eur') {
            return sum + parsePositiveNumber(sLine.amountText);
          }
          const bal = estimatedBalancesAtTransferDate[sLine.selectionKey] ?? 0;
          const pct = Math.min(100, parsePositiveNumber(sLine.percentText));
          return sum + bal * (pct / 100);
        }, 0),
      );

      if (nextMode === 'eur') {
        const destPctSum = prev.lines.reduce(
          (sum, l) => sum + parsePositiveNumber(l.percentText),
          0,
        );
        let allocated = 0;
        const convertedDests = prev.lines.map((line, idx) => {
          if (idx === prev.lines.length - 1 && potEur > 0) {
            return {
              ...line,
              amountText: String(roundTo2(Math.max(0, potEur - allocated))),
            };
          }
          const pct = parsePositiveNumber(line.percentText);
          const share =
            destPctSum > 0 ? pct / destPctSum : 1 / Math.max(1, prev.lines.length);
          const val = roundTo2(potEur * share);
          allocated += val;
          return {
            ...line,
            amountText: String(val),
          };
        });

        return {
          ...prev,
          transferDestMode: 'eur',
          lines: convertedDests,
        };
      }

      const totalDestEur = prev.lines.reduce(
        (sum, l) => sum + parsePositiveNumber(l.amountText),
        0,
      );
      let allocatedPct = 0;
      const convertedDests = prev.lines.map((line, idx) => {
        if (idx === prev.lines.length - 1) {
          return {
            ...line,
            percentText: String(roundTo2(Math.max(0, 100 - allocatedPct))),
          };
        }
        const eur = parsePositiveNumber(line.amountText);
        const pct =
          totalDestEur > 0
            ? roundTo2((eur / totalDestEur) * 100)
            : roundTo2(100 / Math.max(1, prev.lines.length));
        allocatedPct += pct;
        return {
          ...line,
          percentText: String(pct),
        };
      });

      return {
        ...prev,
        transferDestMode: 'percent',
        lines: convertedDests,
      };
    });
  };

  const handleSourceLineUpdate = (lineId: string, patch: Partial<DraftLine>) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        sourceLines: prev.sourceLines.map((l) =>
          l.id === lineId ? { ...l, ...patch } : l,
        ),
      };
    });
  };

  const handleAddSourceLine = () => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev) return null;
      const used = new Set(prev.sourceLines.map((s) => s.selectionKey));
      return {
        ...prev,
        sourceLines: [
          ...prev.sourceLines,
          buildDefaultSourceLine('20', '5000', used),
        ],
      };
    });
  };

  const handleRemoveSourceLine = (lineId: string) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.sourceLines.length <= 1) return prev;
      return {
        ...prev,
        sourceLines: prev.sourceLines.filter((l) => l.id !== lineId),
      };
    });
  };

  const handleLineUpdate = (lineId: string, patch: Partial<DraftLine>) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        lines: prev.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
      };
    });
  };

  const handleLineSelectionChange = (line: DraftLine, nextKey: string) => {
    if (nextKey === CATALOG_SELECTION_KEY) {
      handleLineUpdate(line.id, { selectionKey: CATALOG_SELECTION_KEY });
      setCatalogPicker({
        lineId: line.id,
        initialCategory:
          line.catalogSelection?.category ?? line.customCategory ?? 'equity_funds',
        previousSelectionKey: line.selectionKey,
        removeLineOnCancel: false,
      });
      return;
    }

    handleLineUpdate(line.id, {
      selectionKey: nextKey,
      ...(nextKey !== CATALOG_SELECTION_KEY ? { catalogSelection: undefined } : {}),
    });
  };

  const computeRemainingDestPercent = (lines: readonly DraftLine[]): string => {
    const used = lines.reduce(
      (sum, l) => sum + parsePositiveNumber(l.percentText),
      0,
    );
    const rem = roundTo2(Math.max(0, 100 - used));
    return String(rem > 0 ? rem : 0);
  };

  const handleAddLine = () => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev) return null;
      const remPct = computeRemainingDestPercent(prev.lines);
      const usedIds = new Set(prev.lines.map((l) => l.selectionKey));
      const nextHolding =
        investmentHoldings.find((h) => !usedIds.has(h.id)) ??
        state.holdings.find((h) => !usedIds.has(h.id));
      return {
        ...prev,
        lines: [
          ...prev.lines,
          buildDefaultLine('100', remPct, nextHolding?.id),
        ],
      };
    });
  };

  const handleAddCatalogLine = () => {
    setFormError(null);
    const remPct = editor ? computeRemainingDestPercent(editor.lines) : '0';
    const newLine: DraftLine = {
      id: createId('line'),
      selectionKey: CATALOG_SELECTION_KEY,
      customName: '',
      customCategory: 'equity_funds',
      customReturnText: '',
      amountText: '100',
      percentText: remPct,
    };
    setEditor((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        lines: [...prev.lines, newLine],
      };
    });
    setCatalogPicker({
      lineId: newLine.id,
      initialCategory: 'equity_funds',
      previousSelectionKey: CUSTOM_SELECTION_KEY,
      removeLineOnCancel: true,
    });
  };

  const handleAddCustomLine = () => {
    setFormError(null);
    const remPct = editor ? computeRemainingDestPercent(editor.lines) : '0';
    const newLine: DraftLine = {
      id: createId('line'),
      selectionKey: CUSTOM_SELECTION_KEY,
      customName: '',
      customCategory: 'equity_funds',
      customReturnText: '',
      amountText: '100',
      percentText: remPct,
    };
    setEditor((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        lines: [...prev.lines, newLine],
      };
    });
  };

  const handleRemoveLine = (lineId: string) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.lines.length <= 1) return prev;
      return {
        ...prev,
        lines: prev.lines.filter((l) => l.id !== lineId),
      };
    });
  };

  const handleNormalizeDestPercentsTo100 = () => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.lines.length === 0) return prev;
      const sum = prev.lines.reduce(
        (acc, l) => acc + parsePositiveNumber(l.percentText),
        0,
      );
      if (sum <= 0) {
        const equal = roundTo2(100 / prev.lines.length);
        return {
          ...prev,
          lines: prev.lines.map((l, idx) => ({
            ...l,
            percentText:
              idx === prev.lines.length - 1
                ? String(roundTo2(100 - equal * (prev.lines.length - 1)))
                : String(equal),
          })),
        };
      }

      let allocated = 0;
      const nextLines = prev.lines.map((l, idx) => {
        if (idx === prev.lines.length - 1) {
          return {
            ...l,
            percentText: String(roundTo2(Math.max(0, 100 - allocated))),
          };
        }
        const scaled = roundTo2((parsePositiveNumber(l.percentText) / sum) * 100);
        allocated += scaled;
        return { ...l, percentText: String(scaled) };
      });
      return { ...prev, lines: nextLines };
    });
  };

  const handleMatchDestEurToSources = () => {
    setFormError(null);
    const totalSrc = transferPreview?.totalSourceEur ?? 0;
    if (totalSrc <= 0) return;

    setEditor((prev) => {
      if (!prev || prev.lines.length === 0) return prev;
      const curDestSum = prev.lines.reduce(
        (sum, l) => sum + parsePositiveNumber(l.amountText),
        0,
      );

      let allocated = 0;
      const nextLines = prev.lines.map((l, idx) => {
        if (idx === prev.lines.length - 1) {
          return {
            ...l,
            amountText: String(roundTo2(Math.max(0, totalSrc - allocated))),
          };
        }
        const ratio =
          curDestSum > 0
            ? parsePositiveNumber(l.amountText) / curDestSum
            : 1 / prev.lines.length;
        const val = roundTo2(totalSrc * ratio);
        allocated += val;
        return { ...l, amountText: String(val) };
      });
      return { ...prev, lines: nextLines };
    });
  };

  const handleCatalogVariantPicked = (
    product: CatalogProduct,
    variant: CatalogProviderVariant,
  ) => {
    if (!catalogPicker) return;
    const targetLineId = catalogPicker.lineId;

    const matchingHolding = state.holdings.find(
      (h) =>
        h.catalogProductId === product.id &&
        (h.catalogVariantId === variant.id ||
          h.name.toLowerCase() === variant.officialName.toLowerCase()),
    );

    if (matchingHolding) {
      handleLineUpdate(targetLineId, {
        selectionKey: matchingHolding.id,
        catalogSelection: undefined,
      });
      setCatalogPicker(null);
      return;
    }

    handleLineUpdate(targetLineId, {
      selectionKey: CATALOG_SELECTION_KEY,
      catalogSelection: {
        assetId: `sim-cat-${product.id}-${variant.id}`,
        assetName: variant.officialName,
        category: product.category,
        catalogProductId: product.id,
        catalogVariantId: variant.id,
        provider: variant.provider,
        isin: variant.isin,
        ticker: variant.ticker,
        ter: variant.ter,
        taxTreatment: variant.taxTreatment,
      },
    });
    setCatalogPicker(null);
  };

  const handleCatalogSwitchToCustom = (
    targetCategory: AssetCategoryId,
    prefillProductName = '',
  ) => {
    if (!catalogPicker) return;
    handleLineUpdate(catalogPicker.lineId, {
      selectionKey: CUSTOM_SELECTION_KEY,
      catalogSelection: undefined,
      customCategory: targetCategory,
      customName: prefillProductName,
    });
    setCatalogPicker(null);
  };

  const handleCatalogPickerCancel = () => {
    if (!catalogPicker) return;
    const target = catalogPicker;
    setCatalogPicker(null);

    setEditor((prev) => {
      if (!prev) return null;
      const targetLine = prev.lines.find((l) => l.id === target.lineId);
      if (!targetLine || targetLine.catalogSelection) return prev;

      if (target.removeLineOnCancel && prev.lines.length > 1) {
        return {
          ...prev,
          lines: prev.lines.filter((l) => l.id !== target.lineId),
        };
      }

      const fallbackKey =
        target.previousSelectionKey &&
        target.previousSelectionKey !== CATALOG_SELECTION_KEY
          ? target.previousSelectionKey
          : (state.holdings[0]?.id ?? CUSTOM_SELECTION_KEY);

      return {
        ...prev,
        lines: prev.lines.map((l) =>
          l.id === target.lineId ? { ...l, selectionKey: fallbackKey } : l,
        ),
      };
    });
  };

  const resolveDraftLineToDomain = (
    draft: DraftLine,
    options?: { readonly transferMode?: TransferValueMode },
  ): OperationAssetLine => {
    const isTransferPct = options?.transferMode === 'percent';
    const amountEur = isTransferPct ? 0 : parsePositiveNumber(draft.amountText);
    const percent = isTransferPct
      ? Math.min(100, parsePositiveNumber(draft.percentText))
      : undefined;

    if (draft.selectionKey === SALARY_CASH_ID) {
      return {
        id: draft.id,
        assetId: SALARY_CASH_ID,
        assetName: SALARY_CASH_NAME,
        category: 'non_remunerated_account',
        taxTreatment: 'exento_o_na',
        amountEur,
        ...(percent !== undefined ? { percent } : {}),
      };
    }

    const existing = state.holdings.find((h) => h.id === draft.selectionKey);
    if (existing) {
      return {
        id: draft.id,
        assetId: existing.id,
        assetName: existing.name,
        category: existing.category,
        taxTreatment: existing.taxTreatment,
        ...(existing.catalogProductId
          ? { catalogProductId: existing.catalogProductId }
          : {}),
        amountEur,
        ...(percent !== undefined ? { percent } : {}),
        ...(typeof existing.expectedAnnualReturnPct === 'number'
          ? { customAnnualReturnPct: existing.expectedAnnualReturnPct }
          : {}),
        ...(typeof existing.ter === 'number' ? { ter: existing.ter } : {}),
      };
    }

    const existingPlanned = plannedSimAssets.find(
      (a) => a.assetId === draft.selectionKey,
    );
    if (existingPlanned) {
      return {
        ...existingPlanned,
        id: draft.id,
        amountEur,
        ...(percent !== undefined ? { percent } : { percent: undefined }),
      };
    }

    if (
      draft.selectionKey === CATALOG_SELECTION_KEY &&
      draft.catalogSelection
    ) {
      const c = draft.catalogSelection;
      return {
        id: draft.id,
        assetId: c.assetId,
        assetName: c.assetName,
        category: c.category,
        catalogProductId: c.catalogProductId,
        taxTreatment: c.taxTreatment,
        amountEur,
        ...(percent !== undefined ? { percent } : {}),
        ...(c.ter !== undefined ? { ter: c.ter } : {}),
      };
    }

    const customReturn = parseOptionalNumber(draft.customReturnText);
    const catMeta = CATEGORY_METADATA[draft.customCategory];
    const cleanName = draft.customName.trim() || `Nuevo ${catMeta.shortLabel}`;
    return {
      id: draft.id,
      assetId: `sim-asset-${draft.customCategory}-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      assetName: cleanName,
      category: draft.customCategory,
      taxTreatment: catMeta.defaultTaxTreatment,
      amountEur,
      ...(percent !== undefined ? { percent } : {}),
      ...(customReturn !== undefined
        ? { customAnnualReturnPct: customReturn }
        : {}),
    };
  };

  const resolveDraftCashAccount = (draft: DraftCashAccount): CashAccountRef => {
    if (draft.selectionKey === SALARY_CASH_ID) {
      return {
        accountId: SALARY_CASH_ID,
        accountName: SALARY_CASH_NAME,
        category: 'non_remunerated_account',
      };
    }

    const existing = cashHoldings.find((h) => h.id === draft.selectionKey);
    if (existing) {
      return {
        accountId: existing.id,
        accountName: existing.name,
        category:
          existing.category === 'remunerated_account'
            ? 'remunerated_account'
            : 'non_remunerated_account',
        ...(existing.catalogProductId
          ? { catalogProductId: existing.catalogProductId }
          : {}),
        ...(typeof existing.expectedAnnualReturnPct === 'number'
          ? { customAnnualReturnPct: existing.expectedAnnualReturnPct }
          : {}),
      };
    }

    const isRem = draft.selectionKey === '__new_rem__';
    const accName =
      draft.customName.trim() ||
      (isRem ? 'Cuenta Remunerada Nueva' : 'Cuenta Corriente Nueva');
    const tae = isRem ? parseOptionalNumber(draft.customReturnText) : undefined;

    return {
      accountId: `sim-cash-${accName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      accountName: accName,
      category: isRem ? 'remunerated_account' : 'non_remunerated_account',
      ...(tae !== undefined ? { customAnnualReturnPct: tae } : {}),
    };
  };

  // Autodetección fiscal en vivo dentro del modal (soporta multi-origen)
  const editorAutoTax = useMemo(() => {
    if (!editor || (editor.kind !== 'sell' && editor.kind !== 'transfer')) {
      return null;
    }

    const resolveDraftTaxMeta = (l: DraftLine) => {
      if (l.selectionKey === SALARY_CASH_ID) {
        return {
          category: 'non_remunerated_account' as const,
          taxTreatment: 'exento_o_na' as const,
        };
      }
      const h = state.holdings.find((x) => x.id === l.selectionKey);
      if (h) return { category: h.category, taxTreatment: h.taxTreatment };
      const planned = plannedSimAssets.find((a) => a.assetId === l.selectionKey);
      if (planned) {
        return {
          category: planned.category,
          taxTreatment: planned.taxTreatment,
        };
      }
      if (l.selectionKey === CATALOG_SELECTION_KEY && l.catalogSelection) {
        return {
          category: l.catalogSelection.category,
          taxTreatment: l.catalogSelection.taxTreatment,
        };
      }
      return {
        category: l.customCategory,
        taxTreatment: CATEGORY_METADATA[l.customCategory].defaultTaxTreatment,
      };
    };

    const sourceAssets =
      editor.kind === 'transfer'
        ? editor.sourceLines.map(resolveDraftTaxMeta)
        : undefined;

    const targetAssets =
      editor.kind === 'sell' && editor.sellAllocationMode === 'proportional'
        ? investmentHoldings.map((h) => ({
            category: h.category,
            taxTreatment: h.taxTreatment,
          }))
        : editor.lines.map(resolveDraftTaxMeta);

    return detectOperationTaxability({
      kind: editor.kind,
      taxDef: activeTaxDef,
      sourceAssets,
      targetAssets,
    });
  }, [
    activeTaxDef,
    editor,
    investmentHoldings,
    plannedSimAssets,
    state.holdings,
  ]);

  const editorEffectivePaysTax = useMemo(() => {
    if (!editor) return false;
    if (editor.taxOverride === 'exempt') return false;
    if (editor.taxOverride === 'taxable') return true;
    return editorAutoTax?.taxable ?? false;
  }, [editor, editorAutoTax]);

  const handleSaveEditor = () => {
    if (!editor) return;
    setFormError(null);

    if (!isValidDateKey(previewStartDate)) {
      setFormError('Introduce una fecha de inicio válida.');
      return;
    }

    const startSpec: OperationDateSpec = {
      mode: 'exact',
      exactDate: previewStartDate,
    };

    let endSpec: OperationDateSpec | undefined;
    if (editor.frequency !== 'once') {
      if (editor.endMode === 'next_operation') {
        endSpec = { mode: 'next_operation' };
      } else {
        if (!previewEndDate || !isValidDateKey(previewEndDate)) {
          setFormError('Introduce una fecha de fin válida.');
          return;
        }
        if (previewEndDate < previewStartDate) {
          setFormError(
            'La fecha de fin no puede ser anterior a la fecha de inicio.',
          );
          return;
        }
        endSpec = { mode: 'exact', exactDate: previewEndDate };
      }
    }

    const isProportionalSell =
      editor.kind === 'sell' && editor.sellAllocationMode === 'proportional';
    const isTransfer = editor.kind === 'transfer';
    const sourceMode = editor.transferSourceMode;
    const destMode = editor.transferDestMode;

    if (editor.kind !== 'expense' && !isProportionalSell) {
      const hasIncompleteCatalogLine = editor.lines.some(
        (l) =>
          l.selectionKey === CATALOG_SELECTION_KEY && !l.catalogSelection,
      );
      if (hasIncompleteCatalogLine) {
        setFormError(
          'Elige un activo del catálogo o cambia la línea a Activo personalizado.',
        );
        return;
      }
    }

    let domainSourceAssets: OperationAssetLine[] | undefined;
    let domainLines: OperationAssetLine[] = [];

    if (isTransfer) {
      domainSourceAssets = editor.sourceLines
        .map((s) => resolveDraftLineToDomain(s, { transferMode: sourceMode }))
        .filter((s) =>
          sourceMode === 'percent' ? (s.percent ?? 0) > 0 : s.amountEur > 0,
        );

      domainLines = editor.lines
        .map((l) => resolveDraftLineToDomain(l, { transferMode: destMode }))
        .filter((l) =>
          destMode === 'percent' ? (l.percent ?? 0) > 0 : l.amountEur > 0,
        );

      if (domainSourceAssets.length === 0) {
        setFormError(
          sourceMode === 'percent'
            ? 'Añade al menos un origen con un porcentaje mayor que 0%.'
            : 'Añade al menos un origen con un importe mayor que 0 €.',
        );
        return;
      }

      if (domainLines.length === 0) {
        setFormError(
          destMode === 'percent'
            ? 'Añade al menos un destino con un porcentaje mayor que 0%.'
            : 'Añade al menos un destino con un importe mayor que 0 €.',
        );
        return;
      }

      if (sourceMode === 'percent') {
        const pctByAsset = new Map<string, number>();
        for (const src of domainSourceAssets) {
          const nextPct = (pctByAsset.get(src.assetId) ?? 0) + (src.percent ?? 0);
          if (nextPct > 100.01) {
            setFormError(
              `No puedes retirar más del 100% de "${src.assetName}" (actual: ${roundTo2(nextPct)}%).`,
            );
            return;
          }
          pctByAsset.set(src.assetId, nextPct);
        }
      }

      if (destMode === 'percent') {
        const destSum = roundTo2(
          domainLines.reduce((sum, l) => sum + (l.percent ?? 0), 0),
        );
        if (Math.abs(destSum - 100) > 0.1) {
          setFormError(
            `Los porcentajes de destino deben sumar 100% (actualmente suman ${destSum.toLocaleString('es-ES')}%).`,
          );
          return;
        }
      }

      if (sourceMode === 'eur' && destMode === 'eur') {
        const srcSumEur = roundTo2(
          domainSourceAssets.reduce((sum, s) => sum + s.amountEur, 0),
        );
        const destSumEur = roundTo2(
          domainLines.reduce((sum, l) => sum + l.amountEur, 0),
        );
        if (Math.abs(srcSumEur - destSumEur) > 0.05) {
          setFormError(
            `Los euros de origen (${formatEur(srcSumEur, false)}) y destino (${formatEur(destSumEur, false)}) deben coincidir.`,
          );
          return;
        }
      }
    } else if (editor.kind !== 'expense' && !isProportionalSell) {
      domainLines = editor.lines
        .map((l) => resolveDraftLineToDomain(l))
        .filter((l) => l.amountEur > 0);
    }

    const proportionalTotalAmt = isProportionalSell
      ? parsePositiveNumber(editor.totalAmountText)
      : undefined;

    const expenseAmt =
      editor.kind === 'expense'
        ? parsePositiveNumber(editor.expenseAmountText)
        : undefined;

    if (editor.kind === 'expense' && (!expenseAmt || expenseAmt <= 0)) {
      setFormError('Introduce un importe de gasto mayor que 0 €.');
      return;
    }

    if (
      isProportionalSell &&
      (!proportionalTotalAmt || proportionalTotalAmt <= 0)
    ) {
      setFormError('Introduce un importe total a retirar mayor que 0 €.');
      return;
    }

    if (
      editor.kind !== 'expense' &&
      !isProportionalSell &&
      !isTransfer &&
      domainLines.length === 0
    ) {
      setFormError('Añade al menos un activo con un importe mayor que 0 €.');
      return;
    }

    const needsCashAccount =
      editor.kind === 'sell' ||
      editor.kind === 'expense' ||
      (editor.kind === 'buy' && editor.frequency === 'once');

    const supportsTax = editor.kind === 'sell' || isTransfer;
    const parsedCustomTax = Math.min(
      100,
      parsePositiveNumber(editor.customTaxRateText),
    );

    const defaultTitle = `${KIND_META[editor.kind].label} ${FREQUENCY_LABELS[editor.frequency].toLowerCase()}`;
    const builtOp: FutureOperation = {
      id: editor.operationId ?? createId('op'),
      name: editor.name.trim() || defaultTitle,
      frequency: editor.frequency,
      kind: editor.kind,
      start: startSpec,
      ...(endSpec ? { end: endSpec } : {}),
      adjustForInflation:
        isTransfer && sourceMode === 'percent'
          ? false
          : editor.adjustForInflation,
      ...(supportsTax
        ? {
            taxOverride: editor.taxOverride,
            ...(editorEffectivePaysTax
              ? {
                  taxMode: editor.taxMode,
                  ...(editor.taxMode === 'custom_flat'
                    ? { customTaxRatePct: parsedCustomTax }
                    : {}),
                }
              : {}),
          }
        : {}),
      ...(editor.kind === 'sell'
        ? {
            sellAllocationMode: editor.sellAllocationMode,
            amountBasis: editor.amountBasis,
            ...(isProportionalSell && proportionalTotalAmt !== undefined
              ? { totalAmountEur: proportionalTotalAmt }
              : {}),
          }
        : {}),
      ...(isTransfer
        ? {
            transferValueMode: sourceMode,
            transferSourceMode: sourceMode,
            transferDestMode: destMode,
          }
        : {}),
      lines: domainLines,
      ...(isTransfer && domainSourceAssets && domainSourceAssets.length > 0
        ? {
            sourceAssets: domainSourceAssets,
            ...(domainSourceAssets.length === 1
              ? { sourceAsset: domainSourceAssets[0] }
              : {}),
          }
        : {}),
      ...(needsCashAccount
        ? { cashAccount: resolveDraftCashAccount(editor.cashAccount) }
        : {}),
      ...(expenseAmt !== undefined ? { expenseAmountEur: expenseAmt } : {}),
      ...(editor.notes.trim() ? { notes: editor.notes.trim() } : {}),
    };

    const candidateOps =
      editor.mode === 'create'
        ? [...operations, builtOp]
        : operations.map((op) => (op.id === builtOp.id ? builtOp : op));

    if (builtOp.kind === 'buy' && builtOp.frequency !== 'once') {
      const budgetCheck = validatePeriodicBuyBudget(
        candidateOps,
        simulationPlan.cashflow,
        todayKey,
        effectiveHorizonYears,
      );
      if (!budgetCheck.ok) {
        setFormError(
          `Las compras periódicas simultáneas (${formatEur(budgetCheck.peakMonthlyBuyEur, false)}/mes) superan tu capacidad invertible de ${formatEur(budgetCheck.monthlyInvertibleEur, false)}/mes en ${formatEur(budgetCheck.excessEur, false)}/mes.`,
        );
        return;
      }
    }

    if (editor.mode === 'create') {
      addFutureOperation(builtOp);
      onNotify?.(`Operación "${builtOp.name}" añadida al plan.`, 'success');
    } else {
      updateFutureOperation(builtOp.id, builtOp);
      onNotify?.(`Operación "${builtOp.name}" actualizada.`, 'success');
    }

    setEditor(null);
  };

  const handleDeleteOp = (op: FutureOperation) => {
    const ok = window.confirm(`¿Eliminar la operación "${op.name}"?`);
    if (!ok) return;
    deleteFutureOperation(op.id);
    if (editor?.operationId === op.id) setEditor(null);
    if (expandedOpId === op.id) setExpandedOpId(null);
    onNotify?.(`Operación "${op.name}" eliminada.`, 'info');
  };

  const editorTotalEur = useMemo(() => {
    if (!editor) return 0;
    if (editor.kind === 'expense') {
      return parsePositiveNumber(editor.expenseAmountText);
    }
    if (editor.kind === 'sell' && editor.sellAllocationMode === 'proportional') {
      return parsePositiveNumber(editor.totalAmountText);
    }
    if (editor.kind === 'transfer') {
      return transferPreview?.totalSourceEur ?? 0;
    }
    return roundTo2(
      editor.lines.reduce(
        (sum, l) => sum + parsePositiveNumber(l.amountText),
        0,
      ),
    );
  }, [editor, transferPreview]);

  const isEditorPeriodicBuy =
    editor !== null && editor.kind === 'buy' && editor.frequency !== 'once';
  const editorMonthlyBuyEq =
    editor?.frequency === 'annual' ? editorTotalEur / 12 : editorTotalEur;

  // Ventana modal flotante centrada
  const editorModal =
    editor && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              editor.mode === 'create'
                ? 'Nueva operación futura'
                : 'Editar operación futura'
            }
            onClick={(e) => {
              if (e.target === e.currentTarget && catalogPicker === null) {
                setEditor(null);
                setFormError(null);
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-4"
          >
            <div className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/90 dark:bg-slate-900">
              {/* Cabecera del modal */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                    <CalendarClock className="h-4 w-4" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {editor.mode === 'create'
                      ? 'Nueva operación futura'
                      : 'Editar operación'}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditor(null);
                    setFormError(null);
                  }}
                  aria-label="Cerrar ventana"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Cuerpo deslizable del modal */}
              <div className="space-y-3 overflow-y-auto p-4">
                {/* 1. Frecuencia */}
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    Periodicidad
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['once', 'monthly', 'annual'] as const).map((freq) => (
                      <button
                        key={freq}
                        type="button"
                        onClick={() => handleFrequencyChange(freq)}
                        className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-all ${
                          editor.frequency === freq
                            ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {FREQUENCY_LABELS[freq]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Tipo de operación */}
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    Tipo de operación
                  </span>
                  <div
                    className={`grid gap-1.5 ${
                      editor.frequency === 'once'
                        ? 'grid-cols-4'
                        : 'grid-cols-3'
                    }`}
                  >
                    {(editor.frequency === 'once'
                      ? (['transfer', 'buy', 'sell', 'expense'] as const)
                      : (['buy', 'sell', 'expense'] as const)
                    ).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => handleKindChange(kind)}
                        className={`rounded-lg border px-1.5 py-1.5 text-xs font-semibold transition-all ${
                          editor.kind === kind
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {KIND_META[kind].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Nombre */}
                <div>
                  <label
                    htmlFor="op-name-input"
                    className="mb-1 block text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400"
                  >
                    Nombre (opcional)
                  </label>
                  <input
                    id="op-name-input"
                    type="text"
                    maxLength={60}
                    placeholder={
                      editor.kind === 'expense'
                        ? 'Ej: Compra coche, Hipoteca, Reforma...'
                        : editor.kind === 'sell'
                          ? 'Ej: Vivir de rentas, Retirada parcial...'
                          : editor.kind === 'transfer'
                            ? 'Ej: Escudo RF (20% ACWI → Bonos)...'
                            : 'Ej: Aporte mensual, Rebalanceo...'
                    }
                    value={editor.name}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, name: e.target.value } : null,
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>

                {/* 4. Fechas */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {/* Inicio */}
                  <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                        {editor.frequency === 'once'
                          ? 'Fecha exacta'
                          : 'Inicio (fecha exacta)'}
                      </span>
                      <span className="tabular-nums-pro text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                        {formatRelativeHint(previewStartDate, todayKey)}
                      </span>
                    </div>

                    {editor.mode === 'create' ? (
                      <>
                        <select
                          value={editor.startMode}
                          aria-label="Modo de fecha de inicio"
                          onChange={(e) =>
                            setEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    startMode: e.target.value as DateAnchorMode,
                                  }
                                : null,
                            )
                          }
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                          <option value="last_operation">
                            Última operación
                          </option>
                          <option value="relative_years">
                            Dentro de X años
                          </option>
                          <option value="exact">Fecha exacta</option>
                        </select>

                        {editor.startMode === 'relative_years' && (
                          <div className="relative">
                            <input
                              type="number"
                              min={0}
                              max={MAX_HORIZON_YEARS}
                              step={0.5}
                              value={editor.startRelativeYears}
                              aria-label="Años desde hoy para empezar"
                              onChange={(e) =>
                                setEditor((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        startRelativeYears: e.target.value,
                                      }
                                    : null,
                                )
                              }
                              className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-11 pl-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-slate-400">
                              años
                            </span>
                          </div>
                        )}

                        {editor.startMode === 'exact' ? (
                          <input
                            type="date"
                            value={editor.startExactDate}
                            aria-label="Fecha exacta de inicio"
                            onChange={(e) =>
                              setEditor((prev) =>
                                prev
                                  ? { ...prev, startExactDate: e.target.value }
                                  : null,
                              )
                            }
                            className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          />
                        ) : (
                          <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                            Se guardará:{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {formatDateFull(previewStartDate)}
                            </strong>
                          </p>
                        )}
                      </>
                    ) : (
                      <input
                        type="date"
                        value={editor.startExactDate}
                        aria-label="Fecha exacta de inicio"
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, startExactDate: e.target.value }
                              : null,
                          )
                        }
                        className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    )}
                  </div>

                  {/* Fin (solo mensual / anual) */}
                  {editor.frequency !== 'once' && (
                    <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                          Fin
                        </span>
                        <span className="tabular-nums-pro text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                          {editor.endMode === 'next_operation'
                            ? '∞ abierta'
                            : previewEndDate
                              ? formatRelativeHint(previewEndDate, todayKey)
                              : ''}
                        </span>
                      </div>

                      <select
                        value={editor.endMode}
                        aria-label="Modo de fecha de fin"
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  endMode: e.target.value as DateAnchorMode,
                                }
                              : null,
                          )
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        <option value="next_operation">
                          Próxima operación (∞)
                        </option>
                        {editor.mode === 'create' && (
                          <option value="relative_years">
                            Hasta dentro de X años
                          </option>
                        )}
                        <option value="exact">Fecha exacta</option>
                      </select>

                      {editor.endMode === 'next_operation' && (
                        <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                          Activa hasta <strong>∞</strong> (sin limitar tu
                          horizonte) hasta que añadas otra operación después.
                        </p>
                      )}

                      {editor.mode === 'create' &&
                        editor.endMode === 'relative_years' && (
                          <>
                            <div className="relative">
                              <input
                                type="number"
                                min={0}
                                max={MAX_HORIZON_YEARS}
                                step={0.5}
                                value={editor.endRelativeYears}
                                aria-label="Años desde hoy para finalizar"
                                onChange={(e) =>
                                  setEditor((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          endRelativeYears: e.target.value,
                                        }
                                      : null,
                                  )
                                }
                                className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-11 pl-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              />
                              <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-slate-400">
                                años
                              </span>
                            </div>
                            {previewEndDate && (
                              <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                                Se guardará:{' '}
                                <strong className="text-slate-700 dark:text-slate-200">
                                  {formatDateFull(previewEndDate)}
                                </strong>
                              </p>
                            )}
                          </>
                        )}

                      {editor.endMode === 'exact' && (
                        <input
                          type="date"
                          value={editor.endExactDate}
                          aria-label="Fecha exacta de fin"
                          onChange={(e) =>
                            setEditor((prev) =>
                              prev
                                ? { ...prev, endExactDate: e.target.value }
                                : null,
                            )
                          }
                          className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* 5. TRANSFERENCIA: Multi-origen con switch propio % | € */}
                {editor.kind === 'transfer' && transferPreview && (
                  <div className="space-y-2 rounded-xl border border-cyan-500/35 bg-cyan-500/6 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-cyan-700 uppercase dark:text-cyan-300">
                        Orígenes (multi-activo)
                      </span>

                      <div className="flex items-center gap-2">
                        <span className="tabular-nums-pro text-[11px] font-bold text-cyan-700 dark:text-cyan-200">
                          {editor.transferSourceMode === 'percent'
                            ? `≈ ${formatEur(transferPreview.totalSourceEur, privacyMode)}`
                            : formatEur(transferPreview.totalSourceEur, privacyMode)}
                        </span>

                        <div
                          role="group"
                          aria-label="Modo de importe en orígenes"
                          className="inline-flex rounded-lg border border-cyan-500/35 bg-white p-0.5 dark:bg-slate-900"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleSwitchTransferSourceMode('percent')
                            }
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                              editor.transferSourceMode === 'percent'
                                ? 'bg-cyan-600 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            %
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleSwitchTransferSourceMode('eur')
                            }
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                              editor.transferSourceMode === 'eur'
                                ? 'bg-cyan-600 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            €
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {editor.sourceLines.map((srcLine) => {
                        const info = transferPreview.sourceById.get(srcLine.id);
                        const isSrcPct = editor.transferSourceMode === 'percent';

                        return (
                          <div
                            key={srcLine.id}
                            className="space-y-1 rounded-lg border border-cyan-500/20 bg-white/85 p-2 dark:bg-slate-900/80"
                          >
                            <div className="flex items-center gap-1.5">
                              <select
                                value={srcLine.selectionKey}
                                aria-label="Seleccionar activo de origen"
                                onChange={(e) =>
                                  handleSourceLineUpdate(srcLine.id, {
                                    selectionKey: e.target.value,
                                  })
                                }
                                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                              >
                                <option value={SALARY_CASH_ID}>
                                  {SALARY_CASH_NAME}
                                </option>
                                {state.holdings.length > 0 && (
                                  <optgroup label="En tu cartera">
                                    {state.holdings.map((h) => (
                                      <option key={h.id} value={h.id}>
                                        {h.name} (
                                        {
                                          CATEGORY_METADATA[h.category]
                                            .shortLabel
                                        }
                                        )
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {plannedSimAssets.length > 0 && (
                                  <optgroup label="Planificados en otras operaciones">
                                    {plannedSimAssets.map((a) => (
                                      <option key={a.assetId} value={a.assetId}>
                                        {a.assetName} (
                                        {
                                          CATEGORY_METADATA[a.category]
                                            .shortLabel
                                        }
                                        )
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </select>

                              <div className="relative w-24 shrink-0">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    isSrcPct
                                      ? srcLine.percentText
                                      : srcLine.amountText
                                  }
                                  aria-label={
                                    isSrcPct
                                      ? 'Porcentaje a retirar del origen'
                                      : 'Importe en euros a retirar del origen'
                                  }
                                  onChange={(e) =>
                                    handleSourceLineUpdate(
                                      srcLine.id,
                                      isSrcPct
                                        ? { percentText: e.target.value }
                                        : { amountText: e.target.value },
                                    )
                                  }
                                  className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs font-semibold text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                />
                                <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                                  {isSrcPct ? '%' : '€'}
                                </span>
                              </div>

                              {editor.sourceLines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRemoveSourceLine(srcLine.id)
                                  }
                                  aria-label="Eliminar activo de origen"
                                  className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            {info && (
                              <p
                                className={`tabular-nums-pro text-[10px] ${
                                  info.exceedsBalance
                                    ? 'font-semibold text-amber-600 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {isSrcPct ? (
                                  <>
                                    ≈{' '}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {formatEur(info.estimatedEur, privacyMode)}
                                    </strong>{' '}
                                    (de ~
                                    {formatCompactEur(
                                      info.projectedBalanceEur,
                                      privacyMode,
                                    )}{' '}
                                    proyectados en{' '}
                                    {previewStartDate.slice(0, 4)})
                                  </>
                                ) : info.estimatedPct !== null ? (
                                  <>
                                    ≈{' '}
                                    <strong>
                                      {formatPercent(info.estimatedPct, 1)}
                                    </strong>{' '}
                                    del saldo proyectado (~
                                    {formatCompactEur(
                                      info.projectedBalanceEur,
                                      privacyMode,
                                    )}
                                    )
                                    {info.exceedsBalance
                                      ? ' · supera el saldo estimado (se limitará al disponible)'
                                      : ''}
                                  </>
                                ) : (
                                  <>
                                    Saldo proyectado en{' '}
                                    {previewStartDate.slice(0, 4)}: 0,00 €
                                  </>
                                )}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={handleAddSourceLine}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-semibold text-cyan-700 transition-colors hover:bg-cyan-500/20 dark:text-cyan-300"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Añadir origen</span>
                    </button>
                  </div>
                )}

                {/* 6. Cuenta de efectivo asociada */}
                {(editor.kind === 'sell' ||
                  editor.kind === 'expense' ||
                  (editor.kind === 'buy' && editor.frequency === 'once')) && (
                  <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                      {editor.kind === 'sell'
                        ? 'Cuenta de efectivo destino'
                        : 'Cuenta de efectivo origen'}
                    </span>
                    <select
                      value={editor.cashAccount.selectionKey}
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev
                            ? {
                                ...prev,
                                cashAccount: {
                                  ...prev.cashAccount,
                                  selectionKey: e.target.value,
                                },
                              }
                            : null,
                        )
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      <option value={SALARY_CASH_ID}>{SALARY_CASH_NAME}</option>
                      {cashHoldings.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({CATEGORY_METADATA[h.category].shortLabel})
                        </option>
                      ))}
                      <option value="__new_rem__">
                        + Nueva cuenta remunerada
                      </option>
                      <option value="__new_non_rem__">
                        + Nueva cuenta corriente (0%)
                      </option>
                    </select>

                    {(editor.cashAccount.selectionKey === '__new_rem__' ||
                      editor.cashAccount.selectionKey === '__new_non_rem__') && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="Nombre de la nueva cuenta"
                          value={editor.cashAccount.customName}
                          onChange={(e) =>
                            setEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    cashAccount: {
                                      ...prev.cashAccount,
                                      customName: e.target.value,
                                    },
                                  }
                                : null,
                            )
                          }
                          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        {editor.cashAccount.selectionKey === '__new_rem__' && (
                          <div className="relative w-18 shrink-0">
                            <input
                              type="number"
                              min={0}
                              max={20}
                              step={0.1}
                              value={editor.cashAccount.customReturnText}
                              aria-label="TAE anual de la cuenta nueva"
                              onChange={(e) =>
                                setEditor((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        cashAccount: {
                                          ...prev.cashAccount,
                                          customReturnText: e.target.value,
                                        },
                                      }
                                    : null,
                                )
                              }
                              className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-4 pl-1.5 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                            <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                              %
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 7. Opciones específicas de VENTA */}
                {editor.kind === 'sell' && (
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                        Reparto entre activos
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setEditor((prev) =>
                              prev
                                ? { ...prev, sellAllocationMode: 'proportional' }
                                : null,
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-all ${
                            editor.sellAllocationMode === 'proportional'
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          Proporcional
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditor((prev) =>
                              prev
                                ? { ...prev, sellAllocationMode: 'custom' }
                                : null,
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-all ${
                            editor.sellAllocationMode === 'custom'
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          Por activo
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                        Importe indicado es
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setEditor((prev) =>
                              prev ? { ...prev, amountBasis: 'net' } : null,
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-all ${
                            editor.amountBasis === 'net'
                              ? 'border-emerald-500 bg-emerald-600 text-white'
                              : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          Neto (limpio)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditor((prev) =>
                              prev ? { ...prev, amountBasis: 'gross' } : null,
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-all ${
                            editor.amountBasis === 'gross'
                              ? 'border-amber-500 bg-amber-600 text-white'
                              : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          Bruto
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 8. Importe / Activos (Destinos con switch propio % | €, Compras o Ventas por activo) */}
                {editor.kind === 'expense' ? (
                  <div className="space-y-1">
                    <label
                      htmlFor="op-expense-amount"
                      className="block text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400"
                    >
                      Importe del gasto (
                      {editor.frequency === 'monthly'
                        ? '€/mes'
                        : editor.frequency === 'annual'
                          ? '€/año'
                          : '€ único'}
                      )
                    </label>
                    <div className="relative">
                      <input
                        id="op-expense-amount"
                        type="text"
                        inputMode="decimal"
                        value={editor.expenseAmountText}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, expenseAmountText: e.target.value }
                              : null,
                          )
                        }
                        className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-7 pl-2.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">
                        €
                      </span>
                    </div>
                  </div>
                ) : editor.kind === 'sell' &&
                  editor.sellAllocationMode === 'proportional' ? (
                  <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <label
                      htmlFor="op-prop-sell-amount"
                      className="block text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400"
                    >
                      Importe total{' '}
                      {editor.amountBasis === 'net' ? 'NETO' : 'BRUTO'} a
                      retirar (
                      {editor.frequency === 'monthly'
                        ? '€/mes'
                        : editor.frequency === 'annual'
                          ? '€/año'
                          : '€ único'}
                      )
                    </label>
                    <div className="relative">
                      <input
                        id="op-prop-sell-amount"
                        type="text"
                        inputMode="decimal"
                        value={editor.totalAmountText}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, totalAmountText: e.target.value }
                              : null,
                          )
                        }
                        className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-7 pl-2.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">
                        €
                      </span>
                    </div>
                    <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Se vende proporcionalmente según el peso real de cada
                      inversión activa en ese mes.
                      {editor.amountBasis === 'net'
                        ? ' El motor calcula el bruto exacto para que entre este importe limpio tras impuestos.'
                        : ''}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                        {editor.kind === 'sell'
                          ? `Activos a vender (${editor.amountBasis === 'net' ? 'netos' : 'brutos'})`
                          : editor.kind === 'transfer'
                            ? editor.transferDestMode === 'percent'
                              ? 'Destinos (reparto 100%)'
                              : 'Destinos (€)'
                            : 'Activos a comprar (multi-activo)'}
                      </span>

                      {editor.kind === 'transfer' && transferPreview ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {editor.transferDestMode === 'percent' ? (
                            <>
                              <span
                                className={`tabular-nums-pro text-xs font-bold ${
                                  transferPreview.isPercentSumValid
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatPercent(transferPreview.destPercentSum, 1)}
                              </span>
                              {!transferPreview.isPercentSumValid && (
                                <button
                                  type="button"
                                  onClick={handleNormalizeDestPercentsTo100}
                                  className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-500"
                                >
                                  Cuadrar 100%
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <span
                                className={`tabular-nums-pro text-xs font-bold ${
                                  !transferPreview.requiresExactEurMatch ||
                                  Math.abs(transferPreview.eurDiff) <= 0.05
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatEur(
                                  transferPreview.destEurSum,
                                  privacyMode,
                                )}
                              </span>
                              {Math.abs(transferPreview.eurDiff) > 0.05 &&
                                transferPreview.totalSourceEur > 0 && (
                                  <button
                                    type="button"
                                    onClick={handleMatchDestEurToSources}
                                    className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-500"
                                  >
                                    {transferPreview.requiresExactEurMatch
                                      ? 'Igualar'
                                      : 'Igualar al bote'}
                                  </button>
                                )}
                            </>
                          )}

                          <div
                            role="group"
                            aria-label="Modo de importe en destinos"
                            className="inline-flex rounded-lg border border-indigo-500/35 bg-white p-0.5 dark:bg-slate-900"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                handleSwitchTransferDestMode('percent')
                              }
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                                editor.transferDestMode === 'percent'
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                              }`}
                            >
                              %
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleSwitchTransferDestMode('eur')
                              }
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                                editor.transferDestMode === 'eur'
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                              }`}
                            >
                              €
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="tabular-nums-pro text-xs font-bold text-indigo-600 dark:text-indigo-300">
                          Total: {formatEur(editorTotalEur, privacyMode)}
                          {editor.frequency === 'monthly'
                            ? '/mes'
                            : editor.frequency === 'annual'
                              ? '/año'
                              : ''}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      {editor.lines.map((line) => {
                        const isTransferDestPct =
                          editor.kind === 'transfer' &&
                          editor.transferDestMode === 'percent';
                        const isTransferSrcPct =
                          editor.kind === 'transfer' &&
                          editor.transferSourceMode === 'percent';
                        const destInfo =
                          editor.kind === 'transfer'
                            ? transferPreview?.destById.get(line.id)
                            : undefined;

                        return (
                          <div
                            key={line.id}
                            className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60"
                          >
                            <div className="flex items-center gap-1.5">
                              <select
                                value={line.selectionKey}
                                aria-label="Seleccionar activo"
                                onChange={(e) =>
                                  handleLineSelectionChange(line, e.target.value)
                                }
                                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              >
                                {state.holdings.length > 0 && (
                                  <optgroup label="En tu cartera">
                                    {state.holdings.map((h) => (
                                      <option key={h.id} value={h.id}>
                                        {h.name} (
                                        {
                                          CATEGORY_METADATA[h.category]
                                            .shortLabel
                                        }
                                        )
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {plannedSimAssets.length > 0 && (
                                  <optgroup label="Planificados en otras operaciones">
                                    {plannedSimAssets.map((a) => (
                                      <option key={a.assetId} value={a.assetId}>
                                        {a.assetName} (
                                        {
                                          CATEGORY_METADATA[a.category]
                                            .shortLabel
                                        }
                                        )
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {editor.kind === 'transfer' && (
                                  <option value={SALARY_CASH_ID}>
                                    {SALARY_CASH_NAME}
                                  </option>
                                )}
                                <optgroup label="Añadir nuevo activo">
                                  <option value={CATALOG_SELECTION_KEY}>
                                    {line.catalogSelection
                                      ? `📚 ${line.catalogSelection.assetName}`
                                      : '🔍 Elegir del catálogo (Fondos, ETFs, Oro, Acciones...)'}
                                  </option>
                                  <option value={CUSTOM_SELECTION_KEY}>
                                    ✨ Activo personalizado (manual)
                                  </option>
                                </optgroup>
                              </select>

                              <div className="relative w-24 shrink-0">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    isTransferDestPct
                                      ? line.percentText
                                      : line.amountText
                                  }
                                  aria-label={
                                    isTransferDestPct
                                      ? 'Porcentaje del bote para este destino'
                                      : 'Importe en euros'
                                  }
                                  onChange={(e) =>
                                    handleLineUpdate(
                                      line.id,
                                      isTransferDestPct
                                        ? { percentText: e.target.value }
                                        : { amountText: e.target.value },
                                    )
                                  }
                                  className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                />
                                <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                                  {isTransferDestPct ? '%' : '€'}
                                </span>
                              </div>

                              {editor.lines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLine(line.id)}
                                  aria-label="Eliminar activo de esta operación"
                                  className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            {/* Estimación aproximada en destino de transferencia */}
                            {destInfo && (
                              <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                                {isTransferDestPct ? (
                                  <>
                                    Recibiría{' '}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {isTransferSrcPct ? '≈ ' : ''}
                                      {formatEur(
                                        destInfo.estimatedEur,
                                        privacyMode,
                                      )}
                                    </strong>{' '}
                                    brutos
                                  </>
                                ) : isTransferSrcPct ? (
                                  <>
                                    Proporción{' '}
                                    <strong>
                                      {formatPercent(destInfo.sharePct, 1)}
                                    </strong>{' '}
                                    del bote (≈{' '}
                                    {formatEur(
                                      destInfo.estimatedEur,
                                      privacyMode,
                                    )}
                                    )
                                  </>
                                ) : (
                                  <>
                                    Representa el{' '}
                                    <strong>
                                      {formatPercent(destInfo.sharePct, 1)}
                                    </strong>{' '}
                                    del traspaso
                                  </>
                                )}
                              </p>
                            )}

                            {/* Tarjeta del activo elegido desde el catálogo oficial */}
                            {line.selectionKey === CATALOG_SELECTION_KEY && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/8 px-2.5 py-1.5">
                                {line.catalogSelection ? (
                                  <>
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className="h-2 w-2 shrink-0 rounded-full"
                                          style={{
                                            backgroundColor:
                                              CATEGORY_METADATA[
                                                line.catalogSelection.category
                                              ].color,
                                          }}
                                        />
                                        <span className="truncate text-[11px] font-semibold text-slate-900 dark:text-white">
                                          {line.catalogSelection.assetName}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                                        <span>
                                          {
                                            CATEGORY_METADATA[
                                              line.catalogSelection.category
                                            ].shortLabel
                                          }
                                        </span>
                                        {line.catalogSelection.provider && (
                                          <span>
                                            · {line.catalogSelection.provider}
                                          </span>
                                        )}
                                        {line.catalogSelection.ter !==
                                          undefined && (
                                          <span className="tabular-nums-pro">
                                            · TER{' '}
                                            {formatTer(
                                              line.catalogSelection.ter,
                                            )}
                                          </span>
                                        )}
                                        <span>
                                          ·{' '}
                                          {
                                            TAX_TREATMENT_LABELS[
                                              line.catalogSelection.taxTreatment
                                            ]
                                          }
                                        </span>
                                      </div>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCatalogPicker({
                                          lineId: line.id,
                                          initialCategory:
                                            line.catalogSelection?.category ??
                                            'equity_funds',
                                          previousSelectionKey:
                                            CATALOG_SELECTION_KEY,
                                          removeLineOnCancel: false,
                                        })
                                      }
                                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-indigo-500/40 bg-white px-2 py-1 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-slate-800"
                                    >
                                      <Search className="h-3 w-3" />
                                      <span>Cambiar</span>
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCatalogPicker({
                                        lineId: line.id,
                                        initialCategory: 'equity_funds',
                                        previousSelectionKey:
                                          state.holdings[0]?.id ??
                                          CUSTOM_SELECTION_KEY,
                                        removeLineOnCancel: false,
                                      })
                                    }
                                    className="inline-flex w-full items-center justify-center gap-1.5 py-0.5 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
                                  >
                                    <Search className="h-3.5 w-3.5" />
                                    <span>Abrir catálogo de activos...</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Campos manuales actuales para Activo personalizado */}
                            {line.selectionKey === CUSTOM_SELECTION_KEY && (
                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                                <input
                                  type="text"
                                  placeholder="Nombre (ej. MSCI World)"
                                  value={line.customName}
                                  onChange={(e) =>
                                    handleLineUpdate(line.id, {
                                      customName: e.target.value,
                                    })
                                  }
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                />
                                <select
                                  value={line.customCategory}
                                  onChange={(e) =>
                                    handleLineUpdate(line.id, {
                                      customCategory: e.target
                                        .value as AssetCategoryId,
                                    })
                                  }
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                >
                                  {ASSET_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {CATEGORY_METADATA[cat].shortLabel}
                                    </option>
                                  ))}
                                </select>
                                <div className="relative">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="Rent. % (auto)"
                                    value={line.customReturnText}
                                    onChange={(e) =>
                                      handleLineUpdate(line.id, {
                                        customReturnText: e.target.value,
                                      })
                                    }
                                    className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                  />
                                  <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                                    %
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Botones rápidos para añadir otra línea: Cartera · Del catálogo · Personalizado */}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleAddLine}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-indigo-300"
                      >
                        <Plus className="h-3 w-3" />
                        <span>De cartera</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAddCatalogLine}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
                      >
                        <Search className="h-3 w-3" />
                        <span>Elegir del catálogo</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAddCustomLine}
                        className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/10 px-2 py-1 text-[11px] font-semibold text-fuchsia-700 transition-colors hover:bg-fuchsia-500/20 dark:text-fuchsia-300"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Personalizado</span>
                      </button>
                    </div>

                    {isEditorPeriodicBuy && (
                      <p
                        className={`tabular-nums-pro text-[11px] ${
                          editorMonthlyBuyEq >
                          cashflowTotals.monthlyInvertibleEur + 0.01
                            ? 'font-semibold text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Tope invertible actual:{' '}
                        {formatEur(
                          cashflowTotals.monthlyInvertibleEur,
                          privacyMode,
                        )}
                        /mes · Esta operación:{' '}
                        {formatEur(editorMonthlyBuyEq, privacyMode)}/mes
                      </p>
                    )}
                  </div>
                )}

                {/* 9. Impuestos */}
                {(editor.kind === 'sell' || editor.kind === 'transfer') && (
                  <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/8 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        <Landmark className="h-3.5 w-3.5 text-amber-500" />
                        <span>Fiscalidad de la operación</span>
                      </span>

                      {onOpenTaxSettings && (
                        <button
                          type="button"
                          onClick={onOpenTaxSettings}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                        >
                          <Globe className="h-3 w-3" />
                          <span>{activeTaxDef.label}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['auto', 'Automática'],
                          ['taxable', 'Tributa'],
                          ['exempt', 'Exenta (0%)'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            setEditor((prev) =>
                              prev ? { ...prev, taxOverride: val } : null,
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-all ${
                            editor.taxOverride === val
                              ? 'border-amber-500 bg-amber-500 text-slate-950'
                              : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {editor.taxOverride === 'auto' && editorAutoTax && (
                      <p
                        className={`text-[10px] font-medium ${
                          editorAutoTax.taxable
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        Detectado automáticamente: {editorAutoTax.reason}.
                      </p>
                    )}

                    {editorEffectivePaysTax && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <select
                          value={editor.taxMode}
                          aria-label="Régimen fiscal de la operación"
                          onChange={(e) =>
                            setEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    taxMode: e.target.value as OperationTaxMode,
                                  }
                                : null,
                            )
                          }
                          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        >
                          <option value="spain_brackets">
                            Tramos del país ({activeTaxDef.label}, +IPC)
                          </option>
                          <option value="custom_flat">
                            Porcentaje fijo puntual sobre plusvalía
                          </option>
                        </select>

                        {editor.taxMode === 'custom_flat' && (
                          <div className="relative w-20 shrink-0">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editor.customTaxRateText}
                              aria-label="Tipo impositivo fijo en porcentaje"
                              onChange={(e) =>
                                setEditor((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        customTaxRateText: e.target.value,
                                      }
                                    : null,
                                )
                              }
                              className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                            <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                              %
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 10. Ajuste por inflación (solo cuando el importe origen está en € fijos) */}
                {!(
                  editor.kind === 'transfer' &&
                  editor.transferSourceMode === 'percent'
                ) && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 select-none dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={editor.adjustForInflation}
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev
                            ? { ...prev, adjustForInflation: e.target.checked }
                            : null,
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-indigo-600"
                    />
                    <Flame className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span>Ajustar importe con la inflación cada año</span>
                  </label>
                )}

                {formError && (
                  <div className="flex items-start gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}
              </div>

              {/* Pie fijo del modal */}
              <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                <button
                  type="button"
                  onClick={() => {
                    setEditor(null);
                    setFormError(null);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveEditor}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Guardar operación</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <section
      id="variable-operations-panel"
      aria-label="Planificador de operaciones futuras y horizonte"
      className="space-y-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/75"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Operaciones Futuras
              </h3>
              <span className="tabular-nums-pro rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {operations.length}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Fechas exactas fijas · Pulsa un bloque para ir a su detalle
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {onOpenTaxSettings && (
            <button
              type="button"
              onClick={onOpenTaxSettings}
              title="Cambiar país y tramos fiscales (indexados a inflación)"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[90px] truncate">{activeTaxDef.name}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateEditor}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Añadir</span>
          </button>
        </div>
      </div>

      {/* Slider de Horizonte Futuro */}
      <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <Clock className="h-3.5 w-3.5 text-indigo-500" />
            <span>Horizonte futuro</span>
          </span>
          <span className="tabular-nums-pro font-bold text-indigo-600 dark:text-indigo-300">
            {effectiveHorizonYears} años (
            {Number(todayKey.slice(0, 4)) + effectiveHorizonYears})
          </span>
        </div>

        <input
          type="range"
          min={minRequiredHorizonYears}
          max={MAX_HORIZON_YEARS}
          step={1}
          value={effectiveHorizonYears}
          aria-label="Horizonte de proyección en años"
          onChange={(e) => setSimulationHorizonYears(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600 dark:bg-slate-800"
        />

        <div className="tabular-nums-pro flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
          <span>
            Mín. {minRequiredHorizonYears}a
            {minRequiredHorizonYears > 1 ? ' (op. fija)' : ''}
          </span>
          <span>Máx. {MAX_HORIZON_YEARS}a</span>
        </div>
      </div>

      {/* LÍNEA TEMPORAL VERTICAL (GANTT PROPORCIONAL CON CARRILES SIMULTÁNEOS) */}
      {ganttItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
          Aún no has planificado operaciones futuras. Añade aportes mensuales,
          gastos puntuales o retiradas de jubilación para ver su impacto en la
          gráfica.
        </div>
      ) : (
        <div className="space-y-3">
          {/* Lienzo vertical estilo Gantt */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div
              style={{ height: timelineHeightPx }}
              className="relative flex gap-2"
            >
              {/* Eje vertical de años */}
              <div className="relative w-10 shrink-0 border-r border-slate-200/90 pr-1.5 dark:border-slate-800">
                {axisMarks.map((mark) => (
                  <div
                    key={mark.label}
                    style={{
                      top: `${mark.pct}%`,
                      transform:
                        mark.pct === 0
                          ? 'translateY(0)'
                          : mark.pct === 100
                            ? 'translateY(-100%)'
                            : 'translateY(-50%)',
                    }}
                    className="tabular-nums-pro absolute right-1.5 text-[9px] font-semibold text-slate-400 dark:text-slate-500"
                  >
                    {mark.label}
                  </div>
                ))}
              </div>

              {/* Zona de carriles paralelos */}
              <div className="relative flex-1 overflow-hidden">
                {axisMarks.map((mark) => (
                  <div
                    key={`grid-${mark.label}`}
                    style={{ top: `${mark.pct}%` }}
                    className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-slate-200/80 dark:border-slate-800/80"
                  />
                ))}

                {ganttItems
                  .filter((item) => item.resolved.status !== 'completed')
                  .map((item) => {
                    const op = item.operation;
                    const meta = KIND_META[op.kind];
                    const isOnce = op.frequency === 'once';
                    const isActive = item.resolved.status === 'active';
                    const isInfinite = item.resolved.isOpenEnded;
                    const saleMetric = saleMetricsByOpId[op.id];
                    const transferMetric = transferMetricsByOpId[op.id];
                    const isTransferSrcPct =
                      op.kind === 'transfer' &&
                      resolveTransferSourceMode(op) === 'percent';
                    const opTotalEur =
                      op.kind === 'transfer' && transferMetric
                        ? transferMetric.totalGrossMovedEur
                        : getOperationTotalAmountEur(op);
                    const isExpanded = expandedOpId === op.id;

                    const widthPct = 100 / item.totalLanesInCluster;
                    const leftPct = item.lane * widthPct;
                    const proportionalPx = isOnce
                      ? 36
                      : Math.max(
                          48,
                          Math.round((item.heightPct / 100) * timelineHeightPx),
                        );
                    const topPx = Math.min(
                      Math.max(0, timelineHeightPx - proportionalPx),
                      Math.round((item.topPct / 100) * timelineHeightPx),
                    );

                    return (
                      <button
                        key={op.id}
                        type="button"
                        data-op-highlight-keep="true"
                        onClick={() => handleSelectGanttBlock(op.id)}
                        style={{
                          top: `${topPx}px`,
                          height: isOnce ? 'auto' : `${proportionalPx}px`,
                          left: `calc(${leftPct}% + 2px)`,
                          width: `calc(${widthPct}% - 4px)`,
                        }}
                        title={`Ir a ${op.name} (${formatDateShort(item.resolved.startDate)}${
                          isOnce
                            ? ''
                            : isInfinite
                              ? ' → ∞'
                              : ` → ${formatDateShort(item.resolved.endDate)}`
                        })`}
                        className={`group absolute flex flex-col justify-between overflow-hidden rounded-xl border px-2 py-1 text-left transition-all ${meta.cardBgClass} ${
                          isExpanded
                            ? 'z-10 ring-2 ring-indigo-500/70'
                            : 'z-0'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="flex min-w-0 items-center gap-1">
                            {isActive && (
                              <span
                                title="Operación activa en la actualidad"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 ring-2 ring-emerald-500/40"
                              />
                            )}
                            {op.kind === 'buy' && (
                              <TrendingUp className="h-3 w-3 shrink-0 text-emerald-500" />
                            )}
                            {op.kind === 'sell' && (
                              <TrendingDown
                                className="h-3 w-3 shrink-0"
                                style={{
                                  color:
                                    saleMetric?.rateStyle.rgbColor ?? '#f97316',
                                }}
                              />
                            )}
                            {op.kind === 'transfer' && (
                              <ArrowLeftRight className="h-3 w-3 shrink-0 text-cyan-500" />
                            )}
                            {op.kind === 'expense' && (
                              <ShoppingBag className="h-3 w-3 shrink-0 text-rose-500" />
                            )}
                            <span className="truncate text-[10px] font-bold text-slate-900 dark:text-white">
                              {op.name}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {isInfinite && (
                              <span
                                title="Hasta próxima operación (∞)"
                                className="rounded bg-indigo-500/20 px-1 py-0 text-[9px] font-bold text-indigo-700 dark:text-indigo-200"
                              >
                                ∞
                              </span>
                            )}
                            {op.kind === 'sell' && saleMetric && (
                              <span
                                style={{
                                  color: saleMetric.rateStyle.rgbColor,
                                  borderColor: rgbToRgba(
                                    saleMetric.rateStyle.rgbColor,
                                    0.5,
                                  ),
                                  backgroundColor: rgbToRgba(
                                    saleMetric.rateStyle.rgbColor,
                                    0.16,
                                  ),
                                }}
                                className="tabular-nums-pro shrink-0 rounded-full border px-1.5 py-0 text-[9px] font-extrabold"
                              >
                                {formatPercent(saleMetric.annualPortfolioPct, 1)}/a
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1 text-[9px] text-slate-600 dark:text-slate-300">
                          <span className="tabular-nums-pro font-semibold">
                            {isTransferSrcPct ? '≈ ' : ''}
                            {formatCompactEur(opTotalEur, privacyMode)}
                            {op.frequency === 'monthly'
                              ? '/m'
                              : op.frequency === 'annual'
                                ? '/a'
                                : ''}
                          </span>
                          <span className="tabular-nums-pro text-slate-500 dark:text-slate-400">
                            {isOnce
                              ? item.resolved.startDate.slice(0, 4)
                              : isInfinite
                                ? `${item.resolved.startDate.slice(0, 4)}–∞`
                                : `${item.resolved.startDate.slice(0, 4)}–${item.resolved.endDate.slice(0, 4)}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>

          {/* Desglose compacto con estado Activa / Finalizada / ∞ y acciones */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800/70 dark:border-slate-800">
            {ganttItems.map((item) => {
              const op = item.operation;
              const meta = KIND_META[op.kind];
              const saleMetric = saleMetricsByOpId[op.id];
              const transferMetric = transferMetricsByOpId[op.id];
              const transferSrcMode =
                op.kind === 'transfer' ? resolveTransferSourceMode(op) : 'eur';
              const transferDstMode =
                op.kind === 'transfer' ? resolveTransferDestMode(op) : 'eur';
              const isTransferSrcPct = transferSrcMode === 'percent';
              const isTransferDstPct = transferDstMode === 'percent';
              const transferModeBadge =
                transferSrcMode === transferDstMode
                  ? isTransferSrcPct
                    ? '%'
                    : '€'
                  : `${isTransferSrcPct ? '%' : '€'} → ${isTransferDstPct ? '%' : '€'}`;
              const opTotalEur =
                op.kind === 'transfer' && transferMetric
                  ? transferMetric.totalGrossMovedEur
                  : getOperationTotalAmountEur(op);
              const isHighlighted = expandedOpId === op.id;
              const paysTax = doesOperationPayTaxes(op, activeTaxDef);
              const isActive = item.resolved.status === 'active';
              const isCompleted = item.resolved.status === 'completed';
              const isInfinite = item.resolved.isOpenEnded;
              const opSources =
                op.kind === 'transfer' ? getTransferSourceLines(op) : [];

              return (
                <div
                  key={`row-${op.id}`}
                  data-op-highlight-keep="true"
                  ref={(el) => {
                    detailRowRefs.current[op.id] = el;
                  }}
                  className={`space-y-1.5 px-3 py-2.5 text-xs transition-all ${
                    isHighlighted
                      ? 'bg-indigo-500/12 ring-1 ring-inset ring-indigo-500/40'
                      : isCompleted
                        ? 'opacity-55 hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              op.kind === 'sell' && saleMetric
                                ? saleMetric.rateStyle.rgbColor
                                : meta.dotColor,
                          }}
                        />
                        <span className="truncate font-semibold text-slate-900 dark:text-white">
                          {op.name}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-1.5 py-0 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Activa
                          </span>
                        )}
                        {isCompleted && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-200/80 px-1.5 py-0 text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Finalizada
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0 text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {FREQUENCY_LABELS[op.frequency]}
                        </span>
                        {op.kind === 'transfer' && (
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0 text-[9px] font-semibold text-cyan-700 dark:text-cyan-300">
                            {transferModeBadge}
                          </span>
                        )}
                        {isInfinite && (
                          <span
                            title="Continúa hasta que añadas una operación posterior (sin limitar el horizonte)"
                            className="rounded bg-indigo-500/15 px-1.5 py-0 text-[9px] font-bold text-indigo-700 dark:text-indigo-300"
                          >
                            ∞
                          </span>
                        )}
                        {op.kind === 'sell' &&
                          op.sellAllocationMode === 'proportional' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-indigo-500/15 px-1.5 py-0 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                              <PieChart className="h-2.5 w-2.5" />
                              Proporcional
                            </span>
                          )}
                        {op.adjustForInflation && (
                          <span
                            title="Ajustado con inflación anual"
                            className="rounded bg-amber-500/15 px-1 py-0 text-[9px] font-semibold text-amber-700 dark:text-amber-300"
                          >
                            +IPC
                          </span>
                        )}
                        {(op.kind === 'sell' || op.kind === 'transfer') && (
                          <span
                            className={`rounded px-1.5 py-0 text-[9px] font-semibold ${
                              paysTax
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {paysTax
                              ? op.taxMode === 'custom_flat'
                                ? `Imp. ${op.customTaxRatePct ?? DEFAULT_CUSTOM_TAX_RATE_PCT}%`
                                : `${activeTaxDef.name} (+IPC)`
                              : op.kind === 'transfer'
                                ? 'Traspaso 0%'
                                : 'Exento 0%'}
                          </span>
                        )}
                      </div>

                      <p className="tabular-nums-pro mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {op.frequency === 'once'
                          ? `${formatDateShort(item.resolved.startDate)} (${formatRelativeHint(item.resolved.startDate, todayKey)})`
                          : isInfinite
                            ? `${formatDateShort(item.resolved.startDate)} → ∞ (hasta próxima op.)`
                            : `${formatDateShort(item.resolved.startDate)} → ${formatDateShort(item.resolved.endDate)} (${
                                isActive
                                  ? `quedan ${item.resolved.remainingYears.toLocaleString('es-ES')}a`
                                  : `${item.resolved.durationYears.toLocaleString('es-ES')}a`
                              })`}{' '}
                        ·{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {isTransferSrcPct ? '≈ ' : ''}
                          {formatEur(opTotalEur, privacyMode)}
                          {op.frequency === 'monthly'
                            ? '/mes'
                            : op.frequency === 'annual'
                              ? '/año'
                              : ''}
                          {op.kind === 'sell'
                            ? op.amountBasis === 'net'
                              ? ' netos'
                              : ' brutos'
                            : ''}
                        </strong>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEditEditor(op)}
                        title="Editar operación"
                        aria-label={`Editar ${op.name}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOp(op)}
                        title="Eliminar operación"
                        aria-label={`Eliminar ${op.name}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Métricas de Venta con degradado RGB continuo */}
                  {op.kind === 'sell' && saleMetric && (
                    <div
                      style={{
                        borderColor: rgbToRgba(
                          saleMetric.rateStyle.rgbColor,
                          0.4,
                        ),
                        backgroundColor: rgbToRgba(
                          saleMetric.rateStyle.rgbColor,
                          0.09,
                        ),
                      }}
                      className="space-y-1 rounded-lg border px-2.5 py-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                        <span
                          style={{ color: saleMetric.rateStyle.rgbColor }}
                          className="tabular-nums-pro font-extrabold"
                        >
                          Retirada:{' '}
                          {formatPercent(saleMetric.annualPortfolioPct, 2)}/año
                          del patrimonio · {saleMetric.rateStyle.label}
                        </span>
                        <span className="tabular-nums-pro text-slate-600 dark:text-slate-300">
                          Neto:{' '}
                          <strong>
                            {formatEur(
                              saleMetric.monthlyNetAmountEur,
                              privacyMode,
                            )}
                            /m
                          </strong>{' '}
                          · Bruto:{' '}
                          {formatEur(saleMetric.monthlyAmountEur, privacyMode)}/m
                        </span>
                      </div>

                      {saleMetric.assetBreakdown.length > 0 && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                          {saleMetric.assetBreakdown.map((ab) => (
                            <span
                              key={ab.assetId}
                              className="tabular-nums-pro inline-flex items-center gap-1"
                            >
                              <span className="font-medium">
                                {ab.assetName}:
                              </span>
                              <span>
                                {op.frequency === 'once'
                                  ? ab.singleShotAssetPct !== null
                                    ? `${formatPercent(ab.singleShotAssetPct, 1)} del activo`
                                    : 'sin saldo'
                                  : ab.annualAssetPct !== null
                                    ? `${formatPercent(ab.annualAssetPct, 1)}/año del activo`
                                    : 'sin saldo'}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Resumen multi-origen -> multi-destino para Transferencias */}
                  {op.kind === 'transfer' && (
                    <div className="space-y-1">
                      {opSources.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[9px] font-bold tracking-wide text-cyan-600 uppercase dark:text-cyan-400">
                            De:
                          </span>
                          {opSources.map((s) => {
                            const mSrc = transferMetric?.sources.find(
                              (ms) => ms.assetId === s.assetId,
                            );
                            return (
                              <span
                                key={s.id}
                                className="tabular-nums-pro rounded-md border border-cyan-500/25 bg-cyan-500/8 px-1.5 py-0.5 text-[10px] text-slate-700 dark:text-slate-200"
                              >
                                {s.assetName}:{' '}
                                {isTransferSrcPct ? (
                                  <>
                                    <strong>
                                      {formatPercent(s.percent ?? 0, 1)}
                                    </strong>
                                    {mSrc
                                      ? ` (≈ ${formatCompactEur(mSrc.amountEur, privacyMode)})`
                                      : ''}
                                  </>
                                ) : (
                                  <>
                                    <strong>
                                      {formatEur(
                                        s.amountEur > 0
                                          ? s.amountEur
                                          : (mSrc?.amountEur ?? opTotalEur),
                                        privacyMode,
                                      )}
                                    </strong>
                                    {mSrc && mSrc.percent > 0
                                      ? ` (≈ ${formatPercent(mSrc.percent, 1)})`
                                      : ''}
                                  </>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {op.lines.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[9px] font-bold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
                            A:
                          </span>
                          {op.lines.map((l) => {
                            const mDst = transferMetric?.destinations.find(
                              (md) => md.assetId === l.assetId,
                            );
                            return (
                              <span
                                key={l.id}
                                className="tabular-nums-pro rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300"
                              >
                                {l.assetName}:{' '}
                                {isTransferDstPct ? (
                                  <>
                                    <strong>
                                      {formatPercent(l.percent ?? 0, 1)}
                                    </strong>
                                    {mDst
                                      ? ` (${isTransferSrcPct ? '≈ ' : ''}${formatCompactEur(mDst.amountEur, privacyMode)})`
                                      : ''}
                                  </>
                                ) : (
                                  <>
                                    <strong>
                                      {formatEur(l.amountEur, privacyMode)}
                                    </strong>
                                    {mDst && mDst.percent > 0
                                      ? ` (${formatPercent(mDst.percent, 1)})`
                                      : ''}
                                  </>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {transferMetric && transferMetric.totalTaxPaidEur > 0 && (
                        <p className="tabular-nums-pro text-[10px] font-medium text-rose-600 dark:text-rose-400">
                          Impuestos estimados del traspaso:{' '}
                          {formatEur(transferMetric.totalTaxPaidEur, privacyMode)}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Resumen multi-activo para Compras */}
                  {op.kind === 'buy' && op.lines.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {op.lines.map((l) => (
                        <span
                          key={l.id}
                          className="tabular-nums-pro rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300"
                        >
                          {l.assetName}: {formatEur(l.amountEur, privacyMode)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {editorModal}

      {/* Selector oficial de catálogo */}
      <CatalogAssetPickerModal
        isOpen={catalogPicker !== null}
        initialCategory={catalogPicker?.initialCategory ?? 'equity_funds'}
        onClose={handleCatalogPickerCancel}
        onSelectVariant={handleCatalogVariantPicked}
        onCreateCustom={handleCatalogSwitchToCustom}
      />
    </section>
  );
}