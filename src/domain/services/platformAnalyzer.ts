import {
  CATEGORY_METADATA,
  type PlatformRegion,
  type PortfolioHolding,
} from '../models/asset';
import type {
  EmergencyFundLevel,
  EmergencyFundStatus,
  PlatformAlert,
  PlatformExposure,
} from '../models/metrics';
import type {
  EmergencyFundConfig,
  PlatformLimitsConfig,
} from '../models/portfolio';

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizePlatformKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function hasUppercaseLetter(value: string): boolean {
  return /[A-ZÁÉÍÓÚÜÑ]/.test(value);
}

interface PlatformAccumulator {
  platform: string;
  totalEur: number;
  investedEur: number;
  cashEur: number;
  cryptoEur: number;
  foreignCryptoEur: number;
  holdingsCount: number;
  region: PlatformRegion;
}

/**
 * Agrupa el patrimonio por plataforma/bróker (insensible a mayúsculas y tildes)
 * y evalúa alertas configurables:
 * - Límite de cobertura FGD en efectivo
 * - Concentración operativa en un único bróker
 * - Umbral de cripto en exchanges extranjeros (Modelo 721)
 */
export function analyzePlatforms(
  holdings: readonly PortfolioHolding[],
  limits: PlatformLimitsConfig,
): PlatformExposure[] {
  const byPlatform = new Map<string, PlatformAccumulator>();
  let totalWealthEur = 0;

  for (const h of holdings) {
    const amount = sanitizeNonNegative(h.amountEur);
    const cleanedName = h.platform.replace(/\s+/g, ' ').trim();
    const displayName = cleanedName || 'Sin plataforma';
    const platformKey = normalizePlatformKey(displayName);
    const meta = CATEGORY_METADATA[h.category];

    totalWealthEur += amount;

    const existing = byPlatform.get(platformKey) ?? {
      platform: displayName,
      totalEur: 0,
      investedEur: 0,
      cashEur: 0,
      cryptoEur: 0,
      foreignCryptoEur: 0,
      holdingsCount: 0,
      region: h.platformRegion,
    };

    // Si existía todo en minúsculas ("myinvestor") y llega una versión cuidada ("MyInvestor"), la promovemos
    if (!hasUppercaseLetter(existing.platform) && hasUppercaseLetter(displayName)) {
      existing.platform = displayName;
    }

    existing.totalEur += amount;
    existing.holdingsCount += 1;

    if (meta.group === 'cash') {
      existing.cashEur += amount;
    } else {
      existing.investedEur += amount;
    }

    if (h.category === 'crypto') {
      existing.cryptoEur += amount;
      if (h.platformRegion === 'eu_foreign' || h.platformRegion === 'non_eu') {
        existing.foreignCryptoEur += amount;
        existing.region = h.platformRegion;
      }
    }

    byPlatform.set(platformKey, existing);
  }

  const exposures: PlatformExposure[] = [];

  for (const acc of byPlatform.values()) {
    const alerts: PlatformAlert[] = [];

    // 1. Alerta FGD sobre efectivo depositado en la entidad
    if (limits.fgdLimitEur > 0 && acc.cashEur >= limits.fgdLimitEur * 0.85) {
      const exceeded = acc.cashEur > limits.fgdLimitEur;
      alerts.push({
        id: `\${acc.platform}-fgd`,
        platform: acc.platform,
        severity: exceeded ? 'danger' : 'warning',
        code: 'FGD_LIMIT',
        title: exceeded
          ? 'Límite FGD superado'
          : 'Acercándose al límite FGD',
        message: exceeded
          ? `El efectivo en \${acc.platform} supera la cobertura estándar de \${limits.fgdLimitEur.toLocaleString('es-ES')} €.`
          : `El efectivo en \${acc.platform} supera el 85% del límite FGD configurado.`,
        currentEur: roundTo2(acc.cashEur),
        thresholdEur: limits.fgdLimitEur,
      });
    }

    // 2. Alerta de diversificación operativa en un solo bróker
    if (
      limits.brokerDiversificationWarningEur > 0 &&
      acc.investedEur >= limits.brokerDiversificationWarningEur
    ) {
      alerts.push({
        id: `${acc.platform}-concentration`, platform: acc.platform, severity: 'warning', code: 'BROKER_CONCENTRATION', title: 'Alta concentración en un bróker', message: `Superas ${limits.brokerDiversificationWarningEur.toLocaleString('es-ES')} € invertidos en \${acc.platform}. Valora abrir un segundo bróker para nuevas aportaciones.`,
        currentEur: roundTo2(acc.investedEur),
        thresholdEur: limits.brokerDiversificationWarningEur,
      });
    }

    // 3. Alerta Modelo 721 (cripto custodiada en exchange extranjero)
    if (
      limits.modelo721ThresholdEur > 0 &&
      acc.foreignCryptoEur >= limits.modelo721ThresholdEur * 0.8
    ) {
      const exceeded = acc.foreignCryptoEur >= limits.modelo721ThresholdEur;
      alerts.push({
        id: `${acc.platform}-m721`, platform: acc.platform, severity: exceeded ? 'danger' : 'warning', code: 'MODELO_721_CRYPTO', title: exceeded ? 'Umbral Modelo 721 alcanzado' : 'Cerca del umbral Modelo 721', message: exceeded ? `Superas ${limits.modelo721ThresholdEur.toLocaleString('es-ES')} € en cripto en plataforma extranjera (\${acc.platform}). Revisa la declaración informativa.`
          : `Tu cripto en \${acc.platform} supera el 80% del umbral del Modelo 721.`,
        currentEur: roundTo2(acc.foreignCryptoEur),
        thresholdEur: limits.modelo721ThresholdEur,
      });
    }

    exposures.push({
      platform: acc.platform,
      totalEur: roundTo2(acc.totalEur),
      percentOfTotal:
        totalWealthEur > 0 ? (acc.totalEur / totalWealthEur) * 100 : 0,
      investedEur: roundTo2(acc.investedEur),
      cashEur: roundTo2(acc.cashEur),
      cryptoEur: roundTo2(acc.cryptoEur),
      holdingsCount: acc.holdingsCount,
      region: acc.region,
      alerts,
    });
  }

  return exposures.sort((a, b) => b.totalEur - a.totalEur);
}

