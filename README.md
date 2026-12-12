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

## Roadmap

1. POI detail view: all scans of one place, side by side, newest first
2. "Fresh find" / streak mechanics — what makes it a game rather than a map
3. Comments on a POI (kind 1111) and zaps to the finder
4. Offline queue: scan with no signal, publish when back
5. Image resize before upload (phone photos are 4 MB+)
6. Report/hide flow — moderation is a mute list, not a database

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

## Known limits

- Search covers a 3x3 block of ~5 km cells, so roughly 7 km out. Beyond that you see nothing
  until you move.
- No image compression; big uploads on mobile data
- Leaflet default marker images are not used (circle markers instead) to avoid 404s
- Service worker caches the shell only; tiles and photos always hit the network
