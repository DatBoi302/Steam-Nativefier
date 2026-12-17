/**
 * "Break it on purpose" (Developer tools): each switch brings a bug we already had back, so Run diagnostics can be shown to catch it.
 * Not saved anywhere: a UI reload clears both.
 *   selectors  Steam's class names do not resolve (every bag lookup comes back empty)
 *   folder     the folder window gets `strInitialFile: undefined`, which makes Steam open nothing
 * `fake` (test aid, not in the UI): pretend a game / a download / a render is going, to see the run refuse to start.
 */
export const breaks = { selectors: false, folder: false, fake: '' as '' | 'game' | 'download' | 'render' };
(globalThis as any).__gpeBreak = breaks;
