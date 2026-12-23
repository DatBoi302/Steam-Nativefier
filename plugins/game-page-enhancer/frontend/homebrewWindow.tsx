/**
 * "Plugins & themes": everything on steambrew.app in our own window (Store menu > Plugins & Themes). What it knows and does: homebrew.ts.
 *
 * The cards lie at places that are worked out here (`place`), so every change of the list is one movement: from the grid into the side list when a
 * card is opened, back again, sorting, filtering. A card glides from where it is on the screen, also when it is caught halfway.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { allItems, cameBack, detailsOf, install, inUse, load, lookHere, lookUp, onHomebrew, pageOf, readView, remove, saveView, shown, sourceOf, state, switchOn, topTags, update, updateAll, updatesOf, wear, whereIs, type Details, type Here, type Item, type Only, type Sort, type Tab, type View } from './homebrew';
import { HOMEBREW_CSS } from './homebrewCss';
import { readmeParts } from './homebrewText';
import { escFor, openLayer, raiseLayer } from './layers';

const MOVE = { duration: 340, easing: 'cubic-bezier(.2,0,0,1)' };
const SIDE = 318;
const GAP = 14;
const PAD = 20;

const P = {
	find: 'M16 16l4.5 4.5M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
	x: 'M6 6l12 12M18 6L6 18',
	link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17',
	warn: 'M12 4l9 16H3zM12 10v4M12 17v.1',
	plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
	brush: 'M4 20c3 0 5-1 5-4a2.500 2.500 0 0 0-5 0c0 2-1 3-1 3zM9 14L19 4l1 1-9 11',
};
const Icon = ({ d }: { d: string }) => (
	<svg className="hb-ic" viewBox="0 0 24 24" aria-hidden="true">
		<path d={d} />
	</svg>
);

const count = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
export function ago(at: string, now = Date.now()): string {
	const t = Date.parse(at);
	if (!t) return '';
	const d = Math.max(0, (now - t) / 864e5);
	const many = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'} ago`;
	return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 31 ? many(Math.floor(d), 'day') : d < 365 ? many(Math.max(1, Math.round(d / 30.4)), 'month') : many(Math.max(1, Math.round(d / 365)), 'year');
}
const openWeb = (u?: string): void => void (u && /^https:\/\//.test(u) && (globalThis as any).SteamClient?.System?.OpenInSystemBrowser?.(u));

type Spot = { x: number; y: number; w: number; h: number };
/** Where card `n` lies: a grid over `width`, or one column beside the details. */
export function place(n: number, wide: boolean, pictures: boolean, width: number): Spot {
	const cols = wide ? Math.max(2, Math.round((width - 2 * PAD) / (pictures ? 285 : 375))) : 1;
	const w = wide ? Math.floor((width - 2 * PAD - 8 - (cols - 1) * GAP) / cols) : SIDE - PAD - 22;
	const h = wide ? (pictures ? Math.round(w * 0.525) + 142 : 148) : pictures ? 190 : 94;
	return { x: PAD + (n % cols) * (w + GAP), y: 2 + Math.floor(n / cols) * (h + GAP), w, h };
}

// ---------------------------------------------------------------------------------------------------------------- the one button

function Main({ i, big, go }: { i: Item; big?: boolean; go: (f: () => unknown) => void }) {
	const h = state.here.get(i.id);
	const w = state.work.get(i.id);
	const b = (text: string, f?: () => unknown, look = '', tip?: string) => (
		<button type="button" className={`hb-b ${look} ${big ? 'big' : ''}`} disabled={!f} title={tip} onClick={(e) => (e.stopPropagation(), f && go(f))}>
			{text}
		</button>
	);
	if (w && !w.error)
		return (
			<span className={`hb-b run ${big ? 'big' : ''} ${w.percent === undefined ? 'wait' : ''}`} role="progressbar" aria-label={`${w.text} ${i.name}`} aria-valuenow={w.percent} style={{ '--p': `${Math.round(w.percent ?? 0)}%` } as React.CSSProperties}>
				<span>{w.percent === undefined ? `${w.text}…` : `${Math.round(w.percent)}%`}</span>
			</span>
		);
	const again = w?.error;
	if (h?.update) return b(again ? 'Try again' : 'Update', () => update(i), 'pri', again);
	if (!h) return b(again ? 'Try again' : 'Install', () => install(i), big ? 'pri' : '', again);
	if (h.at === 'use') return b('In use', undefined, 'ok');
	if (h.at === 'theme') return b('Use', () => wear(i), big ? 'pri' : '', again ?? 'Steam’s window reloads for it');
	if (h.at === 'off') return b('Turn on', () => switchOn(i, true), big ? 'pri' : '', again);
	return b('On', undefined, 'ok');
}

