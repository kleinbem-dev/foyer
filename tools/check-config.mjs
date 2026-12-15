// foyer-check-config: runs Foyer's own /config.json parser over files and lists what the page
// would ignore. Exit status 1 when a file has problems, 2 when one cannot be read as JSON.
import { readFileSync } from 'node:fs';
import { parsePortalConfig } from '../src/lib/config.ts';

const files = process.argv.slice(2);
const help = files.includes('--help') || files.includes('-h');
if (help || files.length === 0) console.error('usage: foyer-check-config <config.json>...');

let status = help ? 0 : files.length === 0 ? 2 : 0;
for (const file of help ? [] : files) {
	let raw;
	try {
		raw = JSON.parse(readFileSync(file, 'utf8'));
	} catch (err) {
		console.error(`${file}: ${err instanceof Error ? err.message : err}`);
		status = 2;
		continue;
	}
	const problems = [];
	const config = parsePortalConfig(raw, problems);
	for (const problem of problems) console.error(`${file}: ${problem}`);
	if (problems.length > 0) status = Math.max(status, 1);
	else console.log(`${file}: ok (${config.services.length} services, ${config.hosts.length} hosts)`);
}
// Not process.exit(): a long list of problems on a slow pipe must be written out first.
process.exitCode = status;
