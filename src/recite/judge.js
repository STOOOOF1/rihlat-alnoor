// Decides whether a recitation passes. Pure logic: fed with Tilawa events, no audio and no UI.

/** One take over ayahs [from..to] of a surah. counts[a] = number of words in ayah a. */
export class Take {
  constructor(surah, from, to, counts) {
    Object.assign(this, { surah, from, to, counts });
    this.seen = new Set(); this.finished = false; this.errors = new Map();
  }
  _in(w) { return !!w && w.surah === this.surah && w.ayah >= this.from && w.ayah <= this.to; }
  push(e) {
    if (e.type === 'position' && e.state === 'locked' && e.observed[0]) {
      const { word, span } = e.observed[0];
      if (!this._in(word)) return;
      // the span covers every word the evidence matched, so short ayahs between two events still count
      const start = span && this._in(span.start) ? span.start.ayah : word.ayah;
      for (let a = start; a <= word.ayah; a++) this.seen.add(a);
      if (word.ayah === this.to && word.word >= this.counts[this.to]) this.finished = true;
    } else if (e.type === 'checker') this.errors.set(e.id, e);
  }
  /** Call after session.end(). bad: ayahs to repeat. */
  verdict() {
    const bad = new Set();
    for (const e of this.errors.values()) if (e.state === 'confirmed' && this._in(e.location)) bad.add(e.location.ayah);
    for (let a = this.from; a <= this.to; a++) if (!this.seen.has(a)) bad.add(a);
    if (!this.finished) bad.add(this.to);
    const list = [...bad].sort((a, b) => a - b);
    return { pass: list.length === 0, bad: list, heard: this.seen.size > 0 };
  }
}

/** A surah challenge: the whole surah first, then only the ayahs that need repeating. Never a dead end. */
export class Challenge {
  constructor(surah, counts, maxFails = 2) {
    this.surah = surah; this.counts = counts; this.max = maxFails;
    this.n = Object.keys(counts).length;
    this.fails = 0; this.silences = 0; this.todo = null; this.passed = null;
  }
  next() {
    const a = this.todo?.[0];
    if (!a) return new Take(this.surah, 1, this.n, this.counts);
    // Tilawa cannot lock onto a very short ayah on its own: repeat it together with the one before it.
    const short = this.counts[a] <= 2 && a > 1;
    return new Take(this.surah, short ? a - 1 : a, a, this.counts);
  }
  /** Returns 'passed' | 'retry' | 'silence'. */
  apply(v) {
    if (!v.heard) { this.silences++; return 'silence'; }
    if (!this.todo) this.todo = v.bad.slice();
    else if (v.pass) this.todo.shift();
    if (!this.todo.length) { this.passed = 'recited'; return 'passed'; }
    if (!v.pass) this.fails++;
    return 'retry';
  }
  get parentOffered() { return this.fails + this.silences >= this.max; }
  confirmByParent() { this.passed = 'parent'; }
}
