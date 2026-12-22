(function () {
  "use strict";
  const data = window.KnowledgePrototypeData;
  const esc = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const names = { department: "部门", position: "岗位", role: "投标角色", certificate: "证书类型", material: "材料类型" };
  const icon = path => `<span class="btn-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></span>`;
  const plus = icon("M12 5v14M5 12h14"), cross = icon("M6 6l12 12M6 18 18 6");
  const check = icon("M5 12l4 4L19 6"), trash = icon("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7");
  const normalize = value => value.trim().toLowerCase();
  let popup;
  function dismiss() {
    if (!popup) return;
    popup.anchor.setAttribute("aria-expanded", "false");
    const panel = popup.panel;
    popup = null;
    panel.remove();
  }
  document.addEventListener("pointerdown", event => {
    if (popup && !popup.panel.contains(event.target) && popup.anchor !== event.target) dismiss();
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing) return;
    if (popup) {
      popup.anchor.focus({ preventScroll: true });
      dismiss();
      event.preventDefault();
      event.stopPropagation();
    } else if (event.target.closest("dialog.kb-dialog")) event.stopPropagation();
  }, true);
  window.addEventListener("resize", dismiss);
  document.addEventListener("scroll", event => {
    if (popup && !popup.panel.contains(event.target)) dismiss();
  }, true);

  function dialog(title, note, content, action, danger, accept) {
    dismiss();
    const box = document.createElement("dialog");
    box.className = "kb-dialog";
    box.setAttribute("aria-label", title);
    box.innerHTML = `<header class="knowledge-layer-head"><div><h3>${title}</h3><p>${note}</p></div>
      <button type="button" class="knowledge-layer-close" aria-label="关闭" title="关闭" data-cancel>${cross}</button></header>
      <div class="knowledge-layer-body">${content}</div>
      <footer class="knowledge-layer-footer"><button type="button" class="ghost-btn" data-cancel>${cross}取消</button>
      <button type="button" class="${danger ? 'danger-btn' : 'primary-btn'}" data-ok>${danger ? trash : check}${action}</button></footer>`;
    document.body.append(box);
    box.querySelectorAll("[data-cancel]").forEach(b => b.onclick = () => box.close());
    box.onclose = () => { if (popup && box.contains(popup.anchor)) dismiss(); box.remove(); };
    box.querySelector("[data-ok]").onclick = () => { if (accept(box) !== false) box.close(); };
    box.showModal();
    return box;
  }

  // 下拉搜索与表单值分开，输入关键词不会提交未选中的文本。
  function picker(input, key, initial, { query = false, multiple = false, review = false, draft, changed } = {}) {
    const label = names[key] || "资料类型";
    const additions = new Set(draft?.additions), removals = new Set(draft?.removals);
    let selected = Array.isArray(initial) ? initial.slice() : initial ? [initial] : [];
    const original = new Set(selected);
    const options = () => query ? data.usedOptions(key, true) :
      [...new Set([...data.optionsFor(key), ...additions, ...selected.filter(name => !data.optionRemoved(key, name))])]
        .filter(name => !removals.has(name));
    const all = "全部" + label;
    input.readOnly = true;
    input.placeholder = query ? all : "请选择" + label;
    input.classList.add("kb-picker");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-label", input.placeholder);
    function sync(notify) {
      input.value = selected.join("、");
      input.title = input.value || input.placeholder;
      if (notify) {
        input.dispatchEvent(new Event("input", { bubbles: true }));
        changed?.();
      }
    }
    function choose(value) {
      if (!value) selected = [];
      else if (!multiple) selected = [value];
      else if (selected.includes(value)) selected = selected.filter(x => x !== value);
      else selected.push(value);
      sync(true);
    }
    function add(value) {
      const noun = label === "资料类型" ? "类型" : label;
      const box = dialog("新增" + label, key === "role" ? "新增后自动选中，可在人员档案和项目经历中复用。" :
        names[key] ? "新增后自动选中，保存后可在其他人员档案中复用。" : "新增后自动选中，保存资料后可在同一分类中复用。",
        `<label class="kb-new"><strong><em>*</em> ${noun}名称</strong><input class="knowledge-control" maxlength="80" placeholder="请输入${noun}名称" autofocus><small></small></label><div class="kb-error" role="alert"></div>`,
        "确认新增", false, () => {
          if (!validate()) return false;
          const name = field.value.trim();
          removals.delete(name);
          additions.add(name);
          if (!selected.includes(name)) choose(name);
        });
      const field = box.querySelector("input");
      function validate() {
        const name = field.value.trim();
        const duplicate = options().some(x => normalize(x) === normalize(name));
        const error = duplicate ? "名称已存在，请直接选择" : name === "待识别" ? "请填写具体名称" : "";
        box.querySelector("small").textContent = field.value.length + " / 80";
        box.querySelector(".kb-error").textContent = error;
        box.querySelector("[data-ok]").disabled = !name || !!error;
        return name && !error;
      }
      field.value = value.slice(0, 80);
      field.oninput = validate;
      field.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) box.querySelector("[data-ok]").click(); };
      validate();
      field.focus();
    }
    function remove(name) {
      const note = review ? "确认导入该人员后生效。" : "保存当前编辑后生效。";
      dialog("删除" + label, note, `确认删除“${esc(name)}”吗？已有记录将保留原值。`, "确认删除", true, () => {
        additions.delete(name);
        removals.add(name);
        if (!original.has(name)) selected = selected.filter(x => x !== name);
        sync(true);
      });
    }
    function open() {
      if (popup?.anchor === input) return dismiss();
      dismiss();
      const panel = document.createElement("div");
      panel.className = "kb-options";
      panel.innerHTML = `<input type="search" class="knowledge-control" placeholder="搜索${label}" aria-label="搜索${label}">
        <div class="kb-choices"></div>${query ? "" : `<button type="button" class="kb-add">${plus}新增${label === "资料类型" ? "类型" : label}</button>`}`;
      (input.closest("dialog") || document.body).append(panel);
      popup = { anchor: input, panel };
      input.setAttribute("aria-expanded", "true");
      const rect = input.getBoundingClientRect();
      const width = Math.min(innerWidth - 24, Math.max(238, rect.width));
      const above = innerHeight - rect.bottom < 338 && rect.top > innerHeight - rect.bottom;
      Object.assign(panel.style, { width: width + "px", left: Math.max(12, Math.min(rect.left, innerWidth - width - 12)) + "px",
        [above ? "bottom" : "top"]: (above ? innerHeight - rect.top + 4 : rect.bottom + 4) + "px",
        maxHeight: Math.min(350, (above ? rect.top : innerHeight - rect.bottom) - 14) + "px" });
      const search = panel.querySelector("input"), list = panel.querySelector(".kb-choices");
      function render() {
        const available = options();
        const values = available.filter(x => normalize(x).includes(normalize(search.value)));
        if (query && !search.value) values.unshift("");
        list.innerHTML = values.map((name, index) => {
          const active = name ? selected.includes(name) : !selected.length;
          return `<div class="kb-choice${active ? ' selected' : ''}"><button type="button" data-pick="${index}" aria-pressed="${active}">
            <span>${esc(name || all)}</span>${active ? check : ""}</button>
            ${query ? "" : `<button type="button" data-remove="${index}" title="删除${esc(name)}" aria-label="删除${esc(name)}">${trash}</button>`}</div>`;
        }).join("") || '<p>暂无匹配选项</p>';
        // 原有多选值可以单独取消，不再作为候选项供新记录选择。
        const retained = multiple && !query ? selected.filter(name => !available.includes(name)) : [];
        if (retained.length) {
          const tags = retained.map((name, i) => `<button type="button" data-unselect="${i}" aria-label="取消选择${esc(name)}">${esc(name)}${cross}</button>`);
          list.innerHTML = `<div class="kb-tags kb-retained">${tags.join("")}</div>` + list.innerHTML;
        }
        list.onclick = event => {
          const b = event.target.closest("button");
          if (!b) return;
          if (b.hasAttribute("data-remove")) return remove(values[b.dataset.remove]);
          const name = b.hasAttribute("data-unselect") ? retained[b.dataset.unselect] : values[b.dataset.pick];
          choose(name);
          if (!multiple || !name) { dismiss(); input.focus({ preventScroll: true }); }
          else { render(); search.focus({ preventScroll: true }); }
        };
      }
      if (!query) panel.querySelector(".kb-add").onclick = () => add(search.value.trim());
      search.oninput = render;
      panel.onkeydown = e => {
        if (e.isComposing) return;
        const items = [search, ...panel.querySelectorAll("[data-pick]")];
        if (e.key === "Enter" && e.target === search) { e.preventDefault(); items[1]?.click(); }
        if (["ArrowDown", "ArrowUp"].includes(e.key)) {
          e.preventDefault();
          items[(items.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
        }
      };
      panel.onfocusout = e => { if (e.relatedTarget && !panel.contains(e.relatedTarget) && popup?.panel === panel) dismiss(); };
      render();
      search.focus({ preventScroll: true });
    }
    input.onclick = open;
    input.onkeydown = e => { if (["Enter", "ArrowDown", " "].includes(e.key)) { e.preventDefault(); open(); } };
    sync(false);
    return {
      values: () => selected.slice(),
      reset() { selected = []; sync(false); },
      refresh() {
        const valid = options();
        selected = selected.filter(x => valid.includes(x));
        sync(false);
        if (popup?.anchor === input) dismiss();
      },
      changes: () => ({ key, additions: [...additions], removals: [...removals] }),
      commit() { data.applyOptionChanges(this.changes()); }
    };
  }

  // 人员主档和名单核对共用表单。核对只修改导入草稿，最终确认时才写入选项。
  function personForm(root, source, review = false) {
    const prefix = review ? "review" : "person";
    const get = id => root.querySelector("#" + prefix + id);
    const field = (name, key, required, control = '<input class="knowledge-control">', full = false) =>
      `<div class="knowledge-form-field${full ? " full" : ""}"><label for="${prefix + key}">${name}${required ? " <em>*</em>" : ""}</label>
       ${control.replace("class=", `id="${prefix + key}" class=`)}</div>`;
    const degree = ["博士", "硕士", "本科", "大专", "中专", "高中", "初中及以下", "其他"];
    if (source.education && source.education !== "待补充" && !degree.includes(source.education)) degree.push(source.education);
    root.innerHTML = `<h4 class="kb-group">基本信息</h4>` +
      field("姓名", "Name", true) + field("最高学历", "Education", false, `<select class="knowledge-control"><option value="">请选择学历</option>${degree.map(x => `<option>${esc(x)}</option>`).join("")}</select>`) +
      field("联系方式", "Phone", false, '<input class="knowledge-control" type="tel" placeholder="请输入联系电话">') +
      field("电子邮箱", "Email", false, '<input class="knowledge-control" type="email" placeholder="请输入电子邮箱">') +
      '<h4 class="kb-group">组织与岗位</h4>' + field("所属部门", "Department", true) + field("岗位名称", "Position", true) +
      field("投标角色", "Roles", true) + field("从业年限", "Years", false, '<input class="knowledge-control" type="number" min="0" step="1" placeholder="请输入年数">') +
      '<h4 class="kb-group">专业能力</h4>' +
      field("核心能力", "Ability", false, '<div class="kb-tags knowledge-control"><input placeholder="输入能力后按 Enter 添加"></div>', true) +
      field("人员简介", "Summary", false, '<textarea class="knowledge-control knowledge-textarea" placeholder="请输入专业背景和能力介绍"></textarea>', true) +
      '<div class="kb-error" role="alert"></div>';
    for (const key of ["Name", "Education", "Phone", "Email", "Years", "Summary"]) {
      const value = source[key[0].toLowerCase() + key.slice(1)];
      get(key).value = value === "待补充" ? "" : value ?? "";
    }
    const config = key => ({ review, draft: source.optionChanges?.find(change => change.key === key) });
    const department = picker(get("Department"), "department", source.department, config("department"));
    const position = picker(get("Position"), "position", source.position, config("position"));
    const roles = picker(get("Roles"), "role", data.rolesOf(source), { multiple: true, ...config("role") });
    const tagBox = get("Ability"), tagInput = tagBox.querySelector("input");
    tagBox.removeAttribute("id");
    tagInput.id = prefix + "Ability";
    let tags = [...new Set(source.coreAbilities || [])];
    function showTags() {
      tagBox.querySelectorAll("button").forEach(b => b.remove());
      tags.forEach((name, index) => {
        const b = document.createElement("button");
        b.type = "button";
        b.title = "移除" + name;
        b.setAttribute("aria-label", b.title);
        b.innerHTML = esc(name) + cross;
        b.onclick = () => { tags.splice(index, 1); showTags(); };
        tagBox.insertBefore(b, tagInput);
      });
    }
    function addTags() {
      tagInput.value.split(/[、,，\n]/).forEach(text => {
        const value = text.trim();
        if (value && !tags.some(t => normalize(t) === normalize(value))) tags.push(value);
      });
      tagInput.value = "";
      showTags();
    }
    tagInput.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); addTags(); } };
    tagInput.onblur = () => { if (tagInput.value.trim()) addTags(); };
    showTags();
    function error(key, message) {
      root.querySelector(".kb-error").textContent = message;
      get(key).focus();
      get(key).setAttribute("aria-invalid", "true");
      get(key).addEventListener("input", () => {
        get(key).removeAttribute("aria-invalid");
        root.querySelector(".kb-error").textContent = "";
      }, { once: true });
    }
    return {
      read() {
        addTags();
        const val = key => get(key).value.trim();
        for (const [key, label] of Object.entries({ Name: "姓名", Department: "所属部门", Position: "岗位名称", Roles: "投标角色" })) {
          if (!val(key)) return error(key, "请填写" + label);
        }
        if (!get("Years").validity.valid || val("Years") && !Number.isSafeInteger(Number(val("Years")))) return error("Years", "从业年限应为非负整数");
        for (const [key, field] of [["Department", department], ["Position", position], ["Roles", roles]]) {
          if (field.values().some(x => x.length > 80 || x === "待识别")) return error(key, "请选择有效名称，每项最多 80 个字符");
        }
        if (!get("Email").validity.valid) return error("Email", "请填写有效的电子邮箱");
        if (val("Phone") && !(val("Phone") === source.phone && val("Phone").includes("*")) &&
          !/^\+?\d{7,20}$/.test(val("Phone").replace(/[\s()-]/g, ""))) return error("Phone", "请填写有效的联系电话");
        return { name: val("Name"), department: val("Department"), position: val("Position"), bidRoles: roles.values(),
          education: val("Education"), years: val("Years") ? Number(val("Years")) : "", phone: val("Phone"),
          email: val("Email"), coreAbilities: tags.slice(), summary: val("Summary") };
      },
      changes: () => [department.changes(), position.changes(), roles.changes()],
      commit() { department.commit(); position.commit(); roles.commit(); }
    };
  }
  function reviewPerson(row, done) {
    let editor;
    const box = dialog("核对人员信息", "核对后返回名单，确认导入时统一保存。", '<div class="knowledge-form-grid"></div>', "确认修改", false, () => {
      const fields = editor.read();
      if (!fields) return false;
      done({ ...fields, optionChanges: editor.changes() });
    });
    box.classList.add("kb-review");
    editor = personForm(box.querySelector(".knowledge-form-grid"), row, true);
    box.querySelector("input").focus();
  }
  window.KnowledgeFields = { picker, personForm, reviewPerson, dismiss };
})();
