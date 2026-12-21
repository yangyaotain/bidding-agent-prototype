(function () {
  "use strict";

  const VERSION_STORAGE_PREFIX = "biddingBidVersions:v1:";
  const SNAPSHOT_STORAGE_PREFIX = "biddingBidVersionSnapshot:v1:";
  const DRAFT_STORAGE_PREFIX = "biddingBidDraft:v1:";

  function projectId(project) {
    if (typeof project === "string") return project || "BID-202601-001";
    return project && project.id ? project.id : "BID-202601-001";
  }

  function safeGet(key) {
    try { return window.BiddingDemoSession.sessionStorage.getItem(key) || ""; } catch (error) { return ""; }
  }

  function safeSet(key, value) {
    try {
      window.BiddingDemoSession.sessionStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function versionStorageKey(project) {
    return VERSION_STORAGE_PREFIX + projectId(project);
  }

  function snapshotStorageKey(project, versionId, documentId) {
    return SNAPSHOT_STORAGE_PREFIX + projectId(project) + ":" + versionId + ":" + documentId;
  }

  function draftStorageKey(project) {
    return DRAFT_STORAGE_PREFIX + projectId(project);
  }

  function documentMeta(snapshotStored) {
    const requested = new URLSearchParams(window.location.search).get("id") || new URLSearchParams(window.location.search).get("projectId");
    const project = window.BiddingProjectStore && window.BiddingProjectStore.get(requested);
    const compact = Boolean(project && project.workspaceProfile);
    return {
      technical: { fileName: "技术标.docx", pageCount: compact ? 8 : 73, snapshotStored: Boolean(snapshotStored && snapshotStored.technical) },
      business: { fileName: "商务标.docx", pageCount: compact ? 8 : 23, snapshotStored: Boolean(snapshotStored && snapshotStored.business) }
    };
  }

  function createSeedVersion(project, sequence, createdAt, note, check, review) {
    const id = projectId(project) + "-VER-" + String(sequence).padStart(3, "0");
    return {
      id: id,
      sequence: sequence,
      number: "V1.0." + sequence,
      createdAt: createdAt,
      createdBy: project.owner || "李明远",
      note: note,
      documents: documentMeta(),
      check: Object.assign({ status: "not_checked", batch: 0, score: 0, updatedAt: 0 }, check || {}),
      review: Object.assign({ status: "not_submitted", submittedAt: 0, submittedBy: "", approvedAt: 0, approvedBy: "", returnedAt: 0, returnedBy: "", returnReason: "" }, review || {}),
      isDeliveryVersion: false,
      archiveStatus: "not_archived"
    };
  }

  function seedVersions(project) {
    const now = Date.now();
    const stage = String(project.stage || "");
    const advanced = stage.indexOf("质量审核") !== -1 || stage.indexOf("交付") !== -1 || (project.status === "archived" && project.archiveType !== "terminated");
    if (!advanced) {
      return [
        createSeedVersion(project, 1, now - 70 * 60 * 1000, "完成技术标与商务标初稿，建立首次人工版本。")
      ];
    }

    const delivered = stage.indexOf("交付") !== -1 || (project.status === "archived" && project.archiveType !== "terminated");
    const latestReview = delivered
      ? { status: "approved", submittedAt: now - 32 * 60 * 1000, submittedBy: project.owner || "李明远", approvedAt: now - 12 * 60 * 1000, approvedBy: project.owner || "李明远" }
      : { status: "pending", submittedAt: now - 18 * 60 * 1000, submittedBy: project.owner || "李明远" };
    const versions = [
      createSeedVersion(project, 1, now - 4 * 60 * 60 * 1000, "完成技术标与商务标初稿。"),
      createSeedVersion(project, 2, now - 3 * 60 * 60 * 1000, "补充项目团队、业绩证明和资格材料索引。", { status: "result", batch: 1, score: 82, updatedAt: now - 170 * 60 * 1000 }),
      createSeedVersion(project, 3, now - 95 * 60 * 1000, "修订服务响应、量化承诺和商务报价。", { status: "result", batch: 1, score: 90, updatedAt: now - 82 * 60 * 1000 }),
      createSeedVersion(project, 4, now - 38 * 60 * 1000, "完成全部智能检查问题整改，形成当前送审版本。", { status: "passed", batch: 2, score: 98, updatedAt: now - 24 * 60 * 1000 }, latestReview)
    ];
    if (delivered) versions[versions.length - 1].isDeliveryVersion = true;
    if ((project.status === "archived" && project.archiveType !== "terminated")) versions.forEach(function (version) { version.archiveStatus = "archived"; });
    return versions;
  }

  function normalizeVersion(version, index, project) {
    const sequence = Number(version.sequence || index + 1);
    return Object.assign({
      id: projectId(project) + "-VER-" + String(sequence).padStart(3, "0"),
      sequence: sequence,
      number: "V1.0." + sequence,
      createdAt: Date.now(),
      createdBy: project.owner || "李明远",
      note: "人工保存版本",
      documents: documentMeta(),
      check: { status: "not_checked", batch: 0, score: 0, updatedAt: 0 },
      review: { status: "not_submitted", submittedAt: 0, submittedBy: "", approvedAt: 0, approvedBy: "", returnedAt: 0, returnedBy: "", returnReason: "" },
      isDeliveryVersion: false,
      archiveStatus: "not_archived"
    }, version, {
      sequence: sequence,
      documents: Object.assign(documentMeta(), version.documents || {}),
      check: Object.assign({ status: "not_checked", batch: 0, score: 0, updatedAt: 0 }, version.check || {}),
      review: Object.assign({ status: "not_submitted", submittedAt: 0, submittedBy: "", approvedAt: 0, approvedBy: "", returnedAt: 0, returnedBy: "", returnReason: "" }, version.review || {})
    });
  }

  function save(project, versions) {
    return safeSet(versionStorageKey(project), JSON.stringify(versions || []));
  }

  function load(project) {
    const stored = safeGet(versionStorageKey(project));
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length) {
          return parsed.map(function (version, index) { return normalizeVersion(version, index, project); })
            .sort(function (left, right) { return left.sequence - right.sequence; });
        }
      } catch (error) {
        /* fall through to seeded prototype data */
      }
    }
    const seeded = seedVersions(project || {});
    save(project, seeded);
    setDraftBase(project, seeded[seeded.length - 1].id);
    return seeded;
  }

  function latest(versions) {
    if (!Array.isArray(versions) || !versions.length) return null;
    return versions.slice().sort(function (left, right) { return Number(left.sequence) - Number(right.sequence); }).pop();
  }

  function find(versions, versionId) {
    return (versions || []).find(function (version) { return version.id === versionId || version.number === versionId; }) || null;
  }

  function nextNumber(versions) {
    const last = latest(versions);
    return "V1.0." + (last ? Number(last.sequence || 0) + 1 : 1);
  }

  function operator() {
    return (window.AppCurrentUser || {}).name || "李明远";
  }

  // Version numbers change only on explicit save-as; completed evidence stays in its own snapshot.
  function editReason(project, versionId) {
    const versions = load(project);
    const version = find(versions, versionId);
    if (!version) return "标书版本不存在";
    const running = forkReason(project);
    if (running) return running;
    if (version.archiveStatus === "archived") return "归档成果只读。已归档项目可先取消归档，修订当前交付版本";
    if (version.isDeliveryVersion || version.review.status === "approved") return "审核通过的成果只读，请先在交付归档退回修改";
    return "";
  }

  function forkReason(project) {
    if (window.BiddingProjectStore.get(projectId(project))?.termination) return "项目已终止归档，请先取消归档";
    const versions = load(project);
    if (versions.some(function (v) { return v.check.status === "checking" && v.archiveStatus !== "archived"; })) return "智能检查进行中，请等待检查完成";
    if (versions.some(function (v) { return v.review.status === "pending" && v.archiveStatus !== "archived"; })) return "人工审核进行中，请先完成审核或退回修改";
    return "";
  }

  function reviewHistory(version) {
    if (Array.isArray(version.reviewHistory)) return version.reviewHistory.slice();
    const review = version.review || {};
    const events = [];
    if (review.submittedAt) events.push({ action: "提交审核", at: review.submittedAt, by: review.submittedBy, round: 1 });
    if (review.returnedAt) events.push({ action: "审核退回", at: review.returnedAt, by: review.returnedBy, reason: review.returnReason, round: 1 });
    if (review.approvedAt) events.push({ action: "审核通过", at: review.approvedAt, by: review.approvedBy, round: 1 });
    return events.sort(function (a, b) { return a.at - b.at; });
  }

  function recordReview(project, versionId, action, patch, reason) {
    const version = find(load(project), versionId);
    if (!version) return null;
    const history = reviewHistory(version);
    const lastRound = load(project).reduce(function (max, entry) { return Math.max(max, ...reviewHistory(entry).map(function (e) { return e.round || 1; })); }, 0);
    const submitted = history.filter(function (e) { return e.action === "提交审核"; }).pop();
    const round = action === "提交审核" ? lastRound + 1 : submitted ? submitted.round : Math.max(1, lastRound);
    history.push({ action: action, at: Date.now(), by: operator(), reason: reason || "", round: round,
      check: Object.assign({}, version.check), snapshots: {
        technical: loadSnapshot(project, version.id, "technical"),
        business: loadSnapshot(project, version.id, "business")
      } });
    const updated = update(project, version.id, { review: Object.assign({}, version.review, patch || {}), reviewHistory: history });
    if (updated && action === "提交审核") resetDelivery(project);
    return updated;
  }

  function startRevision(project, versionId, reason, source, snapshots) {
    const before = load(project);
    const version = find(before, versionId);
    if (!version || !snapshots || !Array.isArray(snapshots.technical) || !Array.isArray(snapshots.business)) return { saved: false };
    if (source === "quality" ? version.review.status !== "pending" : version.review.status !== "approved" || forkReason(project)) return { saved: false };
    const now = Date.now();
    for (const id of ["technical", "business"]) {
      if (!loadSnapshot(project, version.id, id) && !safeSet(snapshotStorageKey(project, version.id, id), JSON.stringify({ pages: snapshots[id], savedAt: now }))) return { saved: false };
    }
    const unarchived = source === "delivery" && project.status === "archived";
    recordReview(project, version.id, unarchived ? "取消归档" : source === "delivery" ? "交付退回" : "审核退回",
      { status: "returned", returnedAt: now, returnedBy: operator(), returnReason: reason }, reason);
    const qualityState = { status: "idle", batch: 0, score: 0, startedAt: 0, issues: {}, versionId: version.id, versionNumber: version.number };
    const revised = update(project, version.id, {
      archiveStatus: "not_archived", isDeliveryVersion: false,
      check: { status: "not_checked", batch: 0, score: 0, updatedAt: now }, qualityState: qualityState
    });
    const result = { saved: Boolean(revised && setDraftBase(project, version.id)), version: revised, versions: load(project) };
    if (!result.saved) { save(project, before); return result; }
    ["technical", "business"].forEach(function (id) {
      if (!loadSnapshot(project, version.id, id)) safeSet(snapshotStorageKey(project, version.id, id), JSON.stringify({ pages: snapshots[id], savedAt: now }));
      safeSet("biddingWordFlow:v1:" + projectId(project) + ":" + id, JSON.stringify({ pages: snapshots[id], savedAt: now }));
    });
    safeSet("biddingQualityReview:v2:" + projectId(project), JSON.stringify(qualityState));
    safeSet("biddingManualQualityReview:v1:" + projectId(project), JSON.stringify({ status: "returned", versionId: version.id, version: version.number, returnReason: reason, returnedAt: now, returnedBy: operator(), returnSource: source, unarchived: unarchived }));
    resetDelivery(project);
    const revision = { stage: "标书编制", stageDetail: result.version.number + " 待修改并重新智能检查", status: "ongoing", progress: 88 };
    if (project.status === "archived") revision.deadlineText = window.BiddingProjectStore.deadlineState({ deadline: project.deadline }).label;
    window.BiddingProjectStore.save(projectId(project), revision);
    return result;
  }

  function resetDelivery(project) {
    const key = "delivery:v1:" + projectId(project);
    const delivery = window.BiddingDemoSession.bindModel(key, { knowledge: [], complete: false });
    delivery.complete = false;
    delivery.knowledge = [];
    delivery.versionId = "";
    window.BiddingDemoSession.saveModel(key, delivery);
  }

  function selectForEditing(project, versionId) {
    if (editReason(project, versionId)) return false;
    const snapshots = {};
    for (const id of ["technical", "business"]) {
      snapshots[id] = loadSnapshot(project, versionId, id);
      if (!snapshots[id]) return false;
    }
    const storage = window.BiddingDemoSession.sessionStorage;
    const writes = [draftStorageKey(project), "biddingWordFlow:v1:" + projectId(project) + ":technical", "biddingWordFlow:v1:" + projectId(project) + ":business"];
    const previous = writes.map(function (key) { return storage.getItem(key); });
    if (setDraftBase(project, versionId) && ["technical", "business"].every(function (id, index) {
      return safeSet(writes[index + 1], JSON.stringify({ pages: snapshots[id], savedAt: Date.now() }));
    })) return true;
    writes.forEach(function (key, index) { if (previous[index] === null) storage.removeItem(key); else storage.setItem(key, previous[index]); });
    return false;
  }

  function saveSnapshot(project, versionId, documentId, pages) {
    if (!Array.isArray(pages)) return false;
    const stored = safeGet(versionStorageKey(project));
    if (stored && editReason(project, versionId)) return false;
    return safeSet(snapshotStorageKey(project, versionId, documentId), JSON.stringify({ pages: pages, savedAt: Date.now() }));
  }

  function loadSnapshot(project, versionId, documentId, archiveBatchId) {
    if (archiveBatchId) {
      try {
        const records = JSON.parse(window.BiddingDemoSession.localStorage.getItem("biddingLedgerRecords") || "[]");
        const record = records.find(function (entry) { return entry.id === projectId(project); });
        const batch = record && (record.archiveBatches || []).find(function (entry) { return entry.id === archiveBatchId; });
        const version = batch && (batch.archiveVersions || []).find(function (entry) { return entry.id === versionId; });
        if (version && version.snapshots) return version.snapshots[documentId] || null;
      } catch (error) { return null; }
    }
    const stored = safeGet(snapshotStorageKey(project, versionId, documentId));
    if (!stored) return null;
    try {
      const parsed = JSON.parse(stored);
      return parsed && Array.isArray(parsed.pages) ? parsed.pages : null;
    } catch (error) {
      return null;
    }
  }

  function saveEditorRevision(project, versionId, documentId, draftKey, snapshots, invalidateCheck) {
    const versions = load(project);
    const version = find(versions, versionId);
    if (!version || editReason(project, versionId)) return false;

    const now = Date.now();
    const writes = Object.entries(snapshots).map(function ([id, pages]) {
      return [snapshotStorageKey(project, versionId, id), JSON.stringify({ pages: pages, savedAt: now })];
    });
    const documents = Object.assign({}, version.documents);
    for (const id of Object.keys(snapshots)) {
      documents[id] = Object.assign({}, documents[id], { snapshotStored: true });
    }
    version.updatedAt = now;
    version.documents = documents;
    if (invalidateCheck || version.check.status === "passed") {
      version.check = Object.assign({}, version.check, { status: "result", score: 0, updatedAt: now });
    }
    writes.push(
      [draftKey, JSON.stringify({ pages: snapshots[documentId], savedAt: now })],
      [versionStorageKey(project), JSON.stringify(versions)],
      [draftStorageKey(project), JSON.stringify({ versionId: versionId, updatedAt: now })]
    );

    // Session storage writes are synchronous. Roll back completed writes if any one fails.
    let storage;
    const completed = [];
    try {
      storage = window.BiddingDemoSession.sessionStorage;
      for (const [key, value] of writes) {
        const previous = storage.getItem(key);
        storage.setItem(key, value);
        completed.push([key, previous]);
      }
      return true;
    } catch (error) {
      for (const [key, previous] of completed.reverse()) {
        if (previous === null) storage.removeItem(key);
        else storage.setItem(key, previous);
      }
      return false;
    }
  }

  function create(project, payload) {
    payload = payload || {};
    const versions = load(project);
    if (forkReason(project)) return { saved: false, versions: versions };
    const sequence = latest(versions) ? Number(latest(versions).sequence) + 1 : 1;
    const id = projectId(project) + "-VER-" + String(sequence).padStart(3, "0");
    const snapshots = payload && payload.snapshots ? payload.snapshots : {};
    const snapshotStored = {};
    ["technical", "business"].forEach(function (key) {
      snapshotStored[key] = Array.isArray(snapshots[key]) && safeSet(snapshotStorageKey(project, id, key), JSON.stringify({ pages: snapshots[key], savedAt: Date.now() }));
    });
    if (!snapshotStored.technical || !snapshotStored.business) return { saved: false, versions: versions, snapshotStored: snapshotStored };
    const version = {
      id: id,
      sequence: sequence,
      number: "V1.0." + sequence,
      createdAt: Date.now(),
      createdBy: operator(),
      basedOnVersionId: payload.basedOnVersionId || "",
      note: payload.note || "人工保存版本",
      documents: documentMeta(snapshotStored),
      check: { status: "not_checked", batch: 0, score: 0, updatedAt: 0 },
      review: { status: "not_submitted", submittedAt: 0, submittedBy: "", approvedAt: 0, approvedBy: "", returnedAt: 0, returnedBy: "", returnReason: "" },
      isDeliveryVersion: false,
      archiveStatus: "not_archived"
    };
    versions.push(version);
    const metadataSaved = save(project, versions);
    if (metadataSaved) {
      setDraftBase(project, version.id);
      resetDelivery(project);
    }
    return { versions: versions, version: version, saved: metadataSaved, snapshotStored: snapshotStored };
  }

  function update(project, versionId, patch) {
    let updated = null;
    const versions = load(project).map(function (version) {
      if (version.id !== versionId && version.number !== versionId) return version;
      updated = Object.assign({}, version, patch || {});
      return updated;
    });
    save(project, versions);
    return updated;
  }

  function setDeliveryVersion(project, versionId) {
    let selected = null;
    const versions = load(project).map(function (version) {
      const active = version.id === versionId || version.number === versionId;
      const next = version.archiveStatus === "archived" ? version : Object.assign({}, version, { isDeliveryVersion: active });
      if (active) selected = next;
      return next;
    });
    save(project, versions);
    return selected;
  }

  function archiveAll(project, deliveryVersionId) {
    const versions = load(project).map(function (version) {
      if (version.archiveStatus === "archived") return version;
      return Object.assign({}, version, {
        isDeliveryVersion: version.id === deliveryVersionId || version.number === deliveryVersionId,
        archiveStatus: "archived"
      });
    });
    save(project, versions);
    return versions;
  }

  function ensureSnapshots(project, documents) {
    load(project).forEach(function (version) {
      ["technical", "business"].forEach(function (id) {
        if (!loadSnapshot(project, version.id, id)) safeSet(snapshotStorageKey(project, version.id, id), JSON.stringify({ pages: documents[id].pages.map(function (page) { return page.html; }), savedAt: Date.now() }));
      });
    });
  }

  function setDraftBase(project, versionId) {
    return safeSet(draftStorageKey(project), JSON.stringify({ versionId: versionId || "", updatedAt: Date.now() }));
  }

  function getDraftBase(project, versions) {
    const stored = safeGet(draftStorageKey(project));
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && find(versions || load(project), parsed.versionId)) return parsed.versionId;
      } catch (error) {
        /* use latest version */
      }
    }
    const current = latest(versions || load(project));
    return current ? current.id : "";
  }

  function formatDateTime(value) {
    const date = new Date(Number(value || Date.now()));
    const pad = function (number) { return String(number).padStart(2, "0"); };
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function statusMeta(version) {
    if (version.isDeliveryVersion && version.archiveStatus === "archived") return { label: "正式交付", tone: "green" };
    if (version.review.status === "approved") return { label: "审核通过", tone: "green" };
    if (version.review.status === "pending") return { label: "人工审核中", tone: "orange" };
    if (version.review.status === "returned") return { label: "审核退回", tone: "orange" };
    if (version.check.status === "passed") return { label: "检查通过", tone: "green" };
    if (version.check.status === "checking") return { label: "检查中", tone: "blue" };
    if (version.check.status === "result") return { label: "待整改", tone: "orange" };
    return { label: "已保存", tone: "gray" };
  }

  window.BiddingBidVersions = {
    operator: operator,
    editReason: editReason,
    forkReason: forkReason,
    reviewHistory: reviewHistory,
    recordReview: recordReview,
    startRevision: startRevision,
    selectForEditing: selectForEditing,
    load: load,
    save: save,
    latest: latest,
    find: find,
    nextNumber: nextNumber,
    create: create,
    update: update,
    setDeliveryVersion: setDeliveryVersion,
    archiveAll: archiveAll,
    ensureSnapshots: ensureSnapshots,
    saveSnapshot: saveSnapshot,
    loadSnapshot: loadSnapshot,
    saveEditorRevision: saveEditorRevision,
    setDraftBase: setDraftBase,
    getDraftBase: getDraftBase,
    formatDateTime: formatDateTime,
    statusMeta: statusMeta
  };
})();
