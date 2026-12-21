# Reference sources

Use these to find references and assets. Say for each reference which
dimension you borrow (opening, pacing, type, camera, colour, structure) and
whether you watched it or only read its title and description.

## Logos: SVGL (open API)

`GET https://api.svgl.app?search=<name>` returns entries with `title`,
`category`, `route` (a URL, or `{ light, dark }`), optional `wordmark`, and
`url` / `brandUrl`. Download the SVG for the background you use into the
user's authorized folder, then `asset.import` it.

Logos are trademarks. Use one only for the user's own product, or to name a
tool or integration factually (for example "works with GitHub"). Never imply
an endorsement. Check `brandUrl` for the brand's own rules when it exists.

## Logos: Simple Icons

Open-source brand icons (simpleicons.org), same trademark rule as above.

## Where to look for launch-video references

No open API; open the pages and record the link, the time range and the
dimension you are borrowing.

| Source | Good for |
| --- | --- |
| Product Hunt and Show HN launch posts | Developer-tool launches and their demo videos |
| Official launch videos of developer tools the user admires | Pacing, structure, end cards |
| GSAP showcase | Code-driven motion and type ideas |
| Awwwards | Overall taste calibration |

Store a reference as: link, title, time range, dimension, watched or not, one
line on what to take from it.
