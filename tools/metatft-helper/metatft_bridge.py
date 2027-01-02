#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Local helper between MetaTFT's match history on this PC and the TFT simulator's web page.

MetaTFT (the Overwolf extension, or metatft.com in a Chromium browser) stores the recent matches in
an IndexedDB database called `metatft_history`. A web page cannot read that, so this small HTTP
server on 127.0.0.1 hands the recorded rounds to the simulator's MetaTFT import button.

  GET /health                      -> { ok, source, matches }
  GET /matches                     -> { matches: [ { id, datetime, set, placement, units, rounds, ... } ] }
  GET /match/<id>/rounds           -> { rounds: [ { index, code, name, own, opp, outcome, opponent, ... } ] }
  GET /match/<id>/round/<index>    -> { match, round, own, opp, players }  (raw MetaTFT pieces)

Only 127.0.0.1 is bound, nothing leaves this computer. Needs Python 3.9+ (pure standard library and the
pure-Python reader vendored in ./vendor).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'vendor'))
from ccl_chromium_reader.ccl_chromium_indexeddb import WrappedIndexDB  # noqa: E402


def _utf8_stdout() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8', errors='replace')
        except Exception:
            pass


# ------------------------------------------------------------------------------------------------
# Finding and reading MetaTFT's local database on any PC
# ------------------------------------------------------------------------------------------------
def candidate_indexeddb_dirs() -> list[Path]:
    """IndexedDB folders of Overwolf and Chromium browsers, for Windows and macOS users."""
    home = Path.home()
    local = Path(os.environ.get('LOCALAPPDATA') or (home / 'AppData' / 'Local'))
    roaming = Path(os.environ.get('APPDATA') or (home / 'AppData' / 'Roaming'))
    dirs: list[Path] = [
        local / 'Overwolf' / 'CefBrowserCache' / 'Default' / 'IndexedDB',
        roaming / 'Overwolf' / 'CefBrowserCache' / 'Default' / 'IndexedDB',
        home / 'Library' / 'Application Support' / 'Overwolf' / 'CefBrowserCache' / 'Default' / 'IndexedDB',
    ]
    roots = [
        local / 'Google' / 'Chrome' / 'User Data',
        local / 'Microsoft' / 'Edge' / 'User Data',
        local / 'BraveSoftware' / 'Brave-Browser' / 'User Data',
        local / 'Chromium' / 'User Data',
        home / 'Library' / 'Application Support' / 'Google' / 'Chrome',
        home / 'Library' / 'Application Support' / 'Microsoft Edge',
        home / 'Library' / 'Application Support' / 'BraveSoftware' / 'Brave-Browser',
    ]
    for root in roots:
        if not root.is_dir():
            continue
        dirs.append(root / 'Default' / 'IndexedDB')
        for profile in sorted(root.glob('Profile *')):
            dirs.append(profile / 'IndexedDB')
    return dirs


def candidate_stores() -> list[tuple[Path, Path]]:
    """LevelDB folders that may hold MetaTFT: any Overwolf extension, or the metatft.com web origin."""
    out: list[tuple[Path, Path]] = []
    for parent in candidate_indexeddb_dirs():
        if not parent.is_dir():
            continue
        try:
            entries = sorted(parent.iterdir())
        except OSError:
            continue
        for entry in entries:
            if not entry.is_dir() or not entry.name.endswith('.indexeddb.leveldb'):
                continue
            low = entry.name.lower()
            if not (low.startswith('overwolf-extension_') or 'metatft' in low):
                continue
            blob = entry.with_name(entry.name[: -len('.leveldb')] + '.blob')
            out.append((entry, blob))
    return out


def read_matches(scan: int = 120) -> tuple[Path, list[dict]]:
    """Reads the matches of the first store that holds `metatft_history`. Works on a copy, so a running app does not lock us out."""
    problems: list[str] = []
    for src, blob in candidate_stores():
        tmp = Path(tempfile.mkdtemp(prefix='metatft_'))
        try:
            dst = tmp / 'leveldb'
            shutil.copytree(src, dst)
            wrapped = WrappedIndexDB(str(dst), str(blob) if blob.exists() else None)
            try:
                db_ids = [d for d in wrapped.database_ids if d.name == 'metatft_history']
                if not db_ids:
                    continue
                db = wrapped[db_ids[0]]
                if 'matches' not in db:
                    continue
                recs: dict[str, dict] = {}
                for rec in db['matches'].iterate_records(live_only=True, bad_deserializer_data_handler=lambda k, d: None):
                    v = rec.value
                    if isinstance(v, dict) and v.get('match_id'):
                        recs.setdefault(v['match_id'], v)
                    if len(recs) >= scan:
                        break
                matches = sorted(recs.values(), key=lambda r: r.get('datetime') or 0, reverse=True)
                if matches:
                    return src, matches
            finally:
                wrapped.close()
        except Exception as exc:  # a locked or half-written store: try the next one
            problems.append(f'{src.name}: {exc}')
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    detail = ('; ' + problems[0]) if problems else ''
    raise RuntimeError(
        'No MetaTFT match history found on this computer. Install MetaTFT (Overwolf extension, or metatft.com '
        'in a Chromium browser) and play a match first.' + detail
    )


