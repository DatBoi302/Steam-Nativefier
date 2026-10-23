import { useState } from 'react';
import { ENGINE_CHIPS, GENERIC_CHIPS, hasChip, toggleChip, type ChipSet } from './launchOptions';
import { Muted, Select } from './ui';

/**
 * The flag chips of an engine the user picks by hand: for a game whose engine was not recognised (an uninstalled game has no folder to look
 * in) and for the options added to every game, where no single engine applies. Clicking a chip toggles its words in `value`.
 */

const ALL: ChipSet[] = [GENERIC_CHIPS, ...Object.values(ENGINE_CHIPS)];

export function EngineChips({ value, onChange, label = 'Flags of', none = 'Choose an engine…' }: { value: string; onChange: (next: string) => void; label?: string; none?: string }) {
	const [id, setId] = useState('');
	const set = ALL.find((s) => s.id === id);
	return (
		<div style={{ marginTop: 8 }}>
			<div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
				<Muted>{label}</Muted>
				<div style={{ width: 210 }}>
					<Select<string> label={label} options={[{ data: '', label: none }, ...ALL.map((s) => ({ data: s.id, label: s.id === 'generic' ? 'Common flags' : s.name }))]} value={id} onChange={setId} />
				</div>
			</div>
			{set && (
				<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
					{set.chips.map((chip) => (
						<button key={chip.label} type="button" title={`${chip.hint ? chip.hint + ': ' : ''}${chip.words.join(' ')}`} className={`gpe-toggle ${hasChip(value, chip) ? 'on' : ''}`} onClick={() => onChange(toggleChip(value, chip, set.chips))}>
							{chip.label}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
