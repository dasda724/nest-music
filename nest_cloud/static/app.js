let uid = localStorage.getItem('music_uid');
let userEmail = localStorage.getItem('music_email') || '';

if (!uid) {
  uid = 'guest_' + Math.random().toString(36).slice(2) + Date.now();
  localStorage.setItem('music_uid', uid);
}

// Сюда можешь добавлять свои обои из папки static/wallpapers/
const CUSTOM_WALLPAPERS = [
  { id: 'none', name: 'Без обоев', url: '' },
  { id: 'anim:aurora', name: 'Анимация: Сияние', url: 'anim:aurora' },
  { id: 'anim:pulse', name: 'Анимация: Пульс', url: 'anim:pulse' },
  { id: 'smoke', name: 'Дымка', url: 'linear-gradient(135deg, #272930 0%, #090a0c 100%)' }
];

function applyWallpaper(val, isVideo = false) {
  const root = document.documentElement;
  const vid = document.getElementById('wallVideo');
  document.body.classList.remove('has-wallpaper', 'has-video-wall', 'wall-anim-aurora', 'wall-anim-pulse');
  if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }

  if (!val) {
    root.style.setProperty('--wall-img', 'none');
    localStorage.removeItem('nest_wallpaper');
    localStorage.removeItem('nest_wallpaper_video');
    return;
  }

  localStorage.setItem('nest_wallpaper', val);
  localStorage.setItem('nest_wallpaper_video', isVideo ? '1' : '0');

  if (val.startsWith('anim:')) {
    root.style.setProperty('--wall-img', 'none');
    document.body.classList.add('has-wallpaper', 'wall-' + val.replace(':', '-'));
  } else if (isVideo || /\.(mp4|webm|mov)(\?|$)/i.test(val)) {
    root.style.setProperty('--wall-img', 'none');
    document.body.classList.add('has-wallpaper', 'has-video-wall');
    if (vid) { vid.src = val; vid.play().catch(() => {}); }
  } else {
    const cssVal = val.startsWith('linear-gradient') ? val : `url('${val}')`;
    root.style.setProperty('--wall-img', cssVal);
    document.body.classList.add('has-wallpaper');
  }
}

if (localStorage.getItem('music_theme') === 'light') {
  document.body.classList.add('light');
}
window.addEventListener('DOMContentLoaded', () => {
  const savedWall = localStorage.getItem('nest_wallpaper');
  const savedVid = localStorage.getItem('nest_wallpaper_video') === '1';
  if (savedWall) applyWallpaper(savedWall, savedVid);
});

const SVG = {
  play: '<svg viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.7-9.5-9.2C1 7.8 3.5 4.5 7 4.5c2.1 0 3.8 1.1 5 2.7 1.2-1.6 2.9-2.7 5-2.7 3.5 0 6 3.3 4.5 6.8-2 4.5-9.5 9.2-9.5 9.2z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3M8 22h8"/></svg>',
  wave: '<svg viewBox="0 0 24 24"><path d="M2 12c2.5-3.5 5-3.5 7.5 0s5 3.5 7.5 0 3.5-2.5 5 0M2 17c2.5-3.5 5-3.5 7.5 0s5 3.5 7.5 0 3.5-2.5 5 0M2 7c2.5-3.5 5-3.5 7.5 0s5 3.5 7.5 0 3.5-2.5 5 0"/></svg>',
  dl: '<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0l-4-4m4 4l4-4M4 19h16"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  volOn: '<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  volMute: '<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
};

const audio = document.getElementById('audio');
let hlsPlayer = null;
let lyricsLoadedForTrack = false;
let tab = 'all', subView = null, db = {tracks: [], playlists: {'Избранное': []}, stats: {artists: {}, tracks: {}}}, curTrack = null;
let searchData = {tracks: [], artists: [], albums: []};
let waveMode = false, waveQueue = [], waveSeed = '';
let lyricLines = [], activeLineIdx = -1;

const toProxyImg = url => !url ? '' : (url.startsWith('/proxy_img') ? url : `/proxy_img?url=${encodeURIComponent(url)}`);
const artStyle = item => item && item.cover ? `background-image:url('${toProxyImg(item.cover)}')` : '';

function toggleLyricsPane(forceState) {
  const pane = document.getElementById('lyricsPane');
  const btn = document.getElementById('lyricsToggleBtn');
  if (!pane) return;
  const open = typeof forceState === 'boolean' ? forceState : !pane.classList.contains('open');
  pane.classList.toggle('open', open);
  if (btn) btn.classList.toggle('act', open);
}

function openAuthModal() { document.getElementById('authModal').classList.add('open'); }
function skipAuth() { localStorage.setItem('auth_skipped', '1'); document.getElementById('authModal').classList.remove('open'); }
async function submitAuth() {
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPass').value.trim();
  const msgEl = document.getElementById('authMsg');
  msgEl.textContent = 'Проверяем данные...';
  const res = await (await fetch('/auth/send_code', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email, password})
  })).json();
  if (res.error) { msgEl.textContent = res.error; msgEl.style.color = '#ff6b6b'; return; }
  msgEl.style.color = '#4ade80';
  if (res.loggedIn) {
    uid = res.uid; userEmail = res.email;
    localStorage.setItem('music_uid', uid); localStorage.setItem('music_email', userEmail);
    document.getElementById('authModal').classList.remove('open');
    await loadUserDB();
    return;
  }
  if (res.needCode) {
    msgEl.textContent = res.message;
    document.getElementById('codeBox').style.display = 'block';
    document.getElementById('authSubmitBtn').style.display = 'none';
  }
}

