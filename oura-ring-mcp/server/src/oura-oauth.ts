export type OuraOAuthTokenResponse = {
	access_token: string;
	token_type: string;
	expires_in: number;
	refresh_token?: string;
	scope?: string;
};

const OURA_AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize";
const OURA_TOKEN_URL = "https://api.ouraring.com/oauth/token";

export function buildOuraAuthorizeUrl(options: {
	clientId: string;
	redirectUri: string;
	state?: string;
	scopes?: string[];
}): string {
	const url = new URL(OURA_AUTHORIZE_URL);
	url.searchParams.set("response_type", "code");
	url.searchParams.set("client_id", options.clientId);
	url.searchParams.set("redirect_uri", options.redirectUri);
	if (options.scopes && options.scopes.length > 0) {
		url.searchParams.set("scope", options.scopes.join(" "));
	}
	if (options.state) url.searchParams.set("state", options.state);
	return url.toString();
}

export async function exchangeAuthorizationCodeForTokens(options: {
	clientId: string;
	clientSecret: string;
	code: string;
	redirectUri: string;
}): Promise<OuraOAuthTokenResponse> {
	const resp = await fetch(OURA_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code: options.code,
			redirect_uri: options.redirectUri,
			client_id: options.clientId,
			client_secret: options.clientSecret,
		}).toString(),
	});

	if (!resp.ok) {
		const body = await resp.text().catch(() => "");
		throw new Error(`Oura token exchange failed (${resp.status}): ${body}`);
	}

	return (await resp.json()) as OuraOAuthTokenResponse;
}

export async function refreshTokens(options: {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
}): Promise<OuraOAuthTokenResponse> {
	const resp = await fetch(OURA_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "refresh_token",
			refresh_token: options.refreshToken,
			client_id: options.clientId,
			client_secret: options.clientSecret,
		}).toString(),
	});

	if (!resp.ok) {
		const body = await resp.text().catch(() => "");
		throw new Error(`Oura refresh failed (${resp.status}): ${body}`);
	}

	return (await resp.json()) as OuraOAuthTokenResponse;
}
