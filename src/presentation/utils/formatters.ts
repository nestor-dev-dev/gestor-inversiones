const eurFormatter = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactEurFormatter = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  notation: 'compact',
  maximumFractionDigits: 1,
});

const percentFormatter = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatEur(amount: number, privacyMode = false): string {
  if (privacyMode) return '•••• €';
  const safe = Number.isFinite(amount) ? amount : 0;
  return eurFormatter.format(safe);
}

export function formatCompactEur(amount: number, privacyMode = false): string {
  if (privacyMode) return '•••• €';
  const safe = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(safe) < 1000) return eurFormatter.format(safe);
  return compactEurFormatter.format(safe);
}

export function formatPercent(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (decimals === 2) {
    return `${percentFormatter.format(safe)}%`;
  }
  return `${safe.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatTer(ter?: number): string {
  if (ter === undefined || !Number.isFinite(ter)) return '—';
  return `${ter.toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}