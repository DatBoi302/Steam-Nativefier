import { useState } from 'react';
import { bigBusy, heavyGames, bigPictures, bigText, howFar, optimizeArt, type HeavyGame } from './heavyArt';
import { Nothing } from './nothing';
import { Shot } from './overlayPicker';
import { usePrefTick } from './prefBus';
import { openSub, SubHead, useSub } from './settingsGroup';
import { Sym } from './symbols';

/** Settings > Artwork > Optimize Artwork: the games whose own pictures are so big that their page opens slowly (heavyArt.ts). All of them, or one by one. */

const All = () => (
	<button type="button" className="gs-btn sm" disabled={bigBusy() || !bigPictures().length} onClick={() => void optimizeArt()}>
		Optimize All
	</button>
);

/** At the right of the line that leads here. */
export function BigNow() {
	usePrefTick();
	return (
		<>
			<span className="gwo-into">{bigText()}</span>
			<All />
			<span className="gwo-into"><Sym name="right" size={14} /></span>
		</>
	);
}

function State({ g }: { g: HeavyGame }) {
	const at = howFar(g.appid);
	if (at === undefined || at === 'failed')
		return (
			<button type="button" className="gs-btn sm" aria-label={`Optimize ${g.name}`} onClick={(e) => (e.stopPropagation(), void optimizeArt([g.appid]))}>
				{at ? 'Try Again' : 'Optimize'}
			</button>
		);
	if (at === 'done') return <em className="ok"><Sym name="check" size={14} /> Optimized</em>;
	return <em>{at === 'wait' ? 'Waiting' : at === 'small' ? 'Cannot get smaller' : `${at} %`}</em>;
}

export function BigPage() {
	usePrefTick();
	const { game: sel } = useSub();
	const [games] = useState(() => heavyGames()); // one that is done stays where it is
	return (
		<>
			<SubHead title="Optimize Artwork" back="Artwork" />
			<div className="ovt-bar big">
				<span>{bigText()}</span>
				<All />
			</div>
			<div className="ovt-list big gw-sf">
				{games.map((g) => (
					<div key={g.appid} data-app={g.appid} className={`ovt-g ${sel === g.appid ? 'on' : ''}`} onClick={() => openSub('big', g.appid)}>
						<Shot appid={g.appid} slot="icon" />
						<div>
							<b>{g.name}</b>
							<span>{g.what}, {g.mb} MB</span>
						</div>
						<State g={g} />
					</div>
				))}
				{!games.length && <Nothing>No artwork is too large.</Nothing>}
			</div>
		</>
	);
}
