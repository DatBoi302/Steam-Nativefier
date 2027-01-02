/** Store overlays (overlays.ts, overlayArt.ts, overlayPicker.tsx). Tried with settings that are never stored; no picture file is touched. */
import { getLibraryDocument } from '../../dom';
import { draw, drawPic, LOOKS, logoPath, type Slot, SLOT_KEYS, CONSOLE_KEYS, STORE_KEYS as STORE_ONLY } from '../../overlayArt';
import { closeOverlayPicker, openOverlayPicker } from '../../overlayPicker';
import { PICS } from '../../overlayPics';
import { overlayRows } from '../../artPage';
import { breaks } from '../breaks';
import { resetRow, rowChanged } from '../../settingsModel';
import { cut, giveWay, isReflection, overlays, readAddress, readOverlays, remeasure, spent, tryOverlays } from '../../overlays';
import { goQuietly } from '../../pageWatcher';
import { steamSel } from '../../steamSelectors';
import { register } from '../runner';
import { type Ctx, F, P, S, W, type Result } from '../types';

const STORE_KEYS = [...STORE_ONLY, ...CONSOLE_KEYS];
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const G = globalThis as any;
const HINT = 'frontend/overlays.ts arrived / show; frontend/overlayArt.ts draw';

register({
	id: 'ovl.looks',
	group: 'overlays',
	title: 'Every store has every look',
	limitMs: 20_000,
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const bad: string[] = [];
		let n = 0;
		const drawn = async (img: string): Promise<boolean> => {
			const i = doc.createElement('img');
			i.src = img;
			return i.decode().then(() => i.naturalWidth > 0, () => false);
		};
		for (const k of STORE_KEYS) if (logoPath(k).length < 20) bad.push(`${k} has no logo`);
		await Promise.all(
			STORE_KEYS.flatMap((k) =>
				LOOKS.flatMap(([l]) =>
					SLOT_KEYS.map(async (s) => {
						n++;
						if (!(await drawn(draw(k, l, s, 'm', 'left').img))) bad.push(`${k} ${l} ${s} does not draw`);
					}),
				),
			),
		);
		for (const p of PICS) if (!drawPic(p.id, p.slot) || !(await drawn(p.img))) bad.push(`the picture ${p.id} does not draw`);
		// addresses as Steam writes them
		const at = (u: string): string => {
			const a = readAddress('https://steamloopback.host' + u);
			return a ? `${a.appid} ${a.slot}` : '-';
		};
		for (const [u, want] of [['/customimages/3504750108p.png?v=1', '3504750108 cover'], ['/customimages/3504750108.jpg', '3504750108 wide'], ['/customimages/3504750108_hero.png?v=1', '3504750108 hero'], ['/customimages/3504750108_logo.png', '-'], ['/assets/620/abc/library_600x900.jpg?t=1', '620 cover'], ['/assets/620/library_hero.jpg', '620 hero'], ['/clientassets/libraryhero/620/a5/library_hero.jpg', '620 hero'], ['/clientassets/libraryheroblur/620/a5/library_hero_blur.jpg', '-'], ['/assets/620/library_hero_blur.jpg', '-'], ['/assets/620/header.jpg', '620 wide']])
			if (at(u) !== want) bad.push(`${u} is read as ${at(u)}`);
		// damaged or foreign settings give the defaults, never an error
		const odd = readOverlays('{"on":1,"look":"x","slots":null,"games":{"5":{"s":"nope"},"6":{"s":"none"},"a":7}}');
		if (odd.on || odd.look !== 'corner' || !odd.slots.icon || Object.keys(odd.games).join() !== '6' || readOverlays('{').size !== 'm') bad.push('damaged settings are not put right');
		// the user's own picture: a mark drawn at the bottom right of a cover stays there
		const c = doc.createElement('canvas');
		c.width = 600;
		c.height = 900;
		c.getContext('2d')!.fillRect(480, 840, 120, 60);
		const own = await cut('x.png', c.toDataURL());
		if (own?.slot !== 'cover' || !/^right:0%;bottom:0%;width:20%/.test(own.mark.css)) bad.push(`an own picture lands at ${own?.mark.css}`);
		return bad.length ? F(bad.slice(0, 5).join('; '), HINT) : P(`${STORE_KEYS.length} stores and consoles, ${n} marks and ${PICS.length} pictures draw`);
	},
});

