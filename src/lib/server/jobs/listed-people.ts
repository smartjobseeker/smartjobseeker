/**
 * A captured page without the people who asked to be taken out of postings.
 *
 * A person named in a posting can ask for their details to be removed, and
 * they then go on a short list (oss jobs/person-removal.ts). Taking them out
 * of the job that is stored is the last step of an import. By then the page
 * has been sent to a model, the request and the answer have been kept, and a
 * results page has been saved on its search. So the page is cleaned here,
 * where it comes off the browser, and everything made from it afterwards
 * never held the name.
 *
 * The list is empty nearly always, and then this hands back the page it was
 * given without reading it.
 */
import { redactJson } from '#lib/server/jobs/person-removal.ts';
import { currentRemover } from '#lib/server/jobs/posting-removals.ts';

export async function withoutListedPeopleIn(html: string): Promise<string> {
	const remover = await currentRemover();
	return remover.empty ? html : remover.redact(html).text;
}

/**
 * The same for what goes to a model next to the page: the title, company and
 * location a listing or a feed gave for the posting. Every text in the
 * record, whatever it is called.
 */
export async function withoutListedPeopleInFields<T>(fields: T): Promise<T> {
	const remover = await currentRemover();
	return remover.empty ? fields : redactJson(fields, remover).value;
}
