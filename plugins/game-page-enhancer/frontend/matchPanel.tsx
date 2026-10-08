import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import {
	autoGuessOutcome,
	getAppInfo,
	getMatchInfo,
	parseAppId,
	refreshOverrideCache,
	type AppInfo,
	type GuessCandidate,
} from './matchStore';
import { makeLinkHandlers } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { syncAllOfficialNames } from './officialNames';
import { resolveSteamId3 } from './steamUser';
import { Btn, Muted, Section, TextInput } from './ui';

/**
 * Matching a non-Steam game to its Steam page. This is the plugin's core
 * feature (everything -- Store row, About, News, official names, link
 * templates -- hangs off the match), so it gets its own prominent card.
 *
 * Used on a page with NO match yet (so the plugin never looks "off") and, at
 * the top of the gear panel, on a matched page for corrections.
 *
 * Fastest way to correct a match: open the Steam store search, find the right
 * game, copy its page address and paste it here -- the AppID is pulled out of
 * the link automatically and the game name shown for confirmation. (A page
 * opened in Steam's browser can't hand a choice back to a plugin, so
 * "click the game in the store and import it" isn't possible.)
 */

type GuessResult = { ok: boolean; results?: GuessCandidate[]; applied?: boolean; error?: string };

const changed = () =>
	refreshOverrideCache().then(() => {
		syncAllOfficialNames();
		refreshCurrentPage();
	});

