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
