import { useEffect, useState, type ReactNode } from 'react';
import { openFolder } from './backupFolder';
import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { careTitle, copyOf, readInstalls } from './importer';
import { bytesText } from './installPlaces';
import { cancelDownload, downloadOf, downloadWhy, Glyph, onDownloads, pauseDownload, resumeDownload, type Job } from './itchInstall';
import { dlcOf, loadDlc, onDlc, type Dlc, type Owned } from './dlc';
import { toStore } from './dlcBox';
import { dlcNote, DlcPage } from './dlcPage';
import type { GamePage } from './gameWindowOpen';
import { AlsoOn } from './alsoOn';
import { steamWord } from './steamWords';
import { SYMBOLS } from './symbols';
import { when } from './saveCopies';
import { openStorefront } from './storefront';
import { CARE_ICONS, careGame, careState, early, KEEPER, keeper, keepWork, lastWork, lookForUpdates, onCare, pct, running, SHORT, shortVersion, startWork, STORE, updateFor, type CareStore, type Keeper, type Result, type Update, type Work } from './storeUpdates';

/**
 * Three pages of the game window (gameShell.tsx) for a game this plugin installed: is there a newer version, are its files as the store
 * delivered them, which DLC is on this PC. Every state keeps the same height. What it says is worked out by `careView`, apart from the window, so that Run diagnostics
 * can go through all of them.
 */

export type Details = { ok: boolean; title?: string; folder?: string; version?: string; name?: string; size?: number; updatable?: boolean; dlc?: { app: string; title: string; size?: number }[] };
type Act = { label: string; do: 'look' | 'update' | 'repair' | 'verify' | 'pause' | 'resume' | 'cancel' | 'copies' | 'again' | 'page' | 'ask' | 'move' | 'close' | 'stay'; main?: boolean };
export type View = { icon: keyof typeof CARE_ICONS; tone?: 'ok' | 'warn' | 'spin'; head: string; text: string; acts: Act[]; pct?: number };
export type CareInput = { store: CareStore; title: string; d?: Details; job?: Job; update?: Update; last?: Result; fresh?: boolean; blocked?: Work; looking?: boolean; at?: number; missed?: string };

