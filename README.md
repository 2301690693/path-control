# Learning Motion Priors for Robust Human-Like Path-Conditioned Humanoid Whole-Body Control

[Project page](https://2301690693.github.io/path-control/) · [Interactive simulation](https://2301690693.github.io/path-control/#demo) · [Paper PDF](https://2301690693.github.io/path-control/assets/docs/paper.pdf)

This directory is a complete static research site. The demo runs the selected Stage C 40k policy in a Web Worker, with ONNX Runtime Web 1.25.1 and MuJoCo 3.10.0 WebAssembly. Three.js r170 renders the simulated state. Each tab has an independent simulation. There is no inference endpoint, robot connection, build step or runtime CDN.

**Model visibility.** This edition contains the original FP32 [ONNX policy](assets/live/policy/native_policy.onnx). Anyone who can view the published demo can also download the 33,269,596-byte model. Keep the site private until model distribution has been approved. The runtime and robot licenses are separate from the model, paper, videos and evaluation data.

## Preview

Open a terminal inside the extracted site and run the following command.

```sh
python3 -m http.server 8767 --bind 127.0.0.1
```

Open [the demo](http://127.0.0.1:8767/#demo) and click **Run in browser**. The server only serves files. Any static HTTP host with support for JavaScript modules, .wasm and binary files also works. Use a current browser with WebGL 2, WebAssembly SIMD and module workers. A local file URL does not provide the origin required by the modules. A host supporting byte ranges is useful for seeking in the video chapters.

The demo requests approximately 58 MB of uncompressed runtime data when first started. This includes the policy, both WASM runtimes, the collision model, and the renderer. One CPU thread executes inference. Cross-origin isolation and SharedArrayBuffer are unnecessary. After startup the simulation can continue offline in that tab. Other sections, videos and reloading the page may still require a connection.

## Controls

| Input | Action |
| --- | --- |
| W / S or up / down | Forward or backward |
| A / D or left / right | Sidestep |
| Q / E | Turn |
| Space / P / R | Stop request, pause or resume, reset |
| Drag / scroll in the focused viewer | Orbit or zoom |
| Drive | Choose manual control, four directions, S-turns or walk to run |

Presets issue body-frame velocity commands to the running controller. Selecting one resets the robot. Press a movement key to take over. The cyan path shows the 60-point local command over the next 1.2 seconds and the orange track shows the simulated base position. The control frequency and rendering frame rate are measured separately. A controller update advances simulation time by 20 ms even when the browser runs below real time.

## Publish with GitHub Pages

Use Git to put the extracted contents of this directory at the root of a publishing branch. Include the hidden .nojekyll file alongside index.html. The ZIP archive itself is not a web page. The model and movie exceed GitHub’s [browser upload limit](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github). They fit within the per-file size limit for regular Git. Keep the files as actual bytes in the published site.

In **Settings → Pages**, select **Deploy from a branch**, pick the branch and **/(root)**, then save. See the [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). The site supports a repository subpath. If deploying to a different host, serve .mjs and .js with a JavaScript MIME type and .wasm with application/wasm. Serve all files from one origin.

## Code and evidence

- [Simulation loop](assets/live/simulation.js), [worker](assets/live/worker.js), [presets](assets/live/scenarios.js) and [policy adapter](assets/live/policy/policy.js)
- [Browser manifest](assets/live/policy/manifest.json), [physics](assets/live/physics/physics.js) and [renderer notes](assets/live/render/README.md)
- [Paper](assets/docs/paper.pdf), [full film](assets/media/film.mp4), [short film](assets/media/short.mp4), [Table II records](assets/data/paired.csv) and [Python interface notes](assets/docs/deployment.md)
- The 50k validation checkpoint used for Stage C in Table II is distinct from the 40k keyboard policy in the interactive demo. The page uses the anonymous manuscript text and includes supported hardware trials. Interactive presets are new simulations for exploration.
- The Python source archive excludes weights. The browser manifest in this edition is trimmed to runtime fields. Retain the notices with the [policy](assets/live/policy/NOTICE), [physics](assets/live/physics/NOTICE), [Three.js renderer and mesh](assets/live/render/README.md), as well as the font licenses and the notices in the Python source archive.
