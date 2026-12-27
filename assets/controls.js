import {createViewer} from './engine.js'

export function setupDemo(icon){
 const $=s=>document.querySelector(s)
 const box=$('#console'), view=$('#render'),launch=$('#launch'),start=launch.querySelector('button')
 const pause=$('#simPause'),enlarge=$('#enlarge')
 const keyBtns=[...document.querySelectorAll('.pad button')]
 const mode=$('#routeMode'),speed=$('#pace'),loading=$('.loading')
 const controls=[pause,$('#reset'),$('#stop'),$('#path'),$('#trail'),speed,mode]
 const pressed=new Set()
 const dirs={arrowup:'w',arrowleft:'a',arrowright:'d',arrowdown:'s'}
 let viewer,busy=false,visible=false,paused=true,active=false,orientation=null
 let chain=Promise.resolve(),inPreset=false
 function showState(s){
   if(!s)return
   paused=!!s.paused
   $('#rate').textContent=paused||!s.rate?'– Hz':Math.round(s.rate)+' Hz'
   $('#fps').textContent=paused||!s.fps?'– fps':Math.round(s.fps)+' fps'
   $('#rate').title='Control updates per second · '+s.avgMs.toFixed(2)+' ms per policy evaluation (smoothed)'
   $('#drive').classList.toggle('fallen',!!s.failure)
   inPreset=!!s.route
   if(mode.value!==s.route)mode.value=s.route
   mode.classList.toggle('tracking',inPreset)
   speed.disabled=inPreset
   $('#timer').textContent=s.time.toFixed(2)+' s'
   $('#runstate').textContent=s.failure?'Fall detected · Reset':paused?'Paused':'Running'
   ;['vx','vy','wz'].forEach((k,i)=>$('#'+k).textContent=s.measured[i].toFixed(2))
   if(pause.dataset.paused!==String(paused)){
     pause.dataset.paused=paused
     pause.innerHTML=icon(paused?'play':'pause')
     pause.title=(paused?'Resume':'Pause')+' motion (P)'
     pause.setAttribute('aria-label',pause.title)
   }
 }
 function enable(on){
   controls.forEach(b=>b.disabled=!on)
   launch.hidden=on
   $('#performance').hidden=!on
   $('#drive').hidden=!on
   box.classList.toggle('active',on)
   active=on
 }
 function fail(err){
   console.error(err)
   viewer?.dispose()
   viewer=null
   view.replaceChildren()
   enable(false)
   pressed.clear()
   paint()
   const reason=String(err?.message||err)
   $('#issue').textContent=/WebGL|context|graphics/i.test(reason)?'WebGL 2 is unavailable. Enable graphics acceleration and retry.':('Could not start the simulation. '+reason.slice(0,140))
   loading.hidden=true
   start.hidden=false
   $('#loadSize').hidden=true
 }
 function send(msg){
   const instance=viewer
   if(!instance)return
   chain=chain.then(async()=>{
    if(viewer===instance)await viewer.control(msg)
   }).catch(fail)
   return chain
 }
 async function begin(){
   if(busy)return
   if(viewer){box.focus({preventScroll:true});if(paused)send({paused:false});return}
   busy=start.disabled=true
   $('#issue').textContent=''
   loading.hidden=false
   start.hidden=true
   $('#loadSize').hidden=true
   const report=f=>{
     $('#progress').value=f
     $('#progressText').textContent=f<.95?'Loading physics and policy · '+Math.round(f*100)+'%':'Preparing the first step…'
   }
   report(0)
   try{
     viewer=await createViewer(view,showState,fail,report)
     $('#path').checked=$('#trail').checked=true
     enable(true)
     box.focus({preventScroll:true})
     if(!document.hidden&&visible)await send({paused:false})
     else if(!document.hidden)pendingStart=true
   }catch(e){fail(e)}
   finally{busy=start.disabled=false}
 }
 let pendingStart=false
 start.onclick=()=>{box.scrollIntoView({block:'center'});begin()}
 $('#try').onclick=()=>{begin();requestAnimationFrame(()=>box.scrollIntoView({block:'center'}));return false}
 const observer=new IntersectionObserver(entries=>{
  visible=entries[0].intersectionRatio>.08
  if(visible&&active&&pendingStart&&!document.hidden){pendingStart=false;send({paused:false})}
  if(!visible&&active)release(true)
 },{threshold:[.08,.25]})
 observer.observe(box)
 function paint(){keyBtns.forEach(b=>b.classList.toggle('on',pressed.has(b.dataset.key)))}
 function drive(){
  paint()
  const down=key=>+pressed.has(key)
  send({velocity:[down('w')*Number($('#pace').value)-down('s')*.7,(down('a')-down('d'))*.65,down('q')-down('e')]})
 }
 function release(freeze=false){
  pressed.clear()
  paint()
  if(active)send(inPreset&&freeze?{paused:true}:{velocity:[0,0,0],paused:freeze})
 }
 function reset(){
   pressed.clear()
   paint()
   send({key:'r'})
 }
 function pauseToggle(){if(paused)send({paused:false});else release(true)}
 mode.onchange=()=>{
  pressed.clear()
  paint()
  if(mode.value)send({route:mode.value})
  else send({velocity:[0,0,0]})
  box.focus({preventScroll:true})
 }
 $('#pace').onchange=()=>{if(pressed.has('w'))drive();box.focus({preventScroll:true})}
 $('#stop').onclick=()=>release()
 $('#reset').onclick=reset
 pause.onclick=pauseToggle
 for(const id of ['path','trail'])$('#'+id).onchange=e=>send({[id]:e.target.checked})
 keyBtns.forEach(b=>{
   const k=b.dataset.key
   b.onpointerdown=e=>{
     if(e.button!==0)return
     e.preventDefault()
     b.setPointerCapture(e.pointerId)
     box.focus({preventScroll:true})
     pressed.add(k)
     drive()
   }
   b.onlostpointercapture=b.onpointerup=b.onpointercancel=()=>{if(pressed.delete(k))drive()}
   b.oncontextmenu=e=>e.preventDefault()
   b.onclick=e=>{
     if(e.detail===0&&!e.pointerType){
       pressed.add(k);drive()
       setTimeout(()=>{if(pressed.delete(k))drive()},1000)
     }
   }
 })
 function handleKeys(e){
   const lifted=dirs[e.key.toLowerCase()]||e.key.toLowerCase()
   if(e.type==='keyup'&&pressed.delete(lifted)){drive();return}
   if(!active||!visible||e.ctrlKey||e.metaKey||e.altKey||$('dialog[open]'))return
   if(e.target.matches('textarea,select,input:not([type=checkbox]),[contenteditable=true]'))return
   const key=e.key.toLowerCase(),k=dirs[key]||key
   if(!['w','s','a','d','q','e',' ','r','p'].includes(k))return
   if(k===' '&&e.target.matches('button,input')&&!pressed.size&&e.target.matches(':focus-visible'))return
   e.preventDefault()
   if(e.repeat)return
   if(e.type==='keyup')return
   if(k===' ')release()
   else if(k==='p')pauseToggle()
   else if(k==='r')reset()
   else{pressed.add(k);drive()}
 }
 document.addEventListener('keydown',handleKeys)
 document.addEventListener('keyup',handleKeys)
 window.addEventListener('blur',()=>{if(active)release(true)})
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)release(true)})
 new MutationObserver(()=>{if(active&&$('dialog[open]'))release(true)}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
 window.addEventListener('pagehide',()=>{if(active)release(true)})
 view.onpointerdown=e=>{
   if(!active||!e.isPrimary)return
   view.setPointerCapture(e.pointerId)
   orientation={x:e.clientX,y:e.clientY}
   box.focus({preventScroll:true})
 }
 view.onpointermove=e=>{
   if(!orientation||!e.isPrimary||!view.hasPointerCapture(e.pointerId))return
   send({view:'orbit',dx:e.clientX-orientation.x,dy:e.clientY-orientation.y})
   orientation={x:e.clientX,y:e.clientY}
 }
 view.onlostpointercapture=()=>orientation=null
 view.ondragstart=e=>e.preventDefault()
 view.addEventListener('wheel',e=>{
   if(!active||!(box.contains(document.activeElement)||document.fullscreenElement))return
   e.preventDefault()
   send({view:'zoom',dx:0,dy:Math.max(-360,Math.min(360,e.deltaY))})
 },{passive:false})
 enlarge.onclick=async()=>{
   if(document.fullscreenElement)await document.exitFullscreen()
   else if(box.classList.contains('expanded'))box.classList.remove('expanded')
   else{try{await box.requestFullscreen()}catch{box.classList.add('expanded')}}
 }
 document.addEventListener('keydown',e=>{if(e.key==='Escape')box.classList.remove('expanded')})
 enable(false)
}