type Seen = { slot: Slot; img: HTMLImageElement; mark: HTMLElement | null };
/** The pictures in view that should carry a mark. */
function inView(): Seen[] {
	const doc = getLibraryDocument();
	const out: Seen[] = [];
	for (const img of Array.from(doc.images)) {
		const a = readAddress(img.src);
		const r = img.getBoundingClientRect();
		if (!a || !img.complete || !img.naturalWidth || r.width < 60 || r.bottom < 0 || r.top > doc.defaultView!.innerHeight || img.closest('[data-gpe-layer]')) continue;
		out.push({ slot: a.slot, img, mark: img.parentElement!.querySelector<HTMLElement>(':scope > .gpe-ov') });
	}
	return out;
}

register({
	id: 'ovl.marks',
	group: 'overlays',
	title: 'Marks on the library’s pictures',
	limitMs: 40_000,
	run: async (c: Ctx): Promise<Result> => {
		const s = await c.samples();
		const id = s.B ?? s.F ?? (await c.throwaway());
		if (!id) return S('no game to look at');
		const doc = getLibraryDocument();
		const bad: string[] = [];
		const count: Partial<Record<Slot, number>> = {};
		const was = { ...spent };
		const look = (where: string): void => {
			let reflections = 0;
			for (const { slot, img, mark } of inView()) {
				if (slot === 'wide' && isReflection(img)) {
					reflections++;
					if (mark) bad.push('the reflection under Recent Games has a mark');
					continue;
				}
				if (!mark) {
					bad.push(`${where}: a ${slot} has no mark`);
					continue;
				}
				count[slot] = (count[slot] ?? 0) + 1;
				const m = mark.getBoundingClientRect();
				const p = img.getBoundingClientRect();
				if (m.width < 8 || m.height < 4) bad.push(`${where}: the mark on a ${slot} is ${Math.round(m.width)} x ${Math.round(m.height)}`);
				if (slot !== 'hero' && (m.left < p.left - 12 || m.right > p.right + 12 || m.top < p.top - 12)) bad.push(`${where}: the mark on a ${slot} hangs outside`);
				if (doc.defaultView!.getComputedStyle(mark).pointerEvents !== 'none') bad.push('a mark takes the click meant for the game');
			}
			void reflections;
		};
		try {
			const games = Object.fromEntries((G.appStore?.allApps ?? []).map((a: any) => [String(a.appid >>> 0), { s: 'gog' }]));
			// set first, then a page is opened: its marks can only come from the pictures' own arrival
			tryOverlays({ on: true, sty: false, games });
			goQuietly('/library/app/' + id);
			for (let i = 0; i < 30 && !inView().some((x) => x.slot === 'hero'); i++) await wait(200);
			await wait(400);
			look('game page');
			// another picture put into the same box, as Steam does it
			const hero = inView().find((x) => x.slot === 'hero' && x.mark);
			const mark = (): HTMLElement => hero!.img.parentElement!.querySelector<HTMLElement>(':scope > .gpe-ov')!;
			if (hero) {
				const next = hero.img.cloneNode() as HTMLImageElement;
				hero.img.style.display = 'none';
				hero.img.parentElement!.append(next);
				await next.decode().catch(() => undefined);
				await wait(150);
				if (!hero.mark!.isConnected || !(next.compareDocumentPosition(hero.mark!) & 4)) bad.push('a picture that is swapped loses its mark');
				next.remove();
				hero.img.style.display = '';
				// the same picture in a card of a theme's own, under a headline
				const card = doc.body.appendChild(doc.createElement('div'));
				card.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:260px;padding:60px 40px;opacity:0;pointer-events:none';
				const shown = card.appendChild(doc.createElement('div')).appendChild(doc.createElement('img'));
				shown.style.width = '500px';
				shown.src = hero.img.src;
				await shown.decode().catch(() => undefined);
				await wait(150);
				if (card.querySelector('.gpe-ov')) bad.push('a mark lies on the words of a card that shows the header picture');
				card.remove();
				// a theme that puts the play bar's buttons into the corner
				const row = doc.querySelector<HTMLElement>(steamSel('playbar', 'AppButtonsContainer'));
				const at = mark().getBoundingClientRect();
				if (row) {
					const style = row.getAttribute('style');
					const first = () => [...row.children].map((e) => e.getBoundingClientRect()).find((r) => r.width > 0);
					const from = first();
					// moved by what is missing: a box around it may have its own idea of where 0 is
					if (from) row.style.cssText += `;transition:none!important;translate:${at.left - from.left}px ${at.top - from.top}px!important`;
					giveWay(doc);
					const over = first();
					if (!over || Math.abs(over.left - at.left) > 5 || Math.abs(over.top - at.top) > 5) bad.push('the test could not put the buttons under the mark');
					else if (mark().style.visibility !== 'hidden') bad.push('a mark lies on the buttons of the play bar');
					style === null ? row.removeAttribute('style') : row.setAttribute('style', style);
					giveWay(doc);
					if (mark().style.visibility === 'hidden') bad.push('a mark stays away after the buttons have gone');
					// a game with a long name, high up in the list: its row reaches past the edge, unseen
					const entry = doc.querySelector<HTMLElement>(steamSel('gameList', 'GameListEntryContainer'));
					if (entry) {
						const own = entry.getAttribute('style');
						const e = entry.getBoundingClientRect();
						entry.style.cssText += `;width:${at.left + 40 - e.left}px!important;max-width:none!important;translate:0 ${at.top + 10 - e.top}px!important`;
						giveWay(doc);
						if (mark().style.visibility === 'hidden') bad.push('a long name in the list takes the mark away');
						own === null ? entry.removeAttribute('style') : entry.setAttribute('style', own);
						giveWay(doc);
					}
				}
			}
			const icons = doc.querySelectorAll(`${steamSel('gameList', 'GameListEntryContainer')} i.gpe-ov`).length;
			if (icons > 0) count.icon = icons;
			else bad.push('the list’s icons have no mark');
			goQuietly('/library/home');
			for (let i = 0; i < 30 && inView().filter((x) => x.slot === 'cover').length < 4; i++) await wait(200);
			await wait(700);
			look('library home');
			// the same with the reflection hidden, as some themes do: a mark there would lie on the play button
			const twin = [...doc.images].find((i) => readAddress(i.src)?.slot === 'wide' && isReflection(i));
			if (twin) {
				const st = doc.head.appendChild(doc.createElement('style'));
				st.textContent = '[data-gpe-twin].' + [...twin.classList].join('.') + ' { display: none !important; }';
				twin.setAttribute('data-gpe-twin', '');
				try {
					remeasure();
					tryOverlays({ on: true, sty: false, games });
					if (twin.parentElement?.querySelector(':scope > .gpe-ov')) bad.push('a mark lies on the play button of the first recent game');
				} finally {
					st.remove();
					twin.removeAttribute('data-gpe-twin');
					remeasure();
				}
			}
			tryOverlays({ on: false });
			if (doc.querySelector('i.gpe-ov:not(.solo)')) bad.push('switched off, marks stay');
		} finally {
			tryOverlays(null);
		}
		const pics = spent.seen - was.seen;
		const ms = spent.ms - was.ms;
		if (bad.length) return F(`${bad.length} times: ${[...new Set(bad)].slice(0, 4).join('; ')}`, HINT);
		const what = SLOT_KEYS.filter((k) => count[k]).map((k) => `${count[k]} ${{ cover: 'covers', wide: 'wide', hero: 'header', icon: 'icons' }[k]}`).join(', ');
		// measured 0.05 to 0.3 ms per picture with a mark on every one of them; most games have none
		if (pics > 20 && ms / pics > 2) return W(`${what}, but ${pics} pictures took ${Math.round(ms)} ms`, 'frontend/overlays.ts put: something is measured for every picture');
		return P(`${what}; ${pics} pictures cost ${Math.round(ms)} ms, gone when switched off`);
	},
});

