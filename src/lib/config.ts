import type { FooterLink, HostInfo, NetworkType, PinnedLink, PortalConfig, ServiceItem, WeatherConfig } from './types';

export const DEFAULT_SEARCH_URL_TEMPLATE = 'https://duckduckgo.com/?q=%s';

export const DEFAULT_CATEGORY_ORDER = [
	'Infrastructure', 'Identity', 'AI', 'AI Engineering', 'Dev', 'Apps', 'Documents', 'Security', 'Media'
];

export const DEFAULT_CATEGORY_ICONS: Record<string, string> = {
	Infrastructure: '⚡', Identity: '🛡️', AI: '🤖', 'AI Engineering': '🧬',
	Dev: '💻', Apps: '📱', Documents: '📁', Security: '🔒', Media: '📻', Other: '📦'
};

export const DEFAULT_CONFIG: PortalConfig = {
	title: 'Foyer',
	subtitle: 'Self-hosted service launchpad',
	welcomeTitle: 'Welcome home',
	welcomeSubtitle: 'Configure /config.json to populate your hosts, services, and live health checks.',
	hosts: [],
	services: [],
	categoryOrder: DEFAULT_CATEGORY_ORDER,
	searchUrlTemplate: DEFAULT_SEARCH_URL_TEMPLATE,
	footerLinks: [{ label: 'source', url: 'https://github.com/kleinbem-dev/foyer' }]
};

/** Allows only absolute http(s) URLs with a non-empty hostname. */
export function isValidHttpUrl(candidate: string): boolean {
	try {
		const u = new URL(candidate);
		return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.length > 0;
	} catch {
		return false;
	}
}

/** Allows http(s) URLs or single-slash same-origin paths, rejecting protocol-relative and script schemes. Browsers read a backslash as `/`. */
export function isSafePortalUrl(candidate: string): boolean {
	if (candidate.startsWith('/') && !candidate.startsWith('//')) {
		return !/[\s\0\\]/.test(candidate);
	}
	return isValidHttpUrl(candidate);
}

function asNonEmptyString(val: unknown): string | undefined {
	const trimmed = typeof val === 'string' ? val.trim() : '';
	return trimmed.length > 0 ? trimmed : undefined;
}

function isNetworkType(val: unknown): val is NetworkType {
	return val === 'public' || val === 'mesh' || val === 'lan';
}

type Entry = Record<string, unknown>;
/** Records one thing the parser ignored: where in the file, and why. */
type Report = (path: string, message: string) => void;

const URL_HINT = 'expected an http(s) URL or a /path';

/** "services[2]" + "url" -> "services[2].url"; a top-level key stands alone. */
function at(path: string, key: string): string {
	return path ? `${path}.${key}` : key;
}

function isEntry(val: unknown): val is Entry {
	return !!val && typeof val === 'object' && !Array.isArray(val);
}

/** The trimmed string at `key`. An empty one counts as unset; any other type is reported. */
function optionalString(obj: Entry, key: string, path: string, report: Report): string | undefined {
	const val = obj[key];
	if (val === undefined || val === null) return undefined;
	if (typeof val !== 'string') {
		report(at(path, key), 'expected a string');
		return undefined;
	}
	return asNonEmptyString(val);
}

function requiredString(obj: Entry, key: string, path: string, report: Report): string | undefined {
	const val = optionalString(obj, key, path, report);
	if (val === undefined && typeof (obj[key] ?? '') === 'string') report(at(path, key), 'is required');
	return val;
}

/** The URL at `key`, or undefined (and a report) when it is missing or unsafe. */
function requiredUrl(obj: Entry, key: string, path: string, report: Report): string | undefined {
	const url = requiredString(obj, key, path, report);
	if (url && !isSafePortalUrl(url)) {
		report(at(path, key), URL_HINT);
		return undefined;
	}
	return url;
}

function reportUnknownKeys(obj: Entry, known: readonly string[], path: string, report: Report): void {
	for (const key of Object.keys(obj)) {
		if (!known.includes(key)) report(at(path, key), 'unknown key');
	}
}

