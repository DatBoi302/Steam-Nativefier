import { createElement, useEffect, useState } from 'react';
import { ContextBridge } from './contextBridge';
import { breaks } from './diag/breaks';
import { dlcOf, loadDlc, onDlc, pretendDlc, setDlc, wishOf, type Dlc } from './dlc';
import { openGameFilesWindow } from './gameFiles';
import { careTitle, copyOf } from './importer';
import { getDisplayName } from './matchStore';
import { Guard, noteSection, steamSection } from './steamSections';
import { steamSel } from './steamSelectors';
import { RIBBON } from './dlcPage';
import { steamWord } from './steamWords';
import { gameStorePage, openStorefront } from './storefront';
import { careGame, type CareStore } from './storeUpdates';

/**
 * Steam's own DLC box ("View DLC In Store", "Manage My 9 DLC") for a game of another store. Steam draws it from the list in a game's details, so
 * it gets such a list; a picture there is a file name on Steam's server, so for these entries Steam's address maker is told the store's address.
 */
const pics = new Map<number, string>();
const ids = new Map<string, number>();
const idOf = (key: string): number => ids.get(key) ?? (ids.set(key, -1000 - ids.size), ids.get(key)!);
function patchUrls(): void {
	const u = (globalThis as any).urlStore;
	if (!u || u.__gpePics === pics) return;
	for (const n of ['BuildCachedStoreAssetURL', 'BuildStoreAssetURL']) {
		const orig = u[n]?.__gpeOrig ?? u[n];
		if (typeof orig !== 'function') continue;
		const f: any = function (this: any, id: number, ...rest: unknown[]) {
			return pics.get(id) ?? orig.call(u, id, ...rest);
		};
		f.__gpeOrig = orig;
		u[n] = f;
	}
	u.__gpePics = pics;
}
/** One entry the way Steam's details have it. Never "available on store": Steam would show its own store's card for it. */
export function steamDlc(appid: number, d: Dlc) {
	const id = idOf(`${appid} ${d.app}`);
	if (d.pic) pics.set(id, d.pic);
	return { unAppID: id, strName: d.title, rtPurchaseDate: d.added ?? 0, strState: d.have || d.none ? 'installed' : 'notinstalled', bEnabled: !!d.have, bAvailableOnStore: false, strHeaderFilename: d.pic ? 'header.jpg' : '', rtStoreAssetModifyTime: 0, lDiskUsageBytes: d.size ?? 0 };
}
export function toStore(appid: number): void {
	const store: CareStore | undefined = careGame(appid)?.store;
	if (store) void openStorefront(store, gameStorePage(store, careTitle(appid) ?? getDisplayName(appid) ?? '', copyOf(appid)?.page));
}

(globalThis as any).__gpeDlc = { pretend: pretendDlc, wishes: wishOf, set: setDlc, load: loadDlc, of: dlcOf };

export function DlcSection({ appid }: { appid: number }) {
	const [, tick] = useState(0);
	useEffect(() => onDlc(() => tick((n) => n + 1)), []);
	const list = dlcOf(appid)?.list ?? [];
	const Native = steamSection('dlc');
	const note = (err: string): void => noteSection('dlc', appid, err);
	if (!list.length) return null;
	if (!Native) return note('not in Steam’s page layout'), null;
	patchUrls();
	note('');
	// (Steam leaves out what came on the day the game was bought, a guess at "was part of it". Here every one counts)
	const details = { unAppID: appid, strDisplayName: getDisplayName(appid) ?? '', rtPurchased: -1, vecDLC: list.map((d) => steamDlc(appid, d)) };
	const nav = (value: any): any => (breaks.dlcnav || typeof value?.AppProperties !== 'function' ? value : Object.create(value, { AppProperties: { value: () => openGameFilesWindow(appid, undefined, 'dlc') } }));
	return (
		<Guard name="dlc" note={note} fallback={null}>
			<ContextBridge change={nav}>
				<div
					className="gpe-steamsec"
					data-n="dlc"
					style={{ display: 'contents' }}
					onClickCapture={(e) => {
						const b = (e.target as Element).closest('button, [role=link], [role=button], .Focusable');
						if (b?.textContent?.trim() !== steamWord('View DLC In Store')) return;
						e.preventDefault();
						e.stopPropagation();
						toStore(appid);
					}}
				>
					{/* the ribbon is part of the pictures on Steam's server; the stores' pictures have none */}
					<style>{`[data-n=dlc] ${steamSel('dlc', 'DLCArt')}::after { content: ''; position: absolute; inset: 0; background: url(${RIBBON}) 0 0 / 100% auto no-repeat; pointer-events: none; }`}</style>
					{createElement(Native, { details, showRemainder: true })}
				</div>
			</ContextBridge>
		</Guard>
	);
}
