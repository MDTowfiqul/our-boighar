/* Our Boighar — dedicated full-screen quiz page (/quiz/?book=<slug>),
   separate section like the Our Deen Space app. Answers never ship to
   the browser: each tap is checked via POST /api/quiz/:slug/check.
   No external CDN. */
(function () {
  'use strict';
  var script = document.currentScript;
  var API_BASE = (script && script.getAttribute('data-api-base')) ||
    (window.OB_CONFIG && window.OB_CONFIG.apiBase) ||
    'https://our-boighar-api.towfiqulislam1010.workers.dev';
  var BASEURL = (script && script.getAttribute('data-baseurl')) ||
    (window.OB_CONFIG && window.OB_CONFIG.baseurl) ||
    (location.pathname.indexOf('/our-boighar/') === 0 ? '/our-boighar' : '');
  var BN = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  function bn(n) { return String(n).replace(/[0-9]/g, function (d) { return BN[d]; }); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function token() { try { return localStorage.getItem('ob_api_token') || ''; } catch (e) { return ''; } }
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return bn(m) + ':' + bn(('0' + s).slice(-2));
  }
  function absUrl(url) {
    if (!url) return '';
    if (/^https?:\/\//.test(url)) return url;
    if (url.indexOf('/api/') === 0) return API_BASE + url;
    return url;
  }
  function readerUrl(file, title) {
    return BASEURL + '/reader.html?file=' + encodeURIComponent(absUrl(file)) +
      '&title=' + encodeURIComponent(title || '');
  }
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (token()) headers['Authorization'] = 'Bearer ' + token();
    return fetch(API_BASE + path, {
      method: opts.method || 'GET', headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) { var e = new Error((d && (d.error || d.message)) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return d;
      });
    });
  }

  /* ---------- styles (scoped, dark-aware) ---------- */
  var CSS = [
    '.obx{--obx-green:#006400;--obx-bg:#f4f8f0;--obx-fg:#1d2b1a;--obx-muted:#5c6e58;--obx-border:#cfe0c4;--obx-soft:#e9f2e2;--obx-card:#fffef8;--obx-red:#bf0000;--obx-gold:#b8860b;--obx-good:#128a2e;--obx-good-bg:#dcf3dc;--obx-bad:#bf0000;--obx-bad-bg:#fbe3de;font-family:inherit;color:var(--obx-fg)}',
    '.obx.obx-dark{--obx-bg:#0a1a0e;--obx-fg:#eef5e6;--obx-muted:#a8bfa4;--obx-border:#27502f;--obx-soft:#1a3524;--obx-card:#12261a;--obx-red:#f08a7d;--obx-gold:#d9b23c;--obx-good:#4ade80;--obx-good-bg:#0e3d22;--obx-bad:#f08a7d;--obx-bad-bg:#47241f}',
    '.obx-buttons{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}',
    '.obx-btn{flex:1 1 150px;padding:13px 10px;border-radius:12px;border:2px solid var(--obx-green);background:var(--obx-green);color:#fff;font-weight:700;font-size:16px;cursor:pointer;text-align:center;text-decoration:none;line-height:1.35}',
    '.obx-btn.obx-alt{background:var(--obx-bg);color:var(--obx-green)}',
    '.obx.obx-dark .obx-btn.obx-alt{color:#7fc97f;border-color:#7fc97f}',
    '.obx-btn[disabled]{opacity:.42;cursor:not-allowed}',
    '.obx-cross{margin:6px 0 16px;font-size:15px}',
    '.obx-cross a{color:var(--obx-green);font-weight:700}',
    '.obx.obx-dark .obx-cross a{color:#7fc97f}',
    '.obx-page{min-height:100dvh;background:var(--obx-bg)}',
        '.obx-modal{background:var(--obx-bg);color:var(--obx-fg);width:100%;max-width:640px;margin:0 auto;min-height:100dvh;padding:18px 16px 28px;box-sizing:border-box}',
        '.obx-banner{background-color:#063d1e;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2772%27 height=%2772%27 viewBox=%270 0 72 72%27%3E%3Cg fill=%27none%27 stroke=%27%23ffffff%27 stroke-opacity=%270.13%27%3E%3Crect x=%2718%27 y=%2718%27 width=%2736%27 height=%2736%27/%3E%3Crect x=%2718%27 y=%2718%27 width=%2736%27 height=%2736%27 transform=%27rotate(45 36 36)%27/%3E%3Ccircle cx=%2736%27 cy=%2736%27 r=%274%27/%3E%3C/g%3E%3C/svg%3E");color:#fff;padding:34px 22px 28px;border-radius:24px;position:relative;overflow:hidden;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.35)}',
    '.obx-banner:before{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,.28) 100%)}',
    '.obx-banner>*{position:relative;z-index:1}',
    '.obx-banner-icon{margin:0 auto 6px;display:flex;align-items:center;justify-content:center}',
    '.obx-banner-icon svg{width:54px;height:54px;stroke:#e3c565;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-ornament{color:#e3c565;letter-spacing:8px;font-size:15px;margin:2px 0 8px;text-indent:8px}',
    '.obx-banner h2{margin:0;font-size:30px;line-height:1.4;font-weight:800;color:#fff}',
    '.obx-banner p{margin:6px 0 0;color:#d7e8dc;font-size:16px}',
    '.obx-pill{display:inline-block;margin-top:16px;background:rgba(0,0,0,.38);border:1px solid rgba(255,255,255,.14);color:#fff;border-radius:99px;padding:7px 20px;font-size:15px;font-weight:700}',
    '.obx-back{position:absolute;top:14px;left:14px;z-index:2;background:rgba(0,0,0,.35);color:#fff;border-radius:99px;padding:6px 14px;font-size:14px;font-weight:700;text-decoration:none}',
    '.obx-back.obx-back-home{left:auto;right:14px}',
    '.obx-nav{display:flex;justify-content:space-between;gap:10px;margin:0 0 14px}',
    '.obx-nav a{display:inline-flex;align-items:center;gap:6px;background:var(--obx-card);border:1.5px solid var(--obx-border);color:var(--obx-green);border-radius:99px;padding:7px 16px;font-size:14.5px;font-weight:800;text-decoration:none}',
    '.obx.obx-dark .obx-nav a{color:#7fc97f;border-color:#27502f}',
    '.obx-nav-row{display:flex;gap:10px;margin-top:10px}',
    '.obx-nav-row a{flex:1;padding:13px 8px;border-radius:14px;border:2px solid var(--obx-green);color:var(--obx-green);font-size:16px;font-weight:800;text-align:center;text-decoration:none;background:var(--obx-card)}',
    '.obx.obx-dark .obx-nav-row a{color:#7fc97f;border-color:#2fbf71}',
    '.obx-body{padding:18px 0 6px}',
    '.obx-card{border:1px solid var(--obx-border);background:var(--obx-card);border-radius:24px;padding:20px 22px;margin:0 0 18px;font-size:16px;line-height:1.7}',
    '.obx-rule{display:flex;gap:14px;align-items:flex-start;padding:11px 0}',
    '.obx-rule:last-child{padding-bottom:2px}',
    '.obx-rule:first-child{padding-top:2px}',
    '.obx-rule-ic{flex:0 0 26px;width:26px;height:26px;margin-top:3px;display:flex;align-items:center;justify-content:center}',
    '.obx-rule-ic svg{width:24px;height:24px;stroke:#2fbf71;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-rule-ic.obx-gold-ic svg{stroke:#d9a92c;fill:rgba(217,169,44,.18)}',
    '.obx-rule p{margin:0;color:var(--obx-muted);font-size:16px;line-height:1.65}',
    '.obx-rule p b{color:var(--obx-fg)}',
    '.obx-rule>b{display:block}',
    '.obx-rule span{color:var(--obx-muted);font-size:14px;line-height:1.55}',
    '.obx-card h3{margin:0 0 6px;font-size:16px;color:var(--obx-green)}',
    '.obx.obx-dark .obx-card h3{color:#7fc97f}',
    '.obx-start{width:100%;padding:17px;border:0;border-radius:16px;background:#22c55e;color:#fff;font-size:19px;font-weight:800;cursor:pointer;box-shadow:0 8px 22px rgba(34,197,94,.30)}',
    '.obx-chapter{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:var(--obx-card);color:var(--obx-fg);border:1px solid var(--obx-border);border-radius:16px;padding:13px 15px;margin:0 0 9px;font-size:15.5px;cursor:pointer}',
    '.obx-ch-num{flex:0 0 30px;width:30px;height:30px;border-radius:50%;background:var(--obx-soft);color:var(--obx-green);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:14px}',
    '.obx.obx-dark .obx-ch-num{color:#7fc97f}',
    '.obx-ch-arrow{margin-left:auto;color:var(--obx-muted);font-weight:700}',
    '.obx-ch-more{width:100%;padding:13px;border:1.5px dashed var(--obx-green);border-radius:16px;background:var(--obx-soft);color:var(--obx-green);font-size:15.5px;font-weight:800;cursor:pointer;margin:2px 0 9px}',
    '.obx.obx-dark .obx-ch-more{color:#7fc97f;border-color:#2fbf71}',
    '.obx-lb-row{display:flex;align-items:center;gap:11px;border:1px solid var(--obx-border);background:var(--obx-card);border-radius:16px;padding:12px 15px;margin:0 0 9px;font-size:15.5px}',
    '.obx-lb-rank{flex:0 0 32px;width:32px;height:32px;border-radius:50%;background:var(--obx-soft);color:var(--obx-green);font-weight:800;display:flex;align-items:center;justify-content:center}',
    '.obx-lb-row.obx-top1 .obx-lb-rank{background:#f6c453;color:#5c4300}',
    '.obx-lb-row.obx-top2 .obx-lb-rank{background:#d9dee3;color:#3d454d}',
    '.obx-lb-row.obx-top3 .obx-lb-rank{background:#e0aa7e;color:#5c3a17}',
    '.obx-lb-name{font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.obx-lb-you-badge{background:var(--obx-green);color:#fff;border-radius:99px;padding:1px 9px;font-size:12px;font-weight:800;margin-left:6px;vertical-align:2px}',
    '.obx-lb-row.obx-you{border-color:var(--obx-green);background:var(--obx-soft);box-shadow:0 0 0 1.5px var(--obx-green)}',
    '.obx-lb-score{font-weight:800;color:var(--obx-green)}',
    '.obx.obx-dark .obx-lb-score{color:#7fc97f}',
    '.obx-lb-time{color:var(--obx-muted);font-size:13.5px}',
    '.obx-lb-empty{text-align:center;border:1.5px dashed #2c6b45;background:var(--obx-card);border-radius:24px;padding:34px 24px;color:var(--obx-muted);font-size:16px;line-height:1.65}',
    '.obx-lb-empty svg{width:52px;height:52px;stroke:#d9a92c;fill:rgba(217,169,44,.16);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;margin-bottom:10px}',
    '.obx-lb-empty b{display:block;color:var(--obx-fg);font-size:21px;margin-bottom:8px}',
    '.obx-progress{height:11px;background:var(--obx-soft);border:1px solid var(--obx-border);border-radius:99px;overflow:hidden;margin:0 0 14px}',
    '.obx-progress i{display:block;height:100%;background:#22c55e;border-radius:99px;transition:width .35s}',
    '.obx-meta{display:flex;justify-content:space-between;gap:8px;font-size:14px;color:var(--obx-muted);margin:0 0 14px;flex-wrap:wrap}',
    '.obx-stat{display:inline-flex;align-items:center;gap:6px;background:var(--obx-card);border:1px solid var(--obx-border);border-radius:99px;padding:6px 14px;font-weight:700;color:var(--obx-fg)}',
    '.obx-stat svg{width:15px;height:15px;stroke:var(--obx-green);fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-stat.obx-flame svg{stroke:#e8590c;fill:#ffa94d}',
    '.obx-q{font-size:18px;font-weight:700;line-height:1.6;margin:0 0 14px}',
    '.obx-opt{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:var(--obx-card);color:var(--obx-fg);border:1.5px solid var(--obx-border);border-radius:16px;padding:14px 16px;margin:0 0 12px;font-size:17px;font-weight:600;cursor:pointer;line-height:1.5;min-height:56px;box-shadow:0 3px 0 var(--obx-border)}',
    '.obx-opt-badge{flex:0 0 36px;width:36px;height:36px;border-radius:12px;background:var(--obx-soft);color:#2fa84f;font-weight:800;font-size:16px;display:flex;align-items:center;justify-content:center}',
    '.obx-opt-badge svg{width:20px;height:20px;stroke:#fff;fill:none;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}',
    '.obx.obx-dark .obx-opt-badge{color:#7fc97f}',
    '.obx-opt.obx-correct{border-color:var(--obx-good);background:var(--obx-good-bg);font-weight:700;box-shadow:0 3px 0 var(--obx-good)}',
    '.obx-opt.obx-correct .obx-opt-badge{background:var(--obx-good);color:#fff}',
    '.obx-opt.obx-wrong{border-color:var(--obx-bad);background:var(--obx-bad-bg);font-weight:700;box-shadow:0 3px 0 var(--obx-bad)}',
    '.obx-opt.obx-wrong .obx-opt-badge{background:var(--obx-bad);color:#fff}',
    '.obx-opt[disabled]{cursor:default}',
    '.obx-feedback{border-radius:20px;padding:16px 18px;margin:6px 0 14px;font-size:15.5px;line-height:1.7;border:2px solid var(--obx-good);background:var(--obx-good-bg)}',
    '.obx-feedback.obx-bad{border-color:var(--obx-bad);background:var(--obx-bad-bg)}',
    '.obx-feedback h4{margin:0 0 5px;font-size:16.5px;color:var(--obx-green)}',
    '.obx.obx-dark .obx-feedback h4{color:#7fc97f}',
    '.obx-feedback.obx-bad h4{color:var(--obx-red)}',
    '.obx-ref{color:#8b0000;font-weight:700}',
    '.obx-ref.obx-ref-hadith{color:#2e5f8a}',
    '.obx.obx-dark .obx-ref{color:#ff9e9e}',
    '.obx.obx-dark .obx-ref.obx-ref-hadith{color:#90caf9}',
    '.obx-next{width:100%;padding:15px;border:0;border-radius:14px;background:#22c55e;color:#fff;font-size:17px;font-weight:800;cursor:pointer}',
    '.obx-ghost{width:100%;padding:11px;border:1.5px solid var(--obx-border);border-radius:12px;background:transparent;color:var(--obx-fg);font-size:15px;font-weight:700;cursor:pointer;margin-top:9px}',
    '.obx-trophy{width:74px;height:74px;margin:4px auto 8px;background:var(--obx-soft);border:1.5px solid var(--obx-border);border-radius:50%;display:flex;align-items:center;justify-content:center}',
    '.obx-trophy svg{width:38px;height:38px;stroke:#e6a817;fill:#ffe8a3;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-score{font-size:40px;font-weight:800;text-align:center;color:var(--obx-green);margin:2px 0 8px}',
    '.obx.obx-dark .obx-score{color:#7fc97f}',
    '.obx-input{width:100%;box-sizing:border-box;padding:13px 15px;border:1.5px solid var(--obx-border);border-radius:13px;font-size:16px;background:var(--obx-card);color:var(--obx-fg);margin:0 0 10px}',
    '.obx-err{color:var(--obx-red);font-size:15px;line-height:1.6}',
    '.obx-sec-pick{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:var(--obx-card);color:var(--obx-fg);border:1.5px solid var(--obx-border);border-radius:16px;padding:14px 16px;margin:0 0 10px;font-size:16px;font-weight:700;cursor:pointer;line-height:1.5}',
    '.obx-sec-pick[aria-pressed="true"]{border-color:var(--obx-green);background:var(--obx-soft);box-shadow:0 0 0 1.5px var(--obx-green)}',
    '.obx-sec-count{margin-left:auto;color:var(--obx-muted);font-size:14px;font-weight:800;white-space:nowrap}',
    '.obx-sec-title{display:flex;align-items:center;gap:9px;font-size:20px;font-weight:800;margin:24px 0 6px;color:#2fbf71}',
    '.obx-sec-title svg{width:25px;height:25px;stroke:#d9a92c;fill:rgba(217,169,44,.16);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-sec-sub{color:var(--obx-muted);font-size:15px;margin:0 0 14px;line-height:1.6}',
    '@keyframes obx-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}',
    '@keyframes obx-pop{0%{opacity:0;transform:scale(.6)}60%{transform:scale(1.12)}100%{opacity:1;transform:scale(1)}}',
    '@keyframes obx-shake{0%,100%{transform:none}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-5px)}80%{transform:translateX(5px)}}',
    '@keyframes obx-flame{0%,100%{transform:scale(1) rotate(-2deg)}50%{transform:scale(1.15) rotate(2deg)}}',
    '.obx-rise{animation:obx-rise .35s ease-out}',
    '.obx-pop{animation:obx-pop .45s ease-out}',
    '.obx-opt.obx-shake{animation:obx-shake .45s}',
    '.obx-stat.obx-hot svg{stroke:#f97316;fill:#f97316;animation:obx-flame .9s infinite}',
    '.obx-opt.obx-dim{opacity:.55}',
    '.obx-topbar{display:flex;align-items:center;gap:10px}',
    '.obx-topbar .obx-progress{flex:1;margin:0;height:16px}',
    '@media (prefers-reduced-motion:reduce){.obx-rise,.obx-pop,.obx-opt.obx-shake,.obx-stat.obx-hot svg{animation:none}}',
    '.obx.obx-dark .obx-sec-title{color:#2fbf71}'
  ].join('\n');
  var styleEl = document.createElement('style');
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  function isDark() {
    if (document.documentElement.classList.contains('dark')) return true;
    try {
      var bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
      if (bg && bg.length >= 3) return (0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]) < 110;
    } catch (e) {}
    return false;
  }
  function paintDark(root) { root.classList.toggle('obx-dark', isDark()); }

  /* ---------- mount: dedicated quiz page ---------- */
  var mount = document.querySelector('[data-quiz-app], #ob-quiz-app');
  var slug = new URLSearchParams(location.search).get('book') || '';
  if (!mount) return;
  mount.classList.add('obx');
  paintDark(mount);
  new MutationObserver(function () { paintDark(mount); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  var extras = null;
  function bookUrl() { return BASEURL + '/books/' + encodeURIComponent(slug) + '/'; }
  function homeUrl() { return BASEURL + '/'; }
  function navBar() {
    return '<nav class="obx-nav" aria-label="নেভিগেশন">' +
      '<a href="' + esc(bookUrl()) + '">‹ বইয়ে ফিরুন</a>' +
      '<a href="' + esc(homeUrl()) + '">⌂ হোম</a></nav>';
  }
  function navRow() {
    return '<div class="obx-nav-row">' +
      '<a href="' + esc(bookUrl()) + '">‹ বইয়ে ফিরুন</a>' +
      '<a href="' + esc(homeUrl()) + '">⌂ হোমপেজ</a></div>';
  }
  if (!slug) {
    mount.innerHTML = '<div class="obx-body" style="padding:28px 20px"><p class="obx-err">কোন বইয়ের কুইজ তা দেওয়া হয়নি।</p>' +
      '<a class="obx-next" style="display:block;text-align:center;text-decoration:none" href="' + esc(BASEURL + '/') + '">বইঘরে ফিরুন</a></div>';
    return;
  }

  /* ---------- quiz section (full-screen page) ---------- */
  var quiz = null, leaderboard = null;
  var selectedSection = ''; // '' = সব প্রশ্ন (full run)
  var leaderboardBySection = {};
  function quizSections() {
    if (quiz && Array.isArray(quiz.sections) && quiz.sections.length) return quiz.sections;
    var out = [];
    ((quiz && quiz.questions) || []).forEach(function (q) {
      if (!q.section) return;
      var f = out.filter(function (x) { return x.name === q.section; })[0];
      if (f) f.count++; else out.push({ name: q.section, count: 1 });
    });
    return out;
  }
  function runQuestions() {
    return (quiz.questions || []).map(function (q, i) {
      return { q: q.q, options: q.options, ref: q.ref, refType: q.refType,
               section: q.section || null, index: (q.index != null ? q.index : i) };
    }).filter(function (q) { return !selectedSection || q.section === selectedSection; });
  }
  function sectionLabel() { return selectedSection || 'সব প্রশ্ন'; }
  var chaptersExpanded = false; // home সূচিপত্র: first 5 until সব অধ্যায় দেখুন
  var run = null; // {idx, answers, correct, streak, bestStreak, startedAt, pausedMs, pauseStart, timerId, finished}

  function elapsedSec() {
    if (!run) return 0;
    var ms = Date.now() - run.startedAt - run.pausedMs - (run.pauseStart ? Date.now() - run.pauseStart : 0);
    return Math.max(0, Math.floor(ms / 1000));
  }
  function pauseTimer() { if (run && !run.pauseStart && !run.finished) run.pauseStart = Date.now(); }
  function resumeTimer() {
    if (run && run.pauseStart) { run.pausedMs += Date.now() - run.pauseStart; run.pauseStart = null; }
  }
  function stopRun() {
    if (run && run.timerId) clearInterval(run.timerId);
    run = null;
  }

  var overlay = null, modal = null;
  function closeQuiz() { stopRun(); location.href = bookUrl(); }
  var ICON = {
    book: '<svg viewBox="0 0 24 24"><path d="M12 6c-1.8-1.6-4.2-2.4-8-2.4v14.6c3.8 0 6.2.8 8 2.4 1.8-1.6 4.2-2.4 8-2.4V3.6c-3.8 0-6.2.8-8 2.4z"/><path d="M12 6v14.6"/></svg>',
    check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    trophy: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.2 1.8 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.2-1.8 4-4 4"/></svg>',
    flame: '<svg viewBox="0 0 24 24"><path d="M12 22c4.4 0 7-2.8 7-6.8 0-3-1.9-5.4-3.4-7.2C14.2 6.3 13 4.6 13 2c-3 2-4.6 4.4-4.7 7-.9-.6-1.6-1.5-2-2.7C5.2 8 5 10 5 12.2 5 17.6 7.6 22 12 22z"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>'
  };

  function banner(sub) {
    var count = quiz && quiz.questions ? quiz.questions.length : (extras && extras.quiz_count);
    return '<div class="obx-banner"><a class="obx-back" href="' + esc(bookUrl()) + '">‹ বইয়ে ফিরুন</a>' +
      '<a class="obx-back obx-back-home" href="' + esc(homeUrl()) + '">⌂ হোম</a>' +
      '<div class="obx-banner-icon">' + ICON.book + '</div><div class="obx-ornament">✦✦✦</div>' +
      '<h2>' + esc((quiz && quiz.title) || (extras && extras.title) || '') + '</h2>' +
      '<p>' + esc((quiz && quiz.author) || (extras && extras.author) || '') + '</p>' +
      '<span class="obx-pill">বইভিত্তিক কুইজ' + (count ? ' · ' + bn(count) + 'টি প্রশ্ন' : '') +
      (sub ? ' · ' + esc(sub) : '') + '</span></div>';
  }
  function setView(html) {
    modal.innerHTML = html;
    paintDark(overlay);
    window.scrollTo(0, 0);
  }

  function leaderboardHtml(rows) {
    if (!rows || !rows.length) return '<div class="obx-lb-empty">' + ICON.trophy + '<b>এখনো কেউ খেলেনি!</b>কুইজটি শেষ করে প্রথম খেলোয়াড় হিসেবে লিডারবোর্ডের শীর্ষে নাম লেখান।</div>';
    var sorted = rows.slice().sort(function (a, b) {
      return (b.score - a.score) || ((a.time_seconds || 0) - (b.time_seconds || 0));
    });
    return sorted.map(function (r, i) {
      return '<div class="obx-lb-row' + (i < 3 ? ' obx-top' + (i + 1) : '') + (r.is_you ? ' obx-you' : '') + '">' +
        '<span class="obx-lb-rank">' + bn(i + 1) + '</span>' +
        '<span class="obx-lb-name">' + esc(r.display_name || 'অজ্ঞাত') +
        (r.is_you ? '<span class="obx-lb-you-badge">আপনি</span>' : '') + '</span>' +
        '<span class="obx-lb-score">' + bn(r.score) + '/' + bn(r.total) + '</span>' +
        '<span class="obx-lb-time">' + fmtTime(r.time_seconds || 0) + '</span></div>';
    }).join('');
  }

  /* Home সূচিপত্র collapses to the first 5 chapters so the leaderboard
     stays in view; mid-quiz সূচিপত্র (collapsible=false) shows the full
     list, since the reader opened it specifically to revise. */
  function chaptersHtml(collapsible) {
    var chs = (quiz && quiz.chapters) || [];
    if (!chs.length) return '';
    var LIMIT = 5;
    var shown = (collapsible && !chaptersExpanded) ? chs.slice(0, LIMIT) : chs;
    var html = '<h3 class="obx-sec-title">' + ICON.list + 'সূচিপত্র — অধ্যায় ধরে ঝালাই করুন</h3>' + shown.map(function (c, i) {
      return '<button type="button" class="obx-chapter" data-obx-chapter="' + i + '">' +
        '<span class="obx-ch-num">' + bn(i + 1) + '</span><span>' + esc(c.title || '') + '</span>' +
        '<span class="obx-ch-arrow">›</span></button>';
    }).join('');
    if (collapsible && chs.length > LIMIT) {
      html += '<button type="button" class="obx-ch-more" data-obx-ch-toggle aria-expanded="' + chaptersExpanded + '">' +
        (chaptersExpanded ? 'কম দেখুন ▴' : 'সব অধ্যায় দেখুন (' + bn(chs.length) + 'টি) ▾') + '</button>';
    }
    return html;
  }
  function bindChapters(backView) {
    modal.querySelectorAll('[data-obx-chapter]').forEach(function (btn) {
      btn.addEventListener('click', function () { chapterView(+btn.getAttribute('data-obx-chapter'), backView); });
    });
    var toggle = modal.querySelector('[data-obx-ch-toggle]');
    if (toggle) toggle.addEventListener('click', function () {
      chaptersExpanded = !chaptersExpanded;
      homeView();
      var sec = modal.querySelector('[data-obx-ch-toggle]');
      if (sec) sec.scrollIntoView({ block: 'center' });
    });
  }

  function sectionsHtml() {
    var secs = quizSections();
    if (!secs.length) return '';
    var total = quiz.questions.length;
    function pick(name, label, count) {
      return '<button type="button" class="obx-sec-pick" data-obx-section="' + esc(name) +
        '" aria-pressed="' + (selectedSection === name) + '"><span>' + esc(label) + '</span>' +
        '<span class="obx-sec-count">' + bn(count) + 'টি প্রশ্ন</span></button>';
    }
    return '<h3 class="obx-sec-title">' + ICON.list + 'অধ্যায় / বিষয় বেছে কুইজ খেলুন</h3>' +
      '<p class="obx-sec-sub">পুরো বই একসঙ্গে, অথবা শুধু একটি অধ্যায়/বিষয়ের প্রশ্ন। লিডারবোর্ড প্রতিটি অংশের জন্য আলাদা।</p>' +
      pick('', 'সব প্রশ্ন', total) +
      secs.map(function (x) { return pick(x.name, x.name, x.count); }).join('');
  }
  function homeView() {
    resumeTimer();
    var count = runQuestions().length;
    setView(banner() + '<div class="obx-body">' +
      '<div class="obx-card">' +
      '<div class="obx-rule"><span class="obx-rule-ic">' + ICON.check + '</span>' +
      '<p>প্রতিটি প্রশ্নে <b>৪টি অপশন</b> — সব প্রশ্ন সংক্ষেপিত সংস্করণ থেকে; উত্তর দিলেই সঙ্গে সঙ্গে সূত্রসহ ব্যাখ্যা দেখতে পাবেন।</p></div>' +
      '<div class="obx-rule"><span class="obx-rule-ic">' + ICON.clock + '</span>' +
      '<p>প্রথম প্রশ্ন থেকে <b>সময় গণনা</b> শুরু হবে, শেষ উত্তরেই থামবে।</p></div>' +
      '<div class="obx-rule"><span class="obx-rule-ic obx-gold-ic">' + ICON.trophy + '</span>' +
      '<p>লিডারবোর্ডে <b>বেশি স্কোর আগে</b>; সমান স্কোর হলে — বিশেষ করে ' + bn(count) + '/' + bn(count) + ' পেলে — <b>কম সময়ে শেষ করলেই র‍্যাংক এগিয়ে</b>।</p></div></div>' +
      sectionsHtml() +
      '<button type="button" class="obx-start" data-obx-start>▶ কুইজ শুরু করুন (' + esc(sectionLabel()) + ' · ' + bn(count) + 'টি)</button>' +
      chaptersHtml(true) +
      '<h3 class="obx-sec-title">' + ICON.trophy + 'লিডারবোর্ড — ' + esc(sectionLabel()) + '</h3>' +
      '<p class="obx-sec-sub">বেশি স্কোর আগে; সমান স্কোর হলে কম সময়ে শেষ করা খেলোয়াড়ই আগে।</p><div data-obx-lb>' +
      (leaderboard ? leaderboardHtml(leaderboard) : '<p>লোড হচ্ছে…</p>') + '</div></div>');
    modal.querySelector('[data-obx-start]').addEventListener('click', startRun);
    modal.querySelectorAll('[data-obx-section]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectedSection = btn.getAttribute('data-obx-section') || '';
        leaderboard = leaderboardBySection[selectedSection] || null;
        homeView();
        refreshLeaderboard();
      });
    });
    bindChapters(homeView);
  }

  function chapterView(i, backView) {
    pauseTimer();
    var c = (quiz.chapters || [])[i] || {};
    var points = Array.isArray(c.key_points) ? c.key_points : (c.key_points ? [c.key_points] : []);
    setView(banner('অধ্যায় ' + bn(i + 1)) + '<div class="obx-body">' +
      '<h3 class="obx-sec-title" style="margin-top:0">' + esc(c.title || '') + '</h3>' +
      (c.summary ? '<div class="obx-card"><h3>সংক্ষেপ</h3>' + esc(c.summary) + '</div>' : '') +
      (points.length ? '<div class="obx-card"><h3>মূল শিক্ষা</h3><ul style="margin:0;padding-left:20px">' +
        points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul></div>' : '') +
      (c.action ? '<div class="obx-card"><h3>আমল</h3>' + esc(c.action) + '</div>' : '') +
      '<button type="button" class="obx-next" data-obx-back>' +
      (run && !run.finished ? 'কুইজে ফিরুন' : 'ফিরে যান') + '</button>' + navRow() + '</div>');
    modal.querySelector('[data-obx-back]').addEventListener('click', function () {
      resumeTimer();
      (backView || homeView)();
    });
  }

  function startRun() {
    run = { idx: 0, answers: [], correct: 0, streak: 0, bestStreak: 0,
            section: selectedSection, questions: runQuestions(),
            startedAt: Date.now(), pausedMs: 0, pauseStart: null, timerId: null, finished: false };
    questionView();
  }

  function questionView() {
    resumeTimer();
    var total = run.questions.length;
    var q = run.questions[run.idx];
    setView('<div class="obx-body obx-rise" style="padding-top:6px">' + navBar() +
      '<div class="obx-topbar"><div class="obx-progress" role="progressbar" aria-label="অগ্রগতি: ' + bn(run.idx) + ' / ' + bn(total) + '"><i data-obx-progress style="width:' + Math.round(run.idx / total * 100) + '%"></i></div>' +
      '<span class="obx-stat obx-flame' + (run.streak >= 3 ? ' obx-hot' : '') + '" data-obx-streak>' + ICON.flame + bn(run.streak) + '</span>' +
      '<span class="obx-stat">' + ICON.clock + '<span data-obx-time>' + fmtTime(elapsedSec()) + '</span></span></div>' +
      '<p data-obx-qline style="margin:10px 0 0;font-size:14px;font-weight:700;color:var(--obx-muted)">' + esc(run.section || 'সব প্রশ্ন') + ' · প্রশ্ন ' + bn(run.idx + 1) + ' / ' + bn(total) + ' · স্কোর ' + bn(run.correct) + '</p>' +
      '<p class="obx-q" style="font-size:23px;margin-top:14px">' + esc(q.q || q.question || '') + '</p>' +
      '<div data-obx-opts>' + (q.options || []).map(function (o, i) {
        return '<button type="button" class="obx-opt" data-obx-opt="' + i + '" aria-label="অপশন ' + 'কখগঘ'[i] + ': ' + esc(o) + '">' +
          '<span class="obx-opt-badge">' + 'কখগঘ'[i] + '</span><span>' + esc(o) + '</span></button>';
      }).join('') + '</div>' +
      '<div data-obx-feedback></div>' +
      ((quiz.chapters || []).length
        ? '<button type="button" class="obx-ghost" data-obx-toc>সূচিপত্র দেখুন (সময় থামবে)</button>' : '') +
      '</div>');
    if (run.timerId) clearInterval(run.timerId);
    run.timerId = setInterval(function () {
      var t = modal && modal.querySelector('[data-obx-time]');
      if (t) t.textContent = fmtTime(elapsedSec());
    }, 500);
    modal.querySelectorAll('[data-obx-opt]').forEach(function (btn) {
      btn.addEventListener('click', function () { answer(+btn.getAttribute('data-obx-opt')); });
    });
    var toc = modal.querySelector('[data-obx-toc]');
    if (toc) toc.addEventListener('click', function () {
      pauseTimer();
      var back = function () { questionViewResume(); };
      setView(banner('সূচিপত্র') + '<div class="obx-body">' + chaptersHtml() +
        '<button type="button" class="obx-next" data-obx-back>কুইজে ফিরুন</button>' + navRow() + '</div>');
      bindChapters(back);
      modal.querySelector('[data-obx-back]').addEventListener('click', back);
    });
  }
  /* Returning from সূচিপত্র mid-question re-renders the same question;
     an already-answered question keeps its feedback via run.answered. */
  function questionViewResume() {
    var answered = run.answered;
    questionView();
    if (answered) showFeedback(answered.choice, answered.result, true);
  }

  function answer(choice) {
    var idx = run.idx;
    var opts = modal.querySelectorAll('[data-obx-opt]');
    opts.forEach(function (b) { b.disabled = true; });
    api('/api/quiz/' + encodeURIComponent(slug) + '/check', { method: 'POST', body: { index: run.questions[idx].index, answer: choice } })
      .then(function (r) {
        run.answers[idx] = choice;
        if (idx >= run.questions.length - 1 && !run.finalTime) run.finalTime = Math.max(1, elapsedSec());
        if (r.correct) { run.correct++; run.streak++; run.bestStreak = Math.max(run.bestStreak, run.streak); }
        else run.streak = 0;
        run.answered = { choice: choice, result: r };
        showFeedback(choice, r, false);
      })
      .catch(function (e) {
        opts.forEach(function (b) { b.disabled = false; });
        var fb = modal.querySelector('[data-obx-feedback]');
        if (fb) fb.innerHTML = '<div class="obx-feedback obx-err">উত্তর যাচাই করা যায়নি (' +
          esc(e.message) + ') — আবার অপশনে চাপ দিন।</div>';
      });
  }

  function showFeedback(choice, r, restored) {
    var total = run.questions.length;
    var opts = modal.querySelectorAll('[data-obx-opt]');
    opts.forEach(function (b, i) {
      b.disabled = true;
      var badge = b.querySelector('.obx-opt-badge');
      if (i === r.correct_index) { b.classList.add('obx-correct'); if (badge) badge.innerHTML = ICON.check; }
      else if (i === choice) { b.classList.add('obx-wrong'); if (!restored) b.classList.add('obx-shake'); if (badge) badge.innerHTML = '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>'; }
      else b.classList.add('obx-dim');
    });
    var bar = modal.querySelector('[data-obx-progress]');
    if (bar) bar.style.width = Math.round((run.idx + 1) / total * 100) + '%';
    var qline = modal.querySelector('[data-obx-qline]');
    if (qline) qline.textContent = (run.section || 'সব প্রশ্ন') + ' · প্রশ্ন ' + bn(run.idx + 1) + ' / ' + bn(total) + ' · স্কোর ' + bn(run.correct);
    var streakEl = modal.querySelector('[data-obx-streak]');
    if (streakEl) { streakEl.innerHTML = ICON.flame + bn(run.streak); streakEl.classList.toggle('obx-hot', run.streak >= 3); }
    var fb = modal.querySelector('[data-obx-feedback]');
    var last = run.idx >= total - 1;
    fb.innerHTML = '<div class="obx-feedback obx-pop' + (r.correct ? '' : ' obx-bad') + '" role="status"><h4>' +
      (r.correct ? 'সঠিক উত্তর!' + (run.streak >= 3 ? ' টানা ' + bn(run.streak) + 'টি!' : '') : 'ভুল হয়েছে') + '</h4>' +
      '<p style="margin:0">' + (r.explain ? esc(r.explain) : '') +
      (r.ref ? ' <span class="obx-ref' + (r.refType === 'hadith' ? ' obx-ref-hadith' : '') + '">(' + esc(r.ref) + ')</span>' : '') + '</p>' +
      '</div><button type="button" class="obx-next" data-obx-next>' +
      (last ? 'ফলাফল দেখুন' : 'পরের প্রশ্ন') + '</button>';
    fb.querySelector('[data-obx-next]').addEventListener('click', function () {
      run.answered = null;
      if (last) resultView();
      else { run.idx++; questionView(); }
    });
    if (!restored) fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function resultView() {
    run.finished = true;
    if (run.timerId) clearInterval(run.timerId);
    var total = run.questions.length;
    var secs = run.finalTime || elapsedSec();
    var me = null;
    try { me = JSON.parse(localStorage.getItem('ob_me') || 'null'); } catch (e) {}
    var signedIn = !!token();
    var ratio = total ? run.correct / total : 0;
    var heading = run.correct === total ? 'মাশাআল্লাহ! পূর্ণ নম্বর!' : ratio >= 0.83 ? 'চমৎকার!' : ratio >= 0.67 ? 'খুব ভালো!' : ratio >= 0.5 ? 'ভালো চেষ্টা!' : 'আরেকবার চেষ্টা করুন';
    setView('<div class="obx-body obx-rise" style="padding-top:6px">' +
      '<div class="obx-banner"><a class="obx-back" href="' + esc(bookUrl()) + '">‹ বইয়ে ফিরুন</a>' +
      '<a class="obx-back obx-back-home" href="' + esc(homeUrl()) + '">⌂ হোম</a>' +
      '<div class="obx-banner-icon obx-pop">' + (run.correct === total ? '<svg viewBox="0 0 24 24" style="fill:#e3c565"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/></svg>' : ICON.trophy) + '</div>' +
      '<h2 style="font-size:25px">' + heading + '</h2>' +
      '<p class="obx-score" style="color:#fff;margin:8px 0 0">' + bn(run.correct) + '<span style="font-size:22px;opacity:.7"> / ' + bn(total) + '</span></p>' +
      '<div style="display:flex;justify-content:center;gap:10px;margin-top:16px;flex-wrap:wrap">' +
      '<span class="obx-pill" style="margin:0">সময় ' + fmtTime(secs) + '</span>' +
      '<span class="obx-pill" style="margin:0">সেরা ধারা ' + bn(run.bestStreak) + '</span></div>' +
      '<p style="color:rgba(255,255,255,.85);margin:16px 0 0">আল্লাহ আপনার ঈমানকে মজবুত করুন। আমীন।</p></div>' +
      (signedIn
        ? '<label style="display:block;font-weight:700;margin:0 0 6px">লিডারবোর্ডে আপনার নাম লিখুন</label>' +
          '<input class="obx-input" data-obx-name maxlength="40" value="' + esc((me && me.name) || '') + '" placeholder="যেমন: আব্দুল্লাহ">' +
          '<button type="button" class="obx-next" data-obx-submit>লিডারবোর্ডে সংরক্ষণ করুন</button>'
        : '<div class="obx-card">স্কোর জমা দিয়ে লিডারবোর্ডে নাম তুলতে Google দিয়ে সাইন ইন করুন। খেলা শেষ — সাইন ইন করে ফিরে এসে আবার খেললেই স্কোর জমা দেওয়া যাবে।</div>' +
          '<a class="obx-next" style="display:block;text-align:center;text-decoration:none" href="' +
          esc(API_BASE + '/api/auth/google?next=' + encodeURIComponent(location.pathname + location.search)) + '">Google দিয়ে সাইন ইন করুন</a>') +
      '<div data-obx-submit-result></div>' +
      '<button type="button" class="obx-ghost" data-obx-again>আবার খেলুন</button>' + navRow() +
      '<h3 class="obx-sec-title">' + ICON.trophy + 'লিডারবোর্ড — ' + esc(run.section || 'সব প্রশ্ন') + '</h3>' +
      '<p class="obx-sec-sub">বেশি স্কোর আগে; সমান স্কোর হলে কম সময়ে শেষ করা খেলোয়াড়ই আগে।</p><div data-obx-lb>' +
      (leaderboard ? leaderboardHtml(leaderboard) : '<p>লোড হচ্ছে…</p>') + '</div></div>');
    modal.querySelector('[data-obx-again]').addEventListener('click', function () {
      selectedSection = run.section || '';
      startRun();
    });
    refreshLeaderboard();
    var submit = modal.querySelector('[data-obx-submit]');
    if (submit) submit.addEventListener('click', function () {
      var name = modal.querySelector('[data-obx-name]').value.trim();
      submit.disabled = true;
      submit.textContent = 'জমা হচ্ছে…';
      api('/api/quiz/' + encodeURIComponent(slug) + '/submit', {
        method: 'POST',
        body: { answers: run.answers, time_seconds: secs, display_name: name, section: run.section || '' }
      }).then(function (d) {
        leaderboard = d.leaderboard || leaderboard;
        leaderboardBySection[run.section || ''] = leaderboard;
        var box = modal.querySelector('[data-obx-submit-result]');
        box.innerHTML = '<div class="obx-card" style="margin-top:12px"><strong>সংরক্ষিত হয়েছে!</strong> স্কোর ' +
          bn(d.score) + '/' + bn(d.total) +
          (d.rank ? ' • আপনার ক্রম: ' + bn(d.rank) : '') + '</div>';
        var lb = modal.querySelector('[data-obx-lb]');
        if (lb && leaderboard) lb.innerHTML = leaderboardHtml(leaderboard);
        submit.remove();
        var input = modal.querySelector('[data-obx-name]');
        if (input) input.disabled = true;
      }).catch(function (e) {
        submit.disabled = false;
        submit.textContent = 'লিডারবোর্ডে সংরক্ষণ করুন';
        var box = modal.querySelector('[data-obx-submit-result]');
        box.innerHTML = '<p class="obx-err">জমা দেওয়া যায়নি: ' + esc(e.message) +
          (e.status === 401 ? ' — আবার সাইন ইন করুন।' : '') + '</p>';
      });
    });
  }

  function refreshLeaderboard() {
    var section = (run && run.finished) ? (run.section || '') : selectedSection;
    api('/api/quiz/' + encodeURIComponent(slug) + '/leaderboard' +
        (section ? '?section=' + encodeURIComponent(section) : ''))
      .then(function (d) {
        leaderboardBySection[section] = d.leaderboard || [];
        if (section !== ((run && run.finished) ? (run.section || '') : selectedSection)) return;
        leaderboard = d.leaderboard || [];
        var lb = modal && modal.querySelector('[data-obx-lb]');
        if (lb) lb.innerHTML = leaderboardHtml(leaderboard);
      })
      .catch(function () {});
  }

  function openQuiz() {
    overlay = mount;
    mount.innerHTML = '<div class="obx-modal"></div>';
    modal = mount.querySelector('.obx-modal');
    paintDark(mount);
    setView(banner('কুইজ') + '<div class="obx-body"><p>লোড হচ্ছে…</p></div>');
    api('/api/books/' + encodeURIComponent(slug) + '/extras')
      .then(function (d) { extras = d; })
      .catch(function () {})
      .then(function () { return api('/api/quiz/' + encodeURIComponent(slug)); })
      .then(function (d) {
        quiz = d;
        if (!quiz.questions || !quiz.questions.length) throw new Error('এই বইয়ে এখনো প্রশ্ন নেই।');
        document.title = ((quiz.title || '') + ' — কুইজ | Our Boighar');
        homeView();
        refreshLeaderboard();
      })
      .catch(function (e) {
        setView(banner('কুইজ') + '<div class="obx-body"><p class="obx-err">কুইজ লোড করা যায়নি: ' +
          esc(e.message) + '</p><a class="obx-ghost" style="display:block;text-align:center;text-decoration:none" href="' +
          esc(bookUrl()) + '">বইয়ে ফিরুন</a>' + navRow() + '</div>');
      });
  }
  openQuiz();
})();
