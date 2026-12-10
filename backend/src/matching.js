// Multi-signal matcher: wording, look/colour, timing, place.
// Replace parse() with embeddings (text + CLIP image vectors) for production.
const { H, place } = require('./store');

const SYN = {
  wallet: 'wallet purse billfold',
  phone: 'phone mobile iphone smartphone android',
  bag: 'bag backpack rucksack satchel',
  keys: 'key keys keychain fob',
  headphones: 'headphones earphones headset earbuds airpods',
};
const CAT = {};
for (const c in SYN) SYN[c].split(' ').forEach((w) => (CAT[w] = c));

const COL = {
  black: 'black', white: 'white', blue: 'blue', navy: 'blue', red: 'red', green: 'green',
  brown: 'brown', tan: 'brown', silver: 'silver', grey: 'silver', gray: 'silver',
  pink: 'pink', yellow: 'yellow', orange: 'orange', purple: 'purple',
};
const STOP = new Set('the and with for was lost found near some has have inside small big left from this that its'.split(' '));

function parse(text, imageColor) {
  const cats = new Set(), cols = new Set(), toks = new Set();
  (String(text).toLowerCase().match(/[a-z0-9]+/g) || []).forEach((w) => {
    if (CAT[w]) cats.add(CAT[w]);
    else if (COL[w]) cols.add(COL[w]);
    else if (w.length > 2 && !STOP.has(w)) toks.add(w.replace(/s$/, ''));
  });
  if (imageColor && COL[imageColor]) cols.add(COL[imageColor]);
  return { cats: [...cats], cols: [...cols], toks: [...toks] };
}

// a = lost report, b = found item (both records from the store)
function score(a, b) {
  const A = parse(a.description, a.imageColor), B = parse(b.title + ' ' + b.description, b.imageColor);
  const sB = { cats: new Set(B.cats), cols: new Set(B.cols), toks: new Set(B.toks) };

  const both = A.cats.length && B.cats.length;
  const catOk = both ? (A.cats.some((c) => sB.cats.has(c)) ? 1 : 0) : 0.4;
  const overlap = A.toks.filter((t) => sB.toks.has(t)).length;
  const ovs = A.toks.length && B.toks.length ? overlap / Math.min(A.toks.length, B.toks.length) : 0;
  const text = (catOk * 0.6 + Math.min(1, ovs * 1.5) * 0.4) * (catOk || !both ? 1 : 0.3);

  const look = A.cols.length && B.cols.length ? (A.cols.some((c) => sB.cols.has(c)) ? 1 : 0) : 0.5;

  const gapHours = (b.ts - a.ts) / H; // found after lost => positive
  const time = gapHours < -1 ? 0.1 : Math.exp(-Math.max(gapHours, 0) / 36);

  const pa = place(a.place), pb = place(b.place);
  const dist = Math.hypot(pa.x - pb.x, pa.y - pb.y);
  const loc = Math.exp(-dist / 110);

  let total = 0.35 * text + 0.2 * look + 0.15 * time + 0.3 * loc;
  if (both && !catOk) total *= 0.4;
  return { text, look, time, place: loc, total, gapHours };
}

function rank(lost, foundItems, min = 0.35, limit = 3) {
  return foundItems
    .map((f) => ({ item: f, s: score(lost, f) }))
    .filter((x) => x.s.total >= min)
    .sort((x, y) => y.s.total - x.s.total)
    .slice(0, limit);
}

// Lenient free-text answer check (case, punctuation, short prefixes).
function answerMatches(given, expected) {
  const g = String(given).toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  if (!g) return false;
  return g.includes(expected) || (g.length > 2 && expected.includes(g)) || (g.length > 3 && expected.startsWith(g.slice(0, 4)));
}

module.exports = { parse, score, rank, answerMatches };
