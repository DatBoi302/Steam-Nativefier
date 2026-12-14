/**
 * Built-in notification sounds: small original effects synthesised with the Web Audio API, rendered once with an
 * OfflineAudioContext, normalised, encoded as a 16-bit WAV and kept as a blob URL; plus a few short recordings shipped as base64
 * inside the bundle (`builtinSoundFiles.ts`, nothing to download). They appear in the sound list as `builtin:<id>`.
 */

import { XBOX360_MP3 } from './builtinSoundFiles';

type Voice = { freq: number; at: number; dur: number; type?: OscillatorType; gain?: number; to?: number; attack?: number; filter?: number; partials?: number[] };

const RATE = 44100;

function voice(ctx: OfflineAudioContext, v: Voice) {
	const parts = v.partials ?? [1];
	parts.forEach((ratio, i) => {
		const osc = ctx.createOscillator();
		osc.type = v.type ?? 'sine';
		osc.frequency.setValueAtTime(v.freq * ratio, v.at);
		if (v.to) osc.frequency.exponentialRampToValueAtTime(v.to * ratio, v.at + v.dur);
		const g = ctx.createGain();
		const peak = (v.gain ?? 0.5) / (1 + i * 1.6); // higher partials quieter
		const attack = v.attack ?? 0.004;
		g.gain.setValueAtTime(0.0001, v.at);
		g.gain.exponentialRampToValueAtTime(peak, v.at + attack);
		g.gain.exponentialRampToValueAtTime(0.0001, v.at + v.dur);
		let node: AudioNode = osc;
		if (v.filter) {
			const f = ctx.createBiquadFilter();
			f.type = 'lowpass';
			f.frequency.value = v.filter;
			osc.connect(f);
			node = f;
		}
		node.connect(g).connect(ctx.destination);
		osc.start(v.at);
		osc.stop(v.at + v.dur + 0.05);
	});
}

const BELL = [1, 2.76, 5.4]; // an inharmonic stack: reads as a struck bell

/** Either synthesised (`build`, rendered for `seconds`) or a recording shipped in the bundle (`mp3`, base64). */
export type BuiltinSound = { id: string; label: string; seconds: number; build?: (ctx: OfflineAudioContext) => void; mp3?: string };

