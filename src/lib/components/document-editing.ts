/**
 * How a resume or CV is changed on the page itself (the application's resume
 * tab). The renderers ask for this and spread what it answers onto what they
 * draw; on every other page there is none, and they print the plain document.
 *
 * The answers are attributes, so a renderer keeps its own layout and knows
 * nothing about switches. DocumentEditor.svelte provides them and handles the
 * clicks.
 */
import { getContext, setContext, type Snippet } from 'svelte';

export type EditAttributes = Record<string, string | number | boolean | undefined>;

export interface DocumentEditing {
	/**
	 * Whether an item is drawn, where the page decides rather than the document's
	 * own rules: something left out is drawn too, faded. Undefined leaves it to
	 * the rules (createProfileFilter).
	 */
	decide: (entityType: string, id: number | string) => boolean | undefined;
	/** For the element that switches an item, a whole role or a skill group. */
	item: (entityType: string, row: object) => EditAttributes;
	/** For the element around a role or a group: faded as a whole when it is off. */
	group: (entityType: string, row: object) => EditAttributes;
	/** For a section, faded when nothing in it prints. */
	section: (entityType: string, rows: object[]) => EditAttributes;
	/** For the element that prints a field with more than one wording. */
	wording: (entity: string, row: object, field: string) => EditAttributes;
	/** Whether such a field is worth a place while it prints nothing. */
	offers: (entity: string, row: object, field: string) => boolean;
	/** What follows the skills of one group. */
	skillsEnd?: Snippet<[object]>;
	/** What follows the last skill group. */
	afterSkills?: Snippet;
}

const KEY = Symbol('document-editing');

export function setDocumentEditing(editing: DocumentEditing): void {
	setContext(KEY, editing);
}

/** The editing of the page this is drawn on, or undefined where it is only shown. */
export function getDocumentEditing(): DocumentEditing | undefined {
	return getContext<DocumentEditing | undefined>(KEY);
}

/** A contact detail has no row: it goes by its key (CONTACT_ENTITY). */
export const rowId = (row: object): number | string | undefined => {
	const id = (row as { id?: unknown }).id;
	return typeof id === 'number' || typeof id === 'string' ? id : undefined;
};
