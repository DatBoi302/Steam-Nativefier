import { useLayoutEffect, useRef, useState } from 'react';
import { famName, steered, wearTuned, busyTuned } from './stylizer';
import { openCar, openFly, type CarItem, type FlyItem } from './studioFly';
import { PiecesPanel } from './studioPieces';
import { useStudio, type Tab } from './studioState';
import { TunePanel } from './studioTune';
import { BUSY_TEXT, FanStack, flyParts, GROUP_SHORT, I, WEAR_TEXT } from './studioV2Parts';

/**
 * The right column of the studio in Stylize mode: Look (Wear / Busy / Style fan stacks that fly their cards into the workspace, Quick looks), Tune (every
 * setting the engine offers) and Pieces (what may be printed), with the generation controls in the footer. The design is the approved mock-up
 * (Docs/mockups/stylizer-v2-b2.html): markup, class names and timings follow it; the cards fly through `studioFly.ts`.
 */

const TABS: Tab[] = ['look', 'tune', 'pieces'];
const TAB_NAME: Record<Tab, string> = { look: 'Look', tune: 'Tune', pieces: 'Pieces' };
const PRESET_ORDER = ['Surprise me', "Collector's edition", 'Video-store rental', 'Mint on the shelf', 'Beat-up basement tape', '80s graphic', 'Minimal & moody', 'Color-match artwork'];
const QDESC: Record<string, string> = {
	'Surprise me': 'Anything goes. The art director picks from your picture.',
	"Collector's edition": 'Logo on the art, colour-matched spine, one sticker at most.',
	'Video-store rental': 'Rental stickers, scuffs and shelf wear.',
	'Mint on the shelf': 'Barely touched, one small mark.',
	'Beat-up basement tape': 'Stains, creases and torn edges.',
	'80s graphic': 'Ribbon, bars, grid and sunset covers.',
	'Minimal & moody': 'Quiet covers, no stickers.',
	'Color-match artwork': 'Spine and accents pick up the artwork’s colours.',
};
const QDEFAULT = 'Pick a starting point, then fine-tune it in Tune.';

/** The stack order of a Wear / Busy fan: the chosen card in front, the rest behind it, "All" at the very back. */
function depthOrder<T extends { id: string }>(items: T[], sel: string): T[] {
	const cur = items.find((o) => o.id === sel);
	const rest = items.filter((o) => o.id !== sel && o.id !== 'all');
	const all = items.find((o) => o.id === 'all');
	return [cur, ...rest, ...(sel !== 'all' && all ? [all] : [])].filter((x): x is T => !!x);
}

