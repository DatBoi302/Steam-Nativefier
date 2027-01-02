// @ts-nocheck
/** A copy of Docs/tools/icon_motion.js, written by Docs/tools/icon_deploy.py (the Deploy button of the icon mixer). Do not edit: the next deploy replaces it. */
/* The icon in motion: one rig for every mix. It draws any moment of the intro and of the magnet, so it can be played, scrubbed or saved frame by frame.
   motion(host, {svg, colours: [S, N], grid, ends, corners, topOnly, size, count, style, bare}) -> {intro(t), magnet(mode, t, tilt, held), still(), INTRO, MAGNET} */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, u) => a + (b - a) * u, ramp = (t, a, b) => clamp((t - a) / (b - a));
const outC = u => 1 - (1 - u) ** 3, inQ = u => u * u, inOut = u => u < .5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2, back = u => 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
const hit = (t, at, len, waves = 2) => { const u = (t - at) / len; return u <= 0 || u >= 1 ? 0 : Math.sin(u * Math.PI * waves) * (1 - u) ** 2; };
const SW = 53, NW = 56, SY = [99, 413], NX = [99, 413], ROOM = 65;
/* the four open ends: letter, line's middle, direction, where the loose piece stops, where a plain end stops */
const TIPS = [{ l: 'S', at: SY[0], g: 1, cut: 412, level: 501.5, join: 441, high: 1 }, { l: 'S', at: SY[1], g: -1, cut: 100, level: 10.5, join: 71 }, { l: 'N', at: NX[1], g: -1, cut: 175, in: 142, level: 10, join: 99, high: 1 }, { l: 'N', at: NX[0], g: 1, cut: 337, in: 370, level: 502, join: 413 }];
const PLATE = 'M72 0H440A72 72 0 0 1 512 72V440A72 72 0 0 1 440 512H72A72 72 0 0 1 0 440V72A72 72 0 0 1 72 0Z';

