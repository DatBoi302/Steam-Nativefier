import { useEffect, useState } from 'react';
import { getLibraryDocument } from './dom';
import { toast } from './importer';
import { closeItchInstall, openCard, XGlyph } from './itchInstall';
import { canLaunchFix, hasLaunchFix, onLaunchFix, setLaunchAsk, setLaunchFix, type FixAnswer } from './launchFix';
import { inBigPicture } from './pageWatcher';
import { GK_CSS } from './saveCopies';
import { InfoDot, Switch } from './ui';

/** The launch fix (launchFix.ts) for the user: the question before its first time, and the switch that takes it back. */

const WHERE = 'Page Settings > Steam Emulator';
const PORT = 'gpe-launchask';

/** `fix` answers with what went wrong, '' when it is done. */
function Ask({ title, fix, mine }: { title: string; fix: () => Promise<string>; mine: () => void }) {
	const [step, setStep] = useState<'ask' | 'busy' | 'done'>('ask');
	const [bad, setBad] = useState('');
	const go = async (): Promise<void> => {
		setStep('busy');
		const why = await fix().catch(() => 'That did not work.');
		setBad(why);
		setStep('done');
	};
	const done = step === 'done';
	return (
		<div className={`gi gk ${PORT}`} role="dialog" aria-label="Did this game close by itself?">
			<div className="gk-hd">
				<h1>{done ? (bad ? 'Not fixed' : 'Start it again') : 'Did it close by itself?'}</h1>
				<p>{done ? bad || `${title} now starts through a small helper.` : `${title} ran for less than a minute.`}</p>
				<button type="button" className="gi-x gpe-x" aria-label="Close" onClick={() => closeItchInstall()}>
					<XGlyph />
				</button>
			</div>
			<div className="gi-body">
				<p className="gk-lf">Some games with a Steam emulator quit at once because Steam gives them the wrong AppID. A small helper beside the game can start it with the right one. Your saves come along.</p>
			</div>
			<div className="gk-ft">
				<div>
					<small>{`You can change this in ${WHERE}.`}</small>
				</div>
				{done ? (
					<button type="button" className="gi-b pri" onClick={() => closeItchInstall()}>OK</button>
				) : (
					<>
						<button type="button" className="gi-b" disabled={step === 'busy'} onClick={() => (mine(), closeItchInstall())}>I Closed It</button>
						<button type="button" className="gi-b pri" disabled={step === 'busy'} onClick={() => void go()}>{step === 'busy' ? 'Working…' : 'Fix It'}</button>
					</>
				)}
			</div>
		</div>
	);
}

const show = (title: string, answer: FixAnswer): void => openCard(<Ask title={title} fix={() => answer('fix')} mine={() => void answer('mine')} />, GK_CSS + '.gk-lf { margin: 0; color: var(--gi-mut); font-size: 14px; line-height: 1.5; text-wrap: pretty; }');

/** Never over another window of ours, and not where nobody sees it: then a message that opens it. */
function askLaunchFix(title: string, answer: FixAnswer): void {
	const doc = getLibraryDocument();
	if (doc && !inBigPicture() && !doc.querySelector('.gpe-emu-page-host:not(.leaving)')) return show(title, answer);
	toast('Did it close by itself?', title, inBigPicture() ? `${WHERE} can fix that` : 'Click to fix that', undefined, inBigPicture() ? null : () => show(title, answer));
}
/** The game runs again: the question is out of date. */
const drop = (): void => void (getLibraryDocument()?.querySelector(`.gpe-emu-page-host:not(.leaving) .${PORT}`) && closeItchInstall());

/** At start, not while the modules load: they import each other. */
export const startLaunchAsk = (): void => setLaunchAsk(askLaunchFix, drop);

/** Page Settings > Steam Emulator: the fix turned on or off by hand; only there for a game it can do something for. */
export function LaunchFix({ appid }: { appid: number }) {
	const [can, setCan] = useState(hasLaunchFix(appid));
	const [on, setOn] = useState(hasLaunchFix(appid));
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	useEffect(() => {
		let alive = true;
		const see = (): void => setOn(hasLaunchFix(appid));
		setMsg('');
		setCan(hasLaunchFix(appid));
		see();
		void canLaunchFix(appid).then((c) => alive && setCan(c)).catch(() => undefined);
		const off = onLaunchFix(see);
		return () => {
			alive = false;
			off();
		};
	}, [appid]);
	if (!can) return null;
	const turn = async (v: boolean): Promise<void> => {
		setBusy(true);
		setMsg('');
		setMsg(await setLaunchFix(appid, v).catch(() => 'That did not work.'));
		setBusy(false);
	};
	return (
		<div className="gm-card" style={{ marginTop: 12, paddingTop: 4, paddingBottom: 4 }}>
			<div className="gm-sw" data-gpe-launchfix={on ? 'on' : 'off'}>
				<span className="gm-dot">
					Launch fix
					<InfoDot text="For a game that closes by itself right after starting. A small helper then starts it with its Steam AppID. Your saves come along when you turn it on or off." />
				</span>
				<Switch label="Launch fix" checked={on} disabled={busy} onChange={(v) => void turn(v)} />
			</div>
			{msg && <p className="gm-mut" role="status" style={{ margin: '0 0 8px' }}>{msg}</p>}
		</div>
	);
}
