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
import {
  confirmInventoryCountSchema,
  createStockTransferSchema,
  deviceSummarySchema,
  startInventoryCountResponseSchema,
} from '@inventario/contracts';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthContext } from '../auth/auth-context';
import { CurrentAuth } from '../auth/current-auth';
import { InventoryService } from './inventory.service';

@Controller('inventory')
@UseGuards(AuthGuard)
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}
  @Get('devices')
  async devices(@CurrentAuth() auth: AuthContext) {
    return z
      .array(deviceSummarySchema)
      .parse(await this.inventory.devices(auth.businessId));
  }
  @Patch('devices/:id/deactivate')
  async deactivateDevice(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ) {
    owner(auth);
    return this.inventory.deactivateDevice(auth, z.uuid().parse(id));
  }
  @Post('transfers')
  async transfer(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    owner(auth);
    return this.inventory.transfer(
      auth,
      parse(createStockTransferSchema, body),
    );
  }
  @Post('counts')
  async start(@CurrentAuth() auth: AuthContext) {
    owner(auth);
    return startInventoryCountResponseSchema.parse(
      await this.inventory.startCount(auth),
    );
  }
  @Post('counts/:id/ack')
  async ack(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.inventory.acknowledgeCount(auth, z.uuid().parse(id));
  }
  @Post('counts/:id/confirm')
  async confirm(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    owner(auth);
    return this.inventory.confirmCount(
      auth,
      z.uuid().parse(id),
      parse(confirmInventoryCountSchema, body),
    );
  }
  @Post('counts/:id/cancel')
  async cancel(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    owner(auth);
    return this.inventory.cancelCount(auth, z.uuid().parse(id));
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(z.prettifyError(result.error));
  return result.data;
}
function owner(auth: AuthContext) {
  if (auth.role !== 'owner')
    throw new ForbiddenException(
      'Solo el propietario puede realizar esta operación',
    );
}
