import { describe, expect, it } from 'vitest';
import {
	isAddress,
	isPublicMailProvider,
	mailboxOf,
	registeredDomain,
	sameProviderDomains
} from '../mailbox';

describe('mailboxOf', () => {
	it.each([
		['Alex+jobs@Acme.io', 'alex@acme.io'],
		[' alex@acme.io. ', 'alex@acme.io'],
		['alex+a+b@acme.io', 'alex@acme.io'],
		['a.l.e.x+1@gmail.com', 'alex@gmail.com'],
		['alex@googlemail.com', 'alex@gmail.com'],
		['al-e_x@pm.me', 'alex@proton.me'],
		['alex@protonmail.ch', 'alex@proton.me'],
		['jobs@alex.fastmail.com', 'alex@fastmail.com'],
		['alex+jobs@fastmail.com', 'alex@fastmail.com'],
		['alex-jobs@yahoo.com', 'alex@yahoo.com'],
		['alex-jobs@yahoo.co.uk', 'alex@yahoo.co.uk'],
		['alex@me.com', 'alex@icloud.com'],
		['alex-morgan@ya.ru', 'alex.morgan@yandex.ru']
	])('reads %s as %s', (address, mailbox) => {
		expect(mailboxOf(address)).toBe(mailbox);
	});

	it('keeps what a provider does tell apart', () => {
		expect(mailboxOf('a.morgan@acme.io')).not.toBe(mailboxOf('amorgan@acme.io'));
		expect(mailboxOf('a-morgan@gmail.com')).not.toBe(mailboxOf('amorgan@gmail.com'));
		expect(mailboxOf('a.morgan@yandex.ru')).not.toBe(mailboxOf('amorgan@yandex.ru'));
		expect(mailboxOf('alex@yahoo.de')).not.toBe(mailboxOf('alex@yahoo.com'));
		expect(mailboxOf('alex@posteo.net')).not.toBe(mailboxOf('alex@posteo.de'));
		expect(mailboxOf('a-morgan@acme.io')).toBe('a-morgan@acme.io');
		expect(mailboxOf('a-morgan@yahoo.acme.io')).toBe('a-morgan@yahoo.acme.io');
		expect(mailboxOf('jobs@alex.acme.io')).toBe('jobs@alex.acme.io');
		expect(mailboxOf('jobs@a.b.fastmail.com')).toBe('jobs@a.b.fastmail.com');
	});

	it('leaves something to compare of an address that is all tag, or none', () => {
		expect(mailboxOf('+tag@acme.io')).toBe('+tag@acme.io');
		expect(mailboxOf('not an address')).toBe('not an address');
	});

	it('knows the names one provider goes by', () => {
		expect(sameProviderDomains('gmail.com')).toContain('googlemail.com');
		expect(sameProviderDomains('acme.io')).toEqual(['acme.io']);
	});
});

describe('isAddress', () => {
	it('takes one plain address and nothing around it', () => {
		expect(isAddress('alex+jobs@acme.io')).toBe(true);
		for (const other of [
			'alex+, sam@evil.io, x@acme.io',
			'alex+<b>hi</b>@acme.io',
			'Alex <alex@acme.io>',
			'alex@acme.io\nBcc: sam@evil.io',
			'alex',
			7,
			null
		]) {
			expect(isAddress(other)).toBe(false);
		}
	});
});

describe('registeredDomain', () => {
	it.each([
		['a@acme.io', 'acme.io'],
		['a@one.two.acme.io', 'acme.io'],
		['a@mail.acme.co.uk', 'acme.co.uk'],
		['a@acme.co.uk', 'acme.co.uk'],
		['a@co.uk', 'co.uk'],
		// A name that only looks like a shared second level is one owner's.
		['a@b.web.nl', 'web.nl'],
		// Names given away below a host's own domain share that domain.
		['a@somebody.github.io', 'github.io'],
		['a@Mail.Acme.COM.', 'acme.com']
	])('of %s is %s', (address, domain) => {
		expect(registeredDomain(address)).toBe(domain);
	});

	it('is nothing without a domain', () => {
		expect(registeredDomain('alex')).toBeNull();
		expect(registeredDomain('alex@')).toBeNull();
	});
});

describe('isPublicMailProvider', () => {
	it.each(['gmail.com', 'hotmail.co.uk', 'live.nl', 'yahoo.com.br', 'posteo.net'])(
		'knows %s',
		(domain) => expect(isPublicMailProvider(domain)).toBe(true)
	);
	it.each(['acme.io', 'gmail.acme.io', 'yahoo.acme.io', 'live.zz', 'hotmail.co.zz', ''])(
		'does not take %s for one',
		(domain) => expect(isPublicMailProvider(domain)).toBe(false)
	);
});
