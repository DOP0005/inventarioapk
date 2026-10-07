import Decimal from 'decimal.js';

import { DomainError } from './errors';

export interface StockCost {
  readonly quantity: string;
  readonly averageCostCupMinor: string;
}

export function ensureSufficientStock(
  available: string,
  requested: string,
): void {
  const availableValue = quantity(available);
  const requestedValue = quantity(requested);

  if (requestedValue.lte(0)) {
    throw new DomainError(
      'INVALID_QUANTITY',
      'La cantidad vendida debe ser mayor que cero',
    );
  }
  if (requestedValue.gt(availableValue)) {
    throw new DomainError(
      'INSUFFICIENT_DEVICE_STOCK',
      'No hay existencias suficientes asignadas a este teléfono',
    );
  }
}

export function weightedAverageCost(
  current: StockCost,
  incomingQuantity: string,
  incomingUnitCostCupMinor: string,
): string {
  const currentQuantity = quantity(current.quantity);
  const incoming = quantity(incomingQuantity);
  const currentCost = nonNegative(current.averageCostCupMinor);
  const incomingCost = nonNegative(incomingUnitCostCupMinor);

  if (incoming.lte(0)) {
    throw new DomainError(
      'INVALID_QUANTITY',
      'La cantidad de entrada debe ser mayor que cero',
    );
  }

  const totalQuantity = currentQuantity.add(incoming);
  return currentQuantity
    .mul(currentCost)
    .add(incoming.mul(incomingCost))
    .div(totalQuantity)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toFixed(0);
}

export function replayStock(initial:string,deltas:readonly string[]):string{let balance=quantity(initial);for(const delta of deltas){const value=new Decimal(delta);if(!value.isFinite()||value.decimalPlaces()>6)throw new DomainError('INVALID_QUANTITY','El movimiento tiene una cantidad inválida');balance=balance.add(value);if(balance.lt(0))throw new DomainError('NEGATIVE_STOCK','El libro de movimientos produce stock negativo');}return balance.toFixed();}

function quantity(value: string): Decimal {
  const result = new Decimal(value);
  if (!result.isFinite() || result.lt(0) || result.decimalPlaces() > 6) {
    throw new DomainError(
      'INVALID_QUANTITY',
      'La cantidad debe ser positiva y tener hasta seis decimales',
    );
  }
  return result;
}

function nonNegative(value: string): Decimal {
  const result = new Decimal(value);
  if (!result.isInteger() || result.lt(0)) {
    throw new DomainError('INVALID_MONEY', 'El costo monetario no es válido');
  }
  return result;
}
