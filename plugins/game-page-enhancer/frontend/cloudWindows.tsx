import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import {
	CLOUD_ICONS, cloudWhy, known, onCloud, setAskWindow, setCloudWindow, STORE, syncNow, turn,
	type Answer, type Info, type Known, type Pick, type Side,
} from './cloudSaves';
import { getLibraryDocument } from './dom';
import { cloudStoreOf, careTitle, toast } from './importer';
import { closeItchInstall, Glyph, openCard, XGlyph } from './itchInstall';
import { GK_CSS, ICON, openSaveCopies, when } from './saveCopies';

/**
 * The two windows of the cloud saves: "Which save?" (two saves that differ, nothing is preselected and the tags only state facts) and "Cloud saves"
 * (one game: on or off, the last sync). The words come from plain functions, so the diagnostics can go through every state.
 */
type Store = 'epic' | 'gog';

/** One decimal below 100: the difference between two saves is often small. */
const sizeText = (n: number): string => {
	const [x, unit] = n >= 1 << 30 ? [n / (1 << 30), 'GB'] : n >= 1 << 20 ? [n / (1 << 20), 'MB'] : [n / 1024, 'KB'];
	return `${x === 0 ? 0 : x < 100 ? Math.max(0.1, x).toFixed(1).replace(/\.0$/, '') : Math.round(x)} ${unit}`;
};
export type SideView = { when: string; newer: boolean; size: string; larger: boolean; files: string; tag: string };
export type AskView = { head: string; text: string; here: SideView; cloud: SideView };

export function askView(title: string, store: Store, a: Answer): AskView {
	const s = STORE[store];
	const words: Record<string, [string, string]> = {
		both: ['Which save do you want to use?', `${title} was played on this PC and somewhere else since the last sync.`],
		first: ['Which save do you want to use?', `This is the first sync of ${title} here, and both places already have a save.`],
		split: ['Which save do you want to use?', `One part of the save of ${title} is newer here, another part is newer in the cloud.`],
		hidden: ['Another PC saved at the same time', `${s} now has two saves of ${title}. The one from the other PC was not on this PC yet.`],
		unfinished: ['The cloud’s save is not complete', `Another PC stopped while it was sending. ${s} only has part of that save, so nothing was replaced here.`],
		damagedHere: ['This PC’s save looks damaged', 'It lost most of its files since the last sync, so nothing was sent. The cloud still has the save from before.'],
		damagedCloud: ['The cloud’s save looks damaged', 'It lost most of its files since the last sync, so nothing was replaced. This PC still has the save from before.'],
		moved: ['The saves just changed. Please look again', 'There is a newer save since this window opened. Nothing was replaced.'],
	};
	const [head, text] = words[a.moved ? 'moved' : (a.reason ?? 'both')] ?? words.both;
	const none: Side = { files: 0, size: 0 };
	const h = a.here ?? none;
	const c = a.cloud ?? none;
	const side = (x: Side, y: Side, tag: string): SideView => ({
		when: !x.files ? 'No save' : x.at ? when(x.at) : 'No date',
		newer: !!x.files && !!x.at && !!y.at && Math.floor(x.at / 60) > Math.floor(y.at / 60),
		size: sizeText(x.size),
		larger: x.size > y.size && sizeText(x.size) !== sizeText(y.size),
		files: String(x.files),
		tag: !x.size ? (x.files ? 'Empty' : '') : tag,
	});
	return {
		head,
		text,
		here: side(h, c, a.reason === 'damagedHere' ? 'Almost empty' : ''),
		cloud: side(c, h, a.reason === 'damagedCloud' ? 'Almost empty' : a.reason === 'unfinished' ? 'Not complete' : ''),
	};
}

type WhichProps = { title: string; store: Store; first: Answer; play: boolean; bad?: string; pick: (p: Pick, a: Answer) => Promise<{ next?: Answer; bad?: string } | undefined>; leave: () => void; shown?: () => void; closed?: () => void };

