/**
 * Store overlays: a small mark of the store on a game's pictures. How a mark looks: overlayArt.ts. The settings: artPage.tsx.
 *
 * A mark is an element of ours laid over the picture Steam draws. No picture file is ever written, so switching off leaves nothing behind,
 * and moving pictures, Stylizer covers and SteamGridDB pictures need no special care.
 *
 * Nothing is watched and nothing runs on a timer: an <img> tells when its picture has arrived (`load`, heard once for the whole page), and its
 * address says which game and which kind of picture it is. No name of Steam's own classes is needed for that. Only a list icon has no such
 * address; there the row knows its game (libraryList.ts). A game the settings leave out costs one look at its address.
 */
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { gameKind, onKindsChanged } from './gameType';
import { onListRows, rowAppId } from './libraryList';
import { notifyPrefChanged } from './prefBus';
import { ANY, CONSOLE_MARKS, markOfConsole } from './consoleMarks';
import { draw, drawPic, type Look, lookKey, LOOKS, type Mark, placeOwn, type Side, type Size, type Slot, SLOT_KEYS, slotOfShape, STORES } from './overlayArt';
import { getConsoleSys, onConsoleSys } from './prefs';
import { onAppPage } from './pageWatcher';
import { onRetroLink, retroLink } from './retro';
import { steamSel } from './steamSelectors';
import { getLook, isCoverFile } from './stylizer';

declare const backend: any;

/** '' = as set above it; a look; `pic:<id>` = one somebody made; `own:<file>` = the user's; 'none'. */
export type Choice = string;
export type GameRule = { /** a store, or 'none' */ s?: string; l?: Choice };
export type Overlays = { on: boolean; auto: boolean; slots: Record<Slot, boolean>; look: Look; size: Size; side: Side; sty: boolean; pick: Record<string, Choice>; games: Record<string, GameRule> };

const KEY = 'gpe-overlays';
const text = (v: unknown): v is string => typeof v === 'string';
/** What is stored, with everything that is missing or not understood as it comes from the factory. */
export function readOverlays(raw: string | null): Overlays {
	let v: any = {};
	try {
		v = JSON.parse(raw ?? '{}') ?? {};
	} catch {
		/* damaged: the defaults */
	}
	const games: Record<string, GameRule> = {};
	for (const [id, r] of Object.entries(v.games ?? {}) as [string, any][]) {
		const s = text(r?.s) && (r.s === 'none' || STORES[r.s]) ? r.s : undefined;
		const l = text(r?.l) && r.l ? r.l : undefined;
		if (/^\d+$/.test(id) && (s || l)) games[id] = { ...(s && { s }), ...(l && { l }) };
	}
	const pick: Record<string, Choice> = {};
	for (const [k, c] of Object.entries(v.pick ?? {})) if (text(c) && c) pick[k] = c;
	return {
		on: v.on === true,
		auto: v.auto !== false,
		slots: Object.fromEntries(SLOT_KEYS.map((s) => [s, v.slots?.[s] !== false])) as Record<Slot, boolean>,
		look: LOOKS.some(([l]) => l === v.look) ? v.look : 'corner',
		size: ['s', 'm', 'l'].includes(v.size) ? v.size : 'm',
		side: v.side === 'right' ? 'right' : 'left',
		sty: v.sty !== false,
		pick,
		games,
	};
}
let cfg = readOverlays(localStorage.getItem(KEY));
export const overlays = (): Overlays => cfg;
const listeners = new Set<() => void>();
export const onOverlays = (f: () => void): (() => void) => {
	listeners.add(f);
	return () => void listeners.delete(f);
};
/** For Run diagnostics: other settings for a moment, never stored; `null` = the real ones again. */
let trying = false;
export function tryOverlays(v: Partial<Overlays> | null): void {
	trying = !!v;
	cfg = { ...readOverlays(v ? null : localStorage.getItem(KEY)), ...v };
	refresh();
	notifyPrefChanged(); // the settings show what is, also after a check
}
export function setOverlays(v: Partial<Overlays>): void {
	if (breaks.overlays) return;
	cfg = { ...cfg, ...v };
	if (!trying) localStorage.setItem(KEY, JSON.stringify(cfg));
	void loadOwn(false).then(refresh, () => undefined);
	refresh();
}
/** The rule of some games; `null` takes it away. */
export function setGames(ids: number[], rule: GameRule | null): void {
	const games = { ...cfg.games };
	for (const id of ids) {
		if (rule?.s || rule?.l) games[String(id)] = { ...(rule.s && { s: rule.s }), ...(rule.l && { l: rule.l }) };
		else delete games[String(id)];
	}
	setOverlays({ games });
}

