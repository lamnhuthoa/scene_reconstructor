# Usage

![The Create page](images/create.webp)

## Photos that work well

**Many photos.** Take 20 to 60 sharp photos while walking around the subject. Each should share more than half of its view with the last. Move sideways between shots; turning on the spot does not show depth. Keep the light the same, and avoid glass, mirrors and anything that moves.

**An object such as a guitar.** Put it on a stand in soft light, with things around it that have texture. Walk around it at two or three heights, then choose **Only the object**. The room helps COLMAP find the cameras, and the app removes it afterwards. Expect trouble with strings, chrome and high-gloss wood: they are thin or reflect the room.

**One photo.** Use one object, fully inside the photo, in front of a plain background. Hold the camera level with the object: the model assumes that, so a photo from above gives a leaning, distorted shape. **Camera angle** on the Create page corrects the lean of TripoSR models, but not the distortion.

**Photos that are refused.** The server checks every photo before it is stored, and refuses nudity and sexual content. The check runs on the server itself and is strict, so very revealing clothing or a nude statue can be refused too. The owner of the server can switch it off with `PHOTO_GUARD=false`.

## Options

| Option | Choices |
| --- | --- |
| Quality | 7,000, 15,000, 30,000 or 50,000 training steps |
| What to keep | The whole scene, or only the object |
| Photo matching | Standard or difficult photos |
| Engine | 3DGUT, Brush, TripoSR and the others, or your own |
| Camera angle (one photo, TripoSR) | Level, a little above, or high above. Stands the model upright again |
| GLB model | 20,000, 50,000 or 120,000 triangles |

The page shows only what your computer supports, and remembers what you chose. After training, **Make the GLB again** on the page of a scene changes the number of triangles without training again.

## Graphics card or processor

The backend looks for graphics cards and the processor when it starts. The **Computer** page lists them, and **Detect again** looks once more, for example after you installed a driver.

**Compute on** decides what a build uses. It is on the Computer page, on the Create page and in **Build again**, and is remembered in your browser.

| Choice | What happens |
| --- | --- |
| Automatic | Each step takes the best device it can use. This is the default |
| A card | Finding cameras, training and the image-to-3D model use this card and no other |
| Processor | Your graphics card stays free. The build takes many times longer |

The app offers only what the chosen engine can use, and nothing when there is only one way:

| Engine | Can compute on |
| --- | --- |
| 3DGUT, TripoSG | NVIDIA cards |
| Brush | NVIDIA, AMD, Intel and Apple cards. The processor on Linux, when Mesa's software driver (`lvp_icd`) is installed, as in the Docker image |
| TripoSR, Stable Fast 3D | NVIDIA cards, when their PyTorch was built for CUDA, and the processor |
| Your own | NVIDIA cards, and the processor unless `needs_cuda` is set |

- COLMAP uses the card only when it was built for CUDA. The background removal and the GLB always use the processor.
- When a computer has separate cards of different makers, Brush can be told to use only the NVIDIA ones. Automatic can still take the other.
- To keep a card for other work, start the backend with `CUDA_VISIBLE_DEVICES`, for example `0`. The app then offers no other NVIDIA card.
- After a build, its details say what it was computed on. For your own engine that is known only when you chose a device.

The choice has been tested on the processor. With graphics cards, only the commands that the app gives to each program have been checked, not a real build.

## Build the same photos again

**Build again** makes a new scene from the photos of an old one, with another engine or other options, without sending the photos again. This also works for failed and cancelled builds, as long as their photos are on your computer.

- Options that you do not change stay as they were.
- An engine can have settings of its own, under **Engine settings**. They stay as they were too, as long as the engine is the same.
- If the photo matching stays the same, the cameras of the first build are used. That saves time, and both scenes lie in the same place, so they can be compared directly.
- With another photo matching, the cameras are found again, and the scenes do not line up.
- An engine for one photo needs a job with one photo. An engine for many photos needs at least three.
- The photos are stored once, however many builds use them. An engine that needs its own copy gets one, which is removed after the training.

## Delete a scene

**Delete** is in the details of a scene on the Scenes page, and beside the scene in the viewer. After a question, it erases the folder of the build: photos, camera positions, logs, scene and model. This cannot be undone.

- Other builds of the same photos stay complete.
- A build that waits or runs has to be cancelled first. While a GLB model is being made, its scene stays.
- Links to the scene stop working. Files that somebody downloaded are not affected.
- The small picture of the scene is removed from this browser. Another browser that showed the scene keeps its own until its site data is cleared.
- On Windows, a build can be deleted only while no other program or running build uses its files.

## Measure a scene

**Measure the scene** keeps every eighth photo out of the training, and compares it with the finished scene. The details then show PSNR and SSIM, where higher is better. The **Training** tab opens each of these photos beside what the scene shows from the same place. It is a choice on the Create page and in **Build again**, needs at least 12 photos, and takes about 10 seconds for each of them.

