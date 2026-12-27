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

console.log('profiles-dynamic: all assertions passed');
