import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type { NewHoldingInput } from '../../../application/portfolioReducer';
import { PLATFORM_DIRECTORY } from '../../../data/catalog';
import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  TAX_TREATMENT_LABELS,
  getDefaultSpreadPct,
  type AssetCategoryId,
  type CatalogProduct,
  type CatalogProviderVariant,
  type PlatformRegion,
  type PortfolioHolding,
  type TaxTreatment,
} from '../../../domain/models/asset';
import { formatTer } from '../../utils/formatters';

interface HoldingDetailsFormProps {
  readonly mode: 'catalog' | 'custom' | 'edit';
  readonly initialCategory: AssetCategoryId;
  readonly selectedProduct?: CatalogProduct | null;
  readonly selectedVariant?: CatalogProviderVariant | null;
  readonly prefillName?: string;
  readonly existingHolding?: PortfolioHolding | null;
  readonly onBack?: () => void;
  readonly onCancel: () => void;
  readonly onSubmit: (data: NewHoldingInput) => void;
}

const DEFAULT_REMUNERATED_TAE_TEXT = '2.5';

const REGION_OPTIONS: ReadonlyArray<{
  readonly value: PlatformRegion;
  readonly label: string;
}> = [
  { value: 'es', label: 'España (IBAN / Registro ES)' },
  { value: 'eu_foreign', label: 'Extranjero UE (Modelo 721 si aplica)' },
  { value: 'non_eu', label: 'Fuera de la UE' },
  { value: 'self_custody', label: 'Autocustodia / Físico' },
];

const TAX_OPTIONS: readonly TaxTreatment[] = [
  'traspasable',
  'no_traspasable',
  'retencion_origen',
  'exento_o_na',
];

