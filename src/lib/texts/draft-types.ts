/** What is typed on a text's page and not saved as a version. */
export interface DraftText {
	content: string;
	/** The version being edited; null for a text written from scratch. */
	baseVersionId: number | null;
}

/** A draft as the server holds it. */
export interface StoredDraft extends DraftText {
	/** Changes with every write. */
	revision: string;
}
