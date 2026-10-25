import { useState, type ReactNode } from 'react';
import { ACCENTS, famName, GROUP_ORDER, META_NAMES, steered, valueName, type Ctl } from './stylizer';
import { PRESET_STACKS } from './presetArt';
import { Btn, TextInput } from './ui';
import { Chip, Ico } from './studioParts';
import { useStudio } from './studioState';

/** The narrow column of the studio in Stylize mode: presets, every setting the add-on offers, and where the pictures on the cover come from. */

const PRESET_ORDER = ['Surprise me', "Collector's edition", 'Video-store rental', 'Mint on the shelf', 'Beat-up basement tape', '80s graphic', 'Minimal & moody', 'Color-match artwork'];
const PRESET_DESC: Record<string, string> = {
	'Surprise me': 'Anything goes. The art director picks from your picture.',
	"Collector's edition": 'Logo on the art, colour-matched spine, one sticker at most.',
	'Video-store rental': 'Rental stickers, scuffs and shelf wear.',
	'Mint on the shelf': 'Barely touched, one small mark.',
	'Beat-up basement tape': 'Stains, creases and torn edges.',
	'80s graphic': 'Ribbon, bars, grid and sunset covers.',
	'Minimal & moody': 'Quiet covers, no stickers.',
	'Color-match artwork': 'Spine and accents pick up the artwork’s colours.',
};

function Acc({ name, right, open, children }: { name: string; right?: ReactNode; open?: boolean; children: ReactNode }) {
	const s = useStudio();
	const isOpen = open ?? s.openAcc.includes(name);
	return (
		<div className={`gst-acc ${isOpen ? 'open' : ''}`}>
			<button type="button" className="ah" onClick={() => s.setOpenAcc(s.openAcc.includes(name) ? s.openAcc.filter((x) => x !== name) : [...s.openAcc, name])}>
				<Ico n="chev" />
				{name}
				<span className="n">{right}</span>
			</button>
			<div className="gi">
				<div>{children}</div>
			</div>
		</div>
	);
}

function Control({ c }: { c: Ctl }) {
	const s = useStudio();
	const { cfg, opts } = s;
	if (!cfg || !opts) return null;
	const pinned = c.field in cfg.pins;
	const applicable = !c.families || c.families.some((f) => cfg.fams.includes(f));
	const pin = (v: string | number | boolean) => s.setCfgSafe((x) => ({ ...x, pins: { ...x.pins, [c.field]: v } }));
	const unpin = () =>
		s.setCfgSafe((x) => {
			const p = { ...x.pins };
			delete p[c.field];
			return { ...x, pins: p };
		});
	const random = (
		<Chip rnd on={!pinned} onClick={unpin}>
			<Ico n="dice" />
			Random
		</Chip>
	);
	let body: ReactNode = null;
	let steeredHere = pinned;
	if (c.kind === 'choice')
		body = (
			<div className="gst-opts">
				{random}
				{(c.values as string[]).map((v) => (
					<Chip key={v} on={cfg.pins[c.field] === v} onClick={() => pin(v)}>
						{valueName(c.field, v)}
					</Chip>
				))}
			</div>
		);
	else if (c.kind === 'bool')
		body = (
			<div className="gst-opts">
				{random}
				<Chip on={cfg.pins[c.field] === true} onClick={() => pin(true)}>
					On
				</Chip>
				<Chip on={cfg.pins[c.field] === false} onClick={() => pin(false)}>
					Off
				</Chip>
			</div>
		);
	else if (c.kind === 'count')
		body = (
			<div className="gst-opts">
				{random}
				{(c.values as number[]).map((v) => (
					<Chip key={v} on={cfg.pins[c.field] === v} onClick={() => pin(v)}>
						{v}
					</Chip>
				))}
			</div>
		);
	else if (c.kind === 'color')
		body = (
			<div className="gst-opts">
				{random}
				{ACCENTS.map((v) => (
					<button key={v} type="button" className={`gst-swatch ${cfg.pins[c.field] === v ? 'on' : ''}`} style={{ background: v }} title={v} onClick={() => pin(v)} />
				))}
			</div>
		);
	else if (c.kind === 'multi') {
		const key = c.field === 'profile' ? 'profiles' : c.field === 'labels' ? 'labels' : null;
		if (!key) return null;
		const list = cfg[key] as string[];
		const all = (c.values as string[]) ?? [];
		steeredHere = list.length < all.length;
		body = (
			<>
				<div className="gst-opts">
					{all.map((v) => (
						<Chip key={v} on={list.includes(v)} onClick={() => s.setCfgSafe((x) => ({ ...x, [key]: list.includes(v) ? (list.length > 1 ? list.filter((q) => q !== v) : list) : [...list, v] }))}>
							{valueName(c.field, v)}
						</Chip>
					))}
				</div>
				<div className="gst-hint">Random among the ticked ones.</div>
			</>
		);
	} else if (c.kind === 'range') {
		const [lo, hi] = opts.wearRange;
		const [x, y] = cfg.wear;
		const pc = (v: number) => ((v - lo) / (hi - lo)) * 100;
		steeredHere = x > lo || y < hi;
		const set = (k: 0 | 1, v: number) =>
			s.setCfgSafe((q) => {
				const w: [number, number] = [...q.wear];
				w[k] = v;
				return { ...q, wear: w[0] > w[1] ? [w[1], w[0]] : w };
			});
		body = (
			<>
				<div className="gst-rng">
					<div className="tr" />
					<div className="fl" style={{ left: pc(x) + '%', width: pc(y) - pc(x) + '%' }} />
					<input type="range" min={lo} max={hi} step={0.1} value={x} onChange={(e) => set(0, Number(e.target.value))} />
					<input type="range" min={lo} max={hi} step={0.1} value={y} onChange={(e) => set(1, Number(e.target.value))} />
				</div>
				<div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2, fontSize: 11 }} className="gst-mut">
					<span>barely touched</span>
					<b style={{ color: 'inherit', fontVariantNumeric: 'tabular-nums' }}>
						{x.toFixed(1)} – {y.toFixed(1)}
						{steeredHere ? '' : ' (any)'}
					</b>
					<span>wrecked</span>
				</div>
			</>
		);
	}
	const tip = c.families ? `Applies to: ${c.families.map(famName).join(', ')}` : 'Applies to every cover type';
	const showLock = steeredHere && (c.kind === 'choice' || c.kind === 'bool' || c.kind === 'count' || c.kind === 'color') && pinned;
	return (
		<div className={`gst-ctl ${showLock ? 'pinned' : ''} ${applicable ? '' : 'na'}`}>
			<div className="lab" title={tip}>
				{c.label}
				{showLock && (
					<button type="button" className="lk" title="Back to random" onClick={unpin}>
						<Ico n="lock" />
						steered
					</button>
				)}
			</div>
			{body}
		</div>
	);
}

