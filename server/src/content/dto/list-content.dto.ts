import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/**
 * Normalises a query-string boolean.
 *
 * `?flag=false` arrives as the string "false", which is truthy — treating it
 * as `true` is the classic footgun this guards against.
 */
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

/** Query for list endpoints that support category and tag filters. */
export class ListContentQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: ['marketing', 'software'],
    description: 'Filter by discipline',
  })
  @IsIn(['marketing', 'software'], {
    message: 'category must be either "marketing" or "software"',
  })
  @IsOptional()
  category?: 'marketing' | 'software';

  @ApiPropertyOptional({
    description:
      'Filter by an exact tag (case-insensitive). Callers can discover valid values from the list endpoints `meta.tags`.',
    example: 'SEO',
  })
  @Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(60)
  @IsOptional()
  tag?: string;
}

/** Query for the FAQ endpoint. */
export class ListFaqsQueryDto {
  @ApiPropertyOptional({
    description: 'Search questions and answers (case-insensitive)',
    maxLength: 100,
  })
  @Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100, { message: 'search must not exceed 100 characters' })
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({
    default: 50,
    minimum: 1,
    maximum: 100,
    description: 'Maximum FAQs to return',
  })
  @Type(() => Number)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(100, { message: 'limit must not exceed 100' })
  @IsOptional()
  limit: number = 50;
}

/** Query for the testimonials endpoint. */
export class ListTestimonialsQueryDto {
  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description:
      'Include unverified placeholder quotes. Off by default so unverified content is never published by accident.',
    example: false,
  })
  @Transform(toBoolean)
  @IsBoolean({ message: 'includeUnverified must be "true" or "false"' })
  @IsOptional()
  includeUnverified?: boolean;

  @ApiPropertyOptional({
    default: 20,
    minimum: 1,
    maximum: 100,
    description: 'Maximum quotes to return',
  })
  @Type(() => Number)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(100, { message: 'limit must not exceed 100' })
  @IsOptional()
  limit: number = 20;
}
