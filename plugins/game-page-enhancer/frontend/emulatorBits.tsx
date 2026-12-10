/**
 * Shared pieces of the Emulator widget, so every notice row looks the same whichever emulator / card draws it:
 * `[glyph] text [buttons]` for issues and warnings (IssueIcon), `[dot] text` for status lines (.gpe-emu-save).
 */

/** Small drawn glyphs instead of a bare letter: info (circle with an i), warning (triangle), problem (circle with a cross). */
export function IssueIcon({ sev }: { sev: 'info' | 'warn' | 'bad' }) {
	return (
		<svg className="gpe-emu-issue-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			{sev === 'info' && (
				<>
					<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
					<rect x="7.25" y="7" width="1.5" height="4.6" rx=".6" fill="currentColor" />
					<circle cx="8" cy="4.8" r=".95" fill="currentColor" />
				</>
			)}
			{sev === 'warn' && (
				<>
					<path d="M8 1.9 14.6 13.4H1.4Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
					<rect x="7.3" y="6.2" width="1.4" height="3.6" rx=".6" fill="currentColor" />
					<circle cx="8" cy="11.5" r=".85" fill="currentColor" />
				</>
			)}
			{sev === 'bad' && (
				<>
					<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
					<path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
				</>
			)}
		</svg>
	);
}
