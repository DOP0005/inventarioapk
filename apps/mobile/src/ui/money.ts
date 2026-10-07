export function cupInputToMinor(value: string): string {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) {
    throw new Error('El precio debe tener hasta dos decimales');
  }
  const [whole = '0', fraction = ''] = normalized.split('.');
  return `${BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))}`;
}

export function formatCupMinor(value: string): string {
  const minor = BigInt(value);
  const absolute = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')} CUP`;
}