// ---------------------------------------------------------------------------------------------------------------- which mark

/** The store a game's mark is for by itself: only games added through this plugin have one (gameType.ts). */
/** "GameCube", or '' when it is no console game. */
export const consoleName = (appid: number): string => {
	const k = ownStore(appid);
	return CONSOLE_MARKS[k] ? (k === ANY ? 'Console game' : CONSOLE_MARKS[k].name) : '';
};
export const ownStore = (appid: number): string => {
	const k = gameKind(appid);
	if (k !== 'standalone') return k;
	// a console game: added by this plugin, or a shortcut of the user's that is linked to one
	const sys = retroLink(appid)?.sys ?? getConsoleSys(appid);
	return sys === undefined ? '' : markOfConsole(sys);
};
export function storeFor(appid: number, c: Overlays = cfg): string {
	const s = c.games[String(appid)]?.s;
	return s === 'none' ? '' : s || (c.auto ? ownStore(appid) : '');
}
export const hasMark = (appid: number, c: Overlays = cfg): boolean => c.games[String(appid)]?.s !== 'none' && !!(storeFor(appid, c) || c.games[String(appid)]?.l?.startsWith('own:'));

/** The mark for a store's kind of picture. `ch` may name something this kind of picture has not got: then the look that is set for all. */
export function markOf(k: string, slot: Slot, ch: Choice, c: Overlays = cfg): Mark | null {
	if (ch === 'none') return null;
	if (ch.startsWith('own:')) {
		const o = own.get(ch.slice(4));
		if (o?.slot === slot) return o.mark;
	} else if (ch.startsWith('pic:')) {
		const m = drawPic(ch.slice(4), slot);
		if (m) return m;
	}
	if (!STORES[k]) return null;
	const set = c.pick[`${lookKey(k)}:${slot}`] ?? '';
	const look = [ch, set, c.look].find((l) => LOOKS.some(([x]) => x === l)) as Look;
	return draw(k, look, slot, c.size, c.side);
}
export const choiceFor = (appid: number, slot: Slot, k: string, c: Overlays = cfg): Choice => {
	const l = c.games[String(appid)]?.l ?? '';
	const fits = l.startsWith('own:') ? own.get(l.slice(4))?.slot === slot : l.startsWith('pic:') ? !!drawPic(l.slice(4), slot) : !!l;
	return fits ? l : (c.pick[`${lookKey(k)}:${slot}`] ?? '');
};
export function markFor(appid: number, slot: Slot, c: Overlays = cfg): Mark | null {
	if (!c.on || !c.slots[slot] || !hasMark(appid, c)) return null;
	const k = storeFor(appid, c);
	return markOf(k, slot, choiceFor(appid, slot, k, c), c);
}

