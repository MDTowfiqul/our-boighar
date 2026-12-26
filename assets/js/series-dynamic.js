/* Our Boighar — automatic series profile.
   Series pages are static Jekyll (fallback). At runtime this merges the
   static catalogue (search.json) with the dynamic catalogue
   (/api/catalogue/dynamic): dynamic books override static ones, removed
   slugs disappear, and new dynamic books in the series appear at once —
   no static sync needed. If either fetch fails, the static page stands. */
(function () {
  'use strict';

  function cleanTitle(t) {
    return String(t || '')
      .replace(/\(\s*রাঃ\s*\)\s*রাঃ/g, '(রাঃ)')   /* উসমান (রাঃ) রাঃ -> উসমান (রাঃ) */
      .replace(/\(\s*রা\.\s*\)\s*রা\./g, '(রা.)')
      .replace(/\s+/g, ' ').trim();
  }
  function normTitle(t) {
    return cleanTitle(t).toLowerCase()
      .replace(/ওমর/g, 'উমর')
      .replace(/\(\s*(রাঃ|রা\.|রহঃ|রহ\.|সাঃ)\s*\)/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  function slugify(s) {
    return String(s || '').toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function bn(n) { return String(n).replace(/[0-9]/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; }); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* Merge static + dynamic into the series book list.
     cfg: {name, slug}. Returns sorted [{slug,title,title_en,author,cover,
     url,order,summary_file,quiz_count,dynamic}] */
  function mergeSeries(staticBooks, dynamic, cfg) {
    var removed = {};
    ((dynamic && dynamic.removed_slugs) || []).forEach(function (s) { removed[s] = 1; });
    var bySlug = {}, order = [];
    function put(b) {
      if (!b.slug || removed[b.slug]) return;
      if (!bySlug[b.slug]) order.push(b.slug);
      bySlug[b.slug] = b;
    }
    (staticBooks || []).forEach(function (b) {
      put({ slug: b.book_id || b.slug, title: b.title, title_en: b.title_en,
            author: b.author, cover: b.cover, url: b.url,
            series: b.series, series_en: b.series_en,
            order: b.series_order, summary_file: b.summary_file || null,
            quiz_count: b.quiz_count || 0, dynamic: false });
    });
    /* dynamic wins; a replaced book (new slug, same title) drops the old */
    var titleToSlug = {};
    order.forEach(function (s) { titleToSlug[normTitle(bySlug[s].title)] = s; });
    ((dynamic && dynamic.books) || []).forEach(function (b) {
      if (b.removed) { delete bySlug[b.slug]; return; }
      var prev = bySlug[b.slug];
      var twin = !prev && titleToSlug[normTitle(b.title)];
      var base = prev || (twin ? bySlug[twin] : null);
      if (twin) { delete bySlug[twin]; }
      put({ slug: b.slug, title: b.title, title_en: b.title_en,
            author: b.author, cover: b.cover_url || (base && base.cover),
            url: base && base.url ? base.url : null,
            series: b.series || (base && base.series),
            series_en: b.series_en || (base && base.series_en),
            order: b.series_order != null ? b.series_order : (base && base.order),
            summary_file: b.summary_url || null,
            quiz_count: b.quiz_count || 0,
            full_url: b.full_url, updated_at: b.updated_at || 0,
            dynamic: true, dynamicOnly: !base });
    });
    var books = order.filter(function (s) { return bySlug[s]; })
      .map(function (s) { return bySlug[s]; })
      .filter(function (b) {
        return b.series === cfg.name ||
          (b.series_en && slugify(b.series_en) === cfg.slug) ||
          /* packages published without series fields still belong when the
             series name is part of the book title (e.g. ১৫০টি শিক্ষণীয় ঘটনা) */
          (b.dynamic && cfg.name && cleanTitle(b.title).indexOf(cfg.name) >= 0);
      });
    books.forEach(function (b) { b.title = cleanTitle(b.title); });
    books.sort(function (a, b) {
      var oa = a.order != null ? +a.order : 1e9, ob = b.order != null ? +b.order : 1e9;
      if (oa !== ob) return oa - ob;
      return (a.updated_at || 0) - (b.updated_at || 0);
    });
    return books;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mergeSeries: mergeSeries, cleanTitle: cleanTitle };
    return;
  }

  var cfg = window.OB_SERIES;
  if (!cfg || !cfg.name) return;
  var base = cfg.baseurl || '';
  var api = cfg.apiBase || 'https://our-boighar-api.towfiqulislam1010.workers.dev';

  function card(b) {
    var href = b.url || (base + '/reader.html?file=' + encodeURIComponent(b.full_url || '') +
                         '&title=' + encodeURIComponent(b.title));
    var badge = b.order != null
      ? '<span class="absolute top-2 left-2 bg-black/55 text-white text-xs font-bold px-2 py-0.5 rounded">' +
        '<span data-bn="অংশ ' + bn(b.order) + '" data-en="Part ' + b.order + '">অংশ ' + bn(b.order) + '</span></span>'
      : '';
    var actions = '<a href="' + esc(href) + '" class="inline-block text-xs font-bold px-2 py-1 rounded bg-emerald-600 text-white" data-bn="সম্পূর্ণ পড়ুন" data-en="Read full">সম্পূর্ণ পড়ুন</a>';
    if (b.summary_file)
      actions += ' <a href="' + esc(base + '/reader.html?file=' + encodeURIComponent(b.summary_file) +
        '&title=' + encodeURIComponent(b.title)) + '" class="inline-block text-xs font-bold px-2 py-1 rounded bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200" data-bn="সংক্ষেপ" data-en="Summary">সংক্ষেপ</a>';
    if (b.quiz_count)
      actions += ' <a href="' + esc(base + '/quiz/?book=' + encodeURIComponent(b.slug)) +
        '" class="inline-block text-xs font-bold px-2 py-1 rounded bg-amber-600 text-white" data-bn="কুইজ" data-en="Quiz">কুইজ</a>';
    return '<div class="group"><a href="' + esc(href) + '">' +
      '<div class="relative rounded-xl overflow-hidden shadow bg-neutral-100 dark:bg-neutral-700 aspect-[2/3]">' +
      '<img src="' + esc(b.cover || '') + '" alt="' + esc(b.title) + '" loading="lazy" class="w-full h-full object-cover transition-[filter] duration-200 group-hover:brightness-105">' +
      badge + '</div>' +
      '<h3 class="font-semibold text-sm sm:text-[15px] leading-snug min-h-[2.75em] mt-2 line-clamp-2 group-hover:text-emerald-700 dark:group-hover:text-emerald-400" data-bn="' +
      esc(b.title) + '" data-en="' + esc(b.title_en || b.title) + '">' + esc(b.title) + '</h3></a>' +
      '<p class="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">' + esc(b.author || '') + '</p>' +
      '<div class="flex flex-wrap gap-1 mt-2">' + actions + '</div></div>';
  }

  function render(books) {
    if (!books.length) return;
    var main = document.querySelector('main');
    if (!main) return;
    var grid = main.querySelector('div.grid');
    if (grid) grid.innerHTML = books.map(card).join('');
    var authors = [];
    books.forEach(function (b) { if (b.author && authors.indexOf(b.author) < 0) authors.push(b.author); });
    var head = main.querySelector('section');
    if (head) {
      var ps = head.querySelectorAll('p');
      ps.forEach(function (p) {
        if (/এই সিরিজের|Books in this series/.test(p.textContent)) {
          p.innerHTML = '<span data-bn="এই সিরিজের" data-en="Books in this series">এই সিরিজের</span> ' +
            bn(books.length) + ' <span data-bn="টি বই" data-en="books">টি বই</span> · ' + esc(authors.join(', '));
        } else if (p.hasAttribute('data-bn') && cfg.staticCount && books.length !== cfg.staticCount) {
          var dBn = cfg.name + ' সিরিজের ' + bn(books.length) + 'টি বই একসাথে — সম্পূর্ণ বই, সংক্ষেপ ও কুইজসহ অনলাইনে পড়ুন।';
          var dEn = books.length + ' books of the ' + (cfg.nameEn || cfg.name) + ' series together — read online with summary and quiz.';
          p.setAttribute('data-bn', dBn); p.setAttribute('data-en', dEn);
          p.textContent = document.documentElement.lang === 'en' ? dEn : dBn;
        }
      });
      var stack = head.querySelector('span.relative');
      if (stack) {
        var cls = ['absolute inset-0 w-full h-full object-cover rounded-xl shadow rotate-[6deg] translate-x-2',
                   'absolute inset-0 w-full h-full object-cover rounded-xl shadow rotate-[-5deg] -translate-x-1.5',
                   'absolute inset-0 w-full h-full object-cover rounded-xl shadow-lg'];
        var picks = [books[2], books[1], books[0]].filter(Boolean);
        stack.innerHTML = picks.map(function (b, i) {
          return '<img src="' + esc(b.cover || '') + '" alt="" class="' + cls[3 - picks.length + i] + '">';
        }).join('');
      }
    }
    if (window.OBLibraryCards && window.OBLibraryCards.refresh) window.OBLibraryCards.refresh();
  }

  function reveal() {
    if (window.__obSeriesFallback) clearTimeout(window.__obSeriesFallback);
    document.documentElement.classList.remove('ob-series-loading');
  }
  var timer = setTimeout(reveal, 3500); /* slow API: static page stands */
  Promise.all([
    fetch(base + '/search.json').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }),
    fetch(api + '/api/catalogue/dynamic').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
  ]).then(function (res) {
    clearTimeout(timer);
    if (res[1]) render(mergeSeries(res[0], res[1], cfg)); /* else API down: static */
    reveal();
  }).catch(function () { clearTimeout(timer); reveal(); });
})();
