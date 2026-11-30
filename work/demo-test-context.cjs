const fs = require("fs");
const vm = require("vm");

function prepare(win, root = "file:///prototype/") {
  win.URL = URL;
  win.document = win.document || {
    currentScript: { src: new URL("assets/js/prototype-session.js", root).href },
    visibilityState: "visible",
    addEventListener() {}
  };
  win.addEventListener = win.addEventListener || function () {};
  win.location.replace = win.location.replace || function () {};
  vm.runInContext(fs.readFileSync("assets/js/prototype-session.js", "utf8"), win, { filename: "prototype-session.js" });
  return win;
}

module.exports = { prepare };
