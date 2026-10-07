import { hashPassword, verifyPassword } from './password';

describe('password', () => {
  it('almacena un hash con salt y valida sin conservar la contraseña', async () => {
    const encoded = await hashPassword('Clave-Segura-123');
    expect(encoded).not.toContain('Clave-Segura-123');
    await expect(verifyPassword('Clave-Segura-123', encoded)).resolves.toBe(
      true,
    );
    await expect(verifyPassword('incorrecta', encoded)).resolves.toBe(false);
  });
});
