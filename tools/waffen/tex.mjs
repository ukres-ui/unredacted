import { makeIO } from './prep_lib.mjs';
import fs from 'node:fs';
const io = await makeIO();
const doc = await io.read(process.argv[2]);
let i = 0;
for (const t of doc.getRoot().listTextures()) { const ext = t.getMimeType().split('/')[1]; const f = `${process.argv[3]}_${i++}.${ext}`; fs.writeFileSync(f, t.getImage()); console.log(f, t.getSize()); }
for (const m of doc.getRoot().listMaterials()) console.log(m.getName(), 'base', m.getBaseColorTexture()?.getURI?.(), m.getBaseColorTexture() && doc.getRoot().listTextures().indexOf(m.getBaseColorTexture()));
