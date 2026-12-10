// Notification adapters. Each logs + persists; wire real providers where marked.
const db = require('./store');

function send(to, channel, message) {
  const n = { id: db.uid('N'), to, channel, message, ts: Date.now() };
  db.get().notifications.push(n);
  console.log(`[notify:${channel}] -> ${to}: ${message}`);
  // PUSH: firebase-admin messaging().send(...)   SMS: twilio.messages.create(...)   EMAIL: nodemailer
  return n;
}
module.exports = { push: (to, m) => send(to, 'push', m), sms: (to, m) => send(to, 'sms', m) };