async function verifyCode() {
  const email = document.getElementById('authEmail').value.trim();
  const code = document.getElementById('authCode').value.trim();
  const msgEl = document.getElementById('authMsg');
  const res = await (await fetch('/auth/verify', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email, code})
  })).json();
  if (res.error) { msgEl.textContent = res.error; msgEl.style.color = '#ff6b6b'; return; }
  uid = res.uid; userEmail = res.email;
  localStorage.setItem('music_uid', uid); localStorage.setItem('music_email', userEmail);
  document.getElementById('authModal').classList.remove('open');
  await loadUserDB();
}

function logoutAccount() {
  userEmail = '';
  uid = 'guest_' + Math.random().toString(36).slice(2);
  localStorage.removeItem('music_email');
  localStorage.removeItem('auth_skipped');
  localStorage.setItem('music_uid', uid);
  loadUserDB();
  openAuthModal();
}

function openImportModal() {
  const sel = document.getElementById('importTarget');
  if (sel) {
    const pls = Object.keys(db.playlists || {}).filter(p => p !== 'Избранное');
    sel.innerHTML = '<option value="Избранное">Куда: Избранное (Любимые)</option>' +
      pls.map(p => `<option value="${p}">В плейлист: ${p}</option>`).join('') +
      '<option value="__new__">+ Создать новый плейлист...</option>';
    sel.onchange = () => {
      document.getElementById('importNewName').style.display = sel.value === '__new__' ? 'block' : 'none';
    };
  }
  document.getElementById('importMsg').textContent = 'Вставь ссылку на открытый плейлист (Яндекс Музыка, YouTube, SoundCloud) или список треков построчно';
  document.getElementById('importMsg').style.color = 'rgba(255,255,255,0.6)';
  document.getElementById('importModal').classList.add('open');
}

function closeImportModal() {
  document.getElementById('importModal').classList.remove('open');
}

async function submitImport() {
  const sel = document.getElementById('importTarget');
  let target = sel.value;
  if (target === '__new__') {
    target = document.getElementById('importNewName').value.trim() || 'Импортированный плейлист';
  }
  const url = document.getElementById('importUrl').value.trim();
  const text = document.getElementById('importText').value.trim();
  const msgEl = document.getElementById('importMsg');
  const btn = document.getElementById('importSubmitBtn');

  if (!url && !text) {
    msgEl.textContent = 'Вставь ссылку или хотя бы одну строчку с названием трека!';
    msgEl.style.color = '#ff6b6b';
    return;
  }

  btn.disabled = true;
  let totalAdded = 0;

  try {
    if (url) {
      btn.textContent = 'Читаем плейлист по ссылке...';
      msgEl.textContent = 'Загружаем треки из ссылки...';
      msgEl.style.color = '#a1a1aa';
      const res = await (await fetch('/import_playlist', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({uid, target, url, text: ''})
      })).json();
      if (res.db) db = res.db;
      totalAdded += (res.added || 0);
    }

    if (text) {
      const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
      for (let i = 0; i < lines.length; i += 5) {
        const chunk = lines.slice(i, i + 5).join('\n');
        btn.textContent = `Перенос: ${Math.min(i + 5, lines.length)} из ${lines.length}...`;
        msgEl.textContent = `Ищем треки (${Math.min(i + 5, lines.length)} / ${lines.length})...`;
        msgEl.style.color = '#a1a1aa';
        const res = await (await fetch('/import_playlist', {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({uid, target, url: '', text: chunk})
        })).json();
        if (res.db) db = res.db;
        totalAdded += (res.added || 0);
      }
    }

    msgEl.style.color = '#4ade80';
    msgEl.textContent = `Готово! Перенесено треков: ${totalAdded}`;
    document.getElementById('importUrl').value = '';
    document.getElementById('importText').value = '';
    render();
    setTimeout(closeImportModal, 1300);
  } catch (e) {
    msgEl.style.color = '#ff6b6b';
    msgEl.textContent = 'Ошибка при переносе. Проверь интернет или ссылку.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Перенести треки';
  }
}

async function handleCustomWallFile(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('wall', file);
  try {
    const res = await (await fetch('/upload_wallpaper', { method: 'POST', body: fd })).json();
    if (res.url) {
      applyWallpaper(res.url, Boolean(res.isVideo));
      render();
    }
  } catch (e) {
    alert('Не удалось загрузить фон');
  }
  input.value = '';
}

function setTheme(mode) {
  document.body.classList.toggle('light', mode === 'light');
  localStorage.setItem('music_theme', mode);
  render();
}

function setTab(t, railEl) {
  tab = t;
  subView = null;
  document.querySelectorAll('.t-tab').forEach(b => b.classList.remove('act'));
  const topBtn = document.getElementById('tab_' + t);
  if (topBtn) topBtn.classList.add('act');
  document.querySelectorAll('.r-btn').forEach(b => b.classList.remove('act'));
  if (railEl) railEl.classList.add('act');
  render();
}

function openSpecial(name, railEl) {
  tab = 'special';
  subView = {type: 'playlist', name};
  document.querySelectorAll('.t-tab, .r-btn').forEach(b => b.classList.remove('act'));
  if (railEl) railEl.classList.add('act');
  render();
}

function openAlbum(albumName) {
  subView = {type: 'album', name: albumName};
  render();
}

async function openRemoteAlbum(alb) {
  subView = {type: 'remote_album', name: alb.title, artist: alb.artist, cover: alb.cover, loading: true, tracks: []};
  render();
  const tracks = await (await fetch(`/album_tracks?url=${encodeURIComponent(alb.url)}&artist=${encodeURIComponent(alb.artist)}`)).json();
  subView.tracks = tracks.map(t => ({...t, album: alb.title}));
  subView.loading = false;
  render();
}

