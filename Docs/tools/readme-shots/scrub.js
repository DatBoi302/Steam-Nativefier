// Runs in SharedJSContext with `w` / `d` = the window being shot. Hides what must never be in a public image.
// Everything is hidden with inline styles on the live page; any navigation or plugin re-render brings it back.
const BRANDS = /gbe|goldberg|\bgse\b|codex|\brune\b|onlinefix|online-fix|ali213|skidrow|creamapi/i;
const SITES = /cs\.rin|steamrip|igggames|1337x|fitgirl|dodi/i;
const hide = (el) => el && (el.style.setProperty('display', 'none', 'important'));
const leaves = [...d.querySelectorAll('body *')].filter((e) => !e.children.length && e.textContent);
// download-site link buttons (game page Links box): drop the whole button so the grid closes up
for (const e of leaves) if (SITES.test(e.textContent)) {
	const cell = e.closest('.gpe-cell');
	if (cell) cell.remove(); // grid cells are placed by position: removing (not hiding) closes the gap
	else hide(e.closest('.Link, a, button') || e);
}
// the emulator section on game pages names the emulator it found: drop the whole section
for (const e of d.querySelectorAll('.gpe-emu-wrap')) hide(e.closest('.AppDetailsSection') || e);
// "From GSE save files on this PC." and similar one-line source notes
for (const e of d.querySelectorAll('.gpe-achsrc')) if (BRANDS.test(e.textContent)) hide(e);
// any other text naming an emulator or showing a user folder (save paths, Modules rows, page settings cards):
// drop the smallest card / row around it
const PRIVATE = /users[\\/][^\\/]+[\\/]/i;
const tw = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
const found = [];
for (let n; (n = tw.nextNode()); ) if (BRANDS.test(n.nodeValue) || PRIVATE.test(n.nodeValue)) found.push(n.parentElement);
for (const e of found) hide(e.closest('.gpe-card, .gpe-emu-card, .ms-row, .gpe-row, li, tr, [class*="Row"], [class*="row"]') || e);
return true;
