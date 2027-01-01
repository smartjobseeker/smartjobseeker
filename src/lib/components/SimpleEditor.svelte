<script module lang="ts">
	/** TipTap, in chunks of its own: only a page that shows a text needs it. */
	async function loadTipTap() {
		const [core, starterKit, placeholder, link, bubbleMenu, markdown, tables] = await Promise.all([
			import('@tiptap/core'),
			import('@tiptap/starter-kit'),
			import('@tiptap/extension-placeholder'),
			import('@tiptap/extension-link'),
			import('@tiptap/extension-bubble-menu'),
			import('@tiptap/markdown'),
			import('#lib/texts/editor-tables.ts')
		]);
		return {
			Editor: core.Editor,
			StarterKit: starterKit.default,
			Placeholder: placeholder.default,
			Link: link.default,
			BubbleMenu: bubbleMenu.default,
			Markdown: markdown.Markdown,
			tables: tables.editorTables
		};
	}
	type TipTap = Awaited<ReturnType<typeof loadTipTap>>;

	/**
	 * Kept once loaded, so that every editor after the first is built as it
	 * mounts. Awaiting the imports again, loaded or not, left it empty for a
	 * frame: the page shrank by the height of the text, and a reader who had
	 * scrolled down was thrown up it ("Hide changes" on a version).
	 */
	let tiptap: TipTap | null = null;

	/**
	 * Fetch the editor ahead of time, on a page where one can be opened. A failure
	 * is left to the editor itself, which tries again and says so.
	 */
	export async function preloadEditor() {
		tiptap ??= await loadTipTap().catch(() => null);
	}
</script>

<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import type { Editor, Extensions } from '@tiptap/core';
	// For the module augmentation that adds getMarkdown() to Editor.
	import type {} from '@tiptap/markdown';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import Spinner from '#lib/components/Spinner.svelte';
	import { decodeMarkdownEntities } from '#lib/utils/markdown-entities.ts';
	import {
		faBold,
		faItalic,
		faLink,
		faListUl,
		faListOl,
		faUndo,
		faRedo
	} from '@fortawesome/free-solid-svg-icons';

	interface Props {
		content: string;
		placeholder?: string;
		markdown?: boolean;
		toolbar?: boolean;
		editable?: boolean;
		onUpdate?: (content: string) => void;
	}

	let {
		content = $bindable(),
		placeholder = 'Start typing...',
		markdown = false,
		toolbar = true,
		editable = true,
		onUpdate
	}: Props = $props();

	let element: HTMLDivElement;
	let bubbleMenuElement: HTMLDivElement;
	let editor: Editor | null = $state(null);
	// What a form counts when this is pasted into it: the copied text, which has the
	// blank lines between paragraphs and none of the formatting.
	let chars = $state(0);

	let destroyed = false;
	let loadFailed = $state(false);

	onMount(() => {
		if (tiptap) {
			build(tiptap);
			return;
		}
		void loadTipTap().then(
			(loaded) => {
				tiptap = loaded;
				if (!destroyed) build(loaded);
			},
			(error) => {
				loadFailed = true;
				// Still reported like any other error of the page.
				throw error;
			}
		);
	});

	function build({ Editor, StarterKit, Placeholder, Link, BubbleMenu, Markdown, tables }: TipTap) {
		const extensions: Extensions = [
			// StarterKit brings a Link of its own since TipTap 3; the one below is
			// configured, so StarterKit's stays out (two warned, and the first won).
			StarterKit.configure({ link: false }),
			Placeholder.configure({ placeholder }),
			Link.configure({
				openOnClick: false,
				HTMLAttributes: {
					class: 'text-[var(--dash-primary)] hover:underline cursor-pointer'
				}
			}),
			BubbleMenu.configure({
				element: bubbleMenuElement,
				shouldShow: ({ editor: ed, from, to }) => {
					return ed.isEditable && from !== to && !ed.isActive('link');
				}
			}),
			...tables
		];

		if (markdown) extensions.push(Markdown);

		editor = new Editor({
			element,
			extensions,
			content,
			editable,
			...(markdown ? { contentType: 'markdown' as const } : {}),
			onUpdate: ({ editor: ed }) => {
				chars = ed.getText().length;
				if (markdown) {
					// The serializer HTML-encodes every text node; callers store this
					// string and show it as plain text, so undo that. See
					// `decodeMarkdownEntities`.
					content = decodeMarkdownEntities(ed.getMarkdown());
				} else {
					content = ed.getHTML();
				}
				onUpdate?.(content);
			},
			editorProps: {
				// Inset from the border it has while it can be edited. Read only it has
				// none, and its text lines up with what is around it.
				// The count's line under it takes the other 22px of 200, so the buttons
				// below stay where they are on a screen that just fits them.
				attributes: () => ({
					class: editable ? 'focus:outline-none px-3 py-2 min-h-[178px]' : 'focus:outline-none'
				})
			}
		});
		chars = editor.getText().length;
	}

	// Sync editable state and reset content when leaving edit mode (e.g. on Cancel).
	$effect(() => {
		if (!editor) return;
		const wasEditable = editor.isEditable;
		if (wasEditable !== editable) {
			editor.setEditable(editable);
			if (!editable) {
				// Discard unsaved edits — restore from canonical `content` prop value.
				editor.commands.setContent(content, markdown ? { contentType: 'markdown' } : undefined);
			}
		}
	});

	onDestroy(() => {
		destroyed = true;
		editor?.destroy();
	});

	function toggleBold() {
		editor?.chain().focus().toggleBold().run();
	}

	function toggleItalic() {
		editor?.chain().focus().toggleItalic().run();
	}

	function toggleBulletList() {
		editor?.chain().focus().toggleBulletList().run();
	}

	function toggleOrderedList() {
		editor?.chain().focus().toggleOrderedList().run();
	}

	function toggleHeading(level: 1 | 2 | 3) {
		editor?.chain().focus().toggleHeading({ level }).run();
	}

	function toggleLink() {
		if (editor?.isActive('link')) {
			editor?.chain().focus().unsetLink().run();
			return;
		}
		const url = window.prompt('URL:');
		if (url) {
			editor?.chain().focus().setLink({ href: url }).run();
		}
	}

	function undo() {
		editor?.chain().focus().undo().run();
	}

	function redo() {
		editor?.chain().focus().redo().run();
	}