async function openArtist(artistName) {
  if (!artistName || artistName === 'Локальный файл' || artistName === 'Nest') return;
  subView = {type: 'artist', name: artistName, loading: true, cover: '', tracks: []};
  render();
  const data = await (await fetch('/artist?name=' + encodeURIComponent(artistName))).json();
  subView = {type: 'artist', name: data.name || artistName, cover: data.cover, tracks: data.tracks || []};
  render();
}

function openCurrentArtist() {
  if (curTrack && curTrack.artist) openArtist(curTrack.artist);
}

function toggleSearchBox() {
  const inp = document.getElementById('qIn');
  if (inp.value.trim()) doSearch();
  else inp.focus();
}

async function doSearch() {
  const q = document.getElementById('qIn').value.trim();
  if (!q) return;
  tab = 'search';
  subView = null;
  document.querySelectorAll('.t-tab, .r-btn').forEach(b => b.classList.remove('act'));
  document.getElementById('content').innerHTML = '<div style="color:var(--muted)">Ищем треки, альбомы и артистов...</div>';
  searchData = await (await fetch('/search?q=' + encodeURIComponent(q))).json();
  render();
}

async function startWave() {
  waveMode = true;
  waveSeed = 'Подбираем треки по твоим вкусам...';
  render();
  const res = await (await fetch('/wave?uid=' + encodeURIComponent(uid))).json();
  waveSeed = res.seed || 'Твой поток';
  waveQueue = res.tracks || [];
  if (waveQueue.length) playSearchItem(waveQueue.shift(), true);
  render();
}

async function nextWaveTrack() {
  if (!waveQueue.length) {
    const res = await (await fetch('/wave?uid=' + encodeURIComponent(uid))).json();
    waveSeed = res.seed || waveSeed;
    waveQueue = res.tracks || [];
  }
  if (waveQueue.length) playSearchItem(waveQueue.shift(), true);
}

