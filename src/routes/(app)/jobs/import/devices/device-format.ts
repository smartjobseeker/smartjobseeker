/** What the device pages show about a device: its versions, and when it was last heard of. */

export interface DeviceStatus {
	apiKeyId: number;
	apiKeyName: string;
	connectedAt: string;
	lastHeartbeat: string;
	/** App code — auto-updates from the release tarball on every boot. */
	clientVersion: string;
	/** The image under it, which only moves on a pull. See staleImage(). */
	imageVersion?: string;
	/** It can't keep people apart, or not yet, so nobody else is given its browser. */
	ownerOnly?: boolean;
	/** It runs the desktop app, not the browser image. */
	desktop?: boolean;
}

/** What the device's owner is told when nobody else is given its browser. */
export function ownerOnlyNote(status: Pick<DeviceStatus, 'ownerOnly' | 'desktop'>): string | null {
	if (!status.ownerOnly) return null;
	return status.desktop
		? "Only you can see this browser. People you share it with can import on it, but if a site asks them to sign in or prove they're human, you have to do that here."
		: "Only you can open this browser. People you share it with can import on it, and can open it once you've updated its image.";
}

export interface PreferredDevice extends DeviceStatus {
	isShared: boolean;
	ownerLabel: string | null;
}

export function formatDate(date: Date | string | null): string {
	if (!date) return 'Never';
	const d = typeof date === 'string' ? new Date(date) : date;
	return d.toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});
}

/**
 * The image version, but only when it is worth showing.
 *
 * A device reports two versions. The app auto-updates from the release
 * tarball on every boot; the image under it — Chrome, Node, base OS — moves
 * only when the host pulls. Showing both always would put a second, usually
 * identical number in every row, so this returns one only when they
 * disagree, which is the entire signal.
 *
 * Why it exists: `:latest` sat on sjs-browser v1.0.1 from 2026-07-11 while
 * instances auto-updated their app code to v1.0.4 and reported *that*. A
 * Chrome version pin shipped in v1.0.2 never arrived, and no readout
 * anywhere said so.
 *
 * `unknown` is not a mismatch — it means a client older than v1.0.5 that
 * cannot report its image at all. Flagging that as stale would be a
 * permanent false alarm on exactly the devices least able to answer.
 */
export function staleImage(d: { clientVersion: string; imageVersion?: string }): string | null {
	if (!d.imageVersion || d.imageVersion === 'unknown') return null;
	if (d.imageVersion === d.clientVersion) return null;
	return d.imageVersion;
}

export function formatRelativeTime(dateStr: string): string {
	const d = new Date(dateStr);
	const now = new Date();
	const diffMs = now.getTime() - d.getTime();
	const diffMins = Math.floor(diffMs / 60000);
	if (diffMins < 1) return 'just now';
	if (diffMins < 60) return `${diffMins}m ago`;
	const diffHours = Math.floor(diffMs / 3600000);
	if (diffHours < 24) return `${diffHours}h ago`;
	return formatDate(dateStr);
}
