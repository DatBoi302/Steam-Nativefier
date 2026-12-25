import { useEffect, useState } from 'react';
import { getAccounts, loadAccounts, onAccounts } from './accounts';
import { ReadAgain } from './pageMenuAch';
import { refreshCurrentPage } from './pageWatcher';
import { openSignIn } from './storeSignIn';
import { refreshXbox, xboxError, xboxHasNone } from './xboxLive';

/** The page menu's card "where the unlocks come from" for an Xbox game: the Xbox account, signed in or not. */
export function XboxCard({ appid, onChange }: { appid: number; onChange: () => void }) {
	const [, tick] = useState(0);
	useEffect(() => {
		let was = getAccounts()?.xbox?.signedIn;
		const off = onAccounts(() => {
			const now = getAccounts()?.xbox?.signedIn;
			if (now && was === false) void refreshXbox(appid, true).then((news) => news && (onChange(), refreshCurrentPage())); // signed in just now
			was = now;
			tick((n) => n + 1);
		});
		void loadAccounts();
		return off;
	}, [appid]);
	const a = getAccounts()?.xbox;
	const why = a?.signedIn ? xboxError(appid) : undefined;
	return (
		<div className="gm-card" data-gpe-xbox={a?.signedIn ? 'in' : 'out'}>
			<h3>
				Achievements
				{a?.signedIn && (
					<>
						<span className="gm-ok">✓ Xbox Account</span>
						<ReadAgain appid={appid} />
					</>
				)}
			</h3>
			<p className="gm-mut">
				{a?.signedIn
					? xboxHasNone(appid)
						? 'This game has no Xbox achievements.'
						: (why ?? `Unlocks come from ${a.name ?? 'your Xbox account'}. A new one shows up here about a minute later.`)
					: a?.needsSignIn
						? 'Microsoft ended the sign-in. Nothing was removed.'
						: 'Sign in to see this game’s achievements. You sign in on Microsoft’s own page; the plugin can only read.'}
			</p>
			{a && !a.signedIn && (
				<div className="gm-btns">
					<button type="button" className="gm-btn2" onClick={() => openSignIn('xbox')}>
						Sign In To Xbox
					</button>
				</div>
			)}
		</div>
	);
}
