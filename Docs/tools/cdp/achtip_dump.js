// Dumps the achievement hover card currently shown (native or ours): the smallest element holding "players have this achievement"
// and a name, walked up to the card root (first ancestor with a background, shadow, border-radius or position fixed/absolute), then its tree
// with the styles that matter for the look. Also the hovered icon's own border / outline / shadow. Run after `cdp_input.py move X Y`.
(() => {
	const d = g_PopupManager.GetExistingPopup('SP Desktop_uid0').m_popup.document, w = d.defaultView;
	const leaf = [...d.querySelectorAll('body *')].find((e) => e.childElementCount === 0 && /players have this achievement/.test(e.textContent));
	if (!leaf) return 'no tooltip';
	let card = leaf;
	for (let i = 0; i < 8 && card.parentElement; i++) {
		const cs = w.getComputedStyle(card);
		if ((cs.position === 'fixed' || cs.position === 'absolute') && card.getBoundingClientRect().height > 80) break;
		card = card.parentElement;
	}
	const st = (e) => { const c = w.getComputedStyle(e); const r = e.getBoundingClientRect(); return `${e.tagName}.${String(e.className).slice(0, 70)} ${Math.round(r.width)}x${Math.round(r.height)} pos=${c.position} bg=${c.backgroundColor} bgi=${c.backgroundImage.slice(0, 40)} bf=${c.backdropFilter} f=${c.filter} op=${c.opacity} bd=${c.borderTop} br=${c.borderRadius} sh=${c.boxShadow.slice(0, 60)} pad=${c.padding} z=${c.zIndex}`; };
	const out = [];
	const walk = (e, dep) => { if (dep > 5) return; out.push('  '.repeat(dep) + st(e)); [...e.children].forEach((c) => walk(c, dep + 1)); };
	walk(card, 0);
	const hov = [...d.querySelectorAll(':hover')].pop();
	if (hov) { let h = hov; out.push('HOVER chain:'); for (let i = 0; i < 4 && h; i++, h = h.parentElement) { const c = w.getComputedStyle(h); out.push(`  ${h.tagName}.${String(h.className).slice(0, 60)} bd=${c.borderTop} ol=${c.outline} sh=${c.boxShadow.slice(0, 60)}`); } }
	return out.join('\n');
})()
