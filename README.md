# Scanstr

Scan street art and points of interest; everything you find is published to nostr, so
anyone running the app (or any nostr client) can see it and scan it themselves.

Single-file PWA. Drop these in a repo, turn on GitHub Pages, done.

```
index.html
sw.js
manifest.webmanifest
icons/icon-192.png
icons/icon-512.png
icons/icon-512-maskable.png
```

## Design

Miami dusk, after the GTA reference: deep violet rather than the near-black-plus-one-neon
default, sunset magenta and amber as the two inks, cream type. Archivo throughout, one
family, weight and width doing the work instead of a second face.

- `--night #1C1133` `--surface #271A45` `--raised #32215A` `--line #453074`
- `--cream #FBEFE3` `--magenta #FF3D8B` `--amber #FFB13D` `--cyan #38E8E0`

The photographs are the content, so a find with a photo renders as a 16:9 tile with the
title over a scrim, and one without renders as a compact row — the list reads as a wall of
what people have found. Amber is reserved for hand-placed locations and warnings, cyan for
confirmations, so colour carries meaning rather than decoration.

The basemap is OSM's own tiles darkened with a CSS filter on the tile pane. Every keyless
dark basemap now wants an API key, and CARTO serves a watermarked tile rather than
failing, so a load-based fallback never fires. This keeps the map on one host. Tabs route on the hash so the phone's back button steps between them.
Skeletons while relays answer, a toast and a short haptic on publish.

## Data model

Two event types. Nothing is stored by the app itself — relays are the backend.

**POI — kind 30397 (addressable)**

| tag | value |
|---|---|
| `d` | `<geohash9>-<slug>` — stable id, so the place can be edited later |
| `title` | name of the artwork / place |
| `t` | category (`street-art`, `sculpture`, `plaque`…) plus `scanstr` |
| `g` | geohash, **one tag per prefix length 1–9** |
| `location` | geohash7, human-ish label |
| `image` | URL of the first photo |
| content | the finder's note |

The repeated `g` tags are the trick that makes location search work: a relay can only
match a tag exactly, so tagging `g` at every precision lets you query a 5 km cell with
`{"#g":["gcnq2"]}` or a street with `{"#g":["gcnq2kj7"]}`.

**Scan — kind 1 (plain note)**

| tag | value |
|---|---|
| `a` | `30397:<poi author>:<d>` — what was scanned |
| `t` | `scanstr` |
| `g` | geohash prefixes |
| `imeta` | url / mime / sha256 of the photo |

Deliberately a kind 1: every scan shows up in Damus, Amethyst, primal etc. as a normal
post with a photo, which is free distribution. Scan count for a POI is just
`{kinds:[1], "#a":[addr]}`.

**Photos** go to a Blossom server (BUD-01/02 `PUT /upload`, kind 24242 auth event), default
`blossom.band`, changeable in the app. The URL goes in the note; the blob is content-addressed
by sha256 so it can be mirrored to other Blossom servers later.

## Signing

The Me tab leads with the safe path:

- **Create a scan key** (default) — generated in-browser, nsec shown once with a copy
  button, then kept in `localStorage`. Framed as a scanning identity, not a nostr account.
- **Amber (NIP-55)**, behind a disclosure, labelled *use a separate profile*. Opens a `nostrsigner:` URI; Amber copies its
  answer to the clipboard and the app reads it back when you tap *Paste result*. Clipboard
  return rather than `callbackUrl` on purpose: a publish needs up to three signatures
  (Blossom auth, POI, scan) and a callback would reload the app between each one.
  Permissions for kinds 0/1/24242/30397 are requested up front so Amber can remember them.
  Falls back to a manual paste box if clipboard read is refused.
- **NIP-07** browser extension, same caveat.

There is deliberately **no paste-your-nsec box**. It was the one place a main key would
realistically get typed in, and removing it costs nothing — anyone who wants to reuse a
key has Amber or an extension.

## Tests

Both pull their functions straight out of `index.html`, so they always exercise shipped code.

- `node tests/t1-geohash.mjs` — encode/decode and the neighbour block, fixtures
  cross-checked against an independent bit-interleaving encoder
- `node tests/t2-precision.mjs` — the precision cap: no `g` tag finer than the setting,
  decode error inside the cell, search cell unaffected
- `node tests/t3-exif.mjs` — runs `stripMetadata` in real Chromium against a fixture JPEG
  carrying GPS, make, model and orientation, and checks all of it is gone from the output.
  Needs playwright; skips if absent.

## Roadmap

1. Vendor Leaflet and nostr-tools instead of loading from CDNs
2. Comments on a POI (kind 1111) and zaps to the finder
3. Report/hide flow — moderation is a mute list, not a database

