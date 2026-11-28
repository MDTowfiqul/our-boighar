/* Our Boighar audio player — Phase 6.
   window.OBAudio = { cover, openItem, closePlayer, isPlayable,
                      playableLabel, resume }
   Honest degradation: YouTube plays in-page via the IFrame API (no waveform,
   no quality toggle — a YouTube stream cannot be analysed). Direct MP3s use
   an <audio> element + Web Audio AnalyserNode waveform, shown ONLY when
   analysis actually yields data. Everything else is not playable in-page:
   openItem returns false and Worker 2 handles it (new tab / MEGA / disabled).
   No network calls except the YouTube IFrame API + the YouTube embed itself.
   No emojis. */
(function () {
  'use strict';

  var RESUME_KEY = 'ob-audio-resume';
  var THEME_KEY = 'ob-audio-theme';
  var YT_API_URL = 'https://www.youtube.com/iframe_api';
  var SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  var SLEEP_OPTIONS = [0, 5, 10, 15, 30]; /* minutes; 0 = off */
  var THEMES = [
    { id: 'dark', label: 'অন্ধকার' },
    { id: 'gold', label: 'সোনালি' },
    { id: 'green', label: 'সবুজ' },
    { id: 'light', label: 'আলো' }
  ];
  var WAVE_BARS = 28;

  /* 6 dark palettes, gold border on every one (Our Reader round-5 language). */
  var PALETTES = [
    { bg: '#1a1d21', bg2: '#262b31' }, /* dark charcoal */
    { bg: '#12261a', bg2: '#1b3a28' }, /* deep green */
    { bg: '#0f2426', bg2: '#173a3d' }, /* deep teal */
    { bg: '#2a1d10', bg2: '#3d2a16' }, /* deep brown */
    { bg: '#141d2e', bg2: '#1e2c47' }, /* deep slate-blue */
    { bg: '#2b1216', bg2: '#3d1a20' }  /* deep maroon */
  ];

  /* ---------- small helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return h;
  }
  function bnDigits(s) {
    return String(s).replace(/[0-9]/g, function (d) { return '০১২৩৪৫৬৭৮৯'[Number(d)]; });
  }
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var mm = String(m);
    var ss = (s < 10 ? '0' : '') + s;
    var out = h ? h + ':' + (m < 10 ? '0' : '') + m + ':' + ss : mm + ':' + ss;
    return bnDigits(out);
  }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function $(id) { return document.getElementById(id); }
  function icon(name) {
    return '<svg class="ob-ic" aria-hidden="true"><use href="#ob-ic-' + name + '"/></svg>';
  }
  /* Inline SVGs (no site symbol exists for these), matching the existing
     icons' stroke style: stroke currentColor, width 2, round caps/joins. */
  var SVG_PAUSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>';
  var SVG_VOLUME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  var SVG_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  /* ---------- covers ---------- */
  function paletteFor(id) {
    return PALETTES[fnv1a(String(id == null ? '' : id)) % PALETTES.length];
  }
  function cover(id, title, speaker) {
    var p = paletteFor(id);
    var t = String(title == null ? '' : title);
    var sp = speaker ? String(speaker) : '';
    var html = '<div class="ob-audio-cover" style="background:linear-gradient(160deg,' +
      p.bg2 + ' 0%,' + p.bg + ' 100%)">' +
      '<span class="ob-audio-cover-title">' + esc(t) + '</span>' +
      (sp ? '<span class="ob-audio-cover-speaker">' + esc(sp) + '</span>' : '') +
      '</div>';
    return html;
  }

  /* ---------- item classification ---------- */
  function isMp3Url(url) {
    return typeof url === 'string' && /\.mp3(\?|#|$)/i.test(url);
  }
  function effectiveKind(item) {
    if (!item || typeof item !== 'object') return null;
    if (item.type === 'youtube_playlist') return 'youtube_playlist';
    if (item.type === 'youtube') return 'youtube';
    if (item.type === 'audio' || isMp3Url(item.url)) return 'audio';
    return null;
  }
  function firstPlayable(item) {
    if (!item || typeof item !== 'object') return null;
    if (Array.isArray(item.children) && item.children.length) {
      for (var i = 0; i < item.children.length; i++) {
        var found = firstPlayable(item.children[i]);
        if (found) return found;
      }
      return null;
    }
    return effectiveKind(item) ? item : null;
  }
  function isPlayable(item) {
    return !!firstPlayable(item);
  }
  function playableLabel(item) {
    if (!item || typeof item !== 'object') return 'লিংক নেই';
    if (item.type === 'mega') return 'MEGA ফোল্ডার';
    if (!item.url && !item.mega && item.type !== 'youtube' && item.type !== 'youtube_playlist' && item.type !== 'audio') {
      /* nolink and anything with no destination at all */
      if (item.type === 'nolink' || !item.type) return 'লিংক নেই';
    }
    if (item.type === 'nolink') return 'লিংক নেই';
    if (isPlayable(item)) return 'শুনুন';
    return 'খুলুন';
  }

  /* ---------- resume ---------- */
  function resume() {
    var raw = read(RESUME_KEY);
    if (!raw) return null;
    try {
      var r = JSON.parse(raw);
      if (!r || typeof r !== 'object' || !r.itemId) return null;
      return r;
    } catch (e) { return null; }
  }
  function saveResume() {
    if (!state.item) return;
    var pos = currentPosition();
    if (!(pos > 0) && state.startSeconds <= 0) {
      /* Nothing worth resuming yet; still record the item so the page can
         offer "যেখানে থেমেছিলেন" only once playback has actually begun. */
      if (!(pos > 0)) return;
    }
    var entry = {
      itemId: state.item.id,
      title: state.item.title,
      speaker: state.item.speaker || null,
      type: state.item.type,
      url: state.item.url || null,
      collectionId: state.collectionId,
      position: Math.floor(pos),
      updatedAt: Date.now()
    };
    store(RESUME_KEY, JSON.stringify(entry));
    state.lastSavedAt = Date.now();
    state.lastSavedPos = entry.position;
  }

  /* ---------- YouTube URL parsing ---------- */
  function ytVideoId(url) {
    if (typeof url !== 'string') return null;
    var m;
    try {
      var u = new URL(url, 'https://www.youtube.com');
      var host = u.hostname.replace(/^www\./, '');
      if (host === 'youtu.be') {
        m = u.pathname.slice(1).match(/^[A-Za-z0-9_-]{6,}/);
        return m ? m[0] : null;
      }
      if (host.indexOf('youtube.com') !== -1 || host.indexOf('youtube-nocookie.com') !== -1) {
        var v = u.searchParams.get('v');
        if (v) return v;
        m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{6,})/);
        if (m) return m[1];
      }
    } catch (e) { /* fall through to regex */ }
    m = url.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
    if (m) return m[1];
    m = url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
    if (m) return m[1];
    m = url.match(/\/embed\/([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : null;
  }
  function ytPlaylistId(url) {
    if (typeof url !== 'string') return null;
    try {
      var u = new URL(url, 'https://www.youtube.com');
      var list = u.searchParams.get('list');
      if (list) return list;
      /* Short playlist links carry the playlist ID as the path
         (youtu.be/PL...) — a PL id is a playlist, not a video. */
      if (u.hostname.replace(/^www\./, '') === 'youtu.be') {
        var seg = u.pathname.replace(/^\//, '').split('/')[0];
        if (seg && seg.indexOf('PL') === 0) return seg;
      }
    } catch (e) {}
    var m = url.match(/[?&]list=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    var s = url.match(/youtu\.be\/(PL[A-Za-z0-9_-]+)/);
    return s ? s[1] : null;
  }

  /* ---------- state ---------- */
  var state = {
    item: null,           /* the resolved playable leaf item */
    collectionId: null,
    collectionName: '',
    kind: null,           /* 'youtube' | 'youtube_playlist' | 'audio' */
    startSeconds: 0,
    playing: false,
    duration: 0,
    position: 0,
    speed: 1,
    sleepMinutes: 0,
    sleepTimerId: null,
    sleepEndsAt: 0,
    theme: 'dark',
    quality: null,        /* 'lq' | 'hq' when variants exist, else null */
    lastSavedAt: 0,
    lastSavedPos: -1,
    pendingSeek: null,    /* seconds to seek once the player is ready */
    seekApplied: false,
    ytReady: false
  };
  var ytPlayer = null;
  var ytApiPromise = null;
  var audioEl = null;
  var audioCtx = null, analyser = null, analyserData = null;
  var audioSource = null;
  var waveRaf = 0, waveFrames = 0, waveSeenData = false, waveHidden = false;
  var progressTimer = 0;
  var pendingOpen = null;
  var domReady = false;

  /* ---------- theme ---------- */
  function loadTheme() {
    var t = read(THEME_KEY);
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === t) return t;
    return 'dark';
  }
  function applyTheme(id) {
    state.theme = id;
    store(THEME_KEY, id);
    var full = $('ob-audio-full');
    if (full) full.setAttribute('data-ob-theme', id);
    var btns = document.querySelectorAll('.ob-audio-theme-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', btns[i].getAttribute('data-ob-theme') === id);
    }
  }

  /* ---------- mount points ---------- */
  function miniEl() {
    var el = $('ob-audio-mini');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ob-audio-mini';
      document.body.appendChild(el);
    }
    return el;
  }
  function fullEl() {
    var el = $('ob-audio-full');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ob-audio-full';
      document.body.appendChild(el);
    }
    return el;
  }

  /* ---------- position / duration ---------- */
  function currentPosition() {
    if (state.kind === 'audio' && audioEl) return audioEl.currentTime || 0;
    if (ytPlayer && state.ytReady) {
      try { return ytPlayer.getCurrentTime() || 0; } catch (e) { return state.position; }
    }
    return state.position || 0;
  }
  function currentDuration() {
    if (state.kind === 'audio' && audioEl) return audioEl.duration || 0;
    if (ytPlayer && state.ytReady) {
      try { return ytPlayer.getDuration() || 0; } catch (e) { return state.duration; }
    }
    return state.duration || 0;
  }

  /* ---------- sleep timer ---------- */
  function clearSleepTimer() {
    if (state.sleepTimerId) { clearTimeout(state.sleepTimerId); state.sleepTimerId = null; }
    state.sleepMinutes = 0; state.sleepEndsAt = 0;
    updateSleepButton();
  }
  function setSleepTimer(minutes) {
    clearSleepTimer();
    if (!minutes) return;
    state.sleepMinutes = minutes;
    state.sleepEndsAt = Date.now() + minutes * 60000;
    state.sleepTimerId = setTimeout(function () {
      state.sleepTimerId = null;
      state.sleepMinutes = 0; state.sleepEndsAt = 0;
      pausePlayback();
      updateSleepButton();
    }, minutes * 60000);
    updateSleepButton();
  }
  function updateSleepButton() {
    var btns = document.querySelectorAll('[data-ob-sleep-btn]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].textContent = state.sleepMinutes ? ('ঘুম ' + state.sleepMinutes + ' মি') : 'ঘুম';
      btns[i].classList.toggle('on', !!state.sleepMinutes);
    }
    var items = document.querySelectorAll('.ob-audio-menu-btn[data-ob-sleep]');
    for (var j = 0; j < items.length; j++) {
      items[j].classList.toggle('on', Number(items[j].getAttribute('data-ob-sleep')) === state.sleepMinutes);
    }
  }

  /* ---------- speed ---------- */
  function applySpeed(rate) {
    state.speed = rate;
    if (state.kind === 'audio' && audioEl) audioEl.playbackRate = rate;
    if (ytPlayer && state.ytReady) {
      try { ytPlayer.setPlaybackRate(rate); } catch (e) {}
    }
    var btns = document.querySelectorAll('[data-ob-speed-btn]');
    for (var i = 0; i < btns.length; i++) btns[i].textContent = (rate === 1 ? '১×' : bnDigits(String(rate)) + '×');
    var items = document.querySelectorAll('.ob-audio-menu-btn[data-ob-speed]');
    for (var j = 0; j < items.length; j++) {
      items[j].classList.toggle('on', Number(items[j].getAttribute('data-ob-speed')) === rate);
    }
  }

  /* ---------- playback core ---------- */
  function playPlayback() {
    if (state.kind === 'audio' && audioEl) {
      var p = audioEl.play();
      if (p && p.catch) p.catch(function () {});
    } else if (ytPlayer && state.ytReady) {
      try { ytPlayer.playVideo(); } catch (e) {}
    }
  }
  function pausePlayback() {
    if (state.kind === 'audio' && audioEl) audioEl.pause();
    else if (ytPlayer && state.ytReady) {
      try { ytPlayer.pauseVideo(); } catch (e) {}
    }
    state.playing = false;
    updatePlayButtons();
    saveResume();
  }
  function togglePlay() {
    if (!state.item) return;
    if (state.playing) pausePlayback(); else playPlayback();
  }
  function setPlaying(playing) {
    state.playing = playing;
    updatePlayButtons();
    if (!playing) saveResume();
  }
  function updatePlayButtons() {
    var html = state.playing ? SVG_PAUSE : icon('play');
    var btns = document.querySelectorAll('[data-ob-play-btn]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].innerHTML = html;
      btns[i].setAttribute('aria-label', state.playing ? 'থামান' : 'চালান');
    }
  }
  function seekTo(seconds) {
    seconds = Math.max(0, seconds || 0);
    if (state.kind === 'audio' && audioEl) {
      try { audioEl.currentTime = seconds; } catch (e) {}
    } else if (ytPlayer && state.ytReady) {
      try { ytPlayer.seekTo(seconds, true); } catch (e) {}
    } else {
      state.pendingSeek = seconds;
    }
    state.position = seconds;
    updateProgressUI();
  }

  /* ---------- progress UI + throttled resume ---------- */
  function updateProgressUI() {
    var pos = currentPosition(), dur = currentDuration();
    state.position = pos; state.duration = dur;
    var pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
    var fills = document.querySelectorAll('.ob-audio-progress-fill');
    for (var i = 0; i < fills.length; i++) fills[i].style.width = pct + '%';
    var cur = document.querySelectorAll('[data-ob-time-cur]');
    for (var j = 0; j < cur.length; j++) cur[j].textContent = fmt(pos);
    var tot = document.querySelectorAll('[data-ob-time-total]');
    for (var k = 0; k < tot.length; k++) tot[k].textContent = fmt(dur);
    /* Throttled resume save: every ~5s while playing. */
    if (state.playing && Date.now() - state.lastSavedAt > 5000) saveResume();
  }
  function startProgressTimer() {
    stopProgressTimer();
    progressTimer = setInterval(updateProgressUI, 500);
  }
  function stopProgressTimer() {
    if (progressTimer) { clearInterval(progressTimer); progressTimer = 0; }
  }

  /* ---------- YouTube IFrame API (lazy) ---------- */
  function loadYTApi() {
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise(function (resolve, reject) {
      if (window.YT && window.YT.Player) { resolve(window.YT); return; }
      var prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (prev) { try { prev(); } catch (e) {} }
        resolve(window.YT);
      };
      var s = document.createElement('script');
      s.src = YT_API_URL;
      s.async = true;
      s.onerror = function () { reject(new Error('YouTube API failed to load')); };
      document.head.appendChild(s);
      setTimeout(function () {
        if (window.YT && window.YT.Player) resolve(window.YT);
      }, 15000);
    });
    return ytApiPromise;
  }
  function destroyYT() {
    if (ytPlayer) {
      try { ytPlayer.destroy(); } catch (e) {}
      ytPlayer = null;
    }
    state.ytReady = false;
  }
  function ytEmbedUrl(item) {
    if (state.kind === 'youtube_playlist') {
      var list = ytPlaylistId(item.url);
      return list ? 'https://www.youtube-nocookie.com/embed/videoseries?list=' + encodeURIComponent(list) : null;
    }
    var vid = ytVideoId(item.url);
    return vid ? 'https://www.youtube-nocookie.com/embed/' + vid : null;
  }
  function loadYouTube(item) {
    var stage = document.querySelector('.ob-audio-stage');
    if (!stage) return;
    destroyYT();
    stage.classList.remove('ob-audio-stage--audio');
    stage.innerHTML = '<div class="ob-audio-yt" id="ob-audio-yt"></div>';
    state.ytReady = false;
    state.seekApplied = false;
    var start = state.pendingSeek != null ? state.pendingSeek : state.startSeconds;
    state.pendingSeek = start > 0 ? start : null;
    loadYTApi().then(function (YT) {
      if (!state.item || state.item.id !== item.id) return; /* user moved on */
      var target = $('ob-audio-yt');
      if (!target) return;
      var vars = { rel: 0, modestbranding: 1, playsinline: 1, origin: window.location.origin };
      var opts = { events: { onReady: onYTReady, onStateChange: onYTState, onError: onYTError } };
      if (state.kind === 'youtube_playlist') {
        var list = ytPlaylistId(item.url);
        opts.playerVars = vars;
        vars.listType = 'playlist'; vars.list = list || '';
        ytPlayer = new YT.Player(target, opts);
      } else {
        opts.videoId = ytVideoId(item.url) || '';
        opts.playerVars = vars;
        ytPlayer = new YT.Player(target, opts);
      }
    }).catch(function () {
      /* API script failed (offline/blocked): fall back to a plain nocookie
         embed so the video is still watchable; progress/speed/sleep then
         cannot be driven, and the UI says so instead of faking it. */
      if (!state.item || state.item.id !== item.id) return;
      var url = ytEmbedUrl(item);
      var st = document.querySelector('.ob-audio-stage');
      if (!st) return;
      if (url) {
        st.innerHTML = '<iframe src="' + esc(url) + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen title="' + esc(item.title || '') + '"></iframe>';
        showNote('YouTube API লোড হয়নি — ভিডিও চলবে, তবে গতি ও অগ্রগতি নিয়ন্ত্রণ কাজ করবে না।');
      } else {
        st.innerHTML = '<div class="ob-audio-error">এই ভিডিওর লিংকটি চেনা যায়নি, তাই এখানে চালানো যাচ্ছে না।</div>';
      }
    });
  }
  function onYTReady() {
    state.ytReady = true;
    try { ytPlayer.setPlaybackRate(state.speed); } catch (e) {}
    if (state.kind === 'youtube_playlist') {
      var list = ytPlaylistId(state.item.url);
      if (list) {
        try { ytPlayer.loadPlaylist({ list: list }); } catch (e) {}
      }
    }
    if (state.pendingSeek != null && state.pendingSeek > 0) {
      try { ytPlayer.seekTo(state.pendingSeek, true); } catch (e) {}
      state.seekApplied = true;
      state.pendingSeek = null;
    }
    playPlayback();
    updateProgressUI();
  }
  function onYTState(ev) {
    if (!window.YT) return;
    var YT = window.YT;
    if (ev.data === YT.PlayerState.PLAYING) {
      /* Playlist seek must wait until the first video actually starts. */
      if (!state.seekApplied && state.pendingSeek != null && state.pendingSeek > 0) {
        try { ytPlayer.seekTo(state.pendingSeek, true); } catch (e) {}
        state.seekApplied = true;
        state.pendingSeek = null;
      }
      setPlaying(true);
    } else if (ev.data === YT.PlayerState.PAUSED) {
      setPlaying(false);
    } else if (ev.data === YT.PlayerState.ENDED) {
      setPlaying(false);
      saveResume();
    }
    updateProgressUI();
  }
  function onYTError() {
    var st = document.querySelector('.ob-audio-stage');
    if (st) st.innerHTML = '<div class="ob-audio-error">YouTube এই ভিডিওটি চালাতে পারছে না (মুছে ফেলা, ব্যক্তিগত, বা অঞ্চল-সীমিত হতে পারে)।</div>';
    setPlaying(false);
  }

  /* ---------- direct MP3 path ---------- */
  function qualityVariants(item) {
    /* Only real variants count. No current item carries any — the toggle
       stays hidden until one does. */
    if (Array.isArray(item.qualities) && item.qualities.length >= 2) return item.qualities;
    if (item.lqUrl && item.hqUrl) return [{ id: 'lq', url: item.lqUrl }, { id: 'hq', url: item.hqUrl }];
    return null;
  }
  function loadAudio(item) {
    var stage = document.querySelector('.ob-audio-stage');
    if (!stage) return;
    destroyYT();
    stage.classList.add('ob-audio-stage--audio');
    if (!audioEl) {
      audioEl = document.createElement('audio');
      audioEl.preload = 'metadata';
      audioEl.setAttribute('crossorigin', 'anonymous');
      audioEl.addEventListener('play', function () { setPlaying(true); startWave(); });
      audioEl.addEventListener('pause', function () { setPlaying(false); stopWave(); });
      audioEl.addEventListener('ended', function () { setPlaying(false); saveResume(); stopWave(); });
      audioEl.addEventListener('timeupdate', updateProgressUI);
      audioEl.addEventListener('loadedmetadata', function () { updateProgressUI(); tryAnalyser(); });
      audioEl.addEventListener('error', function () {
        setPlaying(false);
        var st = document.querySelector('.ob-audio-stage');
        if (st) st.innerHTML = '<div class="ob-audio-error">অডিও ফাইলটি লোড করা যায়নি।</div>';
      });
    }
    var variants = qualityVariants(item);
    var qWrap = document.querySelector('.ob-audio-quality');
    if (qWrap) {
      qWrap.classList.toggle('on', !!variants);
      if (variants) {
        var qBtns = qWrap.querySelectorAll('button');
        for (var i = 0; i < qBtns.length; i++) {
          qBtns[i].classList.toggle('on', qBtns[i].getAttribute('data-ob-quality') === (state.quality || 'hq'));
        }
      }
    }
    var src = item.url;
    if (variants) {
      var want = state.quality || 'hq';
      for (var j = 0; j < variants.length; j++) {
        if (variants[j].id === want && variants[j].url) src = variants[j].url;
      }
    }
    var start = state.pendingSeek != null ? state.pendingSeek : state.startSeconds;
    state.pendingSeek = null;
    audioEl.playbackRate = state.speed;
    if (audioEl.getAttribute('src') !== src) audioEl.setAttribute('src', src);
    stage.innerHTML = '';
    stage.appendChild(audioEl);
    hideWave();
    var doSeek = function () {
      if (start > 0) { try { audioEl.currentTime = start; } catch (e) {} }
      playPlayback();
    };
    if (audioEl.readyState >= 1) doSeek();
    else audioEl.addEventListener('loadedmetadata', doSeek, { once: true });
    updateProgressUI();
  }
  function switchQuality(qid) {
    if (!state.item) return;
    var variants = qualityVariants(state.item);
    if (!variants) return;
    var url = null;
    for (var i = 0; i < variants.length; i++) if (variants[i].id === qid) url = variants[i].url;
    if (!url) return;
    var pos = currentPosition(), wasPlaying = state.playing;
    state.quality = qid;
    audioEl.setAttribute('src', url);
    var resumeAt = function () {
      try { audioEl.currentTime = pos; } catch (e) {}
      if (wasPlaying) playPlayback();
    };
    if (audioEl.readyState >= 1) resumeAt();
    else audioEl.addEventListener('loadedmetadata', resumeAt, { once: true });
    var qBtns = document.querySelectorAll('.ob-audio-quality button');
    for (var j = 0; j < qBtns.length; j++) {
      qBtns[j].classList.toggle('on', qBtns[j].getAttribute('data-ob-quality') === qid);
    }
  }

  /* ---------- waveform (real analysis only, never faked) ---------- */
  function tryAnalyser() {
    if (!audioEl || waveHidden) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { hideWave(); return; }
      if (!audioCtx) {
        audioCtx = new AC();
        audioSource = audioCtx.createMediaElementSource(audioEl);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        audioSource.connect(analyser);
        analyser.connect(audioCtx.destination);
        analyserData = new Uint8Array(analyser.frequencyBinCount);
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    } catch (e) {
      /* CORS-blocked or otherwise unavailable: hide, never fake. */
      hideWave();
    }
  }
  function startWave() {
    tryAnalyser();
    waveFrames = 0; waveSeenData = false;
    if (!analyser) return;
    var wave = document.querySelector('.ob-audio-wave');
    if (!wave) return;
    if (!wave.children.length) {
      for (var i = 0; i < WAVE_BARS; i++) {
        var b = document.createElement('span');
        b.className = 'ob-audio-wave-bar';
        wave.appendChild(b);
      }
    }
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(waveRaf);
    var draw = function () {
      if (!state.playing || state.kind !== 'audio' || !analyser) return;
      analyser.getByteFrequencyData(analyserData);
      var max = 0;
      for (var i = 0; i < analyserData.length; i++) if (analyserData[i] > max) max = analyserData[i];
      if (max > 0) waveSeenData = true;
      waveFrames++;
      /* Give real data ~2s to appear; all-zero throughout means the stream
         cannot be analysed (e.g. CORS) — hide instead of showing flat bars. */
      if (!waveSeenData && waveFrames > 120) { hideWave(); return; }
      if (waveSeenData) {
        wave.classList.add('on');
        var bars = wave.children;
        for (var j = 0; j < bars.length; j++) {
          var idx = Math.floor(j * analyserData.length / bars.length);
          var v = analyserData[idx] / 255;
          bars[j].style.height = Math.max(4, Math.round(v * 52)) + 'px';
        }
      }
      waveRaf = (typeof requestAnimationFrame === 'function') ? requestAnimationFrame(draw) : 0;
    };
    waveRaf = (typeof requestAnimationFrame === 'function') ? requestAnimationFrame(draw) : 0;
  }
  function stopWave() { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(waveRaf); }
  function hideWave() {
    waveHidden = true;
    stopWave();
    var wave = document.querySelector('.ob-audio-wave');
    if (wave) wave.classList.remove('on');
  }
  function resetWave() { waveHidden = false; waveSeenData = false; waveFrames = 0; stopWave(); }

  /* ---------- rendering ---------- */
  function showNote(text) {
    var n = document.querySelector('.ob-audio-note');
    if (n) n.textContent = text;
  }
  function renderMini() {
    var el = miniEl();
    if (!state.item) {
      el.classList.remove('ob-audio-mini-on');
      el.innerHTML = '';
      return;
    }
    var it = state.item;
    el.classList.add('ob-audio-mini-on');
    el.innerHTML =
      '<div class="ob-audio-mini">' +
        '<div class="ob-audio-mini-cover">' + cover(it.id, it.title, it.speaker) + '</div>' +
        '<button class="ob-audio-mini-meta" type="button" data-ob-expand aria-label="পূর্ণ প্লেয়ার খুলুন">' +
          '<span class="ob-audio-mini-title">' + esc(it.title || '') + '</span>' +
          (it.speaker ? '<span class="ob-audio-mini-speaker">' + esc(it.speaker) + '</span>' : '') +
        '</button>' +
        '<button class="ob-audio-mini-btn ob-audio-mini-btn--play" type="button" data-ob-play-btn aria-label="চালান">' + icon('play') + '</button>' +
        '<button class="ob-audio-mini-btn" type="button" data-ob-expand aria-label="বড় করুন">' + icon('maximize') + '</button>' +
        '<button class="ob-audio-mini-btn" type="button" data-ob-stop aria-label="বন্ধ করুন">' + SVG_CLOSE + '</button>' +
      '</div>';
    updatePlayButtons();
  }
  function renderFull() {
    var el = fullEl();
    var it = state.item;
    if (!it) { el.classList.remove('ob-audio-full-on'); el.innerHTML = ''; return; }
    var isYT = state.kind === 'youtube' || state.kind === 'youtube_playlist';
    var badge = state.kind === 'youtube_playlist' ? 'YouTube প্লেলিস্ট'
      : state.kind === 'youtube' ? 'YouTube'
      : 'MP3';
    var themeBtns = THEMES.map(function (t) {
      return '<button class="ob-audio-theme-btn' + (t.id === state.theme ? ' on' : '') +
        '" type="button" data-ob-theme="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');
    var speedBtns = SPEEDS.map(function (r) {
      return '<button class="ob-audio-menu-btn' + (r === state.speed ? ' on' : '') +
        '" type="button" data-ob-speed="' + r + '">' + (r === 1 ? 'স্বাভাবিক (১×)' : bnDigits(String(r)) + '×') + '</button>';
    }).join('');
    var sleepBtns = SLEEP_OPTIONS.map(function (m) {
      return '<button class="ob-audio-menu-btn' + (m === state.sleepMinutes ? ' on' : '') +
        '" type="button" data-ob-sleep="' + m + '">' + (m === 0 ? 'বন্ধ' : m + ' মিনিট') + '</button>';
    }).join('');
    el.setAttribute('data-ob-theme', state.theme);
    el.classList.add('ob-audio-full-on');
    el.innerHTML =
      '<div class="ob-audio-full" data-ob-theme="' + esc(state.theme) + '">' +
        '<div class="ob-audio-full-inner">' +
          '<div class="ob-audio-full-head">' +
            '<span class="ob-audio-full-collection">' + esc(state.collectionName || '') + '</span>' +
            '<button class="ob-audio-full-close" type="button" data-ob-close aria-label="বন্ধ করুন">' + SVG_CLOSE + '</button>' +
          '</div>' +
          '<div class="ob-audio-full-cover">' + cover(it.id, it.title, it.speaker) + '</div>' +
          '<div class="ob-audio-full-title">' + esc(it.title || '') + '</div>' +
          (it.speaker ? '<div class="ob-audio-full-speaker">' + esc(it.speaker) + '</div>' : '') +
          '<span class="ob-audio-badge">' + esc(badge) + '</span>' +
          '<div class="ob-audio-stage"></div>' +
          /* Waveform: present in the DOM for MP3 only in effect — the .on
             class is added only when analysis yields real data. For YouTube
             it is never shown. */
          '<div class="ob-audio-wave" aria-hidden="true"></div>' +
          '<div class="ob-audio-progress" data-ob-progress role="slider" aria-label="অগ্রগতি" tabindex="0">' +
            '<div class="ob-audio-progress-track"><div class="ob-audio-progress-fill"></div></div>' +
          '</div>' +
          '<div class="ob-audio-times"><span data-ob-time-cur>০:০০</span><span data-ob-time-total>০:০০</span></div>' +
          '<div class="ob-audio-controls">' +
            '<div class="ob-audio-menu-wrap">' +
              '<button class="ob-audio-ctl-btn" type="button" data-ob-speed-btn>১×</button>' +
              '<div class="ob-audio-menu" data-ob-menu="speed">' + speedBtns + '</div>' +
            '</div>' +
            '<button class="ob-audio-play-btn" type="button" data-ob-play-btn aria-label="চালান">' + icon('play') + '</button>' +
            '<div class="ob-audio-menu-wrap">' +
              '<button class="ob-audio-ctl-btn" type="button" data-ob-sleep-btn>ঘুম</button>' +
              '<div class="ob-audio-menu" data-ob-menu="sleep">' + sleepBtns + '</div>' +
            '</div>' +
          '</div>' +
          /* Quality toggle: hidden unless the item carries variants
             (loadAudio toggles .on). Never a dead toggle. */
          '<div class="ob-audio-quality">' +
            '<span>মান</span>' +
            '<button type="button" data-ob-quality="lq">LQ</button>' +
            '<button type="button" data-ob-quality="hq" class="on">HQ</button>' +
          '</div>' +
          '<div class="ob-audio-volume">' + SVG_VOLUME +
            '<input type="range" min="0" max="100" value="100" data-ob-volume aria-label="শব্দের মাত্রা">' +
          '</div>' +
          '<div class="ob-audio-themes"><span class="ob-audio-themes-label">পটভূমি</span>' + themeBtns + '</div>' +
          '<p class="ob-audio-note"></p>' +
        '</div>' +
      '</div>';
    applyTheme(state.theme);
    applySpeed(state.speed);
    updateSleepButton();
    updatePlayButtons();
    updateProgressUI();
    if (isYT) {
      var wave = el.querySelector('.ob-audio-wave');
      if (wave) wave.style.display = 'none';
      loadYouTube(it);
    } else {
      loadAudio(it);
    }
  }

  /* ---------- open / close ---------- */
  function collectionInfo(collection) {
    if (!collection) return { id: null, name: '' };
    if (typeof collection === 'string') return { id: collection, name: collection };
    return {
      id: collection.id || collection.collectionId || null,
      name: collection.name || collection.title || collection.id || ''
    };
  }
  function openItem(item, collection, startSeconds) {
    var leaf = firstPlayable(item);
    if (!leaf) return false;
    var info = collectionInfo(collection);
    var start = Number(startSeconds) > 0 ? Number(startSeconds) : 0;
    if (!domReady) {
      pendingOpen = { item: leaf, info: info, start: start };
      return true;
    }
    /* New item: reset per-item state, keep speed/theme/sleep choices. */
    var sameItem = state.item && state.item.id === leaf.id;
    clearSleepTimer();
    pausePlayback();
    destroyYT();
    if (audioEl) { try { audioEl.pause(); } catch (e) {} }
    resetWave();
    state.item = leaf;
    state.collectionId = info.id;
    state.collectionName = info.name;
    state.kind = effectiveKind(leaf);
    state.startSeconds = start;
    state.pendingSeek = start > 0 ? start : null;
    state.seekApplied = false;
    state.playing = false;
    state.duration = 0;
    state.position = start;
    state.quality = null;
    state.lastSavedAt = 0;
    state.lastSavedPos = -1;
    renderMini();
    renderFull();
    document.body.style.overflow = 'hidden';
    startProgressTimer();
    return true;
  }
  function closePlayer() {
    var wasOpen = false;
    var el = $('ob-audio-full');
    if (el && el.classList.contains('ob-audio-full-on')) wasOpen = true;
    /* Hide only — do NOT clear innerHTML: the YouTube iframe / <audio>
       must stay alive so the mini player keeps playing/pausing. */
    if (el) el.classList.remove('ob-audio-full-on');
    document.body.style.overflow = '';
    if (state.item) {
      saveResume();
      renderMini(); /* mini player stays if something is loaded */
    }
    return wasOpen;
  }
  function stopAll() {
    clearSleepTimer();
    pausePlayback();
    saveResume();
    destroyYT();
    if (audioEl) { try { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); } catch (e) {} }
    stopWave();
    stopProgressTimer();
    state.item = null;
    state.kind = null;
    state.playing = false;
    closePlayer();
    renderMini();
  }

  /* ---------- events (delegated on document) ---------- */
  function closest(el, sel) {
    while (el && el !== document) {
      if (el.matches && el.matches(sel)) return el;
      el = el.parentNode;
    }
    return null;
  }
  function bindEvents() {
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      var playBtn = closest(t, '[data-ob-play-btn]');
      if (playBtn) { togglePlay(); return; }
      var expand = closest(t, '[data-ob-expand]');
      if (expand) {
        if (state.item) { renderFull(); document.body.style.overflow = 'hidden'; startProgressTimer(); }
        return;
      }
      var closeBtn = closest(t, '[data-ob-close]');
      if (closeBtn) { closePlayer(); return; }
      var stopBtn = closest(t, '[data-ob-stop]');
      if (stopBtn) { stopAll(); return; }
      var speedBtn = closest(t, '[data-ob-speed-btn]');
      if (speedBtn) {
        toggleMenu('speed');
        return;
      }
      var sleepBtn = closest(t, '[data-ob-sleep-btn]');
      if (sleepBtn) { toggleMenu('sleep'); return; }
      var speedOpt = closest(t, '[data-ob-speed]');
      if (speedOpt) {
        applySpeed(Number(speedOpt.getAttribute('data-ob-speed')));
        closeMenus();
        return;
      }
      var sleepOpt = closest(t, '[data-ob-sleep]');
      if (sleepOpt) {
        setSleepTimer(Number(sleepOpt.getAttribute('data-ob-sleep')));
        closeMenus();
        return;
      }
      var themeBtn = closest(t, '[data-ob-theme]');
      if (themeBtn) { applyTheme(themeBtn.getAttribute('data-ob-theme')); return; }
      var qBtn = closest(t, '[data-ob-quality]');
      if (qBtn) { switchQuality(qBtn.getAttribute('data-ob-quality')); return; }
      var prog = closest(t, '[data-ob-progress]');
      if (prog) {
        var rect = prog.getBoundingClientRect();
        var frac = (ev.clientX - rect.left) / Math.max(1, rect.width);
        frac = Math.max(0, Math.min(1, frac));
        seekTo(frac * currentDuration());
        return;
      }
      /* Click anywhere else closes open speed/sleep menus. */
      if (!closest(t, '.ob-audio-menu-wrap')) closeMenus();
    });
    document.addEventListener('input', function (ev) {
      var vol = closest(ev.target, '[data-ob-volume]');
      if (!vol) return;
      var v = Number(vol.value) / 100;
      if (state.kind === 'audio' && audioEl) audioEl.volume = v;
      if (ytPlayer && state.ytReady) { try { ytPlayer.setVolume(Number(vol.value)); } catch (e) {} }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { closePlayer(); return; }
      var prog = closest(ev.target, '[data-ob-progress]');
      if (prog && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
        ev.preventDefault();
        seekTo(currentPosition() + (ev.key === 'ArrowRight' ? 10 : -10));
        return;
      }
      if (ev.key === ' ' && state.item) {
        var full = $('ob-audio-full');
        if (full && full.classList.contains('ob-audio-full-on')) {
          if (ev.target === document.body || closest(ev.target, '.ob-audio-full')) {
            ev.preventDefault();
            togglePlay();
          }
        }
      }
    });
    window.addEventListener('beforeunload', function () { if (state.item) saveResume(); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.item) saveResume();
    });
  }
  function toggleMenu(name) {
    var menus = document.querySelectorAll('.ob-audio-menu');
    for (var i = 0; i < menus.length; i++) {
      if (menus[i].getAttribute('data-ob-menu') === name) menus[i].classList.toggle('open');
      else menus[i].classList.remove('open');
    }
  }
  function closeMenus() {
    var menus = document.querySelectorAll('.ob-audio-menu');
    for (var i = 0; i < menus.length; i++) menus[i].classList.remove('open');
  }

  /* ---------- init ---------- */
  function init() {
    domReady = true;
    state.theme = loadTheme();
    bindEvents();
    if (pendingOpen) {
      var p = pendingOpen;
      pendingOpen = null;
      openItem(p.item, p.info, p.start);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.OBAudio = {
    cover: cover,
    openItem: openItem,
    closePlayer: closePlayer,
    isPlayable: isPlayable,
    playableLabel: playableLabel,
    resume: resume
  };
})();
