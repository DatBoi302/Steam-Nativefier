import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SLOTS } from './artwork';
import { famName, valueName, type CoverRec } from './stylizer';
import { FAN_COVERS } from './presetArt';
import { Btn } from './ui';
import { Ico, Seg, ZoomBtn } from './studioParts';
import { SavedGrid, SavedToggle, SaveBtn } from './studioSavedUi';
import { useStudio, type SizeKey } from './studioState';
import { CAPSULE_ONLY, CHOOSE_STYLIZER_ZIP } from './tipText';

/** The middle of the studio in Stylize mode: header, tools, the generated covers (they "develop" as they arrive), and the download card when the add-on is not there yet. */

function Cover({ rec, i, badge, onPick }: { rec: CoverRec; i: number; badge?: string | null; onPick: (r: CoverRec, e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, el: Element | null) => void }) {
	const s = useStudio();
	const was = useRef(rec.state === 'ready');
	const [dev, setDev] = useState(false);
	useEffect(() => {
		if (rec.state === 'ready' && !was.current) {
			was.current = true;
			setDev(true);
			const t = setTimeout(() => setDev(false), 900);
			return () => clearTimeout(t);
		}
		if (rec.state !== 'ready') was.current = false;
		return undefined;
	}, [rec.state]);
	const at = s.csel.indexOf(rec.key);
	const sel = s.cms ? at >= 0 : s.selKey === rec.key;
	const ref = useRef<HTMLDivElement>(null);
	if (rec.state === 'failed')
		return (
			<div className="gst-cv bad" title={rec.error}>
				<span>{rec.error ?? 'Could not be made'}</span>
			</div>
		);
	if (rec.state !== 'ready' || !rec.url) return <div className="gst-cv sk" />;
	const img = () => ref.current?.querySelector('img') ?? null;
	return (
		<div ref={ref} className={`gst-cv ${sel ? 'sel' : ''} ${s.cms ? 'gst-ms' : ''} ${dev ? 'dev' : ''}`} style={{ ['--i' as any]: i % 12, ['--ar' as any]: '150%' }} onClick={(e) => onPick(rec, e, img())}>
			<img src={rec.url} alt="" draggable={false} />
			<span className="gst-scan" />
			<button type="button" className={`gst-ckc ${at >= 0 ? 'on' : ''}`} aria-label={at >= 0 ? 'Remove from the selection' : 'Select several'} onClick={(e) => (e.stopPropagation(), onPick(rec, { ctrlKey: true }, img()))}>
				{at >= 0 ? at + 1 : ''}
			</button>
			{badge && <span className="gst-bt" style={{ backgroundImage: `url("${badge}")` }} />}
			<SaveBtn on={s.isCoverSaved(rec)} onToggle={() => void s.toggleSaveCover(rec)} />
			<ZoomBtn save={{ on: s.isCoverSaved(rec), toggle: () => void s.toggleSaveCover(rec) }} src={rec.url} info={[famName(rec.style?.family ?? 'Cover'), `seed ${rec.seed}`, rec.style?.profile ? `wear: ${valueName('profile', rec.style.profile)}` : ''].filter(Boolean)} />
			<span className="gst-tg">{famName(rec.style?.family ?? '')}</span>
		</div>
	);
}

