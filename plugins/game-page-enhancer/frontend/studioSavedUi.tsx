import { useState } from 'react';
import { Media } from './studioClip';
import { Btn } from './ui';
import { AR, Ico, ZoomBtn } from './studioParts';
import { savedCoverGone, useSavedCover } from './studioSaved';
import { NOT_IN_LIBRARY, sizeCell, useStudio } from './studioState';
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
				<Ico n="bookmark" fill={s.savedOpen || here > 0} />
				Saved
				<span key={here} className={`gst-cnt gst-svcnt ${here > 0 ? 'on bump' : ''}`}>
					{here}
				</span>
			</span>
		</Btn>
	);
}

function SavedCard({ sv }: { sv: SavedItem }) {
	const s = useStudio();
	const cover = useSavedCover(s.savedKey, sv);
	const src = sv.kind === 'cover' ? cover : sv.pic?.thumb ?? null;
	const [over, setOver] = useState(false);
	const wear = sv.cover?.wear;
	const sel = s.savedSel.includes(sv.id);
	const toggle = (e: { target: EventTarget; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }) => {
		if ((e.target as Element).closest?.('.gst-zb,.gst-sc-x,.gst-sc-b')) return; // those do their own thing
		s.toggleSavedSel(sv.id, !!(e.ctrlKey || e.metaKey || e.shiftKey || (e.target as Element).closest?.('.gst-sc-ck')));
	};
	return (
		<div
			className={`gst-sc ${sel ? 'sel' : ''} ${sv.slot === 'logo' || sv.slot === 'icon' ? 'checker' : ''}`}
			style={{ ['--ar' as any]: AR[sv.slot] }}
			role="checkbox"
			aria-checked={sel}
			tabIndex={0}
			onClick={toggle}
			onPointerEnter={() => setOver(true)}
			onPointerLeave={() => setOver(false)}
			onKeyDown={(e) => {
				if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
					e.preventDefault();
					s.toggleSavedSel(sv.id);
				}
			}}
		>
			{src ? <Media url={src} playing={over} /> : sv.kind === 'cover' && savedCoverGone(sv.id) ? <span style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 12, textAlign: 'center', opacity: 0.7 }}>This picture could not be read</span> : <span className="gst-sc-wait" />}
			<span className="gst-sc-ck" aria-hidden="true">
				<Ico n="check" />
			</span>
			<span className="gst-sc-k">{sv.kind === 'cover' ? 'Cover' : 'Picture'}</span>
			<button type="button" className="gst-sc-x" aria-label="Remove from Saved" title="Remove from Saved" onClick={() => void s.dropSavedMany([sv.id])}>
				<Ico n="x" />
			</button>
			{src && <ZoomBtn className="sc" save={{ on: true, toggle: () => void s.dropSavedMany([sv.id]) }} src={sv.kind === 'cover' ? src : sv.pic?.url ?? src} fb={src} info={[sv.label, wear ? `wear: ${wear}` : ''].filter(Boolean)} />}
			<div className="gst-sc-b">
				<span className="gst-sc-t">
					{sv.label}
					{wear ? ` · ${wear}` : ''}
				</span>
				{/* The buttons fold away until hover, whatever their count (a fixed slide showed half of the second one) */}
				<div className="gst-sc-acts">
					<div>
						<Btn variant="primary" tone="accent" className="sm" disabled={!src || s.applying || s.busy || s.unbound} title={s.unbound ? NOT_IN_LIBRARY : undefined} onClick={() => void s.applySaved(sv)}>
							{s.applyLabel(sv)}
						</Btn>
						{sv.kind === 'pic' && (
							<Btn tone="accent" className="sm" onClick={() => s.useSavedPic(sv)}>
								{s.mode === 'style' ? 'Use as base' : s.ms ? 'Add to selection' : 'Select'}
							</Btn>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}

/**
 * The saved library of this game for the picture type that is open (covers only exist for the capsule).
 * SteamGridDB uses the S/M/L on studio state. The Stylizer passes `cell`: a fixed card width, because its
 * workspace is too narrow for the SteamGridDB sizes to change how many cards fit.
 */
export function SavedGrid({ half, cell }: { half: 'browse' | 'style'; cell?: number }) {
	const s = useStudio();
	if (s.mode !== half) return null; // both halves of the window are mounted at once: only the one on screen draws (and loads) the cards
	const list = s.saved.filter((x) => x.slot === s.slot);
	const sel = list.filter((x) => s.savedSel.includes(x.id));
	const covers = sel.filter((x) => x.kind === 'cover');
	const pics = sel.filter((x) => x.kind === 'pic');
	const several = s.mode === 'browse' ? s.ms : s.cms;
	return (
		<div className="gst-savedwrap">
			{list.length > 0 && (
				<div className={`gst-selbar ${sel.length ? 'on' : ''}`}>
					{sel.length ? (
						<>
							<b>{sel.length} selected</b>
							<span className="sp" />
							{sel.length === 1 && (
								<Btn variant="primary" tone="accent" className="sm" disabled={s.applying || s.busy || s.unbound} title={s.unbound ? NOT_IN_LIBRARY : undefined} onClick={() => void s.applySaved(sel[0])}>
									{s.applyLabel(sel[0])}
								</Btn>
							)}
							{pics.length > 0 && (
								<Btn tone="accent" className="sm" disabled={s.mode === 'browse' && !s.ms && pics.length > 1} title={s.mode === 'browse' && !s.ms && pics.length > 1 ? 'Turn on Select several in the browser to take more than one' : undefined} onClick={() => s.useSavedPics(pics.map((x) => x.id))}>
									{s.mode === 'style' ? (pics.length > 1 ? `Use ${pics.length} as bases` : 'Use as base') : s.ms ? 'Add to selection' : 'Select'}
								</Btn>
							)}
							{covers.length > 0 && (
								<Btn className="sm" onClick={() => void s.saveSavedCovers(covers.map((x) => x.id))}>
									{covers.length > 1 ? `Save ${covers.length} PNGs…` : 'Save PNG…'}
								</Btn>
							)}
							<Btn className="sm" onClick={() => void s.dropSavedMany(sel.map((x) => x.id))}>
								Remove
							</Btn>
							<Btn className="sm" onClick={() => s.setSavedSel([])}>
								Clear
							</Btn>
						</>
					) : (
						<>
							<span className="mut">{several ? 'Click cards to select them, then apply, save or remove them together.' : s.mode === 'browse' ? 'Click a card to preview it. Turn on Select several to pick more than one.' : 'Click a card to select it. Turn on Select several (or click its circle) to pick more than one.'}</span>
							<span className="sp" />
							{several && (
								<Btn className="sm" onClick={() => s.setSavedSel(list.map((x) => x.id))}>
									Select all
								</Btn>
							)}
						</>
					)}
				</div>
			)}
			{list.length === 0 ? (
				<div className="gst-saved-empty">
					<Ico n="bookmark" />
					<b>Nothing saved for this {s.slot === 'capsule' ? 'capsule' : s.slot} yet</b>
					<span>Click the bookmark in the corner of a picture{s.slot === 'capsule' ? ' or a cover' : ''} to keep it here for later.</span>
					<Btn onClick={() => s.setSavedOpen(false)}>Back to the pictures</Btn>
				</div>
			) : (
				<div className="gst-saved" style={cell ? { gridTemplateColumns: `repeat(auto-fill, ${cell}px)`, justifyContent: 'center' } : { gridTemplateColumns: `repeat(auto-fill, minmax(${sizeCell(s.slot, s.size) + 40}px, 1fr))` }}>
					{list.map((sv) => (
						<SavedCard key={sv.id} sv={sv} />
					))}
				</div>
			)}
		</div>
	);
}
