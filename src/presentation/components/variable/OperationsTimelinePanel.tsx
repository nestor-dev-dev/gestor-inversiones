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
import { DEFAULT_INFLATION_RATE_PCT } from '../../../domain/models/historical';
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
  type OperationValueMode,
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
  resolveOperationValueMode,
  resolveTransferDestMode,
  resolveTransferSourceMode,
  signedMonthsBetweenDateKeys,
  validatePeriodicBuyBudget,
} from '../../../domain/services/simulationEngine';
import {
  detectOperationTaxability,
  resolveTaxDefinition,
} from '../../../domain/services/taxEngine';
import { loadWorkspaceUiState } from '../../../infrastructure/storage/workspaceUiRepository';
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
  readonly inflationRatePct?: number;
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
  /** Importe en EUR (para modo 'eur') */
  readonly amountText: string;
  /** Porcentaje 0–100 (para modo 'percent') */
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
  readonly expenseAnnualChangeEnabled: boolean;
  readonly expenseAnnualChangePctText: string;
  readonly taxOverride: OperationTaxOverride;
  readonly taxMode: OperationTaxMode;
  readonly customTaxRateText: string;
  /** En compras y ventas: 'eur' (por defecto) o 'percent' */
  readonly opValueMode: OperationValueMode;
  readonly sellAllocationMode: SellAllocationMode;
  readonly amountBasis: SellAmountBasis;
  readonly totalAmountText: string;
  readonly totalPercentText: string;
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

interface HorizonSummaryRow {
  readonly id: string;
  readonly label: string;
  readonly baseEur: number;
  readonly nominalEur: number;
}

