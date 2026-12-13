export type TaxBaseMode = 'gain' | 'all';

export interface TaxBracket {
  /** Límite superior anual del tramo en la moneda del país (precios de hoy). null = en adelante */
  readonly upTo: number | null;
  /** Tipo marginal del tramo en % (0–99) */
  readonly rate: number;
}

export interface SocialContribution {
  readonly name: string;
  /** Porcentaje adicional sobre la base imponible (ej. 18.6 en Francia) */
  readonly rate: number;
}

export interface TaxScaleDefinition {
  readonly id: string;
  readonly short: string;
  readonly name: string;
  readonly on: TaxBaseMode;
  /** Mínimo exento anual en moneda del país (precios de hoy) */
  readonly allowance: number;
  /** Fracción de la base que tributa (1 = 100%; 0.5 = 50% en Canadá) */
  readonly inclusion?: number;
  /** Impuesto específico sobre dividendos / intereses (%) si difiere del primer tramo */
  readonly divRate?: number | null;
  readonly social: readonly SocialContribution[];
  readonly brackets: readonly TaxBracket[];
  readonly year?: number;
  readonly note?: string;
  readonly approx?: boolean;
}

export interface TaxCountryDefinition {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  /** Unidades de moneda local por 1 EUR */
  readonly fx: number;
  readonly year: number;
  readonly note?: string;
  readonly approx?: boolean;
  /** true solo en jurisdicciones con traspaso exento entre fondos de inversión (España) */
  readonly supportsFundTraspasoExemption?: boolean;
  readonly scales: readonly TaxScaleDefinition[];
}

export interface CustomTaxConfig {
  readonly from?: string;
  readonly currency: string;
  readonly fx: number;
  readonly on: TaxBaseMode;
  readonly inclusion: number;
  readonly allowance: number;
  readonly divRate?: number | null;
  readonly supportsFundTraspasoExemption?: boolean;
  readonly brackets: readonly TaxBracket[];
  readonly social: readonly SocialContribution[];
}

export interface TaxConfig {
  /** Código ISO del país ('ES', 'US', 'DE'...) o 'CUSTOM' */
  readonly country: string;
  /** ID del régimen dentro del país (null = régimen por defecto del país) */
  readonly scale: string | null;
  readonly custom: CustomTaxConfig | null;
}

export interface ResolvedTaxDefinition {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly currency: string;
  readonly fx: number;
  readonly year?: number;
  readonly scaleId: string | null;
  readonly scaleName?: string;
  readonly on: TaxBaseMode;
  readonly inclusion: number;
  readonly allowance: number;
  readonly brackets: readonly TaxBracket[];
  readonly social: readonly SocialContribution[];
  readonly divRate: number | null;
  readonly supportsFundTraspasoExemption: boolean;
  readonly note: string;
  readonly approx: boolean;
  readonly custom: boolean;
}

export interface TaxBracketBreakdownRow {
  readonly partEur: number;
  readonly taxEur: number;
  readonly rate: number;
}

export interface TaxCalculationResult {
  readonly baseEur: number;
  readonly incomeTaxEur: number;
  readonly socialTaxEur: number;
  readonly totalTaxEur: number;
  readonly effectiveRate: number;
  readonly marginalRate: number;
  readonly rows: readonly TaxBracketBreakdownRow[];
}

export const DEFAULT_TAX_CONFIG: TaxConfig = {
  country: 'ES',
  scale: null,
  custom: null,
};