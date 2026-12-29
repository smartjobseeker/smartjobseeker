/**
 * Pins the one thing `decodeMarkdownEntities` exists for: what TipTap's
 * markdown serializer actually does to a `&` the applicant typed.
 *
 * The unit tests next to the helper cover the decode in isolation; they would
 * keep passing if a TipTap upgrade stopped encoding, or started encoding
 * something else. This drives the real editor, so the assumption stays checked
 * against the library rather than against a comment about it.
 *
 * Typing is modelled by building the document from a text node rather than by
 * parsing markdown, because the two directions are separate: the parser decodes
 * entities on the way in, so seeding markdown would measure the round trip and
 * not the serializer this helper inverts.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render, waitFor } from '@testing-library/svelte';
import type { Content, Editor as EditorType, Extensions } from '@tiptap/core';
import { decodeMarkdownEntities } from '#lib/utils/markdown-entities.ts';
import SimpleEditor from './SimpleEditor.svelte';

let Editor: typeof EditorType;
let extensions: Extensions;

beforeAll(async () => {
	Editor = (await import('@tiptap/core')).Editor;
	const StarterKit = (await import('@tiptap/starter-kit')).default;
	const { Markdown } = await import('@tiptap/markdown');
	extensions = [StarterKit, Markdown];
});

/** Serialize a markdown editor configured the way SimpleEditor configures one. */
function serialize(content: Content, contentType?: 'markdown'): string {
	const element = document.createElement('div');
	document.body.appendChild(element);
	const editor = new Editor({ element, extensions, content, ...(contentType && { contentType }) });
	const markdown = editor.getMarkdown();
	editor.destroy();
	element.remove();
	return markdown;
}

/** What the editor writes out for a paragraph the applicant typed. */
function typed(text: string): { raw: string; decoded: string } {
	const raw = serialize({
		type: 'doc',
		content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
	});
	return { raw, decoded: decodeMarkdownEntities(raw) };
}

describe('SimpleEditor markdown output', () => {
	it('still encodes HTML entities, which is why the decode is needed', () => {
		expect(typed('Groq & Gemini').raw).toContain('&amp;');
	});

	it('gives back the characters the applicant typed', () => {
		expect(typed('Groq & Gemini').decoded).toBe('Groq & Gemini');
		expect(typed('scale from 1 to <10 people').decoded).toBe('scale from 1 to <10 people');
		expect(typed('he said "no"').decoded).toBe('he said "no"');
	});

	it('keeps an entity the applicant typed out as five characters', () => {
		expect(typed('type &amp; for an ampersand').decoded).toBe('type &amp; for an ampersand');
	});

	it('does not touch entities inside a code fence', () => {
		expect(decodeMarkdownEntities(serialize('```\n<p>a &amp; b</p>\n```', 'markdown'))).toContain(
			'&amp;'
		);
	});

	it('normalizes an already-corrupted answer when it is edited and saved again', () => {
		// The parser reads stored markdown as markdown, where `&amp;` means `&`.
		// So reopening one of the answers this bug produced and saving it repairs
		// it, rather than encoding it a second time.
		expect(decodeMarkdownEntities(serialize('Groq &amp; Gemini', 'markdown'))).toBe(
			'Groq & Gemini'
		);
	});
});

describe('SimpleEditor mounting', () => {
	// First in the file to mount one: TipTap is only waited for once.
	it('says it is loading until its text is there', async () => {
		const { container } = render(SimpleEditor, {
			content: 'The text.',
			editable: false,
			markdown: true
		});
		expect(container.querySelector('[role="status"]')?.textContent).toContain('Loading text');

		await waitFor(() => expect(container.textContent).toContain('The text.'));
		expect(container.querySelector('[role="status"]')).toBeNull();
	});

	it('holds its text as soon as it mounts, once one has been shown', async () => {
		const show = (content: string) =>
			render(SimpleEditor, { content, editable: false, markdown: true }).container;

		const first = show('The first text.');
		await waitFor(() => expect(first.textContent).toContain('The first text.'));

		// Nothing awaited: an editor that is empty even for a frame shrinks the
		// page, and the browser scrolls a reader further down back up.
		expect(show('The second text.').textContent).toContain('The second text.');
	});
});

describe('SimpleEditor character count', () => {
	const count = (container: HTMLElement) =>
		[...container.querySelectorAll('p')]
			.map((p) => p.textContent.trim().replace(/\s+/g, ' '))
			.find((text) => /^[\d,]+ characters?$/.test(text));
	const show = (content: string, editable = true) =>
		render(SimpleEditor, { content, editable, markdown: true }).container;

	it('counts what a form gets: the blank lines, not the formatting', async () => {
		const container = show('**Hello** [world](https://example.com)\n\nBye');
		// "Hello world", an empty line, "Bye".
		await waitFor(() => expect(count(container)).toBe('16 characters'));
	});

	it('follows what is typed', async () => {
		const container = show('');
		await waitFor(() => expect(container.querySelector('.tiptap')).toBeTruthy());
		expect(count(container)).toBe('0 characters');

		const { editor } = container.querySelector('.tiptap') as Element & { editor: EditorType };
		editor.commands.insertContent('a');
		await waitFor(() => expect(count(container)).toBe('1 character'));
		editor.commands.insertContent('b'.repeat(1233));
		await waitFor(() => expect(count(container)).toBe('1,234 characters'));
	});

	it('is not under a text that is only read', async () => {
		const container = show('Some text.', false);
		await waitFor(() => expect(container.textContent).toContain('Some text.'));
		expect(count(container)).toBeUndefined();
	});
});

describe('SimpleEditor extensions', () => {
	it('registers Link once, the one SimpleEditor configures', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { container } = render(SimpleEditor, {
			content: 'A [link](https://example.com)',
			editable: true,
			markdown: true
		});
		await waitFor(() => expect(container.querySelector('a')).not.toBeNull());
		expect(warn.mock.calls.flat().join(' ')).not.toMatch(/Duplicate extension names/);
		// The class comes from SimpleEditor's own Link, which a second Link hid.
		expect(container.querySelector('a')?.className).toContain('cursor-pointer');
		warn.mockRestore();
	});
});