function Presets() {
	const s = useStudio();
	const { opts } = s;
	const [name, setName] = useState('');
	const [saving, setSaving] = useState(false);
	if (!opts) return null;
	return (
		<>
			<div className="gst-top">
				<span className="gst-pin">
					Pick a starting point, then fine-tune it in <b>Tune</b>.
				</span>
			</div>
			{Object.entries(opts.presets)
				.sort((a, b) => (PRESET_ORDER.indexOf(a[0]) + 1 || 99) - (PRESET_ORDER.indexOf(b[0]) + 1 || 99))
				.map(([k, p]) => (
				<button key={k} type="button" className={`gst-pcard ${s.preset === k ? 'on' : ''}`} onClick={() => s.pickPreset(k, p)}>
					<div className="fn">{(PRESET_STACKS[k] ?? []).map((src, i) => <img key={i} src={src} alt="" />)}</div>
					<div>
						<b>{k}</b>
						<span className="d">{PRESET_DESC[k] ?? ''}</span>
					</div>
				</button>
			))}
			<div className="gst-pin" style={{ margin: '14px 0 7px', letterSpacing: 1 }}>
				MY PRESETS
			</div>
			{s.userPresets.length === 0 && <div className="gst-mut gst-tiny" style={{ marginBottom: 8 }}>None yet. Set things up, then save them here.</div>}
			{s.userPresets.map((p) => (
				<div key={p.name} style={{ display: 'flex', gap: 6, alignItems: 'stretch', marginBottom: 7 }}>
					<button type="button" className={`gst-pcard ${s.preset === p.name ? 'on' : ''}`} style={{ marginBottom: 0 }} onClick={() => s.pickPreset(p.name, p)}>
						<div>
							<b>{p.name}</b>
							<span className="d">Your own</span>
						</div>
					</button>
					<Btn className="ico" onClick={() => s.removePreset(p.name)} title="Delete this preset">
						<Ico n="x" />
					</Btn>
				</div>
			))}
			{saving ? (
				<div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
					<div style={{ flex: 1 }}>
						<TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of the preset" onKeyDown={(e) => e.key === 'Enter' && (s.savePreset(name), setSaving(false), setName(''))} autoFocus />
					</div>
					<Btn variant="primary" onClick={() => (s.savePreset(name), setSaving(false), setName(''))}>
						Save
					</Btn>
				</div>
			) : (
				<div className="gst-top" style={{ marginTop: 8 }}>
					<Btn tone="accent" className="sm" onClick={() => setSaving(true)}>
						<span className="gst-btni">
							<Ico n="check" />
							Save current settings as a preset…
						</span>
					</Btn>
				</div>
			)}
		</>
	);
}

