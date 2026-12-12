# Scanstr describe-proxy

Holds the ppq.ai key so the browser never sees it, and exposes exactly one
operation: describe a photo. Anyone who finds the URL can ask for a description
and nothing else — they cannot reach the rest of the account.

## Why this exists

Scanstr is a static page. A key put in it would sit in `index.html`, in git
history, and in every visitor's network tab. Keys published to GitHub get found
by scrapers in minutes, and a ppq.ai key reaches hundreds of models including
video generation, so the damage is not limited to the thing it was meant for.

## Deploy from a phone

1. dash.cloudflare.com → Workers & Pages → Create → Worker → Deploy
2. Edit code → paste `worker.js` → Deploy
3. Settings → Variables and Secrets:
   - **Secret** `PPQ_API_KEY` — your `sk-…` key
   - Optional plain variables below
4. Copy the worker URL into Scanstr: Me → Photo descriptions

## Variables

| name | default | what it does |
|---|---|---|
| `PPQ_API_KEY` | — | **secret**, required |
| `ALLOWED_ORIGINS` | `https://callumvibes.github.io` | comma separated; `*` allows any |
| `MODEL` | `claude-sonnet-5.5` | any vision model ppq.ai serves — `GET https://api.ppq.ai/v1/models` lists them with pricing |
| `HOURLY_PER_IP` | `30` | descriptions per IP per hour |
| `DAILY_TOTAL` | `2000` | descriptions per day across everyone |
| `MAX_BYTES` | `1600000` | rejects anything larger |

## On the limits

The counters live in the edge cache, which is not transactional — someone racing
requests can overshoot. They stop casual abuse and runaway loops, which is what
they are for. Bind a KV namespace if you need them tight.

**The only hard spending cap is the balance on the ppq.ai account.** Keep it
small and top it up deliberately. Every description is billed to you, not to the
person scanning.

## What it sends

The photo as a data URL, already stripped of metadata and resized to 1600px by
Scanstr before it leaves the phone. The worker sees the image and the caller's
IP. That is worth saying in the app, and Scanstr does say it — the request only
happens when someone taps *Suggest details*.

## Response

```json
{ "category": "street-art", "description": "…", "alt": "…" }
```

The model is told never to guess a place name, street, city, artist or title —
it cannot know them, and a confident wrong name is worse than no name. Naming
stays with the person who was standing there.
