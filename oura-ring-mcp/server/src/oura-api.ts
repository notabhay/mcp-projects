const OURA_API_BASE = "https://api.ouraring.com";

export async function ouraGetJson<T>(
	accessToken: string,
	path: string,
	query?: Record<string, string | undefined>,
): Promise<T> {
	const url = new URL(path, OURA_API_BASE);
	if (query) {
		for (const [key, value] of Object.entries(query)) {
			if (value !== undefined && value !== null && value !== "") {
				url.searchParams.set(key, value);
			}
		}
	}

	const resp = await fetch(url.toString(), {
		headers: {
			Authorization: `Bearer ${accessToken}`,
		},
	});

	if (!resp.ok) {
		const body = await resp.text().catch(() => "");
		throw new Error(`Oura API error (${resp.status}) on ${path}: ${body}`);
	}

	return (await resp.json()) as T;
}

export type OuraPersonalInfo = {
	id: string;
	email?: string | null;
	age?: number | null;
	weight?: number | null;
	height?: number | null;
	biological_sex?: string | null;
};

export async function getOuraPersonalInfo(accessToken: string): Promise<OuraPersonalInfo> {
	return ouraGetJson<OuraPersonalInfo>(accessToken, "/v2/usercollection/personal_info");
}

