import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Globe,
  Info,
  Landmark,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  TAX_COUNTRIES,
  TAX_DATA_UPDATED_AT,
} from '../../../data/tax/taxCountries';
import {
  DEFAULT_TAX_CONFIG,
  type CustomTaxConfig,
  type TaxBaseMode,
  type TaxConfig,
} from '../../../domain/models/tax';
import {
  calculateAnnualTaxReal,
  calculateGrossForNetReal,
  cloneResolvedToCustomTax,
  getAvailableTaxCurrencies,
  getDefaultFxForCurrency,
  getInterestAndDividendTaxRate,
  normalizeTaxBrackets,
  resolveTaxDefinition,
} from '../../../domain/services/taxEngine';
import { formatEur, formatPercent } from '../../utils/formatters';

interface TaxSettingsModalProps {
  readonly isOpen: boolean;
  readonly value: TaxConfig;
  readonly onClose: () => void;
  readonly onSave: (next: TaxConfig) => void;
}

interface DraftBracketRow {
  readonly id: string;
  readonly upToText: string;
  readonly rateText: string;
}

interface DraftSocialRow {
  readonly id: string;
  readonly name: string;
  readonly rateText: string;
}

function createRowId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function parseNonNeg(raw: string, fallback = 0): number {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseOptionalNonNeg(raw: string): number | null {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function formatMoneyLocal(value: number, currency: string): string {
  return `${Math.round(value).toLocaleString('es-ES')} ${currency}`;
}

export function TaxSettingsModal({
  isOpen,
  value,
  onClose,
  onSave,
}: TaxSettingsModalProps) {
  const [country, setCountry] = useState<string>(value.country);
  const [scale, setScale] = useState<string | null>(value.scale);

  // Estado editable del modo Personalizado
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customCurrency, setCustomCurrency] = useState<string>('EUR');
  const [customFxText, setCustomFxText] = useState<string>('1');
  const [customOn, setCustomOn] = useState<TaxBaseMode>('gain');
  const [customAllowanceText, setCustomAllowanceText] = useState<string>('0');
  const [customInclusionText, setCustomInclusionText] = useState<string>('100');
  const [customDivRateText, setCustomDivRateText] = useState<string>('');
  const [customSupportsTraspaso, setCustomSupportsTraspaso] =
    useState<boolean>(false);
  const [customBrackets, setCustomBrackets] = useState<
    readonly DraftBracketRow[]
  >([]);
  const [customSocial, setCustomSocial] = useState<readonly DraftSocialRow[]>(
    [],
  );

  // Simulador interactivo de ejemplo (en € de hoy)
  const [previewNetAnnualText, setPreviewNetAnnualText] =
    useState<string>('18000');
  const [previewGainPctText, setPreviewGainPctText] = useState<string>('70');

  const hydrateCustomFromConfig = (cfg: CustomTaxConfig) => {
    setCustomFrom(cfg.from ?? '');
    setCustomCurrency(cfg.currency);
    setCustomFxText(String(cfg.fx));
    setCustomOn(cfg.on);
    setCustomAllowanceText(String(cfg.allowance));
    setCustomInclusionText(String(Math.round(cfg.inclusion * 1000) / 10));
    setCustomDivRateText(
      cfg.divRate !== null && cfg.divRate !== undefined
        ? String(cfg.divRate)
        : '',
    );
    setCustomSupportsTraspaso(Boolean(cfg.supportsFundTraspasoExemption));
    setCustomBrackets(
      cfg.brackets.map((b, i) => ({
        id: `b-${i}-${Date.now()}`,
        upToText: b.upTo === null ? '' : String(b.upTo),
        rateText: String(b.rate),
      })),
    );
    setCustomSocial(
      cfg.social.map((s, i) => ({
        id: `s-${i}-${Date.now()}`,
        name: s.name,
        rateText: String(s.rate),
      })),
    );
  };

  useEffect(() => {
    if (!isOpen) return;
    setCountry(value.country);
    setScale(value.scale);

    const baseCustom =
      value.custom ?? cloneResolvedToCustomTax(resolveTaxDefinition(value));
    hydrateCustomFromConfig(baseCustom);
  }, [isOpen, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const currencies = useMemo(() => getAvailableTaxCurrencies(), []);

  const builtCustomConfig = useMemo<CustomTaxConfig>(() => {
    const rawBrackets = customBrackets.map((row, idx) => ({
      upTo:
        idx === customBrackets.length - 1
          ? null
          : parseOptionalNonNeg(row.upToText),
      rate: Math.min(99, parseNonNeg(row.rateText, 0)),
    }));
    const normalized = normalizeTaxBrackets(rawBrackets) ?? [
      { upTo: null, rate: 0 },
    ];

    const social = customSocial.map((row) => ({
      name: row.name.trim() || 'Cotización social',
      rate: Math.min(99, parseNonNeg(row.rateText, 0)),
    }));

    const fxVal =
      customCurrency === 'EUR'
        ? 1
        : Math.max(
            0.0001,
            parseNonNeg(customFxText, getDefaultFxForCurrency(customCurrency)),
          );

    return {
      ...(customFrom ? { from: customFrom } : {}),
      currency: customCurrency,
      fx: fxVal,
      on: customOn,
      allowance: parseNonNeg(customAllowanceText, 0),
      inclusion: Math.min(1, Math.max(0, parseNonNeg(customInclusionText, 100) / 100)),
      divRate: parseOptionalNonNeg(customDivRateText),
      supportsFundTraspasoExemption: customSupportsTraspaso,
      brackets: normalized,
      social,
    };
  }, [
    customAllowanceText,
    customBrackets,
    customCurrency,
    customDivRateText,
    customFrom,
    customFxText,
    customInclusionText,
    customOn,
    customSocial,
    customSupportsTraspaso,
  ]);

  const draftConfig = useMemo<TaxConfig>(
    () => ({
      country,
      scale: country === 'CUSTOM' ? null : scale,
      custom: country === 'CUSTOM' ? builtCustomConfig : value.custom,
    }),
    [builtCustomConfig, country, scale, value.custom],
  );

  const resolvedDef = useMemo(
    () => resolveTaxDefinition(draftConfig),
    [draftConfig],
  );

  const selectedCountryObj = useMemo(
    () => TAX_COUNTRIES.find((c) => c.id === country) ?? null,
    [country],
  );

  // Previsualización en vivo Neto -> Bruto + desglose por tramos
  const preview = useMemo(() => {
    const desiredNet = parseNonNeg(previewNetAnnualText, 18000);
    const gainFrac = Math.min(1, Math.max(0, parseNonNeg(previewGainPctText, 70) / 100));
    const gross = calculateGrossForNetReal(resolvedDef, desiredNet, gainFrac, 0);
    const taxableBase =
      resolvedDef.on === 'all' ? gross : gross * gainFrac;
    const calc = calculateAnnualTaxReal(resolvedDef, taxableBase);
    const effectiveOnGross = gross > 0 ? calc.totalTaxEur / gross : 0;

    return {
      desiredNet,
      gainFrac,
      gross,
      taxableBase,
      calc,
      effectiveOnGross,
      interestRatePct: getInterestAndDividendTaxRate(resolvedDef) * 100,
    };
  }, [previewGainPctText, previewNetAnnualText, resolvedDef]);

  const handleSelectCountry = (nextCountry: string) => {
    if (nextCountry === 'CUSTOM') {
      const cloned = cloneResolvedToCustomTax(resolvedDef);
      hydrateCustomFromConfig(cloned);
      setCountry('CUSTOM');
      setScale(null);
      return;
    }

    const found = TAX_COUNTRIES.find((c) => c.id === nextCountry);
    setCountry(nextCountry);
    setScale(found?.scales[0]?.id ?? null);
  };

  const handleCloneToCustom = () => {
    const cloned = cloneResolvedToCustomTax(resolvedDef);
    hydrateCustomFromConfig(cloned);
    setCountry('CUSTOM');
    setScale(null);
  };

  const handleAddBracket = () => {
    setCustomBrackets((prev) => {
      if (prev.length === 0) {
        return [{ id: createRowId('b'), upToText: '', rateText: '19' }];
      }
      const last = prev[prev.length - 1];
      const beforeLast = prev[prev.length - 2];
      const suggestedLimit = beforeLast
        ? Math.round(parseNonNeg(beforeLast.upToText, 10000) * 2)
        : 20000;
      const inserted: DraftBracketRow = {
        id: createRowId('b'),
        upToText: String(suggestedLimit),
        rateText: last.rateText,
      };
      return [...prev.slice(0, -1), inserted, last];
    });
  };

  const handleRemoveBracket = (id: string) => {
    setCustomBrackets((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((r) => r.id !== id);
      const lastIdx = next.length - 1;
      return next.map((r, idx) =>
        idx === lastIdx ? { ...r, upToText: '' } : r,
      );
    });
  };

  const handleAddSocial = () => {
    setCustomSocial((prev) => [
      ...prev,
      { id: createRowId('s'), name: 'Cotización social', rateText: '10' },
    ]);
  };

  const handleResetDefault = () => {
    setCountry(DEFAULT_TAX_CONFIG.country);
    setScale(DEFAULT_TAX_CONFIG.scale);
  };

  const handleSave = () => {
    onSave(draftConfig);
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Configuración fiscal por país y tramos"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-xs sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/90 dark:bg-slate-900">
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
              <Globe className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Impuestos por País y Tramos (Indexados a Inflación)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Referencia {TAX_DATA_UPDATED_AT} · Los tramos se actualizan con
                el IPC hasta tu jubilación
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración fiscal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Cuerpo deslizable */}
        <div className="space-y-4 overflow-y-auto p-4">
          {/* Selector de País + Régimen */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="tax-country-select"
                className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400"
              >
                País de residencia fiscal
              </label>
              <select
                id="tax-country-select"
                value={country}
                onChange={(e) => handleSelectCountry(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {TAX_COUNTRIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currency})
                  </option>
                ))}
                <option value="CUSTOM">✏️ Personalizado (editar tramos)</option>
              </select>
            </div>

            {selectedCountryObj && selectedCountryObj.scales.length > 1 ? (
              <div className="space-y-1">
                <label
                  htmlFor="tax-scale-select"
                  className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400"
                >
                  Régimen fiscal
                </label>
                <select
                  id="tax-scale-select"
                  value={resolvedDef.scaleId ?? selectedCountryObj.scales[0].id}
                  onChange={(e) => setScale(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {selectedCountryObj.scales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : country !== 'CUSTOM' ? (
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleCloneToCustom}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Personalizar estos tramos</span>
                </button>
              </div>
            ) : (
              <div className="flex items-end justify-end">
                <button
                  type="button"
                  onClick={handleResetDefault}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Volver a España</span>
                </button>
              </div>
            )}
          </div>

          {/* Nota informativa + botón clonar a personalizado cuando hay varios regímenes */}
          {country !== 'CUSTOM' && (
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="min-w-0 flex-1 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <p className="flex items-start gap-1.5">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <span>
                    {resolvedDef.note ||
                      'Escala estatal de referencia en precios de hoy.'}
                  </span>
                </p>
                <div className="flex flex-wrap gap-2 pt-1 text-[10px]">
                  <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    Base:{' '}
                    {resolvedDef.on === 'gain'
                      ? 'Solo plusvalía'
                      : 'Toda la retirada'}
                  </span>
                  {resolvedDef.allowance > 0 && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      Mínimo exento:{' '}
                      {formatMoneyLocal(
                        resolvedDef.allowance,
                        resolvedDef.currency,
                      )}
                      /año
                    </span>
                  )}
                  {resolvedDef.inclusion < 1 && (
                    <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-700 dark:text-cyan-300">
                      Inclusión: {Math.round(resolvedDef.inclusion * 100)}%
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      resolvedDef.supportsFundTraspasoExemption
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    Traspaso fondos:{' '}
                    {resolvedDef.supportsFundTraspasoExemption
                      ? 'Exento (0 €)'
                      : 'Tributa'}
                  </span>
                </div>
              </div>

              {selectedCountryObj && selectedCountryObj.scales.length > 1 && (
                <button
                  type="button"
                  onClick={handleCloneToCustom}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>Personalizar</span>
                </button>
              )}
            </div>
          )}

          {/* Tabla de tramos: SOLO LECTURA en preset o EDITABLE en CUSTOM */}
          {country !== 'CUSTOM' ? (
            <div className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:bg-slate-950/70 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Tramo anual ({resolvedDef.currency} de hoy)</th>
                    <th className="px-3 py-2 text-right">Tipo marginal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {resolvedDef.brackets.map((b, idx) => {
                    const prev =
                      idx === 0 ? 0 : (resolvedDef.brackets[idx - 1].upTo ?? 0);
                    const rangeText =
                      b.upTo === null
                        ? idx === 0
                          ? 'Cualquier importe'
                          : `Más de ${formatMoneyLocal(prev, resolvedDef.currency)}`
                        : `${formatMoneyLocal(prev, resolvedDef.currency)} – ${formatMoneyLocal(b.upTo, resolvedDef.currency)}`;

                    return (
                      <tr
                        key={`preset-b-${idx}`}
                        className="tabular-nums-pro text-slate-700 dark:text-slate-200"
                      >
                        <td className="px-3 py-1.5">{rangeText}</td>
                        <td className="px-3 py-1.5 text-right font-bold">
                          {b.rate.toLocaleString('es-ES', {
                            maximumFractionDigits: 3,
                          })}
                          %
                        </td>
                      </tr>
                    );
                  })}
                  {resolvedDef.social.map((s, idx) => (
                    <tr
                      key={`preset-s-${idx}`}
                      className="tabular-nums-pro bg-amber-500/5 text-amber-800 dark:text-amber-200"
                    >
                      <td className="px-3 py-1.5">+ {s.name}</td>
                      <td className="px-3 py-1.5 text-right font-bold">
                        +{s.rate.toLocaleString('es-ES')}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-indigo-500/35 bg-indigo-500/5 p-3 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Editor de impuestos personalizado
                </span>
                {customFrom && (
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Basado en: {customFrom}
                  </span>
                )}
              </div>

              {/* Parámetros generales */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Tributa sobre</span>
                  <select
                    value={customOn}
                    onChange={(e) =>
                      setCustomOn(e.target.value as TaxBaseMode)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="gain">Solo plusvalía</option>
                    <option value="all">Toda la retirada</option>
                  </select>
                </label>

                <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Moneda tramos</span>
                  <select
                    value={customCurrency}
                    onChange={(e) => {
                      const nextCurr = e.target.value;
                      setCustomCurrency(nextCurr);
                      setCustomFxText(String(getDefaultFxForCurrency(nextCurr)));
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {currencies.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Exento/año ({customCurrency})</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={customAllowanceText}
                    onChange={(e) => setCustomAllowanceText(e.target.value)}
                    className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </label>

                <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Inclusión (%)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={customInclusionText}
                    onChange={(e) => setCustomInclusionText(e.target.value)}
                    className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {customCurrency !== 'EUR' && (
                  <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                    <span>Tipo de cambio ({customCurrency} por 1 €)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={customFxText}
                      onChange={(e) => setCustomFxText(e.target.value)}
                      className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </label>
                )}

                <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  <span>Imp. intereses/div. % (auto si vacío)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Auto"
                    value={customDivRateText}
                    onChange={(e) => setCustomDivRateText(e.target.value)}
                    className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs font-semibold text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </label>

                <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 select-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={customSupportsTraspaso}
                    onChange={(e) =>
                      setCustomSupportsTraspaso(e.target.checked)
                    }
                    className="h-3.5 w-3.5 rounded accent-emerald-600"
                  />
                  <span>Traspaso fondos exento (0 €)</span>
                </label>
              </div>

              {/* Tramos editables */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                    Tramos progresivos ({customCurrency}/año de hoy)
                  </span>
                  <button
                    type="button"
                    onClick={handleAddBracket}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Añadir tramo</span>
                  </button>
                </div>

                <div className="space-y-1.5">
                  {customBrackets.map((row, idx) => {
                    const isLast = idx === customBrackets.length - 1;
                    return (
                      <div
                        key={row.id}
                        className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <span className="w-12 shrink-0 text-[10px] font-semibold text-slate-400">
                          {isLast ? 'Resto' : 'Hasta'}
                        </span>
                        {isLast ? (
                          <span className="flex-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                            En adelante (sin límite superior)
                          </span>
                        ) : (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.upToText}
                            aria-label={`Límite superior tramo ${idx + 1}`}
                            onChange={(e) =>
                              setCustomBrackets((prev) =>
                                prev.map((b) =>
                                  b.id === row.id
                                    ? { ...b, upToText: e.target.value }
                                    : b,
                                ),
                              )
                            }
                            className="tabular-nums-pro min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        )}

                        <div className="relative w-20 shrink-0">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.rateText}
                            aria-label={`Tipo impositivo tramo ${idx + 1}`}
                            onChange={(e) =>
                              setCustomBrackets((prev) =>
                                prev.map((b) =>
                                  b.id === row.id
                                    ? { ...b, rateText: e.target.value }
                                    : b,
                                ),
                              )
                            }
                            className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                          <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                            %
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={customBrackets.length <= 1}
                          onClick={() => handleRemoveBracket(row.id)}
                          aria-label="Eliminar tramo"
                          className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Cotizaciones sociales adicionales */}
              <div className="space-y-1.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                    Cargas sociales adicionales ({customSocial.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddSocial}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Añadir carga</span>
                  </button>
                </div>

                {customSocial.map((row) => (
                  <div key={row.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) =>
                        setCustomSocial((prev) =>
                          prev.map((s) =>
                            s.id === row.id
                              ? { ...s, name: e.target.value }
                              : s,
                          ),
                        )
                      }
                      className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <div className="relative w-20 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.rateText}
                        onChange={(e) =>
                          setCustomSocial((prev) =>
                            prev.map((s) =>
                              s.id === row.id
                                ? { ...s, rateText: e.target.value }
                                : s,
                            ),
                          )
                        }
                        className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                        %
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomSocial((prev) =>
                          prev.filter((s) => s.id !== row.id),
                        )
                      }
                      aria-label="Eliminar carga social"
                      className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Simulador de prueba en vivo (Neto deseado -> Bruto + Impuesto) */}
          <div className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                <Landmark className="h-3.5 w-3.5 text-emerald-500" />
                <span>Simulación de ejemplo en jubilación (€ de hoy)</span>
              </span>
              <span className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                Intereses remunerados: {formatPercent(preview.interestRatePct, 1)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                <span>Neto anual deseado (€/año)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={previewNetAnnualText}
                  onChange={(e) => setPreviewNetAnnualText(e.target.value)}
                  className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>

              <label className="space-y-1 text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                <span>% que es plusvalía</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={previewGainPctText}
                  onChange={(e) => setPreviewGainPctText(e.target.value)}
                  className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-slate-200/80 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-[9px] font-semibold text-slate-400 uppercase">
                  Bruto a vender
                </p>
                <p className="tabular-nums-pro mt-0.5 text-xs font-bold text-slate-900 dark:text-white">
                  {formatEur(preview.gross, false)}/a
                </p>
                <p className="tabular-nums-pro text-[9px] text-slate-400">
                  {formatEur(preview.gross / 12, false)}/m
                </p>
              </div>

              <div className="rounded-lg border border-rose-500/25 bg-rose-500/8 px-2 py-1.5">
                <p className="text-[9px] font-semibold text-rose-600 uppercase dark:text-rose-300">
                  Impuestos
                </p>
                <p className="tabular-nums-pro mt-0.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                  {formatEur(preview.calc.totalTaxEur, false)}/a
                </p>
                <p className="tabular-nums-pro text-[9px] text-rose-600/80 dark:text-rose-300/80">
                  {formatPercent(preview.effectiveOnGross * 100, 1)} sobre bruto
                </p>
              </div>

              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5">
                <p className="text-[9px] font-semibold text-emerald-700 uppercase dark:text-emerald-300">
                  Neto limpio
                </p>
                <p className="tabular-nums-pro mt-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {formatEur(preview.desiredNet, false)}/a
                </p>
                <p className="tabular-nums-pro text-[9px] text-emerald-700/80 dark:text-emerald-300/80">
                  {formatEur(preview.desiredNet / 12, false)}/m
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Pie fijo */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Activo: <strong>{resolvedDef.label}</strong>
          </span>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Aplicar impuestos</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}