## Privacy

The map opens on the globe, not on a locality — a default view centred on a real place
tells every visitor roughly where the app's users are.

The sharper leak is in the events themselves. A scan carries `g` tags down to geohash9
(about 2.4 m) signed by your pubkey, published to public relays, permanently. Scan
something at or near home and you have pinned your key to your front door for anyone
who queries that relay. Treat scanning as a public act, and use a key you are happy to
have geolocated.

**Location precision** (Me tab) caps what gets published: street (geohash7, ~76 m),
building (geohash8, ~19 m, the default) or exact (geohash9, ~2.4 m). The cap is applied
at publish time — the finer fix never leaves the device. Search always uses the 5-char
cell, so the setting does not affect discovery.

What it does not fix: a key used for twenty scans around one town has published a map of
where that person goes, at any precision. That is inherent to a public geotagged feed.

## When there is no GPS

Location can be off, and a de-Googled phone (GrapheneOS and similar) has no network
location provider at all, so the browser's "approximate location" fails outright with
*Cannot generate approximate location*. The app does not depend on the sensor:

1. **Find me** tries a precise fix (20 s), then a coarse cached one (12 s)
2. On failure it writes an inline explanation — no blocking `alert()` — and highlights
   the fallback
3. **Set location by hand** puts the map in placing mode; tap where you are. The pin is
   amber rather than blue so a hand-placed position is never mistaken for a fix
4. The last position, however it was obtained, is kept in `localStorage` so the app opens
   usable next time

Hand placement is often the better option anyway: you choose exactly what gets published
instead of trusting whatever the GPS reports.

## Local first, public later

A scan is saved locally and shown immediately; the relays get it after a delay you set
(default 2–12 hours, randomised). This does three jobs with one mechanism:

- **Privacy.** The public record never says where you were *right now*. `created_at` is
  stamped with the publish time, not the scan time — otherwise the delay would be
  pointless, because the event would still carry the true moment.
- **Responsiveness.** Your count, your collection and your map update the instant you
  scan, which a collection game needs.
- **Offline.** No signal is the same case as not due yet. The queue drains on an interval,
  when the app regains focus, and on the `online` event.

Events are signed at scan time, not flush time, so Amber is never asked for a signature
hours later with the app closed. The photo uploads at scan time for the same reason — the
event cannot be signed until its image URL exists. So the Blossom server does learn the
real timing; the public relays do not. That trade is deliberate and worth knowing.

Queued scans show a **waiting to publish** chip on your own map, and the Me tab lists them
with a *Send now* on each.

## The collection

Everything is derived from the local store, so it is instant, works offline, and needs no
event kinds of its own — which matters when the data lives on public relays that know
nothing about Scanstr.

- **Scans**, **first finds** (places you registered) and **areas** (distinct 5-char geohash
  cells) on the Me tab
- **Streak** of consecutive local days with at least one scan. Yesterday keeps it alive;
  a gap resets it. Several scans in one day count once.
- **Rarity** from how many people have scanned a place: *only find*, *rarely scanned*,
  *n scans*, *well known*
- Finds you already hold carry a tick, and the Nearby heading reads *3 of 6 collected*
- The detail view says whether you found it first

## Photo descriptions (optional)

With a describe-proxy URL set on the Me tab, the scan screen offers **Suggest details**:
it fills the category and note from the photo and writes alt text into the scan's `imeta`
tag. Nothing is sent unless that button is tapped — an automatic call would tell a third
party where you are the moment you scan, which is what the publish delay exists to stop.

The model is explicitly told **not to name the place** — no street, city, artist or title.
It cannot know them, a confident wrong name is worse than none, and naming is the part
worth doing yourself. Fifty finds called "Colourful Geometric Mural" would make the map
worse.

`worker/` holds a Cloudflare Worker that keeps the ppq.ai key server-side and exposes only
this one operation, with per-IP and daily limits. See `worker/README.md`. The key must
never go in `index.html`: the repo is public, the page is static, and scrapers find
published keys in minutes.

## Known limits

- Search covers a 3x3 block of ~5 km cells, so roughly 7 km out. Beyond that you see nothing
  until you move.
- Leaflet and nostr-tools load from CDNs. On a network that blocks them (Pi-hole, some
  VPN DNS) the app will not boot at all. Vendoring them into the repo would fix it.
- No further image compression beyond the 1600px / q85 re-encode; big uploads on mobile data
- Leaflet default marker images are not used (circle markers instead) to avoid 404s
- Service worker caches the shell only; tiles and photos always hit the network
