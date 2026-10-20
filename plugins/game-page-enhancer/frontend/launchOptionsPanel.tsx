import { useEffect, useState } from 'react';
import { detectEngines, hasChip, readLaunch, setsFor, toggleChip, writeLaunch, type ChipSet } from './launchOptions';
import { isGlobalOff, setGlobalOff } from './launchGlobal';
import { getLaunchGlobal, getLaunchGlobalScope } from './prefs';
import { isShortcutApp } from './matchStore';
import { Muted, TextInput } from './ui';

/**
 * "Launch Options" in a game's Page Settings: the text Steam adds after the game's exe, with one-click chips for the flags the game's engine
 * understands (found from the files in its folder). The text is Steam's own record, so it shows in the game's Properties as well.
 */

export function LaunchOptions({ appid }: { appid: number }) {
	const [opts, setOpts] = useState('');
	const [saved, setSaved] = useState('');
	const [sets, setSets] = useState<ChipSet[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [off, setOff] = useState(isGlobalOff(appid));
	useEffect(() => {
		let alive = true;
		setLoaded(false);
		void readLaunch(appid).then(async (cur) => {
			if (!alive) return;
			setOpts(cur.options);
			setSaved(cur.options);
			setSets(setsFor(await detectEngines(cur.folder)));
			setLoaded(true);
		});
		return () => {
			alive = false;
		};
	}, [appid]);
	const commit = (next: string) => {
		setOpts(next);
		if (next === saved) return;
		writeLaunch(appid, next);
		setSaved(next);
	};
	return (
		<div>
			<TextInput
				value={opts}
				placeholder={loaded ? 'No launch options' : 'Reading…'}
				spellCheck={false}
				onChange={(e) => setOpts(e.target.value)}
				onBlur={() => commit(opts.trim())}
				onKeyDown={(e) => {
					if (e.key === 'Enter') commit(opts.trim());
				}}
				onClear={() => commit('')}
			/>
			{getLaunchGlobal().trim() !== '' && (
				<div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
					<button
						type="button"
						className={`gpe-toggle ${off ? '' : 'on'}`}
						title="The options set in Settings > Steam, added while this game launches"
						onClick={() => {
							setGlobalOff(appid, !off);
							setOff(!off);
						}}
					>
						Add the Options for Every Game
					</button>
					<Muted>{getLaunchGlobalScope() === (isShortcutApp(appid) ? 'steam' : 'nonsteam') ? 'Set to apply to the other kind of game only.' : getLaunchGlobal()}</Muted>
				</div>
			)}
			{sets.map((set) => (
				<div key={set.id} style={{ marginTop: 8 }}>
					<Muted style={{ marginBottom: 4 }}>{set.id === 'generic' ? 'Common flags (the game’s engine was not recognised; not every game accepts these)' : `${set.name} flags`}</Muted>
					<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
						{set.chips.map((chip) => (
							<button key={chip.label} type="button" title={`${chip.hint ? chip.hint + ': ' : ''}${chip.words.join(' ')}`} className={`gpe-toggle ${hasChip(opts, chip) ? 'on' : ''}`} onClick={() => commit(toggleChip(opts, chip, set.chips))}>
								{chip.label}
							</button>
						))}
					</div>
				</div>
			))}
		</div>
	);
}
