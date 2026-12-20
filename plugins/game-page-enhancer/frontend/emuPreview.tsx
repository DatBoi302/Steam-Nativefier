import type { ReactNode } from 'react';
import { Img } from './coverFan';
import { useExampleGame } from './exampleGame';
import type { EmuProfile } from './prefs';
import { ALL_ROWS, ROWS } from './profileRows';

/**
 * The little picture beside the emulator's overlay settings: the sample game with the emulator's own pop-up, overlay window or frame-rate box
 * drawn from the values in the profile (a value that is not set draws the emulator's own default). Nothing here reads or writes a game.
 */

const idOf = (label: string) => ALL_ROWS.find((r) => r.id.startsWith('gbe|') && r.label === label)?.id ?? '';
/** The value of one setting: the profile's, else the emulator's own default. */
export const valueOf = (p: EmuProfile, label: string): string => {
	const id = idOf(label);
	return p.extra?.[id] ?? ROWS[id]?.def ?? '';
};
const num = (v: string, d = 0) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const yes = (v: string) => /^(1|true|yes|on)$/i.test(v.trim());
export type Rgba = { auto: boolean; hex: string; a: number };
const ch = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
/** Four stored numbers (R, G, B, A) are one colour; a negative R means "the emulator picks". */
export function colourOf(p: EmuProfile, base: string): Rgba {
	const [r, g, b, a] = ['R', 'G', 'B', 'A'].map((c) => num(valueOf(p, `${base} ${c}`), c === 'A' ? 1 : 0));
	return r < 0 ? { auto: true, hex: '#6b88b8', a: a < 0 ? 1 : a } : { auto: false, hex: '#' + ch(r) + ch(g) + ch(b), a };
}
const css = (c: Rgba) => `color-mix(in srgb, ${c.hex} ${Math.round(c.a * 100)}%, transparent)`;
const POS = (v: string) => (/^(top|bot)_(left|center|right)$/.test(v) ? v : 'top_right');

export function heroUrl(id: number, ext: string) {
	return `https://steamloopback.host/customimages/${id}_hero.${ext}`;
}

export function EmuPreview({ k, p, mini }: { k: 'pop' | 'look' | 'hud'; p: EmuProfile; mini?: boolean }) {
	const id = useExampleGame();
	const V = (l: string) => valueOf(p, l);
	const base = num(V('Font size'), 16);
	const K = 0.74;
	const fs = base * K;
	const sz = (l: string) => (num(V(l)) || base) * K;
	const mx = num(V('Popup margin X')), my = num(V('Popup margin Y'));
	const at = (pos: string) => {
		const [a, b] = POS(pos).split('_');
		return `${a === 'top' ? 'top' : 'bottom'}:${8 + my}px;${b === 'center' ? 'left:0;right:0;margin:auto' : `${b}:${8 + mx}px`}`;
	};
	const style = (s: string): Record<string, string> => Object.fromEntries(s.split(';').filter(Boolean).map((x) => x.split(':')).map(([a, b]) => [a.replace(/-./g, (m) => m[1].toUpperCase()), b]));
	const pop = (pos: string, cls: string, f: number, inner: ReactNode, key: string) => (
		<div key={key} className={`gwe-epop ${cls}`} style={{ ...style(at(pos)), fontSize: f, background: css(colourOf(p, 'Notification')), borderRadius: num(V('Popup corner rounding')), ['--dy' as string]: `${POS(pos).startsWith('top') ? -30 : 30}px`, ['--sp' as string]: `${Math.max(0.05, num(V('Popup animation (s)')))}s` }}>
			{inner}
		</div>
	);
	const ts = sz('Achievement title font size'), ds = sz('Achievement description font size') * 0.9;
	const used = [POS(V('Achievement popup position'))];
	const pops =
		k === 'pop'
			? [
					pop(used[0], 'ach', fs, <><i style={{ width: num(V('Icon size')) * 0.62 }} /><div><b style={{ fontSize: ts, fontWeight: yes(V('Bold achievement title')) ? 800 : 500 }}>Night shift</b><span style={{ fontSize: ds }}>Ten boxes after dark</span></div></>, 'a'),
					...([['Invitation popup position', 'Mia invites you to play'], ['Chat popup position', 'Mia: again?']] as const).map(([l, t]) => {
						const pos = POS(V(l));
						if (used.includes(pos)) return null;
						used.push(pos);
						return pop(pos, 'sm', fs * 0.9, t, l);
					}),
				]
			: [];
	const hp = V('Stats Pos x') + ',' + V('Stats Pos y');
	const [hx, hy] = hp.split(',').map((x) => Math.max(0, Math.min(1, num(x))) * 80);
	const list = ([['Always show FPS', '144 fps'], ['Always show frame time', '6.9 ms'], ['Always show playtime', '1 h 12 min'], ['Always show user info', p.username.trim() || 'Player']] as const).filter((x) => yes(V(x[0])));
	const tc = colourOf(p, 'Stats Text'), bc = colourOf(p, 'Stats Background');
	const buttons = ['achievements', 'user info', 'screenshots', 'settings'].filter((_, i) => i < 3);
	const bg = colourOf(p, 'Background');
	const els = [colourOf(p, 'Element'), colourOf(p, 'ElementHovered'), colourOf(p, 'ElementActive')];
	const open = [yes(V('Unlocked achievements expanded')) && ['Night shift', 'Unlocked today'], yes(V('Locked achievements expanded')) && ['No brakes', 'Locked']].filter(Boolean) as string[][];
	return (
		<div className={`gwe-est ${mini ? 'mini' : ''}`}>
			{id ? <Img src={heroUrl(id, 'png')} fallback={heroUrl(id, 'jpg')} /> : null}
			{pops}
			{k === 'look' && (
				<div className="gwe-eov" style={{ background: css(bg), fontSize: fs, letterSpacing: `${(num(V('Font Glyph Extra Spacing x'), 1) - 1) * 0.6}px` }}>
					<b>Your game</b>
					<span>{p.username.trim() || 'Player'}{yes(V('Show playtime in user info')) ? ', 6.5 hours' : ''}</span>
					<div>{buttons.map((x, i) => <em key={x} style={{ background: css(els[i]) }}>{x}</em>)}</div>
					{yes(V('Show achievement list')) && (
						<ul>
							{open.map((a) => <li key={a[0]} className={a[1] === 'Locked' ? 'no' : ''}><i /><span style={{ fontSize: ts }}>{a[0]}<small style={{ fontSize: ds }}>{a[1]}</small></span></li>)}
							{!open.length && <li>Both lists are folded</li>}
						</ul>
					)}
				</div>
			)}
			{k === 'hud' && (
				<div className="gwe-ehud" style={{ opacity: list.length ? 1 : 0.4, left: `calc(10px + ${hx}%)`, top: `calc(10px + ${hy}%)`, color: css(tc), background: css(bc), fontSize: sz('FPS font size') }}>
					{(list.length ? list : [['', '144 fps'] as const]).map((x) => <div key={x[0]}>{x[1]}</div>)}
				</div>
			)}
		</div>
	);
}
