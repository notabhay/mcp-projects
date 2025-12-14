# Oura Ring MCP Server (Cloudflare Workers)

An MCP server deployed on **Cloudflare Workers** that provides **read-only** access to Oura data via the **Oura API v2**. Users connect by completing Oura OAuth; the server stores tokens server-side and exposes Oura endpoints as MCP tools.

## Endpoints

- MCP (HTTP): `GET/POST /mcp`
- MCP (SSE legacy): `GET /sse`
- OAuth (MCP): `GET /authorize`, `POST /authorize`, `GET /callback`

## What gets stored

- **Oura tokens** (access/refresh + expiry) are stored in Cloudflare KV (`OAUTH_KV`), keyed by Oura user id.
- Short-lived OAuth state is stored in KV (`oauth:state:*`) to protect the authorization flow.
- “Approved MCP clients” are stored in the browser in a signed cookie (so you don’t need to re-approve the same client repeatedly).

No tokens are stored in the MCP client.

## Prerequisites

- Cloudflare account + `wrangler`
- An Oura developer OAuth application
- Node.js + npm (for local dev / deployment tooling)

## Configure Oura OAuth

In the Oura developer dashboard:

- Create an OAuth application
- Add a redirect URI:
  - Local dev: `http://localhost:8788/callback`
  - Production: `https://<your-worker-domain>/callback`

## Configure Cloudflare (KV + secrets)

1) Install dependencies:

```bash
cd oura-ring-mcp/server
npm install
```

2) Create a KV namespace and update `wrangler.jsonc`:

```bash
npx wrangler kv namespace create OAUTH_KV
```

Then set the returned namespace id in `oura-ring-mcp/server/wrangler.jsonc`.

3) Set Worker secrets (never commit these):

```bash
cd oura-ring-mcp/server
npx wrangler secret put OURA_CLIENT_ID
npx wrangler secret put OURA_CLIENT_SECRET
npx wrangler secret put COOKIE_ENCRYPTION_KEY
```

## Run locally

```bash
cd oura-ring-mcp/server
npm run dev
```

Wrangler will start the worker (default: `http://localhost:8788`).

## Deploy

```bash
cd oura-ring-mcp/server
npm run deploy
```

## MCP tools

Tools are defined in `oura-ring-mcp/server/src/index.ts` and are mostly thin wrappers around Oura API v2 endpoints, returning raw JSON.

## Not affiliated

This project is not affiliated with Oura. “Oura” and related marks are trademarks of their respective owners.
