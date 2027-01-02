/** Our UI in the theme Steam wears (themeColors.ts, pageBurger.ts). The theme itself is never changed here: what a theme can do is imitated with a style of our own. */
import { keepBelowInfo, bringIntoView, getLibraryDocument, placeRow, releaseRow } from '../../dom';
import { standing, underWindow } from '../../pageBurger';
import { getCurrentAppid } from '../../pageWatcher';
import { steamClass, steamSel } from '../../steamSelectors';
import { bareLinks } from '../../linksSection';
import { roomFor } from '../../menuItems';
import { applyTheme, checkFaint, contrast, readTheme, theme, themed } from '../../themeColors';
import { HOMEBREW_CSS } from '../../homebrewCss';
import { INSTALL_CSS } from '../../installTheme';
import { feedRoom } from '../../ui';
import { painted, pixel, wornWords, type Worn } from '../../steamLook';
import { checkMaskedIcons } from '../../playbarHost';
import { breaks } from '../breaks';
import { register } from '../runner';
import { F, P, S, type Result } from '../types';
import { onGamePage } from './pages';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const css = (c: number[]): string => `rgb(${c.map((n) => Math.round(n)).join(', ')})`;

register({
	id: 'theme.sheets',
	group: 'theme',
	title: 'Our style sheets follow the theme instead of keeping their own greys',
	run: async (): Promise<Result> => {
		const where = 'frontend/themeColors.ts themed';
		const bad: string[] = [];
		// what must change, and what must not
		const is = (rule: string, want: RegExp, what: string): void => void (want.test(themed(`.x{${rule}}`)) || bad.push(what));
		is('background:#1a1a1e', /--gpe-tx.*--gpe-bg/, 'a grey surface keeps its grey');
		is('color:rgba(255,255,255,.55)', /--gpe-ink.*55%/, 'see-through white stays white');
		is('color:#fff', /--gpe-ink/, 'white writing stays white');
		is('background:rgba(20,20,20,.97)', /--gpe-bg.*97%/, 'a nearly solid window keeps its grey');
		is('color:#5fb85a', /#5fb85a/, 'a colour with a meaning is changed');
		is('background:var(--gpe-accent);color:#fff', /--gpe-on-acc/, 'writing on the accent colour ignores the accent');
		is('mask-image:linear-gradient(#000,transparent)', /#000,transparent/, 'a mask is changed');
		is('box-shadow:0 1px 5px rgba(0,0,0,.35)', /rgba\(0,0,0,.35\)/, 'a shadow is changed');
		if (themed('.x{/* keep */color:#fff}') !== '.x{/* keep */color:#fff}') bad.push('"keep" is not kept');
		const doc = getLibraryDocument();
		for (const id of ['gpe-styles', 'gpe-pagemenu-css']) {
			const text = doc.getElementById(id)?.textContent;
			if (text && !text.includes('--gpe-ink')) bad.push(`#${id} was not translated`);
		}
		return bad.length ? F(bad.slice(0, 4).join('; '), where) : P('greys, whites and corners follow, meanings, masks and shadows stay');
	},
});

register({
	id: 'theme.look',
	group: 'theme',
	title: 'Buttons and fields copied from Steam can be read and told apart',
	run: async (): Promise<Result> => {
		const where = 'frontend/steamLook.ts';
		if (!theme?.worn) return F("Steam's button was not read", where);
		const bad: string[] = [];
		const c3 = (s: string): [number, number, number] => pixel(s).slice(0, 3) as [number, number, number];
		const judge = (name: string, worn: Worn, bg: [number, number, number], tx: [number, number, number]): void => {
			const w = wornWords(worn, { bg, tx, accent: theme!.window.accent, onAcc: contrast([255, 255, 255], theme!.window.accent) >= 2.3 ? '#fff' : '#101215' }, { contrast });
			const word = (k: string): string => new RegExp(`(?:^|; )--gpe-${k}: (.*?); --gpe-`).exec(`${w} --gpe-`)?.[1] ?? '';
			for (const [k, what] of [['b', 'button'], ['m', 'main button'], ['f', 'field']]) {
				for (const o of ['', '-o']) {
					const under = painted(word(`${k}${o}-fill`), bg);
					const n = contrast(c3(word(`${k}${o}-ink`)), under);
					if (n < 3) bad.push(`${name}: a ${what}${o ? ' under the mouse' : ''} has a contrast of only ${n.toFixed(1)}`);
				}
			}
			const [b, m] = ['b', 'm'].map((k) => painted(word(`${k}-fill`), bg));
			if (b.every((n, i) => Math.abs(n - m[i]) <= 12)) bad.push(`${name}: the main button looks like every other one`);
		};
		judge('now', theme.worn, theme.window.bg, theme.window.tx);
		// a theme with one kind of button, in a colour, and grey writing on a grey field
		const odd = structuredClone(theme.worn);
		for (const k of ['b', 'm'] as const) for (const o of ['rest', 'over'] as const) Object.assign(odd[k][o], { fill: 'linear-gradient(rgb(246, 185, 159), rgb(246, 185, 159))', ink: 'rgb(250, 220, 210)' });
		for (const o of ['rest', 'over'] as const) Object.assign(odd.f[o], { fill: 'linear-gradient(rgb(120, 120, 120), rgb(120, 120, 120))', ink: 'rgb(140, 140, 140)' });
		judge('one kind of button', odd, [36, 31, 29], [235, 224, 221]);
		// a theme that colours the app and leaves Steam's buttons and fields as they were
		const left = structuredClone(theme.worn);
		left.menu = null; // Steam's own menu may have that colour, the small ones copy it
		for (const o of ['rest', 'over'] as const) {
			left.b[o].fill = 'linear-gradient(rgb(61, 68, 80), rgb(61, 68, 80))';
			left.m[o].fill = 'linear-gradient(90deg, rgb(71, 191, 255) 0%, rgb(26, 68, 194) 60%) 25% 50% / 330% 100% repeat, linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0))';
			left.f[o].fill = 'linear-gradient(rgba(59, 63, 72, 0.5), rgba(59, 63, 72, 0.5))';
		}
		judge('forgotten buttons', left, [18, 18, 19], [235, 235, 235]);
		if (/61, 68, 80|71, 191, 255|59, 63, 72/.test(wornWords(left, { bg: [18, 18, 19], tx: [235, 235, 235], accent: [242, 38, 38], onAcc: '#fff' }, { contrast }))) bad.push("a theme that forgot Steam's buttons leaves ours in Steam's blue-grey");
		if (!/!important/.test(themed('.gpe-ck-tab { border-radius: 7px 7px 0 0; }'))) bad.push('a theme that rounds every button also rounds the foot of our tabs');
		// something chosen, on a button that a theme paints with a gradient
		const doc = getLibraryDocument();
		const box = doc.createElement('div');
		box.style.cssText = 'position:fixed;left:-999px;--gpe-b-fill:linear-gradient(#ddd,#eee)';
		box.innerHTML = '<button class="gpe-ck-chip on">x</button>';
		const st = doc.createElement('style');
		st.textContent = themed(`.gpe-ck-chip { look: button; } .gpe-ck-chip.on { look: chosen; ${breaks.chosen ? '--ck: 1; ' : ''}}`);
		doc.head.append(st);
		doc.body.append(box);
		if (doc.defaultView!.getComputedStyle(box.firstElementChild!).backgroundImage !== 'none') bad.push('what is chosen looks like what is not: the gradient of the theme lies over its colour');
		// a theme that gives every button an empty piece: our symbols stay in the middle
		box.className = breaks.stock ? '' : 'gpe-ck';
		box.innerHTML = '<button style="display:grid;place-items:center;width:28px;height:46px;padding:0"><i style="display:block;width:8px;height:14px"></i></button>';
		st.textContent = 'button::before{content:"";display:block}';
		const [b, i] = [box.firstElementChild!, box.querySelector('i')!].map((e) => e.getBoundingClientRect());
		if (Math.abs(b.top + b.height / 2 - i.top - i.height / 2) > 1.5) bad.push('a theme that adds a piece to every button pushes our symbols out of the middle');
		st.remove();
		box.remove();
		return bad.length ? F(bad.slice(0, 4).join('; '), where) : P('readable at rest and under the mouse, the main button stands out');
	},
});

register({
	id: 'theme.read',
	group: 'theme',
	title: 'The colours of the theme are read, and our writing is readable in them',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const where = 'frontend/themeColors.ts readTheme';
		if (!doc.getElementById('gpe-theme') || !theme) return F('the theme was not read', where);
		const bad: string[] = [];
		for (const [name, l] of [['windows', theme.window], ['the game page', theme.page]] as const) {
			const c = contrast(l.tx, l.bg);
			if (c < 7) bad.push(`${name}: writing ${css(l.tx)} on ${css(l.bg)} has a contrast of only ${c.toFixed(1)}`);
		}
		// a light theme with a green main button, for a moment and out of sight: it must be seen
		const st = doc.createElement('style');
		st.textContent = '[data-gpe-probe] .DialogContent{background:rgb(250,250,250)!important}[data-gpe-probe] *{color:rgb(20,20,20)!important}[data-gpe-probe] .Primary{background:rgb(0,140,60)!important}';
		doc.head.appendChild(st);
		let seen;
		try {
			seen = readTheme(doc);
		} finally {
			st.remove();
			applyTheme(doc);
		}
		if (css(seen.window.bg) !== 'rgb(250, 250, 250)') bad.push(`a light dialog is read as ${css(seen.window.bg)}`);
		const direct = getComputedStyle(doc.documentElement).getPropertyValue('--minimal_dark_color').trim();
		if (!direct && css(seen.window.accent) !== 'rgb(0, 140, 60)') bad.push(`a green main button is read as ${css(seen.window.accent)}`);
		if (doc.querySelector('[data-gpe-probe]')) bad.push('the hidden dialog was left behind');
		return bad.length ? F(bad.join('; '), where) : P(`background ${css(theme.window.bg)}, accent ${css(theme.window.accent)} (from ${theme.window.from}), page ${theme.light ? 'light' : 'dark'}`);
	},
});

register({
	id: 'theme.button',
	group: 'theme',
	title: 'The page menu\u2019s button can be seen and pressed also when a theme hides the tab row, the play bar\u2019s buttons, or makes the row only as wide as its links',
	limitMs: 50_000,
	run: async (c): Promise<Result> => {
		if (!(await onGamePage(c))) return S('no game page could be opened');
		const doc = getLibraryDocument();
		const seen = (): HTMLElement | undefined => [...doc.querySelectorAll<HTMLElement>('[data-gpe-burger]')].find((b) => standing(b) === 'ok');
		const app = getCurrentAppid();
		const h = (globalThis as any).MainWindowBrowserManager?.m_history;
		const open = async (): Promise<HTMLElement | undefined> => {
			h.push('/library/collections');
			await wait(500);
			h.push(`/library/app/${app}`);
			await wait(1900);
			for (let i = 0; i < 22 && !seen(); i++) await wait(150);
			return seen();
		};
		const row = steamSel('links', 'LinksSectionBody');
		const bar = steamSel('playbar', 'AppButtonsContainer');
		const main = steamSel('appMain', 'AppDetailsMain');
		const st = doc.head.appendChild(doc.createElement('style'));
		const said: string[] = [];
		// started from Run Diagnostics, its window lies over the page, and under a window the button rightly stays where it is (two users' reports): look through it
		const through = doc.head.appendChild(doc.createElement('style'));
		through.textContent = '[data-gpe-diag], [data-gpe-diag] * { pointer-events: none !important; }';
		try {
			for (const [what, css, want] of [
				['the row hidden', `${row} { display: none !important; }`, 'inline'],
				['the play bar cut off too', `${row} { display: none !important; } ${bar} { width: 0 !important; min-width: 0 !important; overflow: hidden !important; flex: none !important; padding: 0 !important; }`, 'free'],
				['a short row without links', `${main} ${row} { width: fit-content !important; min-width: 300px; max-width: 300px !important; margin-right: auto !important; } ${main} ${row} :is(a, [role=link], [role=button]):not(.gpe-burger) { visibility: hidden !important; }`, 'inline'],
				['a row as wide as its links', `${main} ${row}:not(${steamSel('columns', 'ColumnContainer')} *) { width: fit-content !important; }`, ''],
				['the row below the edge of a small window', `${main} { padding-top: 1600px !important; }`, ''],
			] as const) {
				st.textContent = css;
				const b = await open();
				if (!b) {
					// two users' reports said only "no button": what is there, and what lies over it
					const all = [...doc.querySelectorAll<HTMLElement>('[data-gpe-burger]')].map((e) => {
						const r = e.getBoundingClientRect();
						const over = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
						return `${e.className.replace('gpe-burger', '').trim() || 'row'} ${standing(e)} at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}${over && !e.contains(over) ? ` under <${over.tagName.toLowerCase()} class="${String(over.getAttribute('class') ?? '').slice(0, 60)}">` : ''}`;
					});
					return F(`${what}: no button that can be pressed`, 'frontend/pageBurger.ts', { buttons: all, page: String(h?.location?.pathname ?? '').replace(/\d+/, getCurrentAppid() === app ? 'same game' : 'another game'), play_bars: doc.querySelectorAll(bar).length, window_over: underWindow(doc) });
				}
				if (want && !b.classList.contains(want)) return F(`${what}: the button is not where it should be (${b.className})`, 'frontend/pageBurger.ts ensureInline');
				if (what.includes('edge') && !b.parentElement?.matches(row)) return F(`${what}: the button left the row (${b.className})`, 'frontend/pageBurger.ts shownPart');
				if (!want && b.parentElement?.matches(row)) {
					const right = Math.max(0, ...[...b.parentElement.querySelectorAll('a, [role=link]')].map((x) => x.getBoundingClientRect().right));
					if (right > b.getBoundingClientRect().left + 9) return F(`${what}: the button lies on the last link`, 'frontend/pageBurger.ts makeRoom');
				}
				said.push(what);
			}
			// a window over the page: the button stays in its row, and no other one appears
			st.textContent = '';
			const over = doc.body.appendChild(doc.createElement('div'));
			over.style.cssText = 'position:fixed;inset:0;z-index:99999;opacity:0';
			try {
				h.push('/library/collections');
				await wait(500);
				h.push(`/library/app/${app}`);
				await wait(4200);
				const all = [...doc.querySelectorAll('[data-gpe-burger]')];
				if (all.some((b) => !b.parentElement?.matches(row))) return F(`a window over the page: ${all.length} buttons, not only the one in the row`, 'frontend/pageBurger.ts underWindow');
			} finally {
			through.remove();
				over.remove();
			}
			said.push('a window over the page');
		} finally {
			st.remove();
			await open();
		}
		return P(`there with ${said.join(', ')}`);
	},
});

register({
	id: 'theme.row',
	group: 'theme',
	title: 'The page menu stands above the columns, over the full width, also when a theme makes the page a grid',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const page = doc.createElement('div');
		page.style.cssText = 'position:fixed;left:-3000px;top:0;width:900px;display:grid;grid-template-columns:200px 1fr 1fr;visibility:hidden';
		const col = doc.createElement('div');
		col.className = steamSel('columns', 'ColumnContainer').match(/\.([\w-]+)/)?.[1] ?? '';
		col.style.cssText = 'display:contents;order:60';
		col.innerHTML = '<p style="order:10;height:40px;margin:0">news</p><p style="order:20;height:40px;margin:0">links</p>';
		const row = doc.createElement('div');
		row.style.cssText = 'order:60;grid-column:2 / span 1;height:30px';
		page.append(row, col);
		doc.body.appendChild(page);
		try {
			placeRow(row);
			const r = row.getBoundingClientRect();
			const news = col.firstElementChild!.getBoundingClientRect();
			if (r.top >= news.top) return F('it stands behind the news', 'frontend/dom.ts placeRow');
			// as a theme does it: from a style sheet, not on the element
			page.style.gridTemplateColumns = '';
			page.className = 'gpe-diag-rows';
			const st = page.appendChild(doc.createElement('style'));
			st.textContent = '.gpe-diag-rows { grid-template: "top" "cols" / 1fr; }';
			col.style.cssText = 'grid-area:cols;height:80px';
			row.style.cssText = 'height:30px';
			placeRow(row);
			if (!breaks.row && !/gpe-menu/.test(page.getAttribute('style') ?? '')) return F('a grid with named rows is not recognised', 'frontend/dom.ts placeRow');
			if (row.getBoundingClientRect().top >= col.getBoundingClientRect().top) return F('in a grid with named rows it stands behind the news', 'frontend/dom.ts placeRow');
			releaseRow(row, page);
			if (/gpe-menu/.test(page.getAttribute('style') ?? '')) return F('our row stays on Steam\u2019s page after the menu has closed', 'frontend/dom.ts releaseRow');
			placeRow(row);
			return r.width > 890 ? P('above the news, full width') : F(`it is ${Math.round(r.width)} of 900 px wide`, 'frontend/dom.ts placeRow');
		} finally {
			page.remove();
		}
	},
});

