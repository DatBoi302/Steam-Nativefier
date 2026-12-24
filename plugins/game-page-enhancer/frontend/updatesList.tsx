import { useEffect, useState } from 'react';
import { bytesText } from './installPlaces';
import { downloadOf, downloadText, onDownloads } from './itchInstall';
import { when } from './saveCopies';
import { careState, KEEPER, lastWork, lookForUpdates, onCare, openGameFiles, others, running, SHORT, shortcutFor, shortVersion, startWork, STORE, type Update } from './storeUpdates';

/** Every game this plugin installed that has a newer version (Settings > Stores > Updates). Pages instead of a scroll bar. */
const PER = 4;
const MISS: Record<string, string> = { signedOut: 'nobody is signed in' };

export function UpdatesList({ pretend }: { pretend?: Update[] }) {
	const [, tick] = useState(0);
	const [page, setPage] = useState(0);
	const [bad, setBad] = useState<Record<string, string>>({});
	const [other, setOther] = useState(false); // the games that are not updated from here
	useEffect(() => {
		const f = (): void => tick((n) => n + 1);
		const a = onDownloads(f);
		const b = onCare(f);
		return () => (a(), b());
	}, []);
	const c = careState();
	const list = (pretend ?? c.list ?? []).slice().sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
	const rest = pretend ? [] : others();
	const elsewhere = other && rest.length > 0;
	const pages = Math.max(1, Math.ceil((elsewhere ? rest : list).length / PER));
	const at = Math.min(page, pages - 1);
	const go = async (u: Update): Promise<void> => {
		const id = shortcutFor(u);
		const k = u.store + u.game;
		if (!id) return setBad({ ...bad, [k]: 'It is not in your Steam library any more.' });
		if (running(id)) return setBad({ ...bad, [k]: 'It is running. Close it first.' });
		return setBad({ ...bad, [k]: (await startWork(id, 'update')) ?? '' });
	};
	const missed = (c.missed ?? []).map((m) => `${SHORT[m.store]} (${MISS[m.why] ?? 'no answer'})`).join(', ');
	return (
		<div className="gwu">
			<div className="gwu-head">
				<div>
					<b>{elsewhere ? `${rest.length} not updated from here` : list.length ? `${list.length} update${list.length === 1 ? '' : 's'}` : c.looking ? 'Looking…' : c.at ? 'Everything is up to date' : 'Not looked yet'}</b>
					<span>{elsewhere ? 'They were installed another way.' : missed ? `Not asked: ${missed}` : c.at ? `Looked ${when(c.at).replace(/^(Today|Yesterday)/, (m) => m.toLowerCase())}` : 'Games this plugin installed from Epic, GOG and itch.io.'}</span>
				</div>
				{pages > 1 && (
					<>
						<span>{`${at + 1} of ${pages}`}</span>
						<button type="button" className="gs-btn" disabled={!at} onClick={() => setPage(at - 1)}>
							Back
						</button>
						<button type="button" className="gs-btn" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
							Next
						</button>
					</>
				)}
				{rest.length > 0 && (
					<button type="button" className="gs-btn" aria-pressed={elsewhere} title="Games on this PC that cannot be updated from here" onClick={() => (setOther(!other), setPage(0))}>
						{elsewhere ? 'Show updates' : `Updated elsewhere: ${rest.length}`}
					</button>
				)}
				<button type="button" className="gs-btn" disabled={c.looking} onClick={() => void lookForUpdates(true)}>
					{c.looking ? 'Looking…' : 'Look now'}
				</button>
			</div>
			<div className="gwu-list">
				{elsewhere &&
					rest.slice(at * PER, at * PER + PER).map((g) => (
						<div key={g.id} className="gw-sf gwu-row">
							<div>
								<b title={g.title}>{g.title}</b>
								<span>{`${STORE[g.store]}, ${KEEPER[g.by][0] === 'Y' ? 'you update it yourself' : KEEPER[g.by]}`}</span>
							</div>
							<button type="button" className="gs-btn" onClick={() => openGameFiles(g.id)}>
								Details
							</button>
						</div>
					))}
				{(elsewhere ? [] : list.slice(at * PER, at * PER + PER)).map((u) => {
					const id = shortcutFor(u);
					const job = id ? downloadOf(id) : undefined;
					const last = id ? lastWork(id) : undefined;
					const v = shortVersion(u.offer);
					const why = bad[u.store + u.game] || (last?.work === 'update' && last.state === 'error' ? last.error : '');
					const text = [STORE[u.store], u.store === 'itch' ? 'a new file' : v ? (shortVersion(u.have) ? `${u.have} to ${v}` : v) : 'a new version', u.size ? bytesText(u.size) : ''].filter(Boolean).join(', ');
					return (
						<div key={u.store + u.game} className="gw-sf gwu-row">
							<div>
								<b title={u.title}>{u.title}</b>
								<span className={why && !job ? 'bad' : ''} title={why || undefined}>
									{job ? downloadText(job) : why || text}
								</span>
							</div>
							{id && (
								<button type="button" className="gs-btn" onClick={() => openGameFiles(id)}>
									Game files
								</button>
							)}
							{!job && (
								<button type="button" className="gs-btn pri" onClick={() => void go(u)}>
									Update
								</button>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}
