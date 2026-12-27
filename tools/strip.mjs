/* このツールが最後に足した分（線 n 本）を取りのぞく：node tools/strip.mjs <入力.save> <線の数> <出力.save>
   足した直後のファイルだけに使える（ゲームで保存し直すと並びが変わる） */
import fs from 'node:fs';import * as B from '../docs/blueprint.js';
const [src, n, out] = process.argv.slice(2), o = await B.open(new Uint8Array(fs.readFileSync(src))), net = B.strip(o.net, +n); fs.writeFileSync(out, await B.gzip(B.save(net, o.header, o.header.mode))); fs.writeFileSync(out + '.net', net);
