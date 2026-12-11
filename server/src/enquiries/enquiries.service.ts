import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PaginatedResult } from '../common/dto/pagination.dto';
import { CreateEnquiryDto } from './dto/create-enquiry.dto';
import {
  Enquiry,
  EnquiryEvent,
  EnquiryStatus,
  ListEnquiriesQueryDto,
} from './entities/enquiry.entity';

/**
 * Enquiry storage.
 *
 * The repository is deliberately behind this service so the storage engine is
 * an implementation detail. Right now it is an in-memory ring buffer, which is
 * enough for the marketing site (leads are also emailed) and keeps the server
 * runnable with zero infrastructure.
 *
 * TO SWAP IN A DATABASE: replace the four private helpers at the bottom
 * (insert / selectAll / selectById / mutate) with Prisma or TypeORM calls.
 * Nothing outside this file knows how enquiries are stored.
 */
@Injectable()
export class EnquiriesService implements OnModuleInit {
  private readonly logger = new Logger(EnquiriesService.name);

  /** Newest first — index 0 is the most recent enquiry. */
  private enquiries: Enquiry[] = [];

  private maxStored = 500;

  /**
   * Total enquiries ever accepted. Kept separately because the ring buffer
   * evicts old records: reporting "500 total" once a site has taken 5,000
   * leads would be a very convincing lie.
   */
  private accepted = 0;

  /** How many records have been evicted so far. */
  private evicted = 0;

