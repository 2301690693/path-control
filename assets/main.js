import {setupResults,setupExperiments} from './plots.js'
import {setupDemo} from './controls.js'
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)]
const icons={
 file:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h5',
 pad:'M8 5h8c3 0 4 2 5 6l1 5c.5 3-2.6 4-4.3 2l-2.5-3H8.8l-2.5 3c-1.7 2-4.8 1-4.3-2l1-5c1-4 2-6 5-6Z M6 10h4 M8 8v4 M15.5 11h.01 M18 9h.01',
 out:'M6 18 18 6M6 6h12v12',menu:'M3 7h18 M3 17h18',x:'M5 5l14 14 M5 19 19 5',
 play:'M6 4Q6 2.5 7.5 3.3L21 11.2Q22 12 21 12.8L7.5 20.7Q6 21.5 6 20Z',pause:'M5 3h5v18H5zM14 3h5v18h-5z',
 expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
 reset:'M3 11a9 9 0 1 1 2.5 7 M3 5v6h6',
 undo:'M3 10h11a6 6 0 0 1 0 12 M9 4l-6 6 6 6',redo:'M21 10H10a6 6 0 0 0 0 12 M15 4l6 6-6 6',
 left:'M20 12H4 M11 5l-7 7 7 7',right:'M4 12h16 M13 5l7 7-7 7',up:'M12 20V4 M5 11l7-7 7 7',down:'M12 4v16 M5 13l7 7 7-7',
 download:'M12 3v12 M6 9l6 6 6-6 M3 15v5h18v-5',code:'M7 6l-6 6 6 6 M17 6l6 6-6 6 M14 3l-4 18'
}
function icon(name) {
 const filled=name==='play'||name==='pause'
 return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="'+(filled?'currentColor':'none')+'" stroke="'+(filled?'none':'currentColor')+'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>'
}
all('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon))
const nav=$('#nav'),menu=$('.menu')
function toggle(open){
 nav.classList.toggle('open',open)
 menu.setAttribute('aria-expanded',open)
 menu.innerHTML=icon(open?'x':'menu')
}
menu.onclick=()=>toggle(!nav.classList.contains('open'))
document.addEventListener('click',e=>{if(nav.classList.contains('open')&&!e.composedPath().includes(menu))toggle(false)})
document.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false)})
const links=all('nav a')
function locationChanged(){
 nav.classList.toggle('pinned',scrollY>36)
 links.forEach(a=>{
  const box=$(a.hash).getBoundingClientRect()
  a.classList.toggle('current',box.top<=135&&box.bottom>135)
 })
}
window.addEventListener('scroll',locationChanged,{passive:true})
locationChanged()
function select(btns,i){btns.forEach((b,j)=>b.setAttribute('aria-pressed',i===j))}
function bind(selector,fn){
 const buttons=all(selector)
 buttons.forEach((b,i)=>b.onclick=()=>{select(buttons,i);fn(i)})
}
all('a[href="#deploy"]').forEach(link=>link.onclick=()=>$('#deploy').open=true)
if(location.hash==='#deploy')$('#deploy').open=true

// Only decode a visible clip. A user pause persists when scrolling away.
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
const registry=new Map()
function sync(v){
 const r=registry.get(v)
 if(!r.visible||document.hidden||$('dialog[open]')||!r.playing||(!navigator.onLine&&!v.readyState)){v.pause();return}
 if(v.dataset.src&&!v.getAttribute('src'))v.src=v.dataset.src
 v.play().catch(()=>{})
}
function update(v,src,poster){
 const r=registry.get(v)
 v.removeAttribute('poster')
 if(poster)v.poster='assets/media/'+poster+'.jpg'
 v.src='assets/media/'+src+'.mp4'
 r.playing=true
 sync(v)
}
const io=new IntersectionObserver(list=>{
 for(const entry of list){
  const v=entry.target
  registry.get(v).visible=entry.isIntersecting&&entry.intersectionRatio>.04
  sync(v)
 }
},{threshold:[0,.05,.3]})
all('[data-toggle]').forEach(b=>{
 const v=$('#'+b.dataset.toggle)
 const label=b.getAttribute('aria-label').replace('Play ','')
 const r={visible:false,playing:!reduce}
 registry.set(v,r)
 function show(){
  b.innerHTML=icon(v.paused?'play':'pause')
  b.title=(v.paused?'Play ':'Pause ')+label
  b.setAttribute('aria-label',b.title)
 }
 const toggleVideo=()=>{r.playing=v.paused;sync(v)}
 v.addEventListener('play',show)
 v.addEventListener('pause',show)
 v.addEventListener('click',toggleVideo)
 v.style.cursor='pointer'
 b.onclick=toggleVideo
 io.observe(v)
})
const teaser=$('#teaser'),shots=all('#shots button')
let shot=0
function changeShot(i){
 shot=i
 select(shots,i)
 const key=['results','hero','preview'][i]
 teaser.dataset.shot=key
 teaser.setAttribute('aria-label',shots[i].textContent+' in simulation')
 update(teaser,key,key)
}
bind('#shots button',changeShot)
teaser.onended=()=>changeShot((shot+1)%shots.length)
function progress(){
 if(!teaser.paused&&teaser.duration)$('#shots').style.setProperty('--time',teaser.currentTime/teaser.duration)
 requestAnimationFrame(progress)
}
progress()
bind('#motions button',i=>{
 const robot=$('#robot')
 robot.setAttribute('aria-label','Supported hardware trial, '+all('#motions button')[i].textContent.slice(2))
 update(robot,['spin','lateral','backward','forward'][i])
})
const film=$('#film'),dialog=$('#filmDialog'),chapterButtons=all('#chapters button')
const refresh=()=>registry.forEach((_,v)=>sync(v))
function setFilm(short,start=0){
 select(all('.options button'),short?1:0)
 $('#chapters').hidden=short
 const src='assets/media/'+(short?'short':'film')+'.mp4'
 $('#saveFilm').href=src
 if(film.getAttribute('src')!==src){
   film.innerHTML='<track kind="captions" label="English" srclang="en" src="assets/media/'+(short?59:180)+'.vtt">'
   film.src=src
 }
 film.currentTime=start
 film.play().catch(()=>{})
}
all('[data-film]').forEach(btn=>btn.onclick=()=>{
 dialog.showModal()
 refresh()
 setFilm(btn.dataset.film==='short')
})
bind('.options button',i=>setFilm(i===1))
chapterButtons.forEach(b=>b.onclick=()=>setFilm(false,+b.dataset.start))
film.ontimeupdate=()=>{
 const i=chapterButtons.findLastIndex(b=>film.currentTime+.01>=+b.dataset.start)
 chapterButtons.forEach((b,j)=>b.classList.toggle('selected',i===j))
}
$('#diagram').onclick=()=>{$('#fig').showModal();refresh()}
all('dialog').forEach(d=>{
 d.querySelector('.close').onclick=()=>d.close()
 d.addEventListener('click',e=>{
   const r=d.getBoundingClientRect()
   if(e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close()
 })
 d.onclose=()=>{film.pause();refresh()}
})
document.addEventListener('visibilitychange',refresh)
window.addEventListener('online',refresh)
setupDemo(icon)
setupResults(bind)
setupExperiments(bind,update)
