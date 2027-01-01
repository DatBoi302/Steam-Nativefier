import { useEffect, useRef, useState } from 'react';
import { Btn } from './ui';
import { copyText } from './openLink';
import { famName, valueName } from './stylizer';
import { Ico, Stack, ZoomBtn, type StackItem } from './studioParts';
import { PictureLists } from './studioPool';
import { SaveBtn } from './studioSavedUi';
import { pretty, RATIO, useStudio } from './studioState';
import { pickUp, standStill } from './sgdb';

/** The left column of the studio: the big picture (or the fanned stack of the selected ones), what it is, and either the "applied now / Steam's own" pair (browse) or the cover's actions and the two lists of pictures (style). */

const isVideo = (u?: string | null) => !!u && /\.webm(\?|$)/i.test(u);

function Media({ url, playing, onError }: { url: string; playing?: boolean; onError?: () => void }) {
	const ref = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		const v = ref.current;
		if (!v) return;
		if (playing) void v.play().catch(() => undefined);
		else {
			v.pause();
			standStill(v);
		}
	}, [playing, url]);
	// its connection is given up when another picture takes its place (stillFrame.ts)
	useEffect(() => {
		const v = ref.current;
		return () => (v ? (v.removeAttribute('src'), v.load()) : undefined);
	}, [url]);
	if (isVideo(url)) return <video key={url} ref={ref} src={url} muted loop playsInline autoPlay={playing} onLoadedData={(e) => !playing && standStill(e.currentTarget)} preload="auto" onError={(e) => pickUp(e.currentTarget) || onError?.()} />;
	return <img src={url} alt="" draggable={false} onError={onError} />;
}

function Pic({ url, fallback, hid, empty, settle }: { url: string | null; fallback?: string | null; hid?: boolean; empty?: string; settle?: boolean }) {
	const [src, setSrc] = useState(url);
	const [swap, setSwap] = useState(0); // another picture in the same place: it settles in instead of jumping
	const was = useRef(url);
	useEffect(() => {
		setSrc(url);
		if (settle && was.current && url && url !== was.current) setSwap((k) => k + 1);
		was.current = url;
	}, [url]);
	if (!src) return empty ? <span className="gst-nopic">{empty}</span> : null;
	return (
		<div key={swap} className={`gst-pic ${hid ? 'hid' : ''} ${swap ? 'swap' : ''}`}>
			<Media url={src} playing onError={() => (fallback && src !== fallback ? setSrc(fallback) : setSrc(null))} />
		</div>
	);
}

function Frame({ label, url, slotRatio, checker, empty, onHover }: { label: string; url: string | null; slotRatio: string; checker: boolean; empty: string; onHover?: (el: HTMLElement | null) => void }) {
	const [ok, setOk] = useState(true);
	useEffect(() => setOk(true), [url]);
	return (
		<div className="gpe-sgdb-frame">
			<div className="gpe-sgdb-flabel">{label}</div>
			<div className={`gpe-sgdb-fimg gpe-sgdb-hoverable ${checker ? 'checker' : ''}`} style={{ aspectRatio: slotRatio }} onPointerEnter={(e) => onHover?.(e.currentTarget)} onPointerLeave={() => onHover?.(null)}>
				{url && ok ? <img src={url} alt="" draggable={false} onError={() => setOk(false)} /> : <span>{empty}</span>}
			</div>
		</div>
	);
}

const CHIP_FIELDS: Array<[string, string]> = [['profile', 'wear'], ['spine', 'spine'], ['band', 'band'], ['grade', 'grade'], ['ground', 'background'], ['layout', 'layout'], ['spine_style', 'spine colour'], ['logo_mode', 'logo'], ['lockup', 'lockup'], ['stripes', 'stripes']];
export function StyleChips({ style }: { style?: any }) {
	if (!style) return <span className="gst-mut gst-tiny">reading the settings…</span>;
	const rows: Array<[string, string]> = [['type', famName(style.family ?? '')]];
	for (const [k, label] of CHIP_FIELDS) {
		const v = style[k];
		if (v == null || v === '' || v === 'auto') continue;
		rows.push([label, `${valueName(k, v)}${k === 'profile' && style.wear != null ? ' · ' + Number(style.wear).toFixed(1) : ''}`]);
	}
	if (Array.isArray(style.labels) && style.labels.length) rows.push(['stickers', String(style.labels.length)]);
	// a small label / value list: the same look as the rest of the window's popovers instead of pills that wrap
	return (
		<dl className="gst-kv">
			{rows.slice(0, 9).map(([k, v]) => (
				<div key={k}>
					<dt>{k}</dt>
					<dd>{v}</dd>
				</div>
			))}
		</dl>
	);
}

