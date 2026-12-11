import type { Request } from 'express';

/**
 * Resolves the client IP for logging and rate-limit bucketing.
 *
 * `req.ip` already honours Express' `trust proxy` setting: when the app is
 * behind a known proxy it is the forwarded address, and when it is not it is
 * the socket address. Reading `x-forwarded-for` directly — as the enquiry
 * controller used to — lets any caller spoof their IP and sidestep the
 * per-IP throttle, so that header is never consulted here.
 */
export function getClientIp(request: Request): string | undefined {
  return request.ip ?? request.socket?.remoteAddress ?? undefined;
}
