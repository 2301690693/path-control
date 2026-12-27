// Single-threaded MuJoCo 3.10.0, with the PD controller from a3_deploy/keyboard_sim.py.
import loadMujoco from './mujoco.js';

async function loadRobot() {
  const response = await fetch(new URL('./robot.json', import.meta.url));
  if (!response.ok) throw new Error('Could not load the A3 collision model');
  return response.json();
}

function compile(mj, robot) {
  const files = new mj.MjVFS();
  try {
    for (const [name, encoded] of Object.entries(robot.stls)) {
      files.addBuffer(name, Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
    }
    return mj.MjModel.from_xml_string(robot.mjcf, files);
  } finally {
    files.delete();
  }
}

function controls(manifest) {
  const names = manifest?.joint_names;
  if (!Array.isArray(names) || names.length !== 29 || new Set(names).size !== 29) {
    throw new Error('Expected 29 unique policy joint names');
  }
  // The local deployment loads each control array as float32 before using it.
  const result = {};
  for (const key of ['default_pos', 'stiffness', 'damping', 'effort_limit_sim', 'armature', 'friction']) {
    const values = manifest.control?.[key];
    if (values?.length !== 29 || !values.every(Number.isFinite)) {
      throw new Error('Invalid A3 control field ' + key);
    }
    result[key] = Float32Array.from(values);
  }
  return result;
}

/** State views are borrowed from WASM. Copy with .slice() before transferring. */
export async function createPhysics(manifest) {
  const ctrl = controls(manifest);
  const [mj, robot] = await Promise.all([loadMujoco(), loadRobot()]);
  if (mj.mj_versionString() !== '3.10.0') throw new Error('Unexpected MuJoCo build');
  const model = compile(mj, robot);
  let data;
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    data?.delete();
    model.delete();
  }

  try {
    if (model.nq !== 36 || model.nv !== 35 || model.opt.timestep !== .005) {
      throw new Error('Unexpected A3 model layout or time step');
    }
    const joints = manifest.joint_names.map(name =>
      mj.mj_name2id(model, mj.mjtObj.mjOBJ_JOINT.value, name));
    if (joints.some(id => id <= 0)) throw new Error('Unrecognized A3 policy joint');
    const qidx = Object.freeze(joints.map(id => model.jnt_qposadr[id]));
    const vidx = Object.freeze(joints.map(id => model.jnt_dofadr[id]));
    const floor = mj.mj_name2id(model, mj.mjtObj.mjOBJ_GEOM.value, 'deploy_floor');
    if (floor < 0) throw new Error('Missing A3 ground plane');
    for (let g = 0; g < model.ngeom; g++) model.geom_friction[3 * g] = 1;
    for (let i = 0; i < 29; i++) {
      model.dof_armature[vidx[i]] = ctrl.armature[i];
      model.dof_frictionloss[vidx[i]] = ctrl.friction[i];
    }
    data = new mj.MjData(model);

    function reset() {
      if (disposed) throw new Error('A3 simulation was disposed');
      mj.mj_resetData(model, data);
      for (let i = 0; i < 29; i++) data.qpos[qidx[i]] = ctrl.default_pos[i];
      mj.mj_forward(model, data);
      // Same 2 mm clearance as initialize_standing in local/simulator/sim.py.
      const segment = new mj.DoubleBuffer(6);
      let lowest = Infinity;
      try {
        const type = model.geom_contype, affinity = model.geom_conaffinity;
        for (let g = 0; g < model.ngeom; g++) {
          if (g === floor || !((type[g] & affinity[floor]) || (type[floor] & affinity[g]))) continue;
          const gap = mj.mj_geomDistance(model, data, g, floor, 10, segment.GetView());
          lowest = Math.min(lowest, gap);
        }
      } finally {
        segment.delete();
      }
      if (!Number.isFinite(lowest)) throw new Error('Invalid A3 standing pose');
      data.qpos[2] += .002 - lowest;
      data.qpos[0] = data.qpos[1] = 0;
      mj.mj_forward(model, data);
    }

    function step(target) {
      if (disposed) throw new Error('A3 simulation was disposed');
      if (target?.length !== 29 || !target.every(Number.isFinite)) {
        throw new Error('Expected 29 finite joint angles in radians');
      }
      for (let substep = 0; substep < 4; substep++) {
        const q = data.qpos, v = data.qvel, torque = data.qfrc_applied;
        for (let j = 0; j < 29; j++) {
          const tau = ctrl.stiffness[j] * (target[j] - q[qidx[j]]) - ctrl.damping[j] * v[vidx[j]];
          const limit = ctrl.effort_limit_sim[j];
          torque[vidx[j]] = Math.max(-limit, Math.min(tau, limit));
        }
        mj.mj_step(model, data);
      }
      if (!data.qpos.every(Number.isFinite) || !data.qvel.every(Number.isFinite)) {
        throw new Error('Nonfinite MuJoCo state');
      }
    }

    reset();
    return {
      qidx, vidx, reset, step, dispose,
      get qpos() { return data.qpos; },
      get qvel() { return data.qvel; },
      get time() { return data.time; },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
