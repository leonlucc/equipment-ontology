"""Equipment Ontology environment and verification commands."""
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
ENV = ROOT / '.venv'
PYTHON = ENV / 'bin/python'
DOM = ENV / 'frontend/node_modules/happy-dom/lib/index.js'
DEB = 'https://github.com/souffle-lang/souffle/releases/download/2.5/x86_64-ubuntu-2404-souffle-2.5-Linux.deb'
DIGEST = 'c7e9dd1349506bbb23c4dcf89e87396198006235f79b1cc516c0a2b67ac067bc'


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def run(*args, capture=False):
    result = subprocess.run(args, text=True, stdout=subprocess.PIPE if capture else None, check=True)
    return result.stdout.strip() if capture else None


def setup():
    require(sys.version_info >= (3, 9), '需要 Python 3.9+')
    if not PYTHON.exists():
        run(sys.executable, '-m', 'venv', ENV)
    run(PYTHON, '-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'requirements.txt')
    if not shutil.which('souffle'):
        require(platform.machine() == 'x86_64' and shutil.which('dpkg-deb'),
                '请按 references/validation.md 安装 64 位 Soufflé 2.5 后重试')
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / 'souffle.deb'
            run('curl', '-fsSL', DEB, '-o', package)
            require(hashlib.sha256(package.read_bytes()).hexdigest() == DIGEST, 'Soufflé 安装包校验失败')
            run('dpkg-deb', '-x', package, ENV / 'souffle')
            (ENV / 'bin/souffle').symlink_to('../souffle/usr/bin/souffle')
    node = run('node', '-p', 'process.versions.node', capture=True)
    require(tuple(map(int, node.split('.')[:2])) >= (20, 19), '请安装 Node.js 20.19+，推荐 22 或 24')
    if not DOM.exists():
        run('npm', 'install', '--prefix', ENV / 'frontend', '--ignore-scripts',
            '--no-audit', '--no-fund', 'happy-dom@21.0.4')


def check():
    require(PYTHON.exists() and DOM.exists(), '先运行 ./taskflow setup')
    version = run('souffle', '--version', capture=True)
    require(any(line.split()[:2] == ['Version:', '2.5'] for line in version.splitlines()) and 'Word size: 64 bits' in version,
            '需要 64 位 Soufflé 2.5，见 references/validation.md')
    run(PYTHON, '-m', 'unittest', 'discover', '-s', 'tests')
    for name in ('stepper-motor', 'hydraulic-hoist'):
        model = ROOT / 'assets/examples' / name
        run(PYTHON, 'scripts/validate.py', model, '--format', 'text')
        run(PYTHON, 'scripts/visualize.py', model)
    for name in ('routing', 'aggregate'):
        run('node', 'tests/' + name + '.cjs')
    run('node', 'tests/viewer_dom.mjs', DOM)
    print('基础检查通过。请另行完成任务专项验收。')


if __name__ == '__main__':
    os.chdir(ROOT)
    os.environ['PATH'] = str(ENV / 'bin') + os.pathsep + os.environ['PATH']
    {'setup': setup, 'check': check}[sys.argv[1]]()
