import * as assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
	buildServiceAttention,
	fetchAttentionFeed,
	fetchAttentionFeeds,
	isFeedOverdue,
	parseAttentionFeed,
	parseAttentionFeedTime,
	resolveAttentionUrls,
	sortAttention
} from '#lib/data/attention';
import type { AttentionItem, EndpointDetail, ServiceItem } from '#lib/types';

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe('parseAttentionFeed', () => {
	it('accepts an items object or a bare array and fills defaults', () => {
		const wrapped = parseAttentionFeed({
			items: [{ title: ' Review  requested ', url: 'https://example.test/pr/1', source: 'GitHub', severity: 'warning' }]
		});
		assert.deepEqual(wrapped, [
			{
				id: 'feed:https://example.test/pr/1',
				title: 'Review requested',
				severity: 'warning',
				url: 'https://example.test/pr/1',
				detail: undefined,
				source: 'GitHub',
				updatedAt: undefined
			}
		]);
		assert.equal(parseAttentionFeed([{ title: 'Bare' }])[0].severity, 'info');
	});

	it('drops entries without a title, unsafe URLs, invalid times and duplicate ids', () => {
		const items = parseAttentionFeed([
			null,
			'text',
			{ url: 'https://example.test' },
			{ title: 'Script', url: 'javascript:alert(1)', updatedAt: 'yesterday', severity: 'fatal' },
			{ id: 'a', title: 'First', updatedAt: '2026-11-16T10:00:00Z' },
			{ id: 'a', title: 'Second' }
		]);
		assert.deepEqual(
			items.map((i) => [i.id, i.title, i.url, i.updatedAt, i.severity]),
			[
				['feed:Script', 'Script', undefined, undefined, 'info'],
				['feed:a', 'First', undefined, '2026-11-16T10:00:00Z', 'info']
			]
		);
	});

	it('returns nothing for a non-feed payload and caps the list at 50 items', () => {
		for (const bad of [null, 42, 'x', {}, { items: 'none' }]) assert.deepEqual(parseAttentionFeed(bad), []);
		const many = Array.from({ length: 80 }, (_, i) => ({ title: `Item ${i}` }));
		assert.equal(parseAttentionFeed(many).length, 50);
	});

	it('shortens overlong text', () => {
		const [item] = parseAttentionFeed([{ title: 't'.repeat(500), detail: 'd'.repeat(500) }]);
		assert.equal(item.title.length, 200);
		assert.equal(item.detail?.length, 300);
	});
});

describe('fetchAttentionFeed', () => {
	it('returns parsed items, and null when the feed is unreachable or not JSON', async () => {
		globalThis.fetch = (async () => new Response(JSON.stringify({ items: [{ title: 'One' }] }))) as typeof fetch;
		const feed = await fetchAttentionFeed('/attention.json');
		assert.equal(feed?.items[0].title, 'One');
		assert.equal(feed?.updatedAt, undefined);

		globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
		assert.equal(await fetchAttentionFeed('/attention.json'), null);

		globalThis.fetch = (async () => new Response('<html>login</html>')) as typeof fetch;
		assert.equal(await fetchAttentionFeed('/attention.json'), null);

		globalThis.fetch = (async () => {
			throw new TypeError('network');
		}) as typeof fetch;
		assert.equal(await fetchAttentionFeed('/attention.json'), null);
	});
});

describe('fetchAttentionFeeds and resolveAttentionUrls', () => {
	it('deduplicates attentionUrl and attentionUrls in order', () => {
		assert.deepEqual(
			resolveAttentionUrls({
				attentionUrl: '/feed/attention.json',
				attentionUrls: ['/feed/attention.json', '/feed/envoi.json']
			}),
			['/feed/attention.json', '/feed/envoi.json']
		);
		assert.deepEqual(resolveAttentionUrls({}), []);
	});

	it('merges items across feeds, keeps the oldest updatedAt, and reports partial failure', async () => {
		globalThis.fetch = (async (input) => {
			const url = String(input);
			if (url === '/feed/a.json') {
				return Response.json({
					updatedAt: '2026-11-16T09:00:00Z',
					items: [{ id: 'a1', title: 'From A', severity: 'info' }]
				});
			}
			if (url === '/feed/b.json') {
				return Response.json({
					updatedAt: '2026-11-16T11:30:00Z',
					items: [
						{ id: 'a1', title: 'Duplicate' },
						{ id: 'b1', title: 'From B', severity: 'warning' }
					]
				});
			}
			return new Response('', { status: 503 });
		}) as typeof fetch;

		const merged = await fetchAttentionFeeds(['/feed/a.json', '/feed/b.json', '/feed/down.json']);
		assert.equal(merged.anySucceeded, true);
		assert.equal(merged.anyFailed, true);
		assert.equal(merged.updatedAt, '2026-11-16T09:00:00Z');
		assert.deepEqual(
			merged.items.map((i) => i.id),
			['feed:b1', 'feed:a1']
		);
	});

	it('sorts by severity across feeds before capping at 50 items', async () => {
		const fiftyInfo = Array.from({ length: 50 }, (_, i) => ({
			id: `info-${i}`,
			title: `Info ${i}`,
			severity: 'info'
		}));
		globalThis.fetch = (async (input) => {
			if (String(input) === '/feed/a.json') return Response.json({ items: fiftyInfo });
			return Response.json({
				items: [{ id: 'urgent', title: 'Write PR', severity: 'warning' }]
			});
		}) as typeof fetch;

		const merged = await fetchAttentionFeeds(['/feed/a.json', '/feed/b.json']);
		assert.equal(merged.items.length, 50);
		assert.equal(merged.items[0].id, 'feed:urgent');
	});
});