# ------------------------------------------------------------------------------------------------
# Trimming records to what the simulator needs
# ------------------------------------------------------------------------------------------------
def fmt_dt(ms) -> str:
    try:
        return time.strftime('%Y-%m-%d %H:%M', time.localtime((ms or 0) / 1000))
    except Exception:
        return ''


def parse_int(v, default: int = 0) -> int:
    try:
        return int(float(v))
    except Exception:
        return default


def placement_of(match: dict):
    lp = (match.get('end_game') or {}).get('localPlayer') or {}
    return parse_int(lp.get('ffaStanding'), 0) or None


def round_info(stage: dict) -> dict:
    rt = (stage.get('match_info') or {}).get('round_type') or stage.get('pending_ending_round_type') or {}
    txt = str(rt.get('stage') or '')
    m = re.match(r'(\d+)\s*[-–]\s*(\d+)', txt)
    st, rd = (int(m.group(1)), int(m.group(2))) if m else (1, 1)
    return {
        'code': txt or f'{st}-{rd}',
        'stage': max(1, min(8, st)),
        'round': max(1, min(7, rd)),
        'name': str(rt.get('name') or ''),
        'type': str(rt.get('type') or ''),
    }


def own_outcome(match: dict, stage: dict) -> str:
    outs = (stage.get('match_info') or {}).get('round_outcome') or {}
    me = match.get('summoner_name') or ''
    if isinstance(outs, dict):
        for k, v in outs.items():
            if k == me and isinstance(v, dict):
                return str(v.get('outcome') or '')
    return ''


def opponent_name(match: dict, stage: dict) -> str:
    outs = (stage.get('match_info') or {}).get('round_outcome') or {}
    me = match.get('summoner_name') or ''
    if isinstance(outs, dict):
        for k in outs:
            if k != me:
                return str(k)
    return ''


def piece_count(pieces) -> int:
    if not isinstance(pieces, dict):
        return 0
    return sum(1 for p in pieces.values() if isinstance(p, dict) and p.get('name'))


def last_board_units(match: dict) -> list[str]:
    for stage in reversed(match.get('stage_data') or []):
        if not isinstance(stage, dict):
            continue
        pieces = (stage.get('board') or {}).get('board_pieces') or {}
        if pieces:
            return [str(p.get('name')) for p in pieces.values() if isinstance(p, dict) and p.get('name')]
    return []


def match_summary(match: dict) -> dict:
    return {
        'id': str(match.get('match_id') or ''),
        'datetime': match.get('datetime') or 0,
        'set': str(match.get('set') or ''),
        'placement': placement_of(match),
        'summoner': str(match.get('summoner_name') or ''),
        'tagline': str(match.get('tagline') or ''),
        'queue': match.get('queue_id'),
        'rounds': len(match.get('stage_data') or []),
        'units': last_board_units(match),
    }


def rounds_summary(match: dict) -> list[dict]:
    out: list[dict] = []
    for i, stage in enumerate(match.get('stage_data') or []):
        if not isinstance(stage, dict):
            continue
        info = round_info(stage)
        board = stage.get('board') or {}
        out.append({
            'index': i,
            **info,
            'own': piece_count(board.get('board_pieces')),
            'opp': piece_count(board.get('opponent_board_pieces')),
            'outcome': own_outcome(match, stage),
            'opponent': opponent_name(match, stage),
        })
    return out


def players_of(match: dict, idx: int) -> list[dict]:
    bp = match.get('board_players') or []
    if idx >= len(bp) or not isinstance(bp[idx], dict):
        return []
    out: list[dict] = []
    for i, p in enumerate(bp[idx].get('board') or []):
        if not isinstance(p, dict):
            continue
        pieces = {}
        for q in p.get('board') or []:
            if isinstance(q, dict) and q.get('cell'):
                pieces[str(q['cell'])] = q
        out.append({
            'index': i,
            'summoner': str(p.get('summoner') or ''),
            'tagline': str(p.get('tag_line') or ''),
            'pieces': pieces,
        })
    return out


