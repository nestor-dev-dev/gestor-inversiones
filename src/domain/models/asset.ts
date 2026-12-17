export const ASSET_CATEGORIES = [
  // 1. Efectivo y Liquidez
  'remunerated_account',
  'non_remunerated_account',
  // 2. Inversiones (de núcleo largo plazo a activos satélite / alternativos)
  'equity_funds',
  'etfs',
  'fixed_income_funds',
  'fixed_income',
  'gold',
  'stocks',
  'crypto',
  'other',
] as const;

export type AssetCategoryId = (typeof ASSET_CATEGORIES)[number];

export type LiquidityGroup = 'investment' | 'cash';

export type InstrumentType = 'fund' | 'etf';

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
  remunerated_account: {
    id: 'remunerated_account',
    label: 'Cuenta Remunerada',
    shortLabel: 'Cta. Remunerada',
    description: 'Liquidez con intereses diarios o mensuales y cobertura bancaria.',
    group: 'cash',
    color: '#059669', // Verde oscuro (Emerald 600)
    defaultTaxTreatment: 'retencion_origen',
  },
  non_remunerated_account: {
    id: 'non_remunerated_account',
    label: 'Cuenta No Remunerada',
    shortLabel: 'Efectivo',
    description: 'Cuentas corrientes operativas, bancos tradicionales/neobancos y efectivo físico.',
    group: 'cash',
    color: '#4ade80', // Verde clarito (Green 400)
    defaultTaxTreatment: 'exento_o_na',
  },
  equity_funds: {
    id: 'equity_funds',
    label: 'Fondos de Renta Variable',
    shortLabel: 'Fondos RV',
    description: 'Fondos indexados y activos de renta variable (traspasables en España).',
    group: 'investment',
    color: '#8b5cf6', // Morado (Violet 500)
    defaultTaxTreatment: 'traspasable',
  },
  etfs: {
    id: 'etfs',
    label: 'ETFs',
    shortLabel: 'ETFs',
    description: 'Fondos cotizados en bolsa de renta variable, renta fija y sectoriales (no traspasables).',
    group: 'investment',
    color: '#ef4444', // Rojo (Red 500)
    defaultTaxTreatment: 'no_traspasable',
  },
  fixed_income_funds: {
    id: 'fixed_income_funds',
    label: 'Fondos de Renta Fija',
    shortLabel: 'Fondos RF',
    description: 'Fondos indexados de bonos soberanos, corporativos y monetarios (traspasables).',
    group: 'investment',
    color: '#06b6d4', // Azul cian (Cyan 500)
    defaultTaxTreatment: 'traspasable',
  },
  fixed_income: {
    id: 'fixed_income',
    label: 'Renta Fija Normal',
    shortLabel: 'Renta Fija',
    description: 'Letras del Tesoro, bonos directos, obligaciones y depósitos a plazo fijo.',
    group: 'investment',
    color: '#3b82f6', // Azul (Blue 500)
    defaultTaxTreatment: 'retencion_origen',
  },
  gold: {
    id: 'gold',
    label: 'Oro',
    shortLabel: 'Oro',
    description: 'ETCs respaldados por oro físico, oro en lingotes/monedas, mineras y oro tokenizado.',
    group: 'investment',
    color: '#9a7e0e', // Oro medio / ocre dorado antiguo (destaca sobre el naranja BTC)
    defaultTaxTreatment: 'no_traspasable',
  },
  stocks: {
    id: 'stocks',
    label: 'Acciones',
    shortLabel: 'Acciones',
    description: 'Participaciones directas en empresas cotizadas nacionales e internacionales.',
    group: 'investment',
    color: '#d946ef', // Fucsia (Fuchsia 500)
    defaultTaxTreatment: 'no_traspasable',
  },
  crypto: {
    id: 'crypto',
    label: 'Criptomonedas',
    shortLabel: 'Cripto',
    description: 'Criptomonedas nativas, stablecoins y activos RWA de renta fija tokenizada.',
    group: 'investment',
    color: '#f7931a', // Naranja oficial Bitcoin
    defaultTaxTreatment: 'no_traspasable',
  },
  other: {
    id: 'other',
    label: 'Otros',
    shortLabel: 'Otros',
    description: 'Planes de pensiones, inmuebles, crowdfunding, materias primas o activos propios.',
    group: 'investment',
    color: '#94a3b8', // Gris (Slate 400)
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
  readonly instrumentType?: InstrumentType;
  readonly isin?: string;
  readonly ticker?: string;
  readonly ter?: number; // En porcentaje anual (ej: 0.16 significa 0,16%)
  readonly spreadPct?: number; // Spread / comisión puntual por compra o venta (%)
  readonly taxTreatment: TaxTreatment;
  readonly defaultPlatform?: string;
  readonly defaultRegion?: PlatformRegion;
  readonly notes?: string;
}