// ---------------------------------------------------------------------------------------------------------------- a card

function Card({ i, s, wide, pictures, sel, pick, go }: { i: Item; s: Spot; wide: boolean; pictures: boolean; sel: boolean; pick: () => void; go: (f: () => unknown) => void }) {
	const src = i.kind === 'theme' ? i.picture || i.big : i.by ? `https://github.com/${encodeURIComponent(i.by)}.png?size=96` : undefined;
	const facts = [i.downloads ? count(i.downloads) : '', wide || !i.downloads ? ago(i.at) : ''].filter(Boolean).join(' · ');
	return (
		<div className={`hb-c ${pictures ? 'pic' : ''} ${wide ? '' : 'side'} ${sel ? 'sel' : ''}`} data-id={i.id} style={{ transform: `translate(${s.x}px, ${s.y}px)`, width: s.w, height: s.h }} onClick={pick}>
			<div className="hb-pic" style={pictures ? { height: wide ? Math.round(s.w * 0.525) : 104 } : undefined}>
				<Icon d={i.kind === 'theme' ? P.brush : P.plug} />
				{src && <img key={src} src={src} alt="" loading="lazy" decoding="async" onLoad={(e) => e.currentTarget.classList.add('in')} onError={(e) => ((e.currentTarget as HTMLElement).style.display = 'none')} />}
			</div>
			<div className="hb-bd">
				<button type="button" className="hb-n" aria-pressed={sel} title={i.name}>
					{i.name}
				</button>
				<div className="hb-by">{[i.by, i.version && i.version !== 'none' ? i.version : ''].filter(Boolean).join(' · ') || (i.kind === 'theme' ? 'Theme' : 'Plugin')}</div>
				<div className="hb-ds">{i.text}</div>
				<div className="hb-ft">
					<span title={i.downloads ? `${i.downloads.toLocaleString()} downloads` : undefined}>{facts}</span>
					<Main i={i} go={go} />
				</div>
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------- the details

function Facts({ i, d }: { i: Item; d?: Details }) {
	const h = state.here.get(i.id);
	const size = i.size || (d?.size ? `${(d.size / 1024).toFixed(0)} KB` : '');
	const v = i.version && i.version !== 'none' ? i.version : 'Newest';
	const list: [string, string][] = [
		['Version', h?.version && h.version !== i.version && h.update ? `${h.version} → ${v}` : v],
		i.github ? ['Stars', String(i.stars ?? 0)] : ['Downloads', i.downloads ? i.downloads.toLocaleString() : 'Unknown'],
		['Last change', ago(i.at) || 'Unknown'],
		size ? ['Size', size] : ['Type', i.kind === 'theme' ? 'Theme' : 'Plugin'],
	];
	return (
		<div className="hb-facts">
			{list.map(([k, x]) => (
				<div key={k}>
					<span>{k}</span>
					<b title={x}>{x}</b>
				</div>
			))}
		</div>
	);
}

function Remove({ i, h, go }: { i: Item; h: Here; go: (f: () => unknown) => void }) {
	const [sure, setSure] = useState(false);
	useEffect(() => {
		if (!sure) return undefined;
		const t = setTimeout(() => setSure(false), 4000);
		return () => clearTimeout(t);
	}, [sure]);
	if (h.ours || h.at === 'use') return null;
	return (
		<button type="button" className={`hb-chip ${sure ? 'danger' : ''}`} onClick={() => (sure ? go(() => remove(i)) : setSure(true))}>
			{sure ? 'Really remove?' : 'Remove'}
		</button>
	);
}

export function DetailsPane({ i, shut, tagged, go }: { i: Item; shut: () => void; tagged: (t: string) => void; go: (f: () => unknown) => void }) {
	const [d, setD] = useState<Details | undefined>();
	const [bad, setBad] = useState(false);
	useEffect(() => {
		let on = true;
		detailsOf(i).then((x) => on && setD(x), () => on && setBad(true));
		return () => void (on = false);
	}, [i.id]);
	const text = useMemo(() => (d?.readme ? readmeParts(d.readme, { base: i.by && i.repo ? `${i.by}/${i.repo}` : '', open: openWeb }) : null), [d]);
	const h = state.here.get(i.id);
	const w = state.work.get(i.id);
	const picture = i.kind === 'theme' ? i.big || i.picture : undefined;
	return (
		<div className="hb-dt">
			<div className="hb-dh">
				<div>
					<b>{i.name}</b>
					<span>{w?.error ? <em role="alert">{`${w.error[0].toUpperCase()}${w.error.slice(1)}`}</em> : i.by ? `by ${i.by}` : i.kind === 'theme' ? 'Theme' : 'Plugin'}</span>
				</div>
				<Main i={i} big go={go} />
				<button type="button" className="hb-x" aria-label="Close details" onClick={shut}>
					<Icon d={P.x} />
				</button>
			</div>
			<div className="hb-db">
				{picture && (
					<div className="hb-big">
						<img src={picture} alt="" decoding="async" onLoad={(e) => e.currentTarget.classList.add('in')} onError={(e) => ((e.currentTarget.parentElement as HTMLElement).style.display = 'none')} />
					</div>
				)}
				<Facts i={i} d={d} />
				<div className="hb-lk">
					{sourceOf(i) && <button type="button" className="hb-chip" onClick={() => openWeb(sourceOf(i))}>GitHub</button>}
					{pageOf(i) && <button type="button" className="hb-chip" onClick={() => openWeb(pageOf(i))}>steambrew.app</button>}
					{h?.at === 'on' && !h.ours && <button type="button" className="hb-chip" onClick={() => go(() => switchOn(i, false))}>Turn off</button>}
					{h && <Remove i={i} h={h} go={go} />}
					{i.tags.slice(0, 6).map((t) => (
						<button type="button" key={t} className="hb-chip tag" onClick={() => tagged(t)}>
							{t}
						</button>
					))}
				</div>
				{text?.length ? <div className="hb-md">{text}</div> : d || bad ? <div className="hb-md"><p>{i.text || 'No description.'}</p>{bad && <p className="hb-dim">The long description could not be loaded.</p>}</div> : <div className="hb-sk" aria-label="Loading"><i /><i /><i /><i /></div>}
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------- from GitHub

function FromGitHub({ found, go }: { found: (i: Item) => void; go: (f: () => unknown) => void }) {
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const [why, setWhy] = useState('');
	const ask = async (): Promise<void> => {
		if (!text.trim() || busy) return;
		setBusy(true);
		setWhy('');
		try {
			const r = await lookUp(text);
			if (r.item && r.can) found(r.item);
			else setWhy(r.why ?? 'Nothing found.');
		} catch {
			setWhy('GitHub could not be reached.');
		}
		setBusy(false);
	};
	return (
		<div className="hb-gh">
			<h2>Add from GitHub</h2>
			<p>For plugins and themes that are not on steambrew.app. Paste a link or owner/name.</p>
			<form className="hb-find" onSubmit={(e) => (e.preventDefault(), go(ask))}>
				<Icon d={P.link} />
				<input value={text} onChange={(e) => setText(e.target.value)} placeholder="github.com/owner/name" aria-label="GitHub link" spellCheck={false} />
				<button type="submit" className="hb-b pri" disabled={busy || !text.trim()}>
					{busy ? 'Looking…' : 'Look up'}
				</button>
			</form>
			<p className="hb-why" role="alert">{why}</p>
			<div className="hb-warn">
				<Icon d={P.warn} />
				<span>Nobody has checked these. A plugin can do anything on this PC that you can, so only add makers you trust.</span>
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------------------------------------------- the window

type Rect = { x: number; y: number; w: number; h: number };

function App({ first, open, bind }: { first: Tab; open?: string; bind: (f: { tab: (t: Tab) => void; back: () => boolean }) => void }) {
	const [, tick] = useState(0);
	const [tab, setTab] = useState<Tab>(first);
	const [{ sort, only }, setView] = useState(readView);
	const [tag, setTag] = useState('');
	const [find, setFind] = useState('');
	const [sel, setSel] = useState<Item | null>(null);
	const [last, setLast] = useState<Item | null>(null); // stays while the details slide out
	const [width, setWidth] = useState(0);
	const main = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const tabs = useRef<HTMLDivElement>(null);
	const mark = useRef<HTMLElement>(null);
	const before = useRef<{ at: Map<string, Rect>; sel?: string } | null>(null);
	const tabOf = useRef<Tab>(first);

	useEffect(() => onHomebrew(() => tick((n) => n + 1)), []);
	useEffect(() => void load(), []);
	useLayoutEffect(() => {
		const el = main.current!;
		const win = el.ownerDocument.defaultView as any;
		const see = (): void => setWidth(el.clientWidth);
		see();
		const ro = new win.ResizeObserver(see);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	useEffect(() => {
		if (sel) return setLast(sel);
		const t = setTimeout(() => setLast(null), MOVE.duration);
		return () => clearTimeout(t);
	}, [sel]);

	const pictures = tab === 'theme';
	const wide = !sel;
	const rows = useMemo(() => (tab === 'github' ? [] : shown(tab, sort, tag, find, only)), [tab, sort, tag, find, only, state.items, state.here]);
	const spots = rows.map((_, n) => place(n, wide, pictures, width));
	const end = spots.length ? spots[spots.length - 1].y + spots[spots.length - 1].h + PAD : 0;

	/** Remembers where the cards are on the screen; the next drawing starts from there. */
	const from = (f: () => void): void => {
		const box = list.current;
		if (box) {
			const o = box.getBoundingClientRect();
			const at = new Map<string, Rect>();
			for (const el of box.querySelectorAll<HTMLElement>('.hb-c')) {
				const r = el.getBoundingClientRect();
				if (r.bottom > o.top - 60 && r.top < o.bottom + 60) at.set(el.dataset.id!, { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
			}
			before.current = { at, sel: sel?.id };
		}
		f();
	};
	const order = `${tab}|${wide}|${rows.map((i) => i.id).join()}`;
	useLayoutEffect(() => {
		const box = list.current;
		const was = before.current;
		before.current = null;
		if (!box || !was) return;
		const changed = tabOf.current !== tab;
		tabOf.current = tab;
		// the card that was opened (or closed) stays at its height on the screen, as far as the list allows
		const keep = sel?.id ?? was.sel;
		const n = rows.findIndex((i) => i.id === keep);
		if (changed) box.scrollTop = 0;
		else if (n >= 0 && was.at.has(keep!)) box.scrollTop = Math.min(spots[n].y - 2, Math.max(spots[n].y + spots[n].h + PAD - box.clientHeight, spots[n].y - was.at.get(keep!)!.y));
		if (breaks.homebrew || (box.ownerDocument.defaultView as any).matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const top = box.scrollTop;
		const seen = box.clientHeight;
		for (const el of box.querySelectorAll<HTMLElement>('.hb-c')) {
			const k = rows.findIndex((i) => i.id === el.dataset.id);
			if (k < 0) continue;
			const s = spots[k];
			const inView = s.y + s.h > top - 60 && s.y < top + seen + 60;
			const old = changed ? undefined : was.at.get(rows[k].id);
			el.getAnimations().forEach((a) => a.id === 'hb' && a.cancel());
			if (old)
				el.animate(
					[
						{ transform: `translate(${old.x}px, ${old.y + top}px)`, width: `${old.w}px`, height: `${old.h}px` },
						{ transform: `translate(${s.x}px, ${s.y}px)`, width: `${s.w}px`, height: `${s.h}px` },
					],
					{ ...MOVE, id: 'hb' },
				);
			else if (inView)
				el.animate(
					[
						{ opacity: 0, transform: `translate(${s.x}px, ${s.y + 10}px)` },
						{ opacity: 1, transform: `translate(${s.x}px, ${s.y}px)` },
					],
					{ duration: 240, easing: 'ease-out', id: 'hb', delay: Math.min(140, Math.max(0, s.y - top) / 5), fill: 'backwards' },
				);
		}
	}, [order]);

	// the marker under the tabs glides to the open one
	useLayoutEffect(() => {
		const b = tabs.current?.querySelector<HTMLElement>('.on');
		const m = mark.current;
		if (b && m) m.style.transform = `translateX(${b.offsetLeft}px) scaleX(${b.offsetWidth / 100})`;
	}, [tab, width, state.items.length]);

	const goTab = (t: Tab): void => t !== tab && from(() => (setTab(t), setSel(null), setTag('')));
	const view = (v: Partial<View>): void => from(() => (saveView({ sort, only, ...v }), setView({ sort, only, ...v })));
	const pick = (i: Item | null): void => from(() => setSel((s) => (i && s?.id === i.id ? null : i)));
	const tagged = (t: string): void => from(() => (setTag(tag === t && tab === 'theme' ? '' : t), setTab('theme'), setSel(null)));
	const go = (f: () => unknown): void => void f();
	const back = (): boolean => (sel ? (pick(null), true) : false);
	bind({ tab: goTab, back });
	whereIs(() => (host ? { tab, id: sel?.id } : null));
	// back after a reload: the same card is open again, as soon as the list is there
	const again = useRef(open);
	useEffect(() => {
		const i = again.current && allItems().find((x) => x.id === again.current);
		if (!i) return;
		again.current = undefined;
		from(() => setSel(i));
	});

	const now = sel ? (allItems().find((i) => i.id === sel.id) ?? sel) : last;
	const news = updatesOf().length;
	const all = allItems();
	const mine = all.filter((i) => state.here.has(i.id));
	const names: [Tab, string, number | null][] = [
		['theme', 'Themes', state.items.filter((i) => i.kind === 'theme').length || null],
		['plugin', 'Plugins', state.items.filter((i) => i.kind === 'plugin').length || null],
		['here', 'Installed', mine.length || null],
		['github', 'From GitHub', null],
	];
	const newer = tab === 'here' ? rows.filter((i) => state.here.get(i.id)?.update) : []; // what "Update all" means: the ones on the screen
	const word = news === 1 ? '1 update' : `${news} updates`;
	return (
		<div className="hb-w" role="dialog" aria-label="Plugins and themes">
			<header>
				<h1>
					Plugins &amp; themes
					<small>{state.live ? 'Everything on steambrew.app, installed with Millennium’s own installer.' : `steambrew.app cannot be reached. This is the list from ${new Date(state.listAt).toLocaleDateString()}.`}</small>
				</h1>
				<label className={`hb-find ${tab === 'github' ? 'off' : ''}`}>
					<Icon d={P.find} />
					<input value={find} onChange={(e) => { const v = e.target.value; from(() => setFind(v)); }} placeholder="Search name, maker or tag" aria-label="Search" spellCheck={false} disabled={tab === 'github'} />
				</label>
				<button type="button" className="hb-x" aria-label="Close" onClick={() => closeHomebrew()}>
					<Icon d={P.x} />
				</button>
			</header>
			<div className="hb-tabs" role="tablist" ref={tabs}>
				<i className="hb-mark" ref={mark} />
				{names.map(([k, label, n]) => (
					<button type="button" role="tab" key={k} aria-selected={tab === k} aria-label={k === 'here' && news ? `${label}, ${word}` : undefined} title={k === 'here' && news ? word : undefined} className={tab === k ? 'on' : ''} onClick={() => goTab(k)}>
						{label}
						{k !== 'github' && <i>{n ?? ''}</i>}
						{k === 'here' && <u className={news ? 'hb-dot in' : 'hb-dot'} />}
					</button>
				))}
			</div>
			<div className="hb-bar">
				{tab !== 'github' && (
					<>
						{tab === 'here' && ([['', 'All'], ['theme', 'Themes'], ['plugin', 'Plugins']] as [Only['kind'], string][]).map(([k, l]) => (
							<button type="button" key={k} data-only={k || 'all'} className={`hb-chip ${only.kind === k ? 'on' : ''}`} aria-pressed={only.kind === k} onClick={() => view({ only: { ...only, kind: k } })}>
								{l} <i>{mine.filter((i) => !k || i.kind === k).length}</i>
							</button>
						))}
						{tab === 'here' && (
							<button type="button" data-only="used" className={`hb-chip ${only.used ? 'on' : ''}`} aria-pressed={only.used} title="Plugins that are on and the theme Steam wears" onClick={() => view({ only: { ...only, used: !only.used } })}>
								In use <i>{mine.filter(inUse).length}</i>
							</button>
						)}
						{tab === 'here' && <i className="hb-gap" />}
						{([['popular', 'Popular'], ['new', 'Newest'], ['old', 'Oldest'], ['name', 'A–Z'], ['eman', 'Z–A']] as [Sort, string][]).map(([k, l]) => (
							<button type="button" key={k} data-sort={k} className={`hb-chip ${sort === k ? 'on' : ''}`} aria-pressed={sort === k} title={k === 'new' || k === 'old' ? 'By the date of its last update' : undefined} onClick={() => view({ sort: k })}>
								{l}
							</button>
						))}
						{tab === 'theme' && <i className="hb-gap" />}
						{tab === 'theme' && <div className="hb-tags">{topTags().concat(tag && !topTags().includes(tag) ? [tag] : []).map((t) => (
							<button type="button" key={t} className={`hb-chip ${tag === t ? 'on' : ''}`} aria-pressed={tag === t} onClick={() => tagged(t)}>
								{t}
							</button>
						))}</div>}
						<span className="hb-sp" />
						{newer.length > 1 ? <button type="button" className="hb-b pri" disabled={[...state.work.values()].some((w) => !w.error)} onClick={() => go(() => updateAll(newer))}>Update all</button> : <span className="hb-dim">{rows.length ? `${rows.length} shown` : ''}</span>}
					</>
				)}
			</div>
			<main ref={main} className={wide ? '' : 'open'}>
				<div className="hb-list" ref={list} style={{ width: wide ? width || '100%' : SIDE }}>
					{tab === 'github' ? (
						<FromGitHub go={go} found={(i) => from(() => (setTab(i.github ? 'github' : i.kind), setTag(''), setFind(''), setSel(i)))} />
					) : rows.length ? (
						<div style={{ height: end, position: 'relative' }}>
							{width > 0 && rows.map((i, n) => <Card key={i.id} i={i} s={spots[n]} wide={wide} pictures={pictures} sel={sel?.id === i.id} pick={() => pick(i)} go={go} />)}
						</div>
					) : (
						<div className="hb-none">
							{state.loading ? 'Loading…' : state.failed && tab !== 'here' ? <>steambrew.app cannot be reached.<button type="button" className="hb-b" onClick={() => void load()}>Try again</button></> : 'Nothing found.'}
						</div>
					)}
				</div>
				<aside className={sel ? 'in' : ''} aria-hidden={!sel}>{now && <DetailsPane key={now.id} i={now} shut={() => pick(null)} tagged={tagged} go={go} />}</aside>
			</main>
		</div>
	);
}

let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let inside: { tab: (t: Tab) => void; back: () => boolean } | null = null;

export function closeHomebrew(): void {
	const h = host;
	const r = root;
	if (!h) return;
	if (keys) h.ownerDocument.removeEventListener('keydown', keys, true);
	host = root = keys = inside = null;
	h.classList.add('leaving');
	setTimeout(() => {
		try {
			r?.unmount();
		} catch {
			/* already gone */
		}
		h.remove();
	}, 200);
}

export function openHomebrew(tab: Tab = 'theme', id?: string): void {
	if (host?.isConnected) {
		raiseLayer(host);
		inside?.tab(tab);
		return;
	}
	const doc = getLibraryDocument();
	const h = doc.createElement('div');
	h.className = 'hb-host';
	const st = doc.createElement('style');
	st.textContent = HOMEBREW_CSS;
	h.appendChild(st);
	h.addEventListener('mousedown', (e) => {
		if (e.target === h) closeHomebrew();
	});
	openLayer(h);
	host = h;
	keys = (e) => {
		if (e.key !== 'Escape' || !escFor(h, e)) return;
		e.stopPropagation();
		if (!inside?.back()) closeHomebrew(); // first the details, then the window
	};
	doc.addEventListener('keydown', keys, true);
	const box = doc.createElement('div');
	box.style.display = 'contents';
	h.appendChild(box);
	root = createRoot(box);
	root.render(<App first={tab} open={id} bind={(f) => (inside = f)} />);
}
/** At start: a job of this window made Steam's window reload. */
export function startHomebrew(): void {
	const b = cameBack();
	if (b) setTimeout(() => openHomebrew(b.tab, b.id), 600);
}
(globalThis as any).__gpeHomebrew = { open: openHomebrew, close: closeHomebrew, state, load, lookUp, install, update, remove, switchOn, lookHere };
