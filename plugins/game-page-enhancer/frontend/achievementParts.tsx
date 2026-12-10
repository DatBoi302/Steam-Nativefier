import { useState } from 'react';
import type { Achievement } from './matchStore';
import { nat, nc } from './nativeClasses';

/** Shared bits of the achievements UI (page section, hover card, achievements page). */

export const fmtDate = (t?: number, withTime = false) => {
	if (!t) return '';
	try {
		return new Date(t * 1000).toLocaleDateString(
			undefined,
			withTime ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', year: 'numeric' },
		);
	} catch {
		return '';
	}
};

export const fmtPercent = (p: number) => `${p.toFixed(1)}%`;

/** Steam's rule (read from its bundle): unlocked by under 10% of players = rare (gold glow, gold percentage). */
export const isRare = (a: Achievement) => a.percent !== undefined && a.percent < 10;
/** Sound tiers by how few players have it: `ultra` (under 2 %), `rare` (the Rare badge's threshold), else `normal`. */
export const rarityTier = (a: Achievement): 'ultra' | 'rare' | 'normal' => (a.percent !== undefined && a.percent < 2 ? 'ultra' : isRare(a) ? 'rare' : 'normal');

/** A hidden achievement that hasn't been unlocked keeps its name, art and description secret, like on Steam. */
export const isSecret = (a: Achievement) => !!a.hidden && !a.earned;

let rareColor: string | undefined;

/**
 * Steam's gold for rare achievements. Its rule only applies inside the hover card
 * (`.Hover .Unlocked .RareLabel`), so the colour is read from an off-screen probe built
 * the same way -- it then follows the user's skin -- and reused for list rows.
 */
export function getRareColor(doc: Document): string {
	if (rareColor) return rareColor;
	const hover = doc.createElement('div');
	hover.className = `${nat('Hover', 'RightAchievementSection')}`;
	hover.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;';
	const unlocked = doc.createElement('div');
	unlocked.className = nat('Unlocked', 'RightAchievementSection');
	const rare = doc.createElement('div');
	rare.className = nat('RareLabel', 'RightAchievementSection');
	unlocked.appendChild(rare);
	hover.appendChild(unlocked);
	doc.body.appendChild(hover);
	const c = doc.defaultView?.getComputedStyle(rare).color;
	hover.remove();
	rareColor = c && c !== 'rgba(0, 0, 0, 0)' ? c : '#e4a74a';
	return rareColor;
}

export const fmtCount = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: Number.isInteger(n) ? 0 : 1 });

const TROPHY_PATH = 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3';
/** The same placeholder as a picture, for Steam's own components seeded with our data (an achievement with no art: Steam would draw an empty box). */
export const TROPHY_IMG =
	'data:image/svg+xml,' +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#000" fill-opacity="0.3"/><g transform="translate(14.4 14.4) scale(1.47)" fill="none" stroke="#c6d4df" stroke-opacity="0.7" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${TROPHY_PATH}"/></g></svg>`,
	);

function Trophy() {
	return (
		<svg viewBox="0 0 24 24" width="55%" height="55%" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d={TROPHY_PATH} />
		</svg>
	);
}

/**
 * Achievement art in Steam's own wrapper (rare glow included). A secret
 * (hidden, locked) achievement is Steam's "?" tile; a missing / unloadable
 * picture becomes a trophy placeholder instead of a broken-image box.
 * `bare` = the list-row variant (native rows use the wrapper without `Icon`).
 */
export function AchIcon({ a, size, bare, className }: { a: Achievement; size?: number; bare?: boolean; className?: string }) {
	const [failed, setFailed] = useState(false);
	const [alt, setAlt] = useState(false);
	const box = size ? { width: size, height: size } : undefined;
	if (isSecret(a)) {
		return (
			<div className={`${nc('icon', 'HiddenLabel')} ${className ?? ''}`} style={box}>
				?
			</div>
		);
	}
	const raw = (a.earned ? a.icon : a.icongray || a.icon) || undefined;
	// one retry on Steam's other CDN host before giving up
	const src = alt && raw ? raw.replace('shared.cloudflare.steamstatic.com', 'shared.fastly.steamstatic.com') : raw;
	const glow = a.earned && isRare(a);
	// a locked achievement is shown in grey: Steam's own grey art when the schema has it, otherwise our grayscale filter
	const greyed = !a.earned && !a.icongray;
	// with grey art a plain desaturate as well: emulator lists often point their "grey" icon at the colour picture (a no-op on real grey art)
	const desat = !a.earned && !!a.icongray;
	return (
		<div className={`${nc('icon', 'AchievementIconWrapper')} ${bare ? '' : nat('Icon', 'RightAchievementSection')} ${className ?? ''}`} style={box}>
			{glow && (
				<div className={nc('icon', 'RareAchievementIconGlowContainerRoot')}>
					<div className={nc('icon', 'RareAchievementIconGlowContainer')}>
						<div className={nc('icon', 'RareAchievementIconGlow')} />
					</div>
				</div>
			)}
			{!src || failed ? (
				<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.3)', opacity: a.earned ? 0.7 : 0.35 }}>
					<Trophy />
				</div>
			) : (
				<img
					alt=""
					src={src}
					className={`${nc('icon', 'Icon')} ${glow ? nc('icon', 'IconGlow') : ''} ${greyed ? 'gpe-greyed' : desat ? 'gpe-desat' : ''}`}
					onError={() => (alt || !raw?.includes('shared.cloudflare') ? setFailed(true) : setAlt(true))}
				/>
			)}
		</div>
	);
}

/** Steam's own small avatar (friends-list markup, 28 px via the `Small` class) so sizes/rounding come from Steam's CSS. */
export function SteamAvatar({ src }: { src?: string }) {
	return (
		<div className={`${nc('avatar', 'avatarHolder')} no-drag Small`}>
			<div className={`${nc('avatar', 'avatarStatus')} none`} />
			{src ? <img alt="" className={nc('avatar', 'avatar')} draggable={false} src={src} /> : null}
		</div>
	);
}
