import { describe, expect, it } from 'vitest';
import { markdownDiff } from '../markdown-diff';

const ADDED = /<span class="[^"]*emerald[^"]*">([^<]*)<\/span>/g;
const REMOVED = /<span class="[^"]*line-through[^"]*">([^<]*)<\/span>/g;

const added = (html: string) => [...html.matchAll(ADDED)].map((m) => m[1]);
const removed = (html: string) => [...html.matchAll(REMOVED)].map((m) => m[1]);

describe('markdownDiff', () => {
	it('renders unchanged text as plain markdown, with nothing marked', () => {
		const { html, marked } = markdownDiff('Hello **world**', 'Hello **world**');
		expect(html).toBe('<p>Hello <strong>world</strong></p>\n');
		expect(marked).toBe(false);
	});

	it('marks added and removed words inside the formatted text', () => {
		const { html, marked } = markdownDiff('I am a good fit.', 'I am a strong fit.');
		expect(marked).toBe(true);
		expect(added(html)).toEqual(['strong']);
		expect(removed(html)).toEqual(['good']);
		expect(html).not.toMatch(/[\uE000-\uE003]/);
	});

	it('keeps a mark inside bold well nested instead of straddling the tag', () => {
		const { html } = markdownDiff('I have **five years** of it.', 'I have **six years** of it.');
		expect(html).toContain('<strong>');
		// Each span opens and closes inside the same text run.
		expect(html).not.toMatch(/<span[^>]*>[^<]*<\/?strong>/);
		expect(html).toMatch(/<strong><span[^>]*>six<\/span> years<\/strong>/);
		// Struck as plain text: its asterisks neither print nor pair with the new ones.
		expect(removed(html)).toEqual(['five']);
		expect(html).not.toContain('*');
	});

	it('renders an added bold sentence as bold, punctuation before its closing marker', () => {
		const { html } = markdownDiff('One. Two.', 'One. **Three is new.** Two.');
		expect(html).toMatch(/<strong>.*Three.*new\.<\/span><\/strong>/);
		expect(html).not.toContain('*');
		// One highlight for the sentence, not one per word.
		expect(added(html)).toEqual(['Three is new.']);
	});

	it('marks a change that runs from inside bold to outside it as two spans', () => {
		const { html } = markdownDiff('Old **bold words** here', 'New text here');
		expect(html).not.toMatch(/<span[^>]*>[^<]*<\/?strong>/);
		expect(removed(html).join(' ')).toContain('bold');
	});

	it('renders a list the new text added as a list, its words marked', () => {
		const { html } = markdownDiff('Skills:\n\n- React', 'Skills:\n\n- React\n- TypeScript');
		expect(html.match(/<li>/g)).toHaveLength(2);
		expect(added(html)).toEqual(['TypeScript']);
		// The marker itself stays structure, not a highlighted dash.
		expect(added(html)).not.toContain('-');
	});

	it('shows a removed list item struck rather than as a live list item', () => {
		const { html } = markdownDiff('- React\n- Vue\n- Svelte', '- React\n- Svelte');
		expect(removed(html).join(' ')).toContain('Vue');
	});

	it('renders a heading the new text added as a heading', () => {
		const { html } = markdownDiff('Dear team,', '## Cover letter\n\nDear team,');
		expect(html).toContain('<h2>');
		expect(added(html).join(' ')).toContain('Cover');
	});

	it('keeps the new link whole when its address changed', () => {
		const { html } = markdownDiff(
			'See [my site](https://a.example).',
			'See [my site](https://b.example).'
		);
		expect(html).toContain('href="https://b.example"');
		expect(html).not.toContain('a.example');
		expect(html).not.toContain('](');
		expect(html).not.toMatch(/[\uE000-\uE003]/);
	});

	it.each([
		['[x]( ', '[x]( javascript:alert(1) )'],
		['[x][1]\n\n[1]:', '[x][1]\n\n[1]: javascript:alert(1)']
	])('makes no link of a script address that is new (SEC-094)', (before, after) => {
		const { html } = markdownDiff(before, after);
		expect(html).not.toContain('<a');
	});

	it('keeps a link whose address is new', () => {
		expect(markdownDiff('[x]( ', '[x]( https://example.com )').html).toContain(
			'href="https://example.com"'
		);
	});

	it('keeps a line break inside a paragraph, as the version itself shows it', () => {
		const { html } = markdownDiff('Kind regards,\nAlex', 'Best regards,\nAlex');
		expect(html).toMatch(/regards,<br>Alex/);
	});

	it('reports a change in line breaks alone as nothing marked', () => {
		const { marked } = markdownDiff('One. Two.', 'One.\n\nTwo.');
		expect(marked).toBe(false);
	});

	it('still escapes raw HTML in either text', () => {
		const { html } = markdownDiff('Hi', 'Hi <script>alert(1)</script>');
		expect(html).not.toContain('<script>');
	});

	it('ignores fence characters already in the text', () => {
		const { html } = markdownDiff('a\uE000b', 'a\uE000b c');
		expect(html).not.toMatch(/[\uE000-\uE003]/);
		expect(added(html)).toEqual(['c']);
	});

	describe('a table', () => {
		/** Every row as its cells, with what was added in [+ +] and what was removed in [- -]. */
		const rowsOf = (html: string) =>
			[...html.matchAll(/<tr>(.*?)<\/tr>/gs)].map(([, row]) =>
				[...row.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/gs)]
					.map(([, cell]) => cell.replace(ADDED, '[+$1+]').replace(REMOVED, '[-$1-]').trim())
					.join(' | ')
					.replace(/ {2,}/g, ' ')
			);
		const table = (...rows: string[]) => `Hi\n\n${rows.join('\n')}\n\nBye`;
		const HEAD = ['| Skill | Years |', '| --- | ---: |'];
		const OLD = table(...HEAD, '| Go | 2 |', '| Kafka | 1 |');

		it('has only its changed words marked, whatever its pipes are lined up to', () => {
			const { html } = markdownDiff(
				OLD,
				table('| Skill | Years |', '| ----- | ----: |', '| Go    | 3     |', '| Kafka | 1     |')
			);
			expect(rowsOf(html)).toEqual(['Skill | Years', 'Go | [-2-] [+3+]', 'Kafka | 1']);
			expect(html).toMatch(/<p>Hi<\/p>\s*<table>[^]*<\/table>\s*<p>Bye<\/p>/);
		});

		it.each([
			['lined up', table('| Skill | Years |', '|:--|--:|', '| Go    | 2 |', 'Kafka | 1')],
			['aligned', table('| Skill | Years |', '| :---: | --- |', '| Go | 2 |', '| Kafka | 1 |')]
		])('has nothing marked when it is only %s another way', (_, after) => {
			const { html, marked } = markdownDiff(OLD, after);
			expect(marked).toBe(false);
			expect(rowsOf(html)).toEqual(['Skill | Years', 'Go | 2', 'Kafka | 1']);
		});

		it.each<[string, string, string[]]>([
			[
				'a new row',
				table(...HEAD, '| Go | 2 |', '| Kafka | 1 |', '| Redis | 4 |'),
				['Skill | Years', 'Go | 2', 'Kafka | 1', '[+Redis+] | [+4+]']
			],
			[
				'a row taken out of the middle',
				table(...HEAD, '| Kafka | 1 |'),
				['Skill | Years', '[-Go-] | [-2-]', 'Kafka | 1']
			],
			[
				'the last row taken out',
				table(...HEAD, '| Go | 2 |'),
				['Skill | Years', 'Go | 2', '[-Kafka-] | [-1-]']
			],
			[
				'a new column, its heading empty',
				table(
					'| Skill | Years | |',
					'| --- | ---: | --- |',
					'| Go | 2 | good |',
					'| Kafka | 1 | |'
				),
				['Skill | Years | ', 'Go | 2 | [+good+]', 'Kafka | 1 | ']
			],
			[
				'a column taken out',
				table('| Skill |', '| --- |', '| Go |', '| Kafka |'),
				['Skill [-Years-]', 'Go [-2-]', 'Kafka [-1-]']
			]
		])('stays one with %s', (_, after, rows) => {
			expect(rowsOf(markdownDiff(OLD, after).html)).toEqual(rows);
		});

		it('is struck as a table when it was taken out', () => {
			const { html } = markdownDiff(OLD, 'Hi\n\nBye');
			expect(rowsOf(html)).toEqual([
				'[-Skill-] | [-Years-]',
				'[-Go-] | [-2-]',
				'[-Kafka-] | [-1-]'
			]);
			expect(html).toMatch(/<\/table>\s*<p>Bye<\/p>/);
		});

		it('stands under the words it replaced', () => {
			const { html } = markdownDiff('Hi\n\nGood at Go.\n\nBye', OLD);
			expect(html).toMatch(/<p><span[^>]*>Good at Go\.<\/span><\/p>\s*<table>/);
			expect(rowsOf(html)).toHaveLength(3);
		});
	});
});
