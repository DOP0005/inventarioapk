import { describe, expect, it } from 'vitest';
import { productCreatedPayloadSchema } from './product';

describe('contrato de catálogo', () => {
  it('normaliza un producto simple con valores extensibles', () => {
    const product = productCreatedPayloadSchema.parse({
      productId: '11111111-1111-4111-8111-111111111111', sku: 'A-1', name: 'Arroz',
      salePriceCupMinor: '1000', minimumStock: '1', baseUnit: 'kg', barcode: null,
    });
    expect(product.unitKind).toBe('unit');
    expect(product.unitsPerPackage).toBe('1');
    expect(product.parentProductId).toBeNull();
  });

  it('admite una variante con atributos propios', () => {
    const product = productCreatedPayloadSchema.parse({
      productId: '22222222-2222-4222-8222-222222222222',
      parentProductId: '11111111-1111-4111-8111-111111111111', sku: 'CAM-ROJA-M',
      name: 'Camiseta roja M', salePriceCupMinor: '250000', minimumStock: '2',
      baseUnit: 'unidad', barcode: '850000000001', attributes: { color: 'rojo', talla: 'M' },
    });
    expect(product.attributes).toEqual({ color: 'rojo', talla: 'M' });
  });
});
