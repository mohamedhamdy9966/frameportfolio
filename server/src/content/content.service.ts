import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PaginatedResult } from '../common/dto/pagination.dto';
import {
  BUDGET_RANGES,
  PROJECT_TYPES,
  TIMELINE_OPTIONS,
} from '../enquiries/dto/create-enquiry.dto';
import {
  ENGAGEMENT_MODELS,
  FAQS,
  MILESTONES,
  PROCESS_STEPS,
  PROJECTS,
  SERVICES,
  SITE,
  SOFTWARE_PRODUCTS,
  TESTIMONIALS,
  type EngagementModel,
  type Faq,
  type Milestone,
  type ProcessStep,
  type Project,
  type Service,
  type SiteInfo,
  type SoftwareProduct,
  type Testimonial,
} from './data/portfolio.data';
import {
  ListContentQueryDto,
  ListTestimonialsQueryDto,
} from './dto/list-content.dto';

/**
 * Read access to portfolio content.
 *
 * All filtering happens here rather than in the controllers, so pagination
 * and search behave identically across every collection and the controllers
 * stay thin.
 */
@Injectable()
export class ContentService {
  /* ── Site ───────────────── */

  getSite(): SiteInfo {
    return SITE;
  }

  /* ── Projects ───────────────────────────── */

  getProjects(query: ListContentQueryDto): PaginatedResult<Project> {
    return this.paginate(
      this.filter(
        PROJECTS,
        query,
        (project) => [project.title, project.description, ...project.tags],
        'category',
        true,
      ),
      query,
    );
  }

  getFeaturedProjects(): Project[] {
    return PROJECTS.filter((project) => project.featured);
  }

  getProject(id: number): Project {
    const project = PROJECTS.find((item) => item.id === id);
    if (!project) {
      throw new NotFoundException(`No project found with id "${id}".`);
    }
    return project;
  }

  /* ── Services ───────────────────────────── */

  getServices(query: ListContentQueryDto): PaginatedResult<Service> {
    // Services are not tagged. `?tag=` is still accepted by the shared query
    // DTO, so it is applied explicitly rather than silently ignored: a tag
    // filter on an untagged collection yields an empty page, which is a
    // visible, correct answer instead of the whole list.
    return this.paginate(
      this.filter(
        SERVICES,
        query,
        (service) => [service.title, service.text, ...service.deliverables],
        'category',
        false,
      ),
      query,
    );
  }

  getService(id: string): Service {
    const service = SERVICES.find((item) => item.id === id);
    if (!service) {
      throw new NotFoundException(`No service found with id "${id}".`);
    }
    return service;
  }

  /* ── Software products ──────────────────── */

  getSoftwareProducts(): SoftwareProduct[] {
    return SOFTWARE_PRODUCTS;
  }

  getSoftwareProduct(id: string): SoftwareProduct {
    const product = SOFTWARE_PRODUCTS.find((item) => item.id === id);
    if (!product) {
      throw new NotFoundException(`No software product found with id "${id}".`);
    }
    return product;
  }

  /* ── Testimonials ───────────────────────── */

  getTestimonials(query: ListTestimonialsQueryDto): Testimonial[] {
    // By default, withhold unverified placeholder quotes so a consumer cannot
    // accidentally publish them. `?includeUnverified=true` opts in explicitly.
    // The DTO has already coerced the flag to a real boolean, so "false" here
    // is genuinely false rather than a truthy non-empty string.
    const results = query.includeUnverified
      ? TESTIMONIALS
      : TESTIMONIALS.filter((item) => item.verified);

    // `limit` has a DTO default, so it is always a number by the time it gets
    // here; the guard keeps direct (non-HTTP) callers safe.
    return results.slice(0, query.limit ?? results.length);
  }

  /* ── FAQ / pricing / process / history ──── */

  getFaqs(search?: string, limit?: number): Faq[] {
    const term = search?.trim().toLowerCase();

    const results = term
      ? FAQS.filter(
          (faq) =>
            faq.q.toLowerCase().includes(term) ||
            faq.a.toLowerCase().includes(term),
        )
      : FAQS;

    return typeof limit === 'number' ? results.slice(0, limit) : results;
  }

