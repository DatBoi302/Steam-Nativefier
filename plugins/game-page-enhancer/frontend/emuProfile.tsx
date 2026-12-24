import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Img } from './coverFan';
import { ApplyAll, PIN, ProfileAvatar, unique } from './emulatorProfileBits';
import { colourOf, EmuPreview, heroUrl, valueOf } from './emuPreview';
import { useExampleGame } from './exampleGame';
import { setGamesFilter, takeFocusRow, useView } from './emuPages';
import { ADVANCED, FRONT, TOPICS, type Topic, type TopicItem } from './emuTopics';
import { differences, getRows, lastScan, mySteamIds, onEmulatorData, scanLibrary, type Family } from './emulators';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { EMU_PROFILE_DEFAULT, getEmuAuto, getEmuAutoExtras, getEmuAutoFields, getEmuProfile, setEmuAuto, setEmuAutoExtra, setEmuAutoField, setEmuProfile, type EmuProfile } from './prefs';
import { ALL_ROWS, ID_OK, LEAVE, ROWS, type PRow, type Put } from './profileRows';
import { ActBtn, Sw, useNav, useUi } from './settingsKit';

/**
 * Emulators > Profile: your name and picture, what a game gets in the overlay and for its saves, and everything else by topic. One row per
 * stored setting (profileRows.tsx, ids unchanged); `emuTopics.ts` says where each is shown. A setting that is not set is drawn faint (the game
 * keeps its own); a set one has the accent mark and an x that puts it back to "leave as is".
 */

const ICON: Record<string, ReactNode> = {
	bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4" />,
	img: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="m4 16 5-5 4 4 3-3 4 4" /></>,
	page: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" /></>,
	trophy: <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6" />,
	link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
	play: <path d="M8 5v14l11-7z" />,
	shield: <path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z" />,
	chip: <><rect x="7" y="7" width="10" height="10" rx="1" /><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" /></>,
	cog: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
	x: <path d="M6 6l12 12M18 6 6 18" />,
	left: <path d="m15 6-6 6 6 6" />,
	right: <path d="m9 6 6 6-6 6" />,
	check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};
const Ic = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" aria-hidden="true">{ICON[n]}</svg>;

/** What "put it back to leave as is" means for each setting of the front page (the others just drop their stored key). */
const CLEAR: Record<string, Partial<EmuProfile>> = {
	username: { username: '' },
	steamid: { steamidMode: 'keep', steamidCustom: '' },
	avatar: { avatarMode: 'keep', avatarFile: '' },
	language: { language: 'keep' },
	overlay: { overlay: 'keep' },
	offline: { offline: 'keep' },
	popups: { popups: 'keep' },
	saves: { saves: '' },
};
const firstSentence = (tip: string) => tip.replace(/\s*Default:.*$/s, '').replace(/\s*Used by .*$/s, '').trim();
const POSITIONS = ['top_left', 'top_center', 'top_right', 'bot_left', 'bot_center', 'bot_right'];
const posName = (p: string) => p.replace('bot', 'bottom').replace('center', 'centre').replace('_', ' ').replace(/^./, (c) => c.toUpperCase());

type Ctx = { p: EmuProfile; put: Put; pinned: (r: PRow) => boolean; auto: boolean; pin: (rs: PRow[], on: boolean) => void };

