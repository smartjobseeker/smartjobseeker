/**
 * Sending text and addresses to the browser of a run that waits for the user.
 *
 * Kept outside the controls that show it, so what someone typed is still there
 * after they close and reopen them.
 */
export function browserInput(taskId: () => number, runId: () => number | null) {
	// Type-text feature (for 2FA codes on mobile)
	let typeTextValue = $state('');
	let isTypingText = $state(false);
	let typeTextMessage = $state<string | null>(null);
	// Which type-text-area button is currently in flight, so the spinner only
	// shows on the button the user actually clicked.
	let typeTextAction = $state<'send' | 'type' | 'submit' | 'clear' | null>(null);

	// Navigate-URL feature (for magic link login)
	let navigateUrlValue = $state('');
	let isNavigating = $state(false);
	let navigateUrlMessage = $state<string | null>(null);

	async function sendTypeText(submit = false) {
		if (!runId() || !typeTextValue.trim()) return;

		isTypingText = true;
		typeTextAction = submit ? 'send' : 'type';
		typeTextMessage = null;

		try {
			const res = await fetch(`/api/import-tasks/${taskId()}/runs/${runId()}/type-text`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: typeTextValue, submit })
			});

			const result = await res.json();

			if (!res.ok) {
				typeTextMessage = result.message || 'Failed to type text';
				return;
			}

			typeTextMessage = submit ? 'Typed and submitted' : 'Typed successfully';
			typeTextValue = '';
			// Clear success message after a moment
			setTimeout(() => {
				typeTextMessage = null;
			}, 2000);
		} catch (err) {
			typeTextMessage = 'Failed to type text';
			console.error(err);
		} finally {
			isTypingText = false;
			typeTextAction = null;
		}
	}

	async function submitBrowserForm() {
		if (!runId()) return;
		isTypingText = true;
		typeTextAction = 'submit';
		typeTextMessage = null;
		try {
			const res = await fetch(`/api/import-tasks/${taskId()}/runs/${runId()}/type-text`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: '', submit: true })
			});
			const result = await res.json();
			if (!res.ok) {
				typeTextMessage = result.message || 'Failed to submit';
				return;
			}
			typeTextMessage = 'Submitted';
			setTimeout(() => {
				typeTextMessage = null;
			}, 2000);
		} catch {
			typeTextMessage = 'Failed to submit';
		} finally {
			isTypingText = false;
			typeTextAction = null;
		}
	}

	async function clearBrowserInput() {
		if (!runId()) return;
		isTypingText = true;
		typeTextAction = 'clear';
		typeTextMessage = null;
		try {
			const res = await fetch(`/api/import-tasks/${taskId()}/runs/${runId()}/type-text`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: '', clear: true })
			});
			const result = await res.json();
			if (!res.ok) {
				typeTextMessage = result.message || 'Failed to clear';
				return;
			}
			typeTextMessage = 'Cleared';
			setTimeout(() => {
				typeTextMessage = null;
			}, 2000);
		} catch {
			typeTextMessage = 'Failed to clear';
		} finally {
			isTypingText = false;
			typeTextAction = null;
		}
	}

	async function sendNavigateUrl() {
		if (!runId() || !navigateUrlValue.trim()) return;

		isNavigating = true;
		navigateUrlMessage = null;

		try {
			const res = await fetch(`/api/import-tasks/${taskId()}/runs/${runId()}/navigate-url`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ url: navigateUrlValue })
			});

			const result = await res.json();

			if (!res.ok) {
				navigateUrlMessage = result.message || 'Failed to navigate';
				return;
			}

			navigateUrlMessage = 'Navigated successfully';
			navigateUrlValue = '';
			setTimeout(() => {
				navigateUrlMessage = null;
			}, 2000);
		} catch (err) {
			navigateUrlMessage = 'Failed to navigate';
			console.error(err);
		} finally {
			isNavigating = false;
		}
	}

	function reset() {
		typeTextValue = '';
		typeTextMessage = null;
		navigateUrlValue = '';
		navigateUrlMessage = null;
	}

	return {
		get typeTextValue() {
			return typeTextValue;
		},
		set typeTextValue(value) {
			typeTextValue = value;
		},
		get isTypingText() {
			return isTypingText;
		},
		get typeTextMessage() {
			return typeTextMessage;
		},
		get typeTextAction() {
			return typeTextAction;
		},
		get navigateUrlValue() {
			return navigateUrlValue;
		},
		set navigateUrlValue(value) {
			navigateUrlValue = value;
		},
		get isNavigating() {
			return isNavigating;
		},
		get navigateUrlMessage() {
			return navigateUrlMessage;
		},
		sendTypeText,
		submitBrowserForm,
		clearBrowserInput,
		sendNavigateUrl,
		reset
	};
}

export type BrowserInput = ReturnType<typeof browserInput>;
