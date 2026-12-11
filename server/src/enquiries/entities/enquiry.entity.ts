import {
  ApiHideProperty,
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsISO8601,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

export enum EnquiryStatus {
  New = 'new',
  Read = 'read',
  Responded = 'responded',
  Won = 'won',
  Lost = 'lost',
  Archived = 'archived',
}

/** One entry in an enquiry's audit trail. */
export class EnquiryEvent {
  @ApiProperty({ example: '2026-01-01T10:00:00.000Z' })
  at!: string;

  /** `created` for the initial write, then the status that was set. */
  @ApiProperty({
    example: 'responded',
    description: '`created`, or the status this transition moved the lead to.',
  })
  to!: string;

  @ApiPropertyOptional({ description: 'Previous status, when this is a move.' })
  from?: string;
}

/** Enquiry as stored and returned. */
export class Enquiry {
  @ApiProperty({ example: 'f2b1c0de-...' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiPropertyOptional()
  company?: string;

  @ApiPropertyOptional()
  phone?: string;

  @ApiProperty()
  projectType!: string;

  @ApiProperty()
  timeline!: string;

  @ApiProperty()
  budget!: string;

  @ApiProperty()
  message!: string;

  @ApiProperty({ enum: EnquiryStatus })
  status!: EnquiryStatus;

  @ApiProperty({ description: 'Whether a reply is still owed' })
  needsFollowUp!: boolean;

  @ApiProperty({ example: '2026-01-01T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional({ description: 'IP the enquiry arrived from' })
  sourceIp?: string;

  @ApiPropertyOptional({
    example: 'website',
    description: 'Integrating client that submitted the enquiry.',
  })
  source?: string;

  @ApiProperty({
    type: [EnquiryEvent],
    description: 'Append-only trail of status changes, oldest first.',
  })
  history!: EnquiryEvent[];

  /**
   * Internal insertion order. `createdAt` is millisecond-resolution, so two
   * enquiries created in the same tick would otherwise sort ambiguously.
   * Hidden from the API surface — it is a storage detail, not a domain field.
   */
  @ApiHideProperty()
  sequence?: number;
}

/** Coerces `?needsFollowUp=true|false` into a real boolean. */
const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null || value === '') return value;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalised = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalised)) return true;
    if (['false', '0', 'no', 'off'].includes(normalised)) return false;
  }
  return value;
};

export const ENQUIRY_SORTS = ['newest', 'oldest', 'updated'] as const;

/** Query for the admin list endpoint. */
export class ListEnquiriesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EnquiryStatus })
  @IsEnum(EnquiryStatus, {
    message: `status must be one of: ${Object.values(EnquiryStatus).join(' | ')}`,
  })
  @IsOptional()
  status?: EnquiryStatus;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Only enquiries still awaiting a reply (true) or already handled (false).',
  })
  @Transform(toBoolean)
  @IsBoolean({ message: 'needsFollowUp must be "true" or "false"' })
  @IsOptional()
  needsFollowUp?: boolean;

  @ApiPropertyOptional({
    enum: ENQUIRY_SORTS,
    default: 'newest',
    description:
      'newest / oldest by createdAt, or `updated` for most recently touched (a triage queue).',
  })
  @IsIn(ENQUIRY_SORTS, {
    message: `sort must be one of: ${ENQUIRY_SORTS.join(' | ')}`,
  })
  @IsOptional()
  sort: (typeof ENQUIRY_SORTS)[number] = 'newest';

  @ApiPropertyOptional({
    description: 'Only enquiries created on or after this ISO 8601 date',
    example: '2026-01-01',
  })
  @IsISO8601(
    { strict: true },
    { message: 'createdFrom must be an ISO 8601 date' },
  )
  @IsOptional()
  createdFrom?: string;

  @ApiPropertyOptional({
    description: 'Only enquiries created on or before this ISO 8601 date',
    example: '2026-12-31',
  })
  @IsISO8601(
    { strict: true },
    { message: 'createdTo must be an ISO 8601 date' },
  )
  @IsOptional()
  createdTo?: string;
}

/** Body for updating an enquiry's triage state. */
export class UpdateEnquiryStatusDto {
  @ApiProperty({ enum: EnquiryStatus })
  @IsEnum(EnquiryStatus, {
    message: `status must be one of: ${Object.values(EnquiryStatus).join(' | ')}`,
  })
  status!: EnquiryStatus;
}

/** Query for the CSV export. Same filters as the list, but unbounded paging. */
export class ExportEnquiriesQueryDto extends ListEnquiriesQueryDto {
  @ApiPropertyOptional({
    default: 1000,
    minimum: 1,
    maximum: 5000,
    description: 'Hard cap on exported rows',
  })
  @Type(() => Number)
  @Max(5000, { message: 'limit must not exceed 5000 for an export' })
  @Min(1, { message: 'limit must be at least 1' })
  @IsOptional()
  limit: number = 1000;
}
