import { useEffect, useState } from 'react';
import { getAccounts, loadAccounts, onAccounts, signOut, STORE_NAMES, type AccountState, type StoreId } from './accounts';
import { Fan, appsOfKind, coverOf } from './coverFan';
import { gameKind, onKindsChanged, type GameKind } from './gameType';
import { lastImportScan, onImportChange } from './importer';
import { Glyph } from './storeGlyphs';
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

const ITCH_TIP = 'Sign in is one click on itch.io’s own page; the plugin gets only your name, your owned games and their downloads, and you can remove it under itch.io’s Authorized applications. “Use my account instead” lets you paste an API key you made on itch.io; a key gives the plugin the same access you have, so keep it private.';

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

// ---- the settings window's own look: one card per store ----------------------------------------------------------------------------------

const COLORS: Record<StoreId, string> = { epic: '#d8dade', gog: '#b07cf0', itch: '#fa5c5c' };

function countInSteam(kind: GameKind): number {
	let n = 0;
	try {
		for (const a of (globalThis as any).appStore?.allApps ?? []) if (a.app_type === 1073741824 && gameKind(a.appid >>> 0) === kind) n++;
	} catch {
		/* not ready */
	}
	return n;
}

/** Covers for a store's fan: games of yours that came from it, else the covers its own scan found. */
function fanFor(id: StoreId): string[] {
	const own = appsOfKind(id, 5).map(coverOf);
	if (own.length) return own;
	const scan = lastImportScan()?.games ?? [];
	return scan.filter((g) => g.store === id && g.cover).slice(0, 5).map((g) => g.cover as string);
}

export function StoreAccountCards() {
	const [, tick] = useState(0);
	const [busy, setBusy] = useState<StoreId | ''>('');
	useEffect(() => {
		const a = onAccounts(() => tick((n) => n + 1));
		const b = onImportChange(() => tick((n) => n + 1));
		const c = onKindsChanged(() => tick((n) => n + 1));
		void loadAccounts();
		return () => {
			a();
			b();
			c();
		};
	}, []);
	const all = getAccounts();
	return (
		<div className="gwc">
			<div className="gwc-grid">
				{ROWS.map((r) => {
					const a = all?.[r.id];
					const name = STORE_NAMES[r.id];
					const kind = r.id as GameKind;
					const n = countInSteam(kind);
					const fan = fanFor(r.id);
					return (
						<div key={r.id} className={`gw-sf gwc-card ${a?.signedIn ? '' : 'out'}`} data-store={r.id} style={{ ['--c' as string]: COLORS[r.id] }}>
							<div className="gwc-art">
								<span className="gwc-lg">
									<Glyph k={r.id} size={a?.signedIn ? 20 : 34} />
								</span>
								<Fan srcs={fan} />
							</div>
							<div className="gwc-r">
								<b>{name}</b>
								{a?.signedIn && <span className="gwc-ok">✓ Signed in</span>}
								{a?.needsSignIn && <span className="gwc-warn">Sign in again</span>}
							</div>
							<small>{!a ? 'Reading…' : a.needsSignIn ? `${name} ended the sign-in. Nothing was removed.` : a.signedIn ? `${n} game${n === 1 ? '' : 's'} in Steam` : a.available ? 'Sign in to see your games here' : 'Not available yet: the plugin’s itch.io app is still to be registered.'}</small>
							<div className="gwc-b">
								{a?.signedIn ? (
									<button
										type="button"
										className="gs-btn"
										disabled={busy === r.id}
										onClick={() => {
											setBusy(r.id);
											void signOut(r.id).finally(() => setBusy(''));
										}}
									>
										{busy === r.id ? 'Signing out…' : 'Sign out'}
									</button>
								) : (
									<button type="button" className="gs-btn pri" disabled={!a || !a.available} onClick={() => openSignIn(r.id)}>
										Sign in
									</button>
								)}
								{r.id === 'itch' && (
									<button type="button" className="gs-btn gh" data-tip={ITCH_TIP} disabled={!a} onClick={() => openSignIn('itch', 'key')}>
										Use my account instead
									</button>
								)}
							</div>
							{a?.signedIn && <p className="gwc-since">{a.byKey ? 'Signed in with an API key. ' : ''}Stays signed in{a.since ? ` since ${since(a.since)}` : ''}.</p>}
						</div>
					);
				})}
			</div>
			<p className="gwc-note">
				<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
					<path d="M8 1.5 2.5 3.5v4c0 3.2 2.3 5.7 5.5 7 3.2-1.300 5.500-3.800 5.500-7v-4z" />
				</svg>
				You sign in on the store’s own page. This plugin never sees your password; the sign-in is stored encrypted on this PC.
			</p>
		</div>
	);
}
