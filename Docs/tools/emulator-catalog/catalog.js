// Run in SharedJSContext (python ~/.claude/skills/millennium-plugin-dev/scripts/cdp.py < catalog.js).
// Walks every emulator install the plugin found in the library, reads each settings file through the plugin's own RPC wrapper
// and builds { family: { file: { section: { key: [installsHoldingIt, mostCommonValue, distinctValues] } } } }.
// The JSON string is left in window.__cat (cdp.py prints at most ~8000 characters: read it in slices, see README.md).
(async () => {
  const g = __gpeEmu;
  if (g.getRows().length < 100) await g.scanLibrary();
  const cat = {};
  for (const r of g.getRows()) {
    for (const i of r.installs) {
      for (const f of i.files) {
        const v = await g.readFile(f.path);
        if (v.kind !== 'ini') continue;
        const fam = (cat[i.family] = cat[i.family] || {});
        const file = (fam[f.name.toLowerCase()] = fam[f.name.toLowerCase()] || {});
        for (const row of v.rows || []) {
          const sec = (file[row.sec] = file[row.sec] || {});
          const k = (sec[row.key] = sec[row.key] || { vals: {}, n: 0 });
          k.n++;
          k.vals[row.val] = (k.vals[row.val] || 0) + 1;
        }
      }
    }
  }
  const out = {};
  for (const fam in cat) {
    out[fam] = {};
    for (const file in cat[fam]) {
      out[fam][file] = {};
      for (const sec in cat[fam][file]) {
        out[fam][file][sec] = {};
        if (/^(crack|hashes|depots|interfaces|dlc|app::dlcs|app::paths)$/i.test(sec)) continue;
        for (const key in cat[fam][file][sec]) {
          if (/^\d+$/.test(key) || /^[0-9a-f]{16}$/i.test(key)) continue; // DLC ids / hashes
          const k = cat[fam][file][sec][key];
          const top = Object.entries(k.vals).sort((a, b) => b[1] - a[1])[0];
          out[fam][file][sec][key] = [k.n, top[0], Object.keys(k.vals).length];
        }
      }
    }
  }
  window.__cat = JSON.stringify(out);
  return window.__cat.length;
})()
