import type {
  CatalogProduct,
  PlatformRegion,
} from '../../domain/models/asset';

export type PlatformCategoryTag = 'broker' | 'crypto' | 'bank' | 'custody';

export interface PlatformDirectoryEntry {
  readonly name: string;
  readonly region: PlatformRegion;
  readonly kind: PlatformCategoryTag;
  readonly quickPick?: boolean;
}

/**
 * Directorio maestro de brókers, exchanges y bancos españoles e internacionales.
 * Se usa para chips rápidos, autocompletado y detección automática de jurisdicción
 * (España vs. Extranjero UE / Modelo 721 vs. Autocustodia).
 */
export const PLATFORM_DIRECTORY: readonly PlatformDirectoryEntry[] = [
  // Brókers principales
  { name: 'MyInvestor', region: 'es', kind: 'broker', quickPick: true },
  { name: 'Trade Republic', region: 'es', kind: 'broker', quickPick: true },
  { name: 'XTB', region: 'es', kind: 'broker', quickPick: true },
  { name: 'DEGIRO', region: 'eu_foreign', kind: 'broker', quickPick: true },
  {
    name: 'Interactive Brokers',
    region: 'eu_foreign',
    kind: 'broker',
    quickPick: true,
  },
  {
    name: 'Scalable Capital',
    region: 'eu_foreign',
    kind: 'broker',
    quickPick: true,
  },
  {
    name: 'Trading 212',
    region: 'eu_foreign',
    kind: 'broker',
    quickPick: true,
  },
  { name: 'Freedom24', region: 'eu_foreign', kind: 'broker' },
  { name: 'Lightyear', region: 'eu_foreign', kind: 'broker' },
  { name: 'Renta 4', region: 'es', kind: 'broker' },
  { name: 'Self Bank', region: 'es', kind: 'broker' },
  { name: 'HeyTrade', region: 'es', kind: 'broker' },
  { name: 'Indexa Capital', region: 'es', kind: 'broker' },
  { name: 'Finizens', region: 'es', kind: 'broker' },
  { name: 'eToro', region: 'eu_foreign', kind: 'broker' },
  { name: 'Tesoro Público', region: 'es', kind: 'broker' },

  // Exchanges y autocustodia cripto
  { name: 'Revolut X', region: 'eu_foreign', kind: 'crypto', quickPick: true },
  { name: 'Bitvavo', region: 'eu_foreign', kind: 'crypto', quickPick: true },
  { name: 'OKX', region: 'eu_foreign', kind: 'crypto', quickPick: true },
  { name: 'Binance', region: 'es', kind: 'crypto', quickPick: true },
  { name: 'Kraken', region: 'eu_foreign', kind: 'crypto', quickPick: true },
  { name: 'Coinbase', region: 'eu_foreign', kind: 'crypto' },
  { name: 'Bit2Me', region: 'es', kind: 'crypto' },
  { name: 'Cold Wallet', region: 'self_custody', kind: 'custody', quickPick: true },
  { name: 'Custodia Física', region: 'self_custody', kind: 'custody' },

  // Bancos españoles e internacionales
  { name: 'Revolut', region: 'es', kind: 'bank', quickPick: true },
  { name: 'Imagin', region: 'es', kind: 'bank', quickPick: true },
  { name: 'BBVA', region: 'es', kind: 'bank' },
  { name: 'Banco Santander', region: 'es', kind: 'bank' },
  { name: 'CaixaBank', region: 'es', kind: 'bank' },
  { name: 'ING', region: 'es', kind: 'bank' },
  { name: 'Openbank', region: 'es', kind: 'bank' },
  { name: 'Bankinter', region: 'es', kind: 'bank' },
  { name: 'Banco Sabadell', region: 'es', kind: 'bank' },
  { name: 'N26', region: 'es', kind: 'bank' },
  { name: 'B100', region: 'es', kind: 'bank' },
  { name: 'Pibank', region: 'es', kind: 'bank' },
  { name: 'Renault Bank', region: 'es', kind: 'bank' },
  { name: 'Raisin', region: 'eu_foreign', kind: 'bank' },
  { name: 'Wise', region: 'eu_foreign', kind: 'bank' },
];

