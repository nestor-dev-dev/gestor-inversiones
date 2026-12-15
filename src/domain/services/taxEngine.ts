import { TAX_COUNTRIES } from '../../data/tax/taxCountries';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type TaxTreatment,
} from '../models/asset';
import {
  DEFAULT_TAX_CONFIG,
  type CustomTaxConfig,
  type ResolvedTaxDefinition,
  type SocialContribution,
  type TaxBracket,
  type TaxBracketBreakdownRow,
  type TaxCalculationResult,
  type TaxConfig,
} from '../models/tax';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(max, Math.max(min, value));
  }
  return fallback;
}

const NONE_TAX_DEFINITION: ResolvedTaxDefinition = {
  id: 'NONE',
  name: 'Sin impuestos',
  label: 'Sin impuestos',
  currency: 'EUR',
  fx: 1,
  scaleId: null,
  on: 'gain',
  inclusion: 1,
  allowance: 0,
  brackets: [{ upTo: null, rate: 0 }],
  social: [],
  divRate: 0,
  supportsFundTraspasoExemption: false,
  note: '',
  approx: false,
  custom: false,
};

export function getAvailableTaxCurrencies(): readonly string[] {
  const unique = new Set<string>(['EUR']);
  for (const c of TAX_COUNTRIES) {
    unique.add(c.currency);
  }
  return [...unique];
}

export function getDefaultFxForCurrency(currency: string): number {
  if (currency === 'EUR') return 1;
  const found = TAX_COUNTRIES.find((c) => c.currency === currency);
  return found ? found.fx : 1;
}

/**
 * Resuelve la definición fiscal activa a partir de `TaxConfig` (país + régimen o personalizado).
 */
export function resolveTaxDefinition(
  config?: TaxConfig | null,
): ResolvedTaxDefinition {
  const cfg = config ?? DEFAULT_TAX_CONFIG;

  if (cfg.country === 'CUSTOM' && cfg.custom) {
    const custom = cfg.custom;
    return {
      id: 'CUSTOM',
      name: 'Personalizado',
      label: 'Personalizado',
      currency: custom.currency,
      fx: custom.currency === 'EUR' ? 1 : Math.max(1e-4, custom.fx),
      scaleId: null,
      on: custom.on === 'all' ? 'all' : 'gain',
      inclusion: clampNum(custom.inclusion, 0, 1, 1),
      allowance: Math.max(0, custom.allowance),
      brackets:
        custom.brackets.length > 0
          ? custom.brackets
          : [{ upTo: null, rate: 0 }],
      social: custom.social,
      divRate:
        typeof custom.divRate === 'number' && Number.isFinite(custom.divRate)
          ? custom.divRate
          : null,
      supportsFundTraspasoExemption: Boolean(
        custom.supportsFundTraspasoExemption,
      ),
      note: '',
      approx: false,
      custom: true,
    };
  }

  const country =
    TAX_COUNTRIES.find((c) => c.id === cfg.country) ?? TAX_COUNTRIES[0];
  if (!country) return NONE_TAX_DEFINITION;

  const scale =
    country.scales.find((s) => s.id === cfg.scale) ?? country.scales[0];
  if (!scale) return NONE_TAX_DEFINITION;

  return {
    id: country.id,
    name: country.name,
    label:
      country.scales.length > 1
        ? `${country.name} · ${scale.short}`
        : country.name,
    currency: country.currency,
    fx: country.fx,
    year: scale.year ?? country.year,
    scaleId: scale.id,
    scaleName: scale.name,
    on: scale.on === 'all' ? 'all' : 'gain',
    inclusion: scale.inclusion ?? 1,
    allowance: scale.allowance ?? 0,
    brackets: scale.brackets,
    social: scale.social,
    divRate: scale.divRate ?? null,
    supportsFundTraspasoExemption: Boolean(
      country.supportsFundTraspasoExemption,
    ),
    note: [country.note, scale.note].filter(Boolean).join(' '),
    approx: Boolean(country.approx || scale.approx),
    custom: false,
  };
}

export function getSocialRateFraction(def: ResolvedTaxDefinition): number {
  return (
    def.social.reduce(
      (sum, item) => sum + (Number.isFinite(item.rate) ? Math.max(0, item.rate) : 0),
      0,
    ) / 100
  );
}

