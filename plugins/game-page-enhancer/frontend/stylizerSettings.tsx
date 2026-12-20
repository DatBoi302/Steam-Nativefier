import { useCallback, useEffect, useRef, useState } from 'react';
import { forgetAllLooks, getStatus, installStart, installState, getLook, looksApps, looksCount, type InstallState, type Status } from './stylizer';
import { getOverride, gameLabel } from './matchStore';
import { openStylizer } from './sgdbBrowser';
import { useNav } from './settingsKit';
import { useDragStrip } from './dragStrip';
import { coverOf, Img } from './coverFan';
import { randomTape, StylizerSlider } from './pictures3';
import { mb as mbSize, sizeLine } from './moduleNames';

/** Settings → Artwork: the Stylizer add-on (an optional download that makes worn VHS tape box covers; opened from a game's artwork). */


let lastStatus: Status | null = null;

export function StylizerCard() {
	const nav = useNav();
	const [st, setSt] = useState<Status | null>(lastStatus);
	const [inst, setInst] = useState<InstallState>({ phase: 'idle' });
	const [looks, setLooks] = useState(looksCount());
	const refresh = useCallback(async () => {
		setSt((lastStatus = await getStatus()));
		setLooks(looksCount());
	}, []);
	useEffect(() => void refresh(), [refresh]);
	const busy = inst.phase === 'download' || inst.phase === 'verify' || inst.phase === 'unpack' || inst.phase === 'install';
	useEffect(() => {
		if (!busy) return undefined;
		const t = setInterval(async () => {
			const s = await installState();
			setInst(s);
			if (s.phase === 'done' || s.phase === 'error') void refresh();
		}, 800);
		return () => clearInterval(t);
	}, [busy, refresh]);
	const download = async () => {
		setInst({ phase: 'verify', msg: 'Starting' });
		const r = await installStart('url');
		if (!r.ok) setInst({ phase: 'error', error: r.error });
	};
	const state = busy ? ({ download: 'Downloading…', verify: 'Checking…', unpack: 'Unpacking…', install: 'Installing…' } as Record<string, string>)[inst.phase] : st?.installed ? `Installed · version ${st.version ?? ''}${st.bytes ? ' · ' + mbSize(st.bytes) + ' on disk' : ''}` : 'Not installed';
	const sizes = sizeLine(st?.release?.size, st?.installed ? undefined : st?.release?.unpacked);
	const library = looksApps().sort((a, b) => (getLook(b)?.at ?? 0) - (getLook(a)?.at ?? 0)); // the newest first, all of them
	const [pick, setPick] = useState<number | undefined>(randomTape);
	const chosen = pick && library.includes(pick) ? pick : undefined;
	const nameOf = (id: number) => gameLabel(id, getOverride(id) ?? 0);
	const strip = useRef<HTMLDivElement | null>(null);
	useDragStrip(strip, library.length > 0);
	const shownOnce = useRef(false);
	useEffect(() => {
		const el = strip.current;
		const b = el?.querySelector<HTMLElement>('button.on');
		if (!el || !b || shownOnce.current) return;
		shownOnce.current = true; // the cover chosen for the start is brought into view; after that the row stays where the user left it
		el.scrollLeft = b.offsetLeft - el.offsetLeft - (el.clientWidth - b.offsetWidth) / 2;
	}, [chosen]);
	const have = st ? !!st.installed : library.length > 0; // until the module has answered: tapes mean it is there, so the page does not grow a moment later
	const openIt = () => {
		if (!chosen) return;
		const real = getOverride(chosen) ?? 0;
		openStylizer({ appid: chosen, real, name: gameLabel(chosen, real), native: false });
	};
	return (
		<>
			<div className="gw-sf gws-hero">
				<div className="gws-t">
					<h2>VHS Stylizer</h2>
					<p>Any picture becomes a worn rental tape.{sizes ? ` ${sizes}.` : ''}</p>
					<div className="gws-b">
						{!busy && have && (
							<button type="button" className="gs-btn pri" disabled={!chosen} title={chosen ? `Opens ${nameOf(chosen)}` : 'Stylize one game’s cover from its artwork first'} onClick={openIt}>
								Open the Stylizer
							</button>
						)}
						{!busy && st && !st.installed && st.can_download && (
							<button type="button" className="gs-btn pri" onClick={() => void download()}>
								Download
							</button>
						)}
						{!busy && st?.installed && st.can_download && st.release?.version && st.version !== st.release.version && (
							<button type="button" className="gs-btn pri" onClick={() => void download()} title="Your own studio logos are kept">
								Update to {st.release.version}
							</button>
						)}
						<button type="button" className="gs-btn gh" onClick={() => nav.go('data.mods', 'mod-stylizer')}>
							Manage the module
						</button>
					</div>
					<p className="gws-st">{state}</p>
					{inst.phase === 'error' && <p className="gws-err">{inst.error}</p>}
					{library.length > 0 && (
						<>
							<h3>
								Your tapes <small>{library.length}</small>
							</h3>
							<div className="gws-lib" ref={strip} role="group" aria-label="Your stylized covers">
								{library.map((id) => (
									<button key={id} type="button" className={id === chosen ? 'on' : ''} aria-pressed={id === chosen} title={nameOf(id)} onClick={() => setPick(id)}>
										<Img src={coverOf(id)} fallback={coverOf(id).replace(/p\.png$/, 'p.jpg')} />
									</button>
								))}
							</div>
							<p className="gws-st">Click one to see it before and after. Open the Stylizer then starts with that game.</p>
						</>
					)}
				</div>
				{have && <StylizerSlider appid={chosen} name={chosen ? nameOf(chosen) : undefined} />}
			</div>
			{have && (
				<div className="gw-sf">
					<div className="gs-row">
						<div className="gs-lab">
							<div className="gs-lab-l">
								<span className="t">Remembered looks</span>
							</div>
							<p className="gs-dd">
								A game keeps the settings of the cover you applied, so “Edit look” opens exactly that. {looks} game{looks === 1 ? '' : 's'}.
							</p>
						</div>
						<div className="gs-ctl">
							<button
								type="button"
								className="gs-btn"
								disabled={!looks}
								onClick={() => {
									forgetAllLooks();
									setLooks(0);
								}}
							>
								Forget all
							</button>
						</div>
					</div>
				</div>
			)}
		</>
	);
}

/** "Install from a file…": asks for the Stylizer package (a .zip) and installs it; returns what to tell the user. */
export async function installStylizerZip(): Promise<string> {
	let path = '';
	try {
		const r = await (globalThis as any).SteamClient?.System?.OpenFileDialog?.({ strTitle: 'Choose the Stylizer package (a .zip)', rgFilters: [{ strFileTypeName: 'Zip files', rgExtensions: ['zip'] }], bAllowMultiSelect: false });
		path = typeof r === 'string' ? r.replace(/^"|"$/g, '') : '';
	} catch {
		path = '';
	}
	if (!path) return '';
	const r = await installStart('zip', path);
	return r.ok ? 'Installing the Stylizer from that file… the Stylizer page shows the progress.' : r.error ?? 'Could not install it.';
}
