/**
 * "Break it on purpose" (Developer tools): each switch brings a bug we already had back, so Run diagnostics can be shown to catch it.
 * Not saved anywhere: a UI reload clears both.
 *   selectors  Steam's class names do not resolve (every bag lookup comes back empty)
 *   folder     the folder window gets `strInitialFile: undefined`, which makes Steam open nothing
 *   deaf       the report cannot hear what the plugin logs (as on every PC without developer mode, up to v0.4.2)
 *   layers     our windows are stacked the wrong way round
 *   wrongpage  the install window's settings buttons open the first page of Stores
 *   slow       the time for a run is up at once
 * `fake` (test aid, not in the UI): pretend a game / a download / a render is going, to see the run refuse to start.
 */
export const breaks = { selectors: false, folder: false, deaf: false, layers: false, wrongpage: false, slow: false, fake: '' as '' | 'game' | 'download' | 'render' };
(globalThis as any).__gpeBreak = breaks;