/**
 * Evalúa la salud del colchón de emergencia frente a los gastos mensuales configurados.
 */
export function calculateEmergencyFundStatus(
  holdings: readonly PortfolioHolding[],
  config: EmergencyFundConfig,
): EmergencyFundStatus {
  const monthlyExpenses = sanitizeNonNegative(
    config.monthlyEssentialExpensesEur,
  );
  const targetMonths = sanitizeNonNegative(config.targetMonths);
  const targetEur = roundTo2(monthlyExpenses * targetMonths);

  const currentLiquidEur = roundTo2(
    holdings.reduce((sum, h) => {
      if (h.category === 'remunerated_account') {
        return sum + sanitizeNonNegative(h.amountEur);
      }
      if (
        config.includeNonRemuneratedCash &&
        h.category === 'non_remunerated_account'
      ) {
        return sum + sanitizeNonNegative(h.amountEur);
      }
      return sum;
    }, 0),
  );

  const coveredMonths =
    monthlyExpenses > 0 ? roundTo2(currentLiquidEur / monthlyExpenses) : 0;

  const rawCoveragePercent =
    targetEur > 0
      ? (currentLiquidEur / targetEur) * 100
      : currentLiquidEur > 0
        ? 100
        : 0;

  const progressPercent = Math.min(100, Math.max(0, rawCoveragePercent));
  const missingEur = roundTo2(Math.max(0, targetEur - currentLiquidEur));
  const surplusEur = roundTo2(Math.max(0, currentLiquidEur - targetEur));

  let status: EmergencyFundLevel;
  if (targetEur === 0 || currentLiquidEur >= targetEur) {
    status = 'covered';
  } else if (rawCoveragePercent >= 50) {
    status = 'building';
  } else {
    status = 'critical';
  }

  return {
    currentLiquidEur,
    targetEur,
    monthlyExpensesEur: monthlyExpenses,
    targetMonths,
    coveredMonths,
    progressPercent,
    rawCoveragePercent,
    missingEur,
    surplusEur,
    status,
  };
}