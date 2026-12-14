import { describe, expect, it } from 'vitest';
import {
	gatedPath,
	isAdminApiPath,
	isAdminArea,
	isAdminPath,
	isApiPath,
	isAppWrite
} from '../gated-path';
import { isPublicApiRoute } from '../public-api-routes';

describe('gatedPath', () => {
	it.each([
		['/(app)/admin', '/admin'],
		['/(app)/admin/skill-ontology', '/admin/skill-ontology'],
		['/(app)/admin/(email)/emails', '/admin/emails'],
		['/(app)/admin/job-platforms/[id]', '/admin/job-platforms/[id]'],
		['/api/contacts/[id]', '/api/contacts/[id]'],
		['/(app)', '/'],
		['/', '/'],
		['/p/[slug]/resume', '/p/[slug]/resume']
	])('reads route %s as %s', (routeId, expected) => {
		expect(gatedPath(routeId, '/whatever/was/sent')).toBe(expected);
	});

	// The request that got through: the raw path names neither gate, the route
	// that matched does.
	it.each([
		['/%61dmin/skill-ontology', '/(app)/admin/skill-ontology'],
		['/admi%6E/emails', '/(app)/admin/(email)/emails'],
		['/%41dmin', '/(app)/admin']
	])('sees the admin route behind %s', (sent, routeId) => {
		expect(isAdminPath(sent)).toBe(false);
		expect(isAdminPath(gatedPath(routeId, sent))).toBe(true);
	});

	it.each([
		['/%61pi/contacts', '/api/contacts'],
		['/ap%69/import-tasks/7', '/api/import-tasks/[id]']
	])('sees the API route behind %s', (sent, routeId) => {
		expect(isApiPath(sent)).toBe(false);
		expect(isApiPath(gatedPath(routeId, sent))).toBe(true);
	});

	it('keeps a public API route public by its route id', () => {
		expect(isPublicApiRoute(gatedPath('/api/debug/run/[id]/screenshots/[file]', '/x'))).toBe(true);
		expect(isPublicApiRoute(gatedPath('/api/health', '/x'))).toBe(true);
		expect(isPublicApiRoute(gatedPath('/api/contacts/[id]', '/x'))).toBe(false);
	});

	it('falls back to the path that was sent when no route matched', () => {
		expect(gatedPath(null, '/api/nothing-here')).toBe('/api/nothing-here');
		expect(isApiPath(gatedPath(null, '/api/nothing-here'))).toBe(true);
	});

	it('does not take a route that only starts with the same letters', () => {
		expect(isAdminPath(gatedPath('/(app)/administration', '/x'))).toBe(false);
		expect(isApiPath(gatedPath('/apix/thing', '/x'))).toBe(false);
		expect(isAdminApiPath(gatedPath('/api/administration', '/x'))).toBe(false);
	});

	// The admin area is the pages and the endpoints behind them: one answer
	// for the gate and for the record of admin access.
	it.each([
		['/(app)/admin/users/[id]', true],
		['/(app)/admin/(email)/inbox', true],
		['/api/admin/session', true],
		['/api/admin/scraper-agent/[id]/hint', true],
		['/api/contacts/[id]', false],
		['/(app)/jobs/[id]', false],
		['/p/[slug]/resume', false]
	])('counts %s as the admin area: %s', (routeId, expected) => {
		expect(isAdminArea(gatedPath(routeId, '/whatever/was/sent'))).toBe(expected);
	});

	it('sees the admin endpoint behind a path spelled to hide it', () => {
		expect(isAdminArea('/api/%61dmin/session')).toBe(false);
		expect(isAdminArea(gatedPath('/api/admin/session', '/api/%61dmin/session'))).toBe(true);
	});
});

/**
 * A form action runs before any load, so the `(app)` layout's guard covers a
 * page and none of its actions. The hook asks this to cover them.
 */
describe('isAppWrite', () => {
	it('is a write under the app pages', () => {
		expect(isAppWrite('/(app)/data/connected-apps', 'POST')).toBe(true);
		expect(isAppWrite('/(app)/profile/(data)/edit', 'post')).toBe(true);
		expect(isAppWrite('/(app)/applications/[id]/activity/download', 'PUT')).toBe(true);
		expect(isAppWrite('/(app)/jobs/[id]', 'DELETE')).toBe(true);
	});

	it('is not a read', () => {
		for (const method of ['GET', 'HEAD', 'OPTIONS']) {
			expect(isAppWrite('/(app)/data/connected-apps', method)).toBe(false);
		}
	});

	it('is not a write anywhere else', () => {
		// The pages a shut-out account is sent to, sign-in, the public pages, and
		// the API, which has its own gate.
		for (const id of [
			'/(auth)/suspended',
			'/(auth)/accept-terms',
			'/(auth)/login',
			'/p/[slug]/portfolio/blog/[post]',
			'/api/contacts',
			'/(application)/x',
			null
		]) {
			expect(isAppWrite(id, 'POST')).toBe(false);
		}
	});
});
