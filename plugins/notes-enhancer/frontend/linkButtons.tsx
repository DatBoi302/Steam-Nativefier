import { Millennium, findClassModule } from 'millennium';
import { createRoot } from 'react-dom/client';

/**
 * "Custom Link Buttons" -- a button panel of user-defined/preset quick
 * links (SteamDB, PCGamingWiki, Nexus Mods, or anything the user adds),
 * injected into EVERY game's library page (native or non-Steam), not
 * tied to the Notes section at all.
 *
 * v1 of this feature lived inside the Notes preview (appended after the
 * note's own content) -- reverted per direct user feedback: it made the
 * note preview's click target mostly links, leaving little room to click
 * through to actually edit the note. This is the intended shape instead:
 * its own dedicated section, reusing the exact DOM-injection mechanism
 * already proven working for game-page-enhancer's Scope 1 (Store/
 * Community/etc row for non-Steam games) -- see that plugin's
 * libraryLinks.tsx for the fuller technique writeup (findClassModule,
 * the document-realm fix, why `.Links`/`.LinkInner` aren't reused, the
 * `.BasicUI`/`Panel` requirement for real Steam styling + free theme
 * compatibility).
 */

/**
 * BUG (confirmed live, 2026-09-19): this used to say `{ label, href }`, but
 * `getLinksForApp` (index.tsx) actually returns `{ name, url }` -- the
 * mismatch crosses an untyped `window.__clbGetLinksForApp` boundary with a
 * lying inline cast, so TypeScript never caught it. Every click logged
 * `href=undefined` and every button rendered with empty text. Aligned on
 * `{ name, url }` here to match what's actually produced.
 */
type LinkDescriptor = { name: string; url: string };

/**
 * v1 (`BrowserView.Create`) and v2 (`CreatePopup`+`window.open`+`LoadURL`)
 * are both gone -- confirmed both NOT working live, and both were solving
 * a problem that doesn't exist.
 *
 * v3 (2026-09-24): found by grepping Steam's own unpacked library bundle
 * (`steamui/chunk~2dcc5aaf7.js`) for how Steam's OWN UI opens links --
 * every link click in Steam's own React tree runs through one tiny
 * function: if the URL starts with `steam://`, call
 * `SteamClient.URL.ExecuteSteamURL(url)`; otherwise
 * `window.open(url, undefined, "menubar,location,resizable,scrollbars,status,noopener")`
 * -- that features string is what actually produces a real popup window
 * under CEF (a plain `window.open(url)` with no features string, what we
 * tried before via `strCreateURL`, does not). Confirmed identically in the
 * already-installed, working `non-steam-linker` plugin. Custom Link
 * Buttons' URLs are arbitrary user/preset https:// URLs (no steam://
 * equivalent), so this always takes the `window.open` branch.
 */
function openInSteam(href: string) {
	console.log('[CustomLinkButtons] openInSteam: href=' + href);
	try {
		if (href.indexOf('steam://') === 0 && typeof SteamClient?.URL?.ExecuteSteamURL === 'function') {
			SteamClient.URL.ExecuteSteamURL(href);
			return;
		}
		window.open(href, undefined, 'menubar,location,resizable,scrollbars,status,noopener');
	} catch (e) {
		console.warn('[CustomLinkButtons] openInSteam threw, falling back: ' + String(e));
		openInBrowser(href);
	}
}

function openInBrowser(href: string) {
	console.log('[CustomLinkButtons] openInBrowser: href=' + href + ' typeof OpenInSystemBrowser=' + typeof SteamClient?.System?.OpenInSystemBrowser);
	try {
		if (typeof SteamClient?.System?.OpenInSystemBrowser === 'function') {
			SteamClient.System.OpenInSystemBrowser(href);
			return;
		}
	} catch (e) {
		console.warn('[CustomLinkButtons] OpenInSystemBrowser failed, falling back: ' + String(e));
	}
	window.open(href, '_blank');
}

const PREFERRED_METHOD_KEY = 'clb-preferred-open-method';
type OpenMethod = 'browser' | 'steam';

export function getPreferredOpenMethod(): OpenMethod {
	try {
		return localStorage.getItem(PREFERRED_METHOD_KEY) === 'steam' ? 'steam' : 'browser';
	} catch {
		return 'browser';
	}
}

export function setPreferredOpenMethod(method: OpenMethod) {
	try {
		localStorage.setItem(PREFERRED_METHOD_KEY, method);
	} catch (e) {
		console.warn('[NotesEnhancer] could not persist preferred open method: ' + String(e));
	}
}

function handleLinkClick(href: string, e: { preventDefault(): void }, invert: boolean) {
	e.preventDefault();
	const preferred = getPreferredOpenMethod();
	const method = invert ? (preferred === 'steam' ? 'browser' : 'steam') : preferred;
	console.log('[CustomLinkButtons] click: invert=' + invert + ' preferred=' + preferred + ' -> using ' + method + ' for ' + href);
	(method === 'steam' ? openInSteam : openInBrowser)(href);
}

