import { loadNews } from './activityFeed';
import { getLibraryDocument } from './dom';
import { getOverride, isShortcutApp } from './matchStore';
import { steamSection } from './steamSections';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { steamSel } from './steamSelectors';
import { isLabel } from './steamText';
import { getNewsMode, getNewsSeen, inScope, newsBadgeOn, setNewsSeen } from './prefs';

/**
 * The NEW chip of our News widget, on the "Activity" heading of a Steam game's own page: same setting (`newsBadgeOn`), same "seen"
 * memory per game, same rules (a post from the last 14 days the user has not seen yet; "viewed" = the page was open a few seconds).
 * The news are only asked for once per game per session.
 */

const RECENT_DAYS = 14;
const CHIP = 'data-gpe-news-chip';
const newestFor = new Map<number, number>(); // appid -> newest post date (seconds), 0 = none

async function newestPost(appid: number): Promise<number> {
	const hit = newestFor.get(appid);
	if (hit !== undefined) return hit;
	try {
		const r = await loadNews(appid, 'news', 5);
		const newest = r.ok && Array.isArray(r.items) ? Math.max(0, ...r.items.map((i) => i.date)) : 0;
		newestFor.set(appid, newest);
		return newest;
	} catch {
		return 0;
	}
}

function findHeading(doc: Document): HTMLElement | null {
	for (const el of doc.querySelectorAll<HTMLElement>(steamSel('header', 'LabelText'))) if (isLabel(el, 'activity')) return el;
	return null;
}

/** The game whose news the open page's Activity shows: a Steam game itself, the matched game where Steam's Activity stands on a non-Steam page (our list has a chip of its own), else 0. */
const newsOf = (page: number): number => (!isShortcutApp(page) ? page : getNewsMode() === 'steam' && inScope('activity', true, page) && steamSection('activity') ? getOverride(page) ?? 0 : 0);

function place(appid: number, newest: number, page: number) {
	const doc = getLibraryDocument();
	const badge = newsBadgeOn(isShortcutApp(getCurrentAppid() ?? 0));
	const recent = newest > Date.now() / 1000 - RECENT_DAYS * 86400;
	const seen = getNewsSeen(appid);
	const show = !badge ? false : badge === 'time' ? recent : recent && newest > seen;
	const head = findHeading(doc);
	if (!head || !show || head.querySelector(`[${CHIP}]`)) return !!head;
	const chip = doc.createElement('span');
	chip.setAttribute(CHIP, '1');
	chip.className = 'gpe-news-chip';
	chip.textContent = 'NEW';
	chip.style.cssText = 'margin-inline-start:8px;padding:1px 6px;border-radius:3px;font-size:10px;letter-spacing:.5px;background:var(--gpe-accent,#1a9fff);color:var(--gpe-on-acc,#fff);vertical-align:middle;';
	if (badge !== 'time') {
		chip.style.cursor = 'pointer';
		chip.title = 'Mark as read';
		chip.addEventListener('click', (e) => {
			e.stopPropagation();
			setNewsSeen(appid, newest);
			chip.remove();
		});
		// open for a few seconds = read; the chip itself stays for this visit
		setTimeout(() => getCurrentAppid() === page && badge === 'viewed' && setNewsSeen(appid, newest), 4000);
	}
	head.appendChild(chip);
	return true;
}

/** Puts the chip on the page once its Activity heading is there: the section is drawn a moment after the page. */
function look(page: number): void {
	const appid = newsOf(page);
	if (!appid) return;
	void newestPost(appid).then((newest) => {
		if (!newest) return;
		let tries = 0;
		const tick = () => {
			if (getCurrentAppid() !== page) return;
			if (!place(appid, newest, page) && ++tries < 12) setTimeout(tick, 500);
		};
		tick();
	});
}

/** After the setting changed or Activity was drawn anew: the open page's chip comes or goes, nothing else is built again (our news list follows by itself). */
export function redoNewsChip(): void {
	getLibraryDocument().querySelectorAll(`[${CHIP}]`).forEach((e) => e.remove());
	const page = getCurrentAppid();
	if (page) look(page);
}

export function startNativeNewsChip() {
	onAppPage(look);
}
