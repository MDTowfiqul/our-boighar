/* Synthetic test: node scripts/test-profiles-dynamic.js */
const assert = require('assert');
const { mergeBooks, groupProfiles, profileBooks } =
  require('../assets/js/profiles-dynamic.js');

const statik = [
  { book_id: 'a', title: 'A', author: 'Writer One', cover: '/a.jpg', url: '/books/a/' },
  { book_id: 'b', title: 'B', author: 'Writer Two', cover: '/b.jpg', url: '/books/b/' },
  { book_id: 'gone', title: 'Gone', author: 'Writer One' },
];
const dynamic = {
  removed_slugs: ['gone'],
  books: [
    { slug: 'a', title: 'A2', author: 'Writer One', publisher: 'পিস পাবলিকেশন',
      publisher_en: 'Peace Publication', quiz_count: 10 },
    { slug: 'c', title: 'C', author: 'Writer One', publisher: 'পিস পাবলিকেশন',
      publisher_en: 'Peace Publication' },
    { slug: 'd', title: 'D', author: 'Writer Three', publisher: 'Our Boighar' },
  ],
};
const map = { b: { publisher: 'পিস পাবলিকেশন', publisher_en: 'Peace Publication' } };

const books = mergeBooks(statik, dynamic, map, { b: { author: 'Writer One' } });
assert.deepStrictEqual(books.map(b => b.slug), ['a', 'b', 'c', 'd'], 'removed gone, dynamic added');
assert.strictEqual(books[0].title, 'A2', 'dynamic wins');

const pubs = groupProfiles(books, 'publisher');
assert.strictEqual(pubs.length, 1, 'Our Boighar is not a print publisher');
assert.strictEqual(pubs[0].slug, 'peace-publication');
assert.strictEqual(pubs[0].books.length, 3, 'a+b(backfill)+c');

const peace = profileBooks(books, 'publisher', 'peace-publication');
assert.strictEqual(peace.books.length, 3);
const w1 = profileBooks(books, 'writer', null, 'Writer One');
assert.strictEqual(w1.books.length, 3, 'writer backfill canonicalises b; removed excluded');

/* Removal updates profile immediately. */
const after = mergeBooks(statik,
  { removed_slugs: ['gone', 'c'], books: dynamic.books }, map);
assert.strictEqual(profileBooks(after, 'publisher', 'peace-publication').books.length, 2);

/* Jahangir variants merge into one writer profile. */
const jah = mergeBooks([
  { book_id: 'j1', title: 'J1', author: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)' },
  { book_id: 'j2', title: 'J2', author: 'ড. খন্দকার আব্দুল্লাহ জাহাঙ্গীর' },
], { books: [
  { slug: 'j3', title: 'J3', author: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর' },
  { slug: 'j4', title: 'J4', author: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহঃ)' },
  { slug: 'j5', title: 'J5', author: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রাহিমাহুল্লাহ)' },
] }, {});
const jg = groupProfiles(jah, 'writer');
assert.strictEqual(jg.length, 1, 'all Jahangir variants one profile');
assert.strictEqual(jg[0].books.length, 5);
assert.strictEqual(jg[0].slug, 'abdullah-jahangir');
assert.strictEqual(profileBooks(jah, 'writer', null, 'ড. খন্দকার আব্দুল্লাহ জাহাঙ্গীর').books.length, 5);

console.log('profiles-dynamic: all assertions passed');

/* Translator-credited books appear in translator profile too;
   duplicate old-slug Bible folds into canonical slug. */
const tr = mergeBooks([
  { book_id: 'pobitro-bible-poriciti-o-porjalocona', title: 'Bible old', author: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর' },
], { books: [
  { slug: 'izharul-haq-vol-1', title: 'ইযহারুল হক ১', author: 'রাহমাতুল্লাহ কীরানবী', translator: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর' },
  { slug: 'fiqhus-sunani-wal-asar-vol-1', title: 'ফিকহুস ১', author: 'আমীমুল ইহসান', translator: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রাহিমাহুল্লাহ)' },
  { slug: 'al-fiqhul-akbar-bonganubad-o-bekkha', title: 'আল-ফিকহুল আকবার', author: 'ইমাম আবু হানীফা (রহ.)', translator: 'ড. খন্দকার আব্দুল্লাহ জাহাঙ্গীর' },
  { slug: 'pobitro-bible-porichiti-o-porjalochona', title: 'Bible', author: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর' },
] }, {}, { 'al-fiqhul-akbar-bonganubad-o-bekkha': { translator: 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)' } });
assert.strictEqual(tr.filter(b => b.slug.includes('pobitro')).length, 1, 'duplicate Bible folded');
const jp = profileBooks(tr, 'writer', 'abdullah-jahangir');
assert.strictEqual(jp.books.length, 4, '3 translator books + Bible in Jahangir profile');
assert.strictEqual(profileBooks(tr, 'writer', null, 'রাহমাতুল্লাহ কীরানবী').books.length, 1, 'original author keeps book');
console.log('translator grouping: passed');

/* Munajjid variants merge into one English-slug writer profile. */
const mun = mergeBooks([
  { book_id: 'm1', title: 'M1', author: 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ' },
  { book_id: 'm2', title: 'M2', author: 'Salih Al-Munajjid' },
  { book_id: 'm3', title: 'M3', author: 'Sheikh Muhammed Salih Al-Munajjid' },
], { books: [
  { slug: 'm4', title: 'M4', author: 'শাইখ মুহাম্মাদ সালিহ আল-মুনাজ্জিদ' },
  { slug: 'm5', title: 'M5', author: 'মুহাম্মাদ ছালেহ আল-মুনাজ্জিদ' },
  { slug: 'm6', title: 'M6', author: 'Muhammad Salih al-Munajjid' },
] }, {});
const mg = groupProfiles(mun, 'writer');
assert.strictEqual(mg.length, 1, 'all Munajjid variants one profile');
assert.strictEqual(mg[0].books.length, 6);
assert.strictEqual(mg[0].slug, 'muhammad-salih-al-munajjid');
assert.strictEqual(mg[0].name, 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ');
console.log('munajjid grouping: passed');
