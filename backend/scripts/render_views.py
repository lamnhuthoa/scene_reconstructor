"""Render novel views from a 3DGRUT checkpoint without multiprocessing.

This is a thin wrapper around ``threedgrut.render.Renderer.from_checkpoint``
that forces ``num_workers=0`` on the test dataloader before calling
``render_all``. The upstream ``render.py`` hard-codes ``num_workers=8``, which
on Windows causes spawned worker processes to fail loading ``cublas64_12.dll``
with WinError 1455 ("paging file is too small"), stalling rendering at 0%.

Run this with the 3dgrut venv's python interpreter from the 3dgrut repo root,
e.g.::

    ai_pipeline/3dgrut/.venv/Scripts/python.exe \
        backend/scripts/render_views.py \
        --checkpoint path/to/ckpt_last.pt \
        --out-dir   path/to/eval \
        --path      path/to/colmap/dataset
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def _install_no_worker_dataloader() -> None:
    """Monkey-patch the Renderer so the test dataloader uses no workers."""
    import torch
    from threedgrut import datasets  # noqa: E402  (import after patching path)
    from threedgrut.render import Renderer

    def _create_test_dataloader(self, conf):
        dataset = datasets.make_test(name=conf.dataset.type, config=conf)
        dataloader = torch.utils.data.DataLoader(
            dataset,
            num_workers=0,
            batch_size=1,
            shuffle=False,
            collate_fn=None,
        )
        return dataset, dataloader

    Renderer.create_test_dataloader = _create_test_dataloader


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument(
        "--path",
        default="",
        help="Path to the training dataset. If omitted, it is read from the checkpoint.",
    )
    parser.add_argument(
        "--no-gt",
        action="store_true",
        help="Skip saving ground-truth images next to each rendered view.",
    )
    parser.add_argument(
        "--no-extra-metrics",
        action="store_true",
        help="Skip SSIM/LPIPS metrics (PSNR is always computed).",
    )
    args = parser.parse_args()

    _install_no_worker_dataloader()

    from threedgrut.render import Renderer  # noqa: E402  (after patch)

    args.out_dir.mkdir(parents=True, exist_ok=True)

    renderer = Renderer.from_checkpoint(
        checkpoint_path=str(args.checkpoint),
        path=args.path,
        out_dir=str(args.out_dir),
        save_gt=not args.no_gt,
        computes_extra_metrics=not args.no_extra_metrics,
    )
    renderer.render_all()
    return 0


if __name__ == "__main__":
    sys.exit(main())