/**
 * Tipo impositivo sobre intereses de cuentas remuneradas / dividendos (en tanto por uno, 0–1).
 */
export function getInterestAndDividendTaxRate(
  def: ResolvedTaxDefinition,
): number {
  if (def.divRate !== null && Number.isFinite(def.divRate)) {
    return Math.max(0, Math.min(0.99, def.divRate / 100));
  }
  const firstPositive = def.brackets.find((b) => b.rate > 0);
  const incomePart = firstPositive
    ? (firstPositive.rate / 100) * def.inclusion
    : 0;
  return Math.max(0, Math.min(0.99, incomePart + getSocialRateFraction(def)));
}

/**
 * Calcula el impuesto anual (en EUR DE HOY) sobre una base imponible anual `baseRealEur`.
 * Como todos los tramos y mínimos exentos están expresados en moneda de hoy,
 * al trabajar en base real los tramos quedan automáticamente indexados a la inflación
 * para cualquier año futuro (2030, 2056, 2076...).
 */
export function calculateAnnualTaxReal(
  def: ResolvedTaxDefinition,
  baseRealEur: number,
): TaxCalculationResult {
  const safeBase = Number.isFinite(baseRealEur) && baseRealEur > 0 ? baseRealEur : 0;
  const fx = def.fx > 0 ? def.fx : 1;
  const inclusion = def.inclusion;
  const allowance = Math.max(0, def.allowance);

  const localTaxable = safeBase * fx * inclusion;
  const overAllowance = Math.max(0, localTaxable - allowance);

  let prevLimit = 0;
  let incomeTaxLocal = 0;
  const rows: TaxBracketBreakdownRow[] = [];

  for (const bracket of def.brackets) {
    const upper = bracket.upTo === null ? Number.POSITIVE_INFINITY : bracket.upTo;
    const partLocal = Math.max(0, Math.min(overAllowance, upper) - prevLimit);
    const taxLocal = (partLocal * bracket.rate) / 100;
    prevLimit = Math.max(prevLimit, upper);
    incomeTaxLocal += taxLocal;
    rows.push({
      partEur: partLocal / fx,
      taxEur: taxLocal / fx,
      rate: bracket.rate,
    });
  }

  const socFraction = getSocialRateFraction(def);
  const incomeTaxEur = incomeTaxLocal / fx;
  const socialTaxEur = safeBase * socFraction;
  const totalTaxEur = Math.min(safeBase, incomeTaxEur + socialTaxEur);

  const marginalBracket =
    def.brackets.find((b) => b.upTo === null || overAllowance < b.upTo) ??
    def.brackets[def.brackets.length - 1];

  const marginalIncome =
    localTaxable < allowance || !marginalBracket
      ? 0
      : (marginalBracket.rate / 100) * inclusion;
  const marginalRate = Math.min(1, marginalIncome + socFraction);

  return {
    baseEur: safeBase,
    incomeTaxEur,
    socialTaxEur,
    totalTaxEur,
    effectiveRate: safeBase > 0 ? totalTaxEur / safeBase : 0,
    marginalRate,
    rows,
  };
}

/**
 * Impuesto marginal exacto (en EUR DE HOY) sobre una nueva base imponible `newBaseRealEur`
 * dado que ya se han realizado `priorAnnualBaseRealEur` en el mismo año natural.
 */
export function calculateMarginalTaxReal(
  def: ResolvedTaxDefinition,
  newBaseRealEur: number,
  priorAnnualBaseRealEur = 0,
): number {
  const safeNew =
    Number.isFinite(newBaseRealEur) && newBaseRealEur > 0 ? newBaseRealEur : 0;
  if (safeNew <= 0) return 0;

  const safePrior =
    Number.isFinite(priorAnnualBaseRealEur) && priorAnnualBaseRealEur > 0
      ? priorAnnualBaseRealEur
      : 0;

  const prevTax = calculateAnnualTaxReal(def, safePrior).totalTaxEur;
  const nextTax = calculateAnnualTaxReal(def, safePrior + safeNew).totalTaxEur;
  return Math.max(0, nextTax - prevTax);
}

