"""Regenerate individual replay packets from the 60 Hz recordings (requires NumPy)."""
import gzip
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).parent


def compress_poses(poses):
    # Inverse of unpack in runs.js. All arithmetic wraps in the original int16.
    data = poses.copy()
    for body in range(28, 7, -1):
        parent = 7 if body < 13 else 24 if body == 28 else body - 5
        data[:, body] -= data[:, parent]
    for _ in range(2):
        data[1:] -= data[:-1].copy()
    d = data.transpose(2, 1, 0).ravel()
    codes = ((d << 1) ^ (d >> 15)).astype('uint16')
    planes = [(codes >> shift) & 15 for shift in (0, 4, 8, 12)]
    return b''.join((p[::2] | p[1::2] << 4).astype('u1').tobytes() for p in planes)


def build():
    out = ROOT / 'throws'
    out.mkdir(exist_ok=True)
    for obj in json.loads((ROOT / 'catalog.json').read_text()):
        name = obj['id']
        data = np.fromfile(ROOT / 'runs' / (name + '.bin'), dtype='<i2').reshape(-1, 30, 7)
        ends = np.cumsum([t['frames'] for t in obj['takes']])
        assert ends[-1] == len(data)
        takes = np.split(data, ends[:-1])
        for i, take in enumerate(takes):
            # The other four charts and flight paths only need object XYZ.
            xyz = np.concatenate([t[:, -1, :3] for j, t in enumerate(takes) if j != i])
            xyz[1:] -= xyz[:-1].copy()
            packet = compress_poses(take) + xyz.T.astype('<i2').tobytes()
            (out / f'{name}-{i}.mct').write_bytes(gzip.compress(packet, mtime=0))


if __name__ == '__main__':
    build()
