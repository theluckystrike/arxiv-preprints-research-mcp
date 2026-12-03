// Core arXiv Atom API client and XML parser. Zero runtime dependencies outside Node/Workers.
import type { FetchText } from './types.js';

export const REPO = 'arxiv-preprints-research-mcp';
export const API_BASE = 'https://export.arxiv.org/api/query';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'InputError';
  }
}

export type SortBy = 'relevance' | 'lastUpdatedDate' | 'submittedDate';
export type SortOrder = 'descending' | 'ascending';

export interface ArxivPaper {
  arxiv_id: string;
  title: string;
  abstract: string;
  authors: string[];
  published: string;
  updated: string;
  primary_category: string | null;
  categories: string[];
  abs_url: string;
  pdf_url: string | null;
  doi: string | null;
  journal_ref: string | null;
  comment: string | null;
}

export interface ArxivFeed {
  total_results: number;
  start_index: number;
  items_per_page: number;
  papers: ArxivPaper[];
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function cleanWhitespace(s: string): string {
  return decodeXmlEntities(s).replace(/\s+/g, ' ').trim();
}

function extractTag(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? cleanWhitespace(m[1]) : null;
}

function extractAttr(tagStr: string, attr: string): string | null {
  const re = new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
  const m = tagStr.match(re);
  return m ? decodeXmlEntities(m[1]) : null;
}

export function normalizeArxivId(raw: string): string {
  const trimmed = raw.trim().replace(/^arxiv:/i, '');
  const urlMatch = trimmed.match(/arxiv\.org\/(?:abs|pdf)\/([^?#]+?)(?:\.pdf)?$/i);
  const id = (urlMatch ? urlMatch[1] : trimmed).trim();
  if (!id || !/^[a-z\-]+(?:\.[a-z\-]+)?\/\d{7}(?:v\d+)?$|^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(id)) {
    throw new InputError(`Invalid arXiv ID "${raw}". Expected formats like "2201.00978", "1706.03762v7", or "hep-th/9901001".`);
  }
  return id;
}

export function parseAtomFeed(xml: string): ArxivFeed {
  const totalStr = extractTag(xml, 'opensearch:totalResults');
  const startStr = extractTag(xml, 'opensearch:startIndex');
  const perPageStr = extractTag(xml, 'opensearch:itemsPerPage');

  const entries: string[] = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(xml)) !== null) {
    entries.push(m[1]);
  }

  const papers: ArxivPaper[] = [];
  for (const entry of entries) {
    const idUrl = extractTag(entry, 'id') ?? '';
    const idMatch = idUrl.match(/arxiv\.org\/abs\/(.+)$/i);
    const arxivId = idMatch ? idMatch[1] : idUrl;
    const title = extractTag(entry, 'title') ?? '';
    const abstract = extractTag(entry, 'summary') ?? '';
    const published = extractTag(entry, 'published') ?? '';
    const updated = extractTag(entry, 'updated') ?? '';
    const doi = extractTag(entry, 'arxiv:doi');
    const journalRef = extractTag(entry, 'arxiv:journal_ref');
    const comment = extractTag(entry, 'arxiv:comment');

    const authors: string[] = [];
    const authorRe = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
    let am: RegExpExecArray | null;
    while ((am = authorRe.exec(entry)) !== null) {
      const name = cleanWhitespace(am[1]);
      if (name) authors.push(name);
    }

    const categories: string[] = [];
    const catRe = /<category\s+[^>]*term\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = catRe.exec(entry)) !== null) {
      const term = decodeXmlEntities(cm[1]).trim();
      if (term && !categories.includes(term)) categories.push(term);
    }

    const primMatch = entry.match(/<arxiv:primary_category\s+[^>]*>/i);
    const primaryCategory = primMatch ? extractAttr(primMatch[0], 'term') : categories[0] ?? null;

    let absUrl = idUrl.replace(/^http:\/\//i, 'https://');
    let pdfUrl: string | null = null;
    const linkRe = /<link\s+[^>]*\/?>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = linkRe.exec(entry)) !== null) {
      const tag = lm[0];
      const href = extractAttr(tag, 'href');
      const titleAttr = extractAttr(tag, 'title');
      const rel = extractAttr(tag, 'rel');
      if (!href) continue;
      const httpsHref = href.replace(/^http:\/\//i, 'https://');
      if (titleAttr === 'pdf' || /\/pdf\//.test(httpsHref)) {
        pdfUrl = httpsHref;
      } else if (rel === 'alternate') {
        absUrl = httpsHref;
      }
    }
    if (!pdfUrl && arxivId) {
      pdfUrl = `https://arxiv.org/pdf/${arxivId}`;
    }

    // Skip arXiv error pseudo-entries
    if (title.toLowerCase() === 'error' && !authors.length) {
      continue;
    }

    papers.push({
      arxiv_id: arxivId,
      title,
      abstract,
      authors,
      published,
      updated,
      primary_category: primaryCategory,
      categories,
      abs_url: absUrl,
      pdf_url: pdfUrl,
      doi,
      journal_ref: journalRef,
      comment,
    });
  }

