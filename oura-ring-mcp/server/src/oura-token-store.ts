import { refreshTokens } from "./oura-oauth";

export type StoredOuraTokens = {
	accessToken: string;
	refreshToken: string;
	expiresAtMs: number;
	scope?: string;
};

const KV_KEY_PREFIX = "oura:tokens:";

export async function saveOuraTokens(
	kv: KVNamespace,
	userId: string,
	tokens: StoredOuraTokens,
): Promise<void> {
	await kv.put(`${KV_KEY_PREFIX}${userId}`, JSON.stringify(tokens));
}

export async function loadOuraTokens(kv: KVNamespace, userId: string): Promise<StoredOuraTokens | null> {
	const json = await kv.get(`${KV_KEY_PREFIX}${userId}`);
	if (!json) return null;
	try {
		return JSON.parse(json) as StoredOuraTokens;
	} catch {
		return null;
	}
}

export async function getValidOuraAccessToken(env: Env, userId: string): Promise<string> {
	const tokens = await loadOuraTokens(env.OAUTH_KV, userId);
	if (!tokens) {
		throw new Error("Not connected to Oura. Please re-authenticate.");
	}

	// Refresh a little early to avoid edge-of-expiry failures.
	const now = Date.now();
	const refreshSkewMs = 60_000;
	if (now + refreshSkewMs < tokens.expiresAtMs) {
		return tokens.accessToken;
	}

	const refreshed = await refreshTokens({
		clientId: env.OURA_CLIENT_ID,
		clientSecret: env.OURA_CLIENT_SECRET,
		refreshToken: tokens.refreshToken,
	});

	if (!refreshed.access_token || !refreshed.expires_in) {
		throw new Error("Oura refresh returned an invalid response. Please re-authenticate.");
	}
	if (!refreshed.refresh_token) {
		// Oura docs say refresh tokens are single-use and rotate. If this ever happens, fail safe.
		throw new Error("Oura refresh did not return a new refresh token. Please re-authenticate.");
	}

	const newTokens: StoredOuraTokens = {
		accessToken: refreshed.access_token,
		refreshToken: refreshed.refresh_token,
		expiresAtMs: Date.now() + refreshed.expires_in * 1000,
		scope: refreshed.scope,
	};

	await saveOuraTokens(env.OAUTH_KV, userId, newTokens);
	return newTokens.accessToken;
}

