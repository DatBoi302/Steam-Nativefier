import { useEffect, useRef, useState, type ReactNode } from 'react';
import { breaks } from './diag/breaks';

/**
 * A list with nothing in it, with a drawing over what it says, in the middle of the room it has. Lines in the colour of the text, one part in the theme's accent,
 * moved by the style sheet alone (extra.css, .gwz), 14 seconds a round. Its parent needs a height of its own (`:has(> .gwz)`). Which one shows is
 * drawn by lot when the list turns empty, never the same twice in a row:
 *   case   an open game case in a ghost town, a spider looks who is there
 *   claw   a claw machine that loses its prize
 *   box    an open box, its moth falls for the lamp
 */
type Scene = 'case' | 'claw' | 'box';

const DRAWN: Record<Scene, ReactNode> = {
	case: (
		<>
			<path className="dim" d="M4 214h52M66 214h12M160 214h108M280 214h40M330 214h22" />
			<path d="M160 62 78 44v152l82 18zM160 62h108v152H160z" />
			<g className="sheet">
				<path className="dim" d="M92 66l50 11v66l-50-11zM101 84l30 6.500M101 95l30 6.500M101 106l18 4" />
			</g>
			<circle className="dim" cx="214" cy="140" r="43" strokeDasharray="4 8" />
			<circle className="dim" cx="214" cy="140" r="8" />
			<path className="dim thin" d="M268 62h-62M268 62l-52 24M268 62l-34 40M268 62l-14 56M268 62v66M246 62q2 7 0 10 6 2 8 7 5 0 6 5 4-1 8 1M226 62q5 10 3 18 11 4 16 12 9 1 12 11 6-1 11 3M78 196v-34M78 196l20-22M78 196l34-2M78 178q6 0 10 7 6 2 6 10M160 214" />
			<g className="weed">
				<g className="hop">
					<g className="roll">
						<path className="thin" d="M180 174c14 0 20 9 20 20s-9 20-20 20-20-8-20-20 8-20 20-20zM164 184c10-9 26-6 30 4s-4 22-15 21-17-12-9-20 22-4 21 6-14 12-17 4M162 200c8-20 24-26 35-18M168 209c-4-16 8-30 24-32M186 213c12-8 14-24 4-36M161 190c12 12 26 16 38 8" />
					</g>
				</g>
			</g>
			<g className="sway">
				<g className="thread">
					<path className="dim thin" d="M214-160V112" />
					<g className="arm l">
						<path d="M206 124l-13-8-7 7M205 128l-16-1-6 9" />
					</g>
					<g className="arm r">
						<path d="M222 124l13-8 7 7M223 128l16-1 6 9" />
					</g>
					<path d="M206 133l-13 6-3 11M209 137l-8 9 0 9M222 133l13 6 3 11M219 137l8 9 0 9" />
					<ellipse className="fill" cx="214" cy="122" rx="10" ry="11" />
					<circle className="fill" cx="214" cy="137" r="9" />
					<g className="lids">
						<circle className="white" cx="210" cy="138" r="3.900" />
						<circle className="white" cx="218" cy="138" r="3.900" />
						<g className="look">
							<circle className="fill" cx="210" cy="138" r="1.600" />
							<circle className="fill" cx="218" cy="138" r="1.600" />
						</g>
					</g>
				</g>
			</g>
		</>
	),
	claw: (
		<>
			<path d="M100 8h160a8 8 0 0 1 8 8v206a8 8 0 0 1-8 8H100a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8zM92 48h176M92 168h176M104 230v6M256 230v6" />
			<g className="bulbs">
				<path className="dim" d="M108 18h.01M108 38h.01M252 18h.01M252 38h.01M130 28h.01M230 28h.01" />
			</g>
			<g className="bulbs b">
				<path className="dim" d="M108 28h.01M252 28h.01M130 18h.01M130 38h.01M230 18h.01M230 38h.01" />
			</g>
			<circle cx="164" cy="26" r="8" />
			<circle cx="196" cy="26" r="8" />
			<g className="eye">
				<circle className="fill" cx="164" cy="26" r="3" />
				<circle className="fill" cx="196" cy="26" r="3" />
			</g>
			<g className="brow">
				<path d="M155 16l14-4M205 16l-14-4" />
			</g>
			<path className="m1" d="M173 37q7 5 14 0" />
			<circle className="m2" cx="180" cy="39" r="3.500" />
			<path className="m3" d="M173 41q7-6 14 0" />
			<path className="dim" d="M98 160h164M98 54h164M148 160l-5-26 18-4 6 30M104 160v-9h34v9M108 151l3-9h25l-2 9" />
			<svg x="92" y="49" width="176" height="118" viewBox="92 49 176 118">
				<g className="prize">
					<path className="acc" d="M183 124h26v36h-26zM188 124v36M194 134h9M194 140h6" />
				</g>
				<g className="cart">
					<path d="M112 54h20v5h-20z" />
					<g className="dangle">
						<g className="reach">
							<path className="dim" d="M122-10V84" />
							<path d="M114 84h16v9h-16z" />
							<g className="jaw l">
								<path d="M116 93q-16 5-12 22l5 7" />
							</g>
							<g className="jaw r">
								<path d="M128 93q16 5 12 22l-5 7" />
							</g>
						</g>
					</g>
				</g>
			</svg>
			<path className="dim" d="M126 196h28M214 182h40v34h-40zM214 192h40" />
			<g className="stick">
				<path d="M140 194v-12" />
				<circle className="acc" cx="140" cy="178" r="4.500" />
			</g>
			<path className="dim" d="M176 196h20" />
			<g className="press">
				<path d="M179 194v-4q7-5 14 0v4" />
			</g>
			<path className="dim" d="M120 214h40" />
		</>
	),
	box: (
		<>
			<path className="dim" d="M40 222h62M258 222h34M304 222h18" />
			<g className="lamp">
				<path className="dim" d="M180-60V34" />
				<path d="M173 34h14v9h-14zM173 43q-10 7-10 17a17 17 0 0 0 34 0q0-10-10-17" />
				<g className="wire">
					<path className="acc" d="M175 47v9l3-4 2 5 2-5 3 4v-9" />
				</g>
			</g>
			<g className="bonk">
				<path className="acc" d="M204 48l7-9M209 58l11-4M210 69l11 3M204 78l7 8" />
			</g>
			<g className="daze">
				<g className="flat">
					<g className="orbit">
						<circle className="star" cx="146" cy="112" r="5" />
						<circle className="star" cx="197" cy="82" r="5" />
						<circle className="star" cx="197" cy="142" r="5" />
					</g>
				</g>
			</g>
			<g className="puff">
				<path className="dim" d="M150 122q-9-3-7-10 8-4 11 3M208 120q9-1 9-9-7-6-12 1M178 110q-6-6 0-11 8 0 7 8" />
			</g>
			<svg x="60" y="-60" width="240" height="210" viewBox="60 -60 240 210">
				<g className="moth">
					<g className="tilt">
						<g className="w1">
							<path className="acc" d="M179 130q-22-21-27-3 1 13 14 11-8 8 0 12 10 1 13-12" />
						</g>
						<g className="w2">
							<path className="acc" d="M181 130q22-21 27-3-1 13-14 11 8 8 0 12-10 1-13-12" />
						</g>
						<path d="M180 126v18M178 119q-3-9-10-10M182 119q3-9 10-10" />
						<circle className="fill" cx="180" cy="124" r="6.500" />
						<circle className="white" cx="177.500" cy="123.500" r="2.300" />
						<circle className="white" cx="182.500" cy="123.500" r="2.300" />
						<circle className="fill" cx="177.700" cy="124" r="1" />
						<circle className="fill" cx="182.300" cy="124" r="1" />
					</g>
				</g>
			</svg>
			<g className="crate">
				<path d="M118 150h124v72H118zM118 150l-29-21 26-15 25 15M242 150l29-21-26-15-25 15" />
				<path className="dim" d="M140 129h80M168 150v20h24v-20M130 210h22M130 203h12" />
			</g>
		</>
	),
};

/** Drawn 40 times a second: a screen of 145 Hz would redraw it that often, which took half of the main thread. */
const EVERY_MS = 25;

let last: Scene | undefined;
function another(): Scene {
	const all = (Object.keys(DRAWN) as Scene[]).filter((s) => s !== last);
	return (last = all[Math.floor(Math.random() * all.length)]);
}

export function Nothing({ children }: { children?: ReactNode }) {
	const [scene] = useState(another);
	const svg = useRef<SVGSVGElement>(null);
	useEffect(() => {
		const w = svg.current?.ownerDocument.defaultView;
		const all = svg.current?.getAnimations({ subtree: true }) ?? [];
		if (!w || !all.length) return undefined;
		for (const a of all) a.pause();
		const from = w.performance.now();
		const t = w.setInterval(() => {
			const now = w.performance.now() - from;
			for (const a of all) a.currentTime = now;
		}, EVERY_MS);
		return () => w.clearInterval(t);
	}, []);
	return (
		<div className="gwz">
			{!breaks.barenone && (
				<svg ref={svg} className={`gwz-${scene}`} viewBox="0 0 360 240" aria-hidden="true">
					{DRAWN[scene]}
				</svg>
			)}
			<p>{children}</p>
		</div>
	);
}
