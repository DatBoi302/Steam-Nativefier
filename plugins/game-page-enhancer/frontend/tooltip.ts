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
	'[data-gpe-collapse-all]',
	'.gpe-chev',
	'[data-clb-links]',
	'.PlayButtonContainer[data-gpe-missing="1"]',
].join(',');

const DELAY_MS = 380;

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

function install(doc: Document) {
	installedDoc = doc;
	ensureStyles(doc);
	doc.addEventListener(
		'mouseover',
		(e) => {
			const target = e.target as Element | null;
			const holder = target?.closest?.('[title],[data-gpe-tip]');
			if (!holder || !holder.closest(SCOPES)) {
				if (current && !(current as Element).contains(target)) hide();
				return;
			}
			if (holder === current) return;
			const title = holder.getAttribute('title');
			if (title) {
				holder.setAttribute('data-gpe-tip', title);
				holder.removeAttribute('title'); // keep the native bubble from showing
			}
			const text = holder.getAttribute('data-gpe-tip');
			if (!text) return;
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