async function openSmartMix(type, seedName) {
  if (type === 'repeat') {
    const counts = (db.stats && db.stats.tracks) || {};
    const sorted = [...db.tracks].sort((a, b) => (counts[b.searchQuery || b.name] || 0) - (counts[a.searchQuery || a.name] || 0));
    subView = {type: 'smart_saved', name: 'На повторе', tracks: sorted.slice(0, 15)};
    render();
    return;
  }
  subView = {type: 'artist', name: 'Микс: ' + seedName, loading: true, cover: '', tracks: []};
  render();
  const data = await (await fetch('/artist?name=' + encodeURIComponent(seedName))).json();
  subView = {type: 'artist', name: 'Микс: ' + seedName, cover: data.cover, tracks: (data.tracks || []).slice(0, 20)};
  render();
}
function render() {
  const rail = document.getElementById('railPls');
  rail.innerHTML = '';
  Object.keys(db.playlists).forEach(p => {
    if (p === 'Избранное') return;
    const b = document.createElement('div');
    b.className = 'r-btn' + (subView && subView.type === 'playlist' && subView.name === p ? ' act' : '');
    b.title = p;
    b.textContent = p[0].toUpperCase();
    b.onclick = () => openSpecial(p, b);
    rail.appendChild(b);
  });

  const favs = db.playlists['Избранное'] || [];
  const dockFav = document.getElementById('dockFav');
  if (dockFav) {
    const isLiked = curTrack && (favs.includes(curTrack.id) || db.tracks.some(t => t.name === curTrack.name && favs.includes(t.id)));
    dockFav.classList.toggle('liked', Boolean(isLiked));
  }

  const box = document.getElementById('content');
  const pls = Object.keys(db.playlists).filter(p => p !== 'Избранное');

  if (tab === 'settings') {
    const isLight = document.body.classList.contains('light');
    const curWall = localStorage.getItem('nest_wallpaper') || '';
    const wallCardsHtml = CUSTOM_WALLPAPERS.map(w => {
      const isAct = curWall === w.url;
      let bgStyle = 'background:#141517';
      if (w.url === 'anim:aurora') bgStyle = 'background:linear-gradient(-45deg,#090a0f,#1b2838,#111827,#27272a)';
      else if (w.url === 'anim:pulse') bgStyle = 'background:radial-gradient(circle at 30% 30%,#3f3f46,#090a0c)';
      else if (w.url.startsWith('linear-gradient')) bgStyle = `background:${w.url}`;
      else if (w.url) bgStyle = `background-image:url('${w.url}')`;
      return `<div class="wall-card ${isAct ? 'act' : ''}" style="${bgStyle}" onclick="applyWallpaper('${w.url}');render()"><span>${w.name}</span></div>`;
    }).join('');

    box.innerHTML = `
      <div class="set-card">
        <div style="font-weight:700;font-size:15px">Аккаунт Nest</div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">${userEmail ? 'Вы вошли как: <b>' + userEmail + '</b>' : 'Гостевой режим'}</div>
        <div class="theme-btns">
          ${userEmail
            ? '<button class="t-opt" onclick="logoutAccount()">Выйти из аккаунта</button>'
            : '<button class="t-opt act" onclick="openAuthModal()">Войти / Регистрация по почте</button>'}
        </div>
      </div>
      <div class="set-card">
        <div style="font-weight:700;font-size:15px">Перенос плейлистов и Избранного</div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">Импорт треков с других площадок по ссылке или списком</div>
        <div class="theme-btns">
          <button class="t-opt act" onclick="openImportModal()">Перенести музыку в Nest</button>
        </div>
      </div>
      <div class="set-card">
        <div style="font-weight:700;font-size:15px">Тема оформления</div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">Выбери чёрный или белый стиль интерфейса</div>
        <div class="theme-btns">
          <button class="t-opt ${!isLight ? 'act' : ''}" onclick="setTheme('dark')">Чёрный</button>
          <button class="t-opt ${isLight ? 'act' : ''}" onclick="setTheme('light')">Белый</button>
        </div>
      </div>
      <div class="set-card">
        <div style="font-weight:700;font-size:15px">Фон приложения (Фото, GIF или MP4)</div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">Выбери анимированный фон или загрузи свой файл с устройства</div>
        <div class="wall-grid">${wallCardsHtml}</div>
        <div class="theme-btns">
          <label class="t-opt" style="text-align:center">
            Загрузить свой фон (Фото / GIF / MP4)
            <input type="file" accept="image/*,video/mp4,video/webm" style="display:none" onchange="handleCustomWallFile(this)">
          </label>
        </div>
      </div>`;
    return;
  }

  if (tab === 'search') {
    let html = '<button class="back-btn" onclick="setTab(\'all\')">← Назад в медиатеку</button>';
    if (searchData.artists && searchData.artists.length) {
      html += '<div class="sec-label">Исполнители</div><div class="artists-strip">';
      searchData.artists.forEach(a => {
        const safeA = a.name.replace(/'/g, "\\'");
        html += `<div class="ar-chip" onclick="openArtist('${safeA}')">
          <div class="ar-pic" style="${artStyle(a)}">${a.cover ? '' : SVG.mic}</div>
          <div class="ar-name">${a.name}</div>
        </div>`;
      });
      html += '</div>';
    }
    if (searchData.albums && searchData.albums.length) {
      html += '<div class="sec-label">Альбомы</div><div class="artists-strip">';
      searchData.albums.forEach((al, aIdx) => {
        html += `<div class="ar-chip" onclick="openRemoteAlbumIdx(${aIdx})">
          <div class="ar-pic" style="border-radius:12px;${artStyle(al)}">${al.cover ? '' : SVG.note}</div>
          <div class="ar-name">${al.title}</div>
        </div>`;
      });
      html += '</div>';
    }
    html += '<div class="sec-label">Треки</div>';
    if (!searchData.tracks || !searchData.tracks.length) html += '<p style="color:var(--muted)">Ничего не найдено</p>';
    (searchData.tracks || []).forEach((s, idx) => {
      const saved = db.tracks.find(t => t.searchQuery === s.searchQuery || t.name === s.searchQuery);
      const isLiked = saved && favs.includes(saved.id);
      const isPlaying = curTrack && curTrack.searchQuery === s.searchQuery;
      html += `
        <div class="t-row ${isPlaying ? 'play' : ''}">
          <div class="t-left" onclick="playSearchIdx(${idx})">
            <div class="t-thumb" style="${artStyle(s)}">${s.cover ? '' : SVG.play}</div>
            <div class="t-meta">
              <div class="t-name">${s.title}</div>
              <span class="t-artist" onclick="event.stopPropagation();openArtist('${(s.artist || '').replace(/'/g, "\\'")}')">${s.artist}</span>
            </div>
          </div>
          <div class="t-acts">
            <button class="icon-btn ${isLiked ? 'liked' : ''}" title="Лайкнуть" onclick="likeSearchIdx(${idx})">${SVG.heart}</button>
            <button class="pill-btn" onclick="saveSearchIdx(${idx}, this)">${saved ? 'В медиатеке ✓' : '+ К себе'}</button>
          </div>
        </div>`;
    });
    box.innerHTML = html;
    return;
  }
  if (subView) {
    if (subView.type === 'remote_album') {
      let html = '<button class="back-btn" onclick="subView=null;render()">← Назад</button>';
      html += `<div class="hero">
        <div class="hero-art" style="${artStyle(subView)}">${subView.cover ? '' : SVG.note}</div>
        <div><div class="hero-title">${subView.name}</div><div class="hero-sub">${subView.artist} · Альбом (${subView.tracks.length} треков)</div></div>
      </div>`;
      if (subView.loading) html += '<p style="color:var(--muted)">Загружаем треклист альбома...</p>';
      else {
        subView.tracks.forEach((s, idx) => {
          const saved = db.tracks.find(t => t.searchQuery === s.searchQuery);
          const isLiked = saved && favs.includes(saved.id);
          html += `
            <div class="t-row ${curTrack && curTrack.searchQuery === s.searchQuery ? 'play' : ''}">
              <div class="t-left" onclick="playSubIdx(${idx})">
                <div class="t-thumb" style="${artStyle(s)}">${s.cover ? '' : SVG.play}</div>
                <div class="t-meta"><div class="t-name">${s.title}</div><div class="t-artist">${s.artist}</div></div>
              </div>
              <div class="t-acts">
                <button class="icon-btn ${isLiked ? 'liked' : ''}" onclick="likeSubIdx(${idx})">${SVG.heart}</button>
                <button class="pill-btn" onclick="saveSubIdx(${idx}, this)">${saved ? '✓' : '+ К себе'}</button>
              </div>
            </div>`;
        });
      }
      box.innerHTML = html;
      return;
    }

    if (subView.type === 'artist') {
      let html = '<button class="back-btn" onclick="subView=null;render()">← Назад</button>';
      html += `<div class="hero">
        <div class="hero-art round" style="${artStyle(subView)}">${subView.cover ? '' : SVG.mic}</div>
        <div><div class="hero-title">${subView.name}</div><div class="hero-sub">Все треки · ${subView.tracks.length}</div></div>
      </div>`;
      if (subView.loading) html += '<p style="color:var(--muted)">Собираем треки исполнителя...</p>';
      else {
        subView.tracks.forEach((s, idx) => {
          const saved = db.tracks.find(t => t.searchQuery === s.searchQuery);
          const isLiked = saved && favs.includes(saved.id);
          html += `
            <div class="t-row ${curTrack && curTrack.searchQuery === s.searchQuery ? 'play' : ''}">
              <div class="t-left" onclick="playSubIdx(${idx})">
                <div class="t-thumb" style="${artStyle(s)}">${s.cover ? '' : SVG.play}</div>
                <div class="t-meta"><div class="t-name">${s.title}</div><div class="t-artist">${s.artist}</div></div>
              </div>
              <div class="t-acts">
                <button class="icon-btn ${isLiked ? 'liked' : ''}" onclick="likeSubIdx(${idx})">${SVG.heart}</button>
                <button class="pill-btn" onclick="saveSubIdx(${idx}, this)">${saved ? '✓' : '+ К себе'}</button>
              </div>
            </div>`;
        });
      }
      box.innerHTML = html;
      return;
    }

    let list = [], title = subView.name, art = '';
    if (subView.type === 'smart_saved') { title = subView.name; list = subView.tracks; art = list[0] ? list[0].cover : ''; }
    else if (subView.type === 'downloaded') { title = 'Скачанные'; list = db.tracks.filter(t => t.url); }
    else if (subView.type === 'album') { list = db.tracks.filter(t => (t.album || 'Сингл') === subView.name); art = list[0] ? list[0].cover : ''; }
    else { title = subView.name === 'Избранное' ? 'Любимые' : subView.name; list = db.tracks.filter(t => (db.playlists[subView.name] || []).includes(t.id)); art = list[0] ? list[0].cover : ''; }

    let html = '<button class="back-btn" onclick="subView=null;if(tab===\'special\')setTab(\'all\');else render()">← Назад</button>';
    html += `<div class="hero">
      <div class="hero-art ${subView.name === 'Избранное' ? 'fav-box' : ''}" style="${art ? artStyle({cover: art}) : ''}">${subView.name === 'Избранное' ? SVG.heart : (art ? '' : SVG.note)}</div>
      <div><div class="hero-title">${title}</div><div class="hero-sub">${list.length} треков</div></div>
    </div>` + renderSavedList(list, favs, pls);
    box.innerHTML = html;
    return;
  }
  if (tab === 'all') {
    const dlCount = db.tracks.filter(t => t.url).length;
    const artistStats = (db.stats && db.stats.artists) || {};
    const topArtists = Object.entries(artistStats).sort((a, b) => b[1] - a[1]).slice(0, 3);

    let html = `
      <div class="wave-banner ${waveMode ? 'active' : ''}" onclick="startWave()">
        <div class="wave-left">
          <div class="wave-play">${waveMode ? SVG.wave : SVG.play}</div>
          <div>
            <div class="wave-title">Моя волна</div>
            <div class="wave-sub">${waveMode ? 'Поток: ' + waveSeed : 'Бесконечный микс по твоим вкусам'}</div>
          </div>
        </div>
      </div>`;

    if (db.tracks.length || topArtists.length) {
      html += '<div class="sec-label">Специально для тебя</div><div class="mix-row">';
      if (db.tracks.length) {
        const topTrack = db.tracks[0];
        html += `<div class="mix-card" onclick="openSmartMix('repeat','')">
          <div class="mix-art" style="${artStyle(topTrack)}">${topTrack.cover ? '' : SVG.note}</div>
          <div style="min-width:0"><div class="mix-title">На повторе</div><div class="mix-sub">Твои частые треки</div></div>
        </div>`;
      }
      topArtists.forEach(([arName]) => {
        const arTrack = db.tracks.find(t => (t.artist || '').toLowerCase() === arName.toLowerCase());
        const safeAr = arName.replace(/'/g, "\\'");
        html += `<div class="mix-card" onclick="openSmartMix('artist','${safeAr}')">
          <div class="mix-art" style="${artStyle(arTrack)}">${arTrack && arTrack.cover ? '' : SVG.mic}</div>
          <div style="min-width:0"><div class="mix-title">Микс: ${arName}</div><div class="mix-sub">Часто слушаешь</div></div>
        </div>`;
      });
      html += '</div>';
    }

    html += `<div class="sec-label">Медиатека</div><div class="cards-grid">
      <div class="m-card" onclick="openSpecial('Избранное')">
        <div class="m-art fav-box">${SVG.heart}</div>
        <div class="m-name">Любимые</div>
        <div class="m-sub">${favs.length} треков</div>
      </div>
      <div class="m-card" onclick="subView={type:'downloaded',name:'Скачанные'};render()">
        <div class="m-art dl-box">${SVG.dl}</div>
        <div class="m-name">Скачанные</div>
        <div class="m-sub">${dlCount} треков</div>
      </div>`;

    pls.forEach(p => {
      const firstTrack = db.tracks.find(t => t.id === db.playlists[p][0]);
      const safeP = p.replace(/'/g, "\\'");
      html += `<div class="m-card" onclick="openSpecial('${safeP}')">
        <button class="del-badge" onclick="event.stopPropagation();delPl('${safeP}')">${SVG.trash}</button>
        <div class="m-art" style="${artStyle(firstTrack)}">${firstTrack && firstTrack.cover ? '' : SVG.note}</div>
        <div class="m-name">${p}</div>
        <div class="m-sub">${db.playlists[p].length} треков</div>
      </div>`;
    });

    db.tracks.forEach(t => {
      html += `<div class="m-card" onclick="playSaved('${t.id}')">
        <button class="del-badge" onclick="event.stopPropagation();delTrack('${t.id}')">${SVG.trash}</button>
        <div class="m-art" style="${artStyle(t)}">${t.cover ? '' : SVG.note}</div>
        <div class="m-name">${t.title || t.name}</div>
        <div class="m-sub">${t.artist || ''}</div>
      </div>`;
    });
    box.innerHTML = html + '</div>';
    return;
  }

  if (tab === 'playlists') {
    let html = '<div class="cards-grid">' +
      `<div class="m-card" onclick="promptPlaylist()"><div class="m-art dl-box">${SVG.plus}</div><div class="m-name">Новый плейлист</div><div class="m-sub">Создать</div></div>` +
      `<div class="m-card" onclick="openImportModal()"><div class="m-art dl-box">${SVG.dl}</div><div class="m-name">Перенести</div><div class="m-sub">С других площадок</div></div>` +
      `<div class="m-card" onclick="openSpecial('Избранное')"><div class="m-art fav-box">${SVG.heart}</div><div class="m-name">Любимые</div><div class="m-sub">${favs.length} треков</div></div>`;
    pls.forEach(p => {
      const firstTrack = db.tracks.find(t => t.id === db.playlists[p][0]);
      const safeP = p.replace(/'/g, "\\'");
      html += `<div class="m-card" onclick="openSpecial('${safeP}')">
        <button class="del-badge" onclick="event.stopPropagation();delPl('${safeP}')">${SVG.trash}</button>
        <div class="m-art" style="${artStyle(firstTrack)}">${firstTrack && firstTrack.cover ? '' : SVG.note}</div>
        <div class="m-name">${p}</div>
        <div class="m-sub">${db.playlists[p].length} треков</div>
      </div>`;
    });
    box.innerHTML = html + '</div>';
    return;
  }

  if (tab === 'albums') {
    const map = {};
    db.tracks.forEach(t => {
      const a = t.album || 'Сингл';
      if (!map[a]) map[a] = {name: a, artist: t.artist || '', cover: t.cover, count: 0};
      map[a].count++;
    });
    const albums = Object.values(map);
    if (!albums.length) { box.innerHTML = '<p style="color:var(--muted)">Пока нет альбомов</p>'; return; }
    box.innerHTML = '<div class="cards-grid">' + albums.map(a => `
      <div class="m-card" onclick="openAlbum('${a.name.replace(/'/g, "\\'")}')">
        <div class="m-art" style="${artStyle(a)}">${a.cover ? '' : SVG.note}</div>
        <div class="m-name">${a.name}</div>
        <div class="m-sub">${a.artist} · ${a.count}</div>
      </div>`).join('') + '</div>';
    return;
  }

  if (tab === 'artists') {
    const map = {};
    db.tracks.forEach(t => {
      const ar = t.artist || 'Исполнитель';
      if (!map[ar]) map[ar] = {name: ar, cover: t.cover, count: 0};
      map[ar].count++;
    });
    const artists = Object.values(map);
    if (!artists.length) { box.innerHTML = '<p style="color:var(--muted)">Пока нет исполнителей</p>'; return; }
    box.innerHTML = '<div class="cards-grid">' + artists.map(a => `
      <div class="m-card" onclick="openArtist('${a.name.replace(/'/g, "\\'")}')">
        <div class="m-art round" style="${artStyle(a)}">${a.cover ? '' : SVG.mic}</div>
        <div class="m-name" style="text-align:center">${a.name}</div>
        <div class="m-sub" style="text-align:center">${a.count} в медиатеке</div>
      </div>`).join('') + '</div>';
  }
}
function renderSavedList(tracks, favs, pls) {
  if (!tracks.length) return '<p style="color:var(--muted)">Здесь пока пусто</p>';
  return tracks.map(t => {
    const isFav = favs.includes(t.id);
    const opts = '<option value="">+ Плейлист</option>' + pls.map(p => `<option value="${p}">${db.playlists[p].includes(t.id) ? '✓ ' : ''}${p}</option>`).join('');
    return `<div class="t-row ${curTrack && curTrack.id === t.id ? 'play' : ''}">
      <div class="t-left" onclick="playSaved('${t.id}')">
        <div class="t-thumb" style="${artStyle(t)}">${t.cover ? '' : SVG.play}</div>
        <div class="t-meta">
          <div class="t-name">${t.title || t.name}</div>
          <span class="t-artist" onclick="event.stopPropagation();openArtist('${(t.artist || '').replace(/'/g, "\\'")}')">${t.artist || ''}</span>
        </div>
      </div>
      <div class="t-acts">
        <button class="icon-btn ${isFav ? 'liked' : ''}" onclick="togPl('Избранное','${t.id}')">${SVG.heart}</button>
        ${pls.length ? `<select onchange="togPl(this.value,'${t.id}');this.value=''">${opts}</select>` : ''}
        <button class="icon-btn" title="Удалить" onclick="delTrack('${t.id}')">${SVG.trash}</button>
      </div>
    </div>`;
  }).join('');
}

function logPlayStat(track) {
  if (!track) return;
  fetch('/track_play', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, artist: track.artist, searchQuery: track.searchQuery || track.name})
  }).then(() => {
    db.stats = db.stats || {artists: {}, tracks: {}};
    if (track.artist) db.stats.artists[track.artist] = (db.stats.artists[track.artist] || 0) + 1;
    const sq = track.searchQuery || track.name;
    if (sq) db.stats.tracks[sq] = (db.stats.tracks[sq] || 0) + 1;
  }).catch(() => {});
}

function resetLyricsBox(msg = 'Загружаем текст...') {
  lyricLines = [];
  activeLineIdx = -1;
  ['lyricsBox', 'fsLyrics'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = `<div class="l-line">${msg}</div>`;
  });
}

