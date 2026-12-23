/**
 * The database schema, one file per domain in `schema/`.
 *
 * Import tables from here, not from the files behind it: drizzle-kit reads this
 * path, and tests mock it. A new table goes in the file of its domain, with its
 * row type under it. Files may refer to each other's tables freely, because
 * drizzle reads foreign keys and indexes only once everything has loaded.
 */

export * from './schema/sequences';
export * from './schema/accounts';
export * from './schema/billing';
export * from './schema/profile';
export * from './schema/experience';
export * from './schema/skills';
export * from './schema/versions';
export * from './schema/jobs';
export * from './schema/scraping';
export * from './schema/applications';
export * from './schema/assistant';
export * from './schema/texts';
export * from './schema/files';
export * from './schema/sharing';
export * from './schema/feedback';
export * from './schema/email';
export * from './schema/settings';
