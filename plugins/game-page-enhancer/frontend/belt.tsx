import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { breaks } from './diag/breaks';
import { noneOf, startAt } from './pics';

/**
 * Work that takes a while, to look at: what is being gone through passes a line on an endless belt. The scan of the Steam emulator sends the user's covers past, Run
 * Diagnostics throws papers and files (PaperBelt). Moved by the style sheet alone (dom.ts, .gpe-belt), so it runs on while the page itself is busy.
 */
export function Belt({ items, pace = 0.6 }: { items: ReactNode[]; /** Seconds from one to the next. */ pace?: number }) {
	if (!items.length) return null;
	const row = (k: string) => items.map((x, i) => <span key={k + i} style={{ ['--i' as string]: i % 5 }}>{x}</span>);
	return (
		<span className="gpe-belt" aria-hidden="true">
			<span className="gpe-belt-run" style={{ animationDuration: `${items.length * pace}s` }}>
				{row('a')}
				{row('b')}
			</span>
		</span>
	);
}

const jpg = (s: string): string => s.replace(/p\.png$/, 'p.jpg');
/** Covers on the belt. Only those that are there get on it, and it starts once all are looked up: one that drops out later would make the others jump. */
export function CoverBelt({ srcs }: { srcs: string[] }) {
	const [there, setThere] = useState<string[]>([]);
	useEffect(() => {
		let off = false;
		const tries = srcs.filter((s) => !noneOf([s, jpg(s)])).slice(0, 16);
		const load = async (s: string): Promise<string> => {
			const both = [s, jpg(s)];
			for (const u of both.slice(startAt(both))) {
				const i = new Image();
				i.src = u;
				if (await i.decode().then(() => true, () => false)) return u;
			}
			return '';
		};
		void Promise.all(tries.map(load)).then((l) => !off && setThere(l.filter(Boolean)));
		return () => void (off = true);
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	// a short belt would show its end
	const items = useMemo(() => (there.length < 4 ? [] : Array.from({ length: Math.max(there.length, 9) }, (_, i) => there[i % there.length])), [there]);
	return <Belt items={items.map((u) => <img key={u} src={u} alt="" draggable={false} />)} />;
}

const PAPERS = [
	'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
	'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
	'M7 3h7l4 4v14H7zM14 3v4h4M11 12l-2 2 2 2M14 12l2 2-2 2',
	'M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 16l5-5 4 4 3-3 4 4M15.5 8.5h.01',
	'M8 7V3h7l4 4v10h-3M15 3v4h4M5 7h7l4 4v10H5zM12 7v4h4',
	'M5 4h12l3 3v13H4V5a1 1 0 0 1 1-1zM8 4v5h7V4M8 20v-6h8v6',
	'M7 3h7l4 4v14H7zM14 3v4h4M10 14l2 2 3.500-4',
];
const Paper = ({ d }: { d: string }) => (
	<svg viewBox="0 0 24 24">
		<path d={d} />
	</svg>
);
const between = (a: number, b: number): number => a + Math.random() * (b - a);
const any = (): string => PAPERS[Math.floor(Math.random() * PAPERS.length)];

/**
 * Run Diagnostics: a slot at the left shoots papers and files out. Most walk in something like a line, some higher, some lower, now and then two at a time. Every few
 * seconds a handful is thrown over them, and not all of those get across. All of it is dealt out once, here; the style sheet does the moving (dom.ts, .gpe-paper*), because
 * the page is busy with the checks.
 */
export function PaperBelt() {
	const [line] = useState(() =>
		Array.from({ length: 18 }, () => ({ d: any(), y: between(-15, 15), r: between(-13, 13), gap: Math.random() < 0.22 ? between(-20, -12) : between(4, 30), size: between(25, 34), t: between(1.1, 2.3) })),
	);
	const [thrown] = useState(() =>
		[0, 1, 2].flatMap((n) =>
			Array.from({ length: 5 + Math.floor(Math.random() * 4) }, (_, i) => {
				const far = i % 3 === 0 ? between(98, 112) : i % 3 === 1 ? between(44, 62) : between(18, 34); // across, half way, half of that
				return { d: any(), far, y0: between(-8, 8), up: between(-46, 6), y1: between(-30, 40), r: between(-420, 420), size: between(20, 36), at: n * 4.3 + between(0, 0.8) };
			}),
		),
	);
	const row = (k: string) =>
		line.map((p, i) => (
			<span key={k + i} style={{ marginLeft: p.gap, translate: `0 ${breaks.paperrow ? 0 : p.y}px`, rotate: `${p.r}deg`, width: p.size }}>
				<i style={{ animationDuration: `${p.t}s` }}>
					<Paper d={p.d} />
				</i>
			</span>
		));
	const v = (o: Record<string, string>) => o as CSSProperties;
	return (
		<span className="gpe-belt gpe-papers" aria-hidden="true">
			<span className="gpe-belt-run" style={{ animationDuration: '15s' }}>
				{row('a')}
				{row('b')}
			</span>
			{!breaks.paperrow &&
				thrown.map((p, i) => (
					<span key={i} className="gpe-paper" style={v({ '--far': `${p.far}cqw`, animationDelay: `${p.at}s`, width: `${p.size}px` })}>
						<i style={v({ '--y0': `${p.y0}px`, '--up': `${p.up}px`, '--y1': `${p.y1}px`, '--r': `${p.r}deg`, animationDelay: `${p.at}s` })}>
							<Paper d={p.d} />
						</i>
					</span>
				))}
		</span>
	);
}
