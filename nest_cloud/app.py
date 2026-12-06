import os
import re
import json
import time
import random
import smtplib
import urllib.request
from email.message import EmailMessage
from urllib.parse import quote
from concurrent.futures import ThreadPoolExecutor
from werkzeug.security import generate_password_hash, check_password_hash
import yt_dlp
import syncedlyrics
from flask import Flask, render_template, request, jsonify, Response

app = Flask(__name__)
app.config['UPLOAD_FOLDER'] = os.path.join('static', 'uploads')
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
os.makedirs(os.path.join('static', 'wallpapers'), exist_ok=True)

SMTP_HOST = os.environ.get('SMTP_HOST', 'smtp.yandex.ru').strip()
SMTP_PORT = int(os.environ.get('SMTP_PORT', 465))
SMTP_USER = os.environ.get('SMTP_USER', '').strip()
SMTP_PASS = os.environ.get('SMTP_PASS', '').strip()

DB_FILE = 'library.json'
CACHE_FILE = 'stream_cache.json'
PENDING_CODES = {}

STREAM_CACHE = {}
if os.path.exists(CACHE_FILE):
    try:
        with open(CACHE_FILE, 'r', encoding='utf-8') as f:
            STREAM_CACHE = json.load(f)
    except Exception:
        STREAM_CACHE = {}


def save_stream_cache():
    try:
        with open(CACHE_FILE, 'w', encoding='utf-8') as f:
            json.dump(STREAM_CACHE, f)
    except Exception:
        pass


def load_all():
    if os.path.exists(DB_FILE):
        try:
            with open(DB_FILE, 'r', encoding='utf-8') as f:
                data = json.load(f)
                if 'users' in data:
                    data.setdefault('accounts', {})
                    return data
        except Exception:
            pass
    return {'users': {}, 'accounts': {}}


def save_all(data):
    with open(DB_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


all_data = load_all()


def get_user_db(uid):
    if not uid:
        uid = 'default'
    if uid not in all_data['users']:
        all_data['users'][uid] = {'tracks': [], 'playlists': {'Избранное': []}, 'stats': {'artists': {}, 'tracks': {}}}
        save_all(all_data)
    udb = all_data['users'][uid]
    udb.setdefault('playlists', {}).setdefault('Избранное', [])
    udb.setdefault('stats', {'artists': {}, 'tracks': {}})
    return udb


def send_email_code(to_email, code):
    print(f"[NEST AUTH] Код для {to_email}: {code}")
    if not SMTP_USER or not SMTP_PASS:
        return False, "Не заданы SMTP_USER / SMTP_PASS в Render Environment"
    try:
        msg = EmailMessage()
        msg['Subject'] = f'Nest — код подтверждения: {code}'
        msg['From'] = f'Nest Music <{SMTP_USER}>'
        msg['To'] = to_email
        msg.set_content(f'Твой код подтверждения для входа в Nest: {code}')
        msg.add_alternative(f"""
        <div style="font-family:Inter,Arial,sans-serif;background:#0b0c0a;color:#fff;padding:28px;border-radius:16px;max-width:420px">
          <div style="font-size:24px;font-weight:800;margin-bottom:8px">Nest</div>
          <div style="color:#a1a1aa;font-size:14px;margin-bottom:20px">Твой код подтверждения регистрации:</div>
          <div style="font-size:32px;font-weight:800;letter-spacing:6px;background:#18191b;padding:14px 20px;border-radius:12px;text-align:center">{code}</div>
        </div>
        """, subtype='html')

        if SMTP_PORT == 587:
            with smtplib.SMTP(SMTP_HOST, 587, timeout=10) as smtp:
                smtp.starttls()
                smtp.login(SMTP_USER, SMTP_PASS)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=10) as smtp:
                smtp.login(SMTP_USER, SMTP_PASS)
                smtp.send_message(msg)
        return True, ""
    except Exception as e:
        print(f"[NEST SMTP ERROR] {e}")
        return False, str(e)


