import { useState, type ReactNode } from 'react';
import { famName, META_NAMES, type Pieces } from './stylizer';
import { useStudio } from './studioState';
import { I } from './studioV2Parts';

/**
 * The Pieces tab: what may be printed on the cover (pictures, store data, text) and, after a render, what the engine says it really used. The tiles show
 * the game's own pictures; the small diagram shows roughly where each piece lands. The design is the approved mock-up.
 */

const META_SAMPLE: Record<string, string> = { year: '2024', tags: 'Shooter', rating: '17+', score: '83%', badge: '1-4 players', runtime: '121 min' };
const META_GROUPS: Array<[string, string[], string]> = [
	['On the title', ['title', 'subtitle', 'tagline'], 'logo'],
	['Studio line', ['developer', 'publisher'], 'studio'],
	['Info strip', ['year', 'tags', 'rating', 'score', 'badge', 'runtime'], 'meta'],
];
const SCORE_NOTE: Record<string, string> = {
	score: 'No cover type prints this by itself; only the Score sticker shows it.',
	rating: 'Only a few cover types print it; the Rating sticker shows it on any.',
	badge: 'One cover type prints it; the 4-player burst shows it on any.',
	subtitle: 'One cover type prints it.',
};
const ROWS: Array<[keyof Pieces, string, string]> = [
	['logo', 'Logo', '“Community pick” takes the best-rated logo other people uploaded to SteamGridDB for this game (official ones first). “My logo” is the logo you set on the game page.'],
	['hero', 'Key art', '“Your picture” is the picture the covers are made from. “Steam’s hero” is the wide picture on the game’s Steam page. “Community pick” is the best-rated one on SteamGridDB.'],
	['icon', 'Icon', '“Community pick” takes the best-rated icon on SteamGridDB for this game.'],
	['studio', 'Studio mark', 'Add your own PNGs, named after the studio, to the Stylizer’s studios folder.'],
];
/** What each stored choice is called on screen (the stored values stay as they are: saved looks use them). */
const SHOWN: Record<string, string> = { Steam: 'Steam’s own', SteamGridDB: 'Community pick', Capsule: 'Your picture', 'My logo': 'My logo', Typeset: 'Plain text', Monogram: 'Letter', 'My file': 'My studio file' };
const CHOICES: Record<keyof Pieces, string[]> = { logo: ['Steam', 'SteamGridDB', 'My logo', 'Typeset'], hero: ['Capsule', 'Steam', 'SteamGridDB'], icon: ['Steam', 'SteamGridDB', 'Monogram'], studio: ['My file', 'Typeset'] };

