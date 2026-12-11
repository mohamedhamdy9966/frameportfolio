import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import compression from 'compression';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

/**
 * Applies the production configuration to a Nest application instance.
 *
 * Extracted from main.ts so tests can build an app that behaves exactly like
 * the deployed one. When this logic lived inline in bootstrap(), the e2e
 * suite silently exercised a different app — no exception filter, no
 * versioning — and passed tests that proved nothing about production.
 */
export function configureApp(app: INestApplication): INestApplication {
  const config = app.get(ConfigService);

  const apiPrefix = config.get<string>('app.apiPrefix', 'api');
  const isProduction = config.get<boolean>('app.isProduction', false);
  const corsOrigins = config.get<string[]>('app.corsOrigins', []);
  const trustProxy = config.get<boolean | number | string[]>(
    'app.trustProxy',
    false,
  );

  /**
   * Trust the reverse proxy only when explicitly configured. Behind a load
   * balancer without this, every request shares one IP and the per-IP
   * throttle would lock out all users at once; enabling it blindly, on the
   * other hand, lets a client spoof X-Forwarded-For and evade the throttle.
   * Opt-in is the only safe default.
   */
  const httpAdapter = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, value: unknown) => void;
  };
  httpAdapter.set?.('trust proxy', trustProxy);

  app.use(helmet({ contentSecurityPolicy: false }));

  // Compression is a no-op in tests but keeps behaviour identical.
  app.use(compression());

  app.enableCors({
    origin: corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-api-key',
      'x-request-id',
    ],
    // Callers can read the correlation id and rate-limit budget from the
    // browser; without this the headers are invisible to fetch().
    exposedHeaders: [
      'X-Request-Id',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
      'Retry-After',
    ],
    credentials: true,
    maxAge: 86_400,
  });

  /**
   * Cap the JSON body size. The largest legitimate payload is the enquiry
   * form (~4 KB); 100 KB is generous and stops a trivial memory-exhaustion
   * attempt before it reaches any handler. `useBodyParser` is not on this
   * Nest version, so the underlying express middleware is used directly.
   */
  const expressApp = app.getHttpAdapter().getInstance() as {
    use: (middleware: unknown) => void;
    json?: (options: { limit: string }) => unknown;
  };
  if (typeof expressApp.json === 'function') {
    expressApp.use(expressApp.json({ limit: '100kb' }));
  }

  // URI versioning only applies where it is asked for. Applying it globally
  // would also move the health endpoint to /v1/health, defeating the point of
  // excluding it from the prefix.
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: ['1'],
  });

  app.setGlobalPrefix(apiPrefix, {
    exclude: [
      // Health and status probes stay unprefixed so a load balancer or uptime
      // monitor that assumes /health keeps working.
      { path: 'health', method: RequestMethod.GET },
    ],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      // Unknown fields are stripped, not rejected: the client's contact route
      // forwards bookkeeping fields that are outside the public contract, and
      // failing a legitimate lead over one would be worse than ignoring it.
      // `source` is part of the contract now; anything else is dropped.
      forbidNonWhitelisted: false,
      transform: true,
      stopAtFirstError: false,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter(isProduction));

  return app;
}