function InstallCard() {
	const s = useStudio();
	const { inst, stylizer, installing } = s;
	const mb = (b?: number) => (b ? (b / 1048576).toFixed(1) : '0');
	const total = stylizer?.release?.size ? stylizer.release.size : 0;
	const pct = inst.phase === 'download' && inst.total ? Math.min(100, ((inst.bytes ?? 0) / inst.total) * 100) : inst.phase === 'verify' ? 100 : 0;
	const text =
		inst.phase === 'download'
			? `Downloading…  ${mb(inst.bytes)}${total ? ' / ' + mb(total) : ''} MB`
			: inst.phase === 'verify'
				? 'Checking the file…'
				: inst.phase === 'unpack'
					? 'Unpacking…'
					: inst.phase === 'install'
						? 'Installing…'
						: inst.phase === 'done'
							? 'Ready.'
							: '';
	return (
		<div className="gst-install">
			<div className="gst-inst">
				<div className="gst-fan">
					{FAN_COVERS.map((src, i) => (
						<img key={i} src={src} alt="" style={{ transform: `translateX(${(i - 1) * 104}px) translateY(${i === 1 ? 0 : 10}px) rotate(${(i - 1) * 8}deg)`, zIndex: i === 1 ? 3 : 1 }} />
					))}
				</div>
				<div style={{ fontSize: 19, fontWeight: 600, marginBottom: 6 }}>Turn any picture into a worn VHS tape box</div>
				<div className="gst-mut" style={{ margin: '0 40px' }}>
					More than 30 cover styles, the real game logo and store details, creases, scuffs and stickers. It runs on this PC; nothing is uploaded.
				</div>
				<div className="gst-facts">
					<span>
						Version <b>{stylizer?.release?.version ?? '1.0.0'}</b>
					</span>
					{!!total && (
						<>
							<span>·</span>
							<span>
								Download <b>{mb(total)} MB</b>
							</span>
						</>
					)}
					{!!stylizer?.release?.unpacked && (
						<>
							<span>·</span>
							<span>
								on disk <b>{mb(stylizer.release.unpacked)} MB</b>
							</span>
						</>
					)}
					<span>·</span>
					<span>~2.5 s per cover</span>
				</div>
				{!installing && inst.phase !== 'done' && (
					<div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
						{stylizer?.can_download ? (
							<Btn variant="primary" style={{ height: 36, padding: '0 22px', fontSize: 13 }} onClick={() => void s.install('url')}>
								<span className="gst-btni">
									<Ico n="down" />
									Download the Stylizer
								</span>
							</Btn>
						) : null}
						<Btn variant={stylizer?.can_download ? undefined : 'primary'} style={{ height: 36, padding: '0 22px', fontSize: 13 }} onClick={() => void s.install('zip')} title={CHOOSE_STYLIZER_ZIP}>
							I have the zip…
						</Btn>
					</div>
				)}
				{(installing || inst.phase === 'done') && (
					<div>
						<div className={`gst-pbar ${inst.phase !== 'download' ? 'ind' : ''}`}>
							<i style={{ width: pct + '%' }} />
						</div>
						<div className="gst-mut gst-tiny">{text}</div>
					</div>
				)}
				{inst.phase === 'error' && <div className="gst-status bad" style={{ marginTop: 10 }}>{inst.error}</div>}
				{!stylizer?.can_download && !installing && (
					<div className="gst-mut gst-tiny" style={{ marginTop: 10 }}>
						The download address is not published yet: choose the package zip you have.
					</div>
				)}
				<div className="gst-note" style={{ marginTop: 16 }}>
					<b>Windows Security</b> may flag the add-on (an unsigned program few people have run). If it vanishes after unpacking, allow it there and try again. A downloaded package is checked against a known checksum before it is used.
				</div>
			</div>
		</div>
	);
}

/**
 * How to lay `count` covers (2:3 each) out so they fill the box without scrolling: the widest size that fits (up to 250 px), preferring a grid whose
 * rows are all full when it costs under 5 % of the size; what is left over is shared out as larger gaps (up to +22 px) so no band of empty room stays
 * above, below or beside the covers. Null when even the smallest size does not fit (then the grid scrolls).
 */
/** Cover width for S / M / L. `mw` = the width M really shows (fitted to the box), so S stays below it and L above it. */
export function coverWidth(size: SizeKey, cw0: number, mw: number, byPic: boolean): number {
	if (size === 'M') return cw0;
	return size === 'S' ? Math.min(112, Math.round(mw * 0.72)) : Math.max(byPic ? 0 : 260, Math.round(mw * 1.5));
}

