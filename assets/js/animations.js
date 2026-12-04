/* Step-through animations. Usage in Markdown: <div class="anim" data-anim="NAME"></div> */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";

  function svg(tag, attrs, text) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  var ANIMS = window.ANIM_DEFS = window.ANIM_DEFS || {};

  /* ---------- Stream laziness ---------- */
  ANIMS["stream-lazy"] = {
    viewBox: "0 0 640 250",
    toggle: "Remove findFirst() (no terminal operation)",
    log: true,
    boxes: [
      { id: "src", x: 10, y: 30, w: 120, h: 200, title: "Source", sub: "\"a\", \"bb\", \"ccc\"" },
      { id: "filter", x: 165, y: 90, w: 140, h: 80, title: "filter", sub: "length > 1" },
      { id: "map", x: 330, y: 90, w: 140, h: 80, title: "map", sub: "toUpperCase" },
      { id: "first", x: 495, y: 90, w: 135, h: 80, title: "findFirst", sub: "terminal" }
    ],
    tokens: [{ id: "a", label: "a" }, { id: "bb", label: "bb" }, { id: "ccc", label: "ccc" }],
    steps: function (noTerminal) {
      var home = { a: { x: 70, y: 75 }, bb: { x: 70, y: 120 }, ccc: { x: 70, y: 165 } };
      if (noTerminal) {
        return [
          { tokens: home, boxes: { first: { state: "gone", sub: "(removed)" } }, log: [],
            caption: "Same pipeline, but no terminal operation at the end. Predict: what prints when you click Next?" },
          { tokens: home, boxes: { first: { state: "gone", sub: "(removed)" } }, log: [],
            caption: "Nothing. filter and map only describe the work. Without a terminal operation, nobody ever asks for an element, so no lambda runs and nothing prints." }
        ];
      }
      var inF = { x: 235, y: 130 }, inM = { x: 400, y: 130 }, inT = { x: 562, y: 130 };
      return [
        { tokens: home, log: [],
          caption: "The pipeline is built, but nothing has run yet. Predict: will filter process all three strings before map starts?" },
        { tokens: { a: inF, bb: home.bb, ccc: home.ccc }, boxes: { filter: { state: "hl" }, first: { state: "hl" } }, log: ["filter a"],
          caption: "findFirst asks for ONE element. \"a\" is pulled from the source into filter." },
        { tokens: { a: { x: 235, y: 210, state: "bad" }, bb: home.bb, ccc: home.ccc }, boxes: { filter: { state: "bad" } }, log: ["filter a"],
          caption: "\"a\" has length 1, so filter drops it. map never sees it." },
        { tokens: { a: { x: 235, y: 210, state: "bad" }, bb: inF, ccc: home.ccc }, boxes: { filter: { state: "hl" } }, log: ["filter a", "filter bb"],
          caption: "findFirst still has no answer, so the next element, \"bb\", is pulled into filter." },
        { tokens: { a: { x: 235, y: 210, state: "bad" }, bb: inM, ccc: home.ccc }, boxes: { map: { state: "hl" } }, log: ["filter a", "filter bb", "map bb"],
          caption: "\"bb\" passes and goes straight into map, before \"ccc\" has even been looked at. Elements travel one at a time through ALL stages." },
        { tokens: { a: { x: 235, y: 210, state: "bad" }, bb: { x: inT.x, y: inT.y, label: "BB", state: "ok" }, ccc: { x: 70, y: 165, state: "dim" } },
          boxes: { first: { state: "ok", sub: "Optional[BB]" }, src: { sub: "\"ccc\" never pulled" } }, log: ["filter a", "filter bb", "map bb"],
          caption: "findFirst has its answer and stops pulling. \"ccc\" is never touched: that's short-circuiting, and it's why streams can even work on infinite sources." }
      ];
    }
  };

  /* ---------- Proxy self-invocation ---------- */
  ANIMS["proxy-bypass"] = {
    viewBox: "0 0 640 260",
    toggle: "Fix: move generate() into a separate ReportGenerator bean",
    log: false,
    boxes: [
      { id: "ctl", x: 5, y: 95, w: 100, h: 70, title: "Controller", sub: "" },
      { id: "p1", x: 125, y: 40, w: 105, h: 180, title: "Proxy", sub: "" },
      { id: "t1", x: 240, y: 40, w: 165, h: 180, title: "ReportService", sub: "your object" },
      { id: "p2", x: 420, y: 40, w: 95, h: 180, title: "Proxy", sub: "" },
      { id: "t2", x: 525, y: 40, w: 112, h: 180, title: "Generator", sub: "your object" }
    ],
    tokens: [{ id: "call", label: "generateAll()" }],
    steps: function (fixed) {
      var ctl = { x: 55, y: 145 }, p1 = { x: 177, y: 130 }, t1 = { x: 322, y: 110 }, t1b = { x: 322, y: 160 },
          p2 = { x: 467, y: 130 }, t2 = { x: 581, y: 130 };
      var gen = { p2: { state: "gone", sub: "not used" }, t2: { state: "gone", sub: "not used" } };
      function m(a, b) { var o = {}; for (var k in a) o[k] = a[k]; for (var j in b) o[j] = b[j]; return o; }
      if (!fixed) {
        return [
          { tokens: { call: ctl }, boxes: gen,
            caption: "The controller calls reportService.generateAll(). What it holds is the PROXY, not your object. Predict: will generate(id) get its own new transaction?" },
          { tokens: { call: p1 }, boxes: m(gen, { p1: { state: "hl", sub: "pass through" } }),
            caption: "The call arrives at the proxy. generateAll() has no @Transactional, so the proxy just passes it on." },
          { tokens: { call: t1 }, boxes: m(gen, { t1: { state: "hl", sub: "generateAll()" } }),
            caption: "Your real object runs generateAll()." },
          { tokens: { call: { x: t1b.x, y: t1b.y, label: "this.generate(1)", state: "bad" } },
            boxes: m(gen, { t1: { state: "bad", sub: "generate(1)" }, p1: { state: "bad", sub: "never asked" } }),
            caption: "generate(1) is called on `this`, which is the real object. The call never leaves the object, so it never passes the proxy, and @Transactional(REQUIRES_NEW) is ignored." },
          { tokens: { call: { x: ctl.x, y: ctl.y, label: "done", state: "bad" } }, boxes: m(gen, { p1: { sub: "no new tx" } }),
            caption: "Every report ran without its own transaction. No error, no warning: that's why this bug is so common. Turn on the fix above and step through again." }
        ];
      }
      return [
        { tokens: { call: ctl },
          caption: "Fixed version: generate() now lives in a separate ReportGenerator bean, injected into ReportService. Watch the path change." },
        { tokens: { call: p1 }, boxes: { p1: { state: "hl", sub: "pass through" } },
          caption: "As before, the call passes through ReportService's proxy." },
        { tokens: { call: t1 }, boxes: { t1: { state: "hl", sub: "generateAll()" } },
          caption: "Your object runs generateAll() and calls generator.generate(1), on another bean." },
        { tokens: { call: { x: p2.x, y: p2.y, label: "generate(1)" } }, boxes: { p2: { state: "ok", sub: "BEGIN new tx" } },
          caption: "This call goes to the other bean, so it passes through that bean's proxy, which starts a brand-new transaction (REQUIRES_NEW)." },
        { tokens: { call: { x: t2.x, y: t2.y, label: "generate(1)" } }, boxes: { p2: { state: "ok", sub: "tx open" }, t2: { state: "hl", sub: "saving report" } },
          caption: "The report is generated inside its own transaction." },
        { tokens: { call: { x: p2.x, y: p2.y, label: "return" } }, boxes: { p2: { state: "ok", sub: "COMMIT" } },
          caption: "On the way back out, the proxy commits. If report 2 fails later, report 1 is already safely saved." },
        { tokens: { call: { x: ctl.x, y: ctl.y, label: "done", state: "ok" } }, boxes: { p2: { state: "ok", sub: "1 tx per report" } },
          caption: "Each report now commits independently. The only change was making the call cross a proxy." }
      ];
    }
  };

  /* ---------- Engine ---------- */
  function build(host, def) {
    host.innerHTML = "";
    host.classList.add("anim-ready");

    var bar = document.createElement("div");
    bar.className = "anim-bar";
    var tlabel = document.createElement("label");
    var tbox = document.createElement("input");
    tbox.type = "checkbox";
    tlabel.appendChild(tbox);
    tlabel.appendChild(document.createTextNode(" " + (def.toggle || "")));
    if (!def.toggle) tlabel.style.visibility = "hidden";
    var spacer = document.createElement("span");
    spacer.style.flex = "1";
    var back = document.createElement("button");
    back.type = "button"; back.className = "md-button"; back.textContent = "← Back";
    var next = document.createElement("button");
    next.type = "button"; next.className = "md-button md-button--primary"; next.textContent = "Next →";
    bar.appendChild(tlabel); bar.appendChild(spacer); bar.appendChild(back); bar.appendChild(next);
    host.appendChild(bar);

    var s = svg("svg", { viewBox: def.viewBox, role: "img", "aria-label": "Step-through animation" });
    s.classList.add("anim-svg");
    var boxEls = {};
    def.boxes.forEach(function (b) {
      var g = svg("g", { "class": "anim-box" });
      g.appendChild(svg("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 8 }));
      g.appendChild(svg("text", { x: b.x + b.w / 2, y: b.y + 22, "class": "anim-title", "text-anchor": "middle" }, b.title));
      var sub = svg("text", { x: b.x + b.w / 2, y: b.y + b.h - 12, "class": "anim-sub", "text-anchor": "middle" }, b.sub);
      g.appendChild(sub);
      s.appendChild(g);
      boxEls[b.id] = { g: g, sub: sub, def: b };
    });
    var tokEls = {};
    def.tokens.forEach(function (t) {
      var g = svg("g", { "class": "anim-token" });
      var r = svg("rect", { x: -48, y: -15, width: 96, height: 30, rx: 15 });
      var tx = svg("text", { x: 0, y: 5, "text-anchor": "middle" }, t.label);
      g.appendChild(r); g.appendChild(tx);
      s.appendChild(g);
      tokEls[t.id] = { g: g, r: r, text: tx, def: t };
    });
    host.appendChild(s);

    var logEl = null;
    if (def.log) {
      logEl = document.createElement("pre");
      logEl.className = "anim-log";
      host.appendChild(logEl);
    }
    var cap = document.createElement("p");
    cap.className = "anim-caption";
    cap.setAttribute("aria-live", "polite");
    host.appendChild(cap);
    var counter = document.createElement("p");
    counter.className = "anim-counter";
    host.appendChild(counter);

    var step = 0;
    function render() {
      var steps = def.steps(tbox.checked);
      if (step >= steps.length) step = steps.length - 1;
      var st = steps[step];
      def.boxes.forEach(function (b) {
        var e = boxEls[b.id], o = (st.boxes || {})[b.id] || {};
        e.g.setAttribute("class", "anim-box" + (o.state ? " is-" + o.state : ""));
        e.sub.textContent = o.sub !== undefined ? o.sub : b.sub;
      });
      def.tokens.forEach(function (t) {
        var e = tokEls[t.id], o = (st.tokens || {})[t.id];
        if (!o) { e.g.style.opacity = 0; return; }
        var appearing = e.g.style.opacity !== "1";
        if (appearing) e.g.style.transition = "none";
        e.g.style.transform = "translate(" + o.x + "px," + o.y + "px)";
        if (appearing) { void e.g.getBoundingClientRect(); e.g.style.transition = ""; }
        e.g.style.opacity = 1;
        e.g.setAttribute("class", "anim-token" + (o.state ? " is-" + o.state : ""));
        var label = o.label || t.label;
        e.text.textContent = label;
        var w = Math.max(56, label.length * 7.6 + 20);
        e.r.setAttribute("x", -w / 2); e.r.setAttribute("width", w);
      });
      if (logEl) {
        logEl.textContent = "Console output:\n" + ((st.log && st.log.length) ? st.log.join("\n") : "(nothing yet)");
      }
      cap.textContent = st.caption;
      counter.textContent = "Step " + (step + 1) + " of " + steps.length;
      back.disabled = step === 0;
      next.textContent = step === steps.length - 1 ? "Restart ↺" : "Next →";
    }
    function counted() { host.dispatchEvent(new CustomEvent("anim-step", { bubbles: true, detail: { anim: host.dataset.anim } })); }
    next.addEventListener("click", function () {
      counted();
      var n = def.steps(tbox.checked).length;
      step = step >= n - 1 ? 0 : step + 1;
      render();
    });
    back.addEventListener("click", function () { counted(); if (step > 0) step--; render(); });
    tbox.addEventListener("change", function () { step = 0; render(); });
    render();
  }

  function init() {
    var nodes = document.querySelectorAll(".anim[data-anim]:not(.anim-ready)");
    for (var i = 0; i < nodes.length; i++) {
      var def = ANIMS[nodes[i].getAttribute("data-anim")];
      if (def) build(nodes[i], def);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
