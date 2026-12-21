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

  // 名单沿用原型的识别结果，重复判断始终读取本轮在库档案。
  function roster() {
    return [
      { name: "陈思远", department: "解决方案中心", position: "高级解决方案经理" },
      { name: "周子涵", department: "项目交付部", position: "实施工程师" },
      { name: "王磊", department: "项目交付部", position: "项目经理" }
    ];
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
    if (!people && !profile) return { label: "未匹配人员" };
    const records = people ? profiles : profile.certificates.filter(active);
    const exact = people ? [] : records.filter(c => row.number && normalize(c.number) === normalize(row.number));
    const candidates = exact.length ? exact : records.filter(c => people
      ? normalize(c.name) === normalize(row.name)
      : certName(c.name) === certName(row.name) || c.file === row.file.name);
    if (!candidates.length) {
      return { label: people ? "新增人员" : row.automatic ? "自动匹配" : "已关联", add: true };
    }
    const target = candidates.length === 1 ? candidates[0] : candidates.find(c => c.id === row.choice);
    return { label: exact.length ? "资质重复" : "疑似重复", add: !exact.length, candidates, target };
  }

  function create(people, files) {
    const profiles = availableProfiles();
    const rows = people ? roster() : files.map(file => credential(file, profiles));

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
          if (row.action === "add") {
            changed.push(data.addPerson(row.name, row.department, row.position));
          } else {
            const person = data.peopleRecords.find(p => p.id === target.id);
            // 岗位和投标角色是不同字段，保留原角色、编号、关联资料及引用。
            Object.assign(target, { department: row.department, position: row.position });
            person.updatedAt = date;
            changed.push(person);
          }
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

  function mount(people, files, { escapeHtml: esc, fileIconMarkup, formatFileSize, button }) {
    const root = document.getElementById("personImportResults");
    const summary = document.getElementById("personImportSummary");
    const status = document.getElementById("personImportStatus");
    const model = create(people, files);
    const { rows, profiles } = model;
    const unit = people ? "人" : "项";
    let confirming = false;
    status.innerHTML = `<div class="knowledge-import-source"><span class="status-tag green">解析完成</span>
      <strong title="${esc(files[0].name)}">${esc(files[0].name)}</strong>
      <span>${files.length > 1 ? "等 " + files.length + " 个文件" : formatFileSize(files[0].size)}</span></div>`;
    document.getElementById("personImportSubtitle").textContent = people
      ? "请核对同名人员的部门和岗位，在操作栏选择导入方式。"
      : "请核对关联人员和已有证书，在操作栏选择导入方式。";
    const headers = people ? ["姓名", "所属部门", "岗位"] : ["来源文件", "识别资质", "关联人员"];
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
        ? `<td><strong>${esc(row.name)}</strong></td><td>${esc(row.department)}</td><td>${esc(row.position)}</td>`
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
        summary.textContent = totalsText(totals) + (people ? "。仅更新部门和岗位，保留关联资料。" : "。将替换所选证书及附件。");
        button("确认替换并导入", false);
        return;
      }
      return "导入完成，" + totalsText(model.save(date, owner));
    }
    return { submit, refresh };
  }

  window.KnowledgePersonImport = { mount };
})();
