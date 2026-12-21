// My Library save buttons on book cards.
// Adds one-tap save/remove to every book card (static .book-card blocks and
// dynamically rendered cover cards). Signed-in saves go to the account
// library; signed-out saves stay in this device's bookmark list and are
// migrated to the account on the first signed-in visit.
(function () {
  var LOCAL_KEY = 'ourboighar-bookmarks';
  var MIGRATED_PREFIX = 'ob-library-migrated-';
  var saved = {};
  var user = null;
  var busy = {};

  function en() { return localStorage.getItem('ob-lang') === 'en'; }
  function localIds() {
    try {
      var v = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function writeLocal(ids) {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(ids)); } catch (e) {}
  }
  function setLocal(id, on) {
    var ids = localIds();
    var i = ids.indexOf(id);
    if (on && i < 0) ids.push(id);
    if (!on && i >= 0) ids.splice(i, 1);
    writeLocal(ids);
  }
  localIds().forEach(function (id) { saved[id] = true; });

  function paint(btn) {
    var id = btn.getAttribute('data-library-book');
    var on = !!saved[id];
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('is-saved', on);
    btn.innerHTML = '<svg class="ob-ic ob-ic-sm" aria-hidden="true"><use href="#ob-ic-bookmark"/></svg>' +
      '<span data-bn="' + (on ? 'লাইব্রেরিতে আছে' : 'লাইব্রেরিতে রাখুন') + '" data-en="' + (on ? 'In My Library' : 'Save to My Library') + '">' +
      (en() ? (on ? 'In My Library' : 'Save to My Library') : (on ? 'লাইব্রেরিতে আছে' : 'লাইব্রেরিতে রাখুন')) + '</span>';
  }
  function paintAll() {
    document.querySelectorAll('[data-library-book]').forEach(paint);
  }
  function makeButton(id) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ob-library-save';
    btn.setAttribute('data-library-book', id);
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      toggle(id, btn);
    });
    paint(btn);
    return btn;
  }
  function toggle(id, btn) {
    if (busy[id]) return;
    var next = !saved[id];
    saved[id] = next;
    setLocal(id, next);
    paintAll();
    if (!user || !window.OBApi) return;
    busy[id] = true;
    btn.disabled = true;
    var call = next ? OBApi.addToLibrary(id) : OBApi.removeFromLibrary(id);
    call.then(function () {
      busy[id] = false;
      btn.disabled = false;
      paintAll();
    }).catch(function () {
      // Revert the optimistic paint; the local bookmark follows the server.
      saved[id] = !next;
      setLocal(id, !next);
      busy[id] = false;
      btn.disabled = false;
      paintAll();
    });
  }
  function idFromHref(href) {
    var m = /\/books\/([^/?#]+)\//.exec(href || '');
    return m ? decodeURIComponent(m[1]) : '';
  }
  function attachCard(card) {
    if (card.closest('[data-no-library-save]')) return;
    var id = card.getAttribute('data-id');
    if (!id || card.querySelector('[data-library-book]')) return;
    card.appendChild(makeButton(id));
  }
  function attachAnchor(a) {
    if (a.closest('.book-card') || a.closest('[data-no-library-save]')) return;
    // Idempotency: the button lives beside the anchor inside our wrap, not
    // inside the anchor, so mark processed anchors — otherwise every
    // MutationObserver rescan wraps again and stacks another button.
    if (a.getAttribute('data-library-attached') || a.closest('.ob-library-card-wrap')) return;
    if (a.querySelector('[data-library-book]')) return;
    if (!a.querySelector('h3')) return;
    var id = idFromHref(a.getAttribute('href'));
    if (!id) return;
    a.setAttribute('data-library-attached', '1');
    var wrap = document.createElement('div');
    wrap.className = a.className + ' ob-library-card-wrap';
    a.parentNode.insertBefore(wrap, a);
    wrap.appendChild(a);
    a.className = 'block group';
    wrap.appendChild(makeButton(id));
  }
  function scan(root) {
    var scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('.book-card[data-id]').forEach(attachCard);
    scope.querySelectorAll('a[href*="/books/"]').forEach(attachAnchor);
  }
  function migrateLocal() {
    if (!user || !window.OBApi) return Promise.resolve();
    var flag = MIGRATED_PREFIX + user.id;
    try { if (localStorage.getItem(flag)) return Promise.resolve(); } catch (e) {}
    var ids = localIds().filter(function (id) { return !saved[id]; });
    var failed = [];
    var chain = Promise.resolve();
    ids.forEach(function (id) {
      chain = chain.then(function () {
        return OBApi.addToLibrary(id).then(function () { saved[id] = true; }).catch(function () { failed.push(id); });
      });
    });
    return chain.then(function () {
      if (!failed.length) {
        try { localStorage.setItem(flag, '1'); } catch (e) {}
      }
      // Unmigrated guest saves stay on this device; retry next visit.
      return failed;
    });
  }
  function loadServer() {
    if (!window.OBApi) return;
    OBApi.getMe().then(function (u) {
      user = u;
      if (!u) { paintAll(); return; }
      return OBApi.getLibrary().then(function (d) {
        saved = {};
        (d.books || []).forEach(function (b) { saved[b.book_id] = true; });
        return migrateLocal().then(function (failed) {
          writeLocal(Object.keys(saved).concat(failed || []));
          paintAll();
        });
      });
    }).catch(function () { paintAll(); });
  }
  function start() {
    scan(document);
    loadServer();
    if (window.MutationObserver) {
      var queued = false;
      var mo = new MutationObserver(function () {
        if (queued) return;
        queued = true;
        setTimeout(function () { queued = false; scan(document); }, 80);
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
