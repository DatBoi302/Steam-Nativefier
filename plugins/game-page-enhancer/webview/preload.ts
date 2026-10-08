/**
 * Injected into Store/Community/etc. browser views. No React access.
 * Not currently used by this plugin -- library-page work happens in
 * frontend/index.tsx instead, which does have React access. Left as a
 * template stub in case Store-page scraping is ever needed for AppID
 * matching confirmation.
 */
export default async function main() {
  console.log('[GamePageEnhancer/webview] attached to:', window.location.href);
}
