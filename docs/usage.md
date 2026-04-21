# Usage Guide

This app reconstructs a 3D Gaussian scene from a multi-view image set using NVIDIA's 3DGRUT pipeline.

## Web flow

1. Open `http://localhost:5173`
2. Upload overlapping images of the same static subject
3. Select a training preset:
   - Quick (`7000`)
   - Standard (`15000`)
   - High Quality (`30000`)
4. Start the job and wait for the stages:
   - `uploaded`
   - `posing`
   - `training`
   - `cancelled` (if user cancels)
   - `ready`
   - `failed`
5. Inspect the result in the browser-based splat viewer
6. Download artifacts and inspect charts/renders

## Capture guidelines

- Walk around the subject with ~60% overlap between adjacent images
- Keep the subject static and the lighting stable
- Avoid motion blur, reflections, transparency, and large exposure jumps
- Lock focus and exposure for consistency across shots
- 8 to 16 views produce reliable results; more is better
- Use JPEG or PNG format (convert HEIC before uploading)

## API

### Upload a view set

```bash
curl -X POST http://localhost:8002/api/upload \
  -F "training_iterations=15000" \
  -F "files=@view_01.jpg" \
  -F "files=@view_02.jpg" \
  -F "files=@view_03.jpg" \
  -F "files=@view_04.jpg"
```

Example response:

```json
{
  "job_id": "abc123-def456",
  "status": "uploaded",
  "message": "4 views uploaded. Starting COLMAP pose estimation and 3DGRUT training (15,000 iterations)."
}
```

### Poll status

```bash
curl http://localhost:8002/api/status/{job_id}
```

Status values:

- `uploaded`: files accepted and queued
- `posing`: COLMAP pose estimation is running
- `training`: 3DGRUT optimization is running
- `cancelled`: user cancelled the job
- `ready`: scene artifact is ready
- `failed`: the job terminated with an error

### Cancel an in-progress job

```bash
curl -X POST http://localhost:8002/api/cancel/{job_id}
```

### Read result metadata

```bash
curl http://localhost:8002/api/result/{job_id}
```

Example response:

```json
{
  "job_id": "abc123-def456",
  "status": "ready",
  "files": {
    "gaussian_ply": "/outputs/abc123-def456/artifacts/scene.ply",
    "scene_manifest": "/outputs/abc123-def456/artifacts/scene_manifest.json",
    "loss_curve": "/outputs/abc123-def456/artifacts/loss_curve.json",
    "renders": [
      "/outputs/abc123-def456/artifacts/renders/view_000.png"
    ]
  },
  "metrics": {
    "input_count": 8,
    "registered_views": 8,
    "processing_time_s": 412.6,
    "iterations": 15000,
    "artifact_format": "gaussian_ply",
    "pipeline_mode": "3dgrut",
    "device": "cuda:0"
  }
}
```

### Download artifacts

```bash
curl -O http://localhost:8002/api/download/{job_id}?format=ply
curl -O http://localhost:8002/api/download/{job_id}?format=manifest
```

### List and manage jobs

```bash
curl http://localhost:8002/api/jobs
curl -X DELETE http://localhost:8002/api/jobs/{job_id}
```

Note: failed jobs can be deleted; successful jobs are protected.

### Read backend logs

```bash
curl "http://localhost:8002/api/logs?since=-1&limit=300&job_id={job_id}"
```

### Viser sidecar controls

```bash
curl -X POST http://localhost:8002/api/viser/{job_id}/start
curl http://localhost:8002/api/viser/status
curl -X POST http://localhost:8002/api/viser/stop
```

## Troubleshooting

### Uploads fail immediately

- Check `/health` and inspect `runtime_error`
- Make sure COLMAP is installed and on `PATH`
- Verify `ai_pipeline/3dgrut/.venv` exists (run `install_env_uv.ps1` if not)

### Jobs stay in `posing`

- COLMAP likely failed to register enough views
- Capture more overlap and avoid blurry or repetitive textures

### Jobs fail in `training`

- Verify CUDA availability via `ai_pipeline/3dgrut/.venv/Scripts/python.exe -c "import torch; print(torch.cuda.is_available())"`
- Check backend logs for the failing subprocess step

### Viewer does not load the scene

- Confirm `/api/result/{job_id}` returns both `gaussian_ply` and `scene_manifest`
- Make sure the `.ply` is reachable under `/outputs/...`