export function PreviewCol() {
	const s = useStudio();
	const style = s.mode === 'style';
	const checker = s.slot === 'logo' || s.slot === 'icon';
	const [compare, setCompare] = useState(false);
	const [hotCard, setHotCard] = useState<StackItem | null>(null);
	const cover = s.selCover;
	const sv = s.savedShown; // a card picked under Saved takes the preview over
	const nCs = s.cms && !sv ? s.csel.length : 0;
	const multiStyle = style && nCs >= 2;
	const nPick = s.ms ? s.picks.length : 0;
	const multiBrowse = !style && !sv && s.stackOn;
	const multi = multiStyle || multiBrowse;
	const empty = !style && !sv && s.ms && nPick === 0 && !s.point;
	const items: StackItem[] = style
		? s.covers(s.csel).map((r) => ({ id: r.key, src: r.url ?? '', label: `${famName(r.style?.family ?? '')} · seed ${r.seed}` }))
		: s.picks.map((p) => ({ id: String(p.id), src: p.thumb, label: `${pretty(p.style)}${p.author?.name ? ' · by ' + p.author.name : ''}` }));
	const busy = style && !sv && !!s.sess.busy && !cover?.url;
	const orig = s.bases.find((b) => b.id === (cover?.base ?? s.poolIds[0]));
	const hb = style && !sv ? s.hoverBase : null; // a pool / base picture under the mouse shows here while pointed at
	const baseUrl = hb ? hb.url ?? hb.thumb ?? null : orig?.url ?? orig?.thumb ?? null;
	const lastCaption = sv ? sv.label : style ? (multiStyle ? '' : cover?.style ? `${famName(cover.style.family ?? '')} · seed ${cover.seed}` : cover ? `seed ${cover.seed}` : '') : s.ms ? '' : s.ownSel ? 'Steam’s own' : s.big?.item ? `${pretty(s.big.item.style)} · ${s.big.item.width}×${s.big.item.height}` : '';
	const label = sv ? 'Selected' : hb ? 'Under the mouse' : style ? (multiStyle ? `${nCs} selected` : s.applied ? 'Applied' : 'Selected') : s.point ? 'Under the mouse' : s.ms ? (nPick ? `${nPick} selected` : 'Nothing selected yet') : s.ownSel ? 'Selected: default' : s.big ? s.big.caption : '';
	const title = style ? s.name : s.browsedName;
	const nameKey = useRef(title);
	const [anim, setAnim] = useState(0);
	useEffect(() => {
		if (nameKey.current !== title) {
			nameKey.current = title;
			setAnim((a) => a + 1);
		}
	}, [title]);
	useEffect(() => {
		if (!multi) setHotCard(null);
	}, [multi]);
	const removeStack = (id: string) => (style ? s.pickCover(s.sess.get(id)!, { ctrlKey: true }) : s.removePick(Number(id)));
	// pointing at the big picture of ONE selected picture opens the same large comparison as pointing at "Applied now" / "Steam's own"
	const canCompare = !style && !multiBrowse && (!!s.oneSel || s.ownSel);

	return (
		<div className="gst-pcol">
			<div className="gst-phead">
				<b key={anim} className={anim ? 'gst-nin' : ''} title={title}>
					{title}
				</b>
				{style && !sv && cover?.style ? (
					<span className="gst-cap" tabIndex={0}>
						{famName(cover.style.family ?? '')}
						<i
							className="gst-seed"
							role="button"
							title="Copy this seed"
							onClick={(e) => {
								e.stopPropagation();
								const seed = String(cover.seed);
								void copyText(seed, e.currentTarget.ownerDocument.defaultView).then((ok) => s.showToast(ok ? `Seed ${seed} copied` : 'Could not copy the seed'));
							}}
						>
							#{cover.seed}
						</i>
						<div className="gst-det">
							<div className="gst-det-h">
								Cover <b>#{cover.seed}</b>
							</div>
							<StyleChips style={cover.style} />
							<div className="gst-det-f">#{cover.seed} is this cover’s seed. The same picture and settings with the same seed always make this exact cover. Click the number to copy it; type it in the Seed field (bottom right) to make it again. Edit look brings back the settings, with fresh seeds.</div>
						</div>
					</span>
				) : (
					<span>{lastCaption}</span>
				)}
			</div>
			<div className="gst-pbody">
				<div
					className={`gst-big ${checker ? 'checker' : ''} ${multi ? 'multi' : ''} ${empty ? 'empty' : ''} ${busy ? 'busy' : ''} ${s.applied && style && !sv ? 'done' : ''}`}
					style={{ aspectRatio: RATIO[s.slot] }}
					// onPointerDown={() => style && !multi && setCompare(true)}, // hold to compare with the original: retired (the magnetic card replaces it)
					onPointerUp={() => setCompare(false)}
					onPointerEnter={(e) => canCompare && s.hoverCompare(e.currentTarget)}
					onPointerLeave={() => {
						setCompare(false);
						if (!style) s.hoverCompare(null);
					}}
					onPointerCancel={() => setCompare(false)}
				>
					{style && !sv ? (
						<>
							<Pic url={baseUrl} fallback={hb ? hb.thumb : orig?.thumb} hid={!hb && !!cover?.url && !compare} empty={s.poolIds.length ? undefined : 'Pick a picture below, or add one from SteamGridDB'} />
							{cover?.url && <Pic url={cover.url} hid={!!hb || compare} settle />}
						</>
					) : (
						<Pic url={s.big?.url ?? null} fallback={s.big?.fallback} empty={sv ? undefined : 'Point at a picture to see it here'} />
					)}
					{!multi && !style && !!s.big?.item && (
						<SaveBtn on={s.isPicSaved(s.big!.item!)} onToggle={() => void s.toggleSavePic(s.big!.item!)} />
					)}
					<Stack items={multi ? items : []} ar={s.ar} onRemove={removeStack} onHot={setHotCard} />
					<span key={style ? nCs : nPick} className={`gst-stackn ${multi ? 'on' : ''}`}>
						{style ? nCs : nPick}
					</span>
					<div className="gst-shim" />
					<div className="gst-stamp">
						<Ico n="check" />
					</div>
					{/* <div className="gst-hold">Hold to compare with the original</div> */}
					{!multi && !style && s.big?.url && <ZoomBtn save={s.big?.item ? { on: s.isPicSaved(s.big.item), toggle: () => void s.toggleSavePic(s.big.item!) } : sv ? { on: true, toggle: () => void s.dropSavedMany([sv.id]) } : undefined} src={(s.big?.item?.url ?? s.big?.url)!} fb={s.big?.url} info={s.big?.item ? [`${pretty(s.big.item.style)} · ${s.big.item.width}×${s.big.item.height}`, s.big.item.author?.name ? `by ${s.big.item.author.name}` : ''].filter(Boolean) : undefined} />}
				</div>
				<div className="gst-blab">
					<span key={multi && hotCard ? hotCard.id : label} className="gst-blab-t">
						{multi && hotCard?.label ? hotCard.label : label}
					</span>
				</div>
				<div className="gst-lows">
					<div className="gst-low b">
						{s.ms && !sv ? (
							<div className="gst-meta">
								{nPick ? (
									<>
										<b>
											{nPick} picture{nPick > 1 ? 's' : ''}
										</b>
										<br />
										<span className="gst-mut">{s.picks.map((p) => p.author?.name ?? '?').join(' · ')}</span>
									</>
								) : (
									<b>Select several</b>
								)}
								<br />
								<span className="gst-mut">Stylize and Save take all of them. Apply needs exactly one.</span>
							</div>
						) : s.ownSel ? (
							<div className="gst-meta">
								<b>Steam’s own {s.info.label.toLowerCase()}</b>
								<br />
								<span className="gst-mut">Official picture. Apply keeps it as the official one.</span>
							</div>
						) : s.big?.item ? (
							<div className="gst-meta">
								<b>{pretty(s.big.item.style)}</b>
								{` · ${s.big.item.width}×${s.big.item.height}${s.big.item.animated ? ' · animated' : ''}`}
								<br />
								<span className="gst-mut">{s.big.item.author?.name ? `by ${s.big.item.author.name}` : ''}</span>
								<br />
								<span className="gst-mut">{`▲ ${s.big.item.upvotes} · ▼ ${s.big.item.downvotes}`}</span>
							</div>
						) : null}
						{s.unbound ? (
							// a game not in the library: nothing applied, nothing of Steam's to compare with
							<div className="gpe-sgdb-hint">{s.game ? 'Click to select. Save… keeps the file; the bookmark keeps it under Saved for when you add the game. The corner icon enlarges a picture.' : 'Pick a game in the search above.'}</div>
						) : (
							<>
								<div className="gst-frames">
									<Frame label="Applied now" url={s.current} slotRatio={RATIO[s.slot]} checker={checker} empty={s.slot === 'icon' ? 'From the exe' : 'Nothing set'} onHover={s.hoverCompare} />
									<Frame label="Steam’s own" url={s.own} slotRatio={RATIO[s.slot]} checker={checker} empty={s.real ? 'Steam has none' : 'No Steam match'} onHover={s.hoverCompare} />
								</div>
								<div className="gpe-sgdb-hint">Click to select. Point at the big picture, “Applied now” or “Steam’s own” to compare. The corner icon enlarges a picture.</div>
							</>
						)}
					</div>
					<div className="gst-low s">
						<div className="gst-acts">
							<Btn tone="accent" className={`sm ${sv || multiStyle || !cover?.style ? 'dis' : ''}`} onClick={s.moreLikeThis} title="Make more like this one; only the rest is random">
								<span className="gst-btni">
									<Ico n="lock" />
									More like this
								</span>
							</Btn>
							<Btn className={`sm ${sv || multiStyle || !cover?.style ? 'dis' : ''}`} onClick={() => void s.copyLook()}>
								<span className="gst-btni">
									<Ico n="link" />
									Copy look
								</span>
							</Btn>
							<span className="gst-asep" />
							<Btn className={`sm gst-cmpb ${s.cmpLocked ? 'on' : ''}`} aria-pressed={s.cmpLocked} aria-label="Compare with what’s applied and Steam’s own" title={s.cmpLocked ? 'Click (or Esc) to close the comparison' : 'Compare with what’s applied and Steam’s own (click to keep it open)'} onPointerEnter={(e) => s.hoverCompare(e.currentTarget)} onPointerLeave={() => s.hoverCompare(null)} onClick={(e) => s.lockCompare(e.currentTarget, !s.cmpLocked)}>
								<span className="gst-btni">
									<Ico n="compare" />
								</span>
							</Btn>
							{sv ? (
								<SaveBtn className="gpe-btn sm gst-inbar" on onToggle={() => void s.dropSavedMany([sv.id])} />
							) : !multiStyle && cover?.state === 'ready' && !!cover.file ? (
								<SaveBtn className="gpe-btn sm gst-inbar" on={s.isCoverSaved(cover)} onToggle={() => void s.toggleSaveCover(cover)} />
							) : (
								<span className="gpe-btn sm gst-inbar dis" aria-hidden>
									<Ico n="bookmark" />
								</span>
							)}
							{sv && s.big?.url ? (
								<ZoomBtn className="gpe-btn sm gst-inbar" anchor=".gst-big" save={{ on: true, toggle: () => void s.dropSavedMany([sv.id]) }} src={s.big.url} fb={s.big.fallback ?? s.big.url} info={[sv.label]} />
							) : !sv && !multiStyle && cover?.url ? (
								<ZoomBtn className="gpe-btn sm gst-inbar" anchor=".gst-big" save={cover.state === 'ready' && !!cover.file ? { on: s.isCoverSaved(cover), toggle: () => void s.toggleSaveCover(cover) } : undefined} src={cover.url} info={cover.style ? [famName(cover.style.family ?? ''), `seed ${cover.seed}`] : undefined} />
							) : (
								<span className="gpe-btn sm gst-inbar dis" aria-hidden>
									<Ico n="expand" />
								</span>
							)}
						</div>
						<PictureLists />
					</div>
				</div>
			</div>
		</div>
	);
}
