/* Our Boighar — book extras: three buttons (পূর্ণ বই / সংক্ষেপ / কুইজ). কুইজ opens the book's quiz in
   Our Deen, the one learning hub (https://mdtowfiqul.github.io/our-deen/?book=<slug>) — book XP counts
   on the same leaderboards as lesson XP there.
   Loaded on book pages; renders nothing when the book has no extras,
   so existing pages stay unchanged. No external CDN. */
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
    '.obx-downloads{display:flex;flex-wrap:wrap;gap:8px 18px;margin:-6px 2px 16px;font-size:14px;font-weight:700}',
    '.obx-downloads a{color:var(--obx-green);text-decoration:underline}',
    '.obx.obx-dark .obx-downloads a{color:#7fc97f}',  ].join('\n');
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


  /* When a published (new) edition exists, the static hero buttons must
     not keep serving the OLD file: অনলাইনে পড়ুন -> new full edition in
     the reader, ডাউনলোড -> new full EPUB download, and the Our Reader
     OPDS button (static feed = old edition) is hidden until sync. */
  function repointHeroButtons(d) {
    if (!d.full_url) return;
    var cont = document.getElementById('continue-btn');
    if (cont) {
      cont.href = readerUrl(d.full_url, d.title);
      var label = document.getElementById('read-btn-label');
      if (label) {
        label.setAttribute('data-bn', 'পূর্ণ বই পড়ুন');
        label.setAttribute('data-en', 'Read Full Book');
        label.textContent = 'পূর্ণ বই পড়ুন';
      }
      var pct = document.getElementById('continue-pct');
      if (pct) { pct.textContent = ''; pct.classList.add('hidden'); }
    }
    var dl = document.querySelector('a[download][href$=".epub"]');
    if (dl) dl.href = absUrl(d.full_download_url || (d.full_url + '?download=1'));
    var opds = document.querySelector('a[href*="our-reader.vercel.app/opds"]');
    if (opds) {
      opds.style.display = 'none';
      var note = opds.nextElementSibling;
      if (note && note.tagName === 'P') note.style.display = 'none';
    }
  }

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
      if (!hasButtons) return;
      var html = '';
      if (hasButtons) {
        html += '<div class="obx-buttons">' +
          '<a class="obx-btn" href="' + esc(readerUrl(d.full_url, d.title)) + '">পূর্ণ বই পড়ুন</a>' +
          (d.has_summary
            ? '<a class="obx-btn obx-alt" href="' + esc(readerUrl(d.summary_url, (d.title || '') + ' — সংক্ষেপ')) + '">সংক্ষেপ পড়ুন</a>'
            : '<button type="button" class="obx-btn obx-alt" disabled>সংক্ষেপ পড়ুন</button>') +
          (d.has_quiz
            ? '<a class="obx-btn obx-alt" href="' + esc('https://mdtowfiqul.github.io/our-deen/?book=' + encodeURIComponent(slug)) + '">কুইজ খেলুন (Our Deen)' +
              (d.quiz_count ? ' (' + bn(d.quiz_count) + 'টি প্রশ্ন)' : '') + '</a>'
            : '<button type="button" class="obx-btn obx-alt" disabled>কুইজ খেলুন</button>') +
          '</div>';
      }
      html += '<div class="obx-downloads">' +
        '<a href="' + esc(absUrl(d.full_download_url || (d.full_url + '?download=1'))) + '">পূর্ণ বই ডাউনলোড</a>' +
        (d.has_summary
          ? '<a href="' + esc(absUrl(d.summary_download_url || (d.summary_url + '?download=1'))) + '">সংক্ষেপ ডাউনলোড</a>'
          : '') +
        '</div>';
      mount.innerHTML = html;
      repointHeroButtons(d);
    })
    .catch(function () { /* 404 / offline: existing page stays exactly as-is */ });

})();
