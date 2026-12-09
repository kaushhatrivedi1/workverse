import fs from 'node:fs';
import { PNG } from 'pngjs';
import { extractPlan, toGray } from '../brain/extract.js';
const [,, inp, out, gap] = process.argv;
const png = PNG.sync.read(fs.readFileSync(inp));
const gray = toGray(png.data, png.width, png.height);
const t0 = Date.now();
const r = extractPlan({ width: png.width, height: png.height, gray }, { gap: gap ? +gap : undefined, outerGap: process.argv[6] ? +process.argv[6] : undefined, crop: process.argv[5] ? JSON.parse(process.argv[5]) : undefined });
console.log('ms', Date.now() - t0, 'thr', r.threshold, 'rooms', r.rooms.length, 'walls', r.walls.length, 'foot', r.footprint.length, r.footBBox);
const o = new PNG({ width: png.width, height: png.height });
for (let i = 0; i < gray.length; i++) { const v = 150 + gray[i] * 0.4; o.data[i*4]=v;o.data[i*4+1]=v;o.data[i*4+2]=v;o.data[i*4+3]=255; }
const set=(x,y,c)=>{x|=0;y|=0;if(x<0||y<0||x>=o.width||y>=o.height)return;const i=(y*o.width+x)*4;o.data[i]=c[0];o.data[i+1]=c[1];o.data[i+2]=c[2];};
const line=(a,b,c)=>{const n=Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]))+1;for(let k=0;k<=n;k++)set(a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n,c);};
let s=1;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
for (const rm of r.rooms){const c=[rnd()*200|0,rnd()*200|0,255];for(let i=0;i<rm.polygon.length;i++)line(rm.polygon[i],rm.polygon[(i+1)%rm.polygon.length],c);}
for(let i=0;i<r.footprint.length;i++)line(r.footprint[i],r.footprint[(i+1)%r.footprint.length],[255,0,0]);
fs.writeFileSync(out, PNG.sync.write(o));
