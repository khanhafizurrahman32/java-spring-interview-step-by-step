/* Personal A/B experiment: which study format keeps me reading and remembering?
   All data stays in this browser (localStorage). Nothing is sent anywhere. */
(function () {
  "use strict";

  var KEY = "abExperiment.v1";
  var RECALL_DELAY_MS = 48 * 3600 * 1000;
  var IDLE_MS = 120 * 1000;

  var VARIANTS = {
    A: "Long explanation",
    B: "Puzzle cards",
    C: "Puzzle cards + animation",
    D: "Quiz first"
  };

  var TOPICS = {
    concurrency:  { title: "Concurrency",      variant: "A", url: "java/03-concurrency/" },
    collections:  { title: "Collections",      variant: "B", url: "java/02-collections-internals/" },
    streams:      { title: "Streams",          variant: "C", url: "java/04-streams/" },
    memory:       { title: "JVM memory",       variant: "D", url: "jvm/01-memory/" },
    jpa:          { title: "JPA pitfalls",     variant: "D", url: "spring/05-jpa-pitfalls/" },
    proxies:      { title: "Proxies & AOP",    variant: "C", url: "spring/03-proxies-aop/" },
    transactions: { title: "Transactions",     variant: "B", url: "spring/04-transactions/" },
    security:     { title: "Spring Security",  variant: "A", url: "spring/06-security/" }
  };
  var FORMAT_KIND = { A: "long", B: "cards", C: "cards", D: "long" };
  var FORMAT_SHORT = { A: "Long", B: "Cards", C: "Cards + animation", D: "Quiz first" };
  var PREF_KEY = "abFormatPref.v1";

  function getPref() { try { var p = localStorage.getItem(PREF_KEY); return FORMAT_KIND[p] ? p : null; } catch (e) { return null; } }
  function setPref(f) { try { localStorage.setItem(PREF_KEY, f); } catch (e) { /* ignore */ } }
  function pathFor(kind, currentKind) {
    var p = location.pathname;
    if (kind === currentKind) return p;
    if (kind === "long") return p.replace(/\/$/, "") + "-long/";
    return p.replace(/-long\/?$/, "/");
  }
  function urlFor(f, currentKind) { return pathFor(FORMAT_KIND[f], currentKind) + "?format=" + f; }
  function experimentLocked(topic, data) {
    var t = TOPICS[topic];
    return !!t && !data.sessions.some(function (s) { return s.topic === topic && s.finished && !s.repeat && s.variant === t.variant; });
  }
  /* Decide which format to show. Returns null if the page is redirecting. */
  function resolveFormat(topic, kind, data) {
    var param = new URLSearchParams(location.search).get("format");
    var f = FORMAT_KIND[param] ? param : (experimentLocked(topic, data) ? TOPICS[topic].variant : (getPref() || "C"));
    if (FORMAT_KIND[f] !== kind) { location.replace(urlFor(f, kind)); return null; }
    return f;
  }
  function switcher(article, topic, kind, fmt, data) {
    var bar = el("div", "fmt-switch");
    bar.appendChild(el("span", "fmt-label", "Format:"));
    ["A", "B", "C", "D"].forEach(function (f) {
      var a = el("a", "md-button" + (f === fmt ? " md-button--primary" : ""), "<strong>" + f + "</strong> · " + FORMAT_SHORT[f]);
      a.href = urlFor(f, kind);
      if (f === fmt) a.setAttribute("aria-current", "true");
      a.addEventListener("click", function () { setPref(f); });
      bar.appendChild(a);
    });
    if (experimentLocked(topic, data)) {
      bar.appendChild(el("p", "fmt-note", "🧪 Experiment topic: its format is <strong>" + TOPICS[topic].variant +
        "</strong>. Study it in that format and click Finish session first. After that, switch freely."));
    }
    var h1 = article.querySelector("h1");
    if (h1 && h1.nextSibling) article.insertBefore(bar, h1.nextSibling); else article.insertBefore(bar, article.firstChild);
    return bar;
  }

  var SCHEDULE = ["concurrency", "collections", "streams", "memory", "jpa", "proxies", "transactions", "security"];

  /* 5 memory-check questions per topic. Different from the page's own puzzles,
     so they test understanding rather than remembering a specific answer. */
  var RECALL = {
    streams: [
      { q: "What does List.of(3, 1, 2).stream().peek(System.out::print).sorted().findFirst() print?", o: ["3", "312", "123", "Nothing"], a: 1, why: "sorted is stateful: it must pull every element (so peek prints all three, in source order) before it can emit the smallest." },
      { q: "Which collector always returns both a true and a false key?", o: ["groupingBy", "partitioningBy", "toMap", "counting"], a: 1, why: "partitioningBy always creates both partitions; groupingBy only creates keys that occur." },
      { q: "Optional.of(null) does what?", o: ["Returns Optional.empty()", "Throws NullPointerException", "Returns Optional[null]", "Compile error"], a: 1, why: "of() promises a value is present; use ofNullable() when it might be null." },
      { q: "Which source splits worst for a parallel stream?", o: ["ArrayList", "int[]", "IntStream.range", "LinkedList"], a: 3, why: "A LinkedList must be walked to find its middle, so it can't be cut in half cheaply." },
      { q: "Stream<String> s = list.stream(); s.count(); s.count(); What does the second count() do?", o: ["Returns the same number", "Returns 0", "Throws IllegalStateException", "Re-reads the list"], a: 2, why: "Streams are single-use: a second terminal operation throws IllegalStateException." }
    ],
    collections: [
      { q: "A default HashMap receives 25 entries. How many buckets does it have?", o: ["16", "32", "48", "64"], a: 3, why: "It doubles after 12 entries (16 to 32) and again after 24 (32 to 64)." },
      { q: "Which map accepts a null key?", o: ["TreeMap with natural ordering", "HashMap", "ConcurrentHashMap", "Hashtable"], a: 1, why: "HashMap special-cases one null key (bucket 0). The others throw NullPointerException." },
      { q: "An ArrayList holds 10 elements at capacity 10. You add the 11th. New capacity?", o: ["11", "15", "20", "16"], a: 1, why: "ArrayList grows by 1.5x: 10 + 10/2 = 15." },
      { q: "You iterate a ConcurrentHashMap while another thread puts entries. What happens?", o: ["ConcurrentModificationException", "The iterator is weakly consistent: no exception", "Deadlock", "The put blocks until iteration ends"], a: 1, why: "Concurrent collections have weakly consistent iterators that never throw CME." },
      { q: "List.of(\"a\", null) does what?", o: ["Creates a list with a null element", "Throws NullPointerException", "Drops the null", "Compile error"], a: 1, why: "List.of, Set.of and Map.of reject null elements." }
    ],
    transactions: [
      { q: "Default propagation of @Transactional?", o: ["REQUIRES_NEW", "SUPPORTS", "REQUIRED", "NESTED"], a: 2, why: "REQUIRED: join the current transaction, or start one if none exists." },
      { q: "A @Transactional method throws PaymentDeclined, which extends Exception (checked). Default outcome?", o: ["Rollback", "Commit", "Marked rollback-only", "Left open"], a: 1, why: "Only unchecked exceptions and Errors roll back by default; checked exceptions commit." },
      { q: "Which propagation uses a savepoint inside the existing transaction?", o: ["REQUIRES_NEW", "NESTED", "MANDATORY", "NOT_SUPPORTED"], a: 1, why: "NESTED rolls back to a savepoint on failure while the outer transaction can continue." },
      { q: "Default phase of @TransactionalEventListener?", o: ["BEFORE_COMMIT", "AFTER_COMMIT", "AFTER_ROLLBACK", "AFTER_COMPLETION"], a: 1, why: "AFTER_COMMIT: the listener runs only once the transaction has committed." },
      { q: "Two transactions both read a balance of 100, add 10, and write 110. What is this anomaly called?", o: ["Dirty read", "Phantom read", "Lost update", "Deadlock"], a: 2, why: "The second write overwrites the first: a lost update. Fix with @Version, row locks or an atomic UPDATE." }
    ],
    proxies: [
      { q: "Spring Boot's default proxy type?", o: ["JDK dynamic proxy", "CGLIB subclass", "AspectJ weaving", "No proxies"], a: 1, why: "Boot sets proxy-target-class=true, so it generates CGLIB subclasses." },
      { q: "A @Cacheable method is called from another method of the same class. What happens?", o: ["Cached normally", "The method runs every time; nothing is cached", "Startup fails", "Cached only once"], a: 1, why: "this.method() bypasses the proxy, so the caching advice never runs." },
      { q: "Which can CGLIB not proxy at all?", o: ["A class with an interface", "A final class", "A class with public methods", "A @Service"], a: 1, why: "CGLIB creates a subclass, and a final class can't be subclassed." },
      { q: "Inside @Around advice, what actually runs the target method?", o: ["pjp.getTarget()", "pjp.proceed()", "pjp.getSignature()", "It runs automatically"], a: 1, why: "Only proceed() invokes the target; skip it and the method never runs." },
      { q: "A security aspect has @Order(1) and a logging aspect @Order(5). Which runs first on the way in?", o: ["Logging", "Security", "Random", "Both at the same time"], a: 1, why: "Lower order is the outer layer: first in, last out." }
    ],
    concurrency: [
      { q: "Two threads each run counter++ 1000 times on a volatile int. The result is:", o: ["Always 2000", "Always 1000", "Anything up to 2000", "Compile error"], a: 2, why: "volatile gives visibility, not atomicity; increments can be lost." },
      { q: "ThreadPoolExecutor with core 4, max 20 and an unbounded queue. Under load, how many threads?", o: ["20", "4", "Unlimited", "24"], a: 1, why: "Extra threads are created only when the queue is full, and an unbounded queue never is." },
      { q: "Which call releases the monitor while waiting?", o: ["Thread.sleep()", "Object.wait()", "Thread.yield()", "None of them"], a: 1, why: "wait() releases the lock it is called on; sleep and yield keep every lock." },
      { q: "CompletableFuture.supplyAsync(task) without an executor runs on:", o: ["A new thread per task", "The caller's thread", "ForkJoinPool.commonPool()", "A virtual thread"], a: 2, why: "The shared common pool, which is also used by parallel streams." },
      { q: "N workers must all reach a checkpoint each round, and the round repeats. Use:", o: ["CountDownLatch", "CyclicBarrier", "Semaphore", "Exchanger"], a: 1, why: "CyclicBarrier releases everyone together and resets automatically; a latch is one-shot." }
    ],
    security: [
      { q: "An authenticated user without the required role calls an endpoint. Status?", o: ["400", "401", "403", "404"], a: 2, why: "403: known user, not permitted. 401 is for missing or invalid credentials." },
      { q: "hasRole(\"ADMIN\") checks for which authority?", o: ["ADMIN", "ROLE_ADMIN", "admin", "AUTHORITY_ADMIN"], a: 1, why: "hasRole adds the ROLE_ prefix; hasAuthority checks the exact string." },
      { q: "A new app returns 403 on every POST from curl with valid Basic credentials. Most likely cause?", o: ["Wrong password", "CSRF protection with no token sent", "CORS", "Missing @EnableWebSecurity"], a: 1, why: "CSRF is on by default and rejects POSTs without a token; a wrong password would be 401." },
      { q: "Inside an @Async method, SecurityContextHolder...getAuthentication() returns:", o: ["The caller's user", "null by default", "An anonymous user always", "Throws"], a: 1, why: "The context is thread-local and not copied to executor threads unless you propagate it." },
      { q: "Best password storage?", o: ["SHA-256", "AES encryption", "BCrypt via DelegatingPasswordEncoder", "MD5"], a: 2, why: "Slow, salted and upgradable; fast hashes and reversible encryption are unsafe." }
    ],
    memory: [
      { q: "Where is class metadata stored in Java 8+?", o: ["PermGen", "Old generation", "Metaspace (native memory)", "Thread stack"], a: 2, why: "Metaspace replaced the fixed-size PermGen in Java 8." },
      { q: "Infinite recursion throws:", o: ["OutOfMemoryError", "StackOverflowError", "IllegalStateException", "Nothing; the JVM makes it a loop"], a: 1, why: "Each call adds a stack frame until the thread's stack is full. It's an Error, not an Exception." },
      { q: "Reading static final int MAX = 10 from another class triggers class initialization?", o: ["Yes, always", "No: the constant is inlined at compile time", "Only the first time", "Only with reflection"], a: 1, why: "Compile-time constants are copied into the caller's bytecode." },
      { q: "OutOfMemoryError: unable to create native thread usually means:", o: ["Heap too small", "OS thread limit reached or a thread leak", "Metaspace leak", "Too many classes"], a: 1, why: "The operating system refused another thread; it's not about the heap." },
      { q: "On a 64-bit JVM with default settings, new Object() takes:", o: ["8 bytes", "12 bytes", "16 bytes", "24 bytes"], a: 2, why: "12-byte header padded to a multiple of 8 = 16 bytes." }
    ],
    jpa: [
      { q: "Default fetch type of @ManyToOne?", o: ["LAZY", "EAGER", "Depends on the database", "NONE"], a: 1, why: "All *ToOne associations default to EAGER; *ToMany default to LAZY." },
      { q: "Which id strategy disables Hibernate's batch inserts?", o: ["SEQUENCE", "IDENTITY", "UUID set in code", "TABLE"], a: 1, why: "With IDENTITY, Hibernate must insert immediately to learn the id." },
      { q: "In a transaction you load an entity and change a field, without calling save(). At commit:", o: ["Nothing is written", "An UPDATE via dirty checking", "An exception", "An INSERT"], a: 1, why: "Managed entities are dirty-checked and flushed automatically." },
      { q: "A collection fetch join combined with Pageable makes Hibernate:", o: ["Use SQL LIMIT correctly", "Load all rows and paginate in memory", "Throw MultipleBagFetchException", "Ignore the join"], a: 1, why: "One row per child breaks SQL LIMIT, so Hibernate paginates in memory with a warning." },
      { q: "What does a @Version field give you?", o: ["Audit history", "Optimistic locking", "Soft deletes", "Schema versioning"], a: 1, why: "Updates check the version; a concurrent change makes the second commit fail." }
    ]
  };

  /* ---------- storage ---------- */
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY));
      if (d && d.sessions) return d;
    } catch (e) { /* ignore */ }
    return { sessions: [], recalls: {}, visits: [] };
  }
  function save(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* storage unavailable */ }
  }
  function today() { return new Date().toISOString().slice(0, 10); }
  function siteRoot() {
    var s = document.querySelector("script[src*='assets/js/experiment.js']");
    return s ? s.getAttribute("src").replace(/assets\/js\/experiment\.js.*$/, "") : "/";
  }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); }
  function fmtMin(ms) { return Math.round(ms / 60000) + " min"; }

  /* ---------- quiz-first transform (variant D) ---------- */
  function quizFirst(article) {
    var children = Array.prototype.slice.call(article.children);
    var intro = [], sections = [], cur = null;
    children.forEach(function (n) {
      if (n.tagName === "H2") { cur = { h: n, nodes: [] }; sections.push(cur); }
      else if (cur) cur.nodes.push(n);
      else intro.push(n);
    });
    var mcq = null, related = null, rest = [];
    sections.forEach(function (s) {
      var t = s.h.textContent.toLowerCase();
      if (t.indexOf("practice mcqs") === 0) mcq = s;
      else if (t.indexOf("related") === 0) related = s;
      else rest.push(s);
    });
    if (!mcq) return;
    var note = el("div", "admonition tip");
    note.innerHTML = "<p class=\"admonition-title\">Quiz first</p>" +
      "<p>Answer every question below <strong>before reading anything</strong>. Commit to an answer, then check it. " +
      "For each question you got wrong, open the matching section further down and read only that part.</p>";
    var frag = document.createDocumentFragment();
    intro.forEach(function (n) { frag.appendChild(n); });
    frag.appendChild(note);
    frag.appendChild(mcq.h);
    mcq.nodes.forEach(function (n) { frag.appendChild(n); });
    var h = el("h2", "", "Explanations (open only what you need)");
    h.id = "ab-explanations";
    frag.appendChild(h);
    rest.forEach(function (s) {
      var d = el("details", "ab-fold");
      var sum = el("summary", "", "📖 Read: " + esc(s.h.textContent.replace(/¶$/, "").trim()));
      d.appendChild(sum);
      s.nodes.forEach(function (n) { d.appendChild(n); });
      frag.appendChild(d);
    });
    if (related) { frag.appendChild(related.h); related.nodes.forEach(function (n) { frag.appendChild(n); }); }
    article.innerHTML = "";
    article.appendChild(frag);
  }

  /* ---------- session tracking on experiment pages ---------- */
  function trackPage(article, topic, variant, data, bar) {
    if (!TOPICS[topic]) return;
    if (variant !== TOPICS[topic].variant) {
      var lockNote = bar.querySelector(".fmt-note");
      if (lockNote) lockNote.parentNode.removeChild(lockNote);
      bar.appendChild(el("p", "fmt-note", "Free browsing: this visit isn't counted. This topic's experiment format is <strong>" + TOPICS[topic].variant + "</strong>; switch back to it to do your experiment session."));
      return;
    }

    var prior = data.sessions.filter(function (s) { return s.topic === topic && s.finished && !s.repeat && s.variant === variant; });
    var session = {
      id: Date.now(), topic: topic, variant: variant, start: Date.now(), end: null,
      activeMs: 0, maxScroll: 0, reveals: 0, readMores: 0, animSteps: 0,
      finished: false, interest: null, keepGoing: null, note: "", repeat: prior.length > 0
    };
    data.sessions.push(session);
    data.visits.push({ topic: topic, date: today() });
    save(data);

    var lastActive = Date.now(), lastTick = Date.now();
    function bump() { lastActive = Date.now(); }
    ["scroll", "click", "keydown", "mousemove", "touchstart"].forEach(function (ev) {
      window.addEventListener(ev, bump, { passive: true });
    });
    function persist() {
      var d = load();
      for (var i = 0; i < d.sessions.length; i++) if (d.sessions[i].id === session.id) d.sessions[i] = session;
      save(d);
    }
    setInterval(function () {
      var now = Date.now();
      if (document.visibilityState === "visible" && now - lastActive < IDLE_MS && !session.finished) {
        session.activeMs += now - lastTick;
      }
      lastTick = now;
      var top = article.getBoundingClientRect().top + window.scrollY;
      var pct = Math.min(100, Math.max(0, Math.round((window.scrollY + window.innerHeight - top) / article.offsetHeight * 100)));
      if (pct > session.maxScroll) session.maxScroll = pct;
      timer.textContent = fmtMin(session.activeMs);
      persist();
    }, 5000);
    document.addEventListener("visibilitychange", persist);

    article.addEventListener("toggle", function (e) {
      var d = e.target;
      if (!d.open || d.tagName !== "DETAILS") return;
      if (d.classList.contains("info") || d.classList.contains("ab-fold")) session.readMores++;
      else session.reveals++;
    }, true);
    document.addEventListener("anim-step", function () { session.animSteps++; });

    var banner = el("div", "ab-banner");
    banner.innerHTML = "🧪 <strong>Experiment</strong> · format " + variant + " (" + VARIANTS[variant] + ")" +
      (session.repeat ? " · <em>repeat visit, not counted as a new session</em>" : "") +
      " · active time <span class=\"ab-timer\">0 min</span>";
    var timer = banner.querySelector(".ab-timer");
    var jump = el("button", "md-button", "Finish session");
    jump.type = "button";
    jump.addEventListener("click", function () { panel.scrollIntoView({ behavior: "smooth" }); });
    banner.appendChild(jump);
    bar.parentNode.insertBefore(banner, bar.nextSibling);

    var panel = el("div", "ab-panel");
    panel.innerHTML =
      "<h3>🧪 Finish this session</h3>" +
      "<p>Answer honestly, right now, before you close the page.</p>" +
      "<p class=\"ab-q\">1. How interesting was this, from 1 (dull) to 5 (couldn't stop)?</p>" +
      "<div class=\"ab-choices\" data-k=\"interest\">" + [1, 2, 3, 4, 5].map(function (n) { return "<button type=\"button\" class=\"md-button\" data-v=\"" + n + "\">" + n + "</button>"; }).join("") + "</div>" +
      "<p class=\"ab-q\">2. Would you happily keep reading another page right now?</p>" +
      "<div class=\"ab-choices\" data-k=\"keepGoing\"><button type=\"button\" class=\"md-button\" data-v=\"yes\">Yes</button><button type=\"button\" class=\"md-button\" data-v=\"no\">No</button></div>" +
      "<p class=\"ab-q\">3. Anything you noticed? (optional)</p>" +
      "<textarea rows=\"2\" class=\"ab-note\" placeholder=\"Got bored at card 6, animation was fun\"></textarea>" +
      "<p class=\"ab-error\" hidden></p>" +
      "<button type=\"button\" class=\"md-button md-button--primary ab-save\">Save and finish</button>" +
      "<p class=\"ab-done\" hidden></p>";
    var answers = {};
    Array.prototype.forEach.call(panel.querySelectorAll(".ab-choices"), function (group) {
      group.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b) return;
        answers[group.getAttribute("data-k")] = b.getAttribute("data-v");
        Array.prototype.forEach.call(group.children, function (c) { c.classList.toggle("md-button--primary", c === b); });
        err.hidden = true;
      });
    });
    var err = panel.querySelector(".ab-error");
    panel.querySelector(".ab-save").addEventListener("click", function () {
      if (!answers.interest || !answers.keepGoing) {
        err.textContent = "Answer questions 1 and 2 first.";
        err.hidden = false;
        return;
      }
      session.finished = true;
      session.end = Date.now();
      session.interest = Number(answers.interest);
      session.keepGoing = answers.keepGoing === "yes";
      session.note = panel.querySelector(".ab-note").value;
      persist();
      var d = load();
      if (!session.repeat && !d.recalls[topic]) {
        d.recalls[topic] = { due: session.end + RECALL_DELAY_MS, done: false, score: null };
        save(d);
      }
      var done = panel.querySelector(".ab-done");
      done.innerHTML = "Saved. " + (session.repeat ? "This was a repeat visit, so it isn't counted again." :
        "Your memory check for <strong>" + esc(TOPICS[topic].title) + "</strong> unlocks in 48 hours. Don't reread this topic until then.") +
        " <a href=\"" + siteRoot() + "experiment/\">See the experiment page →</a>";
      done.hidden = false;
      panel.querySelector(".ab-save").disabled = true;
    });
    var related = Array.prototype.filter.call(article.querySelectorAll("h2"), function (h) { return /^related/i.test(h.textContent); })[0];
    if (related) article.insertBefore(panel, related); else article.appendChild(panel);
  }

  /* ---------- "memory check due" reminder on every page ---------- */
  function dueReminder(data) {
    if (document.getElementById("ab-app")) return;
    var now = Date.now();
    var due = Object.keys(data.recalls).filter(function (t) { var r = data.recalls[t]; return !r.done && r.due <= now; });
    if (!due.length) return;
    var article = document.querySelector("article.md-content__inner") || document.querySelector("article");
    if (!article) return;
    var b = el("div", "ab-banner ab-due");
    b.innerHTML = "🧠 <strong>Memory check due:</strong> " + due.map(function (t) { return esc(TOPICS[t].title); }).join(", ") +
      " (2 min each). <a href=\"" + siteRoot() + "experiment/#memory-checks\">Take it now →</a>";
    article.insertBefore(b, article.firstChild);
  }

  /* ---------- experiment dashboard ---------- */
  function dashboard(app) {
    var root = siteRoot();
    function render() {
      var d = load(), now = Date.now();
      var html = "";

      html += "<h2 id=\"your-schedule\">Your schedule</h2><table><thead><tr><th>#</th><th>Topic</th><th>Format</th><th>Studied</th><th>Memory check</th></tr></thead><tbody>";
      SCHEDULE.forEach(function (t, i) {
        var tp = TOPICS[t];
        var s = d.sessions.filter(function (x) { return x.topic === t && !x.repeat && x.finished; })[0];
        var r = d.recalls[t];
        var rc = !r ? "after you study" : r.done ? "<strong>" + r.score + " / 5</strong>" :
          r.due <= now ? "<button type=\"button\" class=\"md-button md-button--primary\" data-recall=\"" + t + "\">Take it now</button>" :
          "unlocks in " + Math.ceil((r.due - now) / 3600000) + " h";
        html += "<tr><td>" + (i + 1) + "</td><td><a href=\"" + root + tp.url + "\">" + esc(tp.title) + "</a></td><td>" + tp.variant + " · " + VARIANTS[tp.variant] +
          "</td><td>" + (s ? "✅ " + new Date(s.end).toLocaleDateString() : "—") + "</td><td>" + rc + "</td></tr>";
      });
      html += "</tbody></table>";

      html += "<h2 id=\"memory-checks\">Memory checks</h2><div id=\"ab-recall\"><p>Due checks show a <strong>Take it now</strong> button in the schedule above.</p></div>";

      html += "<h2 id=\"results\">Results</h2>";
      var rows = Object.keys(VARIANTS).map(function (v) {
        var ss = d.sessions.filter(function (s) { return s.variant === v && !s.repeat && (s.finished || s.activeMs >= 60000); });
        var fin = ss.filter(function (s) { return s.finished; });
        var topics = Object.keys(TOPICS).filter(function (t) { return TOPICS[t].variant === v; });
        var recalls = topics.map(function (t) { return d.recalls[t]; }).filter(function (r) { return r && r.done; });
        var back = topics.filter(function (t) {
          var first = d.sessions.filter(function (s) { return s.topic === t && !s.repeat && s.finished; })[0];
          if (!first) return false;
          var day = new Date(first.start).toISOString().slice(0, 10);
          return d.visits.some(function (x) { return x.topic === t && x.date > day; });
        });
        function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
        return {
          v: v, started: ss.length, finished: fin.length,
          interest: avg(fin.map(function (s) { return s.interest; })),
          keep: fin.length ? fin.filter(function (s) { return s.keepGoing; }).length / fin.length : null,
          depth: avg(ss.map(function (s) { return s.maxScroll; })),
          minutes: avg(ss.map(function (s) { return s.activeMs / 60000; })),
          recall: recalls.length ? avg(recalls.map(function (r) { return r.score / 5; })) : null,
          back: ss.length ? back.length : null
        };
      });
      function cell(x, f) { return x === null || x === undefined ? "—" : f(x); }
      html += "<table><thead><tr><th>Format</th><th>Sessions</th><th>Interest (1–5)</th><th>Wanted more</th><th>Read to</th><th>Active time</th><th>Memory after 48 h</th><th>Came back</th></tr></thead><tbody>";
      rows.forEach(function (r) {
        html += "<tr><td><strong>" + r.v + "</strong> · " + VARIANTS[r.v] + "</td><td>" + r.finished + " / 2</td><td>" + cell(r.interest, function (x) { return x.toFixed(1); }) +
          "</td><td>" + cell(r.keep, function (x) { return Math.round(x * 100) + "%"; }) + "</td><td>" + cell(r.depth, function (x) { return Math.round(x) + "% of page"; }) +
          "</td><td>" + cell(r.minutes, function (x) { return Math.round(x) + " min"; }) + "</td><td>" + cell(r.recall, function (x) { return Math.round(x * 100) + "%"; }) +
          "</td><td>" + cell(r.back, function (x) { return x + " of 2 topics"; }) + "</td></tr>";
      });
      html += "</tbody></table>";

      html += "<div class=\"ab-bars\">";
      [["Interest", "interest", 5], ["Memory after 48 h", "recall", 1]].forEach(function (m) {
        html += "<p class=\"ab-q\">" + m[0] + "</p>";
        rows.forEach(function (r) {
          var val = r[m[1]], pct = val === null ? 0 : Math.round(val / m[2] * 100);
          html += "<div class=\"ab-bar\"><span class=\"ab-bar-label\">" + r.v + "</span><span class=\"ab-bar-track\"><span class=\"ab-bar-fill ab-v" + r.v + "\" style=\"width:" + pct + "%\"></span></span><span class=\"ab-bar-val\">" +
            (val === null ? "no data" : m[1] === "recall" ? pct + "%" : val.toFixed(1)) + "</span></div>";
        });
      });
      html += "</div>";

      var complete = rows.every(function (r) { return r.recall !== null && r.interest !== null; });
      if (complete) {
        var scored = rows.map(function (r) { return { v: r.v, s: r.recall * 0.5 + (r.interest / 5) * 0.3 + r.keep * 0.2 }; })
          .sort(function (a, b) { return b.s - a.s; });
        html += "<div class=\"admonition success\"><p class=\"admonition-title\">Current winner: format " + scored[0].v + " · " + VARIANTS[scored[0].v] + "</p>" +
          "<p>Score = 50% memory + 30% interest + 20% wanted more. Ranking: " + scored.map(function (x) { return x.v + " " + Math.round(x.s * 100); }).join(" › ") +
          ". If two formats are within about 10 points, treat it as a tie and pick the one you enjoyed more.</p></div>";
      } else {
        html += "<div class=\"admonition note\"><p class=\"admonition-title\">Not enough data yet</p><p>A winner appears once every format has at least one finished session and one memory check.</p></div>";
      }

      html += "<h2 id=\"your-data\">Your data</h2><p>Everything is stored only in this browser. Export it as a backup, or to move it to another device.</p>" +
        "<p><button type=\"button\" class=\"md-button\" id=\"ab-export\">Export JSON</button> " +
        "<label class=\"md-button\">Import JSON<input type=\"file\" id=\"ab-import\" accept=\"application/json\" hidden></label> " +
        "<button type=\"button\" class=\"md-button\" id=\"ab-reset\">Reset experiment</button></p><p class=\"ab-error\" id=\"ab-data-msg\" hidden></p>";
      app.innerHTML = html;

      Array.prototype.forEach.call(app.querySelectorAll("[data-recall]"), function (b) {
        b.addEventListener("click", function () { recallQuiz(b.getAttribute("data-recall")); });
      });
      app.querySelector("#ab-export").addEventListener("click", function () {
        var blob = new Blob([JSON.stringify(load(), null, 2)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "ab-experiment-" + today() + ".json"; a.click();
      });
      app.querySelector("#ab-import").addEventListener("change", function (e) {
        var f = e.target.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try { var d = JSON.parse(rd.result); if (!d.sessions) throw new Error(); save(d); render(); }
          catch (x) { var m = app.querySelector("#ab-data-msg"); m.textContent = "That file isn't an experiment export."; m.hidden = false; }
        };
        rd.readAsText(f);
      });
      var reset = app.querySelector("#ab-reset"), armed = false;
      reset.addEventListener("click", function () {
        if (!armed) { armed = true; reset.textContent = "Click again to delete all data"; return; }
        localStorage.removeItem(KEY); render();
      });
    }

    function recallQuiz(topic) {
      var box = document.getElementById("ab-recall");
      var qs = RECALL[topic];
      var html = "<div class=\"ab-panel\"><h3>🧠 Memory check: " + esc(TOPICS[topic].title) + "</h3>" +
        "<p>No peeking at the page. Answer from memory; guessing is fine.</p>";
      qs.forEach(function (q, i) {
        html += "<fieldset class=\"ab-rq\"><legend>" + (i + 1) + ". " + esc(q.q) + "</legend>" +
          q.o.map(function (o, j) { return "<label><input type=\"radio\" name=\"rq" + i + "\" value=\"" + j + "\"> " + esc(o) + "</label>"; }).join("") +
          "<p class=\"ab-why\" hidden></p></fieldset>";
      });
      html += "<p class=\"ab-error\" hidden></p><button type=\"button\" class=\"md-button md-button--primary\" id=\"ab-submit\">Check my answers</button><p class=\"ab-done\" hidden></p></div>";
      box.innerHTML = html;
      box.scrollIntoView({ behavior: "smooth" });
      var err = box.querySelector(".ab-error");
      box.addEventListener("change", function () { err.hidden = true; });
      box.querySelector("#ab-submit").addEventListener("click", function () {
        var picks = qs.map(function (q, i) { var c = box.querySelector("input[name=rq" + i + "]:checked"); return c ? Number(c.value) : null; });
        if (picks.indexOf(null) !== -1) { err.textContent = "Answer all 5 questions first."; err.hidden = false; return; }
        var score = 0;
        qs.forEach(function (q, i) {
          var ok = picks[i] === q.a; if (ok) score++;
          var w = box.querySelectorAll(".ab-why")[i];
          w.innerHTML = (ok ? "✅ " : "❌ Correct: <strong>" + esc(q.o[q.a]) + "</strong>. ") + esc(q.why);
          w.hidden = false;
        });
        var d = load();
        d.recalls[topic] = d.recalls[topic] || {};
        d.recalls[topic].done = true; d.recalls[topic].score = score; d.recalls[topic].at = Date.now();
        save(d);
        var done = box.querySelector(".ab-done");
        done.innerHTML = "You scored <strong>" + score + " / 5</strong>. Saved. <button type=\"button\" class=\"md-button\" id=\"ab-back\">Back to results</button>";
        done.hidden = false;
        box.querySelector("#ab-submit").disabled = true;
        done.querySelector("#ab-back").addEventListener("click", function () { render(); document.getElementById("results").scrollIntoView(); });
      });
    }

    render();
  }

  function init() {
    var data = load();
    var marker = document.querySelector(".ab-page[data-topic]");
    if (marker) {
      var topic = marker.getAttribute("data-topic"), kind = marker.getAttribute("data-kind");
      var article = document.querySelector("article.md-content__inner") || document.querySelector("article");
      var fmt = resolveFormat(topic, kind, data);
      if (!fmt || !article) return;
      document.body.classList.add("fmt-" + fmt);
      if (fmt === "D") {
        quizFirst(article);
        var toc = document.querySelector(".md-sidebar--secondary");
        if (toc) toc.style.visibility = "hidden";
      }
      var bar = switcher(article, topic, kind, fmt, data);
      trackPage(article, topic, fmt, data, bar);
    }
    var app = document.getElementById("ab-app");
    if (app) dashboard(app);
    dueReminder(load());
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
