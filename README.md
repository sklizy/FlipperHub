# FlipperHub

A clean browser page for your Flipper Zero apps. Black, white and orange. No account, no server.

## What it does

- **Library** — drag your `.fap` files in. They are saved in your browser (IndexedDB), not uploaded.
- **Update** — press *Update* on a card and pick the new `.fap`. The version bumps by one and the update count goes up.
- **Save** — download a stored app again.
- **Delete** — remove an app from the library.
- **Device** — connect the Flipper with a USB cable to browse `/ext/apps` and delete files on the SD card.

## Run it

Open `index.html` in Chrome or Edge. For the USB part, serve it from `localhost` or HTTPS:

```bash
python3 -m http.server 3000
```

Then open `http://localhost:3000`.

## Publish on GitHub Pages

1. Make a new repository on GitHub named **FlipperHub**.
2. Upload every file in this folder (keep the `.github` folder).
3. In **Settings → Pages**, set *Source* to **GitHub Actions**.
4. Each push to `main` publishes the site at `https://<your-name>.github.io/FlipperHub/`.

## Notes

- The device panel talks to the Flipper CLI over WebSerial (`storage list`, `storage remove`).
- Installing a `.fap` straight onto the SD card needs the Flipper RPC file-write protocol, which this page does not do yet.
- WebSerial works in Chrome and Edge on a computer. Safari and Firefox do not support it.
