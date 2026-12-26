import { htmlToText } from '#lib/utils/html-to-text.ts';
import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';

/**
 * A letter or an answer as it goes on the clipboard: plain text, for a form's text
 * box or a mail. They are kept as markdown, whose signs would be pasted along. Lists
 * keep their dashes and numbers, and a link its address.
 *
 * A single newline stays one (`breaks`), as the editor shows it.
 */
export const copyText = (markdown: string): string =>
	htmlToText(renderSafeMarkdown(markdown, { breaks: true }));
