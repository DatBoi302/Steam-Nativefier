import { ensureStyles, getLibraryDocument } from './dom';
import { nc } from './nativeClasses';

/**
 * Tooltips in Steam's style for everything this plugin injects (link buttons,
 * settings, gear panel...). The browser's plain yellow-ish `title` bubble is
 * replaced: on hover, the nearest `title` inside one of our UI areas is moved
 * to `data-gpe-tip` (so the native bubble never appears) and shown in a small
 * floating box built from Steam's context-menu classes, so it follows the
 * user's skin. Appears after a short delay, flips above the element when
 * there's no room below, and goes away on leave / click / scroll / key press.
 */

const SCOPES = [
	'.gpe-host',
	'.gpe-settings-root',
	'[data-gpe-links]',
	'[data-gpe-news]',
	'[data-gpe-about]',
	'[data-gpe-ach]',
	'.gpe-ach-overlay',
	'.gpe-emu-page-host',
	'[data-gpe-match]',
	'[data-gpe-info]',
	'[data-gpe-emu]',
	'[data-gpe-pb]',
	'[data-gpe-logo-editor]',
	'[data-gpe-hero-editor]',
	'[data-gpe-collapse-all]',
	'[data-gpe-fromstore]',
	'.gpe-chev',
	'[data-clb-links]',
	'.PlayButtonContainer[data-gpe-missing="1"]',
].join(',');

/**
 * Everything the plugin draws carries one of its class prefixes, so a new window or panel is covered without being listed above. What is left
 * out gets the browser's own bubble, and Steam draws that one line high whatever is in it.
 */
const OURS = /(^|\s)(gpe|gs|gst|gm|gi|gk|ga|ep|hb|gw[a-z]?)(-|\s|$)/;
export function isOurs(el: Element): boolean {
	if (el.closest(SCOPES)) return true;
	for (let x: Element | null = el; x && x !== x.ownerDocument.body; x = x.parentElement) if (OURS.test(x.getAttribute('class') ?? '')) return true;
	return false;
}

const flat = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const isCut = (x: Element): boolean => (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 2) && x.clientWidth > 0 && getComputedStyle(x).overflowX !== 'visible';

/** A tooltip never repeats what can be read already: one that says the same as its element only shows while that text is cut off. */
export function worthTelling(el: HTMLElement, text: string): boolean {
	if (!flat(el.innerText).includes(flat(text))) return true;
	return isCut(el) || [...el.querySelectorAll('*')].some((x) => isCut(x) && flat(x.textContent).includes(flat(text)));
}

/** A name that ends in "..." shows itself in full, without a `title` in the code. */
function cutText(el: HTMLElement | null): string {
	if (!el || el.scrollWidth <= el.clientWidth + 1 || !isOurs(el) || /^(INPUT|TEXTAREA)$/.test(el.tagName)) return '';
	return getComputedStyle(el).textOverflow === 'ellipsis' ? (el.innerText ?? '').trim() : '';
}

const DELAY_MS = 380;

const reactTitle = (el: Element): unknown => {
	for (const k in el) if (k.startsWith('__reactProps$')) return (el as any)[k]?.title;
	return undefined;
};
const fromReact = new WeakSet<Element>();
/** The tooltip of an element now. Its `title` is moved away so the browser shows no bubble; React does not know, so a title it has dropped since is dropped here. */
export function tipOf(el: Element): string {
	const title = el.getAttribute('title');
	if (title) {
		el.setAttribute('data-gpe-tip', title);
		el.removeAttribute('title');
		if (reactTitle(el)) fromReact.add(el);
	} else if (fromReact.has(el) && !reactTitle(el)) {
		fromReact.delete(el);
		el.removeAttribute('data-gpe-tip');
	}
	return el.getAttribute('data-gpe-tip') ?? '';
}

let installedDoc: Document | undefined;
let tip: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let current: Element | undefined;

function hide() {
	clearTimeout(timer);
	current = undefined;
	if (tip) tip.style.display = 'none';
}

