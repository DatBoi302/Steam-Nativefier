/**
 * "Break it on purpose" (Developer tools): each switch brings a bug we already had back, so Run diagnostics can be shown to catch it.
 * Not saved anywhere: a UI reload clears both.
 *   selectors  Steam's class names do not resolve (every bag lookup comes back empty)
 *   folder     the folder window gets `strInitialFile: undefined`, which makes Steam open nothing
 */
export const breaks = { selectors: false, folder: false };
(globalThis as any).__gpeBreak = breaks;
