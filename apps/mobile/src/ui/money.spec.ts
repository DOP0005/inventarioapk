import { describe, expect, it } from 'vitest';

import { cupInputToMinor, formatCupMinor } from './money';

describe('formato CUP', () => {
  it('convierte entrada decimal a unidad mínima sin float', () => {
    expect(cupInputToMinor('10.05')).toBe('1005');
    expect(cupInputToMinor('10,5')).toBe('1050');
  });

  it('formatea la unidad mínima', () => {
    expect(formatCupMinor('1005')).toBe('10.05 CUP');
  });
});
