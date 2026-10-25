import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { hidePeek, showPeek } from './artPeek';
import { applyOfficial, candidateUrls, customArtUrl, getArtState, getIconUrls, isOurOfficial, SLOTS, type ArtSlot, type ArtState } from './artwork';
import { pickFolder } from './backupFolder';
import { currentIconSrc } from './libraryList';
import { applySgdb, canAnimate, getSgdbKey, loadFilters, loadPictures, saveFilters, searchGames, SGDB_SPEC, type SgdbFilters, type SgdbGame, type SgdbItem, type SgdbTarget } from './sgdb';
import { applyCover, cfgFromPreset, cleanDrafts, defaultCfg, deleteUserPreset, fetchToWork, getLook, getStatus, getUserPresets, installStart, installState, loadOptions, presetFromCfg, resetCover, saveFiles, saveUserPreset, Session, type BaseRef, type Cfg, type CoverRec, type GameCtx, type InstallState, type Look, type Opts, type Preset, type Status, type UserPreset } from './stylizer';
import { AR, flyTo, PREV_W, useToast } from './studioParts';
import { openFolder } from './backupFolder';

/**
 * All the state and actions of the art studio window. One hook, shared with the layers (preview column, browser, workspace, settings column) through a
 * context. Two halves: BROWSE (SteamGridDB: pictures of a slot, select one or several, apply) and STYLE (the Stylizer: covers made from the chosen
 * pictures, tuned with presets / settings, applied or saved). The window swaps between them (studio.tsx draws the move).
 */

