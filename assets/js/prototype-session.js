(function () {
  "use strict";
  if (window.BiddingDemoSession) return;

  const script = document.currentScript;
  const root = new URL("../../", script ? script.src : new URL("../assets/js/prototype-session.js", window.location.href));
  const prefix = "biddingPrototypeDemo:v1:" + encodeURIComponent(root.href) + ":";
  const roundKey = prefix + "round";
  const joinKey = prefix + "rejoin";
  const seenKey = prefix + "seen";
  const memory = new Map();
  const models = new Map();
  const blobs = new Map();
  const blobIds = new WeakMap();
  const legacyPrefixes = ["biddingOpportunityPrototype:", "biddingProjects:", "biddingParseStartedAt:", "biddingWordFlow:", "biddingBidVersions:", "biddingBidVersionSnapshot:", "biddingBidDraft:", "biddingWritingGeneration:", "biddingWritingStartedAt:", "biddingQualityReview:", "biddingManualQualityReview:"];
  const legacyKeys = ["biddingPendingProject", "biddingLedgerRecords", "biddingLedgerSelectedRecord", "biddingLedgerListState", "biddingDashboardUi:v1", "biddingDashboardView:v2"];
  let backend = null;
  let joining = false;
  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      const candidate = window[name];
      candidate.setItem(prefix + "probe", "1");
      candidate.removeItem(prefix + "probe");
      backend = candidate;
      break;
    } catch (error) { /* Continue with the available browser storage. */ }
  }
  function read(key) { return backend ? backend.getItem(key) : memory.get(key) || null; }
  function write(key, value) { if (backend) backend.setItem(key, String(value)); else memory.set(key, String(value)); }
  function remove(key) { if (backend) backend.removeItem(key); else memory.delete(key); }
  function keys() {
    if (!backend) return Array.from(memory.keys());
    return Array.from({ length: backend.length }, function (_, index) { return backend.key(index); }).filter(Boolean);
  }
  let navigationType = "navigate";
  try {
    const navigation = window.performance.getEntriesByType("navigation")[0];
    navigationType = navigation ? navigation.type : window.performance.navigation.type === 1 ? "reload" : "navigate";
  } catch (error) { /* A first entry uses the default navigation type. */ }
  const previousRound = read(roundKey);
  let rejoining = false;
  let previousViewRound = "";
  try {
    previousViewRound = window.sessionStorage.getItem(seenKey) || "";
    rejoining = Boolean(previousRound && window.sessionStorage.getItem(joinKey) === previousRound);
    window.sessionStorage.removeItem(joinKey);
  } catch (error) { /* Storage events and current-round checks still guard stale pages. */ }
  const restoredDefaults = !previousRound || (navigationType === "reload" && !rejoining);
  const round = restoredDefaults ? Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) : previousRound;
  if (restoredDefaults) {
    keys().filter(function (key) { return key.startsWith(prefix + "data:"); }).forEach(remove);
    for (const name of ["localStorage", "sessionStorage"]) {
      try {
        const storage = window[name];
        const outdated = Array.from({ length: storage.length }, function (_, index) { return storage.key(index); });
        outdated.filter(function (key) { return legacyKeys.includes(key) || legacyPrefixes.some(function (start) { return key && key.startsWith(start); }); }).forEach(function (key) { storage.removeItem(key); });
      } catch (error) { /* Only the explicit old demo keys are eligible for removal. */ }
    }
    write(roundKey, round);
  }
  const resetView = (restoredDefaults && navigationType === "reload" && !rejoining) || Boolean(previousViewRound && previousViewRound !== round);
  try { window.sessionStorage.setItem(seenKey, round); } catch (error) { /* The active round remains authoritative. */ }

  function current() { return read(roundKey) === round; }
  function rejoin() {
    if (joining) return;
    joining = true;
    try { window.sessionStorage.setItem(joinKey, read(roundKey) || ""); } catch (error) { /* Optional internal-navigation marker. */ }
    window.location.replace(window.location.href);
  }
  function storageFor(bucket) {
    const start = prefix + "data:" + round + ":" + bucket + ":";
    function available() { if (current()) return true; rejoin(); return false; }
    return {
      getItem: function (key) { return available() ? read(start + key) : null; },
      setItem: function (key, value) {
        if (!available()) throw new Error("当前页面内容已更新，请查看最新内容。");
        write(start + key, value);
      },
      removeItem: function (key) { if (available()) remove(start + key); },
      matchesKey: function (physicalKey, key) { return physicalKey === start + key; },
      key: function (index) { return available() ? keys().filter(function (key) { return key.startsWith(start); }).map(function (key) { return key.slice(start.length); })[index] || null : null; },
      get length() { return available() ? keys().filter(function (key) { return key.startsWith(start); }).length : 0; }
    };
  }
  const local = storageFor("local"), session = storageFor("session");

  // Uploaded file bytes are temporary and isolated by prototype path and round.
  let fileDatabase;
  function database() {
    if (fileDatabase) return fileDatabase;
    fileDatabase = new Promise(function (resolve) {
      if (!window.indexedDB) { resolve(null); return; }
      const request = window.indexedDB.open(prefix + "files", 1);
      request.onupgradeneeded = function () { request.result.createObjectStore("files"); };
      request.onerror = function () { resolve(null); };
      request.onsuccess = function () {
        const db = request.result;
        if (!restoredDefaults || !current()) { resolve(db); return; }
        const transaction = db.transaction("files", "readwrite");
        transaction.objectStore("files").clear();
        transaction.oncomplete = function () { resolve(db); };
        transaction.onerror = transaction.onabort = function () { resolve(null); };
      };
    }).catch(function () { return null; });
    return fileDatabase;
  }
  function fileHandle(file) {
    let token = blobIds.get(file);
    if (!token) {
      token = round + ":" + Date.now().toString(36) + ":" + Math.random().toString(36).slice(2);
      blobIds.set(file, token);
      blobs.set(token, file);
      database().then(function (db) {
        if (!db || !current()) return;
        const transaction = db.transaction("files", "readwrite");
        transaction.objectStore("files").put(file, token);
      }).catch(function () { /* The in-page file remains available if binary caching is unavailable. */ });
    }
    return { demoFileToken: token, name: file.name || "", size: file.size, type: file.type || "" };
  }
  function serializeModel(value) {
    return JSON.stringify(value, function (_, item) {
      return typeof Blob !== "undefined" && item instanceof Blob ? fileHandle(item) : item;
    });
  }
  function saveModel(key, value) {
    if (!current()) return;
    const serialized = serializeModel(value);
    session.setItem("model:" + key, serialized);
    const model = models.get(key);
    if (model && model.value === value) model.saved = serialized;
  }
  function bindModel(key, defaults) {
    let value = defaults;
    try { const saved = JSON.parse(session.getItem("model:" + key) || "null"); if (saved && typeof saved === "object") value = saved; } catch (error) { /* Keep the independent default sample. */ }
    models.set(key, { value: value, saved: serializeModel(value) });
    return value;
  }
  function saveModels() {
    if (!current()) return;
    models.forEach(function (model, key) { if (serializeModel(model.value) !== model.saved) saveModel(key, model.value); });
  }
  function loadFile(handle) {
    if (!handle || !String(handle.demoFileToken || "").startsWith(round + ":") || !current()) return Promise.resolve(null);
    if (blobs.has(handle.demoFileToken)) return Promise.resolve(blobs.get(handle.demoFileToken));
    return database().then(function (db) {
      if (!db || !current()) return null;
      return new Promise(function (resolve) {
        const request = db.transaction("files").objectStore("files").get(handle.demoFileToken);
        request.onsuccess = function () { resolve(current() ? request.result || null : null); };
        request.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }
  window.BiddingDemoSession = { round: round, restoredDefaults: restoredDefaults, resetView: resetView, localStorage: local, sessionStorage: session, bindModel: bindModel, saveModel: saveModel, saveModels: saveModels, fileHandle: fileHandle, loadFile: loadFile, isCurrent: current };
  window.addEventListener("pagehide", saveModels);
  window.addEventListener("pageshow", function (event) { if (event.persisted || !current()) rejoin(); });
  window.addEventListener("storage", function (event) { if (event.key === roundKey && !current()) rejoin(); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && !current()) rejoin(); });
  if (restoredDefaults) database();
})();
