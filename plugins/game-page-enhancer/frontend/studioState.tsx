import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { hidePeek, showPeek } from './artPeek';
import { applyOfficial, candidateUrls, customArtUrl, getArtState, getIconUrls, isOurOfficial, SLOTS, type ArtSlot, type ArtState } from './artwork';
import { pickFailed, pickSaveFile } from './backupFolder';
import { currentIconSrc } from './libraryList';
import { applySgdb, canAnimate, getSgdbKey, loadFilters, loadPictures, saveFilters, searchGames, SGDB_SPEC, type SgdbFilters, type SgdbGame, type SgdbItem, type SgdbTarget } from './sgdb';
import { applyCover, baseFile, cfgFromPreset, cleanDrafts, defaultCfg, deleteUserPreset, DEFAULT_LOOK, fetchToWork, getLook, getStatus, getUserPresets, installStart, installState, keptPictureUrl, loadCardIndex, loadCards, loadOptions, lookOf, normCfg, presetFromCfg, styleOfFams, resetCover, saveFiles, saveUserPreset, Session, type BaseRef, type CardIndex, type Cfg, type CoverRec, type GameCtx, type InstallState, type Look, type LookSel, type Opts, type Preset, type Status, type UserPreset } from './stylizer';
import { AR, flyTo, PREV_W, useToast } from './studioParts';
import { fallbackNote, famName, valueName } from './stylizer';
import { adoptSaved, loadSaved, newCoverId, openSavedCover, picId, putSaved, removeSaved, useSavedCover, type SavedItem, type SavedKey } from './studioSaved';
import { getDisplayName, getOverride, isShortcutApp } from './matchStore';
import { openFolder } from './backupFolder';
import { NO_STEAM_PIC } from './tipText';
import { foldAccents, lettersOf } from './plainText';

/** Where the covers of a fresh start begin: random every time (never the appid or a remembered cover's seed, which made the same pool on every visit). Only a typed seed repeats a set. */
const freshSeed = () => 1 + Math.floor(Math.random() * 999_000);