export const BUILTIN_SOUNDS: BuiltinSound[] = [
	{ id: 'xbox360', label: 'Xbox 360', seconds: 0, mp3: XBOX360_MP3 },
	{
		id: 'chime',
		label: 'Chime',
		seconds: 1.6,
		build: (c) => {
			voice(c, { freq: 1318.5, at: 0, dur: 1.4, gain: 0.5, partials: BELL });
			voice(c, { freq: 1975.5, at: 0.11, dur: 1.2, gain: 0.35, partials: BELL });
		},
	},
	{
		id: 'trophy',
		label: 'Trophy',
		seconds: 1.5,
		build: (c) => {
			[1046.5, 1318.5, 1568].forEach((f, i) => voice(c, { freq: f, at: i * 0.09, dur: 1.1 - i * 0.1, gain: 0.42, partials: BELL }));
			[3136, 3951, 4699].forEach((f, i) => voice(c, { freq: f, at: 0.3 + i * 0.05, dur: 0.7, gain: 0.08 }));
		},
	},
	{
		id: 'levelup',
		label: 'Level Up',
		seconds: 1.1,
		build: (c) => {
			[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => voice(c, { freq: f, at: i * 0.085, dur: i === 3 ? 0.7 : 0.2, type: 'triangle', gain: 0.45, attack: 0.006 }));
			voice(c, { freq: 2093, at: 0.255, dur: 0.6, gain: 0.12 });
		},
	},
	{
		id: 'coin',
		label: 'Coin',
		seconds: 0.6,
		build: (c) => {
			voice(c, { freq: 987.77, at: 0, dur: 0.08, type: 'square', gain: 0.22, attack: 0.002 });
			voice(c, { freq: 1318.5, at: 0.075, dur: 0.42, type: 'square', gain: 0.22, attack: 0.002 });
		},
	},
	{
		id: 'fanfare',
		label: 'Fanfare',
		seconds: 1.5,
		build: (c) => {
			[392, 523.25, 659.25].forEach((f) => voice(c, { freq: f, at: 0, dur: 0.18, type: 'sawtooth', gain: 0.2, filter: 2200, attack: 0.01 }));
			[523.25, 659.25, 783.99, 1046.5].forEach((f) => voice(c, { freq: f, at: 0.2, dur: 1.1, type: 'sawtooth', gain: 0.17, filter: 2600, attack: 0.02 }));
		},
	},
	{
		id: 'sparkle',
		label: 'Sparkle',
		seconds: 1.0,
		build: (c) => {
			[2637, 3322, 2093, 3951, 3136, 4186, 3520].forEach((f, i) => voice(c, { freq: f, at: i * 0.055, dur: 0.38, gain: 0.2, partials: [1, 2] }));
		},
	},
	{
		id: 'soft',
		label: 'Soft Ping',
		seconds: 0.7,
		build: (c) => {
			voice(c, { freq: 880, at: 0, dur: 0.22, gain: 0.4, attack: 0.01 });
			voice(c, { freq: 1318.5, at: 0.13, dur: 0.5, gain: 0.4, attack: 0.01 });
		},
	},
	{
		id: 'marimba',
		label: 'Marimba',
		seconds: 1.0,
		build: (c) => {
			[659.25, 830.6, 987.77, 1318.5].forEach((f, i) => voice(c, { freq: f, at: i * 0.1, dur: i === 3 ? 0.6 : 0.3, gain: 0.5, attack: 0.002, partials: [1, 4] }));
		},
	},
	{
		id: 'sonar',
		label: 'Sonar',
		seconds: 1.8,
		build: (c) => {
			[0, 0.5, 1.0].forEach((t, i) => voice(c, { freq: 1046.5, to: 990, at: t, dur: 0.7, gain: 0.5 / (1 + i * 1.2), attack: 0.004, filter: 3200 }));
		},
	},
	{
		id: 'glass',
		label: 'Glass',
		seconds: 1.2,
		build: (c) => {
			voice(c, { freq: 2349, at: 0, dur: 0.9, gain: 0.4, attack: 0.001, partials: [1, 2.32, 4.25] });
			voice(c, { freq: 3136, at: 0.12, dur: 0.7, gain: 0.3, attack: 0.001, partials: [1, 2.32, 4.25] });
		},
	},
	{
		id: 'bubble',
		label: 'Bubbles',
		seconds: 0.7,
		build: (c) => {
			voice(c, { freq: 420, to: 1150, at: 0, dur: 0.12, gain: 0.6, attack: 0.004 });
			voice(c, { freq: 520, to: 1500, at: 0.16, dur: 0.1, gain: 0.5, attack: 0.004 });
			voice(c, { freq: 700, to: 1700, at: 0.3, dur: 0.14, gain: 0.45, attack: 0.004 });
		},
	},
	{
		id: 'chip',
		label: 'Chiptune',
		seconds: 0.9,
		build: (c) => {
			[523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((f, i) => voice(c, { freq: f, at: i * 0.06, dur: i === 5 ? 0.4 : 0.07, type: 'square', gain: 0.2, attack: 0.002 }));
		},
	},
	{
		id: 'harp',
		label: 'Harp',
		seconds: 1.8,
		build: (c) => {
			[392, 493.9, 587.3, 783.99, 987.77, 1174.7, 1568].forEach((f, i) => voice(c, { freq: f, at: i * 0.07, dur: 1.2 - i * 0.08, type: 'triangle', gain: 0.4, attack: 0.003, partials: [1, 2] }));
		},
	},
	{
		id: 'register',
		label: 'Cash Register',
		seconds: 1.3,
		build: (c) => {
			voice(c, { freq: 2637, at: 0, dur: 0.12, gain: 0.3, attack: 0.001, type: 'square', filter: 5000 });
			voice(c, { freq: 2093, at: 0.09, dur: 1.0, gain: 0.45, attack: 0.001, partials: BELL });
			voice(c, { freq: 3136, at: 0.16, dur: 0.9, gain: 0.35, attack: 0.001, partials: BELL });
		},
	},
	{
		id: 'pop',
		label: 'Pop',
		seconds: 0.3,
		build: (c) => {
			voice(c, { freq: 760, to: 190, at: 0, dur: 0.13, gain: 0.7, attack: 0.002 });
		},
	},
];

export const isBuiltinSound = (path: string) => path.startsWith('builtin:');
export const builtinLabel = (id: string) => BUILTIN_SOUNDS.find((s) => `builtin:${s.id}` === id)?.label;

function wav(samples: Float32Array): Blob {
	const buf = new ArrayBuffer(44 + samples.length * 2);
	const dv = new DataView(buf);
	const text = (o: number, s: string) => [...s].forEach((ch, i) => dv.setUint8(o + i, ch.charCodeAt(0)));
	text(0, 'RIFF');
	dv.setUint32(4, 36 + samples.length * 2, true);
	text(8, 'WAVEfmt ');
	dv.setUint32(16, 16, true);
	dv.setUint16(20, 1, true); // PCM
	dv.setUint16(22, 1, true); // mono
	dv.setUint32(24, RATE, true);
	dv.setUint32(28, RATE * 2, true);
	dv.setUint16(32, 2, true);
	dv.setUint16(34, 16, true);
	text(36, 'data');
	dv.setUint32(40, samples.length * 2, true);
	samples.forEach((s, i) => dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
	return new Blob([buf], { type: 'audio/wav' });
}

const urls = new Map<string, string>();

/** Renders a built-in sound (once) and returns a blob URL to play it from. */
export async function builtinSoundUrl(path: string): Promise<string | undefined> {
	const hit = urls.get(path);
	if (hit) return hit;
	const def = BUILTIN_SOUNDS.find((s) => `builtin:${s.id}` === path);
	if (def?.mp3) {
		const url = `data:audio/mpeg;base64,${def.mp3}`;
		urls.set(path, url);
		return url;
	}
	const Offline = (globalThis as any).OfflineAudioContext as typeof OfflineAudioContext | undefined;
	if (!def?.build || !Offline) return undefined;
	const ctx = new Offline(1, Math.ceil(RATE * def.seconds), RATE);
	def.build(ctx);
	const rendered = await ctx.startRendering();
	const data = rendered.getChannelData(0).slice();
	let peak = 0;
	for (const s of data) peak = Math.max(peak, Math.abs(s));
	if (peak > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i] / peak) * 0.85; // same loudness for every sound
	const url = URL.createObjectURL(wav(data));
	urls.set(path, url);
	return url;
}
