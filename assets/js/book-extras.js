/* Our Boighar — book extras: three buttons (পূর্ণ বই / সংক্ষেপ / কুইজ),
   cross-links and the quiz popup. Loaded on book pages; renders nothing
   when the book has no extras, so existing pages stay unchanged.
   Answers never ship to the browser: each tap is checked via
   POST /api/quiz/:slug/check. No external CDN. */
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
    '.obx{--obx-green:#006400;--obx-bg:#fff;--obx-fg:#1a1a1a;--obx-muted:#5b6b5b;--obx-border:#d8e2d8;--obx-soft:#eef5ee;--obx-red:#b00020;--obx-amber:#8a6d00;font-family:inherit;color:var(--obx-fg)}',
    '.obx.obx-dark{--obx-bg:#1c1f1c;--obx-fg:#ecefec;--obx-muted:#a9b8a9;--obx-border:#39423a;--obx-soft:#242b24;--obx-red:#ff8a80;--obx-amber:#ffd54f}',
    '.obx-buttons{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}',
    '.obx-btn{flex:1 1 150px;padding:13px 10px;border-radius:12px;border:2px solid var(--obx-green);background:var(--obx-green);color:#fff;font-weight:700;font-size:16px;cursor:pointer;text-align:center;text-decoration:none;line-height:1.35}',
    '.obx-btn.obx-alt{background:var(--obx-bg);color:var(--obx-green)}',
    '.obx.obx-dark .obx-btn.obx-alt{color:#7fc97f;border-color:#7fc97f}',
    '.obx-btn[disabled]{opacity:.42;cursor:not-allowed}',
    '.obx-cross{margin:6px 0 16px;font-size:15px}',
    '.obx-cross a{color:var(--obx-green);font-weight:700}',
    '.obx.obx-dark .obx-cross a{color:#7fc97f}',
    '.obx-overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;align-items:flex-end;justify-content:center}',
    '@media(min-width:640px){.obx-overlay{align-items:center;padding:16px}}',
    '.obx-modal{background:var(--obx-bg);color:var(--obx-fg);width:100%;max-width:560px;max-height:92vh;overflow-y:auto;border-radius:18px 18px 0 0;box-shadow:0 12px 40px rgba(0,0,0,.35)}',
    '@media(min-width:640px){.obx-modal{border-radius:18px}}',
    '.obx-banner{background:var(--obx-green);color:#fff;padding:18px 20px 14px;border-radius:18px 18px 0 0;position:relative}',
    '.obx-banner h2{margin:0;font-size:21px;line-height:1.4}',
    '.obx-banner p{margin:4px 0 0;opacity:.88;font-size:14px}',
    '.obx-close{position:absolute;top:10px;right:12px;background:rgba(255,255,255,.18);border:0;color:#fff;width:34px;height:34px;border-radius:50%;font-size:18px;cursor:pointer}',
    '.obx-body{padding:16px 20px 22px}',
    '.obx-card{border:1px solid var(--obx-border);background:var(--obx-soft);border-radius:12px;padding:12px 14px;margin:0 0 14px;font-size:15px;line-height:1.65}',
    '.obx-card h3{margin:0 0 6px;font-size:16px;color:var(--obx-green)}',
    '.obx.obx-dark .obx-card h3{color:#7fc97f}',
    '.obx-start{width:100%;padding:14px;border:0;border-radius:12px;background:var(--obx-green);color:#fff;font-size:17px;font-weight:700;cursor:pointer}',
    '.obx-chapter{display:block;width:100%;text-align:left;background:var(--obx-bg);color:var(--obx-fg);border:1px solid var(--obx-border);border-radius:10px;padding:11px 13px;margin:0 0 8px;font-size:15px;cursor:pointer}',
    '.obx-lb{width:100%;border-collapse:collapse;font-size:15px}',
    '.obx-lb td,.obx-lb th{padding:7px 6px;border-bottom:1px solid var(--obx-border);text-align:left}',
    '.obx-lb tr.obx-you{background:var(--obx-soft);font-weight:700}',
    '.obx-progress{height:9px;background:var(--obx-soft);border-radius:99px;overflow:hidden;margin:0 0 10px}',
    '.obx-progress i{display:block;height:100%;background:var(--obx-green);transition:width .3s}',
    '.obx-meta{display:flex;justify-content:space-between;gap:8px;font-size:14px;color:var(--obx-muted);margin:0 0 10px;flex-wrap:wrap}',
    '.obx-q{font-size:18px;font-weight:700;line-height:1.6;margin:0 0 14px}',
    '.obx-opt{display:block;width:100%;text-align:left;background:var(--obx-bg);color:var(--obx-fg);border:1.5px solid var(--obx-border);border-radius:11px;padding:12px 14px;margin:0 0 9px;font-size:16px;cursor:pointer;line-height:1.5}',
    '.obx-opt.obx-correct{border-color:var(--obx-green);background:var(--obx-soft);font-weight:700}',
    '.obx-opt.obx-wrong{border-color:var(--obx-red);color:var(--obx-red);font-weight:700}',
    '.obx-opt[disabled]{cursor:default;opacity:.85}',
    '.obx-feedback{border-radius:11px;padding:12px 14px;margin:4px 0 14px;font-size:15px;line-height:1.65;border:1px solid var(--obx-border);background:var(--obx-soft)}',
    '.obx-ref{color:#8b0000;font-weight:700}',
    '.obx.obx-dark .obx-ref{color:#ff9e9e}',
    '.obx-next{width:100%;padding:13px;border:0;border-radius:12px;background:var(--obx-green);color:#fff;font-size:16px;font-weight:700;cursor:pointer}',
    '.obx-ghost{width:100%;padding:11px;border:1.5px solid var(--obx-border);border-radius:12px;background:transparent;color:var(--obx-fg);font-size:15px;font-weight:700;cursor:pointer;margin-top:9px}',
    '.obx-score{font-size:34px;font-weight:800;text-align:center;color:var(--obx-green);margin:6px 0}',
    '.obx.obx-dark .obx-score{color:#7fc97f}',
    '.obx-input{width:100%;box-sizing:border-box;padding:12px 14px;border:1.5px solid var(--obx-border);border-radius:11px;font-size:16px;background:var(--obx-bg);color:var(--obx-fg);margin:0 0 10px}',
    '.obx-err{color:var(--obx-red);font-size:15px;line-height:1.6}',
    '.obx-sec-title{font-size:17px;font-weight:800;margin:18px 0 10px;color:var(--obx-green)}',
    '.obx.obx-dark .obx-sec-title{color:#7fc97f}'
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

  /* ---------- mount ---------- */
  var mount = document.querySelector('[data-book-extras], #ob-book-extras');
  var slug = mount && (mount.getAttribute('data-book-slug') || mount.getAttribute('data-slug'));
  if (!slug) {
    var m = location.pathname.match(/\/books\/([^\/]+)\/?/);
    slug = m && decodeURIComponent(m[1]);
  }
  if (!slug) return;
  if (!mount) {
    mount = document.createElement('div');
    mount.id = 'ob-book-extras';
    mount.setAttribute('data-book-extras', '');
    mount.setAttribute('data-book-slug', slug);
    var main = document.querySelector('main') || document.body;
    var hero = main.querySelector('section');
    if (hero && hero.parentNode) hero.parentNode.insertBefore(mount, hero.nextSibling);
    else main.insertBefore(mount, main.firstChild);
  }
  mount.classList.add('obx');
  paintDark(mount);
  new MutationObserver(function () { paintDark(mount); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  var extras = null;

  api('/api/books/' + encodeURIComponent(slug) + '/extras')
    .then(function (d) {
      extras = d;
      if (!d || d.removed) return;
      var hasButtons = d.has_summary || d.has_quiz;
      var cross = Array.isArray(d.cross_links) ? d.cross_links.filter(function (c) { return c && c.slug; }) : [];
      if (!hasButtons && !cross.length) return;
      var html = '';
      if (hasButtons) {
        html += '<div class="obx-buttons">' +
          '<a class="obx-btn" href="' + esc(readerUrl(d.full_url, d.title)) + '">পূর্ণ বই পড়ুন</a>' +
          (d.has_summary
            ? '<a class="obx-btn obx-alt" href="' + esc(readerUrl(d.summary_url, (d.title || '') + ' — সংক্ষেপ')) + '">সংক্ষেপ পড়ুন</a>'
            : '<button type="button" class="obx-btn obx-alt" disabled>সংক্ষেপ পড়ুন</button>') +
          (d.has_quiz
            ? '<button type="button" class="obx-btn obx-alt" data-obx-quiz>কুইজ খেলুন' +
              (d.quiz_count ? ' (' + bn(d.quiz_count) + 'টি প্রশ্ন)' : '') + '</button>'
            : '<button type="button" class="obx-btn obx-alt" disabled>কুইজ খেলুন</button>') +
          '</div>';
      }
      if (cross.length) {
        html += '<p class="obx-cross">সম্পর্কিত বই: ' + cross.map(function (c) {
          return '<a href="' + esc(BASEURL + '/books/' + encodeURIComponent(c.slug) + '/') + '">' +
            esc(c.label || c.slug) + '</a>';
        }).join(' • ') + '</p>';
      }
      mount.innerHTML = html;
      var qbtn = mount.querySelector('[data-obx-quiz]');
      if (qbtn) qbtn.addEventListener('click', openQuiz);
    })
    .catch(function () { /* 404 / offline: existing page stays exactly as-is */ });

  /* ---------- quiz popup ---------- */
  var quiz = null, leaderboard = null;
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
  function closeQuiz() {
    stopRun();
    if (overlay) overlay.remove();
    overlay = modal = null;
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e) { if (e.key === 'Escape') closeQuiz(); }

  function banner(sub) {
    return '<div class="obx-banner"><button type="button" class="obx-close" data-obx-close aria-label="বন্ধ করুন">✕</button>' +
      '<h2>' + esc((quiz && quiz.title) || (extras && extras.title) || '') + '</h2>' +
      '<p>' + esc((quiz && quiz.author) || (extras && extras.author) || '') +
      (sub ? ' • ' + esc(sub) : '') + '</p></div>';
  }
  function setView(html) {
    modal.innerHTML = html;
    paintDark(overlay);
    modal.scrollTop = 0;
    var c = modal.querySelector('[data-obx-close]');
    if (c) c.addEventListener('click', closeQuiz);
  }

  function leaderboardHtml(rows) {
    if (!rows || !rows.length) return '<p>এখনো কেউ কুইজটি খেলেননি — প্রথম হোন!</p>';
    var sorted = rows.slice().sort(function (a, b) {
      return (b.score - a.score) || ((a.time_seconds || 0) - (b.time_seconds || 0));
    });
    return '<table class="obx-lb"><tr><th>ক্রম</th><th>নাম</th><th>স্কোর</th><th>সময়</th></tr>' +
      sorted.map(function (r, i) {
        return '<tr' + (r.is_you ? ' class="obx-you"' : '') + '><td>' + bn(i + 1) + '</td><td>' +
          esc(r.display_name || 'অজ্ঞাত') + (r.is_you ? ' (আপনি)' : '') + '</td><td>' +
          bn(r.score) + '/' + bn(r.total) + '</td><td>' + fmtTime(r.time_seconds || 0) + '</td></tr>';
      }).join('') + '</table>';
  }

  function chaptersHtml() {
    var chs = (quiz && quiz.chapters) || [];
    if (!chs.length) return '';
    return '<h3 class="obx-sec-title">সূচিপত্র — অধ্যায় ধরে ঝালাই করুন</h3>' + chs.map(function (c, i) {
      return '<button type="button" class="obx-chapter" data-obx-chapter="' + i + '">' +
        bn(i + 1) + '. ' + esc(c.title || '') + '</button>';
    }).join('');
  }
  function bindChapters(backView) {
    modal.querySelectorAll('[data-obx-chapter]').forEach(function (btn) {
      btn.addEventListener('click', function () { chapterView(+btn.getAttribute('data-obx-chapter'), backView); });
    });
  }

  function homeView() {
    resumeTimer();
    var count = quiz.questions.length;
    setView(banner(bn(count) + 'টি প্রশ্ন') + '<div class="obx-body">' +
      '<div class="obx-card"><h3>নিয়ম</h3>প্রতিটি প্রশ্নে একটি করে উত্তর বাছুন — সঙ্গে সঙ্গে সঠিক উত্তর, ব্যাখ্যা ও কুরআন/হাদিসের সূত্র দেখতে পাবেন। ' +
      'সময় গণনা চলবে; মাঝপথে সূচিপত্র খুললে সময় থেমে থাকবে। শেষে স্কোর জমা দিলে লিডারবোর্ডে নাম উঠবে।</div>' +
      '<button type="button" class="obx-start" data-obx-start>▶ কুইজ শুরু করুন</button>' +
      chaptersHtml() +
      '<h3 class="obx-sec-title">লিডারবোর্ড</h3><div data-obx-lb>' +
      (leaderboard ? leaderboardHtml(leaderboard) : '<p>লোড হচ্ছে…</p>') + '</div></div>');
    modal.querySelector('[data-obx-start]').addEventListener('click', startRun);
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
      (run && !run.finished ? 'কুইজে ফিরুন' : 'ফিরে যান') + '</button></div>');
    modal.querySelector('[data-obx-back]').addEventListener('click', function () {
      resumeTimer();
      (backView || homeView)();
    });
  }

  function startRun() {
    run = { idx: 0, answers: [], correct: 0, streak: 0, bestStreak: 0,
            startedAt: Date.now(), pausedMs: 0, pauseStart: null, timerId: null, finished: false };
    questionView();
  }

  function questionView() {
    resumeTimer();
    var total = quiz.questions.length;
    var q = quiz.questions[run.idx];
    setView(banner('প্রশ্ন ' + bn(run.idx + 1) + ' / ' + bn(total)) + '<div class="obx-body">' +
      '<div class="obx-progress"><i style="width:' + Math.round(run.idx / total * 100) + '%"></i></div>' +
      '<div class="obx-meta"><span>সময়: <strong data-obx-time>' + fmtTime(elapsedSec()) + '</strong></span>' +
      '<span>সঠিক: ' + bn(run.correct) + '</span>' +
      '<span>ধারাবাহিক: ' + bn(run.streak) + '</span></div>' +
      '<p class="obx-q">' + esc(q.q || q.question || '') + '</p>' +
      '<div data-obx-opts>' + (q.options || []).map(function (o, i) {
        return '<button type="button" class="obx-opt" data-obx-opt="' + i + '">' +
          bn(i + 1) + '. ' + esc(o) + '</button>';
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
        '<button type="button" class="obx-next" data-obx-back>কুইজে ফিরুন</button></div>');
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
    api('/api/quiz/' + encodeURIComponent(slug) + '/check', { method: 'POST', body: { index: idx, answer: choice } })
      .then(function (r) {
        run.answers[idx] = choice;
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
    var opts = modal.querySelectorAll('[data-obx-opt]');
    opts.forEach(function (b, i) {
      b.disabled = true;
      if (i === r.correct_index) b.classList.add('obx-correct');
      else if (i === choice) b.classList.add('obx-wrong');
    });
    var refType = r.refType === 'quran' ? 'কুরআন' : r.refType === 'hadith' ? 'হাদিস' : (r.refType || '');
    var fb = modal.querySelector('[data-obx-feedback]');
    var last = run.idx >= quiz.questions.length - 1;
    fb.innerHTML = '<div class="obx-feedback"><strong>' +
      (r.correct ? 'সঠিক উত্তর!' : 'ভুল হয়েছে।') + '</strong>' +
      (r.explain ? '<br>' + esc(r.explain) : '') +
      (r.ref ? '<br><span class="obx-ref">সূত্র: ' + esc(refType ? refType + ' — ' : '') + esc(r.ref) + '</span>' : '') +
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
    var total = quiz.questions.length;
    var secs = elapsedSec();
    var me = null;
    try { me = JSON.parse(localStorage.getItem('ob_me') || 'null'); } catch (e) {}
    var signedIn = !!token();
    setView(banner('ফলাফল') + '<div class="obx-body">' +
      '<p style="text-align:center;margin:0">আপনার স্কোর</p>' +
      '<p class="obx-score">' + bn(run.correct) + ' / ' + bn(total) + '</p>' +
      '<div class="obx-meta" style="justify-content:center;gap:18px"><span>সময়: ' + fmtTime(secs) + '</span>' +
      '<span>সেরা ধারাবাহিক: ' + bn(run.bestStreak) + '</span></div>' +
      (signedIn
        ? '<label style="display:block;font-weight:700;margin:0 0 6px">লিডারবোর্ডে যে নাম দেখাবে</label>' +
          '<input class="obx-input" data-obx-name maxlength="40" value="' + esc((me && me.name) || '') + '" placeholder="আপনার নাম">' +
          '<button type="button" class="obx-next" data-obx-submit>স্কোর জমা দিন</button>'
        : '<div class="obx-card">স্কোর জমা দিয়ে লিডারবোর্ডে নাম তুলতে Google দিয়ে সাইন ইন করুন। খেলা শেষ — সাইন ইন করে ফিরে এসে আবার খেললেই স্কোর জমা দেওয়া যাবে।</div>' +
          '<a class="obx-next" style="display:block;text-align:center;text-decoration:none" href="' +
          esc(API_BASE + '/api/auth/google?next=' + encodeURIComponent(location.pathname)) + '">Google দিয়ে সাইন ইন করুন</a>') +
      '<div data-obx-submit-result></div>' +
      '<button type="button" class="obx-ghost" data-obx-again>আবার খেলুন</button>' +
      '<h3 class="obx-sec-title">লিডারবোর্ড</h3><div data-obx-lb>' +
      (leaderboard ? leaderboardHtml(leaderboard) : '<p>লোড হচ্ছে…</p>') + '</div></div>');
    modal.querySelector('[data-obx-again]').addEventListener('click', startRun);
    refreshLeaderboard();
    var submit = modal.querySelector('[data-obx-submit]');
    if (submit) submit.addEventListener('click', function () {
      var name = modal.querySelector('[data-obx-name]').value.trim();
      submit.disabled = true;
      submit.textContent = 'জমা হচ্ছে…';
      api('/api/quiz/' + encodeURIComponent(slug) + '/submit', {
        method: 'POST',
        body: { answers: run.answers, time_seconds: secs, display_name: name }
      }).then(function (d) {
        leaderboard = d.leaderboard || leaderboard;
        var box = modal.querySelector('[data-obx-submit-result]');
        box.innerHTML = '<div class="obx-card" style="margin-top:12px"><strong>জমা হয়েছে!</strong> স্কোর ' +
          bn(d.score) + '/' + bn(d.total) +
          (d.rank ? ' • আপনার ক্রম: ' + bn(d.rank) : '') + '</div>';
        var lb = modal.querySelector('[data-obx-lb]');
        if (lb && leaderboard) lb.innerHTML = leaderboardHtml(leaderboard);
        submit.remove();
        var input = modal.querySelector('[data-obx-name]');
        if (input) input.disabled = true;
      }).catch(function (e) {
        submit.disabled = false;
        submit.textContent = 'স্কোর জমা দিন';
        var box = modal.querySelector('[data-obx-submit-result]');
        box.innerHTML = '<p class="obx-err">জমা দেওয়া যায়নি: ' + esc(e.message) +
          (e.status === 401 ? ' — আবার সাইন ইন করুন।' : '') + '</p>';
      });
    });
  }

  function refreshLeaderboard() {
    api('/api/quiz/' + encodeURIComponent(slug) + '/leaderboard')
      .then(function (d) {
        leaderboard = d.leaderboard || [];
        var lb = modal && modal.querySelector('[data-obx-lb]');
        if (lb) lb.innerHTML = leaderboardHtml(leaderboard);
      })
      .catch(function () {});
  }

  function openQuiz() {
    overlay = document.createElement('div');
    overlay.className = 'obx obx-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = '<div class="obx-modal"></div>';
    document.body.appendChild(overlay);
    modal = overlay.querySelector('.obx-modal');
    paintDark(overlay);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeQuiz(); });
    document.addEventListener('keydown', onKey);
    setView(banner('কুইজ') + '<div class="obx-body"><p>লোড হচ্ছে…</p></div>');
    api('/api/quiz/' + encodeURIComponent(slug))
      .then(function (d) {
        quiz = d;
        if (!quiz.questions || !quiz.questions.length) throw new Error('এই বইয়ে এখনো প্রশ্ন নেই।');
        homeView();
        refreshLeaderboard();
      })
      .catch(function (e) {
        setView(banner('কুইজ') + '<div class="obx-body"><p class="obx-err">কুইজ লোড করা যায়নি: ' +
          esc(e.message) + '</p><button type="button" class="obx-ghost" data-obx-close2>বন্ধ করুন</button></div>');
        modal.querySelector('[data-obx-close2]').addEventListener('click', closeQuiz);
      });
  }
})();