register({
	id: 'theme.feed',
	group: 'theme',
	title: 'Our News carries the classes of Steam\u2019s own Activity, so themes treat both alike',
	run: async (): Promise<Result> => {
		const news = getLibraryDocument().querySelector('[data-gpe-feed]');
		if (!news) return S('no page with our News is open');
		const has = (g: Element | null, name: string): boolean => !!g?.matches(steamSel('feed', name));
		return has(news, 'ActivityFeedContainer') && news.querySelector(steamSel('feed', 'InnerContainer')) ? P('both classes are there') : F('Steam\u2019s Activity classes are missing', 'frontend/ui.tsx CopiedSection, steamSelectors.ts feed');
	},
});

register({
	id: 'theme.float',
	group: 'theme',
	title: 'A section title that a theme lets float never lies on the first news',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const body = doc.querySelector<HTMLElement>(`[data-gpe-feed] ${steamSel('feed', 'InnerContainer')}`);
		const head = body?.parentElement?.previousElementSibling as HTMLElement | null | undefined;
		if (!body || !head) return S('no page with our News is open');
		const st = doc.head.appendChild(doc.createElement('style'));
		st.textContent = 'html body ' + '[data-gpe-probe]'.repeat(6) + ' { position: absolute !important; height: 56px !important; }';
		try {
			head.setAttribute('data-gpe-probe', '');
			feedRoom(body);
			const first = body.firstElementChild?.getBoundingClientRect().top ?? 0;
			const end = head.getBoundingClientRect().bottom;
			return first >= end - 9 ? P('the first news starts below the title') : F(`the title lies ${Math.round(end - first)} px over the first news`, 'frontend/ui.tsx feedRoom');
		} finally {
			st.remove();
			head.removeAttribute('data-gpe-probe');
			feedRoom(body);
		}
	},
});

