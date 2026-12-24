import type { BlogsQueryRequired } from '@/types/blog';
import type { ProjectsQueryRequired } from '@/types/project';
import { BLOG_STATUS, BLOG_STATUS_VALUES, isOneOf } from '@fullstack-lab/constants';
import type { BaseQueryRequired, BlogFilter, ProjectFilter } from '@/types/query';

export type SearchParamValue = string | string[] | undefined;
export type SearchParamsRecord = Record<string, SearchParamValue>;

export function pickSearchParam(value: SearchParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function makeQueryStringFromFilter<F extends string>(
  q: BaseQueryRequired<F>,
  buildFilter: () => Record<string, unknown> | undefined
) {
  const { page, perPage, sort } = q;
  const params = new URLSearchParams({
    range: JSON.stringify([(page - 1) * perPage, page * perPage - 1]),
    sort: JSON.stringify(sort),
  });
  const filter = buildFilter();
  if (filter && Object.keys(filter).length) {
    params.set('filter', JSON.stringify(filter));
  }
  return params.toString();
}

export function keyFromQuery<PickShape extends object>(
  ns: 'blogs' | 'projects',
  picked: PickShape
) {
  return `${ns}:${JSON.stringify(picked)}`;
}

export function makeBlogQueryString(q: BlogsQueryRequired) {
  return makeQueryStringFromFilter(q, () => {
    const filter: BlogFilter = {};
    if (q.search?.trim()) filter.q = q.search.trim();
    if (q.tags?.length) filter.tags = q.tags;
    if (typeof q.isFeatured === 'boolean') filter.isFeatured = q.isFeatured;
    if (q.status) filter.status = q.status;
    if (q.author?.trim()) filter.author = q.author.trim();
    return filter;
  });
}

export function blogKeyFromQuery(q: BlogsQueryRequired) {
  return keyFromQuery('blogs', {
    p: q.page,
    pp: q.perPage,
    s: q.sort,
    q: q.search ?? '',
    t: q.tags ?? [],
    f: q.isFeatured ?? null,
    st: q.status ?? 'published',
    a: q.author ?? '',
  });
}

export function makeProjectQueryString(q: ProjectsQueryRequired) {
  return makeQueryStringFromFilter(q, () => {
    const filter: ProjectFilter = {};
    if (q.search?.trim()) filter.q = q.search.trim();
    if (q.types?.length) filter.types = q.types;
    if (typeof q.isFeatured === 'boolean') filter.isFeatured = q.isFeatured;
    if (q.company?.trim()) filter.company = q.company.trim();
    if (q.role?.trim()) filter.role = q.role.trim();
    if (typeof q.year === 'number') filter.year = q.year;
    if (q.yearFrom != null) filter.yearFrom = q.yearFrom;
    if (q.yearTo != null) filter.yearTo = q.yearTo;
    return filter;
  });
}

export function projectKeyFromQuery(q: ProjectsQueryRequired) {
  return keyFromQuery('projects', {
    p: q.page,
    pp: q.perPage,
    s: q.sort,
    q: q.search ?? '',
    ty: q.types ?? [],
    f: q.isFeatured ?? null,
    c: q.company ?? '',
    r: q.role ?? '',
    y: q.year ?? null,
    yf: q.yearFrom ?? null,
    yt: q.yearTo ?? null,
  });
}

// URL → list query parsers, shared by the static list pages' client-side URL hydration.
export function parseBlogSearchParams(searchParams: SearchParamsRecord): BlogsQueryRequired {
  const page = parsePositiveInt(pickSearchParam(searchParams.page), 1);
  const perPage = parsePositiveInt(pickSearchParam(searchParams.perPage), 9);
  const search = pickSearchParam(searchParams.q)?.trim() || undefined;
  const statusRaw = pickSearchParam(searchParams.status);
  const status = isOneOf(BLOG_STATUS_VALUES, statusRaw) ? statusRaw : BLOG_STATUS.PUBLISHED;
  const featuredRaw = pickSearchParam(searchParams.featured);
  const isFeatured = featuredRaw === 'true' ? true : featuredRaw === 'false' ? false : undefined;
  const sortFieldRaw = pickSearchParam(searchParams.sortField);
  const sortField =
    sortFieldRaw === 'createdAt' || sortFieldRaw === 'updatedAt' || sortFieldRaw === 'title'
      ? sortFieldRaw
      : 'publishedAt';
  const sortOrder = pickSearchParam(searchParams.sortOrder) === 'ASC' ? 'ASC' : 'DESC';
  const tagsRaw = pickSearchParam(searchParams.tags);
  const tags = tagsRaw
    ? tagsRaw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : undefined;

  return {
    page,
    perPage,
    search,
    tags,
    isFeatured,
    status,
    sort: [sortField, sortOrder],
  };
}

export function parseProjectSearchParams(searchParams: SearchParamsRecord): ProjectsQueryRequired {
  const page = parsePositiveInt(pickSearchParam(searchParams.page), 1);
  const perPage = parsePositiveInt(pickSearchParam(searchParams.perPage), 9);
  const search = pickSearchParam(searchParams.q)?.trim() || undefined;
  const featuredRaw = pickSearchParam(searchParams.featured);
  const isFeatured = featuredRaw === 'true' ? true : featuredRaw === 'false' ? false : undefined;
  const sortFieldRaw = pickSearchParam(searchParams.sortField);
  const sortField =
    sortFieldRaw === 'updatedAt' || sortFieldRaw === 'year' || sortFieldRaw === 'title'
      ? sortFieldRaw
      : 'createdAt';
  const sortOrder = pickSearchParam(searchParams.sortOrder) === 'ASC' ? 'ASC' : 'DESC';
  const typesRaw = pickSearchParam(searchParams.types);
  const types = typesRaw
    ? typesRaw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : undefined;

  return {
    page,
    perPage,
    search,
    types,
    isFeatured,
    sort: [sortField, sortOrder],
  };
}
