import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthContext } from './auth-context';

export const CurrentAuth = createParamDecorator(
  (_data, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ auth: AuthContext }>().auth,
);
