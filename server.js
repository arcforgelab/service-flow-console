const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 4318);
const DIST_DIR = path.join(__dirname, "dist");
const CONFIG_PATH = path.join(__dirname, "service-flow.config.json");

const DEFAULT_CONFIG = {
  baseUrl: "http://127.0.0.1:1025",
  accessToken: "",
  refreshMs: 1500
};

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

const CAPABILITIES = {
  verifiedAgainst: "ProPresenter OpenAPI spec currently loaded from the official docs mirror",
  safeReadMethods: [
    { method: "GET", path: "/version", note: "Server version" },
    { method: "GET", path: "/v1/playlist/current", note: "Current playlist item" },
    { method: "GET", path: "/v1/presentation/current", note: "Current presentation details" },
    { method: "GET", path: "/v1/presentation/slide_index", note: "Current slide index" },
    { method: "GET", path: "/v1/status/slide", note: "Current and next slide text" },
    { method: "GET", path: "/v1/timers", note: "Configured timers" },
    { method: "GET", path: "/v1/timers/current", note: "Current timer values" },
    { method: "GET", path: "/v1/look/current", note: "Current look" },
    { method: "GET", path: "/v1/status/layers", note: "Layer status" },
    { method: "GET", path: "/v1/macros", note: "Macros list" },
    { method: "GET", path: "/v1/looks", note: "Looks list" },
    { method: "GET", path: "/v1/playlists", note: "Playlist tree" },
    { method: "GET", path: "/v1/playlist/{playlist_id}", note: "Playlist items" },
    { method: "GET", path: "/v1/libraries", note: "Libraries list" },
    { method: "GET", path: "/v1/library/{id}", note: "Library items" },
    { method: "GET", path: "/v1/presentation/{uuid}", note: "Presentation groups and slide text" },
    { method: "GET", path: "/v1/presentation/{uuid}/thumbnail/{index}", note: "Cue thumbnail preview" }
  ],
  writeMethodsVerifiedButNotAutoExecuted: [
    { method: "GET", path: "/v1/trigger/next", note: "Next slide trigger in current spec" },
    { method: "GET", path: "/v1/trigger/previous", note: "Previous slide trigger in current spec" },
    { method: "PUT", path: "/v1/stage/message", note: "Show stage message" },
    { method: "DELETE", path: "/v1/stage/message", note: "Clear stage message" },
    { method: "GET", path: "/v1/clear/layer/{layer}", note: "Clear layer" },
    { method: "GET", path: "/v1/macro/{id}/trigger", note: "Trigger macro" },
    { method: "PUT", path: "/v1/look/current", note: "Set current look" },
    { method: "GET", path: "/v1/timer/{id}/{operation}", note: "Timer start/stop/reset" },
    { method: "GET", path: "/v1/timers/{operation}", note: "All timers start/stop/reset" }
  ],
  unsupportedForDirectLyricsEditing: [
    "The current spec exposes GET /v1/presentation/{uuid} for reading slide text.",
    "The current spec does not expose PUT or PATCH for writing presentation lyrics back to ProPresenter.",
    "This console therefore supports local draft editing only, not write-back to song content."
  ],
  previewNote:
    "Current slide preview uses the presentation thumbnail endpoint. It represents the live slide render and may include slide text, not just the raw background asset."
};

function ensureConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2));
  }
}

