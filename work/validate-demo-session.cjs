const fs = require("fs"), vm = require("vm"), assert = require("assert/strict");
const { prepare } = require("./demo-test-context.cjs");

function storage() {
  const values = new Map();
  return { getItem: key => values.has(key) ? values.get(key) : null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] || null, get length() { return values.size; } };
}
function context(local, session, type = "navigate", path = "projects.html", root = "file:///prototype/", indexedDB) {
  const events = {}, documentEvents = {}, replacements = [];
  const win = {
    localStorage: local, sessionStorage: session, indexedDB, URL, URLSearchParams, Blob, File, TextEncoder, Uint8Array, DataView,
    location: { href: new URL("pages/" + path, root).href, pathname: "/pages/" + path, search: "", replace: url => replacements.push(url) },
    performance: { getEntriesByType: () => [{ type }] }, setTimeout: () => 0, clearTimeout() {},
    addEventListener(name, handler) { (events[name] ||= []).push(handler); },
    document: { currentScript: { src: new URL("assets/js/prototype-session.js", root).href }, readyState: "loading", visibilityState: "visible",
      getElementById() { return null; },
      body: { getAttribute: () => "dashboard", classList: { contains: () => false } },
      addEventListener(name, handler) { (documentEvents[name] ||= []).push(handler); } }
  };
  win.window = win;
  vm.createContext(win);
  prepare(win, root);
  win.emit = (name, event = {}) => (events[name] || []).forEach(handler => handler(event));
  win.emitDocument = (name, event = {}) => (documentEvents[name] || []).forEach(handler => handler(event));
  win.replacements = replacements;
  return win;
}
function load(win, names = ["project-data", "knowledge-data", "opportunity-evidence", "opportunity-store", "bid-versioning", "ledger"]) {
  for (const name of names) vm.runInContext(fs.readFileSync("assets/js/" + name + ".js", "utf8"), win, { filename: name });
  return win;
}

function fileDatabase() {
  const values = new Map();
  const database = {
    createObjectStore() {},
    transaction() {
      const transaction = { objectStore: () => ({
        clear() { values.clear(); setImmediate(() => transaction.oncomplete?.()); },
        put(value, key) { values.set(key, value); },
        get(key) { const request = {}; setImmediate(() => { request.result = values.get(key); request.onsuccess?.(); }); return request; }
      }) };
      return transaction;
    }
  };
  return { values, open() { const request = {}; setImmediate(() => { request.result = database; request.onupgradeneeded?.(); request.onsuccess?.(); }); return request; } };
}