const ROMAN: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/** The library's own game of this title (Steam's copy before a shortcut of it), for "Browse SteamGridDB": a game found there can be applied to. */
export function findInLibrary(title: string): GameCtx | null {
	const flat = (s: string) =>
		foldAccents(s)
			.replace(/&/g, ' and ')
			.replace(/\b(ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (r) => String(ROMAN[r])) // "Alan Wake II" is "Alan Wake 2" on SteamGridDB
			.replace(/[^\p{L}\p{N}]+/gu, '');
	const want = flat(title);
	if (!want) return null;
	let hit: any = null;
	for (const a of ((globalThis as any).appStore?.allApps ?? []) as any[]) {
		if (![1, 8, 1073741824].includes(a.app_type) || flat(String(a.display_name ?? '')) !== want) continue;
		if (a.app_type !== 1073741824) {
			hit = a;
			break;
		}
		hit ??= a;
	}
	if (!hit) return null;
	const appid = hit.appid >>> 0;
	const shortcut = isShortcutApp(appid);
	return { appid, real: shortcut ? getOverride(appid) ?? 0 : appid, name: getDisplayName(appid) ?? String(hit.display_name), native: !shortcut };
}

/** What a dimmed Apply says while the browsed game is not in the library. */
export const NOT_IN_LIBRARY = 'Not in your library: save it or bookmark it. Bookmarks move to the game when you add it.';

/**
 * All the state and actions of the art studio window. One hook, shared with the layers (preview column, browser, workspace, settings column) through a
 * context. Two halves: BROWSE (SteamGridDB: pictures of a slot, select one or several, apply) and STYLE (the Stylizer: covers made from the chosen
 * pictures, tuned with presets / settings, applied or saved). The window swaps between them (studio.tsx draws the move).
 */

export type Mode = 'browse' | 'style';
export type Tab = 'look' | 'tune' | 'pieces';
export type SgdbOpen = { appid: number; real?: number; name: string; native: boolean; /** the kind of picture to start on: always said, so no opener can fall back to covers by accident */ slot: ArtSlot; mode?: Mode };

export const RATIO: Record<ArtSlot, string> = { capsule: '2 / 3', wide: '460 / 215', hero: '1920 / 620', logo: '16 / 9', icon: '1 / 1' };
export const CELL: Record<ArtSlot, number> = { capsule: 124, wide: 200, hero: 280, logo: 190, icon: 96 };
export const pretty = (s: string) => s.replace(/_/g, ' ');
const SIZES = { S: 0.8, M: 1, L: 1.3 };
export type SizeKey = keyof typeof SIZES;
export const sizeCell = (slot: ArtSlot, k: SizeKey) => Math.round(CELL[slot] * SIZES[k]);

const extOf = (u: string) => (u.match(/\.(png|jpe?g|webp|gif)(\?|$)/i)?.[1] ?? 'png').toLowerCase().replace('jpeg', 'jpg');

export function useStudioState(o: SgdbOpen, close: () => void) {
	const root = useRef<HTMLDivElement | null>(null);
	const [toast, showToast] = useToast();
	const [ctx, setCtx] = useState<GameCtx>({ appid: o.appid, real: o.real ?? 0, name: o.name, native: o.native });
	const { appid, real, name } = ctx;
	const [mode, setModeRaw] = useState<Mode>(o.mode ?? 'browse');
	const [slot, setSlotRaw] = useState<ArtSlot>(o.slot ?? 'capsule');

	// ---------------- browse ----------------
	const [game, setGame] = useState<SgdbGame | null>(null);
	const [filters, setFilters] = useState<SgdbFilters>(loadFilters);
	const [filtersOpen, setFiltersOpen] = useState(false);
	const [searchOpen, setSearchOpen] = useState(false);
	const [items, setItems] = useState<SgdbItem[]>([]);
	const [page, setPage] = useState(0);
	const [more, setMore] = useState(false);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<{ text: string; noKey?: boolean } | null>(null);
	const [sel, setSel] = useState<SgdbItem | null>(null);
	const [hold, setHold] = useState<number | null>(null);
	const [point, setPoint] = useState<SgdbItem | null>(null);
	/** the pool / base picture under the mouse in Stylize: the big preview shows it while pointed at */
	const [hoverBase, setHoverBase] = useState<BaseRef | null>(null);
	const [art, setArt] = useState<ArtState | null>(null);
	const [stamp, setStamp] = useState(() => Date.now());
	const [own, setOwn] = useState<string | null>(null);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<SgdbGame[] | null>(null);
	const [searchMsg, setSearchMsg] = useState('');
	const [status, setStatus] = useState<{ text: string; tone?: 'ok' | 'bad' } | null>(null);
	const [busy, setBusy] = useState(false);
	const [armed, setArmed] = useState(''); // what the next Apply click would replace custom art with: a picture id, 'own', or nothing
	const [ownSel, setOwnSel] = useState(false);
	const [size, setSize] = useState<SizeKey>('M');
	const [ms, setMs] = useState(false);
	const [picks, setPicks] = useState<SgdbItem[]>([]);
	const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const token = useRef(0);
	const info = SLOTS.find((s) => s.slot === slot)!;
	const spec = SGDB_SPEC[slot];
	const target: SgdbTarget | null = game ? { by: 'game', id: game.id } : real ? { by: 'steam', id: real } : null;
	const targetKey = target ? `${target.by}:${target.id}` : '';
	const browsedName = game ? game.name : name;
	/** Opened from "Browse SteamGridDB" (no game yet): a search picks the game, and the window binds to it when it is in the library. */
	const free = useRef(!o.appid).current;
	/** No library game: pictures can be saved and bookmarked, not applied. */
	const unbound = !appid;
	/** Where bookmarks go: the game's own list, or (a game not in the library) the SteamGridDB game's, moved over once the game is added. */
	const savedKey: SavedKey = appid || (game ? `g${game.id}` : 0);

	const appRef = useRef(appid);
	appRef.current = appid;
	const [, setArtApp] = useState(0); // the game `art` was read for (0: not yet); nothing waits on it any more (no run starts by itself)
	const refreshArt = useCallback(async () => {
		const want = appid;
		const a = await getArtState(appid).catch(() => null);
		if (appRef.current !== want) return; // the library moved on to another game while it was being read
		setArt(a);
		setArtApp(want);
		setStamp(Date.now());
	}, [appid]);
	useEffect(() => void refreshArt(), [refreshArt]);
	useEffect(() => {
		const on = (): void => void refreshArt();
		window.addEventListener('gpe-art-changed', on);
		return () => window.removeEventListener('gpe-art-changed', on);
	}, [refreshArt]);

	// Steam's own picture of the slot (for the comparison, "Select Default", and the first base picture of the Stylizer)
	useEffect(() => {
		let dead = false;
		setOwn(null);
		if (!real) return undefined;
		void (async () => {
			const u = slot === 'icon' ? (await getIconUrls(real))?.show ?? null : (await candidateUrls(info, real))[0] ?? null;
			if (!dead) setOwn(u);
		})();
		return () => {
			dead = true;
		};
	}, [slot, real, info]);

	const fetchPage = useCallback(
		async (p: number) => {
			if (!target) return;
			const mine = ++token.current;
			setLoading(true);
			if (p === 0) setError(null);
			const r = await loadPictures(slot, target, filters, p);
			if (mine !== token.current) return;
			setLoading(false);
			if ('error' in r) return setError({ text: r.error, noKey: r.noKey });
			setItems((cur) => {
				const next = p === 0 ? r.data : [...cur, ...r.data];
				// the keyless API says how many there are (its pages hold 48); the keyed one does not (50 per page)
				setMore(typeof r.total === 'number' ? r.data.length > 0 && next.length < r.total : r.data.length >= 50);
				return next;
			});
			setPage(p);
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[slot, targetKey, filters],
	);
	useEffect(() => {
		setItems([]);
		setSel(null);
		setPicks([]);
		setMs(false);
		setPoint(null);
		setMore(false);
		setStatus(null);
		void fetchPage(0);
	}, [fetchPage]);

	// a game with no Steam match (a non-Steam game, or one marked "not on Steam"): SteamGridDB is asked for it by its name and the best hit is browsed
	// (an exact name first); the search box above is for the case that is the wrong game
	useEffect(() => {
		if (real || game || !name) return undefined;
		let dead = false;
		void (async () => {
			const r = await searchGames(name);
			if (dead || 'error' in r || !r.data.length) return;
			const flat = lettersOf;
			const best = r.data.find((g) => flat(g.name) === flat(name)) ?? r.data[0];
			setGame(best);
			showToast(`SteamGridDB: ${best.name}. Not the right game? Search for it above.`);
		})();
		return () => {
			dead = true;
		};
	}, [real, game, name, appid]); // eslint-disable-line react-hooks/exhaustive-deps

	// the name search: results appear a moment after typing stops
	useEffect(() => {
		const q = query.trim();
		if (q.length < 2) {
			setResults(null);
			setSearchMsg('');
			return undefined;
		}
		let dead = false;
		const t = setTimeout(async () => {
			const r = await searchGames(q);
			if (dead) return; // typed on (or cleared) while the answer was on its way
			if ('error' in r) {
				setResults(null);
				return setSearchMsg(r.error);
			}
			setResults(r.data.slice(0, 9));
			setSearchMsg(r.data.length ? '' : 'No game by that name.');
		}, 380);
		return () => {
			dead = true;
			clearTimeout(t);
		};
	}, [query]);

	const hasFile = !!art?.[slot];
	const ours = slot === 'icon' ? false : hasFile && isOurOfficial(appid, slot, art?.[slot]);
	const custom = slot === 'icon' ? false : hasFile && !ours;
	const current = slot === 'icon' ? currentIconSrc(appid) ?? null : customArtUrl(art?.[slot], stamp);
	const flipUrl = current ?? own;
	const f = filters;
	const styleList = f.styles[slot] ?? spec.styles;
	const dimList = f.dims[slot] ?? spec.dims;
	const changed = !!((f.styles[slot] && f.styles[slot].length < spec.styles.length) || (spec.dims.length > 0 && f.dims[slot] && f.dims[slot].length < spec.dims.length) || f.nsfw || !f.humor || f.epilepsy || (canAnimate(slot) && (!f.staticArt || !f.animatedArt)));
	const setF = (next: SgdbFilters) => {
		setFilters(next);
		saveFilters(next);
	};
	const toggleIn = (list: string[], all: string[], v: string) => {
		const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
		return next.length === 0 || next.length === all.length ? all : next;
	};

	const setSlot = (s: ArtSlot) => {
		if (s === slot) return;
		setSlotRaw(s);
		setOwnSel(false);
	};

	// ---- selecting ----
	const selectItem = (i: SgdbItem) => {
		setSel(sel && sel.id === i.id ? null : i); // a second click on the selected picture lets go of it
		setOwnSel(false);
		setStatus(null);
		setArmed('');
	};
	const selectOwn = () => {
		if (ms) return;
		// with a saved card in the preview the button reads "Select Default": the click lets go of the card and takes Steam's own
		if (savedShown) setSavedSel([]);
		setOwnSel((v) => (savedShown ? true : !v));
		setSel(null);
		setStatus(null);
		setArmed('');
	};
	const togglePick = (it: SgdbItem, from?: Element | null) => {
		let cur = picks;
		if (!ms) {
			// the click that turns Select several on always ends with the clicked picture selected (it used to toggle the shown one back out)
			setMs(true);
			setOwnSel(false);
			cur = sel && sel.id !== it.id ? [sel] : [];
		}
		const at = cur.findIndex((p) => p.id === it.id);
		if (at >= 0) setPicks(cur.filter((p) => p.id !== it.id));
		else {
			setPicks([...cur, it]);
			setSel(it);
			if (from) flyTo(from, root.current?.querySelector('.gst-big') ?? null, it.thumb);
		}
	};
	const toggleMs = () => {
		if (ms) {
			setMs(false);
			if (picks.length) setSel(picks[picks.length - 1]);
			setPicks([]);
			setSavedSel((c) => c.slice(-1)); // back to one card at a time in the Saved library too
		} else {
			setMs(true);
			setOwnSel(false);
			setPicks(sel ? [sel] : []);
		}
	};
	const clearPicks = () => setPicks([]);
	const removePick = (id: number) => setPicks((p) => p.filter((x) => x.id !== id));

	/** Sets a SteamGridDB picture (null: Steam's own) as the slot's artwork. Over custom art the first click only asks ("Replace?"). */
	const applyPicture = async (it: SgdbItem | null) => {
		if (busy) return;
		if (unbound) return setStatus({ text: NOT_IN_LIBRARY, tone: 'bad' });
		const key = it ? String(it.id) : 'own';
		if (custom && armed !== key) {
			setArmed(key);
			clearTimeout(armTimer.current);
			armTimer.current = setTimeout(() => setArmed(''), 3500);
			return;
		}
		setArmed('');
		setBusy(true);
		setStatus({ text: 'Downloading and applying…' });
		const r = it ? await applySgdb(info, appid, it, hasFile) : await applyOfficial(info, appid, real, hasFile);
		setBusy(false);
		if (r === 'applied') setOwnSel(false);
		if (r === 'applied' && it) void savePic(it, true); // an applied picture is also bookmarked under Saved
		const done: { text: string; tone: 'ok' | 'bad' } = r === 'missing' ? { text: NO_STEAM_PIC, tone: 'bad' } : r === 'applied' ? { text: `Applied as the ${info.label.toLowerCase()}`, tone: 'ok' } : r === 'locked' ? { text: 'The icon is locked: unlock it to replace it', tone: 'bad' } : { text: 'Couldn’t apply it: the download failed or the file is over 100 MB.', tone: 'bad' };
		setStatus(done);
		if (savedOpen) showToast(done.text); // the status line is in the browser's footer, which Stylize does not have
		await refreshArt();
	};
	const apply = async () => {
		if (!oneSel && !ownShown) return;
		await applyPicture(ownShown ? null : oneSel);
	};
	/** "Apply" on a Saved card: a cover of ours, or a SteamGridDB picture through the browser's own apply path. */
	const applySaved = async (sv: SavedItem) => {
		if (sv.kind === 'cover') await applySavedCover(sv);
		else if (sv.pic) await applyPicture(sv.pic);
	};
	const applyLabel = (sv: SavedItem) => {
		if (sv.kind === 'cover') return applying ? 'Applying…' : 'Apply';
		return armed && armed === String(sv.pic?.id) ? 'Replace?' : busy ? 'Applying…' : 'Apply';
	};

	/** Saves the selected picture(s) as files: one file, or one zip for several. */
	const savePictures = async () => {
		const list = savedShown?.pic ? [savedShown.pic] : ms ? picks : sel ? [sel] : [];
		if (!list.length) return;
		const one = list.length === 1;
		const ext = one ? extOf(list[0].url) : 'zip';
		const pick = await pickSaveFile(one ? 'Save the picture' : 'Save the pictures as a zip', localStorage.getItem('gpe-stylizer-save-dir') ?? '', one ? `${browsedName} ${slot} ${pretty(list[0].style)} ${list[0].id}` : `${browsedName} ${slot} pictures`, ext, one ? `${ext.toUpperCase()} picture` : 'Zip file');
		if (!pick?.dir) return;
		const dir = pick.dir;
		try {
			localStorage.setItem('gpe-stylizer-save-dir', dir);
		} catch {
			/* not kept */
		}
		setStatus({ text: 'Saving…' });
		const entries: Array<{ file: string; as: string }> = [];
		for (const it of list) {
			const file = `dl_${it.id}_${slot}.${extOf(it.url)}`;
			const got = await fetchToWork(it.url, file);
			if (got) entries.push({ file: got, as: one ? pick.stem : `${browsedName} ${slot} ${pretty(it.style)} ${it.id}` });
		}
		if (!entries.length) return setStatus({ text: 'Could not download the picture' + (list.length > 1 ? 's' : ''), tone: 'bad' });
		const r = await saveFiles(entries, dir, one ? '' : pick.stem);
		setStatus(r.ok ? { text: `Saved ${entries.length > 1 ? entries.length + ' pictures in a zip' : 'the picture'}`, tone: 'ok' } : { text: r.error ?? 'Could not save', tone: 'bad' });
		if (r.ok) openFolder(dir);
		void cleanDrafts('dl_');
	};

	// the comparison card: hovering the big picture, "Applied now" or "Steam's own" shows all three large over the grid window
	const peekAnchor = useRef<HTMLElement | null>(null);
	// a click on the compare button locks the card open (pointer-leave no longer closes it); a second click or Esc lets go
	const [cmpLocked, setCmpLocked] = useState(false);
	const cmpLock = useRef(false);
	const lockCompare = (el: HTMLElement | null, on: boolean) => {
		cmpLock.current = on;
		setCmpLocked(on);
		if (on && el) hoverCompare(el, true);
		else hoverCompare(null, true);
	};
	useEffect(() => {
		if (!cmpLocked) return undefined;
		const doc = root.current?.ownerDocument;
		const esc = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.stopPropagation();
			lockCompare(null, false);
		};
		doc?.addEventListener('keydown', esc, true);
		return () => doc?.removeEventListener('keydown', esc, true);
	}, [cmpLocked]); // eslint-disable-line react-hooks/exhaustive-deps
	const hoverCompare = (el: HTMLElement | null, force = false) => {
		if (cmpLock.current && !force) return;
		if (!el) {
			hidePeek(peekAnchor.current ?? undefined);
			peekAnchor.current = null;
			return;
		}
		peekAnchor.current = el;
		const [rw, rh] = RATIO[slot].split('/').map((n) => Number(n.trim()));
		const ratio = rw / rh;
		const styling = mode === 'style'; // in Stylize "Selected" is the chosen cover and the room it fills is the workspace
		showPeek(el, {
			title: `Compare · ${info.label}`,
			fit: { ratio, maxW: 1400 },
			stack: ratio >= 2 ? 'column' : 'row',
			// Stylize: the work area AND the settings column (the card is big enough to judge a cover); Browse: the grid window
			area: () => {
				const a = root.current?.querySelector(styling ? '.gst-lo' : '.gst-lb')?.getBoundingClientRect();
				const b = styling ? root.current?.querySelector('.gst-ls')?.getBoundingClientRect() : undefined;
				if (!a || !b || !b.width) return a;
				const left = Math.min(a.left, b.left);
				const top = Math.min(a.top, b.top);
				const right = Math.max(a.right, b.right);
				const bottom = Math.max(a.bottom, b.bottom);
				return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top } as DOMRect;
			},
			cards: [
				styling && !savedShown
					? { label: selCover?.url ? 'Selected cover' : 'Selected (none yet)', url: selCover?.url ?? null, empty: 'Click a cover to select it' }
					: { label: ownShown ? 'Selected: Steam’s own' : savedShown || oneSel ? 'Selected' : 'Selected (none yet)', url: ownShown ? own : savedShown ? big?.url ?? null : oneSel?.url ?? null, empty: 'Click a picture to select it' },
				{ label: 'Applied now', url: current, kind: 'current', empty: slot === 'icon' ? 'From the exe' : 'Nothing set' },
				{ label: 'Steam’s own', url: own, kind: 'official', empty: real ? 'Steam has none' : 'No Steam match' },
			],
		});
	};
	useEffect(() => () => hidePeek(), []);

	// ---------------- style ----------------
	const [stylizer, setStylizer] = useState<Status | null>(null);
	const [inst, setInst] = useState<InstallState>({ phase: 'idle' });
	const [opts, setOpts] = useState<Opts | null>(null);
	const [cfg, setCfg] = useState<Cfg | null>(null);
	const [tab, setTab] = useState<Tab>('look');
	const [preset, setPreset] = useState('Surprise me');
	const [find, setFind] = useState('');
	const [openAcc, setOpenAcc] = useState<string[]>(['Spine', 'Artwork']);
	const ov = useRef<HTMLDivElement | null>(null); // the layer the fly-outs and popovers are drawn on (it fills the window)
	const [view, setView] = useState<'look' | 'pic'>('look');
	const [n, setN] = useState(12);
	// A fresh random start every time the window opens (it used to be the appid, so every visit made the same pool). Edit look and a typed seed set it.
	const [seed, setSeed] = useState(freshSeed);
	const [src, setSrc] = useState<SgdbItem[]>([]); // pictures sent to the Stylizer (from the selection)
	const [restored, setRestored] = useState<Look | null>(null);
	const [pool, setPoolList] = useState<string[]>([]); // the pictures the next run is made from, in order (used once the user has moved something)
	const [poolEdited, setPoolEdited] = useState(false);
	const [ran, setRan] = useState<string | null>(null); // what the covers on screen were made from: settings that differ mark them out of date
	const carry = useRef<string[] | null>(null);
	const [kept, setKept] = useState<string | null>(null); // the picture a cover of ours replaced (when it was the user's own art), once one is applied or opened for editing
	const [stopped, setStopped] = useState(false);
	const [, setHoldFirst] = useState(false);
	const [, setLookWait] = useState(o.mode === 'style' && !!getLook(o.appid));
	useEffect(() => () => (kept ? URL.revokeObjectURL(kept) : undefined), [kept]);
	const [selKey, setSelKey] = useState<string | null>(null);
	const [cms, setCms] = useState(false);
	const [csel, setCsel] = useState<string[]>([]);
	const [styleReady, setStyleReady] = useState(false);
	const [applied, setApplied] = useState(false);
	const [applying, setApplying] = useState(false);
	const [userPresets, setUserPresets] = useState<UserPreset[]>(getUserPresets);
	const [, tick] = useState(0);
	const sess = useMemo(() => new Session(), []);
	useEffect(() => (): void => void sess.cancel(), [sess]); // the window closed: its covers run and any warm-up end with it
	useEffect(() => sess.subscribe(() => tick((x) => x + 1)), [sess]);
	useEffect(() => () => sess.dispose(), [sess]);
	// a run just ended: say so when the engine could not do what was asked (a cover type that does not suit the picture, a missing piece)
	const wasBusy = useRef(false);
	useEffect(() => {
		if (wasBusy.current && !sess.busy) {
			const note = fallbackNote(sess.recs);
			if (note) showToast(note);
		}
		wasBusy.current = sess.busy;
	});

	const refreshStatus = useCallback(async () => {
		const s = await getStatus();
		setStylizer(s);
		if (s.installed) {
			const op = await loadOptions();
			setOpts(op);
			setCfg((c) => c ?? (op ? defaultCfg(op) : null));
		}
		return s;
	}, []);
	useEffect(() => void refreshStatus(), [refreshStatus]);
	const installed = !!stylizer?.installed;

	// the Wear / Busy / Style cards and the option previews (read once per session from the add-on's folder)
	const [cards, setCards] = useState<Record<string, string>>({});
	const [cardIdx, setCardIdx] = useState<CardIndex | null>(null);
	useEffect(() => {
		if (!installed) return undefined;
		let dead = false;
		void loadCardIndex().then((i) => !dead && setCardIdx(i));
		void loadCards('look').then((u) => !dead && setCards({ ...u }));
		return () => {
			dead = true;
		};
	}, [installed]);
	useEffect(() => {
		if (!installed || tab !== 'tune') return undefined;
		let dead = false;
		void loadCards('options').then((u) => !dead && setCards({ ...u }));
		return () => {
			dead = true;
		};
	}, [installed, tab]);
	// the game's own logo / hero / icon, shown on the Pieces tab (Steam's own pictures: nothing is downloaded to disk for this)
	const [pieceArt, setPieceArt] = useState<{ logo?: string; hero?: string; icon?: string }>({});
	useEffect(() => {
		if (!installed || mode !== 'style' || !real) return undefined;
		let dead = false;
		void (async () => {
			const slotOf = (x: string) => SLOTS.find((q) => q.slot === x)!;
			const out: { logo?: string; hero?: string; icon?: string } = {};
			out.logo = (await candidateUrls(slotOf('logo'), real).catch(() => [] as string[]))[0];
			out.hero = (await candidateUrls(slotOf('hero'), real).catch(() => [] as string[]))[0];
			out.icon = (await getIconUrls(real).catch(() => null))?.show ?? undefined;
			if (!dead) setPieceArt(out);
		})();
		return () => {
			dead = true;
		};
	}, [installed, mode, real]);

	// the install worker: polled while it runs
	const installing = inst.phase === 'download' || inst.phase === 'verify' || inst.phase === 'unpack' || inst.phase === 'install';
	useEffect(() => {
		if (!installing) return undefined;
		const t = setInterval(async () => {
			const s = await installState();
			setInst(s);
			if (s.phase === 'done') {
				const st = await refreshStatus();
				if (st.installed) showToast('The Stylizer is ready');
			}
		}, 700);
		return () => clearInterval(t);
	}, [installing, refreshStatus]); // eslint-disable-line react-hooks/exhaustive-deps
	const install = async (source: 'url' | 'zip') => {
		let path = '';
		if (source === 'zip') {
			try {
				const r = await (globalThis as any).SteamClient?.System?.OpenFileDialog?.({ strTitle: 'Choose the Stylizer package (a .zip)', rgFilters: [{ strFileTypeName: 'Zip files', rgExtensions: ['zip'] }], bChooseDirectory: false });
				path = typeof r === 'string' ? r.replace(/^"|"$/g, '') : '';
			} catch {
				path = '';
			}
			if (!path) return;
		}
		setInst({ phase: 'verify', msg: 'Starting' });
		const r = await installStart(source, path);
		if (!r.ok) setInst({ phase: 'error', error: r.error ?? 'Could not start.' });
	};

	// bases: what the covers are made from
	const bases = useMemo<BaseRef[]>(() => {
		const arr: BaseRef[] = [];
		if (real) arr.push({ id: 'own', label: 'Steam’s own', kind: 'own', thumb: own });
		if (custom && hasFile && !getLook(appid)) arr.push({ id: 'cur', label: 'Applied now', kind: 'cur', thumb: current });
		else if (custom && hasFile) arr.push({ id: 'styled', label: 'Styled cover', kind: 'cur', thumb: current }); // our own cover: it can be styled again
		for (const it of src) arr.push({ id: 's' + it.id, label: it.author?.name ?? 'SteamGridDB', kind: 'sgdb', thumb: it.thumb, url: it.url, item: it });
		if (restored && restored.base.kind === 'sgdb' && !arr.some((b) => b.id === restored.base.id)) arr.push({ id: restored.base.id, label: restored.base.label, kind: 'sgdb', thumb: restored.base.thumb ?? null, url: restored.base.url });
		if (restored && restored.base.kind === 'cur' && !arr.some((b) => b.id === 'cur')) arr.push({ id: 'cur', label: 'Before', kind: 'cur', thumb: kept });
		return arr;
	}, [real, own, custom, hasFile, appid, current, src, restored, kept]);
	const baseOf = (id: string) => bases.find((b) => b.id === id) ?? bases[0];

	// The pool: the pictures the next run is made from. Until the user moves something it is what they selected in SteamGridDB, else the picture the
	// capsule shows now (when that is custom art), else Steam's own. Every other picture waits below it and can be dragged (or clicked) in.
	const defaultPool = useMemo<string[]>(() => {
		if (src.length > 1) return []; // several pictures came over: the user chooses which ones to use
		const ids = new Set(bases.map((b) => b.id));
		const pick = src.length ? src.map((x) => 's' + x.id) : restored ? [restored.base.id] : ids.has('cur') ? ['cur'] : ids.has('own') ? ['own'] : [];
		const ok = pick.filter((id) => ids.has(id));
		return ok.length ? ok : bases[0] ? [bases[0].id] : [];
	}, [bases, src, restored]);
	const poolIds = useMemo(() => (poolEdited ? pool.filter((id) => bases.some((b) => b.id === id)) : defaultPool), [poolEdited, pool, bases, defaultPool]);
	const poolBases = useMemo(() => poolIds.map((id) => bases.find((b) => b.id === id)!), [poolIds, bases]);
	const spareBases = useMemo(() => bases.filter((b) => !poolIds.includes(b.id)), [bases, poolIds]);
	// the engine's first look at a picture is slow (~10 s): it is done now, while the user picks settings, not when Generate is pressed
	const warmSig = poolBases.map((b) => `${b.id}|${b.url ?? ''}|${b.thumb ?? ''}`).join(',');
	useEffect(() => {
		if (!installed || !poolBases.length || !cfg || !opts) return undefined;
		const t = setTimeout((): void => void sess.prewarm(ctx, poolBases, cfg, opts), 600); // after the window has settled (a quick pool change starts over)
		return (): void => clearTimeout(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [installed, ctx.appid, warmSig, !!cfg, !!opts]);
	const setPool = (ids: string[]) => {
		setPoolList(ids);
		setPoolEdited(true);
	};
	/** Moves a picture into the pool (at `at`, else the end) or out of it. */
	const movePic = (id: string, into: boolean, at?: number) => {
		const rest = poolIds.filter((x) => x !== id);
		if (!into) return setPool(rest);
		const k = at == null ? rest.length : Math.max(0, Math.min(at, rest.length));
		setPool([...rest.slice(0, k), id, ...rest.slice(k)]);
	};
	/** Every picture into the pool, or every picture out of it. Order already in the pool stays. */
	const moveAll = (intoPool: boolean) => {
		setPool(intoPool ? [...poolIds, ...spareBases.map((b) => b.id)] : []);
	};
	/** Takes a SteamGridDB picture out of the Stylizer altogether. */
	const dropPicture = (id: string) => {
		setSrc((cur) => cur.filter((x) => 's' + x.id !== id));
		setPoolList((p) => p.filter((x) => x !== id));
		if (restored?.base.id === id) setRestored(null);
	};

	// The covers are made when asked (never by opening the window; settings only mark the covers "out of date" and the Generate button makes them): a run
	// takes seconds per cover.
	const sigOf = (c: Cfg, ids: string[], count: number) => JSON.stringify([c, [...ids].sort(), count]); // the order of the pool is only the order they are shown in
	const dirty = ran !== null && !!cfg && ran !== sigOf(cfg, poolIds, n);
	const runRef = useRef<{ cfg: Cfg; n: number; seed: number } | null>(null); // what the covers on screen were made with (Apply records it)
	const runWith = (c: Cfg, sd: number) => {
		if (!installed || !opts || !poolBases.length) return;
		if (!poolEdited) setPool(poolIds); // from the first run on the pool is what is on screen, whatever the defaults become (an applied cover changes what "Applied now" is)
		setStopped(false);
		setHoldFirst(false);
		setApplied(false);
		setRan(sigOf(c, poolIds, n));
		setCsel([]);
		runRef.current = { cfg: c, n, seed: sd };
		void sess.generate({ game: ctx, bases: poolBases, count: n, seed: sd, cfg: c, opts });
	};
	// nothing is made by opening the window: the first covers come with the first press of Generate (a run takes the processor for a good while)
	/** The one button of the workspace: makes the covers for the settings as they are now; with nothing changed it makes a fresh set. */
	// Generate pressed while the window is still loading (options, settings, pictures: a second or two): kept and run once it is ready, for up to 6 s,
	// instead of being ignored
	const earlyPress = useRef(0);
	const generate = () => {
		if (!cfg || !opts || !installed || !poolBases.length) {
			earlyPress.current = Date.now();
			return;
		}
		earlyPress.current = 0;
		if (ran === null || dirty || stopped) return runWith(cfg, seed);
		const sd = seed + 12;
		setSeed(sd);
		runWith(cfg, sd);
	};
	useEffect(() => {
		if (!earlyPress.current || !cfg || !opts || !installed || !poolBases.length) return;
		if (Date.now() - earlyPress.current < 6000) generate();
		earlyPress.current = 0;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [cfg, opts, installed, poolBases.length]);
	/** A seed typed by the user (someone shared one): the first new cover gets exactly that seed. */
	const runSeed = (v: number) => {
		if (!cfg || !Number.isFinite(v) || v < 0) return;
		const sd = Math.floor(v);
		setSeed(sd);
		runWith(cfg, sd);
	};
	const stop = (): void => {
		setStopped(true);
		void sess.stop();
	};

	// keep a cover selected
	useEffect(() => {
		if (mode !== 'style') return;
		if (!selKey || !sess.get(selKey)) {
			const first = sess.recs.find((r) => r.state === 'ready') ?? sess.recs[0];
			if (first) setSelKey(first.key);
		}
	});
	const selCover: CoverRec | undefined = selKey ? sess.get(selKey) : undefined;

	const goStyle = () => {
		if (slot !== 'capsule' || mode === 'style') return;
		const list = savedShown?.pic ? [savedShown.pic] : ms ? picks : ownSel || !sel ? [] : [sel];
		setSrc(list);
		setRestored(null);
		const keep = carry.current;
		carry.current = null;
		setHoldFirst(!keep && list.length > 1);
		if (keep) setPool([...keep.filter((id) => !id.startsWith('s')), ...list.map((x) => 's' + x.id)]);
		else if (!list.length && ownShown && real) setPool(['own']);
		else {
			setPoolList([]);
			setPoolEdited(false);
		}
		setSelKey(null);
		setCms(false);
		setCsel([]);
		setApplied(false);
		setRan(null);
		hidePeek();
		setFiltersOpen(false);
		setSearchOpen(false);
		setModeRaw('style');
		setStyleReady(false);
		setTimeout(() => setStyleReady(true), 1050); // after the move: the first run starts when the window has settled
	};
	const goBrowse = () => {
		if (mode === 'browse') return;
		void sess.cancel(true); // a warm-up carries on: the pictures are the same in both halves
		setModeRaw('browse');
		setStyleReady(false);
	};
	/** "Add from SteamGridDB": back to the browser with the pictures already sent kept as the selection. */
	const addMore = () => {
		carry.current = poolIds;
		setMs(true);
		setOwnSel(false);
		setPicks(src);
		goBrowse();
	};

	const setCfgSafe = (fn: (c: Cfg) => Cfg) => {
		setCfg((c) => (c ? fn(c) : c));
		setPreset('');
	};
	const pickPreset = (name: string, p: Preset) => {
		if (!opts || !cfg) return;
		setCfg(cfgFromPreset(opts, p, cfg));
		setPreset(name);
		showToast(`Preset “${name}” loaded. Generate makes the covers.`);
	};
	/** Tune: every setting there (and the cover types) back to random. The Wear and Busy cards stay as they are. */
	const allRandom = () => {
		if (!opts || !cfg) return;
		const keep = lookOf(cfg);
		const c = cfgFromPreset(opts, {}, cfg);
		c.look = { ...keep, style: { g: 'all', f: null } };
		setCfg(c);
		setPreset('');
	};
	const setLook = (patch: Partial<LookSel>) => setCfgSafe((c) => ({ ...c, look: { ...lookOf(c), ...patch } }));
	/** A Style card: all styles, a group, or one family (it also sets the cover types Tune shows). */
	const pickStyle = (g: string, f: string | null) => {
		if (!opts) return;
		const fams = g === 'all' ? [...opts.families] : f ? [f] : opts.groups.find((x) => x.id === g)?.families ?? [...opts.families];
		setCfgSafe((c) => ({ ...c, fams, custom: false, look: { ...lookOf(c), style: { g, f } } }));
	};
	/** Cover types ticked by hand in Tune. */
	const setFams = (fams: string[]) => {
		if (!opts) return;
		const all = fams.length >= opts.families.length;
		setCfgSafe((c) => ({ ...c, fams, custom: !all, look: all ? { ...lookOf(c), style: { g: 'all', f: null } } : lookOf(c) }));
	};
	/** A random look (Wear, Busy and Style cards) and a fresh set of covers at once; what is steered in Tune stays. */
	const surprise = () => {
		if (!opts || !cfg) return;
		const pick = <T,>(a2: T[]): T => a2[Math.floor(Math.random() * a2.length)];
		const wear = pick(opts.wearCards).id;
		const busy = pick(opts.busyCards).id;
		const g = pick(opts.groups);
		const r = Math.random();
		const style = r < 0.2 ? { g: 'all', f: null as string | null } : r < 0.5 ? { g: g.id, f: null as string | null } : { g: g.id, f: pick(g.families) as string | null };
		const fams = style.g === 'all' ? [...opts.families] : style.f ? [style.f] : g.families;
		const c: Cfg = { ...cfg, fams, custom: false, look: { wear, busy, style } };
		const sd = seed + 7919;
		setCfg(c);
		setPreset('Surprise me');
		setSeed(sd);
		runWith(c, sd);
	};
	const savePreset = (nm: string) => {
		if (!opts || !cfg || !nm.trim()) return;
		saveUserPreset({ name: nm.trim(), ...presetFromCfg(cfg, opts) });
		setUserPresets(getUserPresets());
		setPreset(nm.trim());
		showToast(`Saved “${nm.trim()}”`);
	};
	const removePreset = (nm: string) => {
		deleteUserPreset(nm);
		setUserPresets(getUserPresets());
	};
	/** "More like this": pins the chosen cover's type and look, re-rolls the rest. */
	const moreLikeThis = () => {
		const st = selCover?.style;
		if (!st || !cfg || !opts) return;
		const c: Cfg = { ...cfg, fams: [st.family], custom: false, look: { ...lookOf(cfg), style: styleOfFams(opts, [st.family]).style }, pins: { ...cfg.pins, ...(st.spine_style ? { spine_style: st.spine_style } : {}), ...(st.logo_mode ? { logo_mode: st.logo_mode } : {}) } };
		const sd = seed + 12;
		setCfg(c);
		setPreset('');
		setSeed(sd);
		runWith(c, sd);
		showToast('Pinned this cover’s type and look; re-rolling the rest');
	};
	const copyLook = async () => {
		const st = selCover?.style;
		if (!st) return;
		try {
			await navigator.clipboard.writeText(JSON.stringify(st));
			showToast('Look copied (JSON)');
		} catch {
			showToast('Could not copy');
		}
	};

	// ---- covers: select (one or several), apply, reset, save ----
	const pickCover = (rec: CoverRec, e?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, from?: Element | null) => {
		if (rec.state !== 'ready') return;
		const multi = cms || !!(e && (e.ctrlKey || e.metaKey || e.shiftKey));
		if (multi) {
			let cur = csel;
			if (!cms) {
				setCms(true);
				cur = selKey && selKey !== rec.key ? [selKey] : [];
			}
			if (cur.includes(rec.key)) setCsel(cur.filter((k) => k !== rec.key));
			else {
				setCsel([...cur, rec.key]);
				if (rec.url && from) flyTo(from, root.current?.querySelector('.gst-big') ?? null, rec.url);
			}
		} else {
			setCsel([]);
			setCms(false);
		}
		setSelKey(rec.key);
		setApplied(false);
	};
	const toggleCms = () => {
		if (cms) {
			setCms(false);
			setCsel([]);
			setSavedSel((c) => c.slice(-1)); // back to one card at a time in the Saved library too
		} else {
			setCms(true);
			setCsel(selKey ? [selKey] : []);
		}
	};
	const covers = (keys: string[]) => keys.map((k) => sess.get(k)).filter((r): r is CoverRec => !!r && r.state === 'ready');

	const applyStyle = async () => {
		if (savedShown) return applySaved(savedShown); // Apply under the settings applies what the preview shows
		const rec = selCover;
		if (!rec || rec.state !== 'ready' || applying || !cfg) return;
		if (unbound) return showToast(NOT_IN_LIBRARY);
		const b = baseOf(rec.base);
		if (!b) return showToast('The picture that cover was made from is gone. Generate again.');
		setApplying(true);
		try {
			const made = runRef.current ?? { cfg, n, seed };
			const look: Look = { seed: made.seed, i: rec.i, n: made.n, cfg: made.cfg, base: { id: b.id, label: b.label, kind: b.kind, url: b.url, thumb: b.thumb }, at: Date.now() };
			const r = await applyCover(ctx, rec, look, art);
			setApplied(r === 'applied');
			// an applied cover is also bookmarked: its PNG is kept under Saved, so it survives Stylizer updates even when its seed later draws differently
			const kept = r === 'applied' ? (await saveCover(rec, true)) === '' : false;
			if (r === 'applied' && b.kind === 'cur') {
				// "Applied now" is our cover from here on: the picture it was made from is the one that was kept
				setRestored(look);
				void keptPictureUrl(appid).then(setKept);
			}
			showToast(r === 'applied' ? `Applied${kept ? ' and saved' : ''}. Open the Stylizer on this game again to edit the look; Reset brings the old picture back.` : 'Could not apply the cover');
		} finally {
			setApplying(false);
		}
		await refreshArt();
	};
	const resetStyle = async () => {
		if (unbound) return;
		const ok = await resetCover(ctx);
		setApplied(false);
		showToast(ok ? 'The picture from before is back' : 'Could not put it back');
		await refreshArt();
	};
	const saveCovers = async () => {
		const list = cms && csel.length ? covers(csel) : selCover && selCover.state === 'ready' ? [selCover] : [];
		if (!list.length) return;
		const one = list.length === 1;
		const pick = await pickSaveFile(one ? 'Save the cover' : 'Save the covers as a zip', localStorage.getItem('gpe-stylizer-save-dir') ?? '', one ? `${name} ${list[0].style?.family ?? 'cover'} ${list[0].seed}` : `${name} covers`, one ? 'png' : 'zip', one ? 'PNG picture' : 'Zip file');
		// the save window itself failed (not "cancelled"): save into the add-on's own exports folder and say where, instead of doing nothing
		const fallback = !pick && !!pickFailed;
		if (!pick?.dir && !fallback) return;
		const dir = pick?.dir ?? '';
		try {
			localStorage.setItem('gpe-stylizer-save-dir', dir);
		} catch {
			/* not kept */
		}
		const entries = list.filter((r) => r.file).map((r) => ({ file: r.file!, as: one && pick ? pick.stem : `${name} ${r.style?.family ?? 'cover'} ${r.seed}` }));
		const r = await saveFiles(entries, dir, pick && !one ? pick.stem : `${name} covers`);
		showToast(r.ok ? (list.length > 1 ? `Saved ${list.length} covers in a zip` : 'Saved the cover') + (fallback ? ` in ${r.path ?? 'the exports folder'}` : '') : r.error ?? 'Could not save');
		if (r.ok) openFolder(fallback && r.path ? r.path.replace(/[\\/][^\\/]*$/, '') : dir);
	};

	// remembered look (opened from "Edit look")
	useEffect(() => {
		if (o.mode !== 'style') return undefined;
		const look = getLook(appid);
		if (look && opts) {
			setCfg(normCfg(look.cfg, opts));
			// the remembered look brings back its SETTINGS, never its seed: its seed would remake the very same pool on every visit (a typed seed does that on purpose)
			setSeed(freshSeed());
			setN(look.n >= 12 ? 12 : look.n);
			setRestored(look);
			setPoolList([]);
			setPoolEdited(false);
			setPreset('');
			if (look.base.kind === 'cur') void keptPictureUrl(appid).then(setKept);
			setLookWait(false);
		} else if (!look) setLookWait(false);
		setStyleReady(false);
		const t = setTimeout(() => setStyleReady(true), 300);
		return () => clearTimeout(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [opts]);

	// follow the library: another game picked in the list
	const rebind = (c: GameCtx) => {
		setCtx(c);
		setSel(null);
		setPicks([]);
		setMs(false);
		setOwnSel(false);
		setSrc([]);
		setRestored(null);
		setPoolList([]);
		setPoolEdited(false);
		setRan(null);
		setSelKey(null);
		setCms(false);
		setCsel([]);
		setApplied(false);
		setSeed(freshSeed());
		setArt(null);
		setArtApp(0);
		setLookWait(false);
		setQuery('');
		setResults(null);
		setStatus(null);
		void sess.reset();
	};
	const follow = useCallback((c: GameCtx) => {
		rebind(c);
		setGame(null);
		showToast(`Following the library: ${c.name}`);
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => {
		const on = (e: Event) => follow((e as CustomEvent<GameCtx>).detail);
		window.addEventListener('gpe-studio-follow', on);
		return () => window.removeEventListener('gpe-studio-follow', on);
	}, [follow]);

	// browsing another game's pictures (search): the pictures change, the game being styled does not
	const pickGame = (g: SgdbGame) => {
		setGame(g);
		setQuery('');
		setResults(null);
		setSearchOpen(false);
		if (free) {
			// the window binds to the game when the library has it; otherwise it browses, saves and bookmarks only
			const lib = findInLibrary(g.name);
			rebind(lib ?? { appid: 0, real: 0, name: g.name, native: false });
			setGame(g);
			showToast(lib ? `${lib.name} is in your library: Apply and Stylize act on it.` : `${g.name} isn’t in your library: save or bookmark pictures. Bookmarks move to the game when you add it.`);
			return;
		}
		if (g.id) showToast(`Browsing ${g.name}’s pictures. Apply and Stylize still act on ${name}.`);
	};
	const unGame = () => setGame(null);


	// ---------------- saved (the "Saved" library of this game) ----------------
	const [saved, setSaved] = useState<SavedItem[]>([]);
	const [savedOpen, setSavedOpen] = useState(false);
	const coverIds = useRef<Map<string, string>>(new Map()); // a cover on screen (its content signature: a re-roll in the same place is another cover) -> its id in Saved
	useEffect(() => {
		let dead = false;
		setSaved([]);
		if (!savedKey) return undefined;
		void (async () => {
			// bookmarks made for this game while it was not in the library come over first
			if (appid) await adoptSaved(appid, [name, game?.name ?? '']);
			const l = await loadSaved(savedKey);
			if (!dead) setSaved(l);
		})();
		return () => {
			dead = true;
		};
	}, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
	/** Adds an entry to Saved; one for a game not in the library carries the game's title (what moves it over later). */
	const put = (item: SavedItem, file = '') => putSaved(savedKey, unbound ? ({ ...item, forGame: browsedName } as SavedItem) : item, file);
	useEffect(() => setSavedOpen(false), [mode]); // each half of the window starts on its live view
	const isPicSaved = (it: SgdbItem) => saved.some((x) => x.id === picId(it, slot));
	const isCoverSaved = (rec: CoverRec) => coverIds.current.has(rec.sig) && saved.some((x) => x.id === coverIds.current.get(rec.sig));
	const dropSaved = async (id: string) => {
		setSaved((c) => c.filter((x) => x.id !== id));
		for (const [k, v] of coverIds.current) if (v === id) coverIds.current.delete(k);
		await removeSaved(savedKey, id);
	};
	/** Bookmarks a SteamGridDB picture (quiet: no toast, for the bookmark Apply makes by itself). Resolves to an error text, or ''. */
	const savePic = async (it: SgdbItem, quiet = false): Promise<string> => {
		const id = picId(it, slot);
		if (saved.some((x) => x.id === id)) return '';
		const item: SavedItem = { id, kind: 'pic', slot, at: Date.now(), label: `${pretty(it.style)} · ${it.width}×${it.height}${it.author?.name ? ' · by ' + it.author.name : ''}`, pic: it };
		setSaved((c) => [item, ...c.filter((x) => x.id !== id)]);
		const err = await put(item);
		if (err) {
			setSaved((c) => c.filter((x) => x.id !== id));
			if (!quiet) showToast(err);
		} else if (!quiet) showToast('Saved: find it under Saved');
		return err;
	};
	const toggleSavePic = async (it: SgdbItem) => {
		const id = picId(it, slot);
		if (saved.some((x) => x.id === id)) {
			void dropSaved(id);
			return showToast('Removed from Saved');
		}
		await savePic(it);
	};
	/** Bookmarks a made cover as its own PNG (quiet: for the bookmark Apply makes by itself). Resolves to an error text, or ''. */
	const saveCover = async (rec: CoverRec, quiet = false): Promise<string> => {
		if (coverIds.current.has(rec.sig) && saved.some((x) => x.id === coverIds.current.get(rec.sig))) return '';
		if (rec.state !== 'ready' || !rec.file) return 'The cover is not ready';
		const b = baseOf(rec.base);
		const made = runRef.current ?? (cfg ? { cfg, n, seed } : null);
		const look: Look | undefined = made ? { seed: made.seed, i: rec.i, n: made.n, cfg: made.cfg, base: b ? { id: b.id, label: b.label, kind: b.kind, url: b.url, thumb: b.thumb } : { id: 'saved', label: 'Saved cover', kind: 'cur' }, at: Date.now() } : undefined;
		const id = newCoverId();
		coverIds.current.set(rec.sig, id);
		const item: SavedItem = {
			id,
			kind: 'cover',
			slot: 'capsule',
			at: Date.now(),
			label: `${famName(rec.style?.family ?? 'Cover')} · seed ${rec.seed}`,
			cover: { family: rec.style?.family ?? '', seed: rec.seed, wear: rec.style?.profile ? valueName('profile', rec.style.profile) : undefined, look },
		};
		setSaved((c) => [item, ...c]);
		const err = await put(item, rec.file);
		if (err) {
			coverIds.current.delete(rec.sig);
			setSaved((c) => c.filter((x) => x.id !== id));
			if (!quiet) showToast(err);
		} else if (!quiet) showToast('Saved: find it under Saved');
		return err;
	};
	// a picture that is already in the slot ("Applied now", applied by hand or from elsewhere) can be bookmarked too: its file is copied into Saved
	// like a made cover. Which picture was saved is remembered by its address (it changes whenever the slot gets another picture).
	const KEY_CUR = 'gpe-saved-cur-v1';
	const curKey = (b: BaseRef) => `${appid}|${b.thumb ?? ''}`;
	const [curSaved, setCurSaved] = useState<Record<string, string>>(() => {
		try {
			const v = JSON.parse(localStorage.getItem(KEY_CUR) ?? '{}');
			return v && typeof v === 'object' ? v : {};
		} catch {
			return {};
		}
	});
	const isBaseSaved = (b: BaseRef) => (b.item ? isPicSaved(b.item) : saved.some((x) => x.id === curSaved[curKey(b)]));
	const toggleSaveBase = async (b: BaseRef) => {
		if (b.item) return toggleSavePic(b.item);
		const had = curSaved[curKey(b)];
		if (had && saved.some((x) => x.id === had)) {
			void dropSaved(had);
			return showToast('Removed from Saved');
		}
		const file = await baseFile(ctx, b);
		if (!file) return showToast('Could not read that picture');
		const id = newCoverId();
		const item: SavedItem = { id, kind: 'cover', slot: 'capsule', at: Date.now(), label: b.id === 'styled' ? 'Styled cover' : 'Applied artwork', cover: { family: '', seed: 0 } };
		setSaved((c) => [item, ...c]);
		const err = await put(item, file);
		if (err) {
			setSaved((c) => c.filter((x) => x.id !== id));
			return showToast(err);
		}
		setCurSaved((c) => {
			const next = { ...c, [curKey(b)]: id };
			localStorage.setItem(KEY_CUR, JSON.stringify(next));
			return next;
		});
		showToast('Saved: find it under Saved');
	};
	const toggleSaveCover = async (rec: CoverRec) => {
		const had = coverIds.current.get(rec.sig);
		if (had) {
			void dropSaved(had);
			return showToast('Removed from Saved');
		}
		await saveCover(rec);
	};
	/** A saved cover becomes the game's capsule (the look it was made with is recorded, so Edit look opens it again). */
	const applySavedCover = async (sv: SavedItem) => {
		if (applying || sv.kind !== 'cover') return;
		if (unbound) return showToast(NOT_IN_LIBRARY);
		const base = cfg ?? (opts ? defaultCfg(opts) : null);
		// the PNG is what counts: a saved cover applies even when no look was recorded (or its look no longer draws the same after an update)
		const look: Look | undefined = sv.cover?.look ?? (base ? { seed: sv.cover?.seed ?? 0, i: 0, n: 1, cfg: base, base: { id: 'saved', label: 'Saved cover', kind: 'cur' }, at: Date.now() } : undefined);
		if (!look) return showToast('The Stylizer is still loading: try again in a moment');
		setApplying(true);
		try {
			const file = await openSavedCover(savedKey, sv.id);
			if (!file) return showToast('The saved file is gone');
			const r = await applyCover(ctx, { key: sv.id, base: look.base.id, i: look.i, seed: look.seed, state: 'ready', file } as CoverRec, { ...look, at: Date.now() }, art);
			setApplied(r === 'applied');
			showToast(r === 'applied' ? 'Applied. Reset in the Stylizer brings the old picture back.' : 'Could not apply the cover');
		} finally {
			setApplying(false);
		}
		await refreshArt();
	};
	/** A saved picture goes back to the browser's selection (Browse) or into the pictures the Stylizer makes covers from (Stylize). */
	const useSavedPic = (sv: SavedItem) => {
		const it = sv.pic;
		if (!it) return;
		if (mode === 'style') {
			setSrc((cur) => (cur.some((x) => x.id === it.id) ? cur : [...cur, it]));
			setPool([...poolIds.filter((x) => x !== 's' + it.id), 's' + it.id]);
			setSavedOpen(false);
			return showToast('Added to the pictures the covers are made from');
		}
		if (sv.slot !== slot) setSlot(sv.slot);
		if (ms) togglePick(it);
		else if (sel?.id !== it.id) selectItem(it);
		setSavedOpen(false);
	};

	// the selection in the Saved library (click a card to pick it, click again to let go)
	const [savedSel, setSavedSel] = useState<string[]>([]);
	useEffect(() => setSavedSel([]), [savedOpen, slot, mode]);
	/** One card at a time until "Select several" is on (Browse: the SGDB toggle `ms`; Stylize: the covers' `cms`), then cards add up. The card
	 *  picked last shows in the big preview (`savedShown`). `add` (Ctrl/Shift-click or the card's check circle) turns Stylize's Select several on,
	 *  the same way it does on a cover. */
	const toggleSavedSel = (id: string, add = false) => {
		const several = mode === 'browse' ? ms : cms;
		if (!several && add) {
			// Ctrl/Shift-click or the check circle turns Select several on AND selects this card in the same click
			if (mode === 'browse') {
				setMs(true);
				setOwnSel(false);
				setPicks(sel ? [sel] : []);
			} else {
				setCms(true);
				setCsel(selKey ? [selKey] : []);
			}
			setSavedSel((c) => (c.includes(id) ? c : [...c, id]));
			return;
		}
		if (!several) {
			setSavedSel((c) => (c.length === 1 && c[0] === id ? [] : [id]));
			return;
		}
		setSavedSel((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
	};
	const dropSavedMany = async (ids: string[]) => {
		for (const id of ids) await dropSaved(id);
		setSavedSel([]);
		showToast(ids.length === 1 ? 'Removed from Saved' : `Removed ${ids.length} from Saved`);
	};
	/** The saved pictures among `ids` go into the Stylizer's pool (Stylize), or become the selection (Browse). */
	const useSavedPics = (ids: string[]) => {
		const list = saved.filter((x) => ids.includes(x.id) && x.kind === 'pic' && x.pic).map((x) => x.pic!);
		if (!list.length) return;
		if (mode === 'style') {
			setSrc((cur) => [...cur, ...list.filter((it) => !cur.some((x) => x.id === it.id))]);
			setPool([...poolIds.filter((x) => !list.some((it) => 's' + it.id === x)), ...list.map((it) => 's' + it.id)]);
			setSavedOpen(false);
			return showToast(list.length === 1 ? 'Added to the pictures the covers are made from' : `Added ${list.length} pictures to the covers' pool`);
		}
		const sv = saved.find((x) => x.id === ids.find((i) => saved.some((y) => y.id === i && y.kind === 'pic')));
		if (sv) useSavedPic(sv);
	};
	/** Saves the chosen saved covers as PNG files (one) or a zip (several). */
	const saveSavedCovers = async (ids: string[]) => {
		const items = saved.filter((x) => ids.includes(x.id) && x.kind === 'cover');
		if (!items.length) return;
		const one = items.length === 1;
		const pick = await pickSaveFile(one ? 'Save the cover' : 'Save the covers as a zip', localStorage.getItem('gpe-stylizer-save-dir') ?? '', one ? `${name} ${items[0].label}` : `${name} covers`, one ? 'png' : 'zip', one ? 'PNG picture' : 'Zip file');
		const fallback = !pick && !!pickFailed;
		if (!pick?.dir && !fallback) return;
		const dir = pick?.dir ?? '';
		try {
			localStorage.setItem('gpe-stylizer-save-dir', dir);
		} catch {
			/* not kept */
		}
		const entries: Array<{ file: string; as: string }> = [];
		for (const sv of items) {
			const file = await openSavedCover(savedKey, sv.id);
			if (file) entries.push({ file, as: one && pick ? pick.stem : `${name} ${sv.label}` });
		}
		if (!entries.length) return showToast('The saved files are gone');
		const r = await saveFiles(entries, dir, pick && !one ? pick.stem : `${name} covers`);
		showToast(r.ok ? (entries.length > 1 ? `Saved ${entries.length} covers in a zip` : 'Saved the cover') + (fallback ? ` in ${r.path ?? 'the exports folder'}` : '') : r.error ?? 'Could not save');
		if (r.ok) openFolder(fallback && r.path ? r.path.replace(/[\\/][^\\/]*$/, '') : dir);
	};

	const look = cfg ? lookOf(cfg) : DEFAULT_LOOK;
	/** What the engine says the selected (else any) cover really used: logo / hero / emblem. */
	const usedInfo = selCover?.used ?? sess.recs.find((r) => r.used)?.used ?? null;
	const myLogo = customArtUrl(art?.logo, stamp);

	// what the big preview and the buttons act on: the card picked last under Saved while that view is open, else the browser's own selection
	const lastSaved = savedOpen ? savedSel[savedSel.length - 1] : undefined;
	const savedShown = lastSaved ? saved.find((x) => x.id === lastSaved && x.slot === slot) : undefined;
	const savedCoverUrl = useSavedCover(savedKey, savedShown);
	const ownShown = ownSel && !savedShown;
	const oneSel = savedShown ? savedShown.pic ?? null : ms ? (picks.length === 1 ? picks[0] : null) : sel;
	/** Two or more pictures selected: the left column shows their fan and stays put when the mouse passes over the others. */
	const stackOn = ms && picks.length >= 2;
	useEffect(() => {
		if (stackOn) setPoint(null); // the second pick is made with the mouse on a tile: the fan must not wait for the mouse to leave it
	}, [stackOn]);
	const big = savedShown
		? { url: oneSel?.url ?? savedCoverUrl, fallback: oneSel?.thumb ?? null, caption: 'Selected', item: oneSel }
		: point
			? { url: point.thumb, fallback: null as string | null, caption: 'Under the mouse', item: point as SgdbItem | null }
			: ownShown && own
			? { url: own, fallback: null, caption: 'Selected: Steam’s own', item: null }
			: oneSel
				? { url: oneSel.url, fallback: oneSel.thumb, caption: 'Selected', item: oneSel }
				: flipUrl
					? { url: flipUrl, fallback: null, caption: current ? 'Applied now' : 'Steam’s own', item: null }
					: null;

	return {
		root, toast, showToast, close, ctx, name, appid, real, free, unbound, mode, slot, setSlot, info, spec, ar: AR[slot], pw: PREV_W[slot],
		// browse
		game, browsedName, filters, setF, toggleIn, styleList, dimList, changed, filtersOpen, setFiltersOpen, searchOpen, setSearchOpen, items, more, loading, error, page, fetchPage, target,
		sel, setSel, hold, setHold, point, setPoint, art, own, current, flipUrl, query, setQuery, results, setResults, searchMsg, status, setStatus, busy, armed, ownSel: ownShown, selectOwn,
		size, setSize, ms, picks, stackOn, toggleMs, togglePick, clearPicks, removePick, selectItem, apply, savePictures, hoverCompare, hasFile, custom, big, oneSel, savedShown, applySaved, applyLabel, pickGame, unGame,
		hasKey: !!getSgdbKey(),
		// style
		stylizer, installed, inst, installing, install, opts, cfg, setCfgSafe, setCfg, tab, setTab, preset, pickPreset, allRandom, surprise, find, setFind, openAcc, setOpenAcc,
		ov, cards, cardIdx, look, setLook, pickStyle, setFams, usedInfo, pieceArt, myLogo,
		view, setView, n, setN, seed, bases, pool: poolBases, poolIds, spare: spareBases, movePic, moveAll, dropPicture, dirty, ran, stopped, generate, runSeed, stop, src, setSrc, sess, selKey, selCover, cms, csel, toggleCms, pickCover, covers, styleReady,
		cmpLocked, lockCompare,
		applied, applying, applyStyle, resetStyle, saveCovers, saved, savedKey, savedOpen, setSavedOpen, savedSel, toggleSavedSel, setSavedSel, dropSavedMany, useSavedPics, saveSavedCovers, isPicSaved, isCoverSaved, toggleSavePic, toggleSaveCover, isBaseSaved, toggleSaveBase, hoverBase, setHoverBase, dropSaved, applySavedCover, useSavedPic, moreLikeThis, copyLook, userPresets, savePreset, removePreset, goStyle, goBrowse, addMore, refreshStatus,
	};
}

export type StudioApi = ReturnType<typeof useStudioState>;
export const StudioContext = createContext<StudioApi | null>(null);
export const useStudio = (): StudioApi => useContext(StudioContext)!;
