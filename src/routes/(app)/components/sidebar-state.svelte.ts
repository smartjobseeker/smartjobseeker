export const sidebarState = $state({ mobileOpen: false });

/** Shared overlay state — set `onclose` to show the overlay, clear it to hide. */
export const overlayState = $state<{ onclose: (() => void) | null }>({ onclose: null });

export function closeMobileMenu() {
	sidebarState.mobileOpen = false;
	overlayState.onclose = null;
}

/** Every button that opens the menu goes through here, so the overlay that closes it is always there. */
export function toggleMobileMenu() {
	if (sidebarState.mobileOpen) {
		closeMobileMenu();
		return;
	}
	// Close any open header dropdown first
	overlayState.onclose?.();
	sidebarState.mobileOpen = true;
	overlayState.onclose = closeMobileMenu;
}
