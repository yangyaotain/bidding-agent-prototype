(function () {
  "use strict";

  // The owning task supplies the current index. Reopening a task paints earlier
  // entries immediately and never advances the business state on its own.
  const feeds = new WeakMap();
  function create(host, steps, compact = false) {
    feeds.get(host)?.dispose();
    host.innerHTML = '<div class="ai-feed' + (compact ? ' ai-feed-small' : '') + '">' +
      '<div class="ai-feed-scroll" tabindex="0" role="region" aria-label="AI 执行过程" aria-live="off"></div>' +
      '<button class="secondary-btn compact-btn ai-feed-latest" type="button" hidden>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16m-7-7 7 7 7-7"/></svg>回到最新</button></div>';
    const view = host.querySelector(".ai-feed-scroll");
    const button = host.querySelector(".ai-feed-latest");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let following = true, index = -1, active, note, timer, ended = false;
    let previousTop = 0, targetTop = 0;
    function follow(immediate = false) {
      if (!following || !view.clientHeight) return;
      const bottom = view.scrollHeight - view.clientHeight;
      if (bottom === targetTop && !immediate) return;
      targetTop = bottom;
      view.scrollTo({ top: bottom, behavior: reduced || immediate ? "instant" : "smooth" });
      previousTop = view.scrollTop;
    }
    view.addEventListener("scroll", function () {
      if (!view.clientHeight) return;
      // Intermediate frames of a smooth downward scroll are still following.
      if (view.scrollHeight - view.clientHeight - view.scrollTop <= 6) following = true;
      else if (view.scrollTop < previousTop) following = false;
      previousTop = view.scrollTop;
      button.hidden = following;
    });
    button.addEventListener("click", function () {
      following = true;
      button.hidden = true;
      follow(true);
      view.focus({ preventScroll: true });
    });
    const observer = new ResizeObserver(() => follow(true));
    observer.observe(view);
    function line(kind, text) {
      const node = document.createElement("div");
      node.className = "ai-feed-" + kind;
      node.textContent = text;
      view.appendChild(node);
      return node;
    }
    function settle(stopped) {
      clearInterval(timer);
      if (!active) return;
      if (note) note.textContent = steps[index][0];
      active.hidden = false;
      active.className = "ai-feed-action " + (stopped ? "is-stopped" : "is-done");
      active.textContent = steps[index][1];
      active.removeAttribute("aria-current");
    }
    function show(target, detail = "") {
      if (ended || target < index || target >= steps.length) return;
      const restoring = index < 0 && target > 0;
      while (index < target) {
        settle(false);
        const [description, action] = steps[++index];
        const stream = description && target === index && !reduced && !restoring;
        note = description ? line("note", stream ? "" : description) : null;
        active = line("action", action);
        active.setAttribute("aria-current", "step");
        if (stream) {
          const chars = Array.from(description);
          active.hidden = true;
          let position = 0;
          timer = setInterval(function () {
            position += Math.max(1, Math.ceil(chars.length / (compact ? 22 : 34)));
            note.textContent = chars.slice(0, position).join("");
            if (position >= chars.length) {
              active.hidden = false;
              clearInterval(timer);
            }
            follow();
          }, 32);
        }
        if (target === index) follow(restoring);
      }
      const text = steps[index][1] + (detail ? " · " + detail : "");
      if (active.textContent !== text) { active.textContent = text; follow(); }
    }
    function finish(summary, tone = "success") {
      if (ended) return;
      const stopped = tone === "stopped" || tone === "error";
      if (!stopped) show(steps.length - 1);
      settle(stopped);
      ended = true;
      if (summary) line("result is-" + tone, summary);
      follow();
    }
    function dispose() {
      ended = true;
      clearInterval(timer);
      observer.disconnect();
    }
    const api = { show, finish, dispose, get following() { return following; } };
    feeds.set(host, api);
    return api;
  }

  // Short import tasks use one cancelable schedule for both UI and completion.
  function brief(host, steps, complete) {
    const feed = create(host, steps, true);
    let index = 0, timer;
    function tick() {
      if (index < steps.length) {
        feed.show(index++);
        timer = setTimeout(tick, 1200);
      } else {
        feed.dispose();
        complete();
      }
    }
    tick();
    return function () { clearTimeout(timer); feed.dispose(); };
  }
  window.BiddingAiProcess = { create, brief };
})();