def round_detail(match: dict, idx: int) -> dict:
    stages = match.get('stage_data') or []
    if idx < 0 or idx >= len(stages) or not isinstance(stages[idx], dict):
        raise KeyError('round not found')
    stage = stages[idx]
    board = stage.get('board') or {}
    me = stage.get('me') or {}
    return {
        'match': {
            'id': str(match.get('match_id') or ''),
            'datetime': match.get('datetime') or 0,
            'set': str(match.get('set') or ''),
            'placement': placement_of(match),
            'summoner': str(match.get('summoner_name') or ''),
            'tagline': str(match.get('tagline') or ''),
        },
        'round': round_info(stage),
        'outcome': own_outcome(match, stage),
        'opponent': opponent_name(match, stage),
        'own': {
            'pieces': board.get('board_pieces') or {},
            'level': (me.get('xp') or {}).get('level'),
            'health': me.get('health'),
            'gold': me.get('gold'),
        },
        'opp': {
            'pieces': board.get('opponent_board_pieces') or {},
            'name': opponent_name(match, stage),
        },
        'players': players_of(match, idx),
    }



# ------------------------------------------------------------------------------------------------
# Store with a small cache
# ------------------------------------------------------------------------------------------------
class Store:
    def __init__(self, scan: int = 60, ttl: float = 600.0):
        self.scan = scan
        self.ttl = ttl
        self.lock = threading.Lock()
        self.loaded = 0.0
        self.source = ''
        self.matches: list[dict] = []
        self.error = ''
        self.loading = False

    def peek(self) -> dict:
        return {'ready': bool(self.matches), 'loading': self.loading, 'matches': len(self.matches),
                'source': self.source, 'error': self.error or None}

    def get(self, force: bool = False) -> list[dict]:
        with self.lock:
            if not force and self.matches and time.time() - self.loaded < self.ttl:
                return self.matches
            self.loading = True
            try:
                src, matches = read_matches(self.scan)
                self.source = str(src)
                self.matches = matches
                self.error = ''
            except Exception as exc:
                if not self.matches:
                    self.error = str(exc)
            finally:
                self.loading = False
            self.loaded = time.time()
            return self.matches

    def find(self, match_id: str) -> dict | None:
        for m in self.get():
            if str(m.get('match_id')) == match_id:
                return m
        return None



# ------------------------------------------------------------------------------------------------
# HTTP server
# ------------------------------------------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    store: Store
    server_version = 'MetaTFTBridge/1.0'

    def log_message(self, fmt, *args):
        print(f'[{time.strftime("%H:%M:%S")}] {fmt % args}', flush=True)

    def _cors(self) -> None:
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')

    def _json(self, obj, status: int = 200) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self._cors()
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path.rstrip('/') or '/'
        query = parse_qs(parsed.query)
        try:
            if path == '/health':
                return self._json({'ok': True, **self.store.peek()})
            if path == '/matches':
                ms = self.store.get(force='refresh' in query)
                if not ms and self.store.error:
                    return self._json({'error': self.store.error, 'matches': []}, 500)
                return self._json({'matches': [match_summary(m) for m in ms], 'source': self.store.source})
            m = re.match(r'^/match/([^/]+)/rounds$', path)
            if m:
                match = self.store.find(m.group(1))
                if not match:
                    return self._json({'error': 'match not found'}, 404)
                return self._json({'rounds': rounds_summary(match)})
            m = re.match(r'^/match/([^/]+)/round/(\d+)$', path)
            if m:
                match = self.store.find(m.group(1))
                if not match:
                    return self._json({'error': 'match not found'}, 404)
                return self._json(round_detail(match, int(m.group(2))))
            return self._json({'error': 'not found'}, 404)
        except Exception as exc:
            return self._json({'error': str(exc)}, 500)


def main() -> int:
    _utf8_stdout()
    ap = argparse.ArgumentParser(description='Local helper: lets the simulator import rounds from MetaTFT match history.')
    ap.add_argument('--port', type=int, default=8765, help='port to listen on (default 8765, bound to 127.0.0.1 only)')
    ap.add_argument('--scan', type=int, default=60, help='how many recent matches to read (default 60; more is slower)')
    args = ap.parse_args()

    print('MetaTFT import helper starting...', flush=True)
    store = Store(args.scan)
    Handler.store = store
    httpd = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    httpd.daemon_threads = True

    def warm() -> None:
        t0 = time.time()
        ms = store.get()
        if ms:
            print(f'Found {len(ms)} matches ({time.time() - t0:.1f} s), source: {store.source}', flush=True)
        else:
            print(f'Warning: {store.error or "no MetaTFT matches could be read"}', flush=True)

    threading.Thread(target=warm, daemon=True).start()
    print(f'Listening on http://127.0.0.1:{args.port}  (keep this window open; press "Load MetaTFT matches" in the simulator. Ctrl+C to stop.)', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.', flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