export const BROKER_REMUNERATED_CASH_CATALOG: readonly CatalogProduct[] = [
  {
    id: 'rem-xtb-cash',
    category: 'remunerated_account',
    name: 'Efectivo Remunerado XTB',
    shortDescription:
      'Intereses mensuales sobre saldo no invertido en EUR/USD en XTB (sucursal en España).',
    tags: ['xtb', 'broker', 'remunerada', 'espana'],
    variants: [
      {
        id: 'xtb-remunerada-es',
        provider: 'XTB (Sucursal España)',
        officialName: 'Efectivo Remunerado XTB',
        ter: 0,
        taxTreatment: 'retencion_origen',
        defaultPlatform: 'XTB',
        defaultRegion: 'es',
        notes: 'Aplica retención en origen al operar con sucursal española.',
      },
    ],
  },
  {
    id: 'rem-scalable-cash',
    category: 'remunerated_account',
    name: 'Efectivo Remunerado Scalable Capital',
    shortDescription:
      'Intereses sobre efectivo depositado en Scalable Capital / Baader Bank (Alemania).',
    tags: ['scalable', 'scalable capital', 'broker', 'alemania'],
    variants: [
      {
        id: 'scalable-cash-de',
        provider: 'Scalable Capital (Alemania)',
        officialName: 'Efectivo Remunerado Scalable Capital',
        ter: 0,
        taxTreatment: 'no_traspasable',
        defaultPlatform: 'Scalable Capital',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
  {
    id: 'rem-freedom24-cash',
    category: 'remunerated_account',
    name: 'Cuenta D / Planes de Ahorro Freedom24',
    shortDescription:
      'Liquidez remunerada en EUR/USD a través de Freedom24 (regulado en la UE).',
    tags: ['freedom24', 'cuenta d', 'broker', 'europa'],
    variants: [
      {
        id: 'freedom24-d-account',
        provider: 'Freedom24',
        officialName: 'Cuenta Remunerada / Plan D Freedom24',
        ter: 0,
        taxTreatment: 'no_traspasable',
        defaultPlatform: 'Freedom24',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
  {
    id: 'rem-lightyear-cash',
    category: 'remunerated_account',
    name: 'Efectivo Remunerado Lightyear',
    shortDescription:
      'Intereses diarios sobre liquidez no invertida en EUR, USD o GBP en Lightyear.',
    tags: ['lightyear', 'broker', 'multidivisa', 'europa'],
    variants: [
      {
        id: 'lightyear-cash-eu',
        provider: 'Lightyear Europe',
        officialName: 'Efectivo Remunerado Lightyear',
        ter: 0,
        taxTreatment: 'no_traspasable',
        defaultPlatform: 'Lightyear',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
  {
    id: 'rem-etoro-cash',
    category: 'remunerated_account',
    name: 'Efectivo Remunerado eToro',
    shortDescription:
      'Intereses sobre el saldo disponible no invertido en cuentas de eToro.',
    tags: ['etoro', 'broker', 'europa'],
    variants: [
      {
        id: 'etoro-cash-eu',
        provider: 'eToro Europe',
        officialName: 'Efectivo Remunerado eToro',
        ter: 0,
        taxTreatment: 'no_traspasable',
        defaultPlatform: 'eToro',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
];

export const BROKER_NON_REMUNERATED_CASH_CATALOG: readonly CatalogProduct[] = [
  {
    id: 'cash-degiro',
    category: 'non_remunerated_account',
    name: 'DEGIRO (Cuenta de Efectivo Flatex)',
    shortDescription:
      'Saldo líquido en cuenta bancaria flatexDEGIRO vinculado a tu cartera.',
    tags: ['degiro', 'flatex', 'broker', 'alemania'],
    variants: [
      {
        id: 'degiro-flatex-cash',
        provider: 'flatexDEGIRO Bank',
        officialName: 'Cuenta de Efectivo DEGIRO (Flatex)',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'DEGIRO',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
  {
    id: 'cash-xtb',
    category: 'non_remunerated_account',
    name: 'XTB (Liquidez en Bróker)',
    shortDescription: 'Saldo disponible en cuenta operativa de XTB España.',
    tags: ['xtb', 'broker', 'espana'],
    variants: [
      {
        id: 'xtb-cash-es',
        provider: 'XTB España',
        officialName: 'Liquidez en XTB',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'XTB',
        defaultRegion: 'es',
      },
    ],
  },
  {
    id: 'cash-renta4',
    category: 'non_remunerated_account',
    name: 'Renta 4 Banco (Cuenta de Liquidez)',
    shortDescription: 'Cuenta asociada a fondos, acciones y renta fija en Renta 4.',
    tags: ['renta 4', 'r4', 'broker', 'espana'],
    variants: [
      {
        id: 'renta4-cash-es',
        provider: 'Renta 4 Banco',
        officialName: 'Cuenta de Liquidez Renta 4',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'Renta 4',
        defaultRegion: 'es',
      },
    ],
  },
  {
    id: 'cash-selfbank',
    category: 'non_remunerated_account',
    name: 'Self Bank by Singular Bank (Cuenta Liquidez)',
    shortDescription: 'Cuenta operativa para inversión y efectivo en Self Bank.',
    tags: ['self bank', 'singular bank', 'broker', 'espana'],
    variants: [
      {
        id: 'selfbank-cash-es',
        provider: 'Self Bank (Singular Bank)',
        officialName: 'Cuenta Liquidez Self Bank',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'Self Bank',
        defaultRegion: 'es',
      },
    ],
  },
  {
    id: 'cash-heytrade',
    category: 'non_remunerated_account',
    name: 'HeyTrade (Liquidez en Bróker)',
    shortDescription: 'Saldo disponible en el bróker español HeyTrade.',
    tags: ['heytrade', 'broker', 'espana'],
    variants: [
      {
        id: 'heytrade-cash-es',
        provider: 'HeyTrade',
        officialName: 'Liquidez en HeyTrade',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'HeyTrade',
        defaultRegion: 'es',
      },
    ],
  },
  {
    id: 'cash-kraken',
    category: 'non_remunerated_account',
    name: 'Kraken (Saldo Fiat EUR / USD)',
    shortDescription: 'Liquidez en euros o dólares depositada en el exchange Kraken.',
    tags: ['kraken', 'exchange', 'fiat', 'cripto'],
    variants: [
      {
        id: 'kraken-fiat-eu',
        provider: 'Kraken',
        officialName: 'Saldo Fiat en Kraken',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'Kraken',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
  {
    id: 'cash-coinbase',
    category: 'non_remunerated_account',
    name: 'Coinbase (Saldo Fiat EUR / USD)',
    shortDescription: 'Liquidez en moneda fiat depositada en Coinbase.',
    tags: ['coinbase', 'exchange', 'fiat', 'cripto'],
    variants: [
      {
        id: 'coinbase-fiat-eu',
        provider: 'Coinbase Europe',
        officialName: 'Saldo Fiat en Coinbase',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'Coinbase',
        defaultRegion: 'eu_foreign',
      },
    ],
  },
  {
    id: 'cash-bit2me',
    category: 'non_remunerated_account',
    name: 'Bit2Me (Saldo Fiat EUR)',
    shortDescription: 'Liquidez en euros en el exchange español Bit2Me.',
    tags: ['bit2me', 'exchange', 'espana', 'cripto'],
    variants: [
      {
        id: 'bit2me-fiat-es',
        provider: 'Bit2Me',
        officialName: 'Saldo Fiat en Bit2Me',
        ter: 0,
        taxTreatment: 'exento_o_na',
        defaultPlatform: 'Bit2Me',
        defaultRegion: 'es',
      },
    ],
  },
];