/**
 * Copy and the page agree on a text's words (SEC-070).
 *
 * The page shows a text through the editor, and Copy renders it with a parser of its
 * own. This drives the real editor beside it, so an upgrade that shows more or less
 * than before fails here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Editor as EditorType, Extensions } from '@tiptap/core';
import { copyText } from '#lib/texts/copy-text.ts';

let Editor: typeof EditorType;
let extensions: Extensions;

beforeAll(async () => {
	Editor = (await import('@tiptap/core')).Editor;
	const StarterKit = (await import('@tiptap/starter-kit')).default;
	const { Markdown } = await import('@tiptap/markdown');
	extensions = [StarterKit, Markdown];
});

function shown(markdown: string): string {
	const editor = new Editor({
		element: document.createElement('div'),
		extensions,
		content: markdown,
		contentType: 'markdown'
	});
	const text = editor.getText({ blockSeparator: '\n\n' });
	editor.destroy();
	return text;
}

/** Without the breaks and the list signs, which each writes its own way. */
const words = (text: string) => text.replace(/^- /gm, '').replace(/\s+/g, ' ').trim();

describe('copyText beside the editor', () => {
	it.each([
		'Dear team\n\n<title>secret</title>\n\nRegards',
		'Dear <title>secret</title> team',
		'Dear <style>secret</style> team',
		'Dear\n\n<script>secret</script>\n\nteam',
		'Dear <template>secret</template> team',
		'Dear\n\n<noscript>secret</noscript>\n\nteam',
		'- Dear <title>secret</title> team',
		'**Dear <title>secret</title> team**',
		'Dear\n\n<!-- secret --> team',
		'Dear\n\n<!-- secret',
		'Dear <?secret ?> team',
		'Dear\n\n<!DOCTYPE secret>\n\nteam',
		'Dear <span title="secret">team</span>',
		'Dear <img src="/x" alt="secret"> team',
		'<div title="secret">Dear <b>team</b></div>'
	])('leaves out what the page does not show: %j', (markdown) => {
		expect(words(copyText(markdown))).toBe(words(shown(markdown)));
		expect(copyText(markdown)).toContain('Dear');
		expect(copyText(markdown)).not.toContain('secret');
	});

	it.each([
		'Dear <hiring manager>, I use List<String> and Map<K, V>',
		'one<br>two',
		'<!-- a note -->',
		'A lone <title> and **the rest**',
		'`<title>x</title>` in code',
		'```\n<title>x</title>\n```',
		'&lt;title&gt;x&lt;/title&gt;',
		'1 < 2 and 3 > 2'
	])('keeps what it does show: %j', (markdown) => {
		expect(words(shown(markdown))).not.toBe('');
		expect(words(copyText(markdown))).toBe(words(shown(markdown)));
	});
});
