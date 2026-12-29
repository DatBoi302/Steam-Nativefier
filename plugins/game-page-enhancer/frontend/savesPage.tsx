import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadSavesRoot } from './backupHome';
import { Leaves } from './glide';
import { openFolder, pickFolder } from './backupFolder';
import { Where } from './backupsPage';
import { resolveStoreUrls } from './artwork';
import { asJson } from './bridge';
import { cloudDefault, cloudStat, isOn, known, onCloud, openCloud, shown as cloudShown, STORE, turn, turnAll, type Info } from './cloudSaves';
import { menuView } from './cloudWindows';
import { GamePic } from './gamePic';
import { gameKind, KIND_NAMES } from './gameType';
import { cloudGames, cloudStoreOf } from './importer';
import { KindMark, markOf } from './kindMark';
import { bytesText } from './installPlaces';
import { gameLabel, getOverride, isShortcutApp } from './matchStore';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { getSaveCopiesCap, getSaveRules, getSaveWho, setSaveCopiesCap, setSaveRule, setSaveWho, type SaveWho } from './prefs';
import { about, asState, capFor, copiesOf, findPlaces, historyKey, KIND, lastAutoCopy, openSaveCopies, ownerOf, placeName, remember, saveJob, saveWhy, size, when, type Place, type State } from './saveCopies';
import { useRowArt } from './rowArt';
import { InfoDot, Seg, Sel, useUi } from './settingsKit';
import { setSteamCloud, steamCloud } from './steamCloud';
import { Sym, SYMBOLS } from './symbols';
import { Fold } from './ui';
import { Nothing } from './nothing';

/**
 * Backups > Saved Games: every game with copies of its save, Steam and non-Steam, and the cloud saves of Epic and GOG games. A click on a game turns
 * the page into that game. Bringing a save back always happens in the "Earlier Saves" window, which compares both saves and copies first.
 */

const MB = 1 << 20;
const ROW = 64;
const ROOM = [32, 64, 128, 256, 512, 1024, 2048, 5120, 10240, 0].map((v) => ({ v, l: v ? bytesText(v * MB) : 'No limit' }));
const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

type Held = { game: string; dir: string; copies: number; damaged: number; bytes: number; at: number };
type Use = { ok?: boolean; why?: string; root: string; there: boolean; drive: boolean; copies: number; bytes: number; each?: Held[] };
/** One game, with every copy of it in the library (`ids`). `id` 0: copies of a game that is not in the library (any more). */
export type SaveGame = { id: number; ids: number[]; name: string; copies: number; bytes: number; at: number; dir?: string; cloud?: 'epic' | 'gog'; here: boolean };

/** `same`: the Steam game it is, so the Epic and the standalone copy of a game are one. */
type App = { id: number; same: number; names: string[]; here: boolean; at: number };
const library = (): App[] => {
	const out: App[] = [];
	for (const a of (globalThis as any).appStore?.allApps ?? []) {
		if (a.app_type !== 1 && a.app_type !== 1073741824) continue;
		const id = a.appid >>> 0;
		const real = isShortcutApp(id) ? getOverride(id) ?? 0 : id;
		out.push({ id, same: real || id, names: [...new Set([isShortcutApp(id) ? gameLabel(id, real) : String(a.display_name), String(a.display_name)])], here: !!a.installed, at: a.rt_last_time_played || 0 });
	}
	return out;
};

