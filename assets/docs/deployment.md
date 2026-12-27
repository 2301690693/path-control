# Dense60 deployment reference

Turn a velocity request into a 1.2-second path, pack observations for the policy, and feed the accepted joint targets into the next control tick. The examples run locally and have no robot transport or network service. The archive contains Python source only. It includes no policy weights, model manifest, robot description, meshes or recordings.

## Start with a path preview

Use Python 3.10 or newer. From the extracted `deployment` directory, run the following in a fresh Python environment.

```sh
python -m pip install "numpy>=1.26,<3"
python selftest.py
python example.py --keys wwwwq
```

The four model-free tests cover direction, timing, orientation, history, target feedback and input validation. The example requests 0.4 m/s forward and 0.1 rad/s left yaw, then prints the first, middle and last waypoints. This is a commanded path. It does not predict where the simulated robot will actually land.

| Keys | Positive / negative | Increment per key |
| --- | --- | --- |
| W / S | Forward / backward | 0.1 m/s |
| A / D | Left / right | 0.1 m/s |
| Q / E | Left yaw / right yaw | 0.1 rad/s |
| Space | Clear the request | All three axes |

The example reads the key sequence once before the first tick and holds the resulting request. It caps each translation axis at ±0.8 m/s and yaw rate at ±1 rad/s. Space zeros the request. The forecast still approaches it gradually.

## Run with external assets

The optional examples require a matching trusted local export. Install the remaining dependencies with `python -m pip install -r requirements.txt`. Replace the example paths with your own directories.

**CPU inference.** Place `manifest.json` and `native_policy.onnx` together in `./policy`. The following command holds a synthetic upright pose fixed for five ticks to check model input and feedback handling. It does not simulate dynamics.

```sh
python example.py --package ./policy --keys wwwwq --steps 5
```

**Headless MuJoCo simulation.** Supply a compatible free-base, 29-joint robot description and its meshes. The XML must include a compiler with a mesh directory and a world body without a floor. The simulator adds the floor, initializes the standing pose and runs a position controller for four 5 ms physics substeps per policy tick. The command below simulates three seconds and prints the final pelvis position and tilt.

```sh
python example.py --package ./policy --mjcf ./robot/robot.xml --keys wwwwq --steps 150
```

The simulation stops on a fall or a nonfinite state. These examples check a local CPU implementation. They do not validate hardware operation or reproduce the paper's 100-trajectory benchmark, which used a separate 50k Stage C checkpoint.

## Matching export

The loader is scoped to the 40,000-update keyboard policy with upright reference history. A model with the same tensor dimensions can encode a different history convention. The loader checks the identifiers and SHA-256 digests before opening the ONNX file.

| Field | Expected value |
| --- | --- |
| Schema | `a3_dense60_upright_native_v1` |
| Route | `dense60_keyboard_velocity_v1` |
| Reference attitude | `upright_measured_yaw` |
| Decoder observation | `reference_relative99` |
| Source checkpoint SHA-256 | `b890bb33cae79dbb30f43349aecbd38e2fa4a82df1d5d81afd2531a29c71831d` |
| ONNX SHA-256 | `a46bbc4dafa4a24e4514e7fd4e6a711d40baab0544b0520a26bb8ec67d6b7832` |

Use the manifest's `joint_names` order for all 29-element vectors. The matching package supplies per-joint defaults, action scales, stiffness, damping and effort limits. MuJoCo also needs the armature and friction arrays. The runtime uses ONNX Runtime's CPU provider with one float32 input of shape `[1, 1329]` and one float32 output of shape `[1, 29]`.

## Input layout at 50 Hz

The slices below use Python's end-exclusive indexing. Flatten matrices in row-major order.

| Slice | Width | Signals |
| --- | ---: | --- |
| `0:29` | 29 | Joint angles minus default angles, rad |
| `29:58` | 29 | Joint velocities, rad/s |
| `58:61` | 3 | Pelvis angular velocity in the body frame, rad/s |
| `61:64` | 3 | Unit gravity in the body frame, `-R[2, :]` |
| `64:93` | 29 | Previous accepted target in normalized action units |
| `93:99` | 6 | Actual body-to-world rotation, `R[:, :2].reshape(6)` |
| `99:339` | 240 | 60 future rows of `[x, y, sin(yaw), cos(yaw)]` |
| `339:1329` | 990 | 10 decoder frames of 99 values, oldest to newest, including the current frame |

**Pose.** The pelvis quaternion uses `[w, x, y, z]`. Its normalized rotation matrix is `R`. The upright reference `R_yaw` retains the measured heading and removes pitch and roll. In every history frame only the last six values change from the current observation format. Those six values are `(R.T @ R_yaw)[:, :2].reshape(6)`, computed for that frame.

**Path.** All positions are in meters relative to the current horizontal body frame, with forward x and left y. Yaw is relative to the same frame. The forecast samples +0.02 through +1.20 seconds at 20 ms intervals. It rotates the requested velocity by predicted heading and limits changes along each axis. Only the first velocity sample carries over to the next control tick. No absolute world XY input is needed.

## Control and reset

1. At episode start, reset the simulator, call `policy.reset()` and `forecast.reset()`, and clear the requested twist. Previous normalized actions start at zero. The first observation fills all ten history rows with the first decoder frame.
2. Call `forecast.prepare(requested)`, then `policy.prepare(q, qd, quat, gyro, points)`. Subsequent calls shift the history by one frame. Each prepare call requires a matching commit before the next tick.
3. Call `raw = policy.infer(packed)` and `target = policy.target(raw)`. The joint target in radians is `default_pos + action_scale * clip(raw, -20, 20)`.
4. Once the simulator accepts a target, call `policy.commit_target(accepted)`, then `forecast.commit()`. If a downstream limit changes the target, pass the accepted value. The next observation uses `(accepted - default_pos) / action_scale`.
5. Hold the accepted target across the four physics substeps. Recompute the proportional and derivative terms at each substep and clip the result to the simulation effort limits. After an interrupted tick, reset the episode before preparing another observation.

See `dense60/keyboard_command.py` for forecasting, `dense60/dense60_runtime.py` for the policy adapter, and `dense60/keyboard_sim.py` for the closed loop. See `LICENSE` and `NOTICE` for source attribution.
