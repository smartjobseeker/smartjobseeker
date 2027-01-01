/**
 * Tables in the text editor, as far as markdown can hold them.
 *
 * Without these the editor leaves a table out when it opens a text, and saving
 * that text loses it. The reading view shows the table, so nothing warned of it.
 */
import type { Extensions } from '@tiptap/core';
import type { TagParseRule } from '@tiptap/pm/model';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';

/**
 * Whether pasted HTML is a table of data. Mails and letterheads are laid out with
 * tables, and a letter pasted from one should give its words, not a box around
 * them that no button takes away. Such a table has no header cells, and a
 * markdown one always has. What was copied in the editor itself is taken as it
 * is: a few cells of a table have no header with them either.
 */
function isDataTable(element: HTMLElement): boolean {
	const table = element.closest('table');
	if (!table) return false;
	return (
		!!table.closest('[data-pm-slice]') ||
		[...table.rows].some((row) => [...row.cells].some((cell) => cell.nodeName === 'TH'))
	);
}

/** The parse rules of a table's parts, for a table of data alone. */
const ofDataTables = (rules: readonly TagParseRule[] = []): TagParseRule[] =>
	rules.map((rule) => ({
		...rule,
		getAttrs: (element) => {
			if (!isDataTable(element)) return false;
			return rule.getAttrs ? rule.getAttrs(element) : (rule.attrs ?? null);
		}
	}));

/**
 * A markdown cell is one line of formatted words, so a heading or a list in one
 * would be saved as its signs. Two paragraphs are saved with a `<br>` between them.
 */
const CELL_CONTENT = 'paragraph+';

export const editorTables: Extensions = [
	Table.extend({
		parseHTML() {
			return ofDataTables(this.parent?.());
		}
	}),
	TableRow.extend({
		parseHTML() {
			return ofDataTables(this.parent?.());
		}
	}),
	TableHeader.extend({
		content: CELL_CONTENT,
		parseHTML() {
			return ofDataTables(this.parent?.());
		}
	}),
	TableCell.extend({
		content: CELL_CONTENT,
		parseHTML() {
			return ofDataTables(this.parent?.());
		}
	})
];
