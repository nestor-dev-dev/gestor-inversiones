export const ASSET_CATEGORIES = [
  'equity_funds',
  'fixed_income_funds',
  'fixed_income',
  'crypto',
  'gold',
  'stocks',
  'remunerated_account',
  'non_remunerated_account',
  'other',
] as const;

export type AssetCategoryId = (typeof ASSET_CATEGORIES)[number];

export type LiquidityGroup = 'investment' | 'cash';

export type TaxTreatment =
  | 'traspasable'
  | 'no_traspasable'
  | 'retencion_origen'
  | 'exento_o_na';

export type PlatformRegion = 'es' | 'eu_foreign' | 'non_eu' | 'self_custody';

export interface CategoryMeta {
  readonly id: AssetCategoryId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly group: LiquidityGroup;
  readonly color: string;
  readonly defaultTaxTreatment: TaxTreatment;
}

export const CATEGORY_METADATA: Record<AssetCategoryId, CategoryMeta> = {
  equity_funds: {
    id: 'equity_funds',
    label: 'Fondos de Renta Variable',
    shortLabel: 'Fondos RV',
    description: 'Fondos indexados y ETFs de renta variable global, regional o sectorial.',
    group: 'investment',
    color: '#6366f1', // Indigo
    defaultTaxTreatment: 'traspasable',
  },
  fixed_income_funds: {
    id: 'fixed_income_funds',
    label: 'Fondos de Renta Fija',
    shortLabel: 'Fondos RF',
    description: 'Fondos indexados de bonos gubernamentales, corporativos y monetarios.',
    group: 'investment',
    color: '#06b6d4', // Cyan
    defaultTaxTreatment: 'traspasable',
  },
  fixed_income: {
    id: 'fixed_income',
    label: 'Renta Fija Normal',
    shortLabel: 'Renta Fija',
    description: 'Letras del Tesoro, bonos directos, obligaciones y depósitos a plazo fijo.',
    group: 'investment',
    color: '#3b82f6', // Blue
    defaultTaxTreatment: 'retencion_origen',
  },
  crypto: {
    id: 'crypto',
    label: 'Criptomonedas',
    shortLabel: 'Cripto',
    description: 'Activos digitales nativos y stablecoins en exchange o autocustodia.',
    group: 'investment',
    color: '#f97316', // Orange
    defaultTaxTreatment: 'no_traspasable',
  },
  gold: {
    id: 'gold',
    label: 'Oro',
    shortLabel: 'Oro',
    description: 'ETCs respaldados por oro físico y oro físico en lingotes o monedas.',
    group: 'investment',
    color: '#eab308', // Amber/Gold
    defaultTaxTreatment: 'no_traspasable',
  },
  stocks: {
    id: 'stocks',
    label: 'Acciones',
    shortLabel: 'Acciones',
    description: 'Participaciones directas en empresas cotizadas nacionales e internacionales.',
    group: 'investment',
    color: '#a855f7', // Purple
    defaultTaxTreatment: 'no_traspasable',
  },
  remunerated_account: {
    id: 'remunerated_account',
    label: 'Cuenta Remunerada',
    shortLabel: 'Cta. Remunerada',
    description: 'Liquidez con intereses diarios o mensuales y garantía FGD.',
    group: 'cash',
    color: '#10b981', // Emerald
    defaultTaxTreatment: 'retencion_origen',
  },
  non_remunerated_account: {
    id: 'non_remunerated_account',
    label: 'Cuenta No Remunerada',
    shortLabel: 'Efectivo',
    description: 'Cuentas corrientes operativas, neobancos sin interés y efectivo físico.',
    group: 'cash',
    color: '#64748b', // Slate
    defaultTaxTreatment: 'exento_o_na',
  },
  other: {
    id: 'other',
    label: 'Otros',
    shortLabel: 'Otros',
    description: 'Inmuebles, planes de pensiones, crowdfunding, materias primas o activos propios.',
    group: 'investment',
    color: '#ec4899', // Pink
    defaultTaxTreatment: 'no_traspasable',
  },
};

export const TAX_TREATMENT_LABELS: Record<TaxTreatment, string> = {
  traspasable: 'Traspasable',
  no_traspasable: 'No traspasable',
  retencion_origen: 'Retención 19%',
  exento_o_na: 'N/A',
};

/**
 * Variante concreta de gestora / emisor dentro de un producto del catálogo.
 * Permite el flujo en 2 pasos: 1) Activo/Índice -> 2) Gestora.
 */
export interface CatalogProviderVariant {
  readonly id: string;
  readonly provider: string;
  readonly officialName: string;
  readonly isin?: string;
  readonly ticker?: string;
  readonly ter?: number; // En porcentaje anual (ej: 0.16 significa 0,16%)
  readonly taxTreatment: TaxTreatment;
  readonly defaultPlatform?: string;
  readonly defaultRegion?: PlatformRegion;
  readonly notes?: string;
}

/**
 * Producto base del catálogo (ej: "MSCI World", "Oro Físico (ETC)", "Bitcoin").
 */
export interface CatalogProduct {
  readonly id: string;
  readonly category: AssetCategoryId;
  readonly name: string;
  readonly shortDescription: string;
  readonly tags?: readonly string[];
  readonly variants: readonly CatalogProviderVariant[];
}

/**
 * Posición real registrada por el usuario en su cartera.
 */
export interface PortfolioHolding {
  readonly id: string;
  readonly category: AssetCategoryId;
  readonly name: string;
  readonly productName?: string;
  readonly provider?: string;
  readonly catalogProductId?: string;
  readonly catalogVariantId?: string;
  readonly isCustom: boolean;
  readonly amountEur: number;
  readonly isin?: string;
  readonly ticker?: string;
  readonly ter?: number;
  readonly taxTreatment: TaxTreatment;
  readonly platform: string;
  readonly platformRegion: PlatformRegion;
  readonly notes?: string;
  readonly updatedAt: string;
}