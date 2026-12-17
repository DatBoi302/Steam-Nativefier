import { useCallback, useEffect, useRef, useState } from 'react';
import { gameLabel } from './matchStore';
import { openSgdbBrowser, openStylizer } from './sgdbBrowser';
import { Ico } from './studioParts';
import { getLook } from './stylizer';
import { applyOfficial, candidateUrls, clearArtwork, fetchOfficial, getApplied, getArtSizes, getArtState, lightenArt, getIconUrls, isOurOfficial, sigOf, SLOTS, type ApplyResult, type ArtSlot, type ArtState, type SlotInfo } from './artwork';
import { hidePeek, showPeek } from './artPeek';
import { LIGHTEN_FROM } from './slimArt';
import { currentIconSrc, forgetIcon, hasSavedIcon, onInstallStatus, pinCurrentIcon } from './libraryList';
import { refillPreview } from './fillerArt';
import { applyStoreArt, hasStoreArt, storeReplaceSource } from './importer';
import { isIconLocked, setIconLocked } from './prefs';
import { resetSteamIcon, setSteamIcon, steamIconChanged } from './steamIcon';
import { Btn, Muted, Switch } from './ui';
import { CAPSULE_ONLY, NO_STEAM_PIC } from './tipText';

/**
 * "Game Artwork" in a game page's gear panel: the five pictures of a game (library capsule, wide capsule, hero, logo, icon).
 *
 *  - Non-Steam game matched to a Steam game: each row shows the OFFICIAL picture and an Apply button; a slot that already
 *    holds custom art says so and needs a second click ("Replace?") before it is touched. "Apply all" fills only the empty
 *    slots unless "also replace" is switched on.
 *  - Native Steam game: nothing to apply (Steam already shows its own art), but a slot with custom art can be restored to
 *    the official picture (two clicks again).
 *  - Both kinds show two thumbnails per slot, Steam's own picture and what is shown now; hovering either opens the same large preview.
 *  - An itch.io game with no Steam match uses the same two columns: Default (what Replace writes) and Current.
 */

type Status = { text: string; tone?: 'ok' | 'bad' };

/** Steam serves the files of `userdata/<id>/config/grid` here (what a game's custom art is). */
const customUrl = (file: string | undefined, stamp: number) => (file ? `https://steamloopback.host/customimages/${file.replace(/^.*[\\/]/, '')}?t=${stamp}` : null);

function Preview({ info, url, getCurrent, native, bare, onMissing, current, sideLabel }: { info: SlotInfo; url: string | null; getCurrent: () => string | null; native: boolean; /** the small "Current" thumbnail beside the default picture (undefined: no second column) */ current?: string | null; /** no Steam match and no store picture: `url` is the picture set now */ bare?: boolean; onMissing: (missing: boolean) => void; /** label of the left picture in the hover (Steam games say Official) */ sideLabel?: string }) {
	const [ok, setOk] = useState(true);
	useEffect(() => setOk(true), [url]);
	// Steam has no picture for this slot (none listed, or the one listed does not load): the Apply button is faded
	useEffect(() => onMissing(url === null || (!!url && !ok)), [url, ok]);
	const [curOk, setCurOk] = useState(true);
	useEffect(() => setCurOk(true), [current]);
	const dual = current !== undefined;
	/** the large preview card, the same one from either thumbnail of the row */
	const peek = {
		onMouseEnter: (e: React.MouseEvent<HTMLDivElement>) =>
			showPeek(e.currentTarget, {
				title: info.label,
				fit: info.peek,
				cards: [
					{ label: 'Current', kind: 'current', url: getCurrent(), empty: native ? 'Nothing set' : info.slot === 'icon' ? 'No icon drawn yet' : 'Nothing set: Steam shows its own fallback' },
					...(bare ? [] : [{ label: sideLabel ?? (native ? 'Official (Restore)' : 'Official'), kind: 'official' as const, url, empty: sideLabel ? 'None found for this game' : 'Steam has none for this game' }]),
				],
			}),
		onMouseLeave: (e: React.MouseEvent<HTMLDivElement>) => hidePeek(e.currentTarget),
	};
	return (
		<div className={`gpe-art-cell ${dual ? 'dual' : ''}`}>
			<div className="gpe-art-thumb" style={{ width: info.preview.w, height: info.preview.h }} {...peek}>
				{url && ok ? <img src={url} alt="" loading="lazy" draggable={false} onError={() => setOk(false)} /> : <span>{url === null ? '' : 'n/a'}</span>}
			</div>
			{dual && (
				<div className="gpe-art-thumb cur" style={{ width: info.preview.w, height: info.preview.h }} {...peek}>
					{current && curOk ? <img src={current} alt="" loading="lazy" draggable={false} onError={() => setCurOk(false)} /> : <span>—</span>}
				</div>
			)}
		</div>
	);
}

