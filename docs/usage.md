# Usage

![The upload page](images/upload.webp)

## Photos that work well

**Many photos.** Take 20 to 60 sharp photos while walking around the subject. Each should share more than half of its view with the last. Move sideways between shots; turning on the spot does not show depth. Keep the light the same, and avoid glass, mirrors and anything that moves.

**An object such as a guitar.** Put it on a stand in soft light, with things around it that have texture. Walk around it at two or three heights, then choose **Only the object**. The room helps COLMAP find the cameras, and the app removes it afterwards. Expect trouble with strings, chrome and high-gloss wood: they are thin or reflect the room.

**One photo.** Use one object, fully inside the photo, in front of a plain background. Hold the camera level with the object: the model assumes that, so a photo from above gives a leaning, distorted shape. **Where was the camera?** on the upload page corrects the lean, but not the distortion.

**Photos that are refused.** The server checks every photo before it is stored, and refuses nudity and sexual content. The check runs on the server itself and is strict, so very revealing clothing or a nude statue can be refused too. The owner of the server can switch it off with `PHOTO_GUARD=false`.

## Options

| Option | Choices |
| --- | --- |
| Quality | 7,000, 15,000, 30,000 or 50,000 training steps |
| What to keep | The whole scene, or only the object |
| Photo matching | Standard or difficult photos |
| Training method | 3DGUT or Brush |
| Camera position (one photo, TripoSR) | Level, a little above, or high above. Stands the model upright again |
| GLB model | 20,000, 50,000 or 120,000 triangles |

The page shows only what your server supports. After training, the scene page can make the GLB again with another triangle count, without training again.

## Build the same photos again

A job can be built again with another engine, or with other options, without sending the photos again. This also works for failed and cancelled jobs, as long as their photos are on the server.

- Options that you do not change stay as they were.
- If the photo matching stays the same, the cameras of the first build are used. That saves time, and both scenes lie in the same place, so they can be compared directly.
- With another photo matching, the cameras are found again, and the scenes do not line up.
- An engine for one photo needs a job with one photo. An engine for many photos needs at least three.
- The photos are stored once, however many builds use them. An engine that needs its own copy gets one, which is removed after the training.
- On Windows, a failed job can be deleted only while no running build uses its photos.

## Splats or GLB?

| | Splat scene (`.ply`) | GLB model (`.glb`) |
| --- | --- | --- |
| Looks | Closest to the photos, including fine and soft parts | Simpler. Thin parts can break or merge |
| Works in | Splat viewers | Three.js, Blender, game engines, slicers |
| Size | Often hundreds of megabytes | A few megabytes |

<a id="three-js"></a>
## Three.js

The model stands on y = 0, centred on the origin, with Y up. Models from many photos are lined up with the X and Z axes, and the side of the first photo faces +Z. Models from one photo show that photo from +Z. Sizes have no unit, because photos do not tell how large something is. Models from TripoSR and from many photos have one mesh and one texture. Its material is unlit, because the photos already contain the light. To light it yourself:

```js
model.traverse((part) => {
  if (part.isMesh) {
    part.material = new THREE.MeshStandardMaterial({ map: part.material.map, roughness: 0.8 })
  }
})
```

The scale is arbitrary, since photos do not tell how large something is. Scale the model to the size you need.

## API

Interactive documentation: <http://localhost:8002/docs>. With `API_TOKEN` set, send `Authorization: Bearer <token>` to the routes marked "operator".

| Route | Who | What |
| --- | --- | --- |
| `GET /health` | anyone | What the server can do, and limits. The operator also gets `engine_folder` and `engine_problems` |
| `POST /api/engines/refresh` | operator | Look for engines again. Answers like `/health` |
| `POST /api/upload` | operator | Send photos and start a job |
| `POST /api/drafts` | operator | Open an upload that arrives in batches |
| `POST /api/drafts/{id}/photos` | operator | Add a batch |
| `POST /api/drafts/{id}/submit` | operator | Start the job |
| `GET /api/status/{id}` | id | Status and message |
| `GET /api/result/{id}` | id | File links, metrics, chosen options |
| `GET /api/download/{id}?format=ply\|glb\|manifest` | id | Download a file |
| `GET /outputs/{id}/…` | id | Scene, model, renders and preview. Other files: operator |
| `GET /api/jobs` | operator | Every job |
| `POST /api/jobs/{id}/rebuild` | operator | Build the same photos again as a new job: `{"engine": "brush"}` |
| `POST /api/jobs/{id}/model` | operator | Make the GLB again: `{"detail": "light"}` |
| `POST /api/cancel/{id}` | operator | Cancel a job |
| `DELETE /api/jobs/{id}` | operator | Delete a failed job |
| `GET /api/logs` | operator | Recent log lines |
| `/api/viser/…` | operator | NVIDIA's viewer, on the server |

"id" means anyone who knows the random job id, which is how sharing a link works.

```bash
curl -X POST http://localhost:8002/api/upload \
  -F "files=@front.jpg" -F "files=@side.jpg" -F "files=@back.jpg" \
  -F "training_iterations=7000" -F "cutout=true" -F "detail=light"
```

`training_iterations`, `trainer`, `camera_method`, `cutout`, `detail` and `photo_angle` are optional.

To run the same photos through several engines, build the first job again. Every value can be left out, and is then taken from the old job:

```bash
curl -X POST http://localhost:8002/api/jobs/JOB_ID/rebuild \
  -H "Content-Type: application/json" \
  -d '{"engine": "brush", "camera_method": "sift", "iterations": 7000, "cutout": false, "detail": "light", "photo_angle": "level"}'
```

It answers like the upload. An empty text counts as left out. A 409 means that the photos are gone. The new job may wait in the queue while the first one still runs, and takes its cameras when its turn comes.

For the operator, each job in `GET /api/jobs` and `GET /api/result/{id}` tells where it comes from. Visitors get `null` instead of these ids.

| Field | Meaning |
| --- | --- |
| `options` | What was chosen, or `null` for old jobs |
| `source_id` | The first job with these photos, or its own id. That job may have been deleted since |
| `cameras_from` | The job that found the cameras, or `null` if this one did. Two jobs share one coordinate frame when `cameras_from`, or else their own id, is the same |
