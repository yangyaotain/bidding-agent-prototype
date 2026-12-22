(function () {
  "use strict";

  const data = window.KnowledgePrototypeData || {};
  const activeSection = document.body.getAttribute("data-knowledge-section") || "all";
  const isPeoplePage = activeSection === "people";
  const catalogCollections = {
    company: data.companyRecords || [],
    certificates: data.certificates || [],
    cases: data.caseRecords || [],
    solutions: data.solutionRecords || [],
    business: data.businessRecords || [],
    templates: data.templateRecords || [],
    charts: data.chartRecords || [],
    history: data.historyRecords || []
  };
  const isCatalogPage = Object.prototype.hasOwnProperty.call(catalogCollections, activeSection);
  function getOverviewRecords() {
    const pending = (data.assets || []).filter(function (item) { return item.category === "pending"; });
    return pending.concat(data.companyRecords, data.certificates, data.peopleRecords, data.caseRecords,
      data.solutionRecords, data.businessRecords, data.templateRecords, data.chartRecords, data.historyRecords);
  }
  const currentUserName = (window.AppCurrentUser && window.AppCurrentUser.name) || "李明远";
  const validity = window.KnowledgeValidity || { info: function () { return { applicable: false, warning: false, key: "none", label: "不涉及", tone: "gray", dateText: "" }; } };
  function indexProfiles() {
    return Object.fromEntries((data.peopleProfiles || []).map(function (profile) { return [profile.id, profile]; }));
  }
  let profileMap = indexProfiles();
  let typeFilter, departmentFilter, positionFilter;
  function attributeFilter(id, key, searchId) {
    return window.KnowledgeFields.picker(document.getElementById(id), key, "", {
      query: true, multiple: key === "role",
      changed() {
        window.BiddingQuery.apply(searchId);
        mainPage = 1;
        renderCurrentPage();
      }
    });
  }
  function syncOverviewType() {
    const category = document.getElementById("knowledgeCategoryFilter").value;
    const key = category === "people" ? "role" : category;
    const old = typeFilter?.values() || [];
    const input = document.getElementById("knowledgeTypeFilter");
    const compatible = key !== "role" && input.dataset.key !== "role";
    input.dataset.key = key;
    typeFilter = window.KnowledgeFields.picker(input, key, compatible ? old : [], {
      query: true, multiple: key === "role",
      changed() {
        window.BiddingQuery.apply("knowledgeSearch");
        mainPage = 1;
        renderMainRecords();
      }
    });
    typeFilter.refresh();
  }
  function personSearchText(item, profile) {
    const associated = ["certificates", "experiences", "materials"].flatMap(key =>
      (profile[key] || []).filter(entry => !entry.deleted && entry.lifecycleState !== "archived")
        .flatMap(entry => [entry.name, entry.number, entry.project, entry.content, entry.type, entry.role]));
    return [item.name, item.id, profile.department, profile.position, item.summary,
      ...data.rolesOf(profile), ...(profile.coreAbilities || []), ...associated].join(" ").toLowerCase();
  }
  function matchesType(item, allowRole) {
    const selected = typeFilter.values();
    if (!selected.length) return true;
    if (item.category !== "people") return selected.includes(item.type);
    return allowRole && data.rolesOf(profileMap[item.id]).some(role => selected.includes(role));
  }
  let activeTab = new URLSearchParams(window.location.search).get("view") || "instore";
  let mainPage = 1;
  const mainPageSize = 10;

  const icons = {
    person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.7 3.1-6.5 7-6.5s7 2.8 7 6.5"/></svg>',
    enter: '<svg viewBox="0 0 24 24"><path d="M5 12h14M14 7l5 5-5 5"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>'
  };

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }


  function recordStatus(item) {
    if (item.lifecycleState === "archived") return { key: "archived", label: "已归档", tone: "gray", note: (item.archivedAt || "-") + " · " + (item.archivedBy || currentUserName) };
    if (item.parseStatus === "processing") return { key: "processing", label: "解析中", tone: "blue", note: "正在提取资料属性" };
    const note = item.manualFilled ? "AI 未识别结果，已人工补充" : item.category === "certificates" && !item.uploadedAt && item.dateRange ? "AI 识别：" + item.dateRange : "AI 已提取标签与摘要";
    return { key: "stored", label: "已入库", tone: "green", note: note };
  }

  function stateMatches(item, key) {
    if (key === "all") return true;
    if (key === "instore") return item.lifecycleState !== "archived";
    if (key === "validity-alert") return item.lifecycleState !== "archived" && itemHasValidityWarning(item);
    return recordStatus(item).key === key;
  }

  function fileIconMarkup(fileName) {
    if (window.BiddingFileIcons) return window.BiddingFileIcons.markup(fileName, "knowledge-record-format-icon");
    return '<span class="file-type-icon type-generic knowledge-record-format-icon"><span class="file-format-mark">FILE</span></span>';
  }

  function personValiditySummary(item) {
    const profile = profileMap[item.id] || {};
    const infos = (profile.certificates || []).filter(function (certificate) { return certificate.lifecycleState !== "archived" && !certificate.deleted; }).map(function (certificate) { return validity.info(certificate); }).filter(function (info) { return info.applicable; });
    const warnings = infos.filter(function (info) { return info.warning; });
    const expired = warnings.filter(function (info) { return info.key === "expired"; });
    if (expired.length) return { applicable: true, warning: true, label: expired.length + " 项证书已过期", tone: "red", dateText: expired[0].dateText };
    const missing = warnings.filter(function (info) { return info.key === "missing"; });
    if (missing.length) return { applicable: true, warning: true, key: "missing", label: missing.length + " 项日期待补充", tone: "orange", dateText: missing[0].dateText };
    if (warnings.length) return { applicable: true, warning: true, label: warnings.length + " 项证书临期", tone: "orange", dateText: warnings[0].dateText };
    if (infos.length) return { applicable: true, warning: false, label: "证书有效", tone: "green", dateText: "暂无到期预警" };
    return { applicable: false, warning: false, label: "未关联证书", tone: "gray", dateText: "" };
  }

  function itemValidity(item) {
    if (item.parseStatus === "processing") return { applicable: false, warning: false, key: "pending", label: "待识别", tone: "gray", dateText: "" };
    return item.category === "people" ? personValiditySummary(item) : validity.info(item);
  }

  function itemHasValidityWarning(item) {
    return itemValidity(item).warning;
  }

  function syncRecordSummary(records) {
    const available = (records || []).filter(function (item) { return !item.deleted; });
    const active = available.filter(function (item) { return item.lifecycleState !== "archived"; });
    const stored = active.filter(function (item) { return item.parseStatus !== "processing"; });
    const processing = active.filter(function (item) { return item.parseStatus === "processing"; });
    const archived = available.filter(function (item) { return item.lifecycleState === "archived"; });
    const validityAlerts = active.filter(itemHasValidityWarning);
    const values = {
      "知识资料": available.length,
      "在库资料": active.length,
      "已入库": stored.length,
      "解析中": processing.length,
      "有效期预警": validityAlerts.length,
      "已归档": archived.length
    };
    document.querySelectorAll(".knowledge-metric-copy").forEach(function (metric) {
      const label = metric.querySelector("span");
      const value = metric.querySelector("strong");
      if (label && value && Object.prototype.hasOwnProperty.call(values, label.textContent.trim())) value.textContent = values[label.textContent.trim()];
      if (label?.textContent.trim() === "有效期预警") {
        const expired = validityAlerts.filter(function (item) { return itemValidity(item).tone === "red"; }).length;
        const missing = validityAlerts.filter(function (item) { return itemValidity(item).key === "missing"; }).length;
        const expiring = validityAlerts.length - expired - missing;
        const notes = [expired && expired + " 项已过期", expiring && expiring + " 项临期", missing && missing + " 项日期待补充"];
        metric.querySelector("small").textContent = notes.filter(Boolean).join(" · ") || "当前暂无有效期预警";
      }
    });
    [
      ["instore", active.length],
      ["stored", stored.length],
      ["processing", processing.length],
      ["validity-alert", validityAlerts.length],
      ["archived", archived.length]
    ].forEach(function (entry) {
      const count = document.querySelector('[data-knowledge-tab="' + entry[0] + '"] b');
      if (count) count.textContent = entry[1];
    });
  }

  function dateCellHtml(item, overview) {
    if (item.category === "cases" && item.parseStatus !== "processing") {
      const value = item.contractDate ? '<strong>' + escapeHtml(item.contractDate) + '</strong>' : '<span>待补充</span>';
      return '<div class="knowledge-cell-stack">' + value + (overview ? '<small>合同签订时间</small>' : '') + '</div>';
    }
    const info = itemValidity(item);
    if (!info.applicable) return '<span class="knowledge-validity-na">—</span>';
    return '<div class="knowledge-cell-stack knowledge-validity-cell"><span class="status-tag ' + info.tone + '">' + escapeHtml(info.label) + '</span><small title="' + escapeHtml(info.dateText) + '">' + escapeHtml(info.dateText) + '</small></div>';
  }

  function prioritizeValidityWarnings(records) {
    if (activeTab !== "validity-alert" && activeTab !== "expiring") {
      return records.sort(function (left, right) {
        return (right.uploadedAt || 0) - (left.uploadedAt || 0) || (left.uploadOrder || 0) - (right.uploadOrder || 0);
      });
    }
    return records.slice().sort(function (left, right) {
      const leftInfo = itemValidity(left);
      const rightInfo = itemValidity(right);
      const leftExpired = leftInfo.tone === "red" ? 0 : 1;
      const rightExpired = rightInfo.tone === "red" ? 0 : 1;
      if (leftExpired !== rightExpired) return leftExpired - rightExpired;
      const leftDate = left.validityDueDate || left.endDate || "9999-12-31";
      const rightDate = right.validityDueDate || right.endDate || "9999-12-31";
      return leftDate.localeCompare(rightDate);
    });
  }

  function rowActions(item) {
    const archived = item.lifecycleState === "archived";
    const prefix = item.category === "people" ? "person-" : "";
    function button(action, content, style) {
      return '<button type="button" class="compact-btn ' + style + '" data-knowledge-action="' + action +
        '" data-knowledge-id="' + escapeHtml(item.id) + '">' + content + '</button>';
    }
    const viewLabel = isPeoplePage ? (archived ? "查看档案" : "进入档案") : "查看";
    const view = button(prefix + "detail", '<span class="btn-icon">' + icons.enter + '</span><span>' + viewLabel + '</span>', "text-btn knowledge-view-btn");
    const edit = !archived && item.parseStatus !== "processing"
      ? button(prefix + "edit", '<span class="btn-icon">' + icons.edit + '</span><span>编辑</span>', "ghost-btn") : "";
    const archive = button(archived ? "unarchive" : "archive", window.BiddingArchive.content(archived), "ghost-btn");
    const remove = archived ? button(prefix + "delete", '<span class="btn-icon">' + icons.trash + '</span><span>删除</span>', "danger-btn") : "";
    return '<div class="knowledge-row-actions">' + view + edit + archive + remove + '</div>';
  }

  function commonRow(item, showCategory, showDate) {
    const status = recordStatus(item);
    const typeTags = status.key === "processing" ? "" : (item.tags || []).slice(0, 2).join(" · ");
    const categoryTitle = showCategory ? (item.categoryLabel || "知识资料") : status.key === "processing" ? "待识别" : (item.type || "资料");
    const categoryNote = status.key === "processing" ? "解析完成后自动更新" : showCategory ? (item.type || "未识别类型") : (typeTags || "AI 自动生成标签");
    const isPerson = item.category === "people";
    const actions = rowActions(item);
    return [
      '<tr data-knowledge-row="' + escapeHtml(item.id) + '">',
      '<td><div class="knowledge-name-cell">' + (isPerson ? '<span class="knowledge-file-icon person">' + icons.person + '</span>' : fileIconMarkup(item.file)) + '<div><button class="knowledge-name-button" type="button" data-knowledge-action="' + (isPerson ? 'person-detail' : 'detail') + '" data-knowledge-id="' + escapeHtml(item.id) + '">' + escapeHtml(item.name) + '</button><span>' + escapeHtml((item.file || item.id) + (item.sourceProjectId && item.version ? ' · ' + item.version : '')) + '</span></div></div></td>',
      '<td><div class="knowledge-cell-stack"><strong title="' + escapeHtml(categoryTitle) + '">' + escapeHtml(categoryTitle) + '</strong><span title="' + escapeHtml(categoryNote) + '">' + escapeHtml(categoryNote) + '</span></div></td>',
      '<td><div class="knowledge-cell-stack"><strong>' + escapeHtml(status.key === "processing" ? "后台解析中，完成后自动更新" : item.summary || item.description || "未填写") + '</strong><span>' + escapeHtml(typeTags) + '</span></div></td>',
      '<td><div class="knowledge-cell-stack"><span class="status-tag ' + status.tone + '">' + status.label + '</span><small>' + escapeHtml(status.note) + '</small></div></td>',
      showDate ? '<td>' + dateCellHtml(item, showCategory) + '</td>' : '',
      '<td><div class="knowledge-cell-stack"><strong>' + escapeHtml(status.key === "archived" ? item.archivedAt || "-" : item.updatedAt || "-") + '</strong><span>' + escapeHtml(status.key === "archived" ? item.archivedBy || currentUserName : currentUserName) + '</span></div></td>',
      '<td>' + actions + '</td>',
      '</tr>'
    ].join("");
  }

  function mainMatches(item) {
    const query = window.BiddingQuery.value("knowledgeSearch").trim().toLowerCase();
    const category = document.getElementById("knowledgeCategoryFilter").value;
    const searchable = item.category === "people" ? item.categoryLabel + " " + personSearchText(item, profileMap[item.id] || {}) :
      [item.name, item.id, item.categoryLabel, item.type, item.summary, (item.tags || []).join(" ")].join(" ").toLowerCase();
    return !item.deleted && stateMatches(item, activeTab) &&
      (!query || searchable.indexOf(query) !== -1) &&
      (category === "all" || item.category === category) && matchesType(item, category === "people");
  }

  function renderEmptyState(id, count) {
    const empty = document.getElementById(id);
    empty.classList.toggle("hidden", count !== 0);
    if (count) return;
    const title = empty.querySelector("strong");
    const hint = empty.querySelector("span");
    title.dataset.defaultText ||= title.textContent;
    hint.dataset.defaultText ||= hint.textContent;
    const noneArchived = activeTab === "archived" && !currentCollection().some(item => !item.deleted && item.lifecycleState === "archived");
    title.textContent = noneArchived ? (isPeoplePage ? "暂无已归档人员" : "暂无已归档资料") : title.dataset.defaultText;
    hint.textContent = noneArchived ? "归档后会在这里显示，可查看、取消归档或删除。" : hint.dataset.defaultText;
  }

  function renderMainRecords() {
    const overviewRecords = getOverviewRecords();
    syncRecordSummary(overviewRecords);
    const filtered = prioritizeValidityWarnings(overviewRecords.filter(mainMatches));
    const pageCount = Math.max(1, Math.ceil(filtered.length / mainPageSize));
    mainPage = Math.min(mainPage, pageCount);
    const offset = (mainPage - 1) * mainPageSize;
    const visible = filtered.slice(offset, offset + mainPageSize);
    document.getElementById("knowledgeTableBody").innerHTML = visible.map(function (item) { return commonRow(item, true, true); }).join("");
    document.getElementById("knowledgeTableWrap").classList.toggle("hidden", filtered.length === 0);
    renderEmptyState("knowledgeEmptyState", filtered.length);
    document.getElementById("knowledgeResultCount").textContent = "当前展示 " + visible.length + " 条 · 筛选结果 " + filtered.length + " 项 · 资料共 " + overviewRecords.length + " 项";
    const pagination = document.getElementById("knowledgePagination");
    pagination.innerHTML = '<button class="knowledge-page-btn" type="button" data-main-page="' + Math.max(1, mainPage - 1) + '" aria-label="上一页"' + (mainPage === 1 ? ' disabled' : '') + '>‹</button>' +
      Array.from({ length: pageCount }, function (_, index) { const page = index + 1; return '<button class="knowledge-page-btn' + (page === mainPage ? ' active' : '') + '" type="button" data-main-page="' + page + '">' + page + '</button>'; }).join("") +
      '<button class="knowledge-page-btn" type="button" data-main-page="' + Math.min(pageCount, mainPage + 1) + '" aria-label="下一页"' + (mainPage === pageCount ? ' disabled' : '') + '>›</button>';
  }

  function catalogMatches(item) {
    if (activeSection === "cases") {
      const from = document.getElementById("contractDateFrom").value;
      const to = document.getElementById("contractDateTo").value;
      if ((from || to) && (item.parseStatus === "processing" || !item.contractDate ||
          (from && item.contractDate < from) || (to && item.contractDate > to))) return false;
    }
    const query = window.BiddingQuery.value("catalogSearch").trim().toLowerCase();
    const searchable = [item.name, item.id, item.type, item.summary, item.description, (item.tags || []).join(" ")].join(" ").toLowerCase();
    return !item.deleted && stateMatches(item, activeTab) &&
      (!query || searchable.indexOf(query) !== -1) &&
      matchesType(item, false);
  }

  function renderCatalogRecords() {
    syncRecordSummary(catalogCollections[activeSection] || []);
    const filtered = prioritizeValidityWarnings((catalogCollections[activeSection] || []).filter(catalogMatches));
    const showDate = ["company", "certificates", "cases"].includes(activeSection);
    document.getElementById("catalogTableBody").innerHTML = filtered.map(function (item) { return commonRow(item, false, showDate); }).join("");
    document.getElementById("catalogTableWrap").classList.toggle("hidden", filtered.length === 0);
    renderEmptyState("catalogEmptyState", filtered.length);
    const label = document.body.getAttribute("data-category-label") || "知识资料";
    const count = (catalogCollections[activeSection] || []).filter(item => !item.deleted).length;
    document.getElementById("catalogResultCount").textContent = "当前展示 " + filtered.length + " 条资料 · " + label + "共 " + count + " 项";
  }

  function peopleRow(item) {
    const profile = profileMap[item.id] || {};
    const certificateCount = (profile.certificates || []).filter(function (record) { return record.lifecycleState !== "archived" && !record.deleted; }).length;
    const experienceCount = (profile.experiences || []).filter(function (record) { return record.lifecycleState !== "archived" && !record.deleted; }).length;
    const materialCount = (profile.materials || []).filter(function (record) { return record.lifecycleState !== "archived" && !record.deleted; }).length;
    const archived = item.lifecycleState === "archived";
    const roles = escapeHtml(data.rolesOf(profile).join("、") || "待补充");
    const validitySummary = personValiditySummary(item);
    const attention = archived ? (item.archivedAt || "-") + " · " + (item.archivedBy || currentUserName) : validitySummary.warning ? validitySummary.dateText : "人员主档已建立";
    return [
      '<tr data-knowledge-row="' + escapeHtml(item.id) + '">',
      '<td><div class="knowledge-name-cell"><span class="knowledge-file-icon person">' + icons.person + '</span><div><button class="knowledge-name-button" type="button" data-knowledge-action="person-detail" data-knowledge-id="' + escapeHtml(item.id) + '">' + escapeHtml(item.name) + '</button><span>' + escapeHtml(item.id) + '</span></div></div></td>',
      '<td><div class="knowledge-cell-stack"><strong>' + escapeHtml(profile.department || "未填写部门") + '</strong><span>' + escapeHtml(profile.position || "待补充") + '</span></div></td>',
      '<td><div class="knowledge-cell-stack"><strong title="' + roles + '">' + roles + '</strong><span>' + escapeHtml((profile.coreAbilities || []).slice(0, 2).join(" · ")) + '</span></div></td>',
      '<td><div class="knowledge-cell-stack"><strong>' + certificateCount + ' 项证书 · ' + experienceCount + ' 段经历</strong><span>' + materialCount + ' 项证明材料已关联</span></div></td>',
      '<td><div class="knowledge-cell-stack"><span class="status-tag ' + (archived ? 'gray' : 'green') + '">' + (archived ? '已归档' : '在库') + '</span>' + (!archived && validitySummary.warning ? '<span class="status-tag ' + validitySummary.tone + ' knowledge-inline-validity">' + escapeHtml(validitySummary.label) + '</span>' : '') + '<small>' + escapeHtml(attention) + '</small></div></td>',
      '<td><div class="knowledge-cell-stack"><strong>' + escapeHtml(archived ? item.archivedAt || "-" : item.updatedAt) + '</strong><span>' + escapeHtml(archived ? item.archivedBy || currentUserName : currentUserName) + '</span></div></td>',
      '<td>' + rowActions(item) + '</td>',
      '</tr>'
    ].join("");
  }

  function peopleMatches(item) {
    const query = window.BiddingQuery.value("peopleSearch").trim().toLowerCase();
    const department = departmentFilter.values()[0];
    const position = positionFilter.values()[0];
    const profile = profileMap[item.id] || {};
    const searchable = personSearchText(item, profile);
    const tabMatch = (activeTab === "instore" && item.lifecycleState !== "archived") ||
      (activeTab === "expiring" && item.lifecycleState !== "archived" && personValiditySummary(item).warning) ||
      (activeTab === "archived" && item.lifecycleState === "archived");
    return !item.deleted && tabMatch && (!query || searchable.includes(query)) &&
      (!department || profile.department === department) &&
      (!position || profile.position === position) && matchesType(item, true);
  }

  function syncPeopleSummary() {
    const records = (data.peopleRecords || []).filter(function (item) { return !item.deleted; });
    const active = records.filter(function (item) { return item.lifecycleState !== "archived"; });
    const archived = records.filter(function (item) { return item.lifecycleState === "archived"; });
    const warnings = active.filter(function (item) { return personValiditySummary(item).warning; });
    const warningNote = document.getElementById("peopleMetricWarnings")?.parentElement.querySelector("small");
    if (warningNote) warningNote.textContent = warnings.length ? "按人员统计过期、临期或日期待补充的证书" : "当前暂无证书有效期预警";
    const linked = active.filter(function (item) {
      const profile = profileMap[item.id] || {};
      return [profile.certificates, profile.experiences, profile.materials].some(function (list) { return (list || []).some(function (record) { return record.lifecycleState !== "archived" && !record.deleted; }); });
    });
    [["peopleMetricInStore", active.length], ["peopleMetricLinked", linked.length], ["peopleMetricWarnings", warnings.length], ["peopleMetricArchived", archived.length], ["peopleTabInStore", active.length], ["peopleTabWarnings", warnings.length], ["peopleTabArchived", archived.length]].forEach(function (entry) {
      const node = document.getElementById(entry[0]);
      if (node) node.textContent = entry[1];
    });
  }

  function renderPeopleRecords() {
    syncPeopleSummary();
    const filtered = prioritizeValidityWarnings((data.peopleRecords || []).filter(peopleMatches));
    document.getElementById("peopleTableBody").innerHTML = filtered.map(peopleRow).join("");
    document.getElementById("peopleTableWrap").classList.toggle("hidden", filtered.length === 0);
    renderEmptyState("peopleEmptyState", filtered.length);
    const total = (data.peopleRecords || []).filter(function (item) { return !item.deleted; }).length;
    document.getElementById("peopleResultCount").textContent = "当前展示 " + filtered.length + " 条" + (activeTab === "archived" ? "已归档" : activeTab === "expiring" ? "预警" : "在库") + "档案 · 人员档案共 " + total + " 项";
  }

  function currentCollection() {
    if (isPeoplePage) return data.peopleRecords || [];
    if (isCatalogPage) return catalogCollections[activeSection] || [];
    return getOverviewRecords();
  }

  function findItem(id) {
    return currentCollection().find(function (item) { return item.id === id; });
  }

  function renderCurrentPage() {
    if (isPeoplePage) renderPeopleRecords();
    else if (isCatalogPage) renderCatalogRecords();
    else renderMainRecords();
  }

  function setActiveTab(value) {
    window.BiddingQuery.apply(isPeoplePage ? "peopleSearch" : isCatalogPage ? "catalogSearch" : "knowledgeSearch");
    activeTab = value;
    if (!isPeoplePage && !isCatalogPage) mainPage = 1;
    document.querySelectorAll("[data-knowledge-tab]").forEach(function (button) {
      const active = button.getAttribute("data-knowledge-tab") === value;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    renderCurrentPage();
  }

  function handleKnowledgeAction(action, item) {
    if (!item) return;
    if (action === "person-detail") {
      window.location.href = "knowledge-person-detail.html?id=" + encodeURIComponent(item.id) + "&v=20260717-3";
      return;
    }
    if (action === "person-edit") {
      window.knowledgePrototype.openPersonModal("edit", item);
      return;
    }
    if (action === "person-delete") {
      window.knowledgePrototype.openDelete(item);
      return;
    }
    if (action === "detail") window.knowledgePrototype.openDetail(item);
    const presetCategory = activeSection !== "all" && activeSection !== "people" ? activeSection : "";
    if (action === "edit") window.knowledgePrototype.openAssetModal("edit", item, presetCategory);
    if (action === "archive" || action === "unarchive") window.knowledgePrototype.openArchive(item);
    if (action === "delete") window.knowledgePrototype.openDelete(item);
  }

  function bindTableEvents() {
    document.addEventListener("click", function (event) {
      const actionButton = event.target.closest("[data-knowledge-action]");
      if (!actionButton) return;
      event.preventDefault();
      event.stopPropagation();
      handleKnowledgeAction(actionButton.dataset.knowledgeAction, findItem(actionButton.dataset.knowledgeId));
    });
  }

  function bindTabs() {
    document.querySelectorAll("[data-knowledge-tab]").forEach(function (button) {
      button.addEventListener("click", function () { setActiveTab(button.getAttribute("data-knowledge-tab")); });
    });
  }

  function initMainPage() {
    const initialCategory = new URLSearchParams(window.location.search).get("category") || "all";
    const category = document.getElementById("knowledgeCategoryFilter");
    category.value = initialCategory;
    if (!category.value) category.value = "all";
    syncOverviewType();
    category.addEventListener("change", syncOverviewType);
    window.BiddingQuery.bind("knowledgeSearch", ["knowledgeCategoryFilter"], function () { mainPage = 1; renderMainRecords(); }, "resetKnowledgeFilters");
    document.getElementById("resetKnowledgeFilters").addEventListener("click", function () {
      document.getElementById("knowledgeSearch").value = "";
      document.getElementById("knowledgeCategoryFilter").value = "all";
      typeFilter.reset();
      syncOverviewType();
      setActiveTab("instore");
      window.showToast("筛选条件已重置", "success");
    });
    document.querySelectorAll("[data-create-asset]").forEach(function (button) {
      button.addEventListener("click", function () { window.knowledgePrototype.openAssetModal("create", null, ""); });
    });
    document.getElementById("knowledgePagination").addEventListener("click", function (event) {
      const button = event.target.closest("[data-main-page]");
      if (!button || button.disabled) return;
      mainPage = Number(button.getAttribute("data-main-page")) || 1;
      renderMainRecords();
    });
  }

  function clearCatalogFilters() {
    document.getElementById("catalogSearch").value = "";
    typeFilter.reset();
    if (activeSection === "cases") {
      document.getElementById("contractDateRange").value = "all";
      document.getElementById("contractDateFrom").value = "";
      document.getElementById("contractDateTo").value = "";
    }
  }

  function contractStartDate(end, years) {
    const [year, month, day] = end.split("-").map(Number);
    const startYear = year - years;
    // 闰日倒推至平年取 2 月末，避免自动进位到 3 月。
    const lastDay = new Date(Date.UTC(startYear, month, 0)).getUTCDate();
    return new Date(Date.UTC(startYear, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
  }

  function bindContractDates() {
    const range = document.getElementById("contractDateRange");
    const from = document.getElementById("contractDateFrom");
    const to = document.getElementById("contractDateTo");
    function updateDates(event) {
      const changed = event.target;
      const now = new Date();
      const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
      if (changed === range && range.value === "all") {
        from.value = to.value = "";
      } else if (range.value === "since" && changed !== to) {
        to.value = today;
      } else if (["3", "5"].includes(range.value) && changed !== from) {
        if (changed === range && !to.value) to.value = today;
        from.value = to.value ? contractStartDate(to.value, Number(range.value)) : "";
        if (!to.value) range.value = "all";
      } else if (changed !== range) {
        range.value = from.value || to.value ? "custom" : "all";
      }
      if (from.value && to.value && from.value > to.value) {
        (changed === to ? to : from).value = "";
        window.showTransientToast("合同签订结束日期不能早于开始日期，请重新选择", "warning");
      }
      window.BiddingQuery.apply("catalogSearch");
      renderCatalogRecords();
    }
    [range, from, to].forEach(function (input) { input.addEventListener("change", updateDates); });
  }

  function initCatalogPage() {
    typeFilter = attributeFilter("catalogTypeFilter", activeSection, "catalogSearch");
    window.BiddingQuery.bind("catalogSearch", [], renderCatalogRecords, "resetCatalogFilters");
    if (activeSection === "cases") bindContractDates();
    document.getElementById("resetCatalogFilters").addEventListener("click", function () {
      clearCatalogFilters();
      setActiveTab("instore");
      window.showToast("筛选条件已重置", "success");
    });
    document.querySelectorAll("[data-create-catalog]").forEach(function (button) {
      button.addEventListener("click", function () { window.knowledgePrototype.openAssetModal("create", null, activeSection); });
    });
  }

  function initPeoplePage() {
    typeFilter = attributeFilter("peopleRoleFilter", "role", "peopleSearch");
    departmentFilter = attributeFilter("peopleDepartmentFilter", "department", "peopleSearch");
    positionFilter = attributeFilter("peoplePositionFilter", "position", "peopleSearch");
    window.BiddingQuery.bind("peopleSearch", [], renderPeopleRecords, "resetPeopleFilters");
    document.getElementById("resetPeopleFilters").addEventListener("click", function () {
      document.getElementById("peopleSearch").value = "";
      typeFilter.reset();
      departmentFilter.reset();
      positionFilter.reset();
      setActiveTab("instore");
      window.showToast("筛选条件已重置", "success");
    });
    document.querySelectorAll("[data-create-person]").forEach(function (button) {
      button.addEventListener("click", function () { window.knowledgePrototype.openPersonModal("create", null); });
    });
    document.querySelectorAll("[data-import-people]").forEach(function (button) {
      button.addEventListener("click", function () { window.knowledgePrototype.openPersonImportModal("people"); });
    });
    document.querySelectorAll("[data-import-credentials]").forEach(function (button) {
      button.addEventListener("click", function () { window.knowledgePrototype.openPersonImportModal("credentials"); });
    });
  }

  function init() {
    bindTableEvents();
    bindTabs();
    if (isPeoplePage) initPeoplePage();
    else if (isCatalogPage) initCatalogPage();
    else initMainPage();
    const allowedTabs = Array.from(document.querySelectorAll("[data-knowledge-tab]")).map(function (button) { return button.getAttribute("data-knowledge-tab"); });
    document.addEventListener("knowledge-record-changed", function (event) {
      const detail = event.detail || {};
      if (["import-person", "create-person", "sync"].includes(detail.action)) profileMap = indexProfiles();
      typeFilter.refresh();
      departmentFilter?.refresh();
      positionFilter?.refresh();
      if (detail.action === "create" || detail.action === "replace") {
        if (!isPeoplePage && !isCatalogPage) {
          document.getElementById("knowledgeSearch").value = "";
          document.getElementById("knowledgeCategoryFilter").value = "all";
          typeFilter.reset();
          syncOverviewType();
          mainPage = 1;
        } else if (isCatalogPage) {
          const category = detail.records[0].category;
          if (category !== activeSection) {
            const destination = data.categories.find(function (item) { return item.key === category; });
            if (destination) {
              window.location.href = destination.href + "?view=processing";
              return;
            }
          }
          clearCatalogFilters();
        }
        setActiveTab("processing");
        return;
      }
      renderCurrentPage();
    });
    const defaultTab = "instore";
    setActiveTab(allowedTabs.indexOf(activeTab) !== -1 ? activeTab : defaultTab);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