/** The object entries of the array at `key`; `undefined` when the key is unset or not an array. */
function entriesOf(obj: Entry, key: string, report: Report): Array<{ entry: Entry; path: string }> | undefined {
	const raw = obj[key];
	if (raw === undefined || raw === null) return undefined;
	if (!Array.isArray(raw)) {
		report(key, 'expected an array');
		return undefined;
	}
	const entries: Array<{ entry: Entry; path: string }> = [];
	raw.forEach((entry: unknown, index) => {
		const path = `${key}[${index}]`;
		if (isEntry(entry)) entries.push({ entry, path });
		else report(path, 'expected an object');
	});
	return entries;
}

function stringList(obj: Entry, key: string, path: string, report: Report): string[] | undefined {
	const raw = obj[key];
	if (raw === undefined || raw === null) return undefined;
	if (!Array.isArray(raw)) {
		report(at(path, key), 'expected an array of strings');
		return undefined;
	}
	const list: string[] = [];
	raw.forEach((item: unknown, index) => {
		const text = asNonEmptyString(item);
		if (text) list.push(text);
		else report(`${at(path, key)}[${index}]`, 'expected a non-empty string');
	});
	return list;
}

const HOST_KEYS = ['id', 'name', 'role', 'ip', 'arch', 'icon'];
const SERVICE_KEYS = ['id', 'name', 'category', 'icon', 'description', 'url', 'host', 'network', 'gatusEndpoint', 'tags'];
const WEATHER_KEYS = ['latitude', 'longitude', 'timezone', 'label'];
const FOOTER_LINK_KEYS = ['label', 'url'];
const LINK_KEYS = ['id', 'name', 'url', 'icon'];
const CONFIG_KEYS = [
	'title', 'badge', 'subtitle', 'welcomeTitle', 'welcomeSubtitle', 'hosts', 'services', 'categoryOrder',
	'categoryIcons', 'gatusUrl', 'weather', 'searchUrlTemplate', 'footerLinks', 'links', 'attentionUrl',
	'attentionUrls', 'attentionMaxAgeMinutes', 'typeToSearch'
];

function parseHosts(obj: Entry, report: Report): HostInfo[] {
	const seen = new Set<string>();
	const hosts: HostInfo[] = [];

	for (const { entry, path } of entriesOf(obj, 'hosts', report) ?? []) {
		reportUnknownKeys(entry, HOST_KEYS, path, report);
		const id = requiredString(entry, 'id', path, report);
		const name = optionalString(entry, 'name', path, report) ?? id;
		if (!id || !name) continue;
		if (seen.has(id)) {
			report(`${path}.id`, `duplicate of an earlier host "${id}"`);
			continue;
		}
		seen.add(id);
		hosts.push({
			id,
			name,
			role: optionalString(entry, 'role', path, report) ?? 'Node',
			ip: optionalString(entry, 'ip', path, report),
			arch: optionalString(entry, 'arch', path, report),
			icon: optionalString(entry, 'icon', path, report)
		});
	}
	return hosts;
}

function parseServices(obj: Entry, report: Report): ServiceItem[] {
	const seen = new Set<string>();
	const services: ServiceItem[] = [];

	for (const { entry, path } of entriesOf(obj, 'services', report) ?? []) {
		reportUnknownKeys(entry, SERVICE_KEYS, path, report);
		const id = requiredString(entry, 'id', path, report);
		const name = requiredString(entry, 'name', path, report);
		const url = requiredUrl(entry, 'url', path, report);
		if (!id || !name || !url) continue;
		if (seen.has(id)) {
			report(`${path}.id`, `duplicate of an earlier service "${id}"`);
			continue;
		}
		seen.add(id);

		const network = entry.network ?? undefined;
		if (network !== undefined && !isNetworkType(network)) {
			report(`${path}.network`, 'expected "public", "mesh" or "lan"');
		}
		const tags = stringList(entry, 'tags', path, report);

		services.push({
			id,
			name,
			category: optionalString(entry, 'category', path, report) ?? 'Other',
			icon: optionalString(entry, 'icon', path, report) ?? '📦',
			description: optionalString(entry, 'description', path, report) ?? '',
			url,
			host: optionalString(entry, 'host', path, report) ?? 'local',
			network: isNetworkType(network) ? network : 'lan',
			gatusEndpoint: optionalString(entry, 'gatusEndpoint', path, report),
			tags: tags && tags.length > 0 ? tags : undefined
		});
	}
	return services;
}

