import { getLibraryDocument, mountInRightColumn, removeHosts } from './dom';
import { LinksSection } from './linksSection';
import { getLinkName, isShortcutApp } from './matchStore';
import { onAppPage } from './pageWatcher';
import { prepareLinks } from './presetStore';
import { getLinkColumns, getLinksScope } from './prefs';

/**
 * "Custom Link Buttons": the right-column Links section (Nexus, SteamDB,
 * PCGamingWiki, CS.RIN.RU, user-added...) on EVERY game's page, native or
 * non-Steam. Data/templating lives in presetStore.ts, the UI in
 * linksSection.tsx; this just wires it to the page.
 *
 * History: v1 lived inside the Notes preview (reverted -- it made editing a
 * note nearly impossible); v2 was its own plugin (`dev.hudock.notesenhancer`),
 * merged here 2026-09-24; through round 3 it was a full-width row under the
 * links row, moved to the right column 2026-10-07 per the user.
 */

const MARKER = 'data-clb-links';

export function startLinkButtonsFeature() {
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		removeHosts(doc, MARKER);

		const scope = getLinksScope();
		const shortcut = isShortcutApp(appid);
		if (scope === 'off' || (scope === 'nonsteam' && !shortcut) || (scope === 'steam' && shortcut)) return;

		// For a matched non-Steam game this is its official Steam title -- what
		// Nexus / PCGamingWiki / etc. actually list -- not the shortcut's own name.
		const name = getLinkName(appid);
		if (!name) {
			console.warn('[CustomLinkButtons] no name for appid ' + appid + ', skipping');
			return;
		}
		console.log('[CustomLinkButtons] appid=' + appid + ' name=' + name);

		// resolve async lookups (Nexus domain) first so the synchronous render can use them
		prepareLinks(appid, name).then(() =>
			mountInRightColumn({
				doc,
				marker: MARKER,
				appid,
				render: () => <LinksSection appid={appid} displayName={name} columns={getLinkColumns()} />,
			}),
		);
	});
}
