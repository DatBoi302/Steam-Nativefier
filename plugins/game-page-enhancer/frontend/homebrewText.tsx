/**
 * A README as React elements. It is a stranger's text, so nothing of it ever becomes HTML: known marks are turned into elements, tags are dropped,
 * and links and pictures count only with an https address.
 */
import React from 'react';

type Ctx = { base: string; open: (url: string) => void };
const IMG = /\.(png|jpe?g|gif|webp|svg)([?#].*)?$/i;

const address = (u: string, base: string, picture = false): string | null => {
	const s = u.trim().replace(/^<|>$/g, '');
	if (/^https:\/\//i.test(s)) return picture ? s.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\//, 'https://raw.githubusercontent.com/$1/') : s;
	if (/^[a-z][a-z0-9+.-]*:|^#|^\/\//i.test(s) || !base) return null;
	return (picture ? `https://raw.githubusercontent.com/${base}/HEAD/` : `https://github.com/${base}/blob/HEAD/`) + s.replace(/^(\.?\/)+/, '');
};
const Picture = ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} loading="lazy" decoding="async" onError={(e) => ((e.currentTarget as HTMLElement).style.display = 'none')} />;

/** Bold, code, links and pictures within a line. */
function inline(text: string, c: Ctx): React.ReactNode[] {
	const out: React.ReactNode[] = [];
	const re = /(`+)([^`]+?)\1|!\[([^\]]*)\]\(([^)\s]+)[^)]*\)|\[((?:!\[[^\]]*\]\([^)]*\)|[^\]])*)\]\(([^)\s]*)[^)]*\)|\*\*([^*]+)\*\*|__([^_]+)__|(https:\/\/[^\s<>)\]]+)/g;
	let at = 0;
	const plain = (s: string): void => void (s && out.push(s.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1')));
	for (let m = re.exec(text); m; m = re.exec(text)) {
		plain(text.slice(at, m.index));
		at = m.index + m[0].length;
		const k = out.length;
		if (m[2] !== undefined) out.push(<code key={k}>{m[2]}</code>);
		else if (m[4] !== undefined) {
			const u = address(m[4], c.base, true);
			if (u) out.push(<Picture key={k} src={u} alt={m[3]} />);
		} else if (m[6] !== undefined) {
			const u = address(m[6], c.base);
			const inside = inline(m[5], c);
			if (u && inside.length) out.push(<a key={k} role="link" tabIndex={0} onClick={() => c.open(u)} onKeyDown={(e) => e.key === 'Enter' && c.open(u)} title={u}>{inside}</a>);
			else out.push(...inside);
		} else if (m[7] !== undefined || m[8] !== undefined) out.push(<b key={k}>{inline(m[7] ?? m[8], c)}</b>);
		else if (IMG.test(m[9])) out.push(<Picture key={k} src={m[9]} alt="" />);
		else out.push(<a key={k} role="link" tabIndex={0} onClick={() => c.open(m![9])} onKeyDown={(e) => e.key === 'Enter' && c.open(m![9])}>{m[9]}</a>);
	}
	plain(text.slice(at));
	return out;
}

/** HTML in a README: pictures and links become their short form, every other tag goes. */
const plainTags = (s: string): string =>
	s
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<img\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)[^>]*>/gi, '![]($1)')
		.replace(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, u, t) => `[${t.trim()}](${u})`)
		.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n## $1\n')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/?[a-z][^>]*>/gi, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, '&');
const BADGE = /(?:\[)?!\[[^\]]*\]\([^)]*(?:shields\.io|badge)[^)]*\)(?:\]\([^)]*\))?/gi;

export function readmeParts(text: string, c: Ctx): React.ReactNode[] {
	const out: React.ReactNode[] = [];
	// code blocks first: what stands in them is shown as it is
	text.replace(/\r/g, '').slice(0, 60_000).split(/^\s*(?:```|~~~)[^\n]*$/m).forEach((part, n) => {
		if (n % 2) {
			out.push(<pre key={`c${n}`}>{part.replace(/^\n|\n\s*$/g, '')}</pre>);
			return;
		}
		const lines = plainTags(part).replace(BADGE, '').split('\n');
		let para: string[] = [];
		const flush = (): void => {
			const t = para.join(' ').trim();
			para = [];
			if (t) out.push(<p key={`p${out.length}`}>{inline(t, c)}</p>);
		};
		for (let i = 0; i < lines.length; i++) {
			const l = lines[i].trimEnd();
			const head = l.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/);
			const row = (s?: string): boolean => /^\s*\|.*\|/.test(s ?? '');
			if (head) {
				flush();
				const inside = inline(head[2], c);
				if (inside.length) out.push(head[1].length < 3 ? <h2 key={`h${out.length}`}>{inside}</h2> : <h3 key={`h${out.length}`}>{inside}</h3>);
			} else if (/^\s*(?:[-*_]\s*){3,}$/.test(l) || /^\s*(=|-){3,}$/.test(l)) flush();
			else if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(l)) {
				flush();
				const items: string[] = [];
				const num = /^\s*\d/.test(l);
				for (; i < lines.length && lines[i].trim(); i++) {
					const it = lines[i].match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ x]\]\s*)?(.*)$/i);
					if (it) items.push(it[1]);
					else items[items.length - 1] += ` ${lines[i].trim()}`;
				}
				i--;
				const li = items.map((t, k) => <li key={k}>{inline(t, c)}</li>);
				out.push(num ? <ol key={`l${out.length}`}>{li}</ol> : <ul key={`l${out.length}`}>{li}</ul>);
			} else if (row(l) && /^[\s|:-]+$/.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-')) {
				flush();
				const cells = (s: string): string[] => s.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
				const top = cells(l);
				const body: string[][] = [];
				for (i += 2; row(lines[i]); i++) body.push(cells(lines[i]));
				i--;
				out.push(
					<table key={`t${out.length}`}>
						{top.some(Boolean) && <thead><tr>{top.map((x, k) => <th key={k}>{inline(x, c)}</th>)}</tr></thead>}
						<tbody>{body.map((r, k) => <tr key={k}>{r.map((x, j) => <td key={j}>{inline(x, c)}</td>)}</tr>)}</tbody>
					</table>,
				);
			} else if (!l.trim()) flush();
			else para.push(l.replace(/^\s*>\s?(\[!\w+\])?/, '').trim());
		}
		flush();
	});
	return out;
}
