import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import type { GuessCandidate } from './matchStore';
import { Muted } from './ui';

/**
 * Type-ahead search over Steam's store (backend `search_store_names`): as the
 * user types a game name, matching games appear in a list they can click.
 * Debounced, cached per query, never applies anything by itself.
 */

const cache = new Map<string, GuessCandidate[]>();

type SearchResponse = { ok: boolean; results?: GuessCandidate[]; error?: string };

export function useLiveSearch(query: string, enabled = true): { results: GuessCandidate[]; loading: boolean; error?: string } {
	const q = query.trim();
	const [state, setState] = useState<{ results: GuessCandidate[]; loading: boolean; error?: string; q?: string }>({ results: [], loading: false });

	useEffect(() => {
		if (!enabled || q.length < 2) {
			setState({ results: [], loading: false });
			return undefined;
		}
		const hit = cache.get(q.toLowerCase());
		if (hit) {
			setState({ results: hit, loading: false, q });
			return undefined;
		}
		let cancelled = false;
		setState((prev) => ({ results: prev.results, loading: true }));
		const timer = setTimeout(() => {
			backend
				.search_store_names(q)
				.then(asJson<SearchResponse>)
				.then((r) => {
					if (cancelled) return;
					if (r.ok) {
						cache.set(q.toLowerCase(), r.results ?? []);
						setState({ results: r.results ?? [], loading: false, q });
					} else {
						setState({ results: [], loading: false, error: r.error, q });
					}
				})
				.catch((e: unknown) => !cancelled && setState({ results: [], loading: false, error: String(e), q }));
		}, 300);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [q, enabled]);

	// before the search has even begun there is no answer yet: "No games found" would flash
	return q.length >= 2 && enabled && state.q !== q ? { ...state, loading: true, error: undefined } : state;
}

const thumb = (id: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg`;

/**
 * The result list. Picks on mouse-DOWN (and keeps focus) so a click registers
 * before the input's blur handler -- which would otherwise reset the field and
 * remove the list from under the cursor.
 */
export function SuggestionList({
	query,
	results,
	loading,
	error,
	onPick,
	actionLabel = 'Use',
}: {
	query: string;
	results: GuessCandidate[];
	loading: boolean;
	error?: string;
	onPick: (c: GuessCandidate) => void;
	actionLabel?: string;
}) {
	if (query.trim().length < 2) return null;
	return (
		<div className="gpe-suggest">
			{results.map((c) => (
				<div
					key={c.appid}
					className="gpe-suggest-row"
					role="button"
					tabIndex={0}
					onMouseDown={(e) => {
						e.preventDefault();
						onPick(c);
					}}
					onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(c)}
				>
					<img
						alt=""
						src={thumb(c.appid)}
						onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')}
						style={{ flex: 'none', width: 74, height: 28, objectFit: 'cover', borderRadius: 2, background: 'rgba(0,0,0,0.3)' }}
					/>
					<div style={{ flex: 1, minWidth: 0 }}>
						<div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
						<div className="gpe-muted" style={{ fontSize: 11 }}>
							AppID {c.appid}
						</div>
					</div>
					<span className="gpe-suggest-action">{actionLabel}</span>
				</div>
			))}
			{loading && <Muted style={{ padding: '6px 8px' }}>Searching…</Muted>}
			{!loading && !error && results.length === 0 && <Muted style={{ padding: '6px 8px' }}>No games found for “{query.trim()}”.</Muted>}
			{error && <Muted style={{ padding: '6px 8px' }}>Search failed: {error}</Muted>}
		</div>
	);
}
