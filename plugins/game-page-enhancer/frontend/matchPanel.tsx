import { useEffect, useState } from 'react';
import {
	autoGuessOutcome,
	getAppInfo,
	getMatchInfo,
	isExcluded,
	parseAppId,
	refreshOverrideCache,
	type AppInfo,
	type GuessCandidate,
} from './matchStore';
import { makeLinkHandlers } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { Btn, Muted, Section, TextInput } from './ui';
import { SLOTS, unmarkApplied, writeArt, type ArtSlot } from './artwork';
import { getStorePage, keptPicture, type StorePage } from './storePage';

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

const changed = () =>
	refreshOverrideCache().then(refreshCurrentPage);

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
export function PasteMatch({ appid, initial }: { appid: number; initial?: string }) {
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
					onClear={() => (setText(''), setMessage(''))}
					onKeyDown={(e) => e.key === 'Enter' && apply()}
					placeholder="Store Link or AppID"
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

export function MatchEditor({ appid, displayName }: { appid: number; displayName: string }) {
	const current = getMatchInfo(appid);
	const [query, setQuery] = useState(displayName);
	// a matched game doesn't search until the user edits the box; an unmatched one searches right away
	const [touched, setTouched] = useState(false);
	const live = useLiveSearch(query, touched || !current);

	const pick = (c: GuessCandidate) => backend.set_override(appid, c.appid, c.name).then(changed); // clicked: the user's own choice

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
							AppID {current.appid} · {current.source === 'manual' ? 'set by you' : current.source === 'store id' ? 'matched by its store id' : `matched automatically${current.confidence ? ` (${Math.round(current.confidence * 100)}%)` : ''}`}
						</Muted>
					</div>
					<Btn onClick={() => backend.set_override(appid, null as unknown as number, '').then(changed)}>Remove</Btn>
				</div>
			) : isExcluded(appid) ? (
				<div className="gpe-row" style={{ margin: '0 0 2px', justifyContent: 'space-between' }}>
					<Muted>Marked as not on Steam: no guessing, no “find this game” box. Artwork from SteamGridDB still works by the game’s name, and picking a Steam game below still works.</Muted>
					<Btn onClick={() => backend.set_excluded(JSON.stringify([appid]), false).then(changed)}>Look on Steam again</Btn>
				</div>
			) : (
				<div className="gpe-row" style={{ margin: '0 0 2px', justifyContent: 'space-between' }}>
					<Muted>Not matched to a Steam game yet — start typing its name below.</Muted>
					<Btn title="For a game that is not on Steam at all (itch.io, a standalone download): stops the search and removes this box. SteamGridDB artwork keeps working" onClick={() => backend.set_excluded(JSON.stringify([appid]), true).then(changed)}>
						Not on Steam
					</Btn>
				</div>
			)}

			<div className="gpe-divider" />
			<Muted style={{ marginBottom: 4 }}>Search by name</Muted>
			<TextInput
				value={query}
				onChange={(e) => (setQuery(e.target.value), setTouched(true))}
				onClear={() => (setQuery(''), setTouched(true))}
				placeholder="Game Name"
			/>
			{(touched || !current) && <SuggestionList query={query} results={live.results} loading={live.loading} error={live.error} onPick={pick} />}

			<div className="gpe-divider" />
			<PasteMatch appid={appid} />

			<div className="gpe-row" style={{ margin: '8px 0 0', justifyContent: 'space-between' }}>
				<Muted>Can’t find it? Search the store, copy its link, paste above.</Muted>
				<Btn {...storeSearch}>Steam store ↗</Btn>
			</div>
		</div>
	);
}

/** Shown (in the spot of Steam's own useless "unavailable" box) on a non-Steam page with no match. */
const PICS: Array<{ kind: 'cover' | 'background' | 'logo'; slot: ArtSlot; label: string; what: string }> = [
	{ kind: 'cover', slot: 'capsule', label: 'Cover', what: 'cover' },
	{ kind: 'background', slot: 'hero', label: 'Page header', what: 'page header' },
	{ kind: 'logo', slot: 'logo', label: 'Logo', what: 'logo' },
];

/**
 * The store page's pictures (kept on disk by the backend), offered as this game's artwork. Only on a click: nothing is set by itself.
 */
function StoreArtOffer({ appid, displayName }: { appid: number; displayName: string }) {
	const [page, setPage] = useState<StorePage | null>(null);
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		let live = true;
		void getStorePage(appid, displayName).then((p) => live && setPage(p));
		return () => {
			live = false;
		};
	}, [appid, displayName]);
	const offered = PICS.filter((p) => page?.files?.[p.kind]);
	if (!page || !offered.length) return null;
	const use = async (p: (typeof PICS)[number]) => {
		const slot = SLOTS.find((s) => s.slot === p.slot);
		if (!slot) return;
		setBusy(true);
		setMsg('');
		try {
			const pic = await keptPicture(page.files?.[p.kind]);
			if (!pic) throw new Error('the picture is no longer on this PC');
			// Steam's custom-image server answers only .png / .jpg names as pictures
			await writeArt(appid, slot, pic.b64, pic.ext === 'webp' ? 'png' : pic.ext, true);
			unmarkApplied(appid, slot.slot);
			window.dispatchEvent(new Event('gpe-art-changed'));
			setMsg(`Set as this game's ${p.what}.`);
		} catch (e) {
			setMsg(`Could not set it: ${String(e instanceof Error ? e.message : e)}`);
		} finally {
			setBusy(false);
		}
	};
	return (
		<div style={{ marginTop: 10 }}>
			<Muted style={{ marginBottom: 6 }}>Use the store's pictures for this game (replaces your own for that slot):</Muted>
			<div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
				{offered.map((p) => (
					<Btn key={p.kind} disabled={busy} title={`Set the store's ${p.what} as this game's ${p.what}`} onClick={() => void use(p)}>
						{p.label}
					</Btn>
				))}
				{msg && <Muted>{msg}</Muted>}
			</div>
		</div>
	);
}

export function UnmatchedPanel({ appid, displayName }: { appid: number; displayName: string }) {
	const outcome = autoGuessOutcome.get(appid);
	return (
		<Section title="Find this game on Steam">
			<Muted style={{ marginBottom: 8 }}>
				{!outcome?.done
					? `Looking for “${displayName}” on Steam…`
					: `No confident match for “${displayName}”. Pick the right game or paste its store link to get Store/Community links, About and News here.`}
			</Muted>
			<MatchEditor appid={appid} displayName={displayName} />
			{outcome?.done && <StoreArtOffer appid={appid} displayName={displayName} />}
		</Section>
	);
}