/** Break: `ownfont` (Steam's font whatever the theme says). */
register({
	id: 'theme.inherit',
	group: 'theme',
	title: 'Every window of ours takes font, corner, button, field and scroll bar from the theme',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const view = doc.defaultView!;
		const st = doc.head.appendChild(doc.createElement('style'));
		const box = doc.createElement('div');
		box.style.cssText = 'position:fixed;left:-4000px;top:0;visibility:hidden';
		// a theme that gives each thing of Steam's a look of its own: who takes the wrong one is told apart
		st.textContent = `* { transition: none !important; animation: none !important; } .DialogBodyText { font-family: Georgia !important; } .DialogHeader { font-family: Impact !important; }
.DialogButton.DialogButton { font-family: Verdana !important; border-radius: 14px !important; } .DialogInput.DialogInput { font-family: Tahoma !important; border-radius: 5px !important; } .ModalPosition { border-radius: 9px !important; } ${themed(HOMEBREW_CSS)} ${themed(INSTALL_CSS)}`;
		box.innerHTML = `<div class="gpe-sw" style="position:static"><div class="gs" data-w><h2>x</h2><p>x</p><button class="gs-btn">x</button><button class="gs-btn pri">x</button><input class="gs-inp"></div></div>
<div class="hb-host" style="position:static"><div class="hb-w" data-w><h1>x</h1><p>x</p><button class="hb-b">x</button><button class="hb-chip">x</button><button class="hb-b pri">x</button><label class="hb-find"><input></label><div class="hb-list"></div><div class="hb-db"></div></div></div>
<div class="gi gk" style="--gi-font:var(--gpe-font)" data-w><h1>x</h1><p>x<b>x</b></p><button class="gi-b">x</button><button class="gi-b pri">x</button><div class="gi-body"></div></div>
<div class="gpe-signin" data-w><div class="gpe-signin-title"><b>x</b></div><button class="gpe-btn">x</button><input class="gpe-signin-paste"></div>`;
		doc.body.appendChild(box);
		const bad: string[] = [];
		try {
			applyTheme(doc);
			const on = (e: Element) => view.getComputedStyle(e);
			const font = (e: Element) => on(e).fontFamily.split(',')[0].replace(/"/g, '');
			const say = (e: Element, what: string, is: string, want: string): void => void (is !== want && bad.push(`.${e.className || e.parentElement!.className} ${e.tagName.toLowerCase()}: ${what} ${is}, not ${want}`));
			for (const e of box.querySelectorAll('[data-w]')) say(e, 'corner', on(e).borderTopLeftRadius, '9px');
			for (const e of box.querySelectorAll('h1, h2, .gpe-signin-title b')) say(e, 'font', font(e), 'Impact');
			for (const e of box.querySelectorAll('.gs-btn, .hb-b, .hb-chip, .gi-b, .gpe-btn')) (say(e, 'corner', on(e).borderTopLeftRadius, '14px'), !e.closest('.gs') && say(e, 'font', font(e), 'Verdana'));
			for (const e of box.querySelectorAll('.gs-inp, .hb-find, .gpe-signin-paste')) say(e, 'corner', on(e).borderTopLeftRadius, '5px');
			for (const e of box.querySelectorAll('.hb-w > p, .gs > p, .gi > p, p > b')) say(e, 'font', font(e), 'Georgia');
			for (const e of box.querySelectorAll('.hb-list, .hb-db, .gi-body')) say(e, 'scroll bar', `${on(e).scrollbarWidth} ${on(e).scrollbarColor}`, 'auto auto');
			const ink = on(box.querySelector('.gpe-signin')!).color;
			if (theme && contrast(pixel(ink).slice(0, 3) as [number, number, number], theme.window.bg) < 4.5) bad.push(`the writing of the login window can hardly be read (${ink})`);
		} finally {
			box.remove();
			st.remove();
			applyTheme(doc);
		}
		return bad.length ? F(`${bad.length} not from the theme: ${bad.slice(0, 5).join('; ')}`, 'frontend/steamLook.ts wornLook, themeColors.ts words', { bad }) : P('4 windows wear a made-up theme');
	},
});

