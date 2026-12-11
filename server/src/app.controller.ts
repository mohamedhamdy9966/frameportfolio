import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  success,
  type ApiSuccessResponse,
} from './common/interfaces/api-response.interface';
import { ContentService } from './content/content.service';

interface SiteStatus {
  name: string;
  version: string;
  uptimeSeconds: number;
  uptimeHuman: string;
  nodeVersion: string;
  environment: string;
  startedAt: string;
  trustProxy: boolean;
}

/**
 * Reads the version from the package manifest.
 *
 * `process.env.npm_package_version` is only set when the process was started
 * through an npm script — a container running `node dist/main` reports
 * `undefined`, so the banner would silently claim 0.0.1 forever.
 */
function readVersion(): string {
  try {
    // dist/app.controller.js -> ../package.json
    const manifest = readFileSync(
      join(__dirname, '..', 'package.json'),
      'utf8',
    );
    const parsed = JSON.parse(manifest) as { version?: string };
    return parsed.version ?? '0.0.1';
  } catch {
    return process.env.npm_package_version ?? '0.0.1';
  }
}

/** Human-friendly uptime, e.g. "3d 4h 12m". */
function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);

  return (
    [days ? `${days}d` : '', hours ? `${hours}h` : '', `${minutes}m`]
      .filter(Boolean)
      .join(' ') || `${seconds}s`
  );
}

@ApiTags('health')
@Controller()
export class AppController {
  private readonly version = readVersion();

  constructor(
    private readonly config: ConfigService,
    private readonly contentService: ContentService,
  ) {}

  /**
   * Route prefix the API is actually mounted under, version included.
   *
   * Derived from config rather than written as `/api/v1` so that renaming
   * `API_PREFIX` cannot leave the banner pointing at dead routes.
   */
  private get base(): string {
    const prefix = this.config.get<string>('app.apiPrefix', 'api');
    return `/${prefix}/v1`;
  }

  @Get()
  @ApiOperation({
    summary: 'Service identity and a map of the API surface',
    description:
      'A human-friendly root response. Use /health for liveness probes and /api/docs for the full reference.',
  })
  @ApiOkResponse({ description: 'Service banner.' })
  root(): ApiSuccessResponse<{
    name: string;
    tagline: string;
    version: string;
    docs: string;
    endpoints: Record<string, string>;
  }> {
    const site = this.contentService.getSite();
    const base = this.base;

    return success({
      name: site.brand,
      tagline: site.tagline,
      version: this.version,
      docs: `/${this.config.get<string>('app.apiPrefix', 'api')}/docs`,
      endpoints: {
        bootstrap: `GET ${base}/content/bootstrap`,
        site: `GET ${base}/content/site`,
        projects: `GET ${base}/content/projects`,
        services: `GET ${base}/content/services`,
        software: `GET ${base}/content/software`,
        testimonials: `GET ${base}/content/testimonials`,
        faqs: `GET ${base}/content/faqs`,
        pricing: `GET ${base}/content/pricing`,
        process: `GET ${base}/content/process`,
        milestones: `GET ${base}/content/milestones`,
        formOptions: `GET ${base}/content/form-options`,
        submitEnquiry: `POST ${base}/enquiries`,
        enquiriesAdmin: `GET ${base}/enquiries (requires x-api-key)`,
        enquiriesExport: `GET ${base}/enquiries/export (requires x-api-key)`,
        health: 'GET /health',
      },
    });
  }

  @Get('status')
  @ApiOperation({
    summary: 'Runtime status',
    description: 'Uptime, version and environment. Safe to expose publicly.',
  })
  status(): ApiSuccessResponse<SiteStatus> {
    const uptimeSeconds = Math.floor(process.uptime());

    return success({
      name: this.contentService.getSite().brand,
      version: this.version,
      uptimeSeconds,
      uptimeHuman: formatUptime(uptimeSeconds),
      nodeVersion: process.version,
      environment: this.config.get<string>('app.nodeEnv', 'development'),
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      trustProxy:
        this.config.get<boolean | number | string[]>(
          'app.trustProxy',
          false,
        ) !== false,
    });
  }
}
