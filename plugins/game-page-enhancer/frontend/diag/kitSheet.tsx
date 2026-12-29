import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { getLibraryDocument } from '../dom';
import { HOMEBREW_CSS } from '../homebrewCss';
import { INSTALL_CSS, themeVars } from '../installTheme';
import { GameSwitch } from '../linksSection';
import { Drop } from '../motion';
import { PAGE_MENU_CSS } from '../pageMenuCss';
import { ActBtn, Inp, InfoDot as GsDot, Pick, Rng, Seg, Sel, Sw, UiCtx, type Ui } from '../settingsKit';
import { nc } from '../nativeClasses';
import { pixel, painted } from '../steamLook';
import { Sym } from '../symbols';
import { contrast, theme, themed } from '../themeColors';
import { Btn, InfoDot, Segmented, Select, Slider, Switch, TextInput } from '../ui';

/**
 * Every element of ours on one sheet, in the theme that is on: a row is a job, a column is a part of the plugin, so what should look the same stands
 * side by side. Our real components wherever there is one. The first column is Steam's own, "Copied" is `look: button | main | field`. Under each
 * stands what was measured; writing that cannot be read has a red frame. `python Docs/tools/kitsheet.py [theme ...]` takes the pictures and holds
 * the mouse over what has `data-st`.
 */

const PARTS = ['Steam', 'Copied', 'Settings', 'Game page', 'Windows', 'Homebrew', 'Older'] as const;
const WRAP = ['', '', 'gs', 'gm', 'gi gk', 'hb hb-host', 'gpe-host'];
const no = (): void => {};
const ui: Ui = { ask: async () => false, saved: no, scope: (_i: string, d?: string) => d ?? 'all', setScope: no, layer: null } as unknown as Ui;
const opt = [{ v: 1, l: 'Left' }, { v: 2, l: 'Right' }];
const old = [{ data: 1, label: 'Left' }, { data: 2, label: 'Right' }];

type Cells = Array<ReactNode | null>;
const btn = (cls: string, text: ReactNode, more: object = {}): ReactNode => (
	<button type="button" className={cls} {...more}>
		{text}
	</button>
);
const plain = (more: object = {}): Cells => [
	btn('DialogButton _DialogLayout Secondary Focusable', 'Browse', more),
	btn('k-b', 'Browse', more),
	btn('gs-btn', 'Browse', more),
	btn('gm-btn2', 'Browse', more),
	btn('gi-b', 'Browse', more),
	btn('hb-b', 'Browse', more),
	<Btn {...more}>Browse</Btn>,
];
const main = (more: object = {}): Cells => [
	btn('DialogButton _DialogLayout Primary Focusable', 'Install', more),
	btn('k-m', 'Install', more),
	btn('gs-btn pri', 'Install', more),
	btn('gm-btn2 pri', 'Install', more),
	btn('gi-b pri', 'Install', more),
	btn('hb-b pri', 'Install', more),
	<Btn variant="primary" {...more}>Install</Btn>,
];
const chip = (on: boolean): Cells => {
	const p = { 'aria-pressed': on };
	const o = on ? ' on' : '';
	return [null, btn('k-c' + o, 'SteamDB', p), btn('gs-chip', 'SteamDB', p), btn('gm-chip' + o, 'SteamDB', p), null, btn('hb-chip' + o, 'SteamDB', p), btn('gpe-sgdb-chip' + o, 'SteamDB', p)];
};
const field = (more: object = {}): Cells => [
	<input className="DialogInput DialogTextInputBase" defaultValue="Half-Life" {...more} />,
	<input className="k-f" defaultValue="Half-Life" {...more} />,
	<input className="gs-inp" defaultValue="Half-Life" {...more} />,
	<input className="gm-in" defaultValue="Half-Life" {...more} />,
	null,
	null,
	<input className="gpe-input" defaultValue="Half-Life" {...more} />,
];
/** Steam's own stands where themes dress it: in a dialog. Its boxes are there by name only. */
const DIALOG = ['ModalDialogPopup', 'ModalPosition', 'ModalPosition_Content', 'DialogContent _DialogLayout GenericConfirmDialog', 'DialogContent_InnerWidth', 'DialogBody'];
const inDialog = (x: ReactNode): ReactNode => DIALOG.reduceRight<ReactNode>((c, cls) => <div className={cls} ref={(e) => void e?.style.setProperty('display', 'contents', 'important')}>{c}</div>, x);
const st = (s: string): object => ({ 'data-st': s });

