import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, X } from 'lucide-react';
import type {
  AssetCategoryId,
  CatalogProduct,
  CatalogProviderVariant,
} from '../../../domain/models/asset';
import { CatalogPickerStep } from '../portfolio/CatalogPickerStep';

interface CatalogAssetPickerModalProps {
  readonly isOpen: boolean;
  readonly initialCategory?: AssetCategoryId;
  readonly onClose: () => void;
  readonly onSelectVariant: (
    product: CatalogProduct,
    variant: CatalogProviderVariant,
  ) => void;
  readonly onCreateCustom: (
    category: AssetCategoryId,
    prefillProductName?: string,
  ) => void;
}

export function CatalogAssetPickerModal({
  isOpen,
  initialCategory = 'equity_funds',
  onClose,
  onSelectVariant,
  onCreateCustom,
}: CatalogAssetPickerModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sim-catalog-picker-title"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <CatalogAssetPickerContent
          key={initialCategory}
          initialCategory={initialCategory}
          onClose={onClose}
          onSelectVariant={onSelectVariant}
          onCreateCustom={onCreateCustom}
        />
      </div>
    </div>,
    document.body,
  );
}

interface CatalogAssetPickerContentProps {
  readonly initialCategory: AssetCategoryId;
  readonly onClose: () => void;
  readonly onSelectVariant: (
    product: CatalogProduct,
    variant: CatalogProviderVariant,
  ) => void;
  readonly onCreateCustom: (
    category: AssetCategoryId,
    prefillProductName?: string,
  ) => void;
}

function CatalogAssetPickerContent({
  initialCategory,
  onClose,
  onSelectVariant,
  onCreateCustom,
}: CatalogAssetPickerContentProps) {
  const [category, setCategory] = useState<AssetCategoryId>(initialCategory);
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(
    null,
  );

  const currentStep = selectedProduct ? 2 : 1;

  return (
    <>
      {/* Cabecera */}
      <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="sim-catalog-picker-title"
              className="text-base font-bold tracking-tight text-slate-900 dark:text-white"
            >
              Elegir activo del catálogo para la operación
            </h2>

            <ol className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
              <li
                className={
                  currentStep === 1
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                1. Categoría y Activo
              </li>
              <ChevronRight className="h-3 w-3 text-slate-400" />
              <li
                className={
                  currentStep === 2
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                2. Gestora / Emisor
              </li>
            </ol>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de catálogo"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Cuerpo reutilizando exactamente el mismo CatalogPickerStep del botón "+ Añadir" */}
      <div className="overflow-y-auto px-5 py-4">
        <CatalogPickerStep
          category={category}
          onCategoryChange={(nextCat) => {
            setCategory(nextCat);
            setSelectedProduct(null);
          }}
          selectedProduct={selectedProduct}
          onSelectProduct={setSelectedProduct}
          onSelectVariant={(product, variant) => {
            onSelectVariant(product, variant);
            onClose();
          }}
          onCreateCustom={(targetCategory, prefillName) => {
            onCreateCustom(targetCategory, prefillName);
            onClose();
          }}
        />
      </div>
    </>
  );
}