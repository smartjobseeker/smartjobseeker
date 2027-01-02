import { expect, it } from 'vitest';
import { slugRefusal } from '../slug-rules.ts';

it.each([
	'support',
	'account-security',
	'support-amsterdam',
	'sign-in-acme',
	'support-2',
	'sign-in',
	'log-in',
	'help-desk',
	'your-account',
	'my-account',
	'tech-support',
	'user-login',
	'secure-login-portal',
	'member-billing',
	'smart-job-seeker',
	'smartjobseeker-careers',
	'12345'
])('refuses %s', (slug) => {
	expect(slugRefusal(slug)).toEqual(expect.any(String));
});

it.each([
	'alex-morgan',
	'jane-security-engineer',
	'alex-2',
	'sam-help',
	'in-young',
	'max-sign',
	'my-nguyen',
	'alex-web',
	'up'
])('allows %s', (slug) => {
	expect(slugRefusal(slug)).toBeNull();
});
