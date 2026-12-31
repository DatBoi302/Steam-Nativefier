import { useEffect, useState } from 'react';
import { closeItchInstall } from './itchInstall';
import { gameLabel, getOverride, isShortcutApp } from './matchStore';
import { BACK, nameOf, openOn, ownedOn, type On } from './ownedOn';
import { smallLogo } from './storeGlyphs';

/** "Also on" in the game window: the other stores where the user owns this game. Nothing when there are none. */
export function AlsoOn({ appid, store }: { appid: number; store: string }) {
	const [on, setOn] = useState<On[]>([]);
	useEffect(() => {
		let live = true;
		void ownedOn(appid)
			.then((r) => live && setOn((r?.on ?? []).filter((o) => o.s !== store)))
			.catch(() => undefined);
		return () => void (live = false);
	}, [appid]);
	if (!on.length) return null;
	const title = gameLabel(appid, (isShortcutApp(appid) ? getOverride(appid) : appid) ?? 0);
	return (
		<div>
			<dt>Also on</dt>
			<dd>
				{on.map((o) => (
					<button key={o.s} type="button" title={o.go ? 'Opens that copy in your library' : 'Opens its store page'} onClick={(e) => (closeItchInstall(), openOn(e.nativeEvent, o, title, appid))}>
						<img src={smallLogo(o.s)} alt="" style={{ background: BACK[o.s] }} />
						{nameOf(o.s)}
					</button>
				))}
			</dd>
		</div>
	);
}