const INJECTED_MARKER = 'data-clb-links';

function LinksPanel({ links }: { links: LinkDescriptor[] }) {
	const sectionClasses = findClassModule(
		(m) => m?.AppDetailsSection && m?.AppDetailsSectionContainer && m?.RightColumnSection && m?.Body,
	) as Record<string, string> | undefined;
	const buttonClasses = findClassModule((m) => m?.LinksSection && m?.LinksSectionBody && m?.Anchor) as
		| Record<string, string>
		| undefined;

	if (!sectionClasses || !buttonClasses) {
		console.warn('[NotesEnhancer] LinksPanel CSS modules not found -- Steam UI shape changed?');
		return null;
	}

	const body = (
		<div className="BasicUI">
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
				{links.map((l) => (
					<div
						key={l.name}
						role="link"
						tabIndex={0}
						className={`${buttonClasses.Anchor} Panel`}
						onClick={(e) => handleLinkClick(l.url, e, false)}
						onContextMenu={(e) => handleLinkClick(l.url, e, true)}
						onKeyDown={(e: React.KeyboardEvent) => {
							if (e.key === 'Enter' || e.key === ' ') openInSteam(l.url);
						}}
					>
						<div className={buttonClasses.Link}>
							<span className={buttonClasses.Text}>{l.name}</span>
						</div>
					</div>
				))}
			</div>
		</div>
	);

	return (
		<div className={`${sectionClasses.AppDetailsSection} Panel`}>
			<div className={`${sectionClasses.AppDetailsSectionContainer} ${sectionClasses.RightColumnSection} Panel`}>
				<div className={sectionClasses.Body}>{body}</div>
			</div>
		</div>
	);
}

function getLibraryDocument(): Document {
	// @ts-expect-error -- runtime global, not in Millennium's type defs.
	const popup = window.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0');
	return popup?.window?.document ?? document;
}

function injectFor(appid: number) {
	console.log('[CustomLinkButtons] injectFor: appid=' + appid);
	// @ts-expect-error -- deliberate global, set in index.tsx.
	const getLinks = window.__clbGetLinksForApp as ((appid: number, displayName: string) => LinkDescriptor[]) | undefined;
	if (!getLinks) {
		console.warn('[CustomLinkButtons] injectFor: window.__clbGetLinksForApp not set yet');
		return;
	}

	const overview = window.appStore?.GetAppOverviewByAppID?.(appid);
	const displayName = overview?.display_name;
	console.log('[CustomLinkButtons] injectFor: appStore lookup -> display_name=' + displayName);
	if (!displayName) {
		console.warn('[CustomLinkButtons] injectFor: no display_name for appid ' + appid + ', skipping');
		return;
	}

	const links = getLinks(appid, displayName);
	console.log('[CustomLinkButtons] injectFor: getLinks returned ' + links.length + ' link(s): ' + JSON.stringify(links));
	if (links.length === 0) return; // nothing enabled for this game -- don't inject an empty box

	const doc = getLibraryDocument();
	Millennium.findElement(doc, '.RightColumn', 5000)
		.then((nodes) => {
			console.log('[CustomLinkButtons] injectFor: .RightColumn matches = ' + nodes.length);
			nodes.forEach((node) => {
				if (node.querySelector(`[${INJECTED_MARKER}]`)) {
					console.log('[CustomLinkButtons] injectFor: already injected, skipping node');
					return;
				}
				const host = doc.createElement('div');
				host.setAttribute(INJECTED_MARKER, 'true');
				node.insertBefore(host, node.firstChild);
				createRoot(host).render(<LinksPanel links={links} />);
				console.log('[CustomLinkButtons] injectFor: mounted');
			});
		})
		.catch((e: unknown) => console.warn('[CustomLinkButtons] injectFor: findElement failed/timed out: ' + String(e)));
}

function currentAppidFromPath(pathname: string): number | null {
	const m = pathname.match(/^\/library\/app\/(\d+)/);
	return m ? Number(m[1]) : null;
}

/** Same polling approach as game-page-enhancer's watcher -- see its comment for why (no route-change event exists for this window). */
export function startLinkButtonsWatcher() {
	// @ts-expect-error -- runtime global, not in Millennium's type defs.
	console.log('[CustomLinkButtons] watcher starting; typeof MainWindowBrowserManager = ' + typeof window.MainWindowBrowserManager);
	let lastPathname = '';
	setInterval(() => {
		// @ts-expect-error -- runtime global, not in Millennium's type defs.
		const pathname: string | undefined = window.MainWindowBrowserManager?.m_lastLocation?.pathname;
		if (!pathname || pathname === lastPathname) return;
		lastPathname = pathname;
		console.log('[CustomLinkButtons] pathname changed -> ' + pathname);

		const appid = currentAppidFromPath(pathname);
		if (appid) {
			injectFor(appid);
		} else {
			console.log('[CustomLinkButtons] pathname does not look like /library/app/<id>, skipping');
		}
	}, 1000);
}
