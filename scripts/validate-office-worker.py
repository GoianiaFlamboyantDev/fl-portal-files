"""Host-side integration/acceptance tests, using the production worker socket."""
from pathlib import Path
import concurrent.futures
import hashlib
import http.client
import json
import os
import shutil
import socket
import subprocess
import threading
import time
import uuid

CONTAINER = os.environ.get('FILES_OFFICE_CONTAINER', 'fl-portal-files-office-worker')
info = json.loads(subprocess.check_output(['docker', 'inspect', CONTAINER]))[0]
root = Path(next(m['Source'] for m in info['Mounts'] if m['Destination'] == '/exchange'))
socket_path = str(root / 'worker.sock')

def request(method, route, body=None, timeout=250):
    connection = http.client.HTTPConnection('localhost', timeout=timeout)
    connection.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    connection.sock.settimeout(timeout)
    connection.sock.connect(socket_path)
    data = json.dumps(body).encode() if body else None
    connection.request(method, route, data, {'Content-Type': 'application/json'} if body else {})
    response = connection.getresponse()
    raw = response.read()
    connection.close()
    return response.status, json.loads(raw)

def convert(source, ext='doc', validate=True, timeout=45, keep=False):
    job = str(uuid.uuid4())
    folder = root / job
    folder.mkdir(mode=0o700)
    os.chown(folder, 1000, 1000)
    shutil.copyfile(source, folder / 'input')
    os.chown(folder / 'input', 1000, 1000)
    (folder / 'input').chmod(0o600)
    try:
        started = time.monotonic()
        status, result = request('POST', '/convert', {'id': job, 'ext': ext, 'password': 'Office-Test123!', 'timeout': timeout, 'validate': validate, 'sha256': hashlib.sha256((folder / 'input').read_bytes()).hexdigest()})
        result['http_status'] = status
        result['elapsed_seconds'] = round(time.monotonic() - started, 3)
        if result.get('ok'):
            assert hashlib.sha256((folder / 'output').read_bytes()).hexdigest() == result['sha256']
            if keep:
                shutil.copyfile(folder / 'output', '/tmp/libreoffice-generated.' + ext)
        return result
    finally:
        shutil.rmtree(folder, ignore_errors=True)

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--count', type=int, default=50)
    parser.add_argument('--parallel', type=int, default=5)
    parser.add_argument('--ext', choices=['doc', 'xls', 'ppt'], default='doc')
    parser.add_argument('--report', default='/tmp/office-worker-acceptance.json')
    parser.add_argument('--expected-memory-mib', type=int, default=350)
    parser.add_argument('--expected-memswap-mib', type=int, default=1024)
    parser.add_argument('--expected-cpus', type=float, default=0.5)
    arguments = parser.parse_args()
    assert arguments.count > 0 and arguments.parallel > 0
    status, initial = request('GET', '/health')
    assert status == 200
    info = json.loads(subprocess.check_output(['docker', 'inspect', CONTAINER]))[0]
    assert info['HostConfig']['Memory'] == arguments.expected_memory_mib * 1024 * 1024
    assert info['HostConfig']['MemorySwap'] == arguments.expected_memswap_mib * 1024 * 1024
    assert info['HostConfig']['NanoCpus'] == round(arguments.expected_cpus * 1000000000)
    cgroup_relative = next(line.split(':', 2)[2] for line in Path('/proc/' + str(info['State']['Pid']) + '/cgroup').read_text().splitlines() if line.startswith('0::'))
    cgroup = Path('/sys/fs/cgroup') / cgroup_relative.lstrip('/')
    peak_before = int((cgroup / 'memory.peak').read_text())
    events_before = (cgroup / 'memory.events').read_text()
    report = {'image': info['Image'], 'initial': initial, 'sequential': [], 'parallel': [], 'limits': {'memory_bytes': info['HostConfig']['Memory'], 'memory_swap_bytes': info['HostConfig']['MemorySwap'], 'cpus': info['HostConfig']['NanoCpus'] / 1000000000}}
    for index in range(arguments.count):
        result = convert(arguments.source, ext=arguments.ext, keep=index == 0)
        report['sequential'].append(result)
        Path(arguments.report).write_text(json.dumps(report, indent=4))
        print('sequential', index + 1, result, flush=True)
        assert result.get('ok'), result
    with concurrent.futures.ThreadPoolExecutor(max_workers=arguments.parallel) as executor:
        report['parallel'] = list(executor.map(lambda _: convert(arguments.source, ext=arguments.ext), range(arguments.parallel)))
    assert all(item.get('ok') for item in report['parallel']), report['parallel']
    ordered = sorted(report['parallel'], key=lambda item: item['started_at'])
    assert all(right['started_at'] >= left['finished_at'] for left, right in zip(ordered, ordered[1:]))
    status, final = request('GET', '/health')
    report['final'] = final
    report['memory_peak_bytes'] = int((cgroup / 'memory.peak').read_text())
    report['memory_peak_before_bytes'] = peak_before
    report['memory_events_before'] = events_before
    report['memory_events_after'] = (cgroup / 'memory.events').read_text()
    report['swap_current_bytes'] = int((cgroup / 'memory.swap.current').read_text())
    assert report['memory_peak_bytes'] <= info['HostConfig']['Memory']
    assert final['office_pid'] == initial['office_pid'] and final['restarts'] == initial['restarts']
    assert 'oom_kill 0' in report['memory_events_after']
    Path(arguments.report).write_text(json.dumps(report, indent=4))
    print('PASS: sequential, parallel, single resident PID, memory limits, no OOM', flush=True)