function LookPanel() {
	const s = useStudio();
	const { opts, cfg, cards, look } = s;
	const [pseg, setPseg] = useState<'q' | 'm'>('q');
	const [hover, setHover] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [name, setName] = useState('');
	if (!opts || !cfg) return null;
	if (opts.outdated)
		return (
			<div className="banner">
				<I n="info" />
				<span>
					This Stylizer ({opts.version || 'old'}) is older than the one this window is made for (2.0.3): the Wear, Busy and Style cards need the new one. Install the new package from the card in the middle.
				</span>
			</div>
		);
	const wearItems = [...opts.wearCards.filter((o) => o.id === 'all'), ...opts.wearCards.filter((o) => o.id !== 'all')];
	const busyItems = [...opts.busyCards.filter((o) => o.id === 'all'), ...opts.busyCards.filter((o) => o.id !== 'all')];
	const fromPreset = !!s.preset && !!opts.presets[s.preset]; // a Quick look or a saved preset put its values in Tune: say so instead of blaming the user
	const wOver = wearTuned(cfg, opts);
	const bOver = busyTuned(cfg);
	const famLabel = (f: string) => famName(f);
	const grpLabel = (id: string) => GROUP_SHORT[id] ?? opts.groups.find((g) => g.id === id)?.label ?? id;
	const styleLabel = cfg.custom ? `Custom (${cfg.fams.length} types)` : look.style.g === 'all' ? 'All styles' : look.style.f ? famLabel(look.style.f) : grpLabel(look.style.g);
	const groupOf = (id: string) => opts.groups.find((g) => g.id === id)!;

	const openCards = (kind: 'wear' | 'busy', stk: HTMLElement) => {
		const fp = flyParts(s);
		if (!fp || !s.styleReady) return;
		const list = kind === 'wear' ? wearItems : busyItems;
		const text = kind === 'wear' ? WEAR_TEXT : BUSY_TEXT;
		const items: FlyItem[] = list.map((o) => ({ id: o.id, label: text[o.id]?.[0] ?? o.label, desc: text[o.id]?.[1] ?? '', img: cards[`${kind}/${o.id}`] }));
		const rest = Array.from({ length: items.length - 1 }, (_, i) => i + 1);
		openFly({
			...fp,
			stk,
			title: kind === 'wear' ? 'Wear' : 'Busy',
			sub: kind === 'wear' ? 'How beaten-up the cover looks. Same game, same seed: only the wear changes.' : 'How much print the cover carries. Same game, same seed: only the print changes.',
			items,
			cur: look[kind],
			rows: [rest, [0]],
			lab: 44,
			stackOrder: depthOrder(list, look[kind]).map((o) => o.id),
			onPick: (id) => s.setLook({ [kind]: id }),
		});
	};
	const openGroup = (gid: string, stk: HTMLElement) => {
		const fp = flyParts(s);
		if (!fp || !s.styleReady) return;
		const g = groupOf(gid);
		const n = g.families.length;
		const cols = n <= 4 ? n : Math.ceil(n / 2);
		const items: FlyItem[] = [{ id: '*', label: 'Any of these', desc: `Any of the ${n} families`, any: g.families.slice(0, 3).map((f) => cards['fam/' + f]).filter(Boolean) }, ...g.families.map((f) => ({ id: f, label: famLabel(f), img: cards['fam/' + f] }))];
		const rows: number[][] = [];
		for (let i = 0; i < n; i += cols) rows.push(Array.from({ length: Math.min(cols, n - i) }, (_, j) => 1 + i + j));
		rows.push([0]);
		openFly({ ...fp, stk, title: grpLabel(gid), sub: `${n} families. Same game, same seed: only the style changes.`, items, cur: look.style.g === gid && !cfg.custom ? look.style.f || '*' : null, rows, lab: 38, onPick: (id) => s.pickStyle(gid, id === '*' ? null : id) });
	};
	const openAll = (stk: HTMLElement) => {
		const fp = flyParts(s);
		if (!fp || !s.styleReady) return;
		const flat = opts.groups.flatMap((g) => g.families.map((f) => ({ f, g: g.id })));
		const items: CarItem[] = [
			{ id: '*', label: 'Any style', sub: `The art director picks from all ${opts.families.length} families`, g: null, any: ['collector', 'sunset', 'noir'].map((f) => cards['fam/' + f]).filter(Boolean) },
			...flat.map((x) => ({ id: x.f, label: famLabel(x.f), g: x.g, img: cards['fam/' + x.f], sub: `${groupOf(x.g).label} · ${groupOf(x.g).families.indexOf(x.f) + 1} of ${groupOf(x.g).families.length}` })),
		];
		const cur = look.style.g === 'all' || cfg.custom ? 0 : Math.max(0, items.findIndex((x) => x.id === (look.style.f || groupOf(look.style.g).families[0])));
		openCar({ ...fp, stk, items, groups: opts.groups.map((g) => ({ id: g.id, label: grpLabel(g.id) })), cur, title: 'All styles', sub: `${opts.families.length} families in ${opts.groups.length} groups. Scroll, drag or use the arrows, click the card in front to pick it.`, onPick: (id, g) => (id === '*' ? s.pickStyle('all', null) : s.pickStyle(g!, id)) });
	};

	const stack = (kind: 'wear' | 'busy') => {
		const list = kind === 'wear' ? wearItems : busyItems;
		const sel = look[kind];
		const cur = list.find((o) => o.id === sel) ?? list[0];
		const text = kind === 'wear' ? WEAR_TEXT : BUSY_TEXT;
		const over = kind === 'wear' ? wOver : bOver;
		return (
			<div>
				<h5 className="sh">{kind === 'wear' ? 'Wear' : 'Busy'}</h5>
				<FanStack imgs={depthOrder(list, sel).map((o) => cards[`${kind}/${o.id}`])} cw={80} sw={190} sh={124} sel={sel !== 'all'} sp={1.5} kind={kind} label={`${kind}: ${cur.label}. Choose.`} onOpen={(el) => openCards(kind, el)} />
				<div className={`slab ${sel !== 'all' ? 'on' : ''}`}>
					<b>{text[cur.id]?.[0] ?? cur.label}</b>
					<span className={over ? 'ov' : ''}>{over ? (fromPreset ? 'set by the preset' : kind === 'wear' ? 'overridden by Tune' : 'pinned in Tune') : 'click to choose'}</span>
				</div>
			</div>
		);
	};
	const styleStack = (id: string, label: string, sub: string, imgs: Array<string | null | undefined>, count: number, sel: boolean) => (
		<div key={id}>
			<FanStack imgs={imgs} cw={46} sw={104} sh={74} sel={sel} count={count} sp={1.5} kind="style" gid={id} label={`${label}. Choose.`} onOpen={(el) => (id === 'all' ? openAll(el) : openGroup(id, el))} />
			<div className={`slab ${sel ? 'on' : ''}`}>
				<b style={{ fontSize: 11 }}>{label}</b>
				<span>{sub}</span>
			</div>
		</div>
	);
	const quick = Object.keys(opts.presets).sort((a, b) => (PRESET_ORDER.indexOf(a) + 1 || 99) - (PRESET_ORDER.indexOf(b) + 1 || 99));
	const sv = (n: string) => {
		s.savePreset(n);
		setSaving(false);
		setName('');
	};
	return (
		<>
			<div className="two">
				{stack('wear')}
				{stack('busy')}
			</div>
			<div className="sect">
				<h5 className="sh">
					Style <em>{look.style.g === 'all' && !cfg.custom ? '' : styleLabel}</em>
				</h5>
				<div className="stkgrid">
					{styleStack('all', 'All styles', `${opts.families.length} families`, ['collector', 'sunset', 'noir', 'paperback'].map((f) => cards['fam/' + f]), opts.families.length, look.style.g === 'all' && !cfg.custom)}
					{opts.groups.map((g) => {
						const on = look.style.g === g.id && !cfg.custom;
						const fams = g.families.slice(0, 4);
						const list = on && look.style.f ? [look.style.f, ...fams.filter((f) => f !== look.style.f)].slice(0, 4) : fams;
						return styleStack(g.id, grpLabel(g.id), on && look.style.f ? famLabel(look.style.f) : `${g.families.length} families`, list.map((f) => cards['fam/' + f]), g.families.length, on);
					})}
				</div>
			</div>
			<div className="sect" style={{ marginBottom: 0 }}>
				<h5 className="sh">
					Presets{' '}
					<span className="seg">
						<span className={pseg === 'q' ? 'on' : ''} onClick={() => setPseg('q')}>
							Quick looks
						</span>
						<span className={pseg === 'm' ? 'on' : ''} onClick={() => setPseg('m')}>
							Mine
						</span>
					</span>
				</h5>
				{pseg === 'q' ? (
					<div>
						<div className="chips" id="quick" style={{ gap: 5 }}>
							{quick.map((q) => (
								<button key={q} type="button" className={`ch ${s.preset === q ? 'on' : ''}`} onClick={() => s.pickPreset(q, opts.presets[q])} onMouseEnter={() => setHover(q)} onMouseLeave={() => setHover(null)}>
									{q}
								</button>
							))}
						</div>
						<div className="hint" style={{ minHeight: 14, marginTop: 5 }}>
							{QDESC[hover ?? s.preset] ?? QDEFAULT}
						</div>
					</div>
				) : (
					<div>
						{s.userPresets.length === 0 && <div className="mut tiny">None yet. Set things up, then save them here.</div>}
						<div className="chips" style={{ gap: 5 }}>
							{s.userPresets.map((p) => (
								<span key={p.name} style={{ display: 'inline-flex', gap: 2 }}>
									<button type="button" className={`ch ${s.preset === p.name ? 'on' : ''}`} onClick={() => s.pickPreset(p.name, p)}>
										{p.name}
									</button>
									<button type="button" className="ch num" title="Delete this preset" aria-label={`Delete ${p.name}`} onClick={() => s.removePreset(p.name)}>
										<I n="x" />
									</button>
								</span>
							))}
						</div>
						{saving ? (
							<div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
								<input className="txt2" style={{ flex: 1 }} value={name} placeholder="Name of the preset" autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sv(name)} />
								<button type="button" className="btn pri sm" onClick={() => sv(name)}>
									Save
								</button>
							</div>
						) : (
							<button type="button" className="btn sm acc" style={{ marginTop: 7 }} onClick={() => setSaving(true)}>
								<I n="check" /> Save current settings as a preset…
							</button>
						)}
					</div>
				)}
			</div>
		</>
	);
}