interface HorizonSummaryData {
  readonly title: string;
  readonly periodBadge: string;
  readonly totalLabel: string;
  readonly baseTotalEur: number;
  readonly nominalTotalEur: number;
  readonly showsIpc: boolean;
  readonly adjustedLabel?: string;
  readonly isApprox: boolean;
  readonly footnote?: string;
  readonly primaryRowsTitle?: string;
  readonly primaryRows: readonly HorizonSummaryRow[];
  readonly secondaryRowsTitle?: string;
  readonly secondaryRows?: readonly HorizonSummaryRow[];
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

function formatSignedRatePct(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}%`;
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

/**
 * Calcula el número de ejecuciones y el factor acumulado de inflación (+IPC)
 * para una operación finita entre `startDate` y `endDate`. Devuelve `null` si es infinita.
 */
function computeScheduleMultipliers(
  frequency: OperationFrequency,
  startDate: string,
  endDate: string | null,
  todayKey: string,
  inflationRatePct: number,
  expenseOptions?: {
    readonly adjustForInflation: boolean;
    readonly annualChangeEnabled: boolean;
    readonly annualChangePct: number;
  },
): {
  readonly executions: number;
  readonly baseMultiplier: number;
  readonly ipcMultiplier: number;
  readonly periodLabel: string;
} | null {
  if (!isValidDateKey(startDate)) return null;

  const inflRate = Math.max(0, inflationRatePct) / 100;

  if (frequency === 'once') {
    const m = Math.max(0, signedMonthsBetweenDateKeys(todayKey, startDate));
    const ipcFactor = inflRate > 0 ? Math.pow(1 + inflRate, m / 12) : 1;
    return {
      executions: 1,
      baseMultiplier: 1,
      ipcMultiplier: ipcFactor,
      periodLabel: '1 ejecución',
    };
  }

  if (!endDate || !isValidDateKey(endDate) || endDate < startDate) {
    return null;
  }

  const startM = signedMonthsBetweenDateKeys(todayKey, startDate);
  const endM = signedMonthsBetweenDateKeys(todayKey, endDate);
  const step = frequency === 'annual' ? 12 : 1;

  const offsets: number[] = [];
  if (endM <= startM) {
    offsets.push(Math.max(0, startM));
  } else {
    for (let m = startM + 1; m <= endM; m += step) {
      offsets.push(Math.max(0, m));
    }
    if (offsets.length === 0) {
      offsets.push(Math.max(0, startM));
    }
  }

  let ipcSum = 0;
  if (expenseOptions) {
    const clampedStartM = Math.max(0, startM);
    const startMult =
      expenseOptions.adjustForInflation && inflRate > 0
        ? Math.pow(1 + inflRate, clampedStartM / 12)
        : 1;
    const annualFactor = Math.max(0.01, 1 + expenseOptions.annualChangePct / 100);

    for (const m of offsets) {
      const ongoingMult = expenseOptions.annualChangeEnabled
        ? Math.pow(annualFactor, Math.max(0, m - clampedStartM) / 12)
        : 1;
      ipcSum += startMult * ongoingMult;
    }
  } else {
    for (const m of offsets) {
      ipcSum += inflRate > 0 ? Math.pow(1 + inflRate, m / 12) : 1;
    }
  }

  const count = offsets.length;
  const periodLabel =
    frequency === 'monthly'
      ? `${count} ${count === 1 ? 'mes' : 'meses'}`
      : `${count} ${count === 1 ? 'año' : 'años'}`;

  return {
    executions: count,
    baseMultiplier: count,
    ipcMultiplier: ipcSum,
    periodLabel,
  };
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
  inflationRatePct: inflationRatePctProp,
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

  // Sincroniza el % de inflación con el configurado por el usuario en el panel del gráfico
  const activeInflationPct = useMemo(() => {
    if (
      typeof inflationRatePctProp === 'number' &&
      Number.isFinite(inflationRatePctProp) &&
      inflationRatePctProp >= 0
    ) {
      return inflationRatePctProp;
    }
    return (
      loadWorkspaceUiState().variable.inflationRatePct ??
      DEFAULT_INFLATION_RATE_PCT
    );
  }, [editor, inflationRatePctProp, projectedBalancesTimeline]);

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

  const cashAssetIds = useMemo(() => {
    const set = new Set<string>([SALARY_CASH_ID]);
    for (const h of cashHoldings) set.add(h.id);
    for (const r of simulationPlan.cashflow.salaryRouting) {
      set.add(r.targetAccountId);
    }
    for (const op of operations) {
      if (op.cashAccount) set.add(op.cashAccount.accountId);
    }
    for (const a of plannedSimAssets) {
      if (CATEGORY_METADATA[a.category].group === 'cash') {
        set.add(a.assetId);
      }
    }
    return set;
  }, [
    cashHoldings,
    operations,
    plannedSimAssets,
    simulationPlan.cashflow.salaryRouting,
  ]);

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
    defaultPercent = '20',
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
      expenseAnnualChangeEnabled: false,
      expenseAnnualChangePctText: String(activeInflationPct),
      taxOverride: 'auto',
      taxMode: 'spain_brackets',
      customTaxRateText: String(DEFAULT_CUSTOM_TAX_RATE_PCT),
      opValueMode: 'eur',
      sellAllocationMode: 'proportional',
      amountBasis: 'net',
      totalAmountText: String(suggestedRetire),
      totalPercentText: '0.33',
      transferSourceMode: 'percent',
      transferDestMode: 'percent',
      sourceLines: [firstSource],
      lines: [
        buildDefaultLine(String(suggestedBuy), '20', secondHolding?.id),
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
    const opValueMode =
      op.kind === 'buy' || op.kind === 'sell'
        ? resolveOperationValueMode(op)
        : 'eur';
    const transferSourceMode =
      op.kind === 'transfer' ? resolveTransferSourceMode(op) : 'percent';
    const transferDestMode =
      op.kind === 'transfer' ? resolveTransferDestMode(op) : 'percent';
    const transferMetric = transferMetricsByOpId[op.id];
    const saleMetric = saleMetricsByOpId[op.id];
    const preBalances = preTransferBalancesByOpId[op.id];

    const mapLineToDraft = (
      l: OperationAssetLine,
      fallbackPercent = '20',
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

    const periodicBuyBaseEur =
      op.frequency === 'annual'
        ? cashflowTotals.annualInvertibleEur
        : cashflowTotals.monthlyInvertibleEur;

    const mappedDestLines: DraftLine[] =
      op.lines.length > 0
        ? op.lines.map((l) => {
            let fallbackPct = '20';
            let fallbackAmt = l.amountEur;

            if (op.kind === 'transfer') {
              const metricDst = transferMetric?.destinations.find(
                (d) => d.assetId === l.assetId,
              );
              fallbackPct =
                l.percent !== undefined
                  ? String(l.percent)
                  : totalDestEur > 0
                    ? String(roundTo2((l.amountEur / totalDestEur) * 100))
                    : metricDst
                      ? String(roundTo2(metricDst.percent))
                      : String(roundTo2(100 / op.lines.length));
              fallbackAmt =
                l.amountEur > 0 ? l.amountEur : (metricDst?.amountEur ?? 0);
            } else if (op.kind === 'buy') {
              const baseEur =
                op.frequency === 'once'
                  ? (preBalances?.[
                      op.cashAccount?.accountId ?? SALARY_CASH_ID
                    ] ?? 0)
                  : periodicBuyBaseEur;
              fallbackPct =
                l.percent !== undefined
                  ? String(l.percent)
                  : baseEur > 0
                    ? String(Math.min(100, roundTo2((l.amountEur / baseEur) * 100)))
                    : '20';
              fallbackAmt =
                l.amountEur > 0
                  ? l.amountEur
                  : baseEur > 0 && l.percent !== undefined
                    ? roundTo2(baseEur * (l.percent / 100))
                    : 0;
            } else if (op.kind === 'sell') {
              const bal = preBalances?.[l.assetId] ?? 0;
              fallbackPct =
                l.percent !== undefined
                  ? String(l.percent)
                  : bal > 0
                    ? String(Math.min(100, roundTo2((l.amountEur / bal) * 100)))
                    : '10';
              fallbackAmt =
                l.amountEur > 0
                  ? l.amountEur
                  : bal > 0 && l.percent !== undefined
                    ? roundTo2(bal * (l.percent / 100))
                    : 0;
            }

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
          (saleMetric
            ? op.frequency === 'annual'
              ? saleMetric.annualAmountEur
              : saleMetric.monthlyAmountEur
            : Math.round(cashflowTotals.monthlyExpensesEur) || 1500)),
    );

    const inferredTotalPctText =
      op.totalPercent !== undefined
        ? String(op.totalPercent)
        : saleMetric
          ? String(
              roundTo2(
                op.frequency === 'monthly'
                  ? saleMetric.annualPortfolioPct / 12
                  : saleMetric.annualPortfolioPct,
              ),
            )
          : op.frequency === 'monthly'
            ? '0.33'
            : '4';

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
      expenseAnnualChangeEnabled: Boolean(op.expenseAnnualChangeEnabled),
      expenseAnnualChangePctText: String(
        op.expenseAnnualChangePct ?? activeInflationPct,
      ),
      taxOverride: inferredTaxOverride,
      taxMode: op.taxMode ?? 'spain_brackets',
      customTaxRateText: String(
        op.customTaxRatePct ?? DEFAULT_CUSTOM_TAX_RATE_PCT,
      ),
      opValueMode,
      sellAllocationMode: inferredSellMode,
      amountBasis: op.amountBasis ?? 'net',
      totalAmountText: inferredTotalText,
      totalPercentText: inferredTotalPctText,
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

  // Saldos proyectados en la fecha exacta de la operación (para transfer, buy y sell)
  const estimatedBalancesAtOpDate = useMemo<
    Readonly<Record<string, number>>
  >(() => {
    if (!editor || editor.kind === 'expense') return {};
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

  // Patrimonio invertido proyectado en la fecha de inicio (para ventas proporcionales en % o €)
  const estimatedInvestedPoolAtOpDate = useMemo(() => {
    let total = 0;
    for (const [assetId, val] of Object.entries(estimatedBalancesAtOpDate)) {
      if (cashAssetIds.has(assetId)) continue;
      if (val > 0) total += val;
    }
    return roundTo2(total);
  }, [cashAssetIds, estimatedBalancesAtOpDate]);

  // Base de referencia para Compras en modo % (o para mostrar % equivalente en modo €)
  const buyBudgetBaseEur = useMemo(() => {
    if (!editor || editor.kind !== 'buy') return 0;
    if (editor.frequency === 'once') {
      return roundTo2(
        estimatedBalancesAtOpDate[editor.cashAccount.selectionKey] ?? 0,
      );
    }
    return editor.frequency === 'annual'
      ? cashflowTotals.annualInvertibleEur
      : cashflowTotals.monthlyInvertibleEur;
  }, [
    cashflowTotals.annualInvertibleEur,
    cashflowTotals.monthlyInvertibleEur,
    editor,
    estimatedBalancesAtOpDate,
  ]);

  // Estimación en vivo de importes y porcentajes de TRANSFERENCIAS
  const transferPreview = useMemo(() => {
    if (!editor || editor.kind !== 'transfer') return null;

    const isSourcePct = editor.transferSourceMode === 'percent';
    const isDestPct = editor.transferDestMode === 'percent';

    const sourceRows = editor.sourceLines.map((line) => {
      const projectedBalanceEur =
        estimatedBalancesAtOpDate[line.selectionKey] ?? 0;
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
  }, [editor, estimatedBalancesAtOpDate]);

  // Estimación en vivo para COMPRAS y VENTAS (en modo € o %)
  const buySellPreview = useMemo(() => {
    if (!editor || (editor.kind !== 'buy' && editor.kind !== 'sell')) {
      return null;
    }

    const isPct = editor.opValueMode === 'percent';

    if (editor.kind === 'buy') {
      const rows = editor.lines.map((line) => {
        const pctInput = parsePositiveNumber(line.percentText);
        const eurInput = parsePositiveNumber(line.amountText);
        const estimatedEur = isPct
          ? roundTo2(buyBudgetBaseEur * (pctInput / 100))
          : eurInput;
        const estimatedPct = isPct
          ? pctInput
          : buyBudgetBaseEur > 0
            ? roundTo2((eurInput / buyBudgetBaseEur) * 100)
            : null;
        return {
          id: line.id,
          estimatedEur,
          estimatedPct,
          projectedBalanceEur: buyBudgetBaseEur,
        };
      });

      const totalEur = roundTo2(rows.reduce((s, r) => s + r.estimatedEur, 0));
      const totalPct = roundTo2(
        editor.lines.reduce(
          (s, l) => s + parsePositiveNumber(l.percentText),
          0,
        ),
      );

      return {
        byId: new Map(rows.map((r) => [r.id, r])),
        totalEur,
        totalPct,
        propEstimatedEur: 0,
        propEstimatedPct: null as number | null,
      };
    }

    // Venta proporcional
    if (editor.sellAllocationMode === 'proportional') {
      const pctInput = Math.min(100, parsePositiveNumber(editor.totalPercentText));
      const eurInput = parsePositiveNumber(editor.totalAmountText);
      const propEstimatedEur = isPct
        ? roundTo2(estimatedInvestedPoolAtOpDate * (pctInput / 100))
        : eurInput;
      const propEstimatedPct = isPct
        ? pctInput
        : estimatedInvestedPoolAtOpDate > 0
          ? roundTo2((eurInput / estimatedInvestedPoolAtOpDate) * 100)
          : null;

      return {
        byId: new Map<
          string,
          {
            readonly id: string;
            readonly estimatedEur: number;
            readonly estimatedPct: number | null;
            readonly projectedBalanceEur: number;
          }
        >(),
        totalEur: propEstimatedEur,
        totalPct: pctInput,
        propEstimatedEur,
        propEstimatedPct,
      };
    }

    // Venta por activo
    const rows = editor.lines.map((line) => {
      const bal = estimatedBalancesAtOpDate[line.selectionKey] ?? 0;
      const pctInput = Math.min(100, parsePositiveNumber(line.percentText));
      const eurInput = parsePositiveNumber(line.amountText);
      const estimatedEur = isPct ? roundTo2(bal * (pctInput / 100)) : eurInput;
      const estimatedPct = isPct
        ? pctInput
        : bal > 0
          ? roundTo2((eurInput / bal) * 100)
          : null;
      return {
        id: line.id,
        estimatedEur,
        estimatedPct,
        projectedBalanceEur: bal,
      };
    });

    const totalEur = roundTo2(rows.reduce((s, r) => s + r.estimatedEur, 0));
    const totalPct =
      estimatedInvestedPoolAtOpDate > 0
        ? roundTo2((totalEur / estimatedInvestedPoolAtOpDate) * 100)
        : 0;

    return {
      byId: new Map(rows.map((r) => [r.id, r])),
      totalEur,
      totalPct,
      propEstimatedEur: totalEur,
      propEstimatedPct: totalPct,
    };
  }, [
    buyBudgetBaseEur,
    editor,
    estimatedBalancesAtOpDate,
    estimatedInvestedPoolAtOpDate,
  ]);

  // Resumen acumulado a fecha de fin (Compras, Ventas, Transferencias y Gastos finitos; excluido si va a ∞)
  const editorHorizonSummary = useMemo<HorizonSummaryData | null>(() => {
    if (!editor) return null;
    if (editor.frequency !== 'once' && editor.endMode === 'next_operation') {
      return null;
    }

    const parsedExpenseAnnualChange = Math.max(
      -50,
      Math.min(
        100,
        parseOptionalNumber(editor.expenseAnnualChangePctText) ??
          activeInflationPct,
      ),
    );

    const sched = computeScheduleMultipliers(
      editor.frequency,
      previewStartDate,
      editor.frequency === 'once' ? previewStartDate : previewEndDate,
      todayKey,
      activeInflationPct,
      editor.kind === 'expense' && editor.frequency !== 'once'
        ? {
            adjustForInflation: editor.adjustForInflation,
            annualChangeEnabled: editor.expenseAnnualChangeEnabled,
            annualChangePct: parsedExpenseAnnualChange,
          }
        : undefined,
    );
    if (!sched) return null;

    const getLineLabel = (draft: DraftLine): string => {
      if (draft.selectionKey === SALARY_CASH_ID) return SALARY_CASH_NAME;
      const h = state.holdings.find((x) => x.id === draft.selectionKey);
      if (h) return h.name;
      const planned = plannedSimAssets.find(
        (a) => a.assetId === draft.selectionKey,
      );
      if (planned) return planned.assetName;
      if (
        draft.selectionKey === CATALOG_SELECTION_KEY &&
        draft.catalogSelection
      ) {
        return draft.catalogSelection.assetName;
      }
      return (
        draft.customName.trim() ||
        `Nuevo ${CATEGORY_METADATA[draft.customCategory].shortLabel}`
      );
    };

    const aggregateRows = (
      entries: readonly {
        readonly key: string;
        readonly label: string;
        readonly baseEur: number;
        readonly nominalEur: number;
      }[],
    ): HorizonSummaryRow[] => {
      const map = new Map<
        string,
        { label: string; baseEur: number; nominalEur: number }
      >();
      for (const e of entries) {
        if (e.baseEur <= 0 && e.nominalEur <= 0) continue;
        const prev = map.get(e.key);
        if (prev) {
          prev.baseEur = roundTo2(prev.baseEur + e.baseEur);
          prev.nominalEur = roundTo2(prev.nominalEur + e.nominalEur);
        } else {
          map.set(e.key, {
            label: e.label,
            baseEur: roundTo2(e.baseEur),
            nominalEur: roundTo2(e.nominalEur),
          });
        }
      }
      return [...map.entries()].map(([id, v]) => ({
        id,
        label: v.label,
        baseEur: v.baseEur,
        nominalEur: v.nominalEur,
      }));
    };

    const targetDateLabel =
      editor.frequency === 'once'
        ? formatDateFull(previewStartDate)
        : previewEndDate
          ? formatDateFull(previewEndDate)
          : '';

    const ipcRateLabel = `+IPC ${activeInflationPct.toLocaleString('es-ES')}%`;

    // 1. GASTO (cuota fija tras el inicio por defecto, o variable ±X%/año)
    if (editor.kind === 'expense') {
      const perExec = parsePositiveNumber(editor.expenseAmountText);
      if (perExec <= 0) return null;
      const baseTotal = roundTo2(perExec * sched.baseMultiplier);
      const nominalTotal = roundTo2(perExec * sched.ipcMultiplier);
      const showsAdjusted = Math.abs(nominalTotal - baseTotal) > 0.05;

      const badgeParts = [sched.periodLabel];
      if (editor.adjustForInflation && activeInflationPct > 0) {
        badgeParts.push(
          editor.frequency === 'once'
            ? ipcRateLabel
            : `${ipcRateLabel} al inicio`,
        );
      }
      if (editor.frequency !== 'once') {
        badgeParts.push(
          editor.expenseAnnualChangeEnabled
            ? `cuota ${formatSignedRatePct(parsedExpenseAnnualChange)}/a`
            : 'cuota fija',
        );
      }

      const adjustedLabel =
        editor.frequency !== 'once' && editor.expenseAnnualChangeEnabled
          ? editor.adjustForInflation
            ? 'con +IPC y variación'
            : `con ${formatSignedRatePct(parsedExpenseAnnualChange)}/a`
          : 'con +IPC';

      return {
        title:
          editor.frequency === 'once'
            ? `Resumen del gasto (${targetDateLabel})`
            : `Resumen a fecha de fin (${targetDateLabel})`,
        periodBadge: badgeParts.join(' · '),
        totalLabel: 'Total gastado',
        baseTotalEur: baseTotal,
        nominalTotalEur: nominalTotal,
        showsIpc: showsAdjusted,
        adjustedLabel,
        isApprox: false,
        primaryRows: [],
      };
    }

    // 2. TRANSFERENCIA (siempre única)
    if (editor.kind === 'transfer' && transferPreview) {
      const isSrcPct = editor.transferSourceMode === 'percent';
      const showsIpc =
        !isSrcPct &&
        editor.adjustForInflation &&
        activeInflationPct > 0 &&
        Math.abs(sched.ipcMultiplier - 1) > 0.001;
      const mult = showsIpc ? sched.ipcMultiplier : 1;

      const srcRows = aggregateRows(
        editor.sourceLines.map((line) => {
          const base = transferPreview.sourceById.get(line.id)?.estimatedEur ?? 0;
          return {
            key: `src-${line.selectionKey}-${getLineLabel(line)}`,
            label: getLineLabel(line),
            baseEur: base,
            nominalEur: roundTo2(base * mult),
          };
        }),
      );

      const dstRows = aggregateRows(
        editor.lines.map((line) => {
          const base = transferPreview.destById.get(line.id)?.estimatedEur ?? 0;
          return {
            key: `dst-${line.selectionKey}-${getLineLabel(line)}`,
            label: getLineLabel(line),
            baseEur: base,
            nominalEur: roundTo2(base * mult),
          };
        }),
      );

      const baseTotal = transferPreview.totalSourceEur;
      if (baseTotal <= 0 && srcRows.length === 0 && dstRows.length === 0) {
        return null;
      }

      return {
        title: `Resumen de la transferencia (${targetDateLabel})`,
        periodBadge: showsIpc ? `Única · ${ipcRateLabel}` : 'Única',
        totalLabel: 'Total transferido (bruto)',
        baseTotalEur: baseTotal,
        nominalTotalEur: roundTo2(baseTotal * mult),
        showsIpc,
        isApprox: isSrcPct,
        primaryRowsTitle: 'Retirado de orígenes',
        primaryRows: srcRows,
        secondaryRowsTitle: 'Ingresado en destinos (bruto)',
        secondaryRows: dstRows,
      };
    }

    // 3. COMPRA
    if (editor.kind === 'buy' && buySellPreview) {
      const isPct = editor.opValueMode === 'percent';
      const cashflowTracksIpc =
        simulationPlan.cashflow.salaryTracksInflation &&
        simulationPlan.cashflow.expensesTrackInflation;
      const tracksIpc = isPct
        ? editor.frequency !== 'once' && cashflowTracksIpc
        : editor.adjustForInflation;
      const showsIpc =
        tracksIpc &&
        activeInflationPct > 0 &&
        Math.abs(sched.ipcMultiplier - sched.baseMultiplier) > 0.001;

      const assetRows = aggregateRows(
        editor.lines.map((line) => {
          const perExec = buySellPreview.byId.get(line.id)?.estimatedEur ?? 0;
          const base = roundTo2(perExec * sched.baseMultiplier);
          const nom = showsIpc ? roundTo2(perExec * sched.ipcMultiplier) : base;
          return {
            key: `buy-${line.selectionKey}-${getLineLabel(line)}`,
            label: getLineLabel(line),
            baseEur: base,
            nominalEur: nom,
          };
        }),
      );

      const baseTotal = roundTo2(
        assetRows.reduce((sum, r) => sum + r.baseEur, 0),
      );
      const nominalTotal = roundTo2(
        assetRows.reduce((sum, r) => sum + r.nominalEur, 0),
      );
      if (baseTotal <= 0) return null;

      return {
        title:
          editor.frequency === 'once'
            ? `Resumen de la compra (${targetDateLabel})`
            : `Resumen a fecha de fin (${targetDateLabel})`,
        periodBadge: showsIpc
          ? `${sched.periodLabel} · ${ipcRateLabel}`
          : sched.periodLabel,
        totalLabel: 'Total invertido (aportaciones)',
        baseTotalEur: baseTotal,
        nominalTotalEur: nominalTotal,
        showsIpc,
        isApprox: isPct,
        primaryRowsTitle: 'Ingresado en cada activo',
        primaryRows: assetRows,
        footnote:
          editor.frequency !== 'once'
            ? 'Suma de capital aportado (sin contar la rentabilidad futura del activo).'
            : undefined,
      };
    }

    // 4. VENTA / RETIRADA (finita)
    if (editor.kind === 'sell' && buySellPreview) {
      const isPct = editor.opValueMode === 'percent';
      const basisWord = editor.amountBasis === 'net' ? 'netos' : 'brutos';
      const showsIpc =
        !isPct &&
        editor.adjustForInflation &&
        activeInflationPct > 0 &&
        Math.abs(sched.ipcMultiplier - sched.baseMultiplier) > 0.001;

      if (editor.sellAllocationMode === 'proportional') {
        const perExec = buySellPreview.propEstimatedEur;
        if (perExec <= 0) return null;
        const baseTotal = roundTo2(perExec * sched.baseMultiplier);
        const nominalTotal = showsIpc
          ? roundTo2(perExec * sched.ipcMultiplier)
          : baseTotal;

        return {
          title:
            editor.frequency === 'once'
              ? `Resumen de la venta (${targetDateLabel})`
              : `Resumen a fecha de fin (${targetDateLabel})`,
          periodBadge: showsIpc
            ? `${sched.periodLabel} · ${ipcRateLabel}`
            : sched.periodLabel,
          totalLabel: `Total retirado (${basisWord})`,
          baseTotalEur: baseTotal,
          nominalTotalEur: nominalTotal,
          showsIpc,
          isApprox: isPct,
          primaryRows: [],
          footnote: isPct
            ? 'Estimación orientativa basada en el patrimonio proyectado al inicio (el importe real variará según evolucione el saldo).'
            : 'Repartido proporcionalmente entre tus inversiones activas.',
        };
      }

      const assetRows = aggregateRows(
        editor.lines.map((line) => {
          const perExec = buySellPreview.byId.get(line.id)?.estimatedEur ?? 0;
          const base = roundTo2(perExec * sched.baseMultiplier);
          const nom = showsIpc ? roundTo2(perExec * sched.ipcMultiplier) : base;
          return {
            key: `sell-${line.selectionKey}-${getLineLabel(line)}`,
            label: getLineLabel(line),
            baseEur: base,
            nominalEur: nom,
          };
        }),
      );

      const baseTotal = roundTo2(
        assetRows.reduce((sum, r) => sum + r.baseEur, 0),
      );
      const nominalTotal = roundTo2(
        assetRows.reduce((sum, r) => sum + r.nominalEur, 0),
      );
      if (baseTotal <= 0) return null;

      return {
        title:
          editor.frequency === 'once'
            ? `Resumen de la venta (${targetDateLabel})`
            : `Resumen a fecha de fin (${targetDateLabel})`,
        periodBadge: showsIpc
          ? `${sched.periodLabel} · ${ipcRateLabel}`
          : sched.periodLabel,
        totalLabel: `Total retirado (${basisWord})`,
        baseTotalEur: baseTotal,
        nominalTotalEur: nominalTotal,
        showsIpc,
        isApprox: isPct,
        primaryRowsTitle: `Retirado de cada activo (${basisWord})`,
        primaryRows: assetRows,
        footnote: isPct
          ? 'Estimación orientativa según el saldo proyectado al inicio (el % real se aplica al saldo de cada periodo).'
          : undefined,
      };
    }

    return null;
  }, [
    activeInflationPct,
    buySellPreview,
    editor,
    plannedSimAssets,
    previewEndDate,
    previewStartDate,
    simulationPlan.cashflow.expensesTrackInflation,
    simulationPlan.cashflow.salaryTracksInflation,
    state.holdings,
    todayKey,
    transferPreview,
  ]);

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
        opValueMode: 'eur',
        taxOverride: 'auto',
      };
    });
  };

  const handleSwitchOpValueMode = (nextMode: OperationValueMode) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.opValueMode === nextMode) return prev;

      if (prev.kind === 'buy') {
        const base =
          prev.frequency === 'once'
            ? (estimatedBalancesAtOpDate[prev.cashAccount.selectionKey] ?? 0)
            : prev.frequency === 'annual'
              ? cashflowTotals.annualInvertibleEur
              : cashflowTotals.monthlyInvertibleEur;

        if (nextMode === 'percent') {
          return {
            ...prev,
            opValueMode: 'percent',
            adjustForInflation: false,
            lines: prev.lines.map((l) => {
              const eur = parsePositiveNumber(l.amountText);
              const pct =
                base > 0
                  ? Math.min(100, roundTo2((eur / base) * 100))
                  : Math.min(100, parsePositiveNumber(l.percentText) || 20);
              return { ...l, percentText: String(pct) };
            }),
          };
        }

        return {
          ...prev,
          opValueMode: 'eur',
          lines: prev.lines.map((l) => {
            const pct = parsePositiveNumber(l.percentText);
            const eur =
              base > 0
                ? roundTo2(base * (pct / 100))
                : parsePositiveNumber(l.amountText);
            return { ...l, amountText: String(eur) };
          }),
        };
      }

      if (prev.kind === 'sell') {
        if (prev.sellAllocationMode === 'proportional') {
          const pool = estimatedInvestedPoolAtOpDate;
          if (nextMode === 'percent') {
            const eur = parsePositiveNumber(prev.totalAmountText);
            const pct =
              pool > 0
                ? Math.min(100, roundTo2((eur / pool) * 100))
                : prev.frequency === 'monthly'
                  ? 0.33
                  : 4;
            return {
              ...prev,
              opValueMode: 'percent',
              adjustForInflation: false,
              totalPercentText: String(pct),
            };
          }

          const pct = Math.min(100, parsePositiveNumber(prev.totalPercentText));
          const eur =
            pool > 0
              ? roundTo2(pool * (pct / 100))
              : parsePositiveNumber(prev.totalAmountText);
          return {
            ...prev,
            opValueMode: 'eur',
            totalAmountText: String(eur),
          };
        }

        // Venta por activo
        if (nextMode === 'percent') {
          return {
            ...prev,
            opValueMode: 'percent',
            adjustForInflation: false,
            lines: prev.lines.map((l) => {
              const bal = estimatedBalancesAtOpDate[l.selectionKey] ?? 0;
              const eur = parsePositiveNumber(l.amountText);
              const pct =
                bal > 0
                  ? Math.min(100, roundTo2((eur / bal) * 100))
                  : Math.min(100, parsePositiveNumber(l.percentText) || 10);
              return { ...l, percentText: String(pct) };
            }),
          };
        }

        return {
          ...prev,
          opValueMode: 'eur',
          lines: prev.lines.map((l) => {
            const bal = estimatedBalancesAtOpDate[l.selectionKey] ?? 0;
            const pct = Math.min(100, parsePositiveNumber(l.percentText));
            const eur =
              bal > 0
                ? roundTo2(bal * (pct / 100))
                : parsePositiveNumber(l.amountText);
            return { ...l, amountText: String(eur) };
          }),
        };
      }

      return prev;
    });
  };

  const handleSwitchTransferSourceMode = (nextMode: TransferValueMode) => {
    setFormError(null);
    setEditor((prev) => {
      if (!prev || prev.transferSourceMode === nextMode) return prev;

      if (nextMode === 'eur') {
        const convertedSources = prev.sourceLines.map((line) => {
          const bal = estimatedBalancesAtOpDate[line.selectionKey] ?? 0;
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
        const bal = estimatedBalancesAtOpDate[line.selectionKey] ?? 0;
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

      const potEur = roundTo2(
        prev.sourceLines.reduce((sum, sLine) => {
          if (prev.transferSourceMode === 'eur') {
            return sum + parsePositiveNumber(sLine.amountText);
          }
          const bal = estimatedBalancesAtOpDate[sLine.selectionKey] ?? 0;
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

  const computeRemainingDestPercent = (
    lines: readonly DraftLine[],
    kind: OperationKind,
  ): string => {
    if (kind === 'sell') return '10';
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
      const remPct = computeRemainingDestPercent(prev.lines, prev.kind);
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
    const remPct = editor
      ? computeRemainingDestPercent(editor.lines, editor.kind)
      : '10';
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
    const remPct = editor
      ? computeRemainingDestPercent(editor.lines, editor.kind)
      : '10';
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
    options?: { readonly valueMode?: OperationValueMode },
  ): OperationAssetLine => {
    const isPct = options?.valueMode === 'percent';
    const amountEur = isPct ? 0 : parsePositiveNumber(draft.amountText);
    const percent = isPct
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
    const isBuyOrSell = editor.kind === 'buy' || editor.kind === 'sell';
    const opValueMode = isBuyOrSell ? editor.opValueMode : 'eur';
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
        .map((s) => resolveDraftLineToDomain(s, { valueMode: sourceMode }))
        .filter((s) =>
          sourceMode === 'percent' ? (s.percent ?? 0) > 0 : s.amountEur > 0,
        );

      domainLines = editor.lines
        .map((l) => resolveDraftLineToDomain(l, { valueMode: destMode }))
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
        .map((l) => resolveDraftLineToDomain(l, { valueMode: opValueMode }))
        .filter((l) =>
          opValueMode === 'percent' ? (l.percent ?? 0) > 0 : l.amountEur > 0,
        );

      if (domainLines.length === 0) {
        setFormError(
          opValueMode === 'percent'
            ? 'Añade al menos un activo con un porcentaje mayor que 0%.'
            : 'Añade al menos un activo con un importe mayor que 0 €.',
        );
        return;
      }

      if (editor.kind === 'buy' && opValueMode === 'percent') {
        const buyPctSum = roundTo2(
          domainLines.reduce((sum, l) => sum + (l.percent ?? 0), 0),
        );
        if (buyPctSum > 100.01) {
          setFormError(
            `La suma de porcentajes de compra (${buyPctSum.toLocaleString('es-ES')}%) no puede superar el 100%.`,
          );
          return;
        }
      }

      if (editor.kind === 'sell' && opValueMode === 'percent') {
        const pctByAsset = new Map<string, number>();
        for (const l of domainLines) {
          const nextPct = (pctByAsset.get(l.assetId) ?? 0) + (l.percent ?? 0);
          if (nextPct > 100.01) {
            setFormError(
              `No puedes vender más del 100% de "${l.assetName}" (actual: ${roundTo2(nextPct)}%).`,
            );
            return;
          }
          pctByAsset.set(l.assetId, nextPct);
        }
      }
    }

    const proportionalTotalAmt =
      isProportionalSell && opValueMode === 'eur'
        ? parsePositiveNumber(editor.totalAmountText)
        : undefined;
    const proportionalTotalPct =
      isProportionalSell && opValueMode === 'percent'
        ? Math.min(100, parsePositiveNumber(editor.totalPercentText))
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
      opValueMode === 'eur' &&
      (!proportionalTotalAmt || proportionalTotalAmt <= 0)
    ) {
      setFormError('Introduce un importe total a retirar mayor que 0 €.');
      return;
    }

    if (
      isProportionalSell &&
      opValueMode === 'percent' &&
      (!proportionalTotalPct || proportionalTotalPct <= 0)
    ) {
      setFormError('Introduce un porcentaje a retirar mayor que 0%.');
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

    const isPeriodicExpense =
      editor.kind === 'expense' && editor.frequency !== 'once';
    const parsedExpenseAnnualChange = Math.max(
      -50,
      Math.min(
        100,
        parseOptionalNumber(editor.expenseAnnualChangePctText) ??
          activeInflationPct,
      ),
    );

    const isPercentageScaledOp =
      (isTransfer && sourceMode === 'percent') ||
      (isBuyOrSell && opValueMode === 'percent');

    const defaultTitle = `${KIND_META[editor.kind].label} ${FREQUENCY_LABELS[editor.frequency].toLowerCase()}`;
    const builtOp: FutureOperation = {
      id: editor.operationId ?? createId('op'),
      name: editor.name.trim() || defaultTitle,
      frequency: editor.frequency,
      kind: editor.kind,
      start: startSpec,
      ...(endSpec ? { end: endSpec } : {}),
      adjustForInflation: isPercentageScaledOp
        ? false
        : editor.adjustForInflation,
      ...(isPeriodicExpense
        ? {
            expenseAnnualChangeEnabled: editor.expenseAnnualChangeEnabled,
            ...(editor.expenseAnnualChangeEnabled
              ? { expenseAnnualChangePct: parsedExpenseAnnualChange }
              : {}),
          }
        : {}),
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
      ...(isBuyOrSell ? { valueMode: opValueMode } : {}),
      ...(editor.kind === 'sell'
        ? {
            sellAllocationMode: editor.sellAllocationMode,
            amountBasis: editor.amountBasis,
            ...(isProportionalSell && proportionalTotalAmt !== undefined
              ? { totalAmountEur: proportionalTotalAmt }
              : {}),
            ...(isProportionalSell && proportionalTotalPct !== undefined
              ? { totalPercent: proportionalTotalPct }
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
          `Las compras periódicas simultáneas (${formatEur(budgetCheck.peakMonthlyBuyEur, false)}/mes) superan tu máximo dinero invertible de ${formatEur(budgetCheck.monthlyInvertibleEur, false)}/mes${budgetCheck.excessEur > 0 ? ` en ${formatEur(budgetCheck.excessEur, false)}/mes` : ''}.`,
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
    if (editor.kind === 'transfer') {
      return transferPreview?.totalSourceEur ?? 0;
    }
    return buySellPreview?.totalEur ?? 0;
  }, [buySellPreview, editor, transferPreview]);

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
                        ? 'Ej: Hipoteca casa, Compra coche, Reforma...'
                        : editor.kind === 'sell'
                          ? 'Ej: Vivir de rentas, Retirada parcial...'
                          : editor.kind === 'transfer'
                            ? 'Ej: Escudo RF (20% ACWI → Bonos)...'
                            : 'Ej: Aporte mensual, Colchón remunerado...'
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                        {editor.kind === 'sell'
                          ? 'Cuenta de efectivo destino'
                          : 'Cuenta de efectivo origen'}
                      </span>
                      {editor.kind === 'buy' && editor.frequency === 'once' && (
                        <span className="tabular-nums-pro text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Disponible aprox.:{' '}
                          {formatEur(buyBudgetBaseEur, privacyMode)}
                        </span>
                      )}
                    </div>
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

                {/* Banner de máximo dinero invertible en Compras periódicas */}
                {isEditorPeriodicBuy && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-200">
                        Máximo dinero invertible:
                      </span>
                      <span className="tabular-nums-pro font-bold text-emerald-700 dark:text-emerald-300">
                        {formatEur(
                          cashflowTotals.monthlyInvertibleEur,
                          privacyMode,
                        )}
                        /mes ·{' '}
                        {formatEur(
                          cashflowTotals.annualInvertibleEur,
                          privacyMode,
                        )}
                        /año
                      </span>
                    </div>
                    {cashflowTotals.monthlyRoutedEur > 0 && (
                      <p className="tabular-nums-pro mt-0.5 text-[10px] text-emerald-700/85 dark:text-emerald-300/85">
                        De ese tope,{' '}
                        <strong>
                          {formatEur(cashflowTotals.monthlyRoutedEur, privacyMode)}
                          /mes
                        </strong>{' '}
                        ({formatPercent(cashflowTotals.routedSalaryPct, 1)} del
                        sueldo) se desvían a tus cuentas · Libre sin tocarlo:{' '}
                        <strong>
                          {formatEur(
                            cashflowTotals.monthlyFreeCashPoolEur,
                            privacyMode,
                          )}
                          /mes
                        </strong>
                        .
                      </p>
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
                          onClick={() => {
                            setFormError(null);
                            setEditor((prev) =>
                              prev
                                ? { ...prev, sellAllocationMode: 'proportional' }
                                : null,
                            );
                          }}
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
                          onClick={() => {
                            setFormError(null);
                            setEditor((prev) =>
                              prev
                                ? { ...prev, sellAllocationMode: 'custom' }
                                : null,
                            );
                          }}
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

                {/* 8. Importe / Activos (Gasto, Venta proporcional en €/%, Compras en €/%, Ventas por activo en €/%, Destinos de transfer en %/€) */}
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="op-prop-sell-amount"
                        className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400"
                      >
                        {editor.opValueMode === 'percent'
                          ? `Porcentaje ${editor.amountBasis === 'net' ? 'NETO' : 'BRUTO'} a retirar (${
                              editor.frequency === 'monthly'
                                ? '%/mes'
                                : editor.frequency === 'annual'
                                  ? '%/año'
                                  : '% único'
                            })`
                          : `Importe total ${editor.amountBasis === 'net' ? 'NETO' : 'BRUTO'} a retirar (${
                              editor.frequency === 'monthly'
                                ? '€/mes'
                                : editor.frequency === 'annual'
                                  ? '€/año'
                                  : '€ único'
                            })`}
                      </label>

                      <div
                        role="group"
                        aria-label="Modo de retirada proporcional"
                        className="inline-flex rounded-lg border border-indigo-500/35 bg-white p-0.5 dark:bg-slate-900"
                      >
                        <button
                          type="button"
                          onClick={() => handleSwitchOpValueMode('eur')}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                            editor.opValueMode === 'eur'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          €
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchOpValueMode('percent')}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                            editor.opValueMode === 'percent'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          %
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <input
                        id="op-prop-sell-amount"
                        type="text"
                        inputMode="decimal"
                        value={
                          editor.opValueMode === 'percent'
                            ? editor.totalPercentText
                            : editor.totalAmountText
                        }
                        onChange={(e) => {
                          setFormError(null);
                          setEditor((prev) =>
                            prev
                              ? prev.opValueMode === 'percent'
                                ? { ...prev, totalPercentText: e.target.value }
                                : { ...prev, totalAmountText: e.target.value }
                              : null,
                          );
                        }}
                        className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-7 pl-2.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">
                        {editor.opValueMode === 'percent' ? '%' : '€'}
                      </span>
                    </div>

                    {buySellPreview && (
                      <p className="tabular-nums-pro text-[10px] text-slate-600 dark:text-slate-300">
                        {editor.opValueMode === 'percent' ? (
                          <>
                            Equivale aprox. a{' '}
                            <strong>
                              ≈{' '}
                              {formatEur(
                                buySellPreview.propEstimatedEur,
                                privacyMode,
                              )}
                              {editor.frequency === 'monthly'
                                ? '/mes'
                                : editor.frequency === 'annual'
                                  ? '/año'
                                  : ''}
                            </strong>{' '}
                            sobre ~
                            {formatCompactEur(
                              estimatedInvestedPoolAtOpDate,
                              privacyMode,
                            )}{' '}
                            invertidos en {previewStartDate.slice(0, 4)}
                            {editor.frequency === 'monthly'
                              ? ` (${formatPercent(parsePositiveNumber(editor.totalPercentText) * 12, 2)}/año)`
                              : ''}
                          </>
                        ) : buySellPreview.propEstimatedPct !== null ? (
                          <>
                            ≈{' '}
                            <strong>
                              {formatPercent(buySellPreview.propEstimatedPct, 2)}
                            </strong>
                            {editor.frequency === 'monthly'
                              ? `/mes (${formatPercent(buySellPreview.propEstimatedPct * 12, 2)}/año)`
                              : editor.frequency === 'annual'
                                ? '/año'
                                : ''}{' '}
                            sobre ~
                            {formatCompactEur(
                              estimatedInvestedPoolAtOpDate,
                              privacyMode,
                            )}{' '}
                            invertidos en {previewStartDate.slice(0, 4)}
                          </>
                        ) : (
                          'Se vende proporcionalmente según el peso real de cada inversión activa en ese mes.'
                        )}
                      </p>
                    )}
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
                            : editor.opValueMode === 'percent'
                              ? editor.frequency === 'once'
                                ? 'Activos a comprar (% de la cuenta)'
                                : 'Activos a comprar (% del máx. invertible)'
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`tabular-nums-pro text-xs font-bold ${
                              editor.kind === 'buy' &&
                              editor.opValueMode === 'percent' &&
                              (buySellPreview?.totalPct ?? 0) > 100.01
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-indigo-600 dark:text-indigo-300'
                            }`}
                          >
                            {editor.kind === 'buy' &&
                            editor.opValueMode === 'percent' ? (
                              <>
                                {formatPercent(buySellPreview?.totalPct ?? 0, 1)}{' '}
                                (≈ {formatEur(editorTotalEur, privacyMode)}
                                {editor.frequency === 'monthly'
                                  ? '/mes'
                                  : editor.frequency === 'annual'
                                    ? '/año'
                                    : ''}
                                )
                              </>
                            ) : (
                              <>
                                Total:{' '}
                                {editor.opValueMode === 'percent' ? '≈ ' : ''}
                                {formatEur(editorTotalEur, privacyMode)}
                                {editor.frequency === 'monthly'
                                  ? '/mes'
                                  : editor.frequency === 'annual'
                                    ? '/año'
                                    : ''}
                              </>
                            )}
                          </span>

                          {/* Switch € (default) | % para Compras y Ventas por activo */}
                          <div
                            role="group"
                            aria-label="Cambiar entre euros y porcentaje"
                            className="inline-flex rounded-lg border border-indigo-500/35 bg-white p-0.5 dark:bg-slate-900"
                          >
                            <button
                              type="button"
                              onClick={() => handleSwitchOpValueMode('eur')}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                                editor.opValueMode === 'eur'
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                              }`}
                            >
                              €
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSwitchOpValueMode('percent')}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-all ${
                                editor.opValueMode === 'percent'
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                              }`}
                            >
                              %
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      {editor.lines.map((line) => {
                        const isLinePctMode =
                          editor.kind === 'transfer'
                            ? editor.transferDestMode === 'percent'
                            : editor.opValueMode === 'percent';
                        const isTransferSrcPct =
                          editor.kind === 'transfer' &&
                          editor.transferSourceMode === 'percent';
                        const destInfo =
                          editor.kind === 'transfer'
                            ? transferPreview?.destById.get(line.id)
                            : undefined;
                        const buySellInfo =
                          editor.kind === 'buy' || editor.kind === 'sell'
                            ? buySellPreview?.byId.get(line.id)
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
                                    isLinePctMode
                                      ? line.percentText
                                      : line.amountText
                                  }
                                  aria-label={
                                    isLinePctMode
                                      ? 'Porcentaje'
                                      : 'Importe en euros'
                                  }
                                  onChange={(e) =>
                                    handleLineUpdate(
                                      line.id,
                                      isLinePctMode
                                        ? { percentText: e.target.value }
                                        : { amountText: e.target.value },
                                    )
                                  }
                                  className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                />
                                <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                                  {isLinePctMode ? '%' : '€'}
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
                                {isLinePctMode ? (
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

                            {/* Estimación en Compras y Ventas por activo */}
                            {buySellInfo && editor.kind === 'buy' && (
                              <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                                {isLinePctMode ? (
                                  <>
                                    ≈{' '}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {formatEur(
                                        buySellInfo.estimatedEur,
                                        privacyMode,
                                      )}
                                      {editor.frequency === 'monthly'
                                        ? '/mes'
                                        : editor.frequency === 'annual'
                                          ? '/año'
                                          : ''}
                                    </strong>{' '}
                                    (sobre{' '}
                                    {formatCompactEur(
                                      buySellInfo.projectedBalanceEur,
                                      privacyMode,
                                    )}
                                    {editor.frequency === 'once'
                                      ? ' en cuenta'
                                      : ' máx. invertible'}
                                    )
                                  </>
                                ) : buySellInfo.estimatedPct !== null ? (
                                  <>
                                    Equivale al{' '}
                                    <strong>
                                      {formatPercent(
                                        buySellInfo.estimatedPct,
                                        1,
                                      )}
                                    </strong>{' '}
                                    de tu{' '}
                                    {editor.frequency === 'once'
                                      ? 'cuenta origen'
                                      : 'máx. invertible'}
                                  </>
                                ) : null}
                              </p>
                            )}

                            {buySellInfo && editor.kind === 'sell' && (
                              <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                                {isLinePctMode ? (
                                  <>
                                    ≈{' '}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {formatEur(
                                        buySellInfo.estimatedEur,
                                        privacyMode,
                                      )}
                                    </strong>{' '}
                                    (de ~
                                    {formatCompactEur(
                                      buySellInfo.projectedBalanceEur,
                                      privacyMode,
                                    )}{' '}
                                    proyectados en{' '}
                                    {previewStartDate.slice(0, 4)})
                                  </>
                                ) : buySellInfo.estimatedPct !== null ? (
                                  <>
                                    ≈{' '}
                                    <strong>
                                      {formatPercent(
                                        buySellInfo.estimatedPct,
                                        1,
                                      )}
                                    </strong>{' '}
                                    del saldo proyectado (~
                                    {formatCompactEur(
                                      buySellInfo.projectedBalanceEur,
                                      privacyMode,
                                    )}
                                    )
                                  </>
                                ) : (
                                  <>
                                    Saldo proyectado en{' '}
                                    {previewStartDate.slice(0, 4)}: 0,00 €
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
                        Esta operación:{' '}
                        <strong>
                          {formatEur(editorMonthlyBuyEq, privacyMode)}/mes
                        </strong>{' '}
                        de {formatEur(cashflowTotals.monthlyInvertibleEur, privacyMode)}
                        /mes máx. invertible
                      </p>
                    )}
                  </div>
                )}

                {/* 8.5 Resumen acumulado a fecha de fin (oculto automáticamente en operaciones hasta ∞) */}
                {editorHorizonSummary && (
                  <div className="space-y-2 rounded-xl border border-indigo-500/35 bg-indigo-500/7 p-2.5 dark:bg-indigo-950/35">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold tracking-wider text-indigo-700 uppercase dark:text-indigo-300">
                        {editorHorizonSummary.title}
                      </span>
                      <span className="tabular-nums-pro rounded-full bg-indigo-500/15 px-2 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-200">
                        {editorHorizonSummary.periodBadge}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-slate-900/75">
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        {editorHorizonSummary.totalLabel}
                      </span>
                      <div className="tabular-nums-pro text-right">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {editorHorizonSummary.isApprox ? '≈ ' : ''}
                          {formatEur(
                            editorHorizonSummary.baseTotalEur,
                            privacyMode,
                          )}
                        </span>
                        {editorHorizonSummary.showsIpc && (
                          <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            ({editorHorizonSummary.adjustedLabel ?? 'con +IPC'}:
                            ≈{' '}
                            {formatEur(
                              editorHorizonSummary.nominalTotalEur,
                              privacyMode,
                            )}
                            )
                          </span>
                        )}
                      </div>
                    </div>

                    {editorHorizonSummary.primaryRows.length > 0 && (
                      <div className="space-y-1">
                        {editorHorizonSummary.primaryRowsTitle && (
                          <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            {editorHorizonSummary.primaryRowsTitle}:
                          </p>
                        )}
                        <div className="divide-y divide-slate-200/70 rounded-lg border border-slate-200/80 bg-white/75 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/65">
                          {editorHorizonSummary.primaryRows.map((row) => (
                            <div
                              key={row.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1 text-[10px]"
                            >
                              <span className="min-w-0 truncate font-medium text-slate-700 dark:text-slate-200">
                                {row.label}
                              </span>
                              <span className="tabular-nums-pro shrink-0 text-right">
                                <strong className="text-slate-900 dark:text-white">
                                  {editorHorizonSummary.isApprox ? '≈ ' : ''}
                                  {formatEur(row.baseEur, privacyMode)}
                                </strong>
                                {editorHorizonSummary.showsIpc && (
                                  <span className="ml-1 font-semibold text-amber-600 dark:text-amber-300">
                                    (+IPC: ≈{' '}
                                    {formatCompactEur(
                                      row.nominalEur,
                                      privacyMode,
                                    )}
                                    )
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {editorHorizonSummary.secondaryRows &&
                      editorHorizonSummary.secondaryRows.length > 0 && (
                        <div className="space-y-1">
                          {editorHorizonSummary.secondaryRowsTitle && (
                            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {editorHorizonSummary.secondaryRowsTitle}:
                            </p>
                          )}
                          <div className="divide-y divide-slate-200/70 rounded-lg border border-slate-200/80 bg-white/75 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/65">
                            {editorHorizonSummary.secondaryRows.map((row) => (
                              <div
                                key={row.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1 text-[10px]"
                              >
                                <span className="min-w-0 truncate font-medium text-slate-700 dark:text-slate-200">
                                  {row.label}
                                </span>
                                <span className="tabular-nums-pro shrink-0 text-right">
                                  <strong className="text-slate-900 dark:text-white">
                                    {editorHorizonSummary.isApprox ? '≈ ' : ''}
                                    {formatEur(row.baseEur, privacyMode)}
                                  </strong>
                                  {editorHorizonSummary.showsIpc && (
                                    <span className="ml-1 font-semibold text-amber-600 dark:text-amber-300">
                                      (+IPC: ≈{' '}
                                      {formatCompactEur(
                                        row.nominalEur,
                                        privacyMode,
                                      )}
                                      )
                                    </span>
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {editorHorizonSummary.footnote && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        {editorHorizonSummary.footnote}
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

                {/* 10. Ajuste por inflación (solo cuando el importe está en € fijos) */}
                {!(
                  (editor.kind === 'transfer' &&
                    editor.transferSourceMode === 'percent') ||
                  ((editor.kind === 'buy' || editor.kind === 'sell') &&
                    editor.opValueMode === 'percent')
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
                    <span>
                      {editor.kind === 'expense' && editor.frequency !== 'once'
                        ? 'Ajustar cuota inicial con la inflación hasta la fecha de inicio'
                        : 'Ajustar importe con la inflación cada año'}
                    </span>
                  </label>
                )}

                {/* 10.5 Solo en gastos periódicos: variar cuota cada año ±X% (default desactivado = cuota fija) */}
                {editor.kind === 'expense' && editor.frequency !== 'once' && (
                  <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 select-none dark:text-slate-200">
                        <input
                          type="checkbox"
                          checked={editor.expenseAnnualChangeEnabled}
                          onChange={(e) =>
                            setEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    expenseAnnualChangeEnabled:
                                      e.target.checked,
                                  }
                                : null,
                            )
                          }
                          className="h-3.5 w-3.5 rounded accent-indigo-600"
                        />
                        <span>
                          Variar la cuota{' '}
                          {editor.frequency === 'monthly'
                            ? 'mensual'
                            : 'anual'}{' '}
                          cada año
                        </span>
                      </label>

                      <div className="relative w-22 shrink-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={!editor.expenseAnnualChangeEnabled}
                          value={editor.expenseAnnualChangePctText}
                          aria-label="Porcentaje anual de variación de la cuota"
                          onChange={(e) =>
                            setEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    expenseAnnualChangePctText: e.target.value,
                                  }
                                : null,
                            )
                          }
                          className={`tabular-nums-pro w-full rounded-md border py-1 pr-5 pl-2 text-right text-xs font-semibold focus:border-indigo-500 focus:outline-none ${
                            editor.expenseAnnualChangeEnabled
                              ? 'border-indigo-500/50 bg-white text-slate-900 dark:bg-slate-900 dark:text-white'
                              : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500'
                          }`}
                        />
                        <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                          %
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {editor.expenseAnnualChangeEnabled
                        ? 'La cuota cambiará ese % cada año tras el inicio (admite negativos como -0,65% para tipo variable).'
                        : 'Desactivado: pagarás una cuota fija en euros cada año (ideal para hipotecas o préstamos a tipo fijo).'}
                    </p>
                  </div>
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
                    const isApproxPct =
                      (op.kind === 'transfer' &&
                        resolveTransferSourceMode(op) === 'percent') ||
                      ((op.kind === 'buy' || op.kind === 'sell') &&
                        resolveOperationValueMode(op) === 'percent');

                    const opTotalEur =
                      op.kind === 'transfer' && transferMetric
                        ? transferMetric.totalGrossMovedEur
                        : op.kind === 'sell' &&
                            resolveOperationValueMode(op) === 'percent' &&
                            saleMetric
                          ? op.frequency === 'monthly'
                            ? saleMetric.monthlyAmountEur
                            : saleMetric.annualAmountEur
                          : op.kind === 'buy' &&
                              op.frequency === 'once' &&
                              resolveOperationValueMode(op) === 'percent'
                            ? roundTo2(
                                (preTransferBalancesByOpId[op.id]?.[
                                  op.cashAccount?.accountId ?? SALARY_CASH_ID
                                ] ?? 0) *
                                  (op.lines.reduce(
                                    (s, l) => s + (l.percent ?? 0),
                                    0,
                                  ) /
                                    100),
                              )
                            : getOperationTotalAmountEur(
                                op,
                                simulationPlan.cashflow,
                              );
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
                            {isApproxPct ? '≈ ' : ''}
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

          {/* Desglose compacto con estado Activa / Finalizada / ∞, acumulado a fin y acciones */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800/70 dark:border-slate-800">
            {ganttItems.map((item) => {
              const op = item.operation;
              const meta = KIND_META[op.kind];
              const saleMetric = saleMetricsByOpId[op.id];
              const transferMetric = transferMetricsByOpId[op.id];
              const opValMode =
                op.kind === 'buy' || op.kind === 'sell'
                  ? resolveOperationValueMode(op)
                  : 'eur';
              const isOpPct = opValMode === 'percent';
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
                  : op.kind === 'sell' && isOpPct && saleMetric
                    ? op.frequency === 'monthly'
                      ? saleMetric.monthlyAmountEur
                      : saleMetric.annualAmountEur
                    : op.kind === 'buy' && op.frequency === 'once' && isOpPct
                      ? roundTo2(
                          (preTransferBalancesByOpId[op.id]?.[
                            op.cashAccount?.accountId ?? SALARY_CASH_ID
                          ] ?? 0) *
                            (op.lines.reduce(
                              (s, l) => s + (l.percent ?? 0),
                              0,
                            ) /
                              100),
                        )
                      : getOperationTotalAmountEur(op, simulationPlan.cashflow);

              const isHighlighted = expandedOpId === op.id;
              const paysTax = doesOperationPayTaxes(op, activeTaxDef);
              const isActive = item.resolved.status === 'active';
              const isCompleted = item.resolved.status === 'completed';
              const isInfinite = item.resolved.isOpenEnded;
              const opSources =
                op.kind === 'transfer' ? getTransferSourceLines(op) : [];

              const expenseVarPct =
                op.expenseAnnualChangePct ?? activeInflationPct;

              // Acumulado total a fecha de fin para operaciones finitas (nunca si van a ∞)
              const rowSched =
                !isInfinite && op.kind !== 'transfer'
                  ? computeScheduleMultipliers(
                      op.frequency,
                      item.resolved.startDate,
                      op.frequency === 'once'
                        ? item.resolved.startDate
                        : item.resolved.endDate,
                      todayKey,
                      activeInflationPct,
                      op.kind === 'expense' && op.frequency !== 'once'
                        ? {
                            adjustForInflation: op.adjustForInflation,
                            annualChangeEnabled: Boolean(
                              op.expenseAnnualChangeEnabled,
                            ),
                            annualChangePct: expenseVarPct,
                          }
                        : undefined,
                    )
                  : null;

              const rowTracksIpc =
                op.kind === 'expense' && op.frequency !== 'once'
                  ? op.adjustForInflation || Boolean(op.expenseAnnualChangeEnabled)
                  : op.kind === 'buy' && isOpPct
                    ? op.frequency !== 'once' &&
                      simulationPlan.cashflow.salaryTracksInflation &&
                      simulationPlan.cashflow.expensesTrackInflation
                    : op.adjustForInflation && !isOpPct;

              const rowShowsIpc =
                Boolean(rowSched) &&
                rowTracksIpc &&
                rowSched !== null &&
                Math.abs(rowSched.ipcMultiplier - rowSched.baseMultiplier) >
                  0.001;

              const showRowAccumulated =
                rowSched !== null &&
                opTotalEur > 0 &&
                (op.frequency !== 'once' || rowShowsIpc);

              const rowBaseAccumEur =
                rowSched !== null
                  ? roundTo2(opTotalEur * rowSched.baseMultiplier)
                  : 0;
              const rowNominalAccumEur =
                rowSched !== null && rowShowsIpc
                  ? roundTo2(opTotalEur * rowSched.ipcMultiplier)
                  : rowBaseAccumEur;

              const rowAccumLabel =
                op.kind === 'buy'
                  ? 'Total invertido'
                  : op.kind === 'sell'
                    ? 'Total retirado'
                    : 'Total gastado';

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
                        {(op.kind === 'buy' || op.kind === 'sell') && isOpPct && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0 text-[9px] font-semibold text-indigo-700 dark:text-indigo-300">
                            %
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
                            title={
                              op.kind === 'expense' && op.frequency !== 'once'
                                ? 'Cuota inicial ajustada con inflación hasta la fecha de inicio'
                                : 'Ajustado con inflación anual'
                            }
                            className="rounded bg-amber-500/15 px-1 py-0 text-[9px] font-semibold text-amber-700 dark:text-amber-300"
                          >
                            +IPC
                          </span>
                        )}
                        {op.kind === 'expense' &&
                          op.frequency !== 'once' &&
                          op.expenseAnnualChangeEnabled && (
                            <span
                              title="Variación anual de la cuota durante el periodo de pago"
                              className="tabular-nums-pro rounded bg-rose-500/15 px-1.5 py-0 text-[9px] font-semibold text-rose-700 dark:text-rose-300"
                            >
                              Cuota {formatSignedRatePct(expenseVarPct)}/a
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
                          {isTransferSrcPct || isOpPct ? '≈ ' : ''}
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

                      {showRowAccumulated && rowSched && (
                        <p className="tabular-nums-pro mt-0.5 text-[10px] text-indigo-600/90 dark:text-indigo-300/90">
                          {rowAccumLabel} ({rowSched.periodLabel}):{' '}
                          <strong>
                            {isOpPct ? '≈ ' : ''}
                            {formatCompactEur(rowBaseAccumEur, privacyMode)}
                          </strong>
                          {rowShowsIpc && (
                            <span className="ml-1 text-amber-600 dark:text-amber-300">
                              ·{' '}
                              {op.kind === 'expense' &&
                              op.frequency !== 'once' &&
                              op.expenseAnnualChangeEnabled
                                ? `ajustado (${formatSignedRatePct(expenseVarPct)}/a)`
                                : `con +IPC (${activeInflationPct.toLocaleString('es-ES')}%)`}
                              : ≈{' '}
                              <strong>
                                {formatCompactEur(rowNominalAccumEur, privacyMode)}
                              </strong>
                            </span>
                          )}
                        </p>
                      )}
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

                  {/* Resumen multi-activo para Compras (en € o %) */}
                  {op.kind === 'buy' && op.lines.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {op.lines.map((l) => (
                        <span
                          key={l.id}
                          className="tabular-nums-pro rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300"
                        >
                          {l.assetName}:{' '}
                          {isOpPct ? (
                            <strong>{formatPercent(l.percent ?? 0, 1)}</strong>
                          ) : (
                            formatEur(l.amountEur, privacyMode)
                          )}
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