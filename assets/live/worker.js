// A fixed simulated timestep is independent of display rate and wall-clock speed.
import {createSimulation,dt,bounded} from './simulation.js'
import {scenarios} from './scenarios.js'

let sim,paused=true,request=[0,0,0],route='',error=false
let pending=[],timer=null,working=false,next=0,rate=0,avgMs=0,firstTick=0,firstWall=0
const period=dt*1000
function publish(kind='frame'){
  postMessage({kind,frame:{...sim.state,request,paused,route,rate,avgMs}})
}
function interrupt(err){
  if(error)return
  clearTimeout(timer)
  error=true
  console.error(err)
  postMessage({kind:'error',message:String(err?.message||err).slice(0,280)})
}
function rebase(){
  firstWall=next=performance.now()
  firstTick=sim.state.tick
  rate=avgMs=0
}
function commands(){
  if(!pending.length)return
  const wasPaused=paused
  let restart=false
  for(const msg of pending){
    if(msg.key==='r'||msg.route){
      if(msg.route&&!Object.hasOwn(scenarios,msg.route))continue
      sim.reset()
      restart=true
      request=[0,0,0]
      route=msg.route||''
      paused=!route
    }
    if(msg.velocity){
      request=bounded(msg.velocity)
      paused=false
      route=''
    }
    if(typeof msg.paused==='boolean')paused=msg.paused
    if(sim.state.failure)paused=true
  }
  pending=[]
  if(wasPaused!==paused||restart)rebase()
  publish()
}
function schedule(){
  clearTimeout(timer)
  timer=null
  if(!paused&&!error)timer=setTimeout(loop,Math.max(0,next-performance.now()))
}
async function loop(){
  if(working||paused||error)return
  working=true
  try{
    const f=await sim.step(route?scenarios[route].at(sim.state.time):request)
    const now=performance.now()
    avgMs=avgMs*.9+f.policyMs*.1
    if(now-firstWall>=600){
      rate=(f.tick-firstTick)*1000/(now-firstWall)
      firstTick=f.tick
      firstWall=now
    }
    // Limit catch-up to one tick. Never skip a policy update or a physics step.
    next=Math.max(now,next+period)
    if(f.failure||(route&&f.time>=scenarios[route].duration)){
      paused=true
      request=[0,0,0]
      route=''
    }
    publish()
    commands()
  }catch(e){interrupt(e)}
  finally{working=false;schedule()}
}
self.onmessage=({data})=>{
  if(error||!sim)return
  pending.push(data)
  if(working)return
  try{commands();schedule()}catch(e){interrupt(e)}
}
async function boot(){
  let reported=-1
  sim=await createSimulation(fraction=>{
    const pct=Math.floor(fraction*100)
    if(pct>reported){postMessage({kind:'loading',fraction});reported=pct}
  })
  // Pay the first inference cost before control starts. Discard the warm-up step.
  await sim.step([0,0,0])
  sim.reset()
  publish('ready')
}
boot().catch(interrupt)