register({
	id: 'theme.hidden',
	group: 'theme',
	title: 'Play bar values that ours replace stay hidden in a theme that lays the bar out itself',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const bar = doc.querySelector(steamSel('playbar', 'AppButtonsContainer'))?.parentElement;
		if (!bar) return S('no game page is open');
		const st = doc.head.appendChild(doc.createElement('style'));
		st.textContent = '.gpe-probe-a.gpe-probe-b.gpe-probe-c { display: flex !important; }';
		const e = bar.appendChild(doc.createElement('div'));
		e.className = 'gpe-probe-a gpe-probe-b gpe-probe-c';
		e.setAttribute('data-gpe-pb-hide', '');
		try {
			return getComputedStyle(e).display === 'none' ? P('hidden') : F('Steam\u2019s own value shows next to ours', 'frontend/playbarHost.ts HIDE');
		} finally {
			e.remove();
			st.remove();
		}
	},
});

register({
	id: 'theme.page',
	group: 'theme',
	title: 'Our rows stand where Steam\u2019s stand: under Game Info, evenly spaced buttons, a dressed Links box, and scrolling never moves the frame',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const view = doc.defaultView;
		const row = doc.querySelector<HTMLElement>('[data-gpe-links]');
		const col = row?.parentElement?.querySelector(`:scope > ${steamSel('columns', 'ColumnContainer')}`);
		if (!view || !row || !col) return S('no non-Steam game page is open');
		const bad: string[] = [];
		const info = doc.createElement('div');
		info.className = steamClass('gameInfoOuter', 'AppGameInfoContainer');
		info.style.height = '0';
		try {
			col.parentElement!.insertBefore(info, col);
			await new Promise((r) => setTimeout(r, 30));
			if (!(info.compareDocumentPosition(row) & 4)) bad.push('the links row stays above Game Info');
		} finally {
			info.remove();
		}
		// the second game: Steam keeps the page's element, swaps the columns, then puts Game Info before the new ones
		const page = doc.createElement('div');
		const [ours, old, now, info2] = [0, 1, 2, 3].map(() => doc.createElement('div'));
		ours.setAttribute('data-gpe-order', '0');
		info2.className = info.className;
		page.append(ours, old);
		keepBelowInfo(page);
		old.replaceWith(now);
		page.insertBefore(info2, now);
		await new Promise((r) => setTimeout(r, 30));
		if (Array.from(page.children).indexOf(ours) !== 1) bad.push('the links row stays above Game Info on the second game');
		const boxes = ['[data-gpe-collapse-all]', '[data-gpe-info]', steamSel('playbar', 'FavoriteButton')].map((s) => Array.from(doc.querySelectorAll(`${steamSel('playbar', 'AppButtonsContainer')} > ${s}`)).map((e) => e.getBoundingClientRect()).find((r) => r.width > 0));
		if (doc.documentElement.hasAttribute('data-gpe-tidy') && boxes.every(Boolean)) {
			const [f, i, h] = boxes as DOMRect[];
			const [a, b] = [i.left - f.right, h.left - i.right];
			// further apart: another button stands between them (Zehn puts the star last)
			if (b <= 24 && Math.abs(a - b) > 2) bad.push(`the fold button is ${Math.round(a)} px from its neighbour, the others ${Math.round(b)}`);
		}
		const grid = doc.querySelector<HTMLElement>('.gpe-grid');
		if (grid && bareLinks(grid) && !grid.dataset.dress) bad.push('the Links box is bare words in this theme');
		const word = grid?.dataset.dress === 'full' ? grid.querySelector<HTMLElement>('.gpe-cell > div > div > span') : null;
		if (word && word.ownerDocument.defaultView!.getComputedStyle(word).color !== word.ownerDocument.defaultView!.getComputedStyle(word.parentElement!).color) bad.push("the links look like buttons but do not have the buttons' text colour");
		const t = doc.createElement('div');
		t.style.cssText = 'position:fixed;left:0;top:0;width:40px;height:100px;overflow:hidden;opacity:0;pointer-events:none';
		t.innerHTML = '<div style="height:110px;overflow-y:auto"><div style="height:400px"></div><p style="height:20px;margin:0"></p><div style="height:400px"></div></div>';
		doc.body.appendChild(t);
		try {
			bringIntoView(t.querySelector('p'), 'nearest', false, { top: 0, bottom: 0 });
			if (t.scrollTop) bad.push('scrolling to a part moves the frame around the page too');
			if (!t.firstElementChild!.scrollTop) bad.push('scrolling to a part does nothing');
		} finally {
			t.remove();
		}
		const m = doc.createElement('div');
		m.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;padding:6px;border:2px solid;margin:0;box-sizing:content-box';
		m.innerHTML = '<div style="width:100px;height:50px;margin:0;padding:0;border:0"></div>';
		doc.body.appendChild(m);
		const room = roomFor(m.firstElementChild as HTMLElement);
		m.remove();
		if (Math.abs(room.w - 116) > 1 || Math.abs(room.h - 66) > 1) bad.push('Steam\u2019s top menus with entries of ours open too small in a theme with a frame');
		return bad.length ? F(bad.join('; '), 'frontend/dom.ts keepBelowInfo and bringIntoView, pageButtons.ts heartGaps, linksSection.tsx dressLinks, menuItems.ts roomFor') : P('order, gaps, Links box, scrolling and top menus are right');
	},
});

