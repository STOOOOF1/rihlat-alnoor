// Fetches the Tilawa lite model into recite-cache/ (git-ignored) and checks it against the hash pinned in @tilawa/core.
import fs from 'fs';
import { createHash } from 'crypto';
import { MODEL_REGISTRY } from '@tilawa/core';

const URL_ = 'https://github.com/yazinsai/tilawa/releases/download/models-v2/tilawa-v2-lite-c16-l128-int8-1.onnx';
const OUT = 'recite-cache/model.onnx';
const want = MODEL_REGISTRY.tiers.find((t) => t.tier === 'lite').sha256;
if (!/^[0-9a-f]{64}$/.test(want || '')) throw new Error('no pinned sha256 for the lite model');
const sha = (b) => createHash('sha256').update(b).digest('hex');

if (fs.existsSync(OUT) && sha(fs.readFileSync(OUT)) === want) console.log('model already present');
else {
  const r = await fetch(URL_);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const b = Buffer.from(await r.arrayBuffer());
  if (sha(b) !== want) throw new Error('sha256 mismatch: ' + sha(b));
  fs.mkdirSync('recite-cache', { recursive: true });
  fs.writeFileSync(OUT, b);
  console.log('model ok', b.length);
}