/** Folders of copies and the library, put together: by what was noted when a copy was made, else by name (the copy played last). */
export function saveGames(held: Held[], apps: App[], owner: Record<string, number>): SaveGame[] {
	const byId = new Map(apps.map((a) => [a.id, a]));
	const byName = new Map<string, App>();
	for (const a of apps) for (const n of a.names) if (plain(n) && a.at >= (byName.get(plain(n))?.at ?? -1)) byName.set(plain(n), a);
	const out = new Map<string, SaveGame>();
	// the copy that is installed and was played last stands for the game
	for (const a of [...apps].sort((x, y) => Number(y.here) - Number(x.here) || y.at - x.at || x.id - y.id)) {
		const g = out.get(String(a.same));
		if (g) g.ids.push(a.id);
		else out.set(String(a.same), { id: a.id, ids: [a.id], name: a.names[0], copies: 0, bytes: 0, at: 0, here: a.here });
	}
	for (const h of held) {
		const a = byId.get(owner[historyKey(h.dir)] ?? 0) ?? byName.get(plain(h.game));
		const key = a ? String(a.same) : h.dir;
		const g = out.get(key) ?? { id: 0, ids: [], name: h.game, copies: 0, bytes: 0, at: 0, dir: h.dir, here: false };
		g.copies += h.copies;
		g.bytes += h.bytes;
		g.at = Math.max(g.at, h.at);
		out.set(key, g);
	}
	return [...out.values()];
}
/** The Epic and GOG copies, each with what is kept of its game. */
export const cloudRows = (l: SaveGame[], cloud: Array<{ id: number; store: 'epic' | 'gog'; here: boolean }>): SaveGame[] =>
	cloud.flatMap((c) => {
		const g = l.find((x) => x.ids.includes(c.id));
		return g ? [{ ...g, id: c.id, ids: [c.id], cloud: c.store, here: c.here }] : [];
	});

