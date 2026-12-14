import { useEffect, useState } from 'react';
import { resolveStoreUrls } from './artwork';
import { getAboutClasses } from './dom';
import { gridPortrait } from './nativeGameInfo';
import { getAppInfo, type AppInfo } from './matchStore';
import { storeLabel, storeOrigin, storeShown, useStoreLink } from './storeOrigin';
import { makeLinkHandlers } from './openLink';
import { keptPicture, pageSources, type StorePage } from './storePage';

/**
 * The expandable "about this game" panel under the play bar -- what the info
 * button opens on a real game (portrait, description, developer / publisher /
 * release date, features). It sizes itself like the native one (a height that
 * animates between 0 and 196px, inside the same container markup) and is
 * toggled by the "About" entry in the links row. Facts come from the store's
 * appdetails for the matched Steam game (`get_app_info`), or for a game with no
 * Steam match from its store page (`page`, storePage.ts).
 */

export const ABOUT_OPEN_HEIGHT = 196;

/** Where clicking a developer / publisher / genre name goes -- the same store pages Steam's own About panel links to. */
function storeUrl(kind: 'developer' | 'publisher' | 'genre', name: string): string {
	const n = encodeURIComponent(name);
	return kind === 'genre' ? `https://store.steampowered.com/genre/${n}/` : `https://store.steampowered.com/${kind}/${n}`;
}

function Association({ label, values, c, kind }: { label: string; values?: string[]; c: ReturnType<typeof getAboutClasses>; kind?: 'developer' | 'publisher' | 'genre' }) {
	if (!values?.length) return null;
	return (
		<div className={c.AssociationList}>
			<div className={c.Label}>{label}</div>
			<div className={c.Association}>
				{values.map((v, i) => {
					const url = kind ? storeUrl(kind, v) : undefined;
					return (
						<span key={v}>
							<span
								className={c.Name}
								{...(url ? { role: 'link', tabIndex: 0, style: { cursor: 'pointer' }, ...makeLinkHandlers({ label: v, httpUrl: url, steamUrl: `steam://openurl/${url}` }, 'native') } : {})}
							>
								{v}
							</span>
							{i < values.length - 1 ? ', ' : ''}
						</span>
					);
				})}
			</div>
		</div>
	);
}