(async () => {
  const local = storage(), session = storage();
  local.setItem("bidding-agent-account", "remembered-account");
  local.setItem("otherPrototype:state", "keep");
  local.setItem("biddingProjects:v1", JSON.stringify({ projects: [{ id: "obsolete" }], deleted: ["BID-202607-003"] }));
  session.setItem("biddingQualityReview:v2:obsolete", "old-review");
  let win = load(context(local, session));
  const firstRound = win.BiddingDemoSession.round;
  assert.equal(local.getItem("biddingProjects:v1"), null);
  assert.equal(session.getItem("biddingQualityReview:v2:obsolete"), null);
  const baselineProject = win.BiddingProjectStore.all().find(project => !project.opportunityId);
  const baselineStage = baselineProject.stage;
  const baselineKnowledge = win.KnowledgePrototypeData.companyRecords[0].name;
  const seedLedger = win.BiddingLedgerData.all();
  const initialRuns = win.OpportunityStore.get().runs.length;
  const project = win.BiddingProjectStore.create([{ name: "本轮采购文件.docx", main: true, size: "18 KB" }], "李明远");
  win.BiddingProjectStore.save(project.id, { status: "ongoing", stage: "标书编制", filesChanged: false });
  win.BiddingProjectStore.save(baselineProject.id, { stage: "交付归档", progress: 100 });
  const removed = win.BiddingProjectStore.all().find(item => !item.opportunityId && item.id !== baselineProject.id && item.id !== project.id);
  win.BiddingProjectStore.terminate(removed.id, "内部决策放弃", "");
  win.BiddingProjectStore.remove(removed.id);
  win.KnowledgePrototypeData.companyRecords[0].name = "本轮修改后的资料";
  win.KnowledgePrototypeData.companyRecords[1].deleted = true;
  const person = win.KnowledgePrototypeData.addPerson("新增演示人员", "项目交付部", "项目经理");
  const file = new File(["upload bytes"], "本轮附件.txt", { type: "text/plain" });
  win.KnowledgePrototypeData.companyRecords[0].sourceFile = file;
  win.KnowledgePrototypeData.save();
  const version = win.BiddingBidVersions.load(project)[0];
  win.BiddingBidVersions.saveSnapshot(project, version.id, "technical", ["<p>本轮正文</p>"]);
  win.BiddingDemoSession.sessionStorage.setItem("biddingQualityReview:v2:" + project.id, JSON.stringify({ status: "complete", score: 98 }));
  win.BiddingDemoSession.sessionStorage.setItem("biddingManualQualityReview:v1:" + project.id, JSON.stringify({ status: "approved" }));
  win.BiddingDemoSession.saveModel("delivery:v1:" + project.id, { knowledge: ["confirmed"], complete: true });
  win.BiddingDemoSession.saveModel("users:v1", { users: [{ id: "NEW", name: "本轮新增用户" }] });
  win.BiddingDemoSession.localStorage.setItem("biddingLedgerRecords", JSON.stringify([{ ...seedLedger[0], name: "本轮台账结果", result: "won" }, { ...seedLedger[0], id: project.id, name: project.name }]));
  win.OpportunityStore.change(state => {
    state.rules[0].threshold = 77;
    state.sources[0].name = "本轮来源";
    state.sources[1].enabled = false;
    state.runs.push({ id: "current-round-run" });
  });
  const handle = JSON.parse(win.BiddingDemoSession.sessionStorage.getItem("model:knowledge:v1")).companyRecords[0].sourceFile;
  assert.equal(await (await win.BiddingDemoSession.loadFile(handle)).text(), "upload bytes");
  win.emit("pagehide");

  win = load(context(local, session, "navigate", "project-writing.html"));
  assert.equal(win.BiddingDemoSession.round, firstRound);
  assert(win.BiddingProjectStore.get(project.id));
  assert.equal(win.BiddingProjectStore.get(baselineProject.id).stage, "交付归档");
  assert.equal(win.BiddingProjectStore.get(removed.id), null);
  assert.equal(win.KnowledgePrototypeData.companyRecords[0].name, "本轮修改后的资料");
  assert(win.KnowledgePrototypeData.companyRecords[1].deleted);
  assert(win.KnowledgePrototypeData.peopleProfiles.some(profile => profile.id === person.id));
  assert.equal(win.OpportunityStore.get().rules[0].threshold, 77);
  assert.equal(win.OpportunityStore.get().sources[0].name, "本轮来源");
  assert(win.OpportunityStore.get().runs.some(run => run.id === "current-round-run"));
  assert(win.BiddingDemoSession.sessionStorage.getItem("biddingQualityReview:v2:" + project.id));
  assert(win.BiddingDemoSession.sessionStorage.getItem("biddingManualQualityReview:v1:" + project.id));
  assert.equal(win.BiddingDemoSession.bindModel("users:v1", {}).users[0].id, "NEW");
  assert.equal(win.BiddingDemoSession.bindModel("delivery:v1:" + project.id, {}).complete, true);
  assert.equal(win.BiddingLedgerData.all().find(record => record.id === seedLedger[0].id).result, "won");
  assert(win.BiddingLedgerData.all().some(record => record.id === project.id));
  assert(win.BiddingBidVersions.loadSnapshot(project, version.id, "technical")[0].includes("本轮正文"));

  const oldWindow = win;
  win = load(context(local, session, "reload", "knowledge.html"));
  assert.notEqual(win.BiddingDemoSession.round, firstRound);
  assert.equal(win.BiddingProjectStore.get(project.id), null);
  assert.equal(win.BiddingProjectStore.get(baselineProject.id).stage, baselineStage);
  assert(win.BiddingProjectStore.get(removed.id));
  assert.equal(win.KnowledgePrototypeData.companyRecords[0].name, baselineKnowledge);
  assert(!win.KnowledgePrototypeData.companyRecords[1].deleted);
  assert(!win.KnowledgePrototypeData.peopleRecords.some(item => item.id === person.id));
  assert.equal(win.OpportunityStore.get().rules[0].threshold, 60);
  assert.notEqual(win.OpportunityStore.get().sources[0].name, "本轮来源");
  assert.equal(win.OpportunityStore.get().runs.length, initialRuns);
  assert.equal(win.BiddingDemoSession.sessionStorage.getItem("biddingQualityReview:v2:" + project.id), null);
  assert.equal(win.BiddingDemoSession.sessionStorage.getItem("biddingManualQualityReview:v1:" + project.id), null);
  assert.equal(win.BiddingDemoSession.sessionStorage.getItem("model:users:v1"), null);
  assert.equal(win.BiddingDemoSession.sessionStorage.getItem("model:delivery:v1:" + project.id), null);
  assert(!win.BiddingLedgerData.all().some(record => record.id === project.id));
  assert.equal(await win.BiddingDemoSession.loadFile(handle), null);
  assert.equal(local.getItem("bidding-agent-account"), "remembered-account");
  assert.equal(local.getItem("otherPrototype:state"), "keep");
  assert.throws(() => oldWindow.BiddingDemoSession.localStorage.setItem("biddingProjects:v1", "old page"));
  oldWindow.emit("pagehide");
  assert.equal(win.BiddingProjectStore.get(project.id), null);
  assert.equal(oldWindow.replacements.length, 1);
  const round = win.BiddingDemoSession.round;
  const back = load(context(local, session, "back_forward", "projects.html"));
  assert.equal(back.BiddingDemoSession.round, round);
  back.emit("pageshow", { persisted: true });
  assert.equal(back.replacements.length, 1);
  const joined = load(context(local, session, "reload", "projects.html"));
  assert.equal(joined.BiddingDemoSession.round, round, "internal history restoration must not start another round");
  const oldTabSession = storage();
  const oldTab = context(local, oldTabSession);
  context(local, session, "reload");
  oldTab.emit("pageshow", { persisted: true });
  const rejoinedTab = context(local, oldTabSession, "navigate");
  assert(rejoinedTab.BiddingDemoSession.resetView, "a page from the previous round must discard its old view state");

  const isolated = context(local, storage(), "navigate", "projects.html", "file:///another-prototype/");
  isolated.BiddingDemoSession.localStorage.setItem("sample", "isolated");
  context(local, session, "reload");
  assert.equal(isolated.BiddingDemoSession.localStorage.getItem("sample"), "isolated");
  const reader = context(local, session), editor = context(local, session);
  reader.BiddingDemoSession.bindModel("concurrent", { value: "initial" });
  const edited = editor.BiddingDemoSession.bindModel("concurrent", { value: "initial" });
  edited.value = "updated in another page";
  editor.BiddingDemoSession.saveModel("concurrent", edited);
  reader.emit("pagehide");
  assert.equal(JSON.parse(editor.BiddingDemoSession.sessionStorage.getItem("model:concurrent")).value, "updated in another page");
  const denied = { getItem() { throw Error("denied"); }, setItem() { throw Error("denied"); }, removeItem() {} };
  const fallback = context(denied, storage());
  fallback.BiddingDemoSession.sessionStorage.setItem("key", "value");
  assert.equal(fallback.BiddingDemoSession.sessionStorage.getItem("key"), "value");
  const fileLocal = storage(), fileSession = storage(), fileDb = fileDatabase();
  let upload = context(fileLocal, fileSession, "navigate", "knowledge.html", "file:///files-prototype/", fileDb);
  upload.BiddingDemoSession.saveModel("uploaded", { file: new File(["retained upload"], "upload.txt") });
  const uploaded = JSON.parse(upload.BiddingDemoSession.sessionStorage.getItem("model:uploaded")).file;
  await new Promise(resolve => setImmediate(() => setImmediate(resolve)));
  upload = context(fileLocal, fileSession, "navigate", "knowledge-company.html", "file:///files-prototype/", fileDb);
  assert.equal(await (await upload.BiddingDemoSession.loadFile(uploaded)).text(), "retained upload");
  context(fileLocal, fileSession, "reload", "knowledge-company.html", "file:///files-prototype/", fileDb);
  await new Promise(resolve => setImmediate(() => setImmediate(resolve)));
  assert.equal(fileDb.values.size, 0);
  console.log("PASS: navigation linkage, full refresh reset, knowledge/people and file handles, versions/reviews/delivery/ledger, stale-page guards, history rejoin, namespace isolation and storage fallback.");
})().catch(error => { console.error(error); process.exitCode = 1; });