/** What floats over a page (menus, tooltips) stands still here and is not faded. */
const flat = (e: HTMLElement | null): void => {
	if (!e) return;
	for (const [k, v] of Object.entries({ position: 'static', opacity: '1', transform: 'none', translate: 'none', animation: 'none', visibility: 'visible', width: 'auto', margin: '0' })) e.style.setProperty(k, v, 'important');
};
const tabs = (cls: string, mark: string | null, more: object = {}): ReactNode => (
	<div className={cls} role="tablist">
		{mark && <i className={mark} />}
		<button type="button" role="tab" aria-selected className="on">Game</button>
		<button type="button" role="tab" aria-selected={false} {...more}>Art</button>
	</div>
);
const marks = (type: 'checkbox' | 'radio'): ReactNode => (
	<>
		<input className={`gi-m ${type}`} type={type} checked onChange={no} />
		<input className={`gi-m ${type}`} type={type} checked={false} onChange={no} />
	</>
);

const ROWS = (): Array<[string, Cells]> => [
	['Button', plain()],
	['  hover', plain(st('hover'))],
	['  focus', plain(st('focus'))],
	['  pressed', plain(st('active'))],
	['  disabled', plain({ disabled: true })],
	['Main button', main()],
	['  hover', main(st('hover'))],
	['Test button', [null, null, <ActBtn a={{ label: 'Test', run: no } as any} />, btn('gm-btn2 sm', 'Test'), btn('gi-b sm', 'Test'), null, btn('gm-lk', 'Test')]],
	['Delete', [null, btn('k-b k-bin', <><Sym name="trash" size={15} />Delete</>, { 'aria-label': 'Delete' }), <ActBtn a={{ label: 'Delete', danger: true, run: no } as any} />, null, null, null, <Btn tone="red">Delete</Btn>]],
	['Chip, off', chip(false)],
	['Chip, chosen', chip(true)],
	['Switch', [null, null, <><Sw on onChange={no} label="On" /><Sw on={false} onChange={no} label="Off" /></>, <GameSwitch label="" value="on" dflt onSet={no} />, null, null, <><Switch checked onChange={no} /><Switch checked={false} onChange={no} /></>]],
	['One of 2 to 5', [null, null, <Seg opts={opt as any} value={1} onChange={no} label="Side" />, null, null, null, <Segmented options={old} value={1} onChange={no} />]],
	['One of many', [null, null, <Sel opts={opt as any} value={1} onChange={no} label="Side" />, null, null, null, <Select options={old} value={1} onChange={no} />]],
	['Pictures', [null, null, <Pick opts={opt as any} value={1} onChange={no} label="Side" kind="side" />, null, null, null, null]],
	['Slider', [null, null, <Rng value={40} min={0} max={100} onChange={no} label="Size" />, null, null, null, <Slider value={40} min={0} max={100} onChange={no} />]],
	['Text field', field()],
	['  hover', field(st('hover'))],
	['  focus', field(st('focus'))],
	['Field, real', [null, null, <Inp value="Half-Life" onCommit={no} label="Name" />, null, null, null, <TextInput value="Half-Life" onChange={no} />]],
	['Fold', [null, null, null, <Drop head="More">x</Drop>, null, null, null]],
	['Info dot', [null, null, <GsDot tip="More" />, <InfoDot text="More" />, null, null, <InfoDot text="More" />]],
	['Tabs', [null, null, tabs('gw-tabs', null), tabs('gm-tabs', 'gm-tb'), null, tabs('hb-tabs', 'hb-mark'), null]],
	['  hover', [null, null, tabs('gw-tabs', null, st('hover')), tabs('gm-tabs', 'gm-tb', st('hover')), null, tabs('hb-tabs', 'hb-mark', st('hover')), null]],
	['Tick box', [null, null, null, null, marks('checkbox'), null, null]],
	['Round mark', [null, null, null, null, marks('radio'), null, null]],
	['Badge', [null, null, <span className="gs-badge">Beta</span>, null, null, null, <span className="gwi-badge">Automatic</span>]],
	['Big text', [null, null, <textarea className="gs-txt" style={{ width: '100%', height: 44, minHeight: 0 }} defaultValue="Half-Life" />, null, null, null, null]],
	['Progress', [null, null, null, null, <span className="gi-bar" style={{ width: 110 }}><i className="me" style={{ width: '40%' }} /></span>, <span className="hb-b run" style={{ '--p': '40%' } as any}><span>40%</span></span>, null]],
	['Open list', [null, null, <div className="gs-menu" ref={flat}><button type="button" className="on">Left</button><button type="button" {...st('hover')}>Right</button></div>, null, null, null, null]],
	['Right click', [null, null, null, null, null, null, <div className={`${nc('menu', 'contextMenuContents')} gpe-cm`} ref={flat}><div className={`${nc('menu', 'contextMenuItem')} gpe-select-item`}>Open</div><div className={`${nc('menu', 'contextMenuItem')} gpe-select-item hi`}>Copy</div></div>]],
	['Tooltip', [null, null, <div className={`${nc('tip', 'TextToolTip')} gs-tip on`} ref={flat}>More</div>, null, null, null, <div className={`${nc('tip', 'TextToolTip')} gpe-tip`} ref={flat}>More</div>]],
	['Box', [null, null, <div className="gs-card" style={{ padding: 10 }}>Title</div>, <div className="gm-card" style={{ padding: 10 }}>Title</div>, null, <div className="hb-c" style={{ padding: 10 }}>Title</div>, null]],
];