</script>

<div class="overflow-hidden rounded-md {editable ? 'border border-[var(--dash-border)]' : ''}">
	<!-- Toolbar -->
	{#if toolbar && editable}
		<div
			class="flex items-center gap-1 border-b border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1"
		>
			<button
				type="button"
				onclick={toggleBold}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive('bold')
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Bold"
			>
				<FontAwesomeIcon icon={faBold} class="h-3.5 w-3.5" />
			</button>
			<button
				type="button"
				onclick={toggleItalic}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive(
					'italic'
				)
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Italic"
			>
				<FontAwesomeIcon icon={faItalic} class="h-3.5 w-3.5" />
			</button>
			<button
				type="button"
				onclick={toggleLink}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive('link')
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Link"
			>
				<FontAwesomeIcon icon={faLink} class="h-3.5 w-3.5" />
			</button>
			<div class="mx-1 h-5 w-px bg-[var(--dash-border)]"></div>
			<button
				type="button"
				onclick={() => toggleHeading(1)}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive(
					'heading',
					{ level: 1 }
				)
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Heading 1"
			>
				<span class="text-sm font-bold">H1</span>
			</button>
			<button
				type="button"
				onclick={() => toggleHeading(2)}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive(
					'heading',
					{ level: 2 }
				)
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Heading 2"
			>
				<span class="text-sm font-bold">H2</span>
			</button>
			<button
				type="button"
				onclick={() => toggleHeading(3)}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive(
					'heading',
					{ level: 3 }
				)
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Heading 3"
			>
				<span class="text-sm font-bold">H3</span>
			</button>
			<button
				type="button"
				onclick={toggleBulletList}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive(
					'bulletList'
				)
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Bullet list"
			>
				<FontAwesomeIcon icon={faListUl} class="h-3.5 w-3.5" />
			</button>
			<button
				type="button"
				onclick={toggleOrderedList}
				class="rounded p-2 transition-colors hover:bg-[var(--dash-border)] {editor?.isActive(
					'orderedList'
				)
					? 'bg-[var(--dash-border)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)]'}"
				title="Numbered list"
			>
				<FontAwesomeIcon icon={faListOl} class="h-3.5 w-3.5" />
			</button>
			<div class="mx-1 h-5 w-px bg-[var(--dash-border)]"></div>
			<button
				type="button"
				onclick={undo}
				class="rounded p-2 text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-border)]"
				title="Undo"
			>
				<FontAwesomeIcon icon={faUndo} class="h-3.5 w-3.5" />
			</button>
			<button
				type="button"
				onclick={redo}
				class="rounded p-2 text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-border)]"
				title="Redo"
			>
				<FontAwesomeIcon icon={faRedo} class="h-3.5 w-3.5" />
			</button>
		</div>
	{/if}

	<!-- As high as the empty editor it makes room for, so what is below stays put. -->
	{#if !editor}
		<div
			role="status"
			class="flex items-start gap-2 text-sm text-[var(--dash-text-muted)] {editable
				? 'min-h-[178px] px-3 py-2'
				: ''}"
		>
			{#if loadFailed}
				The text could not be loaded. Reload the page to try again.
			{:else}
				<Spinner size="w-4 h-4" class="mt-0.5" color="var(--dash-primary)" />
				Loading text…
			{/if}
		</div>
	{/if}

	<!-- Editor -->
	<div bind:this={element} class="prose prose-sm max-w-none text-[var(--dash-text)]"></div>
	{#if editable}
		<p class="px-3 pb-1.5 text-right text-xs text-[var(--dash-text-muted)] tabular-nums">
			{chars.toLocaleString('en-US')}
			{chars === 1 ? 'character' : 'characters'}
		</p>
	{/if}
</div>

<!-- Bubble menu (shown on text selection). Absolute from the start: hidden, it
     would otherwise still hold a line open under the text. -->
<div
	bind:this={bubbleMenuElement}
	class="bubble-menu absolute flex items-center gap-0.5 rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-1 py-0.5 shadow-lg"
>
	{#if editor}
		<button
			type="button"
			onclick={toggleBold}
			class="rounded p-1.5 transition-colors hover:bg-[var(--dash-bg)] {editor.isActive('bold')
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-secondary)]'}"
			title="Bold"
		>
			<FontAwesomeIcon icon={faBold} class="h-3 w-3" />
		</button>
		<button
			type="button"
			onclick={toggleItalic}
			class="rounded p-1.5 transition-colors hover:bg-[var(--dash-bg)] {editor.isActive('italic')
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-secondary)]'}"
			title="Italic"
		>
			<FontAwesomeIcon icon={faItalic} class="h-3 w-3" />
		</button>
		<button
			type="button"
			onclick={toggleLink}
			class="rounded p-1.5 transition-colors hover:bg-[var(--dash-bg)] {editor.isActive('link')
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-secondary)]'}"
			title="Link"
		>
			<FontAwesomeIcon icon={faLink} class="h-3 w-3" />
		</button>
	{/if}