/** One class per different mark: a hundred covers of one store share one rule and one picture. */
const classes = new Map<string, string>();
const rules: string[] = [];
let base = 0; // how many of the sheet's rules are not marks
let sheet: HTMLStyleElement | undefined;
const BASE = `.gpe-ov { position: absolute; display: none; pointer-events: none; z-index: 1; background: 0 0 / 100% 100% no-repeat; }
img ~ .gpe-ov, .gpe-ov.solo { display: block; }
.ov-shot { position: relative; display: block; flex: none; overflow: hidden; border-radius: 4px; background: rgba(255,255,255,.05); }
.ov-shot::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(255,255,255,.09); pointer-events: none; }
.ov-shot > img { display: block; width: 100%; height: 100%; object-fit: cover; }
.ov-shot.cover { aspect-ratio: 2/3; } .ov-shot.wide { aspect-ratio: 16/9; } .ov-shot.hero { aspect-ratio: 3/1; } .ov-shot.icon { aspect-ratio: 1; border-radius: 4px; }
.ov-chip { display: inline-grid; place-items: center; flex: none; border-radius: 24%; box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }`;
export function classOf(m: Mark): string {
	const doc = getLibraryDocument();
	if (!sheet?.isConnected || sheet.ownerDocument !== doc) {
		classes.clear();
		rules.length = 0;
		doc.getElementById('gpe-ov-css')?.remove(); // of an earlier load of this plugin
		sheet = doc.createElement('style');
		sheet.id = 'gpe-ov-css';
		sheet.textContent = BASE;
		doc.head.appendChild(sheet);
		base = sheet.sheet!.cssRules.length;
	}
	// rules added while running are lost when a sheet is moved in the page: put back
	const own = sheet.sheet!;
	if (own.cssRules.length < base + rules.length) rules.forEach((r) => own.insertRule(r, own.cssRules.length));
	const id = m.css + m.img;
	let c = classes.get(id);
	if (!c) {
		// named after what it is, not counted: marks already on the page keep their class when the sheet is made anew, and a counted one then meant another
		// mark (a page header wore the corner of a cover, 530 px wide)
		let h = 5381;
		for (let i = 0; i < id.length; i++) h = (Math.imul(h, 33) ^ id.charCodeAt(i)) >>> 0;
		c = `gpe-ov-${h.toString(36)}`;
		classes.set(id, c);
		rules.push(`.gpe-ov.${c} { ${m.css}; background-image: url("${m.img}"); }`);
		own.insertRule(rules[rules.length - 1], own.cssRules.length);
	}
	return `gpe-ov ${c}`;
}

// ---------------------------------------------------------------------------------------------------------------- on Steam's pictures

const CUSTOM = /\/customimages\/(\d+)(p|_hero|)\.\w+(?:\?|$)/;
const OFFICIAL = /\/(?:client)?assets\/(?:[a-z_]+\/)?(\d+)\/(?:[^?]*\/)?(library_600x900|library_capsule|library_hero|library_header|header)(?:_2x)?\.\w+(?:\?|$)/;
/** Which game and which kind of picture an address is; null: not one of a game's four. */
export function readAddress(src: string): { appid: number; slot: Slot } | null {
	const c = CUSTOM.exec(src);
	if (c) return { appid: Number(c[1]), slot: c[2] === 'p' ? 'cover' : c[2] ? 'hero' : 'wide' };
	const o = OFFICIAL.exec(src);
	return o ? { appid: Number(o[1]), slot: o[2] === 'library_hero' ? 'hero' : o[2].endsWith('header') ? 'wide' : 'cover' } : null;
}

/** What the running costs were: read by Run diagnostics. */
export const spent = { seen: 0, marks: 0, ms: 0 };
/** Boxes are measured once per kind of box, never per picture. */
type Box = { use: boolean; radius: string; loose: boolean };
const boxes = new Map<string, Box>();
/**
 * The first card of Recent Games holds its picture twice: the second is the reflection behind the played time. Told by that, not by its size:
 * themes stretch it, shrink it, or hide it.
 */