function motion(host, o) {
	const doc = new DOMParser().parseFromString(o.svg, 'image/svg+xml').documentElement, by = id => doc.querySelector('#' + id), out = e => e ? e.outerHTML : '';
	const all = [...doc.querySelectorAll('g[id]')].filter(g => g.id !== 'mark'), size = o.size / 100, pad = (512 / size - 512) / 2;
	const tf = `translate(${256 * (1 - size)} ${256 * (1 - size)}) scale(${size})`, wrap = s => `<g transform="${tf}">${s}</g>`;
	const PL = ['backplate', 'backplate-inner-shadow', 'rim'], SH = ['groove', 'shadow-on-the-backplate'];
	const plate = PL.map(i => out(by(i))).join(''), shade = wrap(SH.map(i => out(by(i))).join('')), px = out(by('pixel-ends'));
	const letters = wrap(all.filter(g => ![...PL, ...SH, 'pixel-ends'].includes(g.id)).map(out).join('')), after = wrap(px);
	const grad = (id, c) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="512"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>`;
	const svg = (c, b) => `<svg class="${c}" style="${ON}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${b}</svg>`, defs = out(doc.querySelector('defs')), pixels = o.ends === 'pixels' && !o.loop;
	const IN = 'position:relative;width:100%;height:100%;transform-style:preserve-3d', ON = 'position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible;fill:#000;stroke:none';
	const html = `<div class="mo" style="width:100%;height:100%;"><div class="mo-in" style="${IN}">` +
		svg('mo-p', `${defs}<defs><clipPath id="rPl">${o.bare ? '<path d="M-900 -900H1400V1400H-900Z"/>' : `<path d="${PLATE}"/>`}</clipPath><filter id="rB0" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="9"/></filter></defs>
			<g class="plate">${plate}<g class="shade">${shade}</g><g class="cast" clip-path="url(#rPl)"><g filter="url(#rB0)"><path class="ds"/><path class="dn"/></g></g></g>`) +
		svg('mo-l', `<defs>${grad('rgS', o.colours[0])}${grad('rgN', o.colours[1])}<filter id="rB" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>
			<clipPath id="rCs"><path class="ds"/></clipPath><clipPath id="rCn"><path class="dn"/></clipPath><clipPath id="rEnd"><path class="edge"/></clipPath><clipPath id="rRev"><circle class="r0"/><circle class="r1"/></clipPath></defs>
			<g class="rig"><g clip-path="url(#rEnd)">
			<path id="rN" class="n dn" fill="url(#rgN)"/><g clip-path="url(#rCn)" opacity=".5"><g filter="url(#rB)"><path class="ds sh"/></g></g>
			<path id="rS" class="s ds" fill="url(#rgS)"/><g clip-path="url(#rCs)" opacity=".5"><g filter="url(#rB)"><path class="nf sh"/></g></g>
			<path class="n nf" fill="url(#rgN)"/><g clip-path="url(#rCn)" opacity=".5"><g filter="url(#rB)"><path class="mid sh"/></g></g><path class="mid" fill="url(#rgS)"/></g></g><g class="full" clip-path="url(#rRev)">${letters}</g><g class="cells" transform="${tf}"></g><g class="after">${after}</g>`) +
		svg('mo-s', `<path class="ds" fill="url(#rgS)"/>`) + svg('mo-n', `<path class="dn" fill="url(#rgN)"/>`) + `</div></div>`;
	/* names of its own, so that two icons in one window never take each other's colours */
	const own = 'ic' + (motion.count = (motion.count || 0) + 1) + '-', mine = s => s.replace(/ id="/g, ` id="${own}`).replace(/url\(#/g, `url(#${own}`);
	host.innerHTML = mine(html);
	const $ = s => host.querySelector(s), $$ = s => [...host.querySelectorAll(s)], el = { inn: $('.mo-in'), p: $('.mo-p'), l: $('.mo-l'), s: $('.mo-s'), n: $('.mo-n'), plate: $('.plate'), shade: $('.shade'), cast: $('.cast'), rig: $('.rig'), full: $('.full'), cells: $('.cells'), after: $('.after'), edge: $('.edge') };
	const ds = $$('.ds'), dn = $$('.dn'), nf = $$('.nf'), mid = $$('.mid'), rs = $$('.r0,.r1'), show = (e, v) => e.setAttribute('opacity', v), vis = (e, b) => { e.style.display = b ? '' : 'none'; };
	const merged = o.corners !== 'open', capOf = p => o.loop || (merged && p.high) ? 'round' : ['flat', 'slant', 'bevel'].includes(o.ends) ? o.ends : 'round';

	/* the squares of the pixel fade */
	const cells = [];
	if (pixels) {
		let c = '', q = 0;
		TIPS.filter(p => p.high ? !merged : !o.topOnly).forEach(p => {
			const w = p.l === 'S' ? SW : NW, a = w / o.count, n = Math.floor((ROOM + pad) / a), from = p.g > 0 ? 512 - ROOM : ROOM, start = from + p.g * (ROOM + pad - n * a), dig = o.grid[q++];
			const box = (x, y, l, h) => { const lo = Math.min(x, x + p.g * l); return p.l === 'S' ? { x: lo, y, width: l, height: h } : { x: y, y: lo, width: h, height: l }; };
			const add = (b, more) => { c += `<rect fill="url(#${own}rg${p.l})"/>`; cells.push({ b, ...more }); };
			add(() => box(from - p.g, p.at - w / 2, Math.abs(start - from) + 1.2, w), { a: 1, at: 0, still: 1 });
			for (let i = 0; i < n; i++) for (let k = 0; k < (o.style === 'bars' ? 1 : o.count); k++) {
				const t = (i + .5) / n, x = start + p.g * i * a, y = p.at - w / 2 + k * a, r = Math.abs(Math.sin((i * 12.9 + k * 78.2 + p.at + p.g) * 43758.5)) % 1;
				add(v => {
					if (o.style === 'bars') return box(x, y, a * lerp(1.04, Math.max(.12, .92 - t), v), w);
					const m = o.style === 'shrink' ? a * Math.min(.46, t * .46) * v : -.35 * (1 - v);
					return box(x + p.g * (m + (dig[i * o.count + k] === '0' ? v * a * .9 : 0)), y + m, a - 2 * m, a - 2 * m);
				}, { a: +dig[i * o.count + k] / 6, at: (1 - t) * .5 + r * .22 });
			}
		});
		el.cells.innerHTML = c;
		[...el.cells.children].forEach((e, i) => { cells[i].e = e; });
	}

	const dissolves = p => pixels && (p.high ? !merged : !o.topOnly);
	/* the letters from whole pieces, all drawn the same way round. Woven, the N is taller than the S; as a pair they share one height and stand closer */
	const shape = u => {
		const L = (a, b) => lerp(a, b, u), r = 78.5, h = SW / 2, w = NW / 2, x0 = L(99, 128), x1 = L(413, 384), top = L(38, 100.5), foot = L(474, 411.5), cl = L(115.5, 213), cr = L(396.5, 299);
		const rect = (a, b, c, d) => `M${a} ${b}V${d}H${c}V${b}Z`, R = r + h, q = r - h, right = cr + R, left = cl - R, d = Math.hypot(x1 - x0, foot - top), nx = (foot - top) / d * w, ny = (x1 - x0) / d * w;
		const S = `M${cl} ${177.5 - R}A${R} ${R} 0 0 0 ${cl} ${177.5 + R}V${177.5 + q}A${q} ${q} 0 0 1 ${cl} ${177.5 - q}ZM${cr} ${334.5 + R}A${R} ${R} 0 0 0 ${cr} ${334.5 - R}V${334.5 - q}A${q} ${q} 0 0 1 ${cr} ${334.5 + q}Z`
			+ rect(cl - .5, 99 - h, right - 89.5, 99 + h) + rect(cl - .5, 256 - h, cr + .5, 256 + h) + rect(left + 89.5, 413 - h, cr + .5, 413 + h);
		const N = `M${x0 - nx} ${top + ny}L${x1 - nx} ${foot + ny}A${w} ${w} 0 0 0 ${x1 + nx} ${foot - ny}L${x0 + nx} ${top - ny}A${w} ${w} 0 0 0 ${x0 - nx} ${top + ny}Z` + rect(x1 - w, top + 137, x1 + w, foot) + rect(x0 - w, top, x0 + w, foot - 137);
		const at = [[99, right - 89.5, right], [413, left + 89.5, left], [x1, top + 137, top - w], [x0, foot - 137, foot + w]];
		return { S, N, tips: TIPS.map((p, i) => ({ ...p, at: at[i][0], cut: at[i][1], level: at[i][2] })) };
	};
	const tip = (p, end) => {
		const cap = capOf(p), w = p.l === 'S' ? SW : NW, h = w / 2, len = (end - p.cut) * p.g;
		if (len <= .1) return '';
		const c = Math.min(len, cap === 'flat' || end * p.g > (p.g > 0 ? 512 + pad - .5 : pad - .5) ? 0 : cap === 'bevel' ? h * .45 : h), P = (x, y) => p.l === 'S' ? `${x.toFixed(1)} ${y.toFixed(1)}` : `${y.toFixed(1)} ${x.toFixed(1)}`;
		const a = p.at - h, b = p.at + h, z = end - p.g * c, e = p.cut + p.g * Math.min(3, len), i = p.cut - 3 * p.g;
		/* the upper two run against their letter's direction: a small bridge, drawn twice, keeps the join closed */
		const bridge = p.high ? `M${P(i, b)}L${P(e, b)}L${P(e, a)}L${P(i, a)}Z`.repeat(2) : '', base = `${bridge}M${P(p.cut - p.g, a)}L`;
		if (!c) return `${base}${P(end, a)}L${P(end, b)}L${P(p.cut - p.g, b)}Z`;
		if (cap === 'bevel') return `${base}${P(z, a)}L${P(end, a + c)}L${P(end, b - c)}L${P(z, b)}L${P(p.cut - p.g, b)}Z`;
		if (cap === 'slant') { const s = p.g < 0 === (p.l === 'S'); return `${base}${P(p.l === 'S' ? (p.g > 0 ? z : end) : (p.g > 0 ? end : z), a)}L${P(p.l === 'S' ? (p.g > 0 ? end : z) : (p.g > 0 ? z : end), b)}L${P(p.cut - p.g, b)}Z`; }
		return `${base}${P(z, a)}A${c === h ? h : c} ${h} ${p.l === 'S' ? 0 : 0} 0 ${(p.g > 0) === (p.l === 'S') ? 1 : 0} ${P(z, b)}L${P(p.cut - p.g, b)}Z`.replace(/A(\S+) (\S+)/, (m, x, y) => p.l === 'S' ? `A${x} ${y}` : `A${y} ${x}`);
	};
	/* one moment. S, N: x, rot, s; G: size of both; plate: scale, opacity; pull: the N's ends drawn in; above: they lie over the S; weave: the S's middle bar over the N; pair: 0 woven, 1 two letters of one height; tips: 0 plain, 1 where the mix wants them; reveal: the finished letters; px: the pixels */
	const pose = m => {
		const goal = p => o.loop || (merged && p.high) ? p.join : pixels || o.ends === 'edge' || (o.topOnly && !p.high) ? (p.g > 0 ? 512 + pad + (dissolves(p) ? 0 : 40) : -pad - (dissolves(p) ? 0 : 40)) : p.level;
		const G = shape(m.pair || 0), T = { S: '', N: '' };
		G.tips.forEach(p => { T[p.l] += tip(p, p.l === 'N' ? lerp(lerp(p.level, goal(p), m.tips), p.in, m.pull) : lerp(p.level, goal(p), m.tips)); });
		ds.forEach(e => e.setAttribute('d', G.S + T.S)); dn.forEach(e => e.setAttribute('d', G.N + T.N)); nf.forEach(e => e.setAttribute('d', G.N + (m.above ? T.N : '')));
		mid.forEach(e => e.setAttribute('d', m.weave > 0 ? `M192 229.5H${192 + 128 * m.weave}V282.5H192Z` : ''));
		const M = q => `translate(${256 + q.x * m.G} ${256 + (q.y || 0) * m.G}) scale(${size * m.G * q.s}) rotate(${q.rot}) translate(-256 -256)`, a = M(m.S), b = M(m.N);
		[...ds, ...mid].forEach(e => e.setAttribute('transform', a)); [...dn, ...nf].forEach(e => e.setAttribute('transform', b));
		$$('.sh').forEach(e => e.setAttribute('transform', `translate(3 6) ${e.classList.contains('nf') ? b : a}`));
		const settled = m.reveal >= 1;
		vis(el.rig, !settled); vis(el.full, m.reveal > 0); vis(el.after, m.px >= 1); vis(el.cells, pixels && settled && m.px < 1);
		show(el.rig, m.show); show(el.shade, m.reveal); show(el.cast, o.bare ? 0 : .5 * (1 - m.reveal) * m.show * clamp(m.plate.o));
		el.cast.firstElementChild.setAttribute('transform', `translate(${lerp(4, 22, m.lift)} ${lerp(9, 40, m.lift)})`);
		const R = 760 * m.reveal, cs = merged ? [[NX[1], SY[0]], o.loop ? [NX[0], SY[1]] : [NX[1], SY[0]]] : [[256, 256], [256, 256]];
		rs.forEach((e, i) => { e.setAttribute('cx', cs[i][0]); e.setAttribute('cy', cs[i][1]); e.setAttribute('r', R); });
		el.edge.setAttribute('d', m.tips > 0 && m.G === 1 && !m.S.x ? (o.bare ? 'M0 0H512V512H0Z' : PLATE) : 'M-2000 -2000H2500V2500H-2000Z');
		el.plate.setAttribute('transform', `translate(256 256) scale(${m.plate.s}) translate(-256 -256)`); show(el.plate, clamp(m.plate.o));
		if (pixels && settled && m.px < 1) cells.forEach(c => {
			const v = c.still ? 0 : inOut(ramp(m.px, c.at, c.at + .26)), b = c.b(v);
			for (const k in b) c.e.setAttribute(k, b[k].toFixed(2));
			c.e.setAttribute('opacity', lerp(1, c.a, v));
		});
	};
	const REST = { S: { x: 0, rot: 0, s: 1 }, N: { x: 0, rot: 0, s: 1 }, G: 1, lift: 0, show: 1, plate: { s: 1, o: 1 }, tips: 1, reveal: 1, px: 1, pull: 0, above: 0, weave: 1, pair: 0 };
	/* the width is told, not asked for: asking in every frame, after the drawing has changed, makes the browser lay the page out each time */
	let wide = host.clientWidth;
	const view = host.ownerDocument.defaultView;
	if (view && view.ResizeObserver) new view.ResizeObserver(() => { wide = host.clientWidth; }).observe(host);
	const unit = () => (wide || 512) / 512;
	const flat = () => { host.firstElementChild.style.perspective = `${1100 * unit()}px`; el.inn.style.transform = ''; [el.p, el.l, el.s, el.n].forEach(e => { e.style.transform = ''; e.style.opacity = ''; }); vis(el.s, 0); vis(el.n, 0); };

	/* S from the left, N lying down from the right; the N draws its ends in, turns on top of the S and shoots them out behind it; both drop on the plate; the ends run out and break up */
	const INTRO = pixels ? 2700 : 2150;
	const intro = (t, there) => {
		flat();
		const turn = ramp(t, 800, 1180), land = 1560;
		pose({
			S: { x: lerp(-460, 0, outC(ramp(t, 0, 640))) - 26 * hit(t, 520, 420), rot: lerp(-14, 0, outC(ramp(t, 0, 700))) + 9 * hit(t, 1170, 520, 3), s: 1 },
			N: { x: lerp(460, 0, outC(ramp(t, 60, 660))) + 12 * hit(t, 560, 380), rot: turn < 1 ? lerp(-90 - 14 * inOut(ramp(t, 640, 800)), 0, turn ** 1.9) : 10 * hit(t, 1180, 520, 3), s: 1 + .08 * Math.sin(Math.PI * clamp(ramp(t, 660, 1190))) },
			G: lerp(1.12, 1, inQ(ramp(t, land - 190, land))) - .035 * hit(t, land, 320), lift: 1 - inQ(ramp(t, land - 190, land)), show: ramp(t, 0, 160),
			plate: there ? { s: 1 - .03 * hit(t, land, 320), o: ramp(t, 0, 200) } : { s: lerp(.5, 1, back(ramp(t, 1200, 1500))) - .04 * hit(t, land, 320), o: ramp(t, 1200, 1300) },
			pull: t < 1100 ? inOut(ramp(t, 640, 860)) : 1 - back(ramp(t, 1190, 1400)), above: t < 1186, weave: outC(ramp(t, 1180, 1330)),
			tips: inOut(ramp(t, 1620, 1820)), reveal: t < 1800 ? 0 : inOut(ramp(t, 1800, 2080)), px: pixels ? ramp(t, 2020, 2700) : t >= 2080 ? 1 : 0,
		});
	};
	/* the magnet: t runs from 0 (closed) to MAGNET (open); tilt: where the mouse is, -1 to 1; held: the letters come apart out of the lift */
	const MAGNET = 1050, shadeUp = (mx, my, b) => el.shade.setAttribute('transform', `translate(${(6 - 10 * mx) * b} ${(16 - 8 * my) * b})`);
	const magnet = (mode, t, [mx, my] = [0, 0], held = false) => {
		flat();
		const Z = (e, z, s = 1) => { e.style.transform = `translateZ(${z * unit()}px) scale(${s})`; };
		/* first the way back: pixels, corner, ends; then the N lets go */
		const loose = { ...REST, px: pixels ? 1 - ramp(t, 0, 170) : t < 60 ? 1 : 0, reveal: 1 - ramp(t, 120, 240), tips: 1 - ramp(t, 200, 320), pull: t < 420 ? inOut(ramp(t, 260, 400)) : 1 - outC(ramp(t, 520, 760)), above: t > 410, weave: 1 - ramp(t, 280, 400) };
		if (mode === 'apart') {
			const u = back(ramp(t, 400, 1000)), v = outC(ramp(t, 400, 1000));
			pose({ ...loose, pair: v, S: { x: -124 * u, rot: -8 * hit(t, 400, 600), s: lerp(1, .68, v) }, N: { x: 118 * u, rot: 8 * hit(t, 400, 600), s: lerp(1, .68, v) }, lift: held ? .35 : v * .35 });
			const w = held ? 1 : outC(ramp(t, 0, 800));
			el.inn.style.transform = `scale(${1 + .07 * w}) rotateX(${-16 * my * w}deg) rotateY(${18 * mx * w}deg)`; Z(el.l, 78 * w); if (held) { shadeUp(mx, my, 1); show(el.shade, .7 * loose.reveal); }
		} else if (mode === 'layers') {
			const u = inOut(ramp(t, 300, 1050)), x = t > 410;
			pose(loose);
			vis(el.s, x); vis(el.n, x); el.l.style.opacity = x ? 0 : 1; show(el.cast, o.bare ? 0 : .5 * ramp(t, 120, 240) * (1 - .35 * u));
			el.inn.style.transform = `scale(${lerp(1, .74, u)}) rotateX(${(54 - 8 * my) * u}deg) rotateZ(${(-38 + 12 * mx) * u}deg)`;
			Z(el.p, -110 * u); Z(el.s, 30 * u); Z(el.n, 170 * u);
		} else {
			const a = back(ramp(t, 0, 420)), b = back(ramp(t, 140, 620));
			pose(REST);
			el.inn.style.transform = `scale(${1 + .07 * a}) rotateX(${-16 * my * a}deg) rotateY(${18 * mx * a}deg)`;
			Z(el.p, 0); Z(el.l, 78 * b, 1); shadeUp(mx, my, b); show(el.shade, 1 - .3 * b);
		}
		if ((mode === 'apart' && !held) || mode === 'layers' || (t <= 0 && !held)) el.shade.removeAttribute('transform');
	};
	const still = () => { flat(); el.shade.removeAttribute('transform'); pose(REST); };
	still();
	return { intro, magnet, still, INTRO, MAGNET };
}

/* The icon as it lives in the plugin: plays the intro, leans after the mouse, and answers clicks: lift, letters apart, back together. A small one lifts while the mouse is on it. */
function iconPlayer(host, o) {
	const m = motion(host, o), win = host.ownerDocument.defaultView, calm = () => !!win.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const UP = 620, tilt = [0, 0], goal = [0, 0]; // UP: from here on a lifted icon stands still
	let run = 0, step = 0, open = false, drift = 0, last = 0, up = 0, on = false;
	const stop = () => { win.cancelAnimationFrame(run); win.cancelAnimationFrame(drift); drift = 0; };
	const play = (len, at, done) => {
		win.cancelAnimationFrame(run);
		if (calm()) { at(1); done && done(); return; }
		let t0 = 0;
		const f = n => { t0 = t0 || n; const u = Math.min(1, (n - t0) / len); at(u); if (u < 1) run = win.requestAnimationFrame(f); else if (done) done(); };
		run = win.requestAnimationFrame(f);
	};
	const pose = () => { if (step) { if (open) m.magnet(step === 1 ? 'lift' : 'apart', m.MAGNET, tilt, step === 2); } else if (up > 0) m.magnet('lift', up, [tilt[0] * 1.5, tilt[1] * 1.5]); };
	/* the lean never jumps to where the mouse is: it runs after it, and so does the lift of a small one. Rests when both have arrived */
	const go = () => {
		if (drift) return;
		last = 0;
		const f = n => {
			const dt = Math.min(50, last ? n - last : 16), k = 1 - Math.exp(-dt / 95), was = up;
			last = n;
			for (const i of [0, 1]) { tilt[i] += (goal[i] - tilt[i]) * k; if (Math.abs(goal[i] - tilt[i]) < .004) tilt[i] = goal[i]; }
			up = Math.max(0, Math.min(UP, up + (on ? dt * 1.3 : -dt * 1.8)));
			if (up !== was && !up && !step) m.still(); else pose();
			drift = tilt[0] !== goal[0] || tilt[1] !== goal[1] || up !== (on ? UP : 0) ? win.requestAnimationFrame(f) : 0;
		};
		drift = win.requestAnimationFrame(f);
	};
	const lean = (x, y) => { goal[0] = x; goal[1] = y; if (!calm()) go(); };
	return {
		m,
		/* wait: ms in which nothing is there yet, while the page around it comes to rest */
		intro: (wait = 0) => { step = 0; open = false; if (calm()) return m.still(); m.intro(0); play(m.INTRO + wait, u => m.intro(Math.max(0, u * (m.INTRO + wait) - wait)), m.still); },
		click: () => {
			step = (step + 1) % 3; open = false;
			if (step === 1) play(m.MAGNET, u => m.magnet('lift', u * m.MAGNET, tilt), () => { open = true; });
			else if (step === 2) play(m.MAGNET, u => m.magnet('apart', u * m.MAGNET, tilt, true), () => { open = true; });
			else play(m.MAGNET * .6, u => m.magnet('apart', (1 - u) * m.MAGNET, tilt, true), () => play(m.MAGNET * .45, u => m.magnet('lift', (1 - u) * m.MAGNET, tilt), m.still));
		},
		/* a small one that was pressed: the letters come apart and snap together again. Out of the lift when the mouse is on it, and back into it */
		burst: () => {
			if (calm() || step) return;
			const held = on || up > 0; step = 3; open = false;
			play(m.MAGNET, u => m.magnet('apart', u * m.MAGNET, tilt, held), () => play(m.MAGNET * .35, () => {}, () => play(m.MAGNET * .6, u => m.magnet('apart', (1 - u) * m.MAGNET, tilt, held), () => {
				step = 0; up = held ? UP : 0;
				if (held) { pose(); go(); } else m.still();
			})));
		},
		tilt: lean,
		/* where the mouse is, in half widths from the middle: full on the icon, and the pull fades with the distance, so nothing lets go with a jerk at the edge */
		near: (x, y) => { const r = Math.hypot(x, y), f = r <= 1 ? 1 : Math.exp(-(((r - 1) / 1.8) ** 2)) / r; lean(x * f, y * f); },
		hover: yes => { on = yes && !calm(); if (!yes) goal[0] = goal[1] = 0; go(); },
		stop,
	};
}

export { iconPlayer, motion };
