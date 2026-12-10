import { inSafeMode } from './safety';

/** Shown in our settings after a start that did not finish (see safety.ts). */
export const SafetyNotice = () =>
	inSafeMode() ? (
		<div role="status" style={{ margin: '0 0 14px', padding: '10px 14px', borderRadius: 4, border: '1px solid #b8892f', background: 'rgba(184,137,47,.14)', color: '#e8d4a8', fontSize: 13, lineHeight: 1.45 }}>
			<b>Safe mode.</b> The last start did not finish, so background work (achievement memory, artwork backups, free-game checks, store tags) is paused. It comes back the next time Steam starts.
		</div>
	) : null;
