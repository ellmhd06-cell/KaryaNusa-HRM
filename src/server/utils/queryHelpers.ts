import type { Request, Response } from 'express';
import type { PaginationMeta } from '../../shared/types.ts';

export interface ListQueryOptions {
  page: number;
  limit: number;
  search: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
}

export function parseListQuery(
  req: Request,
  defaults: { sortBy?: string; sortDir?: 'asc' | 'desc'; limit?: number } = {},
): ListQueryOptions {
  const rawPage = Number(req.query.page ?? 1);
  const rawLimit = Number(req.query.limit ?? defaults.limit ?? 20);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(200, Math.floor(rawLimit)) : 20;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const sortBy =
    typeof req.query.sortBy === 'string' && req.query.sortBy.trim()
      ? req.query.sortBy.trim()
      : defaults.sortBy || 'updatedAt';
  const sortDir: 'asc' | 'desc' =
    req.query.sortDir === 'asc' || req.query.sortDir === 'desc'
      ? req.query.sortDir
      : defaults.sortDir || 'desc';

  return { page, limit, search, sortBy, sortDir };
}

export function applySortAndPagination<T extends Record<string, unknown>>(
  items: T[],
  options: ListQueryOptions,
  allowedSortKeys: readonly string[],
): { items: T[]; meta: PaginationMeta } {
  const safeSortKey = allowedSortKeys.includes(options.sortBy)
    ? options.sortBy
    : allowedSortKeys[0] || 'updatedAt';

  const sorted = [...items].sort((a, b) => {
    const av = a[safeSortKey];
    const bv = b[safeSortKey];
    let cmp = 0;
    if (typeof av === 'number' && typeof bv === 'number') {
      cmp = av - bv;
    } else {
      cmp = String(av ?? '').localeCompare(String(bv ?? ''), 'id');
    }
    return options.sortDir === 'asc' ? cmp : -cmp;
  });

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / options.limit));
  const safePage = Math.min(options.page, totalPages);
  const start = (safePage - 1) * options.limit;
  const paged = sorted.slice(start, start + options.limit);

  return {
    items: paged,
    meta: {
      page: safePage,
      limit: options.limit,
      total,
      totalPages,
      sortBy: safeSortKey,
      sortDir: options.sortDir,
    },
  };
}

export function sendSuccess<T extends Record<string, unknown>>(
  res: Response,
  payload: T,
  statusCode = 200,
): Response {
  return res.status(statusCode).json({
    success: true,
    ...payload,
    timestamp: new Date().toISOString(),
  });
}

export function sendPaginated<T>(
  res: Response,
  data: T[],
  meta: PaginationMeta,
): Response {
  return res.status(200).json({
    success: true,
    data,
    meta,
    timestamp: new Date().toISOString(),
  });
}
