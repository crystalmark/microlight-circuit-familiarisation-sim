# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pyproj"]
# ///
"""Read a GPX track (for example a SkyDemon flight log) and report the figures
that matter for tuning an aircraft in the sim.

    uv run tools/track_report.py tracks/2026-11-21-oxenhope.gpx

It prints the wind it estimates, the best climbs and steepest descents, how
the speed built up on take-off, and a timeline. A GPS track only knows speed over the ground, so
airspeeds are worked out by removing the estimated wind: treat them as good to
a few mph, less in a strong or changing wind.
"""
from __future__ import annotations

import re
import sys
from datetime import datetime

import numpy as np
from pyproj import Transformer

MPH, FT, FPM, KT = 2.23694, 3.28084, 196.85, 1.94384


def smooth(x: np.ndarray, w: int) -> np.ndarray:
    return np.convolve(np.pad(x, (w // 2, w - 1 - w // 2), mode="edge"), np.ones(w) / w, mode="valid")


def clock(s: float) -> str:
    return f"{int(s) // 60}:{int(s) % 60:02d}"


def main() -> None:
    text = open(sys.argv[1], encoding="utf-8-sig").read()
    found = re.findall(r'<trkpt lat="([-\d.]+)" lon="([-\d.]+)">(.*?)</trkpt>', text, re.S)
    rows = []
    for lat, lon, body in found:
        ele = re.search(r"<ele>([-\d.]+)</ele>", body)
        when = re.search(r"<time>([^<]+)</time>", body)
        speed = re.search(r"<speed>([-\d.]+)</speed>", body)
        if ele and when:
            rows.append((float(lat), float(lon), float(ele.group(1)),
                         datetime.fromisoformat(when.group(1).replace("Z", "+00:00")).timestamp(),
                         float(speed.group(1)) if speed else np.nan))
    lat, lon, ele, t, gps_speed = (np.array(c) for c in zip(*rows))
    started = datetime.fromtimestamp(t[0]).astimezone()
    t = t - t[0]
    e, n = Transformer.from_crs(4326, 27700, always_xy=True).transform(lon, lat)

    # one value a second, lightly smoothed
    ts = np.arange(0, t[-1] + 1)
    E, N, H = np.interp(ts, t, e), np.interp(ts, t, n), np.interp(ts, t, ele)
    vx, vy = smooth(np.gradient(E), 10), smooth(np.gradient(N), 10)
    ground = np.hypot(vx, vy)
    track = (np.degrees(np.arctan2(vx, vy)) + 360) % 360

    print(f"{sys.argv[1]}")
    print(f"{len(rows)} points, {t[-1] / 60:.0f} minutes from {started:%d %b %Y %H:%M}, "
          f"{ele.min() * FT:.0f} to {ele.max() * FT:.0f} ft")

    flying = np.nonzero((ground > 15) & (H > H[:30].mean() + 15))[0]
    if len(flying) < 120:
        print("Not enough of the track is in the air to say more.")
        return
    off, on = flying[0], flying[-1]

    # Wind: flown at a steady airspeed in different directions, ground velocities lie on a
    # circle centred on the wind. Fit that circle to the level part of the flight.
    level = np.arange(off, on)[np.abs(smooth(np.gradient(H), 20)[off:on] * FPM) < 150]
    A = np.column_stack([2 * vx[level], 2 * vy[level], np.ones(len(level))])
    c, *_ = np.linalg.lstsq(A, vx[level] ** 2 + vy[level] ** 2, rcond=None)
    wx, wy = c[0], c[1]
    cruise = float(np.sqrt(max(c[2] + wx * wx + wy * wy, 0)))
    spread = np.ptp(track[level])
    if spread < 200 or np.hypot(wx, wy) > 0.5 * cruise:
        print("Wind: the flight did not turn enough to estimate it; airspeeds below are ground speeds.")
        wx = wy = 0.0
    else:
        print(f"Wind (estimated): from {(np.degrees(np.arctan2(-wx, -wy)) + 360) % 360:03.0f} at {np.hypot(wx, wy) * KT:.0f} kt. "
              f"Typical airspeed in level flight {cruise * MPH:.0f} mph.")
    air = np.hypot(vx - wx, vy - wy)

    def line(name: str, a: int, b: int) -> None:
        rate = (H[b] - H[a]) / (b - a) * FPM
        print(f"  {name:22s} {clock(a)}-{clock(b)}  {H[a] * FT:5.0f} to {H[b] * FT:5.0f} ft  {rate:6.0f} ft/min  "
              f"air {air[a:b].mean() * MPH:3.0f} mph  ground {ground[a:b].mean() * MPH:3.0f} mph  track {track[(a + b) // 2]:03.0f}")

    print("Climbs and descents:")
    for w in (20, 30, 60):
        rates = (H[w:] - H[:-w]) / w
        line(f"best {w} s climb", int(rates.argmax()), int(rates.argmax()) + w)
    for w in (20, 30, 60):
        rates = (H[w:] - H[:-w]) / w
        line(f"steepest {w} s descent", int(rates.argmin()), int(rates.argmin()) + w)

    # Take-off, from the raw points: the smoothed values above blur something this quick.
    # Height from GPS is too coarse to say when the wheels left the ground, so show how
    # the speed built up and leave that judgement to the pilot.
    rolling = off
    while rolling > 0 and ground[rolling] > 1.5:
        rolling -= 1
    first = int(np.searchsorted(t, rolling - 3))
    moving = next((i for i in range(first, len(t)) if (gps_speed[i] > 2 if np.isfinite(gps_speed[i]) else False)), None)
    if moving is None:
        print("Take-off: this track has no GPS speed for each point, so the take-off cannot be timed.")
    else:
        # the point before the first movement is the best guess at when the roll began
        t0 = t[moving - 1] if t[moving] - t[moving - 1] <= 3 else t[moving] - 2
        run = np.concatenate([[0], np.cumsum(np.hypot(np.diff(e), np.diff(n)))])
        print("Take-off, from the GPS's own speed at each point (over the ground, wind not removed):")
        print("    seconds from starting to roll   mph   metres   height above start, ft")
        for i in range(moving, len(t)):
            if t[i] - t0 > 16:
                break
            print(f"    {t[i] - t0:29.0f}  {gps_speed[i] * MPH:4.0f}  {run[i] - run[moving - 1]:7.0f}  {(ele[i] - ele[moving - 1]) * FT:8.0f}")
        print("  GPS height lags and is only good to a few feet, so it cannot show the moment of lift-off.")

    print("Timeline (every 20 s):   time  height ft  ft/min  air mph  ground mph  track")
    vs = np.gradient(smooth(H, 15)) * FPM
    for i in range(max(0, rolling - 20), min(len(ts), on + 40), 20):
        print(f"                        {clock(i):>5}  {H[i] * FT:9.0f}  {vs[i]:6.0f}  {air[i] * MPH:7.0f}  {ground[i] * MPH:10.0f}  {track[i]:5.0f}")


if __name__ == "__main__":
    main()