function readConfig() {
  ensureConfig();
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf8");
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function writeConfig(config) {
  const next = {
    ...DEFAULT_CONFIG,
    ...config,
    baseUrl: String(config.baseUrl || DEFAULT_CONFIG.baseUrl).replace(/\/+$/, ""),
    accessToken: String(config.accessToken || ""),
    refreshMs: Math.max(500, Number(config.refreshMs || DEFAULT_CONFIG.refreshMs))
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
  return next;
}

function shapeSummaryConfig(config) {
  return {
    baseUrl: config.baseUrl,
    refreshMs: config.refreshMs,
    hasAccessToken: Boolean(config.accessToken)
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text, contentType = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  });
  res.end(text);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!data) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function buildHeaders(config, extraHeaders = {}) {
  const headers = { Accept: "*/*", ...extraHeaders };
  if (config.accessToken) {
    headers.Authorization = `Bearer ${config.accessToken}`;
  }
  return headers;
}

async function proRequest(config, endpoint, options = {}) {
  const target = new URL(endpoint, `${config.baseUrl}/`);
  const response = await fetch(target, {
    method: options.method || "GET",
    headers: buildHeaders(config, options.headers),
    body: options.body
  });

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const payload = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const error = new Error(`ProPresenter request failed: ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}

async function proBinaryRequest(config, endpoint, options = {}) {
  const target = new URL(endpoint, `${config.baseUrl}/`);
  const response = await fetch(target, {
    method: options.method || "GET",
    headers: buildHeaders(config, options.headers),
    body: options.body
  });

  const contentType = response.headers.get("content-type") || "application/octet-stream";
  const buffer = Buffer.from(await response.arrayBuffer());

  if (!response.ok) {
    const error = new Error(`ProPresenter request failed: ${response.status}`);
    error.status = response.status;
    error.payload = buffer.toString("utf8");
    throw error;
  }

  return { buffer, contentType };
}

async function settleMap(pairs) {
  const settled = await Promise.allSettled(
    pairs.map(async ([key, promiseFactory]) => ({
      key,
      value: await promiseFactory()
    }))
  );

  const data = {};
  const errors = {};

  settled.forEach((result, index) => {
    const key = pairs[index][0];
    if (result.status === "fulfilled") {
      data[key] = result.value.value;
    } else {
      const status = result.reason.status || 500;
      const critical = !(key === "playlist" && status === 404);
      errors[key] = {
        message: result.reason.message,
        status,
        payload: result.reason.payload || null,
        critical
      };
    }
  });

  return { data, errors };
}

function mergeTimers(configuredTimers, currentTimers) {
  const currentMap = new Map(
    (currentTimers || []).map((timer) => [timer?.id?.uuid, timer])
  );

  return (configuredTimers || []).map((timer) => {
    const current = currentMap.get(timer?.id?.uuid);
    return {
      ...timer,
      current_time: current?.time || null,
      current_state: current?.state || current?.is_active || null
    };
  });
}

async function fetchDashboard(config) {
  const endpoints = [
    ["playlist", () => proRequest(config, "/v1/playlist/current")],
    ["presentation", () => proRequest(config, "/v1/presentation/current")],
    ["slideIndex", () => proRequest(config, "/v1/presentation/slide_index")],
    ["slide", () => proRequest(config, "/v1/status/slide")],
    ["timers", () => proRequest(config, "/v1/timers/current")],
    ["configuredTimers", () => proRequest(config, "/v1/timers")],
    ["stageMessage", () => proRequest(config, "/v1/stage/message")],
    ["look", () => proRequest(config, "/v1/look/current")],
    ["layers", () => proRequest(config, "/v1/status/layers")],
    ["macros", () => proRequest(config, "/v1/macros")],
    ["looks", () => proRequest(config, "/v1/looks")],
    ["version", () => proRequest(config, "/version")]
  ];

  const { data, errors } = await settleMap(endpoints);

  return {
    ok: Object.keys(errors).length === 0,
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    data: {
      ...data,
      timersCombined: mergeTimers(data.configuredTimers, data.timers)
    },
    errors
  };
}

async function fetchCatalog(config) {
  const [playlists, libraries] = await Promise.all([
    proRequest(config, "/v1/playlists"),
    proRequest(config, "/v1/libraries")
  ]);

  return {
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    playlists,
    libraries
  };
}

async function fetchPlaylist(config, playlistId) {
  return {
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    playlist: await proRequest(config, `/v1/playlist/${encodeURIComponent(playlistId)}`)
  };
}

async function fetchLibrary(config, libraryId) {
  return {
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    library: await proRequest(config, `/v1/library/${encodeURIComponent(libraryId)}`)
  };
}

async function fetchPresentation(config, uuid) {
  const payload = await proRequest(config, `/v1/presentation/${encodeURIComponent(uuid)}`);
  return {
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    presentation: payload?.presentation || payload,
    editableThroughApi: false
  };
}

async function fetchTimers(config) {
  const [configured, current] = await Promise.all([
    proRequest(config, "/v1/timers"),
    proRequest(config, "/v1/timers/current")
  ]);

  return {
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    timers: mergeTimers(configured, current)
  };
}

async function fetchOperator(config) {
  const endpoints = [
    ["messages", () => proRequest(config, "/v1/messages")],
    ["props", () => proRequest(config, "/v1/props")],
    ["clearGroups", () => proRequest(config, "/v1/clear/groups")],
    ["macros", () => proRequest(config, "/v1/macros")],
    ["announcementActive", () => proRequest(config, "/v1/announcement/active")],
    ["announcementIndex", () => proRequest(config, "/v1/announcement/slide_index")],
    ["announcementTimeline", () => proRequest(config, "/v1/announcement/active/timeline")]
  ];

  const { data, errors } = await settleMap(endpoints);

  return {
    ok: Object.values(errors).every((item) => item.critical === false) ? false : Object.keys(errors).length === 0,
    config: shapeSummaryConfig(config),
    fetchedAt: new Date().toISOString(),
    data,
    errors
  };
}

async function executeAction(config, action, value) {
  if (action === "next") {
    await proRequest(config, "/v1/trigger/next");
    return;
  }
  if (action === "previous") {
    await proRequest(config, "/v1/trigger/previous");
    return;
  }
  if (action === "showStageMessage") {
    await proRequest(config, "/v1/stage/message", {
      method: "PUT",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
      body: String(value || "")
    });
    return;
  }
  if (action === "clearStageMessage") {
    await proRequest(config, "/v1/stage/message", { method: "DELETE" });
    return;
  }
  if (action === "clearLayer") {
    await proRequest(config, `/v1/clear/layer/${encodeURIComponent(String(value || "slide"))}`);
    return;
  }
  if (action === "triggerMacro") {
    await proRequest(config, `/v1/macro/${encodeURIComponent(String(value || ""))}/trigger`);
    return;
  }
  if (action === "setLook") {
    const looks = await proRequest(config, "/v1/looks");
    const selected = Array.isArray(looks)
      ? looks.find((item) => item?.id?.uuid === value || item?.id?.name === value)
      : null;
    if (!selected) {
      throw new Error("Look not found");
    }
    await proRequest(config, "/v1/look/current", {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(selected)
    });
    return;
  }

  if (action === "triggerMessage") {
    await proRequest(config, `/v1/message/${encodeURIComponent(String(value || ""))}/trigger`, { method: "POST" });
    return;
  }

  if (action === "clearMessage") {
    await proRequest(config, `/v1/message/${encodeURIComponent(String(value || ""))}/clear`);
    return;
  }

  if (action === "triggerProp") {
    await proRequest(config, `/v1/prop/${encodeURIComponent(String(value || ""))}/trigger`);
    return;
  }

  if (action === "clearProp") {
    await proRequest(config, `/v1/prop/${encodeURIComponent(String(value || ""))}/clear`);
    return;
  }

  if (action === "triggerClearGroup") {
    await proRequest(config, `/v1/clear/group/${encodeURIComponent(String(value || ""))}/trigger`);
    return;
  }

  if (action === "announcementNext") {
    await proRequest(config, "/v1/announcement/active/next/trigger");
    return;
  }

  if (action === "announcementPrevious") {
    await proRequest(config, "/v1/announcement/active/previous/trigger");
    return;
  }

  if (action === "announcementTimeline") {
    await proRequest(config, `/v1/announcement/active/timeline/${encodeURIComponent(String(value || "play"))}`);
    return;
  }

  throw new Error("Unsupported action");
}

async function executeTimerAction(config, operation, timerId) {
  const normalized = String(operation || "").toLowerCase();
  if (!["start", "stop", "reset"].includes(normalized)) {
    throw new Error("Unsupported timer operation");
  }

  if (timerId) {
    await proRequest(config, `/v1/timer/${encodeURIComponent(timerId)}/${normalized}`);
    return;
  }

  await proRequest(config, `/v1/timers/${normalized}`);
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".js") return "application/javascript; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  return "application/octet-stream";
}

function serveFile(res, filePath) {
  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": getContentType(filePath),
      "Cache-Control": "no-store"
    });
    res.end(content);
  } catch {
    sendText(res, 404, "Not found");
  }
}

async function handlePreviewSlide(req, res, url) {
  const config = readConfig();
  const quality = Math.max(1, Math.min(100, Number(url.searchParams.get("quality") || 75)));
  const offset = Number(url.searchParams.get("offset") || 0);

  try {
    const [presentationCurrent, slideIndex] = await Promise.all([
      proRequest(config, "/v1/presentation/current"),
      proRequest(config, "/v1/presentation/slide_index")
    ]);

    const liveSlide =
      slideIndex?.presentation ||
      slideIndex?.presentation_index ||
      null;

    const presentationId =
      liveSlide?.presentation_id?.uuid ||
      presentationCurrent?.presentation?.id?.uuid;
    const index = Number(liveSlide?.index) + offset;

    if (!presentationId || Number.isNaN(index) || index < 0) {
      sendText(res, 404, "No presentation slide available");
      return;
    }

    const { buffer, contentType } = await proBinaryRequest(
      config,
      `/v1/presentation/${encodeURIComponent(presentationId)}/thumbnail/${encodeURIComponent(index)}?quality=${quality}`
    );

    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store"
    });
    res.end(buffer);
  } catch (error) {
    sendJson(res, error.status || 502, { ok: false, error: error.message, payload: error.payload || null });
  }
}

async function handleApi(req, res, url) {
  const config = readConfig();

  if (req.method === "GET" && url.pathname === "/api/config") {
    sendJson(res, 200, { ...shapeSummaryConfig(config), accessToken: "" });
    return;
  }

  if (req.method === "PUT" && url.pathname === "/api/config") {
    try {
      const body = await parseBody(req);
      sendJson(res, 200, { ok: true, config: shapeSummaryConfig(writeConfig(body)) });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/dashboard") {
    try {
      sendJson(res, 200, await fetchDashboard(config));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/catalog") {
    try {
      sendJson(res, 200, await fetchCatalog(config));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/playlist") {
    const playlistId = url.searchParams.get("id");
    if (!playlistId) {
      sendJson(res, 400, { ok: false, error: "Playlist id is required" });
      return;
    }
    try {
      sendJson(res, 200, await fetchPlaylist(config, playlistId));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/library") {
    const libraryId = url.searchParams.get("id");
    if (!libraryId) {
      sendJson(res, 400, { ok: false, error: "Library id is required" });
      return;
    }
    try {
      sendJson(res, 200, await fetchLibrary(config, libraryId));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/presentation") {
    const uuid = url.searchParams.get("uuid");
    if (!uuid) {
      sendJson(res, 400, { ok: false, error: "Presentation uuid is required" });
      return;
    }
    try {
      sendJson(res, 200, await fetchPresentation(config, uuid));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/timers") {
    try {
      sendJson(res, 200, await fetchTimers(config));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/operator") {
    try {
      sendJson(res, 200, await fetchOperator(config));
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/timers/action") {
    try {
      const body = await parseBody(req);
      await executeTimerAction(config, body.operation, body.timerId);
      sendJson(res, 200, { ok: true });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message, payload: error.payload || null });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/capabilities") {
    sendJson(res, 200, {
      config: shapeSummaryConfig(config),
      fetchedAt: new Date().toISOString(),
      capabilities: CAPABILITIES
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/preview/current-slide") {
    url.searchParams.set("offset", "0");
    await handlePreviewSlide(req, res, url);
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/preview/next-slide") {
    url.searchParams.set("offset", "1");
    await handlePreviewSlide(req, res, url);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/action") {
    try {
      const body = await parseBody(req);
      await executeAction(config, String(body.action || ""), body.value);
      sendJson(res, 200, { ok: true });
    } catch (error) {
      sendJson(res, 400, {
        ok: false,
        error: error.message,
        status: error.status || null,
        payload: error.payload || null
      });
    }
    return;
  }

  sendText(res, 404, "Not found");
}

function serveFrontend(req, res, url) {
  if (!fs.existsSync(DIST_DIR)) {
    sendText(
      res,
      503,
      "Frontend build is missing. Run `npm run build` or use `npm run dev` for the Vite client.",
      "text/plain; charset=utf-8"
    );
    return;
  }

  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(DIST_DIR, safePath);

  if (filePath.startsWith(DIST_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    serveFile(res, filePath);
    return;
  }

  serveFile(res, path.join(DIST_DIR, "index.html"));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname.startsWith("/api/")) {
    await handleApi(req, res, url);
    return;
  }

  serveFrontend(req, res, url);
});

server.listen(PORT, () => {
  ensureConfig();
  console.log(`Service Flow Console running at http://localhost:${PORT}`);
});
