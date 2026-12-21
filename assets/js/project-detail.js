(function () {
  "use strict";

  function all(selector, root) { return Array.from((root || document).querySelectorAll(selector)); }
  function one(selector, root) { return (root || document).querySelector(selector); }
  function toast(message, type, target) { if (window.showToast) window.showToast(message, type, target); }
  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }
  function saveCurrentProject(patch) {
    const current = (window.projectPrototype && window.projectPrototype.currentProject) || {};
    const next = window.BiddingProjectStore.save(current.id, patch || {});
    if (window.projectPrototype) window.projectPrototype.currentProject = next;
    return next;
  }

  function setProcessDetailsOpen(details, toggle, open) {
    if (!details || !toggle) return;
    if (open) details.removeAttribute("hidden");
    else details.setAttribute("hidden", "");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.classList.toggle("active", open);
    const label = toggle.querySelector("span:last-child");
    if (label) label.textContent = open ? "收起详情" : "展开详情";
  }

  function initFilePage() {
    const parseDetailsToggle = one("#toggleFileParseDetails");
    const parseDetails = one("#fileParseStatusDetails");
    if (parseDetailsToggle && parseDetails) {
      parseDetailsToggle.addEventListener("click", function () {
        setProcessDetailsOpen(parseDetails, parseDetailsToggle, parseDetails.hasAttribute("hidden"));
      });
    }

    const uploadModal = one("#addProjectFileModal");
    if (!uploadModal) return;
    const input = one("#projectFileInput");
    const zone = one("#projectFileUploadZone");
    const uploadList = one("#projectFileUploadList");
    let selectedFiles = [];
    let replacingRow = null;
    let deletingRow = null;
    const previewIcon = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6H5V6h6"/></svg>';
    const replaceIcon = '<svg viewBox="0 0 24 24"><path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 14v5h14v-5"/></svg>';
    const deleteIcon = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/></svg>';
    const warningIcon = '<svg viewBox="0 0 24 24"><path d="M10.3 3.8 2.7 17a2 2 0 0 0 1.8 3h15a2 2 0 0 0 1.8-3L13.7 3.8a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
    const successIcon = '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/><circle cx="12" cy="12" r="9"/></svg>';

    function setReparseControls(isParsing) {
      all('.replace-project-file-btn, .delete-project-file-btn, [data-open-layer="addProjectFileModal"]').forEach(function (button) { button.disabled = isParsing; });
      const trigger = one('[data-open-layer="reparseProjectModal"]');
      const confirm = one("#confirmProjectReparse");
      if (trigger) {
        trigger.disabled = isParsing;
        trigger.classList.toggle("is-processing", isParsing);
        const label = trigger.querySelector("span:last-child");
        if (label) label.textContent = isParsing ? "解析中" : "重新解析";
      }
      if (confirm) {
        confirm.disabled = isParsing;
        confirm.classList.toggle("is-processing", isParsing);
        const label = confirm.querySelector("span:last-child");
        if (label) label.textContent = isParsing ? "正在解析" : "确认重新解析";
      }
    }

    function fileFormatMeta(name) {
      return window.BiddingFileIcons.meta(name);
    }

    function fileTypeIconMarkup(name) {
      return window.BiddingFileIcons.markup(name);
    }

    function refreshFileTypeIcon(row, name) {
      const currentIcon = row ? row.querySelector(".file-type-icon") : null;
      if (!currentIcon) return;
      const format = fileFormatMeta(name);
      currentIcon.className = "file-type-icon type-" + format.type;
      currentIcon.setAttribute("role", "img");
      currentIcon.setAttribute("aria-label", format.label);
      currentIcon.setAttribute("title", format.label);
      currentIcon.innerHTML = '<span class="file-format-mark">' + format.mark + '</span>';
    }

    all("[data-project-file-row]").forEach(function (row) {
      const nameNode = row.querySelector(".cell-stack strong");
      refreshFileTypeIcon(row, nameNode ? nameNode.textContent : "");
    });

    all(".file-table .row-actions").forEach(function (actions) {
      const previewButton = actions.querySelector(".text-btn:not(.replace-project-file-btn):not(.delete-project-file-btn)");
      const replaceButton = actions.querySelector(".replace-project-file-btn");
      if (previewButton) {
        const row = actions.closest("[data-project-file-row]");
        const nameNode = row ? row.querySelector(".cell-stack strong") : null;
        previewButton.classList.add("file-preview-btn");
        previewButton.removeAttribute("data-toast");
        previewButton.setAttribute("title", "在新页面预览");
        previewButton.setAttribute("aria-label", "在新页面预览" + (nameNode ? nameNode.textContent : "文件"));
        const previewButtonIcon = previewButton.querySelector(".btn-icon");
        if (previewButtonIcon) previewButtonIcon.innerHTML = previewIcon;
      }
      if (replaceButton) {
        replaceButton.setAttribute("title", "重新上传文件");
        const replaceButtonIcon = replaceButton.querySelector(".btn-icon");
        if (replaceButtonIcon) replaceButtonIcon.innerHTML = replaceIcon;
      }
    });

    function fileNameFromRow(row) {
      const strong = row ? row.querySelector(".cell-stack strong") : null;
      return strong ? strong.textContent : "该文件";
    }

    function openFilePreview(row) {
      const name = fileNameFromRow(row);
      const project = window.projectPrototype.currentProject;
      if (project.workspaceProfile) { window.BiddingFilePreview.open({ profile: "project-source", name: name, projectId: project.id, size: row.children[2].textContent, context: "项目采购文件" }); return; }
      const previewFiles = {
        "采购文件.doc": { profile: "procurement", size: "372 KB" },
        "技术需求及服务规范.pdf": { profile: "technical", size: "1.8 MB" },
        "投标文件格式及报价清单.xlsx": { profile: "quote", size: "86 KB" },
        "合同主要条款.pdf": { profile: "contract", size: "620 KB" },
        "澄清答疑纪要.pdf": { profile: "clarification", size: "428 KB" }
      };
      const preview = previewFiles[name] || { profile: "uploaded", size: "—" };
      window.BiddingFilePreview.open({
        profile: preview.profile,
        name: name,
        size: preview.size,
        context: "项目采购文件"
      });
    }

    function formatSize(bytes) {
      if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
      return (bytes / 1024 / 1024).toFixed(1) + " MB";
    }

    function renderSelectedFiles() {
      if (!uploadList) return;
      if (!selectedFiles.length) {
        uploadList.innerHTML = "";
        uploadList.hidden = true;
        return;
      }
      uploadList.hidden = false;
      uploadList.innerHTML = selectedFiles.map(function (file, index) {
        return '<div class="upload-file-row" data-modal-file-index="' + index + '">' + fileTypeIconMarkup(file.name) + '<div class="cell-stack"><strong>' + escapeHtml(file.name) + '</strong><span>' + (replacingRow ? "替换文件" : "补充附件") + ' · ' + file.size + '</span></div><div class="file-progress"><span class="table-progress-track"><b style="width:100%"></b></span><b>100%</b></div><button class="ghost-btn compact-btn remove-modal-upload-file" type="button"><span class="btn-icon">' + deleteIcon + '</span><span>移除</span></button></div>';
      }).join("");
    }

    function addSelectedFiles(fileList) {
      const incoming = Array.from(fileList).map(function (file) {
        return { name: file.name, size: formatSize(file.size), sourceFile: window.BiddingDemoSession.fileHandle(file) };
      });
      selectedFiles = replacingRow ? incoming.slice(0, 1) : selectedFiles.concat(incoming);
      renderSelectedFiles();
    }

    function updateFileCount() {
      const count = all("[data-project-file-row]").length;
      const node = one("#projectFileCount");
      if (node) node.textContent = String(count);
      const rows = all("[data-project-file-row]");
      const mainRow = rows.find(function (row) { return row.dataset.main === "true"; }) || rows.find(function (row) { return /\.(pdf|docx?)$/i.test(fileNameFromRow(row)); });
      rows.forEach(function (row) { row.dataset.main = String(row === mainRow); });
      const existing = window.projectPrototype.currentProject.files || [];
      const files = rows.map(function (row) {
        const name = fileNameFromRow(row);
        const retained = row.sourceFile ? { sourceFile: row.sourceFile } : existing.find(file => file.name === name);
        return { ...retained, name, size: row.children[2].textContent, main: row === mainRow, version: Number(row.dataset.version || 1), kind: row.dataset.kind || "uploaded" };
      });
      saveCurrentProject({ files, fileName: mainRow ? fileNameFromRow(mainRow) : "" });
    }

    function markFilesChanged() {
      const currentProject = window.projectPrototype.currentProject || {};
      if (currentProject.status === "parsing") return;
      saveCurrentProject({ filesChanged: true });
      const card = one("#fileParseStatusCard");
      if (!card) return;
      card.classList.remove("completed", "parsing");
      card.classList.add("pending");
      card.setAttribute("data-parse-state", "pending");
      const icon = one("#fileParseStatusIcon");
      if (icon) icon.innerHTML = warningIcon;
      one("#fileParseStatusTitle").textContent = "文件清单已发生变化";
      one("#fileParseStatusDescription").textContent = "变更文件尚未参与解析，重新解析后会更新项目信息和全部业务数据。";
      const tag = one("#fileParseStatusTag");
      if (tag) { tag.className = "status-tag orange"; tag.textContent = "待重新解析"; }
      showPendingParse();
    }

    function showPendingParse() {
      const host = one("#fileParseFeed");
      host.textContent = "文件已变更。重新解析后，这里将显示本次文件的处理过程。";
    }

    function createParseFeed() {
      const rows = all("[data-project-file-row]");
      const main = rows.find(row => row.dataset.main === "true") || rows[0];
      const attachments = rows.filter(row => row !== main).map(fileNameFromRow);
      const file = fileNameFromRow(main);
      const methods = /\.pdf$/i.test(file) ? "识别 PDF 文字和表格，扫描页使用 OCR" : "读取正文、表格和段落层级";
      return window.BiddingAiProcess.create(one("#fileParseFeed"), [
        ["我先核对文件清单，检查主文件能否正常读取。", "读取《" + file + "》并校验文件格式"],
        [attachments.length ? "我会将 " + attachments.length + " 份附件与主文件分开处理，保留各自的来源。" : "这次只有一份主文件。我会先按目录划分章节，再逐页定位原文。", "提取目录并拆分主文件页面"],
        ["", methods],
        ["为方便核对招标要求，我会给每段原文标注所在页码。", "建立主文件页码索引"],
        [attachments.length ? "主文件共 34 页。我会同步核对附件中的补充要求。" : "主文件共 34 页。接下来核对采购人、预算和截止时间，未明确的信息留待补充。", "提取项目基本信息"],
        ["", attachments.length ? "对照《" + attachments[0] + "》" + (attachments.length > 1 ? "等附件" : "") + "与主文件的要求" : "核对采购公告与投标人须知中的关键字段"],
        ["资格条件决定能否参与投标。我会把它们和影响得分的条款分开整理。", "区分资格门槛与评分标准"],
        ["", "归类商务、技术及文件格式要求"],
        ["我会把每项要求关联到来源文件和对应条款，便于逐项复核。", "汇总投标事项并关联原文"]
      ]);
    }

    function finishParseFeed(feed, at) {
      feed.finish("已提取 8 项项目信息，整理 93 条采购要求。可在【解析结果】中核对原文。" + (at ? " · " + at : ""));
    }

    function startParseSimulation() {
      const currentProject = window.projectPrototype.currentProject || {};
      const statusCard = one("#fileParseStatusCard");
      if (currentProject.status !== "parsing" || !statusCard) return;
      setReparseControls(true);

      const duration = 20000;
      setProcessDetailsOpen(parseDetails, parseDetailsToggle, true);
      const feed = createParseFeed();
      const projectId = currentProject.id || "BID-202601-001";
      const storageKey = "biddingParseStartedAt:" + projectId;
      let startedAt = Date.now();
      try {
        const savedStartedAt = Number(window.BiddingDemoSession.sessionStorage.getItem(storageKey));
        if (savedStartedAt > 0) startedAt = savedStartedAt;
        else window.BiddingDemoSession.sessionStorage.setItem(storageKey, String(startedAt));
      } catch (error) { /* storage unavailable */ }

      const stepNames = {
        1: "文件上传与安全校验",
        2: "文件预处理",
        3: "OCR 与页码索引",
        4: "项目信息识别",
        5: "招标要求结构化解析",
        6: "生成解析结果"
      };

      function setTag(id, tone, text) {
        const node = one("#" + id);
        if (!node) return;
        node.className = "status-tag " + tone + (node.classList.contains("parse-step-status") ? " parse-step-status" : "");
        node.textContent = text;
      }

      function setMetric(id, value, description) {
        const node = one("#" + id);
        if (!node) return;
        node.textContent = value;
        if (description && node.nextElementSibling) node.nextElementSibling.textContent = description;
      }

      function updateWorkspaceProgress(progress, stepName, currentStep) {
        const progressItem = one(".project-status-grid .project-status-item:nth-child(2)");
        if (progressItem) {
          const value = progressItem.querySelector("strong");
          const bar = progressItem.querySelector(".mini-progress b");
          const hint = progressItem.querySelector("small");
          if (value) value.textContent = progress + "%";
          if (bar) bar.style.width = progress + "%";
          if (hint && hint.firstChild) hint.firstChild.nodeValue = "当前步骤：" + stepName + " ";
        }
        const parseItem = one(".project-status-grid .project-status-item:nth-child(4) strong");
        if (parseItem) parseItem.textContent = "正在解析第 " + currentStep + " / 6 步";
      }

      const stepDescriptions = all("[data-file-parse-step] > div span", statusCard).map(node => node.textContent);
      function updateStepRows(currentStep, pageCount, infoCount, requirementCount) {
        all("[data-file-parse-step]", statusCard).forEach(function (row) {
          const step = Number(row.getAttribute("data-file-parse-step"));
          const description = one(":scope > div span", row);
          if (step !== currentStep && description.textContent !== stepDescriptions[step - 1]) description.textContent = stepDescriptions[step - 1];
          const status = row.querySelector(".parse-step-status");
          row.classList.toggle("current", step === currentStep);
          if (!status) return;
          if (step < currentStep) {
            status.className = "status-tag green parse-step-status";
            status.textContent = "已完成";
          } else if (step === currentStep) {
            status.className = "status-tag blue parse-step-status";
            status.textContent = "进行中";
          } else {
            status.className = "status-tag gray parse-step-status";
            status.textContent = "等待中";
          }
        });

        const currentDescription = statusCard.querySelector('[data-file-parse-step="' + currentStep + '"] > div span');
        if (!currentDescription) return;
        if (currentStep === 3) currentDescription.textContent = "已处理 " + pageCount + " / 34 页，正在建立原文与页码索引";
        if (currentStep === 4) currentDescription.textContent = "已识别 " + infoCount + " / 8 项信息，正在提取项目关键字段";
        if (currentStep === 5) currentDescription.textContent = "已提取 " + requirementCount + " / 93 条要求，正在结构化归类";
        if (currentStep === 6) currentDescription.textContent = "正在汇总项目信息、招标要求和来源定位";
      }

      function updateFileStatuses(ratio, currentStep) {
        const statuses = all(".file-parse-status");
        const attachmentCount = Math.max(0, statuses.length - 1);
        const attachmentRatio = Math.max(0, Math.min(1, (ratio - .55) / .35));
        const completedAttachments = Math.floor(attachmentRatio * attachmentCount);
        statuses.forEach(function (status, index) {
          let tone = "gray";
          let text = "排队中";
          if (index === 0) {
            tone = currentStep <= 3 ? "blue" : "green";
            text = currentStep <= 3 ? "解析中" : "解析完成";
          } else if (currentStep >= 6 || index <= completedAttachments) {
            tone = "green";
            text = "解析完成";
          } else if (currentStep >= 4 && index === completedAttachments + 1) {
            tone = "blue";
            text = "解析中";
          }
          status.className = "status-tag " + tone + " file-parse-status";
          status.textContent = text;
        });
      }

      function renderFrame(ratio) {
        const fileCount = all("[data-project-file-row]").length;
        const attachmentCount = Math.max(0, fileCount - 1);
        const progress = Math.min(99, Math.round(12 + ratio * 87));
        const currentStep = ratio < .08 ? 1 : ratio < .17 ? 2 : ratio < .55 ? 3 : ratio < .70 ? 4 : ratio < .90 ? 5 : 6;
        const pageRatio = Math.max(0, Math.min(1, (ratio - .17) / .38));
        const infoRatio = Math.max(0, Math.min(1, (ratio - .55) / .15));
        const requirementRatio = Math.max(0, Math.min(1, (ratio - .70) / .20));
        const pageCount = Math.floor(pageRatio * 34);
        const infoCount = Math.min(8, Math.floor(infoRatio * 9));
        const requirementCount = Math.min(93, Math.floor(requirementRatio * 94));
        const remainingSeconds = Math.max(1, Math.ceil((duration * (1 - ratio)) / 1000));
        const stepName = stepNames[currentStep];

        one("#fileParseStatusTitle").textContent = "招标文件解析中";
        one("#fileParseStatusDescription").textContent = "当前执行第 " + currentStep + " / 6 步：" + stepName + "。预计约 " + remainingSeconds + " 秒后完成。";
        setTag("fileParseStatusTag", "blue", "解析中 " + progress + "%");
        updateWorkspaceProgress(progress, stepName, currentStep);
        updateStepRows(currentStep, pageCount, infoCount, requirementCount);
        updateFileStatuses(ratio, currentStep);

        setMetric("projectFileCount", String(fileCount), attachmentCount ? "主文件 1、附件 " + attachmentCount + "，正在解析" : "主文件正在解析");
        setMetric("projectParsedPageCount", pageCount + " / 34", currentStep < 3 ? "等待文件预处理完成" : pageCount < 34 ? "正在处理第 " + Math.min(34, pageCount + 1) + " 页" : "全部页面已建立来源定位");
        setMetric("projectRequirementCount", currentStep < 4 ? "待生成" : infoCount + " 项 / " + requirementCount + " 条", "项目信息 " + infoCount + " 项、招标要求 " + requirementCount + " 条");
        setMetric("projectLatestParseTime", "剩余约 " + remainingSeconds + " 秒", "任务在后台持续执行");

        const entry = [0, 0, 1, ratio < .36 ? 2 : 3, ratio < .63 ? 4 : 5, ratio < .79 ? 6 : 7, 8][currentStep];
        const detail = currentStep === 3 ? "第 " + Math.min(34, pageCount + 1) + " / 34 页"
          : currentStep === 4 ? infoCount + " / 8 项" : currentStep === 5 ? requirementCount + " / 93 条" : "";
        feed.show(entry, detail);
      }

      function completeSimulation() {
        const fileCount = all("[data-project-file-row]").length;
        const attachmentCount = Math.max(0, fileCount - 1);
        const now = new Date();
        const pad = function (value) { return String(value).padStart(2, "0"); };
        const completedAt = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
        statusCard.classList.remove("parsing");
        statusCard.classList.add("completed");
        statusCard.setAttribute("data-parse-state", "completed");
        setReparseControls(false);
        one("#fileParseStatusIcon").innerHTML = successIcon;
        one("#fileParseStatusTitle").textContent = "当前解析完成";
        one("#fileParseStatusDescription").textContent = "已处理 " + fileCount + " 份文件并识别 93 条采购要求，解析结果可用于后续业务页面。";
        setTag("fileParseStatusTag", "green", "解析完成");
        all("[data-file-parse-step]", statusCard).forEach(function (row) {
          row.classList.remove("current");
          const status = row.querySelector(".parse-step-status");
          if (status) { status.className = "status-tag green parse-step-status"; status.textContent = "已完成"; }
        });
        all(".file-parse-status").forEach(function (status) { status.className = "status-tag green file-parse-status"; status.textContent = "解析完成"; });
        setMetric("projectFileCount", String(fileCount), attachmentCount ? "主文件 1、附件 " + attachmentCount + "，全部解析完成" : "主文件 1，解析完成");
        const fullSet = !currentProject.workspaceProfile && attachmentCount === 4;
        setMetric("projectParsedPageCount", fullSet ? "74 页 / 3 表" : "34 / 34", fullSet ? "页面及工作表均已建立来源定位" : "主文件已建立来源定位");
        setMetric("projectRequirementCount", "8 项 / 93 条", "项目信息 8 项、采购要求 93 条");
        setMetric("projectLatestParseTime", pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()), "本次解析耗时约 20 秒");
        finishParseFeed(feed, completedAt);
        if (feed.following) setProcessDetailsOpen(parseDetails, parseDetailsToggle, false);
        all("[data-file-parse-step] > div span", statusCard).forEach((node, i) => { node.textContent = stepDescriptions[i]; });

        const completedProject = Object.assign({}, currentProject, {
          status: "ongoing",
          stage: "解析结果",
          stageDetail: "待确认生成投标文件",
          progress: 38,
          purchaser: !currentProject.purchaser || /待解析|正在.*提取/.test(currentProject.purchaser) ? "待补充" : currentProject.purchaser,
          budget: !currentProject.budget || currentProject.budget === "待解析" ? "待补充" : currentProject.budget,
          deadline: currentProject.deadline && currentProject.deadline !== "待解析" ? currentProject.deadline : "待补充",
          deadlineText: "解析完成，待确认生成投标文件",
          parseCompletedAt: now.toISOString(),
          parseDurationText: "约 20 秒"
        });
        completedProject.filesChanged = false;
        completedProject.parseRevision = Number(currentProject.parseRevision || 0) + 1;
        if (currentProject.workspaceProfile && window.ProjectWorkspaceData) completedProject.analysis = window.ProjectWorkspaceData.analysis(completedProject);
        window.BiddingProjectStore.save(currentProject.id, completedProject);
        try {
          window.BiddingDemoSession.sessionStorage.removeItem(storageKey);
        } catch (error) { /* storage unavailable */ }
        window.projectPrototype.updateHeader(completedProject);
        toast("AI 已完成解析，可查看解析结果");
        window.setTimeout(function () {
          if (feed.following && window.projectPrototype.currentProject === completedProject && !document.body.classList.contains("layer-open")) {
            window.location.href = "project-analysis.html?id=" + encodeURIComponent(completedProject.id);
          }
        }, 2200);
      }

      let timer = 0;
      let finishing = false;
      function tick() {
        const ratio = Math.max(0, Math.min(1, (Date.now() - startedAt) / duration));
        renderFrame(ratio);
        if (ratio >= 1 && !finishing) {
          finishing = true;
          if (timer) window.clearInterval(timer);
          completeSimulation();
        }
      }
      tick();
      if (!finishing) timer = window.setInterval(tick, 250);
    }

    const initial = window.projectPrototype.currentProject;
    if (initial.status !== "parsing") {
      if (initial.filesChanged) showPendingParse();
      else {
        const fileCount = all("[data-project-file-row]").length;
        one("#fileParseStatusDescription").textContent = "已处理 " + fileCount + " 份文件并识别 93 条采购要求，解析结果可用于后续业务页面。";
        if (initial.workspaceProfile || fileCount !== 5) {
          one("#projectParsedPageCount").textContent = "34 / 34";
          one("#projectParsedPageCount").nextElementSibling.textContent = "主文件已建立来源定位";
        }
        finishParseFeed(createParseFeed(), one("#projectLatestParseTime").textContent);
      }
    }
    if (initial.status === "archived") {
      all(".file-preview-btn").forEach(button => button.onclick = () => openFilePreview(button.closest("[data-project-file-row]")));
      return;
    }
    startParseSimulation();

    function resetUploadModal() {
      selectedFiles = [];
      one("#projectFileModalTitle").textContent = replacingRow ? "重新上传招标文件" : "补传招标文件";
      input.multiple = !replacingRow;
      input.value = "";
      renderSelectedFiles();
    }

    function appendFileRow(name, size, sourceFile) {
      const tableBody = one("#projectFileTableBody");
      if (tableBody) {
        const row = document.createElement("tr");
        row.setAttribute("data-project-file-row", "");
        row.setAttribute("data-file-type", "attachment");
        row.dataset.kind = "uploaded"; row.dataset.version = "1";
        row.sourceFile = sourceFile;
        row.innerHTML = '<td><div class="file-name-cell">' + fileTypeIconMarkup(name) + '<div class="cell-stack"><strong>' + escapeHtml(name) + '</strong><span>李明远 · 刚刚上传</span></div></div></td><td>招标附件</td><td>' + size + '</td><td><span class="status-tag orange file-parse-status">待重新解析</span></td><td><div class="row-actions"><button class="text-btn compact-btn file-preview-btn" type="button" title="在新页面预览" aria-label="在新页面预览文件"><span class="btn-icon">' + previewIcon + '</span><span>预览</span></button><button class="text-btn compact-btn replace-project-file-btn" type="button" title="重新上传文件"><span class="btn-icon">' + replaceIcon + '</span><span>重新上传</span></button><button class="text-btn compact-btn delete-project-file-btn" type="button"><span class="btn-icon">' + deleteIcon + '</span><span>删除</span></button></div></td>';
        tableBody.appendChild(row);
      } else {
        const firstRow = one("[data-project-file-row]");
        const container = firstRow ? firstRow.parentElement : null;
        if (!container) return;
        const row = document.createElement("div");
        row.className = "file-version-item";
        row.sourceFile = sourceFile;
        row.setAttribute("data-project-file-row", "");
        row.setAttribute("data-file-type", "attachment");
        row.innerHTML = fileTypeIconMarkup(name) + '<div class="cell-stack"><strong>' + escapeHtml(name) + '</strong><span>招标附件 · 上传完成 · 等待解析</span></div><div class="inline-actions"><button class="text-btn compact-btn replace-project-file-btn" type="button"><span class="btn-icon">' + replaceIcon + '</span><span>重新上传</span></button><button class="text-btn compact-btn delete-project-file-btn" type="button"><span class="btn-icon">' + deleteIcon + '</span><span>删除</span></button></div>';
        const loading = container.querySelector(".loading-line");
        container.insertBefore(row, loading || null);
      }
    }

    document.addEventListener("click", function (event) {
      const previewButton = event.target.closest(".file-preview-btn");
      if (previewButton) {
        event.preventDefault();
        openFilePreview(previewButton.closest("[data-project-file-row]"));
        return;
      }
      const addButton = event.target.closest(".add-project-file-btn");
      if (addButton) {
        replacingRow = null;
        resetUploadModal();
      }
      const replaceButton = event.target.closest(".replace-project-file-btn");
      if (replaceButton) {
        replacingRow = replaceButton.closest("[data-project-file-row]");
        resetUploadModal();
        window.projectPrototype.openLayer("addProjectFileModal");
      }
      const deleteButton = event.target.closest(".delete-project-file-btn");
      if (deleteButton) {
        deletingRow = deleteButton.closest("[data-project-file-row]");
        one("#deleteProjectFileName").textContent = "确认删除“" + fileNameFromRow(deletingRow) + "”？";
        window.projectPrototype.openLayer("deleteProjectFileModal");
      }
    });
    zone.addEventListener("click", function () { input.click(); });
    zone.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.click(); }
    });
    input.addEventListener("change", function () {
      if (!input.files.length) return;
      addSelectedFiles(input.files);
      input.value = "";
    });
    ["dragenter", "dragover"].forEach(function (name) { zone.addEventListener(name, function (event) { event.preventDefault(); zone.classList.add("dragover"); }); });
    ["dragleave", "drop"].forEach(function (name) { zone.addEventListener(name, function (event) { event.preventDefault(); zone.classList.remove("dragover"); }); });
    zone.addEventListener("drop", function (event) { if (event.dataTransfer.files.length) addSelectedFiles(event.dataTransfer.files); });
    uploadList.addEventListener("click", function (event) {
      const button = event.target.closest(".remove-modal-upload-file");
      if (!button) return;
      const index = Number(button.closest("[data-modal-file-index]").getAttribute("data-modal-file-index"));
      selectedFiles.splice(index, 1);
      renderSelectedFiles();
    });
    one("#confirmProjectFileUpload").addEventListener("click", function () {
      if (!selectedFiles.length) { toast("请选择需要上传的招标文件", "warning", "#projectFileUploadZone"); return; }
      if (replacingRow) {
        const name = selectedFiles[0].name;
        if (replacingRow.dataset.main === "true" && !/\.(pdf|docx?)$/i.test(name)) { toast("主招标文件须为 PDF / Word", "warning"); return; }
        replacingRow.dataset.version = String(Number(replacingRow.dataset.version || 1) + 1);
        replacingRow.sourceFile = selectedFiles[0].sourceFile;
        replacingRow.dataset.kind = "uploaded";
        replacingRow.querySelector(".cell-stack strong").textContent = name;
        refreshFileTypeIcon(replacingRow, name);
        const detail = replacingRow.querySelector(".cell-stack span");
        if (detail) detail.textContent = "李明远 · 刚刚重新上传";
        const sizeCell = replacingRow.children[2];
        if (sizeCell) sizeCell.textContent = selectedFiles[0].size;
        const status = replacingRow.querySelector(".file-parse-status");
        if (status) { status.className = "status-tag orange file-parse-status"; status.textContent = "待重新解析"; }
      } else {
        selectedFiles.forEach(function (file) { appendFileRow(file.name, file.size, file.sourceFile); });
      }
      updateFileCount();
      markFilesChanged();
      window.projectPrototype.closeLayers();
    });
    one("#confirmDeleteProjectFile").addEventListener("click", function () {
      if (deletingRow && deletingRow.dataset.main === "true") { toast("主招标文件需保留，请使用重新上传更换", "warning"); return; }
      if (deletingRow) deletingRow.remove();
      deletingRow = null;
      updateFileCount();
      markFilesChanged();
      window.projectPrototype.closeLayers();
    });
    one("#confirmProjectReparse").addEventListener("click", function () {
      if (!all("[data-project-file-row]").length) { toast("请至少保留一份主招标文件", "warning", "#reparseProjectModal .info-alert"); return; }
      const confirmButton = this;
      confirmButton.disabled = true;
      confirmButton.classList.add("is-processing");
      const confirmLabel = confirmButton.querySelector("span:last-child");
      if (confirmLabel) confirmLabel.textContent = "正在启动解析";
      const parsingProject = saveCurrentProject({ status: "parsing", stage: "解析中", progress: 6, fileName: fileNameFromRow(one("[data-project-file-row]")) });
      try {
        window.BiddingDemoSession.sessionStorage.setItem("biddingParseStartedAt:" + (parsingProject.id || "BID-202601-001"), String(Date.now()));
      } catch (error) { /* storage unavailable */ }
      window.setTimeout(function () {
        window.projectPrototype.closeLayers();
        if (window.projectPrototype.applyProjectState) window.projectPrototype.applyProjectState("files", parsingProject);
        setReparseControls(true);
        startParseSimulation();
      }, 180);
    });
  }

  function initAnalysisPage() {
    const tableBody = one("#resultMatterBody");
    if (!tableBody) return;
    const categoryDefinitions = [
      { key: "qualification", count: 1, prefix: "ZG" },
      { key: "score", count: 7, prefix: "PF" },
      { key: "business", count: 14, prefix: "SW" },
      { key: "technical", count: 62, prefix: "JS" },
      { key: "delivery", count: 9, prefix: "GS" }
    ];
    const processIcon = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4M4 20l1-4 3 3z"/></svg>';
    function ensureProcessCell(row) {
      if (row.querySelector(".result-process-btn")) return;
      const cell = document.createElement("td");
      cell.className = "result-process-cell";
      cell.innerHTML = '<button class="text-btn compact-btn result-process-btn" type="button">' + processIcon + '<span>补充</span></button>';
      row.appendChild(cell);
    }
    const templateRows = all("tr", tableBody).map(function (row) { return row.cloneNode(true); });
    const rowsByCategory = {};
    categoryDefinitions.forEach(function (definition) {
      const templates = templateRows.filter(function (row) { return row.getAttribute("data-result-category") === definition.key; });
      rowsByCategory[definition.key] = Array.from({ length: definition.count }, function (_, index) {
        const row = templates[index % templates.length].cloneNode(true);
        const code = row.querySelector(".matter-code");
        if (code) code.textContent = definition.prefix + "-" + String(index + 1).padStart(3, "0");
        ensureProcessCell(row);
        return row;
      });
    });
    const matterRows = [];
    let round = 0;
    let hasRow = true;
    while (hasRow) {
      hasRow = false;
      categoryDefinitions.forEach(function (definition) {
        const row = rowsByCategory[definition.key][round];
        if (row) { matterRows.push(row); hasRow = true; }
      });
      round += 1;
    }
    let activeMatterFilter = "all";
    let matterPageSize = 10;
    let matterPage = 1;
    const pageSizeSelect = one("#resultMatterPageSize");
    const pageNumbers = one("#resultMatterPageNumbers");
    const prevButton = one("#resultMatterPrev");
    const nextButton = one("#resultMatterNext");
    const matterTabs = all("[data-result-filter]");
    const matterStatus = one("#matterStatusFilter");
    const currentProject = window.projectPrototype.currentProject;
    // Keep the opening rows stable when a decision changes. Category tabs retain code order.
    const firstCodes = currentProject.workspaceProfile ? [] : ["ZG-001", "PF-001", "SW-001", "PF-003", "JS-002"];
    const firstRows = firstCodes.map(code => matterRows.find(row => one(".matter-code", row).textContent === code)).filter(Boolean);
    const overviewRows = firstRows.concat(matterRows.filter(row => !firstRows.includes(row)));

    function pageSequence(totalPages, currentPage) {
      if (totalPages <= 7) return Array.from({ length: totalPages }, function (_, index) { return index + 1; });
      const pages = [1, totalPages, currentPage - 1, currentPage, currentPage + 1].filter(function (page) { return page >= 1 && page <= totalPages; });
      const unique = Array.from(new Set(pages)).sort(function (a, b) { return a - b; });
      const sequence = [];
      unique.forEach(function (page, index) {
        if (index && page - unique[index - 1] > 1) sequence.push("ellipsis-" + index);
        sequence.push(page);
      });
      return sequence;
    }

    function renderMatterPage() {
      const query = window.BiddingQuery.value("matterSearch").trim().toLowerCase();
      const rows = activeMatterFilter === "all" ? overviewRows : matterRows;
      const matches = rows.filter(row => (!matterStatus.value || row.dataset.resultStatus === matterStatus.value) &&
        (!query || row.dataset.matterSearch.includes(query)));
      const filteredRows = activeMatterFilter === "all" ? matches : matches.filter(row => row.dataset.resultCategory === activeMatterFilter);
      matterTabs.forEach(button => {
        const key = button.dataset.resultFilter;
        button.classList.toggle("active", key === activeMatterFilter);
        one("b", button).textContent = key === "all" ? matches.length : matches.filter(row => row.dataset.resultCategory === key).length;
      });
      const total = filteredRows.length;
      const totalPages = Math.max(1, Math.ceil(total / matterPageSize));
      matterPage = Math.min(Math.max(1, matterPage), totalPages);
      const start = (matterPage - 1) * matterPageSize;
      const end = Math.min(start + matterPageSize, total);
      const fragment = document.createDocumentFragment();
      filteredRows.slice(start, end).forEach(function (row) { fragment.appendChild(row.cloneNode(true)); });
      tableBody.replaceChildren(fragment);
      one("#matterEmptyState").classList.toggle("hidden", total !== 0);
      one(".matter-pagination").classList.toggle("hidden", total === 0);
      one("#resultMatterTotal").textContent = String(total);
      prevButton.disabled = matterPage <= 1;
      nextButton.disabled = matterPage >= totalPages;
      pageNumbers.innerHTML = pageSequence(totalPages, matterPage).map(function (page) {
        if (typeof page === "string") return '<span class="matter-page-ellipsis">…</span>';
        return '<button class="page-number-btn' + (page === matterPage ? ' active' : '') + '" type="button" data-result-page="' + page + '" aria-label="第' + page + '页"' + (page === matterPage ? ' aria-current="page"' : '') + '>' + page + '</button>';
      }).join("");
    }

    function queryMatters() {
      matterPage = 1;
      renderMatterPage();
    }
    window.BiddingQuery.bind("matterSearch", ["matterStatusFilter"], queryMatters, "resetMatterFilters");
    one("#resetMatterFilters").addEventListener("click", function () {
      one("#matterSearch").value = "";
      matterStatus.value = "";
      activeMatterFilter = "all";
      queryMatters();
    });
    matterTabs.forEach(function (button) {
      button.addEventListener("click", function () {
        activeMatterFilter = button.getAttribute("data-result-filter");
        window.BiddingQuery.apply("matterSearch");
        queryMatters();
      });
    });
    pageSizeSelect.addEventListener("change", function () {
      matterPageSize = Number(pageSizeSelect.value) || 10;
      matterPage = 1;
      renderMatterPage();
    });
    prevButton.addEventListener("click", function () { if (matterPage > 1) { matterPage -= 1; renderMatterPage(); } });
    nextButton.addEventListener("click", function () { matterPage += 1; renderMatterPage(); });
    pageNumbers.addEventListener("click", function (event) {
      const button = event.target.closest("[data-result-page]");
      if (!button) return;
      matterPage = Number(button.getAttribute("data-result-page"));
      renderMatterPage();
    });
    const processRecords = { ...currentProject.analysisHandling };
    const rerunScoreButton = one("#rerunScoreForecast");
    const materials = window.ProjectAnalysisMaterials.init({
      rows: matterRows, project: currentProject, records: processRecords, esc: escapeHtml, toast,
      refresh() {
        renderMatterPage();
        showPendingForecast();
      },
      save(code, record) {
        const next = { ...processRecords, [code]: record };
        const previous = forecastState.result || materials.metrics();
        saveCurrentProject({ analysisHandling: next });
        forecastState.result = previous;
        processRecords[code] = record;
        forecastState.completedAt = 0;
        window.BiddingDemoSession.saveModel(forecastStateKey, forecastState);
        if (!forecastState.startedAt) {
          scoreForecastCard.classList.add("hidden");
          rerunScoreButton.disabled = false;
          rerunScoreButton.removeAttribute("title");
        }
      }
    });
    renderMatterPage();
    if (Object.keys(processRecords).length) {
      rerunScoreButton.disabled = false;
      rerunScoreButton.removeAttribute("title");
    }

    const scoreForecastCard = one("#scoreForecastStatusCard");
    const scoreForecastDetails = one("#scoreForecastStatusDetails");
    const scoreForecastDetailsToggle = one("#toggleScoreForecastDetails");
    const confirmScoreForecast = one("#confirmScoreForecast");
    const forecastStateKey = "scoreForecast:v1:" + window.projectPrototype.currentProject.id;
    const forecastState = window.BiddingDemoSession.bindModel(forecastStateKey, { startedAt: 0, completedAt: 0 });

    scoreForecastDetailsToggle.addEventListener("click", function () {
      setProcessDetailsOpen(scoreForecastDetails, scoreForecastDetailsToggle, scoreForecastDetails.hasAttribute("hidden"));
    });

    function setScoreForecastTag(id, tone, text) {
      const node = one("#" + id);
      node.className = "status-tag " + tone + (node.classList.contains("parse-step-status") ? " parse-step-status" : "");
      node.textContent = text;
    }

    function setScoreForecastMetric(id, value, description) {
      const node = one("#" + id);
      node.textContent = value;
      if (description && node.nextElementSibling) node.nextElementSibling.textContent = description;
    }

    function updateScoreForecastSteps(currentStep) {
      all("[data-score-forecast-step]", scoreForecastCard).forEach(function (row) {
        const step = Number(row.getAttribute("data-score-forecast-step"));
        const status = one(".parse-step-status", row);
        row.classList.toggle("current", step === currentStep);
        if (step < currentStep) {
          status.className = "status-tag green parse-step-status";
          status.textContent = "已完成";
        } else if (step === currentStep) {
          status.className = "status-tag blue parse-step-status";
          status.textContent = "进行中";
        } else {
          status.className = "status-tag gray parse-step-status";
          status.textContent = "等待中";
        }
      });
    }


    function refreshScoreForecastResult(result, persist) {
      const current = window.projectPrototype.currentProject;
      const { score, business, qualified, missing, unmet, pending, materials: count } = result;
      const disqualified = result.qualificationStatus === "unmet";
      const qualificationText = qualified ? "满足" : disqualified ? "不满足" : "待补充";
      one("#resultForecastScore").textContent = score;
      one("#businessForecastScore").textContent = "预测 " + business + " 分";
      one("#businessReadinessTrack").style.width = business * 10 + "%";
      one("#businessReadinessValue").textContent = business * 10 + "%";
      const badge = one(".result-title-line .status-tag");
      badge.textContent = unmet ? unmet + " 项不满足" : missing ? "待补充材料" : pending ? "待确认" : "综合可行";
      badge.className = "status-tag " + (unmet ? "red" : missing || pending ? "orange" : "green");
      one(".result-title-line > strong").textContent = disqualified ? "资格条件不满足" : !qualified ? "建议完善后编制" : unmet ? "建议复核投标风险" : "建议投标";
      const quick = one(".forecast-quick-list > div:nth-child(2) strong");
      quick.textContent = qualificationText;
      quick.className = qualified ? "green-text" : disqualified ? "matter-unmet" : "matter-gap";
      one(".readiness-row:first-child strong").textContent = qualified ? "100%" : qualificationText;
      one(".readiness-row:first-child .readiness-track b").style.width = qualified ? "100%" : "0%";
      const attention = one(".readiness-list").previousElementSibling.querySelector(".status-tag");
      attention.textContent = missing ? missing + " 项待补充" : result.coverage < 100 ? "证明未齐全" : "证明已齐全";
      attention.className = "status-tag " + (result.coverage < 100 ? "orange" : "green");
      one(".readiness-row:last-child strong").textContent = result.coverage + "%";
      one(".readiness-row:last-child .readiness-track b").style.width = result.coverage + "%";
      const factors = all(".readiness-factor-list > span");
      function factor(index, good, text) {
        const node = factors[index];
        node.className = good ? "positive" : "negative";
        one("i", node).textContent = good ? "+" : "−";
        one("em", node).textContent = text;
      }
      factor(0, qualified, qualified ? "资格证明已核对" : disqualified ? "已核实不满足资格条件" : "资格证明待补充或核验");
      if (current.workspaceProfile) {
        factor(1, count > 0, "本项目已关联 " + count + " 份响应材料");
        factor(2, result.coverage === 100, result.coverage < 100 ? "部分要求缺少有效证明" : "已核对所需证明材料");
        factor(3, !pending && !unmet, unmet ? unmet + " 项不满足，请核对影响" : pending ? pending + " 项待人工确认" : "相关条款及承诺已确认");
      } else {
        factor(1, result.cases > 0, "已核对 " + result.cases + " 份同类运维业绩证明");
        factor(2, result.peopleDone, result.peopleDone ? "人员证书及社保证明已核对" : "项目人员证明尚未齐全");
        factor(3, result.certsDone, result.certsDone ? "企业认证材料已核对" : "待补充 " + result.certificates);
      }
      one("#resultRecommendationText").textContent = (qualified ? "资格条件已满足。" : disqualified ? "资格条件不满足，请优先复核否决风险。" : "请先核对并补齐资格证明。") +
        (unmet ? unmet + " 项要求不满足，请核对具体影响。" : "") +
        (missing ? missing + " 项待补充有效证明。" : result.coverage === 100 ? "当前事项所需证明已齐全。" : "") +
        (pending ? pending + " 项条款或承诺待人工确认。" : "");
      one(".result-evidence-line").textContent = "已解析 34 页 · 识别 93 项要求 · 关联 " + count + " 份响应材料 · 拆解 7 项评分因素";
      if (persist && current.analysis) saveCurrentProject({ analysis: { ...current.analysis, forecastScore: score, forecastAt: new Date().toISOString() } });
    }

    function showPendingForecast() {
      const current = materials.metrics();
      const previous = forecastState.result || current;
      refreshScoreForecastResult({ ...current, score: previous.score, business: previous.business }, false);
      one(".forecast-primary > span").textContent = "上次预估分";
    }
    if (!forecastState.completedAt) {
      if (forecastState.result) showPendingForecast();
      else refreshScoreForecastResult(materials.metrics(), false);
    }

    function startScoreForecastSimulation(restoredAt) {
      const duration = 12000;
      const feed = window.BiddingAiProcess.create(one("#scoreForecastFeed"), [
        ["我先复核已处理的投标事项，区分补充证明和需要人工确认的承诺。", "核验补充说明与附件"],
        ["接下来逐条比对招标要求和证明材料。仅有相关资料，还需要核实内容是否覆盖要求。", "重新匹配知识库材料"],
        ["我会分别核对商务、技术和报价评分因素，保留缺少证明的事项。", "重新计算各项预估分"],
        ["最后汇总评分和材料缺口，更新综合投标建议。", "同步预估总分和准备情况"]
      ]);
      const total = restoredAt && forecastState.result ? forecastState.result.materials : materials.metrics().materials;
      const startedAt = forecastState.startedAt || Date.now();
      const refreshIcon = '<svg viewBox="0 0 24 24"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M18.2 9A7 7 0 0 0 6.1 6.6L4 9M5.8 15A7 7 0 0 0 17.9 17.4L20 15"/></svg>';
      const successIcon = '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/><circle cx="12" cy="12" r="9"/></svg>';
      if (restoredAt) { completeSimulation(restoredAt); return; }
      forecastState.startedAt = startedAt;
      forecastState.completedAt = 0;
      window.BiddingDemoSession.saveModel(forecastStateKey, forecastState);
      scoreForecastCard.classList.remove("hidden", "completed");
      scoreForecastCard.classList.add("parsing");
      one(".forecast-primary > span").textContent = "上次预估分";
      one("#scoreForecastStatusIcon").innerHTML = refreshIcon;
      setProcessDetailsOpen(scoreForecastDetails, scoreForecastDetailsToggle, true);
      rerunScoreButton.disabled = true;
      rerunScoreButton.classList.add("is-processing");
      rerunScoreButton.querySelector("span:last-child").textContent = "预测进行中";
      confirmScoreForecast.disabled = true;
      confirmScoreForecast.querySelector("span:last-child").textContent = "正在启动预测";
      if (scoreForecastCard.scrollIntoView) scoreForecastCard.scrollIntoView({ behavior: "smooth", block: "start" });

      function renderFrame(ratio) {
        const progress = Math.min(99, Math.max(1, Math.round(ratio * 100)));
        const currentStep = ratio < .2 ? 1 : ratio < .55 ? 2 : ratio < .82 ? 3 : 4;
        const stepNames = { 1: "核验最新补充内容", 2: "重新匹配知识材料", 3: "重新计算预测得分", 4: "刷新综合投标结论" };
        const matterCount = Math.min(93, Math.round(93 * Math.min(1, ratio / .2)));
        const knowledgeRatio = Math.max(0, Math.min(1, (ratio - .2) / .35));
        const knowledgeCount = Math.min(total, Math.round(total * knowledgeRatio));
        const factorRatio = Math.max(0, Math.min(1, (ratio - .55) / .27));
        const factorCount = Math.min(7, Math.round(7 * factorRatio));
        const remainingSeconds = Math.max(1, Math.ceil((duration * (1 - ratio)) / 1000));
        one("#scoreForecastStatusTitle").textContent = "正在重新预测评分";
        one("#scoreForecastStatusDescription").textContent = "当前执行第 " + currentStep + " / 4 步：" + stepNames[currentStep] + "。预计约 " + remainingSeconds + " 秒后完成。";
        setScoreForecastTag("scoreForecastStatusTag", "blue", "预测中 " + progress + "%");
        setScoreForecastMetric("scoreForecastMatterProgress", matterCount + " / 93", matterCount < 93 ? "正在复核第 " + Math.min(93, matterCount + 1) + " 条事项" : "93 条事项状态已完成复核");
        setScoreForecastMetric("scoreForecastKnowledgeProgress", knowledgeCount + " / " + total, currentStep < 2 ? "等待事项复核完成" : knowledgeCount < total ? "正在重新匹配知识库和补充附件" : "响应材料已完成复核");
        setScoreForecastMetric("scoreForecastFactorProgress", factorCount + " / 7", currentStep < 3 ? "等待材料匹配完成" : factorCount < 7 ? "正在计算商务、技术和报价影响" : "7 项评分因素已完成计算");
        setScoreForecastMetric("scoreForecastTimeProgress", "剩余约 " + remainingSeconds + " 秒", "任务在当前页面持续执行");
        updateScoreForecastSteps(currentStep);
        feed.show(currentStep - 1, ["", matterCount + " / 93 条事项", knowledgeCount + " / " + total + " 份材料", factorCount + " / 7 项", "已复核 " + matterCount + " 条事项"][currentStep]);
      }

      function completeSimulation(completedAt) {
        const now = new Date(completedAt || Date.now());
        const pad = function (value) { return String(value).padStart(2, "0"); };
        scoreForecastCard.classList.remove("parsing", "hidden");
        scoreForecastCard.classList.add("completed");
        one("#scoreForecastStatusIcon").innerHTML = successIcon;
        one("#scoreForecastStatusTitle").textContent = "评分预测已更新";
        const result = completedAt && forecastState.result || materials.metrics();
        const count = result.materials;
        one("#scoreForecastStatusDescription").textContent = "93 条投标事项已完成复核，最新预估总分为 " + result.score + " 分，" + result.missing + " 项待补充或核验。";
        setScoreForecastTag("scoreForecastStatusTag", "green", "预测完成");
        all("[data-score-forecast-step]", scoreForecastCard).forEach(function (row) {
          row.classList.remove("current");
          const status = one(".parse-step-status", row);
          status.className = "status-tag green parse-step-status";
          status.textContent = "已完成";
        });
        setScoreForecastMetric("scoreForecastMatterProgress", "93 / 93", "93 条事项状态已完成复核");
        setScoreForecastMetric("scoreForecastKnowledgeProgress", count + " / " + count, "知识材料及补充附件已完成匹配");
        setScoreForecastMetric("scoreForecastFactorProgress", "7 / 7", "7 项评分因素已完成计算");
        setScoreForecastMetric("scoreForecastTimeProgress", "约 12 秒", "本次预测已完成");
        const time = pad(now.getHours()) + ":" + pad(now.getMinutes());
        feed.finish(time + " 已复核 " + count + " 份材料，预估总分 " + result.score + " 分。" +
          (result.missing ? "仍有 " + result.missing + " 项待补充或核验。" : ""), result.missing ? "warning" : "success");
        forecastState.result = result;
        refreshScoreForecastResult(result, !completedAt);
        one(".forecast-primary > span").textContent = "投标预估分";
        rerunScoreButton.disabled = false;
        rerunScoreButton.classList.remove("is-processing");
        rerunScoreButton.querySelector("span:last-child").textContent = "重新预测评分";
        confirmScoreForecast.disabled = false;
        confirmScoreForecast.querySelector("span:last-child").textContent = "确认重新预测";
        if (completedAt || feed.following) setProcessDetailsOpen(scoreForecastDetails, scoreForecastDetailsToggle, false);
        if (!completedAt) {
          forecastState.startedAt = 0;
          forecastState.completedAt = now.getTime();
          window.BiddingDemoSession.saveModel(forecastStateKey, forecastState);
          window.showTransientToast("评分预测已更新，最新预估总分为 " + result.score + " 分", "success");
        }
      }

      let timer = 0;
      function tick() {
        const ratio = Math.max(0, Math.min(1, (Date.now() - startedAt) / duration));
        renderFrame(ratio);
        if (ratio >= 1) {
          window.clearInterval(timer);
          completeSimulation();
        }
      }
      timer = window.setInterval(tick, 250);
      tick();
    }

    confirmScoreForecast.addEventListener("click", function () {
      window.projectPrototype.closeLayers();
      window.setTimeout(startScoreForecastSimulation, 160);
    });
    if (forecastState.completedAt) startScoreForecastSimulation(forecastState.completedAt);
    else if (currentProject.status !== "archived" && forecastState.startedAt) startScoreForecastSimulation();

    const confirmButton = one("#confirmGenerateBid");
    if (confirmButton) confirmButton.addEventListener("click", function () {
      confirmButton.disabled = true;
      confirmButton.querySelector("span:last-child").textContent = "正在创建标书编制任务";
      const project = saveCurrentProject({ status: "ongoing", stage: "标书编制", stageDetail: "AI 自动生成中", progress: 52 });
      const projectId = project.id || "BID-202601-001";
      const startedAt = Date.now();
      try {
        window.BiddingDemoSession.sessionStorage.removeItem("biddingQualityReview:v2:" + projectId);
        window.BiddingDemoSession.sessionStorage.removeItem("biddingManualQualityReview:v1:" + projectId);
        window.BiddingDemoSession.sessionStorage.removeItem("biddingWritingStartedAt:" + projectId);
        window.BiddingDemoSession.sessionStorage.setItem("biddingWritingGeneration:v1:" + projectId, JSON.stringify({
          status: "generating",
          startedAt: startedAt,
          completedAt: 0,
          progress: 8,
          activeStep: 1,
          requiresCurrentSave: true
        }));
      } catch (error) { /* storage unavailable */ }
      window.setTimeout(function () {
        window.location.href = "project-writing.html?id=" + encodeURIComponent(projectId);
      }, 700);
    });
  }

  function initWritingPage() {
    const editor = one("#documentEditor");
    if (!editor) return;
    const sectionTitles = {
      overview: "第一章 系统理解",
      architecture: "第一章 现有系统技术栈与架构分析",
      governance: "第二章 日常运维体系",
      disaster: "第二章 故障应急与高可用保障",
      security: "第三章 稳定性与安全优化",
      implementation: "第四章 项目管理与实施保障",
      qualification: "商务标 供应商证明材料",
      cases: "商务标 同类项目业绩",
      deviation: "商务标 报价与商务响应"
    };
    all("[data-section-id]").forEach(function (button) {
      button.addEventListener("click", function () {
        all("[data-section-id]").forEach(function (item) { item.classList.toggle("active", item === button); });
        const title = sectionTitles[button.getAttribute("data-section-id")];
        one("#editorSectionTitle").textContent = title;
        one("#documentEditor h1").textContent = title.replace(/^商务标\s*/, "");
        const context = one("#bidAiContextTitle");
        if (context) context.textContent = title;
      });
    });

    const launcher = one("#bidAiLauncher");
    const panel = one("#bidAiPanel");
    const messages = one("#bidAiMessages");
    const input = one("#bidAiInput");
    const tray = one("#bidAiAttachmentTray");
    let attachments = [];

    function setPanel(open) {
      panel.classList.toggle("open", open);
      panel.setAttribute("aria-hidden", String(!open));
      launcher.classList.toggle("hidden", open);
      document.body.classList.toggle("bid-ai-open", open);
      if (open) input.focus();
    }
    launcher.addEventListener("click", function () { setPanel(true); });
    one("#closeBidAi").addEventListener("click", function () { setPanel(false); });
    one("#minimizeBidAi").addEventListener("click", function () { setPanel(false); });

    function renderAttachments() {
      tray.innerHTML = attachments.map(function (item, index) {
        return '<span><svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v5h5"/></svg><b>' + escapeHtml(item.name) + '</b><button type="button" data-remove-attachment="' + index + '" aria-label="移除附件">×</button></span>';
      }).join("");
      tray.classList.toggle("hidden", attachments.length === 0);
    }
    tray.addEventListener("click", function (event) {
      const remove = event.target.closest("[data-remove-attachment]");
      if (!remove) return;
      attachments.splice(Number(remove.getAttribute("data-remove-attachment")), 1);
      renderAttachments();
    });
    [one("#bidAiImageInput"), one("#bidAiFileInput")].forEach(function (fileInput) {
      fileInput.addEventListener("change", function () {
        attachments = attachments.concat(Array.from(fileInput.files || []).map(function (file) { return { name: file.name, type: file.type || "file" }; }));
        renderAttachments();
        fileInput.value = "";
      });
    });

    function scrollMessages() { messages.scrollTop = messages.scrollHeight; }
    function sendAiMessage(forcedPrompt) {
      const prompt = String(forcedPrompt || input.value || "").trim();
      if (!prompt && !attachments.length) { toast("请输入修改要求或上传参考材料", "warning", input); return; }
      const fileText = attachments.length ? '<small>已附加：' + attachments.map(function (item) { return escapeHtml(item.name); }).join("、") + '</small>' : "";
      messages.insertAdjacentHTML("beforeend", '<div class="bid-ai-message user"><div><p>' + escapeHtml(prompt || "请根据上传材料更新当前章节") + '</p>' + fileText + '</div></div>');
      input.value = "";
      attachments = [];
      renderAttachments();
      const thinking = document.createElement("div");
      thinking.className = "bid-ai-message assistant thinking";
      thinking.innerHTML = '<span class="bid-ai-message-avatar"><svg viewBox="0 0 24 24"><path d="M12 3 9.8 8.8 4 11l5.8 2.2L12 19l2.2-5.8L20 11l-5.8-2.2L12 3z"/></svg></span><div><p><i></i><i></i><i></i><span>正在结合评分标准和知识材料分析…</span></p></div>';
      messages.appendChild(thinking);
      scrollMessages();
      window.setTimeout(function () {
        thinking.remove();
        messages.insertAdjacentHTML("beforeend", '<div class="bid-ai-message assistant"><span class="bid-ai-message-avatar"><svg viewBox="0 0 24 24"><path d="M12 3 9.8 8.8 4 11l5.8 2.2L12 19l2.2-5.8L20 11l-5.8-2.2L12 3z"/></svg></span><div><p>已完成合规比对：P2、P3 响应时效与采购要求不一致，P4 未单列；建议修正分级响应矩阵，并将赔偿比例等强承诺保留人工确认。</p><div class="bid-ai-result-meta"><span>服务等级覆盖</span><strong>3 / 4 → 4 / 4</strong></div><button class="bid-ai-apply-result" type="button"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg><span>应用到当前章节</span></button></div></div>');
        scrollMessages();
      }, 950);
    }
    one("#sendBidAiMessage").addEventListener("click", function () { sendAiMessage(); });
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendAiMessage(); }
    });
    all("[data-ai-prompt]").forEach(function (button) {
      button.addEventListener("click", function () { sendAiMessage(button.getAttribute("data-ai-prompt")); });
    });
    messages.addEventListener("click", function (event) {
      const apply = event.target.closest(".bid-ai-apply-result");
      if (!apply || apply.disabled) return;
      const trace = one(".ai-content-trace", editor);
      const note = document.createElement("p");
      note.className = "ai-applied-content";
      note.textContent = "服务响应矩阵已按采购要求补齐 P1-P4 四级：P1 15 分钟、P2 30 分钟、P3 1 小时、P4 2 小时；超出采购文件依据的赔偿承诺仍标记为待人工确认。";
      editor.insertBefore(note, trace || null);
      apply.disabled = true;
      apply.classList.add("applied");
      apply.querySelector("span").textContent = "已应用到标书";
      toast("AI 优化内容已应用，章节已自动保存");
    });

    const submit = one("#submitQualityReview");
    submit.addEventListener("click", function () { window.projectPrototype.openLayer("submitQualityModal"); });
    one("#confirmSubmitQuality").addEventListener("click", function () {
      const project = saveCurrentProject({ stage: "标书编制", stageDetail: "智能检查执行中", progress: 88 });
      const button = this;
      button.disabled = true;
      button.querySelector("span:last-child").textContent = "正在提交检查";
      window.setTimeout(function () { window.location.href = "project-writing.html?id=" + encodeURIComponent(project.id || "BID-202601-001") + "#qualityReviewStatusCard"; }, 650);
    });

  }

  function initQualityPage() {
    const button = one("#enterDeliveryReview");
    if (!button) return;
    button.addEventListener("click", function () {
      const project = saveCurrentProject({ stage: "交付归档", stageDetail: "待最终确认", progress: 96 });
      button.disabled = true;
      button.querySelector("span:last-child").textContent = "正在准备交付文件";
      window.setTimeout(function () { window.location.href = "project-delivery.html?id=" + encodeURIComponent(project.id || "BID-202601-001"); }, 650);
    });
  }

  function initDeliveryPage() {
    const confirm = one("#confirmDeliveryReview");
    if (!confirm) return;
    confirm.addEventListener("click", function () {
      all(".formal-export-btn").forEach(function (button) { button.disabled = false; });
      one("#deliveryReadinessAlert").classList.add("confirmed");
      one("#deliveryHeroTitle").textContent = "最终确认已完成，正式交付已开放";
      one("#deliveryHeroDescription").textContent = "4 项关键信息已确认，正式文件可以输出，项目将在生成交付文件后自动归档。";
      one("#deliveryHeroTag").className = "status-tag green";
      one("#deliveryHeroTag").textContent = "可正式交付";
      one("#deliveryStatusText").textContent = "已完成确认";
      one("#deliveryStatusHint").textContent = "正式文件输出已开放";
      one("#deliveryChecklistStatus").className = "status-tag green";
      one("#deliveryChecklistStatus").textContent = "4 / 4 已确认";
      one("#deliveryPackageTag").className = "status-tag green";
      one("#deliveryPackageTag").textContent = "可正式输出";
      all(".delivery-final-tag").forEach(function (tag) { tag.className = "status-tag green delivery-final-tag"; tag.textContent = "已确认"; });
      saveCurrentProject({ stage: "交付归档", stageDetail: "可正式交付", progress: 100 });
      window.projectPrototype.closeLayers();
      toast("最终确认已完成，正式交付文件输出已开放");
    });
    all("[data-export-type]").forEach(function (button) {
      button.addEventListener("click", function () {
        if (button.disabled) return;
        const type = button.getAttribute("data-export-type");
        const names = { word: "Word 文件", pdf: "PDF 文件", package: "正式交付文件包" };
        one("#exportProgressTitle").textContent = "正在生成" + names[type];
        one("#exportProgressText").textContent = "正在汇编技术标、商务标、采购依据和校验清单";
        one("#finishExportBtn").classList.add("hidden");
        window.projectPrototype.openLayer("exportProgressModal");
        window.setTimeout(function () {
          one("#exportProgressText").textContent = names[type] + "已生成，目录、页码、书签和文件命名检查通过。";
          one("#finishExportBtn").classList.remove("hidden");
        }, 1100);
      });
    });
  }

  function init() {
    if (!window.projectPrototype || !window.projectPrototype.currentProject) return;
    initFilePage();
    initAnalysisPage();
    if (window.projectPrototype.currentProject.status === "archived") return;
    initWritingPage();
    initQualityPage();
    initDeliveryPage();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
