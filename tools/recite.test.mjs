// node --test tools/recite.test.mjs
// 1) judge on hand-made events; 2) the real Tilawa tracker/checker on synthetic phonemes (no audio),
// with the full and the 4-surah reference. This proves the logic, NOT accuracy on real (children's) voices.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { createEngine, loadReferenceIndex, MODEL_REGISTRY } from '@tilawa/core';
import { Take, Challenge } from '../src/recite/judge.js';
import { filterReference, SURAHS } from './build-recite.mjs';

const full = JSON.parse(fs.readFileSync('node_modules/@tilawa/core/assets/ref-v3.json', 'utf8'));
const small = filterReference(full);
const counts = (s) => Object.fromEntries(small.ayahs.filter((a) => a.s === s).map((a) => [a.a, a.w.length]));

// ── judge ──
const pos = (ayah, word, state = 'locked', start = ayah) => ({ type: 'position', state, observed: [{ word: { surah: 112, ayah, word }, span: { start: { surah: 112, ayah: start, word: 1 } } }] });
const err = (state, ayah, id = 'e') => ({ type: 'checker', id, state, errorClass: 'wrong_word', location: { surah: 112, ayah, word: 1 } });
const END = { 1: 4, 2: 2, 3: 4, 4: 5 };
const judge = (...ev) => { const t = new Take(112, 1, 4, END); ev.forEach((e) => t.push(e)); return t.verdict(); };
const all = [pos(1, 4), pos(2, 2), pos(3, 4), pos(4, 5)];
test('complete', () => assert.ok(judge(...all).pass));
test('span covers an ayah between two events', () => assert.ok(judge(pos(1, 4), pos(3, 4, 'locked', 1), pos(4, 5)).pass));
test('missing ayah', () => assert.deepEqual(judge(pos(1, 4), pos(3, 4), pos(4, 5)).bad, [2]));
test('stopped before the end', () => assert.deepEqual(judge(...all.slice(0, 3), pos(4, 3)).bad, [4]));
test('confirmed', () => assert.deepEqual(judge(...all, err('confirmed', 3)).bad, [3]));
for (const s of ['uncertain', 'resolved', 'suspected']) test(s + ' does not fail', () => assert.ok(judge(...all, err(s, 3)).pass));
test('self-correction', () => assert.ok(judge(...all, err('suspected', 3), err('resolved', 3)).pass));
test('unlocked positions do not count', () => assert.equal(judge(pos(1, 4, 'ambiguous')).heard, false));
test('challenge: retry single ayahs, then pass', () => {
  const c = new Challenge(112, END);
  assert.equal(c.apply({ heard: true, pass: false, bad: [2, 4] }), 'retry');
  assert.deepEqual([c.next().from, c.next().to], [1, 2]);
  assert.equal(c.apply({ heard: true, pass: true, bad: [] }), 'retry');
  assert.equal(c.parentOffered, false);
  assert.equal(c.next().from, 4);
  assert.equal(c.apply({ heard: true, pass: true, bad: [] }), 'passed');
});
test('challenge: parent after two tries', () => {
  const c = new Challenge(112, END);
  c.apply({ heard: true, pass: false, bad: [2] }); assert.equal(c.parentOffered, false);
  c.apply({ heard: true, pass: false, bad: [2] }); assert.equal(c.parentOffered, true);
});
test('challenge: a child the model cannot hear is never stuck', () => {
  const c = new Challenge(112, END);
  c.apply({ heard: false }); assert.equal(c.apply({ heard: false }), 'silence');
  assert.equal(c.passed, null); assert.equal(c.parentOffered, true);
});

// ── real engine, synthetic phonemes ──
const tier = MODEL_REGISTRY.tiers.find((t) => t.tier === 'lite');
const engines = Object.entries({ full, small }).map(([name, ref]) => [name, createEngine({
  reference: loadReferenceIndex(ref),
  model: { manifest: tier.manifest, backend: { name: 'none', run: async () => { throw new Error('unused'); }, release: async () => {} } },
})]);
function recite(engine, s, ayahs, from = 1, to = SURAHS[s], editWord = null) {
  const take = new Take(s, from, to, counts(s));
  const ses = engine.startMemorization({ surah: s, fromAyah: from, toAyah: to }, { confirm: { after: 'delay', ms: 2500 } });
  ses.subscribe((e) => take.push(e));
  let f = 10;
  for (const a of ayahs) {
    let rec = small.ayahs.find((x) => x.s === s && x.a === a), p = rec.p;
    if (editWord?.ayah === a) { const w = p.split('|'); w.splice(editWord.word - 1, 1); p = w.join('|'); }
    const phonemes = [...p].filter((c) => c !== '|').map((c) => ({ p: c, start: (f += 4), end: f, conf: 0.97 }));
    for (const x of phonemes) ses.pushEvidence({ inventory: small.inventory.id, frameMs: 40, phonemes: [x], decodedTo: x.end });
    f += 12;
  }
  ses.pushEvidence({ inventory: small.inventory.id, frameMs: 40, phonemes: [], decodedTo: f + 100 });
  ses.endEvidence();
  return take.verdict();
}
for (const [name, engine] of engines) for (const s of Object.keys(SURAHS).map(Number)) {
  const ay = Array.from({ length: SURAHS[s] }, (_, i) => i + 1);
  test(`${name}: surah ${s} complete passes`, () => assert.deepEqual(recite(engine, s, ay).bad, []));
  for (const a of ay) {
    test(`${name}: ${s} without ayah ${a} fails`, () => assert.ok(!recite(engine, s, ay.filter((x) => x !== a)).pass));
    // retries are asserted on the shipped reference only: the full one cannot lock onto 1:1, 1:2 and 114:6 alone
    if (name === "small") test(`${name}: ${s}:${a} retry passes`, () => {
      const c = new Challenge(s, counts(s)); c.todo = [a];
      const { from, to } = c.next();
      const range = ay.slice(from - 1, to);
      assert.deepEqual(recite(engine, s, range, from, to).bad, []);
      if (from < to) assert.ok(!recite(engine, s, [from], from, to).pass, 'must not pass without the ayah itself');
    });
  }
}
for (const [s, ayah, word] of [[1, 5, 2], [112, 3, 2], [113, 3, 3], [114, 4, 3]])
  for (const [name, engine] of engines)
    test(`${name}: ${s}:${ayah} missing word ${word} fails`, () => assert.ok(!recite(engine, s, Array.from({ length: SURAHS[s] }, (_, i) => i + 1), 1, SURAHS[s], { ayah, word }).pass));
