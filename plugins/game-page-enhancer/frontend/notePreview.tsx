import * as React from 'react';
import { openInBrowser } from './openLink';

/**
 * Minimal BBCode-subset renderer for Steam's Notes `content` field, scoped to
 * exactly what this needs: real, clickable links in the collapsed preview.
 * NOT a full BBCode renderer -- unknown/unhandled tags are stripped rather
 * than rendered, since the goal is "don't lose the link", not "reproduce
 * every formatting option from the popout editor".
 *
 * Confirmed real-world shape (captured live via DevTools console, 2026-09-17):
 *   [p][url="https://example.com"]display text[/url][/p]
 */

type Segment = { text: string; href?: string };

// [url="https://x"]text[/url] (what the editor writes), [url=https://x]text[/url] and [url]https://x[/url] (typed by hand)
const URL_TAG = /\[url(?:=(?:"([^"]*)"|([^\]\s]+)))?\]([\s\S]*?)\[\/url\]/gi;
// formatting tags are dropped from the text of a note preview (the text between them stays)
const FORMAT_TAG = /\[\/?(?:b|i|u|s|strike|spoiler|code|quote|h[1-6]|list|olist|\*)\]/gi;
const SAFE_HREF = /^https?:\/\//i;

function stripKnownWrapperTags(bbcode: string): string {
	// [p]...[/p] paragraph wrapper -- this is a single-line preview, not a
	// paragraph layout, so just collapse them to whitespace.
	return bbcode.replace(/\[\/?p\]/gi, ' ').trim();
}

export function parseNoteContent(bbcode: string): Segment[] {
	const stripped = stripKnownWrapperTags(bbcode);
	const segments: Segment[] = [];
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	URL_TAG.lastIndex = 0;
	while ((match = URL_TAG.exec(stripped))) {
		if (match.index > lastIndex) {
			segments.push({ text: stripped.slice(lastIndex, match.index).replace(FORMAT_TAG, '') });
		}
		const href = (match[1] ?? match[2] ?? match[3] ?? '').trim();
		const text = (match[3] ?? '').replace(FORMAT_TAG, '');
		// only web addresses become links: anything else (javascript:, file:, steam://...) stays plain text
		segments.push(SAFE_HREF.test(href) ? { text: text || href, href } : { text: match[0].replace(FORMAT_TAG, '') });
		lastIndex = URL_TAG.lastIndex;
	}
	if (lastIndex < stripped.length) {
		segments.push({ text: stripped.slice(lastIndex).replace(FORMAT_TAG, '') });
	}
	return segments;
}

type NoteLike = { title?: string; content?: string };

function Link({ href, children }: { href: string; children: React.ReactNode }) {
	return (
		<a
			href={href}
			onClick={(e: React.MouseEvent) => {
				// don't also trigger the parent NoteLink's onActivate (which opens
				// the popup editor) -- see backend/main.lua's patch comment.
				e.stopPropagation();
				e.preventDefault();
				openInBrowser(e, href);
			}}
		>
			{children}
		</a>
	);
}

/**
 * Renders a note's preview: plain text, with any [url=...] segments in the
 * note's own content as real, clickable links.
 *
 * This used to ALSO append preset/quick-link entries here (e.g. "SteamDB",
 * "PCGamingWiki") -- removed. User feedback, and correct: appending more
 * clickable links to the ONE-LINE preview that's also the click target for
 * opening the note editor made editing "nearly impossible" once there
 * wasn't much non-link text left to click. That feature lives as its own
 * dedicated button panel instead -- see linkButtons.tsx.
 */
export function renderNotePreview(note: NoteLike): React.ReactNode {
	if (!note?.content) {
		return note?.title || '';
	}

	const segments = parseNoteContent(note.content);
	if (!segments.some((s) => s.href)) {
		// no links in this note -- behave exactly like Steam's own default (title only)
		return note.title || '';
	}

	return segments.map((seg, i) =>
		seg.href ? (
			<Link key={i} href={seg.href}>
				{seg.text}
			</Link>
		) : (
			<span key={i}>{seg.text}</span>
		),
	);
}