function show(el: Element, text: string) {
	if (!el.isConnected) return hide(); // gone during the delay: it would stand in the corner
	const doc = el.ownerDocument;
	if (!tip || !tip.isConnected) {
		tip = doc.createElement('div');
		tip.className = `${nc('tip', 'TextToolTip')} gpe-tip`;
		// skins give the tooltip class `position:absolute` + `transition: all .25s`: it then flew in from (0,0) and
		// landed offset by the page scroll. Inline !important beats any skin rule.
		for (const [k, v] of [
			['position', 'fixed'],
			['transition', 'none'],
			['margin', '0'],
			['transform', 'none'],
			['white-space', 'pre-line'],
			['max-width', '340px'],
			['width', 'max-content'],
			['height', 'auto'],
			['max-height', 'none'],
		]) tip.style.setProperty(k, v, 'important');
		doc.body.appendChild(tip);
	}
	tip.className = `${nc('tip', 'TextToolTip')} gpe-tip`; // resolved again on every show: the first call can come before Steam's class module is readable
	tip.textContent = text;
	tip.style.display = 'block';
	tip.style.left = '0px';
	tip.style.top = '0px';
	tip.style.visibility = 'hidden';
	const view = doc.defaultView;
	const vw = view?.innerWidth ?? 1920;
	const vh = view?.innerHeight ?? 1080;
	const r = el.getBoundingClientRect();
	const w = tip.offsetWidth;
	const h = tip.offsetHeight;
	let top = r.bottom + 8;
	if (top + h > vh - 6) top = Math.max(6, r.top - 8 - h);
	const left = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, vw - w - 6));
	tip.style.left = `${left}px`;
	tip.style.top = `${top}px`;
	tip.style.visibility = 'visible';
}

/** Run diagnostics: a long text in every part of our UI gets our tooltip, all of its lines visible. -> what is wrong */
export function probeTip(loose = false): string[] {
	const doc = getLibraryDocument();
	const bad: string[] = [];
	const host = doc.createElement('div');
	host.style.cssText = 'position:fixed;left:-900px;top:40px;width:10px;height:10px';
	const el = doc.createElement('span');
	host.appendChild(el);
	doc.body.appendChild(host);
	const before = tip?.textContent;
	try {
		for (const c of ['gpe-x', 'gm-sw', 'gs', 'gst-x', 'gi-b', 'gk-x', 'gwb-x', 'gw-x', 'ep-x']) {
			host.className = loose ? '' : c;
			if (!isOurs(el)) bad.push(c + ' is left to the browser');
		}
		host.className = 'steam-x';
		if (isOurs(el)) bad.push('a text of Steam is taken over');
		host.className = 'gm-x';
		el.style.cssText = 'display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;width:400px';
		el.textContent = 'A name to read';
		if (loose || worthTelling(el, 'A name to read')) bad.push('a tooltip repeats a text that can be read');
		if (!worthTelling(el, 'Something else')) bad.push('an explanation is not shown');
		el.style.width = '30px';
		if (!worthTelling(el, 'A name to read') || !cutText(el)) bad.push('a name that is cut off cannot be read in full');
		el.style.cssText = el.textContent = '';
		const props = { title: 'Before' as string | undefined };
		(el as any).__reactProps$probe = props;
		el.title = 'Before';
		const was = tipOf(el);
		if (!loose) props.title = undefined;
		if (was !== 'Before' || el.title || tipOf(el)) bad.push('a tooltip stays after its text was taken away');
		el.removeAttribute('data-gpe-tip');
		if (!current) {
			show(el, 'One line of text that is long enough to need a second one, and then a little more.');
			const lines = tip!.offsetHeight / (parseFloat(doc.defaultView!.getComputedStyle(tip!).lineHeight) || 16);
			if (lines < 2 || tip!.scrollHeight > tip!.clientHeight + 1) bad.push(`the text is cut off (${tip!.offsetHeight} of ${tip!.scrollHeight} px)`);
			hide();
			tip!.textContent = before ?? '';
		}
	} finally {
		host.remove();
	}
	return bad;
}

function install(doc: Document) {
	installedDoc = doc;
	ensureStyles(doc);
	doc.addEventListener(
		'mouseover',
		(e) => {
			const target = e.target as Element | null;
			const holder = target?.closest?.('[title],[data-gpe-tip]') as HTMLElement | null;
			if (!holder || !isOurs(holder)) {
				const cut = target !== current && !target?.closest?.('[data-tip]') ? cutText(target as HTMLElement | null) : '';
				if (cut) {
					hide();
					current = target!;
					timer = setTimeout(() => current === target && show(target!, cut), DELAY_MS);
					return;
				}
				if (current && !(current as Element).contains(target)) hide();
				return;
			}
			if (holder === current) return;
			const text = tipOf(holder);
			if (!text) return;
			if (!worthTelling(holder, text)) return hide();
			hide();
			current = holder;
			timer = setTimeout(() => current === holder && show(holder, text), DELAY_MS);
		},
		true,
	);
	doc.addEventListener('mouseout', (e) => {
		if (current && !current.contains((e as MouseEvent).relatedTarget as Node | null)) hide();
	});
	for (const type of ['mousedown', 'wheel', 'keydown', 'blur']) doc.addEventListener(type, hide, true);
}

/** Installs the delegated listeners on the library window (re-installs if that document is ever replaced). */
export function startTooltips() {
	const check = () => {
		const doc = getLibraryDocument();
		if (doc !== installedDoc) install(doc);
	};
	check();
	setInterval(check, 3000);
}