register({
	id: 'ovl.picker',
	group: 'overlays',
	title: 'Picking an overlay',
	limitMs: 20_000,
	run: async (c: Ctx): Promise<Result> => {
		const id = (await c.samples()).B ?? (await c.throwaway());
		if (!id) return S('no game to pick for');
		const doc = getLibraryDocument();
		const win = doc.defaultView!;
		const bad: string[] = [];
		const stored = localStorage.getItem('gpe-overlays');
		const at = doc.createElement('button');
		at.style.cssText = 'position:fixed;left:40%;bottom:60px;width:20px;height:20px;opacity:0;pointer-events:none';
		doc.body.appendChild(at);
		try {
			tryOverlays({ on: true, games: {} });
			openOverlayPicker(at, { games: [id] });
			await wait(500);
			const box = doc.querySelector<HTMLElement>('.ovp');
			if (!box) return F('the picker does not open', 'frontend/overlayPicker.tsx');
			const r = box.getBoundingClientRect();
			if (r.left < 0 || r.top < 0 || r.right > win.innerWidth || r.bottom > win.innerHeight) bad.push('it hangs out of the window');
			const press = async (name: string): Promise<void> => {
				const b = [...box.querySelectorAll('button')].find((x) => x.textContent === name);
				if (!b) bad.push(`no “${name}”`);
				b?.click();
				await wait(120);
			};
			await press('Xbox');
			await press('Ribbon');
			const now = overlays().games[String(id)];
			if (now?.s !== 'xbox' || now.l !== 'ribbon') bad.push(`Xbox and Ribbon were picked, it holds ${JSON.stringify(now ?? null)}`);
			if (box.getBoundingClientRect().height !== r.height && box.scrollHeight > box.clientHeight + 1) bad.push(`it changes its size while picking (${Math.round(r.height)} to ${Math.round(box.getBoundingClientRect().height)} px, ${box.scrollHeight} wanted, window ${win.innerHeight})`);
			await press('Automatic');
			await press('As set');
			if (overlays().games[String(id)]) bad.push('back to automatic leaves a rule behind');
			closeOverlayPicker();
			await wait(250);
			if (doc.querySelector('.ovp-host')) bad.push('it stays open');
		} finally {
			closeOverlayPicker();
			tryOverlays(null);
			at.remove();
		}
		if (localStorage.getItem('gpe-overlays') !== stored) bad.push('trying it changed the stored settings');
		return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/overlayPicker.tsx, frontend/overlays.ts setOverlays') : P('store and look are taken over at once, and given back');
	},
});

