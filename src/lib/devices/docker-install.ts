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

export const SJS_BROWSER_IMAGE = 'ghcr.io/smartjobseeker/sjs-browser:latest';

/** Stands where the device key goes until there is one. */
export const DEVICE_KEY_PLACEHOLDER = 'your-api-key-here';

export interface DockerInstall {
	/** The tunnel URL of this instance (connect-target.ts). */
	serverUrl: string;
	deviceKey: string;
	/** The time zone and languages to report (sjs-browser-locale.ts). */
	env: Record<string, string>;
	/**
	 * False stops the container from fetching new SJS code itself. Only then is
	 * it in the text: updating is the image's own default.
	 */
	updateCode?: boolean;
	/** Add an updater that pulls new images. TrueNAS has its own, so not there. */
	updateImage?: boolean;
}

/** Watchtower's maintained fork: the original was archived in December 2025. */
const UPDATER_IMAGE = 'nickfedor/watchtower';

/**
 * Keeps the updater to these two containers. Without a scope it would update
 * everything on the machine, and stop a Watchtower that already runs there. It
 * needs the label itself too, or that other one stops it.
 */
const UPDATER_SCOPE = 'sjs-browser';
const UPDATER_LABEL = `com.centurylinklabs.watchtower.scope=${UPDATER_SCOPE}`;

/** At night where the person lives, as an update restarts the browser. */
function updaterEnvironment({ env }: DockerInstall): [string, string][] {
	return [
		['WATCHTOWER_SCOPE', UPDATER_SCOPE],
		['WATCHTOWER_SCHEDULE', '17 4 * * *'],
		['WATCHTOWER_CLEANUP', 'true'],
		...(env.TZ ? [['TZ', env.TZ] as [string, string]] : [])
	];
}

function environment({
	serverUrl,
	deviceKey,
	env,
	updateCode = true
}: DockerInstall): [string, string][] {
	return [
		['SJS_SERVER_URL', serverUrl],
		['SJS_API_TOKEN', deviceKey],
		...Object.entries(env),
		...(updateCode ? [] : [['SJS_BROWSER_CHANNEL', 'disabled'] as [string, string]])
	];
}

/**
 * A LinkedIn import took 2.2 GB on a NAS (measured 2026-12-29). With less than
 * that the system kills the page it is reading, which 2G did.
 */
const MEMORY_LIMIT = '4G';

/**
 * TrueNAS takes a compose file as it is. The one difference is the pull
 * policy: there is no `docker compose pull` to run there, so the app fetches
 * the image itself whenever it is deployed again.
 */
function composeFile(install: DockerInstall, { alwaysPull }: { alwaysPull: boolean }): string {
	const updateImage = install.updateImage && !alwaysPull;
	const labels = ['    labels:', `      - "${UPDATER_LABEL}"`];
	return [
		'services:',
		'  sjs-browser:',
		`    image: ${SJS_BROWSER_IMAGE}`,
		...(alwaysPull ? ['    pull_policy: always'] : []),
		'    restart: unless-stopped',
		'    shm_size: "512m"',
		...(updateImage ? labels : []),
		'    volumes:',
		'      - chrome_data:/data',
		'    environment:',
		...environment(install).map(([name, value]) => `      ${name}: "${value}"`),
		'    deploy:',
		'      resources:',
		'        limits:',
		`          memory: ${MEMORY_LIMIT}`,
		'          cpus: "2"',
		...(updateImage
			? [
					'',
					'  updater:',
					`    image: ${UPDATER_IMAGE}`,
					'    restart: unless-stopped',
					...labels,
					'    volumes:',
					'      - /var/run/docker.sock:/var/run/docker.sock',
					'    environment:',
					...updaterEnvironment(install).map(([name, value]) => `      ${name}: "${value}"`)
				]
			: []),
		'',
		'volumes:',
		'  chrome_data:'
	].join('\n');
}

function runCommand(install: DockerInstall): string {
	const label = `--label ${UPDATER_LABEL}`;
	const browser = [
		'docker run -d',
		'--name sjs-browser',
		'--restart unless-stopped',
		'--shm-size 512m',
		'-v sjs_chrome_data:/data',
		...(install.updateImage ? [label] : []),
		...environment(install).map(([name, value]) => `-e ${name}="${value}"`),
		SJS_BROWSER_IMAGE
	].join(' \\\n  ');
	if (!install.updateImage) return browser;

	const updater = [
		'docker run -d',
		'--name sjs-browser-updater',
		'--restart unless-stopped',
		'-v /var/run/docker.sock:/var/run/docker.sock',
		label,
		...updaterEnvironment(install).map(([name, value]) => `-e ${name}="${value}"`),
		UPDATER_IMAGE
	].join(' \\\n  ');
	return `${browser}\n\n${updater}`;
}

export function dockerInstallText(method: DockerMethod, install: DockerInstall): string {
	if (method === 'run') return runCommand(install);
	return composeFile(install, { alwaysPull: method === 'truenas' });
}
