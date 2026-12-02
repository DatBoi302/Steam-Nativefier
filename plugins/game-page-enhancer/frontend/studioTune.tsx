import { useRef, useState, type ReactNode } from 'react';
import { ACCENTS, famName, GROUP_ORDER, valueName, type Cfg, type Ctl, type Opts, steered } from './stylizer';
import { popHide, popShow } from './studioFly';
import { useStudio } from './studioState';
import { Chev, flyParts, GROUP_SHORT, I } from './studioV2Parts';

/**
 * The Tune tab: every setting the engine offers, built from its own schema (labels, hints, value names, which cover types use it, what it needs).
 * Anything steered here is a hard pin that wins over the Look tab's cards (see `buildJob` in stylizer.ts). The design is the approved mock-up.
 */

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const nm = (c: Ctl, v: unknown) => c.valueLabels[String(v)] ?? valueName(c.field, v);
const famTag = (fam: string[]) => (fam.length > 2 ? `${fam.length} covers` : fam.map(famName).join(', '));
const famList = (fam: string[] | null) => (fam ? fam.map(famName).join(', ') : 'every cover type');
const RANGE: Record<string, { step: number; ends: [string, string]; single?: boolean }> = { wear: { step: 0.1, ends: ['barely touched', 'wrecked'] }, busy: { step: 0.05, ends: ['clean', 'loaded'], single: true } };

/** Is a control steered (pinned) right now? */
function steeredOf(c: Ctl, cfg: Cfg, o: Opts): boolean {
	if (c.kind === 'multi') return c.field === 'profile' ? cfg.profiles.length < o.profiles.length : c.field === 'labels' ? cfg.labels.length < o.labels.length : false;
	if (c.kind === 'range' && c.field === 'wear') return cfg.wear[0] > o.wearRange[0] || cfg.wear[1] < o.wearRange[1];
	return c.field in cfg.pins;
}
/** The cfg with one control back to random. */
function cleared(c: Ctl, cfg: Cfg, o: Opts): Cfg {
	if (c.kind === 'multi') return c.field === 'profile' ? { ...cfg, profiles: [...o.profiles] } : { ...cfg, labels: [...o.labels] };
	if (c.kind === 'range' && c.field === 'wear') return { ...cfg, wear: [...o.wearRange] };
	const pins = { ...cfg.pins };
	delete pins[c.field];
	return { ...cfg, pins };
}
function pinText(c: Ctl, cfg: Cfg, o: Opts): ReactNode {
	const v = cfg.pins[c.field];
	if (c.kind === 'multi') return c.field === 'profile' ? `${cfg.profiles.length} of ${o.profiles.length}` : `${cfg.labels.length} of ${o.labels.length}`;
	if (c.kind === 'range') return c.field === 'busy' ? String(v) : `${cfg.wear[0].toFixed(1)} – ${cfg.wear[1].toFixed(1)}`;
	if (c.kind === 'bool') return v ? 'On' : 'Off';
	if (c.kind === 'color') return <i className="dot" style={{ background: String(v) }} />;
	return nm(c, v);
}

/** 0 = the control works, 1 = depends on another control that is not pinned (so it may or may not), 2 = the pinned choice makes it do nothing (schema `requires`, 2.0.3). */
function reqState(c: Ctl, fams: Set<string>, pins: Cfg['pins']): number {
	if (!c.requires) return 0;
	const req = c.requires;
	const fs = Object.keys(req).filter((f) => fams.has(f));
	const own = c.families ? c.families.filter((f) => fams.has(f)) : [];
	if (own.some((f) => !req[f])) return 0;
	let unmet = 0;
	let unk = 0;
	for (const f of fs) {
		for (const k of Object.keys(req[f])) {
			const v = pins[k];
			if (v === undefined) unk = 1;
			else if (!req[f][k].includes(String(v))) unmet = 1;
			else break; // this family's requirement is met
		}
	}
	return fs.length && unmet && !unk ? 2 : unk ? 1 : 0;
}

