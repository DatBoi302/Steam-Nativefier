import { asJson } from './bridge';
import { candidateUrls, clearArtwork, getApplied, getIconUrls, SLOTS, unmarkApplied, writeArt, type ArtState } from './artwork';
import { DEFAULT_FILTERS, loadPictures, type SgdbItem } from './sgdb';
import { resolveSteamId3 } from './steamUser';
import { fetchCoverMeta, studioSlug, type CoverMeta } from './stylizerMeta';

/**
 * The Stylizer add-on, seen from the window: install state, the settings the add-on offers (read from the program itself, so new options show up
 * without new code here), turning a picture into worn VHS tape box covers (batches of three, polled), and putting one on a game.
 * The program lives in the plugin folder (backend/vhs.lua). Nothing here touches a game's artwork unless `applyCover` / `resetCover` are called.
 */

/**
 * A backend call with a limit: the plugin's backend restarts after every build (and when Steam starts), and a call made at that moment can stay unanswered for ever:
 * a render that waits for it would sit on "Making 1 / 12" without end. `ms` is the longest a call may take.
 */
const rpc = async <T>(p: Promise<unknown>, ms = 90_000): Promise<T> => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, no) => {
		timer = setTimeout(() => no(new Error('The plugin did not answer in time (it may be restarting). Try again.')), ms);
	});
	try {
		return asJson<T>((await Promise.race([p, late])) as unknown as string);
	} finally {
		clearTimeout(timer);
	}
};

// ---- install ------------------------------------------------------------------------------------------------------------------

export type Status = { installed: boolean; version?: string; bytes?: number; can_download: boolean; release?: { version: string; size: number; unpacked?: number } };
export type InstallState = { phase: 'idle' | 'download' | 'verify' | 'unpack' | 'install' | 'done' | 'error'; msg?: string; error?: string; bytes?: number; total?: number };

let optsCache: Promise<Opts | null> | null = null;

