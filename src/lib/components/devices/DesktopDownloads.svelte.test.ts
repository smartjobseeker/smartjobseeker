import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { DesktopDownloads as Downloads } from '#lib/server/desktop-release.ts';

const track = vi.hoisted(() => vi.fn());
vi.mock('#lib/tools/analytics.ts', () => ({ track }));

const { default: DesktopDownloads } = await import('./DesktopDownloads.svelte');

/**
 * The funnel event each installer button sends.
 *
 * It is the only count of what a visitor went on to fetch: the files are
 * served by the release host, which reports nothing back per page.
 */

const file = (name: string) => ({
	name,
	url: `https://downloads.example/${name}`,
	size: 9_000_000
});

const downloads: Downloads = {
	version: '1.2.3',
	macArm: file('app_aarch64.dmg'),
	macIntel: file('app_x64.dmg'),
	windowsExe: file('app-setup.exe'),
	windowsMsi: file('app.msi'),
	linuxAppImage: file('app.AppImage'),
	linuxDeb: file('app.deb'),
	linuxRpm: null
};

beforeEach(() => track.mockClear());

describe('DesktopDownloads', () => {
	test('names the system, the installer and the page it was taken from', async () => {
		render(DesktopDownloads, { downloads: Promise.resolve(downloads), prominent: true });

		await fireEvent.click(await screen.findByRole('link', { name: /Windows installer/ }));
		expect(track).toHaveBeenLastCalledWith('download_clicked', {
			os: 'windows',
			file: 'exe',
			from: 'download'
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Linux' }));
		await fireEvent.click(await screen.findByRole('link', { name: /\.deb/ }));
		expect(track).toHaveBeenLastCalledWith('download_clicked', {
			os: 'linux',
			file: 'deb',
			from: 'download'
		});
	});

	test('says so when the button leads to the releases page instead of a file', async () => {
		render(DesktopDownloads, {
			downloads: Promise.resolve({ ...downloads, macArm: null })
		});

		await fireEvent.click(screen.getByRole('button', { name: 'macOS' }));
		await fireEvent.click(await screen.findByRole('link', { name: /Apple Silicon/ }));
		expect(track).toHaveBeenLastCalledWith('download_clicked', {
			os: 'mac',
			file: 'releases',
			from: 'devices'
		});
	});
});