  return {
    total_results: totalStr ? Number(totalStr) || papers.length : papers.length,
    start_index: startStr ? Number(startStr) || 0 : 0,
    items_per_page: perPageStr ? Number(perPageStr) || papers.length : papers.length,
    papers,
  };
}

function clampLimit(limit?: number, fallback = 10): number {
  const n = limit ?? fallback;
  if (!Number.isInteger(n) || n < 1 || n > 50) {
    throw new InputError('limit must be an integer between 1 and 50.');
  }
  return n;
}

function clampStart(start?: number): number {
  const n = start ?? 0;
  if (!Number.isInteger(n) || n < 0 || n > 10000) {
    throw new InputError('start must be an integer between 0 and 10000.');
  }
  return n;
}

function buildQueryUrl(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  return `${API_BASE}?${qs.toString()}`;
}

export async function searchPreprints(
  fetchText: FetchText,
  args: {
    query: string;
    category?: string;
    sort_by?: SortBy;
    sort_order?: SortOrder;
    limit?: number;
    start?: number;
  }
) {
  const q = args.query?.trim();
  if (!q) throw new InputError('query is required.');
  const limit = clampLimit(args.limit, 10);
  const start = clampStart(args.start);
  const hasFieldPrefix = /\b(?:ti|au|abs|co|jr|cat|rn|id|all):/i.test(q);
  const baseExpr = hasFieldPrefix ? q : `all:${q}`;
  const cat = args.category?.trim();
  const searchQuery = cat ? `(${baseExpr}) AND cat:${cat}` : baseExpr;

  const url = buildQueryUrl({
    search_query: searchQuery,
    start,
    max_results: limit,
    sortBy: args.sort_by ?? 'relevance',
    sortOrder: args.sort_order ?? 'descending',
  });

  const xml = await fetchText(url, { cacheTtl: 1800, accept: 'application/atom+xml,application/xml,*/*' });
  const feed = parseAtomFeed(xml);
  return {
    summary: `Found ${feed.total_results} arXiv preprints matching "${q}"${cat ? ` in ${cat}` : ''} (returning ${feed.papers.length}).`,
    query: searchQuery,
    ...feed,
  };
}

export async function getPaperById(
  fetchText: FetchText,
  args: {
    arxiv_id: string | string[];
  }
) {
  const rawIds = Array.isArray(args.arxiv_id) ? args.arxiv_id : [args.arxiv_id];
  if (rawIds.length === 0 || rawIds.length > 20) {
    throw new InputError('Provide between 1 and 20 arXiv IDs.');
  }
  const normalized = rawIds.map(normalizeArxivId);
  const url = buildQueryUrl({
    id_list: normalized.join(','),
    max_results: normalized.length,
  });

  const xml = await fetchText(url, { cacheTtl: 3600, accept: 'application/atom+xml,application/xml,*/*' });
  const feed = parseAtomFeed(xml);
  if (feed.papers.length === 0) {
    throw new InputError(`No arXiv paper found for ID(s): ${normalized.join(', ')}.`);
  }
  const first = feed.papers[0];
  return {
    summary:
      feed.papers.length === 1
        ? `${first.arxiv_id}: "${first.title}" by ${first.authors.slice(0, 3).join(', ')}${first.authors.length > 3 ? ' et al.' : ''}.`
        : `Retrieved ${feed.papers.length} arXiv papers for requested IDs.`,
    requested_ids: normalized,
    paper: feed.papers.length === 1 ? first : undefined,
    papers: feed.papers,
  };
}