const files = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'file' : 'files'}`;
const low = (s: string) => s.replace(/^(Today|Yesterday)/, (m) => m.toLowerCase());
/** Where the helper put the copies ("… Your version is in D:\…"). */
export const copiesIn = (note?: string) => /Your version is in (.+)$/.exec(note ?? '')?.[1];
const copiesText = (note?: string) => {
	const n = Number(/^(\d+) changed/.exec(note ?? '')?.[1] ?? 0);
	return n ? `Your version of ${n === 1 ? '1 changed file' : `${n} changed files`} was copied first.` : '';
};
const NAME: Record<Work, string> = { update: 'Update', verify: 'Check', repair: 'Repair', add: 'Adding the DLC', remove: 'Removing the DLC' };

export function careView(i: CareInput): View {
	const { update: u, last, store, title } = i;
	let j = i.job;
	const s = SHORT[store];
	const to = shortVersion(u?.offer);
	if (j) {
		if (breaks.halfstart) j = { ...j, begun: false };
		const what = (j.work ?? 'update') as Work;
		const p = pct(j);
		const stop: Act = { label: what === 'verify' ? 'Stop' : 'Cancel', do: 'cancel' };
		const doing = what === 'update' ? `Updating${to && store !== 'itch' ? ` to version ${to}` : ''}` : what === 'repair' ? 'Repairing' : what === 'add' ? `Adding ${last?.dlc ?? 'the DLC'}` : what === 'remove' ? `Removing ${last?.dlc ?? 'the DLC'}` : 'Checking files';
		if (what === 'remove' && (j.state === 'removing' || j.state === 'downloading')) return { icon: 'sync', tone: 'spin', head: doing, text: 'Only its own files are taken away. The game stays as it is.', acts: [], pct: p };
		if (j.state === 'removing') return { icon: 'sync', tone: 'spin', head: 'Stopping…', text: 'What was downloaded for it is taken away again.', acts: [] };
		if (j.state === 'queued') return { icon: 'pause', head: `${doing}: waiting`, text: 'It starts when the download before it is done.', acts: [{ label: 'Start now', do: 'resume' }, ...(j.begun ? [] : [stop])], pct: p };
		if (j.state === 'paused')
			return {
				icon: 'pause',
				tone: 'warn',
				head: `${NAME[what]} paused${j.total ? ` at ${p}%` : ''}`,
				text: downloadWhy(j) || (j.begun ? 'The game is half old and half new now, so it cannot start until this is finished.' : 'Nothing of the game has been changed yet.'),
				acts: [...(j.begun ? [] : [stop]), { label: 'Resume', do: 'resume', main: true }],
				pct: p,
			};
		if (what === 'verify') return { icon: 'sync', tone: 'spin', head: `Checking files${j.total ? `, ${p}%` : '…'}`, text: 'This only reads. Nothing is downloaded or changed.', acts: [stop], pct: p };
		if (j.state === 'installing') return { icon: 'sync', tone: 'spin', head: doing, text: `${s}'s installer is at work. Windows may ask for your permission.`, acts: [], pct: 100 };
		if (j.state === 'unpacking') return { icon: 'sync', tone: 'spin', head: doing, text: 'Your saves and changed files are moving over. This part cannot be paused.', acts: [], pct: 100 };
		if (j.state === 'verifying') return { icon: 'sync', tone: 'spin', head: doing, text: 'Looking for files you changed, to copy them first.', acts: j.begun ? [] : [stop], pct: p };
		return { icon: 'down', head: doing, text: j.total ? `${bytesText(j.done)} of ${bytesText(j.total)}. The game can start again when it is done.` : 'Getting ready…', acts: what === 'remove' ? [] : [{ label: j.state === 'pausing' ? 'Pausing…' : 'Pause', do: 'pause' }], pct: p };
	}
	if (i.d && !i.d.ok) return { icon: 'warn', tone: 'warn', head: 'Its files are not where they were', text: 'The folder is gone, or its drive is not connected.', acts: [{ label: 'Look for updates', do: 'look' }] };
	if (i.blocked) return { icon: 'warn', tone: 'warn', head: `${title} is running`, text: `Close it first, then press ${i.blocked === 'verify' ? 'Check files' : i.blocked === 'repair' ? 'Repair' : 'Update'} again.`, acts: i.blocked === 'update' || i.blocked === 'repair' ? [{ label: i.blocked === 'repair' ? 'Repair' : 'Update', do: i.blocked, main: true }] : [] };
	const ready = u && { label: 'Update', do: 'update' as const, main: true };
	const look: Act = { label: 'Look for updates', do: 'look' };
	const bad = last?.work === 'verify' && last.state === 'done' && last.found ? last.found : undefined;
	// what was done while the window is open; of an earlier time only damage that is still there
	if (last && last.state !== 'running' && (i.fresh || (!u && bad && bad[0] + bad[1] > 0))) {
		if (last.state === 'error') return { icon: 'warn', tone: 'warn', head: `${NAME[last.work]} did not work`, text: last.error ?? '', acts: last.work === 'add' || last.work === 'remove' ? [] : [{ label: 'Try again', do: last.work }] };
		if (bad && bad[0] + bad[1] > 0) {
			const [d, m] = bad;
			return {
				icon: 'warn',
				tone: 'warn',
				head: [d ? `${files(d)} ${d === 1 ? 'is' : 'are'} different` : '', m ? `${d ? m.toLocaleString() : files(m)} ${m === 1 ? 'is' : 'are'} missing` : ''].filter(Boolean).join(', '),
				text: d ? `Damaged, or changed by you or a mod. Repair copies ${d === 1 ? 'it' : `the ${d.toLocaleString()}`} first, then brings the original${d + m === 1 ? '' : 's'} back.` : `Repair downloads ${m === 1 ? 'it' : 'them'} again.`,
				acts: [...(i.fresh ? [] : [{ ...look, label: 'Look Again' }]), { label: 'Repair', do: 'repair', main: true }],
			};
		}
		const copies: Act[] = copiesIn(last.note) ? [{ label: 'Show my copies', do: 'copies' }] : [];
		if (bad) return { icon: 'ok', tone: 'ok', head: `All ${files(bad[2])} are fine`, text: `Exactly as ${s} delivered them. Checked ${low(when(last.at))}.`, acts: [ready || look] };
		if (last.work === 'repair') return { icon: 'ok', tone: 'ok', head: last.back ? `Repaired: ${files(last.back)} ${last.back === 1 ? 'is' : 'are'} back` : 'Repaired', text: copiesText(last.note) || `Every file is as ${s} delivered it.`, acts: copies.length ? copies : [ready || look] };
		if (last.work === 'update' && !u) return { icon: 'ok', tone: 'ok', head: shortVersion(last.offer) && store !== 'itch' ? `Updated to version ${shortVersion(last.offer)}` : 'Updated', text: copiesText(last.note) || 'Your saves and settings are as they were.', acts: copies.length ? copies : [look] };
		if (last.work === 'add' || last.work === 'remove') return { icon: 'ok', tone: 'ok', head: `${last.dlc ?? 'The DLC'} is ${last.work === 'add' ? 'added' : 'removed'}`, text: copiesText(last.note) || (last.work === 'add' ? 'The game finds it at its next start.' : 'You still own it, and can add it again here.'), acts: copies.length ? copies : [ready || look] };
	}
	if (u && ready) {
		const mb = u.size ? `${bytesText(u.size)}. ` : '';
		return {
			icon: 'down',
			head: store !== 'itch' && to ? `Version ${to} is ready` : !u.offer && u.dlc ? 'New files for its DLC are ready' : 'A new version is ready',
			text: store === 'epic' ? 'Only what changed is downloaded. You can keep playing this one until you want it.' : store === 'itch' ? `${mb}Your saves and changed settings move over to it.` : `${mb}GOG's own installer does this, and Windows asks for your permission once.`,
			acts: [ready],
		};
	}
	if (i.d && !i.d.updatable) return { icon: 'warn', head: 'It cannot be updated from here yet', text: 'It was installed before this was possible. Uninstall it and install it again once; saves stay.', acts: [] };
	if (i.looking) return { icon: 'sync', tone: 'spin', head: 'Looking for a newer version…', text: `Asking ${s}.`, acts: [] };
	if (i.missed) return { icon: 'warn', tone: 'warn', head: `${s} could not be asked`, text: i.missed === 'signedOut' ? `Sign in to ${s} in Settings > Stores, then look again.` : 'It gave no answer. Your game is not affected.', acts: [look] };
	if (!i.at) return { icon: 'sync', head: 'Not looked for updates yet', text: `Ask ${s} if there is a newer version.`, acts: [{ ...look, main: true }] };
	return { icon: 'ok', tone: 'ok', head: 'Up To Date', text: `Checked ${low(when(i.at))}.`, acts: [look] };
}

