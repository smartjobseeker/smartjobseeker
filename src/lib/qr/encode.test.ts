/**
 * The QR encoder, held to codes made by libqrencode.
 *
 * A QR code that is nearly right does not read at all, and nothing in a test
 * runner can scan one. So `__fixtures__/libqrencode.json` holds what the
 * reference encoder (qrencode 4.1.1: byte mode, level M, the smallest version
 * that fits) made of nine texts, and every module has to match: the data, the
 * error correction and how it is interleaved, the zigzag, the mask, and the
 * format and version fields.
 *
 * The mask is taken from the fixture. Choosing one is scoring, where two
 * correct encoders may differ and both codes read; applying it is not.
 */
import { describe, expect, it } from 'vitest';
import { encodeQr, MAX_VERSION, versionFor } from './encode';
import fixtures from './__fixtures__/libqrencode.json';

const rowsOf = (modules: boolean[][]) =>
	modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join(''));

describe('encodeQr', () => {
	it.each(fixtures.map((f) => [f.version, f.text.slice(0, 32), f] as const))(
		'matches libqrencode at version %i (%s…)',
		(_version, _label, fixture) => {
			const code = encodeQr(fixture.text, { mask: fixture.mask });

			expect(code?.version).toBe(fixture.version);
			expect(code?.size).toBe(17 + 4 * fixture.version);
			expect(rowsOf(code!.modules)).toEqual(fixture.rows);
		}
	);

	it('covers the versions where the layout changes', () => {
		// 2: the first alignment pattern. 7: the version field. 9 and 10: blocks
		// of two sizes, and the longer length field. 14: more alignment patterns.
		expect(fixtures.map((f) => f.version)).toEqual(
			expect.arrayContaining([1, 2, 7, 9, 10, 14, 20])
		);
	});

	it('chooses a mask of its own that is one of the eight, and writes it into the code', () => {
		for (const fixture of fixtures) {
			const code = encodeQr(fixture.text)!;
			expect(code.mask).toBeGreaterThanOrEqual(0);
			expect(code.mask).toBeLessThan(8);
			// The same text with that mask forced is the same code: the choice
			// changed nothing but which mask.
			expect(rowsOf(code.modules)).toEqual(
				rowsOf(encodeQr(fixture.text, { mask: code.mask })!.modules)
			);
		}
	});

	it('counts bytes, not characters', () => {
		// 16 data codewords in version 1, less the mode and the length: 14 bytes.
		expect(versionFor(14)).toBe(1);
		expect(versionFor(15)).toBe(2);
		expect(encodeQr('é'.repeat(7))?.version).toBe(1);
		expect(encodeQr('é'.repeat(8))?.version).toBe(2);
	});

	it('is null for a text no version here holds', () => {
		expect(versionFor(666)).toBe(MAX_VERSION);
		expect(versionFor(667)).toBeNull();
		expect(encodeQr('x'.repeat(667))).toBeNull();
	});
});
