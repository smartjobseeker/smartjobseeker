import { describe, expect, test } from 'vitest';
import { DOCKER_METHODS, dockerInstallText, type DockerInstall } from './docker-install.ts';

const install: DockerInstall = {
	serverUrl: 'wss://sjs.example/tunnel',
	deviceKey: 'sjs_test',
	env: { TZ: 'Europe/Amsterdam', SJS_BROWSER_LANGUAGES: 'nl-NL,nl' }
};

describe('dockerInstallText', () => {
	test.each(DOCKER_METHODS)('$label keeps the sign-ins, restarts, and has the key', ({ id }) => {
		const text = dockerInstallText(id, install);
		expect(text).toMatch(/chrome_data:\/data/);
		expect(text).toMatch(/restart:? unless-stopped/);
		expect(text).toMatch(/shm[_-]size:? "?512m/);
		for (const value of [install.serverUrl, install.deviceKey, ...Object.values(install.env)]) {
			expect(text).toContain(`"${value}"`);
		}
	});

	test('the compose file puts every variable under environment', () => {
		expect(dockerInstallText('compose', install)).toContain(
			[
				'    environment:',
				'      SJS_SERVER_URL: "wss://sjs.example/tunnel"',
				'      SJS_API_TOKEN: "sjs_test"',
				'      TZ: "Europe/Amsterdam"',
				'      SJS_BROWSER_LANGUAGES: "nl-NL,nl"',
				'    deploy:'
			].join('\n')
		);
	});

	test.each(['compose', 'truenas'] as const)('%s: a heavy site fits in the memory', (method) => {
		const [, limit] = dockerInstallText(method, install).match(/memory: (\d+)G/)!;
		expect(Number(limit)).toBeGreaterThanOrEqual(4);
	});

	test('TrueNAS gets the compose file plus a pull policy', () => {
		const compose = dockerInstallText('compose', install);
		const truenas = dockerInstallText('truenas', install);
		expect(compose).not.toContain('pull_policy');
		expect(truenas.replace('    pull_policy: always\n', '')).toBe(compose);
	});

	test.each(DOCKER_METHODS)('$label: the code updates itself unless turned off', ({ id }) => {
		expect(dockerInstallText(id, install)).not.toContain('SJS_BROWSER_CHANNEL');
		expect(dockerInstallText(id, { ...install, updateCode: false })).toMatch(
			/SJS_BROWSER_CHANNEL(: |=)"disabled"/
		);
	});

	test.each(['compose', 'run'] as const)('%s: the updater keeps to its own scope', (method) => {
		const text = dockerInstallText(method, { ...install, updateImage: true });
		// On the browser and on the updater itself, or another Watchtower stops it.
		expect(text.match(/com\.centurylinklabs\.watchtower\.scope=sjs-browser/g)).toHaveLength(2);
		expect(text).toMatch(/WATCHTOWER_SCOPE(: |=)"sjs-browser"/);
		expect(text).toContain('nickfedor/watchtower');
		// Its schedule is in the person's own time zone, like the browser.
		expect(text.match(/TZ(: |=)"Europe\/Amsterdam"/g)).toHaveLength(2);
	});

	test('nothing gets the Docker socket unless asked, and TrueNAS never does', () => {
		for (const { id } of DOCKER_METHODS) {
			expect(dockerInstallText(id, install)).not.toContain('docker.sock');
		}
		expect(dockerInstallText('truenas', { ...install, updateImage: true })).toBe(
			dockerInstallText('truenas', install)
		);
	});

	test('the run command continues on every line but the last, which is the image', () => {
		const lines = dockerInstallText('run', { ...install, env: {} }).split('\n');
		expect(lines.slice(0, -1).every((line) => line.endsWith(' \\'))).toBe(true);
		expect(lines.at(-1)?.trim()).toBe('ghcr.io/smartjobseeker/sjs-browser:latest');
	});
});
