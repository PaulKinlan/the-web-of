import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  browsersBefore,
  buildMustSupport,
  compareVersions,
  getFeaturesInBrowsers,
  isBrowserTarget,
  isSupportStatementActive,
  parseDateInput,
  standardTrackFilter,
} from "../compat.js";
import { createAppServer } from "../server.js";

const require = createRequire(import.meta.url);
const realBcd = require("@mdn/browser-compat-data");

test("parseDateInput validates strict YYYY-MM-DD dates", () => {
  const valid = parseDateInput("2023-05-15");
  assert.ok(valid instanceof Date);
  assert.equal(valid.toISOString().slice(0, 10), "2023-05-15");

  assert.equal(parseDateInput(""), null);
  assert.equal(parseDateInput("2023-02-30"), null);
  assert.equal(parseDateInput("not-a-date"), null);
});

test("compareVersions compares multi-segment versions numerically", () => {
  assert.equal(compareVersions("10.2", "10.10"), -1);
  assert.equal(compareVersions("10.10", "10.2"), 1);
  assert.equal(compareVersions("100", "99"), 1);
  assert.equal(compareVersions("15.4", "15.4.0"), 0);
  assert.equal(compareVersions("≤37", "37"), 0);
});

test("browsersBefore respects target date, excludes server runtimes, and does not mutate input", () => {
  const browsers = {
    nodejs: { name: "Node.js", type: "server", releases: { "20.0.0": { release_date: "2023-04-18" } } },
    deno: { name: "Deno", type: "server", releases: { "1.0": { release_date: "2020-05-13" } } },
    chrome: {
      name: "Chrome",
      type: "desktop",
      releases: {
        "90": { release_date: "2021-04-14" },
        "100": { release_date: "2022-03-29" },
        "120": { release_date: "2023-12-05" },
      },
    },
    safari: {
      name: "Safari",
      type: "desktop",
      releases: {
        "10.2": { release_date: "2016-10-24" },
        "10.10": { release_date: "2016-10-24" },
        beta: { status: "beta" },
      },
    },
  };

  const snapshot = structuredClone(browsers);
  const res2022 = browsersBefore(browsers, parseDateInput("2022-06-01"));
  assert.deepEqual(browsers, snapshot);
  assert.equal("nodejs" in res2022, false);
  assert.equal("deno" in res2022, false);
  assert.equal(res2022.chrome, "100");
  assert.equal(res2022.safari, "10.10");

  const res2024 = browsersBefore(browsers, parseDateInput("2024-01-01"));
  assert.equal(res2024.chrome, "120");
});

test("buildMustSupport ignores unchecked browsers when date changes", () => {
  const browsersMeta = {
    chrome: { name: "Chrome", type: "desktop", releases: { "100": { release_date: "2022-03-29" } } },
    ie: { name: "Internet Explorer", type: "desktop", releases: { "11": { release_date: "2013-10-17" } } },
  };
  const mustSupport = buildMustSupport(
    browsersMeta,
    { chrome: true, ie: false },
    parseDateInput("2023-01-01")
  );
  assert.deepEqual(mustSupport, { chrome: "100" });
});

test("isSupportStatementActive handles array, flags, prefix, version_removed, and true", () => {
  assert.equal(isSupportStatementActive({ version_added: true }, "1"), true);
  assert.equal(isSupportStatementActive({ version_added: false }, "100"), false);
  assert.equal(isSupportStatementActive({ version_added: "50", prefix: "-webkit-" }, "100"), false);
  assert.equal(
    isSupportStatementActive({ version_added: "50", flags: [{ name: "flag" }] }, "100"),
    false
  );
  assert.equal(
    isSupportStatementActive({ version_added: "10", version_removed: "50" }, "49"),
    true
  );
  assert.equal(
    isSupportStatementActive({ version_added: "10", version_removed: "50" }, "50"),
    false
  );
});

test("standardTrackFilter handles empty browser selection, array statements, and mirror upstream", () => {
  assert.equal(
    standardTrackFilter({})({ standard_track: true }, { chrome: { version_added: "1" } }),
    false
  );

  const filter = standardTrackFilter(
    { chrome: "90", edge: "90" },
    { edge: { upstream: "chrome" } }
  );

  assert.equal(
    filter(
      { standard_track: true },
      {
        chrome: [{ version_added: "90" }, { version_added: "45", prefix: "-webkit-" }],
        edge: "mirror",
      }
    ),
    true
  );

  assert.equal(
    filter(
      { standard_track: false },
      {
        chrome: { version_added: "50" },
        edge: { version_added: "50" },
      }
    ),
    false
  );
});

test("getFeaturesInBrowsers works with real @mdn/browser-compat-data", () => {
  assert.equal(isBrowserTarget("nodejs", realBcd.browsers.nodejs), false);
  assert.equal(isBrowserTarget("chrome", realBcd.browsers.chrome), true);

  const mustSupport2024 = buildMustSupport(
    realBcd.browsers,
    { chrome: true, firefox: true, safari: true },
    parseDateInput("2024-06-01")
  );
  const jsFeatures2024 = new Set(
    [...getFeaturesInBrowsers(realBcd, { javascript: true }, mustSupport2024)].map(([name]) => name)
  );
  assert.equal(jsFeatures2024.has("javascript.builtins.Array.at"), true);

  const mustSupport2020 = buildMustSupport(
    realBcd.browsers,
    { chrome: true, firefox: true, safari: true },
    parseDateInput("2020-01-01")
  );
  const jsFeatures2020 = new Set(
    [...getFeaturesInBrowsers(realBcd, { javascript: true }, mustSupport2020)].map(([name]) => name)
  );
  assert.equal(jsFeatures2020.has("javascript.builtins.Array.at"), false);
});

test("dev server serves static assets and /data.json while blocking unknown routes", async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get("content-type") || "", /text\/html/);
    assert.equal(htmlRes.headers.get("x-content-type-options"), "nosniff");
    const html = await htmlRes.text();
    assert.match(html, /The Web Of \.\.\./);

    const jsRes = await fetch(`${baseUrl}/compat.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type") || "", /application\/javascript/);

    const dataRes = await fetch(`${baseUrl}/data.json`);
    assert.equal(dataRes.status, 200);
    const data = await dataRes.json();
    assert.ok(data.browsers.chrome);

    const missingRes = await fetch(`${baseUrl}/../package.json`);
    assert.equal(missingRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
