// The part of noVNC's RFB client that VncView uses. The package ships no types
// (it is plain ES modules), and DefinitelyTyped's lag behind its releases.
// Its API is documented in node_modules/@novnc/novnc/docs/API.md.
declare module '@novnc/novnc' {
	export interface RFBCredentials {
		username?: string;
		password?: string;
		target?: string;
	}

	export interface RFBOptions {
		shared?: boolean;
		credentials?: RFBCredentials;
		repeaterID?: string;
		wsProtocols?: string[];
	}

	/**
	 * Events, all CustomEvents: `connect`, `disconnect` ({ clean }),
	 * `credentialsrequired` ({ types }), `securityfailure` ({ status, reason }),
	 * `clipboard` ({ text }), `bell`, `desktopname` ({ name }), `capabilities`.
	 */
	export default class RFB extends EventTarget {
		constructor(target: HTMLElement, urlOrChannel: string | WebSocket, options?: RFBOptions);
		viewOnly: boolean;
		focusOnClick: boolean;
		clipViewport: boolean;
		dragViewport: boolean;
		scaleViewport: boolean;
		resizeSession: boolean;
		showDotCursor: boolean;
		background: string;
		qualityLevel: number;
		compressionLevel: number;
		disconnect(): void;
		sendCredentials(credentials: RFBCredentials): void;
		sendKey(keysym: number, code: string | null, down?: boolean): void;
		focus(options?: FocusOptions): void;
		blur(): void;
		clipboardPasteFrom(text: string): void;
	}
}
