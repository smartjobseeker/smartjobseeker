/**
 * Tests for the ability manifest.
 *
 * Two different promises, and they fail differently.
 *
 * The verbs half is generated, so what is worth asserting is that nothing falls
 * out of the generation: a capability that exists and is missing from this block
 * is precisely the confident no the block was written to stop.
 *
 * The app-areas half is written down, so what is worth asserting is that it
 * still describes the app. `resolves every path` is the whole anti-rot
 * mechanism for it — without that, a renamed route turns this block from an
 * answer into a wrong answer, silently, on every turn.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ACTED_ON_AREAS, formatAbilityManifest, APP_AREAS } from '../ability-manifest';
import { CAPABILITIES, type Capability } from '../capabilities';
import { PROFILE_CAPABILITY_NAMES } from '../profile-capabilities';
import { TEXT_CAPABILITY_NAMES, isTextCapability } from '../text-version-capabilities';
import { TEXT_COMMIT_CAPABILITY_NAMES, isTextCommitCapability } from '../text-commit-capabilities';
import { TEXT_CREATE_CAPABILITY_NAMES, isTextCreateCapability } from '../text-create-capabilities';
import { REORDER_CAPABILITY_NAMES, isReorderCapability } from '../reorder-capabilities';
import { isDeleteCapability } from '../delete-capabilities';
import { TAG_CAPABILITY_NAMES, isTagCapability } from '../tag-capabilities';
import { isVersionCapability } from '../version-capabilities';
import {
	PROJECT_IMAGE_CAPABILITY_NAMES,
	isProjectImageCapability
} from '../project-image-capabilities';
import {
	RELATED_LINK_CAPABILITY_NAMES,
	isRelatedLinkCapability
} from '../related-link-capabilities';
import { PEOPLE_CAPABILITY_NAMES, isPeopleCapability } from '../people-capabilities';
import { IMPORT_TASK_CAPABILITY_NAMES, isImportTaskCapability } from '../import-task-capabilities';
import { PROFILE_RESOURCES, PROFILE_RESOURCE_NAMES } from '#lib/server/profile/resources.ts';

const TEXT = formatAbilityManifest();

/**
 * Every route path the app serves, mapped to the directory that serves it.
 *
 * `(group)` segments organize files without appearing in the URL, and
 * `PROFILE_RESOURCES` normalizes its paths the same way — /profile/skills is
 * really /profile/(data)/skills on disk.
 */
function routeDirs(): Map<string, string> {
	const root = fileURLToPath(new URL('../../../../routes/', import.meta.url));
	const paths = new Map<string, string>();

	const walk = (dir: string, route: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isDirectory() || entry.name === 'node_modules') continue;
			const segment = entry.name.startsWith('(') ? '' : `/${entry.name}`;
			const next = `${dir}/${entry.name}`;
			if (segment) paths.set(route + segment, next);
			walk(next, route + segment);
		}
	};

	walk(root, '');
	return paths;
}

/**
 * The one listed path with no page of its own.
 *
 * /guide redirects to its first section, which is an index doing its job.
 * Everything else in the list has to render something, because a redirect is
 * how a dead area stays in the list: /jobs/matching sat here for one draft of
 * this file, 301'd to /jobs/import, and described a page that no longer exists.
 */
const REDIRECT_INDEXES = new Set(['/guide']);

/** Every page either list names: the whole map of the app that read_guide returns. */
const ALL_AREAS = [...ACTED_ON_AREAS, ...APP_AREAS];

/**
 * The sidebar's links, read from its source: the menu is a constant inside a
 * component, and a test of what it lists should not need to render it. The
 * admin menu is left out, since only an admin has those pages.
 */
function sidebarLinks(): { label: string; href: string }[] {
	const file = fileURLToPath(
		new URL('../../../../routes/(app)/components/Sidebar.svelte', import.meta.url)
	);
	const source = readFileSync(file, 'utf8');
	const start = source.indexOf('const baseMenuItems');
	const end = source.indexOf('const adminMenuItems');
	expect(start, 'baseMenuItems moved').toBeGreaterThan(-1);
	expect(end, 'adminMenuItems moved').toBeGreaterThan(start);
	return source
		.slice(start, end)
		.split(/\blabel: '/)
		.slice(1)
		.map((item) => ({
			label: item.slice(0, item.indexOf("'")),
			href: /\bhref: '([^']+)'/.exec(item)?.[1] ?? ''
		}));
}

