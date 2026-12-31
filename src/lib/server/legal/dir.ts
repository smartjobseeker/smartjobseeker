/** The deployment's own directory of texts, beside the app: see `texts.ts`. */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getEnv } from '#lib/tools/get-env.ts';

export function legalDir(): string {
	return getEnv('SJS_LEGAL_DIR', '') || resolve(process.cwd(), 'legal');
}

/** A file of it, or null when it isn't there. */
export function readOptional(name: string): string | null {
	try {
		return readFileSync(join(legalDir(), name), 'utf8');
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
		throw e;
	}
}