function Which({ title, store, first, play, bad: bad0, pick, leave, shown, closed }: WhichProps) {
	const [a, setA] = useState(first);
	const [bad, setBad] = useState(bad0 ?? '');
	const [busy, setBusy] = useState<Pick | undefined>();
	useEffect(() => {
		shown?.();
		return closed;
	}, []);
	const v = askView(title, store, a);
	const take = async (p: Pick): Promise<void> => {
		setBusy(p);
		setBad('');
		const r = await pick(p, a);
		if (!r) return; // done: the window is gone, or the game starts
		if (r.next) setA(r.next);
		setBad(r.bad ?? '');
		setBusy(undefined);
	};
	const side = (p: Pick, name: string, s: SideView, button: string) => (
		<section className="gk-side cw-side" aria-label={name}>
			<header>
				<Glyph d={p === 'here' ? ICON.pc : CLOUD_ICONS.cloud} />
				<b>{name}</b>
				{s.tag && <i className="gk-tag warn">{s.tag}</i>}
			</header>
			<div className="cw-l">
				<strong>{s.when}</strong>
				{s.newer && <i className="gk-tag">Newer</i>}
			</div>
			<dl>
				<dt>Size</dt>
				<dd>
					{s.size}
					{s.larger && <i className="gk-tag">Larger</i>}
				</dd>
				<dt>Files</dt>
				<dd>{s.files}</dd>
			</dl>
			<button type="button" className="gi-b pri" disabled={!!busy || s.when === 'No save' || s.tag === 'Empty'} onClick={() => void take(p)}>
				{busy === p ? 'Working…' : button}
			</button>
		</section>
	);
	return (
		<div className="gi gk cw" role="dialog" aria-label={v.head}>
			<div className="gk-hd">
				<h1>{v.head}</h1>
				<p>{v.text}</p>
				<button type="button" className="gi-x gpe-x" aria-label="Close" onClick={() => closeItchInstall()}>
					<XGlyph />
				</button>
			</div>
			<div className="gi-body">
				<div className="gk-two">
					{side('here', 'This PC', v.here, 'Use this PC’s save')}
					{side('cloud', `${STORE[store]} cloud`, v.cloud, 'Use the cloud save')}
				</div>
				<div className={`gk-safe ${bad ? 'cw-bad' : ''}`} role="status">
					<Glyph d={bad ? CLOUD_ICONS.warn : ICON.safe} />
					<span>{bad || 'Nothing gets lost. The save you don’t pick is copied and checked first, and stays under Earlier saves.'}</span>
				</div>
			</div>
			<div className="gk-ft">
				<div>
					<small>The whole save is switched, all slots together.</small>
				</div>
				<button type="button" className="gi-b" disabled={!!busy} onClick={leave}>
					{play ? 'Play Without Syncing' : 'Decide Later'}
				</button>
			</div>
		</div>
	);
}

// ---- one game -----------------------------------------------------------------------------------------------------------------------------

export type MenuView = {
	sub: string;
	head: string;
	text: string;
	ctl: 'switch' | 'yesno' | 'none';
	last: string;
	tone?: 'ok' | 'warn' | 'busy';
	choose: boolean;
	now: boolean;
	foot: string;
};
export function menuView(title: string, store: Store | undefined, i: Info, k: Known): MenuView {
	const s = store ? STORE[store] : '';
	const from = store === 'epic' ? 'from Epic Games' : store === 'gog' ? 'from GOG' : 'added as Standalone';
	const base = { sub: `${title}, ${from}`, choose: false, now: false, foot: '' };
	const checked = k.last ? `${when(k.last.at)}. ${k.last.files} ${k.last.files === 1 ? 'file' : 'files'}, ${sizeText(k.last.size)}, read back and checked.` : 'Never';
	if (!store || i.why === 'notAdded') return { ...base, head: 'Sync this game', text: 'Only games you added as Epic or GOG can sync.', ctl: 'none', last: 'Never' };
	if (i.why === 'notSure') return { ...base, head: 'Is this copy from your GOG account?', text: 'It was installed before the plugin kept track. A copy from elsewhere should not be synced.', ctl: 'yesno', last: checked, foot: 'Asked once for this folder.' };
	if (i.why === 'notMine') return { ...base, head: 'Is this copy from your GOG account?', text: 'You said no, so it is not synced. You can change your answer.', ctl: 'yesno', last: checked };
	const head = `Sync this game with ${s}`;
	if (!i.ok) return { ...base, head, text: cloudWhy(store, i.why), ctl: 'none', last: checked };
	if (!i.on) return { ...base, head, text: 'Off. Your save stays only on this PC.', ctl: 'switch', last: checked };
	const live = { ...base, head, text: 'Before you play and after you stop.', ctl: 'switch' as const, now: !k.busy };
	if (k.busy) return { ...live, last: 'Syncing now. You can play at any time.', tone: 'busy' };
	if (k.ask) return { ...live, last: 'Waits for you: the save here and the one in the cloud differ.', tone: 'warn', choose: true, now: false };
	if (k.why) return { ...live, last: cloudWhy(store, k.why, k.what), tone: 'warn' };
	return { ...live, last: checked, tone: k.last ? 'ok' : undefined };
}

