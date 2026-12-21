// Kopie eines GLB ohne Texturen und ohne Kompression, damit three.js es in Node (ohne Browser) laden kann.
import { makeIO } from './prep_lib.mjs';
const [src, dst] = process.argv.slice(2);
const io = await makeIO();
const doc = await io.read(src);
for (const t of doc.getRoot().listTextures()) t.dispose();
for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|webp|quantization/i.test(e.extensionName)) e.dispose();
await io.write(dst, doc);