function Row({ item, c }: { item: TopicItem; c: Ctx }) {
	const { p, put } = c;
	const rows = item.ids.map((id) => ROWS[id]).filter(Boolean);
	if (!rows.length) return null;
	const set = rows.some((r) => r.set(p));
	const pinned = rows.every((r) => c.pinned(r));
	const first = rows[0];
	const x = (patch: Record<string, string | null>) => {
		const e = { ...(p.extra ?? {}) };
		for (const [k, v] of Object.entries(patch)) if (v === null || v === '') delete e[k];
		else e[k] = v;
		put({ extra: e });
	};
	const clear = () => (CLEAR[first.id] ? put(CLEAR[first.id]) : x(Object.fromEntries(item.ids.map((id) => [id, null]))));
	let ctl: ReactNode;
	if (item.k === 'col') {
		const col = colourOf(p, item.label === 'Colour' ? 'Notification' : first.label.replace(/ [RGBA]$/, ''));
		const write = (hex: string, a: number) => {
			const n = (i: number) => String(+(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255).toFixed(3));
			x({ [item.ids[0]]: n(0), [item.ids[1]]: n(1), [item.ids[2]]: n(2), [item.ids[3]]: String(+a.toFixed(2)) });
		};
		ctl = (
			<>
				<input type="range" aria-label={`${item.label}, opacity`} title="Opacity" min={0} max={1} step={0.05} value={col.a} onChange={(e) => write(col.hex, +e.target.value)} className="gwe-rg" style={{ ['--p' as string]: `${col.a * 100}%` }} />
				<span className="gwe-num">{col.auto && !set ? 'Auto' : `${Math.round(col.a * 100)} %`}</span>
				<label className={`gwe-cw ${col.auto && !set ? 'au' : ''}`} style={{ ['--c' as string]: col.auto && !set ? 'transparent' : col.hex, ['--o' as string]: col.a }}>
					<input type="color" aria-label={item.label} value={col.hex} onChange={(e) => write(e.target.value, col.a)} />
				</label>
			</>
		);
	} else if (item.k === 'pair') {
		ctl = (['across', 'down'] as const).map((d, i) => (
			<label className="gwe-xy" key={d}>
				{i ? 'Y' : 'X'}
				<input className="gs-inp" aria-label={`${item.label}, ${d}`} defaultValue={p.extra?.[item.ids[i]] ?? ''} key={p.extra?.[item.ids[i]] ?? ''} placeholder={ROWS[item.ids[i]]?.def ?? ''} spellCheck={false} onBlur={(e) => e.target.value.trim() !== (p.extra?.[item.ids[i]] ?? '') && x({ [item.ids[i]]: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
			</label>
		));
	} else if (item.rng) {
		const [lo, hi, st, u] = item.rng;
		const v = parseFloat(valueOf(p, first.label)) || lo;
		ctl = (
			<>
				<input type="range" aria-label={item.label} min={lo} max={hi} step={st} value={v} className="gwe-rg" style={{ ['--p' as string]: `${((v - lo) / (hi - lo)) * 100}%` }} onChange={(e) => x({ [first.id]: e.target.value })} />
				<span className="gwe-num">{v}{u ? ' ' + u : ''}</span>
			</>
		);
	} else if (/popup position$/.test(first.label)) {
		const v = valueOf(p, first.label);
		ctl = (
			<>
				<span className="gwe-pn">{posName(v)}</span>
				<span className="gwe-scr" role="radiogroup" aria-label={item.label}>
					{POSITIONS.map((o) => <button key={o} type="button" role="radio" aria-checked={set && o === v} aria-label={posName(o)} title={posName(o)} className={o === v ? 'on' : ''} onClick={() => x({ [first.id]: o })} />)}
				</span>
			</>
		);
	} else ctl = first.control(p, put);
	const help = item.k === 'row' ? item.help ?? (firstSentence(first.tip) || (first.tip.match(/Default: [^.]*\./)?.[0] ?? '')) : '';
	return (
		<div className={`gwe-er ${set ? 'set' : ''}`} data-r={first.id}>
			<div className="gwe-lab">
				<b>{item.label}</b>
				{help && <p title={first.tip}>{help}</p>}
			</div>
			<div className="gwe-ctl">{ctl}</div>
			<div className="gwe-slot">
				{set && (
					<>
						<button type="button" className={`gwe-ico pin ${pinned ? 'on' : ''}`} aria-pressed={pinned} disabled={c.auto} aria-label={`Always replace ${item.label}`} data-tip={c.auto ? 'Automatic apply already replaces everything' : 'Always replace: written to every game each time, even when you apply by hand. Off: only when you apply the profile.'} onClick={() => c.pin(rows, !pinned)}>
							<svg viewBox="0 0 24 24">{<>{PIN.props.children}</>}</svg>
						</button>
						<button type="button" className="gwe-ico" aria-label={`Leave ${item.label} to the game`} data-tip="Leave it to the game" onClick={clear}>
							<Ic n="x" />
						</button>
					</>
				)}
			</div>
			{first.sub && set && <div className="gwe-sub">{first.sub(p, put)}</div>}
		</div>
	);
}

const Part = ({ h, items, c }: { h: string; items: TopicItem[]; c: Ctx }) => (
	<section className="gwe-sec">
		<h3>{h}</h3>
		<div className="gw-sf gwe-rows">{items.map((i) => <Row key={i.ids[0]} item={i} c={c} />)}</div>
	</section>
);
const HELP: Record<string, string> = {
	username: 'The name games show for you.',
	steamid: 'Your own makes friends work, but games see it.',
	avatar: 'Shown beside your name.',
	language: 'The language games start in.',
	overlay: 'Its own Shift+Tab window.',
	offline: 'Turns the online features off.',
	popups: 'Off leaves one pop-up per unlock, not two.',
	saves: 'One name keeps all saves together.',
	[FRONT[8]]: 'Instead of %AppData%.',
};
const frontItem = (id: string, label: string): TopicItem => ({ k: 'row', ids: [id], label, help: HELP[id] });
const countSet = (t: Topic, p: EmuProfile) => t.parts.flatMap((x) => x.items).filter((i) => i.ids.some((id) => ROWS[id]?.set(p))).length;
const countAll = (t: Topic) => t.parts.flatMap((x) => x.items).length;

export function EmuProfilePage() {
	useView();
	const nav = useNav();
	const ui = useUi();
	const tick = usePrefTick();
	const [, bump] = useState(0);
	const [topic, setTopic] = useState('');
	const [only, setOnly] = useState(false);
	const [q, setQ] = useState('');
	const top = useRef<HTMLDivElement>(null);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	// a search hit, the widget or the Overview asks for one setting: open the topic that holds it
	useEffect(() => {
		const id = takeFocusRow();
		if (!id) return;
		const t = (ADVANCED.parts.length ? [...TOPICS, ADVANCED] : TOPICS).find((x) => x.parts.some((pt) => pt.items.some((i) => i.ids.includes(id))));
		setTopic(t?.id ?? '');
		setQ('');
		if (t) setTimeout(() => top.current?.querySelector(`[data-r="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' }), 120);
	});
	void tick;
	const p = getEmuProfile();
	const auto = getEmuAuto();
	const fields = getEmuAutoFields();
	const xs = getEmuAutoExtras();
	const isPinned = (r: PRow) => auto || (r.field ? fields.includes(r.field) : xs.includes(r.id));
	const put: Put = (patch) => {
		const next = { ...p, ...patch };
		setEmuProfile(next);
		// a setting put back to "leave as is" cannot stay pinned
		for (const r of ALL_ROWS) if (!r.set(next) && (r.field ? fields.includes(r.field) : xs.includes(r.id))) (r.field ? setEmuAutoField(r.field, false) : setEmuAutoExtra(r.id, false));
		notifyPrefChanged();
	};
	const pin = (rs: PRow[], on: boolean) => {
		for (const r of rs) (r.field ? setEmuAutoField(r.field, on) : setEmuAutoExtra(r.id, on));
		notifyPrefChanged();
	};
	const c: Ctx = { p, put, pinned: isPinned, auto, pin };
	const rows = getRows().filter((r) => r.installs.length);
	const scanned = lastScan() > 0;
	const differing = rows.map((r) => ({ row: r, what: unique(r.installs.flatMap((i) => differences(i, p))), fams: unique(r.installs.map((i) => i.family)) as Family[] })).filter((x) => x.what.length);
	const setRows = ALL_ROWS.filter((r) => r.set(p));
	const pinnedN = setRows.filter(isPinned).length;
	const nm = p.username.trim() || 'Player';
	const id = p.steamidMode === 'mine' ? (mySteamIds()?.id64 ? 'Your own Steam ID' : 'Your Steam ID') : p.steamidMode === 'custom' ? (ID_OK(p.steamidCustom) ? 'A custom Steam ID' : 'Custom ID not set yet') : 'Each game’s own Steam ID';
	const lang = p.language === 'keep' ? 'each game’s own language' : p.language === 'steam' ? 'Steam’s language' : p.language.replace(/^./, (x) => x.toUpperCase());
	const resetAll = () => {
		setEmuProfile({ ...EMU_PROFILE_DEFAULT, extra: {} });
		getEmuAutoFields().forEach((f) => setEmuAutoField(f, false));
		getEmuAutoExtras().forEach((x) => setEmuAutoExtra(x, false));
		notifyPrefChanged();
		return 'Profile reset';
	};
	const query = q.trim().toLowerCase();
	const hits = query ? ALL_ROWS.filter((r) => `${r.label} ${r.tip}`.toLowerCase().includes(query)).slice(0, 60) : null;
	const all = ADVANCED.parts.length ? [...TOPICS, ADVANCED] : TOPICS;
	const cur = all.find((t) => t.id === topic);
	const hero = useExampleGame();

	const banner = (
		<div className="gw-sf gwe-hero">
			<div className="gwe-bgi">{hero ? <Img src={heroUrl(hero, 'png')} fallback={heroUrl(hero, 'jpg')} /> : null}</div>
			<ProfileAvatar p={p} cls="gwe-av" />
			<div className="gwe-hb">
				<b>{nm}</b>
				<span>{id}, {lang}</span>
				<div className="gwe-st">
					<span><b>{setRows.length}</b> set</span>
					<span><b>{pinnedN}</b> always replaced</span>
					{rows.length > 0 && <span><b>{rows.length}</b> game{rows.length === 1 ? '' : 's'} use it</span>}
				</div>
			</div>
			{scanned ? (
				differing.length > 0 ? (
					<button type="button" className="gs-btn pri" onClick={() => (setGamesFilter('differ'), nav.go('emu.egames'))}>Review {differing.length} game{differing.length === 1 ? '' : 's'} that differ</button>
				) : (
					<span className="gwe-ok">Every game matches</span>
				)
			) : (
				<button type="button" className="gs-btn pri" onClick={() => void scanLibrary()}>Scan games</button>
			)}
		</div>
	);

	const topicBar = cur && (
		<div className="gwe-bar2">
			<button type="button" className="gs-btn" onClick={() => (setTopic(''), setOnly(false))}><Ic n="left" />Profile</button>
			<h2>{cur.t}</h2>
			<span className="gwe-dsc">{cur.d}</span>
			<i className="gs-sp" />
			<button type="button" className={`gwe-chip ${only ? 'on' : ''}`} aria-pressed={only} onClick={() => setOnly(!only)}><Ic n="check" />Only what I set, {countSet(cur, p)}</button>
			<span className="gwe-step">
				{[-1, 1].map((d) => {
					const n = all[(all.indexOf(cur) + all.length + d) % all.length];
					return <button key={d} type="button" className="gwe-ico" aria-label={`${d < 0 ? 'Previous' : 'Next'} topic: ${n.t}`} data-tip={n.t} onClick={() => setTopic(n.id)}><Ic n={d < 0 ? 'left' : 'right'} /></button>;
				})}
			</span>
		</div>
	);

	return (
		<div className="gwe gwe-pf" ref={top}>
			{!cur && banner}
			{!cur && (
				<div className="gwe-tools">
					<div className="gs-search gwe-q wide">
						<input value={q} placeholder={`Search ${ALL_ROWS.length} settings`} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 12 }} spellCheck={false} autoComplete="off" />
					</div>
					<i className="gs-sp" />
					<label className="gwe-auto" data-tip="Brings a game in line with your profile when you open its page. Its files are backed up first.">
						<span>Apply by itself</span>
						<Sw on={getEmuAuto()} label="Apply the profile by itself" onChange={(v) => (setEmuAuto(v), ui.saved())} />
					</label>
					{differing.length > 0 && <ApplyAll list={differing} ask={ui.ask} label={`Apply to ${differing.length} game${differing.length === 1 ? '' : 's'}…`} />}
					<ActBtn a={{ label: 'Reset profile…', ghost: true, danger: true, confirm: { title: 'Reset the profile?', text: `Every setting goes back to “${LEAVE}” and “Always replace” is cleared. Games are not changed.`, ok: 'Reset', danger: true }, run: resetAll }} cls="" />
				</div>
			)}
			{hits && !cur ? (
				<section className="gwe-sec">
					<h3>Search <small>{hits.length} match{hits.length === 1 ? '' : 'es'}</small></h3>
					{hits.length ? <div className="gw-sf gwe-rows">{hits.map((r) => <Row key={r.id} item={frontItem(r.id, r.label)} c={c} />)}</div> : <p className="gwe-none">Nothing matches that.</p>}
				</section>
			) : cur ? (
				<>
					{topicBar}
					<div className={cur.pv ? 'gwe-epg' : 'gwe-ecols'}>
						<div className="gwe-stack">
							{cur.parts.map((pt) => {
								const items = only ? pt.items.filter((i) => i.ids.some((i2) => ROWS[i2]?.set(p))) : pt.items;
								return items.length ? <Part key={pt.h} h={pt.h} items={items} c={c} /> : null;
							})}
							{only && countSet(cur, p) === 0 && <p className="gwe-none">Nothing set here yet.</p>}
						</div>
						{cur.pv && (
							<div className="gwe-stick">
								<EmuPreview k={cur.pv} p={p} />
								<p>{cur.pv === 'pop' ? 'Faint controls show the emulator’s own value. Move one to set it.' : cur.pv === 'look' ? 'The second button shows “pointer over”, the third “pressed”.' : 'The frame rate and the buttons follow the settings on the left.'}</p>
							</div>
						)}
					</div>
				</>
			) : (
				<>
					<div className="gwe-cols">
						<section className="gwe-sec">
							<h3>You</h3>
							<div className="gw-sf gwe-rows">{[['username', 'Player name'], ['steamid', 'Steam ID'], ['avatar', 'Picture'], ['language', 'Language']].map(([i, l]) => <Row key={i} item={frontItem(i, l)} c={c} />)}</div>
						</section>
						<section className="gwe-sec">
							<h3>In the game</h3>
							<div className="gw-sf gwe-rows">{[['overlay', 'Emulator overlay'], ['offline', 'Offline mode'], ['popups', 'Emulator’s own unlock pop-ups'], ['saves', 'Save folder name'], [FRONT[8], 'Save folder']].map(([i, l]) => <Row key={i} item={frontItem(i, l)} c={c} />)}</div>
						</section>
					</div>
					<section className="gwe-sec">
						<h3>Everything else, by topic</h3>
						{[true, false].map((vis) => (
							<div key={String(vis)} className={`gwe-topics ${vis ? 'vis' : ''}`}>
								{all.filter((t) => !!t.pv === vis).map((t) => {
									const n = countSet(t, p);
									return (
										<button key={t.id} type="button" className="gw-sf gwe-tp" onClick={() => setTopic(t.id)}>
											{t.pv ? <span className="gwe-mini" aria-hidden="true"><EmuPreview k={t.pv} p={p} mini /></span> : <Ic n={t.icon} />}
											<span className="gwe-tx2">
												<b>{t.t}</b>
												<small>{t.d}</small>
												<em>{countAll(t)} settings{n > 0 && <u>{n} set</u>}</em>
											</span>
										</button>
									);
								})}
							</div>
						))}
					</section>
					<p className="gwe-help">Faint means the game keeps its own value. <span className="gwe-pk on"><svg viewBox="0 0 24 24">{PIN.props.children}</svg></span> writes a setting to every game each time, even when you apply by hand. Files are backed up first.</p>
				</>
			)}
		</div>
	);
}