export function HoldingDetailsForm({
  mode,
  initialCategory,
  selectedProduct = null,
  selectedVariant = null,
  prefillName = '',
  existingHolding = null,
  onBack,
  onCancel,
  onSubmit,
}: HoldingDetailsFormProps) {
  const resolvedCategory: AssetCategoryId =
    existingHolding?.category ?? selectedProduct?.category ?? initialCategory;

  const isCustomAsset = mode === 'custom' || Boolean(existingHolding?.isCustom);

  const [category, setCategory] = useState<AssetCategoryId>(resolvedCategory);
  const [name, setName] = useState<string>(
    existingHolding?.name ?? selectedVariant?.officialName ?? prefillName,
  );
  const [provider, setProvider] = useState<string>(
    existingHolding?.provider ?? selectedVariant?.provider ?? '',
  );
  const [amountText, setAmountText] = useState<string>(
    existingHolding ? String(existingHolding.amountEur) : '',
  );
  const [platform, setPlatform] = useState<string>(
    existingHolding?.platform ?? selectedVariant?.defaultPlatform ?? '',
  );
  const [platformRegion, setPlatformRegion] = useState<PlatformRegion>(
    existingHolding?.platformRegion ?? selectedVariant?.defaultRegion ?? 'es',
  );
  const [isin, setIsin] = useState<string>(
    existingHolding?.isin ?? selectedVariant?.isin ?? '',
  );
  const [ticker, setTicker] = useState<string>(
    existingHolding?.ticker ?? selectedVariant?.ticker ?? '',
  );
  const [terText, setTerText] = useState<string>(
    existingHolding?.ter !== undefined
      ? String(existingHolding.ter)
      : selectedVariant?.ter !== undefined
        ? String(selectedVariant.ter)
        : '',
  );
  const [spreadText, setSpreadText] = useState<string>(
    existingHolding?.spreadPct !== undefined
      ? String(existingHolding.spreadPct)
      : selectedVariant?.spreadPct !== undefined
        ? String(selectedVariant.spreadPct)
        : '',
  );
  const [expectedReturnText, setExpectedReturnText] = useState<string>(() => {
    if (existingHolding?.expectedAnnualReturnPct !== undefined) {
      return String(existingHolding.expectedAnnualReturnPct);
    }
    if (mode !== 'edit' && resolvedCategory === 'remunerated_account') {
      return DEFAULT_REMUNERATED_TAE_TEXT;
    }
    return '';
  });
  const [taxTreatment, setTaxTreatment] = useState<TaxTreatment>(
    existingHolding?.taxTreatment ??
      selectedVariant?.taxTreatment ??
      CATEGORY_METADATA[resolvedCategory].defaultTaxTreatment,
  );
  const [notes, setNotes] = useState<string>(
    existingHolding?.notes ?? selectedVariant?.notes ?? '',
  );
  const [showAllPlatforms, setShowAllPlatforms] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(mode !== 'catalog');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const showTopReturnField =
    mode === 'custom' ||
    (mode === 'catalog' && category === 'remunerated_account');

  const autoSpreadPct = useMemo(
    () =>
      selectedVariant?.spreadPct ??
      getDefaultSpreadPct(
        category,
        platform || selectedVariant?.defaultPlatform,
      ),
    [category, platform, selectedVariant],
  );

  const previewSpreadPct = useMemo(() => {
    const clean = spreadText.replace(',', '.').trim();
    if (clean.length > 0) {
      const parsed = Number(clean);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return autoSpreadPct;
  }, [autoSpreadPct, spreadText]);

  const quickPickPlatforms = useMemo(
    () =>
      showAllPlatforms
        ? PLATFORM_DIRECTORY
        : PLATFORM_DIRECTORY.filter((p) => p.quickPick),
    [showAllPlatforms],
  );

  const handleCategorySwitch = (nextCategory: AssetCategoryId) => {
    setCategory(nextCategory);
    if (mode === 'custom') {
      setTaxTreatment(CATEGORY_METADATA[nextCategory].defaultTaxTreatment);
    }
    if (
      nextCategory === 'remunerated_account' &&
      expectedReturnText.trim() === ''
    ) {
      setExpectedReturnText(DEFAULT_REMUNERATED_TAE_TEXT);
    }
  };

  const handlePlatformInputChange = (nextName: string) => {
    setPlatform(nextName);
    const match = PLATFORM_DIRECTORY.find(
      (entry) => entry.name.toLowerCase() === nextName.trim().toLowerCase(),
    );
    if (match) {
      setPlatformRegion(match.region);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Introduce un nombre para el activo.');
      return;
    }

    const parsedAmount = Number(amountText.replace(',', '.').trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setErrorMessage('Introduce un importe válido en euros (0 o superior).');
      return;
    }

    let parsedTer: number | undefined;
    const cleanTer = terText.replace(',', '.').trim();
    if (cleanTer.length > 0) {
      const numTer = Number(cleanTer);
      if (!Number.isFinite(numTer) || numTer < 0 || numTer > 100) {
        setErrorMessage('El TER debe ser un porcentaje válido entre 0 y 100.');
        return;
      }
      parsedTer = numTer;
    }

    let parsedSpread: number | undefined;
    const cleanSpread = spreadText.replace(',', '.').trim();
    if (cleanSpread.length > 0) {
      const numSpread = Number(cleanSpread);
      if (!Number.isFinite(numSpread) || numSpread < 0 || numSpread > 25) {
        setErrorMessage(
          'El spread / comisión de operación debe estar entre 0% y 25%.',
        );
        return;
      }
      parsedSpread = numSpread;
    }

    let parsedExpectedReturn: number | undefined;
    const cleanReturn = expectedReturnText.replace(',', '.').trim();
    if (mode === 'custom' && cleanReturn.length === 0) {
      setErrorMessage(
        'Introduce la rentabilidad anual media estimada (%) para tu activo personalizado (ej: 7,5 o 0).',
      );
      return;
    }
    if (cleanReturn.length > 0) {
      const numReturn = Number(cleanReturn);
      if (!Number.isFinite(numReturn) || numReturn < -100 || numReturn > 1000) {
        setErrorMessage(
          'La rentabilidad anual media debe estar entre -100% y 1000%.',
        );
        return;
      }
      parsedExpectedReturn = numReturn;
    }

    const payload: NewHoldingInput = {
      category,
      name: trimmedName,
      productName: existingHolding?.productName ?? selectedProduct?.name,
      provider: provider.trim() || undefined,
      catalogProductId: existingHolding?.catalogProductId ?? selectedProduct?.id,
      catalogVariantId: existingHolding?.catalogVariantId ?? selectedVariant?.id,
      isCustom: mode === 'custom' ? true : existingHolding?.isCustom ?? false,
      amountEur: parsedAmount,
      isin: isin.trim().toUpperCase() || undefined,
      ticker: ticker.trim().toUpperCase() || undefined,
      ter: parsedTer,
      spreadPct: parsedSpread,
      expectedAnnualReturnPct: parsedExpectedReturn,
      taxTreatment,
      platform: platform.trim() || 'Sin plataforma',
      platformRegion,
      notes: notes.trim() || undefined,
    };

    onSubmit(payload);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Tarjeta resumen cuando viene precargado desde el catálogo */}
      {mode === 'catalog' && selectedVariant && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Cambiar selección
                </button>
              )}
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                {selectedVariant.officialName}
              </h4>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {CATEGORY_METADATA[category].label} · {selectedVariant.provider}
              </p>
            </div>
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              {TAX_TREATMENT_LABELS[taxTreatment]}
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            {isin && (
              <span className="tabular-nums-pro rounded bg-white/80 px-2 py-0.5 dark:bg-slate-900">
                ISIN: {isin}
              </span>
            )}
            {ticker && (
              <span className="tabular-nums-pro rounded bg-white/80 px-2 py-0.5 dark:bg-slate-900">
                Ticker: {ticker}
              </span>
            )}
            <span className="tabular-nums-pro rounded bg-white/80 px-2 py-0.5 dark:bg-slate-900">
              TER anual: {formatTer(selectedVariant.ter)}
            </span>
            <span
              title="Coste estimado por compra o venta (spread + tarifa del bróker)"
              className="tabular-nums-pro rounded bg-white/80 px-2 py-0.5 dark:bg-slate-900"
            >
              Spread/op.: {formatTer(previewSpreadPct)}
            </span>
          </div>
        </div>
      )}

      {/* Aviso de creación personalizada */}
      {mode === 'custom' && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 p-3 text-xs text-fuchsia-800 dark:text-fuchsia-200">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Estás creando un <strong>activo personalizado</strong>. Incluye su{' '}
              <strong>rentabilidad anual media (%)</strong> para que pueda
              simularse en el Gráfico Variable y en Cartera.
            </span>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="shrink-0 font-semibold underline"
            >
              Volver
            </button>
          )}
        </div>
      )}

      {/* Bloque principal: Importe + Plataforma */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="holding-amount"
            className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Importe actual (€) *
          </label>
          <input
            id="holding-amount"
            type="text"
            inputMode="decimal"
            autoFocus={mode === 'catalog'}
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            placeholder="Ej: 1250,50"
            className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <div>
          <label
            htmlFor="holding-platform"
            className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Plataforma / Bróker / Banco *
          </label>
          <input
            id="holding-platform"
            type="text"
            list="platform-directory-list"
            value={platform}
            onChange={(e) => handlePlatformInputChange(e.target.value)}
            placeholder="Ej: MyInvestor, XTB, DEGIRO, Trade Republic..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <datalist id="platform-directory-list">
            {PLATFORM_DIRECTORY.map((entry) => (
              <option key={entry.name} value={entry.name} />
            ))}
          </datalist>
        </div>
      </div>

      {/* Chips rápidos de brókers / bancos / exchanges */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Brókers / Bancos:
          </span>
          {quickPickPlatforms.map((pick) => (
            <button
              key={pick.name}
              type="button"
              onClick={() => {
                setPlatform(pick.name);
                setPlatformRegion(pick.region);
              }}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                platform === pick.name
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {pick.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowAllPlatforms((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-indigo-600 hover:bg-indigo-500/10 dark:border-slate-700 dark:text-indigo-300"
          >
            {showAllPlatforms ? (
              <>
                <ChevronUp className="h-3 w-3" />
                Menos
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3" />
                Ver todas ({PLATFORM_DIRECTORY.length})
              </>
            )}
          </button>
        </div>
      </div>

      {/* Rentabilidad anual media destacada para personalizados y cuentas remuneradas (2,5% por defecto) */}
      {showTopReturnField && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3.5">
          <label
            htmlFor="holding-expected-return-top"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <TrendingUp className="h-3.5 w-3.5 text-indigo-500" />
            <span>
              {category === 'remunerated_account'
                ? 'Rentabilidad anual / TAE (%)'
                : 'Rentabilidad anual media estimada (%) *'}
            </span>
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-44">
              <input
                id="holding-expected-return-top"
                type="text"
                inputMode="decimal"
                value={expectedReturnText}
                onChange={(e) => setExpectedReturnText(e.target.value)}
                placeholder={category === 'remunerated_account' ? '2,5' : 'Ej: 7,5'}
                className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-white py-2 pr-8 pl-3 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs font-semibold text-slate-400">
                %
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {category === 'remunerated_account'
                ? 'Por defecto 2,5% TAE. Déjalo vacío para seguir la curva histórica del BCE.'
                : 'Estimación anual compuesta (ej. 0% efectivo, 3% renta fija, 7–9% bolsa).'}
            </p>
          </div>
        </div>
      )}

      {/* Botón para desplegar/ocultar metadatos técnicos cuando viene del catálogo */}
      {mode === 'catalog' && (
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>
            {showAdvanced
              ? 'Ocultar datos técnicos precargados'
              : 'Editar nombre, ISIN, TER, spread, rentabilidad estimada, fiscalidad o región'}
          </span>
        </button>
      )}

      {/* Datos completos / avanzados */}
      {showAdvanced && (
        <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="holding-category"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Categoría
              </label>
              <select
                id="holding-category"
                value={category}
                onChange={(e) =>
                  handleCategorySwitch(e.target.value as AssetCategoryId)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {ASSET_CATEGORIES.map((catId) => (
                  <option key={catId} value={catId}>
                    {CATEGORY_METADATA[catId].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="holding-provider"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Gestora / Emisor
              </label>
              <input
                id="holding-provider"
                type="text"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="Ej: Vanguard, iShares, Propio..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="holding-name"
              className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
            >
              Nombre completo del activo *
            </label>
            <input
              id="holding-name"
              type="text"
              autoFocus={mode === 'custom'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Plaza de garaje Madrid, Fondo Indexado..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="holding-isin"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                ISIN (opcional)
              </label>
              <input
                id="holding-isin"
                type="text"
                value={isin}
                onChange={(e) => setIsin(e.target.value)}
                placeholder="IE00..."
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs uppercase text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="holding-ticker"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Ticker (opcional)
              </label>
              <input
                id="holding-ticker"
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value)}
                placeholder="BTC, SPYI..."
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs uppercase text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="holding-ter"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                TER anual % (gestión)
              </label>
              <input
                id="holding-ter"
                type="text"
                inputMode="decimal"
                value={terText}
                onChange={(e) => setTerText(e.target.value)}
                placeholder="0,16"
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="holding-spread"
                title="Coste puntual al comprar o vender (diferencial bid-ask + tarifa del bróker)"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Spread / Com. op. %
              </label>
              <input
                id="holding-spread"
                type="text"
                inputMode="decimal"
                value={spreadText}
                onChange={(e) => setSpreadText(e.target.value)}
                placeholder={`${autoSpreadPct.toLocaleString('es-ES', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })} (auto)`}
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {!showTopReturnField && (
            <div>
              <label
                htmlFor="holding-expected-return"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Rentabilidad media anual %{' '}
                {isCustomAsset
                  ? '(personalizado)'
                  : category === 'remunerated_account'
                    ? '(TAE)'
                    : '(opcional · vacío = histórico EUR)'}
              </label>
              <input
                id="holding-expected-return"
                type="text"
                inputMode="decimal"
                value={expectedReturnText}
                onChange={(e) => setExpectedReturnText(e.target.value)}
                placeholder={category === 'remunerated_account' ? '2,5' : 'Ej: 7,5'}
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none sm:w-48 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="holding-tax"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Fiscalidad (España)
              </label>
              <select
                id="holding-tax"
                value={taxTreatment}
                onChange={(e) => setTaxTreatment(e.target.value as TaxTreatment)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {TAX_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {TAX_TREATMENT_LABELS[opt]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="holding-region"
                className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Jurisdicción de la plataforma
              </label>
              <select
                id="holding-region"
                value={platformRegion}
                onChange={(e) =>
                  setPlatformRegion(e.target.value as PlatformRegion)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {REGION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Notas personales */}
      <div>
        <label
          htmlFor="holding-notes"
          className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          Notas personales (opcional)
        </label>
        <input
          id="holding-notes"
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ej: Motor global 80%, Plan de inversión mensual, Colchón..."
          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
      </div>

      {/* Mensaje de error de validación */}
      {errorMessage && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300">
          {errorMessage}
        </p>
      )}

      {/* Acciones del formulario (full-width en móvil) */}
      <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-3.5 sm:flex-row sm:items-center sm:justify-end dark:border-slate-800">
        <button
          type="button"
          onClick={onCancel}
          className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto sm:py-2 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/25 transition-all hover:bg-indigo-500 sm:w-auto sm:py-2"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>
            {mode === 'edit' ? 'Guardar cambios' : 'Añadir a mi cartera'}
          </span>
        </button>
      </div>
    </form>
  );
}