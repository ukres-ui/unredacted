// three.js-Lader für Node (ohne Texturen): lädt Dateien aus SourceArt/_tmp/waffen/node/
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { THREE };
export async function loadGlb(name) {
  const buf = fs.readFileSync(`SourceArt/_tmp/waffen/node/${name}.glb`);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
}