export async function getStatus(): Promise<Status> {
	try {
		return await rpc<Status>(backend.vhs_status());
	} catch {
		return { installed: false, can_download: false };
	}
}
export async function installStart(source: 'url' | 'zip', path = ''): Promise<{ ok: boolean; error?: string }> {
	optsCache = null;
	try {
		return await rpc<{ ok: boolean; error?: string }>(backend.vhs_install_start(source, path));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}
export async function installState(): Promise<InstallState> {
	try {
		return await rpc<InstallState>(backend.vhs_install_state());
	} catch {
		return { phase: 'idle' };
	}
}
export async function removeStylizer(): Promise<boolean> {
	optsCache = null;
	try {
		return (await rpc<{ ok: boolean }>(backend.vhs_remove())).ok;
	} catch {
		return false;
	}
}
export async function draftsBytes(): Promise<number> {
	try {
		return (await rpc<{ bytes: number }>(backend.vhs_drafts())).bytes ?? 0;
	} catch {
		return 0;
	}
}
export async function cleanDrafts(prefix = 'c_'): Promise<void> {
	try {
		await backend.vhs_clean(prefix);
	} catch {
		/* a leftover draft is harmless */
	}
}

// ---- what the add-on offers ---------------------------------------------------------------------------------------------------

export type Requires = Record<string, Record<string, string[]>>;
export type Ctl = {
	group: string;
	field: string;
	kind: 'bool' | 'choice' | 'multi' | 'range' | 'color' | 'count';
	values: string[] | number[];
	families: string[] | null;
	label: string;
	/** The engine's own explanation (tooltip). */
	hint: string;
	/** Friendly value names from the engine (`value_labels`). */
	valueLabels: Record<string, string>;
	advanced: boolean;
	/** `{ family: { field: [values] } }`: the control only does something while that other control has one of the values (2.0.3). */
	requires: Requires | null;
	needsAssets: string[];
	valueNeeds: Record<string, string>;
};
export type Preset = { pool?: Record<string, any>; style?: 'auto' | Record<string, any> };
export type WearCard = { id: string; label: string; desc: string };
export type BusyCard = { id: string; label: string; desc: string; range?: [number, number]; labels_max?: number; extras_mult?: number };
export type StyleGroup = { id: string; label: string; desc: string; families: string[] };
export type Opts = {
	version: string;
	/** Older than the engine this window is built for (2.0.3): the cards and some controls are missing. */
	outdated: boolean;
	families: string[];
	famLabels: Record<string, string>;
	groups: StyleGroup[];
	wearCards: WearCard[];
	busyCards: BusyCard[];
	profiles: string[];
	labels: string[];
	metaFields: string[];
	wearRange: [number, number];
	controls: Ctl[];
	presets: Record<string, Preset>;
	taglines: Record<string, string>;
	raw: Record<string, any>;
};

const verNum = (v: string) => v.split('.').reduce((a, n) => a * 1000 + (Number(n) || 0), 0);
export const MIN_ENGINE = '2.0.3';

export function loadOptions(): Promise<Opts | null> {
	optsCache ??= (async () => {
		try {
			const r = await rpc<{ ok: boolean; options?: any; presets?: Record<string, Preset>; taglines?: Record<string, string> }>(backend.vhs_options());
			if (!r.ok || !r.options) return null;
			const o = r.options;
			const schema: any[] = Array.isArray(o.schema) ? o.schema : [];
			const list = (v: unknown): string[] | number[] => (typeof v === 'string' ? (Array.isArray(o[v]) ? o[v] : []) : Array.isArray(v) ? v : []);
			const controls: Ctl[] = schema
				.filter((s) => s.field !== 'family' && s.field !== 'meta_use')
				.map((s) => {
					let kind = s.kind as Ctl['kind'];
					const values = list(s.values);
					// a range is a slider (wear amount, busy-ness); the others (sticker count) are a short row of numbers
					if (kind === 'range' && s.field !== 'wear' && s.field !== 'busy') kind = 'count';
					const fam = typeof s.families === 'string' && s.families !== '*' ? s.families.split(/\s+/).filter(Boolean) : null;
					return {
						group: s.tier === 'advanced' ? 'Advanced' : String(s.group),
						field: String(s.field),
						kind,
						values: kind === 'count' ? Array.from({ length: Number(values[1]) - Number(values[0]) + 1 }, (_, i) => Number(values[0]) + i) : values,
						families: fam,
						label: String(s.label),
						hint: String(s.hint ?? ''),
						valueLabels: s.value_labels && typeof s.value_labels === 'object' ? s.value_labels : {},
						advanced: s.tier === 'advanced',
						requires: s.requires && typeof s.requires === 'object' ? s.requires : null,
						needsAssets: Array.isArray(s.needs_assets) ? s.needs_assets : [],
						valueNeeds: s.value_needs && typeof s.value_needs === 'object' ? s.value_needs : {},
					};
				});
			// "Made-up marks" (engine 3: the `invented_marks` player control, sent as `pool.claims`): price tags, edition seals, the rental / DUE BACK
			// sticker, holograms the game's data does not back. Off unless the player turns it on (the engine's own default).
			const inv = (Array.isArray(o.controls?.controls) ? o.controls.controls : []).find((x: any) => x?.id === 'invented_marks');
			if (inv)
				controls.push({ group: 'Print', field: 'claims', kind: 'bool', values: [], families: null, label: String(inv.label ?? 'Made-up marks'), hint: String(inv.hint ?? ''), valueLabels: {}, advanced: false, requires: null, needsAssets: [], valueNeeds: {} });
			const metaField = schema.find((s) => s.field === 'meta_use');
			const wear = schema.find((s) => s.field === 'wear')?.values ?? [0.3, 2.5];
			const presets = { ...(r.presets ?? {}) };
			delete (presets as any)._readme;
			const pr = o.presets ?? {};
			const famLabels: Record<string, string> = {};
			for (const f of pr.families ?? []) famLabels[String(f.id)] = String(f.label);
			const version = String(o.version ?? '');
			const groups: StyleGroup[] = (pr.groups ?? []).map((g: any) => ({ id: String(g.id), label: String(g.label), desc: String(g.desc ?? ''), families: g.families ?? [] }));
			return {
				version,
				outdated: verNum(version) < verNum(MIN_ENGINE) || !groups.length,
				families: o.families ?? [],
				famLabels,
				groups,
				wearCards: (pr.wear ?? []).map((w: any) => ({ id: String(w.id), label: String(w.label), desc: String(w.desc ?? '') })),
				busyCards: (pr.busy ?? []).map((b: any) => ({ id: String(b.id), label: String(b.label), desc: String(b.desc ?? ''), range: b.range, labels_max: b.labels_max, extras_mult: b.extras_mult })),
				profiles: o.profiles ?? [],
				labels: o.labels ?? [],
				metaFields: list(metaField?.values) as string[],
				wearRange: [Number(wear[0]), Number(wear[1])],
				controls,
				presets,
				taglines: r.taglines ?? {},
				raw: o,
			};
		} catch (e) {
			console.warn('[GamePageEnhancer] could not read the Stylizer options: ' + String(e));
			return null;
		}
	})();
	return optsCache;
}

// ---- the window's picture set (Wear / Busy / Style cards, option previews), read once from the add-on folder --------------------------

export type CardIndex = { version: string; files: Record<string, string>; sets: Record<string, string[]>; optprev: Record<string, { family: string; note: string; values: string[] }>; perfam: Record<string, string[]> };
let cardIndex: Promise<CardIndex | null> | null = null;
const cardSets = new Map<string, Promise<Record<string, string>>>();
const cardUrls: Record<string, string> = {};

export const loadCardIndex = (): Promise<CardIndex | null> => {
	cardIndex ??= (async () => {
		try {
			const r = await rpc<{ ok: boolean; index?: CardIndex }>(backend.vhs_cards('index'));
			return r.ok && r.index ? r.index : null;
		} catch {
			return null;
		}
	})();
	return cardIndex;
};
/**
 * The pictures of a set ('look' = Wear / Busy / Style cards, 'options' = option previews) as object URLs, by card id (`wear/poor`, `fam/collector`,
 * `opt/grade/film`). Asked for once per session: what crosses the plugin bridge stays in Steam memory, and each set is about 1 MB.
 */
export function loadCards(set: 'look' | 'options'): Promise<Record<string, string>> {
	let p = cardSets.get(set);
	if (!p) {
		p = (async () => {
			try {
				const r = await rpc<{ ok: boolean; files?: Record<string, string> }>(backend.vhs_cards(set), 60_000);
				for (const [k, b64] of Object.entries(r.ok ? r.files ?? {} : {})) {
					const bin = atob(b64);
					const bytes = new Uint8Array(bin.length);
					for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
					cardUrls[k] = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
				}
			} catch (e) {
				console.warn('[GamePageEnhancer] could not read the card pictures: ' + String(e));
			}
			return cardUrls;
		})();
		cardSets.set(set, p);
		// a failed read is tried again next time
		void p.then((u) => Object.keys(u).length || cardSets.delete(set));
	}
	return p;
}
export const cardUrl = (key: string): string | null => cardUrls[key] ?? null;

// ---- friendly names (a value without an entry here is shown Title-cased, so a new option still reads fine) ---------------------------

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const FAM_NAMES: Record<string, string> = { grid80: '80s grid', colorspine: 'Color spine', paperprint: 'Paper print', tsrposter: 'TSR poster', brandblock: 'Brand block', obi: 'Obi strip' };
export const famName = (f: string) => FAM_NAMES[f] ?? cap(f);
const VALUE_NAMES: Record<string, Record<string, string>> = {
	spine_style: { black: 'Dark', art: 'Matches artwork', glass: 'Frosted' },
	layout: { frame: 'Framed', full: 'Full bleed' },
	band: { tape: 'Normal', bleed: 'Full height' },
	motif: { numeral: 'Numeral', fan: 'Fan', ring: 'Ring' },
	emblem_src: { auto: 'Auto', icon: 'Game icon', subject: 'Art crop', monogram: 'Monogram' },
	spine: { classic: 'Classic', mono: 'Mono', tint: 'Tint', bone: 'Bone', stripe: 'Stripe' },
	logo_mode: { auto: 'Auto', orig: 'Original', mono: 'One colour', accent: 'Accent', duo: 'Duo' },
	lockup: { plain: 'Plain', tagline: 'Real tagline', studio: 'Studio', plate: 'Plate' },
	grade: { natural: 'Natural', film: 'Film', dusk: 'Dusk', matte: 'Matte', vivid: 'Vivid' },
	art_source: { hero: 'Hero art', capsule: 'Capsule' },
	ground: { cream: 'Cream', black: 'Black', charcoal: 'Charcoal', paper: 'Paper' },
	stripes: { rainbow: 'Rainbow', muted: 'Muted', sunset: 'Sunset', cool: 'Cool' },
	profile: { mint: 'Mint', rental: 'Rental', sunned: 'Sun-faded', basement: 'Basement', sealed: 'Sealed' },
	labels: { rental: 'Rental', burst: '4-player burst', new: 'NEW', rating: 'Rating', emblem: 'Studio emblem', score: 'Score', tape: 'Tape' },
};
export const valueName = (field: string, v: unknown) => VALUE_NAMES[field]?.[String(v)] ?? cap(String(v).replace(/_/g, ' '));
export const META_NAMES: Record<string, string> = { title: 'Title', subtitle: 'Subtitle', developer: 'Developer', publisher: 'Publisher', year: 'Year', tags: 'Tags', rating: 'Age rating', score: 'Review score', badge: 'Player count', tagline: 'Tagline', runtime: 'Runtime' };
export const GROUP_ORDER = ['Layout', 'Spine', 'Title', 'Artwork', 'Colour', 'Wear', 'Print'];
export const ACCENTS = ['#e0a020', '#d8402c', '#2a9d8f', '#3a7bd5', '#b04ad0', '#e8e0cc'];

// ---- the look being made ------------------------------------------------------------------------------------------------------

export type Pieces = { logo: 'Steam' | 'SteamGridDB' | 'My logo' | 'Typeset'; hero: 'Capsule' | 'Steam' | 'SteamGridDB'; icon: 'Steam' | 'SteamGridDB' | 'Monogram'; studio: 'My file' | 'Typeset' };
/** What the Look tab has chosen: the Wear card, the Busy card and the Style (a group, or one family of it). These make the soft `pool`; Tune pins win over them. */
export type LookSel = { wear: string; busy: string; style: { g: string; f: string | null } };
export const DEFAULT_LOOK: LookSel = { wear: 'all', busy: 'all', style: { g: 'all', f: null } };
export type Cfg = {
	fams: string[];
	pins: Record<string, string | number | boolean>;
	profiles: string[];
	labels: string[];
	wear: [number, number];
	metaOn: boolean;
	meta: string[];
	pieces: Pieces;
	title: string;
	tagline: string;
	/** Looks saved before the cards existed have none: `lookOf` gives the default. */
	look?: LookSel;
	/** The cover types were ticked by hand in Tune (not by a Style card). */
	custom?: boolean;
	/** The Quick look last chosen (only for the highlight). */
	quick?: string;
};
export const lookOf = (c: Cfg): LookSel => c.look ?? DEFAULT_LOOK;

export const defaultCfg = (o: Opts): Cfg => ({
	fams: [...o.families],
	pins: {},
	profiles: [...o.profiles],
	labels: [...o.labels],
	wear: [...o.wearRange],
	metaOn: true,
	meta: [...o.metaFields],
	pieces: { logo: 'Steam', hero: 'Capsule', icon: 'Steam', studio: 'My file' },
	title: '',
	tagline: '',
	look: { ...DEFAULT_LOOK, style: { ...DEFAULT_LOOK.style } },
	custom: false,
});

/** Tune's wear style / amount are set (they override the Wear card, see `poolAndStyle`). */
export const wearTuned = (c: Cfg, o: Opts): boolean => c.profiles.length < o.profiles.length || c.wear[0] > o.wearRange[0] || c.wear[1] < o.wearRange[1];
/** Tune's busy-ness / sticker count are pinned (they overwrite the Busy card's keys). */
export const busyTuned = (c: Cfg): boolean => c.pins.busy !== undefined || c.pins.labels_max !== undefined;

export const steered = (c: Cfg, o: Opts): number =>
	Object.keys(c.pins).length + (c.fams.length < o.families.length ? 1 : 0) + (c.profiles.length < o.profiles.length ? 1 : 0) + (c.labels.length < o.labels.length ? 1 : 0) + (c.wear[0] > o.wearRange[0] || c.wear[1] < o.wearRange[1] ? 1 : 0);

/** The Style card that matches a list of families: all of them, a whole group, one family, or none (a hand-picked set). */
export function styleOfFams(o: Opts, fams: string[]): { style: LookSel['style']; custom: boolean } {
	const set = new Set(fams);
	if (set.size >= o.families.length) return { style: { g: 'all', f: null }, custom: false };
	const g = o.groups.find((x) => x.families.length === set.size && x.families.every((f) => set.has(f)));
	if (g) return { style: { g: g.id, f: null }, custom: false };
	if (set.size === 1) {
		const f = [...set][0];
		const g1 = o.groups.find((x) => x.families.includes(f));
		if (g1) return { style: { g: g1.id, f }, custom: false };
	}
	return { style: { g: 'all', f: null }, custom: true };
}

/** A built-in or saved preset (`pool` + `style`) applied to a fresh configuration. */
export function cfgFromPreset(o: Opts, p: Preset, keep?: Cfg): Cfg {
	const c = defaultCfg(o);
	if (keep) Object.assign(c, { metaOn: keep.metaOn, meta: keep.meta, pieces: keep.pieces, title: keep.title, tagline: keep.tagline });
	const pool = p.pool ?? {};
	const look = c.look!;
	if (pool.families) {
		c.fams = pool.families;
		const st = styleOfFams(o, c.fams);
		look.style = st.style;
		c.custom = st.custom;
	}
	if (typeof pool.band === 'string') look.wear = pool.band;
	if (pool.profiles) c.profiles = pool.profiles;
	if (pool.labels) c.labels = pool.labels;
	if (pool.wear) c.wear = [pool.wear[0], pool.wear[1]];
	if (pool.labels_max != null) c.pins.labels_max = pool.labels_max;
	if (typeof pool.claims === 'boolean') c.pins.claims = pool.claims;
	if (Array.isArray(pool.busy) && pool.busy.length === 2) {
		const hit = o.busyCards.find((b) => b.range && Math.abs(b.range[0] - pool.busy[0]) < 0.001 && Math.abs(b.range[1] - pool.busy[1]) < 0.001);
		if (hit) look.busy = hit.id;
	} else if (typeof pool.busy === 'number') c.pins.busy = pool.busy;
	if (p.style && typeof p.style === 'object')
		for (const [k, v] of Object.entries(p.style)) {
			if (k === 'family') continue; // a pinned family comes through `pool.families`
			if (k === 'profile' && typeof v === 'string') c.profiles = [v];
			else if (k === 'wear' && typeof v === 'number') c.wear = [v, v];
			else c.pins[k] = v as any;
		}
	return c;
}

const hexToRgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/**
 * The job's `pool` (soft steering) and `style` (hard pins) for a look. Rule (decided with the owner): the Look cards and Quick looks build the pool,
 * anything Tune sets wins over them. So a Wear card sends `pool.band` ONLY while Tune's Wear style / amount are untouched (otherwise Tune's own
 * `pool.profiles` / `pool.wear` stand alone and the card is shown as overridden), and a pinned Busy-ness / Sticker count overwrite the Busy card's keys.
 */
export function buildJob(c: Cfg, o: Opts, rgb: boolean): { pool: Record<string, any>; style: Record<string, any> } {
	const pool: Record<string, any> = {};
	const style: Record<string, any> = {};
	const look = lookOf(c);
	if (c.fams.length < o.families.length) pool.families = c.fams;
	const tuned = wearTuned(c, o);
	if (look.wear !== 'all' && !tuned) pool.band = look.wear;
	if (c.profiles.length < o.profiles.length) pool.profiles = c.profiles;
	if (c.wear[0] > o.wearRange[0] || c.wear[1] < o.wearRange[1]) pool.wear = c.wear;
	const card = look.busy !== 'all' ? o.busyCards.find((b) => b.id === look.busy) : undefined;
	if (card?.range) {
		pool.busy = card.range;
		if (card.labels_max != null) pool.labels_max = card.labels_max;
		if (card.extras_mult != null) pool.extras_mult = card.extras_mult;
	}
	if (c.labels.length < o.labels.length) pool.labels = c.labels;
	for (const [k, v] of Object.entries(c.pins)) {
		if (k === 'labels_max') pool.labels_max = v;
		else if (k === 'claims') pool.claims = v; // a pool switch, not a style field
		else if (k === 'busy') {
			style.busy = v;
			pool.busy = v;
		} else style[k] = k === 'accent' && rgb && typeof v === 'string' ? hexToRgb(v) : v;
	}
	return { pool, style };
}

/** What a preset of your own keeps: only what differs from "everything random". */
export function presetFromCfg(c: Cfg, o: Opts): Preset {
	const { pool, style } = buildJob(c, o, false);
	return { pool, style: Object.keys(style).length ? style : 'auto' };
}

function poolAndStyle(c: Cfg, o: Opts): { pool: Record<string, any>; style: 'auto' | Record<string, any> } {
	const { pool, style } = buildJob(c, o, true);
	return { pool, style: Object.keys(style).length ? style : 'auto' };
}

/**
 * One sentence about what the engine could not do as asked on the covers just made (engine 3 reports it in `used.fallbacks`; older engines report
 * nothing, so this is ''). The most common note wins; a cover type that was replaced is named.
 */
export function fallbackNote(recs: CoverRec[]): string {
	const count = new Map<string, { n: number; f: { what: string; asked: string; did: string; why: string }; fam: string }>();
	let made = 0;
	for (const r of recs) {
		if (r.state !== 'ready' || !r.used) continue;
		made++;
		for (const f of Array.isArray(r.used.fallbacks) ? r.used.fallbacks : []) {
			const key = `${f.what}|${f.did}`;
			const cur = count.get(key);
			if (cur) cur.n++;
			else count.set(key, { n: 1, f, fam: String(r.used.family_requested ?? r.used.family ?? '') });
		}
	}
	const top = [...count.values()].sort((a, b) => b.n - a.n)[0];
	if (!top) return '';
	const where = top.n >= made ? '' : ` (${top.n} of ${made} covers)`;
	const why = top.f.why ? top.f.why.charAt(0).toUpperCase() + top.f.why.slice(1) : '';
	if (top.f.what === 'cover type') return `${famName(top.f.asked)} does not suit this picture${where}: ${why.toLowerCase()}. ${famName(top.f.did)} was used instead.`;
	if (top.f.what === 'cut-out character') return `${famName(top.fam)} may not suit this picture${where}: ${why.toLowerCase()}.`;
	return `${why || top.f.what}${where}. Used ${top.f.did} instead.`;
}

/** A look saved by an older version (no Look selection): fills in what the cards need. */
export function normCfg(c: Cfg, o: Opts): Cfg {
	const out: Cfg = { ...defaultCfg(o), ...c, pins: { ...(c.pins ?? {}) } };
	if (!c.look) {
		const st = styleOfFams(o, out.fams);
		out.look = { ...DEFAULT_LOOK, style: st.style };
		out.custom = st.custom;
	}
	return out;
}

// ---- user presets and the looks of games ---------------------------------------------------------------------------------------

const KEY_PRESETS = 'gpe-stylizer-presets-v1';
export type UserPreset = Preset & { name: string };
export function getUserPresets(): UserPreset[] {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY_PRESETS) ?? '[]');
		return Array.isArray(raw) ? raw : [];
	} catch {
		return [];
	}
}
export function saveUserPreset(p: UserPreset) {
	const all = getUserPresets().filter((x) => x.name !== p.name);
	all.push(p);
	try {
		localStorage.setItem(KEY_PRESETS, JSON.stringify(all));
	} catch {
		/* not kept */
	}
}
export function deleteUserPreset(name: string) {
	try {
		localStorage.setItem(KEY_PRESETS, JSON.stringify(getUserPresets().filter((x) => x.name !== name)));
	} catch {
		/* ignore */
	}
}