export type PretendMenu = { title: string; store?: Store; info: Info; known: Known };

function CloudMenu({ appid, pretend }: { appid: number; pretend?: PretendMenu }) {
	const store = pretend ? pretend.store : cloudStoreOf(appid);
	const title = pretend?.title ?? careTitle(appid) ?? 'This game';
	const [info, setInfo] = useState<Info | undefined>(pretend?.info);
	const [round, setRound] = useState(0);
	const [, tick] = useState(0);
	useEffect(() => onCloud(() => tick((n) => n + 1)), []);
	useEffect(() => {
		if (pretend) return undefined;
		let on = true;
		void backend
			.cloud_info(appid >>> 0)
			.then((r) => on && setInfo(asJson<Info>(r)))
			.catch(() => on && setInfo({ live: false, on: false, ok: false, why: 'failed' }));
		return () => void (on = false);
	}, [appid, round]);
	const v = menuView(title, store, info ?? { live: false, on: false, ok: true }, pretend?.known ?? known(appid));
	const act = async (f: () => Promise<unknown>): Promise<void> => {
		if (pretend) return;
		await f();
		setRound((n) => n + 1);
	};
	const vouch = (yes: boolean): void => void act(() => backend.cloud_vouch(appid >>> 0, yes));
	const icon = v.tone === 'ok' ? CLOUD_ICONS.ok : v.tone === 'busy' ? CLOUD_ICONS.sync : CLOUD_ICONS.warn;
	return (
		<div className="gi gk cw" role="dialog" aria-label={`Cloud saves of ${title}`}>
			<div className="gk-hd">
				<h1>Cloud Saves</h1>
				<p className="cw-one" title={v.sub}>{v.sub}</p>
				<button type="button" className="gi-x gpe-x" aria-label="Close" onClick={() => closeItchInstall()}>
					<XGlyph />
				</button>
			</div>
			<div className="gi-body">
				<div className="cw-row">
					<div>
						<b>{v.head}</b>
						<span>{v.text}</span>
					</div>
					{v.ctl === 'switch' && (
						<button type="button" className="cw-sw" role="switch" aria-checked={info?.on === true} aria-label={v.head} disabled={!info} onClick={() => void act(() => turn(appid, !info?.on))} />
					)}
					{v.ctl === 'yesno' && (
						<>
							<button type="button" className="gi-b" onClick={() => vouch(true)}>Yes, it is</button>
							<button type="button" className="gi-b" onClick={() => vouch(false)}>No</button>
						</>
					)}
				</div>
				<div className="cw-row" role="status">
					<div>
						<b>Last sync</b>
						<span>{v.last}</span>
					</div>
					{v.choose ? (
						<button type="button" className="gi-b" onClick={() => !pretend && openWhich(appid)}>Choose A Save</button>
					) : (
						v.tone && <Glyph d={icon} cls={`cw-${v.tone}`} />
					)}
				</div>
			</div>
			<div className="gk-ft">
				<div>
					<small>{v.foot}</small>
				</div>
				<button type="button" className="gi-b" onClick={() => !pretend && openSaveCopies(appid)}>Earlier Saves</button>
				<button type="button" className="gi-b pri" disabled={!v.now} onClick={() => void act(() => syncNow(appid))}>Sync Now</button>
			</div>
		</div>
	);
}

// ---- opening them -------------------------------------------------------------------------------------------------------------------------

export const openCloudWindow = (appid: number, pretend?: PretendMenu): void => openCard(<CloudMenu appid={appid} pretend={pretend} />, GK_CSS + CSS);

/** From Cloud status: the question that waits. The answer goes back to the engine with what it was about, so other saves are asked about again. */
export function openWhich(appid: number, pretend?: { title: string; store: Store; ask: Answer; play?: boolean; bad?: string }): void {
	const store = pretend?.store ?? cloudStoreOf(appid);
	const ask = pretend?.ask ?? known(appid).ask;
	if (!store || !ask) return openCloudWindow(appid);
	const back = (): void => (pretend ? void closeItchInstall() : openCloudWindow(appid));
	const pick = async (p: Pick, a: Answer): Promise<{ next?: Answer; bad?: string } | undefined> => {
		if (pretend) return {};
		const r = await syncNow(appid, p, a.facts);
		if (r.ok && r.did === 'ask') return { next: r };
		if (!r.ok) return { bad: cloudWhy(store, r.why, r.what) };
		back();
		return undefined;
	};
	openCard(<Which title={pretend?.title ?? careTitle(appid) ?? 'This game'} store={store} first={ask} play={!!pretend?.play} bad={pretend?.bad} pick={pick} leave={back} />, GK_CSS + CSS);
}

