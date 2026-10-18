import { useState } from 'react';
import { getSgdbKey, setSgdbKey, testSgdbKey } from './sgdb';
import { Btn, TextInput } from './ui';

/**
 * Settings -> Game Page -> "API Keys": the keys of services the plugin can use when the user has an account there. Only SteamGridDB (the
 * artwork browser) needs one. A key is saved as it is typed, stays on this PC (this app's storage, never sent anywhere but the service it
 * belongs to) and is masked until "Show" is clicked. Steam's own Web API key is NOT needed for anything this plugin does.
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
		</div>
	);
}
