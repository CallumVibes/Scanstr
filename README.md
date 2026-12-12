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

Four ways in, on the Me tab:

- **Amber (NIP-55)** — recommended on phone. Opens a `nostrsigner:` URI; Amber copies its
  answer to the clipboard and the app reads it back when you tap *Paste result*. Clipboard
  return rather than `callbackUrl` on purpose: a publish needs up to three signatures
  (Blossom auth, POI, scan) and a callback would reload the app between each one.
  Permissions for kinds 0/1/24242/30397 are requested up front so Amber can remember them.
  Falls back to a manual paste box if clipboard read is refused.
- **NIP-07** browser extension, if one is present.
- **Create a new key** — generated in-browser, nsec shown once with a copy button, then
  kept in `localStorage`.
- **Paste an existing key** — same storage. Throwaway keys only.

## Tests

`node tests/t1-geohash.mjs` — encode/decode and the neighbour block, with fixtures
cross-checked against an independent bit-interleaving encoder. The test pulls the
functions straight out of `index.html`, so it always exercises shipped code.

## Roadmap

1. **Location precision setting** — cap published `g` tags at geohash7 (±76 m) or 8 (±19 m)
   instead of always 9, so a scan says "this street" rather than "this doorway"
2. POI detail view: all scans of one place, side by side, newest first
3. "Fresh find" / streak mechanics — what makes it a game rather than a map
4. Comments on a POI (kind 1111) and zaps to the finder
5. Offline queue: scan with no signal, publish when back
6. Image resize before upload (phone photos are 4 MB+)
7. Report/hide flow — moderation is a mute list, not a database

## Privacy

The map opens on the globe, not on a locality — a default view centred on a real place
tells every visitor roughly where the app's users are.

The sharper leak is in the events themselves. A scan carries `g` tags down to geohash9
(about 2.4 m) signed by your pubkey, published to public relays, permanently. Scan
something at or near home and you have pinned your key to your front door for anyone
who queries that relay. Treat scanning as a public act, and use a key you are happy to
have geolocated.

Roadmap item 1 is a precision setting for exactly this.

## Known limits

- Search covers a 3x3 block of ~5 km cells, so roughly 7 km out. Beyond that you see nothing
  until you move.
- No image compression; big uploads on mobile data
- Leaflet default marker images are not used (circle markers instead) to avoid 404s
- Service worker caches the shell only; tiles and photos always hit the network
