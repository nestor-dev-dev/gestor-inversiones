import type {
  AssetCategoryId,
  PortfolioHolding,
} from '../../domain/models/asset';

/**
 * Mapeo unificado de productos del catálogo -> ID de serie histórica en EUR.
 * - Fondos indexados y ETFs que replican el mismo índice comparten serie base
 *   (el TER de cada posición concreta se descuenta dinámicamente en el motor CAGR).
 * - Todas las cuentas no remuneradas comparten `cash-eur-zero` (0,00%).
 * - Todas las cuentas remuneradas comparten `cash-eur-remunerated` (curva €STR/BCE).
 * - Todas las acciones (`stock-*`) resuelven 1 a 1 a su propia serie `stock-*`.
 */
export const PRODUCT_TO_SERIES_ID: Readonly<Record<string, string>> = {
  // =========================================================================
  // FONDOS RV Y ETFS UNIFICADOS POR ÍNDICE
  // =========================================================================
  'eq-msci-acwi-imi': 'idx-msci-acwi-imi',
  'eq-ftse-global-all-cap': 'idx-msci-acwi-imi',
  'etf-ftse-all-world': 'idx-msci-acwi-imi',
  'etf-msci-acwi': 'idx-msci-acwi-imi',

  'eq-msci-world': 'idx-msci-world',
  'etf-msci-world': 'idx-msci-world',
  'eq-roboadvisor-index-portfolio': 'idx-msci-world',

  'eq-msci-world-eur-hedged': 'idx-msci-world-hedged',

  'eq-sp500': 'idx-sp500',
  'etf-sp500': 'idx-sp500',
  'eq-msci-north-america': 'idx-sp500',

  'eq-sp500-equal-weight': 'idx-sp500-ew',
  'etf-sp500-ew': 'idx-sp500-ew',

  'eq-nasdaq-100': 'idx-nasdaq-100',
  'etf-nasdaq-100': 'idx-nasdaq-100',

  'eq-msci-europe': 'idx-msci-europe',
  'etf-msci-europe': 'idx-msci-europe',

  'eq-euro-stoxx-50': 'idx-euro-stoxx-50',
  'etf-euro-stoxx-50': 'idx-euro-stoxx-50',

  'eq-ibex-35': 'idx-ibex-35',
  'etf-ibex-35': 'idx-ibex-35',

  'eq-msci-em': 'idx-msci-em',
  'etf-msci-em': 'idx-msci-em',

  'eq-msci-japan': 'idx-msci-japan',
  'etf-msci-japan': 'idx-msci-japan',

  'eq-pacific-ex-japan': 'idx-pacific-ex-japan',

  'eq-small-caps': 'idx-world-small-cap',
  'etf-small-caps': 'idx-world-small-cap',

  'eq-global-reits': 'idx-global-reits',
  'etf-global-reits': 'idx-global-reits',

  'eq-global-value-factor': 'idx-world-value',
  'etf-msci-world-value': 'idx-world-value',
  'eq-value-spanish-active': 'idx-world-value',

  'eq-quality-growth-active': 'idx-world-quality',
  'etf-msci-world-quality': 'idx-world-quality',

  'etf-msci-world-momentum': 'idx-world-momentum',

  'eq-global-dividends-fund': 'idx-world-dividend',
  'etf-high-dividend': 'idx-world-dividend',

  'eq-tech-global-fund': 'idx-tech-global',
  'etf-tech-semis': 'idx-tech-global',

  'etf-global-utilities': 'idx-global-utilities',
  'etf-india': 'idx-india',
  'etf-china': 'idx-china',

  // =========================================================================
  // FONDOS RF, ETFS DE BONOS Y RENTA FIJA DIRECTA
  // =========================================================================
  'rf-global-short-term': 'fi-global-st',

  'rf-global-aggregate': 'fi-global-agg',
  'etf-global-agg-bond': 'fi-global-agg',
  'rf-global-corp': 'fi-global-agg',
  'rf-flexible-global': 'fi-global-agg',

  'rf-euro-gov': 'fi-euro-gov',
  'fi-bonos-estado-3a': 'fi-euro-gov',
  'fi-bonos-estado-5a': 'fi-euro-gov',
  'fi-obligaciones-10a': 'fi-euro-gov',
  'fi-bund-alemania': 'fi-euro-gov',
  'fi-oat-francia': 'fi-euro-gov',
  'fi-btp-italia': 'fi-euro-gov',

  'rf-euro-gov-1-3y': 'fi-euro-gov-st',
  'etf-euro-gov-1-3y': 'fi-euro-gov-st',

  'rf-euro-gov-long': 'fi-euro-gov-long',
  'fi-obligaciones-largo': 'fi-euro-gov-long',

  'rf-money-market-eur': 'fi-money-market-eur',
  'etf-money-market-estr': 'fi-money-market-eur',
  'rf-floating-rate': 'fi-money-market-eur',
  'rf-ultrashort-active': 'fi-money-market-eur',

  'rf-euro-inflation-linked': 'fi-euro-inflation',
  'rf-global-inflation-linked': 'fi-euro-inflation',
  'fi-bonos-estado-inflacion': 'fi-euro-inflation',

  'rf-euro-corp': 'fi-euro-corp',
  'rf-euro-corp-short': 'fi-euro-corp',
  'fi-bono-corporativo-ig': 'fi-euro-corp',
  'fi-pagares-marf': 'fi-euro-corp',

  'rf-us-treasury-short': 'fi-us-treasury-st',
  'etf-us-treasury-1-3y': 'fi-us-treasury-st',
  'rf-us-treasury-unhedged': 'fi-us-treasury-eur',
  'fi-us-tbills': 'fi-us-treasury-eur',
  'fi-us-tnotes': 'fi-us-treasury-eur',

  'rf-high-yield-eur': 'fi-high-yield-eur',
  'rf-high-yield-global': 'fi-high-yield-eur',
  'rf-convertible-bonds': 'fi-high-yield-eur',

  'rf-emerging-debt': 'fi-em-debt',

  'fi-letras-3m': 'fi-letras-es',
  'fi-letras-6m': 'fi-letras-es',
  'fi-letras-9m': 'fi-letras-es',
  'fi-letras-12m': 'fi-letras-es',

  'fi-deposito-es-corto': 'fi-depositos-es',
  'fi-deposito-es-12m': 'fi-depositos-es',
  'fi-deposito-es-largo': 'fi-depositos-es',
  'fi-deposito-eu-raisin': 'fi-depositos-es',

  // =========================================================================
  // ORO, METALES Y OTROS ACTIVOS REALES
  // =========================================================================
  'gold-physical-etc': 'cmd-gold',
  'gold-physical-bullion': 'cmd-gold',
  'gold-tokenized-rwa': 'cmd-gold',
  'gold-miners-etf': 'cmd-gold-miners',

  'other-silver-etc': 'cmd-silver',
  'other-platinum-palladium': 'cmd-broad',
  'other-copper-metals': 'cmd-broad',
  'other-energy-commodities': 'cmd-broad',
  'other-commodities': 'cmd-broad',

  'other-pension-indexado': 'idx-msci-world',
  'other-pension-empleo': 'idx-msci-world',

  'other-inmueble-alquiler': 'alt-real-estate-es',
  'other-vivienda-habitual': 'alt-real-estate-es',
  'other-garaje-trastero': 'alt-real-estate-es',
  'other-terreno-finca': 'alt-real-estate-es',

  'other-crowdfunding-inmo': 'alt-crowdlending',
  'other-crowdlending': 'alt-crowdlending',

  // =========================================================================
  // CRIPTOMONEDAS Y RWA
  // =========================================================================
  'crypto-btc': 'crypto-btc',
  'crypto-etp-btc': 'crypto-btc',
  'crypto-eth': 'crypto-eth',
  'crypto-sol': 'crypto-sol',
  'crypto-bnb': 'crypto-bnb',
  'crypto-xrp': 'crypto-xrp',
  'crypto-ada': 'crypto-ada',
  'crypto-link': 'crypto-link',
  'crypto-avax': 'crypto-avax',
  'crypto-sui': 'crypto-sui',
  'crypto-dot': 'crypto-dot',
  'crypto-ton': 'crypto-ton',
  'crypto-doge': 'crypto-doge',
  'crypto-ltc': 'crypto-ltc',
  'crypto-aave': 'crypto-aave',
  'crypto-uni': 'crypto-uni',
  'crypto-usdc': 'crypto-usd-stable',
  'crypto-usdt': 'crypto-usd-stable',
  'crypto-eurc': 'cash-eur-zero',
  'crypto-rwa-usdy': 'crypto-rwa-tbills',
  'crypto-rwa-ousg': 'crypto-rwa-tbills',
  'crypto-rwa-buidl': 'crypto-rwa-tbills',
  'crypto-rwa-susds': 'crypto-rwa-tbills',
  'crypto-rwa-sdai': 'crypto-rwa-tbills',
  'crypto-rwa-benji': 'crypto-rwa-tbills',
  'crypto-rwa-tbill': 'crypto-rwa-tbills',
};

