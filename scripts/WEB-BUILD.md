# Web shell

Run `npm run build:web` after changing `public/*.js`, CSS or the shell templates.
Commit `public/assets/`, `public/build.json`, `public/index.html`, `public/sw.js`,
`public/_headers` and `src/shell-policy.js` with the source changes.

The build produces one content-addressed script and one stylesheet. The small
inline loader has a generated CSP hash and offers retry if the script fails.
Stylesheets do not block script execution. A retry executes the app only once.

Deploy new assets and `src/shell-policy.js` before switching `index.html` and
`sw.js`. Keep previously deployed hashed assets on the server so open tabs and
older cached documents remain usable. Do not assign long cache lifetimes to
`index.html` or `sw.js`.

The service worker activates only after the complete core release is cached.
Cached HTML is pinned to that release instead of being overwritten with newer
HTML that may reference incompatible resources. API data is never cached.

The production origin can also serve HTTPS directly on port 8443 when
`TLS_CERT` and `TLS_KEY` are set; the canonical public URL is
`https://dongshar.yasharjafari.ir:8443`. Requests for the old tunnel hostname
are redirected to it for HTML navigations.

Diagnostics: `node scripts/probe-browser.mjs` (or pass another origin) prints
startup timing and failed requests without signing in.
