/**
 * Browser adaptation of a3_deploy's keyboard command and Dense60 policy adapter.
 * The fixed model uses measured world orientation and upright reference history.
 * Sources and changes are listed in NOTICE. No robot I/O or DOM dependency.
 */
import * as ort from './vendor/ort.wasm.bundle.min.mjs';

const MODEL = {
  path: './native_policy.onnx', bytes: 33269596,
  hash: 'a46bbc4dafa4a24e4514e7fd4e6a711d40baab0544b0520a26bb8ec67d6b7832'
};
const WASM = {
  path: './vendor/ort-wasm-simd-threaded.wasm', bytes: 12810620,
  hash: '3cbf90f74a919ff82acd1c0171ff40d1170d928e9634a430e9f3fa6f35674464'
};
const CHECKPOINT = 'b890bb33cae79dbb30f43349aecbd38e2fa4a82df1d5d81afd2531a29c71831d';
const DT = 0.02;
const f = Math.fround;
const clip = (x, limit) => Math.min(limit, Math.max(-limit, x));

async function sha256hex(data) {
  // HTTP on a local network may lack SubtleCrypto. Keep the fallback local too.
  const digest = globalThis.crypto?.subtle
    ? new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', data))
    : (await import('./vendor/noble/sha2.js')).sha256(data);
  return Array.from(digest, x => x.toString(16).padStart(2, '0')).join('');
}

async function asset(spec, advance, signal) {
  const response = await fetch(new URL(spec.path, import.meta.url), {signal, mode: 'same-origin'});
  if (!response.ok) throw new Error(`Could not load ${spec.path} (HTTP ${response.status})`);
  // Content-Length may be the *compressed* size on a static host.
  const bytes = new Uint8Array(spec.bytes);
  let offset = 0;
  if (response.body) {
    const reader = response.body.getReader();
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (offset + value.length > spec.bytes) throw new Error(`Oversized file: ${spec.path}`);
      bytes.set(value, offset);
      offset += value.length;
      advance(value.length);
    }
  } else {
    const all = new Uint8Array(await response.arrayBuffer());
    offset = all.length;
    if (offset === spec.bytes) bytes.set(all);
    advance(Math.min(offset, spec.bytes));
  }
  if (offset !== spec.bytes || await sha256hex(bytes) !== spec.hash) {
    throw new Error(`Unexpected size or SHA-256 for ${spec.path}`);
  }
  return bytes;
}

function vector(v, count, label) {
  if (v?.length !== count) throw new Error(`Expected ${count} values for ${label}`);
  for (let i = 0; i < count; ++i) {
    if (!Number.isFinite(v[i])) throw new Error(`Invalid value in ${label}`);
  }
}

function validateManifest(m) {
  if (m?.schema !== 'a3_dense60_upright_native_v1' || m.robot !== 'a3' ||
      m.history !== 10 || m.control_dt !== DT || m.native_input_dim !== 1329 ||
      m.reference_attitude_mode !== 'upright_measured_yaw' ||
      m.decoder_observation !== 'reference_relative99' ||
      m.orientation_observation !== 'actual_world_rotation_6d' ||
      m.action_clip?.[0] !== -20 || m.action_clip[1] !== 20 ||
      m.route?.schema !== 'dense60_keyboard_velocity_v1' || m.route.future_frames !== 60 ||
      m.route.control_dt !== DT || m.route.world_xy_required !== false ||
      m.source_checkpoint_sha256 !== CHECKPOINT || m.training_update !== 40000 ||
      m.files?.['native_policy.onnx'] !== MODEL.hash ||
      m.joint_names?.length !== 29 || new Set(m.joint_names).size !== 29) {
    throw new Error('Expected the 40k Dense60 keyboard export with upright reference history');
  }
  for (const k of ['default_pos', 'action_scale', 'stiffness', 'damping',
                   'armature', 'friction', 'effort_limit_sim']) vector(m.control?.[k], 29, k);
  vector(m.route.rate_limits, 3, 'rate limits');
  if (m.control.action_scale.some(x => x <= 0) || m.route.rate_limits.some(x => x <= 0)) {
    throw new Error('Expected positive action scales and rate limits');
  }
}

function checkInterface(session) {
  for (const [meta, name, n] of [[session.inputMetadata, 'obs_dict', 1329],
                                 [session.outputMetadata, 'action', 29]]) {
    const entry = meta[0];
    if (meta.length !== 1 || entry.name !== name || entry.type !== 'float32' ||
        entry.shape.length !== 2 || entry.shape[0] !== 1 || entry.shape[1] !== n) {
      throw new Error('Unexpected ONNX interface for ' + name);
    }
  }
}

// Rebuild all 60 samples from the current horizontal body anchor on every tick.
// Slew limiting is applied in that fixed frame. Only the first twist persists.
function forecast(previous, request, slew) {
  const points = new Float32Array(240);
  const command = new Float64Array(3);
  let [vx, vy, wz] = previous;
  let x = 0, y = 0, yaw = 0;
  for (let i = 0; i < 240; i += 4) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    vx += clip(c * request[0] - s * request[1] - vx, slew[0]);
    vy += clip(s * request[0] + c * request[1] - vy, slew[1]);
    wz += clip(request[2] - wz, slew[2]);
    if (i === 0) {
      command[0] = vx;
      command[1] = vy;
      command[2] = wz;
    }
    x += vx * DT;
    y += vy * DT;
    yaw += wz * DT;
    points[i] = x;
    points[i + 1] = y;
    points[i + 2] = Math.sin(yaw);
    points[i + 3] = Math.cos(yaw);
  }
  return {points, command};
}

