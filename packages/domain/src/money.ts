import Decimal from 'decimal.js';

import { DomainError } from './errors';

export type Currency = 'CUP' | 'USD';

export interface Money {
  readonly currency: Currency;
  readonly minor: bigint;
}

export function money(currency: Currency, minor: bigint): Money {
  if (minor < 0n) {
    throw new DomainError('NEGATIVE_MONEY', 'El importe no puede ser negativo');
  }

  return { currency, minor };
}

export function convertUsdToCup(usdMinor: bigint, cupPerUsd: string): bigint {
  const rate = positiveDecimal(cupPerUsd, 'INVALID_EXCHANGE_RATE');
  return BigInt(
    new Decimal(usdMinor.toString())
      .mul(rate)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toFixed(0),
  );
}

export function convertCupToUsd(cupMinor: bigint, cupPerUsd: string): bigint {
  const rate = positiveDecimal(cupPerUsd, 'INVALID_EXCHANGE_RATE');
  return BigInt(
    new Decimal(cupMinor.toString())
      .div(rate)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toFixed(0),
  );
}

function positiveDecimal(value: string, code: string): Decimal {
  const decimal = new Decimal(value);
  if (!decimal.isFinite() || decimal.lte(0)) {
    throw new DomainError(code, 'El valor debe ser mayor que cero');
  }
  return decimal;
}
