# Pipeline

## Many photos to a scene

| Step | Tool | Result |
| --- | --- | --- |
| Prepare | Pillow | Upright JPEGs of one size. Photos in the other orientation are turned, not stretched |
| Find cameras | COLMAP | Camera positions and undistorted photos |
| Train | 3DGUT or Brush | `scene.ply` |
| Measure (optional) | NumPy, scikit-image | PSNR and SSIM against photos that the engine did not get |
| Remove background (optional) | rembg | Only the splats that lie on the object |
| Render (3DGRUT only) | 3DGRUT | Pictures from the camera positions |
| Export | scikit-image, xatlas | `model.glb` |

**Cameras.** COLMAP runs with relaxed settings for phone photos, and once more with looser ones if that fails. The optional methods fall back to the original one if they fail. When the same photos are built again with the same method, the cameras of the earlier build are used, so different engines train on the same data. If the learned method failed the first time, a rebuild uses the cameras that SIFT found, unless you ask for the learned method again. This also holds for builds that were queued before the first one had its cameras.

**Measuring.** With **Measure the scene**, every eighth photo stays out of the training, in the order of their names. This needs 12 placed photos. The engine gets a dataset without them, so it does not have to support this, and every engine is measured with the same photos (`hold_out.py`). Afterwards the scene is drawn from the place of each of these photos, at most 1,200 pixels wide, and compared with it (`score.py`):

- **PSNR** tells how far the single pixels are off, in decibels. More is better.
- **SSIM** compares the structure around each pixel, from 0 to 1.

The app draws all scenes itself (`splat_render.py`), on the processor, from the PLY file alone. So a difference comes from the scene and not from the renderer of an engine. This was checked with Brush, which can also measure itself: on nine photos at 480 pixels it reported a PSNR of 17.38, and the app 17.34. Their pictures differ by half a step of 255 on average.

Keep in mind:

- Compare only builds of the same photos with the same cameras. The Compare page says so when that is not the case.
- Do not compare the numbers with those in papers, which use other photos and sizes.
- The scene gets fewer photos, so it is a little worse than without measuring. Build again without it for the best result.
- Photos with different exposure lower the numbers of every engine.
- LPIPS, which many papers also report, is missing. It needs a neural network.

It takes about 10 seconds for each photo on four CPU cores, also with 1.5 million splats, which need 2.5 GB of memory.

**Background removal.** The scene is trained with its background, because COLMAP needs that texture. Then each splat is projected into up to 48 photos, and stays only if it lies on the object in at least 75% of the photos that show it. If fewer than three photos have a clear object, the scene is left as it is.

**GLB.** Splats have no surface. They fill a grid of up to 320 voxels per side, hollows inside are closed, and marching cubes traces the outline. Splats only make a shell, so a place that no camera looked through, with surface on most sides, also counts as solid. This needs at least 8 photos. The mesh is reduced to the chosen number of triangles, and a texture of 2048 to 4096 pixels is painted from up to 40 of the photos: the sharpest and most direct ones count most. Places that no photo shows get the colour of the splats. Only the area that the cameras look at together is used, because the far background is too vague for a mesh. The sideways axes of the cameras tell which way is up, and the model is set down on y = 0 along the axes. It works too when some photos were stored sideways. On four CPU cores, the Buddha head below took about four minutes with 50,000 triangles.

**Material.** The GLB has the four layers of a standard material:

- **Normal** (`tangents.py`): the direction of the smooth voxel surface at each pixel, stored relative to the reduced triangles. It is half as large as the colours, which is still finer than the voxels. With 50,000 triangles little is missing, so it changes little; with 20,000 it does more. Nothing is guessed from the colours, because a dark print would become a hole.
- **Roughness** (`gloss.py`): on a smooth surface, reflections move with the camera, so a point is much brighter in a few photos. On a rough one it stays the same. The app compares up to 40 photos at 500 pixels, evens out their exposure, and counts how much further points go up than down, because errors of cameras and shape go both ways. Each of six main colours gets one value from 25% to 90%. The scale was set with a computed sphere of known roughness. The stone Buddha gets 82 to 90%, and a plastic toy 43 to 72% on most of it. With fewer than 6 photos of a point it is not used, and a model with too few such points gets 80%.
- **Metallic** is 0. Photos alone do not tell metal from other shiny things.

`extras.lightInColors` in the material tells the viewer to start without light.

**First view.** `viewer.front` in `scene_manifest.json` is the direction from the scene to the place of the first photo, at right angles to `viewer.up`. That side of the GLB faces +Z. The entry is missing in older scenes, and when the first photo was taken from straight above.