  getEngagementModels(): EngagementModel[] {
    return ENGAGEMENT_MODELS;
  }

  getProcessSteps(): ProcessStep[] {
    return PROCESS_STEPS;
  }

  getMilestones(): Milestone[] {
    return MILESTONES;
  }

  /**
   * Everything the client homepage needs in one round trip, so the first
   * paint does not wait on ten sequential fetches.
   */
  getBootstrap(): {
    site: SiteInfo;
    featuredProjects: Project[];
    services: Service[];
    softwareProducts: SoftwareProduct[];
    testimonials: Testimonial[];
    faqs: Faq[];
    engagementModels: EngagementModel[];
    processSteps: ProcessStep[];
    milestones: Milestone[];
  } {
    return {
      site: SITE,
      featuredProjects: this.getFeaturedProjects(),
      services: SERVICES,
      softwareProducts: SOFTWARE_PRODUCTS,
      // Unverified placeholder quotes are filtered out of the bootstrap
      // payload so the public client can never render them by default.
      testimonials: TESTIMONIALS.filter((item) => item.verified),
      faqs: FAQS,
      engagementModels: ENGAGEMENT_MODELS,
      processSteps: PROCESS_STEPS,
      milestones: MILESTONES,
    };
  }

  /* ── Helpers ────────────────────────────── */

  /** Applies free-text search plus a category filter, if provided. */
  private filter<T>(
    source: T[],
    query: ListContentQueryDto,
    searchableFields: (item: T) => (string | undefined)[],
    categoryKey?: keyof T,
    supportsTags = false,
  ): T[] {
    let results = source;

    // `category` is validated as a string at the DTO level, so an unknown
    // value simply yields an empty page rather than an error.
    if (query.category && categoryKey) {
      results = results.filter(
        (item) => String(item[categoryKey]) === query.category,
      );
    }

    if (query.tag) {
      const wanted = query.tag.toLowerCase();
      results = results.filter((item) => {
        // A collection without tags can never match a tag filter — say so with
        // an empty result rather than returning everything.
        if (!supportsTags) return false;

        const tags = (item as { tags?: string[] }).tags;
        return (
          Array.isArray(tags) &&
          tags.some((tag) => tag.toLowerCase() === wanted)
        );
      });
    }

    if (query.search) {
      const term = query.search.toLowerCase();
      results = results.filter((item) =>
        searchableFields(item)
          .filter((field): field is string => typeof field === 'string')
          .some((field) => field.toLowerCase().includes(term)),
      );
    }

    return results;
  }

  /**
   * Slices a filtered collection into the standard paginated shape.
   *
   * A page past the end is rejected rather than answered with an empty array:
   * silently returning `[]` makes a typo'd/stale `?page=` look like "there is
   * no content", which is the kind of bug that gets blamed on the data.
   */
  private paginate<T>(
    items: T[],
    query: ListContentQueryDto,
  ): PaginatedResult<T> {
    const total = items.length;
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 12);
    const totalPages = Math.ceil(total / limit);

    if (total > 0 && page > totalPages) {
      throw new BadRequestException(
        `page ${page} is out of range; this collection has ${totalPages} page(s).`,
      );
    }

    const start = (page - 1) * limit;
    const pageItems = items.slice(start, start + limit);
    return new PaginatedResult(pageItems, total, page, limit);
  }

  /**
   * The exact select options the quote form uses.
   *
   * Served from the API and imported by the enquiry DTO from the same source,
   * so the client's dropdowns and the server's validation can never drift
   * apart — a value the form offers is always a value the API accepts.
   */
  getFormOptions(): {
    projectTypes: readonly string[];
    budgetRanges: readonly string[];
    timelines: readonly string[];
  } {
    return {
      projectTypes: PROJECT_TYPES,
      budgetRanges: BUDGET_RANGES,
      timelines: TIMELINE_OPTIONS,
    };
  }

  /** Distinct tag list, useful for building client-side filter chips. */
  getProjectTags(): string[] {
    const tags = new Set<string>();
    for (const project of PROJECTS) {
      for (const tag of project.tags) tags.add(tag);
    }
    return [...tags].sort();
  }
}