@app.route('/auth/send_code', methods=['POST'])
def auth_send_code():
    data = request.json or {}
    email = data.get('email', '').strip().lower()
    password = data.get('password', '').strip()
    if not email or '@' not in email or len(password) < 4:
        return jsonify({'error': 'Введи почту и пароль (от 4 символов)'}), 400
    acc = all_data['accounts'].get(email)
    if acc:
        if check_password_hash(acc['password'], password):
            return jsonify({'ok': True, 'loggedIn': True, 'uid': email, 'email': email})
        return jsonify({'error': 'Неверный пароль'}), 401
    code = str(random.randint(100000, 999999))
    PENDING_CODES[email] = {'code': code, 'password': generate_password_hash(password), 'ts': time.time()}
    sent, err_msg = send_email_code(email, code)
    if sent:
        msg = f'Код отправлен на {email}! Проверь входящие или Спам.'
    else:
        msg = f'Код: {code} ({err_msg})'
    return jsonify({'ok': True, 'needCode': True, 'message': msg})


@app.route('/auth/verify', methods=['POST'])
def auth_verify():
    data = request.json or {}
    email = data.get('email', '').strip().lower()
    code = data.get('code', '').strip()
    pending = PENDING_CODES.get(email)
    if not pending or pending['code'] != code:
        return jsonify({'error': 'Неверный код'}), 400
    all_data['accounts'][email] = {'password': pending['password'], 'created': time.time()}
    PENDING_CODES.pop(email, None)
    get_user_db(email)
    save_all(all_data)
    return jsonify({'ok': True, 'uid': email, 'email': email})
@app.route('/proxy_img')
def proxy_img():
    img_url = request.args.get('url', '')
    if not img_url:
        return "", 404
    try:
        req = urllib.request.Request(img_url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=6) as resp:
            return Response(resp.read(), content_type=resp.headers.get('Content-Type', 'image/jpeg'))
    except Exception:
        return "", 404