/**
 * Dado un importe NETO deseado `desiredNetRealEur` (en EUR DE HOY), la fracción de ganancia
 * `gainFraction` (0..1) y la base ya acumulada en ese año `priorAnnualBaseRealEur`,
 * calcula el importe BRUTO exacto a vender (en EUR DE HOY) para que tras impuestos
 * entre exactamente `desiredNetRealEur` en efectivo.
 */
export function calculateGrossForNetReal(
  def: ResolvedTaxDefinition,
  desiredNetRealEur: number,
  gainFraction: number,
  priorAnnualBaseRealEur = 0,
): number {
  if (!Number.isFinite(desiredNetRealEur) || desiredNetRealEur <= 0) return 0;

  const m =
    def.on === 'all'
      ? 1
      : Math.max(0, Math.min(1, Number.isFinite(gainFraction) ? gainFraction : 0));

  if (m <= 1e-12) return desiredNetRealEur;

  const safePrior =
    Number.isFinite(priorAnnualBaseRealEur) && priorAnnualBaseRealEur > 0
      ? priorAnnualBaseRealEur
      : 0;

  const scale = (def.fx > 0 ? def.fx : 1) * def.inclusion;
  const allowance = Math.max(0, def.allowance);
  const soc = getSocialRateFraction(def);

  if (scale > 0) {
    const ends: number[] = [allowance / scale];
    const slopes: number[] = [soc];

    for (const b of def.brackets) {
      const endEur =
        b.upTo === null
          ? Number.POSITIVE_INFINITY
          : (allowance + b.upTo) / scale;
      ends.push(endEur);
      slopes.push((b.rate / 100) * def.inclusion + soc);
    }

    const canSolveDirectly = slopes.every((s) => m * s < 1 - 1e-9);
    if (canSolveDirectly) {
      let baseCursor = 0;
      let accumulatedGross = 0;
      let remainingNet = desiredNetRealEur;

      for (let i = 0; i < ends.length; i += 1) {
        const segEnd = Math.max(ends[i], baseCursor);
        const slope = slopes[i];

        if (segEnd > safePrior) {
          const activeStart = Math.max(baseCursor, safePrior);
          const k = 1 - m * slope;
          if (segEnd === Number.POSITIVE_INFINITY) {
            return accumulatedGross + remainingNet / k;
          }
          const availBase = segEnd - activeStart;
          const availGross = availBase / m;
          const maxNetInSeg = availGross * k;

          if (remainingNet <= maxNetInSeg + 1e-12) {
            return accumulatedGross + remainingNet / k;
          }
          accumulatedGross += availGross;
          remainingNet -= maxNetInSeg;
        }

        baseCursor = segEnd;
      }
    }
  }

  const netFromGross = (gross: number) =>
    gross - calculateMarginalTaxReal(def, gross * m, safePrior);

  let lo = desiredNetRealEur;
  let hi = desiredNetRealEur * 2 + 1;
  let guard = 0;
  while (netFromGross(hi) < desiredNetRealEur && guard < 60) {
    hi *= 2;
    guard += 1;
  }
  for (let i = 0; i < 48; i += 1) {
    const mid = (lo + hi) / 2;
    if (netFromGross(mid) < desiredNetRealEur) lo = mid;
    else hi = mid;
  }
  return hi;
}

/**
 * Determina si una categoría / tratamiento fiscal califica para traspaso exento en España
 * (fondos de inversión / planes de pensiones traspasables).
 */
export function isAssetTraspasableInSpain(asset: {
  readonly category: AssetCategoryId;
  readonly taxTreatment?: TaxTreatment;
}): boolean {
  if (asset.taxTreatment === 'traspasable') return true;
  if (asset.taxTreatment === 'no_traspasable') return false;
  return CATEGORY_METADATA[asset.category].defaultTaxTreatment === 'traspasable';
}

/**
 * Evalúa si un tramo individual (origen -> destino) de una transferencia genera hecho imponible.
 */
