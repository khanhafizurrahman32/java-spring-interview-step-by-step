/* Animation definitions for format C. Each one is drawn by the engine in animations.js.
   Shape: { viewBox, toggle?, log?, boxes:[{id,x,y,w,h,title,sub}], tokens:[{id,label}],
            steps(toggled) -> [{ tokens:{id:{x,y,label?,state?}}, boxes:{id:{state?,sub?}}, log?:[], caption }] }
   Token or box states: hl (highlight), ok, bad, dim (tokens), gone (boxes). */
(function () {
  "use strict";
  var A = window.ANIM_DEFS = window.ANIM_DEFS || {};
  function P(x, y, label, state) { return { x: x, y: y, label: label, state: state }; }
  function row(n, x0, w, gap, y, h, titles, subs) {
    var out = [];
    for (var i = 0; i < n; i++) out.push({ id: "b" + i, x: x0 + i * (w + gap), y: y, w: w, h: h, title: titles[i], sub: subs ? subs[i] : "" });
    return out;
  }
  function cx(i, x0, w, gap) { return x0 + i * (w + gap) + w / 2; }

  /* ---------- Core traps: equals without hashCode ---------- */
  A["hashmap-key"] = {
    viewBox: "0 0 640 250", toggle: "Override hashCode() (based on the id)",
    boxes: row(6, 10, 95, 9, 120, 100, ["bucket 0", "bucket 1", "bucket 2", "bucket 3", "bucket 4", "bucket 5"]),
    tokens: [{ id: "k1", label: "Key A #1" }, { id: "k2", label: "Key A #2" }],
    steps: function (fix) {
      var b = function (i) { return cx(i, 10, 95, 9); };
      var s1 = fix ? 1 : 2, s2 = fix ? 1 : 5;
      return [
        { caption: "A HashMap with 6 buckets (16 in reality). Next line: m.put(new Key(\"A\"), \"found\")." },
        { tokens: { k1: P(320, 50) },
          caption: fix ? "put() creates Key #1 and calls hashCode(). Yours is based on the id \"A\", so it gives the same number for ANY Key(\"A\") → bucket 1."
                       : "put() creates Key #1 and calls hashCode(). Not overridden, so Object.hashCode() returns a number tied to THIS object only → bucket 2." },
        { tokens: { k1: P(b(s1), 168) }, boxes: (function () { var o = {}; o["b" + s1] = { state: "hl", sub: "Key #1 stored" }; return o; })(),
          caption: "The entry is stored in bucket " + s1 + "." },
        { tokens: { k1: P(b(s1), 168), k2: P(320, 50) },
          caption: "m.get(new Key(\"A\")) creates a brand-new Key #2. Predict: which bucket will it look in?" },
        { tokens: { k1: P(b(s1), 168), k2: P(b(s2), 90, "Key A #2", fix ? "ok" : "bad") },
          boxes: (function () { var o = {}; o["b" + s2] = fix ? { state: "ok", sub: "equals() → true" } : { state: "bad", sub: "empty" }; return o; })(),
          caption: fix ? "Same id → same hash → same bucket 1. Inside it, equals(Key #1) is true, so get() returns \"found\"."
                       : "Different object → different identity hash → bucket 5. It's empty, so equals() never even runs, and get() returns null." }
      ];
    }
  };

  /* ---------- Collections: resize splits buckets ---------- */
  A["hashmap-resize"] = {
    viewBox: "0 0 640 240",
    boxes: row(8, 6, 72, 7, 90, 130, ["0", "1", "2", "3", "4", "5", "6", "7"]),
    tokens: [{ id: "k1", label: "K1 001" }, { id: "k5", label: "K5 101" }, { id: "k2", label: "K2 010" }, { id: "k6", label: "K6 110" }],
    steps: function () {
      var b = function (i) { return cx(i, 6, 72, 7); };
      var hidden = { b4: { state: "gone", sub: "" }, b5: { state: "gone", sub: "" }, b6: { state: "gone", sub: "" }, b7: { state: "gone", sub: "" } };
      var before = { k1: P(b(1), 140), k5: P(b(1), 180), k2: P(b(2), 140), k6: P(b(2), 180) };
      return [
        { tokens: before, boxes: hidden,
          caption: "Capacity 4 (16 in reality). index = hash & 3, so only the last 2 bits count. K1 (…001) and K5 (…101) share bucket 1; K2 and K6 share bucket 2." },
        { tokens: before,
          caption: "Size passes capacity × 0.75, so the table doubles to 8 buckets. Predict: where do K1, K5, K2 and K6 go now?" },
        { tokens: { k1: P(b(1), 140, "K1 001", "ok"), k5: P(b(5), 140, "K5 101", "hl"), k2: P(b(2), 140, "K2 010", "ok"), k6: P(b(6), 140, "K6 110", "hl") },
          boxes: { b5: { state: "hl", sub: "1 + 4" }, b6: { state: "hl", sub: "2 + 4" } },
          caption: "index = hash & 7 now looks at 3 bits. The one new bit (value 4) decides: 0 → stay at i (K1, K2); 1 → move to i + 4 (K5 → 5, K6 → 6)." },
        { tokens: { k1: P(b(1), 140), k5: P(b(5), 140), k2: P(b(2), 140), k6: P(b(6), 140) },
          caption: "No full rehash: every bucket simply splits in two. Chains get shorter, so lookups stay O(1). That's why capacity is always a power of two." }
      ];
    }
  };

  /* ---------- Transactions: rollback-only ---------- */
  A["rollback-only"] = {
    viewBox: "0 0 640 270", toggle: "inner.save() uses REQUIRES_NEW",
    boxes: [
      { id: "op", x: 5, y: 20, w: 120, h: 150, title: "outer proxy", sub: "" },
      { id: "o", x: 135, y: 20, w: 165, h: 150, title: "outer()", sub: "" },
      { id: "ip", x: 315, y: 20, w: 140, h: 150, title: "inner proxy", sub: "" },
      { id: "i", x: 465, y: 20, w: 170, h: 150, title: "inner.save()", sub: "" },
      { id: "tx", x: 5, y: 190, w: 630, h: 65, title: "Database transaction", sub: "" }
    ],
    tokens: [{ id: "c", label: "call" }],
    steps: function (rn) {
      var op = 65, o = 217, ip = 385, i = 550, y = 95;
      return [
        { tokens: { c: P(op, y, "outer()") }, boxes: { op: { state: "hl", sub: "BEGIN tx #1" }, tx: { state: "hl", sub: "tx #1 active" } },
          caption: "outer() is called through its proxy, which starts transaction #1." },
        { tokens: { c: P(o, y, "inner.save()") }, boxes: { tx: { sub: "tx #1 active" } },
          caption: "outer() calls inner.save(), a method on ANOTHER bean, so the call goes through inner's proxy." },
        { tokens: { c: P(ip, y, "save()") },
          boxes: rn ? { ip: { state: "ok", sub: "suspend #1, BEGIN #2" }, tx: { state: "hl", sub: "#1 suspended · #2 active" } }
                    : { ip: { state: "hl", sub: "REQUIRED: join #1" }, tx: { state: "hl", sub: "still just tx #1" } },
          caption: rn ? "REQUIRES_NEW: the proxy parks transaction #1 and starts an independent transaction #2."
                      : "REQUIRED: a transaction is already running, so inner JOINS it. There is only ONE transaction. Predict what happens if save() throws…" },
        { tokens: { c: P(i, y, "throws!", "bad") }, boxes: { i: { state: "bad", sub: "RuntimeException" }, tx: { sub: rn ? "#1 suspended · #2 active" : "tx #1" } },
          caption: "save() throws a RuntimeException." },
        { tokens: { c: P(ip, y, "exception", "bad") },
          boxes: rn ? { ip: { state: "ok", sub: "ROLLBACK #2" }, tx: { state: "ok", sub: "#2 rolled back · #1 resumed" } }
                    : { ip: { state: "bad", sub: "mark rollback-only" }, tx: { state: "bad", sub: "tx #1: ROLLBACK-ONLY (poisoned)" } },
          caption: rn ? "inner's proxy rolls back its own transaction #2. Transaction #1 is resumed, untouched."
                      : "inner's proxy didn't start the transaction, so it can't roll it back alone. It marks the shared transaction rollback-only." },
        { tokens: { c: P(o, y, "catch → ignore") }, boxes: { o: { state: "hl", sub: "returns normally" }, tx: rn ? { state: "ok", sub: "#1 active" } : { state: "bad", sub: "tx #1: ROLLBACK-ONLY" } },
          caption: "outer() catches the exception and returns normally." + (rn ? "" : " The rollback-only mark is still there.") },
        { tokens: { c: P(op, y, rn ? "COMMIT" : "commit?", rn ? "ok" : "bad") },
          boxes: rn ? { op: { state: "ok", sub: "COMMIT #1" }, tx: { state: "ok", sub: "#1 committed" } }
                    : { op: { state: "bad", sub: "UnexpectedRollback" }, tx: { state: "bad", sub: "everything ROLLED BACK" } },
          caption: rn ? "outer's work commits. Only inner's own work was undone."
                      : "outer's proxy tries to commit, finds the mark, rolls back EVERYTHING and throws UnexpectedRollbackException. Turn on REQUIRES_NEW to compare." }
      ];
    }
  };

  /* ---------- Modern Java: sealed switch ---------- */
  A["sealed-switch"] = {
    viewBox: "0 0 640 265", toggle: "Add a default branch",
    boxes: [
      { id: "in", x: 5, y: 95, w: 125, h: 80, title: "switch (p)", sub: "" },
      { id: "card", x: 170, y: 10, w: 180, h: 55, title: "case Card", sub: "" },
      { id: "cash", x: 170, y: 75, w: 180, h: 55, title: "case Cash", sub: "" },
      { id: "vou", x: 170, y: 140, w: 180, h: 55, title: "case Voucher", sub: "" },
      { id: "def", x: 170, y: 205, w: 180, h: 55, title: "default", sub: "" },
      { id: "comp", x: 390, y: 95, w: 245, h: 80, title: "Compiler", sub: "" }
    ],
    tokens: [{ id: "v", label: "Card" }],
    steps: function (dflt) {
      var base = { vou: { state: "gone", sub: "" }, def: dflt ? { sub: "anything else" } : { state: "gone", sub: "" } };
      function m(o) { var r = {}; for (var k in base) r[k] = base[k]; for (var j in o) r[j] = o[j]; return r; }
      return [
        { tokens: { v: P(67, 150, "Card") }, boxes: m({ comp: { state: "ok", sub: dflt ? "compiles" : "compiles: exhaustive" } }),
          caption: "Payment is sealed: permits Card, Cash. " + (dflt ? "This switch also has a default branch." : "No default: the compiler knows these two are ALL the cases.") },
        { tokens: { v: P(260, 37, "Card", "ok") }, boxes: m({ card: { state: "ok" } }),
          caption: "A Card value matches case Card." },
        { tokens: { v: P(67, 150, "Voucher", "hl") }, boxes: m({ vou: { state: "gone", sub: "missing" } }),
          caption: "Someone adds record Voucher to the permits list but doesn't touch this switch. Predict: what happens?" },
        dflt
          ? { tokens: { v: P(67, 150, "Voucher", "bad") }, boxes: m({ def: { state: "bad", sub: "← Voucher lands here" }, comp: { state: "bad", sub: "compiles: bug ships" } }),
              caption: "With default, it still compiles and Voucher silently falls into default. The bug reaches production. That's why you avoid default on sealed types." }
          : { tokens: { v: P(67, 150, "Voucher", "bad") }, boxes: m({ comp: { state: "bad", sub: "ERROR: not exhaustive" } }),
              caption: "Without default, the switch no longer compiles until it handles Voucher. The compiler found every place you must update. Turn on default to compare." }
      ];
    }
  };

  /* ---------- Concurrency: lost update ---------- */
  A["race"] = {
    viewBox: "0 0 640 230", toggle: "Use AtomicInteger (compare-and-swap)",
    log: true,
    boxes: [
      { id: "a", x: 10, y: 20, w: 180, h: 190, title: "Thread A", sub: "" },
      { id: "mem", x: 230, y: 60, w: 180, h: 110, title: "counter", sub: "5" },
      { id: "b", x: 450, y: 20, w: 180, h: 190, title: "Thread B", sub: "" }
    ],
    tokens: [{ id: "ta", label: "A" }, { id: "tb", label: "B" }],
    steps: function (cas) {
      var A0 = 100, B0 = 540, M = 320;
      if (!cas) return [
        { boxes: { mem: { sub: "5" } }, log: [],
          caption: "Both threads run counter++ once. That's three steps: read, add 1, write. Predict: after both, is counter 7?" },
        { tokens: { ta: P(A0, 115, "read 5") }, boxes: { a: { state: "hl", sub: "local = 5" }, mem: { sub: "5" } }, log: ["A: read 5"],
          caption: "Thread A reads 5." },
        { tokens: { ta: P(A0, 115, "read 5"), tb: P(B0, 115, "read 5") }, boxes: { b: { state: "hl", sub: "local = 5" }, a: { sub: "local = 5" }, mem: { sub: "5" } }, log: ["A: read 5", "B: read 5"],
          caption: "Before A writes, Thread B also reads 5." },
        { tokens: { ta: P(M, 112, "write 6"), tb: P(B0, 115, "read 5") }, boxes: { a: { sub: "5 + 1 = 6" }, b: { sub: "local = 5" }, mem: { state: "hl", sub: "6" } }, log: ["A: read 5", "B: read 5", "A: write 6"],
          caption: "A adds 1 and writes 6." },
        { tokens: { ta: P(A0, 115, "done"), tb: P(M, 112, "write 6", "bad") }, boxes: { b: { sub: "5 + 1 = 6" }, mem: { state: "bad", sub: "6 ✗ (should be 7)" } }, log: ["A: read 5", "B: read 5", "A: write 6", "B: write 6"],
          caption: "B also computes 5 + 1 and writes 6. Two increments, but counter only went from 5 to 6: one update was lost. volatile can't stop B slipping in between A's steps." }
      ];
      return [
        { boxes: { mem: { sub: "5" } }, log: [],
          caption: "Now counter is an AtomicInteger. incrementAndGet() uses compare-and-swap: \"set 6 only if it's still 5\"." },
        { tokens: { ta: P(A0, 115, "read 5"), tb: P(B0, 115, "read 5") }, boxes: { a: { sub: "expect 5" }, b: { sub: "expect 5" }, mem: { sub: "5" } }, log: ["A: read 5", "B: read 5"],
          caption: "Both threads read 5, exactly as before." },
        { tokens: { ta: P(M, 112, "CAS 5→6", "ok"), tb: P(B0, 115, "read 5") }, boxes: { mem: { state: "ok", sub: "6" } }, log: ["A: read 5", "B: read 5", "A: CAS(5→6) ✓"],
          caption: "A's CAS succeeds: counter was still 5, so it becomes 6." },
        { tokens: { ta: P(A0, 115, "done"), tb: P(M, 112, "CAS 5→6", "bad") }, boxes: { b: { state: "bad", sub: "expected 5, found 6" }, mem: { sub: "6" } }, log: ["A: read 5", "B: read 5", "A: CAS(5→6) ✓", "B: CAS(5→6) ✗ retry"],
          caption: "B's CAS fails: counter is no longer 5. Nothing is overwritten; B just retries." },
        { tokens: { ta: P(A0, 115, "done"), tb: P(M, 112, "CAS 6→7", "ok") }, boxes: { b: { state: "ok", sub: "re-read 6" }, mem: { state: "ok", sub: "7 ✓" } }, log: ["A: read 5", "B: read 5", "A: CAS(5→6) ✓", "B: CAS(5→6) ✗ retry", "B: read 6", "B: CAS(6→7) ✓"],
          caption: "B re-reads 6 and its CAS succeeds: 7. No locks, no lost updates." }
      ];
    }
  };

  /* ---------- JVM memory: stack vs heap ---------- */
  A["stack-heap"] = {
    viewBox: "0 0 640 250", toggle: "handle() returns u to main()",
    boxes: [
      { id: "st", x: 10, y: 15, w: 250, h: 225, title: "Stack (this thread)", sub: "" },
      { id: "hp", x: 300, y: 15, w: 330, h: 225, title: "Heap (shared)", sub: "" }
    ],
    tokens: [{ id: "main", label: "main() frame" }, { id: "h", label: "handle() frame" }, { id: "count", label: "count = 3" }, { id: "u", label: "u ●→" }, { id: "obj", label: "User{Ana}" }],
    steps: function (ret) {
      var S = 135;
      return [
        { tokens: { main: P(S, 205) }, caption: "main() is running; its frame sits at the bottom of this thread's stack." },
        { tokens: { main: P(S, 205), h: P(S, 165) }, boxes: { st: { state: "hl" } }, caption: "main() calls handle(): a new frame is pushed on top." },
        { tokens: { main: P(S, 205), h: P(S, 165), count: P(S, 125) }, caption: "int count = 3: the number itself lives inside handle's frame." },
        { tokens: { main: P(S, 205), h: P(S, 165), count: P(S, 125), u: P(S, 85), obj: P(465, 125, "User{Ana}", "ok") }, boxes: { hp: { state: "hl" } },
          caption: "new User(\"Ana\"): the object is created on the heap. The frame holds only u, a reference (an arrow) to it." },
        ret
          ? { tokens: { main: P(S, 205, "main: user ●→"), obj: P(465, 125, "User{Ana}", "ok") }, boxes: { st: { sub: "handle() frame popped" } },
              caption: "handle() returns u to main(). Its frame is popped: count and the local u vanish, but main now holds a reference to the User." }
          : { tokens: { main: P(S, 205), obj: P(465, 125, "User{Ana}", "dim") }, boxes: { st: { sub: "handle() frame popped" } },
              caption: "handle() returns: its whole frame is popped at once. count and u are gone instantly, no GC needed. Nothing references the User any more…" },
        ret
          ? { tokens: { main: P(S, 205, "main: user ●→"), obj: P(465, 125, "User{Ana}", "ok") }, boxes: { hp: { state: "ok", sub: "still reachable → kept" } },
              caption: "…so it survives every GC as long as main's reference exists." }
          : { tokens: { main: P(S, 205) }, boxes: { hp: { state: "ok", sub: "reclaimed by the GC" } },
              caption: "…so the garbage collector reclaims it later. Stack memory is free to clean up; heap memory needs the GC." }
      ];
    }
  };

  /* ---------- GC: generations ---------- */
  A["generations"] = {
    viewBox: "0 0 640 240",
    boxes: [
      { id: "eden", x: 10, y: 15, w: 200, h: 215, title: "Eden", sub: "" },
      { id: "s0", x: 225, y: 15, w: 110, h: 100, title: "Survivor 0", sub: "" },
      { id: "s1", x: 225, y: 130, w: 110, h: 100, title: "Survivor 1", sub: "" },
      { id: "old", x: 350, y: 15, w: 280, h: 215, title: "Old generation", sub: "" }
    ],
    tokens: [{ id: "t1", label: "temp" }, { id: "t2", label: "temp" }, { id: "t3", label: "temp" }, { id: "c", label: "cache" }],
    steps: function () {
      var E = 110;
      return [
        { tokens: { t1: P(E, 60), t2: P(E, 100), t3: P(E, 140), c: P(E, 180, "cache", "ok") }, boxes: { eden: { state: "hl" } },
          caption: "Every new object is born in Eden: three temporary objects from a request, and one cache entry." },
        { tokens: { t1: P(E, 60, "dead", "dim"), t2: P(E, 100, "dead", "dim"), t3: P(E, 140, "dead", "dim"), c: P(E, 180, "cache", "ok") },
          caption: "The request finishes. The temps become unreachable; the cache is still referenced. Predict: what does a minor GC copy?" },
        { tokens: { c: P(280, 75, "cache · 1", "ok") }, boxes: { eden: { state: "ok", sub: "wiped in one go" }, s0: { state: "hl" } },
          caption: "Minor GC: only the survivor is copied (to Survivor 0, age 1), then Eden is wiped. The cost depends on survivors, not on garbage." },
        { tokens: { t1: P(E, 60), t2: P(E, 100), t3: P(E, 140), c: P(280, 75, "cache · 1", "ok") }, boxes: { eden: { state: "hl" } },
          caption: "New requests fill Eden with fresh temps." },
        { tokens: { c: P(280, 190, "cache · 2", "ok") }, boxes: { eden: { state: "ok", sub: "wiped again" }, s1: { state: "hl" } },
          caption: "Next minor GC: the temps are dropped, and the cache is copied Survivor 0 → Survivor 1 (age 2)." },
        { tokens: { c: P(490, 120, "cache (old)", "ok") }, boxes: { old: { state: "hl", sub: "collected rarely" } },
          caption: "After surviving enough GCs (up to 15), it's promoted to the old generation, which is collected far less often." }
      ];
    }
  };

  /* ---------- JIT: tiered compilation ---------- */
  A["tiered"] = {
    viewBox: "0 0 640 220", toggle: "A Square shows up later",
    boxes: row(3, 10, 195, 22, 50, 130, ["Interpreter", "C1 compiler", "C2 compiler"], ["", "", ""]),
    tokens: [{ id: "m", label: "shape.area()" }],
    steps: function (sq) {
      var x = function (i) { return cx(i, 10, 195, 22); }, y = 110;
      var s = [
        { tokens: { m: P(x(0), y) }, boxes: { b0: { state: "hl", sub: "slow · calls: 0" } },
          caption: "Every method starts in the interpreter: bytecode executed one instruction at a time. The JVM counts calls." },
        { tokens: { m: P(x(1), y) }, boxes: { b0: { sub: "calls: 2,000" }, b1: { state: "hl", sub: "quick compile + profile" } },
          caption: "Warm: C1 compiles it quickly and records a profile: which classes show up here? So far, only Circle." },
        { tokens: { m: P(x(2), y, "Circle.area()", "ok") }, boxes: { b2: { state: "ok", sub: "inlined for Circle" } },
          caption: "Hot (10,000+ calls): C2 recompiles aggressively, betting that the shape is always a Circle, and inlines Circle.area()." }
      ];
      if (!sq) s.push({ tokens: { m: P(x(2), y, "Circle.area()", "ok") }, boxes: { b2: { state: "ok", sub: "fast machine code" } },
        caption: "From now on it runs as optimised machine code. That's why services get faster after warm-up." });
      else s.push(
        { tokens: { m: P(x(2), y, "Square!", "bad") }, boxes: { b2: { state: "bad", sub: "assumption broken" } },
          caption: "A Square arrives. The guard fails, and the compiled code is thrown away: deoptimisation." },
        { tokens: { m: P(x(0), y, "shape.area()") }, boxes: { b0: { state: "hl", sub: "new profile" }, b2: { sub: "discarded" } },
          caption: "Back to the interpreter, gathering a new profile (Circle and Square)…" },
        { tokens: { m: P(x(2), y, "Circle | Square", "ok") }, boxes: { b2: { state: "ok", sub: "two-type version" } },
          caption: "…and recompiled for both types. It's a temporary slowdown that only shows up in latency graphs." });
      return s;
    }
  };

  /* ---------- IoC: bean lifecycle ---------- */
  A["lifecycle"] = {
    viewBox: "0 0 640 210", toggle: "The bean has @Transactional methods",
    boxes: row(5, 5, 118, 8, 50, 120, ["new()", "inject", "@PostConstruct", "post-process", "ready"]),
    tokens: [{ id: "bn", label: "bean" }],
    steps: function (tx) {
      var x = function (i) { return cx(i, 5, 118, 8); }, y = 110;
      return [
        { tokens: { bn: P(x(0), y) }, boxes: { b0: { state: "hl", sub: "constructor" } }, caption: "Spring calls the constructor (and injects constructor arguments)." },
        { tokens: { bn: P(x(1), y) }, boxes: { b1: { state: "hl", sub: "fields, setters" } }, caption: "Field and setter dependencies are injected." },
        { tokens: { bn: P(x(2), y) }, boxes: { b2: { state: tx ? "bad" : "hl", sub: tx ? "no proxy yet!" : "init code" } },
          caption: "@PostConstruct runs on the raw object." + (tx ? " The proxy doesn't exist yet, so @Transactional here does NOTHING." : "") },
        { tokens: { bn: P(x(3), y, tx ? "proxy(bean)" : "bean", tx ? "ok" : undefined) }, boxes: { b3: { state: tx ? "ok" : "hl", sub: tx ? "wrapped in proxy" : "nothing to wrap" } },
          caption: tx ? "A post-processor wraps the bean in a transactional proxy. From now on, other beans receive the PROXY."
                      : "Post-processors may wrap the bean in a proxy. This one has no proxy-based annotations, so it stays as it is." },
        { tokens: { bn: P(x(4), y, tx ? "proxy(bean)" : "bean", "ok") }, boxes: { b4: { state: "ok", sub: "injected elsewhere" } },
          caption: tx ? "Ready: callers get the proxy, so @Transactional works for them. But @PostConstruct already ran without it." : "Ready to be injected. Turn on @Transactional to see where the proxy appears." }
      ];
    }
  };

  /* ---------- Boot: auto-configuration backs off ---------- */
  A["autoconfig"] = {
    viewBox: "0 0 640 240", toggle: "You define your own DataSource bean",
    boxes: [
      { id: "you", x: 5, y: 15, w: 180, h: 95, title: "Your config", sub: "" },
      { id: "cp", x: 5, y: 125, w: 180, h: 95, title: "Classpath", sub: "JDBC driver, Hikari" },
      { id: "ac", x: 205, y: 15, w: 230, h: 205, title: "DataSource auto-config", sub: "" },
      { id: "ctx", x: 455, y: 15, w: 180, h: 205, title: "Application context", sub: "" }
    ],
    tokens: [{ id: "c1", label: "OnClass" }, { id: "c2", label: "OnMissingBean" }, { id: "ds", label: "DataSource" }],
    steps: function (mine) {
      var you = { you: { sub: mine ? "@Bean DataSource" : "no DataSource" } };
      function m(o) { var r = { you: you.you }; for (var k in o) r[k] = o[k]; return r; }
      return [
        { tokens: mine ? { ds: P(545, 175, "your DataSource", "ok") } : {}, boxes: m({ ac: { state: "hl", sub: "checking conditions" } }),
          caption: "Your configuration is processed first. Then Boot checks each auto-configuration's conditions." + (mine ? " Your DataSource is already registered." : "") },
        { tokens: (function () { var t = { c1: P(320, 80, "OnClass ✓", "ok") }; if (mine) t.ds = P(545, 175, "your DataSource", "ok"); return t; })(), boxes: m({ cp: { state: "ok" } }),
          caption: "@ConditionalOnClass(DataSource): the JDBC classes are on the classpath ✓." },
        { tokens: (function () { var t = { c1: P(320, 80, "OnClass ✓", "ok"), c2: P(320, 130, mine ? "OnMissingBean ✗" : "OnMissingBean ✓", mine ? "bad" : "ok") }; if (mine) t.ds = P(545, 175, "your DataSource", "ok"); return t; })(),
          boxes: m({ you: { state: mine ? "hl" : undefined, sub: you.you.sub } }),
          caption: mine ? "@ConditionalOnMissingBean: you already defined one ✗." : "@ConditionalOnMissingBean: no DataSource defined yet ✓. Predict what Boot does." },
        mine
          ? { tokens: { ds: P(545, 175, "your DataSource", "ok") }, boxes: m({ ac: { state: "gone", sub: "backed off" }, ctx: { state: "ok", sub: "exactly one DataSource" } }),
              caption: "Boot backs off: only your DataSource exists. Run with --debug to see this in the conditions report." }
          : { tokens: { ds: P(545, 175, "Boot's DataSource", "ok") }, boxes: m({ ac: { state: "ok", sub: "registers its bean" }, ctx: { state: "ok", sub: "from spring.datasource.*" } }),
              caption: "All conditions match, so Boot registers its own DataSource, configured from spring.datasource.* properties. Turn on the toggle to compare." }
      ];
    }
  };

  /* ---------- JPA: N+1 ---------- */
  A["n-plus-one"] = {
    viewBox: "0 0 640 200", toggle: "Use JOIN FETCH",
    log: true,
    boxes: [
      { id: "app", x: 10, y: 20, w: 280, h: 165, title: "Your loop", sub: "" },
      { id: "db", x: 350, y: 20, w: 280, h: 165, title: "Database", sub: "queries: 0" }
    ],
    tokens: [{ id: "q", label: "query" }],
    steps: function (jf) {
      if (jf) return [
        { log: [], caption: "Same loop over 100 orders, but the query is: select o from Order o join fetch o.customer." },
        { tokens: { q: P(490, 100, "1 query", "ok") }, boxes: { db: { state: "ok", sub: "queries: 1" } },
          log: ["select o.*, c.* from orders o join customer c on … → 100 rows"],
          caption: "ONE query loads the orders AND their customers." },
        { tokens: { q: P(150, 100, "getName()", "ok") }, boxes: { app: { state: "ok", sub: "customers already in memory" }, db: { sub: "queries: 1" } },
          log: ["select o.*, c.* from orders o join customer c on … → 100 rows"],
          caption: "Every getCustomer().getName() reads data already loaded. Total: 1 query instead of 101." }
      ];
      var L = ["select * from orders → 100 rows"];
      return [
        { log: [], caption: "for (Order o : findAll()) o.getCustomer().getName(); with 100 orders and a LAZY customer. Predict: how many queries?" },
        { tokens: { q: P(490, 100, "orders") }, boxes: { db: { state: "hl", sub: "queries: 1" } }, log: L,
          caption: "1 query loads the orders. Each customer is only a lazy placeholder." },
        { tokens: { q: P(490, 100, "customer 1") }, boxes: { db: { state: "hl", sub: "queries: 2" } }, log: L.concat(["select * from customer where id = 1"]),
          caption: "The first getName() touches the placeholder, and it runs a query." },
        { tokens: { q: P(490, 100, "customer 2") }, boxes: { db: { state: "hl", sub: "queries: 3" } }, log: L.concat(["select * from customer where id = 1", "select * from customer where id = 2"]),
          caption: "The second order: another query. And so on…" },
        { tokens: { q: P(490, 100, "customer 100", "bad") }, boxes: { db: { state: "bad", sub: "queries: 101" } },
          log: L.concat(["select * from customer where id = 1", "select * from customer where id = 2", "… 97 more …", "select * from customer where id = 100"]),
          caption: "101 round trips: 1 + N. Fine with 10 rows in development, painful with 10,000 in production. Turn on JOIN FETCH to compare." }
      ];
    }
  };

  /* ---------- Security: filter chain ---------- */
  A["filter-chain"] = {
    viewBox: "0 0 640 200", toggle: "Send an expired token instead",
    boxes: row(5, 5, 118, 8, 45, 120, ["Request", "CsrfFilter", "Bearer auth", "Authorization", "Controller"]),
    tokens: [{ id: "r", label: "GET /admin" }],
    steps: function (exp) {
      var x = function (i) { return cx(i, 5, 118, 8); }, y = 105;
      var s = [
        { tokens: { r: P(x(0), y) }, boxes: { b0: { state: "hl", sub: exp ? "expired JWT" : "valid JWT, no ADMIN" } },
          caption: exp ? "A request carrying a JWT that expired an hour ago." : "A request with a valid JWT for user ana, who does NOT have the ADMIN role." },
        { tokens: { r: P(x(1), y) }, boxes: { b1: { state: "ok", sub: "GET: not checked" } },
          caption: "CsrfFilter only checks state-changing requests (POST, PUT, DELETE), so this GET passes." }
      ];
      if (exp) s.push(
        { tokens: { r: P(x(2), y, "401", "bad") }, boxes: { b2: { state: "bad", sub: "token expired" } },
          caption: "The bearer-token filter checks the signature and expiry. It's expired, so authentication fails: 401 Unauthorized." },
        { tokens: { r: P(x(2), y, "401", "bad") }, boxes: { b3: { state: "gone", sub: "skipped" }, b4: { state: "gone", sub: "never reached" } },
          caption: "Nothing after it runs. 401 means \"I don't know who you are\"." });
      else s.push(
        { tokens: { r: P(x(2), y, "user: ana", "ok") }, boxes: { b2: { state: "ok", sub: "SecurityContext ← ana" } },
          caption: "The token is valid: the filter stores user ana in the SecurityContext." },
        { tokens: { r: P(x(3), y, "403", "bad") }, boxes: { b3: { state: "bad", sub: "needs ROLE_ADMIN" } },
          caption: "AuthorizationFilter checks the URL rule hasRole('ADMIN'). Ana is known but lacks the role: 403 Forbidden." },
        { tokens: { r: P(x(3), y, "403", "bad") }, boxes: { b4: { state: "gone", sub: "never reached" } },
          caption: "The controller never runs. Turn on the toggle to see a 401 instead." });
      return s;
    }
  };

  /* ---------- Web: request flow ---------- */
  A["request-flow"] = {
    viewBox: "0 0 640 200", toggle: "Send an invalid body (blank name)",
    boxes: row(5, 5, 118, 8, 45, 120, ["Filters", "Dispatcher", "Interceptor", "Binding", "Controller"], ["security, logging", "find handler", "preHandle", "JSON + @Valid", "create()"]),
    tokens: [{ id: "r", label: "POST /users" }],
    steps: function (bad) {
      var x = function (i) { return cx(i, 5, 118, 8); }, y = 105;
      var s = [
        { tokens: { r: P(x(0), y) }, boxes: { b0: { state: "hl" } }, caption: "Servlet filters run first, before any Spring MVC code: security, logging, CORS." },
        { tokens: { r: P(x(1), y) }, boxes: { b1: { state: "hl", sub: "→ UserController" } }, caption: "DispatcherServlet asks HandlerMapping which controller method matches POST /users." },
        { tokens: { r: P(x(2), y) }, boxes: { b2: { state: "hl" } }, caption: "Interceptors run preHandle. Unlike filters, they know which handler was chosen." }
      ];
      if (bad) s.push(
        { tokens: { r: P(x(3), y, "400", "bad") }, boxes: { b3: { state: "bad", sub: "@NotBlank failed" } },
          caption: "Jackson turns the JSON into the DTO, then @Valid checks it: name is blank, so MethodArgumentNotValidException → 400." },
        { tokens: { r: P(x(3), y, "400", "bad") }, boxes: { b4: { state: "gone", sub: "never runs" } },
          caption: "Your controller method never runs. A @RestControllerAdvice can turn the error into a ProblemDetail body." });
      else s.push(
        { tokens: { r: P(x(3), y, "CreateUser", "ok") }, boxes: { b3: { state: "ok", sub: "valid ✓" } },
          caption: "Jackson turns the JSON into the DTO, and @Valid checks the constraints: all good." },
        { tokens: { r: P(x(4), y, "201", "ok") }, boxes: { b4: { state: "ok", sub: "create() runs" } },
          caption: "The controller runs; its return value is written back as JSON, and the interceptor's postHandle runs. Turn on the toggle to send a bad body." });
      return s;
    }
  };
})();
