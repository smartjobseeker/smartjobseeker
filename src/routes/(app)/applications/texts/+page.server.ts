import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, desc, asc, isNotNull } from 'drizzle-orm';
import {
	applications as applicationsTable,
	application_letters,
	application_questions,
	letter_versions,
	question_versions
} from '#lib/server/db/schema.ts';

/** What a text's status is read from ($lib/texts/text-marks.ts). */
const MARKS = { id: true, final: true, sent_on: true, waiting: true } as const;

export const load: PageServerLoad = async ({ parent, url }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const type = url.searchParams.get('type') || 'all';

	// Get all applications for this profile
	const apps = await db.query.applications.findMany({
		where: eq(applicationsTable.profile_id, layoutData.selectedProfile.id),
		with: {
			job: true,
			application_letters: {
				orderBy: desc(application_letters.date_created),
				with: {
					letter_versions: { where: isNotNull(letter_versions.content), columns: MARKS }
				}
			},
			application_questions: {
				orderBy: asc(application_questions.sort),
				with: {
					question_versions: { where: isNotNull(question_versions.content), columns: MARKS }
				}
			}
		},
		orderBy: desc(applicationsTable.date_updated)
	});

	// Flatten letters and questions with application context
	const letters = apps.flatMap((app) =>
		app.application_letters.map((letter) => ({
			...letter,
			application: app,
			itemType: 'letter' as const
		}))
	);

	const questions = apps.flatMap((app) =>
		app.application_questions.map((question) => ({
			...question,
			application: app,
			itemType: 'question' as const
		}))
	);

	// Filter by type
	let items: typeof letters | typeof questions | ((typeof letters)[0] | (typeof questions)[0])[];
	if (type === 'letters') {
		items = letters;
	} else if (type === 'questions') {
		items = questions;
	} else {
		items = [...letters, ...questions].sort((a, b) => {
			const dateA = a.date_updated || a.date_created || new Date(0);
			const dateB = b.date_updated || b.date_created || new Date(0);
			return new Date(dateB).getTime() - new Date(dateA).getTime();
		});
	}

	return {
		items,
		currentType: type,
		profileId: layoutData.selectedProfile.id
	};
};
