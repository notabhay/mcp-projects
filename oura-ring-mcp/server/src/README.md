# Source layout

Quick map of the main modules:

- `index.ts`: Worker entrypoint; registers MCP tools and wires the OAuth provider to `/mcp` and `/sse`.
- `oura-handler.ts`: OAuth handler (`/authorize`, `/callback`) that performs the Oura OAuth flow and completes the MCP OAuth flow.
- `workers-oauth-utils.ts`: Security helpers (CSRF token, state/session binding, signed “approved clients” cookie) + HTML sanitization for the consent UI.
- `oura-oauth.ts`: Oura OAuth helpers (build authorize URL, exchange code for tokens, refresh tokens).
- `oura-token-store.ts`: Cloudflare KV persistence for Oura tokens + “refresh-if-needed” logic.
- `oura-api.ts`: Minimal `fetch` wrapper for Oura API v2 (`ouraGetJson`) + small typed helpers.
