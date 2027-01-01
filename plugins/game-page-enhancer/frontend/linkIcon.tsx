import { useEffect, useState } from 'react';
import { breaks } from './diag/breaks';
import { programOf, type Preset } from './presetStore';
import { getLinkIcons } from './prefs';
import { Sym } from './symbols';

/**
 * The small picture before a link: a site's own (the one a browser shows in its tab, asked of the site itself and of nobody else), or the icon of the
 * program it starts. Where a site keeps it is found once and written down; the picture comes from Steam's own browser cache after that. Off unless
 * switched on: with it on, showing a page asks each of its sites for that picture.
 */
const KEY = 'gpe-link-icon-places';
const PLACES = ['/favicon.ico', '/apple-touch-icon.png', '/favicon.png', '/static/favicon/16.png'];
/** Sites of our own links that keep it elsewhere (PCGamingWiki's /favicon.ico is an empty picture). */
const KNOWN: Record<string, string> = { 'www.pcgamingwiki.com': 'https://static.pcgamingwiki.com/favicons/pcgamingwiki.png' };
const AGAIN = 7 * 86400e3; // a site without one is asked again after a week
type Place = { p: string; t: number };

const places: Record<string, Place> = (() => {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
})();
const keep = (host: string, p: string) => {
	places[host] = { p, t: Date.now() };
	try {
		localStorage.setItem(KEY, JSON.stringify(places));
	} catch {
		/* asked again next time */
	}
};

const works = (src: string): Promise<boolean> =>
	new Promise((res) => {
		const i = new Image();
		const t = setTimeout(() => ((i.src = ''), res(false)), 8000);
		const end = (ok: boolean) => (clearTimeout(t), res(ok));
		i.referrerPolicy = 'no-referrer';
		i.onload = () => end(i.naturalWidth >= 8);
		i.onerror = () => end(false);
		i.src = src;
	});

export const hostOf = (address: string): string => /^https?:\/\/([^/?#{]+)/i.exec(address)?.[1].toLowerCase() ?? '';

const asked = new Map<string, Promise<string>>();
/** The address of a site's picture, '' when it has none (or cannot be reached now). */
function siteIcon(host: string): Promise<string> {
	if (KNOWN[host]) return Promise.resolve(KNOWN[host]);
	const has = places[host];
	if (has?.p) return Promise.resolve(`https://${host}${has.p}`);
	if (has && Date.now() - has.t < AGAIN) return Promise.resolve('');
	let run = asked.get(host);
	if (!run) {
		run = (async () => {
			for (const p of PLACES)
				if (await works(`https://${host}${p}`)) {
					keep(host, p);
					return `https://${host}${p}`;
				}
			if (navigator.onLine) keep(host, '');
			return '';
		})().finally(() => asked.delete(host));
		asked.set(host, run);
	}
	return run;
}

const programs = new Map<string, Promise<string>>();
function programIcon(p: Pick<Preset, 'name' | 'url_template'>): Promise<string> {
	let run = programs.get(p.url_template);
	if (!run) {
		run = backend.link_file_icon(p.name).then((b) => (b ? `data:image/png;base64,${b}` : ''), () => '');
		programs.set(p.url_template, run);
	}
	return run;
}

const known = new Map<string, string>(); // what was shown last: on the next page it stands there at once
/** Its room is there from the start, so the name never moves. */
export function LinkIcon({ link }: { link: Pick<Preset, 'name' | 'url_template'> }) {
	const on = getLinkIcons();
	const at = link.url_template;
	const [src, setSrc] = useState<string | undefined>(known.get(at));
	useEffect(() => {
		if (!on) return undefined;
		let dead = false;
		const host = hostOf(at);
		void (programOf(at) ? programIcon(link) : host ? siteIcon(host) : Promise.resolve('')).then((s) => {
			known.set(at, s);
			if (!dead) setSrc(s);
		});
		return () => void (dead = true);
	}, [at, on]);
	if (!on || breaks.linkicon) return null;
	const gone = () => {
		delete places[hostOf(at)]; // it moved: looked for again the next time
		known.set(at, '');
		setSrc('');
	};
	return (
		<i className="gpe-li" aria-hidden="true">
			{src ? <img src={src} alt="" referrerPolicy="no-referrer" draggable={false} onError={gone} /> : src === '' ? <Sym name={programOf(at) ? 'program' : 'globe'} size={14} /> : null}
		</i>
	);
}
