import { useEffect, useState } from 'react';
import { getAccounts, loadAccounts, onAccounts, signOut, STORE_NAMES, type AccountState, type StoreId } from './accounts';
import { openSignIn } from './storeSignIn';
import { Btn } from './ui';

/**
 * "Store accounts": one row per store. The same component sits in Settings (Add games) and in the Setup window, so both show the same
 * state. Signing in is optional.
 */

const ROWS: Array<{ id: StoreId; letter: string; gives: string }> = [
	{ id: 'epic', letter: 'E', gives: 'Lists the games you own in Add games and shows your Epic achievements on their pages.' },
	{ id: 'gog', letter: 'G', gives: 'Lists the games you own in Add games and installs them without GOG Galaxy if you like.' },
	{ id: 'itch', letter: 'i', gives: 'Lists the games you own in Add games and downloads them when you press Install.' },
];

const since = (t?: number) => (t ? new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function help(a: AccountState | undefined, gives: string, name: string): string {
	if (!a) return 'Reading…';
	if (a.needsSignIn) return `${name} ended the sign-in. Nothing was removed.`;
	if (a.signedIn) return `${a.byKey ? 'Signed in with an API key. ' : ''}Stays signed in${a.since ? ` since ${since(a.since)}` : ''}. ${gives}`;
	if (!a.available) return 'Not available yet: the plugin’s itch.io app is still to be registered.';
	return gives;
}

export function StoreAccounts() {
	const [, tick] = useState(0);
	const [busy, setBusy] = useState<StoreId | ''>('');
	useEffect(() => {
		const off = onAccounts(() => tick((n) => n + 1));
		void loadAccounts();
		return off;
	}, []);
	const all = getAccounts();

	return (
		<div className="gpe-acct">
			{ROWS.map((r) => {
				const a = all?.[r.id];
				const name = STORE_NAMES[r.id];
				return (
					<div className="gpe-acct-row" key={r.id} data-store={r.id}>
						<span className="gpe-acct-logo" aria-hidden="true">
							{r.letter}
						</span>
						<div className="gpe-acct-text">
							<div className="gpe-acct-name">
								{name}
								{a?.signedIn && <em className="ok">● {a.name ? `Signed in as ${a.name}` : 'Signed in'}</em>}
								{a?.needsSignIn && <em className="warn">● Sign in again</em>}
							</div>
							<div className="gpe-acct-help">{help(a, r.gives, name)}</div>
							{r.id === 'itch' && !a?.signedIn && (
								<div className="gpe-acct-help">
									Sign in: one click on itch.io’s own page. The plugin gets only your name, your owned games and their downloads, and you can remove it under
									itch.io’s Authorized applications. API key: you make a key on itch.io and paste it. Use it if Sign in does not work. A key gives the plugin
									the same access you have, so keep it private.
								</div>
							)}
						</div>
						{a?.signedIn ? (
							<Btn
								variant="ghost"
								disabled={busy === r.id}
								onClick={() => {
									setBusy(r.id);
									void signOut(r.id).finally(() => setBusy(''));
								}}
							>
								{busy === r.id ? 'Signing out…' : 'Sign out'}
							</Btn>
						) : (
							<>
								{r.id === 'itch' && (
									<Btn variant="ghost" disabled={!a} onClick={() => openSignIn('itch', 'key')}>
										Use an API key
									</Btn>
								)}
								<Btn variant="primary" disabled={!a || !a.available} onClick={() => openSignIn(r.id)}>
									Sign in
								</Btn>
							</>
						)}
					</div>
				);
			})}
			<div className="gpe-acct-note">
				You sign in on the store’s own page; this plugin never sees your password. Sign-ins are stored encrypted for your Windows account. Epic and
				GOG sign-in works the way their own launchers do and is not an official partnership.
			</div>
		</div>
	);
}