function startAudioStream(url, lyricsQuery) {
  if (hlsPlayer) { hlsPlayer.destroy(); hlsPlayer = null; }
  lyricsLoadedForTrack = false;

  const triggerLyricsOnce = () => {
    if (lyricsLoadedForTrack || !lyricsQuery) return;
    if (isFinite(audio.duration) && audio.duration > 0) {
      lyricsLoadedForTrack = true;
      loadLyrics(lyricsQuery);
    }
  };

  audio.onloadedmetadata = triggerLyricsOnce;
  audio.ondurationchange = triggerLyricsOnce;

  if (window.Hls && Hls.isSupported() && url.includes('.m3u8')) {
    hlsPlayer = new Hls();
    hlsPlayer.loadSource(url);
    hlsPlayer.attachMedia(audio);
    hlsPlayer.on(Hls.Events.MANIFEST_PARSED, () => audio.play().catch(() => {}));
    hlsPlayer.on(Hls.Events.LEVEL_LOADED, () => triggerLyricsOnce());
  } else {
    audio.src = url;
    audio.load();
    audio.play().catch(() => {});
  }
}

async function playSearchItem(item, keepWave = false) {
  if (!keepWave) waveMode = false;
  curTrack = {
    id: 'tmp_' + Date.now(),
    title: item.title,
    name: item.searchQuery,
    artist: item.artist,
    album: item.album,
    cover: item.cover,
    searchQuery: item.searchQuery
  };
  updatePlayerUI();
  logPlayStat(curTrack);
  resetLyricsBox('Загружаем поток и текст...');

  const res = await (await fetch('/stream?q=' + encodeURIComponent(item.searchQuery))).json();
  if (res.audioUrl) startAudioStream(res.audioUrl, item.searchQuery);
}

