import { artStamp } from './gamePic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gameLabel } from './matchStore';
import { openSgdbBrowser, openStylizer } from './sgdbBrowser';
import { getLook } from './stylizer';
import { applyOfficial, candidateUrls, clearArtwork, getApplied, getArtSizes, getArtState, lightenArt, getIconUrls, iconIsOfficial, isOurOfficial, officialNews, SLOTS, stillOurs, type ApplyResult, type ArtSlot, type ArtState, type SlotInfo } from './artwork';
import { hidePeek, showPeek } from './artPeek';
import { LIGHTEN_FROM } from './slimArt';
import { currentIconSrc, forgetIcon, hasSavedIcon, onInstallStatus, pinCurrentIcon } from './libraryList';
import { refillPreview } from './fillerArt';
import { applyStoreArt, hasStoreArt, storeReplaceSource } from './importer';
import { isIconLocked, setIconLocked } from './prefs';
import { resetSteamIcon, setSteamIcon, steamIconChanged } from './steamIcon';
import { Btn, Switch } from './ui';

/**
 * The Artwork tab of the page menu: a game's five pictures (cover, wide cover, page header, logo, icon) large in a row, each with its state under it.
 *
 *  - Pointing at one opens a large preview: what is shown now beside the official picture (or just the one when they are the same).
 *  - A click (or "Change") picks another picture, "Official" puts Steam's back. A picture of the user's own needs a second click before it is replaced.
 *  - "Use all official" fills only what is empty or official already, unless "Replace mine too" is on.
 *  - Steam games: nothing to apply (Steam shows its own), but a slot with the user's picture can go back to the official one.
 *  - An itch.io game with no Steam match has its store's pictures as the "official" ones; a game with neither only has the user's own.
 */

type Status = { text: string; tone?: 'ok' | 'bad' };

/** Where the large preview goes: centred over the page menu's width, above the row of pictures (so the buttons on the pictures stay free), or below it when there is more room. */
function besideRow(tile: Element): DOMRect | undefined {
	const view = tile.ownerDocument.defaultView;
	const menu = tile.closest('.gm')?.getBoundingClientRect();
	const t = tile.getBoundingClientRect();
	if (!view || !menu) return undefined;
	const above = t.top - 44; // the window's own bar stays free
	const below = view.innerHeight - t.bottom - 8;
	return above >= Math.min(below, 420) ? new DOMRect(menu.left, 40, menu.width, above) : new DOMRect(menu.left, t.bottom + 4, menu.width, below);
}

/** Steam serves the files of `userdata/<id>/config/grid` here (what a game's custom art is). */
const customUrl = (file: string | undefined, stamp: number) => (file ? `https://steamloopback.host/customimages/${file.replace(/^.*[\\/]/, '')}?t=${stamp}` : null);

/** What each game's pictures were the last time they were read, so opening the tab again shows them at once instead of Steam's first and yours a moment later. */
type Known = { real: number; art: ArtState | null; stamp: number; sizes: Partial<Record<ArtSlot, number>>; previews: Partial<Record<ArtSlot, string>>; store: Partial<Record<ArtSlot, string>>; icon?: string | null };
const seen = new Map<number, Known>();

