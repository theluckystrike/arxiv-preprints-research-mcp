// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getPaperById,
  getRecentPapers,
  InputError,
  REPO,
  searchByAuthor,
  searchByCategory,
  searchPreprints,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'arxiv-preprints-research',
  metaDescription:
    'Search arXiv scientific preprints, fetch paper metadata by ID, filter by author or category, and track recent submissions over MCP.',
  intro:
    'Live arXiv preprint search, metadata lookup by ID, author bibliography queries, category filtering, and recent submissions via the official arXiv Atom API.',
};

export const TOOL_INFO = [
  {
    name: 'search_preprints',
    blurb: 'Search arXiv preprints by keyword or arXiv query syntax with optional subject category and sort order.',
  },
  {
    name: 'get_paper_by_id',
    blurb: 'Fetch full metadata, abstract, authors, categories, DOI, and PDF link for one or more arXiv IDs.',
  },
  {
    name: 'search_by_author',
    blurb: 'Find arXiv preprints authored by a specific researcher with optional subject category filtering.',
  },
  {
    name: 'search_by_category',
    blurb: 'Browse or search preprints in an arXiv subject category such as cs.AI, q-bio.BM, or stat.ML.',
  },
  {
    name: 'get_recent_papers',
    blurb: 'Retrieve the most recently submitted or updated arXiv preprints in a given subject category.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream arXiv API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_preprints',
    {
      title: 'Search arXiv preprints',
      description:
        'Search arXiv scientific preprints by keyword, title, abstract, or field-prefixed query syntax, with optional subject category and sort controls.',
      inputSchema: {
        query: z.string().min(1).describe('Search terms or arXiv field syntax (e.g. "protein folding" or "ti:transformer").'),
        category: z.string().optional().describe('Optional arXiv category filter (e.g. "cs.AI", "q-bio.BM", "stat.ML").'),
        sort_by: z.enum(['relevance', 'lastUpdatedDate', 'submittedDate']).optional().describe('Sort criterion. Default "relevance".'),
        sort_order: z.enum(['descending', 'ascending']).optional().describe('Sort direction. Default "descending".'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of papers to return (1-50). Default 10.'),
        start: z.number().int().min(0).max(10000).optional().describe('Zero-based pagination offset. Default 0.'),
      },
      annotations: { title: 'Search arXiv preprints', ...RO },
    },
    wrap((a: any) => searchPreprints(fetchText, a))
  );

  server.registerTool(
    'get_paper_by_id',
    {
      title: 'Get arXiv paper by ID',
      description:
        'Retrieve full arXiv metadata including title, abstract, authors, categories, publication dates, DOI, and PDF URL for one or more arXiv IDs.',
      inputSchema: {
        arxiv_id: z
          .union([z.string().min(4), z.array(z.string().min(4)).min(1).max(20)])
          .describe('Single arXiv ID or array of up to 20 IDs (e.g. "1706.03762", "2201.00978v1", or full arxiv.org URL).'),
      },
      annotations: { title: 'Get arXiv paper by ID', ...RO },
    },
    wrap((a: any) => getPaperById(fetchText, a))
  );

  server.registerTool(
    'search_by_author',
    {
      title: 'Search arXiv preprints by author',
      description:
        'Search arXiv preprints written by a specific author, sorted by submission date descending by default.',
      inputSchema: {
        author: z.string().min(2).describe('Author name to search (e.g. "Geoffrey Hinton" or "Jennifer Doudna").'),
        category: z.string().optional().describe('Optional arXiv category filter (e.g. "cs.LG").'),
        sort_by: z.enum(['relevance', 'lastUpdatedDate', 'submittedDate']).optional().describe('Sort criterion. Default "submittedDate".'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of papers to return (1-50). Default 10.'),
        start: z.number().int().min(0).max(10000).optional().describe('Zero-based pagination offset. Default 0.'),
      },
      annotations: { title: 'Search arXiv preprints by author', ...RO },
    },
    wrap((a: any) => searchByAuthor(fetchText, a))
  );

  server.registerTool(
    'search_by_category',
    {
      title: 'Search arXiv preprints by category',
      description:
        'Browse or keyword-search arXiv preprints within a specific subject category such as cs.AI, q-bio.BM, physics.bio-ph, or quant-ph.',
      inputSchema: {
        category: z.string().min(2).describe('arXiv category code (e.g. "cs.AI", "q-bio.GN", "stat.ML", "hep-th").'),
        query: z.string().optional().describe('Optional keyword query combined with the category filter.'),
        sort_by: z.enum(['relevance', 'lastUpdatedDate', 'submittedDate']).optional().describe('Sort criterion. Default "submittedDate".'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of papers to return (1-50). Default 10.'),
        start: z.number().int().min(0).max(10000).optional().describe('Zero-based pagination offset. Default 0.'),
      },
      annotations: { title: 'Search arXiv preprints by category', ...RO },
    },
    wrap((a: any) => searchByCategory(fetchText, a))
  );

  server.registerTool(
    'get_recent_papers',
    {
      title: 'Get recent arXiv preprints',
      description:
        'Fetch the most recently submitted or updated arXiv preprints in a subject category (defaults to cs.AI).',
      inputSchema: {
        category: z.string().optional().describe('arXiv category code (e.g. "cs.AI", "q-bio.BM"). Default "cs.AI".'),
        sort_by: z.enum(['submittedDate', 'lastUpdatedDate']).optional().describe('Recency criterion. Default "submittedDate".'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of papers to return (1-50). Default 10.'),
      },
      annotations: { title: 'Get recent arXiv preprints', ...RO },
    },
    wrap((a: any) => getRecentPapers(fetchText, a))
  );

  return server;
}
