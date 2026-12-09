// Build the Dime Building site from its real floor plans: level 1 + 22 typical office floors.
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { extractPlan, toGray } from '../brain/extract.js';
import { buildSite } from '../brain/site.js';
import { seedAssets, seedTechnicians } from '../brain/demo.js';
const read = p => { const png = PNG.sync.read(fs.readFileSync(p)); return { width: png.width, height: png.height, gray: toGray(png.data, png.width, png.height) }; };
const first = extractPlan(read('data/plans/dime-1st.png'), { gap: 2, crop: [105, 40, 430, 470], outerGap: 9 });
const typical = extractPlan(read('data/plans/dime-typical.png'), { gap: 2 });
const floors = [{ level: 1, name: 'Level 1 · Banking floor', extraction: first, planUrl: 'plans/dime-1st.png', widthM: 56 }];
for (let l = 2; l <= 23; l++) floors.push({ level: l, name: `Level ${l}`, extraction: typical, planUrl: 'plans/dime-typical.png', widthM: 60 });
const site = buildSite({ id: 'dime', name: 'Dime Building', address: '719 Griswold St, Detroit · opened 1912 · 23 floors', widthM: 60, floors });
site.assets = seedAssets(site);
site.technicians = seedTechnicians(site);
site.source = 'Floor plans: Dime Savings Bank Building, public domain, via Wikimedia Commons';
fs.mkdirSync('data/sites', { recursive: true });
fs.writeFileSync('data/sites/dime.json', JSON.stringify(site));
console.log('floors', site.floors.length, 'rooms/floor', site.floors.map(f => f.rooms.length).slice(0,3), 'assets', site.assets.length, 'bytes', fs.statSync('data/sites/dime.json').size);
const f7 = site.floors[6]; const byWing = {}; for (const r of f7.rooms) byWing[r.wing] = (byWing[r.wing]||0)+1; console.log('L7 wings', byWing, f7.rooms.slice(0,8).map(r=>r.name+':'+r.type+':'+r.area));