function Footer() {
	const s = useStudio();
	const { opts, cfg, look, sess } = s;
	const [spun, setSpun] = useState(false);
	const ready = !!s.selCover && s.selCover.state === 'ready';
	const multi = s.cms && s.csel.length >= 2;
	const nSave = s.cms && s.csel.length ? s.csel.length : 1;
	const noPic = s.installed && !s.poolIds.length;
	const nudge = s.dirty && !sess.busy;
	const via = s.preset && opts?.presets[s.preset] ? 'from the preset' : 'set in Tune';
	const wearLabel = !opts || !cfg ? '' : wearTuned(cfg, opts) ? via : WEAR_TEXT[look.wear]?.[0] ?? look.wear;
	const busyLabel = !opts || !cfg ? '' : busyTuned(cfg) ? via : BUSY_TEXT[look.busy]?.[0] ?? look.busy;
	const styleLabel = !cfg || !opts ? '' : cfg.custom ? `Custom (${cfg.fams.length})` : look.style.g === 'all' ? 'All styles' : look.style.f ? famName(look.style.f) : GROUP_SHORT[look.style.g] ?? look.style.g;
	const gen = () => {
		setSpun(true);
		setTimeout(() => setSpun(false), 700);
		s.generate();
	};
	const off = !s.installed || noPic || !opts || !cfg;
	return (
		<div className="rfoot">
			<div className="lookline">
				<span>Look</span>
				<b>{wearLabel}</b>·<b>{styleLabel}</b>·<b>{busyLabel}</b>
			</div>
			<div className="gengrp">
				<button type="button" className={`btn gen ${nudge ? 'nudge' : ''} ${spun ? 'spun' : ''} ${off ? 'dis' : ''}`} onClick={gen} title="New covers with these settings">
					<I n="refresh" className="spin" />
					{sess.busy ? `Making ${Math.min(sess.done + 1, Math.max(sess.total, 1))} / ${sess.total}…` : 'Generate'}
				</button>
				{sess.busy ? (
					<button type="button" className="btn" onClick={s.stop} title="Stop after the current cover. Finished ones are kept">
						<I n="x" />
						Stop
					</button>
				) : (
					<button type="button" className={`btn dice ${off ? 'dis' : ''}`} onClick={s.surprise} title="A random look (Wear, Busy and Style), new covers">
						<I n="dice" />
						Surprise me
					</button>
				)}
				<span className="vsep" />
				<span className="cnt">
					<span className="mut tiny">{s.pool.length > 1 ? 'Per picture' : 'Covers'}</span>
					<span className="seg">
						{[6, 9, 12].map((v) => (
							<span key={v} className={s.n === v ? 'on' : ''} onClick={() => s.setN(v)}>
								{v}
							</span>
						))}
					</span>
				</span>
			</div>
			<div className="row acts">
				<button type="button" className={`btn pri ctr ${multi || !ready || s.applying ? 'dis' : ''}`} style={{ flex: 2 }} onClick={() => void s.applyStyle()} title={multi ? 'Select one cover to apply' : `Apply the selected cover to ${s.name}`}>
					{s.applying ? 'Applying…' : s.applied ? '✓ Applied' : 'Apply'}
				</button>
				<button type="button" className="btn ctr" style={{ flex: 1 }} onClick={() => void s.resetStyle()} title="Put the previous picture back">
					Reset
				</button>
				<button type="button" className={`btn ctr ${ready ? '' : 'dis'}`} style={{ flex: 1 }} onClick={() => void s.saveCovers()} title={nSave > 1 ? `Save ${nSave} covers as a zip` : 'Save as a 600×900 PNG'}>
					{nSave > 1 ? `Save ${nSave} PNGs…` : 'Save PNG…'}
				</button>
			</div>
		</div>
	);
}

