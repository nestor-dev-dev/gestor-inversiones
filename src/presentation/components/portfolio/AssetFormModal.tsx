import { useEffect, useState } from 'react';
import { ChevronRight, Sparkles, X } from 'lucide-react';
import type {
  NewHoldingInput,
  UpdateHoldingInput,
} from '../../../application/portfolioReducer';
import type {
  AssetCategoryId,
  CatalogProduct,
  CatalogProviderVariant,
  PortfolioHolding,
} from '../../../domain/models/asset';
import { CatalogPickerStep } from './CatalogPickerStep';
import { HoldingDetailsForm } from './HoldingDetailsForm';

interface AssetFormModalProps {
  readonly isOpen: boolean;
  readonly defaultCategory?: AssetCategoryId;
  readonly editingHolding?: PortfolioHolding | null;
  readonly onClose: () => void;
  readonly onSaveNew: (input: NewHoldingInput) => void;
  readonly onSaveEdit: (id: string, patch: UpdateHoldingInput) => void;
}

type ModalStep = 'catalog' | 'details';
type DetailsMode = 'catalog' | 'custom' | 'edit';

export function AssetFormModal({
  isOpen,
  defaultCategory = 'equity_funds',
  editingHolding = null,
  onClose,
  onSaveNew,
  onSaveEdit,
}: AssetFormModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modalKey = editingHolding
    ? `edit-${editingHolding.id}`
    : `new-${defaultCategory}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <AssetFormModalContent
          key={modalKey}
          defaultCategory={defaultCategory}
          editingHolding={editingHolding}
          onClose={onClose}
          onSaveNew={onSaveNew}
          onSaveEdit={onSaveEdit}
        />
      </div>
    </div>
  );
}

interface AssetFormModalContentProps {
  readonly defaultCategory: AssetCategoryId;
  readonly editingHolding: PortfolioHolding | null;
  readonly onClose: () => void;
  readonly onSaveNew: (input: NewHoldingInput) => void;
  readonly onSaveEdit: (id: string, patch: UpdateHoldingInput) => void;
}

function AssetFormModalContent({
  defaultCategory,
  editingHolding,
  onClose,
  onSaveNew,
  onSaveEdit,
}: AssetFormModalContentProps) {
  const isEditing = Boolean(editingHolding);

  const [step, setStep] = useState<ModalStep>(isEditing ? 'details' : 'catalog');
  const [detailsMode, setDetailsMode] = useState<DetailsMode>(
    isEditing ? 'edit' : 'catalog',
  );
  const [category, setCategory] = useState<AssetCategoryId>(
    editingHolding?.category ?? defaultCategory,
  );
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(
    null,
  );
  const [selectedVariant, setSelectedVariant] =
    useState<CatalogProviderVariant | null>(null);
  const [customPrefillName, setCustomPrefillName] = useState<string>('');

  const handleSelectVariant = (
    product: CatalogProduct,
    variant: CatalogProviderVariant,
  ) => {
    setSelectedProduct(product);
    setSelectedVariant(variant);
    setCategory(product.category);
    setDetailsMode('catalog');
    setStep('details');
  };

  const handleCreateCustom = (
    targetCategory: AssetCategoryId,
    prefillProductName = '',
  ) => {
    setCategory(targetCategory);
    setSelectedVariant(null);
    setCustomPrefillName(prefillProductName);
    setDetailsMode('custom');
    setStep('details');
  };

  const handleBackFromDetails = () => {
    setStep('catalog');
    // Si venía de un producto con 1 sola variante, vuelve directo al listado general
    if (
      detailsMode === 'catalog' &&
      selectedProduct &&
      selectedProduct.variants.length <= 1
    ) {
      setSelectedProduct(null);
    }
    setSelectedVariant(null);
  };

  const handleSubmitForm = (data: NewHoldingInput) => {
    if (editingHolding) {
      const { id: _ignoredId, ...patch } = data;
      void _ignoredId;
      onSaveEdit(editingHolding.id, patch);
      return;
    }
    onSaveNew(data);
  };

  const currentVisualStep =
    step === 'details' ? 3 : selectedProduct ? 2 : 1;

  const modalTitle = isEditing
    ? 'Editar posición'
    : detailsMode === 'custom' && step === 'details'
      ? 'Nuevo activo personalizado'
      : 'Añadir activo a tu cartera';

  return (
    <>
      {/* Cabecera fija con título y breadcrumbs */}
      <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="asset-modal-title"
              className="text-base font-bold tracking-tight text-slate-900 dark:text-white"
            >
              {modalTitle}
            </h2>

            {!isEditing && (
              <ol className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                <li
                  className={
                    currentVisualStep === 1
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }
                >
                  1. Categoría y Activo
                </li>
                <ChevronRight className="h-3 w-3 text-slate-400" />
                <li
                  className={
                    currentVisualStep === 2
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }
                >
                  2. Gestora / Emisor
                </li>
                <ChevronRight className="h-3 w-3 text-slate-400" />
                <li
                  className={
                    currentVisualStep === 3
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }
                >
                  3. Importe y Datos
                </li>
              </ol>
            )}

            {isEditing && editingHolding && (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                <span>{editingHolding.name}</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Cuerpo desplazable */}
      <div className="overflow-y-auto px-5 py-4">
        {step === 'catalog' ? (
          <CatalogPickerStep
            category={category}
            onCategoryChange={(nextCat) => {
              setCategory(nextCat);
              setSelectedProduct(null);
            }}
            selectedProduct={selectedProduct}
            onSelectProduct={setSelectedProduct}
            onSelectVariant={handleSelectVariant}
            onCreateCustom={handleCreateCustom}
          />
        ) : (
          <HoldingDetailsForm
            mode={detailsMode}
            initialCategory={category}
            selectedProduct={selectedProduct}
            selectedVariant={selectedVariant}
            prefillName={customPrefillName}
            existingHolding={editingHolding}
            onBack={isEditing ? undefined : handleBackFromDetails}
            onCancel={onClose}
            onSubmit={handleSubmitForm}
          />
        )}
      </div>
    </>
  );
}