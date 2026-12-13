import type {
  AssetCategoryId,
  CatalogProduct,
  CatalogProviderVariant,
} from '../../domain/models/asset';
import {
  BROKER_NON_REMUNERATED_CASH_CATALOG,
  BROKER_REMUNERATED_CASH_CATALOG,
  PLATFORM_DIRECTORY,
  type PlatformDirectoryEntry,
} from './brokersCashCatalog';
import {
  NON_REMUNERATED_ACCOUNT_CATALOG,
  OTHER_ASSETS_CATALOG,
  REMUNERATED_ACCOUNT_CATALOG,
} from './cashAndOtherCatalog';
import { EQUITY_FUNDS_CATALOG } from './equityFundsCatalog';
import { ETFS_CATALOG } from './etfsCatalog';
import {
  DIRECT_FIXED_INCOME_CATALOG,
  FIXED_INCOME_FUNDS_CATALOG,
} from './fixedIncomeCatalog';
import { CRYPTO_CATALOG, GOLD_CATALOG } from './marketAssetsCatalog';
import { STOCKS_CATALOG } from './stocksCatalog';

export { PLATFORM_DIRECTORY, type PlatformDirectoryEntry };

export const CATALOG_BY_CATEGORY: Record<
  AssetCategoryId,
  readonly CatalogProduct[]
> = {
  equity_funds: EQUITY_FUNDS_CATALOG,
  fixed_income_funds: FIXED_INCOME_FUNDS_CATALOG,
  etfs: ETFS_CATALOG,
  fixed_income: DIRECT_FIXED_INCOME_CATALOG,
  crypto: CRYPTO_CATALOG,
  gold: GOLD_CATALOG,
  stocks: STOCKS_CATALOG,
  remunerated_account: [
    ...REMUNERATED_ACCOUNT_CATALOG,
    ...BROKER_REMUNERATED_CASH_CATALOG,
  ],
  non_remunerated_account: [
    ...NON_REMUNERATED_ACCOUNT_CATALOG,
    ...BROKER_NON_REMUNERATED_CASH_CATALOG,
  ],
  other: OTHER_ASSETS_CATALOG,
};

export const FULL_CATALOG: readonly CatalogProduct[] = Object.values(
  CATALOG_BY_CATEGORY,
).flat();

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getCatalogByCategory(
  category: AssetCategoryId,
): readonly CatalogProduct[] {
  return CATALOG_BY_CATEGORY[category];
}

/**
 * Busca productos dentro de una categoría (o en todo el catálogo) ignorando tildes y mayúsculas.
 * Coincide por nombre, descripción, etiquetas, gestora, nombre oficial, ISIN o ticker.
 */
export function searchCatalogProducts(
  category: AssetCategoryId | 'all',
  query: string,
): readonly CatalogProduct[] {
  const source = category === 'all' ? FULL_CATALOG : CATALOG_BY_CATEGORY[category];
  const normalizedQuery = normalizeText(query);

  if (!normalizedQuery) {
    return source;
  }

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  return source.filter((product) => {
    const searchableChunks: string[] = [
      product.name,
      product.shortDescription,
      ...(product.tags ?? []),
    ];

    for (const variant of product.variants) {
      searchableChunks.push(variant.provider, variant.officialName);
      if (variant.isin) searchableChunks.push(variant.isin);
      if (variant.ticker) searchableChunks.push(variant.ticker);
    }

    const haystack = normalizeText(searchableChunks.join(' '));
    return tokens.every((token) => haystack.includes(token));
  });
}

export function findCatalogProductById(
  productId: string,
): CatalogProduct | undefined {
  return FULL_CATALOG.find((p) => p.id === productId);
}

/**
 * Devuelve el producto equivalente en el otro vehículo (Fondo Indexado <-> ETF)
 * cuando el índice dispone de ambas versiones con sus TER separados.
 */
export function findLinkedCatalogProduct(
  product: CatalogProduct,
): CatalogProduct | undefined {
  if (!product.linkedProductId) return undefined;
  return findCatalogProductById(product.linkedProductId);
}

export function findCatalogVariant(
  productId: string,
  variantId: string,
): { product: CatalogProduct; variant: CatalogProviderVariant } | undefined {
  const product = findCatalogProductById(productId);
  if (!product) return undefined;

  const variant = product.variants.find((v) => v.id === variantId);
  if (!variant) return undefined;

  return { product, variant };
}

export interface CatalogStats {
  readonly totalProducts: number;
  readonly totalVariants: number;
}

export function getCatalogStats(): CatalogStats {
  const totalVariants = FULL_CATALOG.reduce(
    (sum, p) => sum + p.variants.length,
    0,
  );
  return {
    totalProducts: FULL_CATALOG.length,
    totalVariants,
  };
}