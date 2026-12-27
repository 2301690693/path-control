// This site is entirely static. Each tab creates one local physics and inference worker.
// Frames may be coalesced if WebGL is slow. Policy and physics updates are never dropped.
export async function createViewer(container,onState,onFailure,onProgress){
  if(!window.WebAssembly||!window.Worker)throw Error('This browser needs WebAssembly and Web Workers.')
  let scene=null,latest=null,stopped=false,ready=false,animation=0
  let lastUI=0,lastRender=0,lastWindow=0,frames=0,fps=0,lastPaused=true
  const worker=new Worker(new URL('./live/worker.js',import.meta.url),{type:'module',name:'Path Control'})
  let resolve,reject
  const loaded=new Promise((ok,no)=>{resolve=ok;reject=no})
  let timeout
  function watchdog(){
    clearTimeout(timeout)
    timeout=setTimeout(()=>failure(Error('Startup timed out. Check your connection and try again.')),90000)
  }
  function dispose(){
    if(stopped)return
    stopped=true
    clearTimeout(timeout)
    worker.terminate()
    cancelAnimationFrame(animation)
    container.removeEventListener('webglcontextlost',lost,true)
    scene?.dispose()
    scene=null
  }
  function lost(e){e.preventDefault();failure(Error('The graphics context was lost. Restart the simulation.'))}
  function failure(e){
    if(stopped)return
    dispose()
    if(ready)onFailure(e);else reject(e)
  }
  function draw(time){
    animation=0
    if(stopped||!latest||!scene)return
    const frame=latest
    try{
      scene.draw(frame)
      frames++
      if(!lastWindow||frame.paused||lastPaused||time-lastRender>500){
        fps=0;frames=0;lastWindow=time
      }else if(time-lastWindow>=900){
        fps=frames*1000/(time-lastWindow)
        frames=0;lastWindow=time
      }
      lastRender=time
      if(time-lastUI>=85||frame.paused||lastPaused||frame.tick===0||frame.failure){
        onState({...frame,fps})
        lastUI=time
      }
      lastPaused=frame.paused
    }catch(e){failure(e)}
  }
  function schedule(){
    if(!animation&&ready&&!stopped)animation=requestAnimationFrame(draw)
  }
  worker.onerror=e=>failure(Error(e.message||'The browser could not initialize the simulation worker.'))
  worker.onmessageerror=()=>failure(Error('The simulation worker could not transfer a frame.'))
  worker.onmessage=({data})=>{
    if(stopped)return
    if(data.kind==='loading'){watchdog();onProgress(.04+data.fraction*.92);return}
    if(data.kind==='error'){failure(Error(data.message));return}
    if(!data.frame)return
    latest=data.frame
    if(data.kind==='ready'){resolve();return}
    schedule()
  }
  watchdog()
  onProgress(.02)
  const visuals=import('./live/render/view.js').then(m=>m.createScene(container)).then(created=>{
    if(stopped){created.dispose();return}
    scene=created
  })
  try{
    await Promise.all([loaded,visuals])
    clearTimeout(timeout)
    onProgress(1)
    container.addEventListener('webglcontextlost',lost,true)
    scene.draw(latest)
    onState({...latest,fps:0})
    ready=true
  }catch(err){dispose();throw err}
  return {
    control(msg){
      if(stopped)return
      if(msg.view||'path'in msg||'trail'in msg){
        scene.control(msg)
        return
      }
      if(msg.key==='r'||msg.route){
        scene.control({key:'r'})
        latest=null
        lastWindow=0
      }
      worker.postMessage(msg)
    },
    dispose
  }
}
