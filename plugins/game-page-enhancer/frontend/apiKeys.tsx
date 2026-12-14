import { useEffect, useState } from 'react';
import { usePrefTick } from './prefBus';
import { getSgdbKey, setSgdbKey, testSgdbKey } from './sgdb';
import { testSteamKey } from './emulators';
import { getSteamKey, getSteamKeyFile, setSteamKey } from './steamKey';
import { Btn, TextInput } from './ui';
import { openInBrowser } from './openLink';

/**
 * Settings -> Game Page -> "API Keys": the keys of services the plugin can use when the user has an account there. SteamGridDB (the
 * artwork browser) and Steam's Web API (stats for counter achievements). A key is saved as it is typed, stays on this PC (this app's storage, never sent anywhere but the service it
 * belongs to) and is masked until "Show" is clicked. The Steam Web API key (optional) is only used to read a game's stats list for counter achievements.
 */

/** Where each key is claimed (both pages ask the user to sign in first). */
export const KEY_PAGES = {
	sgdb: 'https://www.steamgriddb.com/profile/preferences/api',
	steam: 'https://steamcommunity.com/dev/apikey',
} as const;

/** A link in the hint line: opens the page in the user's own browser, where they are usually signed in. */
function KeyLink({ url, children }: { url: string; children: React.ReactNode }) {
	return (
		<a href={url} style={{ color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }} onClick={(e) => (e.preventDefault(), openInBrowser(e, url))}>
			{children}
		</a>
	);
}

const muted = { fontSize: 12, opacity: 0.6, lineHeight: 1.4 } as const;
const row = { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 4px', borderBottom: '1px solid rgba(255,255,255,0.07)' } as const;

export function ApiKeysCard() {
	const [key, setKey] = useState(getSgdbKey());
	const tick = usePrefTick();
	useEffect(() => setKey(getSgdbKey()), [tick]);
	const [show, setShow] = useState(false);
	const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
	const [busy, setBusy] = useState(false);

	return (
		<div>
			<div style={row}>
				<div style={{ width: 150, flex: 'none' }}>
					<div style={{ fontWeight: 600 }}>SteamGridDB</div>
					<div style={muted}>Artwork browser</div>
				</div>
				<div style={{ flex: 1, minWidth: 0 }}>
					<TextInput
						type={show ? 'text' : 'password'}
						autoComplete="off"
						value={key}
						placeholder="Paste your API key"
						onChange={(e) => {
							setKey(e.target.value);
							setSgdbKey(e.target.value);
							setMsg(null);
						}}
						onClear={() => {
							setKey('');
							setSgdbKey('');
							setMsg(null);
						}}
					/>
				</div>
				<Btn onClick={() => setShow((s) => !s)} title={show ? 'Hide the key' : 'Show the key'}>
					{show ? 'Hide' : 'Show'}
				</Btn>
				<Btn
					disabled={!key.trim() || busy}
					onClick={async () => {
						setBusy(true);
						setMsg(null);
						const r = await testSgdbKey(key);
						setBusy(false);
						setMsg({ ok: r.ok, text: r.message });
					}}
				>
					{busy ? 'Testing…' : 'Test'}
				</Btn>
			</div>
			<div style={{ ...muted, padding: '6px 4px' }}>
				{msg ? <span style={{ color: msg.ok ? '#8fd48f' : '#e87d6d', opacity: 1 }}>{msg.text}</span> : <>Optional: the artwork browser works without a key; one lifts SteamGridDB's rate limit. <KeyLink url={KEY_PAGES.sgdb}>Get one free from your SteamGridDB account</KeyLink> (Preferences › API). Saved as you type; it stays on this PC.</>}
			</div>
			<SteamKeyRows />
		</div>
	);
}

/** The Steam Web API key (stats lists for counter achievements). */
function SteamKeyRows() {
	const [key, setKey] = useState(getSteamKey());
	const tick = usePrefTick();
	useEffect(() => setKey(getSteamKey()), [tick]);
	const [show, setShow] = useState(false);
	const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
	const [busy, setBusy] = useState(false);
	return (
		<div>
			<div style={row}>
				<div style={{ width: 150, flex: 'none' }}>
					<div style={{ fontWeight: 600 }}>Steam Web API</div>
					<div style={muted}>Stats for counter achievements</div>
				</div>
				<div style={{ flex: 1, minWidth: 0 }}>
					<TextInput
						type={show ? 'text' : 'password'}
						autoComplete="off"
						value={key}
						placeholder="Paste your Steam Web API key (32 characters)"
						onChange={(e) => {
							setKey(e.target.value);
							setSteamKey(e.target.value);
							setMsg(null);
						}}
						onClear={() => {
							setKey('');
							setSteamKey('');
							setMsg(null);
						}}
					/>
				</div>
				<Btn onClick={() => setShow((s) => !s)} title={show ? 'Hide the key' : 'Show the key'}>
					{show ? 'Hide' : 'Show'}
				</Btn>
				<Btn
					disabled={!key.trim() || busy}
					onClick={async () => {
						setBusy(true);
						setMsg(null);
						const r = await testSteamKey(key, getSteamKeyFile());
						setBusy(false);
						setMsg({ ok: r.ok, text: r.message });
					}}
				>
					{busy ? 'Testing…' : 'Test'}
				</Btn>
			</div>
			<div style={{ ...muted, padding: '6px 4px' }}>
				{msg ? <span style={{ color: msg.ok ? '#8fd48f' : '#e87d6d', opacity: 1 }}>{msg.text}</span> : <>No key yet? <KeyLink url={KEY_PAGES.steam}>Get one free from Steam</KeyLink> (any domain name works). Used only to read a game’s stats list from Steam. It stays on this PC.</>}
			</div>
		</div>
	);
}