export function isReflection(img: HTMLImageElement): boolean {
	const card = img.parentElement?.parentElement?.parentElement;
	const first = card && Array.from(card.querySelectorAll('img')).find((i) => i.src === img.src);
	return !!first && first !== img;
}
/** Measure again (a theme changed the boxes). */
export const remeasure = (): void => boxes.clear();
function boxOf(img: HTMLImageElement, box: HTMLElement, slot: Slot): Box {
	const id = `${slot}|${box.className}|${img.className}`;
	let b = boxes.get(id);
	if (!b) {
		const win = img.ownerDocument.defaultView as any;
		const st = win.getComputedStyle(box);
		// a mark needs a box it can lie in (the header's lies in the one above), and a picture that is shown
		// (SpaceTheme takes the anchor off the big Recent Games card: a box that holds nothing but its picture gets it back from us)
		const loose = slot !== 'hero' && st.position === 'static' && Array.from(box.children).every((e) => /^(IMG|INPUT)$/.test(e.tagName) || e.classList.contains('gpe-ov')) && Math.abs(img.offsetWidth - box.offsetWidth) < 3;
		// a theme may show the header picture again inside a card of its own (drifter): the mark would lie on the card's words, not on the picture
		const card = img.offsetParent;
		const stray = slot === 'hero' && !breaks.herocard && !!card && !img.closest(steamSel('topCap', 'TopCapsule')) && img.getBoundingClientRect().top - card.getBoundingClientRect().top > 24;
		const lies = slot === 'hero' ? !stray : st.position !== 'static' || loose;
		const none = !breaks.reflection && (win.getComputedStyle(img).display === 'none' || (slot === 'wide' && isReflection(img)));
		b = { use: lies && !none && !(slot === 'wide' && img.offsetWidth > box.offsetWidth * 1.5), radius: win.getComputedStyle(img).borderTopLeftRadius, loose };
		if (!img.offsetWidth) return b; // not drawn yet: measured again next time
		boxes.set(id, b);
	}
	return b;
}
const mine = (box: Element): HTMLElement | null => {
	for (let e = box.lastElementChild; e; e = e.previousElementSibling) if (e.classList.contains('gpe-ov')) return e as HTMLElement;
	return null;
};

/** The game's picture is a cover of the Stylizer (it carries the maker's note in the file; asked once per file). */
const styled = new Map<string, boolean>();
function isStyled(img: HTMLImageElement, appid: number): boolean {
	if (!getLook(appid)) return false;
	const src = img.src;
	const known = styled.get(src);
	if (known !== undefined) return known;
	styled.set(src, true); // no mark until it is known, rather than one that goes away again
	void isCoverFile(src.replace(/\?.*$/, '')).then((yes) => {
		styled.set(src, yes !== false);
		if (yes === false && img.isConnected) put(img);
	}, () => styled.delete(src)); // no answer: asked again when the picture shows next
	return true;
}

function show(img: HTMLImageElement, slot: Slot, m: Mark | null): void {
	const box = img.parentElement;
	if (!box) return;
	const was = mine(box);
	if (!m) return was?.remove();
	const b = boxOf(img, box, slot);
	if (!b.use) return was?.remove();
	if (b.loose && box.style.position !== 'relative') box.style.position = 'relative';
	const cls = classOf(m);
	// Steam puts another picture into the same box behind the mark, which shows only after a picture (BASE)
	if (was && was.compareDocumentPosition(img) & 4) box.appendChild(was);
	if (was?.className === cls) return;
	const el = was ?? img.ownerDocument.createElement('i');
	el.className = cls;
	el.setAttribute('aria-hidden', 'true');
	if (b.radius !== '0px') el.style.borderRadius = `${b.radius} ${b.radius} 0 0`;
	if (!was) box.appendChild(el);
	spent.marks++;
	if (slot === 'hero' && /(^|;)right:/.test(m.css)) keepInView(el);
	else if (slot === 'hero') el.style.translate = '';
	if (slot === 'hero' && !was) {
		// told right after Steam has laid the page out and before it is painted: measuring here would make it do so twice
		const told = new (img.ownerDocument.defaultView as any).ResizeObserver(() => (el.isConnected ? giveWay(img.ownerDocument) : told.disconnect())) as ResizeObserver;
		told.observe(el);
	}
}
/** A theme may put the play bar's buttons into the corner of the header (lumina), or stretch the header behind the game list (Classic-Steam-Library): the mark makes room. */
export function giveWay(doc: Document): void {
	const marks = doc.querySelectorAll<HTMLElement>(`${steamSel('topCap', 'TopCapsule')} .gpe-ov`);
	if (!marks.length || breaks.markover) return;
	const buttons = [...doc.querySelectorAll(`${steamSel('playbar', 'AppButtonsContainer')} > *`)].map((b) => b.getBoundingClientRect()).filter((b) => b.width > 0);
	// the list's own box, not its rows: a long name reaches unseen past the edge, in Steam's own look too
	const list = doc.querySelector(steamSel('gameList', 'GameListEntryContainer'))?.closest('.ReactVirtualized__Grid')?.getBoundingClientRect();
	for (const m of marks) {
		const r = m.getBoundingClientRect();
		const over = (b: DOMRect, x: number, y: number): boolean => Math.min(b.right, r.right) - Math.max(b.left, r.left) > r.width * x && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > r.height * y;
		const hidden = buttons.some((b) => over(b, 0, 0)) || (!!list && over(list, 0.4, 0.2));
		m.style.visibility = hidden ? 'hidden' : '';
	}
}
/** Steam draws the header a little wider than the page; at the right a mark would hang out of view. */
function keepInView(el: HTMLElement): void {
	const box = el.offsetParent as HTMLElement | null;
	let page = box?.parentElement ?? null;
	while (page && !page.className.includes('Panel')) page = page.parentElement;
	const over = box && page ? box.getBoundingClientRect().right - page.getBoundingClientRect().right : 0;
	el.style.translate = over > 0 ? `${-over}px 0` : '';
}

