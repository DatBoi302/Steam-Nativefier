import { useEffect, useMemo, useState } from 'react';
import { escFor, openLayer } from './layers';
import { createRoot, type Root } from 'react-dom/client';
import { AchIcon, fmtCount, fmtDate, fmtPercent, isSecret } from './achievementParts';
import { getLibraryDocument } from './dom';
import { steamSel } from './steamSelectors';
import type { Achievement, AchievementData } from './matchStore';
import { getCurrentAppid, getCurrentPath, onNavigate } from './pageWatcher';
import { themed } from './themeColors';

/**
 * Our own achievements page: only shown when Steam's page (nativeAchievements.ts) can't take our list. It used to be a copy of Steam's page drawn
 * with Steam's classes; when Steam redesigned that page (2026-12-16) the classes were gone and icons filled the whole window. A fallback must not
 * depend on the thing it stands in for, so everything here is ours: prefix `ga-`, one style element inside the page.
 * Esc, the X or a click beside the panel closes it.
 */

const OVERLAY_MARKER = 'data-gpe-achoverlay';

const CSS = `
.ga { position: absolute; inset: 0; z-index: 40; display: flex; justify-content: center; align-items: flex-start; gap: 10px; padding: 40px 24px 0; box-sizing: border-box; background: rgba(10,10,12,.55); backdrop-filter: blur(12px) brightness(.6); color: #e8eaed; font-size: 14px; animation: ga-in .18s ease-out; }
@keyframes ga-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .ga { animation: none; } }
.ga-page { position: relative; display: flex; flex-direction: column; width: min(1100px, 100% - 60px); height: calc(100% - 24px); overflow: hidden; border-radius: 10px; background: #16171a; box-shadow: 0 0 0 1px rgba(255,255,255,.09), 0 24px 60px rgba(0,0,0,.5); }
.ga-head { position: relative; display: flex; align-items: flex-end; gap: 18px; padding: 22px 24px 18px; overflow: hidden; }
.ga-head::before { content: ""; position: absolute; inset: -30px; background: var(--ga-hero) center 35% / cover; filter: blur(22px) saturate(1.2); opacity: .35; }
.ga-head > * { position: relative; }
.ga-cover { flex: none; width: 92px; height: 138px; border-radius: 5px; object-fit: cover; box-shadow: 0 6px 18px rgba(0,0,0,.5); }
.ga-head h2 { margin: 0 0 10px; font-size: 24px; font-weight: 700; color: #fff; }
.ga-sum { display: flex; justify-content: space-between; margin-bottom: 7px; font-variant-numeric: tabular-nums; color: #c3c7cd; }
.ga-bar { height: 8px; border-radius: 4px; background: rgba(255,255,255,.12); overflow: hidden; }
.ga-bar i { display: block; height: 100%; border-radius: 4px; background: var(--gpe-accent, #1a9fff); }
.ga-tools { display: flex; align-items: center; gap: 8px; padding: 12px 24px; border-bottom: 1px solid rgba(255,255,255,.07); }
.ga-tools button { height: 32px; padding: 0 14px; border: 0; border-radius: 6px; background: none; color: #9aa0a8; font: inherit; font-weight: 600; cursor: pointer; transition: color .15s, background-color .15s; }
.ga-tools button:hover { color: #fff; background: rgba(255,255,255,.07); }
.ga-tools button[aria-selected=true] { color: #fff; background: rgba(255,255,255,.12); }
.ga-tools input { margin: 0 0 0 auto !important; width: 240px; height: 32px; padding: 0 12px; box-sizing: border-box; border: 0; border-radius: 6px; background: rgba(0,0,0,.35); box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); color: #fff; font: inherit; }
.ga-list { flex: 1; min-height: 0; overflow: auto; padding: 8px 24px 24px; }
.ga-list h3 { margin: 16px 0 8px; font-size: 13px; font-weight: 700; color: #9aa0a8; }
.ga-row { position: relative; display: flex; align-items: center; gap: 14px; min-height: 64px; margin-bottom: 6px; padding: 8px 14px 8px 8px; box-sizing: border-box; border-radius: 7px; overflow: hidden; background: rgba(255,255,255,.035); content-visibility: auto; contain-intrinsic-size: auto 64px; }
.ga-row > i { position: absolute; inset: 0 auto 0 0; background: rgba(255,255,255,.045); }
.ga-row > * { position: relative; }
.ga-ic, .ga-ic > * { flex: none; width: 48px !important; height: 48px !important; overflow: hidden; border-radius: 4px; }
.ga-ic img { width: 48px; height: 48px; object-fit: cover; }
.ga-ic > div { display: grid; place-items: center; font-size: 22px; background: rgba(255,255,255,.06); }
.ga-tx { flex: 1; min-width: 0; }
.ga-tx b { display: block; color: #fff; font-weight: 600; }
.ga-tx span { color: #9aa0a8; font-size: 13px; }
.ga-r { flex: none; min-width: 130px; text-align: right; color: #9aa0a8; font-size: 13px; font-variant-numeric: tabular-nums; }
.ga-r .ga-bar { width: 130px; height: 5px; margin: 5px 0 0 auto; }
.ga-x { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 8px; background: rgba(255,255,255,.07); color: #fff; cursor: pointer; transition: background-color .15s; }
.ga-x:hover { background: rgba(255,255,255,.16); }
.ga-x svg { width: 16px; height: 16px; }
.ga :focus-visible { outline: 2px solid var(--gpe-accent, #1a9fff); outline-offset: 1px; }
`;

