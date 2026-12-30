import { isSafePortalUrl } from '../config';
import type { AttentionFeed, AttentionItem, AttentionSeverity, EndpointDetail, PortalConfig, ServiceItem } from '../types';
import { resolveDetail } from './gatus';

const MAX_FEED_ITEMS = 50;
const SEVERITY_RANK: Record<AttentionSeverity, number> = { critical: 0, warning: 1, info: 2 };

function text(value: unknown, maxLength: number): string | undefined {
	if (typeof value !== 'string') return undefined;
	const clean = value.replace(/\s+/g, ' ').trim();
	if (!clean) return undefined;
	return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean;
}

function isSeverity(value: unknown): value is AttentionSeverity {
	return value === 'critical' || value === 'warning' || value === 'info';
}

/**
 * Validates an untrusted attention feed: `{ "items": [...] }` or a bare array of items.
 * Entries without a title are dropped, unsafe URLs are removed, and ids are made unique.
 */
export function parseAttentionFeed(raw: unknown): AttentionItem[] {
	const list = Array.isArray(raw)
		? raw
		: raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
			? (raw as { items: unknown[] }).items
			: [];

	const seen = new Set<string>();
	const items: AttentionItem[] = [];
	for (const entry of list) {
		if (items.length >= MAX_FEED_ITEMS) break;
		if (!entry || typeof entry !== 'object') continue;
		const obj = entry as Record<string, unknown>;
		const title = text(obj.title, 200);
		if (!title) continue;
		const rawUrl = typeof obj.url === 'string' ? obj.url.trim() : '';
		const safeUrl = rawUrl && rawUrl.length <= 2000 && isSafePortalUrl(rawUrl) ? rawUrl : undefined;
		const id = `feed:${text(obj.id, 200) ?? safeUrl ?? title}`;
		if (seen.has(id)) continue;
		seen.add(id);
		const updatedAt = text(obj.updatedAt, 40);
		items.push({
			id,
			title,
			severity: isSeverity(obj.severity) ? obj.severity : 'info',
			url: safeUrl,
			detail: text(obj.detail, 300),
			source: text(obj.source, 40),
			updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : undefined
		});
	}
	return items;
}

/** The feed's own top-level `updatedAt`: when its generator last wrote it. */
export function parseAttentionFeedTime(raw: unknown): string | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
	const updatedAt = text((raw as { updatedAt?: unknown }).updatedAt, 40);
	return updatedAt && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : undefined;
}

/** Whether a feed written at `updatedAt` is older than its generator's interval allows. */
export function isFeedOverdue(updatedAt: string | undefined, maxAgeMinutes: number | undefined, now: Date): boolean {
	if (!updatedAt || !maxAgeMinutes) return false;
	return now.getTime() - Date.parse(updatedAt) > maxAgeMinutes * 60_000;
}

/** Returns null when the feed is unreachable or not JSON, so callers can keep the last known items. */
export async function fetchAttentionFeed(url: string, signal?: AbortSignal): Promise<AttentionFeed | null> {
	try {
		const timeout = AbortSignal.timeout(5000);
		const res = await fetch(url, {
			headers: { Accept: 'application/json' },
			cache: 'no-cache',
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout
		});
		if (!res.ok) return null;
		const raw: unknown = await res.json();
		return { items: parseAttentionFeed(raw), updatedAt: parseAttentionFeedTime(raw) };
	} catch {
		return null;
	}
}

/** Deduplicated list of configured attention feed URLs (`attentionUrl` followed by `attentionUrls`). */
export function resolveAttentionUrls(
	config: Pick<PortalConfig, 'attentionUrl' | 'attentionUrls'>
): string[] {
	const seen = new Set<string>();
	const urls: string[] = [];
	for (const candidate of [config.attentionUrl, ...(config.attentionUrls ?? [])]) {
		if (!candidate || seen.has(candidate)) continue;
		seen.add(candidate);
		urls.push(candidate);
	}
	return urls;
}

export interface MultiAttentionResult {
	items: AttentionItem[];
	/** Oldest `updatedAt` among feeds that reported one, so a fresh feed cannot hide a stale timer. */
	updatedAt?: string;
	anySucceeded: boolean;
	anyFailed: boolean;
}

/** Fetches multiple attention feeds concurrently, deduplicating items by id and keeping the oldest feed timestamp. */
export async function fetchAttentionFeeds(
	urls: readonly string[],
	signal?: AbortSignal
): Promise<MultiAttentionResult> {
	const results = await Promise.all(urls.map((url) => fetchAttentionFeed(url, signal)));
	const seen = new Set<string>();
	const items: AttentionItem[] = [];
	let oldestTime = Number.POSITIVE_INFINITY;
	let oldestUpdatedAt: string | undefined;
	let anySucceeded = false;
	let anyFailed = false;

	for (const feed of results) {
		if (!feed) {
			anyFailed = true;
			continue;
		}
		anySucceeded = true;
		if (feed.updatedAt) {
			const ts = Date.parse(feed.updatedAt);
			if (Number.isFinite(ts) && ts < oldestTime) {
				oldestTime = ts;
				oldestUpdatedAt = feed.updatedAt;
			}
		}
		for (const item of feed.items) {
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			items.push(item);
		}
	}

	return {
		items: sortAttention(items).slice(0, MAX_FEED_ITEMS),
		updatedAt: oldestUpdatedAt,
		anySucceeded,
		anyFailed
	};
}

/** One critical item per service whose latest probe failed. */
export function buildServiceAttention(
	services: ServiceItem[],
	details: Record<string, EndpointDetail>
): AttentionItem[] {
	const items: AttentionItem[] = [];
	for (const service of services) {
		const detail = resolveDetail(service, details);
		if (detail?.status !== 'down') continue;
		items.push({
			id: `svc:${service.id}`,
			title: `${service.name} is down`,
			severity: 'critical',
			url: service.url,
			detail: detail.reason,
			source: service.host,
			updatedAt: detail.downSince ?? detail.checkedAt
		});
	}
	return items;
}

/** Most severe first, then most recent first; items without a time go last within their severity. */
export function sortAttention(items: AttentionItem[]): AttentionItem[] {
	const time = (item: AttentionItem) => (item.updatedAt ? Date.parse(item.updatedAt) : Number.NEGATIVE_INFINITY);
	return [...items].sort(
		(a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || time(b) - time(a)
	);
}
