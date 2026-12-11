import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { setRequestId } from '../interfaces/api-response.interface';

/** A plain UUID; anything else in X-Request-Id is discarded. */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Structured request logging with a correlation id.
 *
 * Every log line for a request carries the same `requestId`, so a report of
 * "the quote form failed" can be traced across every log entry it generated.
 * The id is echoed back in the X-Request-Id header for the client to quote.
 */
@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = Date.now();

    // Only trust a client-supplied correlation id if it is a well-formed
    // uuid. An arbitrary header value would otherwise be written straight
    // into every log line — allowing log injection (forged entries, newline
    // breaks in a log aggregator) and unbounded log noise.
    const inbound = request.headers['x-request-id'];
    const requestId =
      typeof inbound === 'string' && UUID_RE.test(inbound)
        ? inbound
        : crypto.randomUUID();

    // Expose the id to downstream handlers and back to the caller.
    setRequestId(request, requestId);
    response.setHeader('X-Request-Id', requestId);

    const { method, originalUrl } = request;

    response.on('finish', () => {
      const { statusCode } = response;
      const duration = Date.now() - startedAt;

      const line = `${method} ${originalUrl} ${statusCode} ${duration}ms [${requestId}]`;

      // 5xx is the server's fault and needs attention; 4xx is the caller's.
      if (statusCode >= 500) this.logger.error(line);
      else if (statusCode >= 400) this.logger.warn(line);
      else this.logger.log(line);
    });

    next();
  }
}
