// Builds recite-cache/out/: the recitation engine, the 4-surah reference, the model and the WASM runtime.
// Usage: node tools/build-recite.mjs [--serve]
import fs from 'fs';
import { createHash } from 'crypto';
import * as esbuild from 'esbuild';
import { MODEL_REGISTRY } from '@tilawa/core';

const OUT = 'recite-cache/out';
export const SURAHS = { 1: 7, 112: 4, 113: 5, 114: 6 };
const tier = MODEL_REGISTRY.tiers.find((t) => t.tier === 'lite');

/** The reference reduced to our surahs; ayah records are kept untouched. */
export function filterReference(ref) {
  const ayahs = ref.ayahs.filter((a) => SURAHS[a.s]);
  for (const [s, n] of Object.entries(SURAHS)) {
    const got = ayahs.filter((a) => a.s === +s).map((a) => a.a);
    if (got.length !== n || got.some((a, i) => a !== i + 1)) throw new Error(`surah ${s}: unexpected ayahs ${got}`);
  }
  return { ...ref, ayahs };
}

export async function buildRecite() {
  const ref = JSON.parse(fs.readFileSync('node_modules/@tilawa/core/assets/ref-v3.json', 'utf8'));
  const small = JSON.stringify(filterReference(ref));
  const model = fs.readFileSync('recite-cache/model.onnx');
  if (createHash('sha256').update(model).digest('hex') !== tier.sha256) throw new Error('model sha256 mismatch: run tools/fetch-recite-model.mjs');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(OUT + '/ref.json', small);
  fs.writeFileSync(OUT + '/model.onnx', model);
  for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) fs.copyFileSync('node_modules/onnxruntime-web/dist/' + f, OUT + '/' + f);
  fs.copyFileSync('tools/recite-test.html', OUT + '/recite-test.html');
  await esbuild.build({
    entryPoints: { engine: 'src/recite/engine.js' }, bundle: true, format: 'esm', outdir: OUT, minify: true,
    charset: 'utf8', target: ['es2022'], logLevel: 'info',
    // CPU-only runtime (14 MB) instead of the WebGPU one (26 MB): Tilawa runs on WASM by default anyway.
    alias: { 'onnxruntime-web/all': 'onnxruntime-web/wasm' },
  });
  console.log('reference', small.length, 'chars');
}

if (process.argv[1]?.endsWith('build-recite.mjs')) {
  await buildRecite();
  if (process.argv.includes('--serve')) {
    const ctx = await esbuild.context({});
    await ctx.serve({ servedir: OUT, port: 5174, host: '127.0.0.1' });
    console.log('http://localhost:5174/recite-test.html');
  }
}
