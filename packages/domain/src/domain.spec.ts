import { describe, expect, it } from 'vitest';

import {
  DomainError,
  convertCupToUsd,
  convertUsdToCup,
  ensureSaleFullyPaid,
  ensureSaleExactlyPaid,
  ensureSufficientStock,
  weightedAverageCost,
  replayStock,
} from './index';

describe('reglas monetarias', () => {
  it('convierte en ambas direcciones usando la tasa histórica', () => {
    expect(convertUsdToCup(200n, '320')).toBe(64_000n);
    expect(convertCupToUsd(64_000n, '320')).toBe(200n);
  });

  it('acepta pagos mixtos que cubren una venta', () => {
    expect(() =>
      ensureSaleFullyPaid(
        96_000n,
        [
          { currency: 'CUP', amountMinor: 32_000n },
          { currency: 'USD', amountMinor: 200n },
        ],
        '320',
      ),
    ).not.toThrow();
  });
  it('exige pago exacto cuando no existe manejo de cambio',()=>{expect(()=>ensureSaleExactlyPaid(1000n,[{currency:'CUP',amountMinor:1001n}],'350')).toThrowError(DomainError);expect(()=>ensureSaleExactlyPaid(1000n,[{currency:'CUP',amountMinor:1000n}],'350')).not.toThrow();});
  it('redondea conversiones fraccionarias a la unidad menor',()=>{expect(convertUsdToCup(101n,'1.005')).toBe(102n);});
});

describe('reglas de inventario', () => {
  it('bloquea una venta que supera el cupo del dispositivo', () => {
    expect(() => ensureSufficientStock('1', '1.001')).toThrowError(
      DomainError,
    );
  });

  it('calcula costo promedio ponderado sin usar float', () => {
    expect(
      weightedAverageCost(
        { quantity: '10', averageCostCupMinor: '1000' },
        '5',
        '1600',
      ),
    ).toBe('1200');
  });
  it('reconstruye entradas, ventas, reversas y conteos desde movimientos',()=>{expect(replayStock('0',['10','-2','-1','1','-3'])).toBe('5');});
  it('rechaza un libro que produciría stock negativo',()=>{expect(()=>replayStock('1',['-1.000001'])).toThrowError(DomainError);});
});
