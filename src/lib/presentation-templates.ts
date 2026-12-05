/**
 * Presentation templates: the shared half of how a profile is dressed for an
 * audience.
 *
 * One table, `presentation_templates`, holds two kinds. A `document` template
 * dresses a printed resume/CV and its vocabulary lives in `resume-templates.ts`;
 * a `portfolio` theme dresses the public site and lives in `portfolio-themes.ts`.
 * What genuinely belongs to both is here: the kind itself, the bundled fonts,
 * and how an uploaded asset becomes a URL.
 *
 * The table stores `config` as an uninterpreted jsonb and asset slots as
 * free-form string keys, which is why the two kinds can share it without
 * either one constraining the other. See the schema comment for why that is
 * one table rather than two.
 */

/**
 * What a template dresses. The `kind` column stores exactly these. A `banner`
 * is a layout drawn at each platform's banner size from the profile's own
 * name and title (planning/MEDIA-LIBRARY.md, `#lib/banner-templates.ts`).
 */
export const TEMPLATE_KINDS = ['document', 'portfolio', 'banner'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const DEFAULT_TEMPLATE_KIND: TemplateKind = 'document';

export function isTemplateKind(value: string): value is TemplateKind {
	return TEMPLATE_KINDS.includes(value as TemplateKind);
}

/** Font families the generic renderer bundles (config picks by family name). */
export const TEMPLATE_FONTS = ['Poppins', 'Carlito', 'Noto Sans', 'Instrument Sans'] as const;
export type TemplateFont = (typeof TEMPLATE_FONTS)[number];

/**
 * A config's font, or the fallback when it is not one of the bundled families.
 *
 * A template config is JSON a profile import stores as it finds it, and every
 * renderer writes the font into a stylesheet or a `style` attribute. So the
 * value is checked here, where it is used, and not only in the editor's form:
 * anything that is not a bundled family name could otherwise close the
 * declaration and add its own, a `url()` among them, on a public page and in
 * the headless browser that prints documents and draws banners.
 */
export function templateFont(value: unknown, fallback: TemplateFont): TemplateFont {
	return TEMPLATE_FONTS.includes(value as TemplateFont) ? (value as TemplateFont) : fallback;
}

const HEX_COLOUR = /^#[0-9a-f]{3,8}$/i;

/** Whether a value is a hex colour, the only form a template's colour takes. */
export function isHexColour(value: unknown): value is string {
	return typeof value === 'string' && HEX_COLOUR.test(value);
}

/** A config's colour, or the fallback when it is not a hex colour. See `templateFont`. */
export function templateColour(value: unknown, fallback: string): string;
export function templateColour(value: unknown, fallback: null): string | null;
export function templateColour(value: unknown, fallback: string | null): string | null {
	return isHexColour(value) ? value : fallback;
}

/**
 * The columns every kind has. `config` is deliberately unknown here: what it
 * means is the kind's business, and each kind's loader narrows it.
 */
export interface PresentationTemplateRow {
	id: number;
	kind: TemplateKind;
	name: string;
	slug: string;
	config: unknown;
}

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * URL for an uploaded asset file (served by the app's /assets/[uuid] route).
 *
 * Nothing for a value that is not a file id. An imported config can name
 * anything in an asset slot, and the result goes into `src`, `href` and
 * `url('…')`: a path with `..` in it would have the page request another
 * route of the app, and a quote would end the `url()`.
 */
export function assetUrl(fileId: string | null | undefined): string | null {
	return typeof fileId === 'string' && FILE_ID.test(fileId) ? `/assets/${fileId}` : null;
}