/** "Civilization VI : Rise and Fall" in the window of Sid Meier's Civilization VI is "Rise and Fall". */
export function dlcName(dlc: string, game: string): string {
	const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	const own = plain(game);
	const m = /^(.+?)\s*(?::|\s[-–])\s*(\S.*)$/.exec(dlc);
	if (m && own && plain(m[1]) && ` ${own} `.includes(` ${plain(m[1])} `)) return m[2];
	const rest = dlc.toLowerCase().startsWith(game.toLowerCase() + ' ') ? dlc.slice(game.length).replace(/^[\s:–-]+/, '') : '';
	return rest || dlc;
}

const ICON = { shield: 'M12 3l7.500 2.800v5.400c0 4.600-3.100 8-7.500 9.800-4.400-1.800-7.500-5.200-7.500-9.800V5.800zM8.800 12l2.300 2.300 4.200-4.400' };
/** A game that is on this PC but was not installed from here: who looks after it, and how to change that. */
export function otherView(by: Exclude<Keeper, 'here'>, store: CareStore, page: boolean, old = false): View {
	if (by !== 'hand') return { icon: 'sync', head: `${KEEPER[by].replace(' it', '')} this game`, text: by === 'epic' ? 'So its updates, repairs and DLC come from there, and it starts through it.' : 'It was installed there, so updates, repairs and DLC come from there too.', acts: by === 'epic' ? [{ label: 'Move It Here', do: 'ask' }] : [] };
	return { icon: 'down', head: 'You update this game yourself', text: old ? 'It was installed before updates were tracked. Reinstall it to get them here.' : `It was not installed from here. New versions are on its ${SHORT[store]} page.`, acts: page ? [{ label: `Open ${SHORT[store]} page`, do: 'page', main: true }] : [] };
}
/** Moving an Epic game between Epic's launcher and here (backend epic_move.lua): what the window says at each step. */
export type Move = { to: 'epic' | 'here'; at: 'ask' | 'open' | 'tool' | 'busy' | 'done' | 'error'; error?: string };
export function moveView(m: Move, title: string): View {
	const there = m.to === 'epic';
	const no: Act = { label: 'Not Now', do: 'stay' };
	if (m.at === 'ask') return { icon: 'sync', head: there ? 'Move it to Epic’s launcher?' : 'Move it here?', text: there ? 'Updates and Play go through it then, without Steam’s overlay.' : 'Nothing is downloaded again, and you can move it back.', acts: [no, { label: 'Move', do: 'move', main: true }] };
	if (m.at === 'open') return { icon: 'warn', tone: 'warn', head: 'Epic’s launcher is open', text: 'It has to be closed for this. A download in it goes on when you open it again.', acts: [no, { label: 'Close It', do: 'close', main: true }] };
	if (m.at === 'tool') return { icon: 'down', tone: 'spin', head: 'Getting Epic’s tool…', text: 'legendary, the small program that looks after Epic games here. Only once.', acts: [] };
	if (m.at === 'busy') return { icon: 'sync', tone: 'spin', head: there ? 'Moving it to Epic’s launcher…' : 'Moving it here…', text: 'Its files stay where they are.', acts: [] };
	if (m.at === 'done') return { icon: 'ok', tone: 'ok', head: there ? 'Epic’s launcher has it now' : 'It is looked after here now', text: there ? 'It shows up there the next time the launcher starts.' : 'Its updates, repairs and DLC are in this window.', acts: [{ label: 'OK', do: 'stay' }] };
	const e = m.error ?? '';
	const why: Record<string, string> = { stillOpen: 'Exit Epic’s launcher yourself (its icon by the clock), then try again.', signedOut: 'Sign in to Epic in Settings > Stores first.', offline: 'Epic did not answer. Try again later.', busy: 'Something is already being done with an Epic game.', running: `Close ${title} first.` };
	return { icon: 'warn', tone: 'warn', head: 'It was not moved', text: why[e] ?? (e ? `${e[0].toUpperCase()}${e.slice(1)}.` : 'Nothing was changed.'), acts: [no, { label: 'Try Again', do: 'move' }] };
}
type Row = [icon: string, head: string, text: string];
const MOVE: Row[] = [
	[CARE_ICONS.sync, 'What changes', 'Updates, repairs, DLC and starting it are done from here, with Steam’s overlay and recording.'],
	[ICON.shield, 'What stays', 'Every file and every save. Syncing the saves is up to Cloud Saves here then.'],
	[CARE_ICONS.down, 'And back again', 'This window moves it back to Epic’s launcher whenever you like.'],
];
const CHANGE: Row[] = [
	[CARE_ICONS.down, 'Installed from here', 'Epic, GOG, itch.io and Xbox games that Steam Nativefier installs are updated right here.'],
	[ICON.shield, 'Copy your saves', 'Make a copy on the Saves page first, so nothing gets lost.'],
	[CARE_ICONS.sync, 'Change over', 'Uninstall this copy, then install the game from Settings > Games > Add Games.'],
];

