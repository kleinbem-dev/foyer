import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execPath } from 'node:process';
import { afterEach, describe, it } from 'node:test';
import { loadPortalConfig, parsePortalConfig } from '#lib/config';

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

function problemsOf(raw: unknown): string[] {
	const problems: string[] = [];
	parsePortalConfig(raw, problems);
	return problems.sort();
}

describe('parsePortalConfig problems', () => {
	it('finds nothing in the shipped default and in the README example', () => {
		assert.deepEqual(problemsOf(JSON.parse(readFileSync('static/config.json', 'utf8'))), []);

		const example = /```json\n(\{\n\s+"title"[\s\S]*?)\n```/.exec(readFileSync('README.md', 'utf8'));
		assert.ok(example, 'README.md has a /config.json example');
		const raw = JSON.parse(example[1]);
		assert.deepEqual(problemsOf(raw), []);
		assert.equal(parsePortalConfig(raw).services.length, raw.services.length);
		assert.equal(parsePortalConfig(raw).attentionMaxAgeMinutes, 60);
	});

	it('names every dropped entry, bad value and unknown key by its path', () => {
		assert.deepEqual(
			problemsOf({
				gatusURL: 'https://status.example.test',
				title: 3,
				attentionUrl: 'javascript:alert(1)',
				searchUrlTemplate: 'ftp://search.example.test/%s',
				categoryOrder: 'Infrastructure',
				typeToSearch: 'yes',
				attentionMaxAgeMinutes: 0,
				hosts: [{ id: 'core' }, { id: 'core' }, { name: 'nameless' }],
				services: [
					{ id: 'a', name: 'A', url: 'javascript:alert(1)' },
					{ id: 'b', name: 'B', url: '/b', network: 'wan', tags: ['ok', 1], colour: 'red' },
					{ id: 'b', name: 'B again', url: '/b' },
					{ id: 'c', url: '/c' },
					'not an object'
				],
				weather: { latitude: 91, longitude: 0 },
				footerLinks: [{ label: 'status' }],
				links: [{ name: 'Docs', url: '/docs' }, { name: 'Docs again', url: '/docs' }]
			}),
			[
				'attentionMaxAgeMinutes: expected a number above 0',
				'attentionUrl: expected an http(s) URL or a /path',
				'categoryOrder: expected an array of strings',
				'footerLinks[0].url: is required',
				'gatusURL: unknown key',
				'hosts[1].id: duplicate of an earlier host "core"',
				'hosts[2].id: is required',
				'links[1]: duplicate of an earlier link (same id, or same url without an id)',
				'searchUrlTemplate: expected an http(s) URL with %s for the query',
				'services[0].url: expected an http(s) URL or a /path',
				'services[1].colour: unknown key',
				'services[1].network: expected "public", "mesh" or "lan"',
				'services[1].tags[1]: expected a non-empty string',
				'services[2].id: duplicate of an earlier service "b"',
				'services[3].name: is required',
				'services[4]: expected an object',
				'title: expected a string',
				'typeToSearch: expected true or false',
				'weather.latitude: expected a number from -90 to 90'
			]
		);
		assert.deepEqual(problemsOf([]), ['expected a JSON object']);
	});

	it('treats empty strings and null as unset, not as problems', () => {
		assert.deepEqual(
			problemsOf({
				subtitle: '',
				gatusUrl: null,
				hosts: [{ id: 'core', role: '', ip: null }],
				services: [{ id: 'a', name: 'A', url: '/a', description: '', tags: [] }]
			}),
			[]
		);
	});

	it('come back from loadPortalConfig next to the usable config', async () => {
		globalThis.fetch = (async () =>
			Response.json({ services: [{ id: 'a', name: 'A', url: '/a' }, { id: 'a', name: 'A', url: '/a' }] })) as typeof fetch;
		const loaded = await loadPortalConfig();
		assert.equal(loaded.warning, undefined);
		assert.equal(loaded.config.services.length, 1);
		assert.deepEqual(loaded.problems, ['services[1].id: duplicate of an earlier service "a"']);
	});
});

describe('foyer-check-config', () => {
	const run = (...files: string[]) =>
		spawnSync(execPath, ['--experimental-strip-types', 'tools/check-config.mjs', ...files], {
			encoding: 'utf8'
		});

	it('passes a clean file and fails with the problems of a bad or unreadable one', () => {
		const dir = mkdtempSync(join(tmpdir(), 'foyer-check-'));
		try {
			const ok = run('static/config.json');
			assert.equal(ok.status, 0, ok.stderr);
			assert.equal(ok.stdout, 'static/config.json: ok (0 services, 0 hosts)\n');

			const bad = join(dir, 'bad.json');
			writeFileSync(bad, JSON.stringify({ services: [{ id: 'a', name: 'A' }], gatusURL: '/' }));
			const failed = run('static/config.json', bad);
			assert.equal(failed.status, 1);
			assert.equal(failed.stderr, `${bad}: gatusURL: unknown key\n${bad}: services[0].url: is required\n`);

			const broken = join(dir, 'broken.json');
			writeFileSync(broken, '{broken');
			assert.equal(run(broken, bad).status, 2);
			assert.equal(run(join(dir, 'missing.json')).status, 2);
			assert.equal(run().status, 2);
			assert.equal(run('--help').status, 0);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
