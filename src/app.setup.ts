import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { RequestTimeInterceptor } from './common/interceptors/request-time.interceptor.js';

export function parseCorsOrigins(rawOrigin: string | undefined): string[] {
  if (!rawOrigin || !rawOrigin.trim()) {
    return ['http://localhost:3000', 'http://localhost:5173'];
  }
  return rawOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export function configureApp(
  app: INestApplication,
  options: { enableSwagger?: boolean } = { enableSwagger: true },
): void {
  const corsOrigins = parseCorsOrigins(process.env.CORS_ORIGIN);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'img-src': ["'self'", 'data:', 'blob:'],
        },
      },
    }),
  );
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new RequestTimeInterceptor());

  if (options.enableSwagger !== false) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('MediTrack API')
      .setDescription(
        'Outpatient Clinic, Appointment & Lab Report Management Backend with RBAC, Ownership Policies, Sharp Image Processing, Real-Time WebSocket Notifications, and AI Clinical Triage.',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }
}
