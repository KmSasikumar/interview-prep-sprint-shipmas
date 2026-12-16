# Interview Prep Sprint — Merry Shipmas

I built this during Merry Shipmas week (12–19 Dec 2026) as my Open Build project with the Nebius Power-Up.

Pick a role and topic and I generate 3 rapid-fire interview questions with one-line answer hints. The generation runs server-side on an open-weight model via Nebius Token Factory (`https://api.tokenfactory.nebius.com/v1`), and the page shows a live runtime badge with the real model name, latency in ms, and tokens/sec from each completion.

## Run
```bash
NEBIUS_API_KEY=... NEBIUS_MODEL_ID=<active-catalog-model-id> npm start
npm test
```
Secrets stay server-side only, never in the repo. Live demo: https://kommamani012--interview-prep-sprint-shipmas-web.us-east.modal.run — I deploy on Modal (`modal_app.py`, key in a Modal secret) and mirror on Render (`server.js` proxies to Modal when no key is set on that host).
