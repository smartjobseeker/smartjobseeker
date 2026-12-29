/**
 * What can be ended to get the browser. For the device's owner: one that
 * somebody else opened by hand, or their import. For anybody: another import of
 * their own. The routes that open the browser
 * send it along when they refuse.
 */
export interface TakeOverOffer {
	apiKeyId: number;
	takeOver: 'browser' | 'import';
	/** The import, which is the only one a yes to this ends. */
	runId?: number;
	/** That import is the user's own. */
	own?: true;
}

export function takeOverOffer(body: unknown): TakeOverOffer | null {
	const { apiKeyId, takeOver, runId, own } = (body ?? {}) as Partial<TakeOverOffer>;
	if (typeof apiKeyId !== 'number') return null;
	if (takeOver === 'browser') return { apiKeyId, takeOver };
	if (takeOver !== 'import' || typeof runId !== 'number') return null;
	return { apiKeyId, takeOver, runId, ...(own === true && { own }) };
}
