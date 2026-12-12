// Single source of truth for the plugin's version: millennium.toml. A Lua backend cannot read that file at runtime (it is
// compiled into the .star), so `bun run build` generates backend/appversion.lua (and frontend/appversion.ts for the UI) from it just before packing.
import { readFileSync, writeFileSync } from 'node:fs';
const toml = readFileSync(new URL('../millennium.toml', import.meta.url), 'utf8');
const v = /^\s*version\s*=\s*"(\d+\.\d+\.\d+)"/m.exec(toml)?.[1];
if (!v) throw new Error('millennium.toml has no version = "x.y.z"');
const out = `-- GENERATED from millennium.toml by scripts/sync-version.mjs (run by \`bun run build\`). Do not edit.\nreturn { VERSION = "${v}" }\n`;
const outTs = `// GENERATED from millennium.toml by scripts/sync-version.mjs (run by \`bun run build\`). Do not edit.\nexport const PLUGIN_VERSION = '${v}';\n`;
const changed = [];
for (const [rel, text] of [['../backend/appversion.lua', out], ['../frontend/appversion.ts', outTs]]) {
	const target = new URL(rel, import.meta.url);
	let old = '';
	try { old = readFileSync(target, 'utf8'); } catch {}
	if (old.replace(/\r\n/g, '\n') !== text) { writeFileSync(target, text); changed.push(rel.split('/').pop()); }
}
console.log(`plugin version ${v}${changed.length ? ` (${changed.join(', ')} updated)` : ''}`);
