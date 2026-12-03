/* Our Boighar — Tailwind v3 build config.
   The site used to load Tailwind from the Play CDN (cdn.tailwindcss.com),
   which cost a slow redirect + a big script + in-browser CSS compiling on
   every first visit. The CSS is now prebuilt and committed, and every page
   loads it as a plain file (see _layouts/default.html).
   Config mirrors the old CDN setup exactly: darkMode 'class' only, no
   custom colours or fonts — the site's own theme lives in the <style>
   block in _layouts/default.html.
   Rebuild after adding any NEW Tailwind class anywhere in the site:
       npx tailwindcss@3.4.17 -c tailwind.config.js -i assets/css/tailwind.input.css -o assets/css/tailwind.css --minify
   (Node + npx only; nothing is installed into the repo.) */
module.exports = {
  darkMode: 'class',
  content: [
    './**/*.html',
    './**/*.js',
    './**/*.py',
    './**/*.md',
    '!./node_modules/**',
    '!./.git/**',
    '!./worker/**',
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
