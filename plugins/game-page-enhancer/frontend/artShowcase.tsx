import { choose, gamesWithPictures, useExampleGame } from './exampleGame';
import { useEffect, useRef, useState } from 'react';
import { candidateUrls, SLOTS } from './artwork';
import { hidePeek, showPeek } from './artPeek';
import { getOverride } from './matchStore';
import { noneOf, picLoad, startAt } from './pics';

/**
 * Settings -> Library & artwork -> Artwork: the pictures of one example game at their true shapes (cover, wide cover, hero, logo).
 * Hovering one shows the existing comparison: what the slot holds now beside Steam's official picture, placed beside the window.
 * The example is a game of yours with custom artwork; "Another game" steps to the next. Read-only: nothing here changes a picture.
 */

type G = { appid: number; name: string };
const SHAPES = [
	{ slot: 'capsule' as const, key: 'p', label: 'Cover', ratio: 2 / 3, note: '600 × 900', flex: 0.667 },
	{ slot: 'wide' as const, key: '', label: 'Wide cover', ratio: 2.14, note: '920 × 430', flex: 2.14 },
	{ slot: 'hero' as const, key: '_hero', label: 'Hero', ratio: 3.1, note: '3840 × 1240', flex: 3.1 },
	{ slot: 'logo' as const, key: '_logo', label: 'Logo', ratio: 1.5, note: 'PNG', flex: 1.5 },
	{ slot: 'icon' as const, key: '_icon', label: 'Icon', ratio: 1, note: '', flex: 0.8 },
];

const url = (id: number, key: string, ext: string) => `https://steamloopback.host/customimages/${id}${key}.${ext}`;

function Fig({ g, s }: { g: G; s: (typeof SHAPES)[number] }) {
	const first = () => {
		const list = s.slot === 'icon' ? (['jpg', 'png'] as const) : (['png', 'jpg'] as const);
		const urls = list.map((e) => url(g.appid, s.key, e));
		return noneOf(urls) ? null : list[startAt(urls)];
	};
	const [ext, setExt] = useState<'png' | 'jpg' | null>(first);
	useEffect(() => setExt(first()), [g.appid, s.slot]); // eslint-disable-line react-hooks/exhaustive-deps
	const frame = useRef<HTMLDivElement>(null);
	const info = SLOTS.find((x) => x.slot === s.slot)!;
	const real = getOverride(g.appid);
	const src = ext ? url(g.appid, s.key, ext) : null;
	if (!src && s.slot === 'icon') return null; // this game has no icon: no empty box
	const enter = async () => {
		const el = frame.current;
		if (!el) return;
		const official = real ? (await candidateUrls(info, real).catch(() => []))[0] ?? null : null;
		// the answer can come after the mouse has left: nothing would close the preview then
		if (!el.isConnected || !(el.matches(':hover') || el.contains(el.ownerDocument.activeElement))) return;
		showPeek(el, {
			title: `${g.name}: ${s.label}`,
			fit: info.peek,
			// centred below the pictures (over the switches), so the comparison never covers the picture it explains
			area: () => {
				const lower = frame.current?.ownerDocument.querySelector('.gw-grp[data-c=art]')?.getBoundingClientRect();
				const row = frame.current?.closest('.gwa-row')?.getBoundingClientRect();
				return lower && row ? new DOMRect(row.left, row.bottom, row.width, Math.max(lower.bottom, row.bottom + 260) - row.bottom) : undefined;
			},
			stack: 'row',
			cards: [
				{ label: 'Current', kind: 'current', url: src, empty: 'Nothing set: Steam shows its own fallback' },
				{ label: 'Official', kind: 'official', url: official, empty: real ? 'Steam has none for this game' : 'No Steam page linked' },
			],
		});
	};
	return (
		<figure style={{ flex: s.flex }}>
			<div ref={frame} className={`gwa-fr ${s.slot === 'logo' ? 'lo' : ''}`} style={{ aspectRatio: String(s.ratio) }} tabIndex={0} onMouseEnter={() => void enter()} onFocus={() => void enter()} onMouseLeave={(e) => hidePeek(e.currentTarget)} onBlur={(e) => hidePeek(e.currentTarget)}>
				{src ? <img {...picLoad(src)} src={src} alt="" draggable={false} onError={() => setExt(s.slot === 'icon' ? (ext === 'jpg' ? 'png' : null) : ext === 'png' ? 'jpg' : null)} /> : <i className="gwa-none">None</i>}
			</div>
			<figcaption>
				{s.label} {s.note && <small>{s.note}</small>}
			</figcaption>
		</figure>
	);
}

export function ArtShowcase() {
	const id = useExampleGame();
	useEffect(() => () => hidePeek(), []);
	const name = gamesWithPictures().find((x) => x.appid === id)?.name;
	if (!id || !name) return <p className="gwa-empty">{id ? '' : 'Looking for a game with all its pictures…'}</p>;
	const g: G = { appid: id, name };
	return (
		<>
			<h2 className="gwa-h">
				Every Picture Of {g.name}
				<button type="button" className="gs-btn gh sm" onClick={() => void choose()}>
					Another Game
				</button>
			</h2>
			<div className="gw-sf gwa-row">
				{SHAPES.map((s) => (
					<Fig key={s.slot} g={g} s={s} />
				))}
			</div>
		</>
	);
}