/** Our own windows draw their marks themselves (`artPage.tsx` Shot), or show a picture as it is. */
const OURS = '[data-gpe-layer], [class^="gpe-"], .gm-art';
function put(img: HTMLImageElement): void {
	const at = readAddress(img.src);
	if (at) {
		const m = markFor(at.appid, at.slot);
		// nothing to show and nothing there: the usual case, done
		if (!m && !(img.parentElement && mine(img.parentElement))) return;
		if (img.closest(OURS)) return;
		show(img, at.slot, m && at.slot === 'cover' && cfg.sty && isStyled(img, at.appid) ? null : m);
	} else if (cfg.slots.icon) {
		const row = img.closest(steamSel('gameList', 'GameListEntryContainer'));
		if (row) putIcon(row, img);
	}
}
function putIcon(row: Element, img: HTMLImageElement): void {
	const id = rowAppId(row);
	show(img, 'icon', id === null ? null : markFor(id >>> 0, 'icon'));
}

function arrived(e: Event): void {
	const img = e.target as HTMLImageElement;
	if (img?.tagName !== 'IMG' || breaks.overlays) return;
	const t = performance.now();
	try {
		put(img);
	} catch (x) {
		console.warn('[GamePageEnhancer] overlay: ' + String(x));
	}
	spent.seen++;
	spent.ms += performance.now() - t;
}
/** Rows of the list are used again for other games: a row whose new game has the same icon loads nothing, so the list tells of its changes. */
function rowsChanged(rows: Element[]): void {
	if (!cfg.on || breaks.overlays) return;
	const t = performance.now();
	for (const row of rows) {
		const img = row.querySelector('img');
		if (img) putIcon(row, img);
	}
	spent.ms += performance.now() - t;
}

let heard: Document | undefined;
/** Everything on the page now, once: after a change of the settings. */
export function refresh(): void {
	const doc = getLibraryDocument();
	if (cfg.on && heard !== doc) {
		heard?.removeEventListener('load', arrived, true);
		doc.addEventListener('load', arrived, true);
		heard = doc;
	} else if (!cfg.on && heard) {
		heard.removeEventListener('load', arrived, true);
		heard = undefined;
	}
	doc.querySelectorAll('.gpe-ov:not(.solo)').forEach((e) => {
		if (!cfg.on || e.parentElement?.querySelector(':scope > img') === null) e.remove();
	});
	if (cfg.on)
		for (const img of Array.from(doc.images)) {
			if (!img.complete || !img.src) continue;
			const t = performance.now();
			put(img);
			if (!cfg.slots.icon && img.parentElement && !readAddress(img.src)) mine(img.parentElement)?.remove();
			spent.ms += performance.now() - t;
		}
	listeners.forEach((f) => f());
}