const KEY_LOOKS = 'gpe-stylized-v1';
export type BaseRef = { id: string; label: string; kind: 'own' | 'cur' | 'sgdb'; thumb: string | null; url?: string; item?: SgdbItem };
export type Look = { seed: number; i: number; n: number; cfg: Cfg; base: { id: string; label: string; kind: BaseRef['kind']; url?: string; thumb?: string | null }; at: number };
/** Read once per change: the settings page asks for one look per comparison when it sorts the tapes. */
let looksRead: { text: string; all: Record<string, Record<string, Look>> } | null = null;
const looksAll = (): Record<string, Record<string, Look>> => {
	try {
		const text = localStorage.getItem(KEY_LOOKS) ?? '{}';
		if (looksRead?.text === text) return looksRead.all;
		const raw = JSON.parse(text);
		const all = raw && typeof raw === 'object' ? raw : {};
		looksRead = { text, all };
		return all;
	} catch {
		return {};
	}
};
export const getLook = (appid: number, slot = 'capsule'): Look | undefined => looksAll()[String(appid)]?.[slot];
function putLook(appid: number, slot: string, look: Look | null) {
	const all = looksAll();
	looksRead = null; // changed below: read again next time
	if (look) (all[String(appid)] ??= {})[slot] = look;
	else if (all[String(appid)]) {
		delete all[String(appid)][slot];
		if (!Object.keys(all[String(appid)]).length) delete all[String(appid)];
	}
	try {
		localStorage.setItem(KEY_LOOKS, JSON.stringify(all));
	} catch {
		/* not kept */
	}
}
export const looksCount = () => Object.keys(looksAll()).length;
/** The shortcut appids that have a remembered look. */
export const looksApps = (): number[] => Object.keys(looksAll()).map(Number).filter((n) => n > 0);
export function forgetAllLooks() {
	try {
		localStorage.removeItem(KEY_LOOKS);
	} catch {
		/* ignore */
	}
}

