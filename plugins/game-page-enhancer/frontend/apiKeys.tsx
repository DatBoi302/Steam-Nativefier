import { useState } from 'react';
import { getSgdbKey, setSgdbKey, testSgdbKey } from './sgdb';
import { testSteamKey } from './emulators';
import { getSteamKey, getSteamKeyFile, setSteamKey, setSteamKeyFile } from './steamKey';
import { Btn, TextInput } from './ui';

/**
 * Settings -> Game Page -> "API Keys": the keys of services the plugin can use when the user has an account there. SteamGridDB (the
 * artwork browser) and Steam's Web API (stats for counter achievements). A key is saved as it is typed, stays on this PC (this app's storage, never sent anywhere but the service it
 * belongs to) and is masked until "Show" is clicked. The Steam Web API key (optional) is only used to read a game's stats list for counter achievements.
 */

const muted = { fontSize: 12, opacity: 0.6, lineHeight: 1.4 } as const;
const row = { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 4px', borderBottom: '1px solid rgba(255,255,255,0.07)' } as const;

export function ApiKeysCard() {
	const [key, setKey] = useState(getSgdbKey());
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
				{msg ? <span style={{ color: msg.ok ? '#8fd48f' : '#e87d6d', opacity: 1 }}>{msg.text}</span> : 'Free from your SteamGridDB account (Preferences, API). Saved as you type; it stays on this PC.'}
			</div>
			<SteamKeyRows />
		</div>
	);
}

/** The Steam Web API key (stats lists for counter achievements): typed here, or left in a file whose path is given. */
function SteamKeyRows() {
	const [key, setKey] = useState(getSteamKey());
	const [file, setFile] = useState(getSteamKeyFile());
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
					disabled={(!key.trim() && !file.trim()) || busy}
					onClick={async () => {
						setBusy(true);
						setMsg(null);
						const r = await testSteamKey(key, file);
						setBusy(false);
						setMsg({ ok: r.ok, text: r.message });
					}}
				>
					{busy ? 'Testing…' : 'Test'}
				</Btn>
			</div>
			<div style={row}>
				<div style={{ width: 150, flex: 'none' }}>
					<div style={{ fontWeight: 600 }}>Key file</div>
					<div style={muted}>Instead of pasting</div>
				</div>
				<div style={{ flex: 1, minWidth: 0 }}>
					<TextInput
						value={file}
						placeholder="Path of a text file that holds only the key (optional)"
						onChange={(e) => {
							setFile(e.target.value);
							setSteamKeyFile(e.target.value);
							setMsg(null);
						}}
						onClear={() => {
							setFile('');
							setSteamKeyFile('');
							setMsg(null);
						}}
					/>
				</div>
			</div>
			<div style={{ ...muted, padding: '6px 4px' }}>
				{msg ? <span style={{ color: msg.ok ? '#8fd48f' : '#e87d6d', opacity: 1 }}>{msg.text}</span> : 'Free at steamcommunity.com/dev/apikey (any domain name). Used only to read a game’s stats list from Steam; with a key file this app never holds the key.'}
			</div>
		</div>
	);
}
