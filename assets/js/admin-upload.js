/* Our Boighar — admin zip upload (Chunk B frontend).
   Parses the book zip in the browser (no CDN): central-directory reader +
   DecompressionStream('deflate-raw'). Validates, previews, then POSTs
   multipart to /api/admin/publish with the Bearer token (ob_api_token). */
(function () {
  'use strict';
  var API_BASE = (window.OB_CONFIG && window.OB_CONFIG.apiBase) ||
    'https://our-boighar-api.towfiqulislam1010.workers.dev';
  var BASEURL = (window.OB_CONFIG && window.OB_CONFIG.baseurl) || '/our-boighar';
  var ALLOWED = ['book.json', 'full.epub', 'summary.epub', 'quiz.json', 'chapters.json', 'cover.jpg'];
  var REQUIRED = ['book.json', 'full.epub', 'cover.jpg'];
  var LIMITS = { zip: 80 * 1024 * 1024, 'full.epub': 60 * 1024 * 1024, 'summary.epub': 60 * 1024 * 1024,
                 'cover.jpg': 5 * 1024 * 1024, 'book.json': 2 * 1024 * 1024,
                 'quiz.json': 2 * 1024 * 1024, 'chapters.json': 2 * 1024 * 1024 };
  var BN = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  function bn(n) { return String(n).replace(/[0-9]/g, function (d) { return BN[d]; }); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function show(id, on) { var el = $(id); if (el) el.classList.toggle('ob-hidden', !on); }
  function token() { try { return localStorage.getItem('ob_api_token') || ''; } catch (e) { return ''; } }
  function fmtSize(n) {
    if (n < 1024) return bn(n) + ' B';
    if (n < 1024 * 1024) return bn((n / 1024).toFixed(1)) + ' KB';
    return bn((n / 1048576).toFixed(2)) + ' MB';
  }

  /* Capture a token handed back by the Google login redirect, if present
     (boighar-api.js normally does this; harmless if it already ran). */
  (function captureToken() {
    try {
      var q = new URLSearchParams(location.search);
      var h = new URLSearchParams(location.hash.replace(/^#/, ''));
      var t = q.get('token') || q.get('auth_token') || h.get('token') || h.get('auth_token');
      if (t && t.length > 20) {
        localStorage.setItem('ob_api_token', t);
        q.delete('token'); q.delete('auth_token');
        history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
      }
    } catch (e) {}
  })();

  /* ---------- minimal zip reader ---------- */
  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function parseZip(buf) {
    var view = new DataView(buf);
    var bytes = new Uint8Array(buf);
    if (buf.byteLength < 22) throw new Error('ফাইলটি জিপ নয় (খুব ছোট)।');
    var eocd = -1, start = Math.max(0, buf.byteLength - 65557);
    for (var i = buf.byteLength - 22; i >= start; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('জিপের শেষাংশ (EOCD) পাওয়া যায়নি — ফাইলটি নষ্ট বা জিপ নয়।');
    var count = view.getUint16(eocd + 10, true);
    var cdOff = view.getUint32(eocd + 16, true);
    if (count === 0xFFFF || cdOff === 0xFFFFFFFF) throw new Error('ZIP64 এই পেজে সমর্থিত নয়।');
    var entries = [], p = cdOff, totalUncomp = 0;
    for (var e = 0; e < count; e++) {
      if (p + 46 > buf.byteLength || view.getUint32(p, true) !== 0x02014b50)
        throw new Error('জিপের কেন্দ্রীয় তালিকা নষ্ট।');
      var method = view.getUint16(p + 10, true);
      var crc = view.getUint32(p + 16, true);
      var comp = view.getUint32(p + 20, true);
      var uncomp = view.getUint32(p + 24, true);
      var nameLen = view.getUint16(p + 28, true);
      var extraLen = view.getUint16(p + 30, true);
      var commentLen = view.getUint16(p + 32, true);
      var localOff = view.getUint32(p + 42, true);
      var name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));
      totalUncomp += uncomp;
      if (totalUncomp > 200 * 1024 * 1024) throw new Error('জিপ খুললে অস্বাভাবিক বড় হয় — বাতিল করা হলো।');
      entries.push({ name: name, method: method, crc: crc, comp: comp, uncomp: uncomp, localOff: localOff });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { view: view, bytes: bytes, entries: entries };
  }

  function extract(zip, entry) {
    var view = zip.view, p = entry.localOff;
    if (p + 30 > zip.bytes.length || view.getUint32(p, true) !== 0x04034b50)
      return Promise.reject(new Error('“' + entry.name + '” এর লোকাল হেডার নষ্ট।'));
    var nameLen = view.getUint16(p + 26, true);
    var extraLen = view.getUint16(p + 28, true);
    var dataStart = p + 30 + nameLen + extraLen;
    var raw = zip.bytes.subarray(dataStart, dataStart + entry.comp);
    var done = function (out) {
      if (out.length !== entry.uncomp) throw new Error('“' + entry.name + '” এর আকার মিলছে না।');
      if (entry.crc && crc32(out) !== entry.crc) throw new Error('“' + entry.name + '” এর CRC মিলছে না — ফাইল নষ্ট।');
      return out;
    };
    if (entry.method === 0) return Promise.resolve(done(new Uint8Array(raw)));
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined')
        return Promise.reject(new Error('এই ব্রাউজারে DecompressionStream নেই — হালনাগাদ Chrome/Edge/Firefox ব্যবহার করুন।'));
      var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).arrayBuffer().then(function (ab) { return done(new Uint8Array(ab)); });
    }
    return Promise.reject(new Error('“' + entry.name + '” এর কমপ্রেশন পদ্ধতি (' + entry.method + ') সমর্থিত নয়।'));
  }

  /* ---------- validation ---------- */
  var SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
  function isStr(v) { return typeof v === 'string' && v.trim().length > 0; }
  function slugList(v) {
    if (!v) return [];
    var arr = Array.isArray(v) ? v : [v];
    return arr.map(function (x) { return typeof x === 'string' ? x : (x && x.slug) || ''; }).filter(Boolean);
  }

  function validateBook(book, errors, warnings) {
    if (!book || typeof book !== 'object' || Array.isArray(book)) { errors.push('book.json একটি অবজেক্ট হতে হবে।'); return; }
    if (!isStr(book.title)) errors.push('book.json: title (বইয়ের নাম) আবশ্যক।');
    if (!isStr(book.author)) errors.push('book.json: author (লেখক) আবশ্যক।');
    var slug = book.slug || book.book_id || book.id || '';
    if (!slug) warnings.push('book.json: slug নেই — সার্ভার title_en থেকে তৈরি করবে কিনা নিশ্চিত নন; slug দেওয়াই ভালো।');
    else if (!SLUG_RE.test(slug)) errors.push('book.json: slug শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও হাইফেন হতে পারবে: ' + slug);
    ['title_en', 'category', 'description', 'language', 'creator'].forEach(function (k) {
      if (book[k] != null && typeof book[k] !== 'string') errors.push('book.json: ' + k + ' লেখা (string) হতে হবে।');
    });
    if (book.categories != null && !Array.isArray(book.categories)) errors.push('book.json: categories তালিকা হতে হবে।');
    slugList(book.replace || book.replaces).concat(slugList(book.remove || book.removes)).forEach(function (s) {
      if (!SLUG_RE.test(s)) errors.push('book.json: replace/remove-এ অবৈধ slug: ' + s);
    });
    (Array.isArray(book.cross_links) ? book.cross_links : []).forEach(function (c, i) {
      var s = typeof c === 'string' ? c : c && c.slug;
      if (!s || !SLUG_RE.test(s)) errors.push('book.json: cross_links[' + bn(i) + ']-এ বৈধ slug নেই।');
    });
    if (slug && slugList(book.remove || book.removes).indexOf(slug) >= 0)
      errors.push('book.json: নিজের slug-ই remove তালিকায় আছে।');
  }

  function validateQuiz(quiz, errors, warnings) {
    var qs = Array.isArray(quiz) ? quiz : quiz && quiz.questions;
    if (!Array.isArray(qs) || !qs.length) { errors.push('quiz.json: questions তালিকা খালি বা নেই।'); return 0; }
    qs.forEach(function (q, i) {
      var at = 'quiz.json প্রশ্ন ' + bn(i + 1) + ': ';
      if (!q || !isStr(q.q || q.question)) errors.push(at + 'প্রশ্নের লেখা (q) নেই।');
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6 ||
          q.options.some(function (o) { return !isStr(o); }))
        errors.push(at + 'options-এ ২–৬টি লেখা থাকতে হবে।');
      var ans = (q.answer != null) ? q.answer : q.correct_index;
      if (!Number.isInteger(ans) || !Array.isArray(q.options) || ans < 0 || ans >= q.options.length)
        errors.push(at + 'answer সঠিক অপশনের নম্বর (০ থেকে) হতে হবে।');
      if (!isStr(q.explain)) warnings.push(at + 'explain (ব্যাখ্যা) নেই।');
      if (!isStr(q.ref)) warnings.push(at + 'ref (কুরআন/হাদিসের সূত্র) নেই।');
    });
    return qs.length;
  }

  function validateChapters(data, errors) {
    var chs = Array.isArray(data) ? data : data && data.chapters;
    if (!Array.isArray(chs) || !chs.length) { errors.push('chapters.json: chapters তালিকা খালি বা নেই।'); return 0; }
    chs.forEach(function (c, i) {
      var at = 'chapters.json অধ্যায় ' + bn(i + 1) + ': ';
      if (!c || !isStr(c.title)) errors.push(at + 'title নেই।');
      if (!isStr(c.summary)) errors.push(at + 'summary নেই।');
      if (c.key_points != null && !Array.isArray(c.key_points) && typeof c.key_points !== 'string')
        errors.push(at + 'key_points তালিকা বা লেখা হতে হবে।');
    });
    return chs.length;
  }

  function checkEpub(name, bytes, errors) {
    try {
      var zip = parseZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      var mime = null;
      zip.entries.forEach(function (e) { if (e.name === 'mimetype') mime = e; });
      if (!mime) { errors.push(name + ': EPUB নয় — ভেতরে mimetype এন্ট্রি নেই।'); return Promise.resolve(); }
      return extract(zip, mime).then(function (out) {
        var text = new TextDecoder().decode(out).trim();
        if (text.indexOf('application/epub+zip') !== 0)
          errors.push(name + ': mimetype “application/epub+zip” নয় (' + esc(text.slice(0, 40)) + ')।');
      }).catch(function (e) { errors.push(name + ': ' + e.message); });
    } catch (e) {
      errors.push(name + ': EPUB জিপ হিসেবে পড়া যায়নি — ' + e.message);
      return Promise.resolve();
    }
  }

  /* ---------- state + preview ---------- */
  var state = null; // {files:{name:Uint8Array}, book, quizCount, chapterCount, coverUrl}

  function renderMessages(errors, warnings) {
    var box = $('ob-admin-messages');
    var html = '';
    if (errors.length) html += '<div class="ob-msg ob-msg-err"><strong>সমস্যা (' + bn(errors.length) + 'টি) — ঠিক করে আবার জিপ বাছুন:</strong><ul>' +
      errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
    if (warnings.length) html += '<div class="ob-msg ob-msg-warn"><strong>সতর্কতা:</strong><ul>' +
      warnings.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
    box.innerHTML = html;
  }

  function actionSummary(book) {
    var items = [];
    var rep = slugList(book.replace || book.replaces);
    var rem = slugList(book.remove || book.removes);
    var cross = (Array.isArray(book.cross_links) ? book.cross_links : []).map(function (c) {
      return typeof c === 'string' ? c : c.slug + (c.label ? ' (' + c.label + ')' : '');
    });
    if (rep.length) items.push('প্রতিস্থাপন (replace): ' + rep.join(', '));
    if (rem.length) items.push('সরানো হবে (remove): ' + rem.join(', '));
    if (cross.length) items.push('ক্রস-লিংক: ' + cross.join(', '));
    return items.length ? items : ['কোনো replace/remove/cross-link নেই — নতুন বই হিসেবে যোগ হবে।'];
  }

  function renderPreview() {
    var b = state.book;
    var hasSummary = !!state.files['summary.epub'];
    var hasQuiz = !!state.files['quiz.json'];
    $('ob-preview-cover').src = state.coverUrl || '';
    $('ob-preview-cover').style.display = state.coverUrl ? '' : 'none';
    $('ob-preview-title').textContent = b.title || '';
    $('ob-preview-author').textContent = b.author || '';
    var cat = b.category || (Array.isArray(b.categories) ? b.categories.join(', ') : '');
    $('ob-preview-meta').textContent = [cat, b.language, (b.slug || b.book_id || b.id || '')].filter(Boolean).join(' • ');
    $('ob-preview-desc').textContent = b.description || '';
    $('ob-btn-full').disabled = false;
    $('ob-btn-summary').disabled = !hasSummary;
    $('ob-btn-quiz').disabled = !hasQuiz;
    $('ob-btn-quiz').textContent = hasQuiz ? 'কুইজ খেলুন (' + bn(state.quizCount) + 'টি প্রশ্ন)' : 'কুইজ খেলুন';
    $('ob-preview-files').innerHTML = ALLOWED.filter(function (n) { return state.files[n]; }).map(function (n) {
      return '<li>' + esc(n) + ' — ' + fmtSize(state.files[n].length) + '</li>';
    }).join('') + (state.chapterCount ? '<li>অধ্যায় (সূচিপত্র): ' + bn(state.chapterCount) + 'টি</li>' : '');
    $('ob-preview-actions').innerHTML = actionSummary(b).map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('');
    show('ob-admin-preview', true);
    $('ob-publish-btn').disabled = false;
  }

  function handleZip(file) {
    state = null;
    show('ob-admin-preview', false);
    show('ob-admin-result', false);
    $('ob-publish-btn').disabled = true;
    var errors = [], warnings = [];
    if (!file) return;
    if (file.size > LIMITS.zip) { renderMessages(['জিপ ফাইল ' + fmtSize(LIMITS.zip) + '-এর বেশি বড়।'], []); return; }
    $('ob-zip-name').textContent = file.name + ' — ' + fmtSize(file.size);
    file.arrayBuffer().then(function (buf) {
      var zip = parseZip(buf);
      var seen = {};
      zip.entries.forEach(function (e) {
        var name = e.name;
        if (name.endsWith('/')) return; // directory entry
        if (name.indexOf('__MACOSX/') === 0 || name === '.DS_Store') { warnings.push('অগ্রাহ্য করা হলো: ' + name); return; }
        if (name.indexOf('..') >= 0 || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.charAt(0) === '.') {
          errors.push('অনুমোদিত নয় এমন পথ: ' + name + ' — সব ফাইল জিপের মূলেই (root) থাকতে হবে।'); return;
        }
        if (ALLOWED.indexOf(name) < 0) { errors.push('অনুমোদিত তালিকার বাইরের ফাইল: ' + name); return; }
        if (seen[name]) { errors.push('একই ফাইল দুইবার আছে: ' + name); return; }
        seen[name] = e;
        if (e.uncomp > LIMITS[name]) errors.push(name + ' খুব বড় (' + fmtSize(e.uncomp) + ' > ' + fmtSize(LIMITS[name]) + ')।');
        if (e.uncomp === 0) errors.push(name + ' খালি ফাইল।');
      });
      REQUIRED.forEach(function (n) { if (!seen[n]) errors.push('আবশ্যক ফাইল নেই: ' + n); });
      if (errors.length) { renderMessages(errors, warnings); return null; }
      var names = Object.keys(seen);
      return Promise.all(names.map(function (n) {
        return extract(zip, seen[n]).then(function (bytes) { return [n, bytes]; });
      })).then(function (pairs) {
        var files = {};
        pairs.forEach(function (p) { files[p[0]] = p[1]; });
        var dec = new TextDecoder('utf-8');
        var book = null, quizCount = 0, chapterCount = 0;
        try { book = JSON.parse(dec.decode(files['book.json'])); }
        catch (e) { errors.push('book.json বৈধ JSON নয়: ' + e.message); }
        if (book) validateBook(book, errors, warnings);
        if (files['quiz.json']) {
          try { quizCount = validateQuiz(JSON.parse(dec.decode(files['quiz.json'])), errors, warnings); }
          catch (e) { errors.push('quiz.json বৈধ JSON নয়: ' + e.message); }
        }
        if (files['chapters.json']) {
          try { chapterCount = validateChapters(JSON.parse(dec.decode(files['chapters.json'])), errors); }
          catch (e) { errors.push('chapters.json বৈধ JSON নয়: ' + e.message); }
        }
        var cover = files['cover.jpg'];
        if (!(cover[0] === 0xFF && cover[1] === 0xD8)) errors.push('cover.jpg আসল JPEG নয়।');
        var epubChecks = [checkEpub('full.epub', files['full.epub'], errors)];
        if (files['summary.epub']) epubChecks.push(checkEpub('summary.epub', files['summary.epub'], errors));
        return Promise.all(epubChecks).then(function () {
          renderMessages(errors, warnings);
          if (errors.length) return;
          state = { files: files, book: book, quizCount: quizCount, chapterCount: chapterCount,
                    coverUrl: URL.createObjectURL(new Blob([cover], { type: 'image/jpeg' })) };
          renderPreview();
        });
      });
    }).catch(function (e) {
      renderMessages([e.message || String(e)], warnings);
    });
  }

  /* ---------- publish ---------- */
  function publish() {
    if (!state) return;
    var btn = $('ob-publish-btn'), bar = $('ob-upload-bar'), wrap = $('ob-upload-progress');
    btn.disabled = true;
    show('ob-admin-result', false);
    wrap.classList.remove('ob-hidden');
    bar.style.width = '0%';
    $('ob-upload-label').textContent = 'আপলোড হচ্ছে… ০%';
    var dec = new TextDecoder('utf-8');
    var fd = new FormData();
    fd.append('book_json', dec.decode(state.files['book.json']));
    fd.append('full', new Blob([state.files['full.epub']], { type: 'application/epub+zip' }), 'full.epub');
    if (state.files['summary.epub'])
      fd.append('summary', new Blob([state.files['summary.epub']], { type: 'application/epub+zip' }), 'summary.epub');
    if (state.files['quiz.json']) fd.append('quiz', dec.decode(state.files['quiz.json']));
    if (state.files['chapters.json']) fd.append('chapters', dec.decode(state.files['chapters.json']));
    fd.append('cover', new Blob([state.files['cover.jpg']], { type: 'image/jpeg' }), 'cover.jpg');

    var xhr = new XMLHttpRequest();
    xhr.open('POST', API_BASE + '/api/admin/publish');
    xhr.setRequestHeader('Authorization', 'Bearer ' + token());
    xhr.upload.onprogress = function (ev) {
      if (ev.lengthComputable) {
        var pct = Math.round(ev.loaded / ev.total * 100);
        bar.style.width = pct + '%';
        $('ob-upload-label').textContent = 'আপলোড হচ্ছে… ' + bn(pct) + '%';
      }
    };
    xhr.onload = function () {
      btn.disabled = false;
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) {}
      if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {
        bar.style.width = '100%';
        $('ob-upload-label').textContent = 'সম্পন্ন হয়েছে।';
        var urls = data.urls || {};
        var link = function (label, url) {
          if (!url) return '';
          var href = /^https?:\/\//.test(url) ? url
            : (url.indexOf('/api/') === 0 ? API_BASE + url : BASEURL + (url.charAt(0) === '/' ? url : '/' + url));
          return '<li><a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(label) + '</a></li>';
        };
        $('ob-result-body').innerHTML =
          '<p><strong>প্রকাশিত হয়েছে:</strong> ' + esc(state.book.title || data.slug || '') +
          (data.slug ? ' (<code>' + esc(data.slug) + '</code>)' : '') + '</p><ul>' +
          link('বইয়ের পেজ', urls.page) + link('পূর্ণ বই (EPUB)', urls.full) +
          link('সংক্ষেপ (EPUB)', urls.summary) + link('কভার', urls.cover) + '</ul>' +
          (data.removed && data.removed.length ? '<p>সরানো হয়েছে: ' + esc(data.removed.join(', ')) + '</p>' : '') +
          (data.cross_links && data.cross_links.length
            ? '<p>ক্রস-লিংক: ' + esc(data.cross_links.map(function (c) { return typeof c === 'string' ? c : c.slug; }).join(', ')) + '</p>' : '');
        show('ob-admin-result', true);
      } else {
        wrap.classList.add('ob-hidden');
        var msg = (data && (data.error || data.message)) || ('সার্ভার ত্রুটি (' + bn(xhr.status) + ')');
        renderMessages(['প্রকাশ করা যায়নি: ' + msg], []);
      }
    };
    xhr.onerror = function () {
      btn.disabled = false;
      wrap.classList.add('ob-hidden');
      renderMessages(['নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন।'], []);
    };
    xhr.send(fd);
  }

  /* ---------- auth gate ---------- */
  function init() {
    var login = $('ob-google-login');
    if (login) login.href = API_BASE + '/api/auth/google?next=' + encodeURIComponent(location.pathname);
    var input = $('ob-zip-input');
    if (input) input.addEventListener('change', function () { handleZip(input.files[0]); });
    var pub = $('ob-publish-btn');
    if (pub) pub.addEventListener('click', publish);
    if (!token()) { show('ob-admin-loading', false); show('ob-admin-signed-out', true); return; }
    fetch(API_BASE + '/api/admin/me', { headers: { 'Authorization': 'Bearer ' + token() } })
      .then(function (r) {
        show('ob-admin-loading', false);
        if (r.status === 401) { show('ob-admin-signed-out', true); return null; }
        if (r.status === 403) { show('ob-admin-denied', true); return null; }
        return r.json().then(function (d) {
          if (d && d.is_admin) {
            show('ob-admin-main', true);
            if (d.user && (d.user.name || d.user.email))
              $('ob-admin-who').textContent = 'সাইন ইন: ' + (d.user.name || d.user.email);
          } else show('ob-admin-denied', true);
        });
      })
      .catch(function () {
        show('ob-admin-loading', false);
        renderMessages(['সার্ভারে পৌঁছানো যায়নি — ইন্টারনেট সংযোগ দেখে পেজটি আবার লোড করুন।'], []);
        show('ob-admin-main', false);
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
