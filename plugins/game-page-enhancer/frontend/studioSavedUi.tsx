import { useEffect, useState } from 'react';
import { onCoversReleased, workBlobUrl } from './stylizer';
import { Btn } from './ui';
import { AR, Ico } from './studioParts';
import { openSavedCover } from './studioSaved';
import { sizeCell, useStudio } from './studioState';
import type { SavedItem } from './studioSaved';

/** The bookmark on a picture / cover, the "Saved" toggle of the headers and the library view itself (the grid of what was saved for this game). */

/** The small bookmark in the corner of a tile / cover: click saves it (filled) or takes it out again. */
export function SaveBtn({ on, onToggle, className }: { on: boolean; onToggle: () => void; className?: string }) {
	return (
		<span
			className={`gst-sv ${className ?? ''} ${on ? 'on' : ''}`}
			role="button"
			tabIndex={0}
			aria-label={on ? 'Remove from Saved' : 'Save for later'}
			aria-pressed={on}
			onPointerDown={(e) => e.stopPropagation()}
			onPointerUp={(e) => e.stopPropagation()}
			onClick={(e) => {
				e.stopPropagation();
				onToggle();
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					e.stopPropagation();
					onToggle();
				}
			}}
		>
			<Ico n="bookmark" fill={on} />
		</span>
	);
}

/** "Saved (3)" in a header: switches the middle of the window between the live view and the saved library. */
export function SavedToggle() {
	const s = useStudio();
	const here = s.saved.filter((x) => x.slot === s.slot).length;
	return (
		<Btn tone={s.savedOpen ? 'accent' : undefined} className="sm gst-savedbtn" onClick={() => s.setSavedOpen(!s.savedOpen)} title={s.savedOpen ? 'Back to the pictures' : 'The pictures and covers you saved for this game'}>
			<span className="gst-btni">
				<Ico n="bookmark" fill={s.savedOpen} />
				Saved
				{here > 0 && <span className="gst-cnt">{here}</span>}
			</span>
		</Btn>
	);
}

const coverUrls = new Map<string, string>(); // saved cover id -> picture URL (valid until the studio closes)
onCoversReleased(() => coverUrls.clear());

function useSavedCover(appid: number, sv: SavedItem): string | null {
	const [url, setUrl] = useState<string | null>(sv.kind === 'cover' ? coverUrls.get(sv.id) ?? null : null);
	useEffect(() => {
		if (sv.kind !== 'cover' || coverUrls.has(sv.id)) return undefined;
		let dead = false;
		void openSavedCover(appid, sv.id).then((file) => (file ? workBlobUrl(file) : null)).then((u) => {
			if (u) coverUrls.set(sv.id, u);
			if (!dead) setUrl(u);
		});
		return () => {
			dead = true;
		};
	}, [appid, sv.id, sv.kind]);
	return url;
}

function SavedCard({ sv }: { sv: SavedItem }) {
	const s = useStudio();
	const cover = useSavedCover(s.appid, sv);
	const src = sv.kind === 'cover' ? cover : sv.pic?.thumb ?? null;
	const wear = sv.cover?.wear;
	return (
		<div className={`gst-sc ${sv.slot === 'logo' || sv.slot === 'icon' ? 'checker' : ''}`} style={{ ['--ar' as any]: AR[sv.slot] }}>
			{src ? <img src={src} alt="" draggable={false} /> : <span className="gst-sc-wait" />}
			<span className="gst-sc-k">{sv.kind === 'cover' ? 'Cover' : 'Picture'}</span>
			<button type="button" className="gst-sc-x" aria-label="Remove from Saved" title="Remove from Saved" onClick={() => void s.dropSaved(sv.id)}>
				<Ico n="x" />
			</button>
			<div className="gst-sc-b">
				<span className="gst-sc-t">
					{sv.label}
					{wear ? ` · ${wear}` : ''}
				</span>
				{sv.kind === 'cover' ? (
					<Btn variant="primary" tone="accent" className="sm" disabled={!src || s.applying} onClick={() => void s.applySavedCover(sv)}>
						{s.applying ? 'Applying…' : 'Apply'}
					</Btn>
				) : (
					<Btn tone="accent" className="sm" onClick={() => s.useSavedPic(sv)}>
						{s.mode === 'style' ? 'Use as base' : s.ms ? 'Add to selection' : 'Select'}
					</Btn>
				)}
			</div>
		</div>
	);
}

/** The saved library of this game for the picture type that is open (covers only exist for the capsule). */
export function SavedGrid({ half }: { half: 'browse' | 'style' }) {
	const s = useStudio();
	if (s.mode !== half) return null; // both halves of the window are mounted at once: only the one on screen draws (and loads) the cards
	const list = s.saved.filter((x) => x.slot === s.slot);
	return (
		<div className="gst-savedwrap">
			{list.length === 0 ? (
				<div className="gst-saved-empty">
					<Ico n="bookmark" />
					<b>Nothing saved for this {s.slot === 'capsule' ? 'capsule' : s.slot} yet</b>
					<span>Click the bookmark in the corner of a picture{s.slot === 'capsule' ? ' or a cover' : ''} to keep it here for later.</span>
					<Btn onClick={() => s.setSavedOpen(false)}>Back to the pictures</Btn>
				</div>
			) : (
				<div className="gst-saved" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${sizeCell(s.slot, 'M') + 40}px, 1fr))` }}>
					{list.map((sv) => (
						<SavedCard key={sv.id} sv={sv} />
					))}
				</div>
			)}
		</div>
	);
}
