/**
 * The time zone and languages a browser device (the sjs-browser image) is
 * told to report, in the command that starts it.
 *
 * A browser in a container reports UTC and en-US unless told otherwise, and a
 * job site's bot check sees that next to a home address. So the command
 * carries the person's own: `TZ` and `SJS_BROWSER_LANGUAGES`, which the
 * image's launcher hands to Chrome. They go into a shell command and a compose
 * file, so only values of the shape a time zone or a language tag has get
 * through; anything else is left out and the device keeps its default.
 */

export interface DeviceLocale {
	/** An IANA time zone, as `Europe/Amsterdam`. */
	timezone: string | null;
	/** Language tags in order of preference, as `nl-NL,nl,en-US,en`. */
	languages: string | null;
}

const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** As many as a browser's language list usually holds. */
const MAX_LANGUAGES = 6;

/** The time zone, when it is one the runtime knows. */
export function deviceTimeZone(value: string | null | undefined): string | null {
	const zone = value?.trim();
	if (!zone || zone.length > 64 || !TIME_ZONE.test(zone)) return null;
	try {
		new Intl.DateTimeFormat('en', { timeZone: zone });
		return zone;
	} catch {
		return null;
	}
}

/**
 * The languages as a list for `SJS_BROWSER_LANGUAGES`: valid tags only, each
 * once, and a regional tag followed by its language when the list lacks it
 * (`nl-NL` becomes `nl-NL,nl`), as Chrome lists them itself.
 */
export function deviceLanguages(tags: readonly (string | null | undefined)[]): string | null {
	const out: string[] = [];
	const has = (tag: string) => out.some((t) => t.toLowerCase() === tag.toLowerCase());
	for (const raw of tags) {
		const tag = raw?.trim();
		if (!tag || !LANGUAGE_TAG.test(tag) || has(tag)) continue;
		out.push(tag);
		const base = tag.split('-')[0];
		if (
			base !== tag &&
			!has(base) &&
			!tags.some((t) => t?.trim().toLowerCase() === base.toLowerCase())
		) {
			out.push(base);
		}
	}
	return out.length ? out.slice(0, MAX_LANGUAGES).join(',') : null;
}

/** The variables for the device's environment, without the ones not known. */
export function deviceLocaleEnv(locale: DeviceLocale): Record<string, string> {
	return {
		...(locale.timezone ? { TZ: locale.timezone } : {}),
		...(locale.languages ? { SJS_BROWSER_LANGUAGES: locale.languages } : {})
	};
}
