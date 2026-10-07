import { convertUsdToCup, type Currency } from './money';
import { DomainError } from './errors';

export interface SalePayment {
  readonly currency: Currency;
  readonly amountMinor: bigint;
}

export function paymentTotalInCup(
  payments: readonly SalePayment[],
  cupPerUsd: string,
): bigint {
  return payments.reduce((total, payment) => {
    if (payment.amountMinor < 0n) {
      throw new DomainError('NEGATIVE_PAYMENT', 'El pago no puede ser negativo');
    }
    return (
      total +
      (payment.currency === 'CUP'
        ? payment.amountMinor
        : convertUsdToCup(payment.amountMinor, cupPerUsd))
    );
  }, 0n);
}

export function ensureSaleFullyPaid(
  totalCupMinor: bigint,
  payments: readonly SalePayment[],
  cupPerUsd: string,
): void {
  const paid = paymentTotalInCup(payments, cupPerUsd);
  if (paid < totalCupMinor) {
    throw new DomainError(
      'UNDERPAID_SALE',
      'Los pagos no cubren el total de la venta',
    );
  }
}

export function ensureSaleExactlyPaid(totalCupMinor:bigint,payments:readonly SalePayment[],cupPerUsd:string):void{const paid=paymentTotalInCup(payments,cupPerUsd);if(paid!==totalCupMinor)throw new DomainError(paid<totalCupMinor?'UNDERPAID_SALE':'OVERPAID_SALE',paid<totalCupMinor?'Los pagos no cubren el total de la venta':'Los pagos superan el total de la venta');}