  /**
   * Monotonic insertion counter.
   *
   * `createdAt` has millisecond resolution, so two enquiries created in the
   * same tick compare equal and their order would otherwise be undefined.
   * A strictly increasing sequence makes "newest first" deterministic.
   */
  private sequence = 0;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.maxStored = this.config.get<number>('enquiries.maxStored', 500);
    this.logger.log(
      `Enquiry store ready (in-memory, retention ${this.maxStored} records). ` +
        'Swap EnquiriesService persistence before relying on this in production.',
    );
  }

  /* ── Public API ─────────────────────────── */

  create(dto: CreateEnquiryDto, sourceIp?: string): Enquiry {
    const now = new Date().toISOString();

    const enquiry: Enquiry = {
      id: randomUUID(),
      name: dto.name,
      email: dto.email,
      ...(dto.company ? { company: dto.company } : {}),
      ...(dto.phone ? { phone: dto.phone } : {}),
      projectType: dto.projectType,
      timeline: dto.timeline,
      budget: dto.budget,
      message: dto.message,
      status: EnquiryStatus.New,
      needsFollowUp: true,
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, to: 'created' }],
      ...(sourceIp !== undefined ? { sourceIp } : {}),
      ...(dto.source !== undefined ? { source: dto.source } : {}),
    };

    this.insert(enquiry, ++this.sequence);
    this.accepted += 1;

    this.logger.log(
      `New enquiry from ${enquiry.email} (${enquiry.projectType})`,
    );

    return enquiry;
  }

  findAll(query: ListEnquiriesQueryDto): PaginatedResult<Enquiry> {
    const sorted = this.applyFilters(query);
    const total = sorted.length;

    // A stale page link (e.g. the last item on page 3 was just deleted) would
    // otherwise render an empty table that looks like "no leads".
    const totalPages = Math.ceil(total / query.limit);
    const page = total > 0 && query.page > totalPages ? totalPages : query.page;

    const start = (page - 1) * query.limit;
    const items = sorted.slice(start, start + query.limit);

    return new PaginatedResult(items, total, page, query.limit);
  }

  findOne(id: string): Enquiry {
    const enquiry = this.selectById(id);
    if (!enquiry) {
      throw new NotFoundException(`No enquiry found with id "${id}".`);
    }
    return enquiry;
  }

  /**
   * Moves a lead through the pipeline.
   *
   * Idempotent: setting the status it already has is a no-op that still
   * succeeds, because an operator double-clicking "Responded" should not see
   * an error. Every real change appends to `history`.
   */
  updateStatus(id: string, status: EnquiryStatus): Enquiry {
    const now = new Date().toISOString();

    const updated = this.mutate(id, (enquiry) => {
      if (enquiry.status === status) return enquiry;

      const event: EnquiryEvent = {
        at: now,
        from: enquiry.status,
        to: status,
      };

      return {
        ...enquiry,
        status,
        // A lead that has been replied to no longer needs chasing; archiving
        // and losing it never did either.
        needsFollowUp:
          status === EnquiryStatus.New || status === EnquiryStatus.Read,
        updatedAt: now,
        history: [...enquiry.history, event],
      };
    });

    if (!updated) {
      throw new NotFoundException(`No enquiry found with id "${id}".`);
    }

    return updated;
  }

  /**
   * Marks a lead as read without moving it further down the pipeline.
   * A no-op once it has already been read or handled.
   */
  markRead(id: string): Enquiry {
    return this.updateStatus(id, EnquiryStatus.Read);
  }

  remove(id: string): { id: string; deleted: true } {
    const before = this.enquiries.length;
    this.enquiries = this.enquiries.filter((enquiry) => enquiry.id !== id);

    if (this.enquiries.length === before) {
      throw new NotFoundException(`No enquiry found with id "${id}".`);
    }

    this.logger.warn(`Enquiry ${id} deleted.`);
    return { id, deleted: true };
  }

  /** Counts per pipeline stage — powers the admin dashboard tiles. */
  getStats(): {
    total: number;
    stored: number;
    evicted: number;
    needsFollowUp: number;
    lastReceivedAt: string | null;
    byStatus: Record<string, number>;
  } {
    const byStatus = Object.values(EnquiryStatus).reduce<
      Record<string, number>
    >((acc, status) => ({ ...acc, [status]: 0 }), {});

    for (const enquiry of this.enquiries) {
      byStatus[enquiry.status] = (byStatus[enquiry.status] ?? 0) + 1;
    }

    return {
      // "total" is every enquiry ever accepted, so it does not shrink when
      // the ring buffer evicts old records. `stored` is what remains.
      total: this.accepted,
      stored: this.enquiries.length,
      evicted: this.evicted,
      needsFollowUp: this.enquiries.filter((item) => item.needsFollowUp).length,
      lastReceivedAt: this.enquiries[0]?.createdAt ?? null,
      byStatus,
    };
  }

  /**
   * Renders the filtered enquiry list as CSV.
   *
   * Every cell is quoted and any cell that could be interpreted as a formula
   * (`=`, `+`, `-`, `@`) is prefixed with an apostrophe before quoting: an
   * enquiry message is attacker-controlled text, and opening the export in
   * Excel must not execute it (CSV injection).
   */
  toCsv(query: ListEnquiriesQueryDto): string {
    const rows = this.applyFilters(query);
    const columns = [
      'id',
      'createdAt',
      'status',
      'name',
      'email',
      'phone',
      'company',
      'projectType',
      'budget',
      'timeline',
      'source',
      'sourceIp',
      'needsFollowUp',
      'message',
    ] as const;

    const escape = (value: unknown): string => {
      if (value === undefined || value === null) return '""';
      if (
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean'
      ) {
        return '""';
      }
      let text = typeof value === 'string' ? value : `${value}`;
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };

    const header = columns.map((column) => `"${column}"`).join(',');
    const lines = rows.map((enquiry) =>
      columns.map((column) => escape(enquiry[column])).join(','),
    );

    // BOM so Excel opens UTF-8 (Arabic names, en dashes) without mojibake.
    return `\uFEFF${[header, ...lines].join('\r\n')}`;
  }

  /* ── Filtering ──────────────────────────── */

  private applyFilters(query: ListEnquiriesQueryDto): Enquiry[] {
    let results = this.selectAll();

    if (query.status) {
      results = results.filter((item) => item.status === query.status);
    }

    if (typeof query.needsFollowUp === 'boolean') {
      results = results.filter(
        (item) => item.needsFollowUp === query.needsFollowUp,
      );
    }

    const from = query.createdFrom
      ? Date.parse(query.createdFrom)
      : Number.NEGATIVE_INFINITY;
    const to = query.createdTo
      ? Date.parse(query.createdTo)
      : Number.POSITIVE_INFINITY;

    if (Number.isFinite(from) || Number.isFinite(to)) {
      // A bare date (2026-12-31) parses to midnight, which would exclude the
      // whole of that day. Nudge the upper bound to the end of the day.
      const upper =
        query.createdTo && /^\d{4}-\d{2}-\d{2}$/.test(query.createdTo)
          ? to + 86_400_000 - 1
          : to;

      results = results.filter((item) => {
        const created = Date.parse(item.createdAt);
        return created >= from && created <= upper;
      });
    }

    if (query.search) {
      const term = query.search.toLowerCase();
      results = results.filter((item) =>
        [item.name, item.email, item.company, item.message, item.projectType]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(term)),
      );
    }

    return this.sort(results, query.sort);
  }

  private sort(
    items: Enquiry[],
    order: ListEnquiriesQueryDto['sort'] = 'newest',
  ): Enquiry[] {
    // Tie-break equal timestamps by insertion sequence so the order is
    // stable and deterministic (see `sequence`).
    const seq = (item: Enquiry): number =>
      typeof item.sequence === 'number' ? item.sequence : 0;

    const ascending = items
      .slice()
      .sort(
        (a, b) => a.createdAt.localeCompare(b.createdAt) || seq(a) - seq(b),
      );

    switch (order) {
      case 'oldest':
        return ascending;
      case 'updated':
        return ascending
          .slice()
          .sort(
            (a, b) => b.updatedAt.localeCompare(a.updatedAt) || seq(b) - seq(a),
          );
      case 'newest':
      default:
        return ascending.reverse();
    }
  }

  /* ── Storage implementation details ─────────────────────── */

  private insert(enquiry: Enquiry, sequence: number): void {
    this.enquiries.unshift({ ...enquiry, sequence });

    // Evict oldest so a long-running process cannot grow without bound.
    if (this.enquiries.length > this.maxStored) {
      const overflow = this.enquiries.length - this.maxStored;
      this.enquiries = this.enquiries.slice(0, this.maxStored);
      this.evicted += overflow;
    }
  }

  private selectAll(): Enquiry[] {
    return [...this.enquiries];
  }

  private selectById(id: string): Enquiry | undefined {
    return this.enquiries.find((enquiry) => enquiry.id === id);
  }

  private mutate(
    id: string,
    updater: (enquiry: Enquiry) => Enquiry,
  ): Enquiry | undefined {
    const index = this.enquiries.findIndex((enquiry) => enquiry.id === id);
    if (index === -1) return undefined;

    const updated = updater(this.enquiries[index]);
    this.enquiries[index] = updated;
    return updated;
  }
}
