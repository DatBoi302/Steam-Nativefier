import { useEffect, useState } from 'react';
import { onCoversReleased, workBlobUrl } from './stylizer';
import { Btn } from './ui';
import { AR, Ico, ZoomBtn } from './studioParts';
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
				<Ico n="bookmark" fill={s.savedOpen || here > 0} />
				Saved
				<span key={here} className={`gst-cnt gst-svcnt ${here > 0 ? 'on bump' : ''}`}>
					{here}
				</span>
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
			onKeyDown={(e) => {
				if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
					e.preventDefault();
					s.toggleSavedSel(sv.id);
				}
			}}
		>
			{src ? <img src={src} alt="" draggable={false} /> : <span className="gst-sc-wait" />}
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
							{covers.length === 1 && sel.length === 1 && (
								<Btn variant="primary" tone="accent" className="sm" disabled={s.applying} onClick={() => void s.applySavedCover(covers[0])}>
									Apply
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
				<div className="gst-saved" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${sizeCell(s.slot, 'M') + 40}px, 1fr))` }}>
					{list.map((sv) => (
						<SavedCard key={sv.id} sv={sv} />
					))}
				</div>
			)}
		</div>
	);
}
