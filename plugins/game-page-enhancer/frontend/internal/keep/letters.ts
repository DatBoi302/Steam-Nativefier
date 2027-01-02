import { breaks } from '../../diag/breaks';
import { COLS, LINES, PICTURE, SIGNS, TOUCH } from './figure';

/**
 * The figure: signs grow out of one point into their places, hang there (now and then one leaves its place by a few pixels and comes home), and
 * where the mouse brushes them they turn into the picture. What was brushed heals again; who was brushed by a third opens for good.
 * A sign at home is drawn 1:1, at the exact size it has on this screen (`glyphs`, anew at every change of size), and never narrower than LEAST: where
 * the place is too small for all of them, the same figure is set in fewer signs (`signs`). That is what keeps them letters.
 */
const CW = 8, CH = 16, W = COLS * CW, H = LINES * CH; // one sign in pixels of the picture
const MW = TOUCH[0].length, MH = LINES, CELL = 16, WHO = 3;
const DRIFT = [0.5, 0.35], WHOLE = 0.3, BRUSH = 72, HOLD = 0.9, HEAL = 0.5, SPREAD = 800, ROOM = 0.92;
/** Between the feet of the one in the middle. */
const FROM = [Math.round(W * 0.44), H], FAR = Math.hypot(W * 0.56, H);
/** How far each of them follows the mouse, in parts of the height: the one in the middle stands nearest. */
const PULL = [0.016, 0.026, 0.019];
const CHARS = '.:-=+*#%@';
const INK = [0.914, 0.957, 0.969];
const FACE = '"Cascadia Mono","JetBrains Mono",Consolas,"DejaVu Sans Mono",monospace';
/** The narrowest sign that still reads as a letter, in pixels of the screen. */
const LEAST = 6;
/** The build is over after this many seconds. */
const BUILT = 4.4;

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes,uOff,uShift[${WHO}]; uniform float uScale;
vec4 at(vec2 px){ vec2 q=px/uRes*2.-1.; return vec4(q.x,-q.y,0.,1.); }
`;
const LETTER_V = `${HEAD}
layout(location=0) in vec2 aQ; layout(location=1) in vec2 aCell; layout(location=2) in vec2 aSign; layout(location=3) in vec4 aR;
uniform float uT,uNow,uPull; uniform vec2 uPtr,uSign,uTile,uCell; uniform sampler2D uPhoto,uMask; out vec2 vUv; out vec3 vCol; out float vInk;
float ease(float k){ return k<.5?4.*k*k*k:1.-pow(2.-2.*k,3.)/2.; }
// every sign has its own clock: most of the time it is at home; then it lifts off, hangs there, and settles back, a hair past its place and in again
vec3 stroll(float t){
  float every=8.+8.*aR.x, a=t/every+aR.y, n=floor(a), u=fract(a)*every/(2.6+1.2*aR.z);
  float o=smoothstep(0.,.40,u)*(1.-smoothstep(.46,.88,u))-.13*smoothstep(.72,.88,u)*(1.-smoothstep(.88,1.,u));
  float way=6.283*fract(sin(dot(vec2(n,aR.w*91.),vec2(12.99,78.23)))*43758.5);
  return vec3(vec2(cos(way),sin(way))*(.55+.45*aR.w),o);
}
void main(){
  vec2 home=(aCell+.5)*uCell, a0=vec2(${FROM[0]}.,${FROM[1]}.), way0=home-a0;
  // out of one point: up at first, then outward into its place. Those next to each other travel together
  float begin=2.5*pow(clamp(length(way0)/${FAR.toFixed(1)},0.,1.),.85)-.45+aR.x*.28, k=clamp((uT-begin)/(1.75+aR.y*.25),0.,1.), e=ease(k), i=1.-e, since=uT-begin-2.;
  vec2 a1=a0+vec2(way0.x*.10,way0.y*.62), gone2=(i*i*a0+2.*i*e*a1+e*e*home-home)*uScale;
  float ch=floor(aSign.x*smoothstep(.15,.95,e)+.5), size=mix(.45,1.,e), ink=smoothstep(0.,.22,k)*mix(.55,1.,e), turn=0.;
  float m=texture(uMask,home/vec2(${MW * CELL}.,${MH * CELL}.)).r, loose=smoothstep(0.,1.6,since)*(1.-smoothstep(0.,.35,m));
  vec3 w=stroll(uNow); vec2 off=gone2+loose*w.xy*w.z*vec2(${DRIFT[0]}*uSign.x,${DRIFT[1]}*uSign.y); turn=loose*w.z*(aR.x-.5)*.5;
  vec2 to=uPtr-home; off+=to*uScale*exp(-dot(to,to)/22000.)*uPull*loose*.07; // the mouse draws those around it a little
  // touched: denser and denser signs in the colours of the picture, until they are the picture
  vec4 ph=textureLod(uPhoto,home/vec2(${W}.,${H}.),3.2); vec3 skin=min(ph.rgb/max(ph.a,.05)*1.1+.02,1.);
  float dense=smoothstep(.04,.5,m); ch=floor(mix(ch,8.,dense*(.55+.45*aR.x))+.5); turn*=1.-dense;
  vCol=mix(vec3(${INK.join(',')}),skin,smoothstep(.05,.45,m)); size+=.5*smoothstep(.1,.6,m); ink=mix(ink,1.,dense)*(1.-smoothstep(.62,.97,m)); vInk=ink;
  // its place on the screen: whole pixels down, whole or half ones across; the half one is in the drawing of the sign
  vec2 corner=aCell*uSign; float hf=step(.25,fract(corner.x)); corner.x=floor(corner.x+.01);
  vUv=vec2((ch+aQ.x)/9.,(hf+aQ.y)/2.);
  vec2 q=(aQ-.5)*uTile*size; float s=sin(turn),c=cos(turn); q=vec2(q.x*c-q.y*s,q.x*s+q.y*c);
  gl_Position=at(uOff+uShift[int(aSign.y)]+corner+uTile*.25+off+q); if(ink<.004) gl_Position=vec4(9.,9.,9.,1.);
}`;
const LETTER_F = `#version 300 es
precision highp float; in vec2 vUv; in vec3 vCol; in float vInk; uniform sampler2D uGlyphs; out vec4 o;
void main(){ float a=texture(uGlyphs,vUv).a*vInk; o=vec4(vCol*a,a); }`;
const PHOTO_V = `${HEAD}
layout(location=0) in vec2 aQ; flat out int vWho; out vec2 vP; void main(){ vWho=gl_InstanceID; vP=aQ*vec2(${W}.,${H}.); gl_Position=at(uOff+uShift[vWho]+vP*uScale); }`;
const PHOTO_F = `#version 300 es
precision highp float; flat in int vWho; in vec2 vP; uniform sampler2D uPhoto,uMask; uniform vec2 uCell; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){
  ivec2 c=clamp(ivec2(vP/${CELL}.),ivec2(0),ivec2(${MW - 1},${MH - 1})); if(int(texelFetch(uMask,c,0).g*255.+.5)!=vWho) discard;
  float m=texture(uMask,vP/vec2(${MW * CELL}.,${MH * CELL}.)).r; if(m<.004) discard;
  float g=.22*h(floor(vP/uCell))+.78*n(vP/22.), a=smoothstep(0.,.55,max(m-.30,0.)*2.25-g); // sign by sign at first, then it closes
  o=(a>.98?texture(uPhoto,vP/vec2(${W}.,${H}.),-.6):textureLod(uPhoto,vP/vec2(${W}.,${H}.),(1.-a)*4.))*a;
}`;

type GL = WebGL2RenderingContext;
function program(gl: GL, v: string, f: string) {
	const p = gl.createProgram()!;
	for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
		const h = gl.createShader(t)!;
		gl.shaderSource(h, s);
		gl.compileShader(h);
		gl.attachShader(p, h);
		if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(h) ?? 'shader');
	}
	gl.linkProgram(p);
	const u: Record<string, WebGLUniformLocation | null> = {};
	for (let i = 0; i < (gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0); i++) {
		const name = gl.getActiveUniform(p, i)!.name;
		u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
	}
	return { p, u };
}

export type Figure = NonNullable<Awaited<ReturnType<typeof makeFigure>>>;

/** null: this PC cannot draw it (no WebGL 2); the caller shows the picture as it is. */
export async function makeFigure(cv: HTMLCanvasElement, calm = false) {
	const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
	if (!gl) return null;
	const doc = cv.ownerDocument;
	const im = doc.createElement('img');
	im.src = PICTURE;
	await im.decode();
	const letters = program(gl, LETTER_V, LETTER_F);
	const photo = program(gl, PHOTO_V, PHOTO_F);
	const texture = (unit: number, min: number) => {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
	};
	gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
	texture(0, gl.LINEAR_MIPMAP_LINEAR);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
	gl.generateMipmap(gl.TEXTURE_2D);
	texture(1, gl.LINEAR);
	texture(2, gl.LINEAR);

	const who = new Uint8Array(MW * MH), on = new Uint8Array(MW * MH), all = new Array<number>(WHO).fill(0);
	TOUCH.forEach((l, j) => [...l].forEach((c, i) => {
		const n = +c - 1, k = j * MW + i;
		who[k] = n % WHO;
		if (n < WHO) (on[k] = 1), all[n]++;
	}));
	/** The mean sign of the 9 x 5 around one: what stands out from it (eyes, nose) is drawn a little stronger on a coarser grid, or it would be lost. */
	function around(y: number, x: number): number {
		let sum = 0, n = 0;
		for (let j = y - 2; j <= y + 2; j++) for (let i = x - 4; i <= x + 4; i++) if ((SIGNS[j]?.[i] ?? ' ') !== ' ') (sum += CHARS.indexOf(SIGNS[j][i])), n++;
		return n ? sum / n : 0;
	}
	/** The signs on a grid that is `r` times as coarse as the one they were made on. */
	function signs(r: number): number[] {
		const out: number[] = [], add = (i: number, j: number, c: number) => {
			const k = Math.min(MH - 1, ((j + 0.5) * r) | 0) * MW + Math.min(MW - 1, ((i + 0.5) * r) >> 1);
			out.push(i, j, c, who[k], Math.random(), Math.random(), Math.random(), Math.random());
		};
		if (r === 1) SIGNS.forEach((l, j) => [...l].forEach((c, i) => c !== ' ' && add(i, j, CHARS.indexOf(c))));
		else
			for (let j = 0; j * r < LINES; j++)
				for (let i = 0; i * r < COLS; i++) {
					let sum = 0, room = 0;
					for (let y = Math.floor(j * r); y < (j + 1) * r; y++)
						for (let x = Math.floor(i * r); x < (i + 1) * r; x++) {
							const part = (Math.min(y + 1, (j + 1) * r) - Math.max(y, j * r)) * (Math.min(x + 1, (i + 1) * r) - Math.max(x, i * r)), c = SIGNS[y]?.[x] ?? ' ';
							if (c !== ' ') (room += part), (sum += part * CHARS.indexOf(c));
						}
					if (room <= 0.42 * r * r) continue;
					const v = sum / room, near = around(Math.round((j + 0.5) * r), Math.round((i + 0.5) * r));
					add(i, j, Math.max(0, Math.min(CHARS.length - 1, Math.round(v + 0.6 * (v - near)))));
				}
		return out;
	}
	let count = 0, coarse = 0;
	const buffer = (a: number[]) => {
		const b = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, b);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW);
		return b;
	};
	gl.bindVertexArray(gl.createVertexArray());
	buffer([0, 0, 1, 0, 0, 1, 1, 1]);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	const held = buffer([]);
	for (const [l, n, o] of [[1, 2, 0], [2, 2, 8], [3, 4, 16]]) {
		gl.enableVertexAttribArray(l);
		gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, o);
		gl.vertexAttribDivisor(l, 1);
	}

	const mask = new Float32Array(MW * MH), want = new Float32Array(MW * MH), until = new Float32Array(MW * MH), up = new Uint8Array(MW * MH * 2);
	who.forEach((n, k) => (up[k * 2 + 1] = n));
	let now = 0, pressed = -1, pull = 0, ptr: number[] | null = null, last: number[] | null = null;
	let cw = 5, ch = 10, ox = 0, oy = 0, tile = [0, 0], dpr = 1, scale = 1;
	const fin = new Array<number>(WHO).fill(-1), share = new Array<number>(WHO).fill(0), from = [...Array(WHO)].map(() => [W / 2, H / 2]);
	const lean = [0, 0], soft = [W / 2, H / 2], shift = new Float32Array(WHO * 2);

	/** The signs as this screen shows them: one row on whole pixels, one half a pixel further right. */
	function glyphs() {
		tile = [Math.ceil(cw) * 2, ch * 2];
		const c = doc.createElement('canvas'), [tw, th] = tile;
		c.width = tw * CHARS.length;
		c.height = th * 2;
		const x = c.getContext('2d')!;
		x.font = `400 100px ${FACE}`;
		x.font = `400 ${(100 * cw) / x.measureText('M').width}px ${FACE}`;
		x.fillStyle = '#fff';
		x.textBaseline = 'alphabetic';
		[...CHARS].forEach((q, i) => [0, 1].forEach((half) => {
			x.save();
			x.beginPath();
			x.rect(i * tw, half * th, tw, th);
			x.clip();
			x.fillText(q, i * tw + tw / 4 + half / 2, half * th + th / 4 + Math.round(ch * 0.78));
			x.restore();
		}));
		gl!.activeTexture(gl!.TEXTURE1);
		gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, c);
	}
	/** Width and height of the place in CSS pixels. */
	function size(w: number, h: number, ratio: number) {
		dpr = ratio;
		cv.width = Math.round(w * dpr);
		cv.height = Math.round(h * dpr);
		const wide = Math.min(cv.width * ROOM, (cv.height * ROOM * COLS) / LINES / 2), cols = Math.min(COLS, Math.max(40, Math.floor(wide / LEAST)));
		cw = cols === COLS ? Math.floor((2 * wide) / COLS) / 2 : LEAST;
		ch = cw * 2;
		scale = (cols * cw) / W;
		ox = Math.round((cv.width - W * scale) / 2);
		oy = Math.round((cv.height - H * scale) / 2);
		if (coarse !== COLS / cols) {
			coarse = COLS / cols;
			const data = signs(coarse);
			count = data.length / 8;
			gl!.bindBuffer(gl!.ARRAY_BUFFER, held);
			gl!.bufferData(gl!.ARRAY_BUFFER, new Float32Array(data), gl!.STATIC_DRAW);
		}
		glyphs();
	}
	/** CSS pixels -> the picture, as the one under the mouse stands now. */
	function spot(x: number, y: number) {
		const s = scale, p = [(x * dpr - ox) / s, (y * dpr - oy) / s];
		const k = Math.min(MH - 1, Math.max(0, (p[1] / CELL) | 0)) * MW + Math.min(MW - 1, Math.max(0, (p[0] / CELL) | 0)), n = who[k];
		return [p[0] - shift[n * 2] / s, p[1] - shift[n * 2 + 1] / s];
	}
	function brush(a: number[], b: number[]) {
		const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (BRUSH * 0.25)));
		for (let s = 1; s <= n; s++) {
			const x = a[0] + ((b[0] - a[0]) * s) / n, y = a[1] + ((b[1] - a[1]) * s) / n;
			for (let j = Math.max(0, ((y - BRUSH) / CELL) | 0); j <= Math.min(MH - 1, ((y + BRUSH) / CELL) | 0); j++)
				for (let i = Math.max(0, ((x - BRUSH) / CELL) | 0); i <= Math.min(MW - 1, ((x + BRUSH) / CELL) | 0); i++) {
					const q = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - y) / BRUSH, f = q >= 1 ? 0 : Math.min(1, (1 - q) * 2.6), k = j * MW + i;
					if (f > 0.02 && f >= want[k] * 0.9) (want[k] = Math.max(want[k], f)), (until[k] = now + HOLD + (((i * 7919 + j * 104729) % 97) / 97) * 0.8);
				}
		}
	}
	const settled = () => !breaks.keep && pressed >= 0 && (calm || now - pressed > BUILT);
	const open = (n: number) => fin[n] < 0 && ((fin[n] = now), (from[n] = ptr ?? [((n + 0.5) / WHO) * W, H / 2]));

	function step(dt: number) {
		now += dt;
		const T = pressed < 0 ? -1 : calm ? 99 : now - pressed, seen = new Array<number>(WHO).fill(0);
		for (let j = 0, k = 0; j < MH; j++)
			for (let i = 0; i < MW; i++, k++) {
				const n = who[k];
				if (fin[n] >= 0) {
					if (calm || now - fin[n] > Math.hypot((i + 0.5) * CELL - from[n][0], (j + 0.5) * CELL - from[n][1]) / SPREAD) want[k] = 1;
				} else if (now > until[k] && want[k] > 0) want[k] = Math.max(0, want[k] - dt * HEAL);
				mask[k] += (want[k] - mask[k]) * (1 - Math.exp(-dt * (want[k] > mask[k] ? (fin[n] >= 0 ? 2.9 : 7) : 6)));
				if (mask[k] > 0.5 && on[k]) seen[n]++;
				up[k * 2] = Math.min(255, mask[k] * 256);
			}
		seen.forEach((v, n) => (share[n] = v / all[n]) >= WHOLE && open(n));
		const live = pressed < 0 || calm ? 0 : Math.min(1, Math.max(0, (T - 3.2) / 2.5)), go = (a: number, b: number, r: number) => a + (b - a) * (1 - Math.exp(-dt * r));
		const s = scale;
		for (const i of [0, 1]) {
			const aim = last && live ? Math.max(-1, Math.min(1, (last[i] * dpr) / ([cv.width, cv.height][i] / 2) - 1)) : 0;
			lean[i] = go(lean[i], aim * live, 2.2);
			if (ptr) soft[i] = go(soft[i], ptr[i], 6);
			// whole pixels: half of one would blur every sign
			for (let n = 0; n < WHO; n++) shift[n * 2 + i] = Math.round(lean[i] * PULL[n] * H * s * (i ? 0.6 : 1));
		}
		pull = go(pull, ptr && live ? 1 : 0, 3);
		draw(T);
	}
	function draw(T: number) {
		const g = gl!;
		g.viewport(0, 0, cv.width, cv.height);
		g.clearColor(0, 0, 0, 0);
		g.clear(g.COLOR_BUFFER_BIT);
		if (pressed < 0) return;
		g.activeTexture(g.TEXTURE2);
		g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
		g.texImage2D(g.TEXTURE_2D, 0, g.RG8, MW, MH, 0, g.RG, g.UNSIGNED_BYTE, up);
		g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		g.enable(g.BLEND);
		g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
		for (const q of [photo, letters]) {
			const u = q.u;
			g.useProgram(q.p);
			g.uniform2f(u.uRes, cv.width, cv.height);
			g.uniform2f(u.uOff, ox, oy);
			g.uniform2fv(u.uShift, shift);
			g.uniform1f(u.uScale, scale);
			g.uniform2f(u.uCell, CW * coarse, CH * coarse);
			g.uniform1i(u.uPhoto, 0);
			g.uniform1i(u.uMask, 2);
			if (q === letters) {
				g.uniform1i(u.uGlyphs, 1);
				g.uniform1f(u.uT, T);
				g.uniform1f(u.uNow, calm ? 0 : now);
				g.uniform1f(u.uPull, pull);
				g.uniform2f(u.uPtr, soft[0], soft[1]);
				g.uniform2f(u.uSign, cw, ch);
				g.uniform2f(u.uTile, tile[0], tile[1]);
			}
			g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, q === photo ? WHO : count);
		}
	}
	return {
		size,
		step,
		press() {
			for (const a of [mask, want, until]) a.fill(0);
			fin.fill(-1);
			share.fill(0);
			pressed = now;
			ptr = null;
		},
		move(x: number, y: number) {
			const p = spot(x, y);
			if (settled()) brush(ptr ?? p, p);
			ptr = p;
			last = [x, y];
		},
		leave() {
			ptr = last = null;
		},
		openAll: () => settled() && fin.forEach((_, n) => open(n)),
		opened: () => fin.every((f) => f >= 0 && now - f > 2),
		state: (): { now: number; built: boolean; share: number[]; open: boolean[]; sign: number[]; at: number[]; count: number; error: number } => ({ now, built: settled(), share: [...share], open: fin.map((f) => f >= 0), sign: [cw, ch], at: [ox, oy], count, error: gl.getError() }),
		end: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
	};
}