const OWN = `.k-b, .k-m { height: 32px; padding: 0 14px; font-size: 13px; cursor: pointer; } .k-b { look: button; } .k-m { look: main; } .k-bin { display: flex; align-items: center; gap: 6px; } .k-bin.k-bin { color: var(--gpe-bad) !important; }
.k-c { look: button; height: 26px; padding: 0 10px; font-size: 12px; cursor: pointer; } .k-c.on { background-image: none; look: chosen; }
.k-f { look: field; height: 32px; padding: 0 10px; font-size: 13px; }
#gpe-kit-sheet small { font-size: 10px; opacity: .6; display: block; } #gpe-kit-sheet .k-bad { outline: 1px solid #f33; outline-offset: 3px; border-radius: 1px; } #gpe-kit-sheet .k-bad small { color: #f55; opacity: 1; }`;
const BARE = 'position:static;container-type:normal;display:flex;gap:6px;align-items:center;width:auto;height:auto;min-width:0;max-width:none;min-height:0;max-height:none;margin:0;padding:0;border:0;background:none;box-shadow:none;transform:none;translate:none;animation:none;opacity:1;overflow:visible;color:var(--gpe-tx,#e8eaed);font-family:inherit';

export type Told = { size: Record<string, Record<string, string>>; faint: string[] };
const ID = 'gpe-kit-sheet';
let root: Root | null = null;

