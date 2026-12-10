// Agent workflow: Understand -> Match -> Verify -> Notify -> Hand over.
const db = require('./store');
const { parse, rank, answerMatches } = require('./matching');
const notify = require('./notify');

const MAX_ATTEMPTS = 3;
const VERIFY_THRESHOLD = 0.5;
const pct = (v) => Math.round(v * 100);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function clean(input, { needItem = true } = {}) {
  const description = String(input.description || '').trim();
  if (description.length < 3 || description.length > 500) throw new HttpError(400, 'Description must be 3-500 characters.');
  if (!db.place(input.place)) throw new HttpError(400, 'Unknown place.');
  const ts = input.time ? Date.parse(input.time) : Date.now();
  if (Number.isNaN(ts)) throw new HttpError(400, 'Invalid time.');
  return { description, place: input.place, ts, imageColor: String(input.imageColor || '').toLowerCase().slice(0, 12) };
}

// Strip secrets before sending a found item to a claimant.
const publicCandidate = (x, withQuestion) => ({
  foundId: x.item.id,
  title: x.item.title,
  description: x.item.description,
  place: x.item.place,
  hoursAfterLost: Math.round(x.s.gapHours * 10) / 10,
  scores: { wording: x.s.text, look: x.s.look, timing: x.s.time, place: x.s.place },
  total: x.s.total,
  question: withQuestion ? x.item.question : undefined,
});

function candidatesFor(report) {
  const avail = db.get().found.filter((f) => f.status === 'available');
  return rank(report, avail);
}

function reportLost(input) {
  const base = clean(input);
  const log = [];
  const report = { id: db.uid('L'), who: String(input.who || 'You').slice(0, 40), ...base, status: 'open' };
  const parsed = parse(report.description, report.imageColor);
  log.push(`Understand: category [${parsed.cats.join(', ') || 'unclear'}], colours [${parsed.cols.join(', ') || 'none'}]`);

  const found = db.get().found.filter((f) => f.status === 'available');
  log.push(`Match: compared against ${found.length} found items`);
  const cands = candidatesFor(report);
  const top = cands[0];
  let needsVerification = false;

  if (!top) log.push('Match: nothing above 35%. Report kept open; new found items will be checked against it.');
  else if (top.s.total < VERIFY_THRESHOLD) log.push(`Match: best is ${top.item.title} at ${pct(top.s.total)}%, too low to ask for proof. Watching.`);
  else { needsVerification = true; log.push(`Match: best is ${top.item.title} at ${pct(top.s.total)}%. Verification required.`); }

  db.get().lost.push(report);
  db.save();
  return {
    reportId: report.id,
    extracted: parsed,
    candidates: cands.map((x, i) => publicCandidate(x, i === 0 && needsVerification)),
    needsVerification,
    log,
  };
}

function matchesForReport(reportId) {
  const report = db.get().lost.find((l) => l.id === reportId);
  if (!report) throw new HttpError(404, 'Report not found.');
  const cands = candidatesFor(report);
  const needs = cands[0] && cands[0].s.total >= VERIFY_THRESHOLD;
  return {
    reportId, place: report.place, description: report.description, needsVerification: !!needs,
    candidates: cands.map((x, i) => publicCandidate(x, i === 0 && needs)),
  };
}

function reportFound(input) {
  const base = clean(input);
  const question = String(input.question || '').trim().slice(0, 160) || 'Describe something inside or on the item.';
  const answer = String(input.answer || '').trim().toLowerCase().slice(0, 80);
  if (!answer) throw new HttpError(400, 'Give the correct answer to your private question.');

  const item = {
    id: db.uid('F'), title: base.description.split(/[,.]/)[0].slice(0, 40), ...base,
    question, answer, finder: String(input.who || 'You').slice(0, 40), status: 'available',
  };
  db.get().found.push(item);

  const log = [`Understand: stored "${item.title}" with a private verification question`];
  const open = db.get().lost.filter((l) => l.status === 'open');
  const owners = open
    .map((l) => ({ l, s: require('./matching').score(l, item) }))
    .filter((x) => x.s.total >= 0.4)
    .sort((a, b) => b.s.total - a.s.total);

  log.push(`Match: checked ${open.length} open lost reports`);
  const notified = owners.slice(0, 3).map((x) => {
    log.push(`Notify: ${x.l.who}'s report fits at ${pct(x.s.total)}%`);
    return notify.push(x.l.who, `A possible match for "${x.l.description}" was found. Open /?report=${x.l.id} to claim it.`);
  });
  if (!owners.length) log.push('Match: no open report fits yet; watching new reports.');
  db.save();
  return {
    foundId: item.id, log, notified: notified.length,
    possibleOwners: owners.slice(0, 3).map((x) => ({ who: x.l.who, reportId: x.l.id, total: x.s.total, scores: { wording: x.s.text, look: x.s.look, timing: x.s.time, place: x.s.place } })),
    question,
  };
}

