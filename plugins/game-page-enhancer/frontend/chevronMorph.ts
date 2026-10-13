/**
 * The morphing chevron used by the widget headers and the fold-all button.
 *
 * Two bars (`<i>`) share the chevron's vertex. A "down" chevron (v) has the left bar rotated +A and the right bar -A; the
 * "up" chevron (^) is the mirror. Switching state changes only two custom properties (`--a`, `--vy`), so the browser
 * interpolates each bar on its own: both swing through the flat line (a single horizontal stroke at the halfway point)
 * and open out again the other way, while the vertex travels from below to above the centre line. Only `transform`
 * is animated, so it stays on the compositor.
 */

export const CHEVRON_CSS = `
.gpe-cv { --a: 42deg; --l: 4.4px; --t: 1.7px; --vy: 1.4px; position: relative; display: inline-block; width: 12px; height: 12px; flex: none; color: inherit; }
.gpe-cv > i { position: absolute; left: 50%; top: 50%; width: var(--l); height: var(--t); margin-top: calc(var(--t) / -2); background: currentColor; border-radius: var(--t);
	transition: transform .64s cubic-bezier(.58,0,.22,1.14); pointer-events: none; }
.gpe-cv > i:first-child { margin-left: calc(var(--l) * -1); transform-origin: 100% 50%; transform: translateY(var(--vy)) rotate(var(--a)); }
.gpe-cv > i:last-child { transform-origin: 0 50%; transform: translateY(var(--vy)) rotate(calc(var(--a) * -1)); }
.gpe-cv.up { --a: -42deg; --vy: -1.4px; }
@media (prefers-reduced-motion: reduce) { .gpe-cv > i { transition: none; } }
`;

/** Markup of one chevron (pointing down unless the surrounding CSS flips `--a` / `--vy`). */
export const chevronHTML = (extra = '') => `<span class="gpe-cv${extra ? ' ' + extra : ''}" aria-hidden="true"><i></i><i></i></span>`;
