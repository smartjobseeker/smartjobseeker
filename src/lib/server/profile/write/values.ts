/**
 * Checks the values of a write, and compares them with what is stored.
 */
import { z } from 'zod';
import { coerceFields } from '#lib/server/utils/field-kinds.ts';
import { formatZodError } from '#lib/server/validation/api-schemas.ts';
import { fieldKinds, type ProfileResource, type ProfileResourceName } from '../resources';
import { type WriteResult, resourceFor, refuse, labelFor } from './types';

/**
 * Run the declared schema, then the required-field rule the schema cannot
 * express.
 *
 * The schemas mark identity fields `.optional()` so a partial patch may leave
 * them out, which means the schema alone cannot tell "not mentioned" from
 * "cleared". `mustBeComplete` is what separates them: a create needs every
 * required field, an update only needs the ones it actually mentions to be
 * non-empty.
 */
export function validatePatch(
	name: ProfileResourceName,
	input: Record<string, unknown>,
	mustBeComplete = false
): WriteResult<{ values: Record<string, unknown> }> {
	return validate(resourceFor(name), input, mustBeComplete);
}

export function validate(
	resource: ProfileResource,
	input: Record<string, unknown>,
	mustBeComplete: boolean
): WriteResult<{ values: Record<string, unknown> }> {
	const parsed = resource.schema.safeParse(input);
	if (!parsed.success) {
		return refuse('invalid', formatZodError(parsed.error as z.ZodError));
	}

	const coerced = coerceFields(fieldKinds(resource), parsed.data as Record<string, unknown>);
	if (!coerced.ok) return refuse('invalid', coerced.error);

	// A declared vocabulary that nothing checks is a lie the next reader
	// believes — and the model reading it in a contract is the next reader.
	for (const [field, spec] of Object.entries(resource.fields)) {
		if (!spec.allowed || !(field in coerced.values)) continue;
		const value = coerced.values[field];
		if (value === null || spec.allowed.includes(String(value))) continue;
		return refuse('invalid', `${labelFor(field)} must be one of: ${spec.allowed.join(', ')}`);
	}

	for (const field of resource.required) {
		const mentioned = field in coerced.values;
		if (!mentioned) {
			if (mustBeComplete) return refuse('invalid', `${labelFor(field)} is required`);
			continue;
		}
		if (coerced.values[field] === null) {
			return refuse('invalid', `${labelFor(field)} is required`);
		}
	}

	return { ok: true, values: coerced.values };
}

/**
 * Substitute an empty string wherever the database refuses null.
 *
 * `absent` is what a create needs and an update must not do: a create has to
 * supply every non-nullable column, because these have no default and the
 * insert would fail on the ones the form never showed. An update supplies only
 * what it was given, so a column it did not mention keeps whatever it holds.
 */
export function withoutNulls(
	resource: ProfileResource,
	values: Record<string, unknown>,
	absent: 'fill' | 'leave'
): Record<string, unknown> {
	const filled = { ...values };

	for (const column of resource.notNullColumns) {
		const mentioned = column in filled;
		if (!mentioned && absent === 'leave') continue;
		if (filled[column] === null || !mentioned) filled[column] = '';
	}

	return filled;
}

/**
 * The value as it would be compared, so a column and a wire value can agree.
 *
 * Only dates need it: a date column reads back as a Date where a JSON body
 * carries "YYYY-MM-DD", and the two spell the same day.
 */
function comparableStored(value: unknown): unknown {
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	return value ?? null;
}

export function sameStored(a: unknown, b: unknown): boolean {
	const x = comparableStored(a);
	const y = comparableStored(b);
	if (Array.isArray(x) || Array.isArray(y)) {
		if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
		return x.every((value, index) => sameStored(value, y[index]));
	}
	return x === y;
}
