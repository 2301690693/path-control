# WebGL 2 renderer

Import `createScene` from `view.js` and await `createScene(container)`. The caller supplies every simulation frame and owns the render schedule.

- `draw({qpos, time, path})` consumes MuJoCo coordinates, simulation time in seconds and a flat array of up to 61 world-space XY pairs. The cyan strip shows the command path. The orange trail follows the measured base position.
- `control(message)` accepts orbit and zoom deltas, path and trail visibility, or a reset with `{key: 'r'}`.
- `dispose()` releases the graphics context and detaches the canvas.

The root uses XYZ followed by a WXYZ quaternion. The 29 hinges use their native addresses in `links.json`. Forward kinematics drives the batched visual mesh in `links.bin`. The camera tracks XY independently of yaw.

Three.js r170 is included under the [MIT license](THREE-LICENSE.txt). The visual mesh was simplified and recolored from the [upstream robot description](https://github.com/AgibotTech/A3-A3U-robot-model) at revision `589f508ff357447c610a3f3004419035ddc8f153` under [MulanPSL-2.0](MESH-LICENSE.txt).
