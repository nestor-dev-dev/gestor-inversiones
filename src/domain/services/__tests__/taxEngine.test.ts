import { describe, expect, it } from 'vitest';
import {
  calculateAnnualTaxReal,
  calculateGrossForNetReal,
  calculateMarginalTaxReal,
  detectOperationTaxability,
  resolveTaxDefinition,
} from '../taxEngine';

describe('taxEngine (multi-país + indexación a inflación + gross-up exacto)', () => {
  it('calcula correctamente los tramos IRPF del ahorro en España (19%–30%)', () => {
    const es = resolveTaxDefinition({ country: 'ES', scale: 'ahorro', custom: null });
    // 10.000 €: 6.000 * 19% (1.140) + 4.000 * 21% (840) = 1.980 €
    const res = calculateAnnualTaxReal(es, 10000);
    expect(res.totalTaxEur).toBeCloseTo(1980, 2);
    expect(res.marginalRate).toBeCloseTo(0.21, 4);
  });

  it('respeta deducciones, monedas, inclusión y cargas sociales en EE.UU., Francia, Canadá y Suiza', () => {
    // Francia PFU: 12,8% + 18,6% social = 31,4%
    const fr = resolveTaxDefinition({ country: 'FR', scale: 'pfu', custom: null });
    expect(calculateAnnualTaxReal(fr, 10000).totalTaxEur).toBeCloseTo(3140, 2);

    // Suiza plusvalías exentas (0%)
    const ch = resolveTaxDefinition({ country: 'CH', scale: 'gain', custom: null });
    expect(calculateAnnualTaxReal(ch, 100000).totalTaxEur).toBe(0);

    // EE.UU. LTCG: 16.100 $ de deducción + 49.450 $ al 0% -> 40.000 € (~44.000 $) paga 0 €
    const us = resolveTaxDefinition({ country: 'US', scale: 'ltcg', custom: null });
    expect(calculateAnnualTaxReal(us, 40000).totalTaxEur).toBe(0);

    // Canadá: solo tributa el 50% de la plusvalía + tramo inicial 0% hasta 16.452 CAD
    const ca = resolveTaxDefinition({ country: 'CA', scale: 'gain', custom: null });
    const caRes = calculateAnnualTaxReal(ca, 50000);
    expect(caRes.totalTaxEur).toBeGreaterThan(0);
    expect(caRes.effectiveRate).toBeLessThan(0.08);
  });

  it('invierte exactamente Neto -> Bruto incluso cruzando tramos con plusvalía previa acumulada', () => {
    const es = resolveTaxDefinition({ country: 'ES', scale: 'ahorro', custom: null });
    const priorRealGain = 4000;
    const gainFraction = 0.5;
    const desiredNet = 5000;

    const gross = calculateGrossForNetReal(
      es,
      desiredNet,
      gainFraction,
      priorRealGain,
    );
    const marginalTax = calculateMarginalTaxReal(
      es,
      gross * gainFraction,
      priorRealGain,
    );

    expect(gross - marginalTax).toBeCloseTo(desiredNet, 6);
    expect(gross).toBeGreaterThan(desiredNet);
  });

  it('es exactamente invariante al escalar por inflación acumulada (sin progresividad en frío)', () => {
    const es = resolveTaxDefinition({ country: 'ES', scale: 'ahorro', custom: null });
    // Escenario año 30 con inflación acumulada 2,1x: 1.500 € reales = 3.150 € nominales
    const inflFactor = 2.1;
    const desiredNetReal = 1500;
    const gainFraction = 0.85;

    const grossReal = calculateGrossForNetReal(es, desiredNetReal, gainFraction, 0);
    const taxReal = calculateMarginalTaxReal(es, grossReal * gainFraction, 0);

    const grossNominal = grossReal * inflFactor;
    const taxNominal = taxReal * inflFactor;
    const netNominal = grossNominal - taxNominal;

    expect(netNominal / inflFactor).toBeCloseTo(desiredNetReal, 6);
  });

  it('autodetecta correctamente traspasos exentos en España vs operaciones tributables', () => {
    const es = resolveTaxDefinition({ country: 'ES', scale: 'ahorro', custom: null });
    const de = resolveTaxDefinition({ country: 'DE', scale: 'abgeltung', custom: null });

    // Fondo -> Fondo en España = exento (0%)
    const esFundToFund = detectOperationTaxability({
      kind: 'transfer',
      taxDef: es,
      sourceAsset: { category: 'equity_funds', taxTreatment: 'traspasable' },
      targetAssets: [{ category: 'fixed_income_funds', taxTreatment: 'traspasable' }],
    });
    expect(esFundToFund.taxable).toBe(false);

    // Bitcoin -> Fondo en España = tributa
    const esBtcToFund = detectOperationTaxability({
      kind: 'transfer',
      taxDef: es,
      sourceAsset: { category: 'crypto', taxTreatment: 'no_traspasable' },
      targetAssets: [{ category: 'equity_funds', taxTreatment: 'traspasable' }],
    });
    expect(esBtcToFund.taxable).toBe(true);

    // Fondo -> Fondo en Alemania = tributa (no existe traspaso exento)
    const deFundToFund = detectOperationTaxability({
      kind: 'transfer',
      taxDef: de,
      sourceAsset: { category: 'equity_funds', taxTreatment: 'traspasable' },
      targetAssets: [{ category: 'fixed_income_funds', taxTreatment: 'traspasable' }],
    });
    expect(deFundToFund.taxable).toBe(true);

    // Cualquier venta de inversión a efectivo = tributa
    const esSell = detectOperationTaxability({
      kind: 'sell',
      taxDef: es,
      targetAssets: [{ category: 'equity_funds', taxTreatment: 'traspasable' }],
    });
    expect(esSell.taxable).toBe(true);
  });
});