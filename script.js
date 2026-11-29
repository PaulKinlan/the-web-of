import {
  buildMustSupport,
  getFeaturesInBrowsers,
  isBrowserTarget,
  parseDateInput,
  toISODateString,
} from "./compat.js";

const DEFAULT_RENDER_LIMIT = 250;
const DATA_URLS = [
  "/data.json",
  "https://unpkg.com/@mdn/browser-compat-data/data.json",
];

let applicationState = {
  data: null,
  areas: {},
  browsers: {},
  date: null,
  mustSupport: {},
  filterText: "",
  showAll: false,
  loading: true,
  error: null,
};

const browserVersionNodes = new Map();

function updateState(partial) {
  applicationState = { ...applicationState, ...partial };
}

function readState() {
  return applicationState;
}

async function fetchCompatData() {
  let lastError = null;
  for (const url of DATA_URLS) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching ${url}`);
      }
      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("Unable to load browser compatibility data.");
}

function createBrowserCheckboxes(data, browsers, mustSupport) {
  const versionList = document.getElementById("versionList");
  versionList.replaceChildren();
  browserVersionNodes.clear();

  const fragment = document.createDocumentFragment();
  const entries = Object.entries(browsers).sort(([idA], [idB]) => {
    const nameA = data.browsers[idA]?.name ?? idA;
    const nameB = data.browsers[idB]?.name ?? idB;
    return nameA.localeCompare(nameB);
  });

  for (const [browserId, checked] of entries) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    const inputId = `browser-${browserId}`;
    checkbox.type = "checkbox";
    checkbox.name = "browserVersion";
    checkbox.id = inputId;
    checkbox.value = browserId;
    checkbox.checked = checked;
    label.htmlFor = inputId;

    const nameSpan = document.createElement("span");
    nameSpan.textContent = data.browsers[browserId]?.name ?? browserId;

    const versionSpan = document.createElement("span");
    versionSpan.className = "browser-version";
    versionSpan.textContent = browserId in mustSupport ? `(${mustSupport[browserId]})` : "(n/a)";

    label.append(checkbox, nameSpan, versionSpan);
    fragment.append(label);
    browserVersionNodes.set(browserId, { checkbox, versionSpan });
  }

  versionList.append(fragment);
}

function syncBrowserCheckboxes(browsers, mustSupport) {
  for (const [browserId, nodes] of browserVersionNodes.entries()) {
    nodes.checkbox.checked = Boolean(browsers[browserId]);
    nodes.versionSpan.textContent =
      browserId in mustSupport
        ? `(${mustSupport[browserId]})`
        : browsers[browserId]
          ? "(unreleased)"
          : "";
  }
}

function render() {
  const {
    data,
    browsers,
    mustSupport,
    areas,
    filterText,
    showAll,
    loading,
    error,
  } = readState();

  const statusMessage = document.getElementById("statusMessage");
  const summaryText = document.getElementById("summaryText");
  const featureCountElement = document.getElementById("featureCount");
  const featuresList = document.getElementById("features");
  const showAllButton = document.getElementById("showAllFeatures");

  if (loading) {
    statusMessage.hidden = false;
    statusMessage.textContent = "Loading browser compatibility data...";
    summaryText.hidden = true;
    showAllButton.hidden = true;
    featuresList.replaceChildren();
    return;
  }

  if (error || !data) {
    statusMessage.hidden = false;
    statusMessage.textContent = `Error: ${error || "Compatibility data could not be loaded."}`;
    summaryText.hidden = true;
    showAllButton.hidden = true;
    featuresList.replaceChildren();
    return;
  }

  syncBrowserCheckboxes(browsers, mustSupport);

  const selectedAreas = Object.values(areas).some(Boolean);
  const selectedBrowsers = Object.keys(mustSupport).length > 0;

  if (!selectedAreas || !selectedBrowsers) {
    statusMessage.hidden = false;
    statusMessage.textContent = !selectedBrowsers
      ? "Select at least one browser with a release on or before the target date."
      : "Select at least one area (API, HTML, JS, or CSS) to inspect features.";
    summaryText.hidden = true;
    showAllButton.hidden = true;
    featuresList.replaceChildren();
    return;
  }

  const normalizedFilter = filterText.trim().toLowerCase();
  const matchingFeatures = [];
  for (const [api] of getFeaturesInBrowsers(data, areas, mustSupport)) {
    if (!normalizedFilter || api.toLowerCase().includes(normalizedFilter)) {
      matchingFeatures.push(api);
    }
  }

  statusMessage.hidden = true;
  summaryText.hidden = false;
  featureCountElement.textContent = String(matchingFeatures.length);

  const limit = showAll ? matchingFeatures.length : DEFAULT_RENDER_LIMIT;
  const visibleItems = matchingFeatures.slice(0, limit);

  const fragment = document.createDocumentFragment();
  for (const api of visibleItems) {
    const li = document.createElement("li");
    li.textContent = api;
    fragment.append(li);
  }
  featuresList.replaceChildren(fragment);

  const remaining = matchingFeatures.length - visibleItems.length;
  if (remaining > 0) {
    showAllButton.hidden = false;
    showAllButton.textContent = `Show all ${matchingFeatures.length} matching features (${remaining} more)`;
  } else {
    showAllButton.hidden = true;
  }
}

function onDateChanged(event) {
  const { data, browsers } = readState();
  const dateStatus = document.getElementById("dateStatus");
  const parsed = parseDateInput(event.target.value);

  if (!parsed) {
    dateStatus.textContent = "Enter a valid date (YYYY-MM-DD).";
    return;
  }

  dateStatus.textContent = "";
  const mustSupport = data ? buildMustSupport(data.browsers, browsers, parsed) : {};
  updateState({ date: parsed, mustSupport, showAll: false });
  render();
}

function onAreaCheckChanged(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") return;

  const { areas } = readState();
  updateState({
    areas: { ...areas, [target.value]: target.checked },
    showAll: false,
  });
  render();
}

function onBrowserCheckChanged(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") return;

  const { data, browsers, date } = readState();
  const nextBrowsers = { ...browsers, [target.value]: target.checked };
  const mustSupport = data && date ? buildMustSupport(data.browsers, nextBrowsers, date) : {};
  updateState({ browsers: nextBrowsers, mustSupport, showAll: false });
  render();
}

function setBrowserSelection(predicate) {
  const { data, browsers, date } = readState();
  if (!data || !date) return;

  const nextBrowsers = {};
  for (const browserId of Object.keys(browsers)) {
    nextBrowsers[browserId] = predicate(browserId);
  }
  const mustSupport = buildMustSupport(data.browsers, nextBrowsers, date);
  updateState({ browsers: nextBrowsers, mustSupport, showAll: false });
  render();
}

async function init() {
  const browsersBeforePicker = document.getElementById("browsersBeforePicker");
  const areaFieldset = document.getElementById("areas");
  const versionFieldset = document.getElementById("versions");
  const featureFilter = document.getElementById("featureFilter");
  const showAllButton = document.getElementById("showAllFeatures");
  const selectAllButton = document.getElementById("selectAllBrowsers");
  const selectModernButton = document.getElementById("selectModernBrowsers");
  const clearBrowsersButton = document.getElementById("clearBrowsers");

  const today = parseDateInput(toISODateString(new Date()));
  if (today) {
    browsersBeforePicker.value = toISODateString(today);
  }

  browsersBeforePicker.addEventListener("change", onDateChanged);
  areaFieldset.addEventListener("change", onAreaCheckChanged);
  versionFieldset.addEventListener("change", onBrowserCheckChanged);
  featureFilter.addEventListener("input", (event) => {
    updateState({ filterText: event.target.value, showAll: false });
    render();
  });
  showAllButton.addEventListener("click", () => {
    updateState({ showAll: true });
    render();
  });
  selectAllButton.addEventListener("click", () => setBrowserSelection(() => true));
  selectModernButton.addEventListener("click", () =>
    setBrowserSelection((browserId) => browserId !== "ie")
  );
  clearBrowsersButton.addEventListener("click", () => setBrowserSelection(() => false));

  render();

  try {
    const data = await fetchCompatData();
    const browsers = {};
    for (const [browserId, browserData] of Object.entries(data.browsers || {})) {
      if (isBrowserTarget(browserId, browserData)) {
        browsers[browserId] = true;
      }
    }

    const activeDate = parseDateInput(browsersBeforePicker.value) ?? today;
    const mustSupport = buildMustSupport(data.browsers, browsers, activeDate);

    updateState({
      data,
      browsers,
      date: activeDate,
      mustSupport,
      loading: false,
      error: null,
    });
    createBrowserCheckboxes(data, browsers, mustSupport);
    render();
  } catch (error) {
    updateState({
      loading: false,
      error: error instanceof Error ? error.message : String(error),
    });
    render();
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}
