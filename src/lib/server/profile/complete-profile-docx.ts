/**
 * The complete profile as a Word file.
 *
 * The reader this document is for edits it: an agency moves it into its own
 * template and cuts it down for one client. A PDF makes them retype it, so the
 * file is plain Word with real headings, lists and links, and no layout of its
 * own to fight. It renders the same model as the page (#lib/complete-profile.ts),
 * so it holds what the PDF holds.
 */

import {
	AlignmentType,
	BorderStyle,
	Document,
	ExternalHyperlink,
	HeadingLevel,
	Packer,
	Paragraph,
	TextRun,
	type ParagraphChild
} from 'docx';
import type {
	CompleteDocument,
	CompleteEntry,
	CompleteFact,
	CompleteLink
} from '#lib/complete-profile.ts';
import { templateLabel } from '#lib/resume-template-labels.ts';

const FONT = 'Calibri';
/** Sizes are in half-points. */
const BODY_SIZE = 20;

function labelled(item: CompleteFact): ParagraphChild[] {
	return [
		...(item.label ? [new TextRun({ text: `${item.label}: `, bold: true })] : []),
		new TextRun({ text: item.text })
	];
}

function linkRun(item: CompleteLink): ParagraphChild {
	if (!item.href) return new TextRun({ text: item.text });
	return new ExternalHyperlink({
		link: item.href,
		children: [new TextRun({ text: item.text, style: 'Hyperlink' })]
	});
}

function linkLines(links: CompleteLink[]): Paragraph[] {
	return links.map(
		(item) =>
			new Paragraph({
				children: [new TextRun({ text: `${item.label}: `, bold: true }), linkRun(item)]
			})
	);
}

/** The document's own headings, which an entry prints inside itself. */
type Headings = Pick<CompleteDocument, 'projectsHeading' | 'heldBackHeading'>;

/** A bold line over a group inside a section or an entry, kept with what follows it. */
function groupHeading(text: string, before: number, underline = true): Paragraph {
	return new Paragraph({
		keepNext: true,
		spacing: { before },
		children: [new TextRun({ text, bold: true, ...(underline ? { underline: {} } : {}) })]
	});
}

function entryParagraphs(entry: CompleteEntry, level: 0 | 1, headings: Headings): Paragraph[] {
	const out: Paragraph[] = [];
	if (entry.title) {
		out.push(
			new Paragraph({
				keepNext: true,
				spacing: { before: level === 0 ? 160 : 120 },
				children: [new TextRun({ text: entry.title, bold: true, italics: level === 1 })]
			})
		);
	}
	if (entry.note) {
		out.push(new Paragraph({ children: [new TextRun({ text: entry.note, italics: true })] }));
	}
	out.push(...linkLines(entry.links));
	for (const item of entry.paragraphs) {
		out.push(
			new Paragraph({
				spacing: { after: 60 },
				children: [
					...(item.label ? [new TextRun({ text: `${item.label}: `, bold: true })] : []),
					new TextRun({ text: item.text, italics: item.italic })
				]
			})
		);
	}
	for (const item of entry.bullets) {
		out.push(new Paragraph({ bullet: { level: 0 }, children: labelled(item) }));
	}
	if (entry.heldBackBullets.length > 0) {
		out.push(groupHeading(`${headings.heldBackHeading}:`, 60, false));
		for (const item of entry.heldBackBullets) {
			out.push(new Paragraph({ bullet: { level: 0 }, children: labelled(item) }));
		}
	}
	for (const item of entry.facts) {
		out.push(new Paragraph({ children: labelled(item) }));
	}
	if (entry.projects.length > 0) {
		out.push(groupHeading(headings.projectsHeading, 120));
		for (const project of entry.projects) {
			out.push(...entryParagraphs(project, 1, headings));
		}
	}
	return out;
}

/** The Word file for `document`, as bytes. */
export async function completeProfileDocx(document: CompleteDocument): Promise<Buffer> {
	const children: Paragraph[] = [];

	if (document.name || document.title) {
		children.push(
			new Paragraph({
				heading: HeadingLevel.TITLE,
				children: [new TextRun({ text: document.name || document.title })]
			})
		);
	}
	if (document.name && document.title) {
		children.push(
			new Paragraph({ children: [new TextRun({ text: document.title, bold: true, size: 24 })] })
		);
	}
	if (document.subtitle) {
		children.push(new Paragraph({ children: [new TextRun({ text: document.subtitle })] }));
	}
	if (document.contact.length > 0) {
		children.push(new Paragraph({ children: [] }));
		children.push(...linkLines(document.contact));
	}

	for (const section of document.sections) {
		children.push(
			new Paragraph({
				heading: HeadingLevel.HEADING_1,
				keepNext: true,
				border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } },
				children: [new TextRun({ text: section.heading.toUpperCase() })]
			})
		);
		for (const entry of section.entries) {
			children.push(...entryParagraphs(entry, 0, document));
		}
		if (section.heldBackEntries.length > 0) {
			children.push(groupHeading(document.heldBackHeading, 200));
			for (const entry of section.heldBackEntries) {
				children.push(...entryParagraphs(entry, 0, document));
			}
		}
		if (section.footer) {
			children.push(
				new Paragraph({
					spacing: { before: 120 },
					children: [new TextRun({ text: section.footer, bold: true })]
				})
			);
		}
	}

	const doc = new Document({
		title: [document.name, templateLabel('completeProfile', document.locale)]
			.filter(Boolean)
			.join(' - '),
		creator: document.name || undefined,
		styles: {
			default: {
				document: { run: { font: FONT, size: BODY_SIZE } },
				title: { run: { font: FONT, size: 36, bold: true, color: '000000' } },
				heading1: {
					run: { font: FONT, size: 24, bold: true, color: '000000' },
					paragraph: { spacing: { before: 280, after: 80 }, alignment: AlignmentType.LEFT }
				}
			}
		},
		sections: [
			{
				properties: {
					page: {
						// A4 with 2 cm margins, in twentieths of a point.
						size: { width: 11906, height: 16838 },
						margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 }
					}
				},
				children
			}
		]
	});

	return Packer.toBuffer(doc);
}
