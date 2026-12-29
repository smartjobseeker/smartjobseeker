/** What one run reported about itself, shown only while it is still the news. */
export interface LastRun {
	/** Which ranker produced the scores — 'lexical' means the embeddings failed. */
	ranker: string;
	/** Pages a resume was aimed at; null for a CV, which has no page limit. */
	targetPages: number | null;
	/** Pages it renders to, or null when the renderer could not answer. */
	pages: number | null;
}

/**
 * The document an application records it is sending. `fromLibrary` is a general
 * version, as opposed to the plain document or the one tailored for the job.
 */
export interface SendingDocument {
	label: string;
	/** Whether it prints no name. */
	anonymous: boolean;
	fromLibrary: boolean;
}
