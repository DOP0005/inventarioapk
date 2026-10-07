import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useBodyParser('json', { limit: '8mb' });
  app.enableShutdownHooks();
  app.setGlobalPrefix('v1');
  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
