import { registerAs } from '@nestjs/config';

/**
 * Typed config namespaces.
 *
 * Reading config through these accessors instead of raw `process.env` means a
 * typo becomes a compile error rather than `undefined` reaching runtime.
 */

const parseBoolean = (
  value: string | undefined,
  fallback: boolean,
): boolean => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
};

/**
 * `TRUST_PROXY` controls Express' `trust proxy` setting.
 *
 * - `false` (default): ignore X-Forwarded-* headers. Correct when the app is
 *   reached directly. Enabling it blindly lets a caller spoof their IP and
 *   dodge the per-IP rate limiter, so it is strictly opt-in.
 * - `true`: trust the first hop.
 * - a number: trust that many proxy hops.
 * - a comma-separated list of addresses/subnets: trust those proxies.
 */
export const parseTrustProxy = (
  value: string | undefined,
): boolean | number | string[] => {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') return true;

  const hops = Number(value);
  if (Number.isInteger(hops) && hops >= 0) return hops;

  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
};

export const appConfig = registerAs('app', () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  apiPrefix: process.env.API_PREFIX ?? 'api',
  isProduction: process.env.NODE_ENV === 'production',
  enableSwagger: parseBoolean(process.env.ENABLE_SWAGGER, false),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  corsOrigins: (
    process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://localhost:3001'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
}));

export const throttleConfig = registerAs('throttle', () => ({
  limit: parseInt(process.env.THROTTLE_LIMIT ?? '120', 10),
  ttl: parseInt(process.env.THROTTLE_TTL ?? '60', 10),
}));

export const enquiriesConfig = registerAs('enquiries', () => ({
  maxStored: parseInt(process.env.MAX_STORED_ENQUIRIES ?? '500', 10),
  adminApiKey: process.env.ADMIN_API_KEY ?? 'change-me-in-production',
  notificationEmail: process.env.CONTACT_NOTIFICATION_EMAIL ?? 'info@taxi.com',
}));

export const CONFIG_NAMESPACES = [appConfig, throttleConfig, enquiriesConfig];