register({
	id: 'ovl.settings',
	group: 'overlays',
	title: 'The overlay settings write what they show',
	run: (): Result => {
		const bad: string[] = [];
		const stored = localStorage.getItem('gpe-overlays');
		try {
			tryOverlays({ ...readOverlays(null) });
			const rows = overlayRows();
			// as it comes from the factory nothing is "changed"
			for (const r of rows) if (rowChanged(r)) bad.push(`“${r.label}” counts as changed on a new install`);
			for (const r of rows) {
				const b = (r as any).bind;
				const other = typeof b.def === 'boolean' ? !b.def : (r as any).opts.find((x: any) => x.v !== b.def).v;
				if (!breaks.ovlrows) b.set(other, 'ns');
				if (b.get('ns') !== other) bad.push(`“${r.label}” is not taken over`);
			}
			const c = overlays();
			if (!breaks.ovlrows && (c.sty || c.auto || !c.on || SLOT_KEYS.some((s) => c.slots[s]))) bad.push('a setting is stored the wrong way round');
			rows.forEach(resetRow);
			if (JSON.stringify(overlays()) !== JSON.stringify(readOverlays(null))) bad.push('a reset does not bring back the factory settings');
		} finally {
			tryOverlays(null);
		}
		if (localStorage.getItem('gpe-overlays') !== stored) bad.push('trying it changed the stored settings');
		return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/artPage.tsx overlayLines') : P(`${overlayRows().length} settings write, read and reset`);
	},
});