export function ArtworkEditor({ appid, real, native, trailing }: { appid: number; real: number; native: boolean; /** buttons for the row of Browse SteamGridDB, after a | */ trailing?: React.ReactNode }) {
	/** A non-Steam game with no Steam match: Steam has no official pictures for it, so only the user's own art (SteamGridDB by name, the Stylizer) applies. */
	const bare = !native && !real;
	/** ...unless its store page has a picture: an itch.io game gets that art when it is added, and can get it back here */
	const fromStore = bare && hasStoreArt(appid);
	const [art, setArt] = useState<ArtState | null>(null);
	const [status, setStatus] = useState<Partial<Record<ArtSlot, Status>>>({});
	const [busy, setBusy] = useState(false);
	const [sizes, setSizes] = useState<Partial<Record<ArtSlot, number>>>({});
	const [armed, setArmed] = useState<ArtSlot | 'all' | null>(null);
	const [replaceAll, setReplaceAll] = useState(false);
	const [summary, setSummary] = useState('');
	const [iconShow, setIconShow] = useState<string | null | undefined>(undefined);
	const [locked, setLocked] = useState(isIconLocked(appid));
	const [saved, setSaved] = useState(hasSavedIcon(appid));
	const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const [stamp, setStamp] = useState(() => Date.now());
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
	const [previews, setPreviews] = useState<Partial<Record<ArtSlot, string>>>({});
	/** What Replace would write for an itch.io game with no Steam match (SteamGridDB, else its cover). */
	const [replaceWith, setReplaceWith] = useState<Partial<Record<ArtSlot, string>>>({});
	useEffect(() => {
		let dead = false;
		setReplaceWith({});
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
		setPreviews({});
		if (!real) return undefined;
		void (async () => {
			const out: Partial<Record<ArtSlot, string>> = {};
			for (const info of SLOTS) {
				if (info.slot === 'icon') continue;
				const list = await candidateUrls(info, real);
				if (list[0]) out[info.slot] = list[0];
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
			for (const info of SLOTS) {
				if (info.slot === 'icon' || !isOfficial(info)) continue;
				const pic = await fetchOfficial(info, real);
				if (pic && sigOf(pic.b64) !== getApplied(appid)[info.slot]?.sig) out[info.slot] = true;
			}
			if (!dead) setUpd(out);
		})();
		return () => {
			dead = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [art, real, appid, native]);

	useEffect(() => {
		const on = (): void => void refreshRef.current();
		window.addEventListener('gpe-art-changed', on);
		return () => window.removeEventListener('gpe-art-changed', on);
	}, []);
	const refreshRef = useRef<() => Promise<void>>(async () => undefined);
	const refresh = useCallback(async (): Promise<void> => {
		let state = await getArtState(appid);
		for (let i = 0; state === null && i < 4; i++) {
			// unknown (the backend is restarting?): the buttons stay disabled while we ask again
			await new Promise((r) => setTimeout(r, 2500));
			state = await getArtState(appid);
		}
		setArt(state);
		setStamp(Date.now());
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
	const mark = (slot: ArtSlot, s: Status) => setStatus((m) => ({ ...m, [slot]: s }));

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
		setTimeout((): void => void refresh(), 700); // Steam writes the file asynchronously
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
	if (native && art === null) return null; // unknown: nothing is shown rather than a guess about the user's own art
	const emptyCount = SLOTS.length - customCount; // slots Apply all may fill: empty ones and the official art we applied
	const allDisabled = busy || art === null || (native ? customCount === 0 : !replaceAll && emptyCount === 0); // nothing to do: every slot already custom

	return (
		<div className={`gpe-art ${bare && !fromStore ? '' : 'dual'}`}>
			{fromStore && <Muted style={{ margin: '0 0 8px' }}>No Steam match. Default is the picture this game was given (SteamGridDB, its itch.io cover, or its title). Current is what it shows now. Replace puts Default back.</Muted>}
			{bare && !fromStore && <Muted style={{ margin: '0 0 8px' }}>No Steam match, so Steam has no pictures to offer. Browse SteamGridDB (searched by the game’s name) or make a cover with the Stylizer; art you set stays until you replace it.</Muted>}
			{!native && !bare && <Muted style={{ margin: '0 0 8px' }}>Steam’s official pictures for the matched game. Art you already set is never touched unless you replace it.</Muted>}
			{native && <Muted style={{ margin: '0 0 8px' }}>A slot with custom artwork says so and stays exactly as it is; every other slot shows Steam’s own picture. Restore puts Steam’s own picture back.</Muted>}
			{(!bare || fromStore) && (
				<div className="gpe-art-cols" aria-hidden="true">
					<span>{fromStore ? 'Default' : 'Steam'}</span>
					<span>Current</span>
				</div>
			)}
			{SLOTS.map((info) => {
				const custom = isCustom(info);
				const stylized = info.slot === 'capsule' && custom && !!getLook(appid);
				const steamUrl = info.slot === 'icon' ? (iconShow ?? null) : (previews[info.slot] ?? (real ? info.urls(real).slice(-1)[0] : null));
				// The list icon Current shows is the one taken from the game's program. Default uses that same picture. The scaled itch.io cover is only the stand-in when no icon was found.
				const foundIcon = fromStore && info.slot === 'icon' ? (currentIconSrc(appid) ?? null) : null;
				const url = fromStore ? (foundIcon ?? replaceWith[info.slot] ?? null) : bare ? (info.slot === 'icon' ? (currentIconSrc(appid) ?? null) : custom ? customUrl(art?.[info.slot], stamp) : null) : steamUrl;
				// what the game shows now: the file in the grid folder (custom or the official art we applied), else Steam's own picture for a Steam game
				const shown = info.slot === 'icon' ? (currentIconSrc(appid) ?? null) : hasFile(info) ? customUrl(art?.[info.slot], stamp) : native ? url : null;
				const st = status[info.slot];
				const confirming = armed === info.slot;
				return (
					<div key={info.slot} className="gpe-art-row">
						<Preview bare={bare && !fromStore} sideLabel={fromStore ? 'Default' : undefined} onMissing={(m) => setMissing((x) => (x[info.slot] === m ? x : { ...x, [info.slot]: m }))} info={info} url={info.slot === 'icon' && iconShow === undefined && !fromStore ? '' : url} current={!bare || fromStore ? shown : undefined} getCurrent={() => shown} native={native} />
						<div className="gpe-art-text">
							<div className="gpe-art-name">
								{info.label}
								<span className={`gpe-art-chip ${custom ? 'custom' : ''}`}>{art === null ? '…' : stylized ? 'Stylized' : custom ? 'Custom' : isOfficial(info) ? (upd[info.slot] ? 'Official · update ready' : 'Official') : native ? 'Steam’s own' : info.slot === 'icon' ? 'From exe' : 'Empty'}</span>
							</div>
							<div className="gpe-art-hint" style={st?.tone === 'bad' ? { color: '#e87d6d', opacity: 1 } : st?.tone === 'ok' ? { color: '#8fd48f', opacity: 1 } : undefined}>
								{st?.text ?? info.hint}
							</div>
							{info.slot !== 'icon' && hasFile(info) && (sizes[info.slot] ?? 0) > LIGHTEN_FROM && (
								<div className="gpe-art-extra">
									<button
										type="button"
										className="gpe-toggle"
										disabled={busy}
										title="Save this picture as a lighter WebP that looks the same, so the page opens fast. The original is kept in the plugin’s art_originals folder."
										onClick={async () => {
											const file = art?.[info.slot];
											if (!file) return;
											setBusy(true);
											const was = sizes[info.slot] ?? 0;
											const r = await lightenArt(appid, info, file, (d, t) => mark(info.slot, { text: `Making it lighter… ${Math.round((100 * d) / t)} %` }));
											await refresh();
											setBusy(false);
											mark(info.slot, r === 'done' ? { text: `Made lighter (was ${Math.round(was / 1048576)} MB). The original is in the plugin’s art_originals folder.`, tone: 'ok' } : r === 'small' ? { text: 'This picture cannot get much smaller.' } : { text: 'Could not make it lighter. Nothing was changed.', tone: 'bad' });
										}}
									>
										Make lighter · {Math.round((sizes[info.slot] ?? 0) / 1048576)} MB
									</button>
								</div>
							)}
							{info.slot === 'icon' && native && (
								<div className="gpe-art-extra">
									<label className="gpe-toggle" title="Use your own picture as this game’s icon. Steam’s file is backed up first.">
										Choose picture…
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
										<button type="button" className="gpe-toggle" disabled={busy} onClick={() => void restoreIcon()}>
											Restore Steam’s icon
										</button>
									)}
								</div>
							)}
							{info.slot === 'icon' && !native && (
								<div className="gpe-art-extra">
									<button
										type="button"
										className={`gpe-toggle ${locked ? 'on' : ''}`}
										title="Lock this icon so it can’t be replaced"
										onClick={() => {
											const next = !locked;
											setIconLocked(appid, next);
											setLocked(next);
											if (next) void pinCurrentIcon(appid);
										}}
									>
										{locked ? 'Icon locked' : 'Lock icon'}
									</button>
									{saved ? (
										<button
											type="button"
											className="gpe-toggle"
											title="Throw away the copy of this icon kept for the game list (used while the game’s exe is missing)"
											onClick={() => {
												forgetIcon(appid);
												setSaved(false);
											}}
										>
											Forget saved icon
										</button>
									) : (
										<button
											type="button"
											className="gpe-toggle"
											title="Keep a copy of the icon Steam shows now, so the game list still has it while the game’s exe is missing"
											onClick={() => void pinCurrentIcon(appid).then((ok) => ok && setSaved(true))}
										>
											Remember icon
										</button>
									)}
								</div>
							)}
						</div>
						<div className="gpe-art-ico">
							<Btn className={`sm ico ${info.slot === 'capsule' ? '' : 'dis'}`} title={info.slot === 'capsule' ? (stylized ? 'Edit this cover’s look' : 'Make a VHS cover from this picture') : CAPSULE_ONLY} onClick={() => openStylizer({ appid, real, name: gameLabel(appid, real), native })}>
								<Ico n="wand" />
							</Btn>
						</div>
						{(native && !custom) || (bare && !fromStore) ? (
							<span style={{ width: bare ? 0 : 78, flex: 'none' }} />
						) : (
							<Btn tone={confirming ? 'amber' : undefined} disabled={busy || art === null || (!native && !fromStore && !!missing[info.slot])} title={!native && !fromStore && missing[info.slot] ? NO_STEAM_PIC : undefined} onClick={() => void one(info)}>
								{native ? (confirming ? 'Restore?' : 'Restore') : custom ? (confirming ? 'Replace?' : 'Replace') : isOfficial(info) ? (upd[info.slot] ? 'Update' : 'Re-apply') : 'Apply'}
							</Btn>
						)}
					</div>
				);
			})}
			<div className="gpe-art-footer" style={(native && customCount === 0) || bare ? { display: 'none' } : undefined}>
				{!native && (
					<label className="gpe-art-replace">
						<Switch label="Also replace existing custom art" checked={replaceAll} onChange={setReplaceAll} />
						<span>Also replace existing art</span>
					</label>
				)}
				<Btn variant="primary" tone={armed === 'all' ? 'amber' : undefined} disabled={allDisabled} onClick={() => void all()}>
					{native ? (armed === 'all' ? 'Restore all?' : 'Restore all') : armed === 'all' ? 'Replace existing art too?' : 'Apply all'}
				</Btn>
			</div>
			<div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
				<Btn onClick={() => openSgdbBrowser({ appid, real, name: gameLabel(appid, real), native })}>
					Browse SteamGridDB…
				</Btn>
				{trailing && (
					<>
						<span className="gpe-bar-sep" aria-hidden="true">
							|
						</span>
						{trailing}
					</>
				)}
			</div>
			{summary && <Muted style={{ marginTop: 6 }}>{summary}</Muted>}
		</div>
	);
}
