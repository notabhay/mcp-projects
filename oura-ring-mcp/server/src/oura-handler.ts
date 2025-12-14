import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import { buildOuraAuthorizeUrl, exchangeAuthorizationCodeForTokens } from "./oura-oauth";
import { getOuraPersonalInfo } from "./oura-api";
import { saveOuraTokens } from "./oura-token-store";
import {
	addApprovedClient,
	bindStateToSession,
	createOAuthState,
	generateCSRFProtection,
	isClientApproved,
	OAuthError,
	renderApprovalDialog,
	validateCSRFToken,
	validateOAuthState,
} from "./workers-oauth-utils";

type Bindings = Env & { OAUTH_PROVIDER: OAuthHelpers };
const app = new Hono<{ Bindings: Bindings }>();

app.get("/authorize", async (c) => {
	const oauthReqInfo = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
	const { clientId } = oauthReqInfo;
	if (!clientId) return c.text("Invalid request", 400);

	// If this MCP client has already been approved in this browser, skip the approval dialog.
	if (await isClientApproved(c.req.raw, clientId, c.env.COOKIE_ENCRYPTION_KEY)) {
		const { stateToken } = await createOAuthState(oauthReqInfo, c.env.OAUTH_KV);
		const { setCookie: sessionBindingCookie } = await bindStateToSession(stateToken);
		return redirectToOura(c.req.raw, c.env, stateToken, { "Set-Cookie": sessionBindingCookie });
	}

	// Otherwise, show a small “Allow / Deny” consent screen for the MCP client.
	const { token: csrfToken, setCookie } = generateCSRFProtection();

	return renderApprovalDialog(c.req.raw, {
		client: await c.env.OAUTH_PROVIDER.lookupClient(clientId),
		csrfToken,
		server: {
			name: "Oura Ring MCP Server",
			description: "Provides read-only access to your Oura data via MCP tools.",
			logo: "https://static.ouraring.com/web/favicons/favicon-32x32.png",
		},
		setCookie,
		state: { oauthReqInfo },
	});
});

app.post("/authorize", async (c) => {
	try {
		const formData = await c.req.raw.formData();

		// Validate CSRF token (one-time use)
		const { clearCookie: clearCsrfCookie } = validateCSRFToken(formData, c.req.raw);

		const action = formData.get("action");
		if (action !== "approve" && action !== "deny") {
			return c.text("Invalid action", 400, { "Set-Cookie": clearCsrfCookie });
		}

		// Extract state from form data
		const encodedState = formData.get("state");
		if (!encodedState || typeof encodedState !== "string") {
			return c.text("Missing state in form data", 400, { "Set-Cookie": clearCsrfCookie });
		}

		let state: { oauthReqInfo?: AuthRequest };
		try {
			state = JSON.parse(atob(encodedState));
		} catch {
			return c.text("Invalid state data", 400, { "Set-Cookie": clearCsrfCookie });
		}

		if (!state.oauthReqInfo || !state.oauthReqInfo.clientId) {
			return c.text("Invalid request", 400, { "Set-Cookie": clearCsrfCookie });
		}

		// If the user denied, redirect back to the client with an OAuth error.
		if (action === "deny") {
			const redirectTo = new URL(state.oauthReqInfo.redirectUri);
			redirectTo.searchParams.set("error", "access_denied");
			if (state.oauthReqInfo.state) redirectTo.searchParams.set("state", state.oauthReqInfo.state);
			return new Response(null, {
				status: 302,
				headers: {
					Location: redirectTo.toString(),
					"Set-Cookie": clearCsrfCookie,
				},
			});
		}

		// Mark this client as approved in this browser.
		const approvedClientCookie = await addApprovedClient(
			c.req.raw,
			state.oauthReqInfo.clientId,
			c.env.COOKIE_ENCRYPTION_KEY,
		);

		// Create OAuth state (server-side) and bind it to this browser session via cookie.
		const { stateToken } = await createOAuthState(state.oauthReqInfo, c.env.OAUTH_KV);
		const { setCookie: sessionBindingCookie } = await bindStateToSession(stateToken);

		const headers = new Headers();
		headers.append("Set-Cookie", clearCsrfCookie);
		headers.append("Set-Cookie", approvedClientCookie);
		headers.append("Set-Cookie", sessionBindingCookie);

		return redirectToOura(c.req.raw, c.env, stateToken, headers);
	} catch (error: any) {
		console.error("POST /authorize error:", error);
		if (error instanceof OAuthError) return error.toResponse();
		return c.text(`Internal server error: ${error?.message ?? "unknown"}`, 500);
	}
});

/**
 * OAuth callback endpoint for Oura.
 *
 * - Validates the MCP OAuth state + session binding cookie (anti-CSRF)
 * - Exchanges the Oura authorization code for Oura tokens
 * - Fetches `personal_info` to get a stable Oura user id
 * - Stores Oura tokens in KV (server-side only)
 * - Completes the MCP OAuth flow back to the MCP client (e.g. Poke)
 */
app.get("/callback", async (c) => {
	let oauthReqInfo: AuthRequest;
	let clearSessionCookie: string;

	try {
		const result = await validateOAuthState(c.req.raw, c.env.OAUTH_KV);
		oauthReqInfo = result.oauthReqInfo;
		clearSessionCookie = result.clearCookie;
	} catch (error: any) {
		if (error instanceof OAuthError) return error.toResponse();
		return c.text("Internal server error", 500);
	}

	if (!oauthReqInfo.clientId) return c.text("Invalid OAuth request data", 400);

	const code = c.req.query("code");
	if (!code) return c.text("Missing code", 400);

	const tokenResp = await exchangeAuthorizationCodeForTokens({
		clientId: c.env.OURA_CLIENT_ID,
		clientSecret: c.env.OURA_CLIENT_SECRET,
		code,
		redirectUri: new URL("/callback", c.req.url).toString(),
	});

	if (!tokenResp.access_token || !tokenResp.refresh_token) {
		return c.text("Oura did not return expected tokens (missing access_token or refresh_token)", 500);
	}

	// Identify the user (stable id) and store Oura tokens server-side.
	const personalInfo = await getOuraPersonalInfo(tokenResp.access_token);
	const userId = personalInfo.id;

	await saveOuraTokens(c.env.OAUTH_KV, userId, {
		accessToken: tokenResp.access_token,
		refreshToken: tokenResp.refresh_token,
		expiresAtMs: Date.now() + tokenResp.expires_in * 1000,
		scope: tokenResp.scope,
	});

	const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
		metadata: {
			label: personalInfo.email ?? userId,
		},
		props: {
			ouraUserId: userId,
		},
		request: oauthReqInfo,
		scope: oauthReqInfo.scope,
		userId,
	});

	const headers = new Headers({ Location: redirectTo });
	if (clearSessionCookie) headers.set("Set-Cookie", clearSessionCookie);

	return new Response(null, { status: 302, headers });
});

function redirectToOura(
	request: Request,
	env: Env,
	stateToken: string,
	headers: HeadersInit = {},
): Response {
	const responseHeaders = headers instanceof Headers ? headers : new Headers(headers);
	responseHeaders.set(
		"Location",
		buildOuraAuthorizeUrl({
			clientId: env.OURA_CLIENT_ID,
			redirectUri: new URL("/callback", request.url).toString(),
			state: stateToken,
			// If you omit scopes, Oura’s auth docs say it will request all available scopes.
			// Since this server exposes the full user-data surface area, we intentionally
			// request all scopes enabled for the Oura application.
		}),
	);

	return new Response(null, {
		status: 302,
		headers: responseHeaders,
	});
}

export { app as OuraHandler };