let root: Root | undefined;
let host: HTMLElement | undefined;

export function closeAchievementsOverlay() {
	try {
		root?.unmount();
	} catch {
		/* already gone */
	}
	host?.remove();
	root = undefined;
	host = undefined;
}

// it belongs to one game's page: another game, or any page that is not a game (the store view aside, which is drawn over it), closes it
onNavigate((appid) => {
	if (!host) return;
	const mine = Number(host.getAttribute(OVERLAY_MARKER)) || null;
	if (appid !== null ? appid !== mine : !getCurrentPath().startsWith('/browser')) closeAchievementsOverlay();
});

type Props = { data: AchievementData; resolved: number; shortcutAppid: number; gameName: string };

export function openAchievementsOverlay(props: Props) {
	const doc = getLibraryDocument();
	closeAchievementsOverlay();
	const parent = doc.querySelector(steamSel('appMain', 'AppDetailsMain')) ?? doc.body;
	host = doc.createElement('div');
	host.setAttribute(OVERLAY_MARKER, String(getCurrentAppid() ?? ''));
	host.className = 'ga gpe-ach';
	host.addEventListener('mousedown', (e) => e.target === host && closeAchievementsOverlay());
	parent.appendChild(host);
	openLayer(host, { page: true });
	root = createRoot(host);
	root.render(<AchievementsPage {...props} />);
}

type Tab = 'mine' | 'global';

const Bar = ({ pct }: { pct: number }) => (
	<div className="ga-bar">
		<i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
	</div>
);

