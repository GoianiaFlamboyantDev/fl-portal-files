"""Regression checks for code-update using disposable local Git repositories."""
from pathlib import Path
import os
import shutil
import subprocess
import tempfile

SCRIPT = Path(__file__).resolve().parents[1] / 'web-server.sh'
if not SCRIPT.exists():
    SCRIPT = Path(__file__).with_name('web-server.sh')


def command(args, folder, env=None, success=True):
    result = subprocess.run(args, cwd=folder, env=env, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if success and result.returncode:
        raise AssertionError(result.stdout)
    return result


with tempfile.TemporaryDirectory(prefix='portal-files-git-test-') as directory:
    root = Path(directory)
    seed, remote, checkout = root / 'seed', root / 'remote.git', root / 'checkout'
    seed.mkdir()
    env = {**os.environ, 'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_CONFIG_NOSYSTEM': '1',
           'FILES_ENV_LOADED': '1', 'CODE_UPDATE_GITHUB_TOKEN': '',
           'CODE_UPDATE_REPOSITORY_URL': str(remote), 'CODE_UPDATE_DEFAULT_BRANCH': 'main',
           'CODE_UPDATE_ALLOW_DIRTY': 'false', 'CODE_UPDATE_RUN_CHECK': 'false'}
    command(['git', 'init', '-b', 'main'], seed, env)
    command(['git', 'config', 'user.name', 'Portal Files Test'], seed, env)
    command(['git', 'config', 'user.email', 'test@example.invalid'], seed, env)
    shutil.copyfile(SCRIPT, seed / 'web-server.sh')
    (seed / 'web-server.sh').chmod(0o755)
    (seed / '.gitignore').write_text('.env\n')
    (seed / 'README.md').write_text('Initial source\n')
    command(['git', 'add', '.'], seed, env)
    command(['git', 'commit', '-m', 'Initial fixture'], seed, env)
    command(['git', 'clone', '--bare', str(seed), str(remote)], root, env)
    command(['git', 'remote', 'add', 'origin', str(remote)], seed, env)
    command(['git', 'clone', str(remote), str(checkout)], root, env)
    private = checkout / '.env'
    private.write_text('Local test configuration\n')
    before = private.read_bytes()
    (seed / 'README.md').write_text('Updated source\n')
    command(['git', 'commit', '-am', 'Source update'], seed, env)
    command(['git', 'push', 'origin', 'main'], seed, env)
    command(['bash', 'web-server.sh', 'code-update'], checkout, env)
    assert (checkout / 'README.md').read_text() == 'Updated source\n'
    assert private.read_bytes() == before
    (checkout / 'README.md').write_text('Local uncommitted change\n')
    assert command(['bash', 'web-server.sh', 'code-update'], checkout, env, False).returncode
    assert (checkout / 'README.md').read_text() == 'Local uncommitted change\n'
    command(['git', 'checkout', '--', 'README.md'], checkout, env)
    (seed / '.env').write_text('Remote dummy configuration\n')
    command(['git', 'add', '-f', '.env'], seed, env)
    command(['git', 'commit', '-m', 'Forbidden private path fixture'], seed, env)
    command(['git', 'push', 'origin', 'main'], seed, env)
    assert command(['bash', 'web-server.sh', 'code-update'], checkout, env, False).returncode
    assert private.read_bytes() == before
    print('PASS: fast-forward update, private .env preserved, dirty tree blocked, remote .env blocked.')
