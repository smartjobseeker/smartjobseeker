/**
 * read_guide: the guide and the map of the app, as both assistants read them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Answers with the default from the start: config.ts reads it while importing.
const getEnv = vi.hoisted(() => vi.fn((_key: string, fallback: string) => fallback));
vi.mock('#lib/tools/get-env.ts', () => ({ getEnv }));

import { guideSections } from '#lib/guide/index.ts';
import { GUIDE_SLUGS, withJobPicks } from '#lib/guide/sections.ts';
import { ACTED_ON_AREAS, APP_AREAS } from '#lib/server/ai-chat/ability-manifest.ts';
import { CHAT_SLICE_CHARS } from '#lib/server/ai-chat/agent/tools.ts';
import { AGENT_GUIDE_SLUGS, AGENT_GUIDES, JOB_SEARCH_SETUP } from '../agent-guides';
import { readGuide } from '../call/read-guide';
import type { ReadActor } from '../call/result';
import { instructionsFor } from '../tools/instructions';
import { chatReadTools, toolsFor } from '../tools';

const CHAT = { profileId: 12, scope: 'propose', readScope: 'documents' } as const;
const MCP = { ...CHAT, listing: 'generic' } as const;
const READ_KEY = { ...MCP, scope: 'read' } as const;

function envIs(values: Record<string, string>) {
	getEnv.mockImplementation((key: string, fallback: string) => values[key] ?? fallback);
}
beforeEach(() => vi.stubEnv('SJS_CORPUS_PICKS', ''));
afterEach(() => {
	envIs({});
	vi.unstubAllEnvs();
});

const read = async (args: Record<string, unknown>, actor: ReadActor = CHAT) => {
	const result = await readGuide(args, actor);
	return { text: result.content[0].text, isError: !!result.isError };
};

describe('read_guide', () => {
	it('lists every section and every page of the app', async () => {
		const { text } = await read({});
		for (const slug of GUIDE_SLUGS) expect(text, slug).toContain(`- ${slug}: `);
		for (const area of [...ACTED_ON_AREAS, ...APP_AREAS]) {
			expect(text, area.name).toContain(`${area.name} (${area.path})`);
		}
		// The headings are what a question is matched to a section by.
		expect(text).toContain("Why isn't my device connecting?");
	});

	it('returns a section as the guide has it', async () => {
		for (const section of guideSections) {
			const { text, isError } = await read({ section: section.slug });
			expect(isError, section.slug).toBe(false);
			expect(text, section.slug).toContain(withJobPicks(section.markdown, false).trim());
		}
	});

	it('fits one chat read, so no answer is cut', async () => {
		// The chat cuts a whole read at its slice (executor.ts), and the end of the
		// list is where Send Feedback is.
		envIs({ SJS_SUPPORT_ADDRESS: 'support@example.com' });
		for (const section of [undefined, ...GUIDE_SLUGS]) {
			const { text } = await read({ section });
			expect(text.length, section ?? 'the list').toBeLessThanOrEqual(CHAT_SLICE_CHARS);
		}
	});

	it('gives an outside client addresses it can open, and the chat the app’s own', async () => {
		envIs({ SJS_APP_URL_HOST: 'https://jobs.example.com/' });
		const outside = await read({ section: 'devices' }, MCP);
		expect(outside.text).toContain('](https://jobs.example.com/jobs/import/devices)');
		expect(outside.text).not.toMatch(/\]\(\//);
		expect((await read({}, MCP)).text).toContain('(https://jobs.example.com/feedback)');

		expect((await read({ section: 'devices' })).text).toContain('](/jobs/import/devices)');
	});

	it('gives the support address where there is one, and none where there is not', async () => {
		expect((await read({ section: 'getting-help' })).text).not.toContain('By email');
		envIs({ SJS_SUPPORT_ADDRESS: 'support@example.com' });
		expect((await read({ section: 'getting-help' })).text).toContain('mailto:support@example.com');
		expect((await read({ section: 'faq' })).text).not.toContain('support@example.com');
	});

	it('explains the daily jobs only on a server that finds them', async () => {
		const about = 'Find new jobs for me every day';
		const everything = async () =>
			[
				await read({}),
				await read({ section: 'matching' }),
				await read({ section: 'usage' }),
				await read({ section: JOB_SEARCH_SETUP }, MCP)
			].map(({ text }) => text);

		vi.stubEnv('SJS_CORPUS_PICKS', '');
		const off = (await everything()).join('\n');
		expect(off).not.toContain(about);
		expect(off).not.toContain('Jobs found for you');
		expect(off).not.toContain('already reach them');

		vi.stubEnv('SJS_CORPUS_PICKS', 'on');
		const [list, matching, usage, setup] = await everything();
		expect(list).toContain('Jobs found for you');
		expect(matching).toContain(about);
		expect(usage).toContain(about);
		expect(setup).toContain('already reach them');
		for (const text of [off, list, matching, usage, setup]) expect(text).not.toContain('<!--');
	});

	it('names the sections when asked for one that does not exist', async () => {
		const { text, isError } = await read({ section: 'billing' });
		expect(isError).toBe(true);
		expect(text).toContain('usage');
	});
});

describe('the guides for an outside agent', () => {
	const offered = (tools: { name: string; inputSchema: unknown }[]) =>
		(
			tools.find((tool) => tool.name === 'read_guide')!.inputSchema as {
				properties: { section: { enum: string[] } };
			}
		).properties.section.enum;

	it('are offered and read by a key that can change things', async () => {
		envIs({ SJS_APP_URL_HOST: 'https://jobs.example.com' });
		for (const scope of ['propose', 'write'] as const) {
			expect(offered(await toolsFor(scope))).toContain(JOB_SEARCH_SETUP);
			expect(instructionsFor('documents', scope)).toContain(`"${JOB_SEARCH_SETUP}"`);
			const actor = { ...MCP, scope };
			expect((await read({}, actor)).text).toContain(`- ${JOB_SEARCH_SETUP}: `);
			const { text, isError } = await read({ section: JOB_SEARCH_SETUP }, actor);
			expect(isError).toBe(false);
			expect(text).toContain('](https://jobs.example.com/jobs/import/tasks)');
			expect(text).not.toMatch(/\]\(\//);
		}
	});

	it('are neither named to nor read by a read key or the chat, which have no such tools', async () => {
		expect(offered(await toolsFor('read'))).not.toContain(JOB_SEARCH_SETUP);
		expect(offered(chatReadTools(CHAT_SLICE_CHARS))).not.toContain(JOB_SEARCH_SETUP);
		expect(instructionsFor('documents', 'read')).not.toContain(JOB_SEARCH_SETUP);
		for (const actor of [CHAT, READ_KEY]) {
			expect((await read({}, actor)).text).not.toContain(JOB_SEARCH_SETUP);
			const { text, isError } = await read({ section: JOB_SEARCH_SETUP }, actor);
			expect(isError).toBe(true);
			expect(text).not.toContain(`usage, ${JOB_SEARCH_SETUP}`);
		}
	});

	it('take no slug of a section, and name only tools the list has', async () => {
		const tools = new Set((await toolsFor('write')).map((tool) => tool.name));
		for (const slug of AGENT_GUIDE_SLUGS) {
			expect(GUIDE_SLUGS).not.toContain(slug);
			const named = AGENT_GUIDES[slug].markdown.match(
				/\b(?:add|edit|list|read|set|start|delete|request)_[a-z_]+/g
			)!;
			expect(named.length).toBeGreaterThan(5);
			for (const name of named) expect([...tools], name).toContain(name);
		}
	});

	it('asks before it makes, and runs once before a schedule', () => {
		const { markdown } = AGENT_GUIDES[JOB_SEARCH_SETUP];
		const order = [
			'list_devices',
			'set_up_browser',
			'add_import_task',
			'run_now true',
			'every_days'
		];
		const at = order.map((word) => markdown.indexOf(word));
		expect(at).not.toContain(-1);
		expect(at).toEqual([...at].sort((a, b) => a - b));
	});
});

describe('the guide itself', () => {
	it('links only to pages that exist', () => {
		const root = fileURLToPath(new URL('../../../../routes/', import.meta.url));
		const paths = new Set<string>();
		const walk = (dir: string, route: string) => {
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				if (!entry.isDirectory()) continue;
				const next = entry.name.startsWith('(') ? route : `${route}/${entry.name}`;
				const page = ['+page.svelte', '+page.ts', '+page.server.ts', '+server.ts'];
				if (page.some((file) => existsSync(`${dir}/${entry.name}/${file}`))) paths.add(next);
				walk(`${dir}/${entry.name}`, next);
			}
		};
		walk(root, '');
		for (const slug of GUIDE_SLUGS) paths.add(`/guide/${slug}`);

		const forAgents = AGENT_GUIDE_SLUGS.map((slug) => ({ slug, ...AGENT_GUIDES[slug] }));
		for (const { slug, markdown } of [...guideSections, ...forAgents]) {
			for (const [, path] of markdown.matchAll(/\]\((\/[^)#?\s]*)/g)) {
				expect([...paths], `${slug} links ${path}`).toContain(path);
			}
		}
	});
});