function AchievementsPage({ data, resolved, shortcutAppid, gameName }: Props) {
	const list = data.list ?? [];
	const earned = data.earned ?? 0;
	const total = data.total ?? list.length;
	const [tab, setTab] = useState<Tab>('mine');
	const [query, setQuery] = useState('');
	const doc = getLibraryDocument();

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => e.key === 'Escape' && escFor(host ?? null, e) && closeAchievementsOverlay();
		doc.addEventListener('keydown', onKey);
		return () => doc.removeEventListener('keydown', onKey);
	}, [doc]);

	const q = query.trim().toLowerCase();
	const shown = useMemo(() => list.filter((a) => !q || (!isSecret(a) && `${a.name} ${a.desc ?? ''}`.toLowerCase().includes(q))), [list, q]);
	const unlocked = shown.filter((a) => a.earned);
	const locked = shown.filter((a) => !a.earned && !isSecret(a));
	const secrets = shown.filter(isSecret).length;
	const pct = total > 0 ? (100 * earned) / total : 0;

	const row = (a: Achievement, global: boolean) => {
		const secret = isSecret(a);
		return (
			<div key={a.id} className="ga-row">
				{global && <i style={{ width: `${a.percent ?? 0}%` }} />}
				<div className="ga-ic">
					<AchIcon a={a} size={48} />
				</div>
				<div className="ga-tx">
					<b>{secret ? 'Hidden achievement' : a.name}</b>
					<span>{secret ? 'Hidden until you unlock it' : (a.desc ?? '')}</span>
				</div>
				<div className="ga-r">
					{global ? (a.percent === undefined ? '' : fmtPercent(a.percent)) : a.earned ? (a.time ? `Unlocked ${fmtDate(a.time, true)}` : 'Unlocked') : a.progress ? `${fmtCount(a.progress.cur)} / ${fmtCount(a.progress.max)}` : ''}
					{!global && !a.earned && a.progress && <Bar pct={(100 * a.progress.cur) / a.progress.max} />}
				</div>
			</div>
		);
	};

	const hero = `/customimages/${shortcutAppid}_hero.jpg`;
	const cdn = `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${resolved}`;
	return (
		<>
			<style>{themed(CSS)}</style>
			<div className="ga-page" role="dialog" aria-label={`Achievements of ${gameName}`}>
				<div className="ga-head" style={{ ['--ga-hero' as string]: `url("${hero}"), url("${cdn}/library_hero.jpg")` }}>
					<img className="ga-cover" alt="" src={`${cdn}/library_600x900.jpg`} onError={(e) => (e.currentTarget.style.display = 'none')} />
					<div style={{ flex: 1, minWidth: 0 }}>
						<h2>{gameName}</h2>
						<div className="ga-sum">
							<span>{data.partial ? `${earned} unlocked` : `${earned} of ${total} unlocked`}</span>
							{!data.partial && <span>{Math.round(pct)}%</span>}
						</div>
						{!data.partial && <Bar pct={pct} />}
					</div>
				</div>
				<div className="ga-tools" role="tablist">
					<button type="button" role="tab" aria-selected={tab === 'mine'} onClick={() => setTab('mine')}>
						Mine
					</button>
					<button type="button" role="tab" aria-selected={tab === 'global'} onClick={() => setTab('global')}>
						All players
					</button>
					<input type="text" placeholder="Search achievements" aria-label="Search achievements" value={query} onChange={(e) => setQuery(e.target.value)} />
				</div>
				<div className="ga-list">
					{tab === 'global' ? (
						[...shown].sort((x, y) => (y.percent ?? -1) - (x.percent ?? -1)).map((a) => row(a, true))
					) : (
						<>
							{unlocked.length > 0 && <h3>Unlocked</h3>}
							{unlocked.map((a) => row(a, false))}
							{locked.length > 0 && <h3>Locked</h3>}
							{locked.map((a) => row(a, false))}
							{secrets > 0 && <h3>{secrets === 1 ? '1 hidden achievement left' : `${secrets} hidden achievements left`}</h3>}
						</>
					)}
					{!shown.length && <h3>No achievement matches “{query}”.</h3>}
				</div>
			</div>
			<button type="button" className="ga-x" aria-label="Close (Esc)" onClick={closeAchievementsOverlay}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
					<path d="M2 2l12 12M14 2L2 14" />
				</svg>
			</button>
		</>
	);
}

/** Debug aid (CDP): Steam's own page normally opens instead of this one; `__gpeNativeAch.force('x')` brings it up from the button. */
(globalThis as any).__gpeAchOverlay = { open: openAchievementsOverlay, close: closeAchievementsOverlay, isOpen: () => !!host };