## One photo to a model

The photo is turned upright, its metadata is dropped, and the chosen model runs in its own environment. The app turns TripoSR models to stand on Y and face Z, removes floating specks, reduces the triangles, moves the colours into a texture, and keeps the shape that is lost as a normal map. Roughness is 80% everywhere, because one photo does not show it. The hidden sides are a guess. For a true copy of something you can walk around, use many photos.

## Which tools, and why

Checked in December 2026 against each project's repository.

| Option | Finding | Decision |
| --- | --- | --- |
| 3DGRT | The original trainer. In the project's own tables, with the same graphics card and the standard strategy, it scores lower than 3DGUT on MipNeRF360 (27.22 against 27.43 dB) and trains four times longer (2,869 against 686 seconds). Its ray tracing is lost anyway once the scene is a PLY file for the browser | Removed |
| [3DGUT](https://github.com/nv-tlabs/3dgrut) with MCMC | Same install, rasterised. 27.78 dB on MipNeRF360, about 10 minutes per scene in the project's own table | Default |
| Neural Harmonic Textures (3DGRUT 2.0) | 28.08 dB in the same tables, so 0.3 dB better, but 4,558 instead of 597 seconds of training. Needs its own neural decoder, which web viewers do not have | Not added |
| [COLMAP 4](https://github.com/colmap/colmap) | Built-in ALIKED and LightGlue, and the former GLOMAP as `global_mapper`. Both were measured, see below | ALIKED is an option, the global mapper was removed |
| [Brush](https://github.com/ArthurBrussee/brush) | Apache-2.0, one program, no CUDA | Option |
| [LichtFeld Studio](https://github.com/MrNeRF/LichtFeld-Studio) | Capable and very active. GPL-3.0, needs CUDA 12.8, Windows builds are paid | Not added. Can read this app's COLMAP folders and PLY files |
| [Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3) | Finds cameras without COLMAP. The large models that also predict splats are CC BY-NC | Not added |
| TripoSR, Stable Fast 3D, TripoSG | Run on 6 to 8 GB cards | Options |
| [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) | MIT, asks for at least 24 GB of GPU memory | Not added |
| [Hunyuan3D 2.1](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1) | 29 GB for shape and texture. Custom licence | Not added |

The numbers are the projects' own. TripoSR has been run here on two real photos: one to two minutes each on four CPU cores without a GPU. The front was recognisable, while fine details were soft and the hidden sides were guessed.

Background removal and GLB export have been tried on the "kitchen" scene of Mip-NeRF 360: 48 of its 279 photos, its published camera positions and a published 7,000-step splat scene. The toy bulldozer was separated from the room and became a model of 50,000 triangles in about two minutes on four CPU cores. A little of the table stayed under it. The up direction was 0.9 degrees off the table.

The three ways to find cameras were compared on the same 48 photos, 1,558 pixels wide, on four CPU cores. A photo counts as right when it is within 5 degrees and within 10% of the average camera distance of the published position. With only 12 of the photos, neighbours overlap little.

| Method | 48 photos: right | Time | 12 photos: placed | Right | Time |
| --- | --- | --- | --- | --- | --- |
| SIFT (default) | 48, 0.11% position error | 3 minutes | 4 | 4 | 31 seconds |
| SIFT with the global mapper | 48, 0.10% position error | 3.3 minutes | 4 | 2 | 28 seconds |
| ALIKED and LightGlue | Not finished, too slow on the CPU | | 12 | 8 | 6 minutes |

The global mapper was no real gain with many photos, and with few it reported success for a wrong result. ALIKED finds more, but check its result: some photos were placed wrongly. More photos are better than another method.

The whole path was also run from the photos to the GLB, with Brush on the CPU: 1,500 steps at 400 pixels, 18 minutes in total. The object was recognisable and stood upright, but soft. On a graphics card, use the normal settings.

A second run used the 67 photos of [dataset_buddha](https://github.com/alicevision/dataset_buddha), about half of them stored sideways. All 67 were placed. With 2,500 Brush steps at 560 pixels, the whole path took 36 minutes. The splat scene is clear from all sides and stands upright. The GLB has some rough edges, and a little of the table stayed under it.

The same photos were built again with an engine that was added as a file: Brush with photos of 400 pixels, also 2,500 steps. The cameras of the first build were used again, so this took 29 minutes. Both runs shared the computer with other work, so take the times as a rough guide. The two scenes are in the picture of the Compare page in the [README](../README.md#the-app).

3DGUT, Stable Fast 3D and TripoSG have not been run in this repository yet. They need an NVIDIA card or, for Stable Fast 3D, an account with access to its model.
