"""Time full validation of seeded StepperMotor containment trees."""
import argparse
import hashlib
from pathlib import Path
import platform
import random
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / 'assets/examples/stepper-motor'


def generate(model, seed, size):
    rng = random.Random(seed)
    shutil.copyfile(EXAMPLE / 'tbox.yaml', model / 'tbox.yaml')
    with (model / 'tbox.yaml').open('a', encoding='utf-8') as out:
        out.write('\nrelations:\n  RELATIONSHIP: {name: 关系}\n  CONTAINS: {}\n')
    template = (EXAMPLE / 'abox.pg').read_text(encoding='utf-8').strip()
    with (model / 'abox.pg').open('w', encoding='utf-8', newline='\n') as out:
        for i in range(1, size + 1):
            print(template.replace('motor_001', f'motor_{i:03d}'), file=out)
        for child in range(2, size + 1):
            parent = rng.randrange(1, child)
            print(f'R{child-1:03d}: motor_{parent:03d} -> motor_{child:03d} :CONTAINS', file=out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--sizes', type=int, nargs='+', default=[100, 1000])
    args = parser.parse_args()
    if min(args.sizes) < 1:
        parser.error('sizes must be positive')
    print(f'seed={args.seed} system={platform.platform()} Python={platform.python_version()}')
    if shutil.which('souffle'):
        subprocess.run(['souffle', '--version'], check=True)
    else:
        print('Soufflé unavailable', file=sys.stderr)

    failed = False
    for size in args.sizes:
        with tempfile.TemporaryDirectory() as directory:
            model = Path(directory)
            generate(model, args.seed, size)
            digest = hashlib.sha256()
            for name in ('tbox.yaml', 'abox.pg'):
                digest.update((model / name).read_bytes())
            cmd = [sys.executable, ROOT / 'scripts/validate.py', model, '--format', 'text']
            start = time.monotonic()
            result = subprocess.run(cmd, stdout=subprocess.PIPE, text=True)
            elapsed = time.monotonic() - start
            print(f'nodes={size} edges={size-1} seconds={elapsed:.4f} '
                  f'exit={result.returncode} sha256={digest.hexdigest()}')
            if result.returncode:
                print(result.stdout, file=sys.stderr)
                failed = True
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())
