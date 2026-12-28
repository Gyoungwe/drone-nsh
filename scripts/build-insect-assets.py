#!/usr/bin/env python3
"""Offline Wave 0 builder & verifier for Bloub 5-insect RGBA transparent assets.

Reads 5x5 512x512 RGBA PNGs + eye-anchors.json from the Codex production source
directory, downsamples with LANCZOS (`plush` & `plush-eyeless` -> 256x256,
`flat`/`sticker`/`led` -> 192x192), quantizes to crisp PNG-8 (preferring
`pngquant`, falling back to Pillow FASTOCTREE), writes into `src/assets/insects/`,
and asserts RGBA transparency, corner alpha == 0, dimension parity, and total
bundle size <= 450 KB.

Usage:
  python3 scripts/build-insect-assets.py              # build + verify
  python3 scripts/build-insect-assets.py --verify     # verify committed assets only
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC_DIR = Path(
    "/Users/gaoyangwei/Documents/ChatGPT/Drone/.git/jev/tickets/_receipts/"
    "bloub-insects-production-2026-12-28"
)
DEFAULT_OUT_DIR = REPO_ROOT / "src" / "assets" / "insects"

STYLES: dict[str, int] = {
    "plush": 256,
    "plush-eyeless": 256,
    "flat": 192,
    "sticker": 192,
    "led": 192,
}
INSECTS: tuple[str, ...] = ("bee", "dragonfly", "beetle", "mantis", "ant")
MAX_TOTAL_BYTES = 450 * 1024  # 450 KB hard ceiling (target <= 250 KB)
REQUIRED_EYE_KEYS = ("x", "y", "rx", "ry", "angleDeg")


def compress_png(src_path: Path, dst_path: Path, size: int, pngquant_bin: str | None) -> None:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src_path) as raw:
        rgba = raw.convert("RGBA")
        resized = rgba.resize((size, size), Image.Resampling.LANCZOS)

        if pngquant_bin:
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
                tmp_path = Path(tmp.name)
            try:
                resized.save(tmp_path, format="PNG")
                proc = subprocess.run(
                    [
                        pngquant_bin,
                        "--quality=80-95",
                        "--speed",
                        "1",
                        "--strip",
                        "--force",
                        "--output",
                        str(dst_path),
                        str(tmp_path),
                    ],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                if proc.returncode == 0 and dst_path.exists():
                    return
            finally:
                tmp_path.unlink(missing_ok=True)

        quantized = resized.quantize(
            colors=256,
            method=Image.Quantize.FASTOCTREE,
            dither=Image.Dither.FLOYDSTEINBERG,
        )
        quantized.save(dst_path, format="PNG", optimize=True)


def validate_eye_anchors(anchors_path: Path) -> None:
    if not anchors_path.is_file():
        raise AssertionError(f"Missing eye-anchors.json: {anchors_path}")
    data = json.loads(anchors_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise AssertionError("eye-anchors.json root must be a JSON object")
    for insect in INSECTS:
        entry = data.get(insect)
        if not isinstance(entry, dict):
            raise AssertionError(f"eye-anchors.json missing species '{insect}'")
        if not isinstance(entry.get("eyeShape"), str) or not entry["eyeShape"]:
            raise AssertionError(f"eye-anchors.json '{insect}' missing valid eyeShape")
        for side in ("leftEye", "rightEye"):
            eye = entry.get(side)
            if not isinstance(eye, dict):
                raise AssertionError(f"eye-anchors.json '{insect}' missing {side}")
            for key in REQUIRED_EYE_KEYS:
                val = eye.get(key)
                if not isinstance(val, (int, float)):
                    raise AssertionError(f"eye-anchors.json '{insect}.{side}.{key}' must be numeric")


def build_assets(src_dir: Path, out_dir: Path) -> None:
    if not src_dir.is_dir():
        raise FileNotFoundError(f"Source directory not found: {src_dir}")
    pngquant_bin = shutil.which("pngquant")
    encoder = f"pngquant ({pngquant_bin})" if pngquant_bin else "Pillow FASTOCTREE PNG-8"
    print(f"[build-insect-assets] Using encoder: {encoder}")

    for style, target_size in STYLES.items():
        for insect in INSECTS:
            src_png = src_dir / style / f"{insect}.png"
            if not src_png.is_file():
                raise FileNotFoundError(f"Missing source PNG: {src_png}")
            dst_png = out_dir / style / f"{insect}.png"
            compress_png(src_png, dst_png, target_size, pngquant_bin)

    src_anchors = src_dir / "eye-anchors.json"
    validate_eye_anchors(src_anchors)
    out_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src_anchors, out_dir / "eye-anchors.json")


def verify_assets(out_dir: Path) -> int:
    validate_eye_anchors(out_dir / "eye-anchors.json")

    total_bytes = 0
    per_style_bytes: dict[str, int] = {}
    plush_sizes: dict[str, tuple[int, int]] = {}
    eyeless_sizes: dict[str, tuple[int, int]] = {}

    for style, expected_size in STYLES.items():
        style_bytes = 0
        for insect in INSECTS:
            png_path = out_dir / style / f"{insect}.png"
            if not png_path.is_file():
                raise AssertionError(f"Missing output PNG: {png_path}")
            size_bytes = png_path.stat().st_size
            style_bytes += size_bytes
            total_bytes += size_bytes

            with Image.open(png_path) as img:
                has_alpha = (
                    img.mode in ("RGBA", "LA")
                    or (img.mode == "P" and "transparency" in img.info)
                )
                if not has_alpha:
                    raise AssertionError(
                        f"{png_path} lacks alpha transparency (mode={img.mode}, info={list(img.info)})"
                    )
                w, h = img.size
                if (w, h) != (expected_size, expected_size):
                    raise AssertionError(
                        f"{png_path} dimensions {(w, h)} != expected {(expected_size, expected_size)}"
                    )
                if style == "plush":
                    plush_sizes[insect] = (w, h)
                elif style == "plush-eyeless":
                    eyeless_sizes[insect] = (w, h)

                rgba = img.convert("RGBA")
                corners = [
                    (0, 0),
                    (w - 1, 0),
                    (0, h - 1),
                    (w - 1, h - 1),
                ]
                for cx, cy in corners:
                    alpha = rgba.getpixel((cx, cy))[3]
                    if alpha != 0:
                        raise AssertionError(
                            f"{png_path} corner ({cx},{cy}) has alpha={alpha} (expected 0)"
                        )
        per_style_bytes[style] = style_bytes

    for insect in INSECTS:
        if plush_sizes[insect] != eyeless_sizes[insect]:
            raise AssertionError(
                f"Dimension mismatch for '{insect}': plush={plush_sizes[insect]} vs "
                f"plush-eyeless={eyeless_sizes[insect]}"
            )

    print("[build-insect-assets] Verification summary:")
    for style in STYLES:
        b = per_style_bytes[style]
        print(f"  - {style:14s}: {b:7d} B ({b / 1024:6.2f} KB)")
    print(f"  - TOTAL (25 PNG): {total_bytes:7d} B ({total_bytes / 1024:6.2f} KB) [limit <= 450.00 KB]")

    if total_bytes > MAX_TOTAL_BYTES:
        raise AssertionError(
            f"Total PNG size {total_bytes} B ({total_bytes / 1024:.2f} KB) exceeds limit "
            f"{MAX_TOTAL_BYTES} B ({MAX_TOTAL_BYTES / 1024:.2f} KB)"
        )
    print("[build-insect-assets] OK: 25/25 RGBA PNGs + eye-anchors.json verified.")
    return total_bytes


def main() -> int:
    parser = argparse.ArgumentParser(description="Build & verify Bloub 5-insect PNG assets.")
    parser.add_argument("--src", type=Path, default=DEFAULT_SRC_DIR, help="Source PNG directory")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Output assets directory")
    parser.add_argument("--verify", action="store_true", help="Verify existing output assets only")
    args = parser.parse_args()

    if not args.verify:
        build_assets(args.src, args.out)
    verify_assets(args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
