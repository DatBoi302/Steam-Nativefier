import { useEffect, useRef, useState } from 'react';
import { stillFrame } from './stillFrame';

/** A picture of SteamGridDB in a card: their small versions of animated ones are videos. */
export const isVideo = (u?: string | null): boolean => !!u && /\.webm(\?|$)/i.test(u);

/** An animated picture: a still frame, and the picture itself only while the mouse is on it (stillFrame.ts tells why). */
function Clip({ url, playing, onError }: { url: string; playing?: boolean; onError?: () => void }) {
	const ref = useRef<HTMLCanvasElement>(null);
	const [runs, setRuns] = useState(false);
	useEffect(() => (ref.current ? stillFrame(ref.current, url, () => onError?.()) : undefined), [url]);
	useEffect(() => {
		if (!playing) return setRuns(false);
		const t = setTimeout(() => setRuns(true), 120); // not for a mouse that only passes
		return () => clearTimeout(t);
	}, [playing, url]);
	return (
		<>
			<canvas ref={ref} />
			{runs && <video src={url} muted loop playsInline autoPlay ref={letGo} />}
		</>
	);
}
/** A video that leaves the page keeps its connection until it is thrown away some day: it gives it up now. */
export function letGo(v: HTMLVideoElement | null): (() => void) | void {
	if (!v) return;
	return () => {
		v.removeAttribute('src');
		v.load();
	};
}

export function Media({ url, playing, onError }: { url: string; playing?: boolean; onError?: () => void }) {
	if (isVideo(url)) return <Clip key={url} url={url} playing={playing} onError={onError} />;
	return <img src={url} alt="" loading="lazy" draggable={false} onError={onError} />;
}