/** How well an element's writing can be read on what is painted behind it. */
export function legible(el: HTMLElement): number {
	const w = el.ownerDocument.defaultView!;
	const chain: HTMLElement[] = [];
	for (let e: HTMLElement | null = el; e; e = e.parentElement) chain.unshift(e);
	let under: [number, number, number] = theme ? theme.window.bg : [23, 24, 27];
	for (const e of chain) {
		const s = w.getComputedStyle(e);
		if (/url\(/.test(s.backgroundImage)) continue;
		under = painted(`${s.backgroundImage === 'none' ? '' : s.backgroundImage} ${s.backgroundColor}`, under);
	}
	const c = pixel(w.getComputedStyle(el).color);
	return contrast([0, 1, 2].map((i) => c[i] * c[3] + under[i] * (1 - c[3])) as [number, number, number], under);
}

/** Measured under each element: "height / corner / text". Called again by kitsheet.py once the mouse is held over the elements that show it. */
export function kitMeasure(): Told {
	const doc = getLibraryDocument();
	const out: Told = { size: {}, faint: [] };
	let group = '';
	for (const cell of Array.from(doc.querySelectorAll<HTMLElement>(`#${ID} [data-cell]`))) {
		const [job, part] = cell.dataset.cell!.split('|');
		if (!job.startsWith(' ')) group = job;
		const name = job.startsWith(' ') ? `${group},${job.slice(1)}` : job;
		const el = cell.querySelector<HTMLElement>('button, input, textarea, [role=slider], .gs-card, .gm-card, .hb-c, .gpe-cm, .gpe-tip, .gs-tip, span');
		if (!el) continue;
		const s = doc.defaultView!.getComputedStyle(el);
		const r = Math.round((parseFloat(s.borderTopLeftRadius) || 0) * 10) / 10;
		(out.size[name] ??= {})[part] = `${Math.round(el.offsetHeight)} / ${r} / ${Math.round(parseFloat(s.fontSize) * 10) / 10}`;
		// what has writing or a sign of its own, and can be pressed
		const said = Array.from(cell.querySelectorAll<HTMLElement>('button, input, textarea, span, div')).filter((e) => e.offsetWidth && !(e as HTMLButtonElement).disabled && (e.tagName === 'INPUT' ? (e as HTMLInputElement).type === 'text' : Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())));
		const worst = Math.min(...said.map(legible), 21);
		const note = cell.querySelector('small')!;
		note.textContent = out.size[name][part] + (said.length ? `  ${worst.toFixed(1)}` : '');
		cell.classList.toggle('k-bad', worst < 3);
		if (worst < 3) out.faint.push(`${name} in ${part}: ${worst.toFixed(1)}`);
	}
	return out;
}

/** Opens (or closes) the sheet. */
export function kitSheet(open = true): Told | null {
	const doc = getLibraryDocument();
	root?.unmount();
	root = null;
	doc.getElementById(ID)?.remove();
	if (!open) return null;
	const host = doc.createElement('div');
	host.id = ID;
	host.style.cssText = `position:fixed;left:0;top:0;z-index:99999;box-sizing:border-box;width:1240px;padding:12px 16px;background:var(--gpe-bg,#17181b);color:var(--gpe-tx,#e8eaed);display:grid;grid-template-columns:86px repeat(${PARTS.length},minmax(0,1fr));gap:4px 14px;align-items:center;font-size:12px`;
	doc.body.append(host);
	root = createRoot(host);
	const inst = Object.entries(themeVars(doc)).map(([k, v]) => `${k}:${v}`).join(';');
	flushSync(() =>
		root!.render(
			<UiCtx.Provider value={ui}>
				<style>{themed(PAGE_MENU_CSS) + themed(HOMEBREW_CSS) + themed(INSTALL_CSS) + themed(OWN)}</style>
				<span />
				{PARTS.map((p) => (
					<b key={p}>{p}</b>
				))}
				{ROWS().map(([job, cells], n) => [
					<b key={`j${n}`} style={job.startsWith(' ') ? { opacity: 0.6, fontWeight: 400, paddingLeft: 8 } : undefined}>{job}</b>,
					...cells.map((c, i) => (
						<div key={`${n}-${i}`} data-cell={c ? `${job}|${PARTS[i]}` : undefined}>
							{c && (
								<div className={WRAP[i] === 'gs' ? 'gpe-sw' : ''} ref={(e) => void (e && WRAP[i] === 'gs' && (e.style.cssText = BARE))}>
									<div className={WRAP[i]} ref={(e) => void (e && (e.style.cssText = `${WRAP[i].startsWith('gi') ? inst : ''};${BARE}`))}>
										{i ? c : inDialog(c)}
									</div>
								</div>
							)}
							{c && <small />}
						</div>
					)),
				])}
			</UiCtx.Provider>,
		),
	);
	for (const x of Array.from(host.querySelectorAll<HTMLElement>('input:not([type=range])'))) (x.style.width = '100%'), (x.style.minWidth = '0'), (x.style.boxSizing = 'border-box');
	return kitMeasure();
}
Object.assign(globalThis as any, { __gpeKit: kitSheet, __gpeKitMeasure: kitMeasure });
