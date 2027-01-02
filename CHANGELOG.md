# Changelog

Changes that matter to people who use the app or write engines for it. The versions follow [Semantic Versioning](https://semver.org/): a new first number means that an `engine.toml`, the API or stored scenes need a change.

## [1.4.0] - 2027-01-02

### New

- **Measure the scene** keeps every eighth photo out of the training and compares it with the result. The details and the comparison show PSNR and SSIM, and each photo can be seen beside the scene. Every engine is measured in the same way, without having to support it. Over the API it is `measure`, and the numbers are in `metrics` and `score.json`. [How it works](docs/pipeline.md#many-photos-to-a-scene)

### Fixed

- 3DGUT now trains on all photos. By default it leaves out every eighth one, and the app did not know that

### For your own engines

- The result has to keep the coordinates of the dataset, and a trainer should use every photo it gets. [Add your own engine](engines/README.md#what-your-program-must-write) explains both

### Known limits

- Measuring has been tried with short trainings of Brush on a processor only. Its renderer was compared with the pictures that Brush draws itself. 3DGUT with its new setting and gsplat have not been run
- Measuring takes some seconds for each photo, and about 2.5 GB of memory for 1.5 million splats
- LPIPS is [not there yet](https://github.com/lamnhuthoa/scene_reconstructor/issues/54)
- The limits of 1.3.0 still hold. Nothing has been tested with a real graphics card. If a build fails on yours, choose **Automatic**, and please [open an issue](https://github.com/lamnhuthoa/scene_reconstructor/issues)

## [1.3.0] - 2027-01-02

### New

- Engines can have [settings of their own](engines/README.md#settings-of-your-own), declared as `[[options]]` in `engine.toml`. People change them on the Create page and in **Build again**, and see them in the details and the comparison. Over the API they are `engine_options`. The form for `engine.toml` writes them too
- `result` in `engine.toml` can hold `{steps}` and `{last_step}`, for trainers that put the number of steps into the name of their file
- The progress bar of tqdm counts the steps and draws the training error chart, as `step: 100 loss: 0.05` did before

### Fixed

- Cancelling a build and stopping the server now end everything an engine started, also behind a shell script, `conda run` or `torchrun`. Before, the real trainer could stay on the graphics card, and the next build waited for it

### Changed

- Words in braces in `result` other than these two are refused. Before, they were taken as a part of the name
- The example engine `relief` has two settings, and its script takes its values by name. A copy of the old one works as before

### Known limits

- Nobody has trained with the original code of 3D Gaussian Splatting or with gsplat here. Settings, `{steps}` and the tqdm bar have been tested with a program that prints and writes like such a trainer
- Ending everything an engine started has been tested with small programs on Linux, Windows and macOS, not with a real `conda run` or `torchrun`. Programs that an engine starts with `docker run -d` are not stopped
- The whole app has been tested on Linux only. On Windows and macOS that is only the stopping of programs
- Nothing has been tested with a real graphics card. If a build fails on yours, choose **Automatic**, and please [open an issue](https://github.com/lamnhuthoa/scene_reconstructor/issues)
- Finding cards on Windows and macOS has been tested with recorded answers only
- Pillow 13.0.0 has a [known flaw](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) in its ImageMath part without a fix so far. The app does not use that part

## [1.2.0] - 2026-12-29

### New

- The Computer page lists the graphics cards and the processor, and finds new ones without a restart
- **Compute on** chooses a card or the processor for a build. Over the API it is `device`, for an upload and for building again. Own engines get the choice as `CUDA_VISIBLE_DEVICES`
- COLMAP uses an NVIDIA card also when 3DGRUT is not installed, if it was built for CUDA
- The details of a scene say what Brush really used, not what the backend expected

### Security

- TripoSR is installed with transformers 5.27.1, which has no known vulnerabilities. The results are the same as with 4.57.6. It needs Python 3.11 or 3.12, and no longer works with 3.10. To update, run the last command of its [setup](docs/setup.md#5-models-from-one-photo-optional) again

### Known limits

- Choosing a graphics card has not been tested with a real card. If a build fails on yours, choose **Automatic**, and please [open an issue](https://github.com/lamnhuthoa/scene_reconstructor/issues)
- Finding cards on Windows and macOS has been tested with recorded answers only
- Pillow 13.0.0 has a [known flaw](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) in its ImageMath part without a fix so far. The app does not use that part

## [1.1.0] - 2026-12-28

### New

- Finished scenes can be deleted in the app, with their photos and files. `DELETE /api/jobs/{id}` now accepts them too

### Security

- TripoSR is installed with transformers 4.57.6 instead of 4.35.0, which has many known vulnerabilities. A few remain, because TripoSR does not load in the versions that fix them. To update, run the last command of its [setup](docs/setup.md#5-models-from-one-photo-optional) again. The Docker image does not contain transformers

### Known limits

- Deleting has been tested on Linux, not on Windows
- The limits of 1.0.0 are the same

## [1.0.0] - 2026-12-28

The first release, with a [Docker image](docs/docker.md) that has everything for a first scene.

### What it does

- Builds a Gaussian splat scene from 3 to 100 photos with COLMAP and Brush or 3DGUT, and a mesh from one photo with TripoSR, Stable Fast 3D or TripoSG
- Makes a GLB with base color, normal and estimated roughness, upright and centred
- Runs your own trainer or image-to-3D model, described in one `engine.toml`
- Compares two builds of the same photos from the same cameras
- Shows PLY, SPLAT, KSPLAT and GLB files, and exports a GLB to 3MF, STL, OBJ or USDZ in the browser
- Keeps photos and results on the computer that runs the backend

### Known limits

- The image is for x86-64 and has been tested on Linux. Docker Desktop on Windows, and on Macs with an Intel processor, should run it but has not been tried
- The image has been tested on the processor only. A graphics card should work with Brush, but nobody has tried it yet
- 3DGUT, Stable Fast 3D and TripoSG are not in the image, and have not been run in this project
- Roughness is an estimate for each main colour, and metallic is always 0