function Tune() {
	const s = useStudio();
	const { opts, cfg } = s;
	if (!opts || !cfg) return null;
	const q = s.find.trim().toLowerCase();
	const n = steered(cfg, opts);
	const fams = (
		<>
			<div style={{ display: 'flex', gap: 6, marginBottom: 8, alignItems: 'center' }}>
				<Btn className="sm" onClick={() => s.setCfgSafe((x) => ({ ...x, fams: [...opts.families] }))}>
					All
				</Btn>
				<Btn className="sm" onClick={() => s.setCfgSafe((x) => ({ ...x, fams: [x.fams[0]] }))}>
					None
				</Btn>
				<span className="gst-hint" style={{ margin: 0 }}>
					Only checked types are drawn.
				</span>
			</div>
			<div className="gst-opts">
				{opts.families.map((f) => (
					<Chip key={f} on={cfg.fams.includes(f)} onClick={() => s.setCfgSafe((x) => ({ ...x, fams: x.fams.includes(f) ? (x.fams.length > 1 ? x.fams.filter((q2) => q2 !== f) : x.fams) : [...x.fams, f] }))}>
						{famName(f)}
					</Chip>
				))}
			</div>
		</>
	);
	return (
		<>
			<div className="gst-top">
				<span className="gst-pin">
					<b>{n}</b> setting{n === 1 ? '' : 's'} steered · the rest is random
				</span>
				<span style={{ flex: 1 }} />
				<Btn className={`sm ${n ? '' : 'dis'}`} onClick={s.allRandom}>
					<span className="gst-btni">
						<Ico n="dice" />
						All random
					</span>
				</Btn>
			</div>
			<div style={{ marginBottom: 10 }}>
				<TextInput value={s.find} onChange={(e) => s.setFind(e.target.value)} onClear={() => s.setFind('')} placeholder="Find a setting…  (spine, wear, logo…)" />
			</div>
			{(!q || 'cover types families'.includes(q)) && (
				<Acc name="Cover types" right={<><b>{cfg.fams.length}</b> of {opts.families.length}</>}>
					{fams}
				</Acc>
			)}
			{GROUP_ORDER.map((g) => {
				const cs = opts.controls.filter((c) => c.group === g && (!q || c.label.toLowerCase().includes(q) || g.toLowerCase().includes(q)));
				if (!cs.length) return null;
				const steeredN = cs.filter((c) => (c.kind === 'range' ? cfg.wear[0] > opts.wearRange[0] || cfg.wear[1] < opts.wearRange[1] : c.kind === 'multi' ? (c.field === 'profile' ? cfg.profiles.length < opts.profiles.length : cfg.labels.length < opts.labels.length) : c.field in cfg.pins)).length;
				return (
					<Acc key={g} name={g} open={q ? true : undefined} right={steeredN ? <><b>{steeredN}</b> steered</> : 'random'}>
						{cs.map((c) => (
							<Control key={c.field} c={c} />
						))}
					</Acc>
				);
			})}
			{opts.controls.filter((c) => !GROUP_ORDER.includes(c.group)).length > 0 && (
				<Acc name="More" open>
					{opts.controls.filter((c) => !GROUP_ORDER.includes(c.group)).map((c) => (
						<Control key={c.field} c={c} />
					))}
				</Acc>
			)}
		</>
	);
}