function Slider({ min, max, step, dual, value, on, ends, onCommit }: { min: number; max: number; step: number; dual: boolean; value: [number, number]; on: boolean; ends: [string, string]; onCommit: (v: [number, number] | null) => void }) {
	const [live, setLive] = useState<[number, number] | null>(null);
	const [drag, setDrag] = useState(-1);
	const ref = useRef<HTMLDivElement>(null);
	const liveRef = useRef<[number, number] | null>(null);
	const which = useRef(1);
	const cur = live ?? value;
	const fmt = (x: number) => x.toFixed(step < 0.1 ? 2 : 1);
	const lo = dual ? cur[0] : min;
	const hi = cur[1];
	const pc = (x: number) => ((x - min) / (max - min)) * 100;
	const valAt = (e: { clientX: number }) => {
		const r = ref.current!.getBoundingClientRect();
		return +(Math.round((min + clamp((e.clientX - r.left) / r.width, 0, 1) * (max - min)) / step) * step).toFixed(2);
	};
	const move = (e: { clientX: number }) => {
		const x = valAt(e);
		const p = liveRef.current ?? [...value];
		const next: [number, number] = [p[0], p[1]];
		if (dual) {
			if (which.current === 0) next[0] = Math.min(x, next[1]);
			else next[1] = Math.max(x, next[0]);
		} else {
			next[0] = min;
			next[1] = x;
		}
		liveRef.current = next;
		setLive(next);
	};
	const thumbs = dual ? [0, 1] : [1];
	return (
		<>
			<div
				className="sl"
				ref={ref}
				onPointerDown={(e) => {
					const v = valAt(e);
					const p = value;
					which.current = dual ? (Math.abs(v - p[0]) <= Math.abs(v - p[1]) ? 0 : 1) : 1;
					liveRef.current = [p[0], p[1]];
					(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
					setDrag(which.current);
					move(e);
				}}
				onPointerMove={(e) => {
					if (drag >= 0) move(e);
				}}
				onPointerUp={() => {
					const c = liveRef.current;
					setDrag(-1);
					if (!c) return;
					liveRef.current = null;
					const full = dual ? c[0] <= min && c[1] >= max : c[1] >= max;
					onCommit(full ? null : c);
					setLive(null);
				}}
			>
				<div className="trk" />
				<div className="fill" style={{ left: pc(lo) + '%', width: Math.max(0, pc(hi) - pc(lo)) + '%' }} />
				{thumbs.map((i) => (
					<div key={i} className={`th ${drag === i ? 'drag' : ''}`} style={{ left: pc(i ? hi : lo) + '%' }}>
						<span className="v">{fmt(i ? hi : lo)}</span>
					</div>
				))}
			</div>
			<div className="rend">
				<span>{ends[0]}</span>
				<b>{dual ? `${fmt(lo)} – ${fmt(hi)}${!on && !live ? ' (any)' : ''}` : !on && !live ? '(any)' : fmt(hi)}</b>
				<span>{ends[1]}</span>
			</div>
		</>
	);
}

function Control({ c, fams, hidden }: { c: Ctl; fams: Set<string>; hidden: boolean }) {
	const s = useStudio();
	const { cfg, opts, cards, cardIdx } = s;
	const [rolling, setRolling] = useState(false);
	if (!cfg || !opts) return null;
	const on = steeredOf(c, cfg, opts);
	const famOk = !c.families || c.families.some((f) => fams.has(f));
	const rq = famOk ? reqState(c, fams, cfg.pins) : 0;
	const na = !famOk || rq === 2;
	const pin = (v: string | number | boolean | null) => s.setCfgSafe((x) => (v === null ? cleared(c, x, opts) : { ...x, pins: { ...x.pins, [c.field]: v } }));
	const pv = c.kind === 'choice' ? cardIdx?.optprev[c.field] : undefined;
	const opImg = (v: unknown) => (pv && pv.values.includes(String(v)) ? cards[`opt/${c.field}/${v}`] : null);
	const pop = (anchor: HTMLElement, o: { title: string; sub?: string; img?: string | null; body?: string }) => {
		const fp = flyParts(s);
		if (fp) popShow(fp.host, fp.column, anchor, o);
	};
	let reqText = '';
	if (rq > 0 && c.requires) {
		const f0 = Object.keys(c.requires).filter((f) => fams.has(f))[0];
		const [k0, vs] = Object.entries(c.requires[f0])[0];
		const kc = opts.controls.find((x) => x.field === k0);
		reqText = (rq === 2 ? 'Does nothing with the current ' : 'Only works when ') + (kc ? kc.label : k0) + (rq === 2 ? ' choice. Needs: ' : ' is: ') + vs.map((v) => (kc ? nm(kc, v) : v)).join(' / ') + '.';
	}
	let body: ReactNode = null;
	if (c.kind === 'choice' || c.kind === 'bool' || c.kind === 'count') {
		const vals: Array<string | number | boolean> = c.kind === 'bool' ? [true, false] : (c.values as Array<string | number>);
		body = (
			<div className={`chips ${pv ? 'pvs' : ''}`}>
				{vals.map((v) => {
					const picked = on && cfg.pins[c.field] === v;
					const img = c.kind === 'choice' ? opImg(v) : null;
					if (img)
						return (
							<button key={String(v)} type="button" className={`ch pv ${picked ? 'on' : ''}`} onClick={() => pin(picked ? null : v)} onMouseEnter={(e) => pop(e.currentTarget, { title: nm(c, v), sub: `${c.label} · on ${famName(pv!.family)}`, img, body: 'Same game, same seed: only this option changes.' })} onMouseLeave={() => popHide()}>
								<span className="pi" style={{ backgroundImage: `url(${img})` }} />
								<small>{nm(c, v)}</small>
							</button>
						);
					return (
						<button key={String(v)} type="button" className={`ch ${c.kind === 'count' ? 'num' : ''} ${picked ? 'on' : ''}`} onClick={() => pin(picked ? null : v)}>
							{c.kind === 'bool' ? (v ? 'On' : 'Off') : c.kind === 'count' ? String(v) : nm(c, v)}
						</button>
					);
				})}
			</div>
		);
	} else if (c.kind === 'multi') {
		const list = c.field === 'profile' ? cfg.profiles : cfg.labels;
		const all = c.field === 'profile' ? opts.profiles : opts.labels;
		body = (
			<div className="chips">
				{(c.values as string[]).map((v) => (
					<button
						key={v}
						type="button"
						className={`ch ${list.includes(v) ? 'on' : ''}`}
						onClick={() =>
							s.setCfgSafe((x) => {
								const cur = c.field === 'profile' ? x.profiles : x.labels;
								const has = cur.includes(v);
								let next = has ? cur.filter((q) => q !== v) : [...cur, v];
								if (!next.length) next = cur;
								return c.field === 'profile' ? { ...x, profiles: next.length >= all.length ? [...all] : next } : { ...x, labels: next.length >= all.length ? [...all] : next };
							})
						}
					>
						{nm(c, v)}
					</button>
				))}
			</div>
		);
	} else if (c.kind === 'color') {
		body = (
			<div className="swa">
				{ACCENTS.map((a) => (
					<button key={a} type="button" className={cfg.pins[c.field] === a ? 'on' : ''} style={{ background: a, color: a }} title={a} aria-label={a} onClick={() => pin(cfg.pins[c.field] === a ? null : a)} />
				))}
			</div>
		);
	} else if (c.kind === 'range') {
		const R = RANGE[c.field] ?? { step: 0.1, ends: ['', ''] as [string, string] };
		const [min, max] = c.field === 'wear' ? opts.wearRange : [Number(c.values[0]), Number(c.values[1])];
		const value: [number, number] = c.field === 'wear' ? cfg.wear : [min, typeof cfg.pins.busy === 'number' ? cfg.pins.busy : max];
		body = (
			<Slider
				min={min}
				max={max}
				step={R.step}
				dual={!R.single}
				value={value}
				on={on}
				ends={R.ends}
				onCommit={(v) => {
					if (c.field === 'wear') s.setCfgSafe((x) => ({ ...x, wear: v ? [v[0], v[1]] : [...opts.wearRange] }));
					else pin(v ? v[1] : null);
				}}
			/>
		);
	}
	const hintOn = c.field === 'labels_max' || c.field === 'busy';
	const auto = c.field === 'spine_match' ? 'auto' : c.field === 'claims' ? 'off' : 'random'; // made-up marks are never drawn unless asked for
	return (
		<div className={`ctl ${on ? 'on' : ''} ${na ? 'na' : ''} ${rq > 0 && famOk ? 'rq' : ''} ${rolling ? 'rolling' : ''} ${hidden ? 'hide' : ''}`} data-f={c.field}>
			<div className="cl">
				<span>{c.label}</span>
				<button type="button" className="hi" aria-label="About this setting" onMouseEnter={(e) => pop(e.currentTarget, { title: c.label, sub: 'Used by ' + famList(c.families), body: c.hint })} onMouseLeave={() => popHide()}>
					<I n="info" />
				</button>
				{c.families && <i className="tag">{famTag(c.families)}</i>}
				<button
					className="st"
					type="button"
					title="Back to random"
					onClick={() => {
						setRolling(true);
						setTimeout(() => setRolling(false), 600);
						if (on) pin(null);
					}}
				>
					<I n={on ? 'pin' : 'dice'} />
					{on ? 'steered' : auto}
				</button>
			</div>
			<div className="body">{body}</div>
			{hintOn && <div className="hint">{c.hint}</div>}
			{c.kind === 'multi' && <div className="hint">Random among the ticked ones.</div>}
			{pv && <div className="hint pvn">Previews are shown on {famName(pv.family)} covers{pv.note ? ` (${pv.note})` : ''}.</div>}
			<div className="hint nah">Not used by the cover types chosen: it is skipped.</div>
			<div className="hint reqh">{reqText}</div>
		</div>
	);
}

function Acc({ name, steeredN, open, rt, adv, show, children }: { name: string; steeredN: number; open: boolean; rt: ReactNode; adv?: boolean; show: boolean; children: ReactNode }) {
	const s = useStudio();
	return (
		<section className={`ac ${steeredN > 0 ? 'has' : ''} ${open ? 'open' : ''}`} style={show ? undefined : { display: 'none' }}>
			<header onClick={() => s.setOpenAcc(s.openAcc.includes(name) ? s.openAcc.filter((x) => x !== name) : [...s.openAcc, name])}>
				<span className="gi">
					<I n={name} />
				</span>
				<b>{name}</b>
				{adv && <span className="adv">rarely needed</span>}
				<span className="rt">{rt}</span>
				<Chev />
			</header>
			<div className="ab">
				<div className="ai">{children}</div>
			</div>
		</section>
	);
}

export function TunePanel() {
	const s = useStudio();
	const { cfg, opts, cards } = s;
	const [only, setOnly] = useState(false);
	const [rolled, setRolled] = useState(false);
	const [cap, setCap] = useState('');
	if (!cfg || !opts) return null;
	const fams = new Set(cfg.fams);
	const total = opts.families.length;
	const n = steered(cfg, opts);
	const q = s.find.trim().toLowerCase();
	const force = !!q || only;
	const circ = 138.2;

	const chips: Array<{ k: string; v: ReactNode; fn: () => void }> = [];
	if (cfg.fams.length < total) chips.push({ k: 'Cover types', v: `${cfg.fams.length} of ${total}`, fn: () => s.pickStyle('all', null) });
	for (const c of opts.controls) if (steeredOf(c, cfg, opts)) chips.push({ k: c.label, v: pinText(c, cfg, opts), fn: () => s.setCfgSafe((x) => cleared(c, x, opts)) });

	// While every type is on (nothing looks picked) a click PICKS: it narrows to that type / group. A click used to switch the clicked one off, which read as inverted.
	const everyOn = fams.size >= total;
	const toggleFam = (f: string) => {
		if (everyOn) return s.setFams([f]);
		if (fams.has(f)) {
			if (fams.size > 1) s.setFams(cfg.fams.filter((x) => x !== f));
		} else s.setFams([...cfg.fams, f]);
	};
	const toggleGroup = (list: string[]) => {
		if (everyOn) return s.setFams([...list]);
		const all = list.every((f) => fams.has(f));
		if (all) {
			const rest = cfg.fams.filter((f) => !list.includes(f));
			if (rest.length) s.setFams(rest);
		} else s.setFams([...new Set([...cfg.fams, ...list])]);
	};

	// a newer engine may bring groups this build has never heard of: they follow the known ones (before Advanced) instead of vanishing
	const extraGroups = [...new Set(opts.controls.map((c) => c.group))].filter((g) => !GROUP_ORDER.includes(g) && g !== 'Advanced');
	const groupNames = [...GROUP_ORDER, ...extraGroups, 'Advanced'];
	let visibleAccs = 0;
	const accs = groupNames.map((gn) => {
		const cs = opts.controls.filter((c) => c.group === gn);
		if (!cs.length) return null;
		const hide = (c: Ctl) => !((!q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q) || c.field.includes(q)) && (!only || steeredOf(c, cfg, opts)));
		const vis = cs.filter((c) => !hide(c)).length;
		const st = cs.filter((c) => steeredOf(c, cfg, opts)).length;
		if (vis) visibleAccs++;
		return (
			<Acc key={gn} name={gn} steeredN={st} open={force ? true : s.openAcc.includes(gn)} rt={st ? <><em>{st}</em> steered</> : 'random'} adv={gn === 'Advanced'} show={vis > 0}>
				{cs.map((c) => (
					<Control key={c.field} c={c} fams={fams} hidden={hide(c)} />
				))}
			</Acc>
		);
	});
	const typesShow = (!q || 'cover types families'.includes(q)) && (!only || cfg.fams.length < total);
	if (typesShow) visibleAccs++;

	return (
		<>
			<div className="thead">
				<div className="tt">
					<div className="ring">
						<svg viewBox="0 0 54 54">
							<circle className="bg" cx="27" cy="27" r="22" />
							<circle className="fg" cx="27" cy="27" r="22" strokeDasharray={circ} style={{ strokeDashoffset: circ * (1 - Math.min(1, n / 10)) }} />
						</svg>
						<b>{n}</b>
					</div>
					<div className="txt">
						<b>
							{n ? (
								<>
									<b style={{ color: 'var(--acc)' }}>{n}</b> setting{n === 1 ? '' : 's'} steered · the rest is random
								</>
							) : (
								'Everything is random'
							)}
						</b>
						<span>{n ? 'Click a chip below to take it back.' : 'Steer what you care about, the dice handle the rest.'}</span>
					</div>
					<button
						type="button"
						className={`btn sm dicebtn ${rolled ? 'roll' : ''}`}
						onClick={() => {
							setRolled(true);
							setTimeout(() => setRolled(false), 700);
							s.allRandom();
						}}
					>
						<I n="dice" /> All random
					</button>
				</div>
				<div className="frow">
					<div className="find">
						<I n="search" />
						<input value={s.find} onChange={(e) => s.setFind(e.target.value)} placeholder="Find a setting…  (spine, wear, logo…)" />
					</div>
					<button type="button" className={`ch tog ${only ? 'on' : ''}`} onClick={() => setOnly(!only)}>
						<I n="pin" />
						Steered only
					</button>
				</div>
				<div className={`pins ${chips.length ? 'on' : ''}`}>
					{chips.map((c) => (
						<button key={c.k} type="button" className="pp" title="Back to random" onClick={c.fn}>
							<span>{c.k}</span>
							<b>{c.v}</b>
							<I n="x" />
						</button>
					))}
				</div>
			</div>
			<div>
				<Acc name="Cover types" steeredN={cfg.fams.length < total ? 1 : 0} open={force ? true : s.openAcc.includes('Cover types')} rt={<><b>{cfg.fams.length}</b> of {total}</>} show={typesShow}>
					<div className="mini">
						<button type="button" className="btn sm" onClick={() => s.setFams([...opts.families])}>
							All
						</button>
						<button type="button" className="btn sm" onClick={() => s.setFams([cfg.fams[0] ?? opts.families[0]])}>
							None
						</button>
						<span className="mut tiny" style={{ marginLeft: 4 }}>
							Only checked types are drawn. The Style cards on Look set these.
						</span>
					</div>
					<div className="fcap">{cap || ' '}</div>
					<div>
						{opts.groups.map((g) => (
							<div key={g.id} className="grp">
								<div className="gn">
									<button type="button" title="Toggle the whole group" onClick={() => toggleGroup(g.families)}>
										<b>{GROUP_SHORT[g.id] ?? g.label}</b>
									</button>
									<span className="gc">
										{g.families.filter((f) => fams.has(f)).length} of {g.families.length}
									</span>
								</div>
								<div className="fth">
									{g.families.map((f) => (
										<i key={f} className={`${fams.has(f) ? '' : 'off'} ${fams.has(f) && fams.size < total ? 'on' : ''}`} style={{ backgroundImage: cards['fam/' + f] ? `url(${cards['fam/' + f]})` : undefined }} onClick={() => toggleFam(f)} onMouseEnter={() => setCap(famName(f))} onMouseLeave={() => setCap('')} />
									))}
								</div>
							</div>
						))}
					</div>
				</Acc>
				{accs}
				<div className="tnone" style={{ display: visibleAccs ? 'none' : 'block' }}>
					No setting matches.
				</div>
			</div>
		</>
	);
}
