# Pipeline Documentation

This app uses NVIDIA's 3DGRUT (3D Gaussian Ray Tracing / Unscented Transform) as the reconstruction backend, following the NuRec mono-camera workflow.

## Runtime

- Pose estimation: COLMAP (called directly via CLI)
- Optimizer: `nv-tlabs/3dgrut` with MCMC densification (`colmap_3dgut_mcmc.yaml`)
- Browser viewer: `@mkkellogg/gaussian-splats-3d`
- Primary artifact: `.ply` Gaussian splat scene
- Auxiliary artifacts: `scene_manifest.json`, `loss_curve.json`, and novel-view PNG renders

## End-to-end flow

```text
Uploaded views
    ->
outputs/{job_id}/uploads
    ->
workspace/dataset/input (normalized to common resolution)
    ->
COLMAP feature_extractor (SIMPLE_RADIAL camera model)
    ->
COLMAP exhaustive_matcher
    ->
COLMAP mapper (relaxed, then desperate retry on failure)
    ->
COLMAP image_undistorter
    ->
workspace/dataset (images/, sparse/, database.db)
    ->
3DGRUT train.py (colmap_3dgut_mcmc + export_ply)
    ->
workspace/model/scene/export_last.ply
    ->
outputs/{job_id}/artifacts/scene.ply
outputs/{job_id}/artifacts/scene_manifest.json
outputs/{job_id}/artifacts/loss_curve.json
outputs/{job_id}/artifacts/renders/view_*.png
```

## Backend orchestration

The backend service in `backend/app/services/inference_service.py` does four things:

1. Validates that the external runtime exists:
   - `ai_pipeline/3dgrut/train.py`
   - `ai_pipeline/3dgrut/.venv/Scripts/python.exe`
   - `colmap` on `PATH`
   - CUDA availability
2. Copies uploaded views into a COLMAP-compatible dataset layout (normalized dimensions)
3. Runs COLMAP steps with robust mapping fallback and diagnostic failure analysis
4. Runs `3dgrut/train.py` with selected training iterations (`7000|15000|30000`) and `export_ply.enabled=true`
5. Runs `render.py` wrapper for novel-view PNG export
6. Captures training loss samples and writes `loss_curve.json`

## Artifact contract

Each completed job exposes:

- `gaussian_ply`: the trained `.ply` scene
- `scene_manifest`: a JSON file containing viewer defaults and training metadata
- `loss_curve`: sampled training loss points (`step`, `loss`)
- `renders`: novel-view PNG sequence from the final checkpoint

The manifest includes:

- `cameraUp`
- `splatAlphaRemovalThreshold`
- `sceneBounds`
- training metadata (pipeline, config, registered views, device)
- artifact links (`gaussian_ply`, optional `renders`, optional `loss_curve`)

## Operational constraints

- At least 1 image is accepted, but 8-16 overlapping views produce the best results
- A CUDA GPU is required for 3DGRUT training
- Training time depends on selected preset (`7000`, `15000`, `30000`)
- Failure modes are usually:
  - poor view overlap / COLMAP registration failure
  - missing CUDA / COLMAP / 3DGRUT venv
  - out-of-memory during training
- Users can cancel active jobs from the processing page
- Failed jobs can be deleted from the jobs dashboard

## Why 3DGRUT over vanilla Gaussian Splatting

- MCMC densification strategy adaptively samples uncertain regions
- Better PSNR/SSIM on standard benchmarks
- Native Windows support via `install_env_uv.ps1`
- No need to patch PyTorch headers or nvcc flags
- Active development by NVIDIA (unlike the archived graphdeco repo)

## References

1. [NVIDIA NuRec Documentation](https://docs.nvidia.com/nurec/index.html)
2. [nv-tlabs/3dgrut](https://github.com/nv-tlabs/3dgrut)
3. [3DGRT Paper](https://research.nvidia.com/labs/toronto-ai/3DGRT)
4. [3DGUT Paper](https://research.nvidia.com/labs/toronto-ai/3DGUT)
5. [GaussianSplats3D Viewer](https://github.com/mkkellogg/GaussianSplats3D)
