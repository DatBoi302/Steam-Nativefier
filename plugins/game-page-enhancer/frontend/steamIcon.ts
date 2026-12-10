import { refreshSteamIcon } from './appOverviewRefresh';
import { asJson } from './bridge';
import { getLibraryDocument } from './dom';
import { forgetIcon } from './libraryList';
import { resolveSteamId3 } from './steamUser';

/**
 * Custom icons for real Steam games (backend/steamicon.lua does the files: it backs every one up first). Here: the chosen picture is
 * redrawn as the JPEG Steam's cache expects (plus a PNG for the grid folder), and the library is told to load it again.
 */

const SIZE = 64; // Steam draws these at 32 px at most; twice that stays sharp on scaled displays

function loadImage(doc: Document, src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = doc.createElement('img');
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('not a picture'));
		img.src = src;
	});
}

async function bothFormats(src: string): Promise<{ jpg: string; png: string }> {
	const doc = getLibraryDocument();
	const img = await loadImage(doc, src);
	const draw = (type: 'image/png' | 'image/jpeg') => {
		const c = doc.createElement('canvas');
		c.width = c.height = SIZE;
		const g = c.getContext('2d')!;
		if (type === 'image/jpeg') {
			g.fillStyle = '#1b2028'; // JPEG has no transparency: the library list's dark instead of black
			g.fillRect(0, 0, SIZE, SIZE);
		}
		const w = img.naturalWidth || SIZE;
		const h = img.naturalHeight || SIZE;
		const k = Math.min(SIZE / w, SIZE / h);
		g.drawImage(img, (SIZE - w * k) / 2, (SIZE - h * k) / 2, w * k, h * k);
		return c.toDataURL(type, 0.95).replace(/^data:[^,]*,/, '');
	};
	return { jpg: draw('image/jpeg'), png: draw('image/png') };
}

export async function setSteamIcon(appid: number, dataUrl: string): Promise<{ ok: boolean; error?: string }> {
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return { ok: false, error: 'Could not find your Steam account.' };
		const { jpg, png } = await bothFormats(dataUrl);
		const hash = String((window as any).appStore?.GetAppOverviewByAppID?.(appid)?.icon_hash ?? '');
		const r = asJson<{ ok: boolean; error?: string }>(await backend.steam_icon_set(id3, appid, jpg, png, hash));
		if (r.ok) {
			forgetIcon(appid);
			refreshSteamIcon(appid);
		}
		return r;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not set the Steam icon: ' + String(e));
		return { ok: false, error: String(e) };
	}
}

export async function resetSteamIcon(appid: number): Promise<{ ok: boolean; error?: string }> {
	try {
		const r = asJson<{ ok: boolean; error?: string }>(await backend.steam_icon_reset(appid));
		if (r.ok) {
			forgetIcon(appid);
			refreshSteamIcon(appid);
		}
		return r;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not restore the Steam icon: ' + String(e));
		return { ok: false, error: String(e) };
	}
}

export async function steamIconChanged(appid: number): Promise<boolean> {
	try {
		return asJson<{ ok: boolean; changed?: boolean }>(await backend.steam_icon_state(appid)).changed === true;
	} catch {
		return false;
	}
}

// debugging aid (CDP): `await __gpeSteamIcon.changed(appid)`, `.set(appid, dataUrl)`, `.reset(appid)` (both write the game's real icon files)
(globalThis as any).__gpeSteamIcon = { changed: steamIconChanged, set: setSteamIcon, reset: resetSteamIcon };