export async function searchByAuthor(
  fetchText: FetchText,
  args: {
    author: string;
    category?: string;
    sort_by?: SortBy;
    limit?: number;
    start?: number;
  }
) {
  const author = args.author?.trim();
  if (!author) throw new InputError('author name is required.');
  const limit = clampLimit(args.limit, 10);
  const start = clampStart(args.start);
  const cat = args.category?.trim();
  const safeAuthor = author.replace(/"/g, '');
  const searchQuery = cat ? `au:"${safeAuthor}" AND cat:${cat}` : `au:"${safeAuthor}"`;

  const url = buildQueryUrl({
    search_query: searchQuery,
    start,
    max_results: limit,
    sortBy: args.sort_by ?? 'submittedDate',
    sortOrder: 'descending',
  });

  const xml = await fetchText(url, { cacheTtl: 1800, accept: 'application/atom+xml,application/xml,*/*' });
  const feed = parseAtomFeed(xml);
  return {
    summary: `Found ${feed.total_results} arXiv preprints by "${safeAuthor}"${cat ? ` in ${cat}` : ''} (returning ${feed.papers.length}).`,
    author: safeAuthor,
    query: searchQuery,
    ...feed,
  };
}

export async function searchByCategory(
  fetchText: FetchText,
  args: {
    category: string;
    query?: string;
    sort_by?: SortBy;
    limit?: number;
    start?: number;
  }
) {
  const cat = args.category?.trim();
  if (!cat || !/^[a-z\-]+(?:\.[a-z\-]+)?$/i.test(cat)) {
    throw new InputError(`Invalid arXiv category "${args.category}". Examples: "cs.AI", "q-bio.BM", "stat.ML", "hep-th".`);
  }
  const limit = clampLimit(args.limit, 10);
  const start = clampStart(args.start);
  const q = args.query?.trim();
  const searchQuery = q ? `cat:${cat} AND all:${q}` : `cat:${cat}`;

  const url = buildQueryUrl({
    search_query: searchQuery,
    start,
    max_results: limit,
    sortBy: args.sort_by ?? 'submittedDate',
    sortOrder: 'descending',
  });

  const xml = await fetchText(url, { cacheTtl: 1800, accept: 'application/atom+xml,application/xml,*/*' });
  const feed = parseAtomFeed(xml);
  return {
    summary: `Found ${feed.total_results} arXiv preprints in category ${cat}${q ? ` matching "${q}"` : ''} (returning ${feed.papers.length}).`,
    category: cat,
    query: searchQuery,
    ...feed,
  };
}

export async function getRecentPapers(
  fetchText: FetchText,
  args: {
    category?: string;
    sort_by?: 'submittedDate' | 'lastUpdatedDate';
    limit?: number;
  }
) {
  const cat = args.category?.trim() || 'cs.AI';
  if (!/^[a-z\-]+(?:\.[a-z\-]+)?$/i.test(cat)) {
    throw new InputError(`Invalid arXiv category "${cat}". Examples: "cs.AI", "q-bio.BM", "quant-ph".`);
  }
  const limit = clampLimit(args.limit, 10);
  const sortBy = args.sort_by ?? 'submittedDate';

  const url = buildQueryUrl({
    search_query: `cat:${cat}`,
    start: 0,
    max_results: limit,
    sortBy,
    sortOrder: 'descending',
  });

  const xml = await fetchText(url, { cacheTtl: 900, accept: 'application/atom+xml,application/xml,*/*' });
  const feed = parseAtomFeed(xml);
  return {
    summary: `Retrieved ${feed.papers.length} most recent arXiv preprints in ${cat} sorted by ${sortBy}.`,
    category: cat,
    sort_by: sortBy,
    ...feed,
  };
}