// ---- pictures and pieces ------------------------------------------------------------------------------------------------------

export type GameCtx = { appid: number; real: number; name: string; native: boolean };
const hash = (s: string) => {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return (h >>> 0).toString(36);
};

async function toWork(url: string, name: string): Promise<string | null> {
	try {
		const r = await rpc<{ ok: boolean; name?: string }>(backend.vhs_asset(url, name));
		return r.ok && r.name ? r.name : null;
	} catch {
		return null;
	}
}

/** The file of a base picture inside the work folder (downloaded or copied once, then reused). */
const baseFiles = new Map<string, Promise<string | null>>();
/** What makes a base picture THIS picture: its id and address; for "Applied now" also the file the capsule shows right now (it changes when the user applies something else). */
const baseKey = (b: BaseRef) => `${b.id}|${b.url ?? ''}${b.kind === 'cur' ? '|' + (b.thumb ?? '') : ''}`;
export function baseFile(g: GameCtx, b: BaseRef): Promise<string | null> {
	const key = `${g.appid}|${baseKey(b)}`;
	let p = baseFiles.get(key);
	if (!p) {
		p = (async () => {
			if (b.kind === 'cur') {
				// once a cover of ours sits in the slot, "Applied now" is that cover: the picture it was made from is the one that was kept
				if (b.id !== 'styled' && getLook(g.appid)) {
					const k = await rpc<{ ok: boolean; name?: string }>(backend.vhs_stash_copy(g.appid, 'capsule', `base_${g.appid}_kept.img`));
					return k.ok && k.name ? k.name : null;
				}
				const id3 = await resolveSteamId3();
				if (!id3) return null;
				const r = await rpc<{ ok: boolean; name?: string }>(backend.vhs_grid_copy(id3, g.appid, 'capsule', `base_${g.appid}_${b.id}.img`));
				return r.ok && r.name ? r.name : null;
			}
			let url = b.url ?? '';
			if (b.kind === 'own' && g.real) {
				for (const u of await candidateUrls(SLOTS.find((s) => s.slot === 'capsule')!, g.real)) {
					const got = await toWork(u, `base_${g.real}_own_${hash(u)}.img`);
					if (got) return got;
				}
				return null;
			}
			if (!url) return null;
			return toWork(url, `base_${hash(url)}.img`);
		})();
		baseFiles.set(key, p);
		p.then((v) => v || baseFiles.delete(key));
	}
	return p;
}

