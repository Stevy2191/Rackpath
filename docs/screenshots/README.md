# Screenshots

The screenshots in the root [README](../../README.md), of a made-up network.
To take them again after a change to the app:

```bash
(cd web && npm run build)
(cd api-rs && cargo build --release)
node docs/screenshots/take.mjs
```

`move-preview.png` and `rack-power.png` aren't used in the README. They come
from the browser tests: `SHOTS=/tmp/shots node web/e2e/run.mjs`.
