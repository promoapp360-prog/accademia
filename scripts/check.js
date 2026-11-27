// npm run check → verifica sintattica di tutti i moduli (non richiede database)
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
['src', 'scripts', 'test'].forEach(walk);
let failed = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { failed++; console.error(`✗ ${f}\n${e.stderr}`); }
}
console.log(failed ? `${failed} file con errori` : `OK: ${files.length} file verificati`);
process.exit(failed ? 1 : 0);
