# Tagback – AI-assisted Lost & Found

```
tagback/
├── backend/
│   ├── server.js          HTTP server (no dependencies): JSON API + serves ../frontend
│   ├── test.js            end-to-end smoke test of the workflow
│   └── src/
│       ├── agent.js       workflow: Understand → Match → Verify → Notify → Hand over
│       ├── matching.js    scoring (wording 35%, look 20%, timing 15%, place 30%)
│       ├── store.js       JSON-file database, places, seed data
│       ├── notify.js      push/SMS adapters (stubs; plug in FCM / Twilio)
│       └── vision.js      image-understanding hook (stub)
└── frontend/
    ├── index.html
    ├── styles.css
    └── app.js
```

## Run
```
cd backend
npm test        # optional smoke test
npm start       # http://localhost:3000   (PORT=4000 npm start to change)
```
Requires Node 18+. Data is stored in `backend/data/db.json` (created on first run; delete it to reset).

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/places` | Places and help desks |
| GET | `/api/stats` | Counts |
| POST | `/api/lost` | `{who, description, place, time, imageColor}` → ranked candidates, top candidate's private question |
| POST | `/api/found` | `{who, description, place, time, imageColor, question, answer}` → stores item, notifies likely owners |
| GET | `/api/reports/:id/matches` | Re-fetch matches (notification deep link) |
| POST | `/api/claims` | `{reportId, foundId, privateAnswer, story}` → verdict, notifications, pickup code (3 attempts max) |
| POST | `/api/handover/redeem` | `{code}` desk staff release the item |
| GET | `/api/notifications` | Last 50 sent notifications (dev view) |

Expected answers never leave the server.

## Going to production
- Swap `store.js` for Postgres + pgvector; keep the same function names.
- Replace `parse()` in `matching.js` with text embeddings, and fill `vision.js` with a vision model (category, brand, marks, image embedding).
- Wire real providers in `notify.js`; add auth, rate limiting per user/IP, and ID checks at the desk.
- Add an LLM step that writes verification questions from the finder's hidden details and judges free-text answers.
