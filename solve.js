// diff-speed: a fast drop-in for makefun-diff 1.0.0.
//
// A fresh implementation of make.fun's own rule (same patch format, same edit
// script, same tie-break: Myers's greedy search, deletion preferred on a tie,
// no edge pruning). It is faster than the house baseline because the search
// keeps its trace in flat Int32Arrays instead of allocating a path object per
// step, and because lines are hashed to small integers once so every snake
// comparison is an integer compare.
//
// Line rule: a text is cut after every "\n" (the only separator; "\r" is part
// of its line); a last line with no "\n" is a line too. Two lines are equal
// only when they are the same code units, newline or its absence included.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const OP = ['=', '-', '+'];

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Identical texts are the first line alone: skip the search entirely.
  if (input.old === input.new) {
    return `${FORMAT} old=${n} new=${m} hunks=0 deleted=0 inserted=0\n`;
  }

  // Hash every distinct line to a small integer id, so the search compares
  // integers instead of strings. One map serves both texts.
  const ids = new Map();
  const ai = new Int32Array(n);
  const bi = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    ai[i] = id;
  }
  for (let j = 0; j < m; j++) {
    const s = b[j];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    bi[j] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  // The middle slices the search runs on, as id views (no copying).
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  const A = ai.subarray(prefix, n - suffix);
  const B = bi.subarray(prefix, m - suffix);

  // Myers's greedy search, keeping the whole trace: Vs[d] is an Int32Array
  // indexed by k + d holding the furthest x reached on diagonal k at depth d
  // (after following its snake), or -1 when no path reached that diagonal.
  // A deletion from diagonal k - 1 reaches xPrev + 1, an insertion from
  // diagonal k + 1 keeps xPrev; the deletion wins when both reach the same
  // point (and whenever it reaches at least as far). A move is a candidate
  // only while a line of its kind is left to consume.
  const Vs = [];
  let D = -1;
  let K = 0;
  {
    let x = 0;
    let y = 0;
    while (x < N && y < M && A[x] === B[y]) { x++; y++; }
    const v0 = new Int32Array(1);
    v0[0] = x;
    Vs.push(v0);
    if (x === N && y === M) { D = 0; K = 0; }
  }
  for (let d = 1; D < 0; d++) {
    const prev = Vs[d - 1];
    const pd = d - 1;
    const v = new Int32Array(2 * d + 1);
    v.fill(-1);
    for (let k = -d; k <= d; k += 2) {
      const i1 = k - 1 + pd;
      let del = -1;
      if (i1 >= 0 && i1 < prev.length) {
        const px = prev[i1];
        if (px !== -1 && px < N) del = px + 1;
      }
      const i2 = k + 1 + pd;
      let ins = -1;
      if (i2 >= 0 && i2 < prev.length) {
        const px = prev[i2];
        if (px !== -1 && px - (k + 1) < M) ins = px;
      }
      if (del < 0 && ins < 0) continue;
      let x = del >= ins ? del : ins;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      v[k + d] = x;
      if (x === N && y === M) { D = d; K = k; break; }
    }
    Vs.push(v);
  }

  // Backtrack the trace into the edit script's runs, collected in reverse:
  // at each depth the move (one deletion or insertion) and the snake after it.
  const segs = [];
  let x = N;
  let k = K;
  for (let d = D; d >= 1; d--) {
    const prev = Vs[d - 1];
    const pd = d - 1;
    const i1 = k - 1 + pd;
    let del = -1;
    if (i1 >= 0 && i1 < prev.length) {
      const px = prev[i1];
      if (px !== -1 && px < N) del = px + 1;
    }
    const i2 = k + 1 + pd;
    let ins = -1;
    if (i2 >= 0 && i2 < prev.length) {
      const px = prev[i2];
      if (px !== -1 && px - (k + 1) < M) ins = px;
    }
    let kind;
    let xBefore;
    let prevX;
    if (del >= ins) { kind = DELETE; xBefore = del; prevX = prev[i1]; k = k - 1; }
    else { kind = INSERT; xBefore = ins; prevX = prev[i2]; k = k + 1; }
    const snake = x - xBefore;
    if (snake > 0) segs.push([KEEP, snake]);
    segs.push([kind, 1]);
    x = prevX;
  }
  if (Vs[0][0] > 0) segs.push([KEEP, Vs[0][0]]);
  segs.reverse();

  // The runs, with the trimmed prefix and suffix kept and neighbours of one
  // kind merged, as the reference's component list has them.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  if (prefix > 0) pushRun(KEEP, prefix);
  for (let s = 0; s < segs.length; s++) pushRun(segs[s][0], segs[s][1]);
  if (suffix > 0) pushRun(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (run.kind === KEEP) {
      o += run.count;
      p += run.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (run.kind === DELETE) {
      c.dels += run.count;
      o += run.count;
      deleted += run.count;
    } else {
      c.ins += run.count;
      p += run.count;
      inserted += run.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let ci = 0; ci < changes.length; ci++) {
    const c = changes[ci];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written(OP[KEEP], a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(OP[DELETE], a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(OP[INSERT], b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(OP[KEEP], a[at]));
  }
  return out.join('');
}
