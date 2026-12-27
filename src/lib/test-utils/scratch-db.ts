/**
 * The scratch database a `*-db.test.ts` file builds from the migrations, and
 * drops when it is done.
 *
 * They need a Postgres server they may create databases on, named by
 * SJS_POSTGRES_URL_HOST. Without the variable they skip, so the unit tests run
 * on a machine that has none. A server that is named and does not answer is an
 * error, and so is a CI run that names none: skipping there would pass a run in
 * which none of them ran.
 */
import { resolve } from 'node:path';
import pg from 'pg';
import { describe } from 'vitest';

// Read once: each test file points the variable at its scratch database later.
const baseUrl = process.env.SJS_POSTGRES_URL_HOST;

/** oss's migrations, also for cloud's tests, which run from more than one place. */
export const MIGRATIONS = resolve(import.meta.dirname, '../../../drizzle');

/** The same server, another database. */
export function urlFor(database: string): string {
	if (!baseUrl) throw new Error('SJS_POSTGRES_URL_HOST is not set.');
	const url = new URL(baseUrl);
	url.pathname = `/${database}`;
	return url.toString();
}

async function serverAnswers(): Promise<boolean> {
	if (!baseUrl) {
		if (process.env.CI) {
			throw new Error('SJS_POSTGRES_URL_HOST is not set, so the database tests cannot run.');
		}
		return false;
	}
	const probe = new pg.Client({ connectionString: urlFor('postgres') });
	try {
		await probe.connect();
	} catch (cause) {
		throw new Error('SJS_POSTGRES_URL_HOST names a Postgres server that does not answer.', {
			cause
		});
	}
	await probe.end();
	return true;
}

/** `describe`, or `describe.skip` where no server is named. */
export const describeDb: typeof describe.skip = (await serverAnswers()) ? describe : describe.skip;

/**
 * Create the scratch database `name`, empty, and return the connection that
 * drops it again.
 *
 * That connection holds a lock on the name until it closes. Two runs on one
 * server, which happens when two people or agents share a dev stack, would
 * otherwise drop each other's database halfway; now the second one waits.
 */
export async function openScratch(name: string): Promise<pg.Client> {
	const admin = new pg.Client({ connectionString: urlFor('postgres') });
	await admin.connect();
	await admin.query('SELECT pg_advisory_lock(hashtext($1))', [name]);
	await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
	await admin.query(`CREATE DATABASE ${name}`);
	return admin;
}
