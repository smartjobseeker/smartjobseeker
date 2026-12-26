/**
 * What the device's owner can end when somebody else has the browser: one that
 * was opened by hand, or a running import. The routes that open the browser
 * send it along when they refuse.
 */
export interface TakeOverOffer {
	apiKeyId: number;
	takeOver: 'browser' | 'import';
}

export function takeOverOffer(body: unknown): TakeOverOffer | null {
	const { apiKeyId, takeOver } = (body ?? {}) as Partial<TakeOverOffer>;
	if (typeof apiKeyId !== 'number') return null;
	return takeOver === 'browser' || takeOver === 'import' ? { apiKeyId, takeOver } : null;
}
