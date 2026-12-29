import type { PageServerLoad } from './$types';
import { loadTask } from '../load-task.server';

export const load: PageServerLoad = async ({ params, parent }) =>
	loadTask(params.id, await parent());
