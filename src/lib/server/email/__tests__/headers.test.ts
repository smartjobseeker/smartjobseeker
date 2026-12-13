import { describe, expect, it } from 'vitest';
import { normalizeHeaders } from '../headers';

describe('normalizeHeaders', () => {
	it('reads an object, lowercasing names', () => {
		expect(normalizeHeaders({ 'Auto-Submitted': 'auto-replied', 'Message-ID': '<a@b>' })).toEqual({
			'auto-submitted': 'auto-replied',
			'message-id': '<a@b>'
		});
	});

	it("reads Mailgun's list of pairs, as JSON text", () => {
		expect(
			normalizeHeaders(
				JSON.stringify([
					['Precedence', 'bulk'],
					['X-Other', 'y']
				])
			)
		).toEqual({
			precedence: 'bulk',
			'x-other': 'y'
		});
	});

	it('reads a list of { name, value }, keeping the first of a repeated header', () => {
		expect(
			normalizeHeaders([
				{ name: 'Received', value: 'one' },
				{ name: 'Received', value: 'two' }
			])
		).toEqual({ received: 'one' });
	});

	it('gives nothing for nothing usable', () => {
		expect(normalizeHeaders(undefined)).toBeUndefined();
		expect(normalizeHeaders('not json')).toBeUndefined();
		expect(normalizeHeaders({ a: { nested: true } })).toBeUndefined();
	});

	it('caps what the sender wrote', () => {
		const many = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`h${i}`, 'x']));
		expect(Object.keys(normalizeHeaders(many)!).length).toBe(200);
		expect(normalizeHeaders({ a: 'x'.repeat(10_000) })!.a.length).toBe(2000);
	});
});