const WHY: Record<CareStore, Row[]> = {
	epic: [
		[CARE_ICONS.down, 'Only what changed', 'Files that stayed the same are not downloaded again.'],
		[ICON.shield, 'Your saves stay', 'An update leaves them alone.'],
		[SYMBOLS.folder, 'Your changes stay', 'A file you changed is copied before anything replaces it.'],
	],
	xbox: [
		[CARE_ICONS.down, 'Windows does it', 'Windows also updates Xbox games by itself. Here you can ask for it now.'],
		[ICON.shield, 'Your saves stay', 'An update leaves them alone. Uninstalling copies them first.'],
		[CARE_ICONS.warn, 'Repairs', 'Checking and repairing is in Windows: Settings > Apps > the game > Advanced options.'],
	],
	itch: [
		[CARE_ICONS.down, 'Old one until ready', 'The new version is downloaded next to the old one, which stays until all of it is there.'],
		[ICON.shield, 'Your files stay', 'Saves, settings and mods move over. A file the update replaces is copied first.'],
		[CARE_ICONS.warn, 'No list to check', 'itch.io gives no list of files, so they cannot be checked or repaired here.'],
	],
	gog: [
		[CARE_ICONS.down, 'GOG’s own update', 'Its installer is downloaded, checked, and updates the game where it is.'],
		[ICON.shield, 'Your files stay', 'Saves, settings and mods are left alone. A file the update replaces is copied first.'],
		[CARE_ICONS.sync, 'Check and repair', 'Every file is compared with GOG’s list. Only damaged ones are downloaded again.'],
	],
};

