# Roadmap

**Where this is going:** a place to run your own photos through several 3D engines, with the same cameras, and to see which one is better. On your own computer, and with any engine you can describe in one file.

The order can change. There are no dates, because one person works on this in their free time.

## Now

| What | Why | Issue |
| --- | --- | --- |
| Builds on real graphics cards, 3DGUT above all | The default engine has never been measured here | [#48](https://github.com/lamnhuthoa/scene_reconstructor/issues/48) |
| The whole app on Windows and macOS | Only the stopping of programs is tested there | [#49](https://github.com/lamnhuthoa/scene_reconstructor/issues/49) |
| Numbers for the comparison: PSNR, SSIM and LPIPS with photos kept out of the training | Two scenes side by side do not say which one is closer to the photos | [#54](https://github.com/lamnhuthoa/scene_reconstructor/issues/54) |

## Next

| What | Why | Issue |
| --- | --- | --- |
| gsplat as an example engine | Much research builds on it | [#53](https://github.com/lamnhuthoa/scene_reconstructor/issues/53) |
| Another splat viewer | The one in use is no longer developed | [#55](https://github.com/lamnhuthoa/scene_reconstructor/issues/55) |
| Point out blurred photos before a build | People learn about them only after it | [#52](https://github.com/lamnhuthoa/scene_reconstructor/issues/52) |

## Later

| What | Why | Issue |
| --- | --- | --- |
| Build from a video | Easier than 40 photos | [#56](https://github.com/lamnhuthoa/scene_reconstructor/issues/56) |
| Add an engine from a link to its repository | Today you copy the folder yourself. An engine is a stranger's program, so this needs a clear warning first | |
| Export splats as glTF with [KHR_gaussian_splatting](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_gaussian_splatting), and as SPZ | Open formats that other programs read | |
| Cameras without COLMAP for photos that it cannot place | COLMAP fails with little texture or overlap. The licence of the model weights decides which network can be used | |

## Not planned

- **An editor for splats.** [LichtFeld Studio](https://github.com/MrNeRF/LichtFeld-Studio) is made for that, and opens the PLY files of this app.
- **Many models for one photo.** [Modly](https://github.com/lightningpixel/modly) is made for that. Single engines can still be added here.
- **A cloud service.** Photos stay on the computer of the person who took them.

## Have a say

Write in the issue what you need it for, or open a new one. A scene that went wrong, with its job log, says more than a wish. How to help is in [Contributing](CONTRIBUTING.md).