/**
 * Serie por defecto según categoría cuando un activo no tiene mapeo explícito
 * ni rentabilidad anual personalizada.
 */
export const CATEGORY_FALLBACK_SERIES_ID: Readonly<
  Record<AssetCategoryId, string>
> = {
  non_remunerated_account: 'cash-eur-zero',
  remunerated_account: 'cash-eur-remunerated',
  equity_funds: 'idx-msci-world',
  etfs: 'idx-msci-world',
  fixed_income_funds: 'fi-global-agg',
  fixed_income: 'fi-letras-es',
  gold: 'cmd-gold',
  stocks: 'idx-sp500',
  crypto: 'crypto-btc',
  other: 'idx-msci-world',
};

/**
 * Resuelve el ID de serie histórica para cualquier posición de la cartera:
 * 1. Efectivo no remunerado -> `cash-eur-zero` (unificado)
 * 2. Cuenta remunerada -> `cash-eur-remunerated` (unificado)
 * 3. Acciones del catálogo (`stock-*`) -> su propia serie individual `stock-*`
 * 4. Productos mapeados (Fondos/ETFs/RF/Cripto/Oro/Otros) -> su serie unificada
 * 5. Respaldo por categoría
 */
export function resolveSeriesIdForHolding(
  holding: PortfolioHolding,
  availableSeriesIds?: ReadonlySet<string>,
): string {
  if (holding.category === 'non_remunerated_account') {
    return 'cash-eur-zero';
  }
  if (holding.category === 'remunerated_account') {
    return 'cash-eur-remunerated';
  }

  const productId = holding.catalogProductId;
  if (productId) {
    // Mapeo explícito unificado
    const mapped = PRODUCT_TO_SERIES_ID[productId];
    if (mapped) return mapped;

    // Acciones individuales: cada una tiene su serie `stock-<slug>`
    if (productId.startsWith('stock-')) {
      if (!availableSeriesIds || availableSeriesIds.has(productId)) {
        return productId;
      }
      return CATEGORY_FALLBACK_SERIES_ID.stocks;
    }
  }

  return CATEGORY_FALLBACK_SERIES_ID[holding.category];
}