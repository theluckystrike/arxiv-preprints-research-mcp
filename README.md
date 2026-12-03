# arxiv-preprints-research-mcp

Search arXiv scientific preprints, retrieve full paper metadata by ID, filter by author or subject category, and pull recent submissions over Model Context Protocol (MCP). Research engineers, R&D teams, and literature assistants can query more than two million open-access physics, math, computer science, and quantitative biology papers without API keys or sign-up. It works right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://arxiv-preprints-research-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_preprints` | Search arXiv preprints by keyword or field-prefixed query syntax with optional category and sort controls |
| `get_paper_by_id` | Fetch full metadata, abstract, authors, categories, DOI, journal reference, and PDF link for one or more arXiv IDs |
| `search_by_author` | Find arXiv preprints written by a specific author with optional category filtering |
| `search_by_category` | Browse or keyword-search preprints within an arXiv category such as `cs.AI`, `q-bio.BM`, or `stat.ML` |
| `get_recent_papers` | Retrieve the most recently submitted or updated arXiv preprints in a chosen category |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "arxiv-preprints-research": {
      "url": "https://arxiv-preprints-research-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request hits `export.arxiv.org/api/query` with a clear `User-Agent` header and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly down to the SDK version.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.arxiv-preprints-research-mcp) with hosted commercial servers and priority endpoints.
