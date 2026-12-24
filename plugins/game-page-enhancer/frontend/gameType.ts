/**
 * The ONE place that says which store a game belongs to (owner rule, 2026-12-18): a game is GOG / Epic / itch.io / Xbox only when it was added
 * through this plugin, i.e. imports.json holds a record for its shortcut. Store files, goggame-*.info and registry entries prove nothing
 * (repacks are built with GOG's installer). Everything else is Standalone. Used by Your games, the counts, Overview, and
 * storeShown / storeLabel (storeOrigin.ts) through `identifyStore`.
 */
export type GameKind = 'gog' | 'epic' | 'itch' | 'xbox' | 'standalone';
export const KIND_NAMES: Record<GameKind, string> = { gog: 'GOG', epic: 'Epic Games', itch: 'itch.io', xbox: 'Xbox', standalone: 'Standalone' };

type Rec = { store?: string; made?: boolean };
let source: () => Record<string, Rec> = () => ({});

/** importer.ts hands over its record table once; nothing here reads the disk. */
export function registerImportRecords(get: () => Record<string, Rec>) {
	source = get;
}

/** Pure: the kind for a shortcut appid given a record table. */
export function kindFrom(records: Record<string, Rec>, appid: number): GameKind {
	const r = records[String(appid >>> 0)];
	const s = r?.store;
	return s === 'gog' || s === 'epic' || s === 'itch' || s === 'xbox' ? s : 'standalone';
}

export const gameKind = (appid: number): GameKind => kindFrom(source(), appid);
export const isStoreGame = (appid: number) => gameKind(appid) !== 'standalone';

const listeners = new Set<() => void>();
/** Called when the record table was (re)loaded: whatever was derived from it must be derived again. */
export function onKindsChanged(f: () => void): () => void {
	listeners.add(f);
	return () => void listeners.delete(f);
}
export const notifyKindsChanged = () => listeners.forEach((f) => f());