/**
 * Producto base del catálogo (ej: "MSCI World", "Oro Físico (ETC)", "Bitcoin").
 * `linkedProductId` conecta un Fondo Indexado con su ETF homólogo (y viceversa).
 */
export interface CatalogProduct {
  readonly id: string;
  readonly category: AssetCategoryId;
  readonly name: string;
  readonly shortDescription: string;
  readonly tags?: readonly string[];
  readonly linkedProductId?: string;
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
  /** Spread + comisión de compraventa por operación (%) — se paga 1 vez al comprar o vender */
  readonly spreadPct?: number;
  /** Rentabilidad anual media estimada (%) — preparada para el Gráfico Variable */
  readonly expectedAnnualReturnPct?: number;
  readonly taxTreatment: TaxTreatment;
  readonly platform: string;
  readonly platformRegion: PlatformRegion;
  readonly notes?: string;
  readonly updatedAt: string;
}

/**
 * Estimación de referencia del spread + comisión de compraventa (%) por operación
 * según el tipo de activo y el bróker/exchange (siempre editable por el usuario).
 */
export function getDefaultSpreadPct(
  category: AssetCategoryId,
  platform?: string,
): number {
  const normPlatform = (platform ?? '').toLowerCase();

  switch (category) {
    case 'remunerated_account':
    case 'non_remunerated_account':
    case 'equity_funds':
    case 'fixed_income_funds':
    case 'other':
      return 0;
    case 'fixed_income':
      return normPlatform.includes('tesoro') || normPlatform.includes('facto')
        ? 0
        : 0.05;
    case 'etfs':
      return 0.08;
    case 'gold':
      if (normPlatform.includes('física') || normPlatform.includes('fisica')) {
        return 2.5;
      }
      return 0.08;
    case 'stocks':
      if (normPlatform.includes('interactive')) return 0.05;
      if (normPlatform.includes('trade republic') || normPlatform.includes('xtb')) {
        return 0.1;
      }
      return 0.15;
    case 'crypto':
      if (normPlatform.includes('trade republic')) return 1.0;
      if (normPlatform.includes('coinbase') || normPlatform.includes('bit2me')) {
        return 0.6;
      }
      if (normPlatform.includes('bitvavo')) return 0.25;
      if (
        normPlatform.includes('revolut') ||
        normPlatform.includes('okx') ||
        normPlatform.includes('binance') ||
        normPlatform.includes('kraken')
      ) {
        return 0.15;
      }
      if (normPlatform.includes('cold wallet') || normPlatform.includes('custodia')) {
        return 0.15;
      }
      return 0.2;
    default:
      return 0;
  }
}

/**
 * Resuelve el spread/comisión de operación (%) configurado para una posición:
 * prioridad: override del panel Variable > valor guardado en cartera > referencia por categoría/plataforma.
 */
export function resolveConfiguredSpreadPct(
  holding: Pick<PortfolioHolding, 'id' | 'category' | 'platform' | 'spreadPct'>,
  spreadOverrides?: Readonly<Record<string, number>>,
): number {
  const override = spreadOverrides?.[holding.id];
  if (
    typeof override === 'number' &&
    Number.isFinite(override) &&
    override >= 0
  ) {
    return override;
  }
  if (
    typeof holding.spreadPct === 'number' &&
    Number.isFinite(holding.spreadPct) &&
    holding.spreadPct >= 0
  ) {
    return holding.spreadPct;
  }
  return getDefaultSpreadPct(holding.category, holding.platform);
}