export type Mode = 'browse' | 'style';
export type Tab = 'presets' | 'tune' | 'pieces';
export type SgdbOpen = { appid: number; real?: number; name: string; native: boolean; slot?: ArtSlot; mode?: Mode };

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
	const [art, setArt] = useState<ArtState | null>(null);
	const [stamp, setStamp] = useState(() => Date.now());
	const [own, setOwn] = useState<string | null>(null);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<SgdbGame[] | null>(null);
	const [searchMsg, setSearchMsg] = useState('');
	const [status, setStatus] = useState<{ text: string; tone?: 'ok' | 'bad' } | null>(null);
	const [busy, setBusy] = useState(false);
	const [armed, setArmed] = useState(false);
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

	const refreshArt = useCallback(async () => {
		setArt(await getArtState(appid));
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
			setItems((cur) => (p === 0 ? r.data : [...cur, ...r.data]));
			setPage(p);
			setMore(r.data.length >= 50);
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

	// the name search: results appear a moment after typing stops
	useEffect(() => {
		const q = query.trim();
		if (q.length < 2) {
			setResults(null);
			setSearchMsg('');
			return undefined;
		}
		const t = setTimeout(async () => {
			const r = await searchGames(q);
			if ('error' in r) {
				setResults(null);
				return setSearchMsg(r.error);
			}
			setResults(r.data.slice(0, 9));
			setSearchMsg(r.data.length ? '' : 'No game by that name.');
		}, 380);
		return () => clearTimeout(t);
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
		setSel(i);
		setOwnSel(false);
		setStatus(null);
		setArmed(false);
	};
	const selectOwn = () => {
		if (ms) return;
		setOwnSel((v) => !v);
		setSel(null);
		setStatus(null);
		setArmed(false);
	};
	const togglePick = (it: SgdbItem, from?: Element | null) => {
		let cur = picks;
		if (!ms) {
			setMs(true);
			setOwnSel(false);
			cur = sel ? [sel] : [];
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
		} else {
			setMs(true);
			setOwnSel(false);
			setPicks(sel ? [sel] : []);
		}
	};
	const clearPicks = () => setPicks([]);
	const removePick = (id: number) => setPicks((p) => p.filter((x) => x.id !== id));

	const apply = async () => {
		const one = ms ? (picks.length === 1 ? picks[0] : null) : sel;
		if (!one && !ownSel) return;
		if (custom && !armed) {
			setArmed(true);
			clearTimeout(armTimer.current);
			armTimer.current = setTimeout(() => setArmed(false), 3500);
			return;
		}
		setArmed(false);
		setBusy(true);
		setStatus({ text: 'Downloading and applying…' });
		const r = ownSel ? await applyOfficial(info, appid, real, hasFile) : await applySgdb(info, appid, one!, hasFile);
		setBusy(false);
		if (r === 'applied') setOwnSel(false);
		setStatus(r === 'missing' ? { text: 'Steam has no picture for this slot', tone: 'bad' } : r === 'applied' ? { text: `Applied as the ${info.label.toLowerCase()}`, tone: 'ok' } : r === 'locked' ? { text: 'The icon is locked: unlock it to replace it', tone: 'bad' } : { text: 'Could not apply that picture (the download failed, or it is over 40 MB). Try another or try again', tone: 'bad' });
		await refreshArt();
	};

	/** Saves the selected picture(s) as files: one file, or one zip for several. */
	const savePictures = async () => {
		const list = ms ? picks : sel ? [sel] : [];
		if (!list.length) return;
		const dir = await pickFolder('Save the picture' + (list.length > 1 ? 's' : '') + ' in…', localStorage.getItem('gpe-stylizer-save-dir') ?? '');
		if (!dir) return;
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
			if (got) entries.push({ file: got, as: `${browsedName} ${slot} ${pretty(it.style)} ${it.id}` });
		}
		if (!entries.length) return setStatus({ text: 'Could not download the picture' + (list.length > 1 ? 's' : ''), tone: 'bad' });
		const r = await saveFiles(entries, dir, `${browsedName} ${slot} pictures`);
		setStatus(r.ok ? { text: `Saved ${entries.length > 1 ? entries.length + ' pictures in a zip' : 'the picture'}`, tone: 'ok' } : { text: r.error ?? 'Could not save', tone: 'bad' });
		if (r.ok) openFolder(dir);
		void cleanDrafts('dl_');
	};

	// the comparison card: hovering the big picture, "Applied now" or "Steam's own" shows all three large over the grid window
	const peekAnchor = useRef<HTMLElement | null>(null);
	const hoverCompare = (el: HTMLElement | null) => {
		if (!el) {
			hidePeek(peekAnchor.current ?? undefined);
			peekAnchor.current = null;
			return;
		}
		peekAnchor.current = el;
		const [rw, rh] = RATIO[slot].split('/').map((n) => Number(n.trim()));
		const ratio = rw / rh;
		const one = ms ? (picks.length === 1 ? picks[0] : null) : sel;
		showPeek(el, {
			title: `Compare · ${info.label}`,
			fit: { ratio, maxW: 1400 },
			stack: ratio >= 2 ? 'column' : 'row',
			area: () => root.current?.querySelector('.gst-lb')?.getBoundingClientRect(),
			cards: [
				{ label: ownSel ? 'Selected: Steam’s own' : one ? 'Selected' : 'Selected (none yet)', url: ownSel ? own : one ? one.url : null, empty: 'Click a picture to select it' },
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
	const [tab, setTab] = useState<Tab>('presets');
	const [preset, setPreset] = useState('Surprise me');
	const [find, setFind] = useState('');
	const [openAcc, setOpenAcc] = useState<string[]>(['Cover types', 'Wear']);
	const [view, setView] = useState<'look' | 'pic'>('look');
	const [n, setN] = useState(12);
	const [seed, setSeed] = useState(() => real || appid);
	const [src, setSrc] = useState<SgdbItem[]>([]); // pictures sent to the Stylizer (from the selection)
	const [restored, setRestored] = useState<Look | null>(null);
	const [baseId, setBaseId] = useState('own');
	const [selKey, setSelKey] = useState<string | null>(null);
	const [cms, setCms] = useState(false);
	const [csel, setCsel] = useState<string[]>([]);
	const [styleReady, setStyleReady] = useState(false);
	const [applied, setApplied] = useState(false);
	const [applying, setApplying] = useState(false);
	const [userPresets, setUserPresets] = useState<UserPreset[]>(getUserPresets);
	const [, tick] = useState(0);
	const sess = useMemo(() => new Session(), []);
	useEffect(() => sess.subscribe(() => tick((x) => x + 1)), [sess]);
	useEffect(() => () => sess.dispose(), [sess]);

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
		for (const it of src) arr.push({ id: 's' + it.id, label: it.author?.name ?? 'SteamGridDB', kind: 'sgdb', thumb: it.thumb, url: it.url, item: it });
		if (restored && restored.base.kind === 'sgdb' && !arr.some((b) => b.id === restored.base.id)) arr.push({ id: restored.base.id, label: restored.base.label, kind: 'sgdb', thumb: restored.base.thumb ?? null, url: restored.base.url });
		return arr;
	}, [real, own, custom, hasFile, appid, current, src, restored]);
	const baseOf = (id: string) => bases.find((b) => b.id === id) ?? bases[0];
	const active = baseOf(baseId);

	const cfgKey = JSON.stringify(cfg);
	// the covers: made again (after a short pause) whenever what they depend on changes
	useEffect(() => {
		if (mode !== 'style' || !styleReady || !installed || !opts || !cfg || !bases.length) return undefined;
		const t = setTimeout(() => {
			const useBases = view === 'pic' ? bases : [active ?? bases[0]];
			void sess.generate({ game: ctx, bases: useBases, count: view === 'pic' ? 6 : n, seed, cfg, opts });
		}, 320);
		return () => clearTimeout(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [mode, styleReady, installed, cfgKey, view, n, seed, baseId, bases.map((b) => b.id).join('|'), ctx.appid, ctx.real]);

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
		const list = ms ? picks : ownSel || !sel ? [] : [sel];
		setSrc(list);
		const look = getLook(appid);
		setRestored(null);
		setBaseId(list.length ? 's' + list[0].id : real ? 'own' : 'cur');
		setSelKey(null);
		setCms(false);
		setCsel([]);
		setApplied(false);
		hidePeek();
		setFiltersOpen(false);
		setSearchOpen(false);
		void look;
		setModeRaw('style');
		setStyleReady(false);
		setTimeout(() => setStyleReady(true), 600);
	};
	const goBrowse = () => {
		if (mode === 'browse') return;
		void sess.cancel();
		setModeRaw('browse');
		setStyleReady(false);
	};
	/** "Add from SteamGridDB": back to the browser with the pictures already sent kept as the selection. */
	const addMore = () => {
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
		setSeed((s) => s + 100);
		showToast(`Preset “${name}” loaded. Change anything in Tune.`);
	};
	const allRandom = () => {
		if (!opts || !cfg) return;
		setCfg(cfgFromPreset(opts, {}, cfg));
		setPreset('');
	};
	const surprise = () => {
		allRandom();
		setPreset('Surprise me');
		setSeed((s) => s + 7919);
		showToast('Everything is random again');
	};
	const reroll = () => {
		setSeed((s) => s + (view === 'pic' ? 6 : n));
		setCsel([]);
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
		if (!st || !cfg) return;
		setCfg({ ...cfg, fams: [st.family], pins: { ...cfg.pins, ...(st.spine_style ? { spine_style: st.spine_style } : {}), ...(st.logo_mode ? { logo_mode: st.logo_mode } : {}) } });
		setPreset('');
		setSeed((s) => s + n);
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
				cur = selKey ? [selKey] : [];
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
		if (rec.base !== baseId && view === 'pic') setBaseId(rec.base);
		setApplied(false);
	};
	const toggleCms = () => {
		if (cms) {
			setCms(false);
			setCsel([]);
		} else {
			setCms(true);
			setCsel(selKey ? [selKey] : []);
		}
	};
	const covers = (keys: string[]) => keys.map((k) => sess.get(k)).filter((r): r is CoverRec => !!r && r.state === 'ready');

	const applyStyle = async () => {
		const rec = selCover;
		if (!rec || rec.state !== 'ready' || applying || !cfg) return;
		setApplying(true);
		const b = baseOf(rec.base);
		const look: Look = { seed, i: rec.i, n: view === 'pic' ? 6 : n, cfg, base: { id: b.id, label: b.label, kind: b.kind, url: b.url, thumb: b.thumb }, at: Date.now() };
		const r = await applyCover(ctx, rec, look, art);
		setApplying(false);
		setApplied(r === 'applied');
		showToast(r === 'applied' ? 'Applied. Open the Stylizer on this game again to edit the look; Reset brings the old picture back.' : 'Could not apply the cover');
		await refreshArt();
	};
	const resetStyle = async () => {
		const ok = await resetCover(ctx);
		setApplied(false);
		showToast(ok ? 'The picture from before is back' : 'Could not put it back');
		await refreshArt();
	};
	const saveCovers = async () => {
		const list = cms && csel.length ? covers(csel) : selCover && selCover.state === 'ready' ? [selCover] : [];
		if (!list.length) return;
		const dir = await pickFolder('Save the cover' + (list.length > 1 ? 's' : '') + ' in…', localStorage.getItem('gpe-stylizer-save-dir') ?? '');
		if (!dir) return;
		try {
			localStorage.setItem('gpe-stylizer-save-dir', dir);
		} catch {
			/* not kept */
		}
		const entries = list.filter((r) => r.file).map((r) => ({ file: r.file!, as: `${name} ${r.style?.family ?? 'cover'} ${r.seed}` }));
		const r = await saveFiles(entries, dir, `${name} covers`);
		showToast(r.ok ? (list.length > 1 ? `Saved ${list.length} covers in a zip` : 'Saved the cover') : r.error ?? 'Could not save');
		if (r.ok) openFolder(dir);
	};

	// remembered look (opened from "Edit look")
	useEffect(() => {
		if (o.mode !== 'style') return undefined;
		const look = getLook(appid);
		if (look && opts) {
			setCfg(look.cfg);
			setSeed(look.seed);
			setN(look.n >= 12 ? 12 : look.n);
			setRestored(look);
			setBaseId(look.base.id);
			setPreset('');
		}
		setStyleReady(false);
		const t = setTimeout(() => setStyleReady(true), 300);
		return () => clearTimeout(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [opts]);

	// follow the library: another game picked in the list
	const follow = useCallback((c: GameCtx) => {
		setCtx(c);
		setGame(null);
		setSel(null);
		setPicks([]);
		setMs(false);
		setOwnSel(false);
		setSrc([]);
		setRestored(null);
		setBaseId('own');
		setSelKey(null);
		setCms(false);
		setCsel([]);
		setApplied(false);
		setSeed(c.real || c.appid);
		setQuery('');
		setResults(null);
		setStatus(null);
		void sess.cancel();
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
		if (g.id) showToast(`Browsing ${g.name}’s pictures. Apply and Stylize still act on ${name}.`);
	};
	const unGame = () => setGame(null);

	// the one in use right now
	const oneSel = ms ? (picks.length === 1 ? picks[0] : null) : sel;
	const big = point
		? { url: point.thumb, fallback: null as string | null, caption: 'Under the mouse', item: point as SgdbItem | null }
		: ownSel && own
			? { url: own, fallback: null, caption: 'Selected: Steam’s own', item: null }
			: oneSel
				? { url: oneSel.url, fallback: oneSel.thumb, caption: 'Selected', item: oneSel }
				: flipUrl
					? { url: flipUrl, fallback: null, caption: current ? 'Applied now' : 'Steam’s own', item: null }
					: null;

	return {
		root, toast, showToast, close, ctx, name, appid, real, mode, slot, setSlot, info, spec, ar: AR[slot], pw: PREV_W[slot],
		// browse
		game, browsedName, filters, setF, toggleIn, styleList, dimList, changed, filtersOpen, setFiltersOpen, searchOpen, setSearchOpen, items, more, loading, error, page, fetchPage, target,
		sel, setSel, hold, setHold, point, setPoint, art, own, current, flipUrl, query, setQuery, results, setResults, searchMsg, status, setStatus, busy, armed, ownSel, selectOwn,
		size, setSize, ms, picks, toggleMs, togglePick, clearPicks, removePick, selectItem, apply, savePictures, hoverCompare, hasFile, custom, big, oneSel, pickGame, unGame,
		hasKey: !!getSgdbKey(),
		// style
		stylizer, installed, inst, installing, install, opts, cfg, setCfgSafe, setCfg, tab, setTab, preset, pickPreset, allRandom, surprise, reroll, find, setFind, openAcc, setOpenAcc,
		view, setView, n, setN, seed, bases, active, baseId, setBaseId, src, setSrc, sess, selKey, selCover, cms, csel, toggleCms, pickCover, covers, styleReady,
		applied, applying, applyStyle, resetStyle, saveCovers, moreLikeThis, copyLook, userPresets, savePreset, removePreset, goStyle, goBrowse, addMore, refreshStatus,
	};
}

export type StudioApi = ReturnType<typeof useStudioState>;
export const StudioContext = createContext<StudioApi | null>(null);
export const useStudio = (): StudioApi => useContext(StudioContext)!;