</div>

<style>
	:global(.tiptap p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		float: left;
		color: var(--dash-text-secondary);
		pointer-events: none;
		height: 0;
	}
	:global(.tiptap h1) {
		font-size: 1.5em;
		font-weight: 700;
		margin-top: 1em;
		margin-bottom: 0.5em;
	}
	:global(.tiptap h2) {
		font-size: 1.25em;
		font-weight: 600;
		margin-top: 0.85em;
		margin-bottom: 0.5em;
	}
	:global(.tiptap h3) {
		font-size: 1.1em;
		font-weight: 600;
		margin-top: 0.75em;
		margin-bottom: 0.5em;
	}
	:global(.tiptap p) {
		margin-bottom: 0.5em;
	}
	:global(.tiptap ul),
	:global(.tiptap ol) {
		margin-left: 1.25em;
		margin-bottom: 0.5em;
	}
	:global(.tiptap ul) {
		list-style-type: disc;
	}
	:global(.tiptap ol) {
		list-style-type: decimal;
	}
	:global(.tiptap li) {
		margin-bottom: 0.25em;
	}
	/* A wide one scrolls in its own box, which a table can only do as a block. */
	:global(.tiptap table) {
		display: block;
		max-width: 100%;
		overflow-x: auto;
		margin-bottom: 0.5em;
		border-collapse: collapse;
	}
	:global(.tiptap :is(th, td)) {
		border: 1px solid var(--dash-border);
		padding: 0.25rem 0.5rem;
		vertical-align: top;
	}
	/* A column lined up in the markdown says so itself. */
	:global(.tiptap :is(th, td):not([align])) {
		text-align: left;
	}
	/* The editor has a paragraph in every cell. */
	:global(.tiptap :is(th, td) > p) {
		margin: 0;
	}
	:global(.tiptap .selectedCell) {
		background: var(--dash-primary-light);
	}
	:global(.tiptap > *:last-child) {
		margin-bottom: 0;
	}
	:global(.tiptap a) {
		color: var(--dash-primary);
		text-decoration: none;
	}
	:global(.tiptap a:hover) {
		text-decoration: underline;
	}
	.bubble-menu {
		visibility: hidden;
		opacity: 0;
		transition: opacity 0.1s ease;
		z-index: 50;
	}
</style>
