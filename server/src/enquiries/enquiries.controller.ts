import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { toPaginationMeta } from '../common/dto/pagination.dto';
import { AdminApiKeyGuard } from '../common/guards/admin-api-key.guard';
import { getClientIp } from '../common/http/client-ip';
import {
  success,
  type ApiSuccessResponse,
} from '../common/interfaces/api-response.interface';
import { CreateEnquiryDto } from './dto/create-enquiry.dto';
import { EnquiriesService } from './enquiries.service';
import {
  Enquiry,
  ExportEnquiriesQueryDto,
  ListEnquiriesQueryDto,
  UpdateEnquiryStatusDto,
} from './entities/enquiry.entity';

/**
 * The public POST is capped per IP per minute.
 *
 * Read from the environment rather than config namespaces on purpose: the
 * `@Throttle` decorator is evaluated at import time, before ConfigModule has
 * loaded, so `config.get()` here would always be the default and
 * `ENQUIRY_THROTTLE_LIMIT` from `.env` would be silently ignored.
 */
const ENQUIRY_LIMIT = ((): number => {
  const parsed = parseInt(process.env.ENQUIRY_THROTTLE_LIMIT ?? '5', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
})();

@ApiTags('enquiries')
@Controller('enquiries')
export class EnquiriesController {
  constructor(private readonly enquiriesService: EnquiriesService) {}

  /**
   * Public endpoint — this is what the client's quote form posts to.
   *
   * Throttled harder than the global limit because it is the only
   * unauthenticated write on the API and the obvious spam target.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Submit a project enquiry',
    description: `Accepts the client quote form payload. Rate limited to ${ENQUIRY_LIMIT} submissions per minute per IP.`,
  })
  @ApiCreatedResponse({
    description:
      'Enquiry accepted. Returns a receipt only — never the stored triage fields.',
  })
  create(
    @Body() dto: CreateEnquiryDto,
    @Req() request: Request,
  ): ApiSuccessResponse<{ id: string; name: string; email: string }> {
    // `req.ip` respects the `trust proxy` setting; X-Forwarded-For is never
    // read directly, or any caller could spoof it and dodge the throttle.
    const enquiry = this.enquiriesService.create(dto, getClientIp(request));

    // Return only what the form needs to confirm receipt. Echoing the whole
    // record back would leak the stored server-side fields to the submitter.
    return success({
      id: enquiry.id,
      name: enquiry.name,
      email: enquiry.email,
    });
  }

  /* ── Admin surface ────────────────────────
     Everything below exposes captured personal data, so it requires the
     x-api-key header. */

  @Get('stats')
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiOperation({ summary: 'Enquiry pipeline counts (admin)' })
  @ApiOkResponse({ description: 'Counts by pipeline status.' })
  stats(): ApiSuccessResponse<ReturnType<EnquiriesService['getStats']>> {
    return success(this.enquiriesService.getStats());
  }

  /**
   * CSV export of the current filter selection.
   *
   * Declared before `:id` so `/enquiries/export` is not captured as an id.
   * Cells are formula-injection escaped in the service.
   */
  @Get('export')
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Export filtered enquiries as CSV (admin)',
    description:
      'Same filters as the list endpoint. Capped at 5000 rows. Formula-leading cells are escaped for safe spreadsheet import.',
  })
  @Header('Cache-Control', 'no-store')
  export(
    @Query() query: ExportEnquiriesQueryDto,
  ): ApiSuccessResponse<{ filename: string; content: string }> {
    const stamp = new Date().toISOString().slice(0, 10);
    return success({
      filename: `enquiries-${stamp}.csv`,
      content: this.enquiriesService.toCsv(query),
    });
  }

  @Get()
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiOperation({
    summary: 'List enquiries (admin)',
    description:
      'Paginated, filterable by status / follow-up / date range, sortable, and free-text searchable.',
  })
  findAll(
    @Query() query: ListEnquiriesQueryDto,
  ): ApiSuccessResponse<Enquiry[]> {
    const { items, total, page, limit } = this.enquiriesService.findAll(query);

    return success(items, toPaginationMeta(total, page, limit));
  }

  @Get(':id')
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiParam({ name: 'id', description: 'Enquiry UUID' })
  @ApiOperation({ summary: 'Fetch one enquiry (admin)' })
  findOne(@Param('id') id: string): ApiSuccessResponse<Enquiry> {
    return success(this.enquiriesService.findOne(id));
  }

  @Patch(':id/status')
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiOperation({
    summary: 'Update enquiry pipeline status (admin)',
    description:
      'Idempotent. Every real transition is appended to the enquiry history.',
  })
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateEnquiryStatusDto,
  ): ApiSuccessResponse<Enquiry> {
    return success(this.enquiriesService.updateStatus(id, dto.status));
  }

  /**
   * Convenience for opening a lead in the admin: marks new leads as read
   * without the caller having to know the status enum.
   */
  @Patch(':id/read')
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiOperation({
    summary: 'Mark an enquiry as read (admin)',
    description:
      'Moves a `new` lead to `read`. Already-read or handled leads are returned unchanged.',
  })
  markRead(@Param('id') id: string): ApiSuccessResponse<Enquiry> {
    return success(this.enquiriesService.markRead(id));
  }

  @Delete(':id')
  @UseGuards(AdminApiKeyGuard)
  @ApiSecurity('admin-key')
  @ApiOperation({ summary: 'Delete an enquiry (admin)' })
  remove(
    @Param('id') id: string,
  ): ApiSuccessResponse<{ id: string; deleted: true }> {
    return success(this.enquiriesService.remove(id));
  }
}
