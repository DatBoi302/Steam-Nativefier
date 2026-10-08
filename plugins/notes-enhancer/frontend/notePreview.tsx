import * as React from 'react';

/**
 * Minimal BBCode-subset renderer for Steam's Notes `content` field, scoped to
 * exactly what Scope 2 needs: real, clickable links in the collapsed preview.
 * NOT a full BBCode renderer -- unknown/unhandled tags are stripped rather
 * than rendered, since the goal is "don't lose the link", not "reproduce
 * every formatting option from the popout editor".
 *
 * Confirmed real-world shape (captured live via DevTools console, 2026-09-17):
 *   [p][url="https://example.com"]display text[/url][/p]
 */

type Segment = { text: string; href?: string };

const URL_TAG = /\[url="([^"]*)"\]([\s\S]*?)\[\/url\]/gi;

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
			segments.push({ text: stripped.slice(lastIndex, match.index) });
		}
		segments.push({ text: match[2], href: match[1] });
		lastIndex = URL_TAG.lastIndex;
	}
	if (lastIndex < stripped.length) {
		segments.push({ text: stripped.slice(lastIndex) });
	}
	return segments;
}

type NoteLike = { title?: string; content?: string };

function openLink(href: string) {
	try {
		if (typeof SteamClient?.System?.OpenInSystemBrowser === 'function') {
			SteamClient.System.OpenInSystemBrowser(href);
			return;
		}
	} catch (e) {
		console.warn('[NotesEnhancer] SteamClient.System.OpenInSystemBrowser failed, falling back', e);
	}
	window.open(href, '_blank');
}

function Link({ href, children }: { href: string; children: React.ReactNode }) {
	return (
		<a
			href={href}
			onClick={(e: React.MouseEvent) => {
				// don't also trigger the parent NoteLink's onActivate (which opens
				// the popup editor) -- see backend/main.lua's patch comment.
				e.stopPropagation();
				e.preventDefault();
				openLink(href);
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
 * v2 (2026-09-19): this used to ALSO append preset/quick-link entries here
 * (e.g. "SteamDB", "PCGamingWiki") -- removed. User feedback, and correct:
 * appending more clickable links to the ONE-LINE preview that's also the
 * click target for opening the note editor made editing "nearly impossible"
 * once there wasn't much non-link text left to click. The preset/quick-link
 * feature is being rebuilt as its own dedicated button panel on the game
 * page instead (same DOM-injection pattern game-page-enhancer's Scope 1
 * uses) -- notes stay purely about the user's own note content.
 *
 * `SteamClient.System.OpenInSystemBrowser` confirmed live (2026-09-17) -- user
 * clicked a patched note link and their system browser opened. Falls back to
 * `window.open` if it's ever missing (e.g. a future Steam client renames it).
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