async function playSaved(id) {
  waveMode = false;
  const t = db.tracks.find(x => x.id === id);
  if (!t) return;
  curTrack = t;
  updatePlayerUI();
  logPlayStat(t);
  const q = t.searchQuery || t.name;
  resetLyricsBox('Загружаем поток и текст...');

  if (t.url) {
    startAudioStream(t.url, q);
    return;
  }
  const res = await (await fetch('/stream?q=' + encodeURIComponent(q))).json();
  if (res.audioUrl) startAudioStream(res.audioUrl, q);
}

function updatePlayerUI() {
  if (!curTrack) return;
  const title = curTrack.title || curTrack.name;
  const sub = curTrack.artist || 'Nest';
  ['dTitle', 'fsTitle'].forEach(k => document.getElementById(k).textContent = title);
  ['dSub', 'fsSub'].forEach(k => document.getElementById(k).textContent = sub);

  const proxied = toProxyImg(curTrack.cover);
  ['dArt', 'fsCover'].forEach(k => {
    const el = document.getElementById(k);
    el.style.backgroundImage = proxied ? `url('${proxied}')` : '';
    el.innerHTML = proxied ? '' : SVG.note;
  });
  document.getElementById('fsBlurBg').style.backgroundImage = proxied ? `url('${proxied}')` : 'linear-gradient(135deg,#1c1d21,#08080a)';
  render();
}
async function loadLyrics(title) {
  const boxes = ['lyricsBox', 'fsLyrics'].map(id => document.getElementById(id));
  lyricLines = [];
  activeLineIdx = -1;
  boxes.forEach(b => b.innerHTML = '<div class="l-line">Ищем текст...</div>');

  const dur = isFinite(audio.duration) ? Math.round(audio.duration) : 0;
  const data = await (await fetch(`/lyrics?title=${encodeURIComponent(title)}&dur=${dur}`)).json();
  if (data.lines && data.lines.length) {
    lyricLines = data.lines;
    boxes.forEach(b => {
      b.innerHTML = lyricLines.map((l, i) =>
        `<div class="l-line ${i === 0 ? 'act' : ''}" data-idx="${i}" onclick="jumpToLine(${i})">${l.text}</div>`
      ).join('');
    });
  } else {
    boxes.forEach(b => b.innerHTML = '<div class="l-line act">Текст для этого трека не найден</div>');
  }
}