function nearestDesk(placeId) {
  const p = db.place(placeId);
  return db.PLACES.filter((d) => d.desk).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
}

function claim({ reportId, foundId, privateAnswer, story }) {
  const D = db.get();
  const report = D.lost.find((l) => l.id === reportId);
  const item = D.found.find((f) => f.id === foundId);
  if (!report || !item) throw new HttpError(404, 'Report or item not found.');
  if (item.status !== 'available') throw new HttpError(409, 'This item is no longer available.');

  const log = [];
  let c = D.claims.find((x) => x.reportId === reportId && x.foundId === foundId);
  if (!c) { c = { id: db.uid('C'), reportId, foundId, attempts: 0, status: 'pending' }; D.claims.push(c); }
  if (c.attempts >= MAX_ATTEMPTS) throw new HttpError(429, 'Too many failed attempts. Please visit a help desk with ID.');

  const { score } = require('./matching');
  const s = score(report, item);
  const secretOk = answerMatches(privateAnswer, item.answer);
  const placeName = db.place(item.place).name.toLowerCase();
  const storyOk = placeName.split(' ').some((w) => w.length > 3 && String(story || '').toLowerCase().includes(w));
  const confidence = Math.min(0.99, s.total * 0.5 + (secretOk ? 0.45 : 0) + (storyOk ? 0.08 : 0));
  log.push(`Verify: private answer ${secretOk ? 'correct' : 'incorrect'}, location story ${storyOk ? 'consistent' : 'unclear'}, confidence ${pct(confidence)}%`);

  if (!secretOk) {
    c.attempts += 1;
    db.save();
    notify.sms(item.finder, `Someone tried to claim "${item.title}" with a wrong answer. It stays on hold.`);
    log.push('Notify: finder alerted about failed claim');
    return { verified: false, attemptsLeft: MAX_ATTEMPTS - c.attempts, log };
  }

  const desk = nearestDesk(item.place);
  const code = 'TB-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const deadline = Date.now() + 48 * 36e5;
  Object.assign(c, { status: 'verified', code, deskId: desk.id, deadline, confidence });
  item.status = 'reserved';
  report.status = 'matched';

  const n1 = notify.push(report.who, `Your ${item.title.toLowerCase()} is safe. Pick it up at ${desk.name} with code ${code}.`);
  const n2 = notify.sms(item.finder, `The owner of "${item.title}" is verified. Please drop it at ${desk.name} before ${new Date(deadline).toLocaleString()}.`);
  log.push('Notify: push to owner, SMS to finder', `Hand over: ${desk.name}, code ${code}`);
  db.save();
  return {
    verified: true, confidence, log,
    notifications: [n1, n2].map((n) => ({ channel: n.channel, to: n.to, message: n.message })),
    handover: { code, desk: desk.name, deadline },
  };
}

// Desk staff scan the code to release the item and close the case.
function redeem(code) {
  const D = db.get();
  const c = D.claims.find((x) => x.code === String(code || '').toUpperCase() && x.status === 'verified');
  if (!c) throw new HttpError(404, 'Unknown or already used code.');
  if (Date.now() > c.deadline) throw new HttpError(410, 'Code expired.');
  c.status = 'returned';
  D.found.find((f) => f.id === c.foundId).status = 'returned';
  db.save();
  return { returned: true, foundId: c.foundId };
}

module.exports = { reportLost, reportFound, matchesForReport, claim, redeem, HttpError };
