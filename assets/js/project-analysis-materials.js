(function () {
  "use strict";

  const evidence = window.OpportunityEvidence;
  const knowledge = window.KnowledgePrototypeData;
  const labels = { unmet: "不满足", satisfied: "已满足", ai: "AI处理" };
  const tones = { unmet: "red", satisfied: "green", ai: "blue" };
  const verdicts = { pending: "待核验", valid: "符合要求", invalid: "不符合要求", expired: "已过期", reference: "供参考" };
  const verdictTones = { pending: "orange", valid: "green", invalid: "red", expired: "red", reference: "blue" };
  const previewIcon = '<span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></span>';
  const removeIcon = '<span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg></span>';
  const folderIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18"/></svg>';

  function planFor(project, item, library) {
    const needs = [], matched = [], covered = new Set();
    const deadline = Date.parse((project.deadline || "").replace(" ", "T")) || Date.now();
    const plan = { needs, matched, covered, group: "响应材料", empty: "无需证明材料", advice: item.advice };
    function link(record, need, reason, reference = false) {
      if (!record || !record.file) return;
      const check = evidence.availability(record, deadline);
      const usable = check.key === "supported";
      if (reference && !usable) return;
      let verdict = reference ? "reference" : "valid";
      if (!usable) {
        verdict = check.key === "expired" ? "expired" : "invalid";
        if (check.key === "partial" || record.parseStatus === "processing") verdict = "pending";
      }
      if (verdict === "valid" && need) covered.add(need);
      const previous = matched.find(file => file.record.id === record.id);
      if (previous && (previous.verdict === "valid" || verdict !== "valid")) return;
      const entry = { record, name: record.file, verdict, reason: usable ? reason : check.reason };
      if (previous) Object.assign(previous, entry);
      else matched.push(entry);
    }
    function proof(id, need, reason) {
      needs.push(need);
      link(library.get(id), need, reason);
    }
    function reference(id, reason) { link(library.get(id), "", reason, true); }

    if (project.workspaceProfile && item.category === "qualification") {
      plan.group = "资格证明";
      const match = evidence.matchQualification({ name: project.name, qualification: item.requirement, deadline: project.deadline, summary: project.sourceSummary });
      evidence.qualificationViewRows(match).forEach(row => {
        const need = evidence.requirementText(row) || row.title;
        if (!needs.includes(need)) needs.push(need);
        row.materials.forEach((record, index) => {
          const valid = row.conclusion === "matched" && (index === 0 || row.kind === "cases");
          link(library.get(record.id) || record, need, row.reason, !valid && record.state === "supported");
        });
      });
      if (!needs.length) needs.push("项目资格证明");
    } else if (item.category === "business") {
      plan.empty = "待人工确认";
      plan.advice = "按企业实际情况核对报价、付款及履约条款，偏离与承诺须人工确认。";
      reference("KB-TPL-002", "对照商务条款、响应内容与偏离说明，具体承诺需人工确认。");
    } else if (project.workspaceProfile) {
      if (item.category === "score") {
        if (item.template === "PF-004") needs.push("项目人员资格证明");
        if (item.template === "PF-005") needs.push("同类项目业绩证明");
      } else if (item.category === "delivery") {
        reference("KB-TPL-006", "可参考封面和目录结构，签章及递交要求以本项目文件为准。");
      } else if (/数据安全|安全保障|信息安全/.test(item.requirement)) {
        reference("KB-SOL-137", "可参考安全治理、技术防护及应急体系的编写结构。");
      } else if (/运维|应急/.test(item.requirement)) {
        reference("KB-SOL-064", "可参考运维流程和故障应急措施。");
      }
    } else {
      switch (item.template) {
        case "ZG-001":
          proof("KB-COMP-001", "有效营业执照", "企业主体资格资料包含营业执照，可用于独立法人资格证明。");
          break;
        case "PF-002":
          plan.advice = "参考巡检、发布、测试及应急流程，按本项目评分标准完善方案。";
          reference("KB-SOL-064", "材料覆盖日常巡检、迭代发布、测试与故障应急。");
          break;
        case "PF-004":
          plan.group = "项目人员证明";
          needs.push("项目负责人资格证书", "实施人员资格证书", "项目负责人近三个月社保证明", "实施人员近三个月社保证明");
          break;
        case "PF-005":
          plan.group = "同类项目业绩";
          proof("KB-CASE-021", "同类运维项目业绩", "合同及验收证明涉及港口业务平台、接口与基础设施运维。");
          break;
        case "PF-006":
          plan.group = "企业资质证明";
          proof("KB-CERT-003", "ISO 9001", "质量管理体系认证可用于企业管理能力评分。");
          proof("KB-CERT-006", "ISO 27001", "信息安全管理体系认证对应信息安全管理要求。");
          proof("KB-CERT-008", "ISO 20000", "IT 服务管理体系认证对应服务管理要求。");
          needs.push("ITSS 资质", "CMMI 资质");
          break;
        case "JS-031":
          plan.advice = "按 P1 至 P4 分级编制响应时效表，承诺时间须人工确认。";
          plan.empty = "待人工确认";
          reference("KB-TPL-004", "可按响应参数、偏离说明等字段编制技术偏离表。");
          break;
        case "GS-006":
          plan.advice = "将重大故障报告纳入交付清单，明确处置后 3 日内提交。";
          reference("KB-SOL-064", "运维方案包含故障应急处置和服务报告编制流程。");
          break;
      }
    }
    return plan;
  }

  function evaluate(item, files) {
    const plan = item.plan;
    const manual = files.map(file => {
      const checks = (file.checks || []).filter(need => plan.needs.includes(need));
      let verdict = plan.needs.length ? file.verdict || "pending" : "reference";
      if (verdict === "valid" && !checks.length) verdict = "pending";
      const reason = { valid: "已人工核对：" + checks.join("、"), pending: "请核对文件内容、适用范围和证明期间。", expired: "材料已过期，请补充有效证明。", invalid: "人工核对未通过，不能用于证明当前要求。", reference: "人工补充的编制参考，关键承诺仍需确认。" }[verdict];
      return { ...file, checks, verdict, reason };
    });
    const missing = plan.needs.filter(need => !plan.covered.has(need) && !manual.some(file => file.verdict === "valid" && file.checks.includes(need)));
    const status = missing.length ? "unmet" : plan.needs.length ? "satisfied" : item.initial;
    const filesAll = plan.matched.concat(manual);
    let advice = plan.advice;
    if (missing.length) {
      const remaining = missing.join("、").length > 40 ? (plan.group + "，共 " + missing.length + " 项待核对") : missing.slice(0, 2).join("、") + (missing.length > 2 ? "等 " + missing.length + " 项材料" : "");
      advice = (plan.needs.length > missing.length ? "已核对部分材料，尚需补充" : "请补充并核对") + remaining + "。";
    } else if (plan.needs.length) {
      advice = "已核对" + (plan.needs.length === 1 ? plan.needs[0] : plan.group) + "，可纳入对应投标章节。";
    } else if (manual.length) {
      advice = "结合补充材料编制响应，具体参数及承诺须人工确认。";
    }
    return { missing, status, advice, files: filesAll, manual };
  }

  // Retained excerpts are tied to local catalog versions. Never use another document's fallback PDF.
  const excerpts = {
    "KB-COMP-001@V2.1": "营业执照（副本）\n主体类型：企业法人\n核准日期：2023 年 6 月 18 日\n营业期限：长期",
    "KB-CASE-021@V2.0": "合同关键页 · 服务范围\n负责集装箱业务平台、接口与基础设施的运行维护，开展日常巡检和故障处置。\n履约期间：2023 年至 2025 年",
    "KB-CERT-006@V1.3": "认证标准：ISO/IEC 27001\n证书编号：ISC-27******86\n认证范围：信息系统集成、软件开发与运维服务相关的信息安全管理活动\n有效期：2023-08-29 至 2026-08-28",
    "KB-CERT-008@V1.1": "认证标准：ISO/IEC 20000-1\n证书编号：ITSM-20******31\n认证范围：面向客户提供的信息技术运行维护服务管理体系\n有效期：2023-09-06 至 2026-09-05",
    "KB-SOL-064@V3.4": "一、日常运维\n巡检应用、数据库和接口运行状态，登记异常和处理结果。\n二、迭代发布\n发布前完成测试与回退验证，发布后复核服务状态。\n三、应急保障\n按故障等级通知责任人，记录恢复过程并提交事件分析报告。",
    "KB-SOL-137@V1.0": "安全保障措施\n按岗位划分数据访问权限，定期复核授权清单。记录异常操作并按事件等级启动应急响应。",
    "KB-TPL-002@V2.8": "商务条款偏离表\n序号　条款编号　商务条款　响应内容　偏离结论　说明\n\n填报说明：逐条列明付款、履约、验收及违约责任等条款的响应情况。",
    "KB-TPL-004@V3.2": "技术偏离表\n序号　技术要求　响应参数　偏离情况　证明材料及页码\n\n填报说明：响应参数应逐项对应招标要求，存在偏离时须明确说明差异。",
    "KB-TPL-006@V3.0": "投标文件\n项目名称：________________\n项目编号：________________\n投标人（盖章）：________________\n\n目录\n一、投标函\n二、资格证明材料\n三、商务响应\n四、技术响应"
  };

  function preview(file, context = "response-material") {
    const source = file.record ? file.record.sourceFile : file.source;
    const page = Number(file.record?.page || file.page);
    const located = Number.isInteger(page) && page > 0;
    if (!source && file.record) {
      const payload = evidence.materialPayload(file.record);
      const excerpt = excerpts[file.record.id + "@" + file.record.version];
      if (excerpt && !payload.sections.length && !payload.sourceUrl) {
        payload.sections.push({ title: file.record.name + "（节选）", text: excerpt });
      }
      const href = evidence.previewHref(payload);
      const index = located ? payload.sections.findIndex(section => Number(section.page) === page) : -1;
      window.open(index < 0 ? href : href.replace("#evidence=", "&page=" + (index + 1) + "#evidence="), "_blank", "noopener");
      return;
    }
    if (!source) return window.showToast("未留存该附件，请重新补充。", "warning");
    const token = Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, "0")).join("");
    const tab = window.open("file-preview.html?profile=ai-attachment&context=" + context + "&transfer=" + token + (located ? "&page=" + page : ""), "_blank");
    if (!tab) return window.showToast("请允许打开新标签页后重试。", "warning");
    const origin = window.origin || location.origin;
    const timer = setTimeout(() => window.removeEventListener("message", send), 8000);
    async function send(event) {
      if (event.source !== tab || event.origin !== origin || event.data?.type !== "bidding-attachment-ready" || event.data.token !== token) return;
      clearTimeout(timer);
      window.removeEventListener("message", send);
      const original = source.demoFileToken ? await window.BiddingDemoSession.loadFile(source) : source;
      if (!(original instanceof File)) return window.showToast("该文件暂时无法读取，请重新补充。", "warning");
      tab.postMessage({ type: "bidding-attachment-file", token, file: original }, origin === "null" || location.protocol === "file:" ? "*" : origin);
    }
    window.addEventListener("message", send);
  }

  function init({ rows, project, records, esc, save, toast, refresh }) {
    const byId = id => document.getElementById(id);
    const icon = name => window.BiddingFileIcons.markup(name, "compact-file-icon");
    const library = new Map(evidence.records().concat(knowledge.templateRecords).map(record => [record.id, record]));
    const items = new Map();
    const attachmentList = byId("resultProcessAttachments");
    const input = byId("resultProcessFileInput");
    const note = byId("resultProcessNote");
    const drawer = byId("matterDetailDrawer");
    const sourceTab = byId("matterSourceTab");
    const materialTab = byId("matterMaterialTab");
    const sourcePanel = byId("matterSourcePanel");
    const materialPanel = byId("matterMaterialPanel");
    const processModal = byId("resultProcessModal");
    let active, draft, sourceGroups;
    const tag = (tone, text) => '<span class="status-tag ' + tone + '">' + esc(text) + '</span>';
    const previewButton = index => '<button type="button" class="text-btn compact-btn" data-material-preview="' + index + '">' + previewIcon + '预览</button>';
    function fileLabel(name, description, multiple) {
      return (multiple ? folderIcon : icon(name)) + '<span class="matter-link-copy"><strong title="' + esc(name) + '">' + esc(name) + '</strong><small>' + description + '</small></span>';
    }
    function summary(item) {
      const { files, missing, manual } = item.result;
      const warning = missing.length ? '<span class="matter-gap">待补充 ' + missing.length + ' 项</span>' : "";
      if (!files.length) {
        const text = missing.length ? "待补充材料" : item.plan.empty;
        return '<button class="matter-link matter-empty' + (missing.length ? ' matter-gap' : '') + '" type="button" data-material-detail>' + folderIcon + text + '</button>';
      }
      const many = files.length > 1;
      const name = many ? item.plan.group + "（" + files.length + "份）" : files[0].name;
      const count = item.plan.matched.length;
      const origin = [];
      if (count) origin.push(many ? "知识库 " + count + "份" : "知识库");
      if (manual.length) origin.push(many ? "人工补充 " + manual.length + "份" : "人工补充");
      const issue = manual.concat(item.plan.matched).find(file => ["expired", "pending", "invalid"].includes(file.verdict));
      if (issue) origin.push('<span class="matter-gap">' + verdicts[issue.verdict] + '</span>');
      else if (!many && !missing.length) origin.push(esc(files[0].record?.categoryLabel || (files[0].verdict === "reference" ? "供参考" : "")));
      if (warning) origin.push(warning);
      return '<button class="matter-link" type="button" data-material-detail>' + fileLabel(name, origin.filter(Boolean).join(" · "), many) + '</button>';
    }
    function render(item) {
      const record = records[item.code];
      const result = item.result = evaluate(item, record?.files || []);
      const row = item.row;
      row.dataset.resultStatus = result.status;
      row.children[2].innerHTML = '<span class="matter-strategy">' + esc(result.advice) + '</span>';
      row.children[3].innerHTML = tag(tones[result.status], labels[result.status]);
      row.children[5].innerHTML = summary(item);
      const materialButton = row.querySelector("[data-material-detail]");
      materialButton.setAttribute("aria-controls", drawer.id);
      materialButton.setAttribute("aria-haspopup", "dialog");
      const button = row.querySelector(".result-process-btn");
      button.classList.toggle("processed", !!record);
      button.title = record ? "已保存处理，可继续补充" : "处理事项";
      button.setAttribute("aria-label", item.code + " " + button.title);
    }
    function position(source) {
      return [source.page && "第" + source.page + "页", source.section, source.clause].filter(Boolean).join(" · ") || "位置待确认";
    }
    rows.forEach(row => {
      const button = row.querySelector(".result-source-btn");
      const data = button.dataset;
      const code = row.querySelector(".matter-code").textContent;
      const category = row.dataset.resultCategory;
      const title = project.workspaceProfile ? data.section : data.title;
      const sources = [];
      if (project.workspaceProfile) {
        for (const file of project.files || []) {
          (file.sections || []).forEach((section, index) => {
            const requirement = row.children[1].textContent.trim();
            if (!requirement || !section.text?.includes(requirement)) return;
            sources.push({ file: file.name, section: section.title, page: section.page, previewPage: index + 1, original: section.text, clause: section.clause });
          });
        }
      }
      const main = project.files?.find(file => file.main);
      if (!sources.length && main && (main.name !== data.file || main.sourceFile)) {
        sources.push({ file: main.name, section: data.section, original: "" });
      }
      if (!sources.length) sources.push({ ...data });
      const item = { code, row, category, title, sources, template: row.dataset.matterTemplate, requirement: row.children[1].textContent,
        initial: row.children[3].textContent.trim() === "已满足" ? "satisfied" : "ai", advice: row.querySelector(".matter-strategy").textContent };
      item.plan = planFor(project, item, library);
      items.set(code, item);
      button.className = "result-source-btn matter-link";
      button.innerHTML = fileLabel(sources[0].file, esc(position(sources[0])) + (sources.length > 1 ? " 等" + sources.length + "处" : ""));
      button.title = sources[0].file + " · " + position(sources[0]);
      row.insertBefore(document.createElement("td"), row.children[5]);
      render(item);
    });

    function previewSource(source, trigger) {
      const name = source.file;
      const file = project.files?.find(entry => entry.name === name);
      const profiles = { "采购文件.doc": "procurement", "技术需求及服务规范.pdf": "technical", "合同主要条款.pdf": "contract", "澄清答疑纪要.pdf": "clarification" };
      if (file?.sourceFile) {
        preview({ name, source: file.sourceFile, page: source.page }, "tender-source");
      } else if (file?.sections?.length || file?.previewText || file?.content || file?.url) {
        const href = evidence.previewHref(evidence.documentPayload(project, file));
        window.open(href.replace("#evidence=", "&page=" + (source.previewPage || 1) + "#evidence="), "_blank", "noopener");
      } else if (!profiles[name] || project.workspaceProfile) {
        toast("未留存可预览的招标原件，请在招标文件中核对。", "warning", trigger);
      } else {
        window.BiddingFilePreview.open({ profile: profiles[name], name, projectId: project.id, size: file?.size, page: source.page, context: "招标要求来源" });
      }
    }

    function gaps(result) {
      if (!result.missing.length) return "";
      return '<div class="matter-gaps"><strong>待补充材料</strong><ul>' + result.missing.map(need => '<li>' + esc(need) + '</li>').join("") + '</ul></div>';
    }

    function facts(entries) {
      const content = entries.filter(pair => pair[1]).map(([key, value]) => '<dt>' + key + '</dt><dd>' + esc(value) + '</dd>').join("");
      return content ? '<dl class="matter-facts">' + content + '</dl>' : "";
    }

    function fileCard({ type, index, name, badges, detail, expanded, location }) {
      const id = "matter-" + type + "-" + index;
      const collapsible = (type === "source" ? sourceGroups : active.result.files).length > 1;
      const heading = `${icon(name)}
        <span class="matter-file-copy"><strong>${esc(name)}</strong>
          <span class="matter-file-tags">${badges}${location ? '<small>' + esc(location) + '</small>' : ""}</span>
        </span>`;
      const fileHeader = collapsible
        ? `<button class="matter-file-heading matter-file-toggle" type="button" aria-expanded="${expanded}" aria-controls="${id}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>${heading}
          </button>`
        : `<div class="matter-file-heading">${heading}</div>`;
      return `<article class="matter-card matter-file-card">
        <header>
          ${fileHeader}
          <button type="button" class="text-btn compact-btn" data-preview-${type}="${index}" aria-label="预览文件 ${esc(name)}">${previewIcon}预览文件</button>
        </header>
        <div class="matter-file-body" id="${id}" ${collapsible && !expanded ? "hidden" : ""}>${detail}</div>
      </article>`;
    }

    function basis(title, text) {
      return '<h4>' + title + '</h4><div class="source-quote">' + esc(text) + '</div>';
    }

    function locatedText(entry, fileName) {
      if (!entry.original || !(entry.page || entry.clause || entry.section)) return "";
      return `<h4>原文定位</h4>
        <div class="result-source-preview">
          <figure class="result-source-screenshot" aria-label="${esc(fileName)} · ${esc(position(entry))}">
            <div class="result-source-paper">
              <div class="result-source-paper-brand">${esc(fileName)}</div>
              <h5>${esc([entry.section, entry.clause].filter(Boolean).join(" · ") || position(entry))}</h5>
              <p class="result-source-highlight">${esc(entry.original)}<i>原文定位</i></p>
              ${entry.page ? '<footer><strong>— ' + esc(entry.page) + ' —</strong></footer>' : ""}
            </div>
          </figure>
        </div>`;
    }

    function sourceCard(group, index) {
      const first = group[0];
      const file = project.files?.find(entry => entry.name === first.file);
      const kind = first.kind || (file?.main ? "主招标文件" : /澄清|答疑/.test(first.file) ? "澄清文件" : /补遗/.test(first.file) ? "补遗文件" : "招标附件");
      const detail = group.map(entry => {
        const info = facts([["所在章节", entry.section], ["条款编号", entry.clause], ["所在页码", entry.page && "第" + entry.page + "页"]]);
        return '<section class="matter-clause">' + info +
          basis("招标条款原文", entry.original || "暂未定位条款原文，请核对来源文件。") +
          locatedText(entry, entry.file) + '</section>';
      }).join("");
      const location = group.length > 1 ? group.length + " 处条款" : position(first);
      const version = file?.version ? tag("gray", evidence.versionLabel(file.version)) : "";
      return fileCard({ type: "source", index, name: first.file, badges: tag("blue", kind) + version, location, detail, expanded: index === 0 });
    }

    function materialCard(file, index, expanded) {
      const k = file.record;
      const data = k || file;
      const period = data.validityMode === "longterm" ? "长期有效" : [data.validityStartDate || data.startDate, data.validityDueDate || data.endDate].filter(Boolean).join(" 至 ");
      const info = k ? [["来源分类", k.categoryLabel || (k.personName ? "人员档案" : "")], ["资料编号", k.id]]
        : [["上传人员", file.user], ["上传时间", file.at], ["文件大小", file.sizeText]];
      info.push(["文件版本", data.version && evidence.versionLabel(data.version)], ["证书编号", data.number], ["所属人员", data.personName],
        ["有效期限", data.category === "cases" ? "" : period], ["证明期间", data.period || (data.category === "cases" && data.dateRange)],
        ["所在章节", data.section], ["所在页码", data.page && "第" + data.page + "页"]);
      const badges = tag(k ? "blue" : "gray", k ? "知识库" : "人工补充") + tag(verdictTones[file.verdict], verdicts[file.verdict]);
      const detail = facts(info) + basis(k ? "匹配依据" : "核验依据", file.reason) + locatedText(data, file.name);
      return fileCard({ type: "material", index, name: file.name, badges, detail, expanded });
    }

    function renderMaterials(newFiles = []) {
      const { files, status, manual, advice, missing } = active.result;
      const record = records[active.code];
      byId("matterDetailStatus").innerHTML = tag(tones[status], labels[status]);
      materialTab.querySelector("b").textContent = files.length;
      const counts = [active.plan.matched.length && "知识库 " + active.plan.matched.length + " 份", manual.length && "人工补充 " + manual.length + " 份"];
      const priority = files.findIndex(file => ["expired", "invalid", "pending"].includes(file.verdict));
      const cards = files.map((file, i) => {
        const expanded = newFiles.length ? newFiles.includes(file.source?.demoFileToken) : i === Math.max(0, priority);
        return materialCard(file, i, expanded);
      });
      const empty = missing.length ? "暂无可用材料，请点击【处理事项】补充。" : active.plan.empty;
      materialPanel.innerHTML = '<h4>AI响应建议</h4><p class="matter-detail-text">' + esc(advice) + '</p>' + gaps(active.result) +
        '<h4 class="matter-material-heading">响应材料<small>' + counts.filter(Boolean).join(" · ") + '</small></h4>' +
        (cards.join("") || '<div class="matter-empty-state">' + esc(empty) + '</div>') +
        (record ? '<h4>人工处理说明</h4><p class="matter-detail-text">' + esc(record.note) + '</p><small>' + esc([record.user, record.at].filter(Boolean).join(" · ")) + '</small>' : "");
    }

    // Separate panels preserve the expanded cards and scroll positions while switching tabs.
    const scrollPositions = new Map();
    function selectTab(tab, focus = true) {
      for (const button of [sourceTab, materialTab]) {
        const selected = button === tab;
        button.setAttribute("aria-selected", String(selected));
        button.classList.toggle("active", selected);
        button.tabIndex = selected ? 0 : -1;
        const panel = byId(button.getAttribute("aria-controls"));
        if (!selected && !panel.hidden) scrollPositions.set(panel, panel.scrollTop);
        if (selected && panel.hidden) {
          panel.hidden = false;
          panel.scrollTop = scrollPositions.get(panel) || 0;
        } else if (!selected) {
          panel.hidden = true;
        }
      }
      if (focus) tab.focus({ preventScroll: true });
    }

    function showDetails(tab) {
      byId("matterDetailCode").textContent = active.code;
      byId("matterDetailName").textContent = active.title;
      const points = active.category === "score" && active.row.querySelector(".matrix-type").textContent.match(/(\d+(?:\.\d+)?)\s*分/);
      byId("matterDetailPoints").hidden = !points;
      byId("matterDetailPoints").textContent = points ? points[1] + " 分" : "";
      byId("matterDetailRequirement").textContent = active.requirement;
      byId("matterDetailRequirement").scrollTop = 0;
      const grouped = new Map();
      for (const source of active.sources) {
        if (!grouped.has(source.file)) grouped.set(source.file, []);
        grouped.get(source.file).push(source);
      }
      sourceGroups = Array.from(grouped.values());
      sourceTab.querySelector("b").textContent = sourceGroups.length;
      sourcePanel.innerHTML = sourceGroups.map(sourceCard).join("");
      renderMaterials(active.latestUploads);
      selectTab(tab, false);
      window.projectPrototype.openLayer(drawer.id);
      scrollPositions.clear();
      sourcePanel.scrollTop = materialPanel.scrollTop = 0;
      tab.focus({ preventScroll: true });
    }

    for (const tab of [sourceTab, materialTab]) {
      tab.addEventListener("click", () => selectTab(tab));
      tab.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const first = event.key === "Home" || (event.key !== "End" && tab === materialTab);
        selectTab(first ? sourceTab : materialTab);
      });
    }
    drawer.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.matches(".matter-file-toggle")) {
        const body = byId(button.getAttribute("aria-controls"));
        body.hidden = !body.hidden;
        button.setAttribute("aria-expanded", String(!body.hidden));
      } else if (button.hasAttribute("data-preview-source")) {
        previewSource(sourceGroups[Number(button.dataset.previewSource)][0], button);
      } else if (button.hasAttribute("data-preview-material")) {
        preview(active.result.files[Number(button.dataset.previewMaterial)]);
      }
    });

    function timestamp() {
      const now = new Date();
      return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace("T", " ");
    }
    function updateGaps() {
      byId("resultProcessGaps").innerHTML = gaps(evaluate(active, draft));
    }
    function renderUploads() {
      const needs = active.plan.needs;
      attachmentList.hidden = !draft.length;
      attachmentList.innerHTML = draft.map((file, index) => {
        const select = '<label>核验结果<select class="form-select" data-verdict aria-label="核验结果 ' + esc(file.name) + '">' +
          ["pending", "valid", "expired", "invalid"].map(key => '<option value="' + key + '"' + (file.verdict === key ? " selected" : "") + '>' + verdicts[key] + '</option>').join("") + '</select></label>';
        const checks = file.verdict === "valid" && needs.length > 1 ? '<fieldset><legend>该附件已证明的要求</legend>' +
          needs.map((need, i) => '<label><input type="checkbox" data-proof="' + i + '"' + (file.checks.includes(need) ? " checked" : "") + '>' + esc(need) + '</label>').join("") + '</fieldset>' : "";
        return '<article class="matter-card" data-upload="' + index + '"><header>' + icon(file.name) + '<strong>' + esc(file.name) + '<small>' + file.sizeText + '</small></strong>' +
          previewButton(index) + '<button class="text-btn compact-btn" data-remove-process-file="' + index + '" type="button">' + removeIcon + '移除</button></header>' +
          (needs.length ? select + checks : "") + '</article>';
      }).join("");
      updateGaps();
    }
    function openProcess(fromDetail = false) {
      if (fromDetail) processModal.dataset.returnLayer = drawer.id;
      else delete processModal.dataset.returnLayer;
      const record = records[active.code];
      draft = active.result.manual.map(file => ({ ...file, checks: file.checks.slice() }));
      byId("resultProcessCode").textContent = active.code;
      byId("resultProcessTitle").textContent = active.title;
      byId("resultProcessRequirement").textContent = active.requirement;
      byId("resultProcessStatus").className = "status-tag " + tones[active.result.status];
      byId("resultProcessStatus").textContent = labels[active.result.status];
      const matched = active.plan.matched;
      byId("resultProcessKnowledge").innerHTML = matched.length ? '<h4>已匹配材料</h4>' + matched.map((file, i) =>
        '<div class="matter-readonly">' + icon(file.name) + '<strong>' + esc(file.name) + '<small>知识库 · ' + verdicts[file.verdict] + '</small></strong>' + previewButton(i) + '</div>').join("") : "";
      byId("resultProcessAlert").hidden = !active.plan.needs.length;
      note.value = record?.note || "";
      byId("resultProcessNoteCount").textContent = note.value.length + " / 500";
      input.value = "";
      renderUploads();
      processModal.scrollTop = 0;
      window.projectPrototype.openLayer(processModal.id);
      processModal.querySelector(".layer-close").focus({ preventScroll: true });
    }
    byId("processFromDetail").addEventListener("click", () => openProcess(true));
    byId("resultMatterBody").addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      active = items.get(button.closest("tr").querySelector(".matter-code").textContent);
      if (button.matches("[data-material-detail]")) showDetails(materialTab);
      else if (button.matches(".result-process-btn")) openProcess();
      else if (button.matches(".result-source-btn")) showDetails(sourceTab);
    });
    byId("resultProcessKnowledge").addEventListener("click", event => {
      const button = event.target.closest("[data-material-preview]");
      if (button) preview(active.plan.matched[Number(button.dataset.materialPreview)]);
    });
    note.addEventListener("input", () => { byId("resultProcessNoteCount").textContent = note.value.length + " / 500"; });
    input.addEventListener("change", () => {
      for (const file of input.files) {
        if (!file.size || !/\.(pdf|docx?|xlsx?|jpe?g|png)$/i.test(file.name)) {
          toast("请上传非空的 PDF、Word、Excel、JPG 或 PNG 文件", "warning", ".result-process-upload");
          continue;
        }
        if (draft.some(current => current.name.toLowerCase() === file.name.toLowerCase())) {
          toast("已存在同名附件，如需替换请先移除原文件", "warning", ".result-process-upload");
          continue;
        }
        const sizeText = file.size < 1048576 ? Math.ceil(file.size / 1024) + " KB" : (file.size / 1048576).toFixed(1) + " MB";
        draft.push({ name: file.name, size: file.size, sizeText, source: file, at: timestamp(), user: window.AppCurrentUser.name, verdict: "pending", checks: [] });
      }
      input.value = "";
      renderUploads();
    });
    attachmentList.addEventListener("change", event => {
      const target = event.target;
      const file = draft[Number(target.closest("[data-upload]").dataset.upload)];
      if (target.matches("[data-verdict]")) {
        file.verdict = target.value;
        file.checks = file.verdict === "valid" && active.plan.needs.length === 1 ? active.plan.needs.slice() : [];
        renderUploads();
      } else if (target.matches("[data-proof]")) {
        const need = active.plan.needs[Number(target.dataset.proof)];
        file.checks = file.checks.filter(value => value !== need);
        if (target.checked) file.checks.push(need);
        updateGaps();
      }
    });
    attachmentList.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-material-preview")) preview(draft[Number(button.dataset.materialPreview)]);
      else if (button.hasAttribute("data-remove-process-file")) {
        draft.splice(Number(button.dataset.removeProcessFile), 1);
        renderUploads();
      }
    });
    byId("saveResultProcess").addEventListener("click", () => {
      if (!note.value.trim()) return toast("请填写处理说明", "warning", note);
      if (active.result.status === "unmet" && !draft.length && !records[active.code]?.files.length) return toast("该事项缺少真实材料，请上传附件", "warning", ".result-process-upload");
      const unchecked = draft.findIndex(file => file.verdict === "valid" && !file.checks.length);
      if (unchecked >= 0) return toast("请勾选该附件已证明的要求", "warning", attachmentList.children[unchecked]);
      const files = draft.map(({ reason, ...file }) => ({ ...file, source: file.source instanceof File ? window.BiddingDemoSession.fileHandle(file.source) : file.source }));
      const record = { note: note.value.trim(), files, user: window.AppCurrentUser.name, at: timestamp(), status: evaluate(active, files).status };
      try {
        save(active.code, record);
      } catch (error) {
        toast(error.message || "处理未保存，请重试。", "warning", note);
        return;
      }
      const previous = new Set(active.result.manual.map(file => file.source?.demoFileToken));
      active.latestUploads = files.map(file => file.source?.demoFileToken).filter(token => token && !previous.has(token));
      render(active);
      refresh();
      if (processModal.dataset.returnLayer === drawer.id) {
        renderMaterials(active.latestUploads);
        window.projectPrototype.openLayer(drawer.id);
        selectTab(materialTab);
        const added = active.latestUploads.length && materialPanel.querySelector(".matter-file-body:not([hidden])");
        materialPanel.scrollTop = added ? Math.max(0, added.closest("article").offsetTop - 12) : 0;
      } else {
        window.projectPrototype.closeLayers();
      }
      window.showTransientToast(record.status === "unmet" ? "处理已保存，仍有材料待补充或核验" : "处理已保存，可以重新预测评分", "success");
    });

    function metrics() {
      const list = Array.from(items.values());
      const qualification = items.get("ZG-001").result;
      const missing = list.filter(item => item.result.status === "unmet");
      const unique = new Set(list.flatMap(item => item.result.files.map(file => file.record?.id || file.source?.demoFileToken || file.name)));
      const people = list.find(item => item.template === "PF-004");
      const certs = list.find(item => item.template === "PF-006");
      const peopleDone = people.result.status === "satisfied";
      const certsDone = certs.result.status === "satisfied";
      const proofItems = list.filter(item => item.plan.needs.length);
      const coverage = Math.round(100 * (proofItems.length - missing.length) / proofItems.length);
      // Keep the project's existing illustrative score components. Only complete evidence groups earn the improvement.
      const business = 6 + (project.workspaceProfile ? (missing.some(item => item.category === "score") ? 0 : 2) : (peopleDone ? 2 : 0) + (certsDone ? 2 : 0));
      return { materials: unique.size, coverage, qualified: !qualification.missing.length, missing: missing.length, peopleDone, certsDone, business, score: 20 + 58 + business,
        cases: list.find(item => item.template === "PF-005").result.files.filter(file => file.verdict === "valid").length,
        certificates: certs.result.missing.join("、") };
    }
    return { metrics };
  }
  window.ProjectAnalysisMaterials = { init };
})();