export function ArtworkEditor({ appid, real, native, trailing }: { appid: number; real: number; native: boolean; /** more buttons for the row under the pictures */ trailing?: React.ReactNode }) {
	/** A non-Steam game with no Steam match: Steam has no official pictures for it, so only the user's own art (SteamGridDB by name, the Stylizer) applies. */
	const bare = !native && !real;
	/** ...unless its store page has a picture: an itch.io game gets that art when it is added, and can get it back here */
	const fromStore = bare && hasStoreArt(appid);
	const was = seen.get(appid)?.real === real ? seen.get(appid) : undefined;
	const [art, setArt] = useState<ArtState | null>(was?.art ?? null);
	const [status, setStatus] = useState<Partial<Record<ArtSlot, Status>>>({});
	const [busy, setBusy] = useState(false);
	const [sizes, setSizes] = useState<Partial<Record<ArtSlot, number>>>(was?.sizes ?? {});
	const [armed, setArmed] = useState<ArtSlot | 'all' | null>(null);
	const [replaceAll, setReplaceAll] = useState(false);
	const [armReset, setArmReset] = useState(false);
	const [summary, setSummary] = useState('');
	const [iconShow, setIconShow] = useState<string | null | undefined>(was?.icon);
	const [locked, setLocked] = useState(isIconLocked(appid));
	const [saved, setSaved] = useState(hasSavedIcon(appid));
	const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const [stamp, setStamp] = useState(() => was?.stamp ?? artStamp(appid));
	const [missing, setMissing] = useState<Partial<Record<ArtSlot, boolean>>>({});
	/** a Steam game whose icon this plugin replaced (there is a backup to restore) */
	const [iconSwapped, setIconSwapped] = useState(false);
	useEffect(() => {
		if (native) void steamIconChanged(appid).then(setIconSwapped);
	}, [appid, native, stamp]);
	const pickIcon = (file: File) => {
		const reader = new FileReader();
		reader.onload = async () => {
			setBusy(true);
			mark('icon', { text: 'Applying…' });
			const r = await setSteamIcon(appid, String(reader.result));
			mark('icon', r.ok ? { text: 'Applied', tone: 'ok' } : { text: r.error ?? 'Could not apply', tone: 'bad' });
			setBusy(false);
			afterChange();
		};
		reader.readAsDataURL(file);
	};
	const restoreIcon = async () => {
		setBusy(true);
		const r = await resetSteamIcon(appid);
		mark('icon', r.ok ? { text: 'Steam’s own icon is back', tone: 'ok' } : { text: r.error ?? 'Could not restore', tone: 'bad' });
		setBusy(false);
		afterChange();
	};

	// an icon counts as custom when the shortcut's `icon` field is set or an .ico / .png icon sits in the grid folder (a bare `_icon.jpg` is Steam's own cache of the exe icon)
	const hasFile = (info: SlotInfo) => !!art?.[info.slot];
	// Official art this plugin applied is not "custom": no confirmation to replace it, and it can be refreshed when Steam's picture changes
	const isOfficial = (info: SlotInfo) => !native && hasFile(info) && isOurOfficial(appid, info.slot, art?.[info.slot]);
	const isCustom = (info: SlotInfo) => hasFile(info) && !isOfficial(info);
	const [upd, setUpd] = useState<Partial<Record<ArtSlot, boolean>>>({});
	// the preview shows the picture Steam really lists (newer games keep theirs in a hash folder, the fixed path 404s)
	const [previews, setPreviews] = useState<Partial<Record<ArtSlot, string>>>(was?.previews ?? {});
	/** What Replace would write for an itch.io game with no Steam match (SteamGridDB, else its cover). */
	const [replaceWith, setReplaceWith] = useState<Partial<Record<ArtSlot, string>>>(was?.store ?? {});
	useEffect(() => void seen.set(appid, { real, art, stamp, sizes, previews, store: replaceWith, icon: iconShow }), [appid, real, art, stamp, sizes, previews, replaceWith, iconShow]);
	useEffect(() => {
		let dead = false;
		if (!fromStore) return undefined;
		void (async () => {
			const src = await storeReplaceSource(appid).catch(() => ({ cover: null as string | null, title: '' }));
			const pics = await refillPreview(src.title || gameLabel(appid, real), src.cover ?? undefined).catch(() => ({}));
			if (!dead) setReplaceWith(pics);
		})();
		return () => {
			dead = true;
		};
	}, [fromStore, appid, real]);
	useEffect(() => {
		let dead = false;
		setMissing({});
		if (!real) return undefined;
		void (async () => {
			const out: Partial<Record<ArtSlot, string>> = {};
			for (const info of SLOTS) {
				if (info.slot === 'icon') continue;
				const list = await candidateUrls(info, real);
				if (list[0]) out[info.slot] = list[0];
				else if (!dead) setMissing((m) => ({ ...m, [info.slot]: true }));
			}
			if (!dead) setPreviews(out);
		})();
		return () => {
			dead = true;
		};
	}, [real]);
	useEffect(() => {
		if (native || bare || !art) return undefined;
		let dead = false;
		void (async () => {
			const out: Partial<Record<ArtSlot, boolean>> = {};
			let sharper = 0;
			for (const info of SLOTS) {
				const sig = getApplied(appid)[info.slot]?.sig ?? '';
				if (dead || info.slot === 'icon' || !isOfficial(info) || !stillOurs(sig, sizes[info.slot])) continue;
				const news = await officialNews(info, real, sig);
				if (news === 'new') out[info.slot] = true;
				// the same picture in Steam's double size: nothing to decide, so it is simply taken
				else if (news === 'sharper' && !dead && (await applyOfficial(info, appid, real, true, art[info.slot])) === 'applied') sharper++;
			}
			if (dead) return;
			setUpd(out);
			if (sharper) afterChange();
		})();
		return () => {
			dead = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [art, sizes, real, appid, native]);

	useEffect(() => {
		const on = (): void => void refreshRef.current(true);
		window.addEventListener('gpe-art-changed', on);
		return () => window.removeEventListener('gpe-art-changed', on);
	}, []);
	const refreshRef = useRef<(changed?: boolean) => Promise<void>>(async () => undefined);
	const refresh = useCallback(async (changed = false): Promise<void> => {
		let state = await getArtState(appid);
		for (let i = 0; state === null && i < 4; i++) {
			// unknown (the backend is restarting?): the buttons stay disabled while we ask again
			await new Promise((r) => setTimeout(r, 2500));
			state = await getArtState(appid);
		}
		setArt(state);
		if (changed) setStamp(Date.now()); // the same address again would show the old picture
		setSizes(await getArtSizes(appid));
	}, [appid]);
	refreshRef.current = refresh;
	useEffect(() => {
		void refresh();
		if (real) getIconUrls(real).then((u) => setIconShow(u ? u.show : null));
		else setIconShow(null);
		setLocked(isIconLocked(appid));
		setSaved(hasSavedIcon(appid));
		const off = onInstallStatus(() => setSaved(hasSavedIcon(appid)));
		return () => {
			off();
			clearTimeout(armTimer.current);
		};
	}, [appid, real, refresh]);

	const arm = (what: ArtSlot | 'all') => {
		setArmed(what);
		clearTimeout(armTimer.current);
		armTimer.current = setTimeout(() => setArmed(null), 3500);
	};
	/** A message takes the place of the state under a picture; "it worked" makes room for the new state after a moment, a problem stays. */
	const mark = (slot: ArtSlot, s: Status) => {
		setStatus((m) => ({ ...m, [slot]: s }));
		if (s.tone === 'ok') setTimeout(() => setStatus((m) => (m[slot] === s ? { ...m, [slot]: undefined } : m)), 4000);
	};
	useEffect(() => {
		if (!summary) return undefined;
		const t = setTimeout(() => setSummary(''), 6000);
		return () => clearTimeout(t);
	}, [summary]);

	/** Applies (or, for a native game, restores) one slot. */
	const run = async (info: SlotInfo, replacing: boolean): Promise<ApplyResult> => {
		mark(info.slot, { text: native ? 'Restoring…' : 'Applying…' });
		if (native) {
			const ok = info.slot === 'icon' ? (await resetSteamIcon(appid)).ok : await clearArtwork(info, appid);
			mark(info.slot, ok ? { text: 'Restored', tone: 'ok' } : { text: 'Could not restore', tone: 'bad' });
			return ok ? 'applied' : 'failed';
		}
		const r = fromStore ? await applyStoreArt(appid, info.slot).catch((): ApplyResult => 'failed') : await applyOfficial(info, appid, real, replacing, art?.[info.slot]);
		mark(
			info.slot,
			r === 'applied'
				? { text: 'Applied', tone: 'ok' }
				: r === 'locked'
					? { text: 'Icon is locked: unlock it to replace it', tone: 'bad' }
					: r === 'missing'
						? { text: fromStore ? 'None found for this game' : 'Steam has none for this game', tone: 'bad' }
						: { text: 'Could not apply', tone: 'bad' },
		);
		return r;
	};

	const afterChange = (): void => {
		setTimeout((): void => void refresh(true), 700); // Steam writes the file asynchronously
	};

	const one = async (info: SlotInfo) => {
		const custom = isCustom(info);
		if (custom && armed !== info.slot) return arm(info.slot);
		setArmed(null);
		setBusy(true);
		setSummary('');
		await run(info, hasFile(info));
		setBusy(false);
		afterChange();
	};

	const all = async () => {
		const todo = SLOTS.filter((s) => (native ? isCustom(s) : replaceAll || !isCustom(s)));
		const replacing = todo.some(isCustom);
		if (replacing && armed !== 'all') return arm('all');
		setArmed(null);
		setBusy(true);
		const counts = { applied: 0, missing: 0, failed: 0, locked: 0 };
		for (const info of todo) counts[await run(info, hasFile(info))]++;
		const kept = SLOTS.length - todo.length;
		setSummary(
			native
				? `Restored ${counts.applied} slot${counts.applied === 1 ? '' : 's'}.`
				: `Applied ${counts.applied}${kept ? ` · kept ${kept} custom` : ''}${counts.locked ? ' · icon locked' : ''}${counts.missing ? ` · ${counts.missing} not available` : ''}${counts.failed ? ` · ${counts.failed} failed` : ''}.`,
		);
		setBusy(false);
		afterChange();
	};

	const customCount = SLOTS.filter(isCustom).length;
	const emptyCount = SLOTS.length - customCount; // slots Apply all may fill: empty ones and the official art we applied
	useEffect(() => {
		if (!customCount) setReplaceAll(false); // its switch is hidden now: it must not come back switched on
	}, [customCount]);
	if (native && art === null) return null; // unknown: nothing is shown rather than a guess about the user's own art
	const allDisabled = busy || art === null || (native ? customCount === 0 : !replaceAll && emptyCount === 0); // nothing to do: every slot already custom

	const RATIO: Record<string, number> = { capsule: 0.667, wide: 2.14, hero: 3.1, logo: 1.5, icon: 0.667 };
	const resetAll = async () => {
		if (!armReset) {
			setArmReset(true);
			setTimeout(() => setArmReset(false), 3500);
			return;
		}
		setArmReset(false);
		setBusy(true);
		for (const info of SLOTS) if (isCustom(info)) await (info.slot === 'icon' ? resetSteamIcon(appid) : clearArtwork(info, appid));
		setSummary('Your own pictures are removed.');
		setBusy(false);
		afterChange();
	};
	return (
		<div className="gm-art">
			<div className="gm-arow">
				{SLOTS.map((info) => {
					const custom = isCustom(info);
					const stylized = info.slot === 'capsule' && custom && !!getLook(appid);
					const steamUrl = fromStore ? (replaceWith[info.slot] ?? null) : info.slot === 'icon' ? (iconShow ?? null) : (previews[info.slot] ?? (real ? info.urls(real).slice(-1)[0] : null));
					const shown = info.slot === 'icon' ? (currentIconSrc(appid) ?? null) : hasFile(info) ? customUrl(art?.[info.slot], stamp) : art === null && !native ? null : native || !bare ? steamUrl : null;
					const st = status[info.slot];
					const confirming = armed === info.slot;
					const state = art === null ? '…' : info.slot === 'icon' && locked ? 'Locked' : stylized ? 'Stylized' : custom ? 'Custom' : isOfficial(info) ? (upd[info.slot] ? 'Update ready' : 'Official') : native ? 'Steam’s own' : info.slot === 'icon' ? (iconIsOfficial(appid, real) ? 'Official' : 'Your icon') : 'Empty';
					// always both, side by side: what is on the page now and Steam's own, so the sizes never jump and "is this mine?" is answered at a glance
					// an icon has no file of its own to look at: it is Steam's only when we put it there (or the game is a Steam game)
					const iconOfficial = info.slot === 'icon' && (native || iconIsOfficial(appid, real));
					const same = info.slot === 'icon' ? iconOfficial && !!shown : !custom && !!shown;
					const fresher = isOfficial(info) && !!upd[info.slot];
					const cards = [
						{ label: 'Now', note: state, kind: 'current' as const, url: shown, empty: 'Nothing set' },
						...(steamUrl || same ? [{ label: fromStore ? 'From its store' : 'Official', note: fresher ? 'Steam has a new one' : same ? 'The same picture' : undefined, kind: 'official' as const, url: same && !fresher && info.slot !== 'icon' ? shown : (steamUrl ?? shown) }] : []),
					];
					const peek = {
						onMouseEnter: (e: React.MouseEvent<HTMLDivElement>) => {
							const tile = e.currentTarget;
							const img = tile.querySelector('img');
							const own = img?.naturalWidth ? img.naturalWidth / img.naturalHeight : 0;
							// a logo can have any shape: its frame follows the picture
							const ratio = info.slot === 'logo' && own ? Math.max(1, Math.min(3.2, own)) : info.peek.ratio;
							showPeek(tile, { title: info.label, fit: { ratio, maxW: info.slot === 'icon' ? 220 : info.slot === 'logo' ? 620 : 1200 }, pad: 12, bare: info.slot === 'logo' || info.slot === 'icon', area: () => besideRow(tile), cards });
						},
						onMouseLeave: (e: React.MouseEvent<HTMLDivElement>) => hidePeek(e.currentTarget),
					};
					const browse = info.slot === 'icon' || busy ? undefined : () => openSgdbBrowser({ appid, real, name: gameLabel(appid, real), native, slot: info.slot });
					const canReset = !((native && !custom) || (bare && !fromStore)) && !(!native && !fromStore && !!missing[info.slot]);
					return (
						<figure key={info.slot} style={{ flex: RATIO[info.slot] ?? 1 }}>
							<div className={`gm-fr${info.slot === 'logo' ? ' lo' : info.slot === 'icon' ? ' ic nar' : info.slot === 'capsule' ? ' nar' : ''}${browse ? ' go' : ''}`} style={{ aspectRatio: String(RATIO[info.slot] ?? 1) }} tabIndex={0} onClick={browse} {...peek}>
								{shown ? <img src={shown} alt="" draggable={false} decoding="sync" /> : art !== null && <span className="gm-none">None</span>}
								<div className="gm-ov" onClick={(e) => (e.target as Element).closest('button') && e.stopPropagation()}>
									{info.slot === 'icon' ? (
										!native && (
											<button
												type="button"
												className="gm-b"
												onClick={() => {
													const next = !locked;
													setIconLocked(appid, next);
													setLocked(next);
													if (next) void pinCurrentIcon(appid);
												}}
											>
												{locked ? 'Unlock' : 'Lock'}
											</button>
										)
									) : (
										<button type="button" className="gm-b" aria-label={`${info.label}: pick another picture on SteamGridDB`} disabled={busy} onClick={browse}>
											Change
										</button>
									)}
									{canReset && (
										<button type="button" className="gm-b" aria-label={`${info.label}: use the official picture`} disabled={busy || art === null} onClick={() => void one(info)}>
											{confirming ? 'Sure?' : isOfficial(info) ? (upd[info.slot] ? 'Update' : 'Re-Apply') : 'Official'}
										</button>
									)}
								</div>
							</div>
							<figcaption>
								{info.slot === 'hero' ? 'Page Header' : info.label}
							</figcaption>
							<div className="gm-ex">
								<span className={`gm-st ${st ? st.tone ?? '' : custom ? 'my' : fresher ? 'new' : ''}`} role={st ? 'status' : undefined}>
									{st ? st.text : state}
								</span>
								{info.slot !== 'icon' && hasFile(info) && (sizes[info.slot] ?? 0) > LIGHTEN_FROM && (
									<button
										type="button"
										className="gm-lk"
										title="A picture this large makes the page open slowly. A lighter one looks the same, and the original is kept."
										disabled={busy}
										onClick={async () => {
											const file = art?.[info.slot];
											if (!file) return;
											setBusy(true);
											const was = sizes[info.slot] ?? 0;
											const r = await lightenArt(appid, info, file, (d, t) => mark(info.slot, { text: `Optimizing… ${Math.round((100 * d) / t)} %` }));
											await refresh();
											setBusy(false);
											mark(info.slot, r === 'done' ? { text: `Optimized (was ${Math.round(was / 1048576)} MB).`, tone: 'ok' } : r === 'small' ? { text: 'This picture cannot get much smaller.' } : { text: 'Could not optimize it. Nothing was changed.', tone: 'bad' });
										}}
									>
										Optimize · {Math.round((sizes[info.slot] ?? 0) / 1048576)} MB
									</button>
								)}
								{info.slot === 'icon' && native && (
									<>
										<label className="gm-lk">
											Choose Picture…
											<input
												type="file"
												accept="image/png,image/jpeg,image/webp,image/x-icon"
												style={{ display: 'none' }}
												disabled={busy}
												onChange={(e) => {
													const f = e.target.files?.[0];
													e.target.value = '';
													if (f) pickIcon(f);
												}}
											/>
										</label>
										{iconSwapped && !custom && (
											<button type="button" className="gm-lk" disabled={busy} onClick={() => void restoreIcon()}>
												Restore Steam’s Icon
											</button>
										)}
									</>
								)}
								{info.slot === 'icon' && !native &&
									(saved ? (
										<button
											type="button"
											className="gm-lk"
											title="This icon is remembered, and put back when Steam resets it"
											onClick={() => {
												forgetIcon(appid);
												setSaved(false);
											}}
										>
											Forget
										</button>
									) : (
										<button type="button" className="gm-lk" title="Remember this icon, and put it back when Steam resets it" onClick={() => void pinCurrentIcon(appid).then((ok) => ok && setSaved(true))}>
											Remember
										</button>
									))}
							</div>
						</figure>
					);
				})}
			</div>
			<div className="gm-act">
				<Btn variant="primary" onClick={() => openSgdbBrowser({ appid, real, name: gameLabel(appid, real), native, slot: 'capsule' })}>
					Browse SteamGridDB
				</Btn>
				<Btn onClick={() => openStylizer({ appid, real, name: gameLabel(appid, real), native })}>Open In The Stylizer</Btn>
				{trailing}
				<span className="gm-sum" role="status">
					{summary}
				</span>
				<span className="gm-sp" />
				{!native && !bare && customCount > 0 && (
					<label className="gm-rep">
						<Switch label="All official also replaces my own pictures" checked={replaceAll} onChange={setReplaceAll} />
						Replace Mine Too
					</label>
				)}
				{!(bare && !fromStore) && !(native && customCount === 0) && (
					<Btn disabled={allDisabled} onClick={() => void all()}>
						{armed === 'all' ? 'Sure? Click Again' : 'Use All Official'}
					</Btn>
				)}
				{customCount > 0 && (
					<Btn disabled={busy || art === null} onClick={() => void resetAll()}>
						{armReset ? 'Sure? Click Again' : 'Remove My Pictures'}
					</Btn>
				)}
			</div>
		</div>
	);
}