To find the better engine, build the same photos with both, and switch this on for both. [Pipeline](pipeline.md#many-photos-to-a-scene) explains what the numbers mean and what they do not.

## Compare two scenes

**Compare** puts two scenes side by side, and turning one turns the other. A table below shows what differs: time, steps, size, photos placed and the licence of each engine.

- Two builds that share their cameras show exactly the same view. Otherwise both start from their own first view and turn by the same angle.
- The training error is only comparable between builds of the same engine, because each engine measures it in its own way.
- The address of the page contains both ids, so it can be sent to somebody who may see the scenes.

## Splats or GLB?

| | Splat scene (`.ply`) | GLB model (`.glb`) |
| --- | --- | --- |
| Looks | Closest to the photos, including fine and soft parts | Simpler. Thin parts can break or merge |
| Works in | Splat viewers | Three.js, Blender, game engines, slicers |
| Size | Often hundreds of megabytes | A few megabytes |

## Look at a model

Under a GLB in the viewer, also one you open from your device:

- **Lit** shows the whole material with light and shadow, **Unlit** only its colours, **Solid** only the shape in grey. **Wireframe** adds the edges of the triangles.
- **Base color, Roughness, Metallic, Normal** show one layer of the material on the model. A layer without a picture shows the one value that holds everywhere, and is greyed out when the file has none.
- **UV** opens the textures laid flat, with the lines where the surface is cut open. Up to 60,000 triangles, all edges are drawn.

Models that this app makes have these layers too:

| Layer | From many photos | From one photo, with TripoSR |
| --- | --- | --- |
| Base color | Painted from the sharpest photos | From the model |
| Normal | The shape before its triangles are reduced | The same |
| Roughness | Estimated for each main colour, from how much reflections move between the photos | One value, 80% |
| Metallic | Always 0 | Always 0 |

Roughness is an estimate, and photos do not tell metal from other shiny things. Change both in Blender or Three.js if you know better. The photos contain their light already, so these models start unlit. For a scene made with an older version, **Make the GLB again** adds the layers.

## Export a model

**Export** at the top right of a model writes it in another format. This happens in the browser, so nothing is uploaded, and it works for every GLB you open, also without a server.

| Format | For | Contains |
| --- | --- | --- |
| 3MF | 3D printing | The shape, in millimetres |
| STL | 3D printing, also with older programs | The shape. Choose millimetres if your program asks for the unit |
| OBJ | Blender and other 3D programs | The shape, base color, roughness, metallic and normal textures, in a ZIP file |
| USDZ | AR on iPhone and iPad | The shape and the same textures, up to 2048 pixels |

- Give the **height** you want for 3MF, STL and USDZ. A GLB from photos has no real size. OBJ keeps the size of the model.
- The side that is up in the viewer is up in the file. If the model lies on its side, press **Up** until it stands, then export.
- For printing, the app counts the edges that do not lie between exactly two triangles. With none, the shape is closed. Models from many photos usually have some, so look at the layers in your slicer before you print.
- A USDZ is large when the model has many triangles. For AR, 50,000 are enough.

<a id="three-js"></a>
## Three.js

The model stands on y = 0, centred on the origin, with Y up. Models from many photos are lined up with the X and Z axes, and the side of the first photo faces +Z. Models from one photo show that photo from +Z. Models from TripoSR and from many photos have one mesh and one texture. Its material needs lights or an environment in your scene, or it stays black. The photos already contain the light of the room, so the model can look lit twice. To draw it exactly as in the photos, without any light:

```js
model.traverse((part) => {
  if (part.isMesh) {
    part.material = new THREE.MeshBasicMaterial({ map: part.material.map })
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
| `GET /outputs/{id}/…` | id | Scene, model, renders, preview, and `score.json` with the drawn pictures. Other files, such as photos: operator |
| `GET /api/jobs` | operator | Every job |
| `POST /api/jobs/{id}/rebuild` | operator | Build the same photos again as a new job: `{"engine": "brush"}` |
| `POST /api/jobs/{id}/model` | operator | Make the GLB again: `{"detail": "light"}` |
| `POST /api/cancel/{id}` | operator | Cancel a job |
| `DELETE /api/jobs/{id}` | operator | Delete a job that is not waiting or running, with its photos |
| `GET /api/logs` | operator | Recent log lines |
| `/api/viser/…` | operator | NVIDIA's viewer, on the server |

"id" means anyone who knows the random job id, which is how sharing a link works.

```bash
curl -X POST http://localhost:8002/api/upload \
  -F "files=@front.jpg" -F "files=@side.jpg" -F "files=@back.jpg" \
  -F "training_iterations=7000" -F "cutout=true" -F "detail=light"
```

`training_iterations`, `trainer`, `camera_method`, `cutout`, `detail`, `photo_angle`, `measure` and `device` are optional. `measure=true` needs at least 12 photos. `device` is `auto` or one that `/health` lists for the engine, such as `cuda:0` or `cpu`. An engine with settings of its own lists them there as `options`, and takes values as JSON: `-F 'engine_options={"sh_degree": 2}'`. Settings that are left out have their usual value.

To run the same photos through several engines, build the first job again. Every value can be left out, and is then taken from the old job:

```bash
curl -X POST http://localhost:8002/api/jobs/JOB_ID/rebuild \
  -H "Content-Type: application/json" \
  -d '{"engine": "brush", "camera_method": "sift", "iterations": 7000, "cutout": false, "detail": "light", "photo_angle": "level", "device": "auto"}'
```

`"engine_options": {"sh_degree": 2}` changes one setting of an own engine and keeps the others. They are forgotten when the engine changes.

It answers like the upload. An empty text counts as left out. A 409 means that the photos are gone. The new job may wait in the queue while the first one still runs, and takes its cameras when its turn comes.

For the operator, each job in `GET /api/jobs` and `GET /api/result/{id}` tells where it comes from. Visitors get `null` instead of these ids.

| Field | Meaning |
| --- | --- |
| `options` | What was chosen, or `null` for old jobs |
| `source_id` | The first job with these photos, or its own id. That job may have been deleted since |
| `cameras_from` | The job that found the cameras, or `null` if this one did. Two jobs share one coordinate frame when `cameras_from`, or else their own id, is the same |
