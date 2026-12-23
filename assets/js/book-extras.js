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
    '.obx-modal{background:var(--obx-bg);color:var(--obx-fg);width:100%;max-width:560px;max-height:94vh;overflow-y:auto;border-radius:22px 22px 0 0;box-shadow:0 16px 48px rgba(0,0,0,.4)}',
    '@media(min-width:640px){.obx-modal{border-radius:18px}}',
    '.obx-banner{background:linear-gradient(135deg,#0b6e2f,#006400 55%,#004d00);color:#fff;padding:22px 20px 18px;border-radius:22px 22px 0 0;position:relative;overflow:hidden;text-align:center}',
    '.obx-banner:before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 12% 20%,rgba(255,255,255,.14) 0 34px,transparent 35px),radial-gradient(circle at 88% 12%,rgba(255,255,255,.10) 0 46px,transparent 47px),radial-gradient(circle at 78% 92%,rgba(255,255,255,.12) 0 30px,transparent 31px),radial-gradient(circle at 22% 96%,rgba(255,255,255,.08) 0 52px,transparent 53px)}',
    '.obx-banner>*{position:relative;z-index:1}',
    '.obx-banner-icon{width:58px;height:58px;margin:0 auto 10px;background:rgba(255,255,255,.16);border:1.5px solid rgba(255,255,255,.35);border-radius:16px;display:flex;align-items:center;justify-content:center}',
    '.obx-banner-icon svg{width:30px;height:30px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-banner h2{margin:0;font-size:22px;line-height:1.45;font-weight:800}',
    '.obx-banner p{margin:4px 0 0;opacity:.92;font-size:14.5px}',
    '.obx-pill{display:inline-block;margin-top:11px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.4);color:#fff;border-radius:99px;padding:4px 14px;font-size:13.5px;font-weight:700}',
    '.obx-close{position:absolute;top:12px;right:12px;z-index:2;background:rgba(255,255,255,.2);border:0;color:#fff;width:34px;height:34px;border-radius:50%;font-size:17px;cursor:pointer}',
    '.obx-body{padding:16px 20px 22px}',
    '.obx-card{border:1px solid var(--obx-border);background:var(--obx-soft);border-radius:16px;padding:14px 16px;margin:0 0 14px;font-size:15px;line-height:1.65;box-shadow:0 2px 10px rgba(0,60,0,.06)}',
    '.obx-rule{display:flex;gap:12px;align-items:flex-start;padding:9px 0;border-bottom:1px dashed var(--obx-border)}',
    '.obx-rule:last-child{border-bottom:0;padding-bottom:2px}',
    '.obx-rule:first-child{padding-top:2px}',
    '.obx-rule-ic{flex:0 0 38px;width:38px;height:38px;border-radius:12px;background:var(--obx-green);display:flex;align-items:center;justify-content:center}',
    '.obx-rule-ic svg{width:20px;height:20px;stroke:#fff;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-rule b{display:block;font-size:15.5px}',
    '.obx-rule span{color:var(--obx-muted);font-size:14px;line-height:1.55}',
    '.obx-card h3{margin:0 0 6px;font-size:16px;color:var(--obx-green)}',
    '.obx.obx-dark .obx-card h3{color:#7fc97f}',
    '.obx-start{width:100%;padding:16px;border:0;border-radius:16px;background:linear-gradient(135deg,#0b7a34,#006400);color:#fff;font-size:18px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(0,100,0,.35)}',
    '.obx-chapter{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:var(--obx-bg);color:var(--obx-fg);border:1px solid var(--obx-border);border-radius:14px;padding:11px 13px;margin:0 0 8px;font-size:15px;cursor:pointer;box-shadow:0 1px 5px rgba(0,60,0,.05)}',
    '.obx-ch-num{flex:0 0 30px;width:30px;height:30px;border-radius:50%;background:var(--obx-soft);color:var(--obx-green);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:14px}',
    '.obx.obx-dark .obx-ch-num{color:#7fc97f}',
    '.obx-ch-arrow{margin-left:auto;color:var(--obx-muted);font-weight:700}',
    '.obx-lb-row{display:flex;align-items:center;gap:11px;border:1px solid var(--obx-border);background:var(--obx-bg);border-radius:14px;padding:10px 13px;margin:0 0 8px;font-size:15px}',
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
    '.obx-lb-empty{text-align:center;border:1.5px dashed var(--obx-border);border-radius:16px;padding:22px 14px;color:var(--obx-muted)}',
    '.obx-lb-empty b{display:block;color:var(--obx-fg);font-size:16px;margin-bottom:4px}',
    '.obx-progress{height:11px;background:var(--obx-soft);border:1px solid var(--obx-border);border-radius:99px;overflow:hidden;margin:0 0 12px}',
    '.obx-progress i{display:block;height:100%;background:linear-gradient(90deg,#0b7a34,#37b24d);border-radius:99px;transition:width .35s}',
    '.obx-meta{display:flex;justify-content:space-between;gap:8px;font-size:14px;color:var(--obx-muted);margin:0 0 14px;flex-wrap:wrap}',
    '.obx-stat{display:inline-flex;align-items:center;gap:6px;background:var(--obx-soft);border:1px solid var(--obx-border);border-radius:99px;padding:4px 12px;font-weight:700;color:var(--obx-fg)}',
    '.obx-stat svg{width:15px;height:15px;stroke:var(--obx-green);fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-stat.obx-flame svg{stroke:#e8590c;fill:#ffa94d}',
    '.obx-q{font-size:18px;font-weight:700;line-height:1.6;margin:0 0 14px}',
    '.obx-opt{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:var(--obx-bg);color:var(--obx-fg);border:1.5px solid var(--obx-border);border-radius:14px;padding:12px 14px;margin:0 0 9px;font-size:16px;cursor:pointer;line-height:1.5;box-shadow:0 1px 5px rgba(0,60,0,.05)}',
    '.obx-opt-badge{flex:0 0 28px;width:28px;height:28px;border-radius:50%;background:var(--obx-soft);color:var(--obx-green);font-weight:800;font-size:13.5px;display:flex;align-items:center;justify-content:center}',
    '.obx.obx-dark .obx-opt-badge{color:#7fc97f}',
    '.obx-opt.obx-correct{border-color:var(--obx-green);background:var(--obx-soft);font-weight:700;box-shadow:0 0 0 1.5px var(--obx-green)}',
    '.obx-opt.obx-correct .obx-opt-badge{background:var(--obx-green);color:#fff}',
    '.obx-opt.obx-wrong{border-color:var(--obx-red);color:var(--obx-red);font-weight:700}',
    '.obx-opt.obx-wrong .obx-opt-badge{background:var(--obx-red);color:#fff}',
    '.obx-opt[disabled]{cursor:default;opacity:.85}',
    '.obx-feedback{border-radius:16px;padding:14px 16px;margin:6px 0 14px;font-size:15px;line-height:1.65;border:1.5px solid var(--obx-green);background:var(--obx-soft)}',
    '.obx-feedback.obx-bad{border-color:var(--obx-red)}',
    '.obx-feedback h4{margin:0 0 5px;font-size:16.5px;color:var(--obx-green)}',
    '.obx.obx-dark .obx-feedback h4{color:#7fc97f}',
    '.obx-feedback.obx-bad h4{color:var(--obx-red)}',
    '.obx-ref{color:#8b0000;font-weight:700}',
    '.obx-ref.obx-ref-hadith{color:#2e5f8a}',
    '.obx.obx-dark .obx-ref{color:#ff9e9e}',
    '.obx.obx-dark .obx-ref.obx-ref-hadith{color:#90caf9}',
    '.obx-next{width:100%;padding:13px;border:0;border-radius:12px;background:var(--obx-green);color:#fff;font-size:16px;font-weight:700;cursor:pointer}',
    '.obx-ghost{width:100%;padding:11px;border:1.5px solid var(--obx-border);border-radius:12px;background:transparent;color:var(--obx-fg);font-size:15px;font-weight:700;cursor:pointer;margin-top:9px}',
    '.obx-trophy{width:74px;height:74px;margin:4px auto 8px;background:var(--obx-soft);border:1.5px solid var(--obx-border);border-radius:50%;display:flex;align-items:center;justify-content:center}',
    '.obx-trophy svg{width:38px;height:38px;stroke:#e6a817;fill:#ffe8a3;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.obx-score{font-size:40px;font-weight:800;text-align:center;color:var(--obx-green);margin:2px 0 8px}',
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


  var ICON = {
    book: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    trophy: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.2 1.8 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.2-1.8 4-4 4"/></svg>',
    flame: '<svg viewBox="0 0 24 24"><path d="M12 22c4.4 0 7-2.8 7-6.8 0-3-1.9-5.4-3.4-7.2C14.2 6.3 13 4.6 13 2c-3 2-4.6 4.4-4.7 7-.9-.6-1.6-1.5-2-2.7C5.2 8 5 10 5 12.2 5 17.6 7.6 22 12 22z"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>'
  };

  function banner(sub) {
    var count = quiz && quiz.questions ? quiz.questions.length : (extras && extras.quiz_count);
    return '<div class="obx-banner"><button type="button" class="obx-close" data-obx-close aria-label="বন্ধ করুন">✕</button>' +
      '<div class="obx-banner-icon">' + ICON.book + '</div>' +
      '<h2>' + esc((quiz && quiz.title) || (extras && extras.title) || '') + '</h2>' +
      '<p>' + esc((quiz && quiz.author) || (extras && extras.author) || '') + '</p>' +
      '<span class="obx-pill">বইভিত্তিক কুইজ' + (count ? ' · ' + bn(count) + 'টি প্রশ্ন' : '') +
      (sub ? ' · ' + esc(sub) : '') + '</span></div>';
  }
  function setView(html) {
    modal.innerHTML = html;
    paintDark(overlay);
    modal.scrollTop = 0;
    var c = modal.querySelector('[data-obx-close]');
    if (c) c.addEventListener('click', closeQuiz);
  }

  function leaderboardHtml(rows) {
    if (!rows || !rows.length) return '<div class="obx-lb-empty"><b>এখনো কেউ খেলেনি!</b>প্রথম খেলে লিডারবোর্ডের শীর্ষে উঠুন।</div>';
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

  function chaptersHtml() {
    var chs = (quiz && quiz.chapters) || [];
    if (!chs.length) return '';
    return '<h3 class="obx-sec-title">সূচিপত্র — অধ্যায় ধরে ঝালাই করুন</h3>' + chs.map(function (c, i) {
      return '<button type="button" class="obx-chapter" data-obx-chapter="' + i + '">' +
        '<span class="obx-ch-num">' + bn(i + 1) + '</span><span>' + esc(c.title || '') + '</span>' +
        '<span class="obx-ch-arrow">›</span></button>';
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
    setView(banner() + '<div class="obx-body">' +
      '<div class="obx-card">' +
      '<div class="obx-rule"><span class="obx-rule-ic">' + ICON.check + '</span><div><b>৪টি অপশন, সূত্রসহ ব্যাখ্যা</b>' +
      '<span>প্রতিটি উত্তরে সঙ্গে সঙ্গে সঠিক উত্তর, ব্যাখ্যা ও কুরআন/হাদিসের সূত্র।</span></div></div>' +
      '<div class="obx-rule"><span class="obx-rule-ic">' + ICON.clock + '</span><div><b>সময় গণনা</b>' +
      '<span>কুইজ চলাকালে সময় গণনা হবে; মাঝপথে সূচিপত্র খুললে সময় থেমে থাকবে।</span></div></div>' +
      '<div class="obx-rule"><span class="obx-rule-ic">' + ICON.trophy + '</span><div><b>লিডারবোর্ড</b>' +
      '<span>বেশি স্কোর আগে; পূর্ণ স্কোরে কম সময়ে শেষ করলেই র‍্যাংক এগিয়ে।</span></div></div></div>' +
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
      '<div class="obx-meta"><span class="obx-stat">' + ICON.clock + '<span data-obx-time>' + fmtTime(elapsedSec()) + '</span></span>' +
      '<span class="obx-stat">' + ICON.check + bn(run.correct) + ' সঠিক</span>' +
      '<span class="obx-stat obx-flame">' + ICON.flame + bn(run.streak) + '</span></div>' +
      '<p class="obx-q">' + esc(q.q || q.question || '') + '</p>' +
      '<div data-obx-opts>' + (q.options || []).map(function (o, i) {
        return '<button type="button" class="obx-opt" data-obx-opt="' + i + '">' +
          '<span class="obx-opt-badge">' + bn(i + 1) + '</span><span>' + esc(o) + '</span></button>';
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
    fb.innerHTML = '<div class="obx-feedback' + (r.correct ? '' : ' obx-bad') + '"><h4>' +
      (r.correct ? 'সঠিক উত্তর!' : 'ভুল হয়েছে।') + '</h4>' +
      (r.explain ? esc(r.explain) : '') +
      (r.ref ? '<br><span class="obx-ref' + (r.refType === 'hadith' ? ' obx-ref-hadith' : '') + '">সূত্র: ' + esc(refType ? refType + ' — ' : '') + esc(r.ref) + '</span>' : '') +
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
      '<div class="obx-trophy">' + ICON.trophy + '</div>' +
      '<p style="text-align:center;margin:0;color:var(--obx-muted);font-weight:700">আপনার স্কোর</p>' +
      '<p class="obx-score">' + bn(run.correct) + ' / ' + bn(total) + '</p>' +
      '<div class="obx-meta" style="justify-content:center;gap:10px">' +
      '<span class="obx-stat">' + ICON.clock + fmtTime(secs) + '</span>' +
      '<span class="obx-stat obx-flame">' + ICON.flame + 'সেরা ধারাবাহিক ' + bn(run.bestStreak) + '</span></div>' +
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
