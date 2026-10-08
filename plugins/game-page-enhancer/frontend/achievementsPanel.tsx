import { useState } from 'react';
import type { AchievementData } from './matchStore';
import { Muted, Section } from './ui';

/**
 * Achievements for a matched non-Steam game, from emulator save files already
 * on the user's disk (backend/achievements.lua: Goldberg / GSE / CODEX / RUNE
 * + Achievement Watcher's schema cache). Mirrors the native look: a count +
 * progress bar, the most recent unlocks as icons, and an expandable full list.
 * Rendered only when a save exists. Read-only.
 */

const fmtDate = (t?: number) => {
	if (!t) return '';
	try {
		return new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
	} catch {
		return '';
	}
};

export function AchievementsPanel({ data }: { data: AchievementData }) {
	const [open, setOpen] = useState(false);
	const list = data.list ?? [];
	const earned = data.earned ?? 0;
	const total = data.total ?? list.length;
	const pct = total > 0 ? Math.round((100 * earned) / total) : 0;
	const preview = list.slice(0, 12); // already sorted: newest unlocks first, then locked

	return (
		<Section
			title={
				<>
					Achievements
					<span style={{ marginInlineStart: 10, fontSize: 12, opacity: 0.75, letterSpacing: 0 }}>
						{earned} / {total}
					</span>
				</>
			}
		>
			<div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '2px 0 10px' }}>
				<div style={{ flex: 1, height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
					<div style={{ width: `${pct}%`, height: '100%', background: 'var(--gpe-accent)', transition: 'width .4s ease' }} />
				</div>
				<span style={{ fontSize: 12, opacity: 0.75, minWidth: 34, textAlign: 'right' }}>{pct}%</span>
			</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
				{preview.map((a) => (
					<img
						key={a.id}
						alt={a.name}
						title={`${a.name}${a.desc ? ' — ' + a.desc : a.hidden && !a.earned ? ' — hidden achievement' : ''}${a.earned ? ` (unlocked ${fmtDate(a.time)})` : ''}`}
						src={(a.earned ? a.icon : a.icongray || a.icon) || undefined}
						onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')}
						style={{ width: 46, height: 46, borderRadius: 3, background: 'rgba(0,0,0,0.3)', opacity: a.earned ? 1 : 0.45 }}
					/>
				))}
				{list.length > preview.length && (
					<button type="button" className="gpe-btn ghost" style={{ height: 46 }} onClick={() => setOpen((o) => !o)}>
						{open ? 'Hide list' : `+${list.length - preview.length} more`}
					</button>
				)}
			</div>
			<div className={`gpe-collapse ${open ? 'open' : ''}`} aria-hidden={!open}>
				<div>
					<div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 10 }}>
						{list.map((a) => (
							<div key={a.id} className="gpe-row" style={{ margin: 0, opacity: a.earned ? 1 : 0.55 }}>
								<img
									alt=""
									src={(a.earned ? a.icon : a.icongray || a.icon) || undefined}
									onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')}
									style={{ flex: 'none', width: 34, height: 34, borderRadius: 3, background: 'rgba(0,0,0,0.3)' }}
								/>
								<div style={{ flex: 1, minWidth: 0 }}>
									<div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</div>
									<Muted>{a.desc || (a.hidden ? 'Hidden achievement' : '')}</Muted>
								</div>
								{a.earned && <Muted style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.time)}</Muted>}
							</div>
						))}
					</div>
				</div>
			</div>
			<Muted style={{ marginTop: 8 }}>Read from {data.source} save files on this PC.</Muted>
		</Section>
	);
}
