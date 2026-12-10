// Tiny JSON-file store. Swap for Postgres (+ pgvector) in production.
const fs = require('fs');
const path = require('path');

const FILE = process.env.VERCEL
  ? path.join('/tmp', 'tagback-db.json')
  : path.join(__dirname, '..', 'data', 'db.json');
const H = 36e5;

const PLACES = [
  { id: 'cs',  name: 'Central Station', x: 70,  y: 55,  desk: true },
  { id: 'lib', name: 'City Library',    x: 235, y: 45,  desk: true },
  { id: 'fc',  name: 'Food Court',      x: 315, y: 140, desk: false },
  { id: 'mg',  name: 'Metro Gate 2',    x: 115, y: 150, desk: true },
  { id: 'pk',  name: 'Riverside Park',  x: 255, y: 215, desk: false },
  { id: 'tc',  name: 'Tech Campus',     x: 60,  y: 225, desk: false },
];

function seed() {
  const now = Date.now();
  const f = (id, title, description, place, hrs, question, answer, finder) => ({
    id, title, description, place, ts: now - hrs * H, imageColor: '',
    question, answer: answer.toLowerCase(), finder, status: 'available',
  });
  return {
    found: [
      f('F1', 'Black leather wallet', 'Slim black bifold wallet, Fossil logo, a few cards inside', 'cs', 5, 'Whose name is on the ID card inside?', 'ananya', 'Ravi'),
      f('F2', 'Navy backpack', 'Navy blue Wildcraft backpack with laptop sleeve and a mountain sticker', 'lib', 20, 'What sticker is on the front pocket?', 'mountain', 'Meera'),
      f('F3', 'Phone in blue case', 'Smartphone with blue case and cracked screen guard', 'fc', 3, 'What is the lock screen wallpaper?', 'dog', 'Sam'),
      f('F4', 'Brown leather wallet', 'Brown Tommy wallet with cash and a metro card', 'fc', 30, 'How much cash is inside, roughly?', '500', 'Isha'),
      f('F5', 'Car keys', 'Silver car key with red football keychain, Hyundai fob', 'mg', 8, 'What shape is the keychain?', 'football', 'Kiran'),
      f('F6', 'Headphones', 'Black Sony over-ear headphones in a grey pouch', 'pk', 12, 'What colour is the pouch?', 'grey', 'Dev'),
    ],
    lost: [
      { id: 'L1', who: 'Rohan', description: 'Black Sony headphones lost near the park', place: 'pk', ts: now - 14 * H, imageColor: '', status: 'open' },
      { id: 'L2', who: 'Priya', description: 'Brown leather purse with Lakme lipstick inside', place: 'fc', ts: now - 28 * H, imageColor: '', status: 'open' },
    ],
    claims: [],
    notifications: [],
  };
}

let db;
function load() {
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); }
  catch { db = seed(); save(); }
  return db;
}
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
}
const get = () => db || load();
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const place = (id) => PLACES.find((p) => p.id === id);

module.exports = { PLACES, H, get, save, uid, place, reset: () => { db = seed(); save(); } };
