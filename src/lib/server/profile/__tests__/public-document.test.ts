/**
 * What the resume and CV addresses answer a stranger (SEC-031) and a search engine
 * (SEC-032), for the page and its PDF alike.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), token: vi.fn() }));

vi.mock('#lib/server/posts/indexing.ts', () => ({ planAllowsIndexing: async () => true }));
vi.mock('#lib/server/db/index.ts', () => ({
	db: { query: { profile_versions: { findFirst: async () => ({ slug: 'main' }) } } }
}));
vi.mock('#lib/server/profile/default.ts', () => ({ getProfileForPublicPage: mocks.profile }));
vi.mock('../../auth/token-validation', () => ({
	validateToken: mocks.token,
	incrementTokenVisit: vi.fn()
}));
vi.mock('#lib/server/profile/translations.ts', () => ({
	loadTranslator: async () => ({ locale: null }),
	applyTranslations: () => {}
}));
vi.mock('#lib/server/profile/field-variants.ts', () => ({
	loadFieldVariants: async () => [],
	applyFieldVariants: () => {},
	withoutFieldVariants: (profile: object) => profile
}));
vi.mock('#lib/server/profile/skill-words.ts', async (original) => ({
	...(await original<object>()),
	loadDocumentSkillWords: async () => [],
	applySkillWords: () => {}
}));
vi.mock('#lib/server/profile/export-files.ts', () => ({
	legacyExportFormat: (slug: string) => slug,
	getLatestExportWithFile: async () => ({
		export: { file_id: 'file-1' },
		buffer: Buffer.from('pdf')
	})
}));

const { loadPublicDocument } = await import('../public-document');
const { GET: resumePdf } = await import('../../../../routes/p/[slug]/resume.pdf/+server');
const { GET: cvPdf } = await import('../../../../routes/p/[slug]/cv.pdf/+server');

const PROFILE = {
	id: 1,
	slug: 'alex-morgan',
	user_id: 'alex',
	public_cv_version_id: null as number | null,
	public_resume_version_id: null as number | null,
	profile_versions: []
};
const PUBLISHED = { ...PROFILE, public_cv_version_id: 5, public_resume_version_id: 5 };

interface Answer {
	status: number;
	message?: string;
	robots?: string | null;
}

/** The page and the PDF of both documents, for one visitor. */
async function visit(query = '', userId?: string): Promise<Answer[]> {
	const event = (setHeaders?: unknown) =>
		({
			params: { slug: 'alex-morgan' },
			url: new URL(`https://app.example.com/p/alex-morgan/x${query}`),
			locals: { user: userId ? { id: userId } : null },
			request: new Request('https://app.example.com/'),
			setHeaders
		}) as never;
	const caught = (e: unknown): Answer => {
		const { status, body } = e as { status?: number; body: { message: string } };
		if (!status) throw e;
		return { status, message: body.message };
	};
	const page = async (document: 'resume' | 'cv'): Promise<Answer> => {
		const headers: Record<string, string> = {};
		await loadPublicDocument(
			event((set: object) => Object.assign(headers, set)),
			document
		);
		return { status: 200, robots: headers['X-Robots-Tag'] ?? null };
	};
	const pdf = async (get: typeof resumePdf | typeof cvPdf): Promise<Answer> => {
		const response = await (get as (e: never) => Promise<Response>)(event());
		return { status: response.status, robots: response.headers.get('X-Robots-Tag') };
	};
	return Promise.all([
		page('resume').catch(caught),
		page('cv').catch(caught),
		pdf(resumePdf).catch(caught),
		pdf(cvPdf).catch(caught)
	]);
}

beforeEach(() => {
	mocks.profile.mockResolvedValue(PROFILE);
	mocks.token.mockResolvedValue({ valid: false });
});

describe('a resume and a CV that are not published', () => {
	it.each(['', '?t=a-guess'])('answer %j like a name nobody has', async (query) => {
		mocks.profile.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
		mocks.profile.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
		const nobody = await visit(query);
		expect(nobody).toEqual(Array(4).fill({ status: 404, message: 'Not found' }));
		expect(await visit(query)).toEqual(nobody);
	});

	it('open for their owner', async () => {
		expect((await visit('', 'alex')).map((a) => a.status)).toEqual([200, 200, 200, 200]);
	});

	// In the order visit() asks: resume, CV, resume.pdf, cv.pdf.
	it('open with a link, and ask search engines to stay out', async () => {
		mocks.token.mockResolvedValue({
			valid: true,
			profileVersionId: 5,
			tokenId: 3,
			format: 'resume'
		});
		const open = { status: 200, robots: 'noindex, nofollow' };
		const closed = { status: 404, message: 'Not found' };
		expect(await visit('?t=abc')).toEqual([open, closed, open, closed]);
	});

	// A link made for one document opens it and its PDF, and nothing else of its
	// version (SEC-030).
	it.each([
		['resume', [true, false, true, false]],
		['cv', [false, true, false, true]],
		['portfolio', [false, false, false, false]]
	] as const)('open a %s link only where it was made for', async (format, opens) => {
		mocks.token.mockResolvedValue({ valid: true, profileVersionId: 5, tokenId: 3, format });
		expect((await visit('?t=abc')).map((a) => a.status)).toEqual(opens.map((o) => (o ? 200 : 404)));
	});

	it('say what is wrong with a link of theirs that ran out', async () => {
		mocks.token.mockResolvedValue({ valid: false, known: true, error: 'Access token has expired' });
		expect(await visit('?t=abc')).toEqual(
			Array(4).fill({ status: 401, message: 'Access token has expired' })
		);
	});
});

it('asks nothing of search engines for a published document', async () => {
	mocks.profile.mockResolvedValue(PUBLISHED);
	expect(await visit()).toEqual(Array(4).fill({ status: 200, robots: null }));
});
