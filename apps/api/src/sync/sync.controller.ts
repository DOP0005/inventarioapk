import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import {
  pullResponseSchema,
  pushRequestSchema,
  pushResponseSchema,
} from '@inventario/contracts';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

import { AuthGuard } from '../auth/auth.guard';
import type { AuthContext } from '../auth/auth-context';
import { CurrentAuth } from '../auth/current-auth';
import { SyncService } from './sync.service';

const cursorSchema = z.coerce.bigint().nonnegative().default(0n);

@Controller('sync')
@UseGuards(AuthGuard)
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post('push')
  async push(@CurrentAuth() device: AuthContext, @Body() body: unknown) {
    const parsed = pushRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(z.prettifyError(parsed.error));
    }
    const response = await this.syncService.push(
      device,
      parsed.data.operations,
    );
    return pushResponseSchema.parse(response);
  }

  @Get('pull')
  async pull(
    @CurrentAuth() device: AuthContext,
    @Query('cursor') rawCursor?: string,
  ) {
    const parsedCursor = cursorSchema.safeParse(rawCursor ?? '0');
    if (!parsedCursor.success) {
      throw new BadRequestException('El cursor no es válido');
    }
    const response = await this.syncService.pull(device, parsedCursor.data);
    return pullResponseSchema.parse(response);
  }
}