// ---- warm-up: the engine keeps, per picture, its title scan and title paint-out on disk (~10 s of work the first time, measured: a first
// pool of 3 covers 13.7 s cold, 4.8 s warm; any seed or look reuses it, for ~14 days). Without help every Stylizer process of the first
// run did that same work at once. So: one throwaway cover per picture as soon as the Stylizer opens (while the user picks settings), and a
// run whose picture is still cold makes ONE cover of it first and only then the rest side by side.
const WARM_KEY = 'gpe-stylizer-warm-v1';
const WARM_DAYS = 12; // the engine forgets after 14 days unused
const warmKey = (g: GameCtx, b: BaseRef) => `${g.appid}|${baseKey(b)}`;
function warmList(): Record<string, number> {
	try {
		const raw = JSON.parse(localStorage.getItem(WARM_KEY) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}
const warmKnown = (key: string) => Date.now() - (warmList()[key] ?? 0) < WARM_DAYS * 86400_000;
function warmNote(key: string) {
	const all = warmList();
	all[key] = Date.now();
	const keys = Object.keys(all).sort((a, b) => all[b] - all[a]);
	keys.slice(300).forEach((k) => delete all[k]);
	try {
		localStorage.setItem(WARM_KEY, JSON.stringify(all));
	} catch {
		/* a speed-up only */
	}
}
const warming = new Map<string, Promise<void>>();
let warmEpoch = 0;
let warmRuns = 0; // debug (CDP): __gpeStylizer.warmRuns()
/** warm-up processes running now (their batch ids): the window closing (or leaving the Stylizer) stops them, see `stopWarm` */
const warmBatches = new Set<string>();

/** Stops every warm-up: none more start, and a running one is ended (a ~0.5 GB process must not run on after the window is gone). */
async function stopWarm(): Promise<void> {
	warmEpoch++;
	if (!warmBatches.size) return;
	warmBatches.clear();
	try {
		await backend.vhs_render_cancel(); // ends every Stylizer process: only called when no run of covers is going
	} catch {
		/* already gone */
	}
}

/** One throwaway cover of picture `b`, so the engine's caches hold it. Shared by everyone asking for the same picture. */
function warmBase(g: GameCtx, b: BaseRef, extra: { meta: CoverMeta; assets: AssetSet['names'] }): Promise<void> {
	const key = warmKey(g, b);
	if (warmKnown(key)) return Promise.resolve();
	let p = warming.get(key);
	if (p) return p;
	p = (async () => {
		const file = await baseFile(g, b);
		if (!file) return;
		warmRuns++;
		const out = `warm_${hash(key)}`;
		const start = await rpc<{ ok: boolean; batch?: string }>(backend.vhs_render_start(JSON.stringify([{ id: 'warm', capsule: file, out: out + '.png', seed: 1, meta: extra.meta, assets: extra.assets, style: 'auto' }])), 40_000);
		if (!start.ok || !start.batch) return;
		const batch = start.batch;
		warmBatches.add(batch);
		try {
			for (const t0 = Date.now(); Date.now() - t0 < 120_000 && warmBatches.has(batch); ) {
				await sleep(800);
				if (!warmBatches.has(batch)) break; // stopped (window closed)
				const r = await rpc<{ ok: boolean; finished?: boolean; results?: Array<{ ok: boolean }> }>(backend.vhs_render_poll(batch));
				if (!r.ok) return;
				if (r.finished) {
					if (r.results?.[0]?.ok) warmNote(key);
					break;
				}
			}
		} finally {
			warmBatches.delete(batch);
			void backend.vhs_clean(out).catch((): void => undefined);
			void backend.vhs_clean(batch + '_').catch((): void => undefined); // a stopped batch leaves its job / progress files
		}
	})()
		.catch((e: unknown) => console.warn('[GamePageEnhancer] Stylizer warm-up failed: ' + String(e)))
		.finally(() => warming.delete(key));
	warming.set(key, p);
	return p;
}


export type AssetSet = { names: { logo?: string; hero?: string; icon?: string; studio_logo?: string }; found: { logo: boolean; hero: boolean; icon: boolean; studio: boolean } };
const assetCache = new Map<string, Promise<AssetSet>>();

async function topSgdb(slot: 'logo' | 'hero' | 'icon', real: number): Promise<string | null> {
	const r = await loadPictures(slot, { by: 'steam', id: real }, { ...DEFAULT_FILTERS, animatedArt: false, humor: false }, 0);
	if (!r.ok) return null;
	const rank = (i: SgdbItem) => (slot === 'logo' ? ['official', 'white', 'black', 'custom'] : ['official', 'custom', 'alternate']).indexOf(i.style);
	const list = r.data
		.filter((i) => !i.nsfw && !i.epilepsy && !i.animated && (slot === 'hero' ? i.width >= 1200 && i.width / i.height > 1.7 && i.width / i.height < 3.4 : i.width >= 200))
		.sort((a, b) => (rank(a) < 0 ? 9 : rank(a)) - (rank(b) < 0 ? 9 : rank(b)) || b.score - a.score);
	return list[0]?.url ?? null;
}

/** The logo, hero and icon (and the user's own studio mark) the chosen sources give for a game, downloaded once into the work folder. */
export function resolveAssets(g: GameCtx, pieces: Pieces, studioName: string): Promise<AssetSet> {
	const key = `${g.appid}|${g.real}|${JSON.stringify(pieces)}|${studioName}`;
	let p = assetCache.get(key);
	if (!p) {
		p = (async () => {
			const out: AssetSet = { names: {}, found: { logo: false, hero: false, icon: false, studio: false } };
			const real = g.real;
			const slot = (s: string) => SLOTS.find((x) => x.slot === s)!;
			if (pieces.logo === 'My logo') {
				const id3 = await resolveSteamId3();
				const r = id3 ? await rpc<{ ok: boolean; name?: string }>(backend.vhs_grid_copy(id3, g.appid, 'logo', `a_${g.appid}_mylogo.png`)) : null;
				if (r?.ok && r.name) out.names.logo = r.name;
			} else if (pieces.logo !== 'Typeset' && real) {
				const urls = pieces.logo === 'SteamGridDB' ? [await topSgdb('logo', real)] : await candidateUrls(slot('logo'), real);
				for (const u of urls) if (u && !out.names.logo) out.names.logo = (await toWork(u, `a_${real}_logo_${hash(u)}.png`)) ?? undefined;
			}
			if (pieces.hero !== 'Capsule' && real) {
				const urls = pieces.hero === 'SteamGridDB' ? [await topSgdb('hero', real)] : await candidateUrls(slot('hero'), real);
				for (const u of urls) if (u && !out.names.hero) out.names.hero = (await toWork(u, `a_${real}_hero_${hash(u)}.img`)) ?? undefined;
			}
			if (pieces.icon !== 'Monogram' && real) {
				const u = pieces.icon === 'SteamGridDB' ? await topSgdb('icon', real) : (await getIconUrls(real))?.fetch;
				if (u) out.names.icon = (await toWork(u, `a_${real}_icon_${hash(u)}.img`)) ?? undefined;
			}
			if (pieces.studio === 'My file' && studioName) {
				const slug = studioSlug(studioName);
				const have = (await rpc<{ names: string[] }>(backend.vhs_studios())).names ?? [];
				const f = have.find((n) => n.toLowerCase().replace(/\.(png|jpg)$/, '') === slug);
				if (f) out.names.studio_logo = f;
			}
			out.found = { logo: !!out.names.logo, hero: !!out.names.hero, icon: !!out.names.icon, studio: !!out.names.studio_logo };
			return out;
		})();
		assetCache.set(key, p);
	}
	return p;
}

// ---- making covers -------------------------------------------------------------------------------------------------------------

export type CoverRec = { key: string; base: string; i: number; seed: number; state: 'wait' | 'render' | 'ready' | 'failed'; file?: string; url?: string; style?: any; used?: any; error?: string; sig: string };
export type GenSpec = { game: GameCtx; bases: BaseRef[]; count: number; seed: number; cfg: Cfg; opts: Opts };

const CHUNK = 3;
/** The Stylizer's error text when the PC ran out of memory (numpy's MemoryError, an allocator failure). */
const OUT_OF_MEMORY = /MemoryError|Unable to allocate|out of memory|bad_alloc/i;
/** How many Stylizer processes this PC can run at once, learnt after it ran out of memory (absent = no limit learnt). */
const PAR_CAP_KEY = 'gpe-stylizer-par-cap';
/** A number a test can change from the console (localStorage) without a build. */
const tuned = (key: string, dflt: number, lo: number, hi: number) => {
	const v = Number(globalThis.localStorage?.getItem(key));
	return v >= lo && v <= hi ? Math.floor(v) : dflt;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Bytes that cross the plugin bridge stay in Steam's memory for good (49 MB sent = +46 MB in steam.exe, measured), and a cover is ~1 MB. So a cover is not
// fetched as base64: the backend puts a copy in the grid folder and Steam's own image server hands it to the <img>. The copies are deleted when let go.
const LOOPBACK = 'https://steamloopback.host/customimages/';
const LINKED = LOOPBACK + 'gpe_prev_';
const dropped = new Set<string>();
let dropTimer: ReturnType<typeof setTimeout> | undefined;
const sweepHooks: Array<() => void> = [];

/** Runs `cb` when every cover URL handed out so far stops being valid (the studio closed). */
export const onCoversReleased = (cb: () => void): void => void sweepHooks.push(cb);

/** Lets go of a URL from `workBlobUrl`: a blob is revoked, a linked copy is deleted from the grid folder (in one batch). */
export function releaseCover(url: string | undefined | null) {
	if (!url) return;
	if (!url.startsWith(LINKED)) {
		if (url.startsWith('blob:')) URL.revokeObjectURL(url);
		return;
	}
	dropped.add(url.slice(LINKED.length).split('?')[0]);
	clearTimeout(dropTimer);
	dropTimer = setTimeout(async (): Promise<void> => {
		const names = [...dropped];
		dropped.clear();
		try {
			const id3 = await resolveSteamId3();
			if (id3) await backend.vhs_cover_unlink(id3, JSON.stringify(names));
		} catch {
			/* a leftover copy is swept at the next start */
		}
	}, 500);
}

/** Deletes every linked cover copy (all Steam users: also what a crashed session left) and tells the owners of cover URLs. */
export async function releaseAllCovers(): Promise<void> {
	clearTimeout(dropTimer);
	dropped.clear();
	sweepHooks.forEach((cb) => cb());
	try {
		await backend.vhs_cover_unlink('', '[]');
	} catch {
		/* the next start sweeps again */
	}
}

async function blobUrl(file: string): Promise<string | null> {
	try {
		const id3 = await resolveSteamId3();
		if (id3) {
			const l = await rpc<{ ok: boolean; file?: string }>(backend.vhs_cover_link(id3, file));
			if (l.ok && l.file) return `${LOOPBACK}${l.file}?t=${Date.now()}`;
		}
		const r = await rpc<{ ok: boolean; b64?: string }>(backend.vhs_cover(file));
		if (!r.ok || !r.b64) return null;
		const bin = atob(r.b64);
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
	} catch {
		return null;
	}
}

/**
 * One window's worth of covers. `generate` lists the covers wanted (a few for each base picture), reuses the ones already made with the same settings,
 * and makes the rest three at a time: a cover shows up as soon as its file exists, its settings (style) a moment later when its batch is done.
 */
export class Session {
	recs: CoverRec[] = [];
	busy = false;
	done = 0;
	total = 0;
	problem = '';
	private gen = 0;
	private rendering = false;
	private active = 0;
	private cache = new Map<string, CoverRec>();
	private subs = new Set<() => void>();
	private counter = 0;
	/** Makes this window's file names its own: a copy left over from an earlier window can never be mistaken for one of these covers. */
	private readonly sid = Date.now().toString(36);
	private chain: Promise<void> = Promise.resolve();

	subscribe(fn: () => void): () => void {
		this.subs.add(fn);
		return () => {
			this.subs.delete(fn);
		};
	}
	private emit() {
		this.subs.forEach((f) => f());
	}
	get(key: string) {
		return this.recs.find((r) => r.key === key);
	}

	/** Kills the Stylizer process of the batch being made, if there is one. */
	private async killRender() {
		if (!this.rendering) return;
		this.rendering = false;
		this.active = 0;
		try {
			await backend.vhs_render_cancel();
		} catch {
			/* already gone */
		}
	}

	/**
	 * The Stylizer opened (or its pictures changed): does now what the first Generate would wait for -- the store facts, the logo / hero / icon
	 * downloads, and one throwaway cover per picture so the engine's caches hold it -- while the user picks settings. Pictures one after the
	 * other; stops when a run starts (the run warms what it still needs itself).
	 */
	async prewarm(g: GameCtx, bases: BaseRef[], cfg: Cfg, opts: Opts): Promise<void> {
		if (this.busy) return; // a run is on (Generate pressed straight away): it warms its own pictures
		const my = ++warmEpoch;
		try {
			const meta = await this.meta(g, cfg, opts);
			const assets = await resolveAssets(g, cfg.pieces, meta.dev);
			for (const b of bases) {
				if (my !== warmEpoch || this.busy) return;
				await warmBase(g, b, { meta, assets: assets.names });
			}
		} catch (e) {
			console.warn('[GamePageEnhancer] Stylizer warm-up failed: ' + String(e));
		}
	}

	/**
	 * Ends the current run: nothing more is started (the run itself notices at its next check). `keepWarm`: a warm-up that is only getting the
	 * engine's caches ready (no run of covers going) carries on, so going from Stylize back to SteamGridDB does not throw its work away.
	 */
	async cancel(keepWarm = false) {
		this.gen++;
		const hadRun = this.busy || this.rendering;
		this.busy = false;
		await this.killRender();
		if (!keepWarm || hadRun) await stopWarm();
	}

	/** Ends the run now: the covers already made stay, the ones still waiting go. */
	async stop() {
		await this.cancel();
		this.recs = this.recs.filter((r) => r.state === 'ready');
		this.problem = '';
		this.emit();
	}

	/** The window moved on to another game: nothing of the old one stays on screen. */
	async reset() {
		await this.cancel();
		this.recs = [];
		this.total = 0;
		this.done = 0;
		this.problem = '';
		this.emit();
	}

	dispose() {
		void this.cancel();
		this.subs.clear();
		for (const r of this.cache.values()) if (r.url) URL.revokeObjectURL(r.url);
		this.cache.clear();
		this.recs = [];
		void cleanDrafts(''); // the window is gone: unapplied covers, warm-up output and downloaded pictures are of no use any more (options.json stays)
		void releaseAllCovers();
	}

	/** Old covers nobody shows any more give their memory back (each is a 0.5-1.5 MB picture). */
	private trim() {
		if (this.cache.size <= 72) return;
		const live = new Set(this.recs.map((r) => r.sig));
		for (const [sig, r] of this.cache) {
			if (this.cache.size <= 48) break;
			if (live.has(sig)) continue;
			releaseCover(r.url);
			this.cache.delete(sig);
		}
	}

	/**
	 * Makes the covers `spec` asks for: a few for each base picture, reusing the ones already made with the same settings, the rest three at a time (a
	 * cover shows up as soon as its file exists, its settings a moment later when its batch is done). Runs are made one after the other: a newer call
	 * ends the older run first, so two of them never start the Stylizer at once.
	 */
	generate(spec: GenSpec): Promise<void> {
		const my = ++this.gen;
		warmEpoch++; // warm-ups not started yet are not needed any more: the run warms its own pictures
		this.busy = true;
		this.done = 0;
		this.problem = '';
		this.emit();
		void this.killRender();
		this.chain = this.chain
			.then(() => this.run(spec, my))
			.catch((e) => {
				console.warn('[GamePageEnhancer] making covers failed: ' + String(e));
				if (my === this.gen) {
					this.busy = false;
					this.problem = 'Something went wrong while making the covers.';
					this.emit();
				}
			});
		return this.chain;
	}

	private async run(spec: GenSpec, my: number) {
		if (my !== this.gen) return;
		const { game, opts, cfg } = spec;
		const first = spec.bases[0];
		const meta = await this.meta(game, cfg, opts);
		if (my !== this.gen) return;
		const assets = await resolveAssets(game, cfg.pieces, meta.dev);
		if (my !== this.gen) return;
		const sigBase = JSON.stringify({ g: game.appid, c: cfg, a: assets.names, t: meta.title, s: meta.slogan });
		const list: CoverRec[] = [];
		// look by look: the same look on each picture is made one after the other, so side by side they finish together
		for (let i = 0; i < spec.count; i++) {
			for (const b of spec.bases) {
				const seed = spec.seed + i;
				const key = `${b.id}|${i}`;
				const sig = hash(`${sigBase}|${baseKey(b)}|${seed}`);
				const hit = this.cache.get(sig);
				if (hit && hit.state === 'ready') list.push({ ...hit, key, base: b.id, i, seed });
				else list.push({ key, base: b.id, i, seed, state: 'wait', sig });
			}
		}
		this.recs = list;
		this.total = list.filter((r) => r.state === 'wait').length;
		this.emit();
		if (!first) return this.finish(my);
		const needed = spec.bases.filter((b) => list.some((r) => r.base === b.id && r.state === 'wait'));
		const files = new Map<string, string>();
		for (const b of needed) {
			const f = await baseFile(game, b);
			if (my !== this.gen) return;
			if (f) files.set(b.id, f);
			else for (const r of list) if (r.base === b.id && r.state === 'wait') Object.assign(r, { state: 'failed', error: 'Could not get that picture.' });
		}
		// a warm-up of these pictures already running: wait for it (starting the same work beside it is slower than waiting)
		await Promise.all(needed.map((b) => warming.get(warmKey(game, b))));
		if (my !== this.gen) return;
		this.emit();
		const todo = list.filter((r) => r.state === 'wait');
		const ps = poolAndStyle(cfg, opts);
		const pool = ps.pool;
		// engine 3: covers are made from the capsule, and the hero picture is only used when the job asks for it. Picking a hero source IS asking for it.
		const wantsHero = !!assets.names.hero && cfg.pieces.hero !== 'Capsule' && !(typeof ps.style === 'object' && ps.style.art_source);
		const style = wantsHero ? { ...(typeof ps.style === 'object' ? ps.style : {}), art_source: 'hero' } : ps.style;
		const metaUse = !cfg.metaOn ? [] : cfg.meta.length < opts.metaFields.length ? cfg.meta : undefined;
		// several Stylizer processes at once (each cover is drawn on one core): the chunks are handed out to a few workers
		// a picture still cold: one cover of it first (the engine fills its caches once), then the rest side by side
		const firstOf = new Map<CoverRec, BaseRef>();
		for (const b of needed) {
			if (!files.has(b.id) || warmKnown(warmKey(game, b))) continue;
			const r = todo.find((x) => x.base === b.id);
			if (r) firstOf.set(r, b);
		}
		if (firstOf.size) {
			const first = [...firstOf.keys()];
			let at = 0;
			const one = async () => {
				while (my === this.gen) {
					const r = first[at++];
					if (!r) return;
					await this.renderPart(my, [r], { meta, metaUse, assets, pool, style, files });
					if (r.state === 'ready') warmNote(warmKey(game, firstOf.get(r)!));
				}
			};
			await Promise.all(Array.from({ length: Math.min(this.par(), first.length) }, one));
			if (my !== this.gen) return;
		}
		const rest = todo.filter((r) => !firstOf.has(r));
		const size = tuned('gpe-stylizer-chunk', Math.max(1, Math.min(CHUNK, Math.ceil(rest.length / this.par()))), 1, 12); // small batches so every worker has some
		const chunks: CoverRec[][] = [];
		for (let at = 0; at < rest.length; at += size) chunks.push(rest.slice(at, at + size));
		let next = 0;
		const worker = async () => {
			while (my === this.gen) {
				const part = chunks[next++];
				if (!part) return;
				await this.renderPart(my, part, { meta, metaUse, assets, pool, style, files });
			}
		};
		const ran = Math.min(this.par(), chunks.length);
		await Promise.all(Array.from({ length: ran }, worker));
		// a PC that ran out of memory (several Stylizer processes each load the models): remember a lower limit for this PC, then make the
		// covers that failed that way again, one at a time
		const oom = todo.filter((r) => r.state === 'failed' && OUT_OF_MEMORY.test(r.error ?? ''));
		if (oom.length && my === this.gen) {
			const cap = Math.max(1, ran - 1);
			globalThis.localStorage?.setItem(PAR_CAP_KEY, String(cap));
			console.warn(`[GamePageEnhancer] Stylizer ran out of memory with ${ran} at once: limit is now ${cap}; making ${oom.length} cover(s) again, one at a time`);
			for (const r of oom) Object.assign(r, { state: 'wait', error: undefined });
			this.problem = '';
			this.emit();
			for (const r of oom) {
				if (my !== this.gen) return;
				await this.renderPart(my, [r], { meta, metaUse, assets, pool, style, files });
			}
		}
		this.finish(my);
	}

	/**
	 * How many Stylizer processes run side by side: half the cores, at most 4, fewer on a PC with little memory (each process loads the models), and never
	 * more than the limit this PC learnt after running out of memory (PAR_CAP_KEY). `gpe-stylizer-par` in localStorage overrides it all (tests).
	 */
	par(): number {
		const cores = Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 4) / 2)));
		const gb = Number((globalThis.navigator as any)?.deviceMemory) || 8; // Chromium reports at most 8
		const byRam = gb <= 2 ? 1 : gb <= 4 ? 2 : 4;
		const learnt = tuned(PAR_CAP_KEY, 6, 1, 6);
		return tuned('gpe-stylizer-par', Math.min(cores, byRam, learnt), 1, 6);
	}

	/** One batch of covers through one hidden Stylizer process; polls it and shows each cover as soon as its file exists. */
	private async renderPart(my: number, part: CoverRec[], c: { meta: CoverMeta; metaUse: string[] | undefined; assets: AssetSet; pool: unknown; style: unknown; files: Map<string, string> }) {
		const gid = ++this.counter;
		const jobs = part.map((r, k) => {
			r.file = `c_${this.sid}_${gid}_${k}.png`;
			r.state = 'render';
			return { id: r.key, capsule: c.files.get(r.base), out: r.file, seed: r.seed, meta: c.meta, meta_use: c.metaUse, assets: c.assets.names, pool: c.pool, style: c.style };
		});
		this.emit();
		let start: { ok: boolean; batch?: string; error?: string };
		try {
			start = await rpc<{ ok: boolean; batch?: string; error?: string }>(backend.vhs_render_start(JSON.stringify(jobs)), 40_000);
		} catch (e) {
			start = { ok: false, error: String((e as Error)?.message ?? e) };
		}
		if (my !== this.gen) {
			// ended while the process was being started: it must not run on (a newer run waits behind this one, so nothing of theirs is hit)
			if (start.ok) {
				try {
					await backend.vhs_render_cancel();
				} catch {
					/* already gone */
				}
			}
			return;
		}
		if (!start.ok || !start.batch) {
			this.problem = start.error ?? 'The Stylizer did not start.';
			for (const r of part) Object.assign(r, { state: 'failed', error: this.problem });
			this.emit();
			return;
		}
		this.rendering = true;
		this.active++;
		try {
			const loaded = new Set<number>();
			const t0 = Date.now();
			/** Shows cover k once its whole file can be had. False = not there yet (the engine's count runs a moment ahead of the disk): asked again. */
			const show = async (k: number): Promise<boolean> => {
				const r = part[k];
				const u = await blobUrl(r.file!);
				if (my !== this.gen) {
					releaseCover(u);
					return true;
				}
				if (!u) return false;
				loaded.add(k);
				r.url = u;
				r.state = 'ready';
				this.done++;
				this.cache.set(r.sig, r);
				this.trim();
				this.emit();
				return true;
			};
			for (;;) {
				await sleep(300);
				if (my !== this.gen) return;
				const p = await rpc<{ ok: boolean; done: number; finished: boolean; results?: Array<{ id: string; ok: boolean; style?: any; used?: any; error?: string }> }>(backend.vhs_render_poll(start.batch));
				if (my !== this.gen) return;
				// the progress file is rewritten after every cover and may be read half way: once the batch says it is finished, every cover that did not fail is loaded,
				// whatever `done` said (a stale count used to leave the last cover of a batch as an empty frame for good)
				const failedIds = new Set((p.results ?? []).filter((x) => !x.ok).map((x) => x.id));
				const upto = p.finished ? part.length : Math.min(p.done ?? 0, part.length);
				for (let k = 0; k < upto; k++) {
					if (loaded.has(k) || failedIds.has(part[k].key)) continue;
					await show(k); // not there yet: the next poll asks again
					if (my !== this.gen) return;
				}
				if (p.finished) {
					// the results file is gone after this poll (it is read once), so what is still missing is asked for here, for a few seconds
					for (let tries = 0; tries < 20; tries++) {
						const miss = part.map((_, k) => k).filter((k) => !loaded.has(k) && !failedIds.has(part[k].key));
						if (!miss.length) break;
						await sleep(250);
						if (my !== this.gen) return;
						for (const k of miss) await show(k);
						if (my !== this.gen) return;
					}
					for (const res of p.results ?? []) {
						const r = part.find((x) => x.key === res.id);
						if (!r) continue;
						if (res.ok) {
							r.style = res.style;
							r.used = res.used;
						} else Object.assign(r, { state: 'failed', error: res.error ?? 'It could not be made.' });
					}
					for (const r of part) if (r.state !== 'ready' && r.state !== 'failed') Object.assign(r, { state: 'failed', error: 'The picture did not arrive.' });
					this.emit();
					return;
				}
				if (Date.now() - t0 > 120_000) {
					for (const r of part) if (r.state !== 'ready') Object.assign(r, { state: 'failed', error: 'Took too long.' });
					this.problem = 'The Stylizer took too long.';
					return;
				}
			}
		} finally {
			if (--this.active <= 0) {
				this.active = 0;
				this.rendering = false;
			}
		}
	}

	private finish(my: number) {
		if (my !== this.gen) return;
		this.busy = false;
		this.emit();
	}

	private async meta(game: GameCtx, cfg: Cfg, opts: Opts): Promise<CoverMeta> {
		const m = await fetchCoverMeta(game.real || game.appid, game.name, opts.taglines, cfg.tagline);
		return { ...m, title: cfg.title.trim() ? cfg.title.trim().toUpperCase() : m.title, slogan: cfg.tagline.trim() ? cfg.tagline.trim().toUpperCase() : m.slogan };
	}
}