def resolve_audio_url(search_query):
    cached = STREAM_CACHE.get(search_query)
    if cached and time.time() - cached.get('ts', 0) < 3600:
        return cached

    ydl_opts = {
        'quiet': True,
        'no_warnings': True,
        'format': 'http_mp3_1_0/bestaudio/best',
        'socket_timeout': 6,
        'noplaylist': True
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(f"scsearch1:{search_query}", download=False)
            for entry in info.get('entries', []):
                if entry and entry.get('url'):
                    obj = {'url': entry['url'], 'ts': time.time()}
                    STREAM_CACHE[search_query] = obj
                    save_stream_cache()
                    return obj
    except Exception:
        pass

    try:
        s_url = f"https://audius.co{quote(search_query)}&app_name=Nest"
        req = urllib.request.Request(s_url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            for item in data.get('data', []):
                if item.get('id'):
                    obj = {'url': f"https://audius.co{item['id']}/stream?app_name=Nest", 'ts': time.time()}
                    STREAM_CACHE[search_query] = obj
                    save_stream_cache()
                    return obj
    except Exception:
        pass

    return None


def parse_yt_entries(entries, default_artist=''):
    items = []
    for entry in entries:
        if not entry:
            continue
        raw_title = entry.get('title', 'Без названия')
        uploader = re.sub(r'\s*-\s*Topic$', '', entry.get('uploader', '') or '').strip()
        parts = [p.strip() for p in re.split(r'\s*[—–-]\s*', raw_title) if p.strip()]
        if len(parts) >= 2:
            artist, title = parts[0], ' - '.join(parts[1:])
        else:
            artist, title = (uploader or default_artist or 'Исполнитель'), raw_title

        vid_id = entry.get('id', '')
        thumb = ''
        if entry.get('thumbnails'):
            thumb = entry['thumbnails'][-1].get('url', '')
        if not thumb and vid_id and len(vid_id) == 11:
            thumb = f"https://ytimg.com{vid_id}/hqdefault.jpg"
        if thumb:
            thumb = thumb.replace('-large.', '-t500x500.')
        cover = f"/proxy_img?url={quote(thumb, safe='')}" if thumb else ''
        full_q = f"{artist} - {title}" if artist and artist != 'Исполнитель' else title
        items.append({'title': title, 'artist': artist, 'album': entry.get('album') or 'Сингл', 'cover': cover, 'searchQuery': full_q})
    return items


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/db')
def get_db():
    return jsonify(get_user_db(request.args.get('uid', 'default')))


@app.route('/track_play', methods=['POST'])
def record_play():
    data = request.json or {}
    udb = get_user_db(data.get('uid', 'default'))
    artist = (data.get('artist') or '').strip()
    sq = (data.get('searchQuery') or '').strip()
    if artist and artist not in ('Исполнитель', 'Локальный файл', 'Nest'):
        udb['stats']['artists'][artist] = udb['stats']['artists'].get(artist, 0) + 1
    if sq:
        udb['stats']['tracks'][sq] = udb['stats']['tracks'].get(sq, 0) + 1
    save_all(all_data)
    return jsonify({'ok': True})


@app.route('/search')
def search_tracks():
    q = request.args.get('q', '').strip()
    if not q:
        return jsonify({'tracks': [], 'artists': [], 'albums': []})

    tracks, albums = [], []
    ydl_opts = {'quiet': True, 'no_warnings': True, 'extract_flat': 'in_playlist', 'socket_timeout': 5}
    for prefix in ['scsearch12:', 'ytmsearch12:']:
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(prefix + q, download=False)
                tracks = parse_yt_entries(info.get('entries', []), default_artist=q)
            if tracks:
                break
        except Exception:
            pass

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ainfo = ydl.extract_info(f"ytmsearch6:{q} album", download=False)
            for entry in ainfo.get('entries', []):
                if not entry:
                    continue
                url = entry.get('url') or entry.get('webpage_url') or ''
                if not url and entry.get('id'):
                    url = f"https://youtube.com{entry['id']}"
                thumb = entry['thumbnails'][-1].get('url', '') if entry.get('thumbnails') else ''
                cover = f"/proxy_img?url={quote(thumb, safe='')}" if thumb else ''
                if url:
                    albums.append({'title': entry.get('title', 'Альбом'), 'artist': re.sub(r'\s*-\s*Topic$', '', entry.get('uploader', '') or q).strip(), 'cover': cover, 'url': url})
    except Exception:
        pass

    seen = set()
    artists = []
    for t in tracks:
        ar = t['artist']
        if ar and ar != 'Исполнитель' and ar.lower() not in seen:
            seen.add(ar.lower())
            artists.append({'name': ar, 'cover': t['cover']})
    if q.lower() not in seen:
        artists.insert(0, {'name': q, 'cover': tracks[0]['cover'] if tracks else ''})

    return jsonify({'tracks': tracks, 'artists': artists[:6], 'albums': albums[:6]})
@app.route('/album_tracks')
def get_album_tracks():
    url = request.args.get('url', '').strip()
    artist = request.args.get('artist', '').strip()
    if not url:
        return jsonify([])
    ydl_opts = {'quiet': True, 'no_warnings': True, 'extract_flat': 'in_playlist', 'socket_timeout': 6}
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
            return jsonify(parse_yt_entries(info.get('entries', []), default_artist=artist))
    except Exception:
        return jsonify([])


@app.route('/artist')
def get_artist():
    name = request.args.get('name', '').strip()
    if not name:
        return jsonify({'name': '', 'cover': '', 'tracks': []})

    tracks = []
    seen_titles = set()
    ydl_opts = {'quiet': True, 'no_warnings': True, 'extract_flat': 'in_playlist', 'socket_timeout': 6}
    for prefix in ['scsearch40:', 'ytmsearch25:']:
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(prefix + name, download=False)
                for entry in info.get('entries', []):
                    if not entry:
                        continue
                    dur = entry.get('duration') or 180
                    if dur < 35 or dur > 480:
                        continue
                    parsed = parse_yt_entries([entry], default_artist=name)
                    if not parsed:
                        continue
                    item = parsed[0]
                    low_name = name.lower()
                    if low_name not in item['artist'].lower() and low_name not in (entry.get('uploader') or '').lower() and low_name not in item['title'].lower():
                        continue
                    key = re.sub(r'\s+', ' ', item['title'].lower()).strip()
                    if key not in seen_titles:
                        seen_titles.add(key)
                        tracks.append(item)
        except Exception:
            pass

    artist_cover = next((t['cover'] for t in tracks if t.get('cover')), '')
    return jsonify({'name': name, 'cover': artist_cover, 'tracks': tracks})


@app.route('/wave')
def get_wave():
    uid = request.args.get('uid', 'default')
    udb = get_user_db(uid)
    favs = udb.get('playlists', {}).get('Избранное', [])
    liked = [t for t in udb.get('tracks', []) if t['id'] in favs]
    top_artists = sorted(udb.get('stats', {}).get('artists', {}).items(), key=lambda x: x[1], reverse=True)

    candidates = [a[0] for a in top_artists[:6]] + [t.get('artist') for t in liked if t.get('artist')] + [t.get('artist') for t in udb.get('tracks', [])[:10] if t.get('artist')]
    candidates = list({c.strip() for c in candidates if c and c.strip() not in ('Исполнитель', 'Локальный файл', 'Nest')})

    if candidates:
        seed = random.choice(candidates)
        queries = [seed, f"{seed} feat", f"{seed} type"]
    else:
        seed = 'Поток Nest'
        queries = ['популярные треки 2026', 'русский хип хоп 2026', 'top hits 2026']

    tracks = []
    seen = {t.get('title', '').lower() for t in udb.get('tracks', [])}
    ydl_opts = {'quiet': True, 'no_warnings': True, 'extract_flat': 'in_playlist', 'socket_timeout': 5}

    for q in queries:
        for prefix in ['scsearch20:', 'ytmsearch15:']:
            try:
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(prefix + q, download=False)
                    for entry in info.get('entries', []):
                        if not entry:
                            continue
                        dur = entry.get('duration') or 180
                        if dur < 40 or dur > 420:
                            continue
                        raw_t = entry.get('title', '')
                        if any(bad in raw_t.lower() for bad in ['full album', 'подкаст', '1 hour', '10 hours', 'slowed', 'reverb']):
                            continue
                        parsed = parse_yt_entries([entry], default_artist=seed)
                        if parsed and parsed[0]['title'].lower() not in seen:
                            seen.add(parsed[0]['title'].lower())
                            tracks.append(parsed[0])
                if len(tracks) >= 12:
                    break
            except Exception:
                pass
        if len(tracks) >= 12:
            break

    if not tracks:
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info("scsearch15:top hits", download=False)
                tracks = parse_yt_entries(info.get('entries', []), default_artist='Nest')
        except Exception:
            pass

    random.shuffle(tracks)
    return jsonify({'seed': seed, 'tracks': tracks[:15]})
@app.route('/lyrics')
def get_lyrics():
    title = request.args.get('title', '').strip()
    dur = float(request.args.get('dur', 0) or 0)
    if not title:
        return jsonify({'lines': []})

    clean = re.sub(r'[\(\[].*?[\)\]]', '', title).strip()
    parts = [p.strip() for p in re.split(r'\s*[—–-]\s*', clean) if p.strip()]
    artist = parts[0] if len(parts) >= 2 else ''
    track = parts[-1] if len(parts) >= 2 else clean

    lrc = ''
    if artist and dur > 10:
        try:
            url = f"https://lrclib.net{quote(artist)}&track_name={quote(track)}&duration={int(round(dur))}"
            req = urllib.request.Request(url, headers={'User-Agent': 'Nest-Player/1.0'})
            with urllib.request.urlopen(req, timeout=4) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                if data.get('syncedLyrics'):
                    lrc = data['syncedLyrics']
        except Exception:
            pass

    if not lrc:
        try:
            q_url = f"https://lrclib.net{quote(track)}&artist_name={quote(artist)}" if artist else f"https://lrclib.net{quote(clean)}"
            req = urllib.request.Request(q_url, headers={'User-Agent': 'Nest-Player/1.0'})
            with urllib.request.urlopen(req, timeout=4) as resp:
                items = json.loads(resp.read().decode('utf-8'))
                for item in items:
                    if item.get('syncedLyrics'):
                        item_dur = float(item.get('duration') or 0)
                        if dur > 10 and item_dur > 10 and abs(item_dur - dur) > 5:
                            continue
                        lrc = item['syncedLyrics']
                        break
        except Exception:
            pass

    if not lrc:
        try:
            lrc = syncedlyrics.search(f"{artist} {track}".strip(), synced_only=True) or syncedlyrics.search(clean)
        except Exception:
            pass

    if lrc:
        offset_sec = 0.0
        off_m = re.search(r'\[offset:\s*([+-]?\d+)\]', lrc, re.I)
        if off_m:
            offset_sec = float(off_m.group(1)) / 1000.0

        parsed = []
        for raw in lrc.splitlines():
            tags = re.findall(r'\[(\d+):(\d+(?:\.\d+)?)\]', raw)
            txt = re.sub(r'\[.*?\]', '', raw).strip()
            if tags:
                for m_min, m_sec in tags:
                    sec = max(0.0, int(m_min) * 60 + float(m_sec) - offset_sec)
                    parsed.append({'time': sec, 'text': txt or '• • •'})
            elif txt:
                parsed.append({'time': -1, 'text': txt})
        if parsed and parsed[0]['time'] >= 0:
            parsed.sort(key=lambda x: x['time'])
        if parsed:
            return jsonify({'lines': parsed[:180]})

    return jsonify({'lines': []})


@app.route('/stream')
def stream_track():
    q = request.args.get('q', '').strip()
    if not q:
        return jsonify({'error': 'Нет запроса'}), 400
    stream_obj = resolve_audio_url(q)
    if not stream_obj:
        return jsonify({'error': 'Не найдено'}), 404
    return jsonify({'audioUrl': stream_obj['url']})


def extract_yandex_playlist_tracks(url):
    tracks = []
    try:
        req = urllib.request.Request(url, headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
            'Accept-Language': 'ru-RU,ru;q=0.9'
        })
        with urllib.request.urlopen(req, timeout=8) as resp:
            html = resp.read().decode('utf-8', errors='ignore')
        titles = re.findall(r'"title"\s*:\s*"([^"\\]+)"\s*,\s*"artists"\s*:\s*\[\s*\{[^\}]*?"name"\s*:\s*"([^"\\]+)"', html)
        seen = set()
        for t_name, a_name in titles:
            q = f"{a_name} - {t_name}"
            if q.lower() not in seen:
                seen.add(q.lower())
                tracks.append(q)
    except Exception:
        pass
    return tracks[:40]


@app.route('/upload_wallpaper', methods=['POST'])
def upload_wallpaper():
    file = request.files.get('wall')
    if not file or not file.filename:
        return jsonify({'error': 'Файл не выбран'}), 400
    ext = os.path.splitext(file.filename)[1].lower() or '.jpg'
    fname = f"wall_{int(time.time() * 1000)}{ext}"
    wall_dir = os.path.join('static', 'wallpapers')
    os.makedirs(wall_dir, exist_ok=True)
    file.save(os.path.join(wall_dir, fname))
    is_video = ext in ('.mp4', '.webm', '.mov')
    return jsonify({'ok': True, 'url': f"/static/wallpapers/{fname}", 'isVideo': is_video})
@app.route('/import_playlist', methods=['POST'])
def import_playlist():
    data = request.json or {}
    user_db = get_user_db(data.get('uid', 'default'))
    target = (data.get('target') or 'Избранное').strip()
    url = (data.get('url') or '').strip()
    raw_text = (data.get('text') or '').strip()

    if target != 'Избранное' and target not in user_db['playlists']:
        user_db['playlists'][target] = []

    imported_items = []
    query_lines = []
    ydl_opts = {'quiet': True, 'no_warnings': True, 'extract_flat': 'in_playlist', 'socket_timeout': 6}

    if url:
        if 'music.yandex.' in url:
            query_lines.extend(extract_yandex_playlist_tracks(url))
        else:
            try:
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(url, download=False)
                    entries = info.get('entries', []) if info else []
                    imported_items.extend(parse_yt_entries(entries[:40]))
            except Exception:
                pass

    if raw_text:
        for line in raw_text.splitlines():
            clean = re.sub(r'^\d+[\.\)\-\s]+', '', line).strip()
            if clean:
                query_lines.append(clean)

    if query_lines:
        def fetch_one(q_line):
            for pref in ['scsearch1:', 'ytmsearch1:']:
                try:
                    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                        info = ydl.extract_info(pref + q_line, download=False)
                        entries = info.get('entries', []) if info else []
                        parsed = parse_yt_entries(entries[:1])
                        if parsed:
                            return parsed[0]
                except Exception:
                    pass
            return None

        with ThreadPoolExecutor(max_workers=5) as ex:
            for res in ex.map(fetch_one, query_lines[:25]):
                if res:
                    imported_items.append(res)

    added = 0
    for item in imported_items:
        sq = item.get('searchQuery') or item.get('title')
        existing = next((t for t in user_db['tracks'] if t.get('searchQuery') == sq or t.get('name') == sq), None)
        if existing:
            tid = existing['id']
        else:
            tid = f"{int(time.time() * 1000)}_{random.randint(100, 999)}"
            track_obj = {
                'id': tid,
                'name': sq,
                'title': item.get('title', 'Трек'),
                'artist': item.get('artist', 'Исполнитель'),
                'album': item.get('album', 'Импорт'),
                'searchQuery': sq,
                'cover': item.get('cover', '')
            }
            user_db['tracks'].insert(0, track_obj)
        if tid not in user_db['playlists'][target]:
            user_db['playlists'][target].insert(0, tid)
            added += 1

    save_all(all_data)
    return jsonify({'ok': True, 'added': added, 'db': user_db})


@app.route('/save_external', methods=['POST'])
def save_external():
    data = request.json
    user_db = get_user_db(data.get('uid', 'default'))
    title = data.get('title') or data.get('name', 'Трек')
    artist = data.get('artist', '')
    album = data.get('album', 'Сингл')
    cover = data.get('cover', '')
    sq = data.get('searchQuery') or (f"{artist} - {title}" if artist else title)
    track_id = str(int(time.time() * 1000))
    track_obj = {'id': track_id, 'name': f"{artist} - {title}" if artist else title, 'title': title, 'artist': artist or 'Исполнитель', 'album': album or 'Сингл', 'searchQuery': sq, 'cover': cover}
    user_db['tracks'].insert(0, track_obj)
    if data.get('like'):
        user_db['playlists']['Избранное'].insert(0, track_id)
    save_all(all_data)
    return jsonify({'track': track_obj, 'db': user_db})


@app.route('/upload', methods=['POST'])
def upload():
    user_db = get_user_db(request.form.get('uid', 'default'))
    file = request.files.get('track')
    if not file or file.filename == '':
        return jsonify({'error': 'Файл не выбран'}), 400
    track_id = str(int(time.time() * 1000))
    filename = f"{track_id}{os.path.splitext(file.filename)[1] or '.mp3'}"
    file.save(os.path.join(app.config['UPLOAD_FOLDER'], filename))
    clean_name = os.path.splitext(file.filename)[0]
    parts = [p.strip() for p in re.split(r'\s*[—–-]\s*', clean_name) if p.strip()]
    artist = parts[0] if len(parts) >= 2 else 'Локальный файл'
    title = parts[-1] if len(parts) >= 2 else clean_name
    track_obj = {'id': track_id, 'name': clean_name, 'title': title, 'artist': artist, 'album': 'Скачанные', 'url': f"/static/uploads/{filename}", 'cover': ''}
    user_db['tracks'].insert(0, track_obj)
    save_all(all_data)
    return jsonify({'track': track_obj, 'db': user_db})


@app.route('/delete_track', methods=['POST'])
def delete_track():
    data = request.json
    user_db = get_user_db(data.get('uid', 'default'))
    tid = data.get('trackId')
    user_db['tracks'] = [t for t in user_db['tracks'] if t['id'] != tid]
    for pl in user_db['playlists']:
        if tid in user_db['playlists'][pl]:
            user_db['playlists'][pl].remove(tid)
    save_all(all_data)
    return jsonify(user_db)


@app.route('/playlist/create', methods=['POST'])
def create_playlist():
    data = request.json
    user_db = get_user_db(data.get('uid', 'default'))
    name = data.get('name', '').strip()
    if name and name not in user_db['playlists']:
        user_db['playlists'][name] = []
        save_all(all_data)
    return jsonify(user_db)


@app.route('/playlist/delete', methods=['POST'])
def delete_playlist():
    data = request.json
    user_db = get_user_db(data.get('uid', 'default'))
    name = data.get('name')
    if name and name != 'Избранное' and name in user_db['playlists']:
        del user_db['playlists'][name]
        save_all(all_data)
    return jsonify(user_db)


@app.route('/playlist/toggle', methods=['POST'])
def toggle_playlist_track():
    data = request.json
    user_db = get_user_db(data.get('uid', 'default'))
    pl_name, track_id = data.get('playlist'), data.get('trackId')
    if pl_name in user_db['playlists'] and track_id:
        if track_id in user_db['playlists'][pl_name]:
            user_db['playlists'][pl_name].remove(track_id)
        else:
            user_db['playlists'][pl_name].append(track_id)
        save_all(all_data)
    return jsonify(user_db)


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port)
