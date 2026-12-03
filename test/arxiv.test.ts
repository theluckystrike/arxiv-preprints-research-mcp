import { describe, expect, it } from 'vitest';
import {
  decodeXmlEntities,
  getPaperById,
  getRecentPapers,
  InputError,
  normalizeArxivId,
  parseAtomFeed,
  searchByAuthor,
  searchByCategory,
  searchPreprints,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const SAMPLE_ATOM = `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom">
  <opensearch:totalResults>42</opensearch:totalResults>
  <opensearch:startIndex>0</opensearch:startIndex>
  <opensearch:itemsPerPage>1</opensearch:itemsPerPage>
  <entry>
    <id>http://arxiv.org/abs/1706.03762v7</id>
    <title>Attention Is All You Need &amp; More</title>
    <updated>2023-08-02T00:41:18Z</updated>
    <published>2017-06-12T17:57:34Z</published>
    <summary>The dominant sequence transduction models are based on complex recurrent or
convolutional neural networks.</summary>
    <link href="http://arxiv.org/abs/1706.03762v7" rel="alternate" type="text/html"/>
    <link href="http://arxiv.org/pdf/1706.03762v7" rel="related" type="application/pdf" title="pdf"/>
    <arxiv:primary_category term="cs.CL"/>
    <category term="cs.CL" scheme="http://arxiv.org/schemas/atom"/>
    <category term="cs.LG" scheme="http://arxiv.org/schemas/atom"/>
    <arxiv:doi>10.48550/arXiv.1706.03762</arxiv:doi>
    <arxiv:journal_ref>NeurIPS 2017</arxiv:journal_ref>
    <arxiv:comment>15 pages, 5 figures</arxiv:comment>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
  </entry>
</feed>`;

const mockFetch = (body: string, spy?: string[]): FetchText => async (url) => {
  spy?.push(url);
  return body;
};

describe('arxiv-preprints-research-mcp core', () => {
  it('decodes XML entities accurately', () => {
    expect(decodeXmlEntities('A &amp; B &lt;C&gt; &quot;D&quot; &#39;E&#39;')).toBe(`A & B <C> "D" 'E'`);
  });

  it('normalizes modern, versioned, legacy, and URL arXiv IDs', () => {
    expect(normalizeArxivId('1706.03762v7')).toBe('1706.03762v7');
    expect(normalizeArxivId('arXiv:2201.00978')).toBe('2201.00978');
    expect(normalizeArxivId('https://arxiv.org/pdf/1706.03762v7.pdf')).toBe('1706.03762v7');
    expect(normalizeArxivId('hep-th/9901001')).toBe('hep-th/9901001');
  });

  it('rejects malformed arXiv IDs with InputError', () => {
    expect(() => normalizeArxivId('not-an-id')).toThrow(InputError);
  });

  it('parses Atom XML feed into structured paper objects', () => {
    const feed = parseAtomFeed(SAMPLE_ATOM);
    expect(feed.total_results).toBe(42);
    expect(feed.papers).toHaveLength(1);
    const p = feed.papers[0];
    expect(p.arxiv_id).toBe('1706.03762v7');
    expect(p.title).toBe('Attention Is All You Need & More');
    expect(p.authors).toEqual(['Ashish Vaswani', 'Noam Shazeer']);
    expect(p.primary_category).toBe('cs.CL');
    expect(p.categories).toEqual(['cs.CL', 'cs.LG']);
    expect(p.pdf_url).toBe('https://arxiv.org/pdf/1706.03762v7');
    expect(p.doi).toBe('10.48550/arXiv.1706.03762');
    expect(p.journal_ref).toBe('NeurIPS 2017');
  });

  it('searchPreprints builds query URL with category and sort params', async () => {
    const urls: string[] = [];
    const res = await searchPreprints(mockFetch(SAMPLE_ATOM, urls), {
      query: 'transformer',
      category: 'cs.CL',
      sort_by: 'submittedDate',
      limit: 5,
    });
    expect(urls[0]).toContain('search_query=%28all%3Atransformer%29+AND+cat%3Acs.CL');
    expect(urls[0]).toContain('max_results=5');
    expect(res.papers).toHaveLength(1);
    expect(res.summary).toContain('42');
  });

  it('getPaperById fetches by id_list and returns paper object', async () => {
    const urls: string[] = [];
    const res = await getPaperById(mockFetch(SAMPLE_ATOM, urls), { arxiv_id: '1706.03762v7' });
    expect(urls[0]).toContain('id_list=1706.03762v7');
    expect(res.paper?.arxiv_id).toBe('1706.03762v7');
  });

  it('searchByAuthor quotes author name and filters category', async () => {
    const urls: string[] = [];
    const res = await searchByAuthor(mockFetch(SAMPLE_ATOM, urls), {
      author: 'Ashish Vaswani',
      category: 'cs.CL',
    });
    expect(urls[0]).toContain('au%3A%22Ashish+Vaswani%22+AND+cat%3Acs.CL');
    expect(res.author).toBe('Ashish Vaswani');
  });

  it('searchByCategory validates category and combines optional keyword', async () => {
    const urls: string[] = [];
    const res = await searchByCategory(mockFetch(SAMPLE_ATOM, urls), {
      category: 'q-bio.BM',
      query: 'protein',
    });
    expect(urls[0]).toContain('cat%3Aq-bio.BM+AND+all%3Aprotein');
    expect(res.category).toBe('q-bio.BM');
    await expect(searchByCategory(mockFetch(SAMPLE_ATOM), { category: 'bad cat!' })).rejects.toThrow(InputError);
  });

  it('getRecentPapers defaults to cs.AI sorted by submittedDate', async () => {
    const urls: string[] = [];
    const res = await getRecentPapers(mockFetch(SAMPLE_ATOM, urls), {});
    expect(urls[0]).toContain('cat%3Acs.AI');
    expect(urls[0]).toContain('sortBy=submittedDate');
    expect(res.category).toBe('cs.AI');
  });
});

describe('arxiv-preprints-research-mcp worker', () => {
  it('returns healthy JSON on /health and HTML on /', async () => {
    const health = await worker.fetch(new Request('https://example.test/health'));
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; name: string };
    expect(body.ok).toBe(true);
    expect(body.name).toBe('arxiv-preprints-research-mcp');

    const root = await worker.fetch(new Request('https://example.test/'));
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('arxiv-preprints-research-mcp');
  });

  it('downgrades future protocol header 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.test/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });

  it('handles initialize and tools/list over Streamable HTTP', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.test/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } },
        }),
      })
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as any;
    expect(initJson.result.serverInfo.name).toBe('arxiv-preprints-research-mcp');

    const listRes = await worker.fetch(
      new Request('https://example.test/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as any;
    expect(listJson.result.tools).toHaveLength(5);
    for (const tool of listJson.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
    }
  });

  it('rejects non-POST requests on /mcp with 405', async () => {
    const res = await worker.fetch(new Request('https://example.test/mcp', { method: 'GET' }));
    expect(res.status).toBe(405);
  });
});
