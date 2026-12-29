import { describe, expect, it } from 'vitest';
import {
	blockNoticeNeeded,
	signInHelp,
	signInNoticeForNewTask,
	signInStateOn,
	signInStep,
	signInStepCopy,
	signInSummary,
	signsInFirst
} from './sign-in';

const found = (apiKeyId: number, signedIn: boolean) => ({ apiKeyId, signedIn });

describe('signsInFirst', () => {
	const site = { login_page_url: 'https://jobs.example.com/login', sign_in_first: true };

	it('takes the site saying so and a page to do it on', () => {
		expect(signsInFirst(site)).toBe(true);
		expect(signsInFirst({ ...site, sign_in_first: false })).toBe(false);
		expect(signsInFirst({ ...site, login_page_url: null })).toBe(false);
	});

	it('is never so for a feed, which no browser opens, or without a site', () => {
		expect(signsInFirst({ ...site, fetch_mode: 'feed' })).toBe(false);
		expect(signsInFirst(null)).toBe(false);
	});
});

describe('signInStateOn', () => {
	it('goes by the device a run would use', () => {
		const both = [found(50, true), found(51, false)];
		expect(signInStateOn(50, both)).toBe('signed_in');
		expect(signInStateOn(51, both)).toBe('signed_out');
		expect(signInStateOn(52, both)).toBeNull();
	});

	it('goes by any of them while the device is not known', () => {
		expect(signInStateOn(null, [found(50, false), found(51, true)])).toBe('signed_in');
		expect(signInStateOn(null, [found(50, false)])).toBe('signed_out');
		expect(signInStateOn(null, [])).toBeNull();
	});
});

describe('signInSummary', () => {
	// Before, a task on an open site read "Runs without signing in", also to
	// somebody who had just signed in there.
	it('says what was found, on any site', () => {
		expect(signInSummary('signed_in', true)).toBe('Signed in');
		expect(signInSummary('signed_in', false, 'Home NAS')).toBe('Signed in on Home NAS');
		expect(signInSummary('signed_out', true)).toBe('Not signed in');
		expect(signInSummary(null, true)).toBe('Not checked yet');
	});

	it('adds that it is optional where a run goes in without', () => {
		expect(signInSummary('signed_out', false)).toBe('Not signed in · optional');
		expect(signInSummary(null, false)).toBe('Not checked yet · optional');
	});
});

describe('signInHelp', () => {
	it('names the site, and says where the password stays', () => {
		for (const first of [true, false]) {
			expect(signInHelp(first, 'LinkedIn')).toMatch(/LinkedIn.*password never leaves/);
		}
		expect(signInHelp(false, null)).toMatch(/^This site shows its jobs to anyone/);
	});
});

describe('signInNoticeForNewTask', () => {
	it('says the sign-in can be done before the first run', () => {
		const notice = signInNoticeForNewTask('Indeed');
		expect(notice).toContain('Indeed');
		expect(notice).toMatch(/before the first run/i);
	});

	it('no longer points at stored credentials, which do not exist', () => {
		expect(signInNoticeForNewTask('Indeed')).not.toMatch(/stored credentials/i);
	});
});

describe('signInStep', () => {
	const gated = {
		signInFirst: true,
		usesDevice: true,
		deviceId: 50,
		deviceConnected: true,
		found: []
	};

	it('asks when no run has found the device signed in', () => {
		expect(signInStep(gated)).toBe('now');
		// The laptop's cookies are not the NAS's.
		expect(signInStep({ ...gated, found: [found(51, true)] })).toBe('now');
	});

	it('asks again when the last run found it signed out', () => {
		expect(signInStep({ ...gated, found: [found(50, false)] })).toBe('now');
	});

	it('stops asking once one has', () => {
		expect(signInStep({ ...gated, found: [found(50, true)] })).toBeNull();
	});

	it('comes after connecting a device', () => {
		const offline = { ...gated, deviceConnected: false };
		expect(signInStep(offline)).toBe('after_device');
		expect(signInStep({ ...offline, deviceId: null })).toBe('after_device');
	});

	it('does not ask while the device it would run on is unknown but another is signed in', () => {
		const offline = { ...gated, deviceId: null, deviceConnected: false };
		expect(signInStep({ ...offline, found: [found(50, true)] })).toBeNull();
	});

	it('stays away where a run signs in to nothing, or not on a device', () => {
		expect(signInStep({ ...gated, signInFirst: false })).toBeNull();
		expect(signInStep({ ...gated, usesDevice: false })).toBeNull();
	});
});

describe('signInStepCopy', () => {
	const first = { platformName: 'LinkedIn', scheduled: false, opened: false };

	it('says what the sign-in is for', () => {
		expect(signInStepCopy(first).title).toBe('Sign in to LinkedIn to import jobs');
	});

	it('says what happens otherwise, which differs for a scheduled run', () => {
		expect(signInStepCopy(first).detail).toMatch(/waits for you/);
		expect(signInStepCopy({ ...first, scheduled: true }).detail).toMatch(/fails/);
	});

	it('sends a desktop app user to the app, which alone can open its browser', () => {
		expect(signInStepCopy({ ...first, desktopApp: true }).detail).toMatch(
			/"Open Browser" in the desktop app/
		);
	});

	it('says what is next once the page is open', () => {
		const opened = signInStepCopy({ ...first, platformName: null, opened: true });
		expect(opened.detail).toMatch(/^This site's sign-in page is open.*start the import\.$/);
	});
});

describe('blockNoticeNeeded', () => {
	const block = {
		kind: 'auth_password',
		switchedOff: false,
		checking: false,
		step: null,
		stepHidden: false,
		deviceId: 50,
		found: []
	};

	it('leaves a missing sign-in to the step that asks for it', () => {
		expect(blockNoticeNeeded({ ...block, step: 'now' })).toBe(false);
		expect(blockNoticeNeeded({ ...block, step: 'after_device' })).toBe(false);
	});

	it('is quiet once the user signed in, and while the device is looked up', () => {
		expect(blockNoticeNeeded({ ...block, found: [found(50, true)] })).toBe(false);
		expect(blockNoticeNeeded({ ...block, checking: true })).toBe(false);
	});

	it('explains the sign-in where no step asks for it', () => {
		expect(blockNoticeNeeded(block)).toBe(true);
	});

	it('explains it while other setup takes the place of the step', () => {
		expect(blockNoticeNeeded({ ...block, step: 'now', stepHidden: true })).toBe(true);
	});

	it('does not take another device for the one that is signed in', () => {
		const other = [found(51, true)];
		expect(blockNoticeNeeded({ ...block, found: other })).toBe(true);
		expect(blockNoticeNeeded({ ...block, deviceId: null, found: other })).toBe(true);
	});

	it('always explains another cause, and a task that was switched off', () => {
		expect(blockNoticeNeeded({ ...block, kind: 'auth_captcha', step: 'now' })).toBe(true);
		expect(blockNoticeNeeded({ ...block, switchedOff: true, step: 'now' })).toBe(true);
	});

	it('has nothing to explain without a block', () => {
		expect(blockNoticeNeeded({ ...block, kind: null })).toBe(false);
	});
});
