import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { createEmployeeSchema, employeeSchema } from '@inventario/contracts';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthContext } from '../auth/auth-context';
import { CurrentAuth } from '../auth/current-auth';
import { UsersService } from './users.service';

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    ensureOwner(auth);
    return z
      .array(employeeSchema)
      .parse(await this.users.list(auth.businessId));
  }
  @Post()
  async create(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    ensureOwner(auth);
    const parsed = createEmployeeSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(z.prettifyError(parsed.error));
    return employeeSchema.parse(
      await this.users.create(auth.businessId, parsed.data),
    );
  }
  @Patch(':id/deactivate')
  async deactivate(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    ensureOwner(auth);
    const userId = z.uuid().parse(id);
    await this.users.deactivate(auth.businessId, userId);
    return { ok: true };
  }
}

function ensureOwner(auth: AuthContext): void {
  if (auth.role !== 'owner')
    throw new ForbiddenException(
      'Solo el propietario puede administrar empleados',
    );
}
