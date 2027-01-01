/* Our Boighar — automatic publisher + writer profiles.
   Profiles are rendered at runtime from the merged catalogue:
   static search.json + dynamic /api/catalogue/dynamic (dynamic wins,
   removed slugs disappear) + _data/publisher_map.json backfill
   (slug -> {publisher, publisher_en}) for books published before the
   book.json publisher field existed. Adding/removing/updating a book
   therefore updates its publisher and writer profiles immediately,
   with no static sync. Pages show a skeleton until data arrives —
   never a stale static list (no old-flash). */
(function () {
  'use strict';

  function slugify(s) {
    return String(s || '').toLowerCase().trim()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  }
  function bn(n) { return String(n).replace(/[0-9]/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; }); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  /* 'Our Boighar' is the ebook edition publisher, not the print
     publisher — never create a profile for it. */
  /* One writer, many spellings: honorific suffixes and known aliases
     must not split a writer profile. Canonical form wins everywhere. */
  var AUTHOR_ALIASES = {
    'ড. খন্দকার আব্দুল্লাহ জাহাঙ্গীর': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
    'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
    'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহঃ)': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
    'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রাহিমাহুল্লাহ)': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
    'শাইখ মুহাম্মাদ সালেহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'শাইখ মুহাম্মাদ সালিহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মাদ সালিহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মাদ ছালেহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মাদ সালেহ আল-মুনাজ্জেদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মদ বিন সালেহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মদ বিন সালেহ আল-মুনাজ্জিদ · অনুবাদ: মুহাম্মদ শামাউন আলী': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Salih Al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Muhammad Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Muhammad Salih Al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Sheikh Muhammed Salih Al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Sheikh Muhammad Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Sheikh Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ'
  };
  var AUTHOR_SLUGS = {
    'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)': 'abdullah-jahangir',
    'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ': 'muhammad-salih-al-munajjid'
  };
  function authorSlug(name) { return AUTHOR_SLUGS[canonicalAuthor(name)] || slugify(name); }
  function canonicalAuthor(name) {
    var n = String(name || '').trim().replace(/\s+/g, ' ');
    return AUTHOR_ALIASES[n] || n;
  }
  /* Duplicate catalogue entries under an old slug fold into the
     canonical slug (canonical/dynamic entry wins). */
  var SLUG_ALIASES = {
    'pobitro-bible-poriciti-o-porjalocona': 'pobitro-bible-porichiti-o-porjalochona'
  };
  function canonicalSlug(slug) { return SLUG_ALIASES[slug] || slug; }
  function cleanPublisher(p) {
    p = String(p || '').trim();
    return (!p || p.toLowerCase() === 'our boighar') ? null : p;
  }

  /* Merge static + dynamic + backfill into one book list. */
  function mergeBooks(staticBooks, dynamic, publisherMap, writerMap) {
    var removed = {};
    ((dynamic && dynamic.removed_slugs) || []).forEach(function (s) { removed[s] = 1; });
    var bySlug = {}, order = [];
    function put(b) {
       b.slug = canonicalSlug(b.slug);
      if (!b.slug || removed[b.slug]) return;
      if (!bySlug[b.slug]) order.push(b.slug);
      bySlug[b.slug] = b;
    }
    (staticBooks || []).forEach(function (b) {
      put({ slug: b.book_id || b.slug, title: b.title, title_en: b.title_en,
            author: canonicalAuthor(b.author), translator: canonicalAuthor(b.translator), cover: b.cover, url: b.url,
            publisher: cleanPublisher(b.publisher),
            publisher_en: b.publisher_en || null,
            summary_file: b.summary_file || null,
            quiz_count: b.quiz_count || 0, dynamic: false });
    });
    ((dynamic && dynamic.books) || []).forEach(function (b) {
      if (b.removed) { delete bySlug[b.slug]; return; }
      var prev = bySlug[b.slug] || {};
      put({ slug: b.slug, title: b.title, title_en: b.title_en,
            author: canonicalAuthor(b.author), translator: canonicalAuthor(b.translator || prev.translator), cover: b.cover_url || prev.cover,
            url: prev.url || null,
            publisher: cleanPublisher(b.publisher) || prev.publisher || null,
            publisher_en: b.publisher_en || prev.publisher_en || null,
            summary_file: b.summary_url || null,
            quiz_count: b.quiz_count || 0,
            full_url: b.full_url, updated_at: b.updated_at || 0,
            dynamic: true });
    });
    var map = publisherMap || {}, wmap = writerMap || {};
    return order.filter(function (s) { return bySlug[s]; }).map(function (s) {
      var b = bySlug[s], m = map[s], w = wmap[s];
      if (!b.publisher && m) {
        b.publisher = cleanPublisher(m.publisher || m);
        b.publisher_en = b.publisher_en || m.publisher_en || null;
      }
      /* Writer backfill: canonical author for final-version books
         (spelling variants / translator-credited static entries). */
      if (w && w.author) b.author = canonicalAuthor(w.author);
      if (w && w.translator) b.translator = canonicalAuthor(w.translator);
      return b;
    });
  }

  function publisherSlug(b) {
    return slugify(b.publisher_en || b.publisher);
  }
  /* Group books by publisher or writer. Returns
     [{name, name_en, slug, books}] sorted by count desc, name. */
  function groupProfiles(books, kind) {
    var groups = {};
    (books || []).forEach(function (b) {
      /* Writer profiles include translator-credited books too:
         a book appears under its author and its translator. */
      var names = kind === 'publisher' ? [b.publisher]
        : [canonicalAuthor(b.author), canonicalAuthor(b.translator)];
      var seen = {};
      names.forEach(function (name) {
        if (!name) return;
        var slug = kind === 'publisher' ? publisherSlug(b) : authorSlug(name);
        if (!slug || seen[slug]) return;
        seen[slug] = 1;
        if (!groups[slug]) groups[slug] = {
          name: name, slug: slug, books: [],
          name_en: kind === 'publisher' ? (b.publisher_en || null) : null };
        if (!groups[slug].books.some(function (x) { return x.slug === b.slug; }))
          groups[slug].books.push(b);
      });
    });
    return Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) {
        return b.books.length - a.books.length ||
          String(a.name).localeCompare(String(b.name), 'bn');
      });
  }
  function profileBooks(books, kind, slug, name) {
    var g = groupProfiles(books, kind).filter(function (x) {
      return x.slug === slug || (name && x.name === canonicalAuthor(name));
    })[0];
    return g || null;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mergeBooks: mergeBooks, groupProfiles: groupProfiles,
      profileBooks: profileBooks, slugify: slugify, cleanPublisher: cleanPublisher, canonicalAuthor: canonicalAuthor, authorSlug: authorSlug };
    return;
  }

  window.OBProfiles = { mergeBooks: mergeBooks, groupProfiles: groupProfiles,
    profileBooks: profileBooks, slugify: slugify, load: null };
  var cfg = window.OB_PROFILE || {};
  var base = cfg.baseurl || '';
  var api = cfg.apiBase || 'https://our-boighar-api.towfiqulislam1010.workers.dev';

  function card(b) {
    var href = b.url || (base + '/reader.html?file=' +
      encodeURIComponent(b.full_url || '') + '&title=' + encodeURIComponent(b.title));
    var actions = '<a href="' + esc(href) + '" class="inline-block text-xs font-bold px-2 py-1 rounded bg-emerald-600 text-white">সম্পূর্ণ পড়ুন</a>';
    if (b.summary_file) actions += ' <a href="' + esc(base + '/reader.html?file=' +
      encodeURIComponent(b.summary_file) + '&title=' + encodeURIComponent(b.title)) +
      '" class="inline-block text-xs font-bold px-2 py-1 rounded bg-neutral-200 dark:bg-neutral-700">সংক্ষেপ</a>';
    if (b.quiz_count) actions += ' <a href="' + esc(base + '/quiz/?book=' +
      encodeURIComponent(b.slug)) + '" class="inline-block text-xs font-bold px-2 py-1 rounded bg-amber-600 text-white">কুইজ</a>';
    return '<div class="group"><a href="' + esc(href) + '">' +
      '<div class="relative rounded-xl overflow-hidden shadow bg-neutral-100 dark:bg-neutral-700 aspect-[2/3]">' +
      '<img src="' + esc(b.cover || '') + '" alt="' + esc(b.title) + '" loading="lazy" class="w-full h-full object-cover"></div>' +
      '<h3 class="font-semibold text-sm leading-snug mt-2 line-clamp-2">' + esc(b.title) + '</h3></a>' +
      '<p class="text-xs text-neutral-500 mt-0.5 line-clamp-1">' + esc(b.author || '') + '</p>' +
      '<p class="mt-1.5 flex flex-wrap gap-1">' + actions + '</p></div>';
  }
  function skeleton(el, n) {
    el.innerHTML = Array.from({ length: n || 10 }, function () {
      return '<div class="animate-pulse"><div class="rounded-xl bg-neutral-200 dark:bg-neutral-700 aspect-[2/3]"></div>' +
        '<div class="h-3 bg-neutral-200 dark:bg-neutral-700 rounded mt-2"></div></div>';
    }).join('');
  }
  function load() {
    function j(url) {
      return fetch(url).then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return Promise.all([
      j(base + '/search.json'),
      j(api + '/api/catalogue/dynamic'),
      j(base + '/assets/data/publisher-map.json'),
      j(base + '/assets/data/writer-map.json')
    ]).then(function (r) { return mergeBooks(r[0] || [], r[1], r[2] || {}, r[3] || {}); });
  }

  window.OBProfiles.load = load;
  document.addEventListener('DOMContentLoaded', function () {
    var grid = document.getElementById('ob-profile-books');
    var index = document.getElementById('ob-profiles-index');
    if (!grid && !index) return;
    if (grid) skeleton(grid);
    load().then(function (books) {
      if (index) {
        var kind = index.getAttribute('data-kind') || 'publisher';
        var groups = groupProfiles(books, kind);
        var count = document.getElementById('ob-profiles-count');
        if (count) count.textContent = bn(groups.length);
        index.innerHTML = groups.map(function (g) {
          var href = base + (kind === 'publisher'
            ? '/publishers/' + g.slug + '/'
            : (AUTHOR_SLUGS[g.name] ? '/authors/' + AUTHOR_SLUGS[g.name] + '/'
              : '/profile/?type=writer&slug=' + encodeURIComponent(g.slug) +
              '&name=' + encodeURIComponent(g.name)));
          var cover = (g.books[0] && g.books[0].cover) || '';
          return '<a href="' + esc(href) + '" class="bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl p-4 shadow-sm flex items-center gap-3">' +
            (cover ? '<img src="' + esc(cover) + '" alt="" class="w-11 aspect-[2/3] object-cover rounded shadow">' : '') +
            '<span class="flex-1 min-w-0"><span class="block font-bold leading-snug line-clamp-2">' + esc(g.name) + '</span>' +
            (g.name_en ? '<span class="block text-xs text-neutral-500">' + esc(g.name_en) + '</span>' : '') +
            '<span class="block text-xs font-bold text-neutral-500 mt-0.5">' + bn(g.books.length) + ' টি বই</span></span></a>';
        }).join('') || '<p class="text-neutral-500">কোনো প্রোফাইল পাওয়া যায়নি।</p>';
      }
      if (grid) {
        var q = new URLSearchParams(location.search);
        var kind2 = grid.getAttribute('data-kind') || q.get('type') || 'publisher';
        var slug = grid.getAttribute('data-slug') || q.get('slug') || '';
        var name = grid.getAttribute('data-name') || q.get('name') || '';
        var g2 = profileBooks(books, kind2, slug, name);
        var title = document.getElementById('ob-profile-name');
        var sub = document.getElementById('ob-profile-sub');
        if (!g2) {
          if (title) title.textContent = name || 'প্রোফাইল পাওয়া যায়নি';
          grid.innerHTML = '<p class="text-neutral-500 col-span-full">এই প্রোফাইলের কোনো বই এখন তালিকায় নেই।</p>';
          return;
        }
        if (title) title.textContent = g2.name;
        document.title = g2.name + ' — Our Boighar';
        if (sub) sub.textContent = (g2.name_en ? g2.name_en + ' · ' : '') +
          bn(g2.books.length) + ' টি বই';
        grid.innerHTML = g2.books.map(card).join('');
      }
    });
  });
})();
