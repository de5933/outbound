"""Renders the panoramas in images/ of what the sky looks like from inside various galaxies.

    pip install numpy pillow
    python tools/render-galaxies.py                 # all of them
    python tools/render-galaxies.py ring irregular  # just these

Each galaxy is a 3D model of glowing stars and absorbing dust, with the viewer placed inside it. Every pixel
follows one line of sight, adding up light and dimming it by the dust in front. The images are 360 degrees
wide, so the left and right edges join up, and fade to black at the top and bottom. Lengths are in units of
the size of the galaxy's disk. (milky-way.jpg is not made here: it's a photo.)
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'images')
WIDTH = 3840          # of the finished image
RENDER_WIDTH = 1280   # of the traced glow and dust; stars are added at full size
STEPS = 150
STRIP = 16            # rows traced at a time; small enough to stay in the CPU's cache
FAR = 14.0

OLD = np.array([1.0, 0.74, 0.46], np.float32)     # old stars: gold
MID = np.array([1.0, 0.88, 0.72], np.float32)
YOUNG = np.array([0.52, 0.70, 1.0], np.float32)   # young stars: blue
PINK = np.array([1.0, 0.30, 0.42], np.float32)    # glowing hydrogen
DUST = np.array([0.62, 1.0, 1.55], np.float32)    # dust blocks blue light most, so what shines through turns red

# pos: viewer (x, y, height above the plane). half: degrees shown above and below the middle.
GALAXIES = {
    # Spirals, from within the disk
    'grand-spiral': dict(pos=(1.9, 0, 0.02), half=48, disk=1.0, arms=2, pitch=0.30, arm_light=4.0, bulge=(1.6, 0.16, 0.8, OLD), dust=34, pink=5, seed=1),
    'barred-spiral': dict(pos=(1.7, 0, -0.03), half=48, disk=0.8, arms=2, pitch=0.22, arm_light=2.4, bulge=(1.5, 0.15, 0.8, OLD), bar=(3.0, 0.75, 0.17, 0.9), dust=30, pink=2, seed=2),
    'flocculent-spiral': dict(pos=(1.5, 0, 0.04), half=48, disk=1.0, arms=5, pitch=0.42, arm_light=2.6, patchy=1.5, bulge=(0.5, 0.10, 0.8, MID), dust=24, pink=6, seed=3),
    'ring': dict(pos=(1.15, 0, 0.10), half=60, disk=0.03, ring=(2.0, 0.20, 5.0), bulge=(5.0, 0.20, 0.95, OLD), dust=2.5, pink=3, seed=4),
    # Lenticulars: a disk with no arms and little gas. One view from low in the disk, one from well above it
    'lenticular-low': dict(pos=(1.8, 0, 0.12), half=62, disk=1.1, smooth=True, disk_h=0.09, disk_color=OLD, bulge=(4.0, 0.36, 0.7, OLD), dust_ring=(1.0, 0.16, 26), seed=5),
    'lenticular-high': dict(pos=(1.25, 0, 0.85), half=90, disk=2.2, smooth=True, disk_h=0.07, disk_color=MID, bulge=(4.0, 0.30, 0.7, OLD), dust_ring=(0.75, 0.10, 14), expose=99, seed=6),
    # Ellipticals: no disk, just a flattened swarm of old stars. From its midplane, part way up, and over the pole
    'elliptical-midplane': dict(pos=(1.5, 0, 0), half=90, ell=(1.0, 0.24, 0.36, OLD), clusters=260, expose=99.6, seed=7),
    'elliptical-elevated': dict(pos=(1.0, 0, 0.62), half=90, ell=(1.0, 0.26, 0.45, MID), clusters=320, expose=99.6, seed=8),
    'elliptical-pole': dict(pos=(0.02, 0, 1.15), half=90, ell=(1.0, 0.30, 0.55, np.array([1.0, 0.66, 0.42], np.float32)), clusters=420, expose=99.6, seed=9),
    # An elliptical that swallowed a spiral, whose dust still crosses it
    'elliptical-dusty': dict(pos=(1.35, 0, 0.16), half=90, ell=(1.0, 0.34, 0.8, MID), dust_ring=(0.55, 0.20, 34), ring=(0.55, 0.16, 0.8), pink=1.5, clusters=200, expose=99.6, seed=10),
    # Small and shapeless
    'irregular': dict(pos=(0.75, 0.2, 0.05), half=75, irregular=True, dust=9, pink=2.2, seed=11),
}


def make_noise(rng, n=128, slope=3.3):
    """A repeating n^3 block of cloudy noise: mean 0, deviation 1."""
    k = np.fft.fftfreq(n)
    kr = np.fft.rfftfreq(n)
    r = np.sqrt(k[:, None, None] ** 2 + k[None, :, None] ** 2 + kr[None, None, :] ** 2)
    r[0, 0, 0] = 1
    f = np.fft.rfftn(rng.standard_normal((n, n, n))) * r ** (-slope / 2)
    f[0, 0, 0] = 0
    v = np.fft.irfftn(f, s=(n, n, n))
    return (v / v.std()).astype(np.float32)


@lru_cache(maxsize=2)
def noise_for(name):
    return make_noise(np.random.default_rng(GALAXIES[name]['seed']))


def render_height(g):
    return round(RENDER_WIDTH * g['half'] / 180)


def sample(noise, x, y, z, scale):
    """Noise at these points, smoothly interpolated; the block repeats every `scale` units."""
    n = noise.shape[0]
    out = np.zeros(x.shape, np.float32)
    p = [np.asarray(c * (n / scale), np.float32) for c in (x, y, z)]
    i = [np.floor(c).astype(np.int32) for c in p]
    f = [c - j for c, j in zip(p, i)]
    lo = [j & (n - 1) for j in i]
    hi = [(j + 1) & (n - 1) for j in i]
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (f[0] if a else 1 - f[0]) * (f[1] if b else 1 - f[1]) * (f[2] if c else 1 - f[2])
                out += w * noise[(hi if a else lo)[0], (hi if b else lo)[1], (hi if c else lo)[2]]
    return out


def model(g, noise, x, y, z):
    """Light given off (one array per color) and dust, at these points."""
    R = np.sqrt(x * x + y * y) + 1e-4
    light = np.zeros((3,) + x.shape, np.float32)
    dust = np.zeros(x.shape, np.float32)

    def add(amount, color):
        for c in range(3):
            light[c] += amount * color[c]

    if 'bulge' in g:
        power, size, flat, color = g['bulge']
        m2 = (R * R + (z / flat) ** 2) / size ** 2
        add(power * 6 * (1 + m2) ** -1.9, color)
    if 'ell' in g:
        power, size, flat, color = g['ell']
        m2 = (R * R + (z / flat) ** 2) / size ** 2
        add(power * 6 * (1 + m2) ** -1.6, color)
    if 'bar' in g:
        power, length, thick, angle = g['bar']
        bx = x * np.cos(angle) + y * np.sin(angle)
        by = y * np.cos(angle) - x * np.sin(angle)
        add(power * 2 * np.exp(-(bx / length) ** 4 - (by / thick) ** 2 - (z / (thick * 0.8)) ** 2), OLD)

    # Everything below is close to the plane, so skip the empty space
    near = np.abs(z) < (1.6 if g.get('irregular') else 0.7)
    near &= R < 6
    if not near.any() or 'ell' in g and 'dust_ring' not in g:
        return light, dust
    nx, ny, nz, nR = x[near], y[near], z[near], R[near]
    clouds = sample(noise, nx, ny, nz * 1.6, 2.3)
    fine = sample(noise, ny + 0.7, nz * 1.3 + 0.2, nx, 0.61)
    wisps = np.exp(np.clip(1.15 * clouds + 0.75 * fine - 0.9, -6, 2.6))
    knots = np.clip(sample(noise, nz + 0.4, nx, ny, 1.1) + 0.5 * fine - 1.7, 0, 2)
    glow = np.zeros((3, nx.size), np.float32)
    nd = np.zeros(nx.size, np.float32)

    def put(amount, color):
        for c in range(3):
            glow[c] += amount * color[c]

    if g.get('irregular'):
        lump = np.exp(0.6 * clouds + 0.45 * fine)
        body = np.exp(-np.sqrt((nx * 0.8) ** 2 + (ny * 1.2) ** 2 + (nz * 4.5) ** 2) / 0.45)
        put(1.5 * body * lump, YOUNG * 0.75 + MID * 0.25)
        off = np.exp(-(((nx + 0.25) / 0.5) ** 2 + ((ny + 0.12) / 0.16) ** 2 + (nz / 0.11) ** 2))
        put(2.2 * off, MID)
        put(g['pink'] * body * knots ** 2 * 1.6, PINK)
        nd += g['dust'] * body * wisps * 0.8
    if 'disk' in g:
        h = g.get('disk_h', 0.11)
        base = g['disk'] * np.exp(-nR / 1.0)
        layer = np.exp(-np.abs(nz) / h)
        if g.get('smooth'):
            put(4 * base * layer, g['disk_color'])
        else:
            put(2.2 * base * layer * (1 + 0.25 * np.clip(clouds, -2, 2)), MID)
        if 'arms' in g:
            theta = np.arctan2(ny, nx)
            phase = g['arms'] * (theta - np.log(nR) / np.tan(g['pitch'])) + g.get('patchy', 0.45) * clouds
            arm = (0.5 + 0.5 * np.cos(phase)) ** 2.5
            lane = (0.5 + 0.5 * np.cos(phase + 0.9)) ** 2
            thin = np.exp(-(nz / 0.065) ** 2)
            gas = np.exp(-nR / 1.3) * np.clip(nR / 0.35, 0, 1) ** 2
            put(g['arm_light'] * 1.6 * gas * arm * thin * np.exp(0.5 * fine), YOUNG)
            put(g['pink'] * 2.2 * gas * arm * thin * knots, PINK)
            # Finer, starker clouds than the glow has, for dark rifts along the band
            rift = sample(noise, nx + 0.3, ny, nz * 1.8, 1.3) + 0.6 * sample(noise, nz * 1.4, nx, ny + 0.5, 0.37)
            nd += g['dust'] * gas * (0.3 + lane) * np.exp(-np.abs(nz) / 0.042) * np.exp(np.clip(1.7 * rift - 2.2, -7, 1.6))
    if 'ring' in g:
        radius, width, power = g['ring']
        ring = np.exp(-((nR - radius) / width) ** 2) * np.exp(-(nz / 0.07) ** 2)
        put(power * ring * np.exp(0.7 * clouds + 0.4 * fine), YOUNG)
        put(g['pink'] * ring * knots, PINK)
        nd += g.get('dust', 0) * ring * wisps
    if 'dust_ring' in g:
        radius, width, power = g['dust_ring']
        nd += power * np.exp(-((nR - radius) / width) ** 2) * np.exp(-np.abs(nz) / 0.028) * wisps

    for c in range(3):
        light[c][near] += glow[c]
    dust[near] = nd
    return light, dust


def trace(name, first):
    """Follow the lines of sight for one strip of rows, starting at `first`."""
    g = GALAXIES[name]
    noise = noise_for(name)
    w, h = RENDER_WIDTH, render_height(g)
    lon = (np.arange(w) + 0.5) / w * 2 * np.pi - np.pi
    lat = (0.5 - (np.arange(first, min(h, first + STRIP)) + 0.5) / h) * 2 * np.radians(g['half'])
    lon, lat = [a.astype(np.float32) for a in np.meshgrid(lon, lat)]

    # Face the core, with the galaxy's plane as level as it can be
    pos = np.array(g['pos'], float)
    ahead = -pos / np.linalg.norm(pos)
    side = np.cross(ahead, [0, 0, 1])
    side /= np.linalg.norm(side)
    up = np.cross(side, ahead)
    a, b, c = np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)
    d = [(a * ahead[i] + b * side[i] + c * up[i]).astype(np.float32) for i in range(3)]

    total = np.zeros((3,) + lat.shape, np.float32)
    depth = np.zeros(lat.shape, np.float32)
    edges = np.geomspace(0.03, FAR, STEPS + 1).tolist()  # plain floats keep the arrays in single precision
    for s0, s1 in zip(edges[:-1], edges[1:]):
        s, ds = (s0 + s1) / 2, s1 - s0
        light, dust = model(g, noise, *[float(pos[i]) + d[i] * s for i in range(3)])
        half = dust * ds / 2
        for k in range(3):
            total[k] += light[k] * ds * np.exp(-(depth + half) * DUST[k])
        depth += 2 * half
    return total


def add_stars(img, g, rng):
    """Turn some of the glow into single stars: more where it's brighter, a few everywhere."""
    h, w, _ = img.shape
    lum = img.mean(axis=2)
    grain = rng.standard_normal((h, w, 1)).astype(np.float32)
    img *= np.clip(1 + 0.22 * grain, 0.3, 2)

    chance = 0.003 + 0.035 * np.clip(lum, 0, 1) ** 0.8
    ys, xs = np.nonzero(rng.random((h, w)) < chance)
    power = np.clip(0.10 * rng.pareto(1.5, ys.size) + 0.08, 0, 2.2) * (0.5 + lum[ys, xs])
    warm = rng.random((ys.size, 1))
    color = np.where(warm < 0.5, MID, np.where(warm < 0.8, YOUNG * 0.6 + 0.4, OLD))
    np.add.at(img, (ys, xs), (color * power[:, None]).astype(np.float32))
    big = power > 0.45  # the brightest spill onto their neighbors
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (0, 0)):
        np.add.at(img, (np.clip(ys[big] + dy, 0, h - 1), (xs[big] + dx) % w), (color[big] * power[big, None] * 0.6).astype(np.float32))

    # Globular clusters: fuzzy balls of old stars, gathered around the core
    for _ in range(g.get('clusters', 0)):
        cx = int(w / 2 + rng.normal(0, w * 0.17)) % w
        cy = int(h / 2 + rng.normal(0, h * 0.17))
        size = rng.uniform(0.8, 2.6) * w / 1600
        r = round(w / 140)
        if not r < cy < h - r:
            continue
        yy, xx = np.mgrid[-r:r + 1, -r:r + 1]
        blob = rng.uniform(0.15, 0.7) * (1 + (xx ** 2 + yy ** 2) / size ** 2) ** -1.8
        img[cy + yy, (cx + xx) % w] += (blob[..., None] * MID).astype(np.float32)
    return img