/** Diagnostics and tests: a pretended state instead of the real one. */
export type Pretend = Omit<CareInput, 'title'> & { move?: Move; by?: Exclude<Keeper, 'here'>;  dlc?: Dlc[] };
export function GameFiles({ appid, pretend, page }: { appid: number; pretend?: Pretend; page: GamePage }) {
	const game = pretend ? { store: pretend.store, game: 'pretend' } : careGame(appid);
	const copy = pretend ? undefined : copyOf(appid);
	const who = pretend ? pretend.by : keeper(appid);
	const other = who === 'here' ? undefined : who;
	const store = game?.store ?? copy?.store ?? 'epic';
	const [d, setD] = useState<Details | undefined>(pretend?.d);
	const owned: Owned | undefined = pretend ? (pretend.dlc ? { list: pretend.dlc, at: 1 } : undefined) : dlcOf(appid);
	const [blocked, setBlocked] = useState<Work | undefined>();
	const [bad, setBad] = useState('');
	const [move, setMove] = useState<Move | undefined>(pretend?.move);
	const [epicApp, setEpicApp] = useState(!!pretend);
	const [opened] = useState(() => Math.floor(Date.now() / 1000));
	const [news] = useState(() => (pretend ? undefined : lastWork(appid))); // what went wrong while the window was closed is told once
	const [round, setRound] = useState(0);
	const [, tick] = useState(0);
	const job = pretend ? pretend.job : downloadOf(appid);
	const working = !!job;
	useEffect(() => {
		const f = (): void => tick((n) => n + 1);
		const a = onDownloads(f);
		const b = onCare(f);
		const c = onDlc(f);
		if (!pretend) void loadDlc(appid);
		return () => (a(), b(), c());
	}, []);
	useEffect(() => {
		if (news?.state === 'error' && !news.seen) keepWork(appid, { ...news, seen: true });
	}, []);
	useEffect(() => {
		if (pretend || !game) return undefined;
		let on = true;
		void backend
			.care_details(appid >>> 0, game.store, game.game)
			.then((r) => on && setD(asJson<Details>(r) ?? { ok: false }))
			.catch(() => on && setD({ ok: false }));
		return () => void (on = false);
	}, [appid, working, round]);
	useEffect(() => {
		if (!pretend && store === 'epic') void backend.epic_move_state().then((r) => setEpicApp(!!asJson<{ launcher?: boolean }>(r)?.launcher)).catch(() => undefined);
	}, [store]);
	const go = async (to: Move['to'], close: boolean): Promise<void> => {
		const end = (error?: string): void => setMove(error === 'open' ? { to, at: 'open' } : { to, at: error ? 'error' : 'done', error });
		const later = () => new Promise((r) => setTimeout(r, 700));
		if (running(appid)) return end('running');
		setMove({ to, at: 'busy' });
		try {
			const app = game?.game ?? copy?.app ?? '';
			let r = asJson<{ ok: boolean; error?: string }>(await backend.epic_move_start(app, to, close));
			if (r?.error === 'notDownloaded') {
				setMove({ to, at: 'tool' });
				await backend.epic_module_get();
				for (let n = 0; n < 170; n++) {
					await later();
					if (asJson<{ present?: boolean }>(await backend.epic_module())?.present) break;
				}
				setMove({ to, at: 'busy' });
				r = asJson<{ ok: boolean; error?: string }>(await backend.epic_move_start(app, to, close));
				if (r?.error === 'notDownloaded') return end('legendary could not be downloaded');
			}
			if (!r?.ok) return end(r?.error ?? 'offline');
			for (;;) {
				await later();
				const s = asJson<{ done?: boolean; error?: string }>(await backend.epic_move_step());
				if (!s?.done) continue;
				if (!s.error) await readInstalls();
				setRound((n) => n + 1);
				return end(s.error);
			}
		} catch {
			end('offline');
		}
	};

	const title = d?.title ?? careTitle(appid) ?? 'This game';
	const c = careState();
	const last = pretend ? pretend.last : lastWork(appid);
	const v = move && !job ? moveView(move, title) : other ? otherView(other, store, !!(copy?.page || pretend), !pretend && early(appid)) : careView({
		...(pretend ?? { store, d, job, update: updateFor(appid), last, fresh: !!last && (last.at >= opened || (news?.state === 'error' && !news.seen && last.at === news.at)), looking: c.looking, at: c.at, missed: c.missed?.find((m) => m.store === store)?.why }),
		title,
		blocked: pretend?.blocked ?? (blocked && running(appid) ? blocked : undefined),
	});
	const dlc = !other && owned?.list.length ? owned : undefined;
	const hurt = last?.work === 'verify' && last.state === 'done' && !!last.found && last.found[0] + last.found[1] > 0;
	/** The page Installed Files tells of the work on them, else where they are. */
	const busy = !!(job || move || bad || (blocked && running(appid)) || pretend?.blocked || hurt || (d && !d.ok) || (last && last.at >= opened && last.state !== 'running'));

	const start = async (w: Work): Promise<void> => {
		setBad('');
		setBlocked(running(appid) ? w : undefined);
		if (running(appid)) return;
		setBad((await startWork(appid, w)) ?? '');
	};
	const act = (a: Act['do']): void => {
		if (a === 'ask') return setMove({ to: other ? 'here' : 'epic', at: 'ask' });
		if (a === 'stay') return setMove(undefined);
		if (pretend) return;
		setBad('');
		setBlocked(undefined);
		if ((a === 'move' || a === 'close') && move) return void go(move.to, a === 'close');
		if (a === 'page') return void openStorefront(store, copy?.page);
		if (a === 'look') return setRound((n) => n + 1), void loadDlc(appid, true), void lookForUpdates(true);
		if (a === 'pause') return void pauseDownload(appid);
		if (a === 'resume') return void resumeDownload(appid);
		if (a === 'cancel') return void cancelDownload(appid);
		if (a === 'copies') return openFolder(copiesIn(last?.note) ?? '');
		if (a !== 'again' && a !== 'move' && a !== 'close') void start(a);
	};
	const buttons = (list: Act[]) =>
		list.map((a) =>
			a.do === 'look' ? (
				<button key="look" type="button" className="gi-x gf-look" title="Look for updates" aria-label="Look for updates" onClick={() => act('look')}>
					<Glyph d={SYMBOLS.refresh} />
				</button>
			) : (
				<button key={a.label} type="button" className={`gi-b ${a.main ? 'pri' : ''}`} disabled={a.label === 'Pausing…'} onClick={() => act(a.do)}>
					{a.label}
				</button>
			),
		);
	const status = (x: Omit<View, 'icon'> & { d: string }, acts: ReactNode) => (
		<div className={`gf-st ${x.tone ? `is-${x.tone}` : ''}`} role="status">
			<i className="gf-ic">
				<Glyph d={x.d} cls={x.tone ? `gf-${x.tone}` : ''} />
			</i>
			<h2 title={x.head}>{x.head}</h2>
			<p title={x.text}>{x.text}</p>
			<div className="gf-act">{acts}</div>
			<div className={`gf-bar ${x.pct === undefined ? 'no' : ''}`}>
				<i style={{ transform: `scaleX(${(x.pct ?? 0) / 100})` }} />
			</div>
		</div>
	);
	const now = status({ ...v, d: CARE_ICONS[v.icon], text: bad || v.text }, buttons(v.acts));
	if (page === 'dlc' && dlc)
		return (
			<div className="gwn-in gf">
				<div className="gk-hd">
					<h1>DLC</h1>
				</div>
				<div className="gi-body">
					<DlcPage appid={appid} owned={dlc} job={job} locked={working && !!job?.work && job.work !== 'add' && job.work !== 'remove' || !d?.ok || (!!move && move.at !== 'done')} name={(s) => dlcName(s, title)} toStore={() => pretend || toStore(appid)} pretend={!!pretend} />
				</div>
				<div className="gk-ft">
					<div>
						<small>{job ? v.head : dlcNote(appid, dlc, SHORT[store])}</small>
					</div>
					{job && buttons(v.acts)}
				</div>
			</div>
		);
	if (page === 'files') {
		const folder = d?.folder ?? copy?.folder ?? '';
		const listed = store !== 'itch' && store !== 'xbox';
		return (
			<div className="gwn-in gf">
				<div className="gk-hd">
					<h1>{steamWord('Installed Files')}</h1>
				</div>
				<div className="gi-body">
					{busy
						? now
						: status(
								{ d: SYMBOLS.folder, head: d?.size ? bytesText(d.size) : 'On this PC', text: folder, acts: [] },
								<button type="button" className="gi-b" disabled={!folder} onClick={() => openFolder(folder)}>
									Open Folder
								</button>,
							)}
					<div className="gf-rows">
						<div>
							<span>
								<b>Check the files</b>
								<small>{other ? `Only for games installed from here.` : listed ? `Compares every file with what ${SHORT[store]} delivered.` : `${SHORT[store]} gives no list of files to check against.`}</small>
							</span>
							<button type="button" className="gi-b" disabled={!listed || !!other || working || !d?.ok || !!move} onClick={() => void start('verify')}>
								Check Files
							</button>
						</div>
						{store === 'epic' && epicApp && (other === 'epic' || !other) && (
							<div>
								<span>
									<b>{other ? 'Look after it here' : 'Hand it to Epic’s launcher'}</b>
									<small>{other ? 'Updates, repairs and DLC are done from here then.' : 'Updates and Play go through it then. Nothing is downloaded again.'}</small>
								</span>
								<button type="button" className="gi-b" disabled={working || (!other && !d?.ok) || !!move} onClick={() => act('ask')}>
									Move
								</button>
							</div>
						)}
					</div>
				</div>
			</div>
		);
	}
	const facts = [
		['Store', STORE[store]],
		['Version', store === 'itch' ? d?.name : d?.version],
	].filter((x) => x[1]);
	return (
		<div className="gwn-in gf">
			<div className="gk-hd">
				<h1>Updates</h1>
			</div>
			<div className="gi-body">
				{now}
				<div className="gf-box">
					<h2>{other === 'epic' ? 'If you move it here' : other ? 'Updating it from here' : 'What an update does'}</h2>
					<div className="gf-why">
						{(other === 'epic' ? MOVE : other || breaks.epiccards ? CHANGE : WHY[store]).map(([icon, head, text]) => (
							<div key={head}>
								<i className="gf-ic">
									<Glyph d={icon} />
								</i>
								<b>{head}</b>
								<span>{text}</span>
							</div>
						))}
					</div>
				</div>
				<dl className="gf-facts">
					{facts.map(([k, x]) => (
						<div key={k}>
							<dt>{k}</dt>
							<dd title={x}>{x}</dd>
						</div>
					))}
					{!pretend && <AlsoOn appid={appid} store={store} />}
				</dl>
			</div>
		</div>
	);
}

