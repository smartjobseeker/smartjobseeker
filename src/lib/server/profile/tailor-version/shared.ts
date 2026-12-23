/**
 * Reading a loaded profile, for the files beside this one.
 */
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import type { Candidate } from '#lib/tailoring.ts';

export type ProfileRow = NonNullable<Awaited<ReturnType<typeof getProfileByIdentifier>>>;

export function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

export function asStringArray(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** How an override row is keyed: entity ids are per table, so the type is part of it. */
export function refKey(candidate: Pick<Candidate, 'entityType' | 'entityId'>): string {
	return `${candidate.entityType}:${candidate.entityId}`;
}

export function yearOf(value: unknown): string {
	const raw = value instanceof Date ? value.toISOString() : text(value);
	return raw.slice(0, 4);
}