/** The headings the sidebar folds its links under. Their own links go to the first page below. */
const SIDEBAR_HEADINGS = new Set(['Job Search', 'Applying', 'Profile', 'Data & Settings']);

describe('formatAbilityManifest', () => {
	it('names every change that can ever be proposed', () => {
		// Grouped and generated, so this is really a test that the grouping is
		// total: a capability `ENTITY_TARGETING` has never heard of still has to
		// come out somewhere.
		const generated = new Set<string>(PROFILE_CAPABILITY_NAMES);
		for (const capability of Object.keys(CAPABILITIES) as Capability[]) {
			if (generated.has(capability) || isTextCapability(capability)) continue;
			if (isTextCommitCapability(capability) || isReorderCapability(capability)) continue;
			if (isDeleteCapability(capability)) continue;
			if (isTextCreateCapability(capability)) continue;
			if (isTagCapability(capability) || isVersionCapability(capability)) continue;
			if (isProjectImageCapability(capability)) continue;
			if (isRelatedLinkCapability(capability)) continue;
			if (isPeopleCapability(capability)) continue;
			if (isImportTaskCapability(capability)) continue;
			if (capability === 'add_jobs') continue;
			expect(TEXT, capability).toContain(CAPABILITIES[capability].title);
		}
	});

	it('leaves out the verbs the assistant cannot reach', () => {
		// The one exception to the rule above, and it is the same rule read
		// carefully: this block is what the ASSISTANT can propose. The text-version
		// verbs resolve from no page — a letter, a story and a cheat sheet each
		// have a conversational editor of their own, which is where this happens in
		// the app — so listing them would promise a verb the chat can never offer.
		// A version of one that DOES resolve from a page has to be added here on
		// purpose rather than by inheriting this exclusion.
		for (const capability of [...TEXT_CAPABILITY_NAMES, ...TEXT_COMMIT_CAPABILITY_NAMES]) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// The creates too, which this block listed for two months: they resolve
		// against an application or the profile, so the grouping put "Start a new
		// letter" on an application's page, and no route has ever granted one.
		// See text-create-capabilities.ts.
		for (const capability of TEXT_CREATE_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// add_jobs: MCP only. In the app, the Add Jobs page shows what was read
		// before anything is written. See add-jobs-capability.ts.
		expect(TEXT).not.toContain(CAPABILITIES.add_jobs.title);

		// The reorder verbs the same way, and more strictly: they exist only on the
		// MCP server, because in the app a person drags. See reorder-capabilities.ts.
		for (const capability of REORDER_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// And a project's picture verbs, for the same reason: in the app they are
		// a drag or a button on the project's page. See project-image-capabilities.ts.
		for (const capability of PROJECT_IMAGE_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// And an entry's related links: in the app they are a card on its page.
		// See related-link-capabilities.ts.
		for (const capability of RELATED_LINK_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// And the people on an application: a card on its page.
		// See people-capabilities.ts.
		for (const capability of PEOPLE_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// And the import tasks: the task form and the task's page.
		// See import-task-capabilities.ts.
		for (const capability of IMPORT_TASK_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// And the tag verbs, for the same reason: on the page a tag is a click.
		// See tag-capabilities.ts.
		for (const capability of TAG_CAPABILITY_NAMES) {
			expect(TEXT, capability).not.toContain(CAPABILITIES[capability].title);
		}

		// And the pages themselves are still named, which is the answer a person
		// asking "can it rewrite my cover letter" should get.
		expect(TEXT).toContain('/profile/cheat-sheets');
	});

	it('says where each one becomes possible', () => {
		expect(TEXT).toContain("On a job's own page");
		expect(TEXT).toContain("On an application's own page");
		expect(TEXT).toContain('On each profile page listed above');
	});

	it('does not promise edits on a job that was scraped', () => {
		// The over-promise this block invites: a list of titles reads as a list of
		// permissions, and `canEditJob` says no for every posting the user did not
		// enter themselves. "Yes I can" followed by "actually I can't" is worse
		// than the silence this replaces.
		expect(TEXT).toContain('entered by hand');
		expect(TEXT).toContain('read-only');
	});

	it('offers hiding and unhiding only where they write something', () => {
		const hideable = PROFILE_RESOURCE_NAMES.filter((name) =>
			PROFILE_CAPABILITY_NAMES.includes(`hide_${name}` as never)
		);
		// The two verbs come as a pair: a section that can be hidden from can be
		// shown on again, and no other can.
		const showable = PROFILE_RESOURCE_NAMES.filter((name) =>
			PROFILE_CAPABILITY_NAMES.includes(`show_${name}` as never)
		);
		expect(showable).toEqual(hideable);
		const sentence = TEXT.split('\n').find((line) => line.includes('Hiding or unhiding')) ?? '';

		expect(sentence).not.toBe('');
		for (const name of PROFILE_RESOURCE_NAMES) {
			const title = PROFILE_RESOURCES[name].title;
			// Titles that are a prefix of another section's would match either way;
			// none are today, and this asserts the mapping rather than the wording.
			if (hideable.includes(name)) expect(sentence, name).toContain(title);
			else expect(sentence, name).not.toContain(title);
		}
	});

	it('is not read as permission to propose anything here', () => {
		// Same failure the profile manifest guards against, one level up: without
		// this, the model proposes an edit the page cannot carry, it is dropped,
		// and the reply has already promised it.
		expect(TEXT).toContain('Changes you can propose');
		expect(TEXT).toContain('*anywhere*');
	});

	it('tells the model to name the page instead of refusing', () => {
		expect(TEXT).toContain('Name the page');
	});

	it('resolves every app-area path against the real routes', () => {
		// The anti-rot mechanism for the half that has no registry. A renamed or
		// deleted page fails here rather than sending the user to a 404 — which
		// this block would otherwise keep doing, confidently, on every turn.
		const routes = routeDirs();
		for (const area of ALL_AREAS) {
			expect([...routes.keys()], `${area.name} → ${area.path}`).toContain(area.path);
		}
	});

	it('points at pages that render something', () => {
		// Existing is not enough: a legacy path that only redirects still passes
		// the check above while describing somewhere else entirely.
		const routes = routeDirs();
		for (const area of ALL_AREAS) {
			if (REDIRECT_INDEXES.has(area.path)) continue;
			const dir = routes.get(area.path);
			expect(dir, area.path).toBeDefined();
			expect(existsSync(`${dir}/+page.svelte`), `${area.path} has no page of its own`).toBe(true);
		}
	});

	it('names each area the way the app names it', () => {
		for (const area of APP_AREAS) expect(TEXT, area.name).toContain(`${area.name} (${area.path})`);
	});

	it('names every page the sidebar links to, as the sidebar labels it', () => {
		// The other half of the anti-rot: the paths above catch a page that went
		// away, this one a page that was added. Eight had been by 2026-12-23, and
		// asked where their portfolio site was, the assistant had never heard of it.
		const links = sidebarLinks().filter((link) => !SIDEBAR_HEADINGS.has(link.label));
		expect(links.length).toBeGreaterThan(15);
		const named = new Map(ALL_AREAS.map((area) => [area.path, area.name]));
		for (const { label, href } of links) expect(named.get(href), href).toBe(label);
	});

	it('names no page twice', () => {
		const names = ALL_AREAS.map((area) => area.name);
		expect(new Set(names).size).toBe(names.length);
	});

	it('says where to ask when it does not know', () => {
		expect(TEXT).toContain('Never guess how the app itself works');
		expect(TEXT).toContain('Send Feedback (/feedback)');
	});

	it('stays small enough to be unconditional', () => {
		// It ships on every turn on every page, like the two manifests it sits
		// beside — and unlike them it is the same characters for every user, so
		// the whole of its cost is this number. Twelve areas at ~90 characters,
		// six capability lines, and two short frames. Raised from 2,800 for the
		// fifth, the standing directives, which measured 2,892 with it, to 2,910
		// when certificates joined the sections that can be hidden (that list is
		// generated from HIDEABLE_RESOURCES, and measured 2,908), and to 3,040 for
		// the sixth, Basic Info's texts, which measured 3,035. Its "not their name
		// or contact details" is 35 of those: without it a request to change an
		// email address is answered with a page to go and ask on. Raised to 3,050
		// when role projects joined the hideable sections, at 3,049. Raised to
		// 3,110 when stories moved to the profile and became an area of their own
		// beside the cheat sheets, at 3,107. Raised to 4,150 on 2026-12-23, at
		// 4,143: eleven pages it had never named, Send Feedback among them, and
		// the rule to say what it does not know about the app. Raised to 4,210 the
		// same day, at 4,204, for writing a letter or an answer on its own page.
		expect(TEXT.length).toBeLessThanOrEqual(4210);
	});
});