def finish(name, total):
    """Expose the traced light, add stars, and save."""
    g = GALAXIES[name]
    rng = np.random.default_rng(g['seed'] + 1000)
    h = total.shape[1]

    # Expose for the brighter parts, squeeze the core's glare, and take the darkest sky to black
    lum = total.mean(axis=0)
    total = total / np.percentile(lum, g.get('expose', 97))
    peak = total.max(axis=0)  # by the strongest color, so none clips and shifts the hue
    total *= (1 - np.exp(-1.1 * peak)) / np.maximum(peak, 1e-6)
    floor = np.percentile(total.mean(axis=0), 4)
    total = np.clip(total - floor, 0, None) / (1 - floor)

    scale = WIDTH // RENDER_WIDTH
    # Pad sideways while enlarging, so the edges still join
    padded = np.pad(total, ((0, 0), (0, 0), (8, 8)), mode='wrap')
    big = [np.asarray(Image.fromarray(c).resize((padded.shape[2] * scale, h * scale), Image.BICUBIC)) for c in padded]
    img = np.stack(big, axis=2)[:, 8 * scale:-8 * scale].clip(0, None)
    img = add_stars(img, g, rng)

    H = img.shape[0]
    y = np.arange(H)
    t = np.clip(np.minimum(y, H - 1 - y) / (H * 0.25), 0, 1)
    img *= (t * t * (3 - 2 * t))[:, None, None]
    img = np.clip(img, 0, 1) ** (1 / 1.15)
    Image.fromarray((img * 255 + 0.5).astype(np.uint8)).save(
        os.path.join(OUT, name + '.jpg'), quality=80, optimize=True, progressive=True)
    return name


if __name__ == '__main__':
    names = sys.argv[1:] or list(GALAXIES)
    unknown = [n for n in names if n not in GALAXIES]
    if unknown:
        sys.exit(f'Unknown: {", ".join(unknown)}. Choose from: {", ".join(GALAXIES)}')
    # Leave a few cores free for whatever else is running
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 1) - 6)) as pool:
        strips = {n: [pool.submit(trace, n, y) for y in range(0, render_height(GALAXIES[n]), STRIP)] for n in names}
        saves = [pool.submit(finish, n, np.concatenate([f.result() for f in strips[n]], axis=1)) for n in names]
        for save in saves:
            print('rendered', save.result(), flush=True)