/** The games whose saves can be synced: what waits for the user first, then the synced ones, the installed ones, the rest. */
export function cloudFirst<T extends { id: number; name: string; here: boolean }>(l: T[], on: (id: number) => boolean, asks: (id: number) => boolean): T[] {
	const rank = (g: T): number => (on(g.id) ? (asks(g.id) ? 0 : 1) : g.here ? 2 : 3);
	return [...l].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

const kindOf = (id: number): string => (!id ? 'Not in your library' : isShortcutApp(id) ? KIND_NAMES[gameKind(id)] : 'Steam');
/** One mark for each place this game is from. */
const Marks = ({ g }: { g: SaveGame }) => <>{g.ids.filter((id, i) => g.ids.findIndex((x) => markOf(x).name === markOf(id).name) === i).map((id) => <KindMark key={id} appid={id} size={16} />)}</>;
const CLOUD_SYM = { cloud: 'cloud', ok: 'cloudok', warn: 'cloudwarn', off: 'cloudoff', sync: 'refresh' } as const;
const WHO = [{ v: 'off', l: 'Off' }, { v: 'steam', l: 'Steam' }, { v: 'ns', l: 'Non-Steam' }, { v: 'all', l: 'All' }];
const said = (v: string): string => WHO.find((o) => o.v === v)!.l;
const Pic = ({ id, kind }: { id: number; kind: 'cover' | 'hero' }) => (id ? <GamePic appid={isShortcutApp(id) ? id : 0} real={isShortcutApp(id) ? getOverride(id) ?? 0 : id} kind={kind} /> : null);

// a game that left the library has no pictures of its own: Steam's, when it sells one of exactly that name (editions aside)
const goneIds = new Map<string, Promise<{ real: number; urls: string[] }>>();
const bare = (s: string): string => plain(s.replace(/\((?:classic|\d{4})\)/gi, ''));
export const sameGame = (name: string, found: Array<{ appid: number; name: string }>): number => found.find((r) => bare(r.name) === bare(name))?.appid ?? 0;
function gonePic(name: string): Promise<{ real: number; urls: string[] }> {
	let p = goneIds.get(name);
	if (!p) {
		p = (async () => {
			const r = asJson<{ ok: boolean; results?: Array<{ appid: number; name: string }> }>(await backend.search_store_names(name));
			if (!r?.ok) throw new Error('no answer');
			const real = sameGame(name, r.results ?? []);
			return { real, urls: real ? (await resolveStoreUrls(real)).capsule ?? [] : [] };
		})().catch(() => (goneIds.delete(name), { real: 0, urls: [] })); // offline: asked again when the page is opened again
		goneIds.set(name, p);
	}
	return p;
}
function GonePic({ name }: { name: string }) {
	const [pic, setPic] = useState<{ real: number; urls: string[] }>();
	useEffect(() => {
		let on = true;
		void gonePic(name).then((p) => on && setPic(p));
		return () => void (on = false);
	}, [name]);
	return pic?.real ? <GamePic appid={0} real={pic.real} first={pic.urls} kind="cover" /> : <Sym name="folder" size={16} />;
}

const L = ({ t, tip, children }: { t: string; tip?: string; children: ReactNode }) => (
	<div className="gw-line">
		<div className="gw-lh">
			<div className="gs-row">
				<div className="gs-lab">
					<span className="gs-lab-l"><b className="t">{t}</b> <InfoDot tip={tip} /></span>
				</div>
				<div className="gs-ctl">{children}</div>
			</div>
		</div>
	</div>
);

type Show = 'copies' | 'cloud' | 'all';
let kept: { show?: Show; q: string; top: number } = { q: '', top: 0 }; // coming back from a game: the list as it was

export function SavesPage() {
	usePrefTick();
	const [pick, setPick] = useState(0);
	const [use, setUse] = useState<Use | null>(null);
	const [bad, setBad] = useState('');
	const load = async (): Promise<void> => {
		await loadSavesRoot().catch(() => undefined);
		const r = (await saveJob('usage', {})) as unknown as Use;
		if (r.ok) setUse({ ...r, each: Array.isArray(r.each) ? r.each : [] });
		else setBad(saveWhy(r.why));
	};
	useEffect(() => {
		void load().catch((): void => setBad(saveWhy()));
		const on = (): void => void load().catch(() => undefined);
		window.addEventListener('gpe-saves-changed', on);
		return () => window.removeEventListener('gpe-saves-changed', on);
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	return <div className="gwk-sv">{pick ? <OneGame key={pick} id={pick} onBack={() => setPick(0)} /> : <Games use={use} bad={bad} onPick={setPick} again={() => void load()} />}</div>;
}

function Games({ use, bad, onPick, again }: { use: Use | null; bad: string; onPick: (id: number) => void; again: () => void }) {
	const ui = useUi();
	const [open, setOpen] = useState(false);
	const [msg, setMsg] = useState('');
	const [round, setRound] = useState(0);
	const [q, setQ] = useState(kept.q);
	const [asked, setShow] = useState<Show | undefined>(kept.show);
	const [top, setTop] = useState(kept.top);
	const [high, setHigh] = useState(600);
	const box = useRef<HTMLDivElement>(null);
	const sky = cloudShown();
	const art = useRowArt(box);
	useEffect(() => onCloud(() => setRound((n) => n + 1)), []);
	useLayoutEffect(() => {
		const el = box.current!;
		el.scrollTop = kept.top;
		const see = new (el.ownerDocument.defaultView as any).ResizeObserver(() => setHigh(el.clientHeight));
		see.observe(el);
		return () => see.disconnect();
	}, []);
	const all = useMemo(() => saveGames(use?.each ?? [], library(), ownerOf()), [use]);
	const clouds = useMemo(() => (sky ? cloudRows(all, cloudGames()) : []), [all, sky, round]);
	const groups = useMemo(() => {
		return {
			copies: all.filter((g) => g.copies).sort((a, b) => b.at - a.at),
			cloud: cloudFirst(clouds, isOn, (id) => !!known(id).ask),
			all: all.filter((g) => g.here).sort((a, b) => a.name.localeCompare(b.name)),
		};
	}, [all, clouds]);
	const show: Show = asked ?? (use && !groups.copies.length ? 'all' : 'copies');
	const list = useMemo(() => groups[show].filter((g) => !q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())), [groups, show, q]);
	const from = Math.max(0, Math.floor(top / ROW) - 3);
	const toTop = (): void => void (box.current && (box.current.scrollTop = 0));
	const last = lastAutoCopy();
	const state = msg || bad || (last?.why ? `${last.game} was not copied: ${saveWhy(last.why, last.what)}` : !use ? 'Looking…' : !use.drive ? 'The drive with your copies is not connected' : use.copies ? `${use.copies} ${use.copies === 1 ? 'copy' : 'copies'} · ${bytesText(use.bytes)}` : 'No copies yet');
	const steam = steamCloud();
	const inCloud: SaveWho = steam ? (cloudDefault() ? 'all' : 'steam') : cloudDefault() ? 'ns' : 'off';
	const setCloud = async (to: SaveWho): Promise<void> => {
		const st = to === 'steam' || to === 'all';
		if (steam !== undefined && st !== steam) {
			// this one is Steam's own switch, for all its games
			if (!st && !(await ui.ask({ title: 'Turn Off Steam Cloud?', text: 'This is Steam’s own switch. The saves of all your Steam games stay only on this PC until you turn it on again.', ok: 'Turn Off', danger: true }))) return;
			if (!(await setSteamCloud(st))) return ui.saved('Steam did not take it. Change it in Steam’s own settings, under Cloud.', 'bad');
		}
		const ns = to === 'ns' || to === 'all';
		if (ns !== cloudDefault()) await turnAll(ns);
		notifyPrefChanged();
		ui.saved();
	};
	return (
		<>
			<Leaves part=".gwk-sv" step={() => 1} />
			<div className="gw-sf gwk-rule">
				<div className={`gw-line ${open ? 'open' : ''}`}>
					<div className="gw-lh has" onClick={(e) => !(e.target as HTMLElement).closest('.gs-ctl') && setOpen(!open)}>
						<button type="button" className="gw-arr" aria-expanded={open} aria-label="Save Backups">
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SYMBOLS.fold} /></svg>
						</button>
						<div className="gs-row">
							<div className="gs-lab">
								<span className="gs-lab-l"><b className="t">Save Backups</b></span>
							</div>
							<div className="gs-ctl gwk-now2">
								<span className={open ? 'off' : ''}><Sym name="drive" size={14} /> {said(getSaveWho())}</span>
								{sky && <span className={open ? 'off' : ''}><Sym name="cloud" size={14} /> {said(inCloud)}</span>}
								<p className={`gs-dd ${bad || (last?.why && !msg) || use?.drive === false ? 'bad' : ''}`} role="status" data-tip={state.length > 80 ? state : undefined}>{state}</p>
							</div>
						</div>
					</div>
					<Fold>
						{open && (
							<div className="gw-kids">
								<L t="Local saves" tip="A copy on this PC every time you stop playing">
									<Seg label="Copy local saves after playing" value={getSaveWho()} onChange={(v) => (setSaveWho(v as SaveWho), notifyPrefChanged(), ui.saved())} opts={WHO} />
								</L>
								{sky && (
									<L t="Cloud saves" tip="Steam: Steam Cloud, Steam’s own switch. Non-Steam: Epic and GOG games, synced before and after you play">
										<Seg label="Sync cloud saves" value={inCloud} onChange={(v) => void setCloud(v as SaveWho)} opts={steam === undefined ? WHO.filter((o) => o.v === 'off' || o.v === 'ns') : WHO} />
									</L>
								)}
								<L t="Max backup folder size per game" tip="Old automatic copies make room, yours always stay">
									<Sel opts={ROOM} value={getSaveCopiesCap()} label="Max backup folder size per game" onChange={(v) => (setSaveCopiesCap(Number(v)), notifyPrefChanged(), ui.saved())} />
								</L>
								<Where kind="saves" title="Saved Games" real={use?.root} onDone={(t) => (setMsg(t), again())} />
							</div>
						)}
					</Fold>
				</div>
			</div>
			<div className="gwk-bar">
				<Seg view label="Which games" value={show} onChange={(v) => ((kept.show = v as Show), setShow(v as Show), toTop())} opts={[{ v: 'copies', l: `With Copies ${groups.copies.length}` }, ...(sky ? [{ v: 'cloud', l: `Cloud Saves ${groups.cloud.length}` }] : []), { v: 'all', l: `All Installed ${groups.all.length}` }]} />
				<input className="gs-inp" placeholder="Search" aria-label="Search games" value={q} onChange={(e) => ((kept.q = e.target.value), setQ(e.target.value), toTop())} />
			</div>
			<div className="gwk-list gw-sf" ref={box} {...art} onScroll={(e) => ((kept.top = e.currentTarget.scrollTop), setTop(e.currentTarget.scrollTop))}>
				{use && !list.length && <Nothing>{q ? 'No game with that name.' : show === 'cloud' ? 'Games you add as Epic or GOG appear here.' : 'The first copy is made after you play.'}</Nothing>}
				<div style={{ height: list.length * ROW }}>
					{list.slice(from, from + Math.ceil(high / ROW) + 7).map((g, n) => {
						const sid = g.cloud ? g.id : g.ids.find((i) => sky && cloudStoreOf(i));
						const c = sid ? cloudStat(isOn(sid), known(sid)) : null;
						const go = (): void => (g.id ? onPick(g.id) : openFolder(g.dir!));
						return (
							<button type="button" key={g.id || g.dir} className="gwk-g" data-art={g.id || undefined} style={{ transform: `translateY(${(from + n) * ROW}px)` }} onClick={go}>
								<i>{g.id ? <Pic id={g.id} kind="cover" /> : <GonePic name={g.name} />}</i>
								<span><b>{g.name}</b><small>{g.ids.length ? <Marks g={g} /> : kindOf(0)}</small></span>
								<em className={`sky ${c?.tone ?? ''}`}>{c && <><Sym name={CLOUD_SYM[c.icon]} size={15} /> {c.text}</>}</em>
								<em>{g.copies ? when(g.at) : ''}</em>
								<em>{g.copies ? `${g.copies} ${g.copies === 1 ? 'copy' : 'copies'}` : 'No copies'}</em>
								<em>{g.copies ? bytesText(g.bytes) : ''}</em>
								<Sym name={g.id ? 'right' : 'external'} size={14} />
							</button>
						);
					})}
				</div>
			</div>
		</>
	);
}

function OneGame({ id, onBack }: { id: number; onBack: () => void }) {
	const ui = useUi();
	usePrefTick();
	const title = gameLabel(id, isShortcutApp(id) ? getOverride(id) ?? 0 : id);
	const [found, setFound] = useState<Awaited<ReturnType<typeof findPlaces>> | null>(null);
	const [n, setN] = useState(0);
	const [st, setSt] = useState<State | null>(null);
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [info, setInfo] = useState<Info | null>(null);
	const live = useRef(true);
	const back = useRef<HTMLButtonElement>(null);
	const ids = copiesOf(id);
	const skyId = cloudStoreOf(id) ? id : ids.find((i) => cloudStoreOf(i)) ?? id; // the copy that has a cloud
	const store = cloudShown() ? cloudStoreOf(skyId) : undefined;
	const [seen, setSeen] = useState<Record<string, State>>({}); // every save folder of this game: all its copies are in one list
	const place: Place | undefined = found?.places[n];
	const guess = place?.source === 'guess';
	const job = async (op: string, p: Place, more: object = {}) => {
		const a = await about(id);
		return saveJob(op, { folder: p.folder, game: title, installs: a.installs, playing: a.playing, cap: capFor(id) * MB, ...more });
	};
	const list = async (p: Place): Promise<void> => {
		const r = await job('list', p);
		if (!live.current) return;
		if (!r.ok) return setSt(null), setMsg(saveWhy(r.why, r.what));
		const s = asState(r);
		if (s.copies.length) remember(s.history, id);
		setSeen((x) => ({ ...x, [p.folder]: s }));
		setSt(s);
	};
	const find = async (at = 0): Promise<void> => {
		const f = await findPlaces(id).catch((): Awaited<ReturnType<typeof findPlaces>> => ({ places: [], registry: false }));
		if (!live.current) return;
		setFound(f);
		setN(at < f.places.length ? at : 0);
		const p = f.places[at] ?? f.places[0];
		if (p && p.source !== 'guess') await list(p);
		for (const o of f.places.filter((x) => x !== p && x.source !== 'guess')) {
			const r = await job('list', o);
			if (!live.current) return;
			if (!r.ok) continue;
			const s = asState(r);
			if (s.copies.length) remember(s.history, id);
			setSeen((x) => ({ ...x, [o.folder]: s }));
		}
	};
	const spot = useRef(0);
	spot.current = n;
	useEffect(() => {
		live.current = true;
		back.current?.focus({ preventScroll: true });
		void find().catch((): void => setMsg(saveWhy()));
		const on = (): void => void find(spot.current).catch(() => undefined);
		window.addEventListener('gpe-saves-changed', on);
		const sky = (): void => void (store && backend.cloud_info(skyId).then((r) => live.current && setInfo(asJson<Info>(r))).catch(() => undefined));
		sky();
		const off = onCloud(sky);
		return () => {
			live.current = false;
			window.removeEventListener('gpe-saves-changed', on);
			off();
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	const copy = async (): Promise<void> => {
		if (!place) return;
		setBusy(true);
		setMsg('Copying and checking…');
		const r = await job('copy', place).catch(() => undefined);
		if (!live.current) return;
		setMsg(r?.ok ? (r.stored ? 'Copied and checked.' : 'Nothing changed since the last copy, so that one is kept.') : saveWhy(r?.why, r?.what));
		setBusy(false);
		window.dispatchEvent(new Event('gpe-saves-changed'));
	};
	const choose = async (to: string): Promise<void> => {
		await backend.save_choose(id, to);
		window.dispatchEvent(new Event('gpe-saves-changed'));
	};
	const rule = getSaveRules()[id] ?? {};
	const set = (p: Parameters<typeof setSaveRule>[1]): void => (setSaveRule(ids, p), notifyPrefChanged(), ui.saved());
	const rows = (found?.places ?? []).flatMap((p) => (seen[p.folder]?.copies ?? []).map((c) => ({ c, p }))).sort((a, b) => b.c.at - a.c.at);
	const several = new Set(rows.map((r) => r.p.folder)).size > 1;
	const has = !!(st?.exists && st.files);
	const sky = store && info ? menuView(title, store, { ...info, on: isOn(skyId) }, known(skyId)) : null;
	const none = !found ? '' : found.shared ? 'The emulator keeps the saves of all its games in one place, so they are not copied for one game alone.' : !place ? (found.registry ? 'This game keeps its saves in the Windows registry, not in files, so they cannot be copied.' : 'No save folder is known yet. Play the game once, or choose the folder.') : guess ? 'The save folder is not known for sure. Choose it once.' : st && !rows.length ? (has ? 'No copies yet.' : 'There is no saved game in this folder yet.') : '';
	return (
		<div className="gwk-one">
			<Leaves part=".gwk-sv" step={() => -1} />
			<div className="gw-hero gwk-game">
				<div className="gwk-bg" aria-hidden="true"><Pic id={id} kind="hero" /></div>
				<div className="gwk-l">
					<button type="button" className="gs-btn sm" ref={back} onClick={onBack}><Sym name="left" size={14} /> All Games</button>
					<h2>{title}</h2>
					<p role="status">{msg || (has ? `Your save now: ${size(st!.files, st!.bytes)}${st!.at ? `, ${when(st!.at)}` : ''}` : kindOf(id))}</p>
				</div>
				<div className="gwk-do">
					{place && !guess && place.source !== 'cloud' && <button type="button" className="gs-btn" disabled={busy || !st} onClick={() => openSaveCopies(id, { folder: place.folder, pick: true })}>Use Another Save…</button>}
					<button type="button" className="gs-btn pri" disabled={busy || !has} onClick={() => void copy()}>Copy Now</button>
				</div>
			</div>
			<div className="gwk-two">
				<section className="gw-grp">
					<h2>
						<span>Copies</span>
						<i className="gs-sp" />
						{!!st?.copies.length && <button type="button" className="gs-btn sm gs-ic" aria-label="Open the copies" data-tip="Open the copies" onClick={() => openFolder(st.history)}><Sym name="external" size={14} /></button>}
					</h2>
					<div className="gw-sf gwk-copies">
						{none ? (
							<p className="gwk-none">{none}</p>
						) : !st ? (
							<p className="gwk-none">{msg ? '' : 'Looking…'}</p>
						) : (
							rows.map(({ c, p }) => (
								<div className="gwk-c" key={p.folder + c.id}>
									<span>
										<b>{c.at ? when(c.at) : c.id}</b>
										{c.now && <i className="on">Your Save Now</i>}
										{c.bad && <i className="warn">Damaged</i>}
										<small>{[size(c.files, c.bytes), KIND[c.kind], several && placeName(p), c.shrank && 'Much smaller than the one before'].filter(Boolean).join('. ')}</small>
									</span>
									{!c.now && !c.bad && p.source !== 'cloud' && <button type="button" className="gs-btn sm" disabled={busy} onClick={() => openSaveCopies(id, { folder: p.folder, copy: c.id })}>Restore…</button>}
								</div>
							))
						)}
					</div>
				</section>
				<section className="gw-grp gw-lines">
					<h2><span>This Game</span></h2>
					<div className="gw-sf">
						<L t="Local saves">
							<Seg label="Copy the save after playing" value={rule.auto === undefined ? 'keep' : rule.auto ? 'on' : 'off'} onChange={(v) => set({ auto: v === 'keep' ? undefined : v === 'on' })} opts={[{ v: 'keep', l: 'Global default' }, { v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />
						</L>
						{store && (
							<>
								<L t={`${STORE[store]} cloud saves`}>
									{sky && isOn(skyId) && <button type="button" className={`gs-btn sm ${sky.choose ? 'pri' : ''}`} onClick={() => openCloud(skyId)}>{sky.choose ? 'Choose A Save…' : 'Details…'}</button>}
									{sky?.ctl === 'yesno' && <button type="button" className="gs-btn sm" onClick={() => openCloud(skyId)}>Answer…</button>}
									{sky?.ctl === 'switch' && <Seg label={`Sync the saves with ${STORE[store]}`} value={info!.own === undefined ? 'keep' : info!.own ? 'on' : 'off'} onChange={(v) => void turn(skyId, v === 'keep' ? undefined : v === 'on').then(() => ui.saved())} opts={[{ v: 'keep', l: 'Global default' }, { v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />}
								</L>
								<p className={`gwk-path ${sky?.tone === 'warn' ? 'bad' : ''}`}>{!sky ? '' : info!.ok && isOn(skyId) ? sky.last : sky.text}</p>
							</>
						)}
						<L t="Max backup folder size">
							<Sel label="Max backup folder size" value={rule.cap ?? -1} onChange={(v) => set({ cap: Number(v) < 0 ? undefined : Number(v) })} opts={[{ v: -1, l: 'Global default' }, ...ROOM]} />
						</L>
						<L t="The game saves here" tip="The game’s own folder, not a backup. Copies are made from it, and a restore goes back into it">
							{(found?.places.length ?? 0) > 1 && !guess && <Sel label="Save folder" value={n} opts={found!.places.map((p, i) => ({ v: i, l: placeName(p) }))} onChange={(v) => (setN(Number(v)), setMsg(''), void list(found!.places[Number(v)]))} />}
							{place?.source === 'you' && <button type="button" className="gs-btn sm" disabled={busy} onClick={() => void choose('')}>Find It Again</button>}
							{!found?.shared && <button type="button" className="gs-btn sm" disabled={busy || !found} onClick={() => void pickFolder(`Where does ${title} keep its saves?`, place?.folder ?? '').then((p) => p && choose(p))}>{place && !guess ? 'Wrong Folder?' : 'Choose…'}</button>}
							<button type="button" className="gs-btn sm gs-ic" disabled={!place} aria-label="Open the save folder" data-tip="Open the save folder" onClick={() => openFolder(place!.folder)}><Sym name="external" size={14} /></button>
						</L>
						{place && !guess && <p className="gwk-path"><bdi>{place.folder}</bdi></p>}
					</div>
				</section>
			</div>
		</div>
	);
}
