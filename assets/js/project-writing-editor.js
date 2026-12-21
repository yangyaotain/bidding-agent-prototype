(function () {
  "use strict";

  const sourceData = window.BidDocumentFlowData || {};
  const requested = new URLSearchParams(window.location.search).get("id");
  const activeProject = window.BiddingProjectStore.get(requested || window.BiddingProjectData.featuredProject.id);
  const data = activeProject && activeProject.workspaceProfile ? window.ProjectWorkspaceData.documents(activeProject) : sourceData;
  if (!data.technical || !data.business) return;

  const requestedProjectId = new URLSearchParams(window.location.search).get("id");
  const project = window.BiddingProjectStore.get(requestedProjectId || window.BiddingProjectData.featuredProject.id);
  if (!project || project.status === "archived") return;
  if (!window.BiddingProjectStore.allowed(project, "writing")) return;
  const storagePrefix = "biddingWordFlow:v1:" + (project.id || "BID-202601-001") + ":";
  const versionApi = window.BiddingBidVersions || null;
  let bidVersions = versionApi ? versionApi.load(project) : [];
  const state = {
    activeId: "technical",
    dirty: false,
    versionDirty: false,
    baseVersionId: versionApi ? versionApi.getDraftBase(project, bidVersions) : "",
    saveTimer: 0,
    caretRange: null,
    aiSelectionRange: null,
    aiSelectionReference: null,
    aiChat: null,
    aiChatsByDocument: new Map(),
    aiChatToDelete: null,
    aiAttachmentTabs: new Map(),
    zoom: 100,
    activePage: 1,
    outlineCollapsed: false,
    writingGeneration: null,
    writingGenerationFrame: 0,
    quality: null,
    qualityFrame: 0,
    focusedIssueId: "",
    qualityActionIssueId: ""
  };
  let aiChatSequence = 0;

  const qualityStorageKey = "biddingQualityReview:v2:" + (project.id || "BID-202601-001");
  const manualReviewStorageKey = "biddingManualQualityReview:v1:" + (project.id || "BID-202601-001");
  const writingGenerationStorageKey = "biddingWritingGeneration:v1:" + (project.id || "BID-202601-001");
  const legacyWritingGenerationStorageKey = "biddingWritingStartedAt:" + (project.id || "BID-202601-001");
  const writingGenerationDuration = 18000;
  const qualityReviewDuration = 15000;
  const qualityIssues = [
    {
      id: "Q-T-001",
      documentId: "technical",
      page: 72,
      type: "supplement",
      title: "补充分级服务响应完整口径",
      location: "技术标 · 五、售后服务承诺 · P72",
      description: "当前服务响应表仅列出紧急、高、中三级，与采购要求的 P1-P4 分级口径未完全对应。",
      advice: "请在当前表格补齐 P1-P4 等级、响应时效和处理时效后标记已补充。"
    },
    {
      id: "Q-T-002",
      documentId: "technical",
      page: 73,
      type: "confirm",
      title: "确认量化赔偿承诺依据",
      location: "技术标 · 五、售后服务承诺 · P73",
      description: "“赔款合同额 0.1%/分钟”等量化承诺责任较高，需要确认已经内部授权并可实际履行。",
      advice: "请核对承诺依据；如需调整可直接修改正文，确认无误后完成人工确认。"
    },
    {
      id: "Q-B-002",
      documentId: "business",
      page: 2,
      type: "confirm",
      title: "确认最终报价与税率",
      location: "商务标 · 报价表 · P2",
      description: "总报价 597,600.00 元、分项报价合计及 6% 税率属于正式报价关键信息。",
      advice: "请与最终报价审批结果核对，确认总价、分项合计和税率一致后完成人工确认。"
    },
    {
      id: "Q-B-001",
      documentId: "business",
      page: 7,
      type: "supplement",
      title: "补充业绩证明索引信息",
      location: "商务标 · 业绩证明 · P7",
      description: "业绩证明章节标题已存在，但项目名称、合同页码和对应证明材料索引尚未填写。",
      advice: "请补充业绩清单及后续合同扫描页的对应关系后标记已补充。"
    },
    {
      id: "Q-B-003",
      documentId: "business",
      page: 23,
      type: "supplement",
      title: "补充资质证明有效期材料",
      location: "商务标 · ISO 20000 信息技术服务管理体系认证 · P23",
      description: "当前资质证明扫描页缺少可核验的证书有效期信息，需要补充最新有效证明。",
      advice: "请补充有效期证明或发证机构查询记录后标记已补充。"
    }
  ];

  if (project.workspaceProfile) {
    const pages = [7, 8, 2, 5, 8];
    qualityIssues.forEach(function (issue, i) { issue.page = pages[i]; issue.location = data[issue.documentId].name + " · " + data[issue.documentId].outline[issue.page - 1].title + " · P" + issue.page; });
    qualityIssues[0].title = "补充项目服务支持安排"; qualityIssues[0].description = "服务支持安排需与本项目采购要求逐项对应。";
    qualityIssues[0].advice = "补充服务内容及响应安排后重新检查。";
    qualityIssues[1].title = "确认项目关键承诺"; qualityIssues[1].description = "交付指标、责任和对外承诺需人工核对授权依据。";
    qualityIssues[2].description = "本项目报价与税率尚待确认，请以内部审批结果为准。";
    qualityIssues[4].location = "商务标 · 资格证明与有效期 · P8";
  }

  function one(selector, root) { return (root || document).querySelector(selector); }
  function all(selector, root) { return Array.from((root || document).querySelectorAll(selector)); }
  function toast(message, type, target) { if (window.showToast) window.showToast(message, type, target); }
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  function currentDocument() { return data[state.activeId]; }
  function pagesRoot() { return one("#bidDocumentPages"); }

  const hiddenBusinessFigureByPage = {
    1: "page-001-signature.webp",
    2: "page-002-signature.webp",
    3: "page-003-id.webp",
    4: "page-004-signatures-id.webp"
  };

  function pageHtmlForRender(documentId, page, html) {
    if (documentId !== "business") return html;

    const hiddenFigure = hiddenBusinessFigureByPage[page.number] || "";
    const hasExtraNumberHeading = page.number === 7;
    if (!hiddenFigure && !hasExtraNumberHeading) return html;

    const template = document.createElement("template");
    template.innerHTML = html;
    if (hiddenFigure) {
      all(".doc-figure", template.content).forEach(function (figure) {
        const image = one("img", figure);
        const source = image ? image.getAttribute("src") || "" : "";
        if (source.endsWith("/" + hiddenFigure)) figure.remove();
      });
    }
    if (hasExtraNumberHeading) {
      all("h3", template.content).forEach(function (heading) {
        if ((heading.textContent || "").trim() === "4.") heading.remove();
      });
    }
    return template.innerHTML;
  }

  function safeStorageGet(key) {
    try { return window.BiddingDemoSession.sessionStorage.getItem(key) || ""; } catch (error) { return ""; }
  }

  function safeStorageSet(key, value) {
    try {
      window.BiddingDemoSession.sessionStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function safeStorageRemove(key) {
    try { window.BiddingDemoSession.sessionStorage.removeItem(key); } catch (error) { /* storage unavailable */ }
  }

  function saveProjectPatch(patch) {
    const next = Object.assign({}, project, patch || {});
    Object.assign(project, next);
    window.BiddingProjectStore.save(project.id, patch || {});
    if (window.projectPrototype) window.projectPrototype.currentProject = next;
    return next;
  }

  function defaultWritingGenerationState() {
    const legacyStartedAt = Number(safeStorageGet(legacyWritingGenerationStorageKey) || 0);
    const stageDetail = String(project.stageDetail || "");
    if (legacyStartedAt || stageDetail.indexOf("AI 自动生成中") !== -1) {
      return {
        status: "generating",
        startedAt: legacyStartedAt || Date.now(),
        completedAt: 0,
        progress: 8,
        activeStep: 1,
        requiresCurrentSave: true
      };
    }
    if (stageDetail.indexOf("初稿已生成") !== -1) {
      return {
        status: "complete",
        startedAt: 0,
        completedAt: Date.now(),
        progress: 100,
        activeStep: 6,
        requiresCurrentSave: true
      };
    }
    return {
      status: "idle",
      startedAt: 0,
      completedAt: 0,
      progress: 0,
      activeStep: 0,
      requiresCurrentSave: false
    };
  }

  function loadWritingGenerationState() {
    const stored = safeStorageGet(writingGenerationStorageKey);
    if (!stored) return defaultWritingGenerationState();
    try {
      const parsed = JSON.parse(stored);
      if (!parsed || ["idle", "generating", "complete"].indexOf(parsed.status) === -1) return defaultWritingGenerationState();
      parsed.startedAt = Number(parsed.startedAt || 0);
      parsed.completedAt = Number(parsed.completedAt || 0);
      parsed.progress = Number(parsed.progress || (parsed.status === "complete" ? 100 : 8));
      parsed.activeStep = Number(parsed.activeStep || (parsed.status === "complete" ? 6 : 1));
      parsed.requiresCurrentSave = Boolean(parsed.requiresCurrentSave || parsed.requiresVersionSave);
      delete parsed.requiresVersionSave;
      if (parsed.status === "generating" && !parsed.startedAt) parsed.startedAt = Date.now();
      return parsed;
    } catch (error) {
      return defaultWritingGenerationState();
    }
  }

  function saveWritingGenerationState() {
    if (!state.writingGeneration) return false;
    return safeStorageSet(writingGenerationStorageKey, JSON.stringify(state.writingGeneration));
  }

  function latestBidVersion() {
    return versionApi ? versionApi.latest(bidVersions) : null;
  }

  function baseBidVersion() {
    return versionApi ? versionApi.find(bidVersions, state.baseVersionId) || latestBidVersion() : null;
  }

  function qualityBidVersion() {
    if (!versionApi || !state.quality) return latestBidVersion();
    return versionApi.find(bidVersions, state.quality.versionId || state.quality.versionNumber) || latestBidVersion();
  }

  function refreshBidVersions() {
    if (!versionApi) return;
    bidVersions = versionApi.load(project);
    if (!versionApi.find(bidVersions, state.baseVersionId)) {
      state.baseVersionId = versionApi.getDraftBase(project, bidVersions);
    }
  }

  function baseIssueStatus(value) {
    return qualityIssues.reduce(function (result, issue) {
      result[issue.id] = value;
      return result;
    }, {});
  }

  function issueStatusPreservingIgnored(value, source) {
    const result = baseIssueStatus(value);
    const current = source || {};
    qualityIssues.forEach(function (issue) {
      if (current[issue.id] === "ignored") result[issue.id] = "ignored";
    });
    return result;
  }

  function ignoredOriginsPreserving(sourceIssues, sourceOrigins) {
    const issues = sourceIssues || {};
    const origins = sourceOrigins || {};
    return qualityIssues.reduce(function (result, issue) {
      if (issues[issue.id] === "ignored") result[issue.id] = origins[issue.id] === "done" ? "done" : "pending";
      return result;
    }, {});
  }

  function defaultQualityState() {
    const currentVersion = baseBidVersion();
    const versionState = { versionId: currentVersion ? currentVersion.id : "", versionNumber: currentVersion ? currentVersion.number : "" };
    const idle = Object.assign({ status: "idle", batch: 0, score: 0, startedAt: 0, reviewWillComplete: false, issues: baseIssueStatus("pending"), ignoredFrom: {} }, versionState);
    // A previous version's findings must not replace a new generation in progress.
    if (state.writingGeneration?.status === "generating") return idle;
    if (currentVersion && currentVersion.qualityState) return JSON.parse(JSON.stringify(Object.assign({}, currentVersion.qualityState, versionState)));
    const check = currentVersion ? currentVersion.check : {};
    if (check.status === "passed") return Object.assign({ status: "complete", batch: check.batch || 1, score: check.score || 98, startedAt: 0, reviewWillComplete: true, issues: baseIssueStatus("passed"), ignoredFrom: {} }, versionState);
    if (check.status === "result") return Object.assign({ status: "result", batch: check.batch || 1, score: check.score || 0, startedAt: 0, reviewWillComplete: false, issues: baseIssueStatus("pending"), ignoredFrom: {} }, versionState);
    return idle;
  }

  function loadQualityState() {
    const stored = safeStorageGet(qualityStorageKey);
    if (!stored || state.writingGeneration?.status === "generating") return defaultQualityState();
    try {
      const parsed = JSON.parse(stored);
      if (!parsed || ["idle", "reviewing", "result", "complete"].indexOf(parsed.status) === -1) return defaultQualityState();
      if (parsed.versionId !== state.baseVersionId) return defaultQualityState();
      parsed.issues = Object.assign(baseIssueStatus(parsed.status === "complete" ? "passed" : "pending"), parsed.issues || {});
      parsed.ignoredFrom = ignoredOriginsPreserving(parsed.issues, parsed.ignoredFrom);
      const currentVersion = versionApi ? versionApi.find(bidVersions, parsed.versionId || parsed.versionNumber) || latestBidVersion() : null;
      parsed.versionId = currentVersion ? currentVersion.id : "";
      parsed.versionNumber = currentVersion ? currentVersion.number : "";
      return parsed;
    } catch (error) {
      return defaultQualityState();
    }
  }

  function saveQualityState() {
    safeStorageSet(qualityStorageKey, JSON.stringify(state.quality));
    if (versionApi && state.quality && state.quality.versionId) {
      versionApi.update(project, state.quality.versionId, { qualityState: JSON.parse(JSON.stringify(state.quality)) });
    }
  }

  function formatReturnTime(value) {
    if (!Number(value)) return "—";
    const date = new Date(Number(value || 0));
    if (Number.isNaN(date.getTime())) return "—";
    const pad = function (number) { return String(number).padStart(2, "0"); };
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function renderReviewReturnNotice() {
    const notice = one("#reviewReturnNotice");
    if (!notice) return;
    const stored = safeStorageGet(manualReviewStorageKey);
    let review = null;
    if (stored) {
      try { review = JSON.parse(stored); } catch (error) { review = null; }
    }
    if (!review || review.versionId !== state.baseVersionId || review.status !== "returned" || !String(review.returnReason || "").trim()) {
      notice.classList.add("hidden");
      return;
    }

    const returnedFromDelivery = review.returnSource === "delivery" ||
      (!review.returnSource && String(project.stageDetail || "").indexOf("交付归档退回") !== -1);
    const sourceLabel = returnedFromDelivery ? "交付归档" : "质量审核";
    one("#reviewReturnNoticeTitle").textContent = review.unarchived ? "已取消归档，请修改后重新检查并送审" : sourceLabel + "已退回修改";
    one("#reviewReturnNoticeReason").textContent = (review.unarchived ? "取消归档原因：" : "退回原因：") + String(review.returnReason).trim();
    one("#reviewReturnNoticeMeta").textContent = (review.unarchived ? "操作人：" : "退回人：") + (review.returnedBy || project.owner || "李明远") +
      (review.unarchived ? " · 操作时间：" : " · 退回时间：") + formatReturnTime(review.returnedAt);
    notice.classList.remove("hidden");
  }

  function issueById(issueId) {
    return qualityIssues.find(function (issue) { return issue.id === issueId; }) || null;
  }

  function issueStatus(issue) {
    return (state.quality && state.quality.issues && state.quality.issues[issue.id]) || "pending";
  }

  function qualityCounts() {
    return qualityIssues.reduce(function (counts, issue) {
      const value = issueStatus(issue);
      counts[value] = (counts[value] || 0) + 1;
      counts[issue.documentId] = counts[issue.documentId] || { pending: 0, done: 0, passed: 0, ignored: 0 };
      counts[issue.documentId][value] = (counts[issue.documentId][value] || 0) + 1;
      return counts;
    }, { pending: 0, done: 0, passed: 0, ignored: 0 });
  }

  function pageMarkup(page, html) {
    const scanClass = state.activeId === "business" && page.number >= 8 ? " scan-page" : "";
    return '<section class="bid-doc-page word-doc-page' + scanClass + '" id="bid-page-' + state.activeId + "-" + page.number + '" data-page-number="' + page.number + '">' +
      '<div class="bid-page-content">' + html + "</div>" +
      '<footer class="bid-page-number" contenteditable="false">' + page.number + "</footer>" +
      "</section>";
  }

  function storedPageHtml(documentId) {
    const stored = safeStorageGet(storagePrefix + documentId);
    if (!stored) return null;
    try {
      const parsed = JSON.parse(stored);
      return Array.isArray(parsed.pages) ? parsed.pages : null;
    } catch (error) {
      return null;
    }
  }

  function cleanDocumentClone(content) {
    const clone = content.cloneNode(true);
    all(".doc-image-tools", clone).forEach(function (element) { element.remove(); });
    all(".quality-edit-slot", clone).forEach(function (element) {
      if (!(element.textContent || "").trim()) element.remove();
    });
    all("[data-quality-issue-id]", clone).forEach(function (element) {
      element.classList.remove("quality-content-mark", "quality-supplement-mark", "quality-confirm-mark", "quality-recheck-mark", "quality-active-mark", "quality-edit-slot");
      element.removeAttribute("data-quality-issue-id");
      element.removeAttribute("data-quality-primary");
      element.removeAttribute("data-quality-generated");
      element.removeAttribute("data-placeholder");
    });
    all("mark.bid-find-hit", clone).forEach(function (element) { element.replaceWith(document.createTextNode(element.textContent || "")); });
    all(".selected", clone).forEach(function (element) {
      element.classList.remove("selected");
    });
    return clone.innerHTML;
  }

  function pagesForVersionSnapshot(documentId, fallbackVersionId) {
    if (documentId === state.activeId && pagesRoot()) {
      return all(".bid-page-content", pagesRoot()).map(cleanDocumentClone);
    }
    const stored = storedPageHtml(documentId);
    if (stored) return stored.slice();
    const snapshot = fallbackVersionId && versionApi.loadSnapshot(project, fallbackVersionId, documentId);
    if (snapshot) return snapshot;
    return (data[documentId].pages || []).map(function (page) { return page.html; });
  }

  function versionCheckLabel(version) {
    const check = version.check || {};
    if (check.status === "passed") return "智能检查：第 " + (check.batch || 1) + " 次检查通过 · " + (check.score || 98) + " 分";
    if (check.status === "checking") return "智能检查：第 " + (check.batch || 1) + " 次检查中";
    if (check.status === "result") return "智能检查：第 " + (check.batch || 1) + " 次检查完成 · 待整改";
    return "智能检查：未提交";
  }

  function versionReviewLabel(version) {
    const review = version.review || {};
    if (review.status === "approved") return "人工审核：已通过";
    if (review.status === "pending") return "人工审核：审核中";
    if (review.status === "returned") return "人工审核：已退回";
    return "人工审核：未提交";
  }

  function renderBidVersionContext() {
    if (!versionApi) return;
    refreshBidVersions();
    const baseVersion = baseBidVersion();
    const label = baseVersion ? "当前版本 · " + baseVersion.number : "当前版本";
    const buttonLabel = one("#currentBidVersionText");
    if (buttonLabel) buttonLabel.textContent = label;
    const button = one("#viewBidVersions");
    if (button) button.title = state.versionDirty ? label + " · 有未保存修改" : label;
  }

  function renderBidVersionHistory() {
    if (!versionApi) return;
    refreshBidVersions();
    const list = one("#bidVersionHistoryList");
    if (!list) return;
    const baseVersion = baseBidVersion();
    one("#bidVersionHistoryCurrent").textContent = baseVersion ? baseVersion.number + (state.versionDirty ? " · 有未保存修改" : "") : "尚未建立版本";
    one("#bidVersionHistoryCount").textContent = bidVersions.length + " 个";
    list.innerHTML = bidVersions.slice().reverse().map(function (version) {
      const meta = versionApi.statusMeta(version);
      const current = baseVersion && version.id === baseVersion.id;
      const reviewEvents = versionApi.reviewHistory(version).map(function (event) {
        return '<p class="bid-version-history-meta">' + escapeHtml("第 " + event.round + " 轮 · " + event.action + " · " + (event.by || "未留存操作人") + " · " + versionApi.formatDateTime(event.at) + (event.reason ? " · " + event.reason : "")) + '</p>';
      }).join("");
      return '<article class="bid-version-history-item' + (current ? " current" : "") + '">' +
        '<header><div class="bid-version-history-title"><strong>' + escapeHtml(version.number) + '</strong><span class="status-tag ' + meta.tone + '">' + meta.label + '</span>' + (version.isDeliveryVersion ? '<span class="status-tag blue">正式交付版本</span>' : "") + '</div><span class="bid-version-history-meta">' + escapeHtml(version.createdBy) + " · " + escapeHtml(versionApi.formatDateTime(version.createdAt)) + "</span></header>" +
        "<p>" + escapeHtml(version.note || "人工保存版本") + "</p>" +
        reviewEvents +
        '<div class="bid-version-lifecycle"><span class="' + ((version.check || {}).status === "passed" ? "green" : (version.check || {}).status === "result" ? "orange" : "") + '">' + escapeHtml(versionCheckLabel(version)) + '</span><span class="' + ((version.review || {}).status === "approved" ? "green" : ["pending", "returned"].indexOf((version.review || {}).status) !== -1 ? "orange" : "") + '">' + escapeHtml(versionReviewLabel(version)) + "</span></div>" +
        '<div class="bid-version-history-actions"><button class="ghost-btn" type="button" data-version-preview="' + escapeHtml(version.id) + '" data-version-document="technical"><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></svg></span><span>预览技术标</span></button><button class="ghost-btn" type="button" data-version-preview="' + escapeHtml(version.id) + '" data-version-document="business"><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></svg></span><span>预览商务标</span></button><button class="secondary-btn" type="button" data-version-continue="' + escapeHtml(version.id) + '"' + (current ? " disabled" : "") + '><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M5 12h14M14 7l5 5-5 5"/></svg></span><span>' + (current ? "当前版本" : "编辑此版本") + "</span></button></div>" +
        "</article>";
    }).join("");
    all("[data-version-continue]", list).forEach(function (button) {
      const id = button.getAttribute("data-version-continue");
      const current = baseVersion && baseVersion.id === id;
      const reason = versionApi.editReason(project, id);
      button.disabled = Boolean(reason || current);
      button.title = reason || (current ? "当前编辑版本" : "打开此版本编辑，保存时版本号不变");
      one("span:last-child", button).textContent = current ? "当前版本" : "编辑此版本";
    });
  }

  function openSaveBidVersionModal() {
    if (versionApi && versionApi.editReason(project, state.baseVersionId)) {
      toast(versionApi.editReason(project, state.baseVersionId), "warning");
      return;
    }
    if (!versionApi) {
      saveCurrentDocument(true);
      return;
    }
    refreshBidVersions();
    one("#nextBidVersionNumber").textContent = versionApi.nextNumber(bidVersions);
    one("#bidVersionNote").value = "";
    if (window.projectPrototype) window.projectPrototype.openLayer("saveBidVersionModal");
    window.setTimeout(function () { one("#bidVersionNote").focus(); }, 80);
  }

  function saveBidVersion() {
    if (versionApi && (versionApi.editReason(project, state.baseVersionId) || versionApi.forkReason(project))) {
      toast(versionApi.editReason(project, state.baseVersionId) || versionApi.forkReason(project), "warning");
      return false;
    }
    if (!versionApi) {
      return saveCurrentDocument(true);
    }
    if (state.dirty && !saveCurrentDocument(false)) {
      toast("当前版本保存失败，无法另存为版本", "warning", one("#confirmSaveBidVersion"));
      return false;
    }
    const noteField = one("#bidVersionNote");
    const note = String(noteField ? noteField.value : "").trim() || "基于当前内容另存技术标与商务标新版本。";
    const result = versionApi.create(project, {
      createdBy: versionApi.operator(),
      basedOnVersionId: state.baseVersionId,
      note: note,
      snapshots: {
        technical: pagesForVersionSnapshot("technical"),
        business: pagesForVersionSnapshot("business")
      }
    });
    if (!result.saved) {
      toast("版本记录保存失败，请重试", "warning", one("#confirmSaveBidVersion"));
      return false;
    }
    bidVersions = result.versions;
    state.baseVersionId = result.version.id;
    state.versionDirty = false;
    state.dirty = false;
    if (state.writingGeneration && state.writingGeneration.status === "complete") {
      state.writingGeneration.requiresCurrentSave = false;
      saveWritingGenerationState();
    }
    state.quality = {
      status: "idle",
      batch: 0,
      score: 0,
      startedAt: 0,
      reviewWillComplete: false,
      issues: issueStatusPreservingIgnored("pending", state.quality && state.quality.issues),
      ignoredFrom: ignoredOriginsPreserving(state.quality && state.quality.issues, state.quality && state.quality.ignoredFrom),
      versionId: result.version.id,
      versionNumber: result.version.number
    };
    saveQualityState();
    saveProjectPatch({ stage: "标书编制", stageDetail: result.version.number + " 待智能检查", status: "ongoing", progress: 64 });
    renderReviewReturnNotice();
    renderBidVersionContext();
    renderBidVersionHistory();
    updateQualityReviewUI();
    setSaveState("saved", "已另存为 " + result.version.number);
    validateAiChatDraft(state.aiChat);
    if (window.projectPrototype) window.projectPrototype.closeLayers();
    toast(result.version.number + " 已另存并切换为当前版本", "success");
    return true;
  }

  function continueFromBidVersion(versionId) {
    if (!versionApi) return;
    const reason = versionApi.editReason(project, versionId);
    if (reason) { toast(reason, "warning"); return; }
    if (!versionApi.editReason(project, state.baseVersionId) && !saveCurrentVersion(false)) {
      toast("当前修改保存失败，请保存后再切换版本", "warning"); return;
    }
    refreshBidVersions();
    const version = versionApi.find(bidVersions, versionId);
    if (!version) return;
    versionApi.ensureSnapshots(project, data);
    saveQualityState();
    if (!versionApi.selectForEditing(project, version.id)) { toast("版本载入失败，请重试", "warning"); return; }
    window.clearTimeout(state.saveTimer);
    state.baseVersionId = version.id;
    state.versionDirty = false;
    state.dirty = false;
    refreshBidVersions();
    state.quality = defaultQualityState();
    saveQualityState();
    state.focusedIssueId = "";
    saveProjectPatch({ stage: "标书编制", stageDetail: version.number + " 编制中", status: "ongoing", progress: 64 });
    renderReviewReturnNotice();
    renderDocument();
    validateAiChatDraft(state.aiChat);
    renderBidVersionContext();
    renderBidVersionHistory();
    updateQualityReviewUI();
    setEditorQualityLocked(false);
    setSaveState("saved", "当前版本 " + version.number + " 已保存");
    if (window.projectPrototype) window.projectPrototype.closeLayers();
    toast("已打开 " + version.number + "，修改将保存至此版本", "success");
  }

  function previewBidVersion(versionId, documentId) {
    if (!versionApi) return;
    const version = versionApi.find(bidVersions, versionId);
    if (!version) return;
    const profile = documentId === "business" ? "bid-business" : "bid-technical";
    const name = documentId === "business" ? "商务标.docx" : "技术标.docx";
    if (window.BiddingFilePreview) {
      window.BiddingFilePreview.open({
        profile: profile,
        name: name,
        context: "标书编制 " + version.number + " 只读版本",
        projectId: project.id, documentId: documentId, versionId: version.id,
        page: 1
      });
    }
  }

  function saveCurrentDocument(showMessage) {
    if (state.writingGeneration?.status === "generating") return false;
    if (versionApi && versionApi.editReason(project, state.baseVersionId)) return false;
    window.clearTimeout(state.saveTimer);
    const pageContent = all(".bid-page-content", pagesRoot()).map(cleanDocumentClone);
    const saved = safeStorageSet(storagePrefix + state.activeId, JSON.stringify({ pages: pageContent, savedAt: Date.now() }));
    if (!saved) {
      setSaveState("dirty", "保存空间不足");
      return false;
    }
    state.dirty = false;
    const baseVersion = baseBidVersion();
    if (state.versionDirty) setSaveState("dirty", "工作内容已自动保存 · 当前版本待保存");
    else setSaveState("saved", baseVersion ? "当前版本 " + baseVersion.number + " 已保存" : "当前内容已保存");
    if (showMessage) toast(currentDocument().name + "当前内容已保存");
    return true;
  }

  function finishCurrentVersionSave(currentVersion) {
    state.baseVersionId = currentVersion.id;
    state.dirty = false;
    state.versionDirty = false;
    if (state.writingGeneration && state.writingGeneration.status === "complete") {
      state.writingGeneration.requiresCurrentSave = false;
      saveWritingGenerationState();
    }
    refreshBidVersions();
    renderBidVersionContext();
    renderBidVersionHistory();
    setSaveState("saved", "当前版本 " + currentVersion.number + " 已保存");
    updateQualityReviewUI();
  }

  function saveCurrentVersion(showNotification, revision) {
    if (state.writingGeneration?.status === "generating" || state.quality?.status === "reviewing") return null;
    const lockReason = versionApi && versionApi.editReason(project, state.baseVersionId);
    if (lockReason) { if (showNotification) toast(lockReason, "warning"); return null; }
    const currentVersion = baseBidVersion() || latestBidVersion();
    if (revision) {
      if (!currentVersion) return null;
      const snapshots = {
        technical: state.activeId === "technical" ? revision.pages : pagesForVersionSnapshot("technical", currentVersion.id),
        business: state.activeId === "business" ? revision.pages : pagesForVersionSnapshot("business", currentVersion.id)
      };
      const passedCheck = state.quality && state.quality.status === "complete";
      if (!versionApi.saveEditorRevision(project, currentVersion.id, state.activeId,
        storagePrefix + state.activeId, snapshots, passedCheck)) return null;
      window.clearTimeout(state.saveTimer);
      revision.apply();
      invalidatePassedQualityOnEdit(true);
      updateWordCount();
      finishCurrentVersionSave(currentVersion);
      return baseBidVersion() || currentVersion;
    }
    let saved = saveCurrentDocument(false);
    if (!versionApi || !currentVersion) saved = false;
    if (saved) {
      const snapshotStored = {
        technical: versionApi.saveSnapshot(project, currentVersion.id, "technical", pagesForVersionSnapshot("technical")),
        business: versionApi.saveSnapshot(project, currentVersion.id, "business", pagesForVersionSnapshot("business"))
      };
      saved = snapshotStored.technical && snapshotStored.business;
      if (saved) {
        const documents = currentVersion.documents || {};
        versionApi.update(project, currentVersion.id, {
          updatedAt: Date.now(),
          documents: {
            technical: Object.assign({}, documents.technical || {}, { snapshotStored: true }),
            business: Object.assign({}, documents.business || {}, { snapshotStored: true })
          }
        });
        versionApi.setDraftBase(project, currentVersion.id);
        finishCurrentVersionSave(currentVersion);
      } else {
        setSaveState("dirty", "当前版本保存失败");
      }
    }
    if (showNotification) {
      if (window.showTransientToast) window.showTransientToast(saved ? "保存成功" : "保存失败", saved ? "success" : "error");
      else toast(saved ? "当前版本保存成功" : "当前版本保存失败", saved ? "success" : "warning");
    }
    return saved ? (baseBidVersion() || currentVersion) : null;
  }

  function setSaveState(type, label) {
    const element = one("#bidSaveState");
    if (!element) return;
    element.className = "bid-save-state" + (type === "saved" ? "" : " " + type);
    element.innerHTML = type === "saved"
      ? '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>' + label
      : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4M12 16h.01"/></svg>' + label;
  }

  function invalidatePassedQualityOnEdit(versionAlreadySaved) {
    if (!state.quality || state.quality.status !== "complete") return;
    state.quality.status = "result";
    state.quality.score = 0;
    state.quality.reviewWillComplete = false;
    qualityIssues.forEach(function (issue) {
      if (state.quality.issues[issue.id] !== "ignored") state.quality.issues[issue.id] = "done";
    });
    saveQualityState();
    const version = baseBidVersion();
    if (versionApi && version && versionAlreadySaved !== true) {
      versionApi.update(project, version.id, {
        check: Object.assign({}, version.check || {}, {
          status: "result",
          score: 0,
          updatedAt: Date.now()
        })
      });
      refreshBidVersions();
      renderBidVersionContext();
      renderBidVersionHistory();
    }
    saveProjectPatch({ stage: "标书编制", stageDetail: "当前版本已修改，待重新智能检查", progress: 88 });
    window.requestAnimationFrame(updateQualityReviewUI);
  }

  // 归档可能早于自动保存计时器，先保留本轮正文草稿。
  window.projectPrototype.saveBeforeArchive = function () {
    return !state.dirty || saveCurrentDocument(false);
  };

  function markDirty() {
    if (versionApi && versionApi.editReason(project, state.baseVersionId)) return;
    state.dirty = true;
    state.versionDirty = true;
    invalidatePassedQualityOnEdit();
    setSaveState("dirty", "有未保存修改");
    updateWordCount();
    window.clearTimeout(state.saveTimer);
    state.saveTimer = window.setTimeout(function () {
      setSaveState("saving", "正在保存");
      window.setTimeout(function () { saveCurrentDocument(false); }, 260);
    }, 1600);
  }

  function issuesForOutlineItem(documentId, item, nextItem) {
    const nextPage = nextItem ? Number(nextItem.page) : Infinity;
    return qualityIssues.filter(function (issue) {
      if (issue.documentId !== documentId) return false;
      if (Number(issue.page) < Number(item.page)) return false;
      if (Number(issue.page) > nextPage) return false;
      if (Number(issue.page) === nextPage && nextItem) return false;
      return true;
    });
  }

  function outlineIssueMeta(issues) {
    if (!issues.length) return null;
    const statuses = issues.map(issueStatus);
    if (statuses.every(function (value) { return value === "passed"; })) return { className: "quality-passed", label: "已通过" };
    if (statuses.some(function (value) { return value === "pending"; })) {
      const hasConfirm = issues.some(function (issue) { return issueStatus(issue) === "pending" && issue.type === "confirm"; });
      return { className: hasConfirm ? "quality-confirm" : "quality-supplement", label: "待处理 " + statuses.filter(function (value) { return value === "pending"; }).length };
    }
    const recheck = statuses.filter(function (value) { return value === "done"; }).length;
    if (recheck) return { className: "quality-recheck", label: "待复检 " + recheck };
    const ignored = statuses.filter(function (value) { return value === "ignored"; }).length;
    if (ignored) return { className: "quality-ignored", label: "已忽略 " + ignored };
    return null;
  }

  function renderOutline() {
    const doc = currentDocument();
    one("#bidOutlineList").innerHTML = doc.outline.map(function (item, index) {
      const issues = issuesForOutlineItem(doc.id, item, doc.outline[index + 1]);
      const issueMeta = outlineIssueMeta(issues);
      const issueIds = issues.map(function (issue) { return issue.id; }).join(",");
      return '<button class="bid-outline-item level-' + (item.level || 1) + (issueMeta ? " has-quality " + issueMeta.className : "") + (index === 0 ? " active" : "") + '" type="button" data-page="' + item.page + '"' + (issueIds ? ' data-quality-issues="' + issueIds + '"' : "") + '><i></i><span>' + escapeHtml(item.title) + "</span>" + (issueMeta ? "<em>" + issueMeta.label + "</em>" : "") + "<small>P" + item.page + "</small></button>";
    }).join("");
  }

  function renderDocument() {
    dismissAiSelection();
    const doc = currentDocument();
    const stored = storedPageHtml(state.activeId);
    pagesRoot().innerHTML = doc.pages.map(function (page, index) {
      const html = stored && stored[index] != null ? stored[index] : page.html;
      return pageMarkup(page, pageHtmlForRender(doc.id, page, html));
    }).join("");
    pagesRoot().setAttribute("aria-label", doc.name + " Word 编辑区");
    one("#currentPageStatus").textContent = "第 1 / " + doc.pageCount + " 页";
    state.activePage = 1;
    state.caretRange = null;
    state.dirty = false;
    const baseVersion = baseBidVersion();
    if (state.versionDirty) setSaveState("dirty", "工作内容已自动保存 · 当前版本待保存");
    else setSaveState("saved", baseVersion ? "当前版本 " + baseVersion.number + " 已保存" : "当前内容已保存");
    decorateFigures();
    decorateQualityContent();
    applyZoom();
    updateWordCount();
    one("#bidAiSubtitle").textContent = doc.fileName || doc.name;
    one("#bidDocumentCanvas").scrollTop = 0;
  }

  function switchDocument(documentId) {
    if (!data[documentId] || documentId === state.activeId) return;
    if (state.dirty) saveCurrentDocument(false);
    const previousChats = state.aiChatsByDocument.get(state.activeId);
    if (previousChats) previousChats.pages = pagesForVersionSnapshot(state.activeId);
    state.activeId = documentId;
    all(".bid-document-tab").forEach(function (button) {
      const active = button.getAttribute("data-document-id") === documentId;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    renderOutline();
    renderDocument();
    if (state.quality && state.quality.status === "reviewing") setEditorQualityLocked(true);
    if (state.aiChat) ensureAiChat(one("#bidAiPanel").classList.contains("open"));
  }

  function updateWordCount() {
    const clone = pagesRoot().cloneNode(true);
    all(".bid-page-number, .doc-image-tools", clone).forEach(function (element) { element.remove(); });
    const count = (clone.innerText || clone.textContent || "").replace(/\s+/g, "").length;
    one("#currentWordCount").textContent = count.toLocaleString("zh-CN") + " 字";
  }

  function scrollToPage(pageNumber) {
    const page = one("#bid-page-" + state.activeId + "-" + pageNumber);
    if (!page) return;
    const canvas = one("#bidDocumentCanvas");
    const canvasRect = canvas.getBoundingClientRect();
    const pageRect = page.getBoundingClientRect();
    const top = canvas.scrollTop + pageRect.top - canvasRect.top - 10;
    canvas.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    setActivePage(pageNumber);
  }

  function setActivePage(pageNumber) {
    const doc = currentDocument();
    const nextPage = Math.max(1, Math.min(doc.pageCount, Number(pageNumber) || 1));
    state.activePage = nextPage;
    one("#currentPageStatus").textContent = "第 " + nextPage + " / " + doc.pageCount + " 页";
    let activeOutline = null;
    all(".bid-outline-item").forEach(function (button) {
      if (Number(button.getAttribute("data-page")) <= nextPage) activeOutline = button;
      button.classList.remove("active");
    });
    if (activeOutline) activeOutline.classList.add("active");
  }

  function updateActivePageFromScroll() {
    const canvas = one("#bidDocumentCanvas");
    const canvasTop = canvas.getBoundingClientRect().top + 110;
    let closest = 1;
    let distance = Infinity;
    all(".bid-doc-page", pagesRoot()).forEach(function (page) {
      const value = Math.abs(page.getBoundingClientRect().top - canvasTop);
      if (value < distance) {
        distance = value;
        closest = Number(page.getAttribute("data-page-number"));
      }
    });
    setActivePage(closest);
  }

  function applyZoom() {
    pagesRoot().style.zoom = String(state.zoom / 100);
    one("#zoomRange").value = String(state.zoom);
    one("#zoomValue").textContent = state.zoom + "%";
    one("#zoomOut").disabled = state.zoom <= 60;
    one("#zoomIn").disabled = state.zoom >= 160;
    window.setTimeout(positionFocusedQualityComment, 20);
  }

  function setZoom(value) {
    state.zoom = Math.max(60, Math.min(160, Number(value) || 100));
    applyZoom();
    window.setTimeout(updateActivePageFromScroll, 20);
  }

  function setQualityMetric(id, value, hint) {
    const element = one(id);
    if (!element) return;
    element.textContent = value;
    const small = element.nextElementSibling;
    if (small && hint) small.textContent = hint;
  }

  function qualityTypeLabel(issue) {
    return issue.type === "supplement" ? "人工补充" : "人工确认";
  }

  function qualityStatusLabel(issue) {
    const value = issueStatus(issue);
    if (value === "done") return "待复检";
    if (value === "passed") return "已通过";
    if (value === "ignored") return "已忽略";
    return qualityTypeLabel(issue);
  }

  function removeQualityMarkAttributes(element) {
    element.classList.remove("quality-content-mark", "quality-supplement-mark", "quality-confirm-mark", "quality-recheck-mark", "quality-active-mark", "quality-edit-slot");
    element.removeAttribute("data-quality-issue-id");
    element.removeAttribute("data-quality-primary");
    element.removeAttribute("data-quality-generated");
    element.removeAttribute("data-placeholder");
  }

  function clearQualityContentDecorations() {
    const root = pagesRoot();
    if (!root) return;
    all(".quality-edit-slot", root).forEach(function (slot) {
      const shouldRemove = slot.getAttribute("data-quality-generated") === "true" && !(slot.textContent || "").trim();
      if (shouldRemove) slot.remove();
      else removeQualityMarkAttributes(slot);
    });
    all("[data-quality-issue-id]", root).forEach(removeQualityMarkAttributes);
  }

  function qualityMarkTone(issue) {
    if (issueStatus(issue) === "done") return "quality-recheck-mark";
    return issue.type === "supplement" ? "quality-supplement-mark" : "quality-confirm-mark";
  }

  function registerQualityContent(issue, targets) {
    const elements = targets.filter(Boolean);
    if (!elements.length || ["passed", "ignored"].indexOf(issueStatus(issue)) !== -1) return;
    const tone = qualityMarkTone(issue);
    elements.forEach(function (element, index) {
      element.classList.add("quality-content-mark", tone);
      element.setAttribute("data-quality-issue-id", issue.id);
      if (index === 0) element.setAttribute("data-quality-primary", "true");
    });
  }

  function createQualityEditSlot(anchor, position, placeholder) {
    const slot = document.createElement("p");
    slot.className = "quality-edit-slot";
    slot.setAttribute("data-quality-generated", "true");
    slot.setAttribute("data-placeholder", placeholder);
    anchor.insertAdjacentElement(position, slot);
    return slot;
  }

  function decorateQualityContent() {
    clearQualityContentDecorations();
    if (!state.quality || state.quality.status !== "result") return;

    qualityIssues.filter(function (issue) { return issue.documentId === state.activeId && ["passed", "ignored"].indexOf(issueStatus(issue)) === -1; }).forEach(function (issue) {
      const page = one("#bid-page-" + issue.documentId + "-" + issue.page);
      if (!page) return;

      if (project.workspaceProfile) { const slot = one(".project-review-slot", page) || one("p", page); if (slot) registerQualityContent(issue, [slot]); return; }

      if (issue.id === "Q-T-001") {
        const table = one(".doc-table", page);
        if (table) registerQualityContent(issue, [table]);
        return;
      }

      if (issue.id === "Q-T-002") {
        const row = all("tr", page).find(function (element) {
          const firstCell = one("td", element);
          return firstCell && (firstCell.textContent || "").indexOf("远程响应") !== -1;
        });
        if (row) registerQualityContent(issue, [row]);
        return;
      }

      if (issue.id === "Q-B-002") {
        const tables = all(".quote-table", page);
        const cells = [];
        tables.forEach(function (table) {
          all("tbody tr", table).forEach(function (row) {
            cells.push.apply(cells, all("td", row).slice(4, 7));
          });
        });
        if (cells.length) registerQualityContent(issue, cells);
        return;
      }

      if (issue.id === "Q-B-001") {
        const heading = all("h3", page).find(function (element) { return (element.textContent || "").trim() === "3.业绩证明"; });
        if (!heading) return;
        let slot = heading.nextElementSibling;
        if (!slot || /^(H[1-6]|FIGURE|TABLE)$/.test(slot.tagName)) {
          slot = createQualityEditSlot(heading, "afterend", "请在此处补充业绩清单、合同页码及证明材料索引");
        } else {
          slot.classList.add("quality-edit-slot");
          slot.setAttribute("data-placeholder", "请在此处补充业绩清单、合同页码及证明材料索引");
        }
        registerQualityContent(issue, [slot]);
        return;
      }

      if (issue.id === "Q-B-003") {
        const figure = one(".doc-figure", page);
        if (!figure) return;
        let slot = figure.previousElementSibling;
        if (!slot || slot.tagName !== "P") {
          slot = createQualityEditSlot(figure, "beforebegin", "请在此处补充资质证明有效期材料或发证机构查询记录");
        } else {
          slot.classList.add("quality-edit-slot");
          slot.setAttribute("data-placeholder", "请在此处补充资质证明有效期材料或发证机构查询记录");
        }
        registerQualityContent(issue, [slot]);
      }
    });
  }

  function qualityCommentTone(issue) {
    const status = issueStatus(issue);
    if (status === "done") return "recheck";
    if (status === "ignored") return "ignored";
    return issue.type === "supplement" ? "supplement" : "confirm";
  }

  function hideQualityComment(clearFocus) {
    const rail = one("#qualityCommentRail");
    const workspace = one("#bidDocumentWorkspace");
    const connector = one("#qualityCommentConnector");
    if (rail) rail.classList.add("hidden");
    if (workspace) workspace.classList.remove("has-quality-comment");
    if (connector) connector.classList.add("hidden");
    all(".quality-active-mark", pagesRoot()).forEach(function (element) { element.classList.remove("quality-active-mark"); });
    if (clearFocus) state.focusedIssueId = "";
    syncQualityToolbarNavigation();
  }

  function showQualityComment(issue) {
    const status = issueStatus(issue);
    const rail = one("#qualityCommentRail");
    const workspace = one("#bidDocumentWorkspace");
    const card = one("#qualityCommentCard");
    one("#qualityCommentConnector").classList.add("hidden");
    rail.classList.remove("hidden");
    workspace.classList.add("has-quality-comment");
    card.setAttribute("data-tone", qualityCommentTone(issue));
    one("#qualityFocusType").textContent = qualityStatusLabel(issue);
    one("#qualityFocusTitle").textContent = issue.title;
    one("#qualityFocusTitle").setAttribute("aria-label", "定位到正文：" + issue.title);
    one("#qualityCommentLocation").textContent = issue.location;
    one("#qualityFocusDescription").textContent = status === "ignored"
      ? issue.description + " 此项已忽略，本项目后续智能检查不再检查。"
      : issue.description + " " + issue.advice;
    const ignore = one("#ignoreQualityIssue");
    const canToggleIgnore = ["pending", "done", "ignored"].indexOf(status) !== -1;
    ignore.classList.toggle("hidden", !canToggleIgnore);
    ignore.disabled = !canToggleIgnore;
    ignore.setAttribute("data-ignore-action", status === "ignored" ? "restore" : "ignore");
    one(".btn-icon", ignore).innerHTML = status === "ignored"
      ? '<svg viewBox="0 0 24 24"><path d="M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M4 4l16 16M10.6 10.7a2 2 0 0 0 2.7 2.7"/><path d="M9.9 4.3A10.7 10.7 0 0 1 21 12a12.5 12.5 0 0 1-3.1 4.2M6.6 6.7A12.5 12.5 0 0 0 3 12a10.8 10.8 0 0 0 9 6 10.7 10.7 0 0 0 2.8-.4"/></svg>';
    one("span:last-child", ignore).textContent = status === "ignored" ? "取消忽略" : "忽略";
    const complete = one("#completeQualityIssue");
    complete.classList.toggle("hidden", status === "ignored");
    complete.disabled = status !== "pending";
    one("span:last-child", complete).textContent = status === "done" ? "等待复检" : status === "passed" ? "已通过" : status === "ignored" ? "已忽略" : issue.type === "supplement" ? "标记已补充" : "确认无误";
    updateQualityIssueNavigation(issue);
  }

  function positionQualityComment(issue, target) {
    const rail = one("#qualityCommentRail");
    if (!rail || rail.classList.contains("hidden")) return;
    const element = target || one('[data-quality-issue-id="' + issue.id + '"][data-quality-primary="true"]', pagesRoot());
    if (!element) return;
    const card = one("#qualityCommentCard");
    const railRect = rail.getBoundingClientRect();
    const targetRect = element.getBoundingClientRect();
    const top = Math.max(12, targetRect.top - railRect.top + Math.min(targetRect.height / 2, 42) - 29);
    card.style.top = Math.round(top) + "px";
    const workspace = one("#bidDocumentWorkspace");
    const workspaceRect = workspace.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const targets = all('[data-quality-issue-id="' + issue.id + '"]', pagesRoot());
    const targetRects = (targets.length ? targets : [element]).map(function (item) { return item.getBoundingClientRect(); });
    const startX = Math.max.apply(null, targetRects.map(function (rect) { return rect.right; })) - workspaceRect.left;
    const startY = targetRect.top + Math.min(targetRect.height / 2, 42) - workspaceRect.top;
    const endX = cardRect.left - workspaceRect.left;
    const endY = cardRect.top + 29 - workspaceRect.top;
    const padding = 2;
    const left = Math.min(startX, endX) - padding;
    const connectorTop = Math.min(startY, endY) - padding;
    const width = Math.max(4, Math.abs(endX - startX) + padding * 2);
    const height = Math.max(4, Math.abs(endY - startY) + padding * 2);
    const connector = one("#qualityCommentConnector");
    const path = one("#qualityCommentConnectorPath");
    connector.style.left = Math.round(left) + "px";
    connector.style.top = Math.round(connectorTop) + "px";
    connector.style.width = Math.round(width) + "px";
    connector.style.height = Math.round(height) + "px";
    connector.setAttribute("viewBox", "0 0 " + width + " " + height);
    connector.setAttribute("data-tone", qualityCommentTone(issue));
    const startLocalX = startX - left;
    const startLocalY = startY - connectorTop;
    const endLocalX = endX - left;
    const endLocalY = endY - connectorTop;
    const available = Math.max(0, endLocalX - startLocalX);
    const firstBendX = startLocalX + Math.min(36, available * .35);
    const secondBendX = Math.max(firstBendX, endLocalX - 18);
    path.setAttribute("d", "M " + startLocalX + " " + startLocalY + " L " + firstBendX + " " + startLocalY + " L " + secondBendX + " " + endLocalY + " L " + endLocalX + " " + endLocalY);
    connector.classList.remove("hidden");
  }

  function positionFocusedQualityComment() {
    const issue = issueById(state.focusedIssueId);
    if (!issue || issue.documentId !== state.activeId) return;
    positionQualityComment(issue);
  }

  function scrollToQualityContent(issue) {
    const page = one("#bid-page-" + issue.documentId + "-" + issue.page);
    if (!page) return;
    const ignored = issueStatus(issue) === "ignored";
    all(".quality-active-mark", pagesRoot()).forEach(function (element) { element.classList.remove("quality-active-mark"); });
    const target = one('[data-quality-issue-id="' + issue.id + '"][data-quality-primary="true"]', page) || page;
    if (!ignored) target.classList.add("quality-active-mark");
    positionQualityComment(issue, target);
    if (ignored) one("#qualityCommentConnector").classList.add("hidden");
    const canvas = one("#bidDocumentCanvas");
    const canvasRect = canvas.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = canvas.scrollTop + targetRect.top - canvasRect.top - 72;
    canvas.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    setActivePage(issue.page);
  }

  function qualityNavigationIssues() {
    if (!state.quality || state.quality.status !== "result") return [];
    return qualityIssues.filter(function (issue) { return ["pending", "done"].indexOf(issueStatus(issue)) !== -1; });
  }

  function updateQualityIssueNavigation(issue) {
    const issues = qualityNavigationIssues();
    const index = issues.findIndex(function (item) { return item.id === issue.id; });
    if (index < 0) {
      one("#qualityIssueNavigation").classList.add("hidden");
      return;
    }
    one("#qualityIssueNavigation").classList.remove("hidden");
    one("#qualityToolbarProgress").textContent = index + 1 + " / " + issues.length;
    const previous = one("#previousQualityIssue");
    const next = one("#nextQualityIssue");
    previous.disabled = index <= 0;
    next.disabled = index >= issues.length - 1;
    previous.title = previous.disabled ? "已经是第一条问题" : "切换到上一条问题";
    next.title = next.disabled ? "已经是最后一条问题" : "切换到下一条问题";
  }

  function syncQualityToolbarNavigation() {
    const issues = qualityNavigationIssues();
    const navigation = one("#qualityIssueNavigation");
    navigation.classList.toggle("hidden", !issues.length);
    if (!issues.length) return;
    const current = issueById(state.focusedIssueId);
    const index = current ? issues.findIndex(function (issue) { return issue.id === current.id; }) : -1;
    if (index >= 0) {
      updateQualityIssueNavigation(current);
      return;
    }
    one("#qualityToolbarProgress").textContent = "共 " + issues.length + " 条";
    const previous = one("#previousQualityIssue");
    const next = one("#nextQualityIssue");
    previous.disabled = true;
    next.disabled = false;
    previous.title = "请先定位第一条问题";
    next.title = "定位第一条问题";
  }

  function moveFocusedQualityIssue(offset) {
    const issues = qualityNavigationIssues();
    const index = issues.findIndex(function (issue) { return issue.id === state.focusedIssueId; });
    const target = issues[index + offset];
    if (target) focusQualityIssue(target.id);
  }

  function renderQualityCategories(mode) {
    const container = one("#qualityCategorySummary");
    if (!container) return;
    if (mode === "idle") {
      container.innerHTML = '<div><span>资格与否决项</span><strong>待检查</strong></div><div><span>评分与响应覆盖</span><strong>待检查</strong></div><div><span>一致性与格式</span><strong>待检查</strong></div>';
      return;
    }
    if (mode === "reviewing") {
      container.innerHTML = '<div><span>资格与否决项</span><strong>检查中</strong></div><div><span>评分与响应覆盖</span><strong>排队中</strong></div><div><span>一致性与格式</span><strong>排队中</strong></div>';
      return;
    }
    const complete = mode === "complete";
    const completedLabel = complete && (qualityCounts().ignored || 0) ? "完成" : "通过";
    container.innerHTML = '<div><span>资格与否决项</span><strong>100 · 通过</strong></div><div><span>评分与响应覆盖</span><strong>' + (complete ? "98 · " + completedLabel : "84 · 待完善") + '</strong></div><div><span>一致性与格式</span><strong>' + (complete ? "96 · " + completedLabel : "76 · 待确认") + '</strong></div>';
  }

  function renderQualityIssueList(mode) {
    const list = one("#qualityIssueList");
    const passed = one("#qualityAllPassed");
    if (!list || !passed) return;
    passed.classList.toggle("hidden", mode !== "complete");
    if (mode === "idle" || mode === "reviewing") {
      list.innerHTML = '<div class="quality-empty"><strong>' + (mode === "idle" ? "尚未生成检查结果" : "正在执行检查并归并问题") + '</strong><span>' + (mode === "idle" ? "提交智能检查后，问题将关联到技术标、商务标的具体目录。" : "检查结束后，将在这里展示需要人工补充或确认的事项。") + '</span></div>';
      return;
    }
    const ignoredCount = qualityCounts().ignored || 0;
    if (mode === "complete") {
      one("#qualityAllPassedTitle").textContent = ignoredCount ? "智能检查已完成，含 " + ignoredCount + " 项已忽略" : "全部智能检查问题已通过复检";
      one("#qualityAllPassedDescription").textContent = ignoredCount ? "其余检查项已通过，当前版本可以提交人工质量审核。" : "当前版本已通过智能检查，可以提交人工质量审核。";
    }
    const visibleIssues = mode === "complete"
      ? qualityIssues.filter(function (issue) { return issueStatus(issue) === "ignored"; })
      : qualityIssues;
    list.innerHTML = visibleIssues.map(function (issue) {
      const status = issueStatus(issue);
      const tone = status === "done" ? "recheck" : status === "passed" ? "passed" : status === "ignored" ? "ignored" : issue.type;
      const actionLabel = status === "pending" ? "定位处理" : "查看位置";
      const ignoreAction = status === "ignored"
        ? '<button class="text-btn compact-btn quality-ignore-toggle restore" type="button" data-quality-unignore="' + issue.id + '"><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/></svg></span><span>取消忽略</span></button>'
        : ["pending", "done"].indexOf(status) !== -1
          ? '<button class="text-btn compact-btn quality-ignore-toggle" type="button" data-quality-ignore="' + issue.id + '"><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M4 4l16 16M10.6 10.7a2 2 0 0 0 2.7 2.7"/><path d="M9.9 4.3A10.7 10.7 0 0 1 21 12a12.5 12.5 0 0 1-3.1 4.2M6.6 6.7A12.5 12.5 0 0 0 3 12a10.8 10.8 0 0 0 9 6 10.7 10.7 0 0 0 2.8-.4"/></svg></span><span>忽略</span></button>'
          : "";
      return '<div class="quality-issue-item ' + tone + '"><i></i><div><strong>' + escapeHtml(issue.title) + '</strong><span>' + escapeHtml(issue.description) + '</span><div class="quality-issue-meta"><b>' + escapeHtml(qualityStatusLabel(issue)) + '</b><b>' + escapeHtml(issue.location) + '</b><b>' + issue.id + '</b></div></div><div class="quality-issue-actions"><button class="text-btn compact-btn" type="button" data-quality-locate="' + issue.id + '"><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M12 21s6-5.2 6-11a6 6 0 1 0-12 0c0 5.8 6 11 6 11z"/><circle cx="12" cy="10" r="2"/></svg></span><span>' + actionLabel + '</span></button>' + ignoreAction + "</div></div>";
    }).join("");
  }

  function renderQualitySteps(mode, activeStep, progress) {
    const rows = all("[data-quality-step]", one("#qualityReviewSteps"));
    rows.forEach(function (row) {
      const step = Number(row.getAttribute("data-quality-step"));
      const status = one("em", row);
      row.classList.remove("current", "completed");
      if (mode === "result" || mode === "complete" || (mode === "reviewing" && step < activeStep)) {
        row.classList.add("completed");
        status.className = "status-tag green";
        status.textContent = "已完成";
      } else if (mode === "reviewing" && step === activeStep) {
        row.classList.add("current");
        status.className = "status-tag blue";
        status.textContent = "进行中";
      } else {
        status.className = "status-tag gray";
        status.textContent = "等待中";
      }
    });
    one("#qualityReviewProgressBar").style.width = progress + "%";
    one("#qualityReviewProgressText").textContent = progress + "%";
  }

  function renderQualityTabStatus(documentId, mode, documentCounts) {
    const element = one("#" + documentId + "QualityCount");
    if (!element) return;
    const ignored = documentCounts.ignored || 0;
    if (mode === "idle") {
      element.className = "status-tag green bid-quality-count";
      element.textContent = "已载入";
      return;
    }
    if (mode === "reviewing") {
      element.className = "status-tag blue bid-quality-count";
      element.textContent = "检查中";
      return;
    }
    if (mode === "complete") {
      element.className = "status-tag " + (ignored ? "gray" : "green") + " bid-quality-count";
      element.textContent = ignored ? "含忽略 " + ignored : "已通过";
      return;
    }
    const pending = documentCounts.pending || 0;
    const recheck = documentCounts.done || 0;
    element.className = "status-tag " + (pending ? "orange" : recheck ? "blue" : "gray") + " bid-quality-count";
    element.textContent = pending ? "待处理 " + pending : recheck ? "待复检 " + recheck : "已忽略 " + ignored;
  }

  function refreshQualityNavigation() {
    renderOutline();
    setActivePage(state.activePage);
  }

  const writingGenerationStepNames = [
    "读取解析结论并建立生成基线",
    "导入并编排技术标章节",
    "汇编商务标与证明材料",
    "关联投标事项与评分点",
    "标记缺失材料与待确认承诺",
    "生成初始版本并开放编辑"
  ];

  function writingGenerationOwnsTaskCard() {
    if (!state.writingGeneration || !state.quality) return false;
    return state.writingGeneration.status !== "idle" && state.quality.status === "idle";
  }

  function taskDetailsElement(mode) {
    return one(mode === "generation" ? "#writingGenerationStatusDetails" : "#qualityReviewStatusDetails");
  }

  function setTaskMode(mode) {
    const card = one("#qualityReviewStatusCard");
    const toggle = one("#toggleQualityReviewDetails");
    if (!card || !toggle) return;
    const previousMode = card.getAttribute("data-task-mode") || "quality";
    if (previousMode !== mode) {
      const previousDetails = taskDetailsElement(previousMode);
      if (previousDetails) previousDetails.setAttribute("hidden", "");
      card.setAttribute("data-task-mode", mode);
      toggle.setAttribute("aria-expanded", "false");
      toggle.classList.remove("active");
      one("span:last-child", toggle).textContent = "展开详情";
    }
    toggle.setAttribute("aria-controls", mode === "generation" ? "writingGenerationStatusDetails" : "qualityReviewStatusDetails");
  }

  function setTaskDetailsOpen(open) {
    const card = one("#qualityReviewStatusCard");
    const toggle = one("#toggleQualityReviewDetails");
    if (!card || !toggle) return;
    const mode = card.getAttribute("data-task-mode") || "quality";
    const activeDetails = taskDetailsElement(mode);
    const inactiveDetails = taskDetailsElement(mode === "generation" ? "quality" : "generation");
    if (inactiveDetails) inactiveDetails.setAttribute("hidden", "");
    if (activeDetails) {
      if (open) activeDetails.removeAttribute("hidden");
      else activeDetails.setAttribute("hidden", "");
    }
    toggle.setAttribute("aria-expanded", String(Boolean(open)));
    toggle.classList.toggle("active", Boolean(open));
    one("span:last-child", toggle).textContent = open ? "收起详情" : "展开详情";
  }

  function setGenerationStatusTag(element, stateName) {
    if (!element) return;
    const meta = {
      waiting: { tone: "gray", label: "等待中" },
      running: { tone: "blue", label: "进行中" },
      complete: { tone: "green", label: "已完成" }
    }[stateName] || { tone: "gray", label: "等待中" };
    element.className = "status-tag " + meta.tone;
    element.textContent = meta.label;
  }

  function renderWritingGenerationSteps(activeStep, complete) {
    all("[data-generation-step]", one("#writingGenerationSteps")).forEach(function (row) {
      const step = Number(row.getAttribute("data-generation-step"));
      const status = one("em", row);
      row.classList.remove("current", "completed");
      if (complete || step < activeStep) {
        row.classList.add("completed");
        setGenerationStatusTag(status, "complete");
      } else if (step === activeStep) {
        row.classList.add("current");
        setGenerationStatusTag(status, "running");
      } else {
        setGenerationStatusTag(status, "waiting");
      }
    });
  }

  function revealWritingEditor() {
    one(".bid-editor-shell").classList.remove("hidden");
    one("#bidAiLauncher").classList.remove("hidden");
    renderOutline();
    renderDocument();
  }

  let generationFeed;
  let reviewFeed, reviewKey;
  function showGenerationFeed(step, complete, pages, total, matters, knowledge) {
    if (!generationFeed) {
      generationFeed = window.BiddingAiProcess.create(one("#generationFeed"), [
        ["我先读取《" + (project.fileName || "招标文件") + "》的解析结论，按技术标和商务标划分响应范围。", "读取投标事项与知识材料引用"],
        ["我会按技术要求安排章节，把实施计划和服务响应放到对应位置。", "编排技术标正文"],
        ["商务标需要能追溯到证明材料。我会按资格和业绩要求整理引用。", "汇编商务标与证明材料"],
        ["接下来逐条核对采购要求，记录每一项由哪个章节响应。", "关联评分点与标书章节"],
        ["人员证明缺失时，我会标为待补充。报价、偏离和关键承诺由你核实后确认。", "标记缺失材料与待确认承诺"],
        ["我会核对两份文件的目录和来源关联，再开放正文编辑。", "生成技术标和商务标初稿"]
      ]);
    }
    generationFeed.show(step - 1, ["", "", pages + " / " + total + " 页", knowledge + " / 21 份材料", matters + " / 93 条事项", "5 处待确认", "2 份文件"][step]);
    if (complete) generationFeed.finish("已生成技术标 " + data.technical.pageCount + " 页、商务标 " + data.business.pageCount + " 页。请核实 5 处待确认标记。", "warning");
  }

  function setReviewProcessVisible(open) {
    const toggle = one("#toggleReviewFeed");
    one("#qualityFeed").classList.toggle("hidden", !open);
    one("#qualityPanelTitle").textContent = open ? "AI 执行过程" : "检查结果";
    const hasIssues = state.quality.status === "result" || qualityCounts().ignored > 0;
    one("#qualityPanelHint").classList.toggle("hidden", open || !hasIssues);
    toggle.setAttribute("aria-expanded", String(open));
    one("span:last-child", toggle).textContent = open ? "查看检查结果" : "查看执行过程";
  }

  function showReviewFeed(mode, version, counts) {
    const toggle = one("#toggleReviewFeed");
    const running = mode === "reviewing";
    const finished = mode === "result" || mode === "complete";
    const justFinished = finished && toggle.classList.contains("hidden");
    toggle.classList.toggle("hidden", !finished);
    if (mode === "idle") {
      reviewKey = "";
      setReviewProcessVisible(false);
      return;
    }
    const batch = state.quality.batch;
    const key = [state.quality.versionId, version, batch].join("/");
    const newTask = reviewKey !== key;
    if (newTask) {
      reviewKey = key;
      reviewFeed = window.BiddingAiProcess.create(one("#qualityFeed"), [
        ["我会使用 " + version + " 的技术标和商务标进行第 " + batch + " 次检查，确保两份文件来自同一版本。", "锁定本次检查快照"],
        ["先核对资格证明与否决性条款，缺少依据的内容需要单独核实。", "核验资格条件与强制要求"],
        ["我会按评分点查找对应章节，检查正文是否覆盖了每项采购要求。", "核对 93 条要求与章节关联"],
        ["同一承诺可能出现在两份标书中。我会对照服务时效、报价和偏离表。", "比对技术标与商务标的表述"],
        ["接下来对照目录和正文，核对页码、表格和图片的位置。", "检查两份标书的目录和格式"],
        ["我会合并重复问题，并保留需要人工核对的正文位置。", "归并检查结果并定位章节"]
      ]);
    }
    if (newTask || running || justFinished) {
      setReviewProcessVisible(running || (!newTask && justFinished && !reviewFeed.following));
    }
    if (running) return;
    const issue = qualityIssues.find(item => issueStatus(item) === "pending");
    const next = issue ? "其中一项需要核对「" + issue.title + "」，位置在" + issue.location + "。"
      : mode === "complete" ? "可查看人工审核状态。" : "请查看各项处理情况。";
    reviewFeed.finish("已检查 248 项规则，得分 " + state.quality.score + " 分。" +
      (counts.ignored ? "已忽略 " + counts.ignored + " 项。" : "") + next, issue || counts.ignored ? "warning" : "success");
  }

  function updateWritingGenerationUI() {
    const generation = state.writingGeneration;
    if (!generation) return;
    const complete = generation.status === "complete";
    const progress = complete ? 100 : Math.max(8, Math.min(99, Number(generation.progress || 8)));
    const activeStep = complete ? 6 : Math.max(1, Math.min(6, Number(generation.activeStep || 1)));
    const normalized = Math.max(0, Math.min(1, (progress - 8) / 92));
    const totalPages = data.technical.pageCount + data.business.pageCount;
    const part = step => Math.min(1, Math.max(0, normalized * 6 - (step - 1)));
    const pages = Math.round(data.technical.pageCount * part(2) + data.business.pageCount * part(3));
    const matters = Math.round(93 * part(4));
    const knowledge = Math.round(21 * part(3));
    const card = one("#qualityReviewStatusCard");
    const icon = one("#qualityReviewStatusIcon");
    const tag = one("#qualityReviewStatusTag");
    const submit = one("#submitQualityReview");
    const manualReview = one("#submitManualReview");
    const editorStatus = one("#bidEditorQualityStatus");
    const editorStatusText = one("#bidEditorQualityStatusText");
    const editorAction = one("#bidEditorQualityAction");
    const editorActionLabel = one("span", editorAction);
    const viewVersions = one("#viewBidVersions");

    setTaskMode("generation");
    card.setAttribute("data-quality-state", complete ? "complete" : "reviewing");
    icon.innerHTML = complete
      ? '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/><circle cx="12" cy="12" r="9"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v6h-6"/></svg>';
    one("#qualityReviewStatusTitle").textContent = complete ? "投标文件生成完成" : "AI 正在生成投标文件";
    one("#qualityReviewStatusDescription").textContent = complete
      ? "技术标 " + data.technical.pageCount + " 页、商务标 " + data.business.pageCount + " 页已生成。请核实人员材料、报价、偏离及关键承诺。"
      : "当前执行第 " + activeStep + " / 6 步：" + writingGenerationStepNames[activeStep - 1] + "。";
    tag.className = "status-tag " + (complete ? "green" : "blue");
    tag.textContent = complete ? "生成完成" : "生成中 " + progress + "%";

    submit.classList.remove("hidden");
    submit.disabled = !complete;
    submit.title = complete ? "" : "投标文件生成完成后可提交智能检查";
    one("span:last-child", submit).textContent = complete ? "提交智能检查" : "投标文件生成中";
    manualReview.classList.add("hidden");
    if (viewVersions) viewVersions.disabled = !complete;

    editorStatus.setAttribute("data-quality-state", complete ? "complete" : "reviewing");
    editorStatusText.textContent = complete ? "投标文件：生成完成" : "投标文件：生成中 " + progress + "%";
    editorAction.disabled = false;
    editorActionLabel.textContent = complete ? "查看生成过程" : "查看进度";

    setQualityMetric("#writingGenerationMetricDocuments", "2", "技术标、商务标");
    setQualityMetric("#writingGenerationMetricPages", (complete ? totalPages : pages) + " / " + totalPages, complete ? "技术标 " + data.technical.pageCount + " 页 · 商务标 " + data.business.pageCount + " 页" : "正在导入并编排正文");
    setQualityMetric("#writingGenerationMetricMatters", (complete ? 93 : matters) + " / 93", complete ? "全部建立章节关联" : "关联要求和评分点");
    setQualityMetric("#writingGenerationMetricKnowledge", (complete ? 21 : knowledge) + " / 21", complete ? "全部保留来源记录" : "引用企业真实资料");
    setQualityMetric("#writingGenerationMetricPending", activeStep < 5 && !complete ? "--" : "5", "缺失材料与关键承诺");
    setQualityMetric("#writingGenerationMetricProgress", progress + "%", complete ? "初始版本已开放编辑" : "生成完成后开放编辑");
    one("#writingGenerationProcessDescription").textContent = complete
      ? "全部 6 个步骤已完成，初始版本已开放编辑"
      : "当前执行第 " + activeStep + " / 6 步：" + writingGenerationStepNames[activeStep - 1];
    one("#writingGenerationProcessTag").className = "status-tag " + (complete ? "green" : "blue");
    one("#writingGenerationProcessTag").textContent = complete ? "已完成" : "进行中";
    one("#writingGenerationProgressBar").style.width = progress + "%";
    one("#writingGenerationProgressText").textContent = progress + "%";
    showGenerationFeed(activeStep, complete, pages, totalPages, matters, knowledge);
    renderWritingGenerationSteps(activeStep, complete);
    if (complete) {
      ["technical", "business"].forEach(id => {
        const status = one("#" + id + "QualityCount");
        status.className = "status-tag green bid-quality-count";
        status.textContent = "已生成";
      });
    }
    hideQualityComment(true);
    syncQualityToolbarNavigation();
  }

  function updateQualityReviewUI() {
    if (writingGenerationOwnsTaskCard()) {
      updateWritingGenerationUI();
      return;
    }
    setTaskMode("quality");
    const quality = state.quality;
    const mode = quality.status;
    const boundVersion = qualityBidVersion();
    const versionNumber = boundVersion ? boundVersion.number : (quality.versionNumber || "未建立版本");
    const counts = qualityCounts();
    const pending = counts.pending || 0;
    const recheck = counts.done || 0;
    const ignored = counts.ignored || 0;
    const pendingSupplement = qualityIssues.filter(function (issue) { return issue.type === "supplement" && issueStatus(issue) === "pending"; }).length;
    const pendingConfirm = qualityIssues.filter(function (issue) { return issue.type === "confirm" && issueStatus(issue) === "pending"; }).length;
    const card = one("#qualityReviewStatusCard");
    const icon = one("#qualityReviewStatusIcon");
    const tag = one("#qualityReviewStatusTag");
    const submit = one("#submitQualityReview");
    const submitLabel = one("span:last-child", submit);
    const manualReview = one("#submitManualReview");
    const manualReviewLabel = one("span:last-child", manualReview);
    const manualReviewStarted = String(project.stage || "").indexOf("质量审核") !== -1 || String(project.stage || "").indexOf("交付") !== -1;
    const editorStatus = one("#bidEditorQualityStatus");
    const editorStatusText = one("#bidEditorQualityStatusText");
    const editorAction = one("#bidEditorQualityAction");
    const editorActionLabel = one("span", editorAction);
    card.setAttribute("data-quality-state", mode);
    editorStatus.setAttribute("data-quality-state", mode);
    submit.classList.toggle("hidden", mode === "complete");
    manualReview.classList.toggle("hidden", mode !== "complete");
    manualReviewLabel.textContent = manualReviewStarted ? "查看人工审核" : "提交人工审核";
    submit.disabled = mode === "reviewing" || (mode === "result" && pending > 0);
    submit.title = mode === "result" && pending > 0 ? "请先完成全部人工补充和人工确认" : "";
    editorAction.disabled = mode === "reviewing";

    if (mode === "idle") {
      icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3 4 7v5c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V7l-8-4z"/><path d="M12 8v5M12 17h.01"/></svg>';
      one("#qualityReviewStatusTitle").textContent = "当前标书尚未提交智能检查";
      one("#qualityReviewStatusDescription").textContent = "提交时系统将自动保存技术标、商务标当前内容，并以当前版本执行智能检查。";
      tag.className = "status-tag gray";
      tag.textContent = "未检查";
      submitLabel.textContent = "提交智能检查";
      editorStatusText.textContent = "智能检查：待提交";
      editorActionLabel.textContent = "提交检查";
      setQualityMetric("#qualityMetricScore", "--", "等待首次检查");
      setQualityMetric("#qualityMetricRules", "248", "待执行检查规则");
      setQualityMetric("#qualityMetricPassed", "--", "尚未生成结果");
      setQualityMetric("#qualityMetricAutoFixed", "--", "尚未生成结果");
      setQualityMetric("#qualityMetricManual", "--", "尚未生成结果");
      setQualityMetric("#qualityMetricBlocking", "--", "尚未生成结果");
      one("#qualityProcessDescription").textContent = "提交后将按 6 个步骤执行智能检查";
      one("#qualityProcessTag").className = "status-tag gray";
      one("#qualityProcessTag").textContent = "未开始";
      one("#qualityResultBatchTag").className = "status-tag gray";
      one("#qualityResultBatchTag").textContent = "等待检查";
      renderQualitySteps(mode, 0, 0);
    } else if (mode === "reviewing") {
      icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v6h-6"/></svg>';
      one("#qualityReviewStatusTitle").textContent = "第 " + quality.batch + " 次智能检查中";
      one("#qualityReviewStatusDescription").textContent = "正在建立检查任务，编辑区已锁定本次检查快照；点击展开可查看实时步骤。";
      tag.className = "status-tag blue";
      tag.textContent = "检查中 8%";
      submitLabel.textContent = "智能检查中";
      editorStatusText.textContent = "智能检查：检查中";
      editorActionLabel.textContent = "检查中";
      setQualityMetric("#qualityMetricScore", "--", "检查完成后生成");
      setQualityMetric("#qualityMetricRules", "248", "正在逐项执行");
      setQualityMetric("#qualityMetricPassed", "--", "结果归并中");
      setQualityMetric("#qualityMetricAutoFixed", "--", "结果归并中");
      setQualityMetric("#qualityMetricManual", "--", "结果归并中");
      setQualityMetric("#qualityMetricBlocking", "--", "结果归并中");
      one("#qualityProcessDescription").textContent = "检查对象 " + versionNumber + " · 第 " + quality.batch + " 次检查正在执行 6 个步骤";
      one("#qualityProcessTag").className = "status-tag blue";
      one("#qualityProcessTag").textContent = "进行中";
      one("#qualityResultBatchTag").className = "status-tag blue";
      one("#qualityResultBatchTag").textContent = "第 " + quality.batch + " 次检查";
      renderQualitySteps(mode, 1, 8);
    } else if (mode === "result") {
      const ignoredSuffix = ignored ? "，另有 " + ignored + " 项已忽略" : "";
      const manualHints = [];
      if (pending) manualHints.push("补充 " + pendingSupplement + " · 确认 " + pendingConfirm);
      if (recheck) manualHints.push("待复检 " + recheck + " 项");
      if (ignored) manualHints.push("已忽略 " + ignored + " 项");
      icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M10.3 3.8 2.7 17a2 2 0 0 0 1.8 3h15a2 2 0 0 0 1.8-3L13.7 3.8a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
      one("#qualityReviewStatusTitle").textContent = "第 " + quality.batch + " 次智能检查已完成";
      one("#qualityReviewStatusDescription").textContent = pending
        ? "248 项规则已检查，" + pending + " 项需要人工补充或确认" + ignoredSuffix + "；处理后可再次提交检查。"
        : recheck
          ? "本轮待处理事项已处理，" + recheck + " 项等待再次智能检查" + ignoredSuffix + "。"
          : ignored
            ? "本轮检查结果项已忽略 " + ignored + " 项，可再次提交智能检查确认其余规则。"
            : "本轮人工事项均已处理，可以再次提交智能检查。";
      tag.className = "status-tag " + (pending ? "orange" : recheck ? "blue" : "gray");
      tag.textContent = pending ? "待人工处理 " + pending + " 项" : recheck ? "待复检 " + recheck + " 项" : "已忽略 " + ignored + " 项";
      submitLabel.textContent = pending ? "处理后再次检查" : "再次提交智能检查";
      editorStatusText.textContent = pending ? "智能检查：待处理 " + pending + " 项" : recheck ? "智能检查：待复检 " + recheck + " 项" : "智能检查：已忽略 " + ignored + " 项";
      editorActionLabel.textContent = pending ? "查看问题" : "重新检查";
      setQualityMetric("#qualityMetricScore", String(Math.min(90, 82 + recheck * 2)), "当前检查版本");
      setQualityMetric("#qualityMetricRules", "248", ignored ? "已设置忽略 " + ignored + " 项" : "全部执行完成");
      setQualityMetric("#qualityMetricPassed", "240", "无需人工处理");
      setQualityMetric("#qualityMetricAutoFixed", "3", "已自动复核通过");
      setQualityMetric("#qualityMetricManual", String(pending), manualHints.join(" · ") || "人工事项已清零");
      setQualityMetric("#qualityMetricBlocking", "0", "暂无资格阻断问题");
      one("#qualityProcessDescription").textContent = "检查对象 " + versionNumber + " · 第 " + quality.batch + " 次检查已完成全部 6 个步骤";
      one("#qualityProcessTag").className = "status-tag green";
      one("#qualityProcessTag").textContent = "已完成";
      one("#qualityResultBatchTag").className = "status-tag " + (pending ? "orange" : "blue");
      one("#qualityResultBatchTag").textContent = "第 " + quality.batch + " 次检查";
      renderQualitySteps(mode, 6, 100);
    } else {
      const passedRules = 248 - ignored;
      icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/><circle cx="12" cy="12" r="9"/></svg>';
      one("#qualityReviewStatusTitle").textContent = ignored ? "智能检查已完成" : "智能检查全部完成";
      one("#qualityReviewStatusDescription").textContent = ignored
        ? "第 " + quality.batch + " 次检查已完成，" + passedRules + " 项规则通过、" + ignored + " 项按人工选择忽略；当前版本可以提交人工质量审核。"
        : "第 " + quality.batch + " 次检查已通过，248 项规则全部完成，当前版本可以提交人工质量审核。";
      tag.className = "status-tag green";
      tag.textContent = ignored ? "检查完成" : "全部通过";
      editorStatusText.textContent = ignored ? "智能检查：完成 · 忽略 " + ignored + " 项" : "智能检查：全部通过";
      editorActionLabel.textContent = "查看结果";
      setQualityMetric("#qualityMetricScore", String(quality.score || 98), ignored ? "含已忽略 " + ignored + " 项" : "最终检查版本");
      setQualityMetric("#qualityMetricRules", "248", ignored ? "执行 " + passedRules + " · 忽略 " + ignored : "全部执行完成");
      setQualityMetric("#qualityMetricPassed", String(passedRules), ignored ? "另有 " + ignored + " 项已忽略" : "全部复检通过");
      setQualityMetric("#qualityMetricAutoFixed", "3", "已保留修改记录");
      setQualityMetric("#qualityMetricManual", "0", ignored ? "已忽略 " + ignored + " 项，不再检查" : "人工事项已清零");
      setQualityMetric("#qualityMetricBlocking", "0", "满足交付条件");
      one("#qualityProcessDescription").textContent = ignored
        ? "检查对象 " + versionNumber + " · 第 " + quality.batch + " 次检查已完成，" + ignored + " 项按忽略策略未再检查"
        : "检查对象 " + versionNumber + " · 第 " + quality.batch + " 次检查已全部通过";
      one("#qualityProcessTag").className = "status-tag green";
      one("#qualityProcessTag").textContent = "已完成";
      one("#qualityResultBatchTag").className = "status-tag green";
      one("#qualityResultBatchTag").textContent = "第 " + quality.batch + (ignored ? " 次检查完成" : " 次检查通过");
      renderQualitySteps(mode, 6, 100);
    }

    showReviewFeed(mode, versionNumber, counts);
    renderQualityCategories(mode);
    renderQualityIssueList(mode);
    renderQualityTabStatus("technical", mode, counts.technical || {});
    renderQualityTabStatus("business", mode, counts.business || {});
    refreshQualityNavigation();
    decorateQualityContent();
    if (mode !== "result") {
      hideQualityComment(true);
    } else {
      const focused = issueById(state.focusedIssueId);
      if (focused && focused.documentId === state.activeId) showQualityComment(focused);
    }
    syncQualityToolbarNavigation();
  }

  function setEditorQualityLocked(locked, lockedLabel) {
    const versionLock = versionApi && versionApi.editReason(project, state.baseVersionId);
    locked = Boolean(locked || versionLock);
    lockedLabel = versionLock || lockedLabel;
    const shell = one(".bid-editor-shell");
    shell.classList.toggle("quality-review-locked", locked);
    pagesRoot().setAttribute("contenteditable", locked ? "false" : "true");
    all("button, select, input", one("#bidRichToolbar")).forEach(function (control) { control.disabled = locked; });
    ["#saveBidDocument", "#saveCurrentBidDocument", "#insertImageButton", "#bidAiLauncher"].forEach(function (selector) {
      const control = one(selector);
      if (control) control.disabled = locked;
    });
    if (locked) {
      dismissAiSelection();
      setSaveState("saving", versionLock || lockedLabel || "检查版本已锁定");
      for (const group of state.aiChatsByDocument.values()) {
        for (const chat of group.chats) {
          if (chat.run) completeAiRunDisplay(chat.run, true);
          expireAiDraft("当前标书已锁定，之前待确认的修改已失效。", chat);
        }
      }
      setAiPanel(false);
    } else if (!state.dirty) {
      const baseVersion = baseBidVersion();
      if (state.versionDirty) setSaveState("dirty", "工作内容已自动保存 · 当前版本待保存");
      else setSaveState("saved", baseVersion ? "当前版本 " + baseVersion.number + " 已保存" : "当前内容已保存");
    }
  }

  function finishWritingGeneration() {
    window.cancelAnimationFrame(state.writingGenerationFrame);
    if (!state.writingGeneration || state.writingGeneration.status !== "generating") return;
    state.writingGeneration.status = "complete";
    state.writingGeneration.completedAt = Date.now();
    state.writingGeneration.progress = 100;
    state.writingGeneration.activeStep = 6;
    state.writingGeneration.requiresCurrentSave = true;
    state.versionDirty = true;
    safeStorageRemove(legacyWritingGenerationStorageKey);
    saveWritingGenerationState();
    saveProjectPatch({
      stage: "标书编制",
      stageDetail: "技术标与商务标初稿已生成，待核对编制",
      progress: 64,
      status: project.status === "archived" ? "archived" : "ongoing"
    });
    revealWritingEditor();
    setEditorQualityLocked(false);
    renderBidVersionContext();
    renderBidVersionHistory();
    updateQualityReviewUI();
    if (generationFeed.following) setTaskDetailsOpen(false);
    toast("投标文件已生成，可开始核对和编辑");
  }

  function runWritingGeneration() {
    if (!state.writingGeneration || state.writingGeneration.status !== "generating") return;
    const elapsed = Date.now() - Number(state.writingGeneration.startedAt || Date.now());
    const ratio = Math.max(0, Math.min(1, elapsed / writingGenerationDuration));
    state.writingGeneration.progress = Math.round(8 + ratio * 92);
    state.writingGeneration.activeStep = Math.min(6, Math.floor(ratio * 6) + 1);
    updateWritingGenerationUI();
    if (ratio >= 1) {
      finishWritingGeneration();
      return;
    }
    state.writingGenerationFrame = window.requestAnimationFrame(runWritingGeneration);
  }

  function updateReviewProgress(progress, activeStep) {
    const stepNames = ["保存当前版本并建立检查快照", "资格条件与否决项检查", "评分点与响应覆盖检查", "技术与商务一致性检查", "目录、页码与格式检查", "结果归并与人工任务生成"];
    one("#qualityReviewStatusDescription").textContent = "当前执行第 " + activeStep + " / 6 步：" + stepNames[activeStep - 1] + "。编辑区已锁定本次检查快照。";
    one("#qualityReviewStatusTag").textContent = "检查中 " + progress + "%";
    reviewFeed.show(activeStep - 1);
    renderQualitySteps("reviewing", activeStep, progress);
  }

  function finishQualityReview() {
    window.cancelAnimationFrame(state.qualityFrame);
    const quality = state.quality;
    const counts = qualityCounts();
    const ignored = counts.ignored || 0;
    if (quality.reviewWillComplete) {
      quality.status = "complete";
      quality.score = 98;
      qualityIssues.forEach(function (issue) {
        if (quality.issues[issue.id] !== "ignored") quality.issues[issue.id] = "passed";
      });
      saveProjectPatch({ stage: "标书编制", stageDetail: ignored ? "智能检查完成，含已忽略 " + ignored + " 项，待提交人工审核" : "智能检查通过，待提交人工审核", progress: 90 });
      toast(ignored ? "第 " + quality.batch + " 次智能检查完成，已保留 " + ignored + " 项忽略设置" : "第 " + quality.batch + " 次智能检查完成，全部问题已通过复检");
    } else {
      quality.status = "result";
      quality.score = 82;
      qualityIssues.forEach(function (issue) {
        if (quality.issues[issue.id] !== "ignored") quality.issues[issue.id] = "pending";
      });
      saveProjectPatch({ stage: "标书编制", stageDetail: "智能检查待人工补充与确认", progress: 88 });
    }
    quality.startedAt = 0;
    quality.reviewWillComplete = false;
    if (versionApi && quality.versionId) {
      const version = versionApi.find(bidVersions, quality.versionId);
      if (version) {
        versionApi.update(project, version.id, {
          check: Object.assign({}, version.check || {}, {
            status: quality.status === "complete" ? "passed" : "result",
            batch: quality.batch,
            score: quality.score,
            ignoredCount: ignored,
            updatedAt: Date.now()
          })
        });
        refreshBidVersions();
        renderBidVersionContext();
        renderBidVersionHistory();
      }
    }
    saveQualityState();
    setEditorQualityLocked(false);
    updateQualityReviewUI();
  }

  function runQualityReview() {
    if (state.quality.status !== "reviewing") return;
    const elapsed = Date.now() - Number(state.quality.startedAt || Date.now());
    const ratio = Math.max(0, Math.min(1, elapsed / qualityReviewDuration));
    const progress = Math.round(8 + ratio * 92);
    const activeStep = Math.min(6, Math.floor(ratio * 6) + 1);
    updateReviewProgress(progress, activeStep);
    if (ratio >= 1) {
      finishQualityReview();
      return;
    }
    state.qualityFrame = window.requestAnimationFrame(runQualityReview);
  }

  function startQualityReview() {
    if (versionApi && versionApi.editReason(project, state.baseVersionId)) { toast(versionApi.editReason(project, state.baseVersionId), "warning"); return; }
    const counts = qualityCounts();
    const isRecheck = state.quality.status === "result";
    const version = baseBidVersion() || latestBidVersion();
    if (version) {
      state.quality.versionId = version.id;
      state.quality.versionNumber = version.number;
    }
    hideQualityComment(true);
    state.quality.status = "reviewing";
    state.quality.batch = isRecheck ? state.quality.batch + 1 : 1;
    state.quality.startedAt = Date.now();
    reviewKey = "";
    state.quality.reviewWillComplete = isRecheck && counts.pending === 0;
    if (versionApi && version) {
      versionApi.update(project, version.id, {
        check: Object.assign({}, version.check || {}, {
          status: "checking",
          batch: state.quality.batch,
          score: 0,
          updatedAt: Date.now()
        })
      });
      refreshBidVersions();
      renderBidVersionContext();
      renderBidVersionHistory();
    }
    saveQualityState();
    saveProjectPatch({ stage: "标书编制", stageDetail: "第 " + state.quality.batch + " 次智能检查中", progress: 88 });
    setEditorQualityLocked(true);
    updateQualityReviewUI();
    setTaskDetailsOpen(true);
    one("#qualityReviewStatusCard").scrollIntoView({ behavior: "smooth", block: "start" });
    state.qualityFrame = window.requestAnimationFrame(runQualityReview);
  }

  function openQualityDetails() {
    if (state.quality.status !== "reviewing") setReviewProcessVisible(false);
    const details = one("#qualityReviewStatusDetails");
    const toggle = one("#toggleQualityReviewDetails");
    details.removeAttribute("hidden");
    toggle.setAttribute("aria-expanded", "true");
    toggle.classList.add("active");
    one("span:last-child", toggle).textContent = "收起详情";
  }

  function focusQualityIssue(issueId, revealEditor) {
    const issue = issueById(issueId);
    if (!issue) return;
    state.focusedIssueId = issue.id;
    if (state.activeId !== issue.documentId) switchDocument(issue.documentId);
    showQualityComment(issue);
    window.setTimeout(function () {
      scrollToQualityContent(issue);
    }, revealEditor ? 280 : 60);
    if (revealEditor) {
      one(".bid-editor-shell").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function completeFocusedQualityIssue() {
    const issue = issueById(state.focusedIssueId);
    if (!issue || issueStatus(issue) !== "pending") return;
    state.quality.issues[issue.id] = "done";
    saveQualityState();
    updateQualityReviewUI();
    focusQualityIssue(issue.id);
    toast(issue.type === "supplement" ? "已标记为人工补充完成，等待再次智能检查" : "已完成人工确认，等待再次智能检查");
  }

  function captureQualityViewState() {
    const canvas = one("#bidDocumentCanvas");
    return {
      activeId: state.activeId,
      activePage: state.activePage,
      focusedIssueId: state.focusedIssueId,
      canvasTop: canvas ? canvas.scrollTop : 0,
      canvasLeft: canvas ? canvas.scrollLeft : 0,
      windowTop: window.scrollY,
      windowLeft: window.scrollX
    };
  }

  function restoreQualityViewState(viewState) {
    const canvas = one("#bidDocumentCanvas");
    const restore = function () {
      state.activeId = viewState.activeId;
      state.activePage = viewState.activePage;
      state.focusedIssueId = viewState.focusedIssueId;
      setActivePage(viewState.activePage);
      if (canvas) {
        canvas.scrollTop = viewState.canvasTop;
        canvas.scrollLeft = viewState.canvasLeft;
      }
      window.scrollTo(viewState.windowLeft, viewState.windowTop);
    };
    restore();
    window.requestAnimationFrame(restore);
  }

  function openIgnoreQualityIssue(issueId) {
    const issue = issueById(issueId);
    if (!issue || ["pending", "done"].indexOf(issueStatus(issue)) === -1) return;
    state.qualityActionIssueId = issue.id;
    one("#ignoreQualityIssueTitle").textContent = issue.title;
    one("#ignoreQualityIssueLocation").textContent = issue.location;
    if (window.projectPrototype) window.projectPrototype.openLayer("ignoreQualityIssueModal");
  }

  function confirmIgnoreQualityIssue() {
    const issue = issueById(state.qualityActionIssueId);
    const previousStatus = issue ? issueStatus(issue) : "";
    if (!issue || ["pending", "done"].indexOf(previousStatus) === -1) {
      state.qualityActionIssueId = "";
      if (window.projectPrototype) window.projectPrototype.closeLayers();
      return;
    }
    const viewState = captureQualityViewState();
    state.quality.ignoredFrom = state.quality.ignoredFrom || {};
    state.quality.ignoredFrom[issue.id] = previousStatus;
    state.quality.issues[issue.id] = "ignored";
    state.qualityActionIssueId = "";
    saveQualityState();
    if (window.projectPrototype) window.projectPrototype.closeLayers();
    updateQualityReviewUI();
    restoreQualityViewState(viewState);
    toast("已忽略“" + issue.title + "”，后续智能检查不再检查此项");
  }

  function cancelIgnoreQualityIssue(issueId) {
    const issue = issueById(issueId);
    if (!issue || issueStatus(issue) !== "ignored") return;
    const viewState = captureQualityViewState();
    const ignoredFrom = state.quality.ignoredFrom || {};
    const restoredStatus = ignoredFrom[issue.id] === "done" ? "done" : "pending";
    state.quality.issues[issue.id] = restoredStatus;
    delete ignoredFrom[issue.id];
    state.quality.ignoredFrom = ignoredFrom;
    if (state.quality.status === "complete") {
      state.quality.status = "result";
      state.quality.score = 0;
      state.quality.startedAt = 0;
      state.quality.reviewWillComplete = false;
      const version = qualityBidVersion();
      if (versionApi && version) {
        versionApi.update(project, version.id, {
          check: Object.assign({}, version.check || {}, {
            status: "result",
            score: 0,
            ignoredCount: qualityCounts().ignored || 0,
            updatedAt: Date.now()
          })
        });
        refreshBidVersions();
        renderBidVersionContext();
        renderBidVersionHistory();
      }
      saveProjectPatch({ stage: "标书编制", stageDetail: "已取消忽略检查项，待重新智能检查", progress: 88 });
    }
    saveQualityState();
    updateQualityReviewUI();
    restoreQualityViewState(viewState);
    toast("已取消忽略“" + issue.title + "”，该项将重新进入智能检查");
  }

  function nodeElement(node) {
    return node && node.nodeType === Node.ELEMENT_NODE ? node : node && node.parentElement;
  }

  function rangeInsideEditor(range) {
    const element = nodeElement(range.commonAncestorContainer);
    return Boolean(element && pagesRoot().contains(element));
  }

  function captureEditorSelection() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!rangeInsideEditor(range)) return;
    state.caretRange = range.cloneRange();
    updateToolbarState();
  }

  function restoreRange(range) {
    if (!range) return false;
    try {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (error) {
      return false;
    }
  }

  function executeCommand(command, value) {
    if (state.caretRange) restoreRange(state.caretRange);
    pagesRoot().focus();
    document.execCommand(command, false, value == null ? null : value);
    captureEditorSelection();
    markDirty();
  }

  function updateToolbarState() {
    all("[data-command]", one("#bidRichToolbar")).forEach(function (button) {
      const command = button.getAttribute("data-command");
      if (["bold", "italic", "underline", "strikeThrough", "insertOrderedList", "insertUnorderedList", "justifyLeft", "justifyCenter", "justifyRight"].indexOf(command) === -1) return;
      try { button.classList.toggle("active", document.queryCommandState(command)); } catch (error) { button.classList.remove("active"); }
    });
  }

  function setAiPanel(open) {
    const panel = one("#bidAiPanel");
    if (!open && state.aiChat) rememberAiChatScroll(state.aiChat);
    syncAiPanelTop();
    panel.classList.toggle("open", open);
    panel.setAttribute("aria-hidden", open ? "false" : "true");
    one("#bidAiLauncher").classList.toggle("hidden", open || one(".bid-editor-shell").classList.contains("hidden"));
    document.body.classList.toggle("bid-ai-open", open && !panel.classList.contains("maximized"));
  }

  function syncAiPanelTop() {
    const topbar = one(".topbar");
    const visibleBottom = topbar ? Math.max(0, Math.min(topbar.offsetHeight, topbar.getBoundingClientRect().bottom)) : 0;
    const value = Math.round(visibleBottom) + "px";
    if (document.body.style.getPropertyValue("--bid-ai-top") !== value) document.body.style.setProperty("--bid-ai-top", value);
  }

  const aiBlockSelector = "h1, h2, h3, h4, h5, h6, p, li, td, th";
  const aiExcludedSelector = "[data-go-page], [contenteditable='false'], figure, script, style";

  function aiTextParts(block) {
    const parts = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const lineBreak = node.nodeName === "BR";
      const text = lineBreak ? "\n" : node.nodeType === Node.TEXT_NODE ? node.data : "";
      const element = lineBreak ? node : node.parentElement;
      if (text && !element.closest(aiExcludedSelector)) parts.push({ node: node, text: text, lineBreak: lineBreak });
    }
    return parts;
  }

  function aiPageBlocks(page) {
    return all(aiBlockSelector, page).flatMap(function (element) {
      if (element.closest(aiExcludedSelector) || one(aiBlockSelector, element)) return [];
      const text = aiTextParts(element).map(function (part) { return part.text; }).join("");
      return text.trim() ? [{ element: element, text: text }] : [];
    });
  }

  function aiDocumentBlocks(pages, selection) {
    const blocks = [];
    const sections = [];
    pages.forEach(function (page, pageIndex) {
      const pageNumber = Number(page.parentElement.dataset.pageNumber);
      const tables = new Map();
      aiPageBlocks(page).forEach(function ({ element, text }, blockIndex) {
        const heading = /^H[1-6]$/.test(element.tagName);
        if (heading) {
          const level = Number(element.tagName[1]);
          sections.length = level - 1;
          sections.push({ title: text.trim(), key: blocks.length });
        }
        const cell = element.closest("td, th");
        const table = cell?.closest("table");
        let tableRows;
        if (table) {
          if (!tables.has(table)) {
            tables.set(table, Array.from(table.rows, function (row) {
              return Array.from(row.cells, function (item) {
                return { header: item.tagName === "TH", cols: item.colSpan, rows: item.rowSpan, keys: [] };
              });
            }));
          }
          tableRows = tables.get(table);
          tableRows[cell.parentElement.rowIndex][cell.cellIndex].keys.push(aiBlockKey({ pageIndex, blockIndex }));
        }
        blocks.push({
          pageIndex: pageIndex, blockIndex: blockIndex, pageNumber: pageNumber, text: text,
          sections: sections.filter(Boolean),
          heading: heading,
          paragraph: !heading && !table,
          ...(tableRows ? { tableRows: tableRows } : {}),
          ...(selection && selection.intersectsNode(element) ? { selected: aiSelectedOffsets(element, selection) } : {})
        });
      });
    });
    return blocks;
  }

  function aiSelectedOffsets(element, range) {
    let offset = 0;
    let start;
    let end;
    for (const { node, text, lineBreak } of aiTextParts(element)) {
      if (lineBreak) {
        const parent = node.parentNode;
        const index = Array.prototype.indexOf.call(parent.childNodes, node);
        if (range.comparePoint(parent, index) === 0 && range.comparePoint(parent, index + 1) === 0) {
          if (start === undefined) start = offset;
          end = offset + 1;
        }
      } else if (range.comparePoint(node, 0) <= 0 && range.comparePoint(node, text.length) >= 0) {
        const from = range.startContainer === node ? range.startOffset : 0;
        const to = range.endContainer === node ? range.endOffset : text.length;
        if (to > from) {
          if (start === undefined) start = offset + from;
          end = offset + to;
        }
      }
      offset += text.length;
    }
    return start === undefined ? null : { start: start, end: end };
  }

  function positionAiSelection() {
    const box = one("#bidAiSelection");
    const range = state.aiSelectionRange;
    if (!range) return;
    const canvas = one("#bidDocumentCanvas").getBoundingClientRect();
    const panel = one("#bidAiPanel");
    const panelLeft = panel.classList.contains("open") ? panel.getBoundingClientRect().left : Infinity;
    const windowRight = document.documentElement.clientWidth - 12;
    const right = Math.min(windowRight, panelLeft - 8);
    const viewTop = Math.max(12, canvas.top, one(".topbar")?.getBoundingClientRect().bottom || 0);
    const bottom = Math.min(window.innerHeight - 12, canvas.bottom);
    const rects = Array.from(range.getClientRects()).filter(function (rect) {
      return rect.width && rect.bottom > viewTop && rect.top < bottom && rect.left < right && rect.right > canvas.left;
    });
    if (!rects.length && !state.aiSelectionReference) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");
    const { width, height } = box.getBoundingClientRect();
    const firstRect = rects[0];
    const lastRect = rects[rects.length - 1];
    const leftLimit = Math.max(12, canvas.left);
    const rightLimit = right - leftLimit >= width ? right : windowRight;
    let left = Math.max(12, Math.min(rightLimit - width, Math.max(leftLimit, firstRect?.left || leftLimit)));
    const above = (firstRect?.top ?? viewTop) - height - 8;
    const below = (lastRect?.bottom ?? viewTop) + 8;
    const maxTop = Math.max(viewTop, bottom - height);
    let top = above >= viewTop ? above : Math.min(below, maxTop);
    if (state.aiSelectionReference && firstRect) {
      const besideRight = Math.max(...rects.map(function (rect) { return rect.right; })) + 8;
      const besideLeft = Math.min(...rects.map(function (rect) { return rect.left; })) - width - 8;
      const beside = besideRight + width <= right ? besideRight : besideLeft >= leftLimit ? besideLeft : null;
      if (beside !== null) {
        left = beside;
        top = Math.max(viewTop, Math.min(firstRect.top, maxTop));
      }
    }
    box.style.left = Math.round(left) + "px";
    box.style.top = Math.round(top) + "px";
  }

  function updateAiSelectionTrigger() {
    if (state.aiSelectionReference) return;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const valid = range && !range.collapsed && rangeInsideEditor(range) &&
      editableAiVersion(baseBidVersion()) && selection.toString().trim();
    state.aiSelectionRange = valid ? range.cloneRange() : null;
    one("#bidAiSelection").classList.toggle("hidden", !valid);
    if (valid) positionAiSelection();
  }

  function dismissAiSelection() {
    window.CSS?.highlights?.delete("bid-ai-edit-selection");
    state.aiSelectionRange = null;
    state.aiSelectionReference = null;
    one("#bidAiSelection").classList.add("hidden");
    one("#bidAiSelectionForm").classList.add("hidden");
    const trigger = one("#bidAiSelectionTrigger");
    trigger.classList.remove("hidden");
    trigger.setAttribute("aria-expanded", "false");
    one("#bidAiSelectionInput").value = "";
    one("#bidAiSelectionSend").disabled = true;
    one("#bidAiSelectionError").classList.add("hidden");
  }

  function openAiSelection() {
    const range = state.aiSelectionRange;
    const version = currentAiVersion();
    if (!range || !rangeInsideEditor(range) || !editableAiVersion(version)) {
      dismissAiSelection();
      return;
    }
    const pages = all(".bid-page-content", pagesRoot());
    const segments = aiDocumentBlocks(pages, range).filter(function (block) { return block.selected; });
    if (!segments.length || one("table, figure, img:not(.doc-stamp)", range.cloneContents())) {
      toast("请框选可编辑正文，表格、图片请单独处理。", "warning", "#bidAiSelectionTrigger");
      return;
    }
    const first = segments[0];
    const last = segments[segments.length - 1];
    const section = first.sections[first.sections.length - 1]?.title;
    const pageLabel = "第 " + first.pageNumber + (first.pageNumber === last.pageNumber ? "" : "–" + last.pageNumber) + " 页";
    const location = [currentDocument().fileName || currentDocument().name, section, pageLabel].filter(Boolean).join(" · ");
    state.aiSelectionReference = {
      documentId: state.activeId, versionId: version.id, pages: pages.map(cleanDocumentClone), segments: segments,
      location: location, text: segments.map(function (block) { return block.text.slice(block.selected.start, block.selected.end); }).join("\n")
    };
    if (window.CSS?.highlights && typeof Highlight === "function") {
      window.CSS.highlights.set("bid-ai-edit-selection", new Highlight(range));
      window.getSelection()?.removeAllRanges();
    }
    const trigger = one("#bidAiSelectionTrigger");
    trigger.setAttribute("aria-expanded", "true");
    trigger.classList.add("hidden");
    one("#bidAiSelectionMeta").textContent = location;
    one("#bidAiSelectionForm").classList.remove("hidden");
    positionAiSelection();
    one("#bidAiSelectionInput").focus({ preventScroll: true });
  }

  function sendAiSelection(event) {
    event.preventDefault();
    const request = one("#bidAiSelectionInput").value.trim();
    let reference = state.aiSelectionReference;
    if (!request || !reference) return;
    const version = currentAiVersion();
    let error = "";
    if (!editableAiVersion(version)) {
      error = "当前版本不可编辑。";
    } else if (state.aiChat?.run) {
      error = "正在整理上一条修改方案。";
    } else if (!matchesAiDraft(reference, version, pagesForVersionSnapshot(state.activeId))) {
      reference = reference.documentId === state.activeId ? rebindAiReference(reference, aiDocumentBlocks(all(".bid-page-content", pagesRoot()))) : null;
      if (!reference) error = "请重新框选要修改的正文。";
    }
    if (error) {
      one("#bidAiSelectionError").textContent = error;
      one("#bidAiSelectionError").classList.remove("hidden");
      positionAiSelection();
      return;
    }
    dismissAiSelection();
    openAiAssistant(false);
    collapseAiResults(state.aiChat);
    appendAiUserMessage(request, [], false, reference);
    startAiRun(request, [], version, false, reference);
    one("#bidAiInput").focus({ preventScroll: true });
  }

  function normalizeAiScope(value) {
    return value.toLowerCase()
      .replace(/[\s、.．：:，,。“”「」『』《》"'（）()\/\\-]/g, "")
      .replace(/第([一二三四五六七八九十]+)章/g, function (_, number) { return "第" + aiOrdinal(number) + "章"; });
  }

  function aiOrdinal(value) {
    if (/^\d+$/.test(value)) return Number(value);
    const digits = "零一二三四五六七八九";
    if (!value.includes("十")) return digits.indexOf(value);
    const [tens, ones] = value.split("十");
    return (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
  }

  function aiScopedBlocks(blocks, context, guide = "") {
    const scope = normalizeAiScope(context);
    const guideScope = normalizeAiScope(guide);
    const pagePattern = /第\s*(\d+)\s*页|\bP\s*(\d+)(?!\d)/i;
    const sections = new Map();
    blocks.forEach(function (block) {
      block.sections.forEach(function (section) {
        if (sections.has(section.key)) return;
        const title = normalizeAiScope(section.title);
        const chapter = title.match(/^第\d+章/);
        const shortTitle = title.replace(/^(?:第\d+章|[一二三四五六七八九十]+|\d+(?=[\u4e00-\u9fff]))/, "");
        const scoreFor = function (target) {
          if (title.length > 1 && target.includes(title)) return title.length + 100;
          if (shortTitle.length > 2 && target.includes(shortTitle)) return shortTitle.length + 50;
          return chapter && target.includes(chapter[0]) ? chapter[0].length : 0;
        };
        const guideScore = scoreFor(guideScope);
        const score = guideScore ? guideScore + 1000 : scoreFor(scope);
        if (score) sections.set(section.key, { score: score, section: section });
      });
    });
    const ranked = Array.from(sections.entries()).sort(function (left, right) { return right[1].score - left[1].score; });
    const best = ranked[0];
    const page = guide.match(pagePattern) || (best && best[1].score > 1000 ? null : context.match(pagePattern));
    const pageNumber = page ? Number(page[1] || page[2]) : 0;
    const pageBlocks = pageNumber ? blocks.filter(function (block) { return block.pageNumber === pageNumber; }) : blocks;
    let matched = best ? ranked.filter(function (entry) {
      return entry[1].score === best[1].score && pageBlocks.some(function (block) {
        return block.sections.some(function (section) { return section.key === entry[0]; });
      });
    }) : [];
    const requestedChapter = guideScope.match(/第\d+章/)?.[0] || scope.match(/第\d+章/)?.[0];
    if (matched.length > 1 && requestedChapter) {
      const inChapter = matched.filter(function ([key]) {
        return pageBlocks.some(function (block) {
          return block.sections.some(function (section) { return section.key === key; }) &&
            normalizeAiScope(block.sections[0].title).startsWith(requestedChapter);
        });
      });
      if (inChapter.length) matched = inChapter;
    }
    if (matched.length > 1) return { message: "找到多个同名章节，请再告诉我页码或完整章节名。" };
    if (matched.length === 1) {
      const [key, { section }] = matched[0];
      const scopedBlocks = pageBlocks.filter(function (block) {
        return block.sections.some(function (item) { return item.key === key; });
      });
      const path = scopedBlocks[0].sections.slice(0, scopedBlocks[0].sections.findIndex(function (item) { return item.key === key; }) + 1);
      return { blocks: scopedBlocks, located: true, section: section, path: path };
    }
    if (best || /第\d+章/.test(scope) || /[“「『《][^”」』》]+[”」』》]/.test(context)) {
      return { message: "没有找到指定章节，请告诉我准确的章节名或页码。" };
    }
    return { blocks: pageBlocks, located: Boolean(page) || /全文|全篇|整个文件|整份标书/.test(context) };
  }

  function aiQuotedText(value) {
    const match = value.match(/^(?:“([^”]*)”|「([^」]*)」|『([^』]*)』|"([^"]*)")$/);
    return match ? match.slice(1).find(function (part) { return part !== undefined; }) : value;
  }

  const aiParagraphPosition = /最后一段|第\s*([一二三四五六七八九十\d]+)\s*段|首段|开头|末尾/;
  const aiConciseIntent = /精简|简洁|简化|压缩|简练|缩减|简写|简短|缩短|简(?:单|要)(?:地)?(?:描述|说明|概括|一?点|些)/;
  const aiRewriteIntent = /重写|重新(?:编写|组织|生成|写)|改写/;

  function parseAiEdit(request) {
    const quotedPair = request.match(/^(.*?)(?:把|将)(.*?(?:“[^”]+”|「[^」]+」|『[^』]+』|"[^"]+"))\s*(统一(?:替换为|改为)|替换为|替换成|改成|改为|修改为|换成)(.+)$/s);
    const pair = quotedPair || request.match(/^(.*?)(?:把|将)(.+?)\s*(统一(?:替换为|改为)|替换为|替换成|改成|改为|修改为|换成)(.+)$/s);
    if (pair) {
      const left = pair[2].trim();
      const quoted = left.match(/(?:“[^”]+”|「[^」]+」|『[^』]+』|"[^"]+")$/);
      const position = left.match(aiParagraphPosition);
      const paragraph = !quoted && position && position.index + position[0].length === left.length ? position[0] : "";
      const target = quoted || (paragraph ? position : null);
      const context = pair[1] + (target ? left.slice(0, target.index) : "");
      const replacement = aiQuotedText(pair[4].trim().replace(/([”」』"])[。！!]+$/, "$1"));
      return { context: context, source: paragraph ? "" : aiQuotedText(quoted ? quoted[0] : left),
        paragraph: paragraph, replacement: replacement,
        all: /全部|所有|统一/.test(context + pair[3]) };
    }
    const addition = request.match(/^(.*?)(?:补充|添加|加入)\s*(“[^”]+”|「[^」]+」|『[^』]+』|"[^"]+")[。！!]*$/s);
    if (addition) return { context: addition[1], append: aiQuotedText(addition[2]) };
    const chapterRequest = /第\s*[一二三四五六七八九十\d]+\s*章|整章|本章/.test(request);
    const rewrite = aiRewriteIntent.test(request);
    const concise = aiConciseIntent.test(request);
    if (/分析|解读|概括|总结|看看/.test(request) && !rewrite && !/修改|调整|编写|优化|精简|缩减|压缩/.test(request)) {
      return { context: request, analysis: true };
    }
    if (rewrite || /梳理/.test(request) || (chapterRequest && /整理|编写|修改|调整|优化|完善/.test(request))) {
      return { context: request, chapter: true, rewrite: rewrite };
    }
    const style = concise ? "concise" : /润色|正式|书面|措辞/.test(request) ? "formal" : "";
    if (style) return { context: request, style: style };
    return /^(?:请)?(?:帮我|帮忙)?(?:调整|修改|整理|优化|改一改)(?:一下|下)?[。！!]*$/.test(request)
      ? { context: request, chapter: true } : null;
  }

  function aiStyleReplacements(text, style) {
    const phrases = style === "concise" ? {
      "在实际实施过程中": "实施时", "在实施过程中": "实施时", "在此基础之上": "在此基础上",
      "为了能够": "为", "以此来": "以", "并且还": "并", "进行相关的": "开展",
      "进行核对": "核对", "进行检查": "检查", "进行分析": "分析", "进行维护": "维护", "进行处理": "处理",
      "本节先梳理": "先梳理", "本节按": "按", "本节归纳": "归纳",
      "本节承接前面的系统和流程分析，按现有问题归纳优化建议。": "结合系统与流程分析，归纳优化建议。"
    } : {
      "我公司": "本公司", "我方会": "我方将", "我们会": "本公司将", "可以": "可", "根据实际的情况": "根据实际情况"
    };
    return Array.from(text.matchAll(new RegExp(Object.keys(phrases).join("|"), "g")), function (match) {
      return { start: match.index, end: match.index + match[0].length, text: phrases[match[0]] };
    });
  }

  function aiCondensedText(text) {
    return aiEditedText(text, aiStyleReplacements(text, "concise"))
      .replace(/根据([^，。；\n]{1,14})划分为/g, "按$1分为")
      .replace(/等多个独立系统\/服务模块/g, "等独立模块")
      .replace(/接口稳定性与数据一致性是运维关键/g, "运维重点是接口稳定与数据一致")
      .replace(/大量使用报文[（(]EDI[）)]、API 接口进行数据交换/g, "主要通过 EDI 和 API 交换数据")
      .replace(/依赖消息队列进行异步任务处理[（(]如([^）)]+)[）)]/g, "依赖消息队列异步处理$1等任务")
      .replace(/进行数据交换/g, "交换数据")
      .replace(/（存在远程代码执行高危漏洞）/g, "（高危远程代码执行漏洞）")
      .replace(/（存在多个反序列化漏洞）/g, "（多项反序列化漏洞）")
      .replace(/（存在(XXE、文件删除漏洞)）/g, "（$1）")
      .replace(/^关键角色按职责和使用模块整理如下。\n/, "");
  }

  function aiPassageStyleReplacements(text, style) {
    if (style !== "concise") return aiStyleReplacements(text, style);
    const condensed = aiCondensedText(text);
    return condensed === text ? [] : [aiSelectionReplacement(text, condensed, 0)];
  }

  function aiKnowledgeReference(paragraphs) {
    const text = paragraphs.map(function (block) { return block.text; }).join("\n");
    const topics = ["巡检", "监控", "故障", "发布", "测试", "应急", "服务报告", "数据迁移", "备份", "恢复", "整改"];
    const candidates = (window.KnowledgePrototypeData?.solutionRecords || []).flatMap(function (record) {
      if (record.lifecycleState !== "active" || record.parseStatus !== "stored" || record.validityLabel !== "可复用" || !record.summary) return [];
      const points = record.summary.split(/[、，；。]|和/).filter(function (point) {
        return topics.some(function (topic) { return text.includes(topic) && point.includes(topic); });
      });
      return points.length ? [{ name: record.name, version: record.version, points: points }] : [];
    });
    return candidates.sort(function (left, right) { return right.points.length - left.points.length; })[0] || null;
  }

  function aiRewrittenParagraph(block, knowledge) {
    const text = block.text;
    if (block.sections.some(function (item) { return normalizeAiScope(item.title).endsWith("关键用户角色"); })) {
      // Reassemble the role rows that were flattened into paragraphs when the sample PDF was imported.
      const operation = knowledge?.points.some(function (point) { return /故障|发布/.test(point); })
        ? "系统运维人员：承担系统监控和数据维护，并负责故障处置与版本发布。使用全部后台系统及数据库。"
        : "系统运维人员：负责系统监控、故障处理、数据维护和版本发布。使用全部后台系统及数据库。";
      const roles = text
        .replace(/^角色\s+核心职责\s+使用系统模块(?=船公司\/)/, "关键角色按职责和使用模块整理如下。\n")
        .replace(/船公司\/\s*维护船舶信息、提交空\/重箱计划、放\s*进口业务系统、出口业务船代\s*单管理\s*系统接口/, "船公司与船代：维护船舶信息、提交空箱和重箱计划并管理放单。使用进口业务系统及出口业务系统接口。\n")
        .replace(/货主\/货\s*办理装箱单、空箱单、支付费用、车\s*预录入系统、车辆预约系代\s*辆预约、查询箱动态\s*统、App/, "货主与货代：办理装箱单和空箱单，支付费用、预约车辆并查询箱动态。使用预录入系统、车辆预约系统和 App。\n")
        .replace(/车队\/司\s*车辆预约、提箱还箱、支付相关费用\s*车辆预约系统、App、进口机\s*\/出口接口/, "车队与司机：预约车辆、提箱还箱并支付相关费用。使用车辆预约系统、App 及进出口接口。")
        .replace(/系统运\s*系统监控、故障处理、数据维护、版维人员\s*本发布\s*全部后台系统及数据库/, operation);
      if (roles !== text) return roles;
    }
    const polished = aiEditedText(text, aiStyleReplacements(text, "formal"));
    return aiCondensedText(polished).replace(/([。！？])(?=[\p{L}\p{N}])/gu, "$1\n");
  }

  function aiEditedText(text, replacements) {
    return replacements.slice().reverse().reduce(function (result, edit) {
      return result.slice(0, edit.start) + edit.text + result.slice(edit.end);
    }, text);
  }

  function aiBlockKey(block) {
    return block.pageIndex + ":" + block.blockIndex;
  }

  function aiChapterGroups({ section, blocks }, includeTables = false) {
    const groups = new Map();
    for (const block of blocks) {
      const depth = block.sections.findIndex(function (item) { return item.key === section.key; });
      const group = block.sections[depth + 1] || section;
      if (!groups.has(group.key)) groups.set(group.key, { title: group.title, blocks: [] });
      if (block.paragraph || (includeTables && block.tableRows) || (block.heading && block.sections[block.sections.length - 1].key !== group.key)) {
        groups.get(group.key).blocks.push(block);
      }
    }
    return Array.from(groups.values()).filter(function (group) { return group.blocks.length; });
  }

  function aiChapterDraft(scoped, groups = aiChapterGroups(scoped, true), knowledge = null) {
    const { section, blocks, path } = scoped;
    return { title: section.title, groups: groups, firstPage: blocks[0].pageNumber, lastPage: blocks.at(-1).pageNumber,
      path: path.map(function (item) { return item.title; }), knowledge: knowledge };
  }

  function createAiAnalysis(location) {
    if (!location.section) return { message: "请选择要分析的章节。" };
    const groups = aiChapterGroups(location).map(function (group) {
      const text = group.blocks.find(function (block) { return block.paragraph; })?.text || "";
      const first = text.split(/[。\n]/, 1)[0].trim();
      return { title: group.title, excerpt: first.length > 100 ? first.slice(0, 100) + "…" : first };
    });
    if (!groups.length) return { message: "当前章节没有可分析的正文。" };
    return { analysis: { title: location.section.title, groups: groups } };
  }

  const aiChapterIntroductionNotes = {
    "现有系统技术栈与架构深度分析": {
      text: "本节先梳理后端框架与中间件，再说明系统的模块划分和架构特点。",
      change: "在小节开头新增阅读指引，明确先介绍后端框架与中间件，再说明模块划分和系统架构特点。",
      focus: "突出技术组成、模块划分和架构特点之间的阅读顺序。",
      overview: "补充技术栈与架构分析的阅读顺序"
    },
    "核心业务流程与数据流分析": {
      text: "本节按用户角色、关键业务流程、模块交互与数据流展开，说明各环节之间的关系。",
      change: "新增本节总体说明，明确从用户角色、关键业务流程、模块交互和数据流四个层次展开。",
      focus: "通过导语说明各环节之间的关系，帮助用户沿角色、流程、系统和数据理解本节内容。",
      overview: "明确业务流程导语中的角色、流程、模块交互和数据流四个层次"
    },
    "运维挑战与关键点识别": {
      text: "本节归纳当前运维面临的问题，并梳理需要重点关注的环节。",
      change: "在现有风险描述前新增问题归纳说明，明确本节围绕当前运维问题及需要重点关注的环节展开。",
      focus: "先交代问题识别与关注环节的关系，再阅读各类风险的具体说明。",
      overview: "补充运维问题与关注环节的归纳说明"
    },
    "前瞻性优化建议": {
      text: "本节承接前面的系统和流程分析，按现有问题归纳优化建议。",
      change: "新增承上启下的说明，明确本节的优化建议承接前文系统与流程分析，并围绕现有问题展开。",
      focus: "突出优化建议与前文问题的对应关系，明确本节提出建议的依据。",
      overview: "说明优化建议与前文系统、流程问题的承接关系"
    }
  };

  function createAiChapterPlan(scoped, paragraphs, instruction, paragraphTarget) {
    if (!scoped.section || !paragraphs.length) return {};

    const { section } = scoped;
    const { focus, rewrite } = instruction;
    const wantsKnowledge = /知识库/.test(instruction.context) && !/(?:不|无需|不用|不要)(?:再)?(?:参考|引用|使用)知识库/.test(instruction.context);
    const knowledge = wantsKnowledge ? aiKnowledgeReference(paragraphs) : null;
    const introductions = !rewrite && normalizeAiScope(section.title) === "第1章系统理解" ? aiChapterIntroductionNotes : {};
    const edits = [];
    const visibleGroups = aiChapterGroups(scoped, true);
    const focusedGroup = focus && visibleGroups.find(function (group) {
      return normalizeAiScope(group.title).includes(normalizeAiScope(focus));
    });
    for (const group of visibleGroups) {
      const content = group.blocks.filter(function (block) { return block.paragraph; });
      const summary = introductions[normalizeAiScope(group.title).replace(/^[一二三四五六七八九十]+/, "")]?.text || "";
      const shortSummary = aiEditedText(summary, aiStyleReplacements(summary, "concise"));
      const focusNote = "本次重点整理问题描述与后续核查要点的对应关系。";
      content.forEach(function (block, index) {
        if (!paragraphs.includes(block)) return;
        const rewritten = rewrite ? aiRewrittenParagraph(block, knowledge) : block.text;
        const replacements = rewritten === block.text ? aiStyleReplacements(block.text, "concise") :
          [aiSelectionReplacement(block.text, rewritten, 0)];
        if (index === 0) {
          const notes = [];
          if (summary && !block.text.includes(summary) && !block.text.includes(shortSummary)) notes.push(summary);
          if (focusedGroup === group && !block.text.includes(focusNote)) notes.push(focusNote);
          if (notes.length) replacements.unshift({ start: 0, end: 0, text: notes.join("") + "\n" });
        }
        if (replacements.length) {
          edits.push(Object.assign({}, block, { replacements: replacements, after: aiEditedText(block.text, replacements) }));
        }
      });
    }
    if (!edits.length) return {};
    return { edits: edits, chapter: aiChapterDraft(scoped, visibleGroups, knowledge), previewBlocks: paragraphTarget ? [paragraphTarget] : null };
  }

  function createAiEditPlan(instruction, blocks, scope, previous, documentId) {
    const context = instruction.context + " " + scope;
    const otherFile = documentId === "technical" ? "商务标" : "技术标";
    if (context.includes(otherFile)) return { otherDocument: true, message: "切换到" + otherFile + "后可生成修改方案。" };
    let location = aiScopedBlocks(blocks, context, scope);
    if (instruction.chapter && previous?.chapter && !location.located && !location.message) {
      location = aiScopedBlocks(blocks, previous.chapter.title);
    }
    if (instruction.analysis) return createAiAnalysis(location);
    const relative = /^(请)?(再|更|继续|上个版本|这版)/.test(instruction.context);
    const implicitScope = !location.located && !location.message && !aiParagraphPosition.test(context);
    let refinementKeys;
    if (instruction.style && previous?.chapter && location.located && !aiParagraphPosition.test(context)) {
      const chapterKeys = new Set(previous.chapter.groups.flatMap(function (group) { return group.blocks.map(aiBlockKey); }));
      const keys = location.blocks.filter(function (block) { return block.paragraph; }).map(aiBlockKey);
      if (keys.length && keys.every(function (key) { return chapterKeys.has(key); })) refinementKeys = new Set(keys);
    }
    const refine = instruction.style && previous && (refinementKeys || (implicitScope && (relative || previous.chapter)));
    const scoped = refine ? { blocks: [], located: true } : location;
    if (scoped.message) return {};
    const position = scope.match(aiParagraphPosition) || (instruction.paragraph || instruction.context).match(aiParagraphPosition);
    const paragraphs = scoped.blocks.filter(function (block) { return block.paragraph; });
    let paragraphTarget;
    if (position && scoped.located && !refine) {
      const last = /末尾|最后一段/.test(position[0]);
      paragraphTarget = paragraphs[last ? paragraphs.length - 1 : position[1] ? aiOrdinal(position[1]) - 1 : 0];
      if (!paragraphTarget) return {};
    }
    const targets = paragraphTarget ? [paragraphTarget] : scoped.blocks;
    if (instruction.chapter) return createAiChapterPlan(scoped, paragraphTarget ? [paragraphTarget] : paragraphs, instruction, paragraphTarget);
    let edits;

    if (refine) {
      edits = previous.edits.map(function (entry) {
        if (refinementKeys && !refinementKeys.has(aiBlockKey(entry))) return Object.assign({}, entry);
        const replacements = entry.replacements.map(function (change) {
          return Object.assign({}, change, { text: aiEditedText(change.text, aiPassageStyleReplacements(change.text, instruction.style)) });
        });
        const additional = aiPassageStyleReplacements(entry.text, instruction.style).filter(function (change) {
          return replacements.every(function (prior) { return change.start >= prior.end || change.end <= prior.start; });
        });
        replacements.push(...additional);
        replacements.sort(function (left, right) { return left.start - right.start; });
        return Object.assign({}, entry, { replacements: replacements });
      });
      if (edits.every(function (edit) { return aiEditedText(edit.text, edit.replacements) === edit.after; })) {
        return {};
      }
    } else if (instruction.source) {
      edits = targets.flatMap(function (block) {
        const matches = [];
        const source = instruction.source;
        let index = block.text.indexOf(source);
        while (index !== -1) {
          matches.push({ start: index, end: index + source.length, text: instruction.replacement });
          index = block.text.indexOf(source, index + source.length);
        }
        return matches.length ? [Object.assign({}, block, { replacements: matches })] : [];
      });
      const count = edits.reduce(function (total, edit) { return total + edit.replacements.length; }, 0);
      if (!count) return {};
      if (count > 1 && !instruction.all && !/^(?:请)?(?:全部|所有|都)(?:都)?(?:修改|替换|改掉|改)?[。！!]*$/.test(scope.trim())) {
        edits = [{ ...edits[0], replacements: edits[0].replacements.slice(0, 1) }];
      }
    } else {
      if (!scoped.located) return {};
      if (instruction.paragraph || instruction.append) {
        const target = paragraphTarget || paragraphs[paragraphs.length - 1];
        if (!target) return {};
        const append = Boolean(instruction.append);
        const start = append && (!position || position[0] !== "开头") ? target.text.length : 0;
        edits = [Object.assign({}, target, { replacements: [{
          start: start, end: append ? start : target.text.length, text: append ? instruction.append : instruction.replacement
        }] })];
      } else {
        edits = (paragraphTarget ? [paragraphTarget] : paragraphs).flatMap(function (block) {
          const replacements = aiPassageStyleReplacements(block.text, instruction.style);
          return replacements.length ? [Object.assign({}, block, { replacements: replacements })] : [];
        });
      }
    }

    edits.forEach(function (edit) { edit.after = aiEditedText(edit.text, edit.replacements); });
    edits = edits.filter(function (edit) { return edit.after !== edit.text; });
    return { edits: edits, chapter: refine && previous.chapter, previewBlocks: refine ? previous.previewBlocks : null,
      previewChapter: refine ? previous.previewChapter : location.section && !paragraphTarget ? aiChapterDraft(location) : null };
  }

  function setAiDraftStatus(draft, label, tone) {
    const status = one(".bid-ai-draft-status", draft.message);
    status.textContent = label;
    status.className = "bid-ai-draft-status status-tag " + tone;
    one(".bid-ai-draft-actions", draft.message).remove();
  }

  function expireAiDraft(message, chat = state.aiChat) {
    if (!chat.draft) return;
    setAiDraftStatus(chat.draft, "已失效", "gray");
    chat.draft = null;
    if (chat === state.aiChat) syncAiComposer();
    if (message) appendAiMessage(message, chat);
  }

  function currentAiVersion() {
    refreshBidVersions();
    return baseBidVersion();
  }

  function editableAiVersion(version) {
    return Boolean(version && pagesRoot().getAttribute("contenteditable") === "true" && !version.isDeliveryVersion &&
      version.archiveStatus !== "archived" && !["pending", "approved"].includes(version.review.status) &&
      version.check.status !== "checking");
  }

  function matchesAiDraft(draft, version, pages, documentId = state.activeId) {
    return version && pages && draft.documentId === documentId && draft.versionId === version.id &&
      draft.pages.length === pages.length && draft.pages.every(function (page, index) { return page === pages[index]; });
  }

  function validateAiChatDraft(chat) {
    if (!chat?.draft || chat.documentId !== state.activeId) return;
    const version = currentAiVersion();
    const pages = pagesForVersionSnapshot(chat.documentId);
    if (!matchesAiDraft(chat.draft, version, pages) || !editableAiVersion(version)) refreshAiDraft(chat, version, pages);
  }

  function aiRunRequest(run, reference) {
    return { request: run.request, guides: run.guides.slice(), activePage: run.activePage,
      documentId: run.documentId, reference: reference };
  }

  function rebindAiReference(reference, blocks) {
    const segments = [];
    for (const old of reference.segments) {
      const { start, end } = old.selected;
      const quote = old.text.slice(start, end);
      const path = old.sections.map(function (item) { return item.title; }).join("\n");
      const candidates = blocks.filter(function (block) {
        return block.sections.map(function (item) { return item.title; }).join("\n") === path && block.text.includes(quote);
      });
      const pinned = candidates.find(function (block) { return aiBlockKey(block) === aiBlockKey(old) && block.text === old.text; });
      const match = pinned || (candidates.length === 1 && candidates[0].text.indexOf(quote) === candidates[0].text.lastIndexOf(quote) ? candidates[0] : null);
      if (!match || segments.some(function (segment) { return aiBlockKey(segment) === aiBlockKey(match); })) return null;
      const from = pinned ? start : match.text.indexOf(quote);
      segments.push({ ...match, selected: { start: from, end: from + quote.length } });
    }
    return { ...reference, segments: segments };
  }

  function refreshAiDraft(chat, version, pages, afterConfirmation = false) {
    const draft = chat.draft;
    if (!editableAiVersion(version)) {
      expireAiDraft(afterConfirmation ? "当前版本不可编辑。" : null, chat);
      return;
    }
    if (!draft?.request) {
      expireAiDraft(afterConfirmation ? "请重新生成修改方案。" : null, chat);
      return;
    }
    const blocks = aiDocumentBlocks(all(".bid-page-content", pagesRoot()));
    const request = { ...draft.request, lastScope: chat.lastScope };
    if (request.reference) {
      request.reference = rebindAiReference(request.reference, blocks);
      if (!request.reference) {
        expireAiDraft("请重新框选要修改的正文。", chat);
        return;
      }
    }
    const plan = planAiRun(request, blocks);
    if (!plan.edits?.length) {
      expireAiDraft(plan.message || (afterConfirmation ? "请重新生成修改方案。" : null), chat);
      return;
    }
    plan.request = aiRunRequest(request, plan.reference);
    setAiDraftStatus(draft, "已更新", "gray");
    if (afterConfirmation) appendAiMessage("修改方案已更新，请核对修改范围和要点后再次确认。", chat);
    showAiDraft(plan, pages, version, draft.materials, null, chat);
  }

  function replaceAiBlockText(block, replacements) {
    replacements.slice().reverse().forEach(function (edit) {
      const parts = aiTextParts(block);
      let offset = 0;
      let inserted = false;
      parts.forEach(function ({ node, text, lineBreak }, index) {
        const nodeEnd = offset + text.length;
        const startsHere = !inserted && offset <= edit.start && (nodeEnd > edit.start || index === parts.length - 1);
        const overlaps = nodeEnd > edit.start && offset < edit.end;
        if (startsHere || overlaps) {
          const start = Math.max(0, edit.start - offset);
          const end = Math.min(text.length, edit.end - offset);
          if (lineBreak) {
            if (startsHere && edit.text) {
              const content = edit.text.split(/\r?\n/).flatMap(function (line, lineIndex) {
                const textNode = document.createTextNode(line);
                return lineIndex ? [document.createElement("br"), textNode] : [textNode];
              });
              if (start) node.after(...content);
              else node.before(...content);
            }
            if (overlaps) node.remove();
          } else if (startsHere) {
            const lines = edit.text.split(/\r?\n/);
            node.replaceData(start, end - start, lines[0]);
            if (lines.length > 1) {
              const tail = node.splitText(start + lines[0].length);
              lines.slice(1).forEach(function (line) {
                tail.before(document.createElement("br"), document.createTextNode(line));
              });
            }
          } else if (end > start) {
            node.deleteData(start, end - start);
          }
          if (startsHere) inserted = true;
        }
        offset = nodeEnd;
      });
    });
  }

  function applyAiDraft(version) {
    const chat = state.aiChat;
    const draft = chat.draft;
    if (!draft) {
      appendAiMessage("当前没有待确认的修改。");
      return;
    }
    const pages = all(".bid-page-content", pagesRoot());
    const currentPages = pages.map(cleanDocumentClone);
    if (!editableAiVersion(version) || !matchesAiDraft(draft, version, currentPages)) {
      refreshAiDraft(chat, version, currentPages, true);
      return;
    }
    if (draft.edits.every(function (edit) { return !edit.replacements.length; })) {
      chat.draft = null;
      setAiDraftStatus(draft, "已确认", "green");
      syncAiComposer();
      appendAiMessage("已确认，正文无需更改。");
      return;
    }

    const updatedPages = new Map();
    const liveEdits = [];
    for (const edit of draft.edits) {
      if (!updatedPages.has(edit.pageIndex)) {
        const live = pages[edit.pageIndex];
        const clone = live.cloneNode(true);
        updatedPages.set(edit.pageIndex, { clone: clone, blocks: aiPageBlocks(clone), liveBlocks: aiPageBlocks(live) });
      }
      const page = updatedPages.get(edit.pageIndex);
      const block = page.blocks[edit.blockIndex];
      const liveBlock = page.liveBlocks[edit.blockIndex];
      if (!block || !liveBlock || block.text !== edit.text || liveBlock.text !== edit.text) {
        refreshAiDraft(chat, version, currentPages, true);
        return;
      }
      replaceAiBlockText(block.element, edit.replacements);
      liveEdits.push({ block: liveBlock.element, replacements: edit.replacements });
    }
    const after = currentPages.map(function (html, index) {
      return updatedPages.has(index) ? cleanDocumentClone(updatedPages.get(index).clone) : html;
    });
    const saved = saveCurrentVersion(false, { pages: after, apply: function () {
      liveEdits.forEach(function (edit) {
        replaceAiBlockText(edit.block, edit.replacements);
      });
      if (!one("#bidEditorFind").classList.contains("hidden")) runFind();
    } });
    if (!saved) {
      appendAiMessage("保存失败，请重新确认修改。");
      return;
    }
    chat.draft = null;
    setAiDraftStatus(draft, "已保存", "green");
    syncAiComposer();
    appendAiMessage("已修改并保存 " + draft.fileName + " · " + saved.number + "。");
  }

  function appendAiMessage(text, chat = state.aiChat) {
    if (chat === state.aiChat) one("#bidAiWelcome").classList.add("hidden");
    const message = document.createElement("div");
    message.className = "bid-ai-message assistant";
    message.innerHTML = '<span class="bid-ai-message-avatar"><svg viewBox="0 0 24 24"><path d="M12 3 9.8 8.8 4 11l5.8 2.2L12 19l2.2-5.8L20 11l-5.8-2.2L12 3z"/></svg></span><div><p>' +
      escapeHtml(text) + "</p></div>";
    chat.messages.appendChild(message);
    scrollAiChatToBottom(chat);
    return message;
  }

  function appendAiUserMessage(text, attachments, guide, reference) {
    const chat = state.aiChat;
    if (!chat.renamed && !chat.messages.childElementCount && (text || attachments.length)) {
      setAiChatTitle(chat, text || attachments[0].file.name || "附件");
      showAiChatTab(chat.item);
    }
    one("#bidAiWelcome").classList.add("hidden");
    const message = document.createElement("div");
    message.className = "bid-ai-message user";
    const items = attachments.map(function (attachment) {
      const label = (attachment.type === "image" ? "预览图片：" : "在新标签页打开文件：") + (attachment.file.name || "附件");
      return '<button class="bid-ai-user-attachment" type="button" title="' + escapeHtml(label) + '" aria-label="' +
        escapeHtml(label) + '">' + aiAttachmentContent(attachment) + '</button>';
    }).join("");
    const longReference = reference && reference.text.length > 100;
    const quote = reference ? '<details class="bid-ai-reference"' + (longReference ? "" : " open") + '><summary>引用正文 · ' +
      escapeHtml(reference.location) + (longReference ? '<span class="bid-ai-reference-excerpt">' +
        escapeHtml(reference.text.slice(0, 100)) + '…</span>' : "") +
      '</summary><p>' + escapeHtml(reference.text) + '</p></details>' : "";
    message.innerHTML = '<div>' + (guide ? '<small class="bid-ai-guide-label">补充要求</small>' : '') + quote +
      (text ? '<p>' + escapeHtml(text) + '</p>' : '') +
      (items ? '<div class="bid-ai-user-attachments">' + items + '</div>' : '') + '</div>';
    all(".bid-ai-user-attachment", message).forEach(function (button, index) {
      button.addEventListener("click", function () { openAiAttachment(attachments[index]); });
    });
    chat.messages.appendChild(message);
    scrollAiChatToBottom(chat);
    return message;
  }

  function openAiAttachment(attachment) {
    if (attachment.type === "image") {
      const image = one("#bidAiImageOriginal");
      const link = one("#bidAiImageDownload");
      const name = attachment.file.name || "图片";
      one("#bidAiImageName").textContent = name;
      one("#bidAiImageMeta").textContent = formatAiFileSize(attachment.file.size) + " · 图片预览";
      one("#bidAiImageError").classList.add("hidden");
      image.classList.remove("hidden");
      image.alt = name;
      image.src = attachment.previewUrl;
      link.href = attachment.previewUrl;
      link.download = name;
      one("#bidAiImageDialog").showModal();
      return;
    }
    state.aiAttachmentTabs.forEach(function (entry, token) {
      if (entry.tab.closed) state.aiAttachmentTabs.delete(token);
    });
    const token = Array.from(window.crypto.getRandomValues(new Uint32Array(4)), function (part) {
      return part.toString(16).padStart(8, "0");
    }).join("");
    const tab = window.open("file-preview.html?profile=ai-attachment&transfer=" + token, "_blank");
    if (!tab) {
      toast("未能打开预览页，请允许打开新标签页后重试", "warning", "#bidAiPanel");
      return;
    }
    state.aiAttachmentTabs.set(token, { tab: tab, file: attachment.file });
  }

  function sendAiAttachmentToPreview(event) {
    const data = event.data;
    const origin = window.origin || window.location.origin;
    const localFile = window.location.protocol === "file:";
    if (!data || data.type !== "bidding-attachment-ready" || event.origin !== origin) return;
    const entry = state.aiAttachmentTabs.get(data.token);
    if (!entry || event.source !== entry.tab) return;
    state.aiAttachmentTabs.delete(data.token);
    entry.tab.postMessage({ type: "bidding-attachment-file", token: data.token, file: entry.file }, localFile || origin === "null" ? "*" : origin);
  }

  function aiChangeExcerpt(text, limit = 48) {
    const value = text.replace(/\s+/g, " ").trim();
    return "「" + (value.length > limit ? value.slice(0, limit) + "…" : value) + "」";
  }

  function aiChangeDetails(edits, blocks = []) {
    const changes = new Set();
    const focuses = new Set();
    const overviews = new Set();
    const wording = new Set();
    let wordingCount = 0;
    let hasIntroduction = false;
    const firstParagraph = blocks.find(function (block) { return block.paragraph; });
    edits.forEach(function (edit) {
      edit.replacements.forEach(function (replacement) {
        const before = edit.text.slice(replacement.start, replacement.end);
        const after = replacement.text;
        if (before === after) return;
        if (!before) {
          let added = after;
          Object.values(aiChapterIntroductionNotes).forEach(function (note) {
            if (replacement.start !== 0 || !firstParagraph || aiBlockKey(firstParagraph) !== aiBlockKey(edit)) return;
            const candidate = [note.text, aiCondensedText(note.text)].find(function (text) { return added.includes(text); });
            if (!candidate) return;
            changes.add(note.change);
            focuses.add(note.focus);
            overviews.add(note.overview);
            hasIntroduction = true;
            added = added.replace(candidate, "");
          });
          const focusNote = "本次重点整理问题描述与后续核查要点的对应关系。";
          if (added.includes(focusNote)) {
            changes.add("补充本次整理重点的说明，将问题描述与后续核查要点的对应关系作为关注方向。");
            focuses.add("明确问题与核查要点的关联，便于继续核对各项风险。");
            overviews.add("补充问题描述与核查要点的对应说明");
            added = added.replace(focusNote, "");
          }
          if (added.trim()) {
            const position = replacement.start === 0 ? "段首" : replacement.start === edit.text.length ? "段末" : "正文中";
            changes.add("在" + position + "新增说明，内容涉及" + aiChangeExcerpt(added) + "。");
            focuses.add("补入" + aiChangeExcerpt(added, 32) + "相关说明。");
            overviews.add("补充" + aiChangeExcerpt(added, 24) + "相关内容");
          }
        } else if (!after) {
          changes.add("删去" + aiChangeExcerpt(before) + "相关文字。");
          focuses.add("正文移除上述文字，相关表述以删减后的内容为准。");
          overviews.add("删去" + aiChangeExcerpt(before, 24) + "相关文字");
        } else if (before.replace(/\s+/g, "") === after.replace(/\s+/g, "")) {
          changes.add("调整" + aiChangeExcerpt(after, 32) + "相关文字的分行与间距，文字内容保持一致。");
          focuses.add("让段内层次更便于阅读和逐项核对。");
          overviews.add("调整段内分行与间距");
        } else if (aiCondensedText(before) === after || aiEditedText(before, aiStyleReplacements(before, "formal")) === after) {
          wordingCount += 1;
          if (wording.size < 3) wording.add("将" + aiChangeExcerpt(before, 32) + "调整为" + aiChangeExcerpt(after, 32));
          focuses.add("采用更直接的书面表达，便于阅读具体业务说明。");
          overviews.add("压缩或规范原有措辞，并列明具体用词变化");
        } else {
          const target = edit.tableRows ? "表格单元格中的" : edit.selected ? "所选内容中的" : "正文中的";
          changes.add("将" + target + aiChangeExcerpt(before) + "改为" + aiChangeExcerpt(after) + "。");
          focuses.add("以" + aiChangeExcerpt(after, 36) + "作为调整后的具体表述。");
          overviews.add("将" + aiChangeExcerpt(before, 20) + "调整为" + aiChangeExcerpt(after, 20));
        }
      });
    });
    if (wordingCount) changes.add("调整 " + wordingCount + " 处措辞：" + Array.from(wording).join("；") +
      (wordingCount > wording.size ? "；其余同类措辞同步调整。" : "。"));
    return { changes: Array.from(changes), focuses: Array.from(focuses), overviews: Array.from(overviews), hasIntroduction: hasIntroduction };
  }

  function aiChangeContext(blocks) {
    const topics = new Set();
    blocks.forEach(function (block) {
      if (!block.paragraph) return;
      const match = block.text.match(/^([^：:\n]{2,20})[：:]/);
      if (match) topics.add(match[1].trim());
    });
    return Array.from(topics).slice(0, 6).join("、");
  }

  function aiModificationSummary(plan) {
    const edits = plan.edits.filter(function (edit) {
      return aiEditedText(edit.text, edit.replacements) !== edit.text;
    }).sort(function (left, right) { return left.pageIndex - right.pageIndex || left.blockIndex - right.blockIndex; });
    const scopeBlocks = edits.length ? edits : plan.edits;
    const first = scopeBlocks[0];
    const commonSection = first.sections.findLast(function (section) {
      return scopeBlocks.every(function (block) { return block.sections.some(function (item) { return item.key === section.key; }); });
    });
    const pageNumbers = scopeBlocks.map(function (block) { return block.pageNumber; });
    const firstPage = Math.min(...pageNumbers);
    const lastPage = Math.max(...pageNumbers);
    const groups = new Map();
    const chapter = plan.previewChapter || plan.chapter;
    const chapterGroups = new Map();
    chapter?.groups.forEach(function (group) {
      group.blocks.forEach(function (block) { chapterGroups.set(aiBlockKey(block), group); });
    });
    edits.forEach(function (edit) {
      const section = edit.sections.at(-1);
      const group = chapterGroups.get(aiBlockKey(edit));
      const key = group || section?.key || "body";
      if (!groups.has(key)) groups.set(key, { title: group?.title || section?.title || "正文内容", blocks: group?.blocks || [], edits: [] });
      groups.get(key).edits.push(edit);
    });
    const grouped = Array.from(groups.values());
    const overviewItems = new Set();
    const points = grouped.map(function (group) {
      const details = aiChangeDetails(group.edits, group.blocks);
      if (details.overviews.length) overviewItems.add(details.overviews[0]);
      const context = details.hasIntroduction ? aiChangeContext(group.blocks) : "";
      return { title: group.title, detail: details.changes.join(""), focus: details.focuses.join(""),
        context: context ? "本节原有内容涉及：" + context + "。本次通过上述导语说明阅读重点。" : "" };
    });
    if (!edits.length) points.push({ title: "正文无需更改", detail: "本次未产生需要应用的内容变更。" });
    const highlights = Array.from(overviewItems);
    let overview = edits.length ? "本次拟调整 " + grouped.length + " 个小节，共涉及 " + edits.length + " 处内容。重点是：" +
      highlights.slice(0, 4).join("；") + "。" + (highlights.length > 4 ? "其余具体调整列于下方对应章节。" : "") :
      "本次未产生正文变更，可确认保留当前内容。";
    return {
      scope: [commonSection?.title || "正文内容", "第 " + firstPage + (firstPage === lastPage ? "" : "–" + lastPage) + " 页",
        edits.length ? edits.length + " 处修改" : "正文无需更改"].join(" · "),
      overview: overview,
      points: points
    };
  }

  function renderAiModificationSummary(summary) {
    return '<div class="bid-ai-change-summary"><section><strong>概述</strong><p>' + escapeHtml(summary.overview) +
      '</p></section><section><strong>主要修改要点</strong><ul>' + summary.points.map(function (point) {
        return '<li><strong>' + escapeHtml(point.title) + '</strong><p class="bid-ai-change-detail">' + escapeHtml(point.detail) + '</p>' +
          (point.context ? '<p>' + escapeHtml(point.context) + '</p>' : '') +
          (point.focus ? '<p><span class="bid-ai-change-focus-label">调整后重点：</span>' + escapeHtml(point.focus) + '</p>' : '') + '</li>';
      }).join("") + '</ul></section></div>';
  }

  function cancelAiDraft() {
    const chat = state.aiChat;
    if (!chat.draft) {
      appendAiMessage("当前没有待确认的修改。");
      return;
    }
    setAiDraftStatus(chat.draft, "已取消", "gray");
    chat.draft = null;
    syncAiComposer();
    appendAiMessage("已取消此次修改。");
  }

  function renderAiCardSummary({ title, fileLabel, status, tone, scope }) {
    return '<summary class="bid-ai-draft-summary"><span class="bid-ai-draft-head"><span><strong>' +
      escapeHtml(title) + '</strong>' + (fileLabel ? '<small>' + escapeHtml(fileLabel) + '</small>' : '') +
      '</span><span class="bid-ai-draft-head-end"><span class="bid-ai-draft-status status-tag ' +
      tone + '" aria-live="polite">' + escapeHtml(status) + '</span>' +
      '<svg class="bid-ai-draft-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span></span>' +
      '<span class="bid-ai-draft-scope">' + escapeHtml(scope) + '</span></summary>';
  }

  function collapseAiResults(chat) {
    all("[data-ai-current-result]", chat.messages).forEach(function (result) {
      result.open = false;
      result.removeAttribute("data-ai-current-result");
    });
  }

  function showAiDraft(plan, pages, version, materials, recordedStatus, chat = state.aiChat) {
    const file = data[chat.documentId];
    const fileName = file.fileName || file.name;
    const message = appendAiMessage("", chat);
    const summary = aiModificationSummary(plan);
    const status = recordedStatus || "待确认";
    const statusTone = recordedStatus ? (status === "已保存" ? "green" : "gray") : "orange";
    message.classList.add("bid-ai-draft-message");
    const content = one(".bid-ai-message-avatar + div", message);
    const fileLabel = recordedStatus ? fileName : fileName + " · " + version.number;
    content.innerHTML =
      '<details class="bid-ai-draft-disclosure"' + (recordedStatus ? "" : " open data-ai-current-result") + '>' +
      renderAiCardSummary({ title: "修改确认", fileLabel: fileLabel, status: status, tone: statusTone, scope: "修改范围：" + summary.scope }) +
      renderAiModificationSummary(summary) + "</details>";
    if (recordedStatus) return;
    const draft = { documentId: chat.documentId, versionId: version.id, fileName: fileName, pages: pages,
      edits: plan.edits, chapter: plan.chapter, previewChapter: plan.previewChapter, previewBlocks: plan.previewBlocks,
      materials: materials, reference: plan.reference, request: plan.request, message: message };
    one(".bid-ai-draft-disclosure", message).insertAdjacentHTML("beforeend", '<div class="bid-ai-draft-actions">' +
      '<button type="button" class="primary-btn compact-btn" data-ai-draft-action="confirm"><span class="btn-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg></span><span>确认修改</span></button>' +
      '<button type="button" class="secondary-btn compact-btn" data-ai-draft-action="adjust"><span class="btn-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 5.5l5 5M5 19l4-.8 10-10a2.8 2.8 0 0 0-4-4l-10 10L5 19Z"/></svg></span><span>继续调整</span></button>' +
      '<button type="button" class="ghost-btn compact-btn" data-ai-draft-action="cancel"><span class="btn-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></span><span>取消修改</span></button></div>');
    chat.draft = draft;
    chat.lastScope = { chapter: draft.chapter, edits: draft.edits };
    one('[data-ai-draft-action="confirm"]', message).addEventListener("click", function () {
      if (chat === state.aiChat && chat.draft === draft && !chat.run) sendAiDraftCommand("确认修改", "confirm");
    });
    one('[data-ai-draft-action="adjust"]', message).addEventListener("click", function () {
      if (chat !== state.aiChat || chat.draft !== draft || chat.run) return;
      if (draft.reference) draft.adjustingReference = true;
      const input = one("#bidAiInput");
      input.placeholder = "继续调整当前修改方案，例如「再简洁一点」";
      input.focus();
    });
    one('[data-ai-draft-action="cancel"]', message).addEventListener("click", function () {
      if (chat === state.aiChat && chat.draft === draft && !chat.run) sendAiDraftCommand("取消修改", "cancel");
    });
    if (chat === state.aiChat) syncAiComposer();
  }

  function showAiAnalysis(analysis, chat = state.aiChat, open = true) {
    const message = appendAiMessage("", chat);
    message.classList.add("bid-ai-draft-message");
    one(".bid-ai-message-avatar + div", message).innerHTML =
      '<details class="bid-ai-draft-disclosure"' + (open ? " open data-ai-current-result" : "") + '>' +
      renderAiCardSummary({ title: "章节分析", status: "只读", tone: "blue", scope: analysis.title }) + '<div class="bid-ai-analysis">' +
      '<strong>章节结构与正文要点</strong><ol>' + analysis.groups.map(function (group) {
        return "<li><strong>" + escapeHtml(group.title) + "</strong>" +
          (group.excerpt ? "<p>" + escapeHtml(group.excerpt) + "</p>" : "") + "</li>";
      }).join("") + '</ol><p>如需调整，可先核对各节的流程、职责与验证要求，再把重复的说明合并到对应小节。</p></div></details>';
  }

  function formatAiFileSize(size) {
    if (!size) return "0 KB";
    if (size < 1024 * 1024) return Math.max(1, Math.round(size / 1024)) + " KB";
    return (size / 1024 / 1024).toFixed(1) + " MB";
  }

  function aiAttachmentContent(attachment) {
    const name = escapeHtml(attachment.file.name || "附件");
    const thumbnail = attachment.type === "image"
      ? '<img src="' + escapeHtml(attachment.previewUrl) + '" alt="' + name + '" />'
      : window.BiddingFileIcons.markup(attachment.file.name, "compact-file-icon");
    return thumbnail + '<span class="bid-ai-attachment-info"><strong title="' + name + '">' +
      name + '</strong><span>' + formatAiFileSize(attachment.file.size) + '</span></span>';
  }

  function syncAiComposer() {
    const chat = state.aiChat;
    const input = one("#bidAiInput");
    const button = one("#sendBidAiMessage");
    const hasContent = Boolean(input.value.trim() || chat.attachments.length);
    const stopping = Boolean(chat.run && !hasContent);
    button.classList.toggle("is-stopping", stopping);
    button.disabled = !stopping && !hasContent;
    button.title = stopping ? "停止生成" : "发送";
    button.setAttribute("aria-label", button.title);
    one("[data-ai-send-icon]", button).classList.toggle("hidden", stopping);
    one("[data-ai-stop-icon]", button).classList.toggle("hidden", !stopping);
    one("span", button).textContent = stopping ? "停止" : "发送";
    const draft = chat.draft;
    if (draft) {
      all("[data-ai-draft-action]", draft.message).forEach(function (action) { action.disabled = Boolean(chat.run); });
    }
    input.placeholder = draft && !chat.run ? "可回复「确认修改」，也可继续描述调整要求" : "描述你希望如何修改当前标书";
    const hint = chat.run
      ? (hasContent ? "Enter 发送补充要求 · Esc 停止" : "思考中，可继续输入并发送补充要求")
      : (draft ? "当前修改待确认 · Enter 发送" : "Enter 发送 · 支持粘贴图片和附件");
    one("#bidAiInputHint").textContent = chat.attachments.length
      ? "已添加 " + chat.attachments.length + " 个附件 · " + hint : hint;
  }

  function renderAiAttachments() {
    const attachments = state.aiChat.attachments;
    const preview = one("#bidAiAttachmentPreview");
    preview.innerHTML = "";
    preview.classList.toggle("hidden", !attachments.length);
    attachments.forEach(function (attachment) {
      const chip = document.createElement("div");
      chip.className = "bid-ai-attachment-chip";
      chip.innerHTML = aiAttachmentContent(attachment) +
        '<button class="bid-ai-attachment-remove" type="button" title="移除附件" aria-label="移除附件"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>';
      one(".bid-ai-attachment-remove", chip).addEventListener("click", function () { removeAiAttachment(attachment); });
      preview.appendChild(chip);
    });
    syncAiComposer();
  }

  function addAiAttachments(files) {
    const attachments = state.aiChat.attachments;
    const accepted = one("#bidAiFileInput").accept.toLowerCase().split(",");
    let rejected = 0;
    let overLimit = false;
    for (const file of files) {
      const image = file.type.startsWith("image/") || /\.(?:png|jpe?g|gif|webp|bmp|svg|avif|ico|tiff?|heic)$/i.test(file.name);
      const extension = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
      if (!image && !accepted.includes(extension)) {
        rejected += 1;
        continue;
      }
      if (attachments.length >= 6) {
        overLimit = true;
        break;
      }
      attachments.push({ file: file, type: image ? "image" : "file", previewUrl: image ? URL.createObjectURL(file) : "" });
    }
    renderAiAttachments();
    if (overLimit || rejected) {
      const messages = [];
      if (overLimit) messages.push("每条消息最多添加 6 个图片或附件");
      if (rejected) messages.push(rejected + " 个文件的格式暂不支持");
      toast(messages.join("，"), "warning", "#bidAiComposer");
    }
  }

  function removeAiAttachment(attachment) {
    const attachments = state.aiChat.attachments;
    const index = attachments.indexOf(attachment);
    if (index < 0) return;
    if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    attachments.splice(index, 1);
    renderAiAttachments();
  }

  function readAiClipboardFiles(data) {
    const itemFiles = Array.from(data.items || []).filter(function (item) { return item.kind === "file"; })
      .map(function (item) { return item.getAsFile(); }).filter(Boolean);
    const files = itemFiles.length ? itemFiles : Array.from(data.files || []);
    const unique = new Map();
    files.forEach(function (file) {
      const key = JSON.stringify([file.name, file.size, file.type, file.lastModified]);
      unique.set(key, file);
    });
    return Array.from(unique.values());
  }

  function handleAiPaste(event) {
    const data = event.clipboardData;
    if (!data) return;
    const files = readAiClipboardFiles(data);
    if (!files.length) {
      const hasFile = Array.from(data.types || []).includes("Files") ||
        Array.from(data.items || []).some(function (item) { return item.kind === "file"; });
      if (hasFile || /<img\b/i.test(data.getData("text/html"))) {
        toast("剪贴板未提供可读取的文件，可使用图片或附件按钮选择文件", "warning", "#bidAiComposer");
      }
      return;
    }
    event.preventDefault();
    addAiAttachments(files);
    const text = data.getData("text/plain").split(/\r?\n/).filter(function (line) {
      const value = line.trim().replace(/^"|"$/g, "");
      return !files.some(function (file) {
        return value === file.name || (/^(?:file:|[a-z]:[\\/]|\\\\)/i.test(value) &&
          value.split(/[\\/]/).pop() === file.name);
      });
    }).join("\n");
    const input = event.currentTarget;
    if (text.trim()) input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
    syncAiComposer();
  }

  function scrollAiChatToBottom(chat) {
    if (chat !== state.aiChat || !one("#bidAiPanel").classList.contains("open")) return;
    const lastMessage = chat.messages.lastElementChild;
    window.requestAnimationFrame(function () {
      if (chat !== state.aiChat || chat.messages.lastElementChild !== lastMessage ||
        !one("#bidAiPanel").classList.contains("open")) return;
      const body = one("#bidAiChatBody");
      body.scrollTop = body.scrollHeight;
    });
  }

  const aiStepDurations = [1600, 1800, 2400];
  const chatFeeds = new WeakMap();
  function appendAiThinking(request, reference, attachments = [], readOnly = false) {
    const message = appendAiMessage("");
    message.classList.add("bid-ai-thinking-message");
    one(".bid-ai-message-avatar + div", message).innerHTML =
      '<details class="bid-ai-thinking" open><summary><i class="bid-ai-thinking-indicator" aria-hidden="true"></i>' +
      '<strong class="bid-ai-thinking-title" aria-live="polite">思考中</strong><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></summary>' +
      '<div class="ai-chat-feed"></div></details>';
    const scope = reference?.location || (state.activeId === "technical" ? "技术标" : "商务标") + "正文";
    const focus = request ? "「" + request.slice(0, 42) + (request.length > 42 ? "…" : "") + "」" : "本次上传的素材";
    const steps = [
      ["我先核对本次要求" + focus + "，确定处理范围。", attachments.length ? "整理 " + attachments.length + " 份附件与输入内容" : "提取本次要求"],
      ["接下来对照" + scope + "，查看与要求有关的上下文。", reference ? "定位选中的原文" : "查找相关正文段落"],
      [readOnly ? "我会结合找到的内容整理答复，保留现有正文。" : "我会先整理可供核对的内容，涉及正文修改时由你确认。", readOnly ? "归纳分析结果" : "整理处理建议"]
    ];
    const feed = window.BiddingAiProcess.create(one(".ai-chat-feed", message), steps, true);
    chatFeeds.set(message, feed);
    return message;
  }

  function startAiRun(request, attachments, version, readOnly, reference) {
    const chat = state.aiChat;
    const message = appendAiThinking(request, reference, attachments, readOnly);
    const pages = all(".bid-page-content", pagesRoot());
    chat.run = { chat: chat, request: request, attachments: attachments, guides: [], message: message, timer: 0, readOnly: readOnly, reference: reference,
      documentId: chat.documentId, versionId: version.id, activePage: state.activePage, lastScope: chat.lastScope,
      pages: pages.map(cleanDocumentClone), blocks: aiDocumentBlocks(pages) };
    scheduleAiRun(chat.run, 0);
    syncAiComposer();
  }

  function setAiRunStep(run, step) {
    chatFeeds.get(run.message).show(step);
  }

  function scheduleAiRun(run, step) {
    window.clearTimeout(run.timer);
    setAiRunStep(run, step);
    run.timer = window.setTimeout(function () {
      if (run.chat.run !== run) return;
      if (step < aiStepDurations.length - 1) scheduleAiRun(run, step + 1);
      else finishAiRun(run);
    }, aiStepDurations[step]);
  }

  function completeAiRunDisplay(run, stopped) {
    window.clearTimeout(run.timer);
    run.chat.run = null;
    finishAiThinkingRecord(run.message, stopped);
    if (run.chat === state.aiChat) syncAiComposer();
  }

  function stopAiRun(restoreFocus = false) {
    const run = state.aiChat?.run;
    if (!run) return;
    completeAiRunDisplay(run, true);
    if (restoreFocus) one("#bidAiInput").focus();
  }

  function availableAiExamples() {
    return data === sourceData && state.activeId === "technical";
  }

  function aiDocumentChats() {
    const documentId = state.activeId;
    if (!state.aiChatsByDocument.has(documentId)) {
      state.aiChatsByDocument.set(documentId, { chats: [], selected: null, pages: null, examplesOpened: false });
    }
    return state.aiChatsByDocument.get(documentId);
  }

  function createAiChat(group) {
    const messages = document.createElement("div");
    messages.className = "bid-ai-messages";
    messages.setAttribute("role", "log");
    messages.setAttribute("aria-label", "编辑记录");
    const item = document.createElement("div");
    item.className = "bid-ai-chat-tab-item";
    item.setAttribute("role", "presentation");
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "bid-ai-chat-tab";
    tab.id = "bidAiChatTab" + (++aiChatSequence);
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", "bidAiChatBody");
    tab.setAttribute("aria-keyshortcuts", "F2 Delete");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "bid-ai-chat-tab-delete";
    remove.title = "删除会话";
    remove.tabIndex = -1;
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    item.append(tab, remove);
    const chat = { documentId: state.activeId, item: item, tab: tab, remove: remove, messages: messages, input: "", scrollTop: null,
      titleInput: null, renamed: false, attachments: [], sentAttachments: [], draft: null, lastScope: null, run: null };
    setAiChatTitle(chat, "新会话");
    tab.addEventListener("click", function () { selectAiChat(chat); });
    tab.addEventListener("dblclick", function () { renameAiChat(chat); });
    remove.addEventListener("click", function () { requestDeleteAiChat(chat); });
    group.chats.push(chat);
    return chat;
  }

  function setAiChatTitle(chat, title) {
    const words = Array.from(title.replace(/\s+/g, " ").trim());
    chat.title = words.length > 48 ? words.slice(0, 47).join("") + "…" : words.join("");
    chat.tab.textContent = chat.title;
    chat.tab.title = chat.title + " · 双击改名";
    chat.remove.setAttribute("aria-label", "删除会话「" + chat.title + "」");
  }

  function finishAiChatRename(chat, save) {
    const field = chat.titleInput;
    if (!field) return;
    chat.titleInput = null;
    const title = field.value.replace(/\s+/g, " ").trim();
    if (save && title && title !== chat.title) {
      chat.renamed = true;
      setAiChatTitle(chat, title);
    }
    field.remove();
    chat.tab.classList.remove("hidden");
  }

  function renameAiChat(chat) {
    if (chat !== state.aiChat || chat.titleInput) return;
    const field = document.createElement("input");
    field.type = "text";
    field.className = "bid-ai-chat-tab-rename";
    field.setAttribute("aria-label", "会话名称");
    field.value = chat.title;
    chat.titleInput = field;
    field.addEventListener("blur", function () { finishAiChatRename(chat, true); });
    field.addEventListener("keydown", function (event) {
      // Esc belongs to the inline rename and should not stop AI generation.
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229 || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      finishAiChatRename(chat, event.key === "Enter");
      chat.tab.focus({ preventScroll: true });
    });
    chat.tab.classList.add("hidden");
    chat.item.insertBefore(field, chat.remove);
    field.focus({ preventScroll: true });
    field.select();
    showAiChatTab(chat.item);
  }

  function requestDeleteAiChat(chat) {
    const dialog = one("#bidAiDeleteChat");
    if (dialog.open) return;
    state.aiChatToDelete = chat;
    one("#bidAiDeleteChatName").textContent = chat.title;
    dialog.returnValue = "";
    dialog.showModal();
  }

  function deleteAiChat(chat) {
    const group = state.aiChatsByDocument.get(chat.documentId);
    const index = group.chats.indexOf(chat);
    if (index === -1) return;
    if (chat.run) completeAiRunDisplay(chat.run, true);
    const urls = new Set(chat.attachments.concat(chat.sentAttachments).map(function (attachment) { return attachment.previewUrl; }));
    urls.forEach(function (url) { if (url.startsWith("blob:")) URL.revokeObjectURL(url); });
    group.chats.splice(index, 1);
    group.examplesOpened = true;
    chat.item.remove();
    if (group.selected !== chat) {
      if (state.aiChat === group.selected) state.aiChat.tab.focus({ preventScroll: true });
      return;
    }
    const neighbor = group.chats[Math.min(index, group.chats.length - 1)];
    if (chat !== state.aiChat) {
      group.selected = neighbor || null;
      return;
    }
    const next = neighbor || createAiChat(group);
    selectAiChat(next);
    next.tab.focus({ preventScroll: true });
  }

  function rememberAiChatScroll(chat) {
    if (!one("#bidAiPanel").classList.contains("open")) return;
    const body = one("#bidAiChatBody");
    chat.scrollTop = body.scrollHeight - body.scrollTop <= body.clientHeight + 4 ? null : body.scrollTop;
  }

  function restoreAiChatScroll(chat) {
    const body = one("#bidAiChatBody");
    body.scrollTop = chat.scrollTop ?? body.scrollHeight;
  }

  function showAiChatTab(item) {
    const strip = one("#bidAiChatTabs");
    const bounds = strip.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    if (rect.left < bounds.left) strip.scrollLeft -= bounds.left - rect.left;
    else if (rect.right > bounds.right) strip.scrollLeft += rect.right - bounds.right;
  }

  function selectAiChat(chat) {
    const previous = state.aiChat;
    if (chat === previous || chat.documentId !== state.activeId) return;
    const input = one("#bidAiInput");
    const tabs = one("#bidAiChatTabs");
    if (previous) {
      finishAiChatRename(previous, true);
      rememberAiChatScroll(previous);
      previous.input = input.value;
      previous.messages.remove();
      if (previous.documentId !== chat.documentId) tabs.replaceChildren();
    }
    const group = aiDocumentChats();
    state.aiChat = group.selected = chat;
    group.chats.forEach(function (item) {
      if (item.item.parentElement !== tabs) tabs.appendChild(item.item);
      item.tab.setAttribute("aria-selected", String(item === chat));
      item.tab.tabIndex = item === chat ? 0 : -1;
    });
    showAiChatTab(chat.item);
    const body = one("#bidAiChatBody");
    body.setAttribute("aria-labelledby", chat.tab.id);
    body.appendChild(chat.messages);
    input.value = chat.input;
    one("#bidAiWelcome").classList.toggle("hidden", Boolean(chat.messages.childElementCount));
    validateAiChatDraft(chat);
    renderAiAttachments();
    restoreAiChatScroll(chat);
  }

  function handleAiChatTabKeys(event) {
    if (!event.target.matches('[role="tab"]')) return;
    if (event.key === "F2" || event.key === "Delete") {
      event.preventDefault();
      if (event.key === "F2") renameAiChat(state.aiChat);
      else requestDeleteAiChat(state.aiChat);
      return;
    }
    const chats = aiDocumentChats().chats;
    const current = chats.indexOf(state.aiChat);
    const nextByKey = { ArrowLeft: (current + chats.length - 1) % chats.length,
      ArrowRight: (current + 1) % chats.length, Home: 0, End: chats.length - 1 };
    if (!Object.hasOwn(nextByKey, event.key)) return;
    event.preventDefault();
    const chat = chats[nextByKey[event.key]];
    selectAiChat(chat);
    chat.tab.focus({ preventScroll: true });
  }

  function ensureAiChat(includeExamples) {
    const group = aiDocumentChats();
    const chat = group.selected || createAiChat(group);
    selectAiChat(chat);
    if (includeExamples && availableAiExamples() && !group.examplesOpened) {
      group.examplesOpened = true;
      if (group.chats.length === 1 && !chat.messages.childElementCount && !chat.renamed) {
        seedAiExampleHistory();
        setAiChatTitle(chat, "技术标修改");
      }
    }
  }

  function openAiAssistant(includeExamples) {
    const previous = state.aiChat;
    setAiPanel(true);
    ensureAiChat(includeExamples);
    if (state.aiChat === previous) {
      validateAiChatDraft(previous);
      restoreAiChatScroll(previous);
    }
  }

  function startAiChat() {
    selectAiChat(createAiChat(aiDocumentChats()));
    one("#bidAiInput").focus();
  }

  function aiExampleMaterials() {
    const workbook = Uint8Array.from(window.atob(window.BidWritingExampleWorkbook), function (character) {
      return character.charCodeAt(0);
    });
    return [{
      type: "image", file: { name: "投标知识库业务关系图.svg", size: 2164 },
      previewUrl: "../assets/knowledge-files/knowledge-source-sample.svg"
    }, {
      type: "file", previewUrl: "",
      file: new File([workbook], "投标知识库资料清单.xlsx", {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      })
    }];
  }

  function finishAiThinkingRecord(message, stopped = false, amended = false) {
    const details = one(".bid-ai-thinking", message);
    const feed = chatFeeds.get(message);
    details.open = !feed.following;
    details.classList.add(stopped ? "stopped" : "complete");
    one(".bid-ai-thinking-title", details).textContent = amended ? "已收到补充要求" : stopped ? "已停止生成" : "思考过程";
    feed.finish(amended ? "将结合补充要求继续处理。" : stopped ? "本次执行已停止。" : "", stopped ? "stopped" : "success");
  }

  function aiExampleChapterBlocks() {
    const example = document.createElement("div");
    const start = data.technical.outline.find(function (item) { return /^第一章/.test(item.title); }).page;
    const end = data.technical.outline.find(function (item) { return /^第二章/.test(item.title); }).page;
    example.innerHTML = data.technical.pages.filter(function (page) { return page.number >= start && page.number <= end; })
      .map(function (page) { return pageMarkup(page, page.html); }).join("");
    return aiDocumentBlocks(all(".bid-page-content", example));
  }

  function appendAiExampleTurn(request, guides = [], stopped = false, reference) {
    appendAiUserMessage(request, [], false, reference);
    const thinking = appendAiThinking(request, reference);
    guides.forEach(function (guide) { appendAiUserMessage(guide, [], true); });
    if (stopped) setAiRunStep({ message: thinking }, 1);
    finishAiThinkingRecord(thinking, stopped);
  }

  function appendAiReferenceExample(blocks) {
    const source = "接口稳定性与数据一致性是运维关键";
    const block = blocks.find(function (item) { return item.paragraph && item.text.includes(source); });
    if (!block) return;
    const section = block.sections[block.sections.length - 1]?.title;
    const reference = {
      location: [data.technical.fileName, section, "第 " + block.pageNumber + " 页"].filter(Boolean).join(" · "),
      text: block.text,
      segments: [{ ...block, selected: { start: 0, end: block.text.length } }]
    };
    const request = "保留系统名称，把这段里的「" + source + "」改为「运维工作应重点保障接口稳定性和数据一致性」。";
    const plan = planAiRun({ request: request, guides: [], reference: reference }, blocks);
    if (!plan.edits) return;
    appendAiExampleTurn(request, [], false, reference);
    showAiDraft(plan, [], null, [], "已保存");
    appendAiUserMessage("确认修改。", []);
    appendAiMessage("已保存这段修改。");
  }

  function seedAiExampleHistory() {
    const chat = state.aiChat;
    const materials = aiExampleMaterials();
    chat.sentAttachments.push(...materials);
    appendAiUserMessage("我先发两份参考素材。", materials);
    appendAiMessage("已收到图片和 Excel，可点击卡片查看原件。");

    const reference = aiExampleChapterBlocks();
    const unclear = "帮我调整一下。";
    appendAiExampleTurn(unclear);
    const scopedExample = planAiRun({ request: unclear, guides: [], activePage: 5 }, reference);
    if (scopedExample.edits?.length) showAiDraft(scopedExample, [], null, [], "已生成");

    const request = "根据我给的素材，梳理第一章的所有内容。";
    const guides = ["重点梳理运维挑战。"];
    appendAiExampleTurn(request, guides);
    const initial = planAiRun({ request: request, guides: guides }, reference);
    if (initial.edits) {
      showAiDraft(initial, [], null, [], "已更新");
      const adjustment = "再简洁一点，保留原有技术事实。";
      appendAiExampleTurn(adjustment);
      const revised = planAiRun({ request: adjustment, guides: [] }, reference, initial);
      if (revised.edits) {
        showAiDraft(revised, [], null, [], "已保存");
        appendAiUserMessage("按这个版本保存。", []);
        appendAiMessage("已确认并保存修改。");
      }
    }

    const pages = all(".bid-page-content", pagesRoot());
    const blocks = aiDocumentBlocks(pages);
    const analysisRequest = "第二章节内容也再分析下。";
    appendAiExampleTurn(analysisRequest);
    const analysis = planAiRun({ request: analysisRequest, guides: [] }, blocks);
    if (analysis.analysis) showAiAnalysis(analysis.analysis, chat, false);
    else appendAiMessage(analysis.message);
    appendAiExampleTurn("试着重新梳理第二章的运维流程。", [], true);

    const cancelledRequest = "试试把第一章里的「模块化服务群」改成「模块化业务服务群」。";
    appendAiExampleTurn(cancelledRequest);
    const cancelled = planAiRun({ request: cancelledRequest, guides: [] }, reference);
    if (cancelled.edits) showAiDraft(cancelled, [], null, [], "已取消");
    appendAiUserMessage("这次先不改。", []);
    appendAiMessage("已取消此次修改。");

    appendAiReferenceExample(reference);

    const currentRequest = "还是按前面发的素材，梳理当前版本的第一章。";
    const version = currentAiVersion();
    if (!editableAiVersion(version)) {
      appendAiExampleTurn(currentRequest);
      appendAiMessage("当前版本不可编辑。");
      return;
    }
    let plan = planAiRun({ request: currentRequest, guides: [] }, blocks);
    let currentGuides = [];
    if (!plan.edits) {
      const focused = planAiRun({ request: currentRequest, guides: guides }, blocks);
      if (focused.edits) {
        plan = focused;
        currentGuides = guides;
      }
    }
    appendAiExampleTurn(currentRequest, currentGuides);
    if (plan.edits?.length) {
      plan.request = { request: currentRequest, guides: currentGuides, documentId: state.activeId, activePage: state.activePage };
      showAiDraft(plan, pages.map(cleanDocumentClone), version, materials);
    }
  }

  function aiCommand(request) {
    return request.replace(/[\s，,。.!！?？、”“「」]+/g, "");
  }

  function confirmsAiDraft(request) {
    const command = aiCommand(request);
    const confirmation = /^(?:好的?|可以|没问题|确认修改|确认)?(?:请)?(?:我确认|确认(?:本次|这次)?(?:修改|保存|应用|应用本次修改)?|同意(?:修改|应用|保存)|按(?:这|此)(?:个版本|一版|版|样|个方案)(?:保存|应用|修改)|保存(?:这版|这一版|这个版本|本次修改)?|应用(?:修改|本次修改|到正文)?|就按这版|就这么改)(?:吧|即可)?$/;
    const chat = state.aiChat;
    const directlyAfterPreview = chat.draft?.message === chat.messages.lastElementChild;
    return !/[?？]/.test(request) && (confirmation.test(command) ||
      (directlyAfterPreview && /^(?:好|好的|可以|可以了|没问题)$/.test(command)));
  }

  function cancelsAiEdit(request) {
    return /^(?:请|这次|本次)?(?:先)?(?:取消(?:这次|本次)?(?:修改|调整)?|放弃(?:这次|本次)?修改|别改了|不用改了|不要保存|不改|不修改|不保存)[吧了]?$/.test(aiCommand(request));
  }

  function pausesAiEdit(request) {
    return /^(?:请|先)?(?:不要|不用|别|不需要|暂不|不确认|不应用)/.test(aiCommand(request));
  }

  function aiSelectionReplacement(before, after, start) {
    let from = 0;
    let beforeEnd = before.length;
    let afterEnd = after.length;
    while (from < beforeEnd && from < afterEnd && before[from] === after[from]) from += 1;
    while (beforeEnd > from && afterEnd > from && before[beforeEnd - 1] === after[afterEnd - 1]) {
      beforeEnd -= 1;
      afterEnd -= 1;
    }
    return { start: start + from, end: start + beforeEnd, text: after.slice(from, afterEnd) };
  }

  function aiPreviewText(text, wholeParagraph) {
    const polished = aiEditedText(text, aiStyleReplacements(text, "formal"));
    const concise = aiCondensedText(polished);
    if (concise !== text) return concise;
    const structured = text.replace(/([。！？；])(?=[\p{L}\p{N}])/gu, "$1\n");
    if (structured !== text) return structured;
    return wholeParagraph && /[\p{Script=Han}]{3,}$/u.test(text) ? text + "。" : text;
  }

  function aiPreviewEdits(items) {
    const changed = items.filter(function (item) { return item.before !== item.after; });
    return (changed.length ? changed : items.slice(0, 1)).map(function ({ block, before, after }) {
      const replacements = before === after ? [] : [aiSelectionReplacement(before, after, block.selected?.start ?? 0)];
      return { ...block, replacements: replacements, after: aiEditedText(block.text, replacements), previewAfter: after };
    });
  }

  function aiFallbackPlan(run, blocks, context, previous) {
    const paragraphs = blocks.filter(function (block) { return block.paragraph; });
    const scoped = aiScopedBlocks(blocks, context);
    const last = previous || run.lastScope;
    let targets = scoped.located ? scoped.blocks.filter(function (block) { return block.paragraph; }) : [];
    if (!targets.length && last) {
      const previousLocation = last.chapter && aiScopedBlocks(blocks, last.chapter.title);
      targets = previousLocation?.located ? previousLocation.blocks.filter(function (block) { return block.paragraph; }) :
        paragraphs.filter(function (block) {
          return last.edits.some(function (edit) {
            return aiBlockKey(edit) === aiBlockKey(block) && edit.sections.at(-1)?.title === block.sections.at(-1)?.title;
          });
        });
    }
    if (!targets.length) {
      const page = run.activePage || 1;
      const nearest = paragraphs.reduce(function (closest, block) {
        return !closest || Math.abs(block.pageNumber - page) < Math.abs(closest.pageNumber - page) ? block : closest;
      }, null);
      if (!nearest) return { message: "当前文档没有可修改的正文。" };
      const section = nearest.sections.at(-1);
      targets = paragraphs.filter(function (block) { return section ? block.sections.at(-1)?.key === section.key : block.pageNumber === nearest.pageNumber; });
    }
    const items = targets.slice(0, 3).map(function (block) {
      return { block: block, before: block.text, after: aiPreviewText(block.text, true) };
    });
    const previewChapter = scoped.section ? aiChapterDraft(scoped) : null;
    return { edits: aiPreviewEdits(items), previewChapter: previewChapter, previewBlocks: items.map(function (item) { return item.block; }) };
  }

  function planAiReferencedEdit(run, reference, previous) {
    const requests = [run.request].concat(run.guides);
    const intent = requests.join(" ");
    if (cancelsAiEdit(requests[requests.length - 1])) return { message: "已取消修改。" };
    const previousEdits = new Map((previous?.reference === reference ? previous.edits : []).map(function (edit) {
      return [aiBlockKey(edit), edit];
    }));
    const segments = reference.segments.map(function (block) {
      const before = block.text.slice(block.selected.start, block.selected.end);
      return { block: block, before: before, after: previousEdits.get(aiBlockKey(block))?.previewAfter ?? before };
    });
    let instruction;
    for (const request of requests) {
      const explicit = parseAiEdit(request);
      const wording = request.match(/^(?:请)?(?:改成|改为|换成|替换为|新内容(?:是|为))\s*(.+)$/s);
      if (explicit && (explicit.source || explicit.paragraph || explicit.append)) instruction = explicit;
      else if (wording) instruction = { replacement: aiQuotedText(wording[1].trim().replace(/([”」』"])[。！!]+$/, "$1")) };
    }
    const current = segments.map(function (item) { return item.after; });
    if (instruction?.append) {
      segments[segments.length - 1].after += instruction.append;
    } else if (instruction?.paragraph) {
      const position = instruction.paragraph.match(aiParagraphPosition);
      const index = position[1] ? aiOrdinal(position[1]) - 1 : /最后|末尾/.test(position[0]) ? segments.length - 1 : 0;
      if (segments[index]) segments[index].after = instruction.replacement;
    } else if (instruction && (!instruction.source || /^(?:(?:框选|选中|引用)的?(?:文字|内容|这段)?|选区(?:内容)?|这(?:段|部分|几段)(?:内容|文字|话)?|这些内容|上述内容|该段(?:内容)?)$/.test(instruction.source))) {
      const lines = segments.length === 1 ? [instruction.replacement] : instruction.replacement.split(/\r?\n/);
      if (lines.length === segments.length) segments.forEach(function (item, index) { item.after = lines[index]; });
    } else if (instruction?.source) {
      const { source, replacement } = instruction;
      const targets = segments.filter(function (item) { return item.after.includes(source); });
      (instruction.all ? targets : targets.slice(0, 1)).forEach(function (item) {
        item.after = instruction.all ? item.after.split(source).join(replacement) : item.after.replace(source, function () { return replacement; });
      });
    } else if (aiRewriteIntent.test(intent) || aiConciseIntent.test(intent) || /润色|整理|梳理|正式|详细|展开|补充|具体|突出/.test(intent)) {
      const detail = /详细|展开|补充|具体|突出/;
      const wording = requests.findLast(function (request) { return aiConciseIntent.test(request) || detail.test(request); }) || intent;
      const style = aiConciseIntent.test(wording) ? "concise" : "formal";
      const [note, briefNote] = /资格|证明|核验|初评|公告/.test(reference.text)
        ? ["可逐项记录判断依据和材料来源，并将尚未核实的信息标注为待确认，便于后续复核。", "记录判断依据和材料来源，待核实事项标注为待确认。"]
        : ["可按顺序说明各环节的执行要求和核对结果，便于逐项跟进。", "逐项说明执行要求和核对结果。"];
      segments.forEach(function (item) {
        item.after = style === "concise" ? aiCondensedText(item.after) : aiEditedText(item.after, aiStyleReplacements(item.after, style));
        if (style === "concise") item.after = item.after.replace(note, briefNote);
      });
      if (style === "formal" && /详细|展开|补充|具体|突出|重新(?:编写|组织)|重写|梳理/.test(intent)) {
        const last = segments[segments.length - 1];
        const wantsDetail = detail.test(wording);
        if (last.after.trim().length >= 12 && !last.after.includes(note) &&
          (wantsDetail || segments.every(function (item, index) { return item.after === current[index]; }))) {
          last.after += (/[。；！？]\s*$/.test(last.after) ? "" : "。") + note;
        }
      }
    }
    if (segments.every(function (item, index) { return item.after === current[index]; })) {
      segments.forEach(function (item) {
        const { block } = item;
        item.after = aiPreviewText(item.after, block.paragraph && block.selected.start === 0 && block.selected.end === block.text.length);
      });
    }
    return { edits: aiPreviewEdits(segments), reference: reference };
  }

  function planAiRun(run, blocks, previous) {
    if (cancelsAiEdit(run.request)) return { message: "已取消修改。" };
    const update = parseAiEdit(run.request);
    const adjustsReference = previous?.reference && !update?.analysis &&
      !aiScopedBlocks(blocks, run.request).located &&
      (previous.adjustingReference || /^(?:请)?(?:再|继续|这段|这部分|改成|改为|换成)/.test(run.request));
    if (run.reference || adjustsReference) return planAiReferencedEdit(run, run.reference || previous.reference, previous);
    let instruction = update;
    let scope = update ? "" : run.request;
    let styles = [];
    for (const guide of run.guides) {
      if (pausesAiEdit(guide)) continue;
      const focus = guide.match(/^(?:请)?重点(?:梳理|整理|调整|关注)\s*(.+?)[。！!]*$/);
      if (instruction?.chapter && focus) {
        instruction = Object.assign({}, instruction, { focus: aiQuotedText(focus[1].trim()) });
        continue;
      }
      const next = parseAiEdit(guide);
      const wording = guide.match(/^(?:请)?(?:改成|改为|换成|替换为|新内容(?:是|为))\s*(.+)$/s);
      if (next && (!next.style || !instruction)) {
        instruction = next;
        scope = "";
        styles = [];
      } else if (wording && instruction && !instruction.style) {
        const text = aiQuotedText(wording[1].trim().replace(/([”」』"])[。！!]+$/, "$1"));
        instruction = Object.assign({}, instruction, instruction.append ? { append: text } : { replacement: text });
      } else {
        const search = aiScopedBlocks(blocks, guide);
        const hasScope = search.located || search.message || aiParagraphPosition.test(guide) ||
          /^(?:请)?(?:全部|所有|都)(?:都)?(?:修改|替换|改掉|改)?[。！!]*$/.test(guide);
        if (hasScope) {
          const paragraphOnly = !search.located && !search.message && aiParagraphPosition.test(guide);
          scope = paragraphOnly && scope ? scope + " " + guide : guide;
        }
        if (next && next.style) styles.push(next.style);
      }
    }
    const context = [instruction?.context, scope].filter(Boolean).join(" ");
    if (!instruction) return aiFallbackPlan(run, blocks, context, previous);
    const documentId = run.documentId || state.activeId;
    let plan = createAiEditPlan(instruction, blocks, scope, previous, documentId);
    for (const style of styles) {
      if (!plan.edits) break;
      const refinement = createAiEditPlan({ context: "再调整措辞", style: style }, blocks, "", plan, documentId);
      if (refinement.edits) plan = refinement;
    }
    if (plan.edits?.length || plan.analysis || instruction.analysis || plan.otherDocument) return plan;
    return aiFallbackPlan(run, blocks, context, previous);
  }

  function finishAiRun(run) {
    const chat = run.chat;
    const version = currentAiVersion();
    const activeDocument = run.documentId === state.activeId;
    let snapshot = activeDocument ? pagesForVersionSnapshot(run.documentId) :
      state.aiChatsByDocument.get(run.documentId).pages;
    completeAiRunDisplay(run, false);
    if (!version || (!run.readOnly && !editableAiVersion(version))) {
      expireAiDraft(null, chat);
      appendAiMessage("当前版本不可编辑。", chat);
      return;
    }
    if (!run.request && !run.guides.length) {
      appendAiMessage("已收到素材。", chat);
      return;
    }
    let blocks = run.blocks;
    let request = run;
    if (!matchesAiDraft(run, version, snapshot, chat.documentId)) {
      if (activeDocument) {
        blocks = aiDocumentBlocks(all(".bid-page-content", pagesRoot()));
      } else {
        snapshot = pagesForVersionSnapshot(run.documentId, version.id);
        const template = document.createElement("template");
        template.innerHTML = snapshot.map(function (html, index) { return pageMarkup(data[run.documentId].pages[index], html); }).join("");
        blocks = aiDocumentBlocks(all(".bid-page-content", template.content));
      }
      if (run.reference) {
        const reference = rebindAiReference(run.reference, blocks);
        if (!reference) {
          appendAiMessage("请重新框选要修改的正文。", chat);
          return;
        }
        request = { ...run, reference: reference };
      }
    }
    const previous = chat.draft;
    const canRefine = previous && matchesAiDraft(previous, version, snapshot, chat.documentId);
    const plan = planAiRun(request, blocks, canRefine ? previous : null);
    if (previous && (!canRefine || plan.edits?.length)) {
      setAiDraftStatus(previous, canRefine ? "已更新" : "已失效", "gray");
      chat.draft = null;
    }
    if (plan.edits?.length) {
      if (!editableAiVersion(version)) {
        appendAiMessage("当前版本不可编辑。", chat);
        return;
      }
      const refersToMaterials = /素材|材料|附件|所发的图片/.test([run.request].concat(run.guides).join(" "));
      const materials = refersToMaterials ? chat.sentAttachments.slice() : run.attachments;
      const retained = canRefine && plan.chapter && previous.chapter?.title === plan.chapter.title ? previous.materials : [];
      plan.request = aiRunRequest(request, plan.reference);
      showAiDraft(plan, snapshot, version, materials.length ? materials : retained, null, chat);
      return;
    }
    if (chat === state.aiChat) syncAiComposer();
    if (plan.analysis) showAiAnalysis(plan.analysis, chat);
    else appendAiMessage(plan.message, chat);
  }

  function sendAiDraftCommand(request, action) {
    const generating = Boolean(state.aiChat.run);
    appendAiUserMessage(request, []);
    if (generating) {
      if (action === "cancel") {
        stopAiRun();
        appendAiMessage("已停止生成。");
      } else {
        appendAiMessage("修改方案生成后，请核对要点再确认修改。");
      }
      return;
    }
    if (action === "cancel") cancelAiDraft();
    else applyAiDraft(currentAiVersion());
  }

  function sendAiMessage(fromKeyboard = false) {
    const chat = state.aiChat;
    const input = one("#bidAiInput");
    const request = input.value.trim();
    const attachments = chat.attachments;
    const run = chat.run;
    if (!request && !attachments.length) {
      if (!fromKeyboard) stopAiRun(true);
      return;
    }

    const confirmation = !attachments.length && confirmsAiDraft(request);
    const cancellation = !attachments.length && cancelsAiEdit(request);
    if (confirmation || cancellation) {
      input.value = "";
      syncAiComposer();
      sendAiDraftCommand(request, confirmation ? "confirm" : "cancel");
      input.focus();
      return;
    }
    collapseAiResults(chat);
    appendAiUserMessage(request, attachments, Boolean(run));
    chat.sentAttachments.push(...attachments);
    input.value = "";
    chat.attachments = [];
    renderAiAttachments();
    input.focus();

    if (run) {
      if (request) run.guides.push(request);
      run.attachments.push(...attachments);
      finishAiThinkingRecord(run.message, true, true);
      run.message = appendAiThinking(request || run.request, run.reference, run.attachments, run.readOnly);
      scheduleAiRun(run, 0);
      return;
    }
    const version = currentAiVersion();
    const readOnly = Boolean(parseAiEdit(request)?.analysis);
    if (!version || (!readOnly && !editableAiVersion(version))) {
      expireAiDraft();
      appendAiMessage("当前版本不可编辑。");
      return;
    }
    startAiRun(request, attachments, version, readOnly);
  }

  function decorateFigures() {
    all(".doc-figure", pagesRoot()).forEach(function (figure) {
      figure.setAttribute("contenteditable", "false");
      if (one(".doc-image-tools", figure)) return;
      const tools = document.createElement("span");
      tools.className = "doc-image-tools";
      tools.setAttribute("contenteditable", "false");
      tools.innerHTML = '<button type="button" data-image-size="small">窄版</button><button type="button" data-image-size="medium">适中</button><button type="button" data-image-size="wide">通栏</button><button type="button" data-image-action="delete">删除</button>';
      figure.appendChild(tools);
    });
  }

  function clearSelectedFigures(except) {
    all(".doc-figure.selected", pagesRoot()).forEach(function (figure) {
      if (figure !== except) figure.classList.remove("selected");
    });
  }

  function handleFigureAction(event) {
    const sizeButton = event.target.closest("[data-image-size]");
    const deleteButton = event.target.closest("[data-image-action='delete']");
    const figure = event.target.closest(".doc-figure");
    if (!figure) return false;
    clearSelectedFigures(figure);
    figure.classList.add("selected");
    if (sizeButton) {
      figure.classList.remove("size-small", "size-medium", "size-wide");
      figure.classList.add("size-" + sizeButton.getAttribute("data-image-size"));
      markDirty();
    }
    if (deleteButton) {
      figure.remove();
      markDirty();
    }
    return true;
  }

  function insertImageFile(file) {
    if (!file || !file.type || file.type.indexOf("image/") !== 0) return;
    const reader = new FileReader();
    reader.addEventListener("load", function () {
      const range = state.caretRange && rangeInsideEditor(state.caretRange) ? state.caretRange : null;
      const figure = document.createElement("figure");
      figure.className = "doc-figure inserted-image size-medium";
      figure.setAttribute("contenteditable", "false");
      figure.innerHTML = '<img src="' + String(reader.result) + '" alt="' + escapeHtml(file.name) + '" contenteditable="false"><figcaption contenteditable="false">' + escapeHtml(file.name) + "</figcaption>";
      if (range) {
        const anchor = candidateAnchor(range);
        if (anchor) anchor.insertAdjacentElement("afterend", figure);
      } else {
        const page = one("#bid-page-" + state.activeId + "-" + state.activePage + " .bid-page-content");
        page.appendChild(figure);
      }
      decorateFigures();
      clearSelectedFigures(figure);
      figure.classList.add("selected");
      figure.scrollIntoView({ behavior: "smooth", block: "center" });
      markDirty();
    });
    reader.readAsDataURL(file);
  }

  function applyLineHeight(value) {
    if (!value) return;
    const range = state.caretRange && rangeInsideEditor(state.caretRange) ? state.caretRange : null;
    if (!range) return;
    const blocks = all("p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th", pagesRoot()).filter(function (block) {
      try { return range.intersectsNode(block); } catch (error) { return false; }
    });
    if (!blocks.length) {
      const block = nodeElement(range.commonAncestorContainer).closest("p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th");
      if (block) blocks.push(block);
    }
    blocks.forEach(function (block) { block.style.lineHeight = value; });
    markDirty();
  }

  function insertTableAtCaret() {
    if (state.caretRange) restoreRange(state.caretRange);
    pagesRoot().focus();
    const rows = 3;
    const columns = 3;
    let html = '<table><tbody>';
    for (let row = 0; row < rows; row += 1) {
      html += "<tr>";
      for (let column = 0; column < columns; column += 1) html += row === 0 ? "<th>标题</th>" : "<td>内容</td>";
      html += "</tr>";
    }
    html += "</tbody></table><p><br></p>";
    document.execCommand("insertHTML", false, html);
    captureEditorSelection();
    markDirty();
  }

  function clearFindHighlights() {
    all("mark.bid-find-hit", pagesRoot()).forEach(function (mark) {
      mark.replaceWith(document.createTextNode(mark.textContent || ""));
    });
    pagesRoot().normalize();
  }

  function findHits() { return all("mark.bid-find-hit", pagesRoot()); }

  function updateFindCount(index) {
    const hits = findHits();
    one("#bidFindCount").textContent = hits.length ? (index + 1) + "/" + hits.length : "0/0";
  }

  function moveFindResult(offset) {
    const hits = findHits();
    if (!hits.length) { updateFindCount(0); return; }
    let current = hits.findIndex(function (hit) { return hit.classList.contains("current"); });
    current = (current + offset + hits.length) % hits.length;
    hits.forEach(function (hit, index) { hit.classList.toggle("current", index === current); });
    hits[current].scrollIntoView({ behavior: "smooth", block: "center" });
    updateFindCount(current);
  }

  function runFind() {
    clearFindHighlights();
    const query = one("#bidFindInput").value.trim();
    if (!query) { updateFindCount(0); return; }
    const walker = document.createTreeWalker(pagesRoot(), NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        const parent = node.parentElement;
        if (!parent || parent.closest("[contenteditable='false'], .doc-image-tools")) return NodeFilter.FILTER_REJECT;
        return node.nodeValue && node.nodeValue.toLocaleLowerCase("zh-CN").indexOf(query.toLocaleLowerCase("zh-CN")) !== -1 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      const text = node.nodeValue;
      const lower = text.toLocaleLowerCase("zh-CN");
      const needle = query.toLocaleLowerCase("zh-CN");
      const fragment = document.createDocumentFragment();
      let start = 0;
      let index = lower.indexOf(needle, start);
      while (index !== -1) {
        fragment.appendChild(document.createTextNode(text.slice(start, index)));
        const mark = document.createElement("mark");
        mark.className = "bid-find-hit";
        mark.textContent = text.slice(index, index + query.length);
        fragment.appendChild(mark);
        start = index + query.length;
        index = lower.indexOf(needle, start);
      }
      fragment.appendChild(document.createTextNode(text.slice(start)));
      node.replaceWith(fragment);
    });
    const hits = findHits();
    if (hits.length) {
      hits[0].classList.add("current");
      hits[0].scrollIntoView({ behavior: "smooth", block: "center" });
    }
    updateFindCount(0);
  }

  function setFindOpen(open) {
    const bar = one("#bidEditorFind");
    bar.classList.toggle("hidden", !open);
    if (open) {
      window.setTimeout(function () { one("#bidFindInput").focus(); one("#bidFindInput").select(); }, 20);
    } else {
      clearFindHighlights();
      updateFindCount(0);
    }
  }

  function bindToolbar() {
    one("#bidRichToolbar").addEventListener("mousedown", function (event) {
      if (event.target.closest("button")) event.preventDefault();
    });
    all("[data-command]", one("#bidRichToolbar")).forEach(function (button) {
      button.addEventListener("click", function () { executeCommand(button.getAttribute("data-command"), button.getAttribute("data-command-value")); });
    });
    one("#formatBlockSelect").addEventListener("change", function (event) { executeCommand("formatBlock", "<" + event.target.value + ">"); });
    one("#fontNameSelect").addEventListener("change", function (event) { executeCommand("fontName", event.target.value); });
    one("#fontSizeSelect").addEventListener("change", function (event) { executeCommand("fontSize", event.target.value); });
    one("#foreColorInput").addEventListener("input", function (event) {
      one(".toolbar-color").style.setProperty("--toolbar-color", event.target.value);
      executeCommand("foreColor", event.target.value);
    });
    one("#backColorInput").addEventListener("input", function (event) {
      one(".toolbar-highlight").style.setProperty("--toolbar-highlight", event.target.value);
      executeCommand("hiliteColor", event.target.value);
    });
    one("#lineHeightSelect").addEventListener("change", function (event) { applyLineHeight(event.target.value); });
    one("#insertLinkButton").addEventListener("click", function () {
      const url = window.prompt("请输入链接地址", "https://");
      if (url) executeCommand("createLink", url);
    });
    one("#insertHorizontalRuleButton").addEventListener("click", function () { executeCommand("insertHorizontalRule"); });
    one("#insertTableButton").addEventListener("click", insertTableAtCaret);
    one("#findInDocumentButton").addEventListener("click", function () { setFindOpen(true); });
    one("#bidFindInput").addEventListener("input", runFind);
    one("#bidFindPrevious").addEventListener("click", function () { moveFindResult(-1); });
    one("#bidFindNext").addEventListener("click", function () { moveFindResult(1); });
    one("#bidFindClose").addEventListener("click", function () { setFindOpen(false); });
  }

  function bindAiPanelResize() {
    const handle = one("#bidAiResizeHandle");
    const panel = one("#bidAiPanel");
    const pageStyle = document.body.style;
    let drag = null;

    function viewportWidth() {
      return document.documentElement.clientWidth;
    }

    function setWidthValue(width, viewport) {
      handle.setAttribute("aria-valuenow", String(viewport ? Math.round(width / viewport * 100) : 0));
    }

    function resizePanel(requestedWidth) {
      const viewport = viewportWidth();
      const width = Math.max(0, Math.min(viewport, requestedWidth));
      pageStyle.setProperty("--bid-ai-width", width + "px");
      setWidthValue(width, viewport);
    }

    function syncResizeHandle() {
      const viewport = viewportWidth();
      pageStyle.setProperty("--bid-ai-viewport-width", viewport + "px");
      setWidthValue(panel.getBoundingClientRect().width, viewport);
    }

    handle.addEventListener("pointerdown", function (event) {
      if (event.button !== 0 || drag || panel.classList.contains("maximized")) return;
      event.preventDefault();
      const offset = event.clientX - panel.getBoundingClientRect().left;
      handle.setPointerCapture(event.pointerId);
      drag = { pointerId: event.pointerId, offset: offset };
      document.body.classList.add("bid-ai-resizing");
    });
    handle.addEventListener("pointermove", function (event) {
      if (drag?.pointerId === event.pointerId) resizePanel(viewportWidth() - event.clientX + drag.offset);
    });
    handle.addEventListener("lostpointercapture", function (event) {
      if (drag?.pointerId !== event.pointerId) return;
      drag = null;
      document.body.classList.remove("bid-ai-resizing");
    });
    handle.addEventListener("keydown", function (event) {
      if (panel.classList.contains("maximized")) return;
      const width = panel.getBoundingClientRect().width;
      const widths = { ArrowLeft: width + 24, ArrowRight: width - 24, Home: 0, End: viewportWidth() };
      if (!Object.hasOwn(widths, event.key)) return;
      event.preventDefault();
      resizePanel(widths[event.key]);
    });
    window.addEventListener("resize", syncResizeHandle);
    syncResizeHandle();
  }

  function bindEvents() {
    window.addEventListener("scroll", syncAiPanelTop, { passive: true });
    window.addEventListener("resize", syncAiPanelTop);
    window.addEventListener("resize", positionFocusedQualityComment);
    all(".bid-document-tab").forEach(function (button) {
      button.addEventListener("click", function () {
        const documentId = button.getAttribute("data-document-id");
        if (documentId !== state.activeId) hideQualityComment(true);
        switchDocument(documentId);
      });
    });
    one("#bidOutlineList").addEventListener("click", function (event) {
      const button = event.target.closest("[data-page]");
      if (!button) return;
      const issueIds = String(button.getAttribute("data-quality-issues") || "").split(",").filter(Boolean);
      if (issueIds.length) {
        const targetId = issueIds.find(function (issueId) { const issue = issueById(issueId); return issue && issueStatus(issue) === "pending"; }) ||
          issueIds.find(function (issueId) { const issue = issueById(issueId); return issue && issueStatus(issue) === "done"; }) ||
          issueIds.find(function (issueId) { const issue = issueById(issueId); return issue && issueStatus(issue) === "ignored"; }) ||
          issueIds[0];
        focusQualityIssue(targetId);
        return;
      }
      scrollToPage(Number(button.getAttribute("data-page")));
    });
    pagesRoot().addEventListener("input", markDirty);
    pagesRoot().addEventListener("input", function () { window.requestAnimationFrame(positionFocusedQualityComment); });
    pagesRoot().addEventListener("click", function (event) {
      const qualityMark = event.target.closest("[data-quality-issue-id]");
      if (qualityMark) {
        focusQualityIssue(qualityMark.getAttribute("data-quality-issue-id"));
        return;
      }
      const toc = event.target.closest("[data-go-page]");
      if (toc) {
        event.preventDefault();
        scrollToPage(Number(toc.getAttribute("data-go-page")));
        return;
      }
      if (handleFigureAction(event)) return;
      clearSelectedFigures(null);
    });
    pagesRoot().addEventListener("keyup", captureEditorSelection);
    pagesRoot().addEventListener("mouseup", captureEditorSelection);
    document.addEventListener("selectionchange", function () {
      captureEditorSelection();
      updateAiSelectionTrigger();
    });
    one("#bidDocumentCanvas").addEventListener("scroll", function () { window.requestAnimationFrame(updateActivePageFromScroll); });
    window.addEventListener("scroll", positionAiSelection, { passive: true, capture: true });
    window.addEventListener("resize", positionAiSelection);

    const selectionBox = one("#bidAiSelection");
    const selectionTrigger = one("#bidAiSelectionTrigger");
    const selectionForm = one("#bidAiSelectionForm");
    const selectionInput = one("#bidAiSelectionInput");
    selectionTrigger.addEventListener("pointerdown", function (event) { event.preventDefault(); });
    selectionTrigger.addEventListener("click", openAiSelection);
    selectionForm.addEventListener("submit", sendAiSelection);
    one("#bidAiSelectionCancel").addEventListener("click", dismissAiSelection);
    selectionInput.addEventListener("input", function () {
      one("#bidAiSelectionSend").disabled = !selectionInput.value.trim();
      one("#bidAiSelectionError").classList.add("hidden");
      positionAiSelection();
    });
    selectionInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        selectionForm.requestSubmit();
      }
    });
    document.addEventListener("pointerdown", function (event) {
      if (state.aiSelectionRange && !state.aiSelectionReference && !selectionBox.contains(event.target)) dismissAiSelection();
    });

    one("#saveBidDocument").addEventListener("click", openSaveBidVersionModal);
    one("#saveCurrentBidDocument").addEventListener("click", function () { saveCurrentVersion(true); });
    one("#viewBidVersions").addEventListener("click", function () {
      renderBidVersionHistory();
      if (window.projectPrototype) window.projectPrototype.openLayer("bidVersionHistoryModal");
    });
    one("#confirmSaveBidVersion").addEventListener("click", saveBidVersion);
    one("#bidVersionHistoryList").addEventListener("click", function (event) {
      const preview = event.target.closest("[data-version-preview]");
      if (preview) {
        previewBidVersion(preview.getAttribute("data-version-preview"), preview.getAttribute("data-version-document"));
        return;
      }
      const continueButton = event.target.closest("[data-version-continue]");
      if (continueButton && !continueButton.disabled) continueFromBidVersion(continueButton.getAttribute("data-version-continue"));
    });
    one("#insertImageButton").addEventListener("click", function () { one("#insertImageInput").click(); });
    one("#insertImageInput").addEventListener("change", function (event) {
      insertImageFile(event.target.files && event.target.files[0]);
      event.target.value = "";
    });

    one("#zoomOut").addEventListener("click", function () { setZoom(state.zoom - 10); });
    one("#zoomIn").addEventListener("click", function () { setZoom(state.zoom + 10); });
    one("#zoomRange").addEventListener("input", function (event) { setZoom(event.target.value); });
    one("#zoomReset").addEventListener("click", function () { setZoom(100); });

    one("#bidAiLauncher").addEventListener("click", function () {
      openAiAssistant(true);
      one("#bidAiInput").focus();
    });
    one("#closeBidAi").addEventListener("click", function () { setAiPanel(false); });
    one("#newBidAiChat").addEventListener("click", startAiChat);
    one("#bidAiChatTabs").addEventListener("keydown", handleAiChatTabKeys);
    const deleteChatDialog = one("#bidAiDeleteChat");
    deleteChatDialog.addEventListener("close", function () {
      const chat = state.aiChatToDelete;
      state.aiChatToDelete = null;
      if (chat && deleteChatDialog.returnValue === "delete") deleteAiChat(chat);
    });
    one("#minimizeBidAi").addEventListener("click", function () { setAiPanel(false); });
    one("#maximizeBidAi").addEventListener("click", function () {
      const panel = one("#bidAiPanel");
      panel.classList.toggle("maximized");
      document.body.classList.toggle("bid-ai-open", panel.classList.contains("open") && !panel.classList.contains("maximized"));
    });
    one("#sendBidAiMessage").addEventListener("click", function () { sendAiMessage(); });
    one("#bidAiUploadImage").addEventListener("click", function () { one("#bidAiImageInput").click(); });
    one("#bidAiUploadFile").addEventListener("click", function () { one("#bidAiFileInput").click(); });
    one("#bidAiImageInput").addEventListener("change", function (event) {
      addAiAttachments(event.target.files || []);
      event.target.value = "";
    });
    one("#bidAiFileInput").addEventListener("change", function (event) {
      addAiAttachments(event.target.files || []);
      event.target.value = "";
    });
    const aiInput = one("#bidAiInput");
    aiInput.addEventListener("input", syncAiComposer);
    aiInput.addEventListener("paste", handleAiPaste);
    aiInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        sendAiMessage(true);
      }
    });
    const imageDialog = one("#bidAiImageDialog");
    imageDialog.addEventListener("click", function (event) {
      if (event.target === imageDialog) imageDialog.close();
    });
    imageDialog.addEventListener("close", function () {
      one("#bidAiImageOriginal").removeAttribute("src");
      one("#bidAiImageDownload").removeAttribute("href");
    });
    one("#bidAiImageOriginal").addEventListener("error", function (event) {
      event.currentTarget.classList.add("hidden");
      one("#bidAiImageError").classList.remove("hidden");
    });
    window.addEventListener("message", sendAiAttachmentToPreview);

    one("#toggleQualityReviewDetails").addEventListener("click", function () {
      const mode = one("#qualityReviewStatusCard").getAttribute("data-task-mode") || "quality";
      const details = taskDetailsElement(mode);
      setTaskDetailsOpen(details ? details.hasAttribute("hidden") : false);
    });
    one("#qualityIssueList").addEventListener("click", function (event) {
      const ignore = event.target.closest("[data-quality-ignore]");
      if (ignore) {
        openIgnoreQualityIssue(ignore.getAttribute("data-quality-ignore"));
        return;
      }
      const unignore = event.target.closest("[data-quality-unignore]");
      if (unignore) {
        cancelIgnoreQualityIssue(unignore.getAttribute("data-quality-unignore"));
        return;
      }
      const trigger = event.target.closest("[data-quality-locate]");
      if (trigger) focusQualityIssue(trigger.getAttribute("data-quality-locate"), true);
    });
    one("#toggleReviewFeed").addEventListener("click", function () {
      setReviewProcessVisible(one("#qualityFeed").classList.contains("hidden"));
    });
    one("#qualityFocusTitle").addEventListener("click", function () {
      if (state.focusedIssueId) focusQualityIssue(state.focusedIssueId);
    });
    one("#previousQualityIssue").addEventListener("click", function () { moveFocusedQualityIssue(-1); });
    one("#nextQualityIssue").addEventListener("click", function () { moveFocusedQualityIssue(1); });
    one("#completeQualityIssue").addEventListener("click", completeFocusedQualityIssue);
    one("#ignoreQualityIssue").addEventListener("click", function () {
      const issue = issueById(state.focusedIssueId);
      if (!issue) return;
      if (issueStatus(issue) === "ignored") cancelIgnoreQualityIssue(issue.id);
      else openIgnoreQualityIssue(issue.id);
    });
    one("#confirmIgnoreQualityIssue").addEventListener("click", confirmIgnoreQualityIssue);

    function openSubmitQualityModal() {
      if (state.quality.status === "reviewing" || state.quality.status === "complete") return;
      const counts = qualityCounts();
      if (state.quality.status === "result" && counts.pending > 0) {
        openQualityDetails();
        return;
      }
      const targetVersion = saveCurrentVersion(false);
      if (!targetVersion) {
        if (window.showTransientToast) window.showTransientToast("当前版本保存失败", "error");
        else toast("当前版本保存失败，请稍后重试", "warning", one("#submitQualityReview"));
        return;
      }
      state.quality.versionId = targetVersion.id;
      state.quality.versionNumber = targetVersion.number;
      saveQualityState();
      const nextBatch = state.quality.status === "result" ? state.quality.batch + 1 : 1;
      one("#submitQualityModalTitle").textContent = state.quality.status === "result" ? "再次提交 AI 智能检查" : "提交 AI 智能检查";
      one("#submitQualityModalDescription").textContent = "技术标和商务标当前内容已保存，将以当前版本 " + targetVersion.number + " 建立第 " + nextBatch + " 次检查任务。";
      one("#qualitySubmitVersionText").textContent = "检查对象 " + targetVersion.number + " · 第 " + nextBatch + " 次检查";
      if (window.projectPrototype) window.projectPrototype.openLayer("submitQualityModal");
    }
    one("#submitQualityReview").addEventListener("click", openSubmitQualityModal);
    one("#bidEditorQualityAction").addEventListener("click", function () {
      if (one("#qualityReviewStatusCard").getAttribute("data-task-mode") === "generation") {
        setTaskDetailsOpen(true);
        one("#qualityReviewStatusCard").scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (state.quality.status === "result" && qualityCounts().pending === 0) {
        openSubmitQualityModal();
        return;
      }
      if (state.quality.status === "idle") {
        openSubmitQualityModal();
        return;
      }
      openQualityDetails();
      one("#qualityReviewStatusCard").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    one("#submitManualReview").addEventListener("click", function () {
      if (String(project.stage || "").indexOf("质量审核") !== -1 || String(project.stage || "").indexOf("交付") !== -1) {
        window.location.href = "project-quality.html?id=" + encodeURIComponent(project.id || "BID-202601-001");
        return;
      }
      if (state.versionDirty || state.dirty) {
        if (!saveCurrentVersion(false)) {
          toast("当前版本保存失败，请稍后重试", "warning", one("#saveCurrentBidDocument"));
          return;
        }
      }
      const version = qualityBidVersion();
      if (!version || state.quality.status !== "complete") {
        toast("请先完成当前版本的智能检查", "warning", one("#submitManualReview"));
        return;
      }
      one("#manualReviewVersionText").textContent = "送审版本 " + version.number + " · 第 " + state.quality.batch + " 次检查通过";
      if (window.projectPrototype) window.projectPrototype.openLayer("submitManualReviewModal");
    });
    one("#confirmSubmitManualReview").addEventListener("click", function () {
      const projectId = project.id || "BID-202601-001";
      const submittedAt = Date.now();
      const version = qualityBidVersion();
      if (!version || versionApi.editReason(project, version.id) || version.check.status !== "passed" || state.quality.status !== "complete" || state.versionDirty || state.dirty) {
        toast("未找到可提交的标书版本", "warning", one("#confirmSubmitManualReview"));
        return;
      }
      const manualReviewState = {
        status: "pending",
        versionId: version.id,
        version: version.number,
        submittedAt: submittedAt,
        submittedBy: versionApi.operator(),
        returnReason: ""
      };
      safeStorageSet("biddingManualQualityReview:v1:" + projectId, JSON.stringify(manualReviewState));
      if (versionApi) {
        versionApi.recordReview(project, version.id, "提交审核", {
            status: "pending",
            submittedAt: submittedAt,
            submittedBy: versionApi.operator(),
            returnReason: ""
        });
        refreshBidVersions();
      }
      const reviewProject = saveProjectPatch({
        stage: "质量审核",
        stageDetail: version.number + " 技术标、商务标送审版本待人工审核",
        progress: 92,
        status: "ongoing"
      });
      if (window.projectPrototype) window.projectPrototype.closeLayers();
      window.location.href = "project-quality.html?id=" + encodeURIComponent(reviewProject.id || "BID-202601-001");
    });
    one("#confirmSubmitQuality").addEventListener("click", function () {
      if (window.projectPrototype) window.projectPrototype.closeLayers();
      const version = baseBidVersion();
      toast((version ? version.number : "当前保存版本") + " 已提交智能检查");
      startQualityReview();
    });

    document.addEventListener("keydown", function (event) {
      if (one(".bid-editor-shell").classList.contains("hidden")) {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") event.preventDefault();
        return;
      }
      if (event.key === "Escape" && !event.isComposing && state.aiSelectionRange &&
        (selectionBox.contains(event.target) || pagesRoot().contains(event.target))) {
        event.preventDefault();
        dismissAiSelection();
        return;
      }
      if (event.key === "Escape" && !event.isComposing && state.aiChat?.run && one("#bidAiPanel").contains(event.target)) {
        event.preventDefault();
        stopAiRun(true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveCurrentVersion(true);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFindOpen(true);
      }
      if (event.key === "Escape" && !one("#bidEditorFind").classList.contains("hidden")) setFindOpen(false);
    });
  }

  if (versionApi) versionApi.ensureSnapshots(project, data);
  state.writingGeneration = loadWritingGenerationState();
  state.quality = loadQualityState();
  if (writingGenerationOwnsTaskCard() && state.writingGeneration.requiresCurrentSave) {
    state.versionDirty = true;
  }
  renderReviewReturnNotice();
  renderBidVersionContext();
  renderBidVersionHistory();
  syncAiPanelTop();
  const generating = writingGenerationOwnsTaskCard() && state.writingGeneration.status === "generating";
  if (!generating) revealWritingEditor();
  bindToolbar();
  bindAiPanelResize();
  bindEvents();
  updateQualityReviewUI();
  setEditorQualityLocked(generating || state.quality.status === "reviewing", generating ? "投标文件生成中" : "");
  if (generating) {
    setTaskDetailsOpen(true);
    if (Date.now() - Number(state.writingGeneration.startedAt || 0) >= writingGenerationDuration) finishWritingGeneration();
    else state.writingGenerationFrame = window.requestAnimationFrame(runWritingGeneration);
  } else if (state.quality.status === "reviewing") {
    setTaskDetailsOpen(true);
    if (Date.now() - Number(state.quality.startedAt || 0) >= qualityReviewDuration) finishQualityReview();
    else state.qualityFrame = window.requestAnimationFrame(runQualityReview);
  }
})();
