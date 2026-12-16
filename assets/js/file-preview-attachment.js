(function () {
  "use strict";

  const query = new URLSearchParams(window.location.search);
  if (query.get("profile") !== "ai-attachment") return;

  const canvas = document.getElementById("previewCanvas");
  const name = document.getElementById("previewFileName");
  const meta = document.getElementById("previewFileMeta");
  const status = document.querySelector(".preview-load-state");
  const statusText = status.lastElementChild;
  const close = document.getElementById("closeFilePreview");
  const download = document.createElement("a");
  download.className = "preview-back-btn hidden";
  download.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4-4 4 4 4-4M5 17v3h14v-3"/></svg><span>下载文件</span>';
  close.before(download);
  close.addEventListener("click", function () { window.close(); });
  document.body.classList.add("is-ai-attachment-preview");
  const analysisFile = query.get("context") === "tender-source" ? "招标要求来源" : query.get("context") === "response-material" ? "响应材料" : "";
  meta.textContent = (analysisFile || "AI 编辑助手") + " · 只读预览";

  let zipLoader;
  const mebibyte = 1024 * 1024;

  function setStatus(label, tone) {
    status.dataset.attachmentState = tone;
    statusText.textContent = label;
  }

  function showNotice(title, description) {
    const panel = document.createElement("section");
    panel.className = "attachment-preview-notice";
    const heading = document.createElement("h2");
    heading.textContent = title;
    const note = document.createElement("p");
    note.textContent = description;
    panel.append(heading, note);
    canvas.replaceChildren(panel);
  }

  function needsDownload(description) {
    setStatus("可下载原件", "notice");
    showNotice("请下载文件查看", description);
  }

  function loadZipLibrary() {
    if (!zipLoader) zipLoader = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = "../assets/vendor/jszip/jszip.min.js";
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
    return zipLoader;
  }

  async function readXml(zip, path) {
    const entry = zip.file(path);
    if (!entry) throw new Error("Missing document data");
    const stream = entry.internalStream("uint8array");
    const decoder = new TextDecoder();
    const parts = [];
    let length = 0;
    await new Promise(function (resolve, reject) {
      stream.on("data", function (chunk) {
        length += chunk.length;
        if (length > 12 * mebibyte) {
          stream.pause();
          reject(new Error("Document section is too large"));
          return;
        }
        parts.push(decoder.decode(chunk, { stream: true }));
      }).on("end", resolve).on("error", reject).resume();
    });
    parts.push(decoder.decode());
    const xml = new DOMParser().parseFromString(parts.join(""), "application/xml");
    if (xml.getElementsByTagNameNS("*", "parsererror").length) throw new Error("Invalid document data");
    return xml;
  }

  function xmlElements(root, tag) {
    return Array.from(root.getElementsByTagNameNS("*", tag));
  }

  function renderText(text, note) {
    const panel = document.createElement("article");
    panel.className = "attachment-preview-text";
    if (note) {
      const label = document.createElement("p");
      label.className = "attachment-preview-note";
      label.textContent = note;
      panel.appendChild(label);
    }
    const pre = document.createElement("pre");
    pre.textContent = text.trim() ? text : "文件中没有可展示的文字。";
    panel.appendChild(pre);
    canvas.replaceChildren(panel);
  }

  function columnLabel(index) {
    let label = "";
    for (let current = index + 1; current > 0; current = Math.floor((current - 1) / 26)) {
      label = String.fromCharCode(65 + (current - 1) % 26) + label;
    }
    return label;
  }

  function renderWorkbookTable(rows, sheetName) {
    const columns = Math.max(0, ...rows.map(function (row) { return row.cells.length; }));
    if (!columns) {
      showNotice("工作表为空", sheetName);
      return;
    }
    const note = document.createElement("p");
    note.className = "attachment-preview-note";
    note.textContent = sheetName + " · 首张工作表 · 最多 200 行、100 列";
    const table = document.createElement("table");
    table.className = "excel-grid attachment-preview-table";
    table.setAttribute("aria-label", sheetName);
    const header = table.createTHead().insertRow();
    for (let column = -1; column < columns; column += 1) {
      const cell = document.createElement("th");
      cell.scope = "col";
      if (column < 0) cell.className = "excel-corner";
      cell.textContent = column < 0 ? "" : columnLabel(column);
      header.appendChild(cell);
    }
    const body = table.createTBody();
    rows.forEach(function (row) {
      const tr = body.insertRow();
      const number = document.createElement("th");
      number.scope = "row";
      number.className = "excel-row-number";
      number.textContent = row.number;
      tr.appendChild(number);
      for (let column = 0; column < columns; column += 1) tr.insertCell().textContent = row.cells[column] || "";
    });
    const panel = document.createElement("section");
    panel.className = "attachment-preview-sheet";
    panel.append(note, table);
    canvas.replaceChildren(panel);
  }

  async function renderWorkbook(zip) {
    const workbook = await readXml(zip, "xl/workbook.xml");
    const sheet = xmlElements(workbook, "sheet")[0];
    if (!sheet) throw new Error("Missing worksheet");
    const sheetName = sheet.getAttribute("name") || "工作表";
    const id = Array.from(sheet.attributes).find(function (attr) { return attr.localName === "id"; });
    const relationships = await readXml(zip, "xl/_rels/workbook.xml.rels");
    const relationship = id && xmlElements(relationships, "Relationship").find(function (item) {
      return item.getAttribute("Id") === id.value;
    });
    if (!relationship || relationship.getAttribute("TargetMode") === "External") throw new Error("Missing worksheet data");
    const root = "https://workbook.invalid";
    const target = new URL(relationship.getAttribute("Target"), root + "/xl/workbook.xml");
    if (target.origin !== root) throw new Error("Invalid worksheet location");
    const worksheet = await readXml(zip, target.pathname.slice(1));
    const strings = zip.file("xl/sharedStrings.xml") ? xmlElements(await readXml(zip, "xl/sharedStrings.xml"), "si").map(function (item) {
      return xmlElements(item, "t").map(function (node) { return node.textContent; }).join("");
    }) : [];
    const rows = xmlElements(worksheet, "row").slice(0, 200).map(function (row, index) {
      const cells = [];
      xmlElements(row, "c").forEach(function (cell) {
        const coordinate = (cell.getAttribute("r") || "").match(/^([A-Z]+)\d+$/);
        const column = coordinate ? Array.from(coordinate[1]).reduce(function (position, letter) {
          return position * 26 + letter.charCodeAt(0) - 64;
        }, 0) - 1 : cells.length;
        if (column < 0 || column >= 100) return;
        const value = xmlElements(cell, "v")[0]?.textContent || "";
        const type = cell.getAttribute("t");
        if (type === "s") cells[column] = value ? strings[Number(value)] || "" : "";
        else if (type === "inlineStr") cells[column] = xmlElements(cell, "t").map(function (node) { return node.textContent; }).join("");
        else if (type === "b") cells[column] = value === "1" ? "TRUE" : "FALSE";
        else cells[column] = value;
      });
      return { number: row.getAttribute("r") || String(index + 1), cells: cells };
    });
    renderWorkbookTable(rows, sheetName);
  }

  async function showFile(file) {
    const format = window.BiddingFileIcons.meta(file.name);
    const extension = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
    const bytes = extension === ".pdf" ? new Blob([file], { type: "application/pdf" }) : file;
    const url = URL.createObjectURL(bytes);
    window.addEventListener("pagehide", function (event) {
      if (!event.persisted) URL.revokeObjectURL(url);
    });
    const icon = document.getElementById("previewFileIcon");
    icon.outerHTML = window.BiddingFileIcons.markup(file.name);
    name.textContent = file.name;
    name.title = file.name;
    document.title = file.name + " - 文件预览";
    const size = file.size >= mebibyte ? (file.size / mebibyte).toFixed(1) + " MB" : Math.ceil(file.size / 1024) + " KB";
    meta.textContent = format.mark + " · " + size + " · 只读预览";
    download.href = url;
    download.download = file.name;
    download.classList.remove("hidden");
    try {
      if (extension === ".pdf") {
        const frame = document.createElement("iframe");
        frame.className = "attachment-preview-pdf";
        frame.title = file.name;
        const page = Number(query.get("page"));
        frame.src = url + (analysisFile && Number.isInteger(page) && page > 0 ? "#page=" + page + "&view=FitH" : "#view=FitH");
        canvas.replaceChildren(frame);
      } else if ([".jpg", ".jpeg", ".png"].includes(extension)) {
        const image = document.createElement("img");
        image.alt = file.name;
        image.style.maxWidth = "100%";
        image.onerror = function () { needsDownload("无法读取图片，请下载原件查看。"); };
        image.src = url;
        canvas.replaceChildren(image);
      } else if ([".txt", ".csv", ".md", ".json"].includes(extension) && file.size <= 10 * mebibyte) {
        renderText(await file.text());
      } else if ([".xlsx", ".docx"].includes(extension) && file.size <= 20 * mebibyte) {
        await loadZipLibrary();
        const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
        if (extension === ".xlsx") await renderWorkbook(zip);
        else {
          const xml = await readXml(zip, "word/document.xml");
          const paragraphs = xmlElements(xml, "p").map(function (paragraph) {
            return xmlElements(paragraph, "t").map(function (node) { return node.textContent; }).join("");
          });
          renderText(paragraphs.join("\n"), "Word 正文 · 只读文本预览");
        }
      } else {
        needsDownload("当前格式或文件大小暂不支持在线预览，可使用本地应用打开原件。");
        return;
      }
      setStatus("预览已加载", "ready");
    } catch (error) {
      needsDownload("文件内容暂时无法读取，可下载原件后查看。");
    }
  }

  const token = query.get("transfer");
  const opener = window.opener;
  const origin = window.origin || window.location.origin;
  const localFile = window.location.protocol === "file:";
  function unavailable() {
    setStatus("文件未加载", "notice");
    showNotice("文件暂时无法打开", analysisFile ? "请返回解析结果，重新打开对应文件。" : "请返回标书编制，重新点击会话中的附件卡片。");
  }
  if (!opener || !/^[0-9a-f]{32}$/.test(token || "")) {
    unavailable();
    return;
  }

  setStatus("正在加载文件", "loading");
  showNotice("正在加载文件", "正在读取会话中的原始附件。");
  const timeout = window.setTimeout(function () {
    window.removeEventListener("message", receive);
    unavailable();
  }, 8000);
  function receive(event) {
    const data = event.data;
    if (event.source !== opener || event.origin !== origin || data?.type !== "bidding-attachment-file" ||
      data.token !== token || !(data.file instanceof File)) return;
    window.clearTimeout(timeout);
    window.removeEventListener("message", receive);
    window.opener = null;
    showFile(data.file);
  }
  window.addEventListener("message", receive);
  opener.postMessage({ type: "bidding-attachment-ready", token: token }, localFile || origin === "null" ? "*" : origin);
})();