export function isTransferLegTaxable(
  source: {
    readonly category: AssetCategoryId;
    readonly taxTreatment?: TaxTreatment;
  },
  destination: {
    readonly category: AssetCategoryId;
    readonly taxTreatment?: TaxTreatment;
  },
  taxDef: ResolvedTaxDefinition,
): boolean {
  if (CATEGORY_METADATA[source.category].group === 'cash') {
    return false;
  }
  if (
    taxDef.supportsFundTraspasoExemption &&
    isAssetTraspasableInSpain(source) &&
    isAssetTraspasableInSpain(destination)
  ) {
    return false;
  }
  return true;
}

export interface AutoTaxDetectionResult {
  readonly taxable: boolean;
  readonly reason: string;
}

/**
 * Autodetecta de forma rigurosa si una operación futura tributa según el país y los activos:
 * - Compras y gastos: no generan hecho imponible de plusvalías.
 * - Ventas a efectivo: tributan si el activo vendido es de inversión (no efectivo).
 * - Transferencias (soporta 1 o varios orígenes -> 1 o varios destinos):
 *     - Exentas (0%) si todos los orígenes son efectivo, o en España si todos los pares
 *       son entre fondos traspasables.
 *     - Parcialmente tributables (mixtas) si mezclan fondos traspasables con ETFs/acciones/cripto/efectivo.
 *     - Tributables en el resto de casos.
 */
export function detectOperationTaxability(params: {
  readonly kind: 'transfer' | 'buy' | 'sell' | 'expense';
  readonly taxDef: ResolvedTaxDefinition;
  readonly sourceAsset?: {
    readonly category: AssetCategoryId;
    readonly taxTreatment?: TaxTreatment;
  };
  readonly sourceAssets?: ReadonlyArray<{
    readonly category: AssetCategoryId;
    readonly taxTreatment?: TaxTreatment;
  }>;
  readonly targetAssets?: ReadonlyArray<{
    readonly category: AssetCategoryId;
    readonly taxTreatment?: TaxTreatment;
  }>;
}): AutoTaxDetectionResult {
  const { kind, taxDef, sourceAsset, sourceAssets, targetAssets = [] } = params;

  if (kind === 'buy' || kind === 'expense') {
    return { taxable: false, reason: 'Sin hecho imponible de plusvalías' };
  }

  if (kind === 'sell') {
    const hasInvestmentSource =
      targetAssets.length === 0 ||
      targetAssets.some(
        (a) => CATEGORY_METADATA[a.category].group === 'investment',
      );
    if (!hasInvestmentSource) {
      return { taxable: false, reason: 'Movimiento entre cuentas de efectivo' };
    }
    return {
      taxable: true,
      reason: `Venta/reembolso tributa según ${taxDef.label}`,
    };
  }

  // Transferencia (1 o varios orígenes -> 1 o varios destinos)
  const sources =
    sourceAssets && sourceAssets.length > 0
      ? sourceAssets
      : sourceAsset
        ? [sourceAsset]
        : [];

  const investmentSources = sources.filter(
    (s) => CATEGORY_METADATA[s.category].group !== 'cash',
  );

  if (investmentSources.length === 0) {
    return { taxable: false, reason: 'Origen en efectivo (sin plusvalía)' };
  }

  const allTargetsAreCash =
    targetAssets.length > 0 &&
    targetAssets.every((t) => CATEGORY_METADATA[t.category].group === 'cash');
  if (allTargetsAreCash) {
    return {
      taxable: true,
      reason: `Reembolso a efectivo tributa según ${taxDef.label}`,
    };
  }

  if (targetAssets.length === 0) {
    return {
      taxable: true,
      reason: `Transferencia desde inversión tributa según ${taxDef.label}`,
    };
  }

  let taxablePairs = 0;
  let exemptPairs = 0;
  for (const src of investmentSources) {
    for (const dst of targetAssets) {
      if (isTransferLegTaxable(src, dst, taxDef)) {
        taxablePairs += 1;
      } else {
        exemptPairs += 1;
      }
    }
  }

  if (taxablePairs === 0) {
    return {
      taxable: false,
      reason: 'Traspaso entre fondos traspasables exento (0 €) en España',
    };
  }

  if (exemptPairs > 0) {
    return {
      taxable: true,
      reason:
        'Traspaso mixto: solo tributan los tramos con activos no traspasables o a efectivo (fondos traspasables 0 €)',
    };
  }

  return {
    taxable: true,
    reason: taxDef.supportsFundTraspasoExemption
      ? 'Cambio con activo no traspasable (ETF/Acción/Cripto/Oro): tributa plusvalía'
      : `Cambio entre activos en ${taxDef.name}: tributa plusvalía`,
  };
}