// ---- putting a cover on a game ------------------------------------------------------------------------------------------------

export type ApplyOutcome = 'applied' | 'failed';
const CAPSULE = () => SLOTS.find((s) => s.slot === 'capsule')!;

/**
 * A note inside the PNG itself (a text chunk no viewer shows): "this picture was made by the Stylizer". The backend never keeps a picture with this note as
 * the user's original, also when our own record of the cover is gone (new PC, restored artwork, cleared settings).
 */
export function markMade(b64: string): string {
	const bin = atob(b64);
	if (!bin.startsWith('\x89PNG') || bin.includes(MADE)) return b64;
	const body = 'tEXt' + MADE + '\0' + '1';
	let crc = ~0;
	for (let i = 0; i < body.length; i++) {
		crc ^= body.charCodeAt(i);
		for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
	}
	const be = (n: number) => String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
	const at = 33; // behind the signature (8) and the header chunk (25), which must stay first
	return btoa(bin.slice(0, at) + be(body.length - 4) + body + be(~crc) + bin.slice(at));
}
const MADE = 'gpe-stylized'; // also in backend/vhs.lua (M.stash)

/** Sets the cover as the capsule of `game`. The picture it replaces is kept first (once), so "Reset" can put it back. */
export async function applyCover(game: GameCtx, rec: CoverRec, look: Look, art: ArtState | null): Promise<ApplyOutcome> {
	if (!rec.file) return 'failed';
	try {
		const id3 = await resolveSteamId3();
		const had = !!art?.capsule;
		if (id3 && had && !getLook(game.appid)) await backend.vhs_stash(id3, game.appid, 'capsule');
		const r = await rpc<{ ok: boolean; b64?: string }>(backend.vhs_cover(rec.file));
		if (!r.ok || !r.b64) return 'failed';
		await writeArt(game.appid, CAPSULE(), markMade(r.b64), 'png', had, art?.capsule);
		unmarkApplied(game.appid, 'capsule');
		putLook(game.appid, 'capsule', look);
		window.dispatchEvent(new Event('gpe-art-changed'));
		return 'applied';
	} catch (e) {
		console.warn('[GamePageEnhancer] could not apply the cover: ' + String(e));
		return 'failed';
	}
}

