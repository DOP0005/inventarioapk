import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  activateBusinessRequestSchema,
  authSessionSchema,
  loginRequestSchema,
} from '@inventario/contracts';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';
import { CurrentAuth } from './current-auth';
import type { AuthContext } from './auth-context';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}
  @Post('activate')
  async activate(@Body() body: unknown) {
    const input = parse(activateBusinessRequestSchema, body);
    return authSessionSchema.parse(await this.authService.activate(input));
  }
  @Post('login')
  async login(@Body() body: unknown) {
    const input = parse(loginRequestSchema, body);
    return authSessionSchema.parse(await this.authService.login(input));
  }
  @Post('revalidate')
  @UseGuards(AuthGuard)
  revalidate(
    @CurrentAuth() auth: AuthContext,
    @Headers('authorization') authorization?: string,
  ) {
    const accessToken = authorization?.replace(/^Bearer\s+/i, '');
    if (!accessToken) throw new BadRequestException('Falta el token de sesión');
    return authSessionSchema.parse({
      ...auth,
      accessToken,
      validatedAt: new Date().toISOString(),
    });
  }
  @Post('logout')
  @UseGuards(AuthGuard)
  async logout(@Headers('authorization') authorization?: string) {
    const token = authorization?.replace(/^Bearer\s+/i, '');
    if (!token) throw new BadRequestException('Falta el token de sesión');
    await this.authService.logout(token);
    return { ok: true };
  }
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success)
    throw new BadRequestException(z.prettifyError(result.error));
  return result.data;
}
