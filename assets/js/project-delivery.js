(function () {
  "use strict";

  function one(selector, root) { return (root || document).querySelector(selector); }
  function all(selector, root) { return Array.from((root || document).querySelectorAll(selector)); }
  function toast(message, type, target) { if (window.showToast) window.showToast(message, type, target); }
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  const requestedProjectId = new URLSearchParams(window.location.search).get("id");
  let currentProject = window.BiddingProjectStore.get(requestedProjectId || window.BiddingProjectData.featuredProject.id);
  if (!currentProject || window.BiddingProjectStore.terminated(currentProject)) return;
  if (!window.BiddingProjectStore.allowed(currentProject, "delivery")) return;
  const versionApi = window.BiddingBidVersions || null;
  let bidVersions = versionApi ? versionApi.load(currentProject) : [];
  let activeArchiveVersionId = "";
  let confirmVersionId = "";
  let returnVersionId = "";
  const deliveryStateKey = "delivery:v1:" + currentProject.id;
  const deliveryState = window.BiddingDemoSession.bindModel(deliveryStateKey, { knowledge: [], complete: false });
  let archiveCompleted = Boolean(currentProject.status === "archived" || deliveryState.complete);

  function selectedDeliveryVersion() {
    if (!versionApi) return null;
    const current = versionApi.find(bidVersions, versionApi.getDraftBase(currentProject, bidVersions));
    if (current && current.isDeliveryVersion && current.review.status === "approved") return current;
    return bidVersions.slice().reverse().find(function (version) { return version.isDeliveryVersion && version.review.status === "approved"; }) ||
      bidVersions.slice().reverse().find(function (version) { return version.review && version.review.status === "approved"; }) || null;
  }

  function selectedArchiveVersion() {
    return bidVersions.find(function (version) { return version.id === activeArchiveVersionId; }) || selectedDeliveryVersion();
  }

  function saveProject(patch) {
    const next = Object.assign({}, currentProject, patch || {});
    window.BiddingProjectStore.save(currentProject.id, patch || {});
    currentProject = next;
    if (window.projectPrototype) window.projectPrototype.currentProject = next;
    return next;
  }

  function returnDeliveryForRevision() {
    const reason = (one("#deliveryReturnReason").value || "").trim();
    if (!reason) {
      toast(archiveCompleted ? "请填写取消归档原因" : "请填写退回原因", "warning", one("#deliveryReturnReason"));
      one("#deliveryReturnReason").focus();
      return;
    }
    bidVersions = versionApi.load(currentProject);
    const latestProject = window.BiddingProjectStore.get(currentProject.id);
    const version = selectedDeliveryVersion();
    if (!latestProject || (latestProject.status === "archived") !== archiveCompleted || window.BiddingProjectStore.terminated(latestProject) || latestProject.stage !== "交付归档" || !version || version.id !== returnVersionId || versionApi.forkReason(currentProject)) { toast("交付状态已变化，请返回项目查看最新版本", "warning"); return; }
    const documents = currentProject.workspaceProfile ? window.ProjectWorkspaceData.documents(currentProject) : window.BidDocumentFlowData;
    versionApi.ensureSnapshots(currentProject, documents);
    if (archiveCompleted) {
      try { upsertLedgerRecord(true); }
      catch (error) { toast("原归档记录保存失败，暂无法取消归档", "warning"); return; }
    }
    const snapshots = {};
    ["technical", "business"].forEach(function (id) { snapshots[id] = versionApi.loadSnapshot(currentProject, version.id, id) || documents[id].pages.map(function (page) { return page.html; }); });
    const result = versionApi.startRevision(currentProject, version.id, reason, "delivery", snapshots);
    if (!result.saved) { toast(archiveCompleted ? "取消归档失败，请重试" : "退回修改失败，请重试", "warning"); return; }
    const next = window.BiddingProjectStore.get(currentProject.id);
    if (window.projectPrototype) window.projectPrototype.closeLayers();
    toast(archiveCompleted ? "项目已取消归档，返回标书编制" : "已从交付归档退回标书编制");
    window.setTimeout(function () {
      window.location.href = "project-writing.html?id=" + encodeURIComponent(next.id || "BID-202601-001");
    }, 300);
  }

  function numericAmount(value) {
    const match = String(value || "").replace(/,/g, "").match(/[\d.]+/);
    return match ? Number(match[0]) : 0;
  }

  function versionArchiveMarkup(version, interactive) {
    const status = versionApi.statusMeta(version);
    const check = version.check || {};
    const review = version.review || {};
    const metaParts = [
      version.createdBy || currentProject.owner || "李明远",
      versionApi.formatDateTime(version.createdAt),
      "技术标、商务标 · 2 份 DOCX"
    ];
    let secondary = "未提交人工审核";
    if (review.status === "approved") secondary = "人工审核已通过";
    else if (review.status === "pending") secondary = "人工审核中";
    else if (review.status === "returned") secondary = "人工审核已退回";
    else if (check.status === "passed") secondary = "智能检查已通过";
    const active = interactive && version.id === activeArchiveVersionId;
    const tag = interactive ? "button" : "div";
    const attributes = interactive
      ? ' type="button" role="tab" aria-selected="' + (active ? "true" : "false") + '" aria-controls="deliveryArchiveFileList" data-delivery-archive-version="' + escapeHtml(version.id) + '"'
      : "";
    return "<" + tag + ' class="delivery-version-record' + (version.isDeliveryVersion ? " is-delivery" : "") + (active ? " active" : "") + '"' + attributes + ">" +
      '<span class="delivery-version-index">' + escapeHtml(version.number.replace("V1.0.", "V")) + '</span>' +
      '<span class="delivery-version-record-main"><strong>' + escapeHtml(version.number) + (version.isDeliveryVersion ? " · 正式交付版本" : "") + '</strong><small>' + escapeHtml(metaParts.join(" · ")) + '</small><span class="delivery-version-note">' + escapeHtml(version.note || "人工保存版本") + "</span></span>" +
      '<span class="delivery-version-record-status"><span class="status-tag ' + status.tone + '">' + status.label + '</span><small>' + escapeHtml(secondary) + "</small></span></" + tag + ">";
  }

  function archiveFileIcon(name) {
    return window.BiddingFileIcons
      ? window.BiddingFileIcons.markup(name, "compact-file-icon")
      : '<span class="file-type-icon type-word compact-file-icon" role="img" aria-label="DOCX 文件" title="DOCX 文件"><span class="file-format-mark">DOCX</span></span>';
  }

  function archiveFileActionsMarkup() {
    return '<div class="archive-file-actions">' +
      '<button class="archive-file-action is-preview" type="button" data-archive-file-preview><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></svg><span>预览</span></button>' +
      '<button class="archive-file-action" type="button" data-archive-file-download><svg viewBox="0 0 24 24"><path d="M12 4v12M7 11l5 5 5-5M4 20h16"/></svg><span>下载</span></button></div>';
  }

  function ensureArchiveFileActions(list) {
    all("[data-archive-shared]", list).forEach(function (item) {
      if (!one(".archive-file-actions", item)) item.insertAdjacentHTML("beforeend", archiveFileActionsMarkup());
    });
  }

  function archivePreviewProfile(name) {
    const fileName = String(name || "");
    if (fileName.indexOf("技术标") !== -1) return "bid-technical";
    if (fileName.indexOf("商务标") !== -1) return "bid-business";
    if (fileName.indexOf("澄清") !== -1 || fileName.indexOf("答疑") !== -1) return "clarification";
    if (/\.xlsx?$/i.test(fileName)) return window.BiddingFilePreview.profileFromName(fileName);
    return "procurement";
  }

  function archiveDownloadHref(name) {
    const fileName = String(name || "");
    if (fileName.indexOf("技术标") !== -1) return "../assets/bid-documents/technical.docx";
    if (fileName.indexOf("商务标") !== -1) return "../assets/bid-documents/business.docx";
    if (/\.xlsx?$/i.test(fileName)) return "../assets/knowledge-files/knowledge-source-sample.xlsx";
    if (fileName.indexOf("澄清") !== -1 || fileName.indexOf("答疑") !== -1) return "../assets/bid-documents/business.pdf";
    if (/\.pdf$/i.test(fileName)) return "../assets/bid-documents/technical.pdf";
    return "../assets/bid-documents/technical.docx";
  }

  function openArchiveFilePreview(item) {
    const name = one("strong", item).textContent.trim();
    if (currentProject.workspaceProfile) {
      const generated = /技术标|商务标/.test(name);
      window.BiddingFilePreview.open({ profile: generated ? name.includes("技术标") ? "bid-technical" : "bid-business" : "project-source", name: name, projectId: currentProject.id, versionId: item.dataset.versionId || (selectedArchiveVersion() || {}).id, context: currentProject.name });
      return;
    }
    const description = one("small", item).textContent.trim();
    const sizeMatch = description.match(/\d+(?:\.\d+)?\s*(?:KB|MB|GB)/i);
    window.BiddingFilePreview.open({
      profile: archivePreviewProfile(name),
      name: name,
      size: sizeMatch ? sizeMatch[0] : "—",
      sourceUrl: archiveDownloadHref(name),
      context: "交付归档文件",
      projectId: currentProject.id,
      versionId: item.dataset.versionId || (selectedArchiveVersion() || {}).id
    });
  }

  function downloadArchiveFile(item, button) {
    const name = one("strong", item).textContent.trim();
    if (currentProject.workspaceProfile || item.dataset.versionId && versionApi.loadSnapshot(currentProject, item.dataset.versionId, /技术标/.test(name) ? "technical" : "business")) {
      const version = versionApi.find(bidVersions, item.dataset.versionId) || selectedArchiveVersion();
      if (!/技术标|商务标/.test(name)) { openArchiveFilePreview(item); return; }
      window.BiddingProjectExport.download(window.BiddingProjectExport.file(currentProject, version, name.includes("技术标") ? "technical" : "business", "docx"), name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      return;
    }
    const link = document.createElement("a");
    link.href = archiveDownloadHref(name);
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast("已开始下载：" + name, "success", button);
  }

  function renderSelectedArchiveFiles() {
    const list = one("#deliveryArchiveFileList");
    const selected = selectedArchiveVersion();
    if (!list || !selected) return;
    all("[data-version-file]", list).forEach(function (item) { item.remove(); });
    const category = selected.isDeliveryVersion ? "正式交付" : "历史版本";
    const tone = selected.isDeliveryVersion ? "green" : "gray";
    const markup = ["技术标", "商务标"].map(function (documentName, index) {
      const fileName = documentName + "_" + selected.number + ".docx";
      return '<div data-version-file data-version-id="' + escapeHtml(selected.id) + '"' + (index === 0 ? ' class="is-first"' : "") + ">" +
        archiveFileIcon(fileName) +
        '<div><strong>' + escapeHtml(fileName) + '</strong><small>' + escapeHtml(selected.number + " · " + (selected.note || "人工保存版本")) + '</small></div>' +
        '<span class="status-tag ' + tone + '">' + category + "</span>" + archiveFileActionsMarkup() + "</div>";
    }).join("");
    list.insertAdjacentHTML("beforeend", markup);
    ensureArchiveFileActions(list);
    const sourceCount = all("[data-archive-shared]", list).length;
    one("#deliveryArchiveFileCount").textContent = sourceCount + " 份原件 · 2 份 " + selected.number + " 标书";
    one("#deliveryArchiveFileDescription").textContent = "招标文件原件保持不变，当前展示 " + selected.number + " 对应的技术标与商务标。";
  }

  function renderArchiveVersionLists() {
    const selected = selectedArchiveVersion();
    if (selected && !bidVersions.some(function (version) { return version.id === activeArchiveVersionId; })) {
      activeArchiveVersionId = selected.id;
    }
    one("#deliveryVersionArchiveList").innerHTML = bidVersions.slice().reverse().map(function (version) {
      return versionArchiveMarkup(version, true);
    }).join("");
    one("#archiveConfirmVersionList").innerHTML = bidVersions.slice().reverse().map(function (version) {
      return versionArchiveMarkup(version, false);
    }).join("");
    renderSelectedArchiveFiles();
  }

  function renderDeliveryVersionState() {
    if (!versionApi) return;
    bidVersions = versionApi.load(currentProject);
    let selected = selectedDeliveryVersion();
    if (selected && !selected.isDeliveryVersion) {
      versionApi.setDeliveryVersion(currentProject, selected.id);
      bidVersions = versionApi.load(currentProject);
      selected = selectedDeliveryVersion();
    }
    if (!selected) return;

    const number = selected.number;
    const projectName = currentProject.name || "某港口集团2026年度集装箱业务平台运维项目";
    one("#deliveryVersionNumber").textContent = number;
    one("#deliveryVersionMeta").textContent = (selected.review && selected.review.status === "approved" ? "人工质量审核已通过" : "当前交付候选版本") + " · 共归档 " + bidVersions.length + " 个版本";
    one("#deliveryPackageDirectory").textContent = projectName + " / " + number + " / Word 文件套、PDF 文件套";
    one("#wordPackageVersionMeta").textContent = "正式交付版本 " + number + " · 保留正文、表格及图片";
    one("#pdfPackageVersionMeta").textContent = "正式交付版本 " + number + " · 保持文件页序与内容";
    one("#deliveryTechnicalDocxName").textContent = "技术标_" + number + ".docx";
    one("#deliveryBusinessDocxName").textContent = "商务标_" + number + ".docx";
    one("#deliveryTechnicalPdfName").textContent = "技术标_" + number + ".pdf";
    one("#deliveryBusinessPdfName").textContent = "商务标_" + number + ".pdf";
    const previewNames = {
      "bid-technical": "技术标_" + number,
      "bid-business": "商务标_" + number
    };
    all("[data-delivery-preview]").forEach(function (button) {
      const extension = String(button.getAttribute("data-preview-name") || "").toLowerCase().endsWith(".pdf") ? ".pdf" : ".docx";
      button.setAttribute("data-preview-name", previewNames[button.getAttribute("data-delivery-preview")] + extension);
    });
    one("#downloadWordPackage").setAttribute("download", projectName + "_" + number + "_Word文件套.zip");
    one("#downloadPdfPackage").setAttribute("download", projectName + "_" + number + "_PDF文件套.zip");
    one("#deliveryArchiveVersionCount").textContent = bidVersions.length + " 个版本 · " + (bidVersions.length * 2) + " 份 DOCX";
    one("#archiveConfirmVersionCount").textContent = bidVersions.length + " 个版本";
    renderArchiveVersionLists();
  }

  function archiveFilesFromPage() {
    const sourceFiles = all(".ledger-archive-group .archive-attachment-list > [data-archive-shared]").map(function (item) {
      const name = one("strong", item).textContent.trim();
      const description = one("small", item).textContent.trim();
      const tag = one(".status-tag", item);
      return {
        name: name,
        description: description,
        category: tag ? tag.textContent.trim() : "归档文件",
        tone: tag && tag.classList.contains("green") ? "green" : "blue"
      };
    });
    const versionFiles = versionApi ? bidVersions.reduce(function (files, version) {
      const formal = (selectedDeliveryVersion() || {}).id === version.id;
      const category = formal ? "正式交付" : "历史版本";
      const tone = formal ? "green" : "gray";
      ["技术标", "商务标"].forEach(function (documentName) {
        files.push({
          name: documentName + "_" + version.number + ".docx",
          description: version.number + " · " + (version.note || "人工保存版本"),
          category: category,
          tone: tone,
          versionId: version.id,
          versionNumber: version.number,
          documentType: documentName
        });
      });
      return files;
    }, []) : [];
    return sourceFiles.concat(versionFiles);
  }

  function knowledgeItemsForLedger() {
    return knowledgeItems().filter(function (item) {
      return item.getAttribute("data-state") === "confirmed";
    }).map(function (item) {
      return {
        name: one("strong", item).textContent.trim(),
        description: one("small", item).textContent.trim(),
        state: "已沉淀"
      };
    });
  }

  function upsertLedgerRecord(retainExisting, submission) {
    const storageKey = "biddingLedgerRecords";
    let stored = [];
    try {
      const parsed = JSON.parse(window.BiddingDemoSession.localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(parsed)) stored = parsed;
    } catch (error) {
      stored = [];
    }
    const bidDateText = currentProject.deadline || "待核对";
    const bidDate = bidDateText.slice(0, 10);
    const existingIndex = stored.findIndex(function (record) { return record.id === currentProject.id; });
    const existing = existingIndex === -1 ? null : stored[existingIndex];
    const deliveryVersion = selectedDeliveryVersion();
    const baseRecord = {
      id: currentProject.id,
      name: currentProject.name || "某港口集团2026年度集装箱业务平台运维项目",
      purchaser: currentProject.purchaser || "某港口集团有限公司",
      bidDate: bidDate,
      bidDateText: bidDateText,
      archiveDate: new Date().toLocaleDateString("sv-SE"),
      archiveTime: new Date().toLocaleString("sv-SE").slice(0,16),
      archiveVersion: "正式交付 " + (deliveryVersion ? deliveryVersion.number : "V1.0"),
      deliveryVersionId: deliveryVersion ? deliveryVersion.id : "",
      archiveVersions: bidVersions.map(function (version) {
        return {
          id: version.id,
          number: version.number,
          createdAt: version.createdAt,
          createdBy: version.createdBy,
          note: version.note,
          check: version.check,
          review: version.review,
          reviewHistory: versionApi.reviewHistory(version),
          snapshots: { technical: versionApi.loadSnapshot(currentProject, version.id, "technical"), business: versionApi.loadSnapshot(currentProject, version.id, "business") },
          isDeliveryVersion: Boolean(deliveryVersion && deliveryVersion.id === version.id),
          archiveStatus: version.archiveStatus
        };
      }),
      archiveOperator: versionApi.operator(),
      bidAmount: currentProject.id === "BID-202601-001" ? 59.76 : "",
      owner: currentProject.owner || "李明远",
      archiveFiles: archiveFilesFromPage(),
      knowledgeItems: knowledgeItemsForLedger()
    };
    const previous = existing || (window.BiddingLedgerData && window.BiddingLedgerData.all().find(function (r) { return r.id === currentProject.id; })) || {};
    Object.assign(baseRecord, submission || {
      submission: previous.submission || (previous.archiveDate ? "submitted" : "awaiting"),
      submittedAt: previous.submittedAt || "", skipReason: previous.skipReason || ""
    }, { feeOnly: false });
    if (previous.bidAmount !== undefined) baseRecord.bidAmount = previous.bidAmount;
    if (retainExisting && previous.archiveDate) { baseRecord.archiveDate = previous.archiveDate; baseRecord.archiveTime = previous.archiveTime; baseRecord.archiveOperator = previous.archiveOperator; }
    if (retainExisting && previous.knowledgeItems) baseRecord.knowledgeItems = previous.knowledgeItems;
    const archivedProject = Object.assign({}, currentProject, { status: "archived", archiveType: "delivery", progress: 100 });
    const batches = Array.isArray(previous.archiveBatches) ? previous.archiveBatches.slice() : [];
    if (!batches.length && previous.archiveVersion && !retainExisting) batches.push({ id: currentProject.id + "-ARCH-BASE", at: previous.archiveTime, operator: previous.archiveOperator, deliveryVersionId: previous.deliveryVersionId, archiveVersion: previous.archiveVersion, archiveVersions: previous.archiveVersions, archiveFiles: previous.archiveFiles, knowledgeItems: previous.knowledgeItems, project: archivedProject });
    const submitted = deliveryVersion && versionApi.reviewHistory(deliveryVersion).filter(function (event) { return event.action === "提交审核"; }).pop();
    const round = submitted ? submitted.round : 1;
    const batchId = currentProject.id + "-ARCH-" + (deliveryVersion ? deliveryVersion.id : "BASE") + "-R" + round;
    if (!batches.some(function (batch) { return batch.id === batchId; })) batches.push(Object.assign({}, baseRecord, { id: batchId, reviewRound: round, at: baseRecord.archiveTime, operator: baseRecord.archiveOperator, project: archivedProject }));
    const next = Object.assign({
      result: "pending",
      resultDate: "",
      score: "",
      rank: "",
      winner: "",
      winningAmount: "",
      reviewStatus: "待结果",
      reviewTone: "gray",
      source: "",
      remark: "",
      resultFiles: []
    }, previous, baseRecord, { archiveBatches: batches });
    if (existingIndex === -1) stored.push(next);
    else stored[existingIndex] = next;
    window.BiddingDemoSession.localStorage.setItem(storageKey, JSON.stringify(stored));
  }

  function knowledgeItems() {
    return all("[data-knowledge-item]");
  }

  function depositKnowledge(version) {
    const data = window.KnowledgePrototypeData;
    if (!data || !version) return;
    const collection = data.historyRecords;
    knowledgeItemsForLedger().forEach(function (item) {
      const documentId = /技术|方案|核心章节/.test(item.name) ? "technical" : /商务标/.test(item.name) ? "business" : "";
      const content = JSON.stringify({ name: item.name, description: item.description, pages: documentId ? versionApi.loadSnapshot(currentProject, version.id, documentId) : null });
      let hash = 2166136261;
      for (let i = 0; i < content.length; i += 1) hash = Math.imul(hash ^ content.charCodeAt(i), 16777619);
      const contentKey = currentProject.id + ":" + (hash >>> 0).toString(16);
      if (collection.some(function (record) { return record.archiveContentKey === contentKey; })) return;
      collection.unshift({ id: "KB-ARCH-" + currentProject.id + "-" + (hash >>> 0).toString(16), name: item.name, category: "history", categoryLabel: "历史标书", type: "交付归档资料", summary: item.description,
        description: item.description, scope: "已确认复用范围", lifecycleState: "active", parseStatus: "stored", statusKey: "complete", validityLabel: "文件完整", validityTone: "green", version: version.number,
        file: item.name, owner: versionApi.operator(), updatedAt: new Date().toLocaleDateString("sv-SE"), references: 0, tags: ["交付归档"], archiveContentKey: contentKey, sourceProjectId: currentProject.id, sourceVersionId: version.id,
        permissions: "按已确认范围引用，报价及关键承诺需重新确认" });
    });
    data.save();
  }

  function knowledgeCounts() {
    return knowledgeItems().reduce(function (counts, item) {
      const state = item.getAttribute("data-state") || "pending";
      counts[state] += 1;
      counts.total += 1;
      return counts;
    }, { pending: 0, confirmed: 0, canceled: 0, total: 0 });
  }

  function bindKnowledgeMenu(menu) {
    if (!menu || menu.getAttribute("data-menu-bound") === "true") return;
    menu.setAttribute("data-menu-bound", "true");
    menu.addEventListener("toggle", function () {
      if (!menu.open) return;
      all(".knowledge-state-menu, .knowledge-batch-menu").forEach(function (other) {
        if (other !== menu) other.removeAttribute("open");
      });
    });
  }

  function renderKnowledgeState() {
    knowledgeItems().forEach(function (item) {
      const state = item.getAttribute("data-state") || "pending";
      const status = one("[data-knowledge-status]", item);
      const stateMenu = one(".knowledge-state-menu", item);
      const confirmButton = one('[data-knowledge-action="confirm"]', item);
      const cancelButton = one('[data-knowledge-action="cancel"]', item);
      if (state === "confirmed") {
        status.textContent = "已确认";
      } else if (state === "canceled") {
        status.textContent = "已取消";
      } else {
        status.textContent = "待确认";
      }
      stateMenu.className = "knowledge-state-menu state-" + state + (archiveCompleted ? " locked" : "");
      if (archiveCompleted) stateMenu.removeAttribute("open");
      confirmButton.disabled = archiveCompleted || state === "confirmed";
      cancelButton.disabled = archiveCompleted || state === "canceled";
    });

    const counts = knowledgeCounts();
    const summary = one("#knowledgeArchiveState");
    if (archiveCompleted) {
      summary.className = counts.confirmed ? "status-tag green" : "status-tag gray";
      summary.textContent = counts.confirmed ? counts.confirmed + " 项已沉淀" : "未沉淀";
    } else if (counts.pending) {
      summary.className = "status-tag orange";
      summary.textContent = counts.pending + " 项待确认";
    } else if (counts.confirmed === counts.total) {
      summary.className = "status-tag green";
      summary.textContent = counts.total + " 项已确认";
    } else if (counts.canceled === counts.total) {
      summary.className = "status-tag gray";
      summary.textContent = "全部已取消";
    } else {
      summary.className = "status-tag blue";
      summary.textContent = "确认 " + counts.confirmed + " · 取消 " + counts.canceled;
    }

    all("[data-knowledge-batch]").forEach(function (button) {
      const state = button.getAttribute("data-knowledge-batch");
      button.disabled = archiveCompleted || counts[state] === counts.total;
    });
    all(".knowledge-batch-menu").forEach(function (batchMenu) {
      batchMenu.classList.toggle("locked", archiveCompleted);
      if (archiveCompleted) batchMenu.removeAttribute("open");
    });
    return counts;
  }

  function saveKnowledgeState() {
    deliveryState.knowledge = knowledgeItems().map(function (item) { return item.getAttribute("data-state") || "pending"; });
    deliveryState.complete = archiveCompleted;
    window.BiddingDemoSession.saveModel(deliveryStateKey, deliveryState);
  }

  function setKnowledgeState(item, state) {
    item.setAttribute("data-state", state);
    saveKnowledgeState();
    const counts = renderKnowledgeState();
    if (one("#deliveryArchiveConfirmModal").classList.contains("open")) renderArchiveConfirmState(counts);
  }

  function setAllKnowledgeState(state) {
    knowledgeItems().forEach(function (item) { item.setAttribute("data-state", state); });
    saveKnowledgeState();
    const counts = renderKnowledgeState();
    if (one("#deliveryArchiveConfirmModal").classList.contains("open")) renderArchiveConfirmState(counts);
  }

  function renderArchiveConfirmKnowledgeList() {
    const list = one("#archiveConfirmKnowledgeList");
    if (!list) return;
    const stateMeta = {
      pending: { label: "待确认" },
      confirmed: { label: "已确认" },
      canceled: { label: "已取消" }
    };
    list.innerHTML = knowledgeItems().map(function (item, index) {
      const state = item.getAttribute("data-state") || "pending";
      const meta = stateMeta[state];
      const name = one("strong", item).textContent;
      const description = one("small", item).textContent;
      const icon = window.BiddingFileIcons.markup(name, "compact-file-icon");
      return '<div data-state="' + state + '">' + icon + '<div><strong>' + escapeHtml(name) + '</strong><small>' + escapeHtml(description) + '</small></div><details class="knowledge-state-menu state-' + state + '" name="knowledge-action-menu"><summary><span class="knowledge-state-dot"></span><span>' + meta.label + '</span><svg class="menu-chevron" viewBox="0 0 24 24"><path d="m8 10 4 4 4-4"/></svg></summary><div class="knowledge-menu-popover"><button type="button" data-modal-knowledge-action="confirm" data-knowledge-index="' + index + '"' + (state === "confirmed" ? " disabled" : "") + '><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg><span>确认沉淀</span></button><button type="button" data-modal-knowledge-action="cancel" data-knowledge-index="' + index + '"' + (state === "canceled" ? " disabled" : "") + '><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg><span>取消沉淀</span></button></div></details></div>';
    }).join("");
    all(".knowledge-state-menu", list).forEach(bindKnowledgeMenu);
  }

  function renderArchiveConfirmState(counts) {
    const alert = one("#archiveConfirmAlert");
    const title = one("#archiveConfirmAlertTitle");
    const text = one("#archiveConfirmAlertText");
    const countText = one("#archiveConfirmKnowledgeCount");
    const submit = one("#submitDeliveryArchive");
    const countParts = [];
    if (counts.confirmed) countParts.push(counts.confirmed + " 已确认");
    if (counts.pending) countParts.push(counts.pending + " 待确认");
    if (counts.canceled) countParts.push(counts.canceled + " 已取消");
    countText.className = "status-tag " + (counts.pending ? "orange" : counts.confirmed ? "green" : "gray");
    countText.textContent = countParts.join(" · ");
    renderArchiveConfirmKnowledgeList();

    if (counts.pending) {
      alert.className = "info-alert warning";
      title.textContent = "知识待沉淀内容尚未全部确认";
      text.textContent = "当前仍有 " + counts.pending + " 项待确认，请在下方列表中选择确认或取消。";
      submit.disabled = true;
      one("span:last-child", submit).textContent = "请先处理 " + counts.pending + " 项";
    } else {
      alert.className = "info-alert";
      title.textContent = "知识沉淀范围已确认";
      text.textContent = counts.confirmed + " 项内容将沉淀至知识库，" + counts.canceled + " 项内容不沉淀。";
      submit.disabled = false;
      one("span:last-child", submit).textContent = "确认归档";
    }
  }

  let readSubmission;
  let previousSubmission;
  function existingLedger() {
    return window.BiddingLedgerData.all().find(record => record.id === currentProject.id && !record.feeOnly);
  }
  function deliveryFacts(record, submission, editing) {
    const amount = record?.bidAmount ?? (currentProject.id === "BID-202601-001" ? 59.76 : "");
    const result = record && record.result !== "pending" ? window.BiddingLedgerData.resultStatus(record).label :
      submission === "submitted" ? "结果待公布" : submission === "skipped" ? "未递交" : "待递交";
    const facts = [currentProject.name, currentProject.id, currentProject.purchaser, currentProject.deadline,
      currentProject.owner, amount === "" ? "待确认" : (Number(amount) * 10000).toLocaleString("zh-CN") + " 元",
      currentProject.workspaceProfile ? "待确认" : "6%", result, currentProject.workspaceProfile ? "待确认" : "90 日"];
    all(editing ? "#deliveryArchiveConfirmModal .archive-fact-grid" : ".archive-fact-grid").forEach(grid => {
      all("strong", grid).forEach((node, index) => { node.textContent = facts[index] || "待确认"; });
    });
    if (editing) return;
    const files = one(".archive-confirm-file-list:not(.knowledge-confirm-file-list)");
    files.innerHTML = currentProject.files.map(file => '<div>' + window.BiddingFileIcons.markup(file.name, "compact-file-icon") +
      '<div><strong>' + escapeHtml(file.name) + '</strong><small>' + escapeHtml(file.size) + ' · V' + (Number(file.version) || 1) +
      '</small></div><span class="status-tag blue">' + (file.main ? "主文件" : "附件") + '</span></div>').join("");
    files.closest("section").querySelector("header .status-tag").textContent = currentProject.files.length + " 份文件";
  }
  function submissionKey(record) {
    return JSON.stringify([record?.submission, record?.submittedAt, record?.skipReason, record?.result, record?.archiveTime]);
  }

  function openArchiveConfirm() {
    if (archiveCompleted) return;
    const previous = existingLedger();
    previousSubmission = submissionKey(previous);
    readSubmission = window.BiddingLedgerData.submissionForm(previous, currentProject.deadline, state => deliveryFacts(previous, state, true));
    const counts = renderKnowledgeState();
    renderDeliveryVersionState();
    confirmVersionId = (selectedDeliveryVersion() || {}).id || "";
    renderArchiveConfirmState(counts);
    if (window.projectPrototype) window.projectPrototype.openLayer("deliveryArchiveConfirmModal");
  }

  function completeDeliveryArchive() {
    if (archiveCompleted) return;
    bidVersions = versionApi.load(currentProject);
    const latestProject = window.BiddingProjectStore.get(currentProject.id);
    const candidate = selectedDeliveryVersion();
    if (!latestProject || latestProject.status === "archived" || latestProject.stage !== "交付归档" || !candidate || candidate.id !== versionApi.getDraftBase(currentProject, bidVersions) || candidate.id !== confirmVersionId || candidate.review.status !== "approved" || candidate.check.status !== "passed" || candidate.archiveStatus === "archived") {
      toast("请先完成本次版本的智能检查和人工质量审核", "warning"); return;
    }
    if (previousSubmission !== submissionKey(existingLedger())) {
      toast("台账已更新，请关闭后重新核对递交信息", "warning"); return;
    }
    const submission = readSubmission();
    if (!submission) return;
    const beforeArchive = knowledgeCounts();
    if (beforeArchive.pending) {
      renderArchiveConfirmState(beforeArchive);
      return;
    }
    const beforeVersions = bidVersions;
    const deliveryVersion = selectedDeliveryVersion();
    if (versionApi && deliveryVersion) {
      versionApi.ensureSnapshots(currentProject, currentProject.workspaceProfile ? window.ProjectWorkspaceData.documents(currentProject) : window.BidDocumentFlowData);
      bidVersions = versionApi.archiveAll(currentProject, deliveryVersion.id);
    }
    try { upsertLedgerRecord(false, submission); }
    catch (error) {
      versionApi.save(currentProject, beforeVersions);
      bidVersions = beforeVersions;
      toast("归档资料保存失败，请核对存储空间后重试", "warning"); return;
    }
    renderDeliveryVersionState();
    archiveCompleted = true;
    const counts = renderKnowledgeState();
    renderArchiveCompletion(counts);
    saveKnowledgeState();
    saveProject({ stage: "交付归档", stageDetail: (deliveryVersion ? deliveryVersion.number + " " : "") + "已完成正式交付，全部标书版本已归档", progress: 100, status: "archived", archiveType: "delivery", deadlineText: "已完成交付" });
    deliveryFacts(existingLedger(), submission.submission);
    depositKnowledge(deliveryVersion);
    if (window.projectPrototype) window.projectPrototype.closeLayers();
    toast("交付归档已完成，" + bidVersions.length + " 个标书版本及台账记录已保存", "success");
  }

  function renderArchiveCompletion(counts) {
    const archiveTag = one("#autoArchiveTag");
    const archiveDescription = one("#autoArchiveDescription");
    const ledgerState = one("#ledgerArchiveState");
    if (archiveTag) {
      archiveTag.className = "status-tag green";
      archiveTag.textContent = "已完成归档";
    }
    if (archiveDescription) archiveDescription.textContent = "投标台账已归档 " + bidVersions.length + " 个标书版本，" + counts.confirmed + " 项知识内容已沉淀" + (counts.canceled ? "，" + counts.canceled + " 项未沉淀。" : "。");
    if (ledgerState) {
      ledgerState.className = "status-tag green";
      ledgerState.textContent = "已归档";
    }
    one("#returnDeliveryRevision").classList.add("hidden");
  }

  function openRevision() {
    const version = selectedDeliveryVersion();
    returnVersionId = version?.id || "";
    const modal = one("#deliveryReturnRevisionModal");
    const reason = one("#deliveryReturnReason");
    reason.value = "";
    if (archiveCompleted) {
      modal.setAttribute("aria-label", "取消归档");
      one("h3", modal).textContent = "取消归档";
      one(".layer-head p", modal).textContent = currentProject.name + " · " + (version?.number || "正式交付版本");
      one(".delivery-return-reason-field span", modal).textContent = "取消归档原因";
      reason.placeholder = "请填写重新修订标书的原因";
      one(".info-alert strong", modal).textContent = "项目将返回标书编制，沿用原版本号，修改后须重新检查和审核。";
      one(".info-alert span", modal).textContent = "历史交付文件、递交记录、投标结果、费用和已入库知识均保留。再次交付时追加新的归档批次。";
      one("#confirmDeliveryReturnRevision", modal).innerHTML = '<span class="btn-icon">' + window.BiddingArchive.icon(true) + '</span><span>确认取消归档</span>';
    }
    window.projectPrototype.openLayer(modal.id);
    window.setTimeout(function () { reason.focus(); }, 80);
  }

  function init() {
    if (!one("#deliveryArchiveConfirmModal")) return;
    {
      ["downloadWordPackage", "downloadPdfPackage"].forEach(function (id) {
        const link = one("#" + id); link.removeAttribute("href"); link.removeAttribute("download");
        link.setAttribute("role", "button"); link.setAttribute("tabindex", "0");
        const run = function (event) { event.preventDefault(); const version = selectedDeliveryVersion(); if (version && version.review.status === "approved") window.BiddingProjectExport.packageDownload(currentProject, version, id === "downloadPdfPackage" ? "pdf" : "docx"); else toast("请先完成人工质量审核", "warning"); };
        link.addEventListener("click", run); link.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") run(event); });
      });
    }
    renderDeliveryVersionState();
    const record = existingLedger();
    deliveryFacts(record, record?.submission || "awaiting");
    knowledgeItems().forEach(function (item, index) {
      if (["pending", "confirmed", "canceled"].includes(deliveryState.knowledge[index])) item.setAttribute("data-state", deliveryState.knowledge[index]);
    });
    const counts = renderKnowledgeState();
    if (archiveCompleted) renderArchiveCompletion(counts);
    one("#returnDeliveryRevision").addEventListener("click", openRevision);
    one("#confirmDeliveryReturnRevision").addEventListener("click", returnDeliveryForRevision);
    const archiveVersionList = one("#deliveryVersionArchiveList");
    if (archiveVersionList) {
      archiveVersionList.addEventListener("click", function (event) {
        const button = event.target.closest("[data-delivery-archive-version]");
        if (!button) return;
        activeArchiveVersionId = button.getAttribute("data-delivery-archive-version");
        renderArchiveVersionLists();
      });
    }
    const archiveFileList = one("#deliveryArchiveFileList");
    if (archiveFileList) {
      archiveFileList.addEventListener("click", function (event) {
        const item = event.target.closest("#deliveryArchiveFileList > div");
        if (!item) return;
        const previewButton = event.target.closest("[data-archive-file-preview]");
        if (previewButton) {
          openArchiveFilePreview(item);
          return;
        }
        const downloadButton = event.target.closest("[data-archive-file-download]");
        if (downloadButton) downloadArchiveFile(item, downloadButton);
      });
    }
    all(".knowledge-state-menu, .knowledge-batch-menu").forEach(bindKnowledgeMenu);
    all("[data-delivery-preview]").forEach(function (button) {
      button.addEventListener("click", function () {
        window.BiddingFilePreview.open({
          profile: button.getAttribute("data-delivery-preview"),
          name: button.getAttribute("data-preview-name"),
          size: button.getAttribute("data-preview-size"),
          context: "交付归档正式文件",
          projectId: currentProject.id, versionId: (selectedDeliveryVersion() || {}).id
        });
      });
    });
    document.addEventListener("click", function (event) {
      if (event.target.closest(".knowledge-state-menu, .knowledge-batch-menu")) return;
      all(".knowledge-state-menu, .knowledge-batch-menu").forEach(function (menu) { menu.removeAttribute("open"); });
    });
    const list = one(".archive-knowledge-list");
    if (list) {
      list.addEventListener("click", function (event) {
        const button = event.target.closest("[data-knowledge-action]");
        if (!button || button.disabled) return;
        const item = button.closest("[data-knowledge-item]");
        const state = button.getAttribute("data-knowledge-action") === "confirm" ? "confirmed" : "canceled";
        setKnowledgeState(item, state);
        const menu = button.closest("details");
        if (menu) menu.removeAttribute("open");
      });
    }
    const modalList = one("#archiveConfirmKnowledgeList");
    if (modalList) {
      modalList.addEventListener("click", function (event) {
        const button = event.target.closest("[data-modal-knowledge-action]");
        if (!button || button.disabled) return;
        const item = knowledgeItems()[Number(button.getAttribute("data-knowledge-index"))];
        if (!item) return;
        const state = button.getAttribute("data-modal-knowledge-action") === "confirm" ? "confirmed" : "canceled";
        setKnowledgeState(item, state);
      });
    }
    all("[data-knowledge-batch]").forEach(function (button) {
      button.addEventListener("click", function () {
        if (button.disabled) return;
        setAllKnowledgeState(button.getAttribute("data-knowledge-batch"));
        const menu = button.closest("details");
        if (menu) menu.removeAttribute("open");
      });
    });
    window.projectPrototype.openDeliveryAction = function (action) {
      if (action === "archive" && !archiveCompleted) openArchiveConfirm();
      else if (action === "unarchive" && archiveCompleted) openRevision();
      else toast("项目归档状态已变化，请核对后重新操作", "warning");
    };
    const entryAction = window.location.hash.slice(1);
    if (["archive", "unarchive"].includes(entryAction)) {
      window.history.replaceState(window.history.state, "", window.location.href.split("#")[0]);
      window.projectPrototype.openDeliveryAction(entryAction);
    }
    one("#submitDeliveryArchive").addEventListener("click", completeDeliveryArchive);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
