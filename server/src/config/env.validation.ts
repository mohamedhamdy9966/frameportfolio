import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/** Coerces `"true"`/`"1"`/`"false"`/`"0"` from a .env file into a boolean. */
const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalised = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalised)) return true;
    if (['false', '0', 'no', 'off', ''].includes(normalised)) return false;
  }
  return value;
};

/**
 * Environment schema.
 *
 * The app validates its own environment on boot and refuses to start if a
 * value is missing or nonsensical — a misconfigured server should fail loudly
 * at deploy time, not quietly at 3am on the first request.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  @IsOptional()
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsInt()
  @Min(0)
  @Max(65535)
  @IsOptional()
  PORT: number = 3000;

  /** Public origin(s) allowed to call this API. Comma-separated. */
  @IsString()
  @IsOptional()
  CORS_ORIGINS: string = 'http://localhost:3000,http://localhost:3001';

  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message: 'API_PREFIX must be a single lowercase path segment',
  })
  @IsOptional()
  API_PREFIX: string = 'api';

  /**
   * Express `trust proxy` setting: `false`, `true`, a hop count, or a list of
   * proxy addresses/subnets. Validated loosely here — `parseTrustProxy` in
   * configuration.ts performs the real interpretation.
   */
  @IsString()
  @IsOptional()
  TRUST_PROXY?: string;

  /** Publish Swagger even in production. Off by default. */
  @Transform(toBoolean)
  @IsBoolean()
  @IsOptional()
  ENABLE_SWAGGER: boolean = false;

  /** Rate limit: requests per window, per IP. */
  @IsInt()
  @Min(1)
  @IsOptional()
  THROTTLE_LIMIT: number = 120;

  /** Rate limit window, in seconds. */
  @IsInt()
  @Min(1)
  @IsOptional()
  THROTTLE_TTL: number = 60;

  /**
   * Burst cap on the public enquiry POST, per IP per minute.
   *
   * No upper bound: the value only ever lowers or raises a throttle, and the
   * e2e suite deliberately raises it to effectively-unlimited so it can fire
   * many submissions without tripping the limiter.
   */
  @IsInt()
  @Min(1)
  @IsOptional()
  ENQUIRY_THROTTLE_LIMIT: number = 5;

  /** Max enquiries retained in memory before the oldest are evicted. */
  @IsInt()
  @Min(10)
  @IsOptional()
  MAX_STORED_ENQUIRIES: number = 500;

  /** Secret used to protect admin-only read endpoints. */
  @IsString()
  @MinLength(8)
  @IsOptional()
  ADMIN_API_KEY: string = 'change-me-in-production';

  /** Where contact-form notifications are sent. */
  @IsString()
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, {
    message: 'CONTACT_NOTIFICATION_EMAIL must be a valid email address',
  })
  @IsOptional()
  CONTACT_NOTIFICATION_EMAIL: string = 'info@taxi.com';
}

/**
 * Used by ConfigModule.forRoot({ validate }).
 * Throws with a readable list of every problem, rather than one at a time.
 */
export function validateEnvironment(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const problems: string[] = [];

  // A production boot must never fall back to the development admin key.
  // Class-validator cannot express "required unless NODE_ENV=…", so the
  // cross-field rules live here and fail the same way as any other error.
  if (
    config.NODE_ENV === NodeEnv.Production &&
    (!config.ADMIN_API_KEY ||
      config.ADMIN_API_KEY === 'change-me-in-production')
  ) {
    problems.push(
      '  - ADMIN_API_KEY: must be set to a non-default secret in production',
    );
  }

  // `CORS_ORIGINS=*` (or an origin list containing it) defeats the point of
  // an allow-list and is refused in production. `credentials: true` combined
  // with a wildcard is also rejected by browsers, so it never quietly works.
  if (config.NODE_ENV === NodeEnv.Production) {
    const rawOrigins = config.CORS_ORIGINS;
    const origins = (typeof rawOrigins === 'string' ? rawOrigins : '')
      .split(',')
      .map((origin) => origin.trim());
    if (origins.includes('*')) {
      problems.push(
        '  - CORS_ORIGINS: "*" is not allowed in production; list explicit origins',
      );
    }
  }

  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
    exposeDefaultValues: true,
  });

  const errors = validateSync(validated, {
    skipMissingProperties: false,
    forbidUnknownValues: false,
  });

  for (const error of errors) {
    const issues = Object.values(error.constraints ?? {}).join(', ');
    problems.push(`  - ${error.property}: ${issues}`);
  }

  if (problems.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n${problems.join('\n')}`,
    );
  }

  return validated;
}
