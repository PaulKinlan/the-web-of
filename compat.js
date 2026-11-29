const NON_BROWSER_TARGETS = new Set(["nodejs", "deno", "bun"]);

/**
 * Formats a Date as an ISO YYYY-MM-DD string in UTC.
 * @param {Date} date
 * @returns {string | null}
 */
export function toISODateString(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Parses a YYYY-MM-DD date input value into a UTC Date at midnight.
 * @param {string} value
 * @returns {Date | null}
 */
export function parseDateInput(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed;
}

/**
 * Compares two dotted version strings numerically (e.g. "10.10" > "10.2").
 * Strips leading comparison symbols like "≤" from legacy BCD entries.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareVersions(a, b) {
  const cleanA = String(a).replace(/^[≤<>=\s]+/, "");
  const cleanB = String(b).replace(/^[≤<>=\s]+/, "");
  const partsA = cleanA.split(".").map((part) => Number.parseInt(part, 10));
  const partsB = cleanB.split(".").map((part) => Number.parseInt(part, 10));
  const length = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < length; i += 1) {
    const numA = Number.isNaN(partsA[i]) ? 0 : partsA[i];
    const numB = Number.isNaN(partsB[i]) ? 0 : partsB[i];
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
}

/**
 * Determines whether a BCD `browsers` key represents a web browser target.
 * @param {string} browserId
 * @param {object} browserData
 * @returns {boolean}
 */
export function isBrowserTarget(browserId, browserData) {
  if (NON_BROWSER_TARGETS.has(browserId)) return false;
  if (browserData?.type === "server") return false;
  return Boolean(browserData && typeof browserData === "object");
}

/**
 * Returns the latest released version for each browser on or before `date`.
 * Does not mutate the input `browsers` object.
 * @param {Record<string, any>} browsers
 * @param {Date} date
 * @returns {Record<string, string>}
 */
export function browsersBefore(browsers, date) {
  const targetDateStr = toISODateString(date);
  if (!browsers || !targetDateStr) {
    return {};
  }

  const releases = {};

  for (const [browserId, browserData] of Object.entries(browsers)) {
    if (!isBrowserTarget(browserId, browserData)) continue;
    const browserReleases = browserData.releases;
    if (!browserReleases || typeof browserReleases !== "object") continue;

    const eligible = Object.entries(browserReleases)
      .filter(([, releaseData]) => {
        const releaseDate = releaseData?.release_date;
        return typeof releaseDate === "string" && releaseDate.length >= 10 && releaseDate <= targetDateStr;
      })
      .sort(([verA, dataA], [verB, dataB]) => {
        if (dataA.release_date !== dataB.release_date) {
          return dataA.release_date < dataB.release_date ? -1 : 1;
        }
        return compareVersions(verA, verB);
      });

    if (eligible.length > 0) {
      releases[browserId] = eligible[eligible.length - 1][0];
    }
  }

  return releases;
}

/**
 * Checks whether a single BCD support statement grants standard unflagged support
 * at `targetVersion`.
 * @param {object} statement
 * @param {string} targetVersion
 * @returns {boolean}
 */
export function isSupportStatementActive(statement, targetVersion) {
  if (!statement || typeof statement !== "object") return false;
  if (Array.isArray(statement.flags) && statement.flags.length > 0) return false;
  if (statement.prefix || statement.alternative_name) return false;

  const added = statement.version_added;
  if (added === false || added == null) return false;

  if (added !== true) {
    if (typeof added !== "string" && typeof added !== "number") return false;
    if (added === "mirror" || added === "preview") return false;
    if (compareVersions(String(added), String(targetVersion)) > 0) {
      return false;
    }
  }

  const removed = statement.version_removed;
  if (removed && removed !== false) {
    if (removed === true) return false;
    if (compareVersions(String(removed), String(targetVersion)) <= 0) {
      return false;
    }
  }

  return true;
}

/**
 * Resolves support statements for a browser, following `mirror` entries via `browsersMeta`
 * when needed.
 * @param {string} browserId
 * @param {Record<string, any>} support
 * @param {Record<string, any>} [browsersMeta]
 * @param {Set<string>} [seen]
 * @returns {object[]}
 */
function getSupportStatements(browserId, support, browsersMeta, seen = new Set()) {
  if (!support || !(browserId in support) || seen.has(browserId)) {
    return [];
  }
  seen.add(browserId);

  const raw = support[browserId];
  if (raw === "mirror") {
    const upstream = browsersMeta?.[browserId]?.upstream;
    return upstream ? getSupportStatements(upstream, support, browsersMeta, seen) : [];
  }

  const statements = Array.isArray(raw) ? raw : [raw];
  const resolved = [];
  for (const stmt of statements) {
    if (stmt === "mirror" || stmt?.version_added === "mirror") {
      const upstream = browsersMeta?.[browserId]?.upstream;
      if (upstream) {
        resolved.push(...getSupportStatements(upstream, support, browsersMeta, seen));
      }
    } else if (stmt && typeof stmt === "object") {
      resolved.push(stmt);
    }
  }
  return resolved;
}

/**
 * Builds a filter predicate checking whether a feature is standards-track and
 * supported across all browsers in `browserSupport`.
 * @param {Record<string, string>} browserSupport
 * @param {Record<string, any>} [browsersMeta]
 * @returns {(status: any, support: any) => boolean}
 */
export function standardTrackFilter(browserSupport, browsersMeta) {
  const entries = Object.entries(browserSupport || {});
  if (entries.length === 0) {
    return () => false;
  }

  return (status, support) => {
    if (status?.standard_track !== true || !support || typeof support !== "object") {
      return false;
    }

    return entries.every(([browserId, targetVersion]) => {
      const statements = getSupportStatements(browserId, support, browsersMeta);
      return statements.some((stmt) => isSupportStatementActive(stmt, targetVersion));
    });
  };
}

/**
 * Recursively iterates BCD feature entries inside an area.
 * @param {string} area
 * @param {Record<string, any>} api
 * @returns {Generator<[string, any]>}
 */
export function* iterateFeatures(area, api) {
  if (!api || typeof api !== "object") return;

  for (const [key, information] of Object.entries(api)) {
    if (key.startsWith("__") || !information || typeof information !== "object") {
      continue;
    }
    const namespaceAPI = `${area}.${key}`;
    yield [namespaceAPI, information];
    yield* iterateFeatures(namespaceAPI, information);
  }
}

/**
 * Yields `[featurePath, info]` for all selected areas matching `filter`.
 * @param {Record<string, boolean>} areas
 * @param {Record<string, any>} data
 * @param {(status: any, support: any) => boolean} filter
 * @returns {Generator<[string, any]>}
 */
export function* featuresWith(areas, data, filter) {
  if (!data || !areas) return;

  for (const [area, api] of Object.entries(data)) {
    if (areas[area] !== true || !api || typeof api !== "object") continue;

    for (const [featurePath, information] of iterateFeatures(area, api)) {
      const compat = information?.__compat;
      if (!compat) continue;

      if (filter(compat.status, compat.support)) {
        yield [featurePath, information];
      }
    }
  }
}

/**
 * Yields matching standards-track features for the given areas and browser version constraints.
 * @param {Record<string, any>} data
 * @param {Record<string, boolean>} areas
 * @param {Record<string, string>} browserSupport
 * @returns {Generator<[string, any]>}
 */
export function* getFeaturesInBrowsers(data, areas, browserSupport) {
  yield* featuresWith(
    areas,
    data,
    standardTrackFilter(browserSupport, data?.browsers)
  );
}

/**
 * Computes the `mustSupport` browser->version map from checked browsers and target date.
 * @param {Record<string, any>} browsersMeta
 * @param {Record<string, boolean>} selectedBrowsers
 * @param {Date} date
 * @returns {Record<string, string>}
 */
export function buildMustSupport(browsersMeta, selectedBrowsers, date) {
  const releases = browsersBefore(browsersMeta, date);
  const mustSupport = {};
  for (const [browserId, isSelected] of Object.entries(selectedBrowsers || {})) {
    if (isSelected === true && browserId in releases) {
      mustSupport[browserId] = releases[browserId];
    }
  }
  return mustSupport;
}