export function PiecesPanel() {
	const s = useStudio();
	const { cfg, opts, cardIdx, pieceArt } = s;
	const [hot, setHot] = useState<string[]>([]);
	if (!cfg || !opts) return null;
	const set = (patch: Partial<typeof cfg>) => s.setCfgSafe((x) => ({ ...x, ...patch }));
	const pick = (k: keyof Pieces, v: string) => set({ pieces: { ...cfg.pieces, [k]: v } as Pieces });
	const title = (cfg.title || s.name || '').toUpperCase();
	const on = (id: string) => cfg.metaOn && cfg.meta.includes(id);
	const capsule = s.flipUrl ?? s.own ?? null;
	const metaCount = (id: string) => (id === 'title' ? cfg.fams.length : cfg.fams.filter((f) => (cardIdx?.perfam[f] ?? []).includes(id)).length);
	const loaded = 'logo' in pieceArt;
	const warn: Partial<Record<keyof Pieces, string>> = {
		logo: cfg.pieces.logo === 'My logo' && !s.myLogo ? 'No logo set on this game page yet: a typeset title is used.' : cfg.pieces.logo === 'Steam' && loaded && !pieceArt.logo ? 'Steam has no logo for this game: a typeset title is used.' : '',
	};
	const u = s.usedInfo as null | { logo?: string; hero?: string; emblem?: string | null; logo_panels?: string[] };

	const tile = (k: keyof Pieces, v: string): ReactNode => {
		const text = (t: string, small = false) => (
			<div className="im ts" style={small ? { fontSize: 10, letterSpacing: 0.5 } : undefined}>
				{t}
			</div>
		);
		if (k === 'logo') {
			if (v === 'Steam') return pieceArt.logo ? <div className="im logo" style={{ backgroundImage: `url(${pieceArt.logo})` }} /> : text('no logo', true);
			if (v === 'My logo') return s.myLogo ? <div className="im logo" style={{ backgroundImage: `url(${s.myLogo})` }} /> : text('none set', true);
			if (v === 'SteamGridDB') return text('best rated', true);
			return text(title.slice(0, 14));
		}
		if (k === 'hero') {
			if (v === 'Capsule') return capsule ? <div className="im" style={{ backgroundImage: `url(${capsule})` }} /> : text('your picture', true);
			if (v === 'Steam') return pieceArt.hero ? <div className="im" style={{ backgroundImage: `url(${pieceArt.hero})` }} /> : text('no hero', true);
			return text('best rated', true);
		}
		if (k === 'icon') {
			if (v === 'Steam') return pieceArt.icon ? <div className="im circ" style={{ backgroundImage: `url(${pieceArt.icon})` }} /> : text('no icon', true);
			if (v === 'Monogram') return <div className="im mono">{title[0] ?? '?'}</div>;
			return text('best rated', true);
		}
		return v === 'My file' ? <div className="im ts" style={{ fontSize: 11, letterSpacing: 2, color: 'color-mix(in srgb, var(--gpe-accent, #1a9fff) 62%, #fff)' }}>STUDIO</div> : <div className="im ts" style={{ font: 'italic 700 12px Georgia,serif', letterSpacing: 0 }}>Studio name</div>;
	};

	const z = (k: string, extra?: React.CSSProperties, off?: boolean, children?: ReactNode) => (
		<div className={`z ${k} ${hot.includes(k) ? 'hot' : ''} ${off ? 'off' : ''}`} style={extra}>
			<span>{children}</span>
		</div>
	);
	const info = ['year', 'tags', 'rating', 'score', 'badge', 'runtime'].filter(on).map((i) => META_SAMPLE[i]);
	const heroImg = cfg.pieces.hero === 'Capsule' ? capsule : pieceArt.hero ?? capsule;
	const logoReal = cfg.pieces.logo === 'Steam' && pieceArt.logo ? pieceArt.logo : cfg.pieces.logo === 'My logo' && s.myLogo ? s.myLogo : null;
	const studioOn = on('developer') || on('publisher');

	return (
		<>
			<div className="banner">
				<I n="info" />
				<span>What may be printed on the cover. Missing pieces are fine: it falls back to a typeset title, the capsule art or a monogram.</span>
			</div>
			<div className="pcs">
				<div className="anwrap">
					<div className="anat">
						<div className="spine">
							<i />
						</div>
						{z('hero', { backgroundImage: heroImg ? `url(${heroImg})` : undefined }, false, cfg.pieces.hero === 'Capsule' ? 'your picture' : 'game hero art')}
						<div className={`z logo ${hot.includes('logo') ? 'hot' : ''}`} style={{ backgroundImage: logoReal ? `url(${logoReal})` : undefined }}>
							<span>{logoReal ? '' : <b className="ts">{title}</b>}</span>
						</div>
						{z('tag', undefined, !cfg.tagline && !on('tagline'), cfg.tagline || (on('tagline') ? 'tagline (auto)' : ''))}
						{z('icon', { backgroundImage: cfg.pieces.icon !== 'Monogram' && pieceArt.icon ? `url(${pieceArt.icon})` : undefined }, false, cfg.pieces.icon === 'Monogram' ? title[0] : '')}
						{z('studio', undefined, !studioOn, studioOn ? (cfg.pieces.studio === 'Typeset' ? 'Studio' : 'STUDIO') : '')}
						{z('meta', undefined, !info.length, info.join(' · '))}
					</div>
					<div className="mut tiny" style={{ textAlign: 'center', marginTop: 7, lineHeight: 1.3 }}>
						roughly where each piece lands
						<br />
						(every cover type lays them out its own way)
					</div>
				</div>
				<div>
					<h5 className="sh" style={{ marginBottom: 8 }}>
						Store data <em>{`${cfg.metaOn ? cfg.meta.length : 0} of ${opts.metaFields.length}`}</em>
					</h5>
					<div className="mswitch">
						<div className={`tg ${cfg.metaOn ? 'on' : ''}`} role="switch" aria-checked={cfg.metaOn} tabIndex={0} onClick={() => set({ metaOn: !cfg.metaOn })} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), set({ metaOn: !cfg.metaOn }))} />
						<span>Use store data</span>
					</div>
					<div style={{ opacity: cfg.metaOn ? 1 : 0.4 }}>
						{META_GROUPS.map(([label, ids, zone]) => (
							<div key={label} className="mg">
								<div className="mgl">{label}</div>
								<div className="chips">
									{ids
										.filter((id) => opts.metaFields.includes(id))
										.map((id) => {
											const n = metaCount(id);
											return (
												<button key={id} type="button" className={`ch ${on(id) ? 'on' : ''} ${n <= 3 ? 'rare' : ''}`} title={`Printed by ${n} of ${cfg.fams.length} chosen cover types${SCORE_NOTE[id] ? '. ' + SCORE_NOTE[id] : n < 4 ? '. Only a few cover types print it on their own.' : ''}`} onMouseEnter={() => setHot([zone])} onMouseLeave={() => setHot([])} onClick={() => set({ meta: cfg.meta.includes(id) ? cfg.meta.filter((x) => x !== id) : [...cfg.meta, id] })}>
													{META_NAMES[id] ?? id}
													<small className="mc">{n}</small>
												</button>
											);
										})}
								</div>
							</div>
						))}
					</div>
					<div className="hint" style={{ marginTop: 8 }}>
						The small number is how many of the chosen cover types print that field themselves. Stickers can show some of them on any cover. Taglines come from the game or are left out.
					</div>
				</div>
			</div>
			<div className="used">
				{u ? (
					<>
						<div className="uh">
							<I n="check" />
							<b>The last cover used</b>
							<span>reported by the engine{u && (u as any).family ? ` · ${famName((u as any).family)}` : ''}</span>
						</div>
						<div className="ur">
							<span className={`up ${u.logo === 'real' ? 'ok' : 'warn'}`}>
								Logo <b>{u.logo ?? 'unknown'}</b>
								{u.logo_panels?.length ? ` · on the ${u.logo_panels.join(' and ')}` : ''}
							</span>
							<span className={`up ${u.hero === 'real' || u.hero === 'capsule' || (u.hero === 'not supplied' && cfg.pieces.hero === 'Capsule') ? 'ok' : 'warn'}`}>
								Key art <b>{u.hero === 'real' ? 'game hero' : u.hero === 'capsule' || (u.hero === 'not supplied' && cfg.pieces.hero === 'Capsule') ? 'capsule' : u.hero ?? 'unknown'}</b>
							</span>
							{u.emblem && (
								<span className="up ok">
									Spine emblem <b>{u.emblem === 'icon' ? 'game icon' : u.emblem === 'subject' ? 'character crop' : u.emblem === 'monogram' ? 'letter' : u.emblem}</b>
								</span>
							)}
						</div>
						<div className="hint">Icon, studio mark and tagline fallbacks are not reported.</div>
					</>
				) : (
					<div className="uh">
						<I n="info" />
						<b>The last cover used</b>
						<span>Generate to see which pieces it really found.</span>
					</div>
				)}
			</div>
			<h5 className="sh" style={{ margin: '2px 0 8px' }}>
				Pictures
			</h5>
			{ROWS.map(([k, label, hint]) => (
				<div key={k} className="spc">
					<div className="sh2">
						<b>{label}</b>
						<em>{SHOWN[cfg.pieces[k]] ?? cfg.pieces[k]}</em>
					</div>
					<div className="row">
						{CHOICES[k].map((v) => (
							<div key={v} className={`src ${cfg.pieces[k] === v ? 'on' : ''}`} tabIndex={0} role="button" onClick={() => pick(k, v)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(k, v))} onMouseEnter={() => setHot([k === 'studio' ? 'studio' : k === 'hero' ? 'hero' : k])} onMouseLeave={() => setHot([])}>
								{tile(k, v)}
								<span className="nm">{SHOWN[v] ?? v}</span>
								<span className="ck">
									<svg viewBox="0 0 24 24">
										<path d="M5 12.5l4.5 4.5L19 7.5" />
									</svg>
								</span>
							</div>
						))}
					</div>
					{hint && <div className="hint">{hint}</div>}
					{warn[k] && <div className="hint warn">{warn[k]}</div>}
				</div>
			))}
			<h5 className="sh" style={{ margin: '14px 0 4px' }}>
				Text on the cover
			</h5>
			<div className="fl">Title text</div>
			<input className="txt2" value={cfg.title} placeholder={`${s.name} (from the game's name)`} onChange={(e) => set({ title: e.target.value })} onFocus={() => setHot(['logo'])} onBlur={() => setHot([])} />
			<div className="fl">Tagline</div>
			<input className="txt2" value={cfg.tagline} placeholder="Auto" onChange={(e) => set({ tagline: e.target.value })} onFocus={() => setHot(['tag'])} onBlur={() => setHot([])} />
		</>
	);
}
