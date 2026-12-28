/* Our Boighar — admin edit/remove overlay on book pages.
   Reads /api/books/<slug>/extras: if the owner edited the book's
   information in the admin panel, the new title/author/description show
   here immediately (static page folds in at the next catalogue sync).
   If the book was removed, a removed notice shows and read/download/
   borrow/rating actions hide immediately. No-op otherwise. */
(function () {
  'use strict';
  var script = document.currentScript;
  var API_BASE = (script && script.getAttribute('data-api-base')) ||
    'https://our-boighar-api.towfiqulislam1010.workers.dev';
  var mount = document.querySelector('[data-book-extras], #ob-book-extras');
  var slug = mount && (mount.getAttribute('data-book-slug') || mount.getAttribute('data-slug'));
  if (!slug) {
    var m = location.pathname.match(/\/books\/([^\/]+)\/?/);
    slug = m && decodeURIComponent(m[1]);
  }
  if (!slug) return;

  function hide(el) { if (el) el.style.display = 'none'; }
  function bn(n) {
    return String(n).replace(/[0-9]/g, function (d) {
      return '০১২৩৪৫৬৭৮৯'[Number(d)];
    });
  }

  var base = script.getAttribute('data-baseurl') || '';
  function slugify(s) {
    return String(s || '').toLowerCase().trim()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  }
  /* Publisher line: from extras (dynamic/edited books) or the backfill
     map (known print publishers of static books), linked to the
     automatic publisher profile. Static front-matter line, when
     present, is updated in place instead of duplicated. */
  function paintPublisher(pub, pubEn) {
    if (!pub || String(pub).toLowerCase() === 'our boighar') return;
    var href = pubEn ? base + '/publishers/' + slugify(pubEn) + '/'
      : base + '/profile/?type=publisher&name=' + encodeURIComponent(pub);
    var line = document.getElementById('ob-publisher-line');
    if (!line) {
      var hero = document.querySelector('main section');
      if (!hero) return;
      var ps = hero.querySelectorAll('p'), writer = null;
      for (var i = 0; i < ps.length; i++)
        if (/লেখক|Writer/.test(ps[i].textContent)) { writer = ps[i]; break; }
      if (!writer) return;
      line = document.createElement('p');
      line.id = 'ob-publisher-line';
      line.className = 'text-[15px]';
      writer.parentNode.insertBefore(line, writer.nextSibling);
    }
    line.innerHTML = '';
    var label = document.createElement('span');
    label.textContent = 'প্রকাশক: ';
    var a = document.createElement('a');
    a.className = 'font-bold text-emerald-800 dark:text-emerald-300';
    a.href = href; a.textContent = pub;
    line.appendChild(label); line.appendChild(a);
  }
  /* Publisher map only when the static page has no publisher line
     yet (final books carry it in front matter / final_books sync). */
  if (!document.getElementById('ob-publisher-line')) {
    fetch(base + '/assets/data/publisher-map.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (map) {
        var m = map && map[slug];
        if (m) paintPublisher(m.publisher || m, m.publisher_en);
      }).catch(function () {});
  }

  /* Shared head-started extras fetch (default layout); static-final
     pages start none, and only removed/edited state still needs
     checking there — fetch then, in parallel, off the hero path. */
  (window.__obExtrasPromise ||
    fetch(API_BASE + '/api/books/' + encodeURIComponent(slug) + '/extras')
      .then(function (r) { return r.ok ? r.json() : null; }))
    .then(function (d) {
      if (!d) return;
      if (!d.removed && d.publisher) paintPublisher(d.publisher, d.publisher_en);
      var main = document.querySelector('main');
      if (!main) return;
      if (d.removed) {
        var notice = document.createElement('section');
        notice.setAttribute('role', 'alert');
        notice.style.cssText = 'border:2px solid #b00020;border-radius:16px;padding:20px;margin:16px 0;text-align:center';
        notice.innerHTML = '<h2 style="color:#b00020;margin:0 0 8px">এই বইটি সরানো হয়েছে</h2>' +
          '<p style="margin:0;line-height:1.7">বইটি আর Our Boighar-এ পাওয়া যাচ্ছে না। ' +
          '<a href="../" style="font-weight:700">অন্য বই দেখুন</a></p>';
        var hero = main.querySelector('section');
        if (hero && hero.parentNode) hero.parentNode.insertBefore(notice, hero.nextSibling);
        else main.insertBefore(notice, main.firstChild);
        // Hide read/download/save/share/borrow/rating actions instantly.
        if (hero) {
          hide(hero.querySelector('.grid'));
          var rating = hero.querySelector('#rate-stars');
          if (rating && rating.parentNode) hide(rating.parentNode);
        }
        hide(document.getElementById('ob-book-extras'));
        document.title = 'সরানো হয়েছে — Our Boighar';
        return;
      }
      var heroSec = main.querySelector('section');
      /* Admin-published cover wins immediately: a package uploaded in
         the admin panel carries cover.jpg to R2 and extras returns its
         versioned cover_url, so swap the hero image (and og:image)
         even before the static sync rewrites _books/<slug>.md. This
         runs for every published book, not only edited ones. */
      if (d.cover_url && heroSec) {
        var coverImg = document.getElementById('ob-book-cover') ||
          heroSec.querySelector('img');
        if (coverImg && coverImg.getAttribute('src') !== d.cover_url)
          coverImg.src = d.cover_url;
        var og = document.querySelector('meta[property="og:image"]');
        if (og) og.setAttribute('content', d.cover_url);
      }
      if (!d.edited) return;
      if (d.title) {
        var h1 = heroSec && heroSec.querySelector('h1');
        if (h1) h1.textContent = d.title;
        document.title = d.title + ' — Our Boighar';
        var img = heroSec && heroSec.querySelector('img');
        if (img) img.alt = d.title;
      }
      if (heroSec && d.title_en) {
        var sub = heroSec.querySelector('h1 + p');
        if (sub) sub.textContent = d.title_en;
      }
      if (heroSec && d.author) {
        var ps = heroSec.querySelectorAll('p');
        for (var i = 0; i < ps.length; i++) {
          if (/লেখক|Writer/.test(ps[i].textContent)) {
            var a = ps[i].querySelector('a');
            if (a) a.textContent = d.author;
            break;
          }
        }
      }
      if (d.description) {
        var heads = main.querySelectorAll('h2');
        for (var j = 0; j < heads.length; j++) {
          if (/বইটি সম্পর্কে|About This Book/.test(heads[j].textContent)) {
            var box = heads[j].nextElementSibling;
            if (box) box.textContent = d.description;
            break;
          }
        }
      }
      // Info-table rows: language / subject / year, matched by label.
      var rows = main.querySelectorAll('table tr');
      rows.forEach(function (tr) {
        var cells = tr.querySelectorAll('td');
        if (cells.length < 2) return;
        var label = cells[0].textContent;
        if (/ভাষা|Language/.test(label) && d.language)
          cells[1].textContent = d.language === 'en' ? 'English' : 'বাংলা';
        else if (/বিষয়|Subject/.test(label) && d.categories && d.categories.length)
          cells[1].textContent = d.categories.join(', ');
        else if (/প্রথম প্রকাশ|First Published/.test(label) && d.year)
          cells[1].textContent = bn(d.year);
      });
    })
    .catch(function () { /* offline/404: static page stays as-is */ });
})();
