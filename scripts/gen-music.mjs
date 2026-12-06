// Vygeneruje src/lib/music-manifest.json ze souborů v public/sounds/music (menu/Road/eventy)
// a public/sounds/music/match (zápasy). Stačí tam hodit .mp3/.m4a/.ogg/.wav a spustit dev/build.
import fs from 'node:fs'; import path from 'node:path';
const root = path.join(process.cwd(), 'public', 'sounds', 'music');
const list = (dir, url) => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.(mp3|m4a|ogg|wav)$/i.test(f)).sort().map(f => `${url}/${encodeURIComponent(f)}`) : [];
const out = { general: list(root, '/sounds/music'), match: list(path.join(root, 'match'), '/sounds/music/match') };
fs.writeFileSync(path.join(process.cwd(), 'src', 'lib', 'music-manifest.json'), JSON.stringify(out, null, 2));
console.log('[music] general:', out.general.length, 'match:', out.match.length);
