import { describe, expect, it } from 'vitest';
import { contentDisposition, isSupportedUpload } from '../files';

// MCP's request_file_upload refuses any name isSupportedUpload does not know,
// while the Activity tab's form takes any file. A type the app reads has to
// pass here too, or an agent is refused a file the applicant could have
// dropped in by hand: .eml was, until 2026-11-08.
describe('isSupportedUpload', () => {
	it('takes an email, in any case', () => {
		expect(isSupportedUpload('Invitation.eml')).toBe(true);
		expect(isSupportedUpload('INVITE.EML')).toBe(true);
	});

	it('refuses a name the store cannot type', () => {
		expect(isSupportedUpload('setup.exe')).toBe(false);
		expect(isSupportedUpload('no-extension')).toBe(false);
	});
});

describe('contentDisposition', () => {
	/** The header as a response carries it, which is where a bad one throws. */
	const header = (name: string | null, inline?: boolean) =>
		new Response('', {
			headers: { 'Content-Disposition': contentDisposition(name, inline) }
		}).headers.get('Content-Disposition');

	/** The name a browser saves the file under. */
	const savedAs = (name: string | null) =>
		decodeURIComponent(header(name)!.split("filename*=UTF-8''")[1]);

	it.each(['Życiorys.pdf', 'CV – Alex Morgan.pdf', '履歴書.pdf', 'CV 🚀.pdf', 'Résumé (2).pdf'])(
		'keeps the name of %s',
		(name) => {
			expect(savedAs(name)).toBe(name);
			expect(header(name)).toMatch(/^[\x20-\x7e]+$/);
		}
	);

	it('gives an old client the nearest plain name', () => {
		expect(header('Résumé – Alex.pdf')).toContain('filename="Resume _ Alex.pdf"');
		expect(header('履歴書.pdf')).toContain('filename="___.pdf"');
		expect(header('cv.pdf', true)).toBe('inline; filename="cv.pdf"; filename*=UTF-8\'\'cv.pdf');
	});

	it('encodes what the encoded form may not hold', () => {
		expect(header("Alex's CV (2)*.pdf")).toContain("UTF-8''Alex%27s%20CV%20%282%29%2A.pdf");
	});

	it('drops quotes, line breaks, folders and half an emoji', () => {
		expect(savedAs('a"b\r\nSet-Cookie: x\u0000.pdf')).toBe('abSet-Cookie: x.pdf');
		expect(savedAs('../../etc/passwd')).toBe('passwd');
		expect(savedAs('cut\ud83d.pdf')).toBe('cut.pdf');
		// A full-width quote or slash turns into the plain one when simplified.
		expect(header('a＂b／c.pdf')).toContain('filename="a_b_c.pdf"');
	});

	it('has a name for a file without one', () => {
		expect(savedAs(null)).toBe('file');
		expect(savedAs(' \n')).toBe('file');
	});
});
