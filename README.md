# The Web Of ...

Explore which standards-track web platform features (API, HTML, JavaScript, and CSS) were supported across selected browsers on any target date using [`@mdn/browser-compat-data`](https://github.com/mdn/browser-compat-data).

## Requirements

- Node.js `>=20`

## Setup

```sh
npm install
```

## Development

Start the local dev server (serves static assets and `/data.json` directly from `@mdn/browser-compat-data`):

```sh
npm run dev
```

Then open <http://127.0.0.1:3000> in your browser (override the port via `PORT=8080 npm run dev`).

## Testing

Run the automated test suite:

```sh
npm test
```