function rotation(quat) {
  const norm = Math.hypot(...quat);
  if (norm < 1e-6 || !Number.isFinite(norm)) throw new Error('Invalid pelvis quaternion');
  const w = quat[0] / norm, x = quat[1] / norm, y = quat[2] / norm, z = quat[3] / norm;
  return new Float32Array([
    1 - 2*(y*y + z*z), 2*(x*y - z*w), 2*(x*z + y*w),
    2*(x*y + z*w), 1 - 2*(x*x + z*z), 2*(y*z - x*w),
    2*(x*z - y*w), 2*(y*z + x*w), 1 - 2*(x*x + y*y)
  ]);
}

function pack(q, qd, quat, gyro, points, defaults, previous, history) {
  const input = new Float32Array(1329);
  const R = rotation(quat);
  for (let i = 0; i < 29; ++i) input[i] = q[i] - defaults[i];
  input.set(qd, 29);
  input.set(gyro, 58);
  for (let i = 0; i < 3; ++i) {
    input[61 + i] = -R[6 + i];
    input[93 + 2*i] = R[3*i];
    input[94 + 2*i] = R[3*i + 1];
  }
  input.set(previous, 64);
  input.set(points, 99);
  // Last decoder row includes the current frame. Its last six entries are
  // (R_actual.T @ R_upright_measured_yaw)[:, :2], flattened row-major.
  const newest = 1329 - 99;
  input.set(input.subarray(0, 93), newest);
  const yaw = f(Math.atan2(R[3], R[0])), c = f(Math.cos(yaw)), s = f(Math.sin(yaw));
  for (let i = 0; i < 3; ++i) {
    input[newest + 93 + 2*i] = R[i]*c + R[3+i]*s;
    input[newest + 94 + 2*i] = -R[i]*s + R[3+i]*c;
  }
  if (history === null) {
    for (let offset = 339; offset < newest; offset += 99) {
      input.set(input.subarray(newest), offset);
    }
  } else {
    input.set(history.subarray(99), 339);
  }
  vector(input, 1329, 'model input');
  return input;
}

/** Create one policy per worker. The optional progress callback takes a fraction in [0, 1]. */
export async function createPolicy(manifest, onProgress = () => {}) {
  validateManifest(manifest);
  const defaults = new Float32Array(manifest.control.default_pos);
  const scales = new Float32Array(manifest.control.action_scale);
  const slew = Float64Array.from(manifest.route.rate_limits, a => .998 * a * DT);
  let loaded = 0, percent = 0;
  function advance(bytes) {
    loaded += bytes;
    const next = Math.floor(90 * loaded / (MODEL.bytes + WASM.bytes));
    if (next > percent) onProgress((percent = next) / 100);
  }
  onProgress(0);
  const abort = new AbortController();
  let session;
  try {
    const [modelBytes, wasmBytes] = await Promise.all(
      [MODEL, WASM].map(spec => asset(spec, advance, abort.signal)));
    onProgress(.92);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = wasmBytes;
    session = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all', executionMode: 'sequential'
    });
    checkInterface(session);
    onProgress(1);
  } catch (error) {
    abort.abort();
    if (session) await session.release();
    throw error;
  } finally {
    delete ort.env.wasm.wasmBinary;
  }
  const previous = new Float32Array(29);
  const twist = new Float64Array(3);
  let history = null, pending = false, disposed = false, generation = 0;
  let release = null;
  function reset() {
    ++generation;
    previous.fill(0);
    twist.fill(0);
    history = null;
  }
  async function step(q, qd, quat, gyro, request) {
    if (disposed || pending) throw new Error('Policy disposed or a step is still in flight');
    vector(q, 29, 'joint positions');
    vector(qd, 29, 'joint velocities');
    vector(quat, 4, 'pelvis orientation');
    vector(gyro, 3, 'angular velocity');
    vector(request, 3, 'requested twist');
    const {points, command} = forecast(twist, request, slew);
    const input = pack(q, qd, quat, gyro, points, defaults, previous, history);
    const tensor = new ort.Tensor('float32', input, [1, 1329]);
    const epoch = generation;
    pending = true;
    let output;
    try {
      output = (await session.run({obs_dict: tensor})).action;
      if (generation !== epoch) throw new Error('Policy reset while an inference was running');
      const action = output.data.slice();
      vector(action, 29, 'policy action');
      const target = new Float32Array(29);
      for (let i = 0; i < 29; ++i) target[i] = defaults[i] + f(scales[i] * clip(action[i], 20));
      vector(target, 29, 'joint target');
      // The simulation accepts these targets unchanged. Commit normalized accepted
      // targets, the first forecast twist and the decoder history atomically.
      for (let i = 0; i < 29; ++i) previous[i] = f(target[i] - defaults[i]) / scales[i];
      twist.set(command);
      if (history === null) history = new Float32Array(990);
      history.set(input.subarray(339));
      return {target, points, command, action, input};
    } finally {
      tensor.dispose();
      output?.dispose();
      pending = false;
      release?.();
    }
  }
  async function dispose() {
    if (disposed) return;
    disposed = true;
    reset();
    if (pending) await new Promise(resolve => { release = resolve; });
    await session.release();
  }
  return {reset, step, dispose};
}
