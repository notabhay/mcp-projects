// Minimal Worker environment typing for this repo.
// Wrangler can also generate richer types via: `npm run cf-typegen`

interface Env {
  MCP_OBJECT: DurableObjectNamespace;
  OAUTH_KV: KVNamespace;

  // Oura OAuth app credentials
  OURA_CLIENT_ID: string;
  OURA_CLIENT_SECRET: string;

  // Cookie signing/encryption secret used by the OAuth provider helpers
  COOKIE_ENCRYPTION_KEY: string;
}