function jumpToLine(idx) {
  const line = lyricLines[idx];
  if (!line || !audio.duration) return;
  audio.currentTime = line.time >= 0 ? Math.max(0, line.time - 1.4) : (idx / lyricLines.length) * audio.duration;
}

function syncKaraoke(curSec, durSec) {
  if (!lyricLines.length) return;
  let idx = -1;
  const adjustedSec = curSec + 1.4;

  if (lyricLines[0].time >= 0) {
    for (let i = 0; i < lyricLines.length; i++) {
      if (adjustedSec >= lyricLines[i].time) idx = i;
      else break;
    }
  } else if (durSec > 5) {
    const progress = Math.max(0, Math.min(0.999, adjustedSec / Math.max(1, durSec - 3)));
    idx = Math.floor(progress * lyricLines.length);
  }

  if (idx !== -1 && idx !== activeLineIdx) {
    activeLineIdx = idx;
    const isFS = document.getElementById('fsOverlay').classList.contains('open');
    ['lyricsBox', 'fsLyrics'].forEach(boxId => {
      const box = document.getElementById(boxId);
      if (!box) return;
      box.querySelectorAll('.l-line').forEach((el, i) => el.classList.toggle('act', i === idx));
      const activeEl = box.querySelector(`.l-line[data-idx="${idx}"]`);
      if (activeEl && ((isFS && boxId === 'fsLyrics') || (!isFS && boxId === 'lyricsBox'))) {
        box.scrollTo({top: activeEl.offsetTop - box.clientHeight / 2 + activeEl.clientHeight / 2, behavior: 'smooth'});
      }
    });
  }
}

