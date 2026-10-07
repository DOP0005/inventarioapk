import { BadRequestException, createParamDecorator } from '@nestjs/common';
import { z } from 'zod';

export interface DeviceContext {
  readonly businessId: string;
  readonly deviceId: string;
}

const headersSchema = z.object({
  businessId: z.uuid(),
  deviceId: z.uuid(),
});

export const CurrentDevice = createParamDecorator((_data, context) => {
  const request = context.switchToHttp().getRequest<{
    headers: Record<string, string | string[] | undefined>;
  }>();
  const result = headersSchema.safeParse({
    businessId: request.headers['x-business-id'],
    deviceId: request.headers['x-device-id'],
  });

  if (!result.success) {
    throw new BadRequestException(
      'x-business-id y x-device-id deben ser UUID válidos',
    );
  }

  return result.data;
});