describe('the time a feed was written', () => {
	it('is its top-level updatedAt, when that is a valid time', async () => {
		assert.equal(parseAttentionFeedTime({ updatedAt: '2026-11-16T10:00:00Z', items: [] }), '2026-11-16T10:00:00Z');
		assert.equal(parseAttentionFeedTime({ updatedAt: 'yesterday', items: [] }), undefined);
		assert.equal(parseAttentionFeedTime({ updatedAt: 1763287200, items: [] }), undefined);
		assert.equal(parseAttentionFeedTime([{ title: 'Bare', updatedAt: '2026-11-16T10:00:00Z' }]), undefined);
		assert.equal(parseAttentionFeedTime(null), undefined);

		globalThis.fetch = (async () =>
			Response.json({ updatedAt: '2026-11-16T10:00:00Z', items: [{ title: 'One' }] })) as typeof fetch;
		assert.equal((await fetchAttentionFeed('/attention.json'))?.updatedAt, '2026-11-16T10:00:00Z');
	});
});

describe('isFeedOverdue', () => {
	it('is true only for a dated feed older than the configured age', () => {
		const now = new Date('2026-11-16T12:00:00Z');
		assert.equal(isFeedOverdue('2026-11-16T10:59:00Z', 60, now), true);
		assert.equal(isFeedOverdue('2026-11-16T11:01:00Z', 60, now), false);
		assert.equal(isFeedOverdue('2026-11-16T10:00:00Z', undefined, now), false);
		assert.equal(isFeedOverdue(undefined, 60, now), false);
	});
});

describe('buildServiceAttention', () => {
	const service = (id: string, name: string): ServiceItem => ({
		id, name, category: 'Apps', icon: '📦', description: '', url: `https://${id}.example.test`, host: 'core-pi', network: 'mesh'
	});

	it('lists only services whose latest probe failed', () => {
		const details: Record<string, EndpointDetail> = {
			paperless: {
				name: 'Paperless', status: 'down', history: [true, false], reason: 'connection refused',
				checkedAt: '2026-11-16T10:06:00Z', downSince: '2026-11-16T10:03:00Z'
			},
			grafana: { name: 'Grafana', status: 'healthy', history: [true] },
			old: { name: 'Old', status: 'down', history: [false], checkedAt: '2026-11-16T10:06:00Z' }
		};
		const items = buildServiceAttention(
			[service('paperless', 'Paperless'), service('grafana', 'Grafana'), service('old', 'Old'), service('unprobed', 'Unprobed')],
			details
		);
		assert.deepEqual(items, [
			{
				id: 'svc:paperless', title: 'Paperless is down', severity: 'critical',
				url: 'https://paperless.example.test', detail: 'connection refused', source: 'core-pi',
				updatedAt: '2026-11-16T10:03:00Z'
			},
			{
				id: 'svc:old', title: 'Old is down', severity: 'critical',
				url: 'https://old.example.test', detail: undefined, source: 'core-pi',
				updatedAt: '2026-11-16T10:06:00Z'
			}
		]);
	});
});

describe('sortAttention', () => {
	it('orders by severity, then newest first, with undated items last', () => {
		const item = (id: string, severity: AttentionItem['severity'], updatedAt?: string): AttentionItem => ({
			id, title: id, severity, updatedAt
		});
		const input = [
			item('info-old', 'info', '2026-11-01T00:00:00Z'),
			item('warn', 'warning'),
			item('crit-undated', 'critical'),
			item('info-new', 'info', '2026-11-16T00:00:00Z'),
			item('crit-new', 'critical', '2026-11-16T00:00:00Z')
		];
		assert.deepEqual(sortAttention(input).map((i) => i.id), ['crit-new', 'crit-undated', 'warn', 'info-new', 'info-old']);
		assert.equal(input[0].id, 'info-old');
	});
});