const togglePlay = () => (audio.src || hlsPlayer) && (audio.paused ? audio.play() : audio.pause());
audio.onplay = () => ['playBtn', 'fsPlayBtn'].forEach(k => document.getElementById(k).innerHTML = SVG.pause);
audio.onpause = () => ['playBtn', 'fsPlayBtn'].forEach(k => document.getElementById(k).innerHTML = SVG.play);

const fmt = s => !isFinite(s) || s <= 0 ? '0:00' : Math.floor(s / 60) + ':' + (Math.floor(s % 60) < 10 ? '0' : '') + Math.floor(s % 60);

setInterval(() => {
  if (!audio.src && !hlsPlayer) return;
  const pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  ['seek', 'fsSeek'].forEach(k => document.getElementById(k).value = pct);
  ['tCur', 'fsCur'].forEach(k => document.getElementById(k).textContent = fmt(audio.currentTime));
  ['tDur', 'fsDur'].forEach(k => document.getElementById(k).textContent = fmt(audio.duration));
  if (!audio.paused) syncKaraoke(audio.currentTime, audio.duration);
}, 100);

const seekTo = v => audio.duration && (audio.currentTime = (v / 100) * audio.duration);

const nextTrack = () => {
  if (waveMode) return nextWaveTrack();
  if (!curTrack) return;
  const i = db.tracks.findIndex(t => t.id === curTrack.id);
  if (i !== -1 && i + 1 < db.tracks.length) playSaved(db.tracks[i + 1].id);
};
const prevTrack = () => {
  if (!curTrack) return;
  const i = db.tracks.findIndex(t => t.id === curTrack.id);
  if (i > 0) playSaved(db.tracks[i - 1].id);
};
audio.onended = nextTrack;

const openFS = () => document.getElementById('fsOverlay').classList.add('open');
const closeFS = () => document.getElementById('fsOverlay').classList.remove('open');

async function saveSearchItem(item, btn) {
  if (btn) { btn.textContent = 'В медиатеке ✓'; btn.disabled = true; }
  const res = await (await fetch('/save_external', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, ...item})
  })).json();
  if (res.db) db = res.db;
}

async function likeSearchItem(item) {
  const existing = db.tracks.find(t => t.searchQuery === item.searchQuery || t.name === item.searchQuery);
  if (existing) { await togPl('Избранное', existing.id); return; }
  const res = await (await fetch('/save_external', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, ...item, like: true})
  })).json();
  if (res.db) db = res.db;
  if (res.track && curTrack && curTrack.searchQuery === item.searchQuery) curTrack = res.track;
  render();
}

function playSearchIdx(idx) {
  const item = (searchData.tracks || [])[idx];
  if (item) playSearchItem(item);
}
function likeSearchIdx(idx) {
  const item = (searchData.tracks || [])[idx];
  if (item) likeSearchItem(item);
}
function saveSearchIdx(idx, btn) {
  const item = (searchData.tracks || [])[idx];
  if (item) saveSearchItem(item, btn);
}
function openRemoteAlbumIdx(idx) {
  const alb = (searchData.albums || [])[idx];
  if (alb) openRemoteAlbum(alb);
}
function playSubIdx(idx) {
  const item = (subView && subView.tracks || [])[idx];
  if (item) playSearchItem(item);
}
function likeSubIdx(idx) {
  const item = (subView && subView.tracks || [])[idx];
  if (item) likeSearchItem(item);
}
function saveSubIdx(idx, btn) {
  const item = (subView && subView.tracks || [])[idx];
  if (item) saveSearchItem(item, btn);
}

async function favCurrent() {
  if (!curTrack) return;
  const existing = db.tracks.find(t => t.id === curTrack.id || (curTrack.searchQuery && t.searchQuery === curTrack.searchQuery));
  if (existing) await togPl('Избранное', existing.id);
  else await likeSearchItem(curTrack);
}

async function delTrack(trackId) {
  db = await (await fetch('/delete_track', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, trackId})
  })).json();
  render();
}

async function promptPlaylist() {
  const name = prompt('Название нового плейлиста:');
  if (!name || !name.trim()) return;
  db = await (await fetch('/playlist/create', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, name: name.trim()})
  })).json();
  render();
}

async function delPl(name) {
  db = await (await fetch('/playlist/delete', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, name})
  })).json();
  subView = null;
  render();
}

async function togPl(playlist, trackId) {
  if (!playlist) return;
  db = await (await fetch('/playlist/toggle', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({uid, playlist, trackId})
  })).json();
  render();
}

document.getElementById('fIn').onchange = async e => {
  for (const f of e.target.files) {
    const fd = new FormData();
    fd.append('uid', uid);
    fd.append('track', f);
    const d = await (await fetch('/upload', {method: 'POST', body: fd})).json();
    if (d.db) db = d.db;
  }
  e.target.value = '';
  render();
};

audio.volume = 0.8;
function setVol(v) {
  audio.volume = v / 100;
  const icon = v == 0 ? SVG.volMute : SVG.volOn;
  ['volBtn', 'fsVolBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = icon;
  });
  ['volRange', 'fsVolRange'].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value != v) el.value = v;
  });
}
function toggleMute() {
  const r = document.getElementById('volRange');
  if (audio.volume > 0) { r.dataset.prev = r.value; setVol(0); }
  else { const prev = r.dataset.prev || 80; setVol(prev); }
}

async function loadUserDB() {
  db = await (await fetch('/db?uid=' + encodeURIComponent(uid))).json();
  render();
}

(async () => {
  await loadUserDB();
  if (!userEmail && !localStorage.getItem('auth_skipped')) {
    setTimeout(openAuthModal, 1650);
  }
})();