register({
	id: 'theme.dim',
	group: 'theme',
	title: 'Links a theme writes too dim are made readable, and the play bar\u2019s symbols are looked at again after another theme',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const root = doc.documentElement;
		const link = doc.querySelector<HTMLElement>(`.gpe-host ${steamSel('links', 'Text')}`);
		const icon = doc.querySelector(`${steamSel('playbar', 'GameStat')}:not([data-gpe-pb]) ${steamSel('playbar', 'GameStatIcon')} > svg`);
		const sheet = doc.getElementById('gpe-theme');
		if (!link || !icon || !sheet) return S('no game page with links and a play bar is open');
		const cell = link.parentElement!;
		const bad: string[] = [];
		const wasFaint = root.getAttribute('data-gpe-faint');
		const [r, g, b] = readTheme(doc).page.bg.map((n) => Math.round(n < 128 ? n + 14 : n - 14));
		const st = doc.createElement('style');
		st.textContent = `html body ${'[data-gpe-dim]'.repeat(6)} { color: rgb(${r}, ${g}, ${b}) !important; transition: none !important; } html body ${'[data-gpe-mask]'.repeat(6)} { background-color: rgb(9, 200, 9) !important; mask-image: linear-gradient(#000, #000) !important; }`;
		const text = sheet.textContent;
		const ink = root.style.getPropertyValue('--gpe-pb-ink');
		const masked = root.getAttribute('data-gpe-pbmask');
		try {
			doc.head.appendChild(st);
			root.removeAttribute('data-gpe-faint');
			link.setAttribute('data-gpe-dim', '');
			checkFaint(doc);
			if (!root.hasAttribute('data-gpe-faint')) bad.push('links in nearly the colour of the page stay that way');
			// a theme that makes lilac buttons of them, with black writing
			root.removeAttribute('data-gpe-faint');
			link.removeAttribute('data-gpe-dim');
			st.textContent += ` html body ${'[data-gpe-lilac]'.repeat(6)} { background: rgb(170, 160, 245) !important; color: rgb(0, 0, 0) !important; transition: none !important; } html body ${'[data-gpe-lilac]'.repeat(2)} > * { color: rgba(255, 255, 255, 0.5); transition: none !important; }`;
			cell.setAttribute('data-gpe-lilac', '');
			checkFaint(doc);
			const on = doc.defaultView!.getComputedStyle(link).color;
			if (on !== 'rgb(0, 0, 0)') bad.push(`links on a theme's light buttons are written in ${on}`);
			checkMaskedIcons(doc);
			root.style.removeProperty('--gpe-pb-ink');
			icon.setAttribute('data-gpe-mask', '');
			sheet.textContent = `${text} /* another theme */`;
			checkMaskedIcons(doc);
			if (root.style.getPropertyValue('--gpe-pb-ink') !== 'rgb(9, 200, 9)') bad.push('another theme with masked symbols is not noticed');
		} finally {
			st.remove();
			link.removeAttribute('data-gpe-dim');
			icon.removeAttribute('data-gpe-mask');
			sheet.textContent = text;
			checkMaskedIcons(doc);
			root.style.setProperty('--gpe-pb-ink', ink);
			if (masked === null) root.removeAttribute('data-gpe-pbmask');
			else root.setAttribute('data-gpe-pbmask', masked);
			cell.removeAttribute('data-gpe-lilac');
			if (wasFaint === null) root.removeAttribute('data-gpe-faint');
			else root.setAttribute('data-gpe-faint', wasFaint);
		}
		return bad.length ? F(bad.join('; '), 'frontend/themeColors.ts checkFaint, playbarHost.ts checkMaskedIcons') : P('dim links become readable, a new theme is looked at again');
	},
});

