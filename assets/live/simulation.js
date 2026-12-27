// Shared by the interactive worker and the independent parity tests.
import {createPhysics} from './physics/physics.js'
import {createPolicy} from './policy/policy.js'

export const dt = .02
const min=[-1,-1,-1.57], max=[3,1,1.57]
export function bounded(v){
  if(v.length!==3||!v.every(Number.isFinite))throw Error('Invalid body velocity')
  return v.map((x,i)=>Math.min(max[i],Math.max(min[i],x)))
}

function orientation(p){
  const w=p[3], x=p[4], y=p[5], z=p[6]
  const a=2/(w*w+x*x+y*y+z*z)
  return {
    yaw:Math.atan2(Math.fround(a*(x*y+z*w)),Math.fround(1-a*(y*y+z*z))),
    up:Math.fround(1-a*(x*x+y*y))
  }
}
function project(points,x,y,yaw){
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const path=new Float32Array(122)
  path[0]=x;path[1]=y
  for(let j=0;j<60;j++){
    const f=points[4*j],l=points[4*j+1]
    path[2*j+2]=x+c*f-s*l
    path[2*j+3]=y+s*f+c*l
  }
  return path
}
export async function createSimulation(progress=()=>{}){
  const response=await fetch(new URL('./policy/manifest.json',import.meta.url))
  if(!response.ok) throw Error('Cannot load the deployment manifest')
  const m=await response.json()
  if(m.joint_names?.length!==29||m.control_dt!==dt||m.files?.['native_policy.onnx']!=='a46bbc4dafa4a24e4514e7fd4e6a711d40baab0544b0520a26bb8ec67d6b7832'){
    throw Error('Unexpected control contract or checkpoint')
  }
  let simReady=false,policyProgress=0
  const report=()=>progress(.72*policyProgress+(simReady ? .28 : 0))
  const [sim,policy]=await Promise.all([
    createPhysics(m).then(result=>{simReady=true;report();return result}),
    createPolicy(m,frac=>{policyProgress=frac;report()})
  ])
  let tick=0, failure=null, latest
  const q=new Float64Array(29),qd=new Float64Array(29)
  function read(path,command,requested,policyMs=0,stepMs=0){
    // Copy JS views before the next WASM call can mutate or replace them.
    const qpos=Float64Array.from(sim.qpos),qvel=Float64Array.from(sim.qvel)
    if(!qpos.every(Number.isFinite)||!qvel.every(Number.isFinite))throw Error('Nonfinite physics state')
    const {yaw,up}=orientation(qpos),c=Math.cos(yaw),s=Math.sin(yaw)
    const tilt=Math.acos(Math.max(-1,Math.min(1,up)))*180/Math.PI
    if(qpos[2]<.65||tilt>45)failure='Fall'
    return latest={
      qpos,qvel,path,command:Array.from(command),requested:Array.from(requested),
      measured:[c*qvel[0]+s*qvel[1],c*qvel[1]-s*qvel[0],qvel[5]],
      time:tick*dt,tick,tilt,yaw,failure,policyMs,stepMs
    }
  }
  function reset(){
    sim.reset()
    policy.reset()
    tick=0
    failure=null
    return read(new Float32Array(122),[0,0,0],[0,0,0])
  }
  async function step(raw,diagnostics=false){
    if(failure)throw Error('Reset the simulation before continuing')
    const start=performance.now(),request=bounded(raw)
    const p=sim.qpos,v=sim.qvel
    const x=p[0],y=p[1],{yaw}=orientation(p)
    for(let i=0;i<29;i++){q[i]=p[sim.qidx[i]];qd[i]=v[sim.vidx[i]]}
    const result=await policy.step(q,qd,p.slice(3,7),v.slice(3,6),request)
    const after=performance.now()
    const path=project(result.points,x,y,yaw)
    sim.step(result.target)
    tick++
    const frame=read(path,result.command,request,after-start,performance.now()-start)
    if(diagnostics)Object.assign(frame,{input:result.input,action:result.action,target:result.target})
    return frame
  }
  reset()
  return {get state(){return latest},step,reset,async dispose(){sim.dispose();await policy.dispose()}}
}
