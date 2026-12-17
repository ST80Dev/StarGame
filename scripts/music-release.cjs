#!/usr/bin/env node
/* Orion Empires — costruisce gli asset della colonna sonora dal catalogo.

   Uso: node scripts/music-release.cjs <cartella-uscita> [--only id1,id2]

   Per ogni brano di js/music-catalog.js:
     1. scarica il file sorgente da OpenGameArt (`src.url`; se è uno zip,
        estrae `src.entry`) e ne verifica lo sha256 (`src.sha256`);
     2. normalizza il volume (EBU R128 a -19 LUFS, due passate, lineare);
     3. codifica <file>.ogg (Opus 96 kbps) e <file>.m4a (AAC 112 kbps).
   Richiede curl, unzip, ffmpeg con libopus. Lo usa il workflow manuale
   .github/workflows/music-release.yml, che poi pubblica la release.
   Nessun file audio entra nel repository. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const out = process.argv[2];
if (!out) { console.error('uso: node scripts/music-release.cjs <cartella-uscita> [--only id1,id2]'); process.exit(2); }
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > 0 ? new Set(process.argv[onlyIdx + 1].split(',')) : null;

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/music-catalog.js'), 'utf8'), ctx);
const cat = ctx.window.ORION.musicCatalog;
const TARGET = 'I=-19:TP=-1.5:LRA=18';

fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-music-'));
const cache = {};
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function fetchSource(t) {
  const src = t.src;
  if (!cache[src.url]) {
    const f = path.join(tmp, 'src-' + Object.keys(cache).length + path.extname(new URL(src.url).pathname));
    execFileSync('curl', ['-sSfL', '--retry', '4', '-m', '900', '-o', f, src.url]);
    const h = sha(f);
    if (h !== src.sha256) throw new Error(t.id + ': sha256 diverso (' + h + ') — il file sorgente è cambiato, verificalo');
    cache[src.url] = f;
  }
  if (!src.entry) return cache[src.url];
  const f = path.join(tmp, t.id + path.extname(src.entry));
  fs.writeFileSync(f, execFileSync('unzip', ['-p', cache[src.url], src.entry], { maxBuffer: 1 << 30 }));
  return f;
}

function measure(inp) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', inp, '-af', 'loudnorm=' + TARGET + ':print_format=json', '-f', 'null', '-'], { maxBuffer: 1 << 26 });
  const s = r.stderr.toString();
  return JSON.parse(s.slice(s.lastIndexOf('{'), s.lastIndexOf('}') + 1));
}

let n = 0;
for (const t of cat.tracks) {
  if (only && !only.has(t.id)) continue;
  const o1 = path.join(out, t.file + '.ogg');
  const o2 = path.join(out, t.file + '.m4a');
  if (fs.existsSync(o1) && fs.existsSync(o2)) { n++; continue; }
  const inp = fetchSource(t);
  const m = measure(inp);
  const af = 'loudnorm=' + TARGET + ':measured_I=' + m.input_i + ':measured_TP=' + m.input_tp + ':measured_LRA=' + m.input_lra +
    ':measured_thresh=' + m.input_thresh + ':offset=' + m.target_offset + ':linear=true,aresample=48000';
  const meta = ['-metadata', 'title=' + t.title, '-metadata', 'artist=' + t.author, '-metadata', 'copyright=' + t.license + ' ' + t.licenseUrl];
  const base = ['-y', '-v', 'error', '-i', inp, '-map_metadata', '-1', '-vn', '-af', af, '-ac', '2'];
  execFileSync('ffmpeg', base.concat(['-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on'], meta, [o1]));
  execFileSync('ffmpeg', base.concat(['-c:a', 'aac', '-b:a', '112k', '-movflags', '+faststart'], meta, [o2]));
  n++;
  console.log(String(n).padStart(3) + ' ' + t.id + ' · ' + m.input_i + ' LUFS → -19');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('brani pronti: ' + n + ' in ' + out);
