# Application Architecture

This document describes how this application wraps a 3DGRUT training pipeline behind a FastAPI backend and a browser viewer.

## High-level flow

```mermaid
flowchart LR
    upload[UploadPage] --> api[FastAPIUploadRoute]
    api --> job[JobManager]
    job --> colmap[COLMAPPipeline]
    colmap --> train[3DGRUTTrain]
    train --> artifacts[PLYManifestLossRenders]
    artifacts --> static[OutputsStaticMount]
    static --> viewer[GaussianSplats3DViewer]
```

## Backend responsibilities

### `backend/app/routes/jobs.py`

- Accepts uploaded images (1+)
- Accepts training iteration preset (`7000`, `15000`, `30000`)
- Stores them under `outputs/{job_id}/uploads`
- Starts a background task
- Exposes status, result, jobs list, log stream, cancel, delete-failed, download, and viser endpoints

### `backend/app/services/inference_service.py`

- Validates runtime prerequisites (3DGRUT venv, COLMAP, CUDA)
- Stages a COLMAP-compatible dataset (normalized image dimensions)
- Runs COLMAP CLI directly (feature extraction, matching, mapping, undistortion)
- Runs 3DGRUT `train.py` with `colmap_3dgut_mcmc.yaml` and `export_ply.enabled=true`
- Copies the final PLY into `outputs/{job_id}/artifacts/scene.ply`
- Writes `scene_manifest.json` for the frontend viewer
- Captures and exports `loss_curve.json`
- Exports novel-view renders to `artifacts/renders/`
- Supports cancellation by tracking and terminating active subprocesses

### `backend/app/models/job.py`

Job states:

- `uploaded`
- `posing`
- `training`
- `cancelled`
- `ready`
- `failed`

## Frontend responsibilities

### `frontend/src/pages/UploadPage.tsx`

- Enforces a multi-view upload flow
- Guides the user toward overlapping captures
- Lets users choose training quality presets (`7000`, `15000`, `30000`)

### `frontend/src/pages/ProcessingPage.tsx`

- Polls the backend while the job moves through pose estimation and training
- Streams backend logs in real time
- Supports user-triggered cancellation

### `frontend/src/pages/JobsPage.tsx`

- Lists all discoverable jobs from disk and in-memory state
- Supports filtering by status
- Supports deleting failed jobs
- Supports global backend log panel

### `frontend/src/components/ModelViewer.tsx`

- Loads the trained `.ply` artifact
- Optionally reads `scene_manifest.json`
- Renders the splats using `@mkkellogg/gaussian-splats-3d`

### `frontend/src/pages/ViewerPage.tsx`

- Shows model metrics, downloads, and novel-view renders
- Displays training loss chart from `loss_curve.json`
- Embeds optional NVIDIA viser sidecar session

## Artifact layout

```text
outputs/{job_id}/
├── uploads/
│   ├── view_000.jpg
│   └── ...
├── workspace/
│   ├── dataset/        (COLMAP input & output)
│   └── model/          (3DGRUT training output)
└── artifacts/
    ├── scene.ply
    └── scene_manifest.json
    ├── loss_curve.json
    └── renders/
        ├── view_000.png
        └── ...
```

## Operational notes

- 3DGRUT runs in its own Python venv at `ai_pipeline/3dgrut/.venv`
- The backend venv is separate (runs FastAPI/uvicorn only)
- COLMAP is called directly via subprocess (no wrapper script)
- `/health` exposes whether the runtime is ready to process jobs