function parseWeather(raw: unknown, report: Report): WeatherConfig | undefined {
	if (raw === undefined || raw === null) return undefined;
	if (!isEntry(raw)) {
		report('weather', 'expected an object');
		return undefined;
	}
	reportUnknownKeys(raw, WEATHER_KEYS, 'weather', report);
	const lat = typeof raw.latitude === 'number' ? raw.latitude : Number.NaN;
	const lon = typeof raw.longitude === 'number' ? raw.longitude : Number.NaN;
	if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
		report('weather.latitude', 'expected a number from -90 to 90');
		return undefined;
	}
	if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
		report('weather.longitude', 'expected a number from -180 to 180');
		return undefined;
	}
	return {
		latitude: lat,
		longitude: lon,
		timezone: optionalString(raw, 'timezone', 'weather', report),
		label: optionalString(raw, 'label', 'weather', report)
	};
}

function parseFooterLinks(obj: Entry, report: Report): FooterLink[] | undefined {
	const entries = entriesOf(obj, 'footerLinks', report);
	if (!entries) return undefined;
	const links: FooterLink[] = [];
	for (const { entry, path } of entries) {
		reportUnknownKeys(entry, FOOTER_LINK_KEYS, path, report);
		const label = requiredString(entry, 'label', path, report);
		const url = requiredUrl(entry, 'url', path, report);
		if (label && url) links.push({ label, url });
	}
	return links;
}

function parseLinks(obj: Entry, report: Report): PinnedLink[] | undefined {
	const seen = new Set<string>();
	const links: PinnedLink[] = [];
	for (const { entry, path } of entriesOf(obj, 'links', report) ?? []) {
		reportUnknownKeys(entry, LINK_KEYS, path, report);
		const name = requiredString(entry, 'name', path, report);
		const url = requiredUrl(entry, 'url', path, report);
		if (!name || !url) continue;
		const id = `cfg:${optionalString(entry, 'id', path, report) ?? url}`;
		if (seen.has(id)) {
			report(path, 'duplicate of an earlier link (same id, or same url without an id)');
			continue;
		}
		seen.add(id);
		links.push({ id, name, url, icon: optionalString(entry, 'icon', path, report) ?? '🔗' });
	}
	return links.length > 0 ? links : undefined;
}

function parseCategoryIcons(raw: unknown, report: Report): Record<string, string> | undefined {
	if (raw === undefined || raw === null) return undefined;
	if (!isEntry(raw)) {
		report('categoryIcons', 'expected an object of category names to icons');
		return undefined;
	}
	const icons: Record<string, string> = {};
	for (const [k, v] of Object.entries(raw)) {
		const icon = asNonEmptyString(v);
		if (k.trim() && icon) icons[k.trim()] = icon;
		else report(`categoryIcons.${k}`, 'expected a non-empty string');
	}
	return icons;
}

function parseAttentionUrls(obj: Entry, report: Report): string[] | undefined {
	const raw = obj.attentionUrls;
	if (raw === undefined || raw === null) return undefined;
	if (!Array.isArray(raw)) {
		report('attentionUrls', 'expected an array of strings');
		return undefined;
	}
	const seen = new Set<string>();
	const urls: string[] = [];
	raw.forEach((item: unknown, index) => {
		const path = `attentionUrls[${index}]`;
		const candidate = asNonEmptyString(item);
		if (!candidate) {
			report(path, 'expected a non-empty string');
			return;
		}
		if (!isSafePortalUrl(candidate)) {
			report(path, URL_HINT);
			return;
		}
		if (seen.has(candidate)) {
			report(path, `duplicate of an earlier attention URL "${candidate}"`);
			return;
		}
		seen.add(candidate);
		urls.push(candidate);
	});
	return urls.length > 0 ? urls : undefined;
}

/**
 * Validates an untrusted JSON payload into a safe PortalConfig and deduplicates host/service IDs
 * so Svelte keyed each-blocks cannot throw on duplicate keys. Never throws: what it cannot use is
 * dropped or replaced by a default, and described in `problems` ("services[2].url: ...") when given.
 */