export function SettingsLayer() {
	const s = useStudio();
	const tabs = useRef<HTMLDivElement>(null);
	const [ind, setInd] = useState({ left: 0, width: 0 });
	const n = s.cfg && s.opts ? steered(s.cfg, s.opts) : 0;
	useLayoutEffect(() => {
		const a = tabs.current?.querySelector<HTMLElement>('[data-t].on');
		if (a) setInd({ left: a.offsetLeft, width: a.offsetWidth });
	}, [s.tab, n > 0]);
	const at = TABS.indexOf(s.tab);
	const cls = (t: Tab) => (t === s.tab ? 'on' : TABS.indexOf(t) < at ? 'before' : '');
	return (
		<div className="gv2 gv2-col">
			<div className="rtabs" ref={tabs} role="tablist">
				{TABS.map((t) => (
					<span key={t} data-t={t} role="tab" aria-selected={t === s.tab} className={t === s.tab ? 'on' : ''} onClick={() => s.setTab(t)}>
						{TAB_NAME[t]}
						{t === 'tune' && n > 0 && (
							<em key={n} className="bdg on">
								{n}
							</em>
						)}
					</span>
				))}
				<i className="ind" style={{ left: ind.left, width: ind.width }} />
				<button type="button" className="x" aria-label="Close (Esc)" title="Close (Esc)" onClick={s.close}>
					<I n="x" />
				</button>
			</div>
			<div className="rbody">
				<div className={`panel ${cls('look')}`} data-p="look">
					<LookPanel />
				</div>
				<div className={`panel scroll ${cls('tune')}`} data-p="tune">
					<TunePanel />
				</div>
				<div className={`panel scroll ${cls('pieces')}`} data-p="pieces">
					<PiecesPanel />
				</div>
			</div>
			<Footer />
		</div>
	);
}