/** True when the capsule file is a cover the Stylizer made, false when it is another picture, null when that can't be told (covers from before the note existed). */
export async function isCoverFile(file: string): Promise<boolean | null> {
	try {
		if (!/\.png$/i.test(file)) return false;
		const res = await fetch(`https://steamloopback.host/customimages/${file.replace(/^.*[\\/]/, '')}?t=${Date.now()}`);
		if (!res.ok) return null;
		return new TextDecoder('latin1').decode(await res.arrayBuffer()).includes(MADE) || null;
	} catch {
		return null;
	}
}

/** The cover was replaced by another picture for good: no look any more, and the picture kept for "Reset" goes to the kept originals. */
export async function retireCover(appid: number): Promise<void> {
	await rpc<{ ok: boolean }>(backend.vhs_retire(appid, 'capsule')).catch((): null => null);
	putLook(appid, 'capsule', null);
}

/** Puts back what the capsule held before a cover was applied (or Steam's own when it held nothing). */
export async function resetCover(game: GameCtx): Promise<boolean> {
	try {
		const kept = await rpc<{ ok: boolean; b64?: string; ext?: string }>(backend.vhs_unstash(game.appid, 'capsule', true));
		if (kept.ok && kept.b64) await writeArt(game.appid, CAPSULE(), kept.b64, kept.ext === 'webp' || kept.ext === 'gif' ? 'png' : (kept.ext ?? 'png'), true);
		else await clearArtwork(CAPSULE(), game.appid);
		putLook(game.appid, 'capsule', null);
		window.dispatchEvent(new Event('gpe-art-changed'));
		return true;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not reset the capsule: ' + String(e));
		return false;
	}
}