export function fitCovers(count: number, w: number, h: number): { cols: number; w: number; gx: number; gy: number } | null {
	const gap = count > 20 ? 10 : 12;
	const pad = 14;
	const iw = w - pad * 2;
	const ih = h - pad * 2;
	if (count < 1 || iw < 200 || ih < 120) return null;
	const all: Array<{ cols: number; w: number; full: boolean; rows: number }> = [];
	for (let c = 1; c <= 14; c++) {
		const rows = Math.ceil(count / c);
		const cw = Math.min(250, (iw - gap * (c - 1)) / c, (ih - gap * (rows - 1)) / (1.5 * rows));
		if (cw >= 90) all.push({ cols: c, w: Math.floor(cw), full: count % c === 0, rows });
	}
	if (!all.length) return null;
	const top = Math.max(...all.map((x) => x.w));
	const best = all.filter((x) => x.w >= top * 0.95).sort((a, b) => Number(b.full) - Number(a.full) || b.w - a.w || b.cols - a.cols)[0];
	const spread = (room: number, n: number) => (n > 1 ? Math.max(gap, Math.min(gap + 22, room / (n - 1))) : gap);
	return { cols: best.cols, w: best.w, gx: spread(iw - best.cols * best.w, best.cols), gy: spread(ih - best.rows * best.w * 1.5, best.rows) };
}