let asking = false;
/** Before playing: the start waits for the answer. However the window goes away, there is an answer. */
export function askBeforePlay(appid: number, a: Answer, bad: Answer | undefined, seen: boolean): Promise<Pick | 'play' | 'close'> {
	const store = cloudStoreOf(appid);
	const title = careTitle(appid) ?? 'This game';
	if (!store || !seen || !getLibraryDocument()) {
		toast('Started without syncing', title, 'Two saves differ. Click to choose one', undefined, () => openCloudWindow(appid));
		return Promise.resolve('play');
	}
	return new Promise((answer) => {
		const say = (x: Pick | 'play' | 'close'): void => answer(x); // (the first one counts)
		const there = setTimeout(() => say('play'), 3000); // the window could not be drawn: a start never waits for something nobody sees
		openCard(
			<Which
				title={title}
				store={store}
				first={a}
				play
				bad={bad && cloudWhy(store, bad.why, bad.what)}
				pick={(p) => (say(p), new Promise(() => undefined))}
				leave={() => (say('play'), closeItchInstall())}
				shown={() => clearTimeout(there)}
				closed={() => ((asking = false), say('close'))}
			/>,
			GK_CSS + CSS,
		);
		asking = true;
	});
}
/** At start, not while the modules load: they import each other. */
export function startCloudWindows(): void {
	setCloudWindow(openCloudWindow);
	setAskWindow(askBeforePlay, () => asking && closeItchInstall());
	(globalThis as any).__gpeCloud = { open: openCloudWindow, which: openWhich, ask: askBeforePlay, askView, menuView };
}

const CSS = `
.cw .gi-body { flex: none; overflow: visible; }
.cw .gk-hd p { min-height: 41px; }
.cw .gk-hd p.cw-one { min-height: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cw .gk-tag { margin: 0; } .cw-side header .gk-tag { margin-left: auto; }
.cw-l { display: flex; align-items: center; gap: 8px; min-height: 26px; }
.cw-side dl { display: grid; grid-template-columns: 52px 1fr; gap: 6px 10px; margin: 12px 0 18px; font-size: 14px; line-height: 22px; font-variant-numeric: tabular-nums; }
.cw-side dt { color: var(--gi-mut); } .cw-side dd { display: flex; align-items: center; gap: 8px; margin: 0; min-height: 22px; }
.cw .gk-safe { min-height: 44px; align-items: center; } .gk-safe.cw-bad { background: rgba(229,181,103,.13); color: var(--gpe-warn, #f0d9ae); } .gk-safe.cw-bad svg { color: var(--gpe-warn, #e5b567); }
.cw-row { display: flex; align-items: center; gap: 12px; height: 92px; padding: 0 18px; border-radius: calc(var(--gi-radius, 3px) * 2.4); background: var(--gk-card); box-shadow: inset 0 0 0 1px var(--gi-line); }
.cw-row > div { flex: 1; min-width: 0; } .cw-row b { display: block; font-size: 16px; font-weight: 600; }
.cw-row span { display: -webkit-box; margin-top: 3px; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; color: var(--gi-mut); font-size: 14px; line-height: 1.45; font-variant-numeric: tabular-nums; text-wrap: pretty; }
.cw-row .gi-b { flex: none; height: 40px; font-weight: 600; } .cw-row > svg { flex: none; width: 24px; height: 24px; }
.cw-ok { color: var(--gpe-good, #7cc576); } .cw-warn { color: var(--gpe-warn, #e5b567); } .cw-busy { color: var(--gi-mut); animation: cw-turn 1.1s linear infinite; }
.cw-sw { position: relative; flex: none; width: 44px; height: 24px; padding: 0; border: 0; border-radius: 99px; background: color-mix(in srgb, var(--gi-fg, #dcdedf) 24%, transparent); cursor: pointer; transition: background-color .15s; }
.cw .cw-sw::before { content: ""; position: absolute; inset: -8px; } .cw-sw::after { content: ""; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
.cw-sw[aria-checked=true] { background: var(--gi-acc); } .cw-sw[aria-checked=true]::after { transform: translateX(20px); }
.cw button:focus-visible { outline: 2px solid var(--gi-fg, #fff); outline-offset: 2px; }
@keyframes cw-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .cw-busy { animation: none; } .cw-sw, .cw-sw::after { transition: none; } }
`;
