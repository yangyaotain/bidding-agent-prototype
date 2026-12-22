(function () {
  "use strict";

  const data = window.KnowledgePrototypeData;
  const active = item => !item.deleted && item.lifecycleState !== "archived";
  const normalize = value => String(value || "").trim().toUpperCase().replace(/\s+/g, "");
  const certName = value => normalize(value).replace(/证书$/, "");
  const actions = { add: "新增导入", replace: "替换已有", skip: "跳过导入" };

  function availableProfiles() {
    const ids = new Set(data.peopleRecords.filter(active).map(person => person.id));
    return data.peopleProfiles.filter(profile => ids.has(profile.id));
  }

  function csvRows(text) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    const separator = text.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
    for (let i = 0; i <= text.length; i++) {
      const c = text[i] ?? "\n";
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && (c === separator || c === "\n" || c === "\r")) {
        row.push(cell.trim());
        cell = "";
        if (c !== separator) {
          if (row.some(Boolean)) rows.push(row);
          row = [];
          if (c === "\r" && text[i + 1] === "\n") i++;
        }
      } else cell += c;
    }
    if (quoted) throw new Error("CSV 引号未闭合，请核对文件");
    return rows;
  }

  async function sheetRows(file) {
    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const xml = async path => {
      const source = await zip.file(path)?.async("string");
      if (!source) return null;
      return new DOMParser().parseFromString(source, "application/xml");
    };
    const nodes = (parent, tag) => Array.from(parent?.getElementsByTagNameNS("*", tag) || []);
    const content = node => nodes(node, "t").map(t => t.textContent).join("").trim();
    const strings = nodes(await xml("xl/sharedStrings.xml"), "si").map(content);
    const first = nodes(await xml("xl/workbook.xml"), "sheet")[0]?.getAttribute("r:id");
    const target = nodes(await xml("xl/_rels/workbook.xml.rels"), "Relationship")
      .find(r => r.getAttribute("Id") === first)?.getAttribute("Target") || "worksheets/sheet1.xml";
    const sheet = await xml(target.startsWith("/") ? target.slice(1) : "xl/" + target);
    return nodes(sheet, "row").map(row => {
      const cells = [];
      for (const c of nodes(row, "c")) {
        const letters = c.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
        const index = letters ? [...letters].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0) - 1 : cells.length;
        const value = nodes(c, "v")[0]?.textContent.trim() || "";
        const type = c.getAttribute("t");
        cells[index] = type === "s" ? strings[Number(value)] : type === "inlineStr" ? content(c) : value;
      }
      return cells;
    });
  }

  async function readRoster(file) {
    let table;
    if (/\.csv$/i.test(file.name)) {
      const bytes = await file.arrayBuffer();
      let text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { text = new TextDecoder("gb18030").decode(bytes); }
      table = csvRows(text);
    } else if (/\.xlsx$/i.test(file.name)) {
      try { table = await sheetRows(file); }
      catch { throw new Error("无法读取工作簿，请检查文件或另存为 CSV 后导入"); }
    } else throw new Error("请将名单另存为 XLSX 或 CSV 后导入");
    const names = {
      name: ["姓名", "人员姓名"], department: ["所属部门", "部门"], position: ["岗位名称", "岗位", "职务"],
      bidRoles: ["投标角色", "专业角色", "角色"], education: ["最高学历", "学历"], years: ["从业年限", "工作年限"],
      phone: ["联系方式", "联系电话", "手机号码", "手机号", "电话"], email: ["电子邮箱", "邮箱"],
      coreAbilities: ["核心能力", "能力标签"], summary: ["人员简介", "个人简介", "简介"]
    };
    const heading = cell => String(cell || "").replace(/[\s*＊]|[（(]年[）)]/g, "");
    const start = table.findIndex(row => row.some(cell => names.name.includes(heading(cell))));
    if (start < 0) throw new Error("未找到姓名列，请核对人员名单表头");
    const columns = Object.entries(names).map(([key, aliases]) => [key, table[start].findIndex(cell => aliases.includes(heading(cell)))]);
    const options = { department: data.optionsFor("department"), position: data.optionsFor("position"), role: data.optionsFor("role") };
    function canonical(key, value) {
      const existing = options[key].find(x => x.toLowerCase() === value.toLowerCase());
      if (!existing && value) options[key].push(value);
      return existing || value;
    }
    const split = text => text.split(/[、,，;；|\n]/).map(x => x.trim()).filter(Boolean);
    const rows = table.slice(start + 1).map(row => {
      const item = Object.fromEntries(columns.map(([key, col]) => [key, String(row[col] || "").trim()]));
      item.department = canonical("department", item.department);
      item.position = canonical("position", item.position);
      item.bidRoles = [...new Set(split(item.bidRoles).map(x => canonical("role", x)))];
      item.coreAbilities = [...new Set(split(item.coreAbilities))];
      item.years = item.years.replace(/年$/, "").trim();
      return item;
    }).filter(item => Object.values(item).some(value => value.length));
    if (!rows.length) throw new Error("名单中没有人员记录，请核对后重新选择");
    return rows;
  }

  function credential(file, profiles) {
    const stem = file.name.replace(/\.[^.]+$/, "").trim();
    const names = profiles.filter(p => stem.includes(p.name));
    const profile = names.length === 1 ? names[0] : null;
    const number = stem.match(/编号[：:\s_-]*([A-Z0-9]+(?:-[A-Z0-9]+)*)/i)?.[1]
      || stem.match(/(?:^|[\s_（(])((?:[A-Z]+-?)+\d[A-Z0-9-]{2,}|\d{6,})(?=$|[\s_）)])/i)?.[1] || "";
    const title = stem.replace(number, "").replace(/编号[：:]?/, "")
      .replace(names[0]?.name || "", "").replace(/^[\s_-]+|[\s_()（）-]+$/g, "").trim();
    const known = profile?.certificates.filter(active).find(c =>
      c.file === file.name || (certName(title) && certName(c.name) === certName(title)));
    const name = known?.name || title || "证书名称待核对";
    return { file, name, number, personId: profile?.id || "", automatic: !!profile };
  }

  function match(row, people, profiles) {
    const profile = profiles.find(p => p.id === row.personId);
    if (people && !(row.name && row.position && row.department)) return { label: "信息不完整" };
    if (people && (row.years && (!/^\d+$/.test(row.years) || !Number.isSafeInteger(Number(row.years))) || row.phone && !/^\+?\d{7,20}$/.test(row.phone.replace(/[\s()-]/g, "")) ||
      row.email && !/^[^\s@]+@[^\s@]+$/.test(row.email) ||
      [row.department, row.position, ...row.bidRoles].some(x => x === "待识别" || x.length > 80))) return { label: "请核对字段" };
    if (!people && !profile) return { label: "未匹配人员" };
    const records = people ? profiles : profile.certificates.filter(active);
    const exact = people ? [] : records.filter(c => row.number && normalize(c.number) === normalize(row.number));
    const candidates = exact.length ? exact : records.filter(c => people
      ? normalize(c.name) === normalize(row.name)
      : certName(c.name) === certName(row.name) || c.file === row.file.name);
    if (people && !row.bidRoles.length && !candidates.length) return { label: "请补充投标角色" };
    if (!candidates.length) {
      return { label: people ? "新增人员" : row.automatic ? "自动匹配" : "已关联", add: true };
    }
    const target = candidates.length === 1 ? candidates[0] : candidates.find(c => c.id === row.choice);
    return { label: exact.length ? "资质重复" : "疑似重复", add: !exact.length && (!people || !!row.bidRoles.length), candidates, target };
  }

  function create(people, files, roster) {
    const profiles = availableProfiles();
    const rows = people ? roster : files.map(file => credential(file, profiles));

    // 优先保留先出现的有效操作。跳过前一行后，可重新指定同批后续记录。
    function update(batch) {
      const used = new Set();
      const titles = new Set();
      for (const row of rows) {
        const info = match(row, people, profiles);
        const key = people ? [row.name, row.department, row.position] :
          [row.personId, row.number || row.file.name];
        const identity = JSON.stringify(key.map(normalize));
        const title = !people && row.personId && JSON.stringify([row.personId, certName(row.name)]);
        const targetKey = info.target && "target:" + info.target.id;
        if (used.has(identity)) {
          row.info = { label: "本批重复" };
          row.action = "skip";
          continue;
        }
        if (used.has(targetKey)) {
          info.target = null;
          info.conflict = true;
        }
        if (title && titles.has(title) && !info.candidates) {
          info.label = "本批疑似重复";
          info.similar = true;
        }
        row.info = info;
        const duplicate = info.candidates || info.similar;
        if (batch === "default" || !row.action) row.action = info.add && !duplicate ? "add" : "skip";
        if (batch === "add" && info.add) row.action = "add";
        if (batch === "replace" && info.target) row.action = "replace";
        if (batch === "skip" || (batch === "duplicates" && duplicate)) row.action = "skip";
        if ((row.action === "add" && !info.add) || (row.action === "replace" && !info.target)) row.action = "skip";
        if (row.action !== "skip") {
          used.add(identity);
          if (title) titles.add(title);
        }
        if (row.action === "replace") used.add(targetKey);
      }
    }

    function change(index, field, value) {
      const row = rows[index];
      if (field === "personId") {
        row.automatic = false;
        row.choice = "";
        row.action = "";
      }
      if (field === "choice") row.action = "skip";
      row[field] = value;
      update();
    }

    function totals() {
      const counts = { add: 0, replace: 0, skip: 0 };
      rows.forEach(row => counts[row.action]++);
      return counts;
    }

    function save(date, owner) {
      const changed = [];
      const counts = { add: 0, replace: 0, skip: 0 };
      rows.forEach((row, index) => {
        const target = row.info.target;
        if (row.action === "skip") { counts.skip++; return; }
        if (people) {
          const person = row.action === "replace" ? data.peopleRecords.find(p => p.id === target.id) : null;
          row.optionChanges?.forEach(data.applyOptionChanges);
          changed.push(data.savePerson(row, person, true));
        } else {
          const p = profiles.find(profile => profile.id === row.personId);
          const replace = row.action === "replace";
          const item = replace ? target : {
            id: p.id + "-CERT-" + Date.now() + "-" + index, category: "people-record", recordType: "certificate",
            lifecycleState: "active", type: "专业资格证书", issuer: "待核对", validityMode: "fixed"
          };
          Object.assign(item, {
            name: row.name, number: row.number || item.number || "待核对", file: row.file.name, sourceFile: row.file,
            updatedAt: date, owner, status: "待核对", tone: "orange"
          });
          delete item.sourceFileUrl;
          delete item.downloadUrl;
          if (!replace) p.certificates.push(item);
          changed.push(item);
        }
        counts[row.action]++;
      });
      document.dispatchEvent(new CustomEvent("knowledge-record-changed", { detail: { action: "import-person", records: changed } }));
      return counts;
    }

    update("default");
    return { people, profiles, rows, update, change, totals, save };
  }

  function closeOutsideBatch(event) {
    const menu = document.querySelector("#personImportResults .knowledge-import-batch[open]");
    if (menu && !menu.contains(event.target)) menu.open = false;
  }
  document.addEventListener("click", closeOutsideBatch);
  document.addEventListener("focusin", closeOutsideBatch);

  function mount(people, files, { roster, escapeHtml: esc, fileIconMarkup, formatFileSize, button }) {
    const root = document.getElementById("personImportResults");
    const summary = document.getElementById("personImportSummary");
    const status = document.getElementById("personImportStatus");
    const model = create(people, files, roster);
    const { rows, profiles } = model;
    const unit = people ? "人" : "项";
    let confirming = false;
    status.innerHTML = `<div class="knowledge-import-source"><span class="status-tag green">解析完成</span>
      <strong title="${esc(files[0].name)}">${esc(files[0].name)}</strong>
      <span>${files.length > 1 ? "等 " + files.length + " 个文件" : formatFileSize(files[0].size)}</span></div>`;
    document.getElementById("personImportSubtitle").textContent = people
      ? "点击【核对】可修正人员信息，请在操作栏选择导入方式。"
      : "请核对关联人员和已有证书，在操作栏选择导入方式。";
    const headers = people ? ["姓名", "所属部门 / 岗位", "投标角色"] : ["来源文件", "识别资质", "关联人员"];
    root.innerHTML = `<div class="knowledge-import-result-head">
      <div><strong>${people ? "人员识别结果" : "资质解析与人员匹配结果"}</strong><span id="personImportCount"></span></div>
      <details class="knowledge-import-batch" data-batch>
        <summary class="secondary-btn">
          <span class="btn-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M2 6l1.5 1.5L6 4.5M2 12l1.5 1.5L6 10.5M2 18l1.5 1.5L6 16.5"/></svg></span>
          批量设置
          <span class="btn-icon menu-chevron"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span>
        </summary>
        <div class="popover">
          <button type="button" value="add"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>全部新增导入</button>
          <button type="button" value="replace"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h17l-4-4M21 17H4l4 4"/></svg>重复项全部替换</button>
          <button type="button" value="duplicates"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M4 15H3V5a2 2 0 0 1 2-2h10v1M12 14.5h5"/></svg>重复项全部跳过</button>
          <div class="menu-divider"></div>
          <button type="button" value="skip"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>全部跳过</button>
        </div>
      </details></div>
      <div class="knowledge-person-table-wrap"><table class="knowledge-person-table knowledge-import-table ${people ? "is-roster" : "is-credentials"}">
      <thead><tr>${headers.concat("识别结果", "操作").map(title => `<th scope="col">${title}</th>`).join("")}</tr></thead>
      <tbody></tbody></table></div>`;
    const body = root.querySelector("tbody");
    const batch = root.querySelector("[data-batch]");
    const count = document.getElementById("personImportCount");
    const personLabel = p => `${p.name} · ${p.department} · ${p.position}（${p.id}）`;
    const certLabel = c => `${c.name} · ${c.number || "编号待核对"}`;
    const options = (items, value) => items.map(([id, text]) =>
      `<option value="${esc(id)}"${id === value ? " selected" : ""}>${esc(text)}</option>`).join("");

    function selector(items, value, field, index, label) {
      const current = items.find(item => item[0] === value)?.[1] || "";
      const attr = `class="knowledge-control" data-index="${index}" data-field="${field}" aria-label="第 ${index + 1} 行${label}" title="${esc(current)}"`;
      if (items.length <= 10) return `<select ${attr}>${options([["", label], ...items], value)}</select>`;
      const id = "import-" + field + "-" + index;
      return `<input type="search" ${attr} placeholder="${label}" list="${id}" value="${esc(current)}" autocomplete="off">
        <datalist id="${id}">${items.map(([key, text]) => `<option value="${esc(text)}" data-id="${esc(key)}"></option>`).join("")}</datalist>`;
    }

    function statusCell(row, index) {
      const { label, candidates, conflict } = row.info;
      const describe = people ? personLabel : certLabel;
      let hint = "";
      if (candidates?.length > 1) {
        hint = selector(candidates.map(c => [c.id, describe(c)]), row.choice || "", "choice", index, "选择替换对象");
      } else if (candidates?.length) {
        const item = candidates[0];
        hint = `<small title="${esc(describe(item))}">在库 · ${esc(people ? item.department + " / " + item.position : describe(item))}</small>`;
      }
      if (conflict) hint += "<small>另一行已选择替换该记录</small>";
      const tone = row.info.add && !candidates && !row.info.similar ? "green" : "orange";
      return `<td><span class="status-tag ${tone}">${label}</span>${hint}</td>`;
    }

    function renderRow(row, index) {
      const { info, action, file } = row;
      const fields = people
        ? `<td><strong>${esc(row.name || "待补充")}</strong><button class="text-btn compact-btn" type="button" data-review="${index}"><span class="btn-icon"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4"/></svg></span>核对</button></td>
           <td>${esc(row.department || "待补充")}<small>${esc(row.position || "待补充")}</small></td><td>${esc(row.bidRoles.join("、") || (info.target ? "沿用原角色" : "待补充"))}</td>`
        : `<td><div class="knowledge-person-file-cell">${fileIconMarkup(file.name, "knowledge-record-format-icon")}
            <span class="knowledge-person-file-copy"><strong title="${esc(file.name)}">${esc(file.name)}</strong><small>${formatFileSize(file.size)}</small></span></div></td>
          <td>${esc(row.name)}<small>${esc(row.number || "编号待核对")}</small></td>
          <td>${selector(profiles.map(p => [p.id, profiles.some(other => other !== p && other.name === p.name) ? personLabel(p) : p.name]), row.personId, "personId", index, "请选择人员")}</td>`;
      const choices = Object.entries(actions).filter(([key]) => key === "skip" || (key === "add" ? info.add : info.target));
      return `<tr>${fields}${statusCell(row, index)}<td>
        <select data-index="${index}" data-field="action" class="knowledge-control" aria-label="第 ${index + 1} 行操作"
          ${choices.length === 1 ? "disabled" : ""}>${options(choices, action)}</select></td></tr>`;
    }

    function totalsText(t) {
      return `新增 ${t.add} ${unit}，替换 ${t.replace} ${unit}，跳过 ${t.skip} ${unit}`;
    }
    function render() {
      confirming = false;
      body.innerHTML = rows.map(renderRow).join("");
      const totals = model.totals();
      count.textContent = `共识别 ${rows.length} ${unit} · ${totalsText(totals)}`;
      summary.hidden = false;
      summary.classList.remove("is-confirming");
      summary.textContent = "本次将" + totalsText(totals);
      button("确认导入", !totals.add && !totals.replace);
      batch.querySelector('[value="replace"]').disabled = !rows.some(r => r.info.target);
      batch.querySelector('[value="duplicates"]').disabled = !rows.some(r => r.info.candidates || r.info.similar);
      batch.querySelector('[value="add"]').disabled = !rows.some(r => r.info.add);
    }
    const trigger = batch.querySelector("summary");
    batch.onclick = function (event) {
      const item = event.target.closest("button");
      if (!item || item.disabled) return;
      batch.open = false;
      trigger.focus({ preventScroll: true });
      model.update(item.value);
      render();
    };
    batch.onkeydown = function (event) {
      if (event.key === "Escape" && batch.open) {
        event.stopPropagation();
        batch.open = false;
        trigger.focus({ preventScroll: true });
      }
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      batch.open = true;
      const items = Array.from(batch.querySelectorAll("button:enabled"));
      const index = items.indexOf(event.target);
      const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? items.length - 1 : index - 1;
      items[next % items.length].focus();
    };
    body.onclick = event => {
      const b = event.target.closest("[data-review]");
      if (!b) return;
      const row = rows[b.dataset.review];
      window.KnowledgeFields.reviewPerson(row, fields => {
        const renamed = row.name !== fields.name;
        Object.assign(row, fields);
        if (renamed || !row.info.add && !row.info.target) { row.choice = ""; row.action = ""; }
        model.update();
        render();
      });
    };
    body.onchange = function ({ target }) {
      const { field, index } = target.dataset;
      if (!field) return;
      let value = target.value;
      if (target.list) {
        const option = Array.from(target.list.options).find(o => o.value === value);
        if (value && !option) window.showToast("请从匹配结果中选择，当前行将跳过", "warning");
        value = option?.dataset.id || "";
      }
      model.change(Number(index), field, value);
      render();
      body.querySelector(`[data-index="${index}"][data-field="${field}"]`)?.focus({ preventScroll: true });
    };
    render();

    function refresh() {
      const latest = availableProfiles();
      if (JSON.stringify(latest) === snapshot) return false;
      snapshot = JSON.stringify(latest);
      profiles.splice(0, profiles.length, ...latest);
      rows.forEach(row => {
        if (!people && !profiles.some(p => p.id === row.personId)) row.personId = "";
        row.choice = "";
      });
      model.update("default");
      render();
      window.showToast("在库档案已变化，已重新匹配，请核对导入操作", "warning");
      return true;
    }
    let snapshot = JSON.stringify(profiles);
    function submit(date, owner) {
      if (refresh()) return;
      const totals = model.totals();
      if (!totals.add && !totals.replace) return;
      if (totals.replace && !confirming) {
        confirming = true;
        summary.classList.add("is-confirming");
        summary.textContent = totalsText(totals) + (people ? "。仅更新名单中已填写的信息，保留原关联资料。" : "。将替换所选证书及附件。");
        button("确认替换并导入", false);
        return;
      }
      return "导入完成，" + totalsText(model.save(date, owner));
    }
    return { submit, refresh };
  }

  window.KnowledgePersonImport = { mount, readRoster };
})();
