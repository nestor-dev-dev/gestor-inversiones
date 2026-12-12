import {
  CATEGORY_METADATA,
  TAX_TREATMENT_LABELS,
  type PortfolioHolding,
} from '../../domain/models/asset';
import {
  PORTFOLIO_SCHEMA_VERSION,
  type PortfolioState,
} from '../../domain/models/portfolio';
import { parseAndSanitizePortfolioState } from './portfolioRepository';

export interface PortfolioBackupEnvelope {
  readonly app: 'patrimonio-pro';
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly data: PortfolioState;
}

export type BackupParseResult =
  | { readonly ok: true; readonly state: PortfolioState }
  | { readonly ok: false; readonly error: string };

export function serializePortfolioToJson(state: PortfolioState): string {
  const envelope: PortfolioBackupEnvelope = {
    app: 'patrimonio-pro',
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: state,
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Acepta tanto el sobre oficial { app, data } como un PortfolioState plano.
 */
export function parsePortfolioFromJson(jsonText: string): BackupParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      error: 'El archivo no contiene un JSON válido.',
    };
  }

  const candidate =
    typeof parsed === 'object' &&
    parsed !== null &&
    'data' in parsed &&
    typeof (parsed as { data: unknown }).data === 'object'
      ? (parsed as { data: unknown }).data
      : parsed;

  const sanitized = parseAndSanitizePortfolioState(candidate);
  if (!sanitized) {
    return {
      ok: false,
      error: 'El archivo JSON no tiene el formato de copia de seguridad esperado.',
    };
  }

  return { ok: true, state: sanitized };
}

function escapeCsvCell(value: string | number | undefined): string {
  if (value === undefined || value === null) return '';
  const text = String(value);
  if (/[",\r\n;]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Genera un CSV compatible con Excel (UTF-8 con BOM) con todas las posiciones.
 */
export function serializeHoldingsToCsv(
  holdings: readonly PortfolioHolding[],
): string {
  const headers = [
    'Categoria',
    'Grupo',
    'Nombre',
    'Gestora',
    'Importe_EUR',
    'ISIN',
    'Ticker',
    'TER_Pct',
    'Rentabilidad_Anual_Pct',
    'Fiscalidad',
    'Plataforma',
    'Region_Plataforma',
    'Personalizado',
    'Notas',
  ];

  const rows = holdings.map((h) => {
    const meta = CATEGORY_METADATA[h.category];
    return [
      meta.label,
      meta.group === 'cash' ? 'Efectivo' : 'Inversión',
      h.name,
      h.provider ?? '',
      h.amountEur.toFixed(2),
      h.isin ?? '',
      h.ticker ?? '',
      h.ter !== undefined ? h.ter.toFixed(2) : '',
      h.expectedAnnualReturnPct !== undefined
        ? h.expectedAnnualReturnPct.toFixed(2)
        : '',
      TAX_TREATMENT_LABELS[h.taxTreatment],
      h.platform,
      h.platformRegion,
      h.isCustom ? 'Sí' : 'No',
      h.notes ?? '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // Prefijo BOM (\uFEFF) para que Microsoft Excel lea tildes y € correctamente
  return `\uFEFF${[headers.join(','), ...rows].join('\r\n')}`;
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}