(function () {
  "use strict";

  let projects = window.BiddingProjectStore.all();
  const entryParams = new URLSearchParams(window.location.search);
  let activeFilter = ["all", "ongoing", "deadline", "archived", "active"].includes(entryParams.get("filter")) ? entryParams.get("filter") : "all";
  let currentPage = 1;
  const pageSize = 10;
  const store = window.BiddingProjectStore;
  const byId = id => document.getElementById(id);
  let pendingProject = null;
  let pendingAction = "";

  const icons = {
    enter: '<svg viewBox="0 0 24 24"><path d="M5 12h14M14 7l5 5-5 5"/></svg>',
    archive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M9 13h6"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>'
  };

  function loadPendingProject() {
    projects = window.BiddingProjectStore.all();
  }

  function listStage(project) {
    const page = window.BiddingProjectStore.entry(project);
    if (page === "project-files.html") return project.status === "parsing" || project.stage === "解析中" ? "解析中" : "招标文件";
    return { "project-analysis.html": "解析结果", "project-writing.html": "标书编制", "project-quality.html": "质量审核", "project-delivery.html": "交付归档" }[page];
  }

  function updateProjectCounts() {
    const counts = projects.reduce(function (summary, project) {
      summary.all += 1;
      if (window.BiddingProjectStore.isUrgent(project)) summary.deadline += 1;
      if (project.status === "archived") summary.archived += 1;
      else summary.ongoing += 1;
      return summary;
    }, { all: 0, ongoing: 0, deadline: 0, archived: 0 });
    [
      ["allProjectMetric", counts.all],
      ["allProjectTabCount", counts.all],
      ["ongoingProjectMetric", counts.ongoing],
      ["ongoingProjectTabCount", counts.ongoing],
      ["deadlineProjectMetric", counts.deadline],
      ["deadlineProjectTabCount", counts.deadline],
      ["archivedProjectMetric", counts.archived],
      ["archivedProjectTabCount", counts.archived]
    ].forEach(function (entry) {
      const node = document.getElementById(entry[0]);
      if (node) node.textContent = String(entry[1]);
    });
    const stopped = projects.filter(store.terminated).length;
    byId("archiveBreakdown").textContent = "交付归档 " + (counts.archived - stopped) + " 个，终止归档 " + stopped + " 个";
    const near = projects.filter(function (project) { return window.BiddingProjectStore.isUrgent(project); }).sort(function (left, right) { return window.BiddingProjectStore.deadlineState(left).at - window.BiddingProjectStore.deadlineState(right).at; });
    const hint = document.getElementById("deadlineProjectHint");
    if (hint) hint.textContent = near.length ? "最早截止 " + near[0].deadline : "当前无 72 小时内截标的项目";
  }

  function projectMatches(project) {
    const query = window.BiddingQuery.value("projectSearch").trim().toLowerCase();
    const stage = document.getElementById("stageFilter").value;
    const owner = document.getElementById("ownerFilter").value;
    const searchable = [project.name, project.id, project.purchaser].join(" ").toLowerCase();
    const filterMatch = activeFilter === "all" ||
      (activeFilter === "active" && project.status !== "archived") ||
      (activeFilter === "ongoing" && project.status !== "archived") ||
      (activeFilter === "deadline" && window.BiddingProjectStore.isUrgent(project)) ||
      (activeFilter === "archived" && project.status === "archived");
    const stageMatch = stage === "all" || (stage === "解析与研判" ? ["project-files.html", "project-analysis.html"].includes(projectEntryPage(project)) : listStage(project) === stage);
    const type = byId("archiveFilter").value;
    const typeMatch = activeFilter !== "archived" || type === "all" || (project.archiveType || "delivery") === type;
    return typeMatch && filterMatch && (!query || searchable.indexOf(query) !== -1) && stageMatch && (owner === "all" || project.owner === owner);
  }

  function projectEntryPage(project) {
    return window.BiddingProjectStore.entry(project);
  }

  function projectStageDetail(project) {
    if (project.stageDetail) return project.stageDetail;
    if (project.stage === "解析中") return "AI 正在逐页识别采购文件";
    if (project.stage === "解析结果") return "待确认综合投标结论";
    if (listStage(project) === "标书编制") return "技术标、商务标编制与智能检查中";
    if (listStage(project) === "质量审核") return "技术标、商务标送审版本待人工审核";
    if (project.stage === "交付归档") return project.status === "archived" ? "已完成交付并归档" : "待确认最终交付文件";
    return "项目持续推进中";
  }

  function rowTemplate(rawProject) {
    const project = Object.assign({}, rawProject);
    ["name", "purchaser", "budget", "deadline", "deadlineText", "stageDetail", "owner", "fileName"].forEach(function (key) {
      project[key] = String(project[key] || "").replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
    });
    const timing = window.BiddingProjectStore.deadlineState(rawProject);
    const urgentClass = timing.key === "near" ? " style=\"color:#dc2626\"" : "";
    project.deadlineText = timing.label;
    const projectSubline = project.opportunityId ? '<span>招标机会转入 · ' + project.id + '</span>' : project.status === "parsing" ?
      '<span class="project-row-parsing">' + project.fileName + " · 项目编号生成中</span>" :
      "<span>" + project.id + "</span>";
    const budgetContent = project.status === "parsing" && project.budget === "待解析" ?
      '<span class="table-amount-pending">待解析</span>' :
      '<strong class="table-amount amount-text">' + project.budget + "</strong>";
    const entryHref = projectEntryPage(project) + "?id=" + encodeURIComponent(project.id);
    const stopped = store.terminated(project);
    const archived = project.status === "archived";
    const stateAction = project.status === "archived" ?
      '<button class="project-row-action-btn danger" type="button" data-project-action="delete"><span class="btn-icon">' + icons.trash + '</span><span>删除</span></button>' :
      '<button class="project-row-action-btn" type="button" data-project-action="archive"><span class="btn-icon">' + icons.archive + '</span><span>归档</span></button>';
    const actionContent = '<a class="project-entry-btn compact-btn" href="' + entryHref + '"><span class="btn-icon">' + icons.enter + '</span><span>' + (archived ? "查看项目" : "进入项目") + '</span></a>' + stateAction;
    const stageTone = stopped ? "gray" : archived ? "green" : "blue";
    const displayStage = stopped ? "终止归档" : listStage(project);
    const detail = stopped ? listStage(project) + " · " + project.termination.reason : projectStageDetail(project);
    return [
      '<tr data-project-id="' + project.id + '">',
      '<td><div class="table-primary"><div><strong title="' + project.name + '">' + project.name + "</strong>" + projectSubline + "</div></div></td>",
      '<td><strong class="purchaser-name" title="' + project.purchaser + '">' + project.purchaser + '</strong></td>',
      "<td>" + budgetContent + "</td>",
      '<td><div class="cell-stack"><strong' + urgentClass + '>' + project.deadline + '</strong><span' + urgentClass + '>' + project.deadlineText + '</span></div></td>',
      '<td><div class="stage-cell"><span class="status-tag ' + stageTone + '">' + displayStage + '</span><small title="' + detail + '">' + detail + '</small></div></td>',
      '<td><div class="table-progress' + (stopped ? " stopped" : "") + '"><span class="table-progress-track"><b style="width:' + project.progress + '%"></b></span><b>' + project.progress + '%</b></div></td>',
      '<td><div class="owner-cell"><span class="person-avatar">' + project.owner.slice(0, 1) + '</span><span>' + project.owner + '</span></div></td>',
      '<td><div class="row-actions project-list-actions">' + actionContent + '</div></td>',
      '</tr>'
    ].join("");
  }

  function renderProjects() {
    byId("archiveFilter").classList.toggle("hidden", activeFilter !== "archived");
    const filtered = projects.filter(projectMatches);
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    const pageStart = (currentPage - 1) * pageSize;
    const pageProjects = filtered.slice(pageStart, pageStart + pageSize);
    const body = document.getElementById("projectTableBody");
    const tableWrap = document.getElementById("projectTableWrap");
    const empty = document.getElementById("projectEmptyState");
    body.innerHTML = pageProjects.map(rowTemplate).join("");
    tableWrap.classList.toggle("hidden", filtered.length === 0);
    empty.classList.toggle("hidden", filtered.length !== 0);
    document.getElementById("projectResultCount").textContent = (activeFilter === "active" ? "未归档项目 · " : "") + "共 " + filtered.length + " 条项目记录 · 每页 " + pageSize + " 条";
    document.querySelector(".module-heading p").textContent = activeFilter === "active" ? "当前仅查看未归档项目；可调整阶段、切换状态或重置筛选条件。" : "统一管理招标文件、解析结果、标书编制、质量审核与交付归档。";
    renderPagination(totalPages, filtered.length);
  }

  function renderPagination(totalPages, totalItems) {
    const pagination = document.getElementById("projectPagination");
    if (!pagination) return;
    if (totalItems === 0) {
      pagination.innerHTML = "";
      return;
    }
    const buttons = ['<button class="page-btn" type="button" data-page="' + (currentPage - 1) + '" aria-label="上一页"' + (currentPage === 1 ? " disabled" : "") + ">‹</button>"];
    for (let page = 1; page <= totalPages; page += 1) {
      buttons.push('<button class="page-btn' + (page === currentPage ? " active" : "") + '" type="button" data-page="' + page + '"' + (page === currentPage ? ' aria-current="page"' : "") + ">" + page + "</button>");
    }
    buttons.push('<button class="page-btn" type="button" data-page="' + (currentPage + 1) + '" aria-label="下一页"' + (currentPage === totalPages ? " disabled" : "") + ">›</button>");
    pagination.innerHTML = buttons.join("");
  }

  function deliveryReady(project) {
    if (project.stage !== "交付归档" || !store.allowed(project, "delivery")) return false;
    const api = window.BiddingBidVersions;
    const versions = api.load(project);
    const version = api.find(versions, api.getDraftBase(project, versions));
    return version && version.check.status === "passed" && version.review.status === "approved" && version.archiveStatus !== "archived";
  }

  function showAction(action) {
    pendingAction = action;
    const project = pendingProject;
    const stopped = store.terminated(project);
    const discard = action === "discard";
    const remove = discard || action === "delete";
    const stop = action === "terminated";
    const previous = store.ledgerRecord(project.id);
    const revision = previous && !previous.feeOnly;
    const choices = !remove && deliveryReady(project);
    byId("archiveChoices").classList.toggle("hidden", !choices);
    byId("terminationFields").classList.toggle("hidden", !stop);
    byId("discardProject").classList.toggle("hidden", !stop || !store.canDiscard(project));
    byId("projectActionTitle").textContent = discard ? "删除误建项目" : remove ? "删除已归档项目" : choices ? "项目归档" : stop ? "终止项目并归档" : "交付归档";
    byId("projectActionDescription").textContent = project.id + " · " + project.owner + " · " + listStage(project) + " " + project.progress + "%";
    byId("projectActionMessage").textContent = remove ? "确认删除“" + project.name + "”？" : project.name;
    let hint = "请在交付归档页核对正式版本和递交状态，确认归档后更新台账。";
    if (stop) hint = revision ? "仅终止本次修订，原交付批次、投标结果和费用继续保留。可在已归档中恢复本次修订。" :
      "终止后停止当前任务，保留已有文件和处理记录。不新增正式投标记录，不自动沉淀知识。可在已归档项目中恢复。";
    if (remove) {
      hint = discard ? "项目及临时资料将从工作区移除，无法恢复。请确认该项目为重复或错误建项。" :
        stopped ? "移除后不可恢复。保留终止原因、操作记录及已有费用和归档成果。" : "移除项目工作区，保留台账、正式文件、结果凭证、费用和已沉淀资料。";
      if (project.opportunityId) hint += stopped && !project.termination.revision ? "来源机会将标记为已放弃。" : "来源机会将解除关联，保留原投标决定。";
    }
    byId("projectActionHint").textContent = hint;
    byId("projectActionAlert").className = "info-alert" + (remove ? " danger" : stop ? " warning" : "");
    const confirm = byId("confirmProjectAction");
    confirm.classList.toggle("danger", remove || stop);
    confirm.querySelector("span:last-child").textContent = remove ? "确认删除" : stop ? "确认终止并归档" : "前往交付归档";
  }

  function openActionModal(projectId, action) {
    window.OpportunityStore.refresh();
    pendingProject = store.get(projectId);
    if (!pendingProject || (action === "delete") !== (pendingProject.status === "archived")) {
      refreshList(); window.showToast("项目状态已变化，请核对后重新操作", "warning"); return;
    }
    byId("terminationReason").value = "";
    byId("terminationNote").value = "";
    byId("terminationRequired").classList.add("hidden");
    document.querySelector('[name="archiveMode"][value="delivery"]').checked = true;
    showAction(action === "delete" ? "delete" : deliveryReady(pendingProject) ? "delivery" : "terminated");
    window.projectPrototype.openLayer("projectActionModal");
  }

  function refreshList() {
    loadPendingProject();
    updateProjectCounts();
    renderProjects();
  }

  function confirmProjectAction() {
    try {
      window.OpportunityStore.refresh();
      const id = pendingProject.id;
      const project = store.get(id);
      if (!project || JSON.stringify(project) !== JSON.stringify(pendingProject)) {
        window.projectPrototype.closeLayers(); refreshList();
        throw new Error("项目状态已变化，请核对后重新操作。");
      }
      if (pendingAction === "delivery") {
        if (!deliveryReady(project)) throw new Error("请先完成当前版本的质量审核。");
        window.location.href = "project-delivery.html?id=" + encodeURIComponent(id);
        return;
      }
      if (pendingAction === "terminated") {
        store.terminate(id, byId("terminationReason").value, byId("terminationNote").value);
      } else store.remove(id, pendingAction === "discard");
      window.projectPrototype.closeLayers();
      refreshList();
      window.showToast(pendingAction === "terminated" ? "项目已终止归档，可在已归档中查看" : "项目工作区已删除");
    } catch (error) { window.showToast(error.message, "warning"); }
  }

  function initEvents() {
    store.terminationReasons.forEach(reason => byId("terminationReason").add(new Option(reason, reason)));
    byId("archiveChoices").addEventListener("change", event => showAction(event.target.value));
    byId("terminationReason").addEventListener("change", event => byId("terminationRequired").classList.toggle("hidden", event.target.value !== "其他原因"));
    byId("discardProject").addEventListener("click", () => showAction("discard"));
    window.addEventListener("focus", () => { window.OpportunityStore.refresh(); refreshList(); });
    document.querySelectorAll("[data-project-filter]").forEach(function (button) {
      button.addEventListener("click", function () {
        window.BiddingQuery.apply("projectSearch");
        activeFilter = button.getAttribute("data-project-filter");
        currentPage = 1;
        document.querySelectorAll("[data-project-filter]").forEach(function (item) { item.classList.toggle("active", item === button); });
        renderProjects();
      });
    });
    window.BiddingQuery.bind("projectSearch", ["stageFilter", "ownerFilter", "archiveFilter"], function () { currentPage = 1; renderProjects(); }, "resetProjectFilters");
    document.getElementById("resetProjectFilters").addEventListener("click", function () {
      activeFilter = "all";
      byId("archiveFilter").value = "all";
      currentPage = 1;
      document.getElementById("projectSearch").value = "";
      document.getElementById("stageFilter").value = "all";
      document.getElementById("ownerFilter").value = "all";
      document.querySelectorAll("[data-project-filter]").forEach(function (item) { item.classList.toggle("active", item.getAttribute("data-project-filter") === "all"); });
      renderProjects();
      if (window.showToast) window.showToast("筛选条件已重置");
    });
    document.addEventListener("click", function (event) {
      const actionButton = event.target.closest("[data-project-action]");
      if (!actionButton) return;
      const row = actionButton.closest("tr");
      if (!row) return;
      openActionModal(row.getAttribute("data-project-id"), actionButton.getAttribute("data-project-action"));
    });
    document.getElementById("projectPagination").addEventListener("click", function (event) {
      const pageButton = event.target.closest("[data-page]");
      if (!pageButton || pageButton.disabled) return;
      currentPage = Number(pageButton.getAttribute("data-page"));
      renderProjects();
    });
    document.getElementById("confirmProjectAction").addEventListener("click", confirmProjectAction);
  }

  function init() {
    loadPendingProject();
    const stageFilter = document.getElementById("stageFilter");
    if (Array.from(stageFilter.options).some(function (option) { return option.value === entryParams.get("stage"); })) stageFilter.value = entryParams.get("stage");
    // An active-stage entry includes deadline projects; retain the existing status tabs.
    document.querySelectorAll("[data-project-filter]").forEach(function (button) {
      const value = button.getAttribute("data-project-filter");
      button.classList.toggle("active", value === activeFilter || activeFilter === "active" && value === "all");
    });
    updateProjectCounts();
    renderProjects();
    initEvents();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
