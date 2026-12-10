// Smoke test of the full workflow (uses a fresh seed). Run: npm test
const assert = require('assert');
const db = require('./src/store');
const agent = require('./src/agent');
db.reset();

const lost = agent.reportLost({ description: 'Lost my black leather wallet, Fossil brand, has my ID', place: 'fc', time: new Date(Date.now() - 7 * 36e5).toISOString(), who: 'Asha' });
assert.strictEqual(lost.candidates[0].title, 'Black leather wallet');
assert(lost.needsVerification);
assert(!JSON.stringify(lost).includes('ananya'), 'answer must never leak');

const bad = agent.claim({ reportId: lost.reportId, foundId: lost.candidates[0].foundId, privateAnswer: 'rahul', story: '' });
assert.strictEqual(bad.verified, false);

const good = agent.claim({ reportId: lost.reportId, foundId: lost.candidates[0].foundId, privateAnswer: 'Ananya', story: 'near the station' });
assert(good.verified && /^TB-/.test(good.handover.code));
assert.strictEqual(agent.redeem(good.handover.code).returned, true);

const f = agent.reportFound({ description: 'Brown leather purse with a lipstick', place: 'fc', time: new Date().toISOString(), question: 'Which brand lipstick?', answer: 'Lakme' });
assert(f.possibleOwners.some((o) => o.who === 'Priya'));
console.log('All checks passed');
