/**
 * Whether the page-settings panel of the open game page is showing. Shared by the hamburger button in the tab row (pageBurger.ts), the
 * Links / Page Settings widget (linksSection.tsx), the Emulator widget (emulatorPanel.tsx) and the Manage menu (pageButtons.ts): separate
 * React roots and plain DOM, so they meet here. Closed on every new page.
 */
let open = false;
const subs = new Set<() => void>();
const requests = new Set<() => void>();

export const isPageSettingsOpen = () => open;

export function setPageSettingsOpen(v: boolean) {
	if (v === open) return;
	open = v;
	subs.forEach((s) => s());
}

export const togglePageSettings = () => setPageSettingsOpen(!open);

export function subscribePageSettings(cb: () => void): () => void {
	subs.add(cb);
	return () => subs.delete(cb);
}

/** "Page Settings…" in the Manage menu: opens the panel and asks the Links widget to scroll to it. */
export function requestPageSettings() {
	setPageSettingsOpen(true);
	requests.forEach((l) => l());
}

export function onPageSettingsRequest(cb: () => void): () => void {
	requests.add(cb);
	return () => requests.delete(cb);
}

(globalThis as any).__gpePageSettings = { open: setPageSettingsOpen, isOpen: isPageSettingsOpen };
