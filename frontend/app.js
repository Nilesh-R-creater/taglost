// Frontend: talks to the Tagback API (see ../backend/server.js).
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pc = (v) => Math.round(v * 100);
const STAGES = ['Understand', 'Match', 'Verify', 'Notify', 'Hand over'];
let PLACES = [], mode = 'lost', imageColor = '', busy = false;

async function api(path, body) {
  const r = await fetch('/api' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const placeName = (id) => (PLACES.find((p) => p.id === id) || {}).name || id;
const stages = (active, done = -1) => { $('#stages').innerHTML = STAGES.map((s, i) => `<li class="${i <= done ? 'done' : i === active ? 'act' : ''}">${s}</li>`).join(''); };
const logLines = (lines) => { $('#log').innerHTML = lines.map((l) => `<li>${esc(l)}</li>`).join(''); };
const bar = (n, v) => `<span>${n}</span><span class="bar"><b style="width:${pc(v)}%"></b></span><span>${pc(v)}%</span>`;
const bars = (s) => `<div class="bars">${bar('Wording', s.wording)}${bar('Look and colour', s.look)}${bar('Timing', s.timing)}${bar('Place', s.place)}</div>`;
const tzLocal = (d) => new Date(d - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

function mapSvg(lostPlace, cands) {
  const l = PLACES.find((p) => p.id === lostPlace);
  const lines = cands.map((c, i) => { const f = PLACES.find((p) => p.id === c.place); return `<line x1="${l.x}" y1="${l.y}" x2="${f.x}" y2="${f.y}" stroke="var(--tag)" stroke-width="${i ? 1 : 2}" stroke-dasharray="${i ? '3 4' : '0'}"/>`; }).join('');
  const dots = PLACES.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="5" fill="${p.desk ? 'var(--ok)' : 'var(--mut)'}"/><text x="${p.x + 8}" y="${p.y + 4}">${p.name}</text>`).join('');
  return `<div class="mapw"><svg viewBox="0 0 390 260" width="100%" style="min-width:340px;max-width:560px" role="img" aria-label="Map of the lost place and candidate items"><rect width="390" height="260" rx="10" fill="var(--bg)" stroke="var(--line)"/><path d="M0 110H390M180 0V260" stroke="var(--line)" stroke-width="10" fill="none"/>${lines}${dots}<circle cx="${l.x}" cy="${l.y}" r="12" fill="none" stroke="var(--tag)" stroke-width="3"/></svg><div class="meta">Orange ring: where it was lost. Green dots: help desks.</div></div>`;
}

function renderMatches(res, lostPlace) {
  const cards = res.candidates.map((c, i) => `<div class="cand ${i ? '' : 'top'}"><div class="row"><div><h3>${esc(c.title)}</h3><div class="meta">${esc(c.description)}</div><div class="meta">Found at ${esc(placeName(c.place))}, ${c.hoursAfterLost >= 0 ? Math.round(c.hoursAfterLost) + 'h after you lost it' : 'before you lost it'}</div></div><div class="pct">${pc(c.total)}%</div></div>${bars(c.scores)}</div>`).join('');
  $('#out').innerHTML = `<h2>Ranked matches</h2>${cards}${res.candidates.length ? mapSvg(lostPlace, res.candidates) : ''}<div id="ver"></div>`;
  const top = res.candidates[0];
  if (!top) return $('#ver').innerHTML = '<div class="card"><h3>No strong match yet</h3><p>Your report is saved. The agent will check every new found item against it.</p></div>';
  if (!res.needsVerification) return $('#ver').innerHTML = '<div class="note">Confidence is too low to ask for proof. The agent keeps watching for better matches.</div>';
  stages(2, 1);
  $('#ver').innerHTML = `<div class="card" style="margin-top:12px"><h2>Prove it’s yours</h2><p class="meta">The finder set a private question. You never see the expected answer.</p><label for="v1">${esc(top.question)}</label><input id="v1" autocomplete="off"><label for="v2">Roughly where and when did you lose it?</label><input id="v2" placeholder="e.g. Food Court, around 5 pm" autocomplete="off"><button class="btn" id="vb">Submit answers</button></div>`;
  $('#vb').onclick = () => submitClaim(res.reportId, top.foundId);
}

async function submitClaim(reportId, foundId) {
  const a = $('#v1').value;
  if (!a.trim()) return $('#v1').focus();
  $('#vb').disabled = true;
  try {
    const r = await api('/claims', { reportId, foundId, privateAnswer: a, story: $('#v2').value });
    logLines(r.log);
    if (!r.verified) {
      stages(-1, 1);
      $('#vb').disabled = false;
      return $('#ver').insertAdjacentHTML('beforeend', `<div class="verdict bad">Answer didn’t match. ${r.attemptsLeft} attempt(s) left. The item stays on hold and the finder was alerted.</div>`);
    }
    stages(3, 2); await sleep(700);
    const notes = r.notifications.map((n) => `<div class="note"><b>${n.channel === 'sms' ? 'SMS' : 'Push'} to ${esc(n.to)}:</b> ${esc(n.message)}</div>`).join('');
    $('#ver').insertAdjacentHTML('beforeend', `<div class="verdict ok">Verified with ${pc(r.confidence)}% confidence.</div>${notes}`);
    stages(4, 3); await sleep(700);
    $('#ver').insertAdjacentHTML('beforeend', `<div class="card" style="margin-top:8px"><h3>Pickup plan</h3><div class="code">${esc(r.handover.code)}</div><p style="margin:4px 0">Show this code and a photo ID at <b>${esc(r.handover.desk)}</b> before ${new Date(r.handover.deadline).toLocaleString()}. Desk staff redeem the code to close the case.</p></div>`);
    stages(-1, 4);
  } catch (e) { $('#vb').disabled = false; $('#ver').insertAdjacentHTML('beforeend', `<div class="verdict bad">${esc(e.message)}</div>`); }
}

async function submit() {
  const description = $('#desc').value.trim();
  if (!description) return $('#desc').focus();
  if (busy) return; busy = true; $('#go').disabled = true;
  const body = { who: $('#who').value.trim() || 'You', description, place: $('#place').value, time: $('#when').value, imageColor };
  try {
    stages(0); await sleep(500); stages(1);
    if (mode === 'lost') {
      const res = await api('/lost', body);
      logLines(res.log); renderMatches(res, body.place); if (!res.needsVerification) stages(-1, 1);
    } else {
      const res = await api('/found', { ...body, question: $('#q1').value, answer: $('#a1').value });
      logLines(res.log); stages(3, 2); await sleep(500);
      const owners = res.possibleOwners.map((o) => `<div class="note"><b>${esc(o.who)}</b> reported a similar item (${pc(o.total)}% match) and was notified with your question: “${esc(res.question)}”${bars(o.scores)}</div>`).join('');
      $('#out').innerHTML = `<div class="card"><h2>${res.possibleOwners.length ? 'Possible owners notified' : 'Posted'}</h2>${owners || '<p>No open report fits yet. The agent will alert you when one arrives.</p>'}</div>`;
      stages(-1, 3);
    }
    loadStats();
  } catch (e) { $('#out').innerHTML = `<div class="card"><div class="verdict bad">${esc(e.message)}</div></div>`; stages(-1); }
  finally { busy = false; $('#go').disabled = false; }
}

// Photo "vision": dominant colour via canvas (replace with backend vision.js for richer attributes).
const NAMED = { black: [25, 25, 25], white: [235, 235, 235], blue: [40, 70, 150], red: [190, 40, 40], green: [50, 130, 70], brown: [110, 70, 40], silver: [160, 165, 170], pink: [230, 150, 180], yellow: [230, 200, 50], orange: [230, 130, 40], purple: [120, 60, 150] };
$('#img').onchange = (e) => {
  const f = e.target.files[0]; imageColor = ''; $('#prev').style.display = 'none'; if (!f) return;
  const url = URL.createObjectURL(f), im = new Image();
  im.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 24;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, 24, 24);
    const d = x.getImageData(6, 6, 12, 12).data; let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    r /= n; g /= n; b /= n; let best = 1e9;
    for (const k in NAMED) { const [a, b2, c2] = NAMED[k], dd = (a - r) ** 2 + (b2 - g) ** 2 + (c2 - b) ** 2; if (dd < best) { best = dd; imageColor = k; } }
    $('#pimg').src = url; $('#vis').textContent = 'Photo reads as ' + imageColor; $('#prev').style.display = 'flex';
  };
  im.src = url;
};

function setMode(m) {
  mode = m; $('#mLost').setAttribute('aria-pressed', m === 'lost'); $('#mFound').setAttribute('aria-pressed', m === 'found');
  $('#fx').classList.toggle('hide', m === 'lost'); $('#go').textContent = m === 'lost' ? 'Find matches' : 'Post found item';
}
$('#mLost').onclick = () => setMode('lost'); $('#mFound').onclick = () => setMode('found');
$('#go').onclick = submit;
$('#demo').onclick = () => {
  if (mode === 'lost') { $('#desc').value = 'Lost my black leather wallet, Fossil brand, has my ID and a few cards'; $('#place').value = 'fc'; $('#when').value = tzLocal(Date.now() - 7 * 36e5); }
  else { $('#desc').value = 'Brown leather purse with a lipstick inside'; $('#place').value = 'fc'; $('#when').value = tzLocal(Date.now() - 2 * 36e5); $('#q1').value = 'Which lipstick brand is inside?'; $('#a1').value = 'Lakme'; }
};

async function loadStats() { try { const s = await api('/stats'); $('#stats').textContent = `${s.found} found items waiting · ${s.openReports} open reports · ${s.returned} returned`; } catch {} }

(async function init() {
  PLACES = await api('/places');
  PLACES.forEach((p) => $('#place').add(new Option(p.name, p.id)));
  $('#when').value = tzLocal(Date.now() - 6 * 36e5);
  stages(-1); loadStats();
  const rid = new URLSearchParams(location.search).get('report'); // deep link from a notification
  if (rid) { try { const m = await api(`/reports/${encodeURIComponent(rid)}/matches`); renderMatches(m, m.place); } catch (e) { $('#out').innerHTML = `<div class="card">${esc(e.message)}</div>`; } }
})();
