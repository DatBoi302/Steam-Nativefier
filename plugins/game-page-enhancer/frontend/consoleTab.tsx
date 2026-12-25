import { useEffect, useState } from 'react';
import { pickFailed, pickFolder } from './backupFolder';
import { addConsoleGame, consoleName, type ConsoleGame, isDressing, lacks, lastLook, letShortcutGo, lookForGames, madeByUs, onConsoleGames, removeConsoleGame, setUpShortcut, shortcutLike, takeShortcut, titleOf } from './consoleGames';
import { usePrefTick } from './prefBus';
import { getConsoleFolders, getConsolePrograms, setConsoleFolders, setConsolePrograms } from './prefs';
import { pickFile } from './profileRows';
import { hasRetroAccount } from './retro';
import { useNav, useUi } from './settingsKit';
import { openGamePage } from './windowFront';

/**
 * Settings > Console games: the emulators found on this PC, the games in their folders, and one click to add them. Everything a game
 * needs is set while it is added (consoleGames.ts); a shortcut the user made before gets "Finish setup" for what it lacks.
 */

const same = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

type Work = 'add' | 'fix' | 'remove' | 'use' | 'drop';

function Row({ g, busy, run }: { g: ConsoleGame; busy: boolean; run: (g: ConsoleGame, what: Work) => void }) {
	const k = g.known;
	const mine = madeByUs(g);
	const todo = lacks(g);
	const like = shortcutLike(g);
	const facts = [consoleName(g), !k ? '' : !k.n ? 'No achievements yet' : `${k.n} achievements`, k?.unlike ? 'This copy may not unlock them' : '', g.shortcut ? (todo ? 'In your library, setup not finished' : isDressing(g) ? 'In your library, getting its artwork' : g.linked ? 'In your library, your own shortcut' : 'In your library') : like ? `You already have “${like.name}” in Steam` : ''].filter(Boolean);
	return (
		<div className="gw-sf gwd-row" data-gpe-console={g.shortcut ? (todo ? 'todo' : 'in') : 'new'}>
			<div className="gwd-head">
				<div className="gwd-pic" style={{ width: 52, height: 52 }}>
					{k?.icon && <img alt="" src={k.icon} onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')} />}
				</div>
				<span className="gwd-tx" title={g.file}>
					<b>{titleOf(g)}</b>
					<small>{facts.join(' · ')}</small>
				</span>
				{todo && (
					<button type="button" className="gs-btn pri" disabled={busy} data-tip="Closes the emulator together with the game and adds its achievements. Name and artwork stay." onClick={() => run(g, 'fix')}>
						Finish Setup
					</button>
				)}
				{g.shortcut ? (
					<button type="button" className="gs-btn" onClick={() => openGamePage(g.shortcut!)}>
						Open
					</button>
				) : (
					<>
						{like && (
							<button type="button" className="gs-btn pri" disabled={busy} data-tip="Your shortcut gets the achievements. Its name, artwork and how it starts stay as they are." onClick={() => run(g, 'use')}>
								Use The One I Have
							</button>
						)}
						<button type="button" className="gs-btn" disabled={busy} onClick={() => run(g, 'add')}>
							{like ? 'Add A New One' : 'Add'}
						</button>
					</>
				)}
				{g.linked && (
					<button type="button" className="gs-btn gh" disabled={busy} data-tip="The shortcut stays in Steam, without this game’s achievements." onClick={() => run(g, 'drop')}>
						Unlink
					</button>
				)}
				{mine && (
					<button type="button" className="gs-btn gh" disabled={busy} onClick={() => run(g, 'remove')}>
						Remove
					</button>
				)}
			</div>
		</div>
	);
}

/** The last look at the PC's console games, and a new one when the page opens. */
function useLook(setNote: (s: string) => void) {
	const [, tick] = useState(0);
	const [loading, setLoading] = useState(!lastLook());
	const look = async () => {
		setLoading(true);
		await lookForGames().catch((e: unknown) => setNote('Could not look: ' + String(e)));
		setLoading(false);
	};
	useEffect(() => {
		const off = onConsoleGames(() => tick((n) => n + 1));
		void look();
		return off;
	}, []);
	return { loading, look };
}

export function ConsoleGames() {
	const ui = useUi();
	const nav = useNav();
	usePrefTick();
	const [busy, setBusy] = useState(false);
	const [note, setNote] = useState('');
	const { loading, look } = useLook(setNote);
	const l = lastLook();
	const games = l?.games ?? [];
	const programs = l?.programs ?? [];
	const fresh = games.filter((g) => !g.shortcut);
	const sure = fresh.filter((g) => !shortcutLike(g)); // "Add all" makes no second shortcut of a game that seems to be there
	const checking = hasRetroAccount() && games.some((g) => g.sys && !g.known) && !loading;

	const work = async (items: ConsoleGame[], what: Work) => {
		setBusy(true);
		const failed: string[] = [];
		let n = 0;
		for (const g of items) {
			try {
				if (what === 'add') await addConsoleGame(g);
				else if (what === 'remove') await removeConsoleGame(g);
				else if (what === 'use') await takeShortcut(g, shortcutLike(g)!);
				else if (what === 'drop') await letShortcutGo(g);
				else if (!(await setUpShortcut(g.shortcut!, g))) throw new Error('Steam did not take the start options');
				n++;
				if (items.length > 1) setNote(`Adding… ${n} of ${items.length}`);
			} catch (e) {
				failed.push(titleOf(g));
				console.warn('[GamePageEnhancer] console games: ' + String(e));
			}
		}
		setBusy(false);
		const one = titleOf(items[0]);
		setNote(failed.length ? `That did not work for ${failed.join(', ')}.` : what === 'remove' ? `${one} is no longer in Steam. The game file stays.` : what === 'fix' || what === 'use' ? `${one} is ready.` : what === 'drop' ? `${one} is no longer linked. Your shortcut stays.` : n === 1 ? `${one} is in your library. Its artwork follows in a moment.` : `${n} games are in your library. Their artwork follows one by one.`);
	};
	const run = async (g: ConsoleGame, what: Work) => {
		if (what === 'remove' && !(await ui.ask({ title: 'Remove from Steam?', text: `${titleOf(g)} leaves your Steam library. The game file and its saves stay.`, ok: 'Remove', danger: true }))) return;
		await work([g], what);
	};
	const addAll = async () => {
		if (await ui.ask({ title: `Add ${sure.length} games?`, text: `${sure.length} console games go into your Steam library, with name, artwork and achievements. You can remove them here again.${sure.length < fresh.length ? ` ${fresh.length - sure.length} that you seem to have in Steam already are left for you to choose.` : ''}`, ok: `Add ${sure.length}` })) await work(sure, 'add');
	};
	const said = note || (loading ? 'Looking for your games…' : l && !l.ok ? (l.error ?? 'Could not look for console games.') : !programs.length ? 'No emulator found yet.' : !games.length ? 'No games found in your folders.' : checking ? 'Checking which games these are…' : !hasRetroAccount() ? 'With a free RetroAchievements account they get their official names and achievements.' : `${games.length - fresh.length} of ${games.length} in your library.`);
	return (
		<div className="gwd" data-gpe-consoletab={loading ? 'busy' : 'ready'}>
			<div className="gwd-bar">
				<p className="gwd-msg" role="status">
					{said}
				</p>
				<i className="gs-sp" />
				{!loading && (!games.length || !hasRetroAccount()) && (
					<button type="button" className={`gs-btn ${games.length ? '' : 'pri'}`} onClick={() => nav.go('console.setup')}>
						{games.length ? 'Set It Up' : programs.length ? 'Add A Folder' : 'Choose An Emulator'}
					</button>
				)}
				<button type="button" className="gs-btn" disabled={loading || busy} onClick={() => (setNote(''), void look())}>
					Look Again
				</button>
				{sure.length > 1 && (
					<button type="button" className="gs-btn pri" disabled={busy || loading || checking} onClick={() => void addAll()}>
						Add All {sure.length}
					</button>
				)}
			</div>
			{games.map((g) => (
				<Row key={g.id} g={g} busy={busy} run={(x, w) => void run(x, w)} />
			))}
		</div>
	);
}

/** The emulators and the folders their games are in. Both are found by themselves; this is for what was not. */
export function ConsoleSetup() {
	usePrefTick();
	const [note, setNote] = useState('');
	const { loading, look } = useLook(setNote);
	const programs = lastLook()?.programs ?? [];
	const addFolder = async () => {
		const p = await pickFolder('A folder with console games', getConsoleFolders()[0] ?? programs[0]?.folders[0] ?? '');
		if (!p) return pickFailed ? setNote(pickFailed) : undefined;
		if (!getConsoleFolders().some((f) => same(f, p))) setConsoleFolders([...getConsoleFolders(), p]);
		await look();
	};
	const addProgram = async () => {
		const p = await pickFile('The program of your emulator');
		if (!p) return;
		setConsolePrograms([...getConsolePrograms().filter((x) => !same(x, p)), p]);
		await look();
		if (!lastLook()?.programs.some((x) => same(x.path, p))) {
			setConsolePrograms(getConsolePrograms().filter((x) => !same(x, p)));
			setNote(`${p.replace(/^.*[\\/]/, '')} is not an emulator this plugin knows.`);
		}
	};
	const folders = programs.flatMap((p) => p.folders.map((f) => ({ f, p: p.name, own: false }))).concat(getConsoleFolders().map((f) => ({ f, p: '', own: true })));
	const games = lastLook()?.games.length ?? 0;
	return (
		<div className="gwi" data-gpe-consolesetup={loading ? 'busy' : 'ready'}>
			{programs.map((p) => (
				<div key={p.path} className="gw-sf gwi-card">
					<div className="gwi-top">
						<b>{p.name}</b>
						<span className="gwi-free" title={p.path}>
							{p.path}
						</span>
						{getConsolePrograms().some((x) => same(x, p.path)) && (
							<button type="button" className="gwi-link mut" onClick={() => (setConsolePrograms(getConsolePrograms().filter((x) => !same(x, p.path))), void look())}>
								Remove
							</button>
						)}
					</div>
				</div>
			))}
			{folders.map(({ f, p, own }) => (
				<div key={p + f} className="gw-sf gwi-card">
					<div className="gwi-top">
						<b>{f}</b>
						<span className="gwi-free">{own ? 'Added by you' : `From ${p}’s settings`}</span>
						{own && (
							<button type="button" className="gwi-link mut" onClick={() => (setConsoleFolders(getConsoleFolders().filter((x) => x !== f)), void look())}>
								Remove
							</button>
						)}
					</div>
				</div>
			))}
			<div className="gwi-act">
				<button type="button" className="gs-btn" onClick={() => void addProgram()}>
					Choose An Emulator
				</button>
				<button type="button" className="gs-btn" onClick={() => void addFolder()}>
					Add A Folder
				</button>
			</div>
			<p className="gwi-empty" role="status">
				{note || (loading ? 'Looking…' : !programs.length ? 'No emulator found yet. Choose its program, for example the .exe you start it with.' : `${games} game${games === 1 ? '' : 's'} found. A folder your emulator already knows needs no adding.`)}
			</p>
		</div>
	);
}
