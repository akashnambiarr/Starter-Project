/* metamotion · site interactions
 * everything below is dependency-free and deterministic (seeded), so the
 * demo re-enacts the same run #1847 on every visit.
 */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var nf = new Intl.NumberFormat("en-US");

  /* seeded rng — mulberry32 */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ── section-head reveal · one-shot ─────────────────────────── */
  var heads = document.querySelectorAll(".section__head");
  if (!REDUCED && "IntersectionObserver" in window) {
    var headObs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            headObs.unobserve(e.target);
          }
        });
      },
      { threshold: 0.4 }
    );
    heads.forEach(function (h) {
      headObs.observe(h);
    });
  } else {
    heads.forEach(function (h) {
      h.classList.add("is-in");
    });
  }

  /* ── meter strip · printed readout, gaussian envelope ───────── */
  var meterBars = document.querySelector(".meter__bars");
  if (meterBars) {
    var mr = rng(1847);
    var html = "";
    for (var i = 0; i < 72; i++) {
      var x = i / 71;
      var env =
        0.72 * Math.exp(-Math.pow((x - 0.3) / 0.16, 2)) +
        0.95 * Math.exp(-Math.pow((x - 0.72) / 0.1, 2)) +
        0.12;
      var h = Math.max(0.08, Math.min(1, env + (mr() - 0.5) * 0.22));
      html += '<span style="height:' + Math.round(h * 100) + '%;opacity:' + (0.35 + h * 0.55).toFixed(2) + '"></span>';
    }
    meterBars.innerHTML = html;
  }

  /* ── copy button ────────────────────────────────────────────── */
  var copyBtn = document.getElementById("copy-btn");
  var snippet = document.getElementById("sdk-snippet");
  if (copyBtn && snippet) {
    copyBtn.addEventListener("click", function () {
      navigator.clipboard.writeText(snippet.textContent).then(function () {
        copyBtn.dataset.state = "copied";
        copyBtn.textContent = "copied ✓";
        setTimeout(function () {
          delete copyBtn.dataset.state;
          copyBtn.textContent = "copy";
        }, 2500);
      });
    });
  }

  /* ── access form · touched-pattern validation ───────────────── */
  var form = document.getElementById("access-form");
  var note = document.getElementById("form-note");
  if (form && note) {
    var email = form.querySelector("#email");
    var noteDefault = note.textContent;
    var touched = false;

    function validate() {
      var ok = email.value.trim() !== "" && email.checkValidity();
      form.classList.toggle("is-error", touched && !ok);
      if (touched && !ok) {
        note.textContent = "that address didn’t parse. check for a typo.";
        note.className = "cta-form__note is-error";
      } else {
        note.textContent = noteDefault;
        note.className = "cta-form__note";
      }
      return ok;
    }

    email.addEventListener("blur", function () {
      if (email.value.trim() !== "") {
        touched = true;
        validate();
      }
    });
    email.addEventListener("input", function () {
      if (touched) validate();
    });

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      touched = true;
      if (!validate()) {
        email.focus();
        return;
      }
      var submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      submit.textContent = "sending…";
      /* TODO: point this at a real endpoint (formspree / your api) before launch. */
      setTimeout(function () {
        form.hidden = true;
        note.textContent = "thanks, you’re on the list. we’ll reach out from hello@metamotion.ai.";
        note.className = "cta-form__note is-ok";
      }, 400);
    });
  }

  /* ── number tick · long-horizon arithmetic ──────────────────── */
  (function () {
    var aside = document.querySelector(".problem__aside");
    var ticks = document.querySelectorAll(".tick");
    var sumRow = document.querySelector(".compound__row--sum");
    if (!aside || !ticks.length || !sumRow) return;
    if (REDUCED || !("IntersectionObserver" in window)) return; /* server-rendered values stand */
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          io.unobserve(aside);
          sumRow.classList.add("is-wait");
          var t0 = null;
          function step(now) {
            if (t0 === null) t0 = now;
            var p = Math.min(1, (now - t0) / 600);
            var eased = 1 - Math.pow(1 - p, 3);
            ticks.forEach(function (el) {
              el.textContent = Math.round(eased * +el.dataset.target);
            });
            if (p < 1) {
              requestAnimationFrame(step);
            } else {
              sumRow.classList.remove("is-wait");
              sumRow.classList.add("is-sum-in");
            }
          }
          requestAnimationFrame(step);
        });
      },
      { threshold: 0.6 }
    );
    io.observe(aside);
  })();

  /* ── product film · scn-2141 · WAAPI master clock ───────────── */
  var film = (function () {
    var root = document.getElementById("film");
    if (!root || typeof root.animate !== "function") return null;

    var DUR = 19000;
    var EASE = "cubic-bezier(0.65, 0, 0.35, 1)";
    var CHAPTERS = [
      { t: 0, name: "grasp" },
      { t: 3200, name: "sweep" },
      { t: 6400, name: "fail" },
      { t: 10200, name: "investigate" },
      { t: 14400, name: "verify" },
      { t: 17200, name: "verdict" }
    ];

    /* the 3D scene (film3d.js) owns the arm, mug, and lighting; this module
       owns the clock and the DOM overlays (badges, chips, trace, end card). */
    var anims = [];

    function kf(el, frames) {
      var keys = frames.map(function (f) {
        var k = {};
        for (var p in f[1]) k[p] = f[1][p];
        k.offset = f[0] / DUR;
        k.easing = EASE;
        return k;
      });
      var a = el.animate(keys, { duration: DUR, fill: "both" });
      a.pause();
      anims.push(a);
      return a;
    }

    /* exposure-comp chip (the arm, mug, lighting and wrist-cam saturation
       all live in the 3D scene — film3d.js) */
    kf(document.getElementById("film-comp"), [
      [0, { opacity: 0 }],
      [14500, { opacity: 0 }],
      [14900, { opacity: 1 }],
      [19000, { opacity: 1 }]
    ]);

    /* badges + end card */
    function badge(el, on, off) {
      kf(el, [
        [0, { opacity: 0, transform: "translateY(6px)" }],
        [on - 50, { opacity: 0, transform: "translateY(6px)" }],
        [on + 250, { opacity: 1, transform: "translateY(0)" }],
        [off, { opacity: 1, transform: "translateY(0)" }],
        [off + 350, { opacity: 0, transform: "translateY(0)" }],
        [19000, { opacity: 0 }]
      ]);
    }
    badge(document.getElementById("film-pass1"), 3300, 4300);
    badge(document.getElementById("film-fail"), 9500, 10600);
    badge(document.getElementById("film-pass2"), 16900, 18600);
    kf(document.getElementById("film-end"), [
      [0, { opacity: 0 }],
      [17300, { opacity: 0 }],
      [17900, { opacity: 1 }],
      [19000, { opacity: 1 }]
    ]);

    /* agent trace lines */
    var traceLis = document.querySelectorAll("#film-trace li");
    [10500, 11500, 12500, 13400].forEach(function (t, i) {
      kf(traceLis[i], [
        [0, { opacity: 0.18, transform: "translateY(4px)" }],
        [t, { opacity: 0.18, transform: "translateY(4px)" }],
        [t + 400, { opacity: 1, transform: "translateY(0)" }],
        [19000, { opacity: 1, transform: "translateY(0)" }]
      ]);
    });

    /* transport + master clock */
    var playBtn = document.getElementById("film-play");
    var scrub = document.getElementById("film-scrub");
    var luxEl = document.getElementById("film-lux");
    var tEl = document.getElementById("film-t");
    var statusEl = document.getElementById("film-status");
    var chapterBtns = Array.prototype.slice.call(root.querySelectorAll(".stage__chapters button"));

    var T = 0;
    var playing = false;
    var rafId = null;
    var lastTick = 0;
    var lastChapter = -1;
    var autoStarted = false;
    var autoPaused = false;

    function chapterAt(t) {
      var c = 0;
      for (var i = 0; i < CHAPTERS.length; i++) if (t >= CHAPTERS[i].t) c = i;
      return c;
    }

    function apply(t, announce) {
      T = Math.max(0, Math.min(DUR, t));
      for (var i = 0; i < anims.length; i++) anims[i].currentTime = T;
      if (window.mmFilm3D) window.mmFilm3D.seek(T);
      scrub.value = T;
      var lux = T < 3300 ? 240 : T > 6300 ? 18 : Math.round(240 + (18 - 240) * ((T - 3300) / 3000));
      luxEl.textContent = lux;
      tEl.textContent = (T / 1000).toFixed(1);
      var c = chapterAt(T);
      if (c !== lastChapter) {
        lastChapter = c;
        chapterBtns.forEach(function (b, i) {
          if (i === c) b.setAttribute("aria-current", "true");
          else b.removeAttribute("aria-current");
        });
        if (announce !== false) statusEl.textContent = "chapter: " + CHAPTERS[c].name;
      }
    }

    function setPlayLabel() {
      playBtn.textContent = playing ? "pause" : T >= DUR ? "replay" : "play";
    }

    function tick(now) {
      if (!playing) return;
      apply(T + (now - lastTick));
      lastTick = now;
      if (T >= DUR) {
        playing = false;
        setPlayLabel();
        return;
      }
      rafId = requestAnimationFrame(tick);
    }

    function play() {
      if (playing) return;
      if (T >= DUR) apply(0);
      playing = true;
      autoPaused = false;
      setPlayLabel();
      lastTick = performance.now();
      rafId = requestAnimationFrame(tick);
    }

    function pause() {
      playing = false;
      if (rafId) cancelAnimationFrame(rafId);
      setPlayLabel();
    }

    playBtn.addEventListener("click", function () {
      if (playing) pause();
      else play();
    });
    scrub.addEventListener("input", function () {
      pause();
      apply(+scrub.value);
    });
    chapterBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        apply(+b.dataset.t);
        if (playing) lastTick = performance.now();
      });
    });

    /* autoplay once on entry; pause offscreen (battery) */
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (e) {
            if (e.isIntersecting) {
              if (!autoStarted && !REDUCED) {
                autoStarted = true;
                play();
              } else if (autoPaused) {
                play();
              }
            } else if (playing) {
              autoPaused = true;
              pause();
            }
          });
        },
        { threshold: 0.45 }
      );
      io.observe(root);
    }

    /* initial frame: verdict still under reduced motion, opening frame otherwise */
    apply(REDUCED ? 18400 : 0, false);
    setPlayLabel();

    /* the 3D scene initializes lazily; push the current frame once it's up */
    window.addEventListener("mmfilm3d:ready", function () {
      apply(T, false);
    });

    /* dev hook: #t=8.8 seeks and pauses (used for pose verification) */
    if (location.hash.indexOf("#t=") === 0) {
      autoStarted = true;
      apply(parseFloat(location.hash.slice(3)) * 1000 || 0, false);
    }

    return { play: play, apply: apply };
  })();

  /* hero handoff: “watch a policy fail ↓” starts the film */
  var heroLink = document.querySelector('.link-cta[href="#run"]');
  if (heroLink && film) {
    heroLink.addEventListener("click", function () {
      setTimeout(function () {
        film.apply(0);
        film.play();
      }, 350);
    });
  }

  /* ── evaluation demo · run #1847 ────────────────────────────── */
  var matrix = document.getElementById("matrix");
  if (!matrix) return;

  var tally = document.getElementById("tally");
  var logEl = document.getElementById("log-lines");
  var tip = document.getElementById("matrix-tip");
  var status = document.getElementById("matrix-status");
  var btnReplay = document.getElementById("btn-replay");
  var btnCompare = document.getElementById("btn-compare");
  var panel = document.getElementById("eval-panel");

  var COLS = 16;
  var N = 256;
  var SHARD_BASE = 2048; /* shard 09/16 → scn-2048 … scn-2303 */

  var FAMILIES = [
    { name: "lighting", cols: [0, 2], param: function (r) { return "illum " + Math.round(12 + r * 340) + " lux"; } },
    { name: "friction", cols: [3, 5], param: function (r) { return "µ " + (0.18 + r * 0.74).toFixed(2); } },
    { name: "payload", cols: [6, 8], param: function (r) { return "payload " + (0.2 + r * 3.2).toFixed(1) + " kg"; } },
    { name: "occlusion", cols: [9, 11], param: function (r) { return "occlusion " + Math.round(5 + r * 65) + "%"; } },
    { name: "clutter", cols: [12, 13], param: function (r) { return Math.round(3 + r * 11) + " distractors"; } },
    { name: "actuator", cols: [14, 15], param: function (r) { return "lag " + Math.round(8 + r * 112) + " ms"; } }
  ];

  var TASKS = [
    "grasp mug from drying rack",
    "open top drawer",
    "place bowl in sink",
    "pour from kettle",
    "load dishwasher rack",
    "retrieve pan from hook",
    "wipe counter edge",
    "stack plates",
    "open overhead cabinet",
    "reach behind stockpot",
    "transfer eggs to bowl",
    "close drawer flush"
  ];

  /* featured failures — these three carry the story */
  var FEATURED = {
    2141: { fam: "lighting", task: "grasp mug from drying rack", why: "slip @ 2.4 s" },
    2210: { fam: "payload", task: "open top drawer", why: "gripper force limit" },
    2287: { fam: "clutter", task: "reach behind stockpot", why: "elbow collision" }
  };

  function familyOf(col) {
    for (var f = 0; f < FAMILIES.length; f++) {
      if (col >= FAMILIES[f].cols[0] && col <= FAMILIES[f].cols[1]) return FAMILIES[f];
    }
    return FAMILIES[0];
  }

  /* build the 256 scenarios, deterministically */
  var cells = [];
  (function build() {
    var r = rng(20260718);

    /* pick featured cell positions inside their family bands */
    var featuredCells = { 2141: 1 * COLS + 5, 2210: 9 * COLS + 7, 2287: 3 * COLS + 12 };
    /* row*COLS+col → col 5 = lighting? col 5 is friction; fix: lighting cols 0–2 */
    featuredCells = { 2141: 5 * COLS + 1, 2210: 9 * COLS + 7, 2287: 3 * COLS + 12 };

    var featuredByIdx = {};
    Object.keys(featuredCells).forEach(function (id) {
      featuredByIdx[featuredCells[id]] = +id;
    });

    /* id pool: 2048…2303 minus featured, seeded shuffle */
    var pool = [];
    for (var id = SHARD_BASE; id < SHARD_BASE + N; id++) {
      if (!FEATURED[id]) pool.push(id);
    }
    for (var s = pool.length - 1; s > 0; s--) {
      var j = Math.floor(r() * (s + 1));
      var t = pool[s];
      pool[s] = pool[j];
      pool[j] = t;
    }

    /* v42: 15 fails (3 featured + 12 drawn) · v41: those 12 + 13 fixed */
    var extraFail = [];
    var fixedIdx = [];
    while (extraFail.length < 12) {
      var c = Math.floor(r() * N);
      if (!featuredByIdx[c] && extraFail.indexOf(c) === -1) extraFail.push(c);
    }
    while (fixedIdx.length < 13) {
      var c2 = Math.floor(r() * N);
      if (!featuredByIdx[c2] && extraFail.indexOf(c2) === -1 && fixedIdx.indexOf(c2) === -1) fixedIdx.push(c2);
    }

    var p = 0;
    for (var idx = 0; idx < N; idx++) {
      var col = idx % COLS;
      var fam = familyOf(col);
      var fid = featuredByIdx[idx];
      var scnId = fid || pool[p++];
      var featured = FEATURED[fid];
      var fails42 = !!featured || extraFail.indexOf(idx) !== -1;
      /* regression = payload featured cell + 2 nearby payload fails */
      var regression = fid === 2210 || (fails42 && !featured && fam.name === "payload" && extraFail.indexOf(idx) < 2);
      cells.push({
        idx: idx,
        id: scnId,
        fam: fam.name,
        task: featured ? featured.task : TASKS[Math.floor(r() * TASKS.length)],
        param: featured && featured.fam === "lighting" ? "illum 18 lux" : fam.param(r()),
        why: featured ? featured.why : "timeout @ " + (2 + r() * 26).toFixed(1) + " s",
        fail42: fails42,
        fail41: (fails42 && !regression) || fixedIdx.indexOf(idx) !== -1,
        regression: regression,
        dur: (1.4 + r() * 3.2).toFixed(1)
      });
    }
  })();

  /* dom cells */
  var frag = document.createDocumentFragment();
  cells.forEach(function (c) {
    var el = document.createElement("span");
    el.className = "cell";
    el.dataset.idx = c.idx;
    frag.appendChild(el);
    c.el = el;
  });
  matrix.appendChild(frag);

  /* fill order — seeded shuffle so the matrix fills scattered, like shards landing */
  var order = cells.map(function (c) {
    return c.idx;
  });
  (function () {
    var r = rng(1847);
    for (var s = order.length - 1; s > 0; s--) {
      var j = Math.floor(r() * (s + 1));
      var t = order[s];
      order[s] = order[j];
      order[j] = t;
    }
  })();

  /* log scripts — [progress fraction, css class, text, refScn] */
  var RUN_SCRIPT = [
    [0, "", "▸ run #1847 · grasp-v42 · suite kitchen-v2"],
    [0.02, "", "▸ 4,096 scenarios · 16 shards · seed 20260718"],
    [0.18, "is-fail", "✗ scn-2141 · illum 18 lux · grasp mug from drying rack · slip @ 2.4 s", 2141],
    [0.42, "is-fail", "✗ scn-2210 · payload 2.4 kg · open top drawer · gripper force limit", 2210],
    [0.55, "is-fail", "✗ scn-2287 · 11 distractors · reach behind stockpot · elbow collision", 2287],
    [0.65, "is-agent", "replaying scn-2141 · sweeping illumination 12 → 80 lux"],
    [0.75, "is-agent", "cause: wrist-cam exposure saturates below 25 lux"],
    [0.83, "is-agent", "wrote scn-2141-min · queued 24 adjacent scenarios"],
    [0.92, "", "✗ 238 failures across all shards · every one queued for investigation"],
    [1, "is-verdict", "verdict · pass 94.2% ± 0.7 · 3 regressions vs v41 · blocked"]
  ];

  var DIFF_SCRIPT = [
    [0, "", "▸ diff grasp-v41 → grasp-v42 · same seeds, same suite"],
    [0.15, "", "+212 scenarios fixed · lighting & occlusion families"],
    [0.3, "is-fail", "✗ 3 new failures · all payload above 2.0 kg", 2210],
    [0.5, "is-agent", "bisected to commit 8f3c2 · gripper force ceiling lowered"],
    [0.7, "is-agent", "repro attached · scn-2210-min · fix suggested in report"],
    [1, "is-verdict", "verdict · improvement with regressions · hold for fix"]
  ];

  var mode = "run"; /* run | diff */
  var runDone = false;
  var raf = null;
  var sweepRaf = null;

  var runChip = document.getElementById("run-chip");

  function setChip(state, label) {
    if (!runChip) return;
    if (state) runChip.dataset.state = state;
    else runChip.removeAttribute("data-state");
    runChip.querySelector("span").textContent = label;
  }

  function setReplayBusy(busy) {
    btnReplay.disabled = busy;
    btnReplay.textContent = busy ? "running…" : "replay run";
  }

  function cancelTimers() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = null;
    }
    if (sweepRaf) {
      cancelAnimationFrame(sweepRaf);
      sweepRaf = null;
    }
  }

  function logLine(entry) {
    var li = document.createElement("li");
    if (entry[1]) li.className = entry[1];
    li.textContent = entry[2];
    if (entry[3]) li.dataset.scn = entry[3];
    logEl.appendChild(li);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function paintRunFinal() {
    cells.forEach(function (c) {
      c.el.className = "cell " + (c.fail42 ? "is-fail" : "is-pass");
    });
    tally.textContent = nf.format(4096);
  }

  function paintDiff() {
    cells.forEach(function (c) {
      var cls = "cell ";
      if (c.regression) cls += "is-fail";
      else if (c.fail41 && !c.fail42) cls += "is-fixed";
      else if (c.fail42) cls += "is-fail";
      else cls += "is-pass";
      c.el.className = cls;
    });
  }

  function renderLog(script) {
    logEl.innerHTML = "";
    script.forEach(logLine);
  }

  function stopRun() {
    cancelTimers();
  }

  function startRun() {
    cancelTimers();
    closeDossier(false);
    mode = "run";
    runDone = false;
    btnCompare.setAttribute("aria-pressed", "false");
    logEl.innerHTML = "";
    cells.forEach(function (c) {
      c.el.className = "cell";
    });
    tally.textContent = "0";

    if (REDUCED) {
      paintRunFinal();
      renderLog(RUN_SCRIPT);
      runDone = true;
      setChip("blocked", "blocked");
      setReplayBusy(false);
      status.textContent = "run complete: pass 94.2%, 3 regressions versus v41, release blocked.";
      return;
    }

    setChip("running", "running");
    setReplayBusy(true);

    var launched = 0;
    var resolved = 0;
    var frameNo = 0;
    var scriptAt = 0;
    var pending = []; /* FIFO frontier: launched (brass) → resolved a few frames later */
    var LAUNCH = 2;
    var LAG = 5;

    function frame() {
      frameNo++;
      var burst = Math.min(LAUNCH, N - launched);
      for (var k = 0; k < burst; k++) {
        var c = cells[order[launched]];
        c.el.className = "cell is-run";
        pending.push({ c: c, due: frameNo + LAG });
        launched++;
      }
      while (pending.length && pending[0].due <= frameNo) {
        var p = pending.shift();
        p.c.el.className = "cell " + (p.c.fail42 ? "is-fail" : "is-pass");
        resolved++;
      }
      tally.textContent = nf.format(Math.round((resolved / N) * 4096));
      var progress = resolved / N;
      while (scriptAt < RUN_SCRIPT.length && RUN_SCRIPT[scriptAt][0] <= progress) {
        logLine(RUN_SCRIPT[scriptAt]);
        scriptAt++;
      }
      if (resolved < N) {
        raf = requestAnimationFrame(frame);
      } else {
        while (scriptAt < RUN_SCRIPT.length) logLine(RUN_SCRIPT[scriptAt++]);
        runDone = true;
        raf = null;
        setChip("blocked", "blocked");
        setReplayBusy(false);
        status.textContent = "run complete: pass 94.2%, 3 regressions versus v41, release blocked.";
      }
    }
    raf = requestAnimationFrame(frame);
  }

  function showDiff() {
    cancelTimers();
    closeDossier(false);
    mode = "diff";
    btnCompare.setAttribute("aria-pressed", "true");
    setChip("diff", "diff v41 → v42");
    setReplayBusy(false);
    tally.textContent = nf.format(4096);
    renderLog(DIFF_SCRIPT);
    status.textContent = "diff view: 212 scenarios fixed, 3 new payload failures versus v41.";

    if (REDUCED) {
      paintDiff();
      return;
    }

    /* left→right column sweep, 16 columns × 25 ms */
    var start = performance.now();
    var painted = 0;
    function sweep(now) {
      var col = Math.min(COLS, Math.floor((now - start) / 25) + 1);
      while (painted < col) {
        for (var r = 0; r < N / COLS; r++) {
          var c = cells[r * COLS + painted];
          var cls = "cell ";
          if (c.regression) cls += "is-fail";
          else if (c.fail41 && !c.fail42) cls += "is-fixed";
          else if (c.fail42) cls += "is-fail";
          else cls += "is-pass";
          c.el.className = cls;
        }
        painted++;
      }
      if (painted < COLS) sweepRaf = requestAnimationFrame(sweep);
      else sweepRaf = null;
    }
    sweepRaf = requestAnimationFrame(sweep);
  }

  function showRun() {
    cancelTimers();
    closeDossier(false);
    mode = "run";
    btnCompare.setAttribute("aria-pressed", "false");
    if (runDone) {
      paintRunFinal();
      renderLog(RUN_SCRIPT);
      setChip("blocked", "blocked");
    } else {
      startRun();
    }
  }

  btnReplay.addEventListener("click", startRun);
  btnCompare.addEventListener("click", function () {
    if (mode === "diff") showRun();
    else showDiff();
  });

  /* start when the panel first enters the viewport */
  if ("IntersectionObserver" in window && !REDUCED) {
    var started = false;
    var panelObs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting && !started) {
            started = true;
            startRun();
            panelObs.disconnect();
          }
        });
      },
      { threshold: 0.3 }
    );
    panelObs.observe(panel);
  } else {
    startRun();
  }

  /* ── inspect: tooltip + click-to-investigation + arrow keys ── */
  var hot = -1;

  function cellText(c) {
    var state = mode === "diff" ? (c.regression ? "REGRESSION" : c.fail41 && !c.fail42 ? "FIXED vs v41" : c.fail42 ? "FAIL" : "PASS") : c.fail42 ? "FAIL · " + c.why : "PASS · " + c.dur + " s";
    return "scn-" + c.id + " · " + c.param + "\n" + c.task + " · " + state;
  }

  function showTip(c) {
    tip.textContent = cellText(c);
    tip.hidden = false;
    var wrap = matrix.parentElement.getBoundingClientRect();
    var box = c.el.getBoundingClientRect();
    var x = box.left - wrap.left + box.width + 8;
    var y = box.top - wrap.top - 4;
    tip.style.left = "0px";
    tip.style.top = "0px";
    var tw = tip.offsetWidth;
    if (x + tw > wrap.width - 12) x = box.left - wrap.left - tw - 8;
    tip.style.left = Math.max(6, x) + "px";
    tip.style.top = Math.max(6, y) + "px";
  }

  function hideTip() {
    tip.hidden = true;
  }

  function setHot(idx, announce) {
    if (hot >= 0) cells[hot].el.classList.remove("is-hot");
    hot = idx;
    if (hot >= 0) {
      cells[hot].el.classList.add("is-hot");
      showTip(cells[hot]);
      if (announce) status.textContent = cellText(cells[hot]).replace("\n", ". ");
    } else {
      hideTip();
    }
  }

  /* ── investigation dossier · overlays the log, zero layout shift ── */
  var dossierEl = document.getElementById("dossier");
  var dossierTitle = document.getElementById("dossier-title");
  var dossierMeta = document.getElementById("dossier-meta");
  var dossierTrace = document.getElementById("dossier-trace");
  var dossierClose = document.getElementById("dossier-close");

  var FEATURED_TRACES = {
    2141: [
      ["replay", "scn-2141 · grasp mug from drying rack"],
      ["sweep", "illum 12 → 80 lux · fails below 25"],
      ["cause", "wrist-cam exposure saturates under 25 lux"],
      ["repro", "scn-2141-min · 24 adjacent queued"]
    ],
    2210: [
      ["replay", "scn-2210 · open top drawer @ 2.4 kg"],
      ["bisect", "commit 8f3c2 · gripper force ceiling lowered"],
      ["cause", "force ceiling 18 n under 2 kg payloads"],
      ["repro", "scn-2210-min · fix suggested in report"]
    ],
    2287: [
      ["replay", "scn-2287 · reach behind stockpot"],
      ["sweep", "clearance 24 → 6 mm · fails below 9"],
      ["cause", "elbow swept volume clips the stockpot"],
      ["repro", "scn-2287-min · 12 adjacent queued"]
    ]
  };

  var FAMILY_TRACES = {
    lighting: ["illum 12 → 80 lux · fails below {v}", "exposure saturation on the wrist-cam"],
    friction: ["µ 0.2 → 0.9 · fails below {v}", "grip torque margin too thin at low µ"],
    payload: ["payload 0.5 → 3.2 kg · fails above {v} kg", "gripper force ceiling reached"],
    occlusion: ["occlusion 5 → 70% · fails above {v}%", "target lost, no re-acquire behavior"],
    clutter: ["clearance 24 → 6 mm · fails below {v} mm", "elbow swept volume clips a distractor"],
    actuator: ["lag 8 → 120 ms · fails above {v} ms", "stale observation at contact time"]
  };

  function traceFor(c) {
    if (FEATURED_TRACES[c.id]) return FEATURED_TRACES[c.id];
    var r = rng(0x9e3779b9 ^ c.id); /* fresh rng per call — call-order independent */
    var fam = FAMILY_TRACES[c.fam];
    var v = c.fam === "lighting" ? Math.round(15 + r() * 30)
      : c.fam === "friction" ? (0.25 + r() * 0.3).toFixed(2)
      : c.fam === "payload" ? (1.8 + r() * 1.2).toFixed(1)
      : c.fam === "occlusion" ? Math.round(35 + r() * 30)
      : c.fam === "clutter" ? Math.round(7 + r() * 8)
      : Math.round(50 + r() * 60);
    var adjacent = 12 + Math.floor(r() * 20);
    return [
      ["replay", "scn-" + c.id + " · " + c.task],
      ["sweep", fam[0].replace("{v}", v)],
      ["cause", fam[1]],
      ["repro", "scn-" + c.id + "-min · " + adjacent + " adjacent queued"]
    ];
  }

  function openDossier(c) {
    dossierTitle.textContent = "scn-" + c.id + " · investigation";
    dossierMeta.textContent = c.param + " · " + c.task + " · " + c.why;
    dossierTrace.innerHTML = "";
    traceFor(c).forEach(function (line) {
      var li = document.createElement("li");
      var tag = document.createElement("span");
      tag.className = "t-tag";
      tag.textContent = line[0];
      li.appendChild(tag);
      li.appendChild(document.createTextNode(line[1]));
      dossierTrace.appendChild(li);
    });
    hideTip();
    dossierEl.hidden = false;
    requestAnimationFrame(function () {
      dossierEl.classList.add("is-open");
    });
    dossierClose.focus({ preventScroll: true });
    status.textContent = "investigation open for scn-" + c.id + ". " + c.why + ".";
  }

  function closeDossier(refocus) {
    if (!dossierEl || dossierEl.hidden) return;
    dossierEl.hidden = true;
    dossierEl.classList.remove("is-open");
    if (refocus) {
      matrix.focus({ preventScroll: true });
      status.textContent = "investigation closed.";
    }
  }

  dossierClose.addEventListener("click", function () {
    closeDossier(true);
  });
  dossierEl.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      ev.stopPropagation();
      closeDossier(true);
    }
  });

  matrix.addEventListener("mousemove", function (ev) {
    var t = ev.target;
    if (t.classList && t.classList.contains("cell")) {
      setHot(+t.dataset.idx, false);
    }
  });
  matrix.addEventListener("mouseleave", function () {
    setHot(-1, false);
  });
  matrix.addEventListener("click", function (ev) {
    var t = ev.target;
    if (t.classList && t.classList.contains("cell")) {
      var c = cells[+t.dataset.idx];
      setHot(c.idx, true);
      if (c.fail42 || c.regression) openDossier(c);
      else closeDossier(false);
    }
  });
  matrix.addEventListener("keydown", function (ev) {
    var k = ev.key;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " ", "Escape"].indexOf(k) === -1) return;
    ev.preventDefault();
    if (k === "Escape") {
      if (!dossierEl.hidden) {
        closeDossier(true);
        return;
      }
      setHot(-1, false);
      return;
    }
    if (k === "Enter" || k === " ") {
      if (hot >= 0 && (cells[hot].fail42 || cells[hot].regression)) openDossier(cells[hot]);
      return;
    }
    var next = hot < 0 ? 0 : hot + (k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : k === "ArrowUp" ? -COLS : COLS);
    if (next < 0) next = 0;
    if (next > N - 1) next = N - 1;
    setHot(next, true);
  });
  matrix.addEventListener("blur", function () {
    setHot(-1, false);
  });
})();
