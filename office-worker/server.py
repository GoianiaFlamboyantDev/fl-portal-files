"""Single resident LibreOffice, bounded sequential queue and per-task watchdog."""
import concurrent.futures
import hashlib
import http.server
import json
import os
from pathlib import Path
import queue
import re
import shutil
import signal
import socket
import socketserver
import subprocess
import threading
import time

ROOT = Path('/exchange')
SOCKET = str(ROOT / 'worker.sock')
LIMIT = int(os.environ.get('OFFICE_MAX_INPUT_BYTES', '67108864'))
QUEUE_WAIT = int(os.environ.get('OFFICE_QUEUE_TIMEOUT_SECONDS', '60'))
MAX_TIME = int(os.environ.get('OFFICE_TIMEOUT_MAX_SECONDS', '180'))
TASKS = queue.Queue(maxsize=int(os.environ.get('OFFICE_QUEUE_CAPACITY', '5')))
UUID = re.compile(r'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
STOP = threading.Event()
LOCK = threading.RLock()
OFFICE = None
ACTIVE = None
COMPLETED = 0
RESTARTS = 0


def hash_file(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(262144), b''):
            digest.update(chunk)
    return digest.hexdigest()


def kill(process):
    if process and process.poll() is None:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait(timeout=10)


def start_office():
    global OFFICE, RESTARTS
    with LOCK:
        if OFFICE and OFFICE.poll() is None:
            return
        if OFFICE:
            RESTARTS += 1
        profile = Path(os.environ.get('HOME', '/var/lib/libreoffice')) / 'profile'
        shutil.rmtree(profile, ignore_errors=True)
        OFFICE = subprocess.Popen([
            'libreoffice', '-env:UserInstallation=' + profile.as_uri(),
            '--headless', '--nologo', '--nodefault', '--nofirststartwizard', '--norestore',
            '--accept=socket,host=127.0.0.1,port=2002;urp;StarOffice.ServiceManager'
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            if OFFICE.poll() is not None:
                raise RuntimeError('office_start_failed')
            try:
                with socket.create_connection(('127.0.0.1', 2002), timeout=0.3):
                    return
            except OSError:
                time.sleep(0.2)
        kill(OFFICE)
        raise RuntimeError('office_start_timeout')


def execute():
    global ACTIVE, COMPLETED
    while not STOP.is_set():
        try:
            item = TASKS.get(timeout=0.5)
        except queue.Empty:
            continue
        future, payload, submitted = item
        process = None
        output = ROOT / payload['id'] / 'output'
        try:
            if not future.set_running_or_notify_cancel():
                continue
            if time.monotonic() - submitted > QUEUE_WAIT:
                raise RuntimeError('office_queue_timeout')
            ACTIVE = payload['id']
            start_office()
            started = time.monotonic()
            started_at = time.time()
            process = subprocess.Popen(['python3', '/opt/office-worker/convert.py'],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                start_new_session=True)
            raw, _ = process.communicate(json.dumps(payload).encode(), timeout=payload['timeout'])
            if process.returncode or len(raw) > 65536:
                raise RuntimeError('office_conversion_failed')
            result = json.loads(raw)
            if not result.get('ok'):
                expected = {'office_preservation_failed', 'office_formula_preservation_failed', 'office_encryption_not_supported', 'office_password_too_long', 'office_unsupported_embedded_content', 'office_too_many_cells', 'office_too_many_pages', 'office_original_already_protected', 'office_output_too_large'}
                if result.get('code') not in expected:
                    raise RuntimeError(result.get('code', 'office_conversion_failed'))
                future.set_result(result)
                continue
            result['duration_ms'] = round((time.monotonic() - started) * 1000)
            result['started_at'] = started_at
            result['finished_at'] = time.time()
            COMPLETED += 1
            future.set_result(result)
        except Exception as error:
            kill(process)
            # A failed UNO task may leave the resident office blocked. Recover once for the next task.
            kill(OFFICE)
            output.unlink(missing_ok=True)
            code = 'office_timeout' if isinstance(error, subprocess.TimeoutExpired) else str(error)
            if not re.fullmatch('[a-z_]{1,80}', code):
                code = 'office_conversion_failed'
            if not future.done():
                future.set_result({'ok': False, 'code': code})
        finally:
            payload.pop('password', None)
            shutil.rmtree(ROOT / payload['id'] / 'scratch', ignore_errors=True)
            ACTIVE = None
            TASKS.task_done()


def maintenance():
    retention = max(900, QUEUE_WAIT + MAX_TIME + 120)
    while not STOP.wait(5):
        if ACTIVE is None:
            try:
                start_office()
            except Exception:
                pass
        for folder in ROOT.iterdir():
            try:
                if UUID.fullmatch(folder.name) and not folder.is_symlink() and folder.name != ACTIVE and time.time() - folder.stat().st_mtime > retention:
                    shutil.rmtree(folder, ignore_errors=True)
            except OSError:
                pass


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def reply(self, status, value):
        data = json.dumps(value).encode()
        try:
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except (OSError, TimeoutError):
            pass

    def do_GET(self):
        if self.path != '/health':
            return self.reply(404, {'ok': False})
        memory = Path('/sys/fs/cgroup/memory.current')
        self.reply(200 if OFFICE and OFFICE.poll() is None else 503, {
            'ok': bool(OFFICE and OFFICE.poll() is None), 'active': ACTIVE is not None,
            'queued': TASKS.qsize(), 'completed': COMPLETED, 'restarts': RESTARTS,
            'office_pid': OFFICE.pid if OFFICE else None,
            'memory_bytes': int(memory.read_text()) if memory.exists() else None
        })

    def do_POST(self):
        if self.path != '/convert':
            return self.reply(404, {'ok': False})
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if size < 1 or size > 4096:
                raise ValueError()
            payload = json.loads(self.rfile.read(size))
            required = {'id', 'ext', 'password', 'timeout', 'sha256', 'validate'}
            if not required <= set(payload) or set(payload) - required - {'validateVisual', 'level', 'sourceFormat'}:
                raise ValueError()
            if not UUID.fullmatch(payload['id']) or payload['ext'] not in {'doc', 'xls', 'ppt'}:
                raise ValueError()
            payload.setdefault('level', 3)
            payload.setdefault('sourceFormat', 'ole')
            if type(payload['level']) is not int or payload['level'] not in {2, 3, 4}:
                raise ValueError()
            if payload['sourceFormat'] not in {'ole', 'html'} or (payload['sourceFormat'] == 'html' and payload['ext'] != 'xls'):
                raise ValueError()
            if payload['level'] == 2 and payload['sourceFormat'] != 'html':
                raise ValueError()
            payload.setdefault('validateVisual', True)
            if type(payload['validate']) is not bool or type(payload['validateVisual']) is not bool:
                raise ValueError()
            if not isinstance(payload['password'], str) or not (1 if payload['level'] >= 3 else 0) <= len(payload['password'].encode()) <= 255:
                raise ValueError()
            if type(payload['timeout']) is not int or not 1 <= payload['timeout'] <= MAX_TIME:
                raise ValueError()
            folder = ROOT / payload['id']
            source = folder / 'input'
            if folder.is_symlink() or source.is_symlink() or not source.is_file() or source.stat().st_size > LIMIT:
                raise ValueError()
            if hash_file(source) != payload['sha256']:
                raise ValueError()
        except Exception:
            return self.reply(400, {'ok': False, 'code': 'office_invalid_request'})
        future = concurrent.futures.Future()
        try:
            TASKS.put_nowait((future, payload, time.monotonic()))
        except queue.Full:
            return self.reply(429, {'ok': False, 'code': 'office_queue_full'})
        try:
            result = future.result(timeout=QUEUE_WAIT + payload['timeout'] + 25)
            self.reply(200 if result.get('ok') else 422, result)
        except concurrent.futures.TimeoutError:
            future.cancel()
            self.reply(504, {'ok': False, 'code': 'office_queue_timeout'})


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    request_queue_size = 16


if __name__ == '__main__':
    os.umask(0o077)
    ROOT.mkdir(exist_ok=True)
    Path(SOCKET).unlink(missing_ok=True)
    start_office()
    threading.Thread(target=execute, daemon=True).start()
    threading.Thread(target=maintenance, daemon=True).start()
    server = Server(SOCKET, Handler)
    def stop(*args):
        STOP.set()
        kill(OFFICE)
        os._exit(0)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    server.serve_forever(poll_interval=0.5)
