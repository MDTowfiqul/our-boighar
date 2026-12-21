// Our Boighar account client — talks to the Cloudflare Worker API.
// Loaded on the My Dashboard page (shelf.html), book and reader pages. No dependencies.
// Config comes from window.OB_CONFIG (emitted by the page from _config.yml):
//   { apiBase: 'https://our-boighar-api.<subdomain>.workers.dev', turnstileSiteKey: '' }
(function () {
  var CFG = window.OB_CONFIG || {};
  var BASE = (CFG.apiBase || 'https://our-boighar-api.towfiqulislam1010.workers.dev').replace(/\/$/, '');
  var SITE_KEY = CFG.turnstileSiteKey || '';

  var meCache = null;      // null = unknown, false = signed out, object = signed in
  var mePromise = null;

  // Bearer-token fallback for the session: the Worker sets an HttpOnly
  // cookie, but browsers that block third-party cookies withhold it on
  // cross-site fetch from github.io to workers.dev, so the dashboard
  // would always look signed out. The token (same 256-bit session token
  // as the cookie) is therefore also kept in localStorage and sent as an
  // Authorization header. The cookie stays the primary mechanism where
  // third-party cookies are allowed.
  var TOKEN_KEY = 'ob_api_token';
  function storedToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }
  function setToken(t) {
    try { if (t) localStorage.setItem(TOKEN_KEY, t); } catch (e) {}
  }
  function clearToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
  }
  // Pick up the session token from the post-login redirect fragment
  // (#session=...) and strip it from the address bar at once.
  (function () {
    try {
      var m = /(?:^|&)session=([A-Za-z0-9]+)/.exec(location.hash.slice(1));
      if (m) {
        setToken(m[1]);
        if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
      }
    } catch (e) {}
  })();

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    var tok = storedToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    return fetch(BASE + path, {
      method: opts.method || 'GET',
      headers: headers,
      credentials: 'include',
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var e = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
          e.status = res.status; e.data = data;
          throw e;
        }
        return data;
      });
    });
  }

  function getMe(force) {
    if (!force && meCache !== null) return Promise.resolve(meCache === false ? null : meCache);
    if (!force && mePromise) return mePromise;
    mePromise = api('/api/auth/me').then(function (d) {
      meCache = d.user; mePromise = null; return meCache;
    }).catch(function (e) {
      if (e.status === 401) { meCache = false; mePromise = null; return null; }
      mePromise = null; throw e;
    });
    return mePromise;
  }

  function clearMe() { meCache = null; mePromise = null; }

  // Turnstile: renders the widget into #turnstile-box if a site key is configured.
  // Returns a Promise of the token, or '' when Turnstile is not configured.
  var turnstileReady = null;
  function getTurnstileToken() {
    if (!SITE_KEY) return Promise.resolve('');
    if (!turnstileReady) {
      turnstileReady = new Promise(function (resolve) {
        if (window.turnstile) return resolve();
        var s = document.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true; s.defer = true;
        s.onload = function () { resolve(); };
        s.onerror = function () { resolve(); };
        document.head.appendChild(s);
      });
    }
    return turnstileReady.then(function () {
      return new Promise(function (resolve) {
        var box = document.getElementById('turnstile-box');
        if (!box) return resolve('');
        try {
          box.innerHTML = '';
          window.turnstile.render(box, {
            sitekey: SITE_KEY,
            callback: function (token) { resolve(token); },
            'error-callback': function () { resolve(''); },
            'expired-callback': function () { resolve(''); },
          });
          // Fallback: if no callback fires in 60s, continue without a token.
          setTimeout(function () { resolve(''); }, 60000);
        } catch (e) { resolve(''); }
      });
    });
  }

  // Derive a book_id (slug) from an EPUB file path: /our-boighar/books/<slug>.epub -> <slug>
  function bookIdFromFile(file) {
    if (!file) return '';
    var base = String(file).split('/').pop().split('?')[0];
    return base.replace(/\.epub$/i, '');
  }

  // Sync one reader progress entry to the server (debounced per book).
  var syncTimers = {};
  function syncProgress(file, pct, cfi, chapter, href) {
    var bookId = bookIdFromFile(file);
    if (!bookId) return;
    if (syncTimers[bookId]) clearTimeout(syncTimers[bookId]);
    syncTimers[bookId] = setTimeout(function () {
      getMe().then(function (user) {
        if (!user) return;
        var status = pct >= 100 ? 'finished' : 'reading';
        api('/api/progress', { method: 'POST', body: { book_id: bookId, status: status, percent: pct, cfi: cfi || null, chapter: chapter || null, href: href || null } }).catch(function () {});
      }).catch(function () {});
    }, 1500);
  }

  // Sync all local reader progress to the server (called once after sign-in).
  // Returns a Promise of {synced, total}.
  function syncAllLocalProgress() {
    var all = {};
    try { all = JSON.parse(localStorage.getItem('ob-reader-progress') || '{}'); } catch (e) {}
    var entries = Object.keys(all).map(function (file) {
      var p = all[file] || {};
      return { book_id: bookIdFromFile(file), percent: typeof p.pct === 'number' ? p.pct : 0, cfi: p.cfi || null, chapter: p.chapter || null, href: p.href || null };
    }).filter(function (e) { return e.book_id && (e.percent > 0 || e.cfi); });
    if (!entries.length) return Promise.resolve({ synced: 0, total: 0 });
    var done = 0;
    var chain = Promise.resolve();
    entries.forEach(function (e) {
      chain = chain.then(function () {
        var status = e.percent >= 100 ? 'finished' : 'reading';
        return api('/api/progress', { method: 'POST', body: { book_id: e.book_id, status: status, percent: e.percent, cfi: e.cfi, chapter: e.chapter, href: e.href } })
          .then(function () { done++; }).catch(function () {});
      });
    });
    return chain.then(function () { return { synced: done, total: entries.length }; });
  }


  // ---------- My Library (cloud library) ----------
  function getLibrary(shelfId) {
    return api('/api/library' + (shelfId ? '?shelf_id=' + encodeURIComponent(shelfId) : ''));
  }
  function getLibraryState(bookId) {
    return api('/api/library/state?book_id=' + encodeURIComponent(bookId));
  }
  function addToLibrary(bookId) {
    return api('/api/library', { method: 'POST', body: { book_id: bookId } });
  }
  function removeFromLibrary(bookId) {
    return api('/api/library/' + encodeURIComponent(bookId), { method: 'DELETE' });
  }
  function toggleLibrary(bookId) {
    return api('/api/library/toggle', { method: 'POST', body: { book_id: bookId } });
  }
  function renameShelf(shelfId, name) {
    return api('/api/shelves/' + encodeURIComponent(shelfId), { method: 'PATCH', body: { name: name } });
  }
  function getProgress(bookId) {
    return api('/api/progress' + (bookId ? '?book_id=' + encodeURIComponent(bookId) : ''));
  }
  function getOpdsToken() { return api('/api/library/opds-token'); }
  function createOpdsToken() { return api('/api/library/opds-token', { method: 'POST', body: {} }); }
  function deleteOpdsToken() { return api('/api/library/opds-token', { method: 'DELETE' }); }
  function opdsUrls(token) {
    var t = encodeURIComponent(token || '');
    return {
      library_url: BASE + '/api/opds/library?token=' + t,
      shelves_url: BASE + '/api/opds/library/shelves?token=' + t,
      search_url: BASE + '/api/opds/library/search?q={searchTerms}&token=' + t,
    };
  }
  function shelfOpdsUrl(shelfId, token) {
    return BASE + '/api/opds/library/shelf/' + encodeURIComponent(shelfId) + '?token=' + encodeURIComponent(token || '');
  }

  // ---------- loans (borrow + due dates) ----------
  // Signed-in loans live on the server. Signed-out loans live in
  // localStorage on this device and sync up after sign-in. Borrowing
  // never locks reading or downloads.
  var LOAN_KEY = 'ob-loans-v1';
  var LOAN_DAYS = [7, 14, 21];
  var MAX_ACTIVE_LOANS = 10;
  var MAX_LOAN_RENEWALS = 3;
  var DAY_MS = 86400000;
  var localLoansSynced = false;

  function loanDaysOk(days, fallback) {
    var d = parseInt(days, 10);
    return LOAN_DAYS.indexOf(d) >= 0 ? d : (fallback || 14);
  }
  function readLocalLoans() {
    try {
      var raw = JSON.parse(localStorage.getItem(LOAN_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function writeLocalLoans(list) {
    try { localStorage.setItem(LOAN_KEY, JSON.stringify(list.slice(0, 100))); } catch (e) {}
  }
  function publicLocalLoan(row) {
    if (!row) return null;
    var t = Date.now();
    var returned = !!row.returned_at;
    var daysLeft = Math.ceil((row.due_at - t) / DAY_MS);
    return {
      id: row.id,
      book_id: row.book_id,
      title: row.title || null,
      borrowed_at: row.borrowed_at,
      due_at: row.due_at,
      returned_at: row.returned_at || null,
      renewals: row.renewals || 0,
      renewals_left: Math.max(0, MAX_LOAN_RENEWALS - (row.renewals || 0)),
      loan_days: row.loan_days || 14,
      auto_returned: !!row.auto_returned,
      status: returned ? 'returned' : (daysLeft <= 3 ? 'due_soon' : 'active'),
      days_left: returned ? null : daysLeft,
      local: true,
    };
  }
  function normalizeLocalLoans() {
    var t = Date.now();
    var changed = false;
    var list = readLocalLoans().map(function (row) {
      if (row && !row.returned_at && row.due_at <= t) {
        changed = true;
        return Object.assign({}, row, { returned_at: row.due_at, auto_returned: 1, updated_at: t });
      }
      return row;
    }).filter(function (row) { return row && row.book_id && row.due_at; });
    if (changed) writeLocalLoans(list);
    return list;
  }
  function localLoanCounts(list) {
    var t = Date.now();
    var active = list.filter(function (r) { return !r.returned_at; });
    return {
      active: active.length,
      due_soon: active.filter(function (r) { return r.due_at <= t + 3 * DAY_MS; }).length,
      returned: list.filter(function (r) { return !!r.returned_at; }).length,
      next_due_at: active.length ? Math.min.apply(null, active.map(function (r) { return r.due_at; })) : null,
    };
  }
  function localLoansPayload() {
    var list = normalizeLocalLoans();
    var active = list.filter(function (r) { return !r.returned_at; }).sort(function (a, b) { return a.due_at - b.due_at; });
    var returned = list.filter(function (r) { return !!r.returned_at; }).sort(function (a, b) { return b.returned_at - a.returned_at; }).slice(0, 20);
    return {
      loans: { active: active.map(publicLocalLoan), returned: returned.map(publicLocalLoan) },
      counts: localLoanCounts(list),
      loan_days: LOAN_DAYS,
      max_active: MAX_ACTIVE_LOANS,
      max_renewals: MAX_LOAN_RENEWALS,
      local: true,
    };
  }
  function localLoanStatus(bookId) {
    var list = normalizeLocalLoans();
    var active = list.filter(function (r) { return r.book_id === bookId && !r.returned_at; })[0] || null;
    var last = active ? null : list.filter(function (r) { return r.book_id === bookId && r.returned_at; }).sort(function (a, b) { return b.returned_at - a.returned_at; })[0] || null;
    return {
      loan: publicLocalLoan(active),
      last_returned: publicLocalLoan(last),
      counts: localLoanCounts(list),
      loan_days: LOAN_DAYS,
      max_active: MAX_ACTIVE_LOANS,
      max_renewals: MAX_LOAN_RENEWALS,
      local: true,
    };
  }
  function localBorrow(bookId, days, title) {
    var list = normalizeLocalLoans();
    var existing = list.filter(function (r) { return r.book_id === bookId && !r.returned_at; })[0];
    if (existing) {
      var e = new Error('You already borrowed this book.');
      e.status = 409; e.data = { loan: publicLocalLoan(existing) };
      throw e;
    }
    if (localLoanCounts(list).active >= MAX_ACTIVE_LOANS) throw new Error('You can borrow at most ' + MAX_ACTIVE_LOANS + ' books at a time. Return one first.');
    var d = loanDaysOk(days, 14);
    var t = Date.now();
    var row = {
      id: 'local-' + t + '-' + Math.random().toString(36).slice(2, 8),
      book_id: bookId,
      title: title || null,
      borrowed_at: t,
      due_at: t + d * DAY_MS,
      returned_at: null,
      renewals: 0,
      loan_days: d,
      auto_returned: 0,
      created_at: t,
      updated_at: t,
    };
    list.unshift(row);
    writeLocalLoans(list);
    return { loan: publicLocalLoan(row), counts: localLoanCounts(list), local: true };
  }
  function localReturn(bookId) {
    var list = normalizeLocalLoans();
    var row = list.filter(function (r) { return r.book_id === bookId && !r.returned_at; })[0];
    if (!row) throw new Error('No active loan for this book.');
    row.returned_at = Date.now();
    row.auto_returned = 0;
    row.updated_at = row.returned_at;
    writeLocalLoans(list);
    return { loan: publicLocalLoan(row), counts: localLoanCounts(list), local: true };
  }
  function localRenew(bookId, days) {
    var list = normalizeLocalLoans();
    var row = list.filter(function (r) { return r.book_id === bookId && !r.returned_at; })[0];
    if (!row) throw new Error('No active loan for this book.');
    if ((row.renewals || 0) >= MAX_LOAN_RENEWALS) throw new Error('This loan has already been renewed ' + MAX_LOAN_RENEWALS + ' times. Return it and borrow again if you still need it.');
    var d = loanDaysOk(days, row.loan_days || 14);
    row.due_at = Math.max(row.due_at, Date.now()) + d * DAY_MS;
    row.renewals = (row.renewals || 0) + 1;
    row.loan_days = d;
    row.updated_at = Date.now();
    writeLocalLoans(list);
    return { loan: publicLocalLoan(row), counts: localLoanCounts(list), local: true };
  }
  function syncLocalLoans() {
    if (localLoansSynced) return Promise.resolve({ synced: 0, total: 0 });
    return getMe().then(function (user) {
      if (!user) return { synced: 0, total: 0 };
      var list = normalizeLocalLoans();
      var active = list.filter(function (r) { return !r.returned_at; });
      if (!active.length) { localLoansSynced = true; return { synced: 0, total: 0 }; }
      var done = 0;
      var chain = Promise.resolve();
      active.forEach(function (row) {
        chain = chain.then(function () {
          return api('/api/loans/borrow', { method: 'POST', body: { book_id: row.book_id, days: row.loan_days || 14 } })
            .then(function () { done++; })
            .catch(function (e) { if (e && e.status === 409) done++; });
        });
      });
      return chain.then(function () {
        if (done === active.length) writeLocalLoans([]);
        localLoansSynced = true;
        return { synced: done, total: active.length };
      });
    }).catch(function () { return { synced: 0, total: 0 }; });
  }
  function getLoans() {
    return getMe().then(function (user) {
      if (!user) return localLoansPayload();
      return syncLocalLoans().then(function () { return api('/api/loans'); });
    });
  }
  function getLoanStatus(bookId) {
    return getMe().then(function (user) {
      if (!user) return localLoanStatus(bookId);
      return syncLocalLoans().then(function () { return api('/api/loans/status?book_id=' + encodeURIComponent(bookId)); });
    });
  }
  function borrowBook(bookId, days, title) {
    return getMe().then(function (user) {
      if (!user) return localBorrow(bookId, days, title);
      return api('/api/loans/borrow', { method: 'POST', body: { book_id: bookId, days: loanDaysOk(days, 14) } });
    });
  }
  function returnBook(bookId) {
    return getMe().then(function (user) {
      if (!user) return localReturn(bookId);
      return api('/api/loans/return', { method: 'POST', body: { book_id: bookId } });
    });
  }
  function renewBook(bookId, days) {
    return getMe().then(function (user) {
      if (!user) return localRenew(bookId, days);
      return api('/api/loans/renew', { method: 'POST', body: { book_id: bookId, days: loanDaysOk(days, 14) } });
    });
  }


  // ---------- lending library (peer-to-peer single-copy lending) ----------
  function apiForm(path, form) {
    var headers = {};
    var tok = storedToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    return fetch(BASE + path, { method: 'POST', headers: headers, credentials: 'include', body: form })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var e = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
            e.status = res.status; e.data = data;
            throw e;
          }
          return data;
        });
      });
  }
  function lendCopies() { return api('/api/lend/copies'); }
  function lendMe() { return api('/api/lend/me'); }
  function lendStart(body) { return api('/api/lend/start', { method: 'POST', body: body }); }
  function lendSubmit(form) { return apiForm('/api/lend/submit', form); }
  function lendPhoto(form) { return apiForm('/api/lend/photo', form); }
  function lendRequest(body) { return api('/api/lend/requests', { method: 'POST', body: body }); }
  function lendFulfill(form) { return apiForm('/api/lend/requests/fulfill', form); }
  function lendBorrow(bookKey, days) { return api('/api/lend/borrow', { method: 'POST', body: { book_key: bookKey, days: days } }); }
  function lendWait(bookKey) { return api('/api/lend/wait', { method: 'POST', body: { book_key: bookKey } }); }
  function lendWaitLeave() { return api('/api/lend/wait/leave', { method: 'POST', body: {} }); }
  function lendReturn(finished) { return api('/api/lend/return', { method: 'POST', body: { finished: !!finished } }); }
  function lendWithdraw(copyId) { return api('/api/lend/withdraw', { method: 'POST', body: { copy_id: copyId } }); }
  function lendRelist(copyId, days) { return api('/api/lend/relist', { method: 'POST', body: { copy_id: copyId, duration_days: days } }); }
  function lendRemove(copyId) { return api('/api/lend/remove', { method: 'POST', body: { copy_id: copyId } }); }
  function lendCoverSet(form) { return apiForm('/api/lend/cover', form); }
  function lendCoverUrl(copyId) { return BASE + '/api/lend/cover?copy_id=' + encodeURIComponent(copyId); }
  function lendProofUrl(copyId) { return BASE + '/api/lend/proof?copy_id=' + encodeURIComponent(copyId); }
  var lendProgTimer = null;
  function lendProgress(loanId, pct, cfi) {
    clearTimeout(lendProgTimer);
    lendProgTimer = setTimeout(function () {
      api('/api/lend/progress', { method: 'POST', body: { loan_id: loanId, percent: pct || 0, cfi: cfi || null } }).catch(function () {});
    }, 1500);
  }
  function lendHeartbeat(loanId, elapsedSec) {
    return api('/api/lend/heartbeat', { method: 'POST', body: { loan_id: loanId, elapsed_sec: elapsedSec } }).catch(function () {});
  }
  function lendFile(loanId) {
    var headers = {};
    var tok = storedToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    return fetch(BASE + '/api/lend/file?loan_id=' + encodeURIComponent(loanId), { headers: headers, credentials: 'include' })
      .then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            var e = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
            e.status = res.status; e.data = data;
            throw e;
          });
        }
        return res.arrayBuffer();
      });
  }
  function lendAdminPending() { return api('/api/lend/admin/pending'); }
  function lendAdminPhotoUrl(copyId) {
    var headers = {};
    var tok = storedToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    return fetch(BASE + '/api/lend/admin/photo?copy_id=' + encodeURIComponent(copyId), { headers: headers, credentials: 'include' })
      .then(function (res) { if (!res.ok) throw new Error('photo ' + res.status); return res.blob(); })
      .then(function (blob) { return URL.createObjectURL(blob); });
  }
  function lendAdminDecide(copyId, approve, note) {
    return api('/api/lend/admin/decide', { method: 'POST', body: { copy_id: copyId, approve: !!approve, note: note || null } });
  }

  window.OBApi = {
    base: BASE,
    api: api,
    getMe: getMe,
    clearMe: clearMe,
    setToken: setToken,
    clearToken: clearToken,
    getTurnstileToken: getTurnstileToken,
    bookIdFromFile: bookIdFromFile,
    syncProgress: syncProgress,
    syncAllLocalProgress: syncAllLocalProgress,
    getLibrary: getLibrary,
    getLibraryState: getLibraryState,
    addToLibrary: addToLibrary,
    removeFromLibrary: removeFromLibrary,
    toggleLibrary: toggleLibrary,
    renameShelf: renameShelf,
    getProgress: getProgress,
    getOpdsToken: getOpdsToken,
    createOpdsToken: createOpdsToken,
    deleteOpdsToken: deleteOpdsToken,
    opdsUrls: opdsUrls,
    shelfOpdsUrl: shelfOpdsUrl,
    loanDays: LOAN_DAYS,
    getLoans: getLoans,
    getLoanStatus: getLoanStatus,
    borrowBook: borrowBook,
    returnBook: returnBook,
    renewBook: renewBook,
    syncLocalLoans: syncLocalLoans,
    lendCopies: lendCopies,
    lendMe: lendMe,
    lendStart: lendStart,
    lendSubmit: lendSubmit,
    lendPhoto: lendPhoto,
    lendRequest: lendRequest,
    lendFulfill: lendFulfill,
    lendBorrow: lendBorrow,
    lendWait: lendWait,
    lendWaitLeave: lendWaitLeave,
    lendReturn: lendReturn,
    lendWithdraw: lendWithdraw,
    lendRelist: lendRelist,
    lendRemove: lendRemove,
    lendCoverSet: lendCoverSet,
    lendCoverUrl: lendCoverUrl,
    lendProofUrl: lendProofUrl,
    lendProgress: lendProgress,
    lendHeartbeat: lendHeartbeat,
    lendFile: lendFile,
    lendAdminPending: lendAdminPending,
    lendAdminPhotoUrl: lendAdminPhotoUrl,
    lendAdminDecide: lendAdminDecide,
  };
})();