export function parsePortalConfig(raw: unknown, problems?: string[]): PortalConfig {
	const report: Report = problems ? (path, message) => problems.push(`${path}: ${message}`) : () => {};
	if (!isEntry(raw)) {
		problems?.push('expected a JSON object');
		return structuredClone(DEFAULT_CONFIG);
	}
	reportUnknownKeys(raw, CONFIG_KEYS, '', report);
	const top = (key: string) => optionalString(raw, key, '', report);
	const topUrl = (key: string) => {
		const candidate = top(key);
		if (candidate && !isSafePortalUrl(candidate)) {
			report(key, URL_HINT);
			return undefined;
		}
		return candidate;
	};

	const searchCandidate = top('searchUrlTemplate');
	const searchValid = !!searchCandidate && isValidHttpUrl(searchCandidate.replace('%s', 'test'));
	if (searchCandidate && !searchValid) report('searchUrlTemplate', 'expected an http(s) URL with %s for the query');
	const categoryOrder = stringList(raw, 'categoryOrder', '', report) ?? [];
	const maxAge = raw.attentionMaxAgeMinutes ?? undefined;
	const maxAgeValid = typeof maxAge === 'number' && Number.isFinite(maxAge) && maxAge > 0;
	if (maxAge !== undefined && !maxAgeValid) report('attentionMaxAgeMinutes', 'expected a number above 0');
	const typeToSearch = raw.typeToSearch ?? undefined;
	if (typeToSearch !== undefined && typeof typeToSearch !== 'boolean') report('typeToSearch', 'expected true or false');

	return {
		title: top('title') ?? DEFAULT_CONFIG.title,
		badge: top('badge'),
		subtitle: top('subtitle'),
		welcomeTitle: top('welcomeTitle') ?? DEFAULT_CONFIG.welcomeTitle,
		welcomeSubtitle: top('welcomeSubtitle'),
		hosts: parseHosts(raw, report),
		services: parseServices(raw, report),
		categoryOrder: categoryOrder.length > 0 ? categoryOrder : DEFAULT_CATEGORY_ORDER,
		categoryIcons: parseCategoryIcons(raw.categoryIcons, report),
		gatusUrl: topUrl('gatusUrl'),
		weather: parseWeather(raw.weather, report),
		searchUrlTemplate: searchValid ? searchCandidate : DEFAULT_SEARCH_URL_TEMPLATE,
		footerLinks: parseFooterLinks(raw, report) ?? DEFAULT_CONFIG.footerLinks,
		links: parseLinks(raw, report),
		attentionUrl: topUrl('attentionUrl'),
		attentionUrls: parseAttentionUrls(raw, report),
		attentionMaxAgeMinutes: maxAgeValid ? maxAge : undefined,
		typeToSearch: typeToSearch === true
	};
}

/** The last `/config.json` this browser loaded, so the page can render before the network answers. */
export function parseCachedConfig(raw: string | null): PortalConfig | null {
	if (!raw) return null;
	try {
		const json: unknown = JSON.parse(raw);
		if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
		return parsePortalConfig(json);
	} catch {
		return null;
	}
}

export async function loadPortalConfig(
	configPath = './config.json',
	signal?: AbortSignal
): Promise<{ config: PortalConfig; warning?: string; raw?: string; problems?: string[] }> {
	try {
		const timeout = AbortSignal.timeout(5000);
		const res = await fetch(configPath, {
			headers: { Accept: 'application/json' },
			cache: 'no-cache',
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout
		});

		if (res.status === 404) return { config: structuredClone(DEFAULT_CONFIG) };
		if (!res.ok) {
			return {
				config: structuredClone(DEFAULT_CONFIG),
				warning: `Failed to load ${configPath} (HTTP ${res.status}); using default configuration.`
			};
		}

		const raw = await res.text();
		const json: unknown = JSON.parse(raw);
		if (!json || typeof json !== 'object' || Array.isArray(json)) {
			return {
				config: structuredClone(DEFAULT_CONFIG),
				warning: `${configPath} must contain a JSON object; using default configuration.`
			};
		}
		const problems: string[] = [];
		return { config: parsePortalConfig(json, problems), raw, problems };
	} catch (err) {
		if (signal?.aborted) return { config: structuredClone(DEFAULT_CONFIG) };
		return {
			config: structuredClone(DEFAULT_CONFIG),
			warning: err instanceof SyntaxError
				? `Invalid JSON in ${configPath}; using default configuration.`
				: `Failed to load ${configPath}; using default configuration.`
		};
	}
}