/** Pretty-prints a store category whose localisation was missing (`#category_playable_at_your_own_pace` -> "Playable at your own pace"). */
function cleanLabel(raw: string): string {
	if (!raw.startsWith('#')) return raw;
	const t = raw.replace(/^#(category_|tag_)?/, '').replace(/_/g, ' ').trim();
	return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * The user's own grid portrait first, then the matched game's cover: the fixed path, then the paths Steam lists for it (newer games keep
 * theirs in a hash folder, where the fixed path 404s). A game with no Steam match: its store cover, then the copy kept on disk.
 */
function Portrait({ appid, resolved, page }: { appid: number; resolved: number; page?: StorePage }) {
	const [urls, setUrls] = useState<string[]>([]);
	const [at, setAt] = useState(0);
	const [asked, setAsked] = useState(false);
	useEffect(() => {
		setAsked(false);
		const own = resolved ? [`https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${resolved}/library_600x900.jpg`] : page?.images?.cover ? [page.images.cover] : [];
		setUrls([...gridPortrait(appid), ...own]);
		setAt(0);
	}, [appid, resolved, page?.key]);
	const more = async (): Promise<string[]> => {
		if (resolved) return (await resolveStoreUrls(resolved)).capsule ?? [];
		const pic = await keptPicture(page?.files?.cover);
		return pic ? [`data:image/${pic.ext === 'jpg' ? 'jpeg' : pic.ext};base64,${pic.b64}`] : [];
	};
	const next = () => {
		if (at + 1 < urls.length) return setAt(at + 1);
		if (!asked) {
			setAsked(true);
			void more().then((found) => {
				const more = found.filter((x) => !urls.includes(x));
				if (more.length) {
					setUrls([...urls, ...more]);
					setAt(urls.length);
				} else setAt(urls.length); // nothing left: no broken image
			});
		} else setAt(urls.length);
	};
	if (!urls[at]) return null;
	return <img alt="" src={urls[at]} onError={next} style={{ width: '100%', display: 'block', borderRadius: 2 }} />;
}

/** "Store: GOG" for a copy whose store is known (storeOrigin.ts); the name opens the store's page. Same line as in Steam's own drawer. */
function StoreLine({ appid, c }: { appid: number; c: ReturnType<typeof getAboutClasses> }) {
	const link = useStoreLink(appid);
	const o = storeOrigin(appid);
	if (!o || !storeShown(o)) return null;
	return (
		<div className={c.AssociationList}>
			<div className={c.Label}>Store:</div>
			<div className={c.Association}>
				<span className={c.Name} title={o.reason ? `Recognised from: ${o.reason}` : undefined} {...(link ? { role: 'link', tabIndex: 0, style: { cursor: 'pointer' }, ...makeLinkHandlers(link, 'native') } : {})}>
					{storeLabel(o)}
				</span>
			</div>
		</div>
	);
}

/**
 * Content of the About panel. The HOST element (see libraryLinks.tsx) is the
 * native `AppGameInfoContainer ... Glassy` node itself -- a direct child of the
 * overview panel's `Container.Glassy`, exactly where the native one lives -- so
 * theme rules written against that structure match; this renders only what's
 * inside it. The open/closed class + height are applied to the host from
 * outside React.
 */
export function AboutPanel({ appid, resolved, page }: { appid: number; resolved: number; page?: StorePage }) {
	const [fetched, setInfo] = useState<AppInfo | undefined>();
	const c = getAboutClasses();
	const info = page ?? fetched;
	const kind = page ? undefined : (k: 'developer' | 'publisher' | 'genre') => k; // a store page's names are not Steam's: no Steam store links

	useEffect(() => {
		if (!resolved) return undefined;
		let cancelled = false;
		getAppInfo(resolved).then((i) => !cancelled && setInfo(i));
		return () => {
			cancelled = true;
		};
	}, [resolved]);

	return (
		<>
			<div className={c.Container}>
				<div className={c.InnerContainer}>
					<div className={c.Portrait}>
						<div className={c.PortraitImage}>
							<Portrait appid={appid} resolved={resolved} page={page} />
						</div>
					</div>
					<div className={`${c.Description} ${c.SectionContainer}`}>
						<div className={c.GameDescription} title={page ? `From ${pageSources(page)}` : undefined}>
							{info?.ok ? info.short_description || 'No description available.' : info ? 'Details unavailable for this game.' : 'Loading…'}
						</div>
					</div>
					<div className={`${c.Stats} ${c.SectionContainer}`}>
						<Association label="Developer:" values={info?.developers} c={c} kind={kind?.('developer')} />
						<Association label="Publisher:" values={info?.publishers} c={c} kind={kind?.('publisher')} />
						<Association label="Genre:" values={info?.genres} c={c} kind={kind?.('genre')} />
						<StoreLine appid={appid} c={c} />
						{info?.reviews && (
							<div className={c.AssociationList}>
								<div className={c.Label}>Reviews:</div>
								<div className={c.Association}>
									<span className={c.Name}>
										{info.reviews.desc} ({info.reviews.percent}% of {info.reviews.total.toLocaleString()})
									</span>
								</div>
							</div>
						)}
						{!!info?.metacritic && (
							<div className={c.AssociationList}>
								<div className={c.Label}>Metacritic:</div>
								<div className={c.Association}>
									<span className={c.Name}>{info.metacritic}</span>
								</div>
							</div>
						)}
						{info?.release_date && (
							<div className={c.Release}>
								<div className={c.Label}>Release Date:</div>
								<div className={c.Date}>{info.release_date}</div>
							</div>
						)}
					</div>
					<div className={`${c.FeaturesList} ${c.SectionContainer}`}>
						{(info?.categories ?? []).slice(0, 8).map((cat) => (
							<div key={cat} style={{ padding: '2px 0', whiteSpace: 'nowrap' }}>
								{cleanLabel(cat)}
							</div>
						))}
					</div>
				</div>
			</div>
			<div className={c.GameInfoShadow} />
		</>
	);
}
