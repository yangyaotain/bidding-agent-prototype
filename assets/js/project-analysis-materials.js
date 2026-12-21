(function () {
  "use strict";

  const evidence = window.OpportunityEvidence;
  const knowledge = window.KnowledgePrototypeData;
  const rules = {
    satisfied: { label: "已满足", tone: "green", text: "有效证明已覆盖要求，或相关条款和承诺已经人工确认可以履行。" },
    ready: { label: "可响应", tone: "blue", text: "可依据招标要求和已有资料直接编写，无需补证或确认承诺。尚不代表已完成编制或获得满分。" },
    missing: { label: "待补充", tone: "orange", text: "必要信息或有效证明不足，暂时无法判断。请点击【补充】上传并核验材料。" },
    pending: { label: "待确认", tone: "orange", text: "报价、商务条款、技术参数或履约承诺需人工判断。请点击【补充】确认能否满足。" },
    unmet: { label: "不满足", tone: "red", text: "已有明确依据证实无法满足要求。仅缺少材料时归为「待补充」。" }
  };

  function initRuleHelp(tag) {
    const trigger = document.getElementById("matterRuleTrigger");
    const panel = document.getElementById("matterRules");
    panel.innerHTML = "<strong>满足情况判断标准</strong>" + Object.values(rules).map(rule =>
      "<div>" + tag(rule.tone, rule.label) + "<span>" + rule.text + "</span></div>").join("");
    let pinned = false, timer;
    function hide() {
      window.clearTimeout(timer);
      pinned = false;
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
    }
    function show() {
      window.clearTimeout(timer);
      if (!panel.hidden) return;
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 20;
      const above = rect.top - 20;
      panel.style.maxHeight = Math.max(below, above) + "px";
      const top = below >= panel.offsetHeight || below >= above ? rect.bottom + 8 : rect.top - panel.offsetHeight - 8;
      panel.style.top = top + "px";
      panel.style.left = Math.max(12, Math.min(rect.left + (rect.width - panel.offsetWidth) / 2, window.innerWidth - panel.offsetWidth - 12)) + "px";
    }
    function leave() {
      if (!pinned) timer = window.setTimeout(hide, 180);
    }
    trigger.addEventListener("mouseenter", show);
    trigger.addEventListener("focus", show);
    trigger.addEventListener("mouseleave", leave);
    trigger.addEventListener("blur", () => { if (!pinned) hide(); });
    trigger.addEventListener("click", () => {
      if (pinned) return hide();
      show();
      pinned = true;
    });
    panel.addEventListener("mouseenter", () => window.clearTimeout(timer));
    panel.addEventListener("mouseleave", leave);
    document.addEventListener("click", event => {
      if (!panel.hidden && !trigger.contains(event.target) && !panel.contains(event.target)) hide();
    });
    document.addEventListener("keydown", event => {
      if (!panel.hidden && (event.key === "Escape" || event.key === "Tab")) hide();
    });
    document.addEventListener("scroll", event => {
      if (!panel.hidden && event.target !== panel) hide();
    }, true);
    window.addEventListener("resize", hide);
  }
  const verdicts = { pending: "待核验", valid: "符合要求", invalid: "不符合要求", expired: "已过期", reference: "供参考" };
  const verdictTones = { pending: "orange", valid: "green", invalid: "red", expired: "red", reference: "blue" };
  const previewIcon = '<span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></span>';
  const removeIcon = '<span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg></span>';
  const folderIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18"/></svg>';

  // Only the built-in procurement dossier uses these clauses and prior decisions.
  const businessClauses = [
    ["投标有效期", "投标文件自投标截止之日起 90 日内有效。"],
    ["履约担保", "签订合同前提交合同金额 5% 的履约保函。"],
    ["服务期限", "自合同生效之日起连续提供 12 个月运维服务。"],
    ["报价范围", "报价应覆盖人工、差旅、工具及税费等全部费用。"],
    ["发票开具", "每期结算前按实际结算金额开具增值税发票。"],
    ["验收条件", "季度验收以服务工单、考核记录和运维报告为依据。"],
    ["人员更换", "更换核心人员须提前书面申请并取得采购人同意。"],
    ["保密义务", "项目组成员须签署保密协议，合同终止后继续履行。"],
    ["成果权属", "本项目定制开发的代码及配套文档归采购人所有。"],
    ["分包限制", "未经采购人书面许可，不得将服务内容分包。"],
    ["服务考核", "月度考核未达约定标准时按合同约定扣减服务费用。"],
    ["争议处理", "协商不成的争议由采购人所在地有管辖权的法院处理。"],
    ["合同终止", "合同终止后 10 个工作日内配合完成资料及账号移交。"]
  ];
  const deliveries = [
    ["运维月报", "提供运维月报模板，包含工单统计、故障分析和改进措施。", "按工单、故障和改进计划整理月报目录及统计表。"],
    ["移交清单", "列明服务期满时移交的文档、配置及操作手册。", "按资料类型编制移交清单，列明版本与接收人。"],
    ["签章要求", "投标函及授权委托书须按规定签字盖章。", "请确认签署人授权范围及用印安排。", true],
    ["电子文件", "电子响应文件须按技术标和商务标分别编制目录。", "按分册顺序建立目录及页码索引。"],
    ["变更记录", "列明版本变更记录应包含的申请、审批及发布信息。", "按变更流程整理记录表字段。"],
    ["季度报告", "每季度结束后 5 个工作日内提交服务总结。", "请确认季度统计和审核能否在规定期限内完成。", true],
    ["培训资料", "提供面向业务人员与系统管理员的培训大纲。", "按岗位区分培训目标、内容与操作练习。"],
    ["文件命名", "电子文件名应包含项目名称、投标人名称和分册名称。", "按要求列出各分册的文件名和格式。"]
  ];
  const technicalSections = [
    ["日常巡检", "巡检频率、记录方式和异常跟进流程", ["服务器资源", "存储容量", "数据库连接池", "应用进程", "网络链路", "定时任务"]],
    ["监控告警", "监测方法、告警分级和通知流程", ["接口延迟", "请求失败率", "消息积压", "内存使用率", "磁盘读写", "证书到期"]],
    ["数据备份", "备份范围、存放方式和恢复验证步骤", ["业务数据库", "应用配置", "附件文件", "审计日志", "接口配置", "发布包"]],
    ["安全管理", "审批权限、操作留痕及复核办法", ["账号开通", "权限变更", "远程访问", "敏感数据导出", "口令重置", "账号注销"]],
    ["故障处置", "排查顺序、应急措施和恢复验证方法", ["登录异常", "接口超时", "服务中断", "数据不同步", "报表生成失败", "任务执行异常"]],
    ["测试管理", "测试范围、执行步骤和缺陷跟踪方法", ["功能回归", "接口联调", "并发压力", "权限隔离", "浏览器兼容性", "故障切换"]],
    ["版本管理", "责任分工、操作步骤及检查要点", ["需求评审", "代码合并", "版本封装", "上线审批", "灰度发布", "版本回退"]],
    ["数据质量", "识别规则、处置流程和结果复核方法", ["重复记录", "关键字段缺失", "编码不一致", "时间戳异常", "无效关联", "数据对账差异"]],
    ["应急演练", "演练场景、组织安排及复盘方法", ["机房断电", "网络中断", "主机宕机", "存储故障", "业务数据误删", "恶意访问"]],
    ["服务管理", "处理流程、岗位分工和记录要求", ["工单受理", "问题分派", "工单升级", "服务回访", "问题复盘", "知识归档"]]
  ];
  function defaultClause(code) {
    const number = Number(code.slice(3));
    if (number < 2) return;
    if (code.startsWith("SW")) {
      const [title, requirement] = businessClauses[number - 2];
      return { title, requirement, section: "商务条款", page: number < 9 ? 7 : 8, confirm: true,
        advice: "请核对" + title + "条款，确认是否接受并记录偏离情况。", reference: "KB-TPL-002" };
    }
    if (code.startsWith("GS")) {
      const [title, requirement, advice, confirm] = deliveries[number - 2];
      return { title, requirement, advice, confirm, page: 10, section: "文件与交付" };
    }
    if (code === "JS-002") {
      return { title: "紧急故障到场时限", section: "服务响应", page: 9, confirm: true, reference: "KB-TPL-004",
        requirement: "发生 P1 级故障时，值班工程师须在接报后 30 分钟内到场。",
        advice: "请核对值班地点和夜间通勤时间，确认能否在 30 分钟内到场。",
        prior: { decision: "reject", note: "经服务负责人核实，夜间值班工程师最快需 60 分钟到场，无法满足 30 分钟到场要求。",
          advice: "夜间最快 60 分钟到场，超出要求 30 分钟。请复核排班并说明技术偏离。", files: [] } };
    }
    if (code.startsWith("JS")) {
      const group = Math.floor((number - 3) / 6);
      const [section, scope, subjects] = technicalSections[group];
      const subject = subjects[(number - 3) % 6];
      const guidance = [
        "列出检查项和记录字段，附异常工单跟踪表。",
        "列出监测指标、告警接收人及升级路径，阈值以实际配置为准。",
        "用备份清单和恢复演练记录说明如何验证数据完整性。",
        "按申请、授权、执行和复核顺序列出责任岗位和审计记录。",
        "先说明影响范围，再给出排查清单、应急操作和恢复判据。",
        "列出测试用例和预期结果，说明缺陷修复后的复测方法。",
        "按操作前、执行中和完成后三个阶段整理检查清单。",
        "说明校验规则和异常定位方法，保留更正前后的核对记录。",
        "列明演练触发条件、岗位分工、恢复检查与改进计划。",
        "列出办理节点、责任岗位及工单记录示意。"
      ];
      return { title: subject + " · " + section, section, page: 15 + group,
        requirement: "说明" + subject + "的" + scope + "。",
        advice: "针对" + subject + "，" + guidance[group] };
    }
    if (code === "PF-006" || code === "PF-007") {
      const training = code === "PF-007";
      return { title: training ? "培训方案评分" : "应急预案评分", section: "技术评分", page: 14,
        requirement: training ? "培训方案应覆盖课程安排、实操辅导和效果评估。" : "应急预案应明确故障升级、跨组协同和恢复验证流程。",
        advice: training ? "分别编写培训计划、上机练习及考核方法。" : "按故障等级列出升级路径、协同岗位及恢复检查表。" };
    }
  }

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

    if (item.clause) {
      plan.confirm = item.clause.confirm;
      if (item.clause.reference) reference(item.clause.reference, "用于填写偏离说明，实际履约条件以人工核对结果为准。");
    } else if (project.workspaceProfile && item.category === "qualification") {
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
      plan.confirm = true;
      plan.advice = project.workspaceProfile ? "请核对报价、付款和履约条款，确认能否接受及有无偏离。" : "请确认能否接受按季度验收付款，并说明是否存在偏离。";
      reference("KB-TPL-002", "对照商务条款、响应内容与偏离说明，具体承诺需人工确认。");
    } else if (project.workspaceProfile) {
      if (item.category === "score") {
        if (item.template === "PF-004") needs.push("项目人员资格证明");
        if (item.template === "PF-005") needs.push("同类项目业绩证明");
      } else if (item.category === "delivery") {
        reference("KB-TPL-006", "可参考封面和目录结构，签章及递交要求以本项目文件为准。");
      } else if (item.category === "technical") {
        if (/承诺|偏离|响应时效|响应时间|技术参数|服务时限|可用率|驻场|\d+\s*(分钟|小时)/.test(item.requirement)) {
          plan.confirm = true;
          plan.advice = "请核对实际服务能力，确认能否满足技术指标及履约要求。";
        }
        if (/数据安全|安全保障|信息安全/.test(item.requirement)) {
          reference("KB-SOL-137", "可参考安全治理、技术防护及应急体系的编写结构。");
        } else if (/运维|应急/.test(item.requirement)) {
          reference("KB-SOL-064", "可参考运维流程和故障应急措施。");
        }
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
          plan.confirm = true;
          reference("KB-TPL-004", "可按响应参数、偏离说明等字段编制技术偏离表。");
          break;
        case "GS-006":
          plan.confirm = true;
          plan.advice = "请确认能否在故障处置后 3 日内提交报告，再将时限纳入交付清单。";
          reference("KB-SOL-064", "运维方案包含故障应急处置和服务报告编制流程。");
          break;
      }
    }
    return plan;
  }

  function evaluate(item, files, decision) {
    const plan = item.plan;
    const manual = files.map(file => {
      const checks = (file.checks || []).filter(need => plan.needs.includes(need));
      let verdict = plan.needs.length ? file.verdict || "pending" : "reference";
      if (verdict === "valid" && !checks.length) verdict = "pending";
      const reason = { valid: "已人工核对：" + checks.join("、"), pending: "请核对文件内容、适用范围和证明期间。", expired: "材料已过期，请补充有效证明。", invalid: "人工核对未通过，不能用于证明当前要求。", reference: "人工补充的编制参考，关键承诺仍需确认。" }[verdict];
      return { ...file, checks, verdict, reason };
    });
    const missing = plan.needs.filter(need => !plan.covered.has(need) && !manual.some(file => file.verdict === "valid" && file.checks.includes(need)));
    let status = "ready";
    if (plan.needs.length) {
      status = !missing.length ? "satisfied" : decision === "reject" ? "unmet" : "missing";
    } else if (plan.confirm) {
      status = decision === "accept" ? "satisfied" : decision === "reject" ? "unmet" : "pending";
    }
    const filesAll = plan.matched.concat(manual);
    let advice = plan.advice;
    if (status === "unmet") {
      advice = item.category === "qualification" ? "已核实不具备所需资格，请复核投标资格及否决风险。"
        : item.category === "score" ? "已核实无法满足全部评分要求，请按有效材料评估可得分数。"
        : "已确认无法满足该要求，请说明偏离及影响，避免作出无法履行的承诺。";
    } else if (missing.length) {
      const remaining = missing.join("、").length > 40 ? (plan.group + "，共 " + missing.length + " 项待核对") : missing.slice(0, 2).join("、") + (missing.length > 2 ? "等 " + missing.length + " 项材料" : "");
      advice = (plan.needs.length > missing.length ? "已核对部分材料，尚需补充" : "请补充并核对") + remaining + "。";
    } else if (plan.needs.length) {
      advice = "已核对" + (plan.needs.length === 1 ? plan.needs[0] : plan.group) + "，可纳入对应投标章节。";
    } else if (plan.confirm && status === "satisfied") {
      advice = "已人工确认可以履行，请按确认的条件编制响应。";
    } else if (!plan.confirm && manual.length) {
      advice = "可结合招标要求和补充的参考材料编制响应。";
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
    const decision = byId("matterDecision");
    const drawer = byId("matterDetailDrawer");
    const sourceTab = byId("matterSourceTab");
    const materialTab = byId("matterMaterialTab");
    const sourcePanel = byId("matterSourcePanel");
    const materialPanel = byId("matterMaterialPanel");
    const processModal = byId("resultProcessModal");
    let active, draft, sourceGroups;
    const tag = (tone, text) => '<span class="status-tag ' + tone + '">' + esc(text) + '</span>';
    const statusTag = key => tag(rules[key].tone, rules[key].label);
    initRuleHelp(tag);
    byId("matterStatusFilter").insertAdjacentHTML("beforeend", Object.entries(rules).map(([key, rule]) =>
      '<option value="' + key + '">' + rule.label + '</option>').join(""));
    const previewButton = index => '<button type="button" class="text-btn compact-btn" data-material-preview="' + index + '">' + previewIcon + '预览</button>';
    function fileLabel(name, description, multiple) {
      return (multiple ? folderIcon : icon(name)) + '<span class="matter-link-copy"><strong title="' + esc(name) + '">' + esc(name) + '</strong><small>' + description + '</small></span>';
    }
    function summary(item) {
      const { files, missing, manual } = item.result;
      const confirmedGap = item.result.status === "unmet";
      const warning = missing.length ? '<span class="matter-gap">' + (confirmedGap ? "缺少证明 " : "待补充 ") + missing.length + ' 项</span>' : "";
      if (!files.length) {
        const text = missing.length ? (confirmedGap ? "暂无有效证明" : "待补充材料") : item.plan.empty;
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
    const recordFor = item => records[item.code] || item.clause?.prior;
    function render(item) {
      const record = recordFor(item);
      const result = item.result = evaluate(item, record?.files || [], record?.decision);
      if (record?.advice && result.status === "unmet") result.advice = record.advice;
      const row = item.row;
      row.dataset.resultStatus = result.status;
      row.children[2].innerHTML = '<span class="matter-strategy">' + esc(result.advice) + '</span>';
      row.children[3].innerHTML = statusTag(result.status);
      row.children[5].innerHTML = summary(item);
      const materialButton = row.querySelector("[data-material-detail]");
      materialButton.setAttribute("aria-controls", drawer.id);
      materialButton.setAttribute("aria-haspopup", "dialog");
      const button = row.querySelector(".result-process-btn");
      button.classList.toggle("processed", !!record);
      button.title = record ? "已有补充内容，可继续补充" : "补充材料与说明";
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
      const clause = !project.workspaceProfile && defaultClause(code);
      if (clause) {
        Object.assign(data, { title: clause.title, section: clause.section, page: String(clause.page), original: clause.requirement });
        row.children[1].textContent = clause.requirement;
        row.querySelector(".matter-strategy").textContent = clause.advice;
      }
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
      const item = { code, row, category, title, sources, clause, template: row.dataset.matterTemplate, requirement: row.children[1].textContent,
        advice: row.querySelector(".matter-strategy").textContent };
      item.plan = planFor(project, item, library);
      row.dataset.matterSearch = [code, title, row.querySelector(".matrix-type").textContent, item.requirement].join(" ").toLowerCase();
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
      const heading = result.status === "unmet" ? "未获有效证明的要求" : "待补充材料";
      return '<div class="matter-gaps"><strong>' + heading + '</strong><ul>' + result.missing.map(need => '<li>' + esc(need) + '</li>').join("") + '</ul></div>';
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
      const record = recordFor(active);
      byId("matterDetailStatus").innerHTML = statusTag(status);
      materialTab.querySelector("b").textContent = files.length;
      const counts = [active.plan.matched.length && "知识库 " + active.plan.matched.length + " 份", manual.length && "人工补充 " + manual.length + " 份"];
      const priority = files.findIndex(file => ["expired", "invalid", "pending"].includes(file.verdict));
      const cards = files.map((file, i) => {
        const expanded = newFiles.length ? newFiles.includes(file.source?.demoFileToken) : i === Math.max(0, priority);
        return materialCard(file, i, expanded);
      });
      const empty = missing.length ? (status === "unmet" ? "暂无有效证明，请核对补充说明。" : "暂无可用材料，请点击【补充材料与说明】上传附件。") : active.plan.empty;
      materialPanel.innerHTML = '<h4>AI响应建议</h4><p class="matter-detail-text">' + esc(advice) + '</p>' + gaps(active.result) +
        '<h4 class="matter-material-heading">响应材料<small>' + counts.filter(Boolean).join(" · ") + '</small></h4>' +
        (cards.join("") || '<div class="matter-empty-state">' + esc(empty) + '</div>') +
        (record ? '<h4>补充说明</h4><p class="matter-detail-text">' + esc(record.note) + '</p><small>' + esc([record.user, record.at].filter(Boolean).join(" · ")) + '</small>' : "");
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
      const result = evaluate(active, draft, decision.value);
      const needsDecision = active.plan.confirm || result.missing.length > 0;
      byId("matterDecisionField").hidden = !needsDecision;
      if (!needsDecision) decision.value = "pending";
      const badge = byId("resultProcessStatus");
      badge.className = "status-tag " + rules[result.status].tone;
      badge.textContent = rules[result.status].label;
      byId("resultProcessGaps").innerHTML = gaps(result);
    }
    decision.addEventListener("change", updateGaps);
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
      const record = recordFor(active);
      draft = active.result.manual.map(file => ({ ...file, checks: file.checks.slice() }));
      byId("resultProcessCode").textContent = active.code;
      byId("resultProcessTitle").textContent = active.title;
      byId("resultProcessRequirement").textContent = active.requirement;
      decision.options[0].textContent = active.plan.confirm ? "暂未确认" : "按证明材料核验";
      decision.options[1].hidden = decision.options[1].disabled = !active.plan.confirm;
      decision.value = record?.decision || "pending";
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
      if (!note.value.trim()) return toast("请填写补充说明", "warning", note);
      if (active.result.status === "missing" && decision.value !== "reject" && !draft.length && !records[active.code]?.files.length) {
        return toast("该事项缺少真实材料，请上传附件", "warning", ".result-process-upload");
      }
      const unchecked = draft.findIndex(file => file.verdict === "valid" && !file.checks.length);
      if (unchecked >= 0) return toast("请勾选该附件已证明的要求", "warning", attachmentList.children[unchecked]);
      const files = draft.map(({ reason, ...file }) => ({ ...file, source: file.source instanceof File ? window.BiddingDemoSession.fileHandle(file.source) : file.source }));
      const record = { note: note.value.trim(), files, user: window.AppCurrentUser.name, at: timestamp(), decision: decision.value, status: evaluate(active, files, decision.value).status };
      try {
        save(active.code, record);
      } catch (error) {
        toast(error.message || "补充内容未保存，请重试。", "warning", note);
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
      window.showTransientToast("补充内容已保存，当前满足情况为「" + rules[record.status].label + "」", "success");
    });

    function metrics() {
      const list = Array.from(items.values());
      const qualification = items.get("ZG-001").result;
      const missing = list.filter(item => item.result.status === "missing").length;
      const unmet = list.filter(item => item.result.status === "unmet").length;
      const pending = list.filter(item => item.result.status === "pending").length;
      const unique = new Set(list.flatMap(item => item.result.files.map(file => file.record?.id || file.source?.demoFileToken || file.name)));
      const people = list.find(item => item.template === "PF-004");
      const certs = list.find(item => item.template === "PF-006");
      const peopleDone = people.result.status === "satisfied";
      const certsDone = certs.result.status === "satisfied";
      const proofItems = list.filter(item => item.plan.needs.length);
      const coverage = Math.round(100 * proofItems.filter(item => !item.result.missing.length).length / proofItems.length);
      // Keep the project's existing illustrative score components. Only complete evidence groups earn the improvement.
      const business = 6 + (project.workspaceProfile ? (proofItems.some(item => item.category === "score" && item.result.missing.length) ? 0 : 2) : (peopleDone ? 2 : 0) + (certsDone ? 2 : 0));
      return { materials: unique.size, coverage, qualified: qualification.status === "satisfied", qualificationStatus: qualification.status, unmet, pending,
        missing, peopleDone, certsDone, business, score: 20 + 58 + business,
        cases: list.find(item => item.template === "PF-005").result.files.filter(file => file.verdict === "valid").length,
        certificates: certs.result.missing.join("、") };
    }
    return { metrics };
  }
  window.ProjectAnalysisMaterials = { init };
})();