const capsule = (id: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg`;

function Thumb({ id }: { id: number }) {
	return (
		<img
			alt=""
			src={capsule(id)}
			onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')}
			style={{ flex: 'none', width: 92, height: 35, objectFit: 'cover', borderRadius: 2, background: 'rgba(0,0,0,0.3)' }}
		/>
	);
}

/** Paste field: understands store links / bare AppIDs, previews the game it points at, applies on confirm. */
function PasteMatch({ appid, initial }: { appid: number; initial?: string }) {
	const [text, setText] = useState(initial ?? '');
	const [info, setInfo] = useState<AppInfo | undefined>();
	const [message, setMessage] = useState('');
	const parsed = parseAppId(text);

	useEffect(() => {
		setInfo(undefined);
		if (!parsed) return undefined;
		let cancelled = false;
		const timer = setTimeout(() => getAppInfo(parsed).then((i) => !cancelled && setInfo(i)), 250);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [parsed]);

	const apply = () => {
		if (!parsed) return setMessage('Paste a Steam store link (…/app/12345/…) or an AppID number.');
		const name = info?.ok ? info.name : undefined;
		backend.set_override(appid, parsed, name ?? '').then(changed);
	};

	const pasteFromClipboard = () => {
		const nav = (globalThis as any).navigator;
		if (!nav?.clipboard?.readText) return setMessage('Clipboard access isn’t available here — paste with Ctrl+V.');
		nav.clipboard
			.readText()
			.then((t: string) => setText(t))
			.catch(() => setMessage('Couldn’t read the clipboard — paste with Ctrl+V.'));
	};

	return (
		<div>
			<Muted style={{ marginBottom: 4 }}>Paste the game’s Steam store link (or just its AppID)</Muted>
			<div className="gpe-row" style={{ margin: 0 }}>
				<TextInput
					value={text}
					onChange={(e) => (setText(e.target.value), setMessage(''))}
					onKeyDown={(e) => e.key === 'Enter' && apply()}
					placeholder="https://store.steampowered.com/app/2067820/RetroSpace/"
				/>
				<Btn variant="ghost" title="Paste from clipboard" onClick={pasteFromClipboard}>
					Paste
				</Btn>
				<Btn variant="primary" disabled={!parsed} onClick={apply}>
					Apply
				</Btn>
			</div>
			{parsed && (
				<div className="gpe-row" style={{ margin: '6px 0 0' }}>
					<Thumb id={parsed} />
					<div style={{ minWidth: 0 }}>
						<div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
							{info === undefined ? 'Looking up…' : info.ok ? info.name : 'No store page found for this AppID'}
						</div>
						<Muted>AppID {parsed}</Muted>
					</div>
				</div>
			)}
			{message && <Muted style={{ marginTop: 4 }}>{message}</Muted>}
		</div>
	);
}

export function MatchEditor({ appid, displayName, initialCandidates }: { appid: number; displayName: string; initialCandidates?: GuessCandidate[] }) {
	const current = getMatchInfo(appid);
	const [query, setQuery] = useState(displayName);
	const [candidates, setCandidates] = useState<GuessCandidate[]>(initialCandidates ?? []);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState('');

	useEffect(() => setCandidates(initialCandidates ?? []), [initialCandidates]);

	const search = () => {
		setBusy(true);
		setMessage('');
		resolveSteamId3()
			.then((id) => backend.guess_appid_for_shortcut(appid, query.trim() || displayName, id ?? '', true))
			.then(asJson<GuessResult>)
			.then((r) => {
				if (!r.ok) return setMessage(`Search failed: ${r.error}`);
				if (r.applied) return changed(); // confident match applied -- page re-renders as matched
				setCandidates(r.results ?? []);
				if (!r.results?.length) setMessage('Nothing found. Try a different name, or paste the store link.');
			})
			.catch((e: unknown) => setMessage(`Search error: ${String(e)}`))
			.finally(() => setBusy(false));
	};

	const pick = (c: GuessCandidate) => backend.set_guessed_appid(appid, c.appid, c.confidence, c.name).then(changed);

	const storeSearch = makeLinkHandlers({
		label: 'Search the Steam store',
		httpUrl: `https://store.steampowered.com/search/?term=${encodeURIComponent(query.trim() || displayName)}`,
	});

	return (
		<div className="gpe-card">
			<div className="gpe-row" style={{ margin: '0 0 8px', justifyContent: 'space-between' }}>
				<div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', opacity: 0.7 }}>Steam match</div>
			</div>

			{current ? (
				<div className="gpe-row" style={{ margin: '0 0 2px' }}>
					<Thumb id={current.appid} />
					<div style={{ flex: 1, minWidth: 0 }}>
						<div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
							{current.name ?? `AppID ${current.appid}`}
						</div>
						<Muted>
							AppID {current.appid} · {current.source === 'manual' ? 'set by you' : 'matched automatically'}
						</Muted>
					</div>
					<Btn onClick={() => backend.set_override(appid, null as unknown as number, '').then(changed)}>Remove</Btn>
				</div>
			) : (
				<Muted style={{ marginBottom: 2 }}>Not matched to a Steam game yet.</Muted>
			)}

			<div className="gpe-divider" />
			<PasteMatch appid={appid} />

			<div className="gpe-divider" />
			<Muted style={{ marginBottom: 4 }}>Or search by name</Muted>
			<div className="gpe-row" style={{ margin: 0 }}>
				<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Game name" />
				<Btn disabled={busy} onClick={search}>
					{busy ? '…' : 'Search'}
				</Btn>
			</div>
			{candidates.length > 0 && (
				<div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 8 }}>
					{candidates.map((c) => (
						<div key={c.appid} className="gpe-row" style={{ margin: 0 }}>
							<Thumb id={c.appid} />
							<div style={{ flex: 1, minWidth: 0 }}>
								<div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
								<Muted>
									{Math.round(c.confidence * 100)}% · {c.appid}
								</Muted>
							</div>
							<Btn onClick={() => pick(c)}>Use</Btn>
						</div>
					))}
				</div>
			)}
			<div className="gpe-row" style={{ margin: '8px 0 0', justifyContent: 'space-between' }}>
				<Muted>Can’t find it? Search the store, open the game, copy its link, paste it above.</Muted>
				<Btn {...storeSearch}>Steam store ↗</Btn>
			</div>
			{message && <Muted style={{ marginTop: 4 }}>{message}</Muted>}
		</div>
	);
}

/** Shown (in the spot of Steam's own useless "unavailable" box) on a non-Steam page with no match. */
export function UnmatchedPanel({ appid, displayName }: { appid: number; displayName: string }) {
	const outcome = autoGuessOutcome.get(appid);
	return (
		<Section title="Find this game on Steam">
			<Muted style={{ marginBottom: 8 }}>
				{!outcome?.done
					? `Looking for “${displayName}” on Steam…`
					: `No confident match for “${displayName}”. Pick the right game, paste its store link, or search again — then this page gets Store/Community links, About and News & Updates.`}
			</Muted>
			<MatchEditor appid={appid} displayName={displayName} initialCandidates={outcome?.candidates} />
		</Section>
	);
}