/** Diagnostics and the console: the words of every state. */
(globalThis as any).__gpeFiles = { view: careView, other: otherView, move: moveView };

export const GF_CSS = `
.gf-ic { display: grid; place-items: center; width: 40px; height: 40px; flex: none; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: color-mix(in srgb, currentColor 14%, transparent); } .gf-ic svg { width: 22px; height: 22px; }
.is-ok { --gf-t: #7cc576; } .is-warn { --gf-t: #e5b567; } .gf-st .gf-ic { grid-row: 1 / 3; align-self: center; width: 48px; height: 48px; border-radius: 50%; color: var(--gf-t, var(--gi-mut)); }
.gf-st { position: relative; display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; gap: 2px 16px; align-content: center; align-items: center; height: 128px; padding: 14px 18px; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: linear-gradient(90deg, color-mix(in srgb, var(--gf-t, transparent) 10%, transparent), transparent 55%), var(--gk-card); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gf-t, transparent) 24%, var(--gi-line)); }
.gf-ok { color: var(--gpe-good, #7cc576); } .gf-warn { color: var(--gpe-warn, #e5b567); } .gf-spin { color: var(--gi-mut); animation: gf-turn 1.100s linear infinite; }
.gf-st h2 { margin: 0; overflow: hidden; font-size: 18px; line-height: 1.35; font-weight: 600; font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
.gf-st p { grid-column: 2; margin: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; max-height: 40px; color: var(--gi-mut); font-size: 14px; line-height: 20px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.gf-act { display: flex; grid-area: 1 / 3 / 3 / 4; gap: 8px; } .gf-act .gi-b { min-width: 104px; height: 40px; font-weight: 600; }
.gf-bar { position: absolute; left: 18px; right: 18px; bottom: 12px; height: 4px; overflow: hidden; border-radius: 4px; background: var(--gi-line); } .gf-bar.no { visibility: hidden; }
.gf-bar i { display: block; height: 100%; border-radius: 4px; background: var(--gi-acc); transform-origin: 0 0; transition: transform .4s linear; }
.gf-look { width: 40px; height: 40px; background: var(--gi-btn, var(--gi-soft)); color: var(--gi-btn-fg, var(--gi-fg)); } .gf-look svg { width: 20px; height: 20px; transition: transform .5s cubic-bezier(.3,.8,.3,1); } .gf-look:hover svg { transform: rotate(180deg); }
.gf-box { flex: none; } .gf-box h2 { margin: 6px 0 12px; font-size: 16px; font-weight: 600; }
.gf-why { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; } .gf-why > div { display: flex; flex-direction: column; align-items: center; min-width: 0; min-height: 176px; padding: 20px 16px 16px; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: var(--gk-card); box-shadow: inset 0 0 0 1px var(--gi-line); text-align: center; }
.gf-why .gf-ic { width: 44px; height: 44px; border-radius: 50%; color: var(--gi-acc); } .gf-why b { margin-top: 12px; font-size: 16px; font-weight: 600; text-wrap: balance; } .gf-why span { margin-top: 6px; color: var(--gi-mut); font-size: 13px; line-height: 1.45; text-wrap: balance; }
.gf-facts { display: flex; flex: none; gap: 28px; min-height: 40px; margin: 4px 0 20px; font-size: 13px; line-height: 20px; } .gf-facts > div { min-width: 0; } .gf-facts dt { color: var(--gi-mut); } .gf-facts dd { display: flex; gap: 12px; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gf-facts button { display: flex; align-items: center; gap: 6px; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; } .gf-facts button:hover { text-decoration: underline; text-underline-offset: 2px; } .gf-facts button img { width: 14px; height: 14px; padding: 2px; box-sizing: content-box; border-radius: 3px; }
.gf-rows { display: flex; flex-direction: column; flex: none; gap: 8px; } .gf-rows > div { display: flex; align-items: center; gap: 16px; min-height: 76px; padding: 12px 18px; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: var(--gk-card); box-shadow: inset 0 0 0 1px var(--gi-line); }
.gf-rows span { flex: 1; min-width: 0; } .gf-rows b { display: block; font-size: 16px; font-weight: 600; } .gf-rows small { display: block; margin-top: 3px; color: var(--gi-mut); font-size: 13px; line-height: 1.4; text-wrap: pretty; } .gf-rows .gi-b { flex: none; min-width: 112px; height: 40px; font-weight: 600; }
.gf button:focus-visible { outline: 2px solid var(--gi-fg, #fff); outline-offset: 2px; }
@keyframes gf-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .gf-spin { animation: none; } .gf-bar i, .gf-look svg { transition: none; } }
`;
