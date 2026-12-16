import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app, { enableSwagger: true });

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`MediTrack API running on http://localhost:${port}/api`);
  logger.log(`Swagger OpenAPI docs available at http://localhost:${port}/api/docs`);
}

void bootstrap();
