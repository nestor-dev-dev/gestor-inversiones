import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Building2,
  ChevronRight,
  Layers,
  PlusCircle,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  findLinkedCatalogProduct,
  getCatalogByCategory,
  searchCatalogProducts,
} from '../../../data/catalog';
import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  TAX_TREATMENT_LABELS,
  type AssetCategoryId,
  type CatalogProduct,
  type CatalogProviderVariant,
  type TaxTreatment,
} from '../../../domain/models/asset';
import { formatTer } from '../../utils/formatters';

interface CatalogPickerStepProps {
  readonly category: AssetCategoryId;
  readonly onCategoryChange: (category: AssetCategoryId) => void;
  readonly selectedProduct: CatalogProduct | null;
  readonly onSelectProduct: (product: CatalogProduct | null) => void;
  readonly onSelectVariant: (
    product: CatalogProduct,
    variant: CatalogProviderVariant,
  ) => void;
  readonly onCreateCustom: (
    category: AssetCategoryId,
    prefillProductName?: string,
  ) => void;
}

const TAX_PILL_CLASSES: Record<TaxTreatment, string> = {
  traspasable:
    'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  no_traspasable:
    'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  retencion_origen:
    'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  exento_o_na:
    'border-slate-300/60 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function CatalogPickerStep({
  category,
  onCategoryChange,
  selectedProduct,
  onSelectProduct,
  onSelectVariant,
  onCreateCustom,
}: CatalogPickerStepProps) {
  const [query, setQuery] = useState('');

  const filteredProducts = useMemo(
    () => searchCatalogProducts(category, query),
    [category, query],
  );

  const activeCategoryMeta = CATEGORY_METADATA[category];

  const handleProductClick = (product: CatalogProduct) => {
    const hasLinkedVehicle = Boolean(findLinkedCatalogProduct(product));

    // Entra al Paso 2 si tiene varias gestoras O si permite alternar entre Fondo Indexado y ETF
    if (product.variants.length > 1 || hasLinkedVehicle) {
      onSelectProduct(product);
      return;
    }

    const singleVariant = product.variants[0];
    if (singleVariant) {
      onSelectVariant(product, singleVariant);
    }
  };

  // =========================================================================
  // PASO 2: Selección de Gestora / Emisor + Interruptor Fondo Indexado <-> ETF
  // =========================================================================
  if (selectedProduct) {
    const linkedProduct = findLinkedCatalogProduct(selectedProduct);
    const isCurrentlyEtf = selectedProduct.category === 'etfs';
    const fundProduct = isCurrentlyEtf ? linkedProduct : selectedProduct;
    const etfProduct = isCurrentlyEtf ? selectedProduct : linkedProduct;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3.5">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onSelectProduct(null)}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al catálogo de {activeCategoryMeta.shortLabel}
            </button>
            <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
              {selectedProduct.name}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedProduct.shortDescription}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
            <Building2 className="h-3.5 w-3.5" />
            {selectedProduct.variants.length}{' '}
            {selectedProduct.variants.length === 1 ? 'opción' : 'opciones'}
          </span>
        </div>

        {/* Selector dual Fondo Indexado <-> ETF con TER separados */}
        {fundProduct && etfProduct && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-400" />
              <span>Elige vehículo (compara TER y fiscalidad por separado):</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onSelectProduct(fundProduct)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                  !isCurrentlyEtf
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 shadow-sm dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>Fondo Indexado</span>
                <span className="tabular-nums-pro rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
                  {fundProduct.variants.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onSelectProduct(etfProduct)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                  isCurrentlyEtf
                    ? 'border-violet-500/50 bg-violet-500/10 text-violet-700 shadow-sm dark:text-violet-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>ETF Cotizado</span>
                <span className="tabular-nums-pro rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
                  {etfProduct.variants.length}
                </span>
              </button>
            </div>
          </div>
        )}

        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Elige la gestora, emisor o plataforma concreta (se guardará en{' '}
          <strong className="text-slate-900 dark:text-white">
            {CATEGORY_METADATA[selectedProduct.category].label}
          </strong>
          ):
        </p>

        <div className="grid max-h-[320px] grid-cols-1 gap-2.5 overflow-y-auto pr-1">
          {selectedProduct.variants.map((variant) => (
            <button
              key={variant.id}
              type="button"
              onClick={() => onSelectVariant(selectedProduct, variant)}
              className="group flex w-full items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-all hover:border-indigo-500/60 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800/80"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-300">
                    {variant.provider}
                  </span>
                  {variant.instrumentType && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        variant.instrumentType === 'etf'
                          ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                          : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                      }`}
                    >
                      {variant.instrumentType === 'etf' ? 'ETF' : 'Fondo'}
                    </span>
                  )}
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${TAX_PILL_CLASSES[variant.taxTreatment]}`}
                  >
                    {TAX_TREATMENT_LABELS[variant.taxTreatment]}
                  </span>
                  {variant.ter !== undefined && (
                    <span className="tabular-nums-pro rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      TER {formatTer(variant.ter)}
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {variant.officialName}
                </p>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {variant.isin && (
                    <span className="tabular-nums-pro rounded bg-slate-100 px-1.5 py-0.5 text-[10px] dark:bg-slate-800">
                      ISIN: {variant.isin}
                    </span>
                  )}
                  {variant.ticker && (
                    <span className="tabular-nums-pro rounded bg-slate-100 px-1.5 py-0.5 text-[10px] dark:bg-slate-800">
                      Ticker: {variant.ticker}
                    </span>
                  )}
                  {variant.defaultPlatform && (
                    <span>Plataforma habitual: {variant.defaultPlatform}</span>
                  )}
                </div>

                {variant.notes && (
                  <p className="text-[11px] italic text-slate-400 dark:text-slate-500">
                    {variant.notes}
                  </p>
                )}
              </div>

              <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-500" />
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            ¿Usas otra gestora distinta para este activo?
          </span>
          <button
            type="button"
            onClick={() =>
              onCreateCustom(selectedProduct.category, selectedProduct.name)
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-500 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-200 dark:hover:text-indigo-300"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Introducir manualmente
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PASO 1: Elegir Categoría (10 bloques) + Producto del Catálogo
  // =========================================================================
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          1. Selecciona el tipo de activo
        </p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {ASSET_CATEGORIES.map((catId) => {
            const meta = CATEGORY_METADATA[catId];
            const isSelected = category === catId;
            const catalogCount = getCatalogByCategory(catId).length;

            return (
              <button
                key={catId}
                type="button"
                onClick={() => {
                  onCategoryChange(catId);
                  setQuery('');
                }}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 shadow-sm dark:text-indigo-300'
                    : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="truncate">{meta.shortLabel}</span>
                </span>
                <span className="tabular-nums-pro shrink-0 text-[10px] opacity-70">
                  {catalogCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Buscador dentro del catálogo de la categoría */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Buscar en ${activeCategoryMeta.label} por nombre, gestora, ISIN o ticker...`}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-2.5 pr-9 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Borrar búsqueda"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onCreateCustom(category)}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 px-3.5 py-2.5 text-xs font-semibold text-fuchsia-700 transition-colors hover:bg-fuchsia-500/20 dark:text-fuchsia-300"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Crear personalizado</span>
        </button>
      </div>

      {/* Lista de productos del catálogo */}
      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>
            2. Elige un activo del catálogo de{' '}
            <strong className="text-slate-700 dark:text-slate-200">
              {activeCategoryMeta.label}
            </strong>
          </span>
          <span className="tabular-nums-pro text-[11px]">
            {filteredProducts.length} resultados
          </span>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center dark:border-slate-800 dark:bg-slate-900/40">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              No hay coincidencias en el catálogo para &ldquo;{query}&rdquo;
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Puedes añadirlo igualmente creando un activo personalizado.
            </p>
            <button
              type="button"
              onClick={() => onCreateCustom(category, query)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <PlusCircle className="h-4 w-4" />
              Crear &ldquo;{query}&rdquo; como personalizado
            </button>
          </div>
        ) : (
          <div className="grid max-h-[290px] grid-cols-1 gap-2 overflow-y-auto pr-1">
            {filteredProducts.map((product) => {
              const hasMultipleProviders = product.variants.length > 1;
              const hasLinkedVehicle = Boolean(product.linkedProductId);
              const firstVariant = product.variants[0];

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => handleProductClick(product)}
                  className="group flex w-full items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-indigo-500/60 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800/80"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 group-hover:text-indigo-600 sm:text-sm dark:text-white dark:group-hover:text-indigo-300">
                        {product.name}
                      </span>

                      {hasLinkedVehicle && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                          <ArrowLeftRight className="h-2.5 w-2.5" />
                          Fondo / ETF
                        </span>
                      )}

                      {hasMultipleProviders ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
                          <Layers className="h-3 w-3" />
                          {product.variants.length} gestoras
                        </span>
                      ) : (
                        firstVariant && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {firstVariant.provider}
                          </span>
                        )
                      )}
                    </div>

                    <p className="line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {product.shortDescription}
                    </p>

                    {hasMultipleProviders && (
                      <p className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                        Opciones:{' '}
                        {product.variants.map((v) => v.provider).join(' · ')}
                      </p>
                    )}
                  </div>

                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-500" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}