/** Saves work files (covers or downloaded pictures) as one file or one zip. `dest` empty = the add-on's exports folder. */
export async function saveFiles(entries: Array<{ file: string; as: string }>, dest: string, zipName: string): Promise<{ ok: boolean; path?: string; error?: string }> {
	try {
		return await rpc<{ ok: boolean; path?: string; error?: string }>(backend.vhs_save(JSON.stringify(entries), dest, zipName));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

/** The picture a cover replaced (kept when it was applied), as an object URL, or null. */
export async function keptPictureUrl(appid: number): Promise<string | null> {
	try {
		const r = await rpc<{ ok: boolean; b64?: string; ext?: string }>(backend.vhs_unstash(appid, 'capsule', false));
		if (!r.ok || !r.b64) return null;
		const bin = atob(r.b64);
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return URL.createObjectURL(new Blob([bytes], { type: r.ext === 'jpg' || r.ext === 'jpeg' ? 'image/jpeg' : r.ext === 'webp' ? 'image/webp' : 'image/png' }));
	} catch {
		return null;
	}
}

export const hasAppliedLook = (appid: number) => !!getLook(appid);
export const isCapsuleOurs = (appid: number) => !!getLook(appid) || !!getApplied(appid).capsule;
export { toWork as fetchToWork, hash as hashOf, blobUrl as workBlobUrl };

// debugging aid (CDP): `__gpeStylizer.getStatus()`, `.loadOptions()` ...
(globalThis as any).__gpeStylizer = { markMade, warmRuns: () => warmRuns, getStatus, loadOptions, installState, getLook, looksCount, defaultCfg, buildJob, cfgFromPreset, styleOfFams };
