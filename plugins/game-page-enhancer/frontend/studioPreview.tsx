import { useEffect, useRef, useState } from 'react';
import { Btn } from './ui';
import { famName, valueName } from './stylizer';
import { Ico, Stack, type StackItem } from './studioParts';
import { pretty, RATIO, useStudio } from './studioState';

/** The left column of the studio: the big picture (or the fanned stack of the selected ones), what it is, and either the "applied now / Steam's own" pair (browse) or the settings of the cover and the base pictures (style). */

const isVideo = (u?: string | null) => !!u && /\.webm(\?|$)/i.test(u);

function Media({ url, playing, onError }: { url: string; playing?: boolean; onError?: () => void }) {
	const ref = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		const v = ref.current;
		if (!v) return;
		if (playing) void v.play().catch(() => undefined);
		else {
			v.pause();
			v.currentTime = 0;
		}
	}, [playing, url]);
	if (isVideo(url)) return <video key={url} ref={ref} src={url} muted loop playsInline autoPlay={playing} preload="auto" onError={onError} />;
	return <img src={url} alt="" draggable={false} onError={onError} />;
}

function Pic({ url, fallback, hid, empty }: { url: string | null; fallback?: string | null; hid?: boolean; empty?: string }) {
	const [src, setSrc] = useState(url);
	useEffect(() => setSrc(url), [url]);
	if (!src) return empty ? <span className="gst-nopic">{empty}</span> : null;
	return (
		<div className={`gst-pic ${hid ? 'hid' : ''}`}>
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
	const chips: string[] = [`type: ${famName(style.family ?? '')}`];
	for (const [k, label] of CHIP_FIELDS) {
		const v = style[k];
		if (v == null || v === '' || v === 'auto') continue;
		chips.push(`${label}: ${valueName(k, v)}${k === 'profile' && style.wear != null ? ' · ' + Number(style.wear).toFixed(1) : ''}`);
	}
	if (Array.isArray(style.labels) && style.labels.length) chips.push(`stickers: ${style.labels.length}`);
	return (
		<div className="gst-echo">
			{chips.slice(0, 7).map((c) => (
				<span key={c} className="gst-chip static">
					{c}
				</span>
			))}
		</div>
	);
}

export function PreviewCol() {
	const s = useStudio();
	const style = s.mode === 'style';
	const checker = s.slot === 'logo' || s.slot === 'icon';
	const [compare, setCompare] = useState(false);
	const cover = s.selCover;
	const nCs = s.cms ? s.csel.length : 0;
	const multiStyle = style && nCs >= 2;
	const nPick = s.ms ? s.picks.length : 0;
	const multiBrowse = !style && s.ms && nPick >= 2 && !s.point;
	const multi = multiStyle || multiBrowse;
	const empty = !style && s.ms && nPick === 0 && !s.point;
	const items: StackItem[] = style ? s.covers(s.csel).map((r) => ({ id: r.key, src: r.url ?? '' })) : s.picks.map((p) => ({ id: String(p.id), src: p.thumb }));
	const busy = style && !!s.sess.busy && !cover?.url;
	const baseUrl = s.active?.item?.url ?? s.active?.thumb ?? null;
	const lastCaption = style ? (multiStyle ? '' : cover?.style ? `${famName(cover.style.family ?? '')} · seed ${cover.seed}` : cover ? `seed ${cover.seed}` : '') : s.ms ? '' : s.ownSel ? 'Steam’s own' : s.big?.item ? `${pretty(s.big.item.style)} · ${s.big.item.width}×${s.big.item.height}` : '';
	const label = style ? (multiStyle ? `${nCs} selected` : s.applied ? 'Applied' : 'Selected') : s.point ? 'Under the mouse' : s.ms ? (nPick ? `${nPick} selected` : 'Nothing selected yet') : s.ownSel ? 'Selected: default' : s.big ? s.big.caption : '';
	const title = style ? s.name : s.browsedName;
	const nameKey = useRef(title);
	const [anim, setAnim] = useState(0);
	useEffect(() => {
		if (nameKey.current !== title) {
			nameKey.current = title;
			setAnim((a) => a + 1);
		}
	}, [title]);
	const removeStack = (id: string) => (style ? s.pickCover(s.sess.get(id)!, { ctrlKey: true }) : s.removePick(Number(id)));
	const bases = s.bases;

	return (
		<div className="gst-pcol">
			<div className="gst-phead">
				<b key={anim} className={anim ? 'gst-nin' : ''} title={title}>
					{title}
				</b>
				<span>{lastCaption}</span>
			</div>
			<div className="gst-pbody">
				<div
					className={`gst-big ${checker ? 'checker' : ''} ${multi ? 'multi' : ''} ${empty ? 'empty' : ''} ${busy ? 'busy' : ''} ${s.applied && style ? 'done' : ''} ${style && cover?.url && !multi ? 'canhold' : ''}`}
					style={{ aspectRatio: RATIO[s.slot] }}
					onPointerDown={() => style && !multi && setCompare(true)}
					onPointerUp={() => setCompare(false)}
					onPointerLeave={() => setCompare(false)}
					onPointerCancel={() => setCompare(false)}
				>
					{style ? (
						<>
							<Pic url={baseUrl} fallback={s.active?.thumb} hid={!!cover?.url && !compare} />
							{cover?.url && <Pic url={cover.url} hid={compare} />}
						</>
					) : (
						<Pic url={s.big?.url ?? null} fallback={s.big?.fallback} empty="Point at a picture to see it here" />
					)}
					<Stack items={multi ? items : []} ar={s.ar} onRemove={removeStack} />
					<span className={`gst-stackn ${multi ? 'on' : ''}`}>{style ? nCs : nPick}</span>
					<div className="gst-shim">
						<span className="gst-rec">
							<i />
							REC
						</span>
					</div>
					<div className="gst-stamp">
						<Ico n="check" />
					</div>
					<div className="gst-hold">Hold to compare with the original</div>
				</div>
				<div className="gst-blab">{label}</div>
				<div className="gst-lows">
					<div className="gst-low b">
						{s.ms ? (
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
						<div className="gst-frames">
							<Frame label="Applied now" url={s.current} slotRatio={RATIO[s.slot]} checker={checker} empty={s.slot === 'icon' ? 'From the exe' : 'Nothing set'} onHover={s.hoverCompare} />
							<Frame label="Steam’s own" url={s.own} slotRatio={RATIO[s.slot]} checker={checker} empty={s.real ? 'Steam has none' : 'No Steam match'} onHover={s.hoverCompare} />
						</div>
						<div className="gpe-sgdb-hint">Click a picture to select it. Hold the mouse on one to flip it to what is applied now. Point at the big picture, “Applied now” or “Steam’s own” to compare them large.</div>
					</div>
					<div className="gst-low s">
						<div>
							<div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
								{multiStyle ? (
									`${nCs} covers selected`
								) : cover ? (
									<>
										{cover.style ? famName(cover.style.family ?? '') : 'Cover'} <span className="gst-mut" style={{ fontWeight: 400 }}>· seed {cover.seed}</span>
									</>
								) : (
									s.stylizer && !s.installed ? 'The Stylizer is not installed yet' : 'Making the covers…'
								)}
							</div>
							{multiStyle ? <span className="gst-mut gst-tiny">Save takes all of them. Apply, More like this and Copy look need exactly one.</span> : s.installed ? <StyleChips style={cover?.style} /> : null}
						</div>
						<div style={{ display: 'flex', gap: 8 }}>
							<Btn tone="accent" className={`sm ${multiStyle || !cover?.style ? 'dis' : ''}`} onClick={s.moreLikeThis} title="Pins this cover’s type and look and re-rolls only what is still random">
								<span className="gst-btni">
									<Ico n="lock" />
									More like this
								</span>
							</Btn>
							<Btn className={`sm ${multiStyle || !cover?.style ? 'dis' : ''}`} onClick={() => void s.copyLook()} title="Copies this cover’s settings (JSON)">
								<span className="gst-btni">
									<Ico n="link" />
									Copy look
								</span>
							</Btn>
						</div>
						<div className="gst-trayh">
							<span>
								<b>Base pictures</b> · {bases.length}
							</span>
						</div>
						<div className="gst-tray">
							{bases.map((b) => (
								<button key={b.id} type="button" className={`gst-tb ${b.id === s.baseId ? 'on' : ''}`} title={b.label} onClick={() => s.setBaseId(b.id)}>
									{b.thumb && <img src={b.thumb} alt="" draggable={false} />}
									<span className="lb">{b.label}</span>
									{b.kind === 'sgdb' && (
										<span
											className="rm"
											role="button"
											title="Remove"
											onClick={(e) => {
												e.stopPropagation();
												s.setSrc((cur) => cur.filter((x) => 's' + x.id !== b.id));
												if (s.baseId === b.id) s.setBaseId(s.real ? 'own' : 'cur');
											}}
										>
											<Ico n="x" />
										</span>
									)}
								</button>
							))}
							<button type="button" className="gst-tb add" title="Back to SteamGridDB to select more pictures" onClick={s.addMore}>
								<Ico n="plus" />
								Add from SteamGridDB
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}