export function WorkLayer() {
	const s = useStudio();
	const sess = s.sess;
	const recs = sess.recs;
	const k = s.pool.length;
	const gridEl = useRef<HTMLDivElement>(null);
	const [box, setBox] = useState({ w: 0, h: 0 });
	useLayoutEffect(() => {
		const el = gridEl.current;
		if (!el) return undefined;
		const read = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
		read();
		const ro = new ResizeObserver(read);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	// S / M / L like the SteamGridDB half: M fits the covers to the box (as before), S and L are fixed sizes and the grid scrolls
	const [csize, setCsize] = useState<SizeKey>(() => {
		const v = localStorage.getItem('gpe-stylizer-size');
		return v === 'S' || v === 'L' ? v : 'M';
	});
	const pickSize = (v: SizeKey) => {
		setCsize(v);
		localStorage.setItem('gpe-stylizer-size', v);
	};
	const cw0 = k > 1 && s.view === 'pic' ? 112 : s.n >= 12 ? 136 : s.n >= 9 ? 176 : 226;
	const nSel = s.cms ? s.csel.length : 0;
	const byPic = s.view === 'pic' && k > 1;
	const pct = sess.total ? Math.min(100, (sess.done / sess.total) * 100) : 0;
	const total = k * s.n;
	// M fits the box, so its width changes with the cover count. S and L are measured from it, so S < M < L for any count
	// (a fixed S of 112 px was larger than M once 36+ covers had to fit).
	const fitM = byPic ? null : fitCovers(recs.length || total, box.w, box.h);
	const cw = coverWidth(csize, cw0, fitM ? fitM.w : cw0, byPic);
	// Bookmarks scroll, so M is a fixed middle size (the cover grid's M fits the box instead). S and L match the cover grid.
	const savedCell = csize === 'S' ? 112 : csize === 'L' ? 260 : 176;
	const fit = csize !== 'M' ? null : fitM;
	const ready = recs.filter((r) => r.state === 'ready').length;
	const statusText = !s.installed
		? ''
		: s.dirty && !sess.busy
			? 'Settings changed · press Generate'
			: sess.busy
				? `Making ${Math.min(sess.done + 1, Math.max(sess.total, 1))} / ${sess.total}${sess.total ? ` · about ${(2.5 / sess.par()).toFixed(1)} s each` : ''}`
				: sess.problem
					? sess.problem
					: recs.length
						? `${ready} cover${ready === 1 ? '' : 's'} ready`
						: '';
	let at = 0;
	const rows: React.ReactNode[] = [];
	const thumbOf = (id: string) => s.bases.find((b) => b.id === id)?.thumb ?? null;
	if (byPic) {
		for (const b of s.pool) {
			rows.push(
				<div key={'l' + b.id} className="gst-rowlab">
					{b.thumb && <img src={b.thumb} alt="" />}
					<b>{b.label}</b>
				</div>,
			);
			for (const r of recs.filter((x) => x.base === b.id)) rows.push(<Cover key={r.key} rec={r} i={at++} onPick={(rec, e, el) => s.pickCover(rec, e, el)} />);
		}
	} else {
		// with several pictures the same look is shown on each of them, side by side
		const order = (id: string) => s.poolIds.indexOf(id);
		const list = k > 1 ? [...recs].sort((a2, b2) => a2.i - b2.i || order(a2.base) - order(b2.base)) : recs;
		for (const r of list) rows.push(<Cover key={r.key} rec={r} i={at++} badge={k > 1 ? thumbOf(r.base) : null} onPick={(rec, e, el) => s.pickCover(rec, e, el)} />);
	}
	const idle = s.installed && !recs.length && !sess.busy;
	const noPic = s.installed && !s.poolIds.length;
	return (
		<>
			<div className="gst-ohead">
				<div>
					<button type="button" className="gst-back" onClick={s.goBrowse} title="Back to SteamGridDB (Esc)">
						<Ico n="back" />
						SteamGridDB
					</button>
				</div>
				<div className="gst-tabs" role="tablist">
					{SLOTS.map((x) => (
						<button key={x.slot} type="button" role="tab" className={`gst-tab ${x.slot === 'capsule' ? 'on' : ''}`} disabled={x.slot !== 'capsule'} title={x.slot !== 'capsule' ? CAPSULE_ONLY : undefined}>
							{x.slot.charAt(0).toUpperCase() + x.slot.slice(1)}
							{x.slot !== 'capsule' && <small>soon</small>}
						</button>
					))}
				</div>
				<div className="r">
					<span className={`gst-stat ${s.dirty && !sess.busy ? 'stale' : ''}`}>{statusText}</span>
					<span className="gst-eng">{!s.installed && s.stylizer ? <><i />Stylizer not installed</> : null}</span>
				</div>
			</div>
			<div className="gst-otool">
				<span style={{ flex: 1 }} />
				<SavedToggle />
				<Btn tone={s.cms ? 'accent' : undefined} className="sm" onClick={s.toggleCms} disabled={!s.installed}>
					<span className="gst-btni">
						<Ico n="select" />
						Select several
						{s.cms && nSel > 0 && <span className="gst-cnt">{nSel}</span>}
					</span>
				</Btn>
				<span className="grp" style={{ marginLeft: 8 }}>
					<Seg<SizeKey> value={csize} items={[{ v: 'S', label: 'S' }, { v: 'M', label: 'M' }, { v: 'L', label: 'L' }]} onChange={pickSize} />
				</span>
				<span className="grp" style={{ marginLeft: 8 }} title={k > 1 ? '' : 'Add more pictures to compare them'}>
					Show <Seg<'look' | 'pic'> value={s.view} items={[{ v: 'look', label: 'By look' }, { v: 'pic', label: 'By picture', disabled: k < 2 }]} onChange={s.setView} />
				</span>
			</div>
			<div className="gst-prog">
				<i style={{ width: sess.busy ? pct + '%' : '0%' }} />
			</div>
			{s.savedOpen && <SavedGrid half="style" cell={savedCell} />}
			<div ref={gridEl} className={`gst-ogrid ${s.dirty && !sess.busy ? 'stale' : ''}`} style={{ ...(s.savedOpen ? { display: 'none' } : {}), ['--cw' as any]: cw + 'px', ...(!fit && !byPic && csize !== 'M' ? { gridTemplateColumns: `repeat(auto-fill, ${cw}px)`, justifyContent: 'center' } : {}), ...(fit ? { gridTemplateColumns: `repeat(${fit.cols}, ${fit.w}px)`, justifyContent: 'center', alignContent: 'center', columnGap: fit.gx, rowGap: fit.gy } : {}) }}>
				{rows}
				{idle && !noPic && Array.from({ length: Math.min(total, 36) }, (_, q) => <div key={'sk' + q} className="gst-cv sk idle" />)}
			</div>
			{idle && !noPic && !s.savedOpen && (
				<div className="gst-nopool gst-idlehint">
					<b>{total} new cover{total === 1 ? '' : 's'} will go here</b>
					<span>
						{k > 1 ? `${s.n} from each of the ${k} pool pictures, ` : 'Made from the pool picture, '}in the look set on the right. Leave it on All for a mix, then press Generate.
					</span>
				</div>
			)}
			{noPic && (
				<div className="gst-nopool">
					<b>Nothing to make covers from</b>
					<span>Choose one or more pictures in the left column (click them or drag them into the generation pool), then press Generate.</span>
				</div>
			)}
			{!s.installed && s.stylizer && <InstallCard />}
		</>
	);
}