// ---------------------------------------------------------------------------------------------------------------- the user's own pictures

export type Own = { file: string; slot: Slot; mark: Mark };
const own = new Map<string, Own>();
export const ownPictures = (): Own[] => [...own.values()];
let ownAsked = false;
/** Reads the folder: when a picture from it is in use, or when `all` (a picker opens). */
export async function loadOwn(all: boolean): Promise<void> {
	const used = [...Object.values(cfg.pick), ...Object.values(cfg.games).map((g) => g.l ?? '')].filter((c) => c.startsWith('own:')).map((c) => c.slice(4));
	if (!all && (ownAsked || !used.some((f) => !own.has(f)))) return;
	ownAsked = true;
	const r = asJson<{ ok: boolean; path: string; files: string[] }>(
		await backend.overlay_folder().catch((e: unknown) => {
			ownAsked = false; // no answer yet: asked again with the next change
			throw e;
		}),
	);
	// a very full folder is not read whole, but what a game wears always is
	const found = Array.isArray(r.files) ? r.files : [];
	const files = [...new Set([...found.filter((f) => used.includes(f)), ...found.slice(0, 60)])];
	for (const f of [...own.keys()]) if (!files.includes(f)) own.delete(f);
	for (const f of files) {
		if (own.has(f) || !(all || used.includes(f))) continue;
		const p = asJson<{ ok: boolean; mime?: string; b64?: string }>(await backend.read_picture_file(`${r.path}/${f}`));
		const o = p.ok && p.b64 ? await cut(f, `data:${p.mime};base64,${p.b64}`) : null;
		if (o) own.set(f, o);
	}
}
export async function ownFolder(): Promise<string> {
	return asJson<{ path: string }>(await backend.overlay_folder()).path;
}
/** Cuts a full-size transparent picture to what is drawn on it. Null: nothing on it, or not a picture. */
export async function cut(file: string, src: string): Promise<Own | null> {
	const doc = getLibraryDocument();
	const img = doc.createElement('img');
	img.src = src;
	try {
		await img.decode();
	} catch {
		return null;
	}
	const W = img.naturalWidth;
	const H = img.naturalHeight;
	const c = doc.createElement('canvas');
	c.width = W;
	c.height = H;
	const x = c.getContext('2d', { willReadFrequently: true })!;
	x.drawImage(img, 0, 0);
	const a = x.getImageData(0, 0, W, H).data;
	let [l, t, r, b] = [W, H, -1, -1];
	for (let i = 0; i < W * H; i++)
		if (a[i * 4 + 3] > 8) {
			const px = i % W;
			const py = (i / W) | 0;
			if (px < l) l = px;
			if (px > r) r = px;
			if (py < t) t = py;
			if (py > b) b = py;
		}
	if (r < 0) return null;
	const box = { x: l, y: t, w: r - l + 1, h: b - t + 1 };
	const o = doc.createElement('canvas');
	o.width = box.w;
	o.height = box.h;
	o.getContext('2d')!.drawImage(c, -l, -t);
	return { file, slot: slotOfShape(W, H), mark: placeOwn(box, W, H, o.toDataURL('image/webp', 0.95)) };
}

export function startOverlays(): void {
	onKindsChanged(refresh);
	onConsoleSys(refresh);
	onRetroLink(refresh);
	onListRows(rowsChanged);
	// the buttons may come after the picture
	onAppPage(() => [900, 2700].forEach((ms) => setTimeout(() => cfg.on && giveWay(getLibraryDocument()), ms)));
	void loadOwn(false).then(() => own.size && refresh(), () => undefined);
	if (cfg.on) refresh();
}
(globalThis as any).__gpeOverlays = { get: overlays, set: setOverlays, setGames, markFor, spent, refresh, readAddress, ownPictures };