function Pieces() {
	const s = useStudio();
	const { cfg, opts } = s;
	if (!cfg || !opts) return null;
	const sel = (key: 'logo' | 'hero' | 'icon' | 'studio', list: string[]) => (
		<div className="gst-opts">
			{list.map((v) => (
				<Chip key={v} on={(cfg.pieces as any)[key] === v} onClick={() => s.setCfgSafe((x) => ({ ...x, pieces: { ...x.pieces, [key]: v } as any }))}>
					{v}
				</Chip>
			))}
		</div>
	);
	return (
		<>
			<div className="gst-top">
				<span className="gst-pin">What may be printed on the cover. Missing pieces are fine: it falls back to a typeset title, the capsule art or a monogram.</span>
			</div>
			<Acc name="Pictures" open>
				<div className="gst-ctl">
					<div className="lab">Logo</div>
					{sel('logo', ['Steam', 'SteamGridDB', 'My logo', 'Typeset'])}
					<div className="gst-hint">“My logo” is the logo you set on the game page.</div>
				</div>
				<div className="gst-ctl">
					<div className="lab">Key art</div>
					{sel('hero', ['Capsule', 'Steam', 'SteamGridDB'])}
						<div className="gst-hint">“Capsule” makes the art from the picture you chose. Steam and SteamGridDB bring in that game’s own hero picture instead (a different image).</div>
				</div>
				<div className="gst-ctl">
					<div className="lab">Icon</div>
					{sel('icon', ['Steam', 'SteamGridDB', 'Monogram'])}
				</div>
				<div className="gst-ctl">
					<div className="lab">Studio mark</div>
					{sel('studio', ['My file', 'Typeset'])}
					<div className="gst-hint">Put your own PNGs (named after the studio) in the Stylizer’s <i>resources/studios</i> folder.</div>
				</div>
			</Acc>
			<Acc name="Store data" open right={`${cfg.metaOn ? cfg.meta.length : 0} of ${opts.metaFields.length}`}>
				<div className="gst-field">
					<span style={{ flex: 1, fontSize: 12 }}>Use store data</span>
					<button type="button" role="switch" aria-checked={cfg.metaOn} className={`gst-sw ${cfg.metaOn ? 'on' : ''}`} onClick={() => s.setCfgSafe((x) => ({ ...x, metaOn: !x.metaOn }))} />
				</div>
				<div className="gst-opts" style={cfg.metaOn ? undefined : { opacity: 0.4, pointerEvents: 'none' }}>
					{opts.metaFields.map((m) => (
						<Chip key={m} on={cfg.meta.includes(m)} onClick={() => s.setCfgSafe((x) => ({ ...x, meta: x.meta.includes(m) ? x.meta.filter((q) => q !== m) : [...x.meta, m] }))}>
							{META_NAMES[m] ?? m}
						</Chip>
					))}
				</div>
				<div className="gst-hint">Only ticked items may be printed. Taglines are real or absent.</div>
			</Acc>
			<Acc name="Text on the cover" open>
				<div className="gst-ctl">
					<div className="lab">Title text</div>
					<TextInput value={cfg.title} onChange={(e) => s.setCfgSafe((x) => ({ ...x, title: e.target.value }))} placeholder={`${s.name} (from the game's name)`} />
				</div>
				<div className="gst-ctl">
					<div className="lab">Tagline</div>
					<TextInput value={cfg.tagline} onChange={(e) => s.setCfgSafe((x) => ({ ...x, tagline: e.target.value }))} placeholder="Auto" />
				</div>
			</Acc>
		</>
	);
}

export function SettingsLayer() {
	const s = useStudio();
	const multi = s.cms && s.csel.length >= 2;
	const ready = !!s.selCover && s.selCover.state === 'ready';
	const nSave = s.cms && s.csel.length ? s.csel.length : 1;
	return (
		<>
			<div className="gst-rhead">
				<div className="gst-tabs">
					{(['presets', 'tune', 'pieces'] as const).map((t) => (
						<button key={t} type="button" className={`gst-tab ${s.tab === t ? 'on' : ''}`} onClick={() => s.setTab(t)}>
							{t === 'presets' ? 'Presets' : t === 'tune' ? 'Tune' : 'Pieces'}
						</button>
					))}
				</div>
				<button type="button" className="gst-x" aria-label="Close (Esc)" title="Close (Esc)" onClick={s.close}>
					<Ico n="x" />
				</button>
			</div>
			<div className={`gst-dirty ${s.dirty ? 'on' : ''}`} aria-live="polite">
				<div>
					<div className="in">
						<span>Settings changed</span>
						<Btn variant="primary" className="sm" onClick={s.generate} tabIndex={s.dirty ? 0 : -1}>
							<span className="gst-btni">
								<Ico n="refresh" />
								Generate
							</span>
						</Btn>
					</div>
				</div>
			</div>
			<div className="gst-rbody">{s.tab === 'presets' ? <Presets /> : s.tab === 'tune' ? <Tune /> : <Pieces />}</div>
			<div className="gst-rfoot">
				<Btn variant="primary" className={multi || !ready || s.applying ? 'dis' : ''} style={{ height: 38, fontSize: 13 }} onClick={() => void s.applyStyle()} title={multi ? 'Apply needs exactly one cover' : ''}>
					{s.applying ? 'Applying…' : s.applied ? `✓ Applied to ${s.name}` : `Apply to ${s.name}`}
				</Btn>
				<div className="row">
					<Btn className="sm" onClick={() => void s.resetStyle()} title="Put back the picture the capsule had before">
						<span className="gst-btni">
							<Ico n="undo" />
							Reset
						</span>
					</Btn>
					<Btn className={`sm ${ready ? '' : 'dis'}`} onClick={() => void s.saveCovers()} title={nSave > 1 ? `Save ${nSave} PNG files in one zip` : 'Save the 600×900 PNG anywhere you like'}>
						<span className="gst-btni">
							<Ico n="down" />
							{nSave > 1 ? `Save ${nSave} PNGs…` : 'Save PNG…'}
						</span>
					</Btn>
				</div>
			</div>
		</>
	);
}
