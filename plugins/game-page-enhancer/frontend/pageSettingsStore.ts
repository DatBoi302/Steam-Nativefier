/** Lets the Manage menu (pageButtons.ts) open the page-settings panel that lives in the Links widget (linksSection.tsx): two separate roots. */
const listeners = new Set<() => void>();

export function requestPageSettings() {
	listeners.forEach((l) => l());
}

export function onPageSettingsRequest(cb: () => void): () => void {
	listeners.add(cb);
	return () => listeners.delete(cb);
}