/**
 * Ordena los tramos fiscales y garantiza que el último sea abierto (`upTo: null`).
 */
export function normalizeTaxBrackets(raw: unknown): TaxBracket[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) return null;

  const parsed: TaxBracket[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const upTo =
      typeof item.upTo === 'number' &&
      Number.isFinite(item.upTo) &&
      item.upTo > 0
        ? Math.min(1e12, item.upTo)
        : null;
    const rate = clampNum(item.rate, 0, 99, 0);
    parsed.push({ upTo, rate });
  }

  if (parsed.length === 0) return null;

  const openRow =
    parsed.find((r) => r.upTo === null) ?? parsed[parsed.length - 1];
  const finiteRows = parsed
    .filter((r) => r.upTo !== null && r !== openRow)
    .sort((a, b) => (a.upTo ?? 0) - (b.upTo ?? 0));

  return [...finiteRows, { upTo: null, rate: openRow.rate }];
}

export function sanitizeCustomTaxConfig(raw: unknown): CustomTaxConfig | null {
  if (!isRecord(raw)) return null;
  const brackets = normalizeTaxBrackets(raw.brackets);
  if (!brackets) return null;

  const currency =
    typeof raw.currency === 'string' && /^[A-Z]{3}$/.test(raw.currency)
      ? raw.currency
      : 'EUR';

  const social: SocialContribution[] = Array.isArray(raw.social)
    ? raw.social
        .slice(0, 10)
        .filter(isRecord)
        .map((s) => ({
          name:
            typeof s.name === 'string' && s.name.trim()
              ? s.name.trim().slice(0, 40)
              : 'Cotización social',
          rate: clampNum(s.rate, 0, 99, 0),
        }))
    : [];

  return {
    ...(typeof raw.from === 'string' && raw.from.trim()
      ? { from: raw.from.trim().slice(0, 80) }
      : {}),
    currency,
    fx:
      currency === 'EUR'
        ? 1
        : clampNum(raw.fx, 1e-4, 1e6, getDefaultFxForCurrency(currency)),
    on: raw.on === 'all' ? 'all' : 'gain',
    inclusion: clampNum(raw.inclusion, 0, 1, 1),
    allowance: clampNum(raw.allowance, 0, 1e12, 0),
    divRate:
      typeof raw.divRate === 'number' && Number.isFinite(raw.divRate)
        ? clampNum(raw.divRate, 0, 99, 0)
        : null,
    supportsFundTraspasoExemption: Boolean(raw.supportsFundTraspasoExemption),
    brackets,
    social,
  };
}

export function sanitizeTaxConfig(raw: unknown): TaxConfig {
  if (!isRecord(raw)) return { ...DEFAULT_TAX_CONFIG };
  const custom = sanitizeCustomTaxConfig(raw.custom);

  if (raw.country === 'CUSTOM' && custom) {
    return { country: 'CUSTOM', scale: null, custom };
  }

  const country = TAX_COUNTRIES.find((c) => c.id === raw.country);
  if (!country) {
    return { country: 'ES', scale: null, custom };
  }

  const scale =
    typeof raw.scale === 'string' &&
    country.scales.some((s) => s.id === raw.scale)
      ? raw.scale
      : null;

  return { country: country.id, scale, custom };
}

/**
 * Crea una copia editable personalizada (`CustomTaxConfig`) a partir del país/régimen actual.
 */
export function cloneResolvedToCustomTax(
  def: ResolvedTaxDefinition,
): CustomTaxConfig {
  return {
    from: def.custom ? def.name : def.label,
    currency: def.currency,
    fx: def.fx,
    on: def.on,
    inclusion: def.inclusion,
    allowance: def.allowance,
    divRate: def.divRate,
    supportsFundTraspasoExemption: def.supportsFundTraspasoExemption,
    brackets: def.brackets.map((b) => ({ ...b })),
    social: def.social.map((s) => ({ ...s })),
  };
}