/**
 * Injected into Store/Community/etc. browser views. No React access.
 * Not currently used by this plugin.
 */
export default async function main() {
  console.log('[NotesEnhancer/webview] attached to:', window.location.href);
}