register({
	id: 'theme.ground',
	group: 'theme',
	title: 'A theme that colours the page and leaves Steam\u2019s dialogs grey is read from the page',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const page = doc.querySelector<HTMLElement>(steamSel('appMain', 'AppDetailsMain'));
		if (!page) return S('no game page is open');
		// in place of a theme: a plain Steam dialog and a green page, for the time of one reading. The theme that is on may colour the boxes: they are cleared
		const st = doc.createElement('style');
		st.textContent = 'html body ' + '[data-gpe-probe]'.repeat(6) + ' * { background: rgb(37, 40, 46) !important; } html body ' + '[data-gpe-green]'.repeat(6) + ' * { background: none !important; transition: none !important; }';
		page.setAttribute('data-gpe-green', '');
		const was = page.getAttribute('style');
		doc.head.appendChild(st);
		page.style.setProperty('background', 'rgb(62, 90, 55)', 'important');
		try {
			const bg = readTheme(doc).page.bg.map(Math.round);
			const green = (c: number[]): boolean => c[1] - c[0] > 12 && c[1] - c[2] > 12;
			if (!green(bg)) return F(`a green page gave ${bg.join(', ')}`, 'frontend/themeColors.ts pageGround');
			// and with buttons of that colour too (OldSteam): then our windows wear it as well
			st.textContent += ' html body ' + '[data-gpe-probe]'.repeat(6) + ' .Secondary { background: rgb(' + bg.map((n) => n + 8).join(', ') + ') !important; }';
			const win = readTheme(doc).window.bg.map(Math.round);
			return green(win) ? P(`a green page gives a green menu (${bg.join(', ')}), with green buttons green windows too`) : F(`a green page with green buttons (${bg.join(', ')}) gave windows of ${win.join(', ')}`, 'frontend/themeColors.ts readTheme, dressed');
		} finally {
			st.remove();
			page.removeAttribute('data-gpe-green');
			if (was === null) page.removeAttribute('style');
			else page.setAttribute('style', was);
			readTheme(doc);
		}
	},
});
