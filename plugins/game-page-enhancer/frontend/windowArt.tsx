import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { breaks } from './diag/breaks';
import { artOf, useArtGame } from './exampleGame';
import { GamePic } from './gamePic';
import { openInSteam } from './openLink';
import { usePrefTick } from './prefBus';
import { getBackdrop, PLUGIN_VERSION } from './prefs';

/** What the settings window shows of the user beside the settings: a game's artwork behind the top bar and the sidebar, and who is signed in to Steam at the foot of the sidebar. */

/** A theme with dark letters is a light one. Read from what the theme made of ours. */
function lightTheme(at: HTMLElement): boolean {
	const c = getComputedStyle(at).color;
	const [r, g, b] = (c.replace(/^\w+\((srgb )?/, '').match(/[\d.]+/g) ?? []).map((x) => Number(x) / (c.startsWith('rgb') ? 255 : 1));
	return r * 0.3 + g * 0.6 + b * 0.1 < 0.45;
}

/** The game of this opening (exampleGame.ts), as one picture under the sidebar and the top bar, so blurred that only its colours are left. */
export function Backdrop() {
	const { id } = useArtGame();
	usePrefTick();
	const on = getBackdrop();
	const [there, setThere] = useState(on); // switched off it fades out first, then nothing is drawn any more
	useEffect(() => {
		if (on) return setThere(true);
		const t = setTimeout(() => setThere(false), 500);
		return () => clearTimeout(t);
	}, [on]);
	const box = useRef<HTMLDivElement>(null);
	// dark pictures under dark letters make them unreadable: in a light theme they stay fainter (extra.css)
	useLayoutEffect(() => {
		const win = box.current?.parentElement;
		win?.toggleAttribute('data-pale', lightTheme(win));
	}, []);
	return (
		<div className={`gw-wash ${on ? '' : 'off'}`} ref={box} aria-hidden="true">
			{id > 0 && (on || there) && !breaks.topart && (
				<div key={id}>
					<GamePic {...artOf(id)} kind="hero" />
				</div>
			)}
		</div>
	);
}

type Me = { id: number; name: string; pic: string; url: string };
function readMe(): Me | null {
	try {
		const f = (globalThis as any).friendStore?.m_FriendsUIFriendStore;
		const s = f?.self ?? f?.m_self;
		const name = String(s?.display_name ?? '');
		return s?.m_unAccountID && name ? { id: s.m_unAccountID, name, pic: String(s.persona?.avatar_url_medium ?? ''), url: `https://steamcommunity.com/profiles/${76561197960265728n + BigInt(s.m_unAccountID)}` } : null;
	} catch {
		return null; // another Steam version: only the version line stays
	}
}

const DAY = 864e5;
const KEY = 'gpe-steam-level';
type Card = { id: number; level: number; at: number; frame: string; film: string };
const NONE: Card = { id: 0, level: 0, at: 0, frame: '', film: '' };
const steams = (u: unknown): string => (/^https:\/\/[\w.-]+\.steamstatic\.com\//.test(String(u ?? '')) ? String(u) : '');
/** Steam keeps level, avatar frame and background only with its own profile card, so they come from the address that card uses, once a day. Without an answer the foot stays without them. */
async function cardOf(id: number): Promise<Card> {
	let had: Partial<Card> = {};
	try {
		had = JSON.parse(localStorage.getItem(KEY) ?? '{}');
	} catch {
		/* unreadable: asked again */
	}
	const old = had.id === id ? { ...NONE, ...had } : NONE;
	if (old.id && had.film !== undefined && Date.now() - old.at < DAY) return old;
	try {
		const r = await (await fetch(`https://steamcommunity.com/miniprofile/${id}/json`)).json();
		const now: Card = { id, level: Number(r?.level) || 0, at: Date.now(), frame: steams(r?.avatar_frame), film: steams(r?.profile_background?.['video/webm']) };
		localStorage.setItem(KEY, JSON.stringify(now));
		return now;
	} catch {
		return old;
	}
}

/** Who is signed in, with the avatar frame and the background of their Steam profile. The background stands still until it is pointed at; a click opens the profile. */
export function Foot({ close }: { close: () => void }) {
	const [me] = useState(readMe);
	const [card, setCard] = useState(NONE);
	const [bad, setBad] = useState(false);
	const film = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		let on = true;
		if (me) void cardOf(me.id).then((c) => on && setCard(c));
		return () => void (on = false);
	}, [me]);
	if (!me || breaks.whoami)
		return (
			<div className="gw-foot">
				<small>v{PLUGIN_VERSION}</small>
			</div>
		);
	const run = (on: boolean): void => {
		if (!film.current) return;
		if (!on) film.current.pause();
		else if (!film.current.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) void film.current.play().catch(() => {});
	};
	return (
		<button
			type="button"
			className="gw-foot gw-me"
			aria-label={`${me.name}, open your Steam profile`}
			data-tip="Open Your Steam Profile"
			onClick={(e) => (openInSteam(e, { label: me.name, steamUrl: 'steam://url/SteamIDMyProfile', httpUrl: me.url }), close())}
			onMouseEnter={() => run(true)}
			onMouseLeave={() => run(false)}
			onFocus={() => run(true)}
			onBlur={() => run(false)}
		>
			{card.film && <video ref={film} src={card.film} muted loop playsInline preload="auto" aria-hidden="true" onLoadedData={(e) => e.currentTarget.classList.add('on')} />}
			<i>
				{me.pic && !bad && <img src={me.pic} alt="" draggable={false} onError={() => setBad(true)} />}
				{card.frame && <img className="fr" src={card.frame} alt="" draggable={false} />}
			</i>
			<b>{me.name}</b>
			<span className={card.level ? 'on' : ''}>{card.level ? `Level ${card.level}` : ''}</span>
			<small>v{PLUGIN_VERSION}</small>
		</button>
	);
}
