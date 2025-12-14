import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { z } from "zod";
import { ouraGetJson } from "./oura-api";
import { getValidOuraAccessToken } from "./oura-token-store";
import { OuraHandler } from "./oura-handler";

type Props = {
	ouraUserId: string;
};

type DateRangeArgs = {
	start_date?: string;
	end_date?: string;
	next_token?: string;
};

type HeartRateArgs = {
	start_datetime?: string;
	end_datetime?: string;
	next_token?: string;
};

type NextTokenArgs = {
	next_token?: string;
};

const dateRangeArgsSchema = {
	start_date: z
		.string()
		.optional()
		.describe("Start date or datetime (ISO 8601). Example: 2025-01-31 or 2025-01-31T00:00:00Z"),
	end_date: z
		.string()
		.optional()
		.describe("End date or datetime (ISO 8601). Example: 2025-02-07 or 2025-02-07T00:00:00Z"),
	next_token: z.string().optional().describe("Pagination token returned by a previous call."),
};

const heartrateArgsSchema = {
	start_datetime: z
		.string()
		.optional()
		.describe("Start datetime (ISO 8601). Example: 2025-01-31T00:00:00-08:00"),
	end_datetime: z
		.string()
		.optional()
		.describe("End datetime (ISO 8601). Example: 2025-02-07T00:00:00-08:00"),
	next_token: z.string().optional().describe("Pagination token returned by a previous call."),
};

const nextTokenArgsSchema = {
	next_token: z.string().optional().describe("Pagination token returned by a previous call."),
};

const documentIdSchema = {
	document_id: z.string().describe("Document id from a list response."),
};

type CollectionConfig = {
	type: string;
	pathSegment: string;
	title: string;
	listArgs: "dateRange" | "nextToken";
};

const COLLECTIONS: CollectionConfig[] = [
	{ type: "tag", pathSegment: "tag", title: "Tag", listArgs: "dateRange" },
	{ type: "enhanced_tag", pathSegment: "enhanced_tag", title: "Enhanced Tag", listArgs: "dateRange" },
	{ type: "workout", pathSegment: "workout", title: "Workout", listArgs: "dateRange" },
	{ type: "session", pathSegment: "session", title: "Session", listArgs: "dateRange" },

	{ type: "sleep", pathSegment: "sleep", title: "Sleep", listArgs: "dateRange" },
	{ type: "sleep_time", pathSegment: "sleep_time", title: "Sleep Time", listArgs: "dateRange" },

	{ type: "daily_activity", pathSegment: "daily_activity", title: "Daily Activity", listArgs: "dateRange" },
	{ type: "daily_sleep", pathSegment: "daily_sleep", title: "Daily Sleep", listArgs: "dateRange" },
	{ type: "daily_readiness", pathSegment: "daily_readiness", title: "Daily Readiness", listArgs: "dateRange" },
	{ type: "daily_spo2", pathSegment: "daily_spo2", title: "Daily SpO2", listArgs: "dateRange" },
	{ type: "daily_stress", pathSegment: "daily_stress", title: "Daily Stress", listArgs: "dateRange" },
	{ type: "daily_resilience", pathSegment: "daily_resilience", title: "Daily Resilience", listArgs: "dateRange" },
	{
		type: "daily_cardiovascular_age",
		pathSegment: "daily_cardiovascular_age",
		title: "Daily Cardiovascular Age",
		listArgs: "dateRange",
	},
	{ type: "vo2_max", pathSegment: "vO2_max", title: "VO2 Max", listArgs: "dateRange" },

	{ type: "rest_mode_period", pathSegment: "rest_mode_period", title: "Rest Mode Period", listArgs: "dateRange" },
	{
		type: "ring_configuration",
		pathSegment: "ring_configuration",
		title: "Ring Configuration",
		listArgs: "nextToken",
	},
];

export class OuraMCP extends McpAgent<Env, Record<string, never>, Props> {
	server = new McpServer({
		name: "oura-ring-mcp",
		version: "0.1.0",
	});

	async init() {
		this.server.tool("oura_personal_info", "Get your Oura personal info.", {}, async () => {
			const accessToken = await getValidOuraAccessToken(this.env, this.props!.ouraUserId);
			const data = await ouraGetJson(accessToken, "/v2/usercollection/personal_info");
			return {
				content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
			};
		});

		this.server.tool(
			"oura_list_heartrate",
			"List heart rate time series points.",
			heartrateArgsSchema,
			async (args: HeartRateArgs) => {
				const accessToken = await getValidOuraAccessToken(this.env, this.props!.ouraUserId);
				const data = await ouraGetJson(accessToken, "/v2/usercollection/heartrate", {
					start_datetime: args.start_datetime,
					end_datetime: args.end_datetime,
					next_token: args.next_token,
				});
				return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
			},
		);

		for (const collection of COLLECTIONS) {
			const listSchema = collection.listArgs === "nextToken" ? nextTokenArgsSchema : dateRangeArgsSchema;

			this.server.tool(
				`oura_list_${collection.type}`,
				`List ${collection.title} documents.`,
				listSchema,
				async (args: DateRangeArgs | NextTokenArgs) => {
					const accessToken = await getValidOuraAccessToken(this.env, this.props!.ouraUserId);
					const data = await ouraGetJson(accessToken, `/v2/usercollection/${collection.pathSegment}`, {
						start_date: (args as DateRangeArgs).start_date,
						end_date: (args as DateRangeArgs).end_date,
						next_token: (args as DateRangeArgs).next_token ?? (args as NextTokenArgs).next_token,
					});
					return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
				},
			);

			this.server.tool(
				`oura_get_${collection.type}`,
				`Get a single ${collection.title} document by id.`,
				documentIdSchema,
				async ({ document_id }: { document_id: string }) => {
					const accessToken = await getValidOuraAccessToken(this.env, this.props!.ouraUserId);
					const data = await ouraGetJson(
						accessToken,
						`/v2/usercollection/${collection.pathSegment}/${encodeURIComponent(document_id)}`,
					);
					return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
				},
			);
		}
	}
}

export default new OAuthProvider({
	// Some clients still use the deprecated SSE transport, so we support both.
	apiHandlers: {
		"/sse": OuraMCP.serveSSE("/sse"),
		"/mcp": OuraMCP.serve("/mcp"),
	},
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	tokenEndpoint: "/token",
	defaultHandler: OuraHandler as any,
});
