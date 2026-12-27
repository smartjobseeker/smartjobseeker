/**
 * The ways to run sjs-browser in Docker, each as the text to paste: a compose
 * file, a `docker run` command, or the YAML of a TrueNAS custom app.
 *
 * All three describe the same container. What they must agree on is easy to
 * lose in one of them: the volume on /data holds the browser's sign-ins, and
 * the restart policy brings the container back after it stops itself to take
 * an update.
 */

export type DockerMethod = 'compose' | 'run' | 'truenas';

export const DOCKER_METHODS: readonly { id: DockerMethod; label: string }[] = [
	{ id: 'compose', label: 'Docker Compose' },
	{ id: 'run', label: 'Docker Run' },
	{ id: 'truenas', label: 'TrueNAS' }
];

export const SJS_BROWSER_IMAGE = 'gitaarik036/sjs-browser:latest';

/** Stands where the device key goes until there is one. */
export const DEVICE_KEY_PLACEHOLDER = 'your-api-key-here';

export interface DockerInstall {
	/** The tunnel URL of this instance (connect-target.ts). */
	serverUrl: string;
	deviceKey: string;
	/** The time zone and languages to report (sjs-browser-locale.ts). */
	env: Record<string, string>;
}

function environment({ serverUrl, deviceKey, env }: DockerInstall): [string, string][] {
	return [['SJS_SERVER_URL', serverUrl], ['SJS_API_TOKEN', deviceKey], ...Object.entries(env)];
}

/**
 * TrueNAS takes a compose file as it is. The one difference is the pull
 * policy: there is no `docker compose pull` to run there, so the app fetches
 * the image itself whenever it is deployed again.
 */
function composeFile(install: DockerInstall, { alwaysPull }: { alwaysPull: boolean }): string {
	return [
		'services:',
		'  sjs-browser:',
		`    image: ${SJS_BROWSER_IMAGE}`,
		...(alwaysPull ? ['    pull_policy: always'] : []),
		'    restart: unless-stopped',
		'    shm_size: "512m"',
		'    volumes:',
		'      - chrome_data:/data',
		'    environment:',
		...environment(install).map(([name, value]) => `      ${name}: "${value}"`),
		'    deploy:',
		'      resources:',
		'        limits:',
		'          memory: 2G',
		'          cpus: "2"',
		'',
		'volumes:',
		'  chrome_data:'
	].join('\n');
}

function runCommand(install: DockerInstall): string {
	return [
		'docker run -d',
		'--name sjs-browser',
		'--restart unless-stopped',
		'--shm-size 512m',
		'-v sjs_chrome_data:/data',
		...environment(install).map(([name, value]) => `-e ${name}="${value}"`),
		SJS_BROWSER_IMAGE
	].join(' \\\n  ');
}

export function dockerInstallText(method: DockerMethod, install: DockerInstall): string {
	if (method === 'run') return runCommand(install);
	return composeFile(install, { alwaysPull: method === 'truenas' });
}
