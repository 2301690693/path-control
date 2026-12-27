const $=s=>document.querySelector(s)
const all=s=>[...document.querySelectorAll(s)]
async function readCSV(key){
 const res=await fetch('assets/data/'+key+'.csv')
 if(!res.ok)throw new Error('Telemetry unavailable')
 const lines=(await res.text()).trim().split(/\r?\n/)
 const names=lines.shift().split(',')
 return lines.map(line=>{
  const values=line.split(',')
  return Object.fromEntries(names.map((n,i)=>[n,values[i]]))
 })
}
const metrics=[
 ['ev_mps','Planar velocity','m/s',.6,3],
 ['epsi_deg','Heading','°',20,2],
 ['epose_cm','Body position','cm',12,2],
 ['evel_mps','Body velocity','m/s',1,3]
]
export async function setupResults(bind){
 let rows
 try{rows=await readCSV('paired')}catch{$('#point').textContent='Please reload to view the paired data.';return}
 const C=new Map(rows.filter(r=>r.stage==='C').map(r=>[r.name,r]))
 const pairs=rows.filter(r=>r.stage==='B').map(r=>[r,C.get(r.name)])
 function draw(index){
   const [key,title,unit,max,decimals]=metrics[index]
   const coords=pairs.map(([b,c])=>[+b[key],+c[key],b.name.replace('lattice__','')])
   const count=coords.filter(([b,c])=>b>c).length
   $('#metricTitle').textContent=title+' error ('+unit+')'
   $('#summary').textContent=count+' of '+pairs.length+' lower in C'
   const desc=$('#point')
   const x=v=>53+v/max*348,y=v=>298-v/max*274
   let svg='<svg viewBox="0 0 423 345" role="img" tabindex="0" aria-label="Paired '+title.toLowerCase()+' errors. '+count+' of 100 improve. Use arrow keys to inspect values." style="font:12px Inter;fill:#526473"><path d="M53 298H401V24Z" fill="#e1f6f1"/>'
   for(let i=0;i<=4;i++){
     const value=+(max*i/4).toFixed(3),a=x(value),b=y(value)
     svg+='<path stroke="#cdd9df" stroke-opacity=".68" d="M53 '+b+'H401M'+a+' 24V298"/>'
     svg+='<text x="'+a+'" y="317" text-anchor="middle">'+value+'</text><text x="45" y="'+(b+4)+'" text-anchor="end">'+value+'</text>'
   }
   svg+='<path stroke="#7f949f" stroke-width="1.5" stroke-dasharray="5 5" d="M53 298L401 24"/><text x="227" y="338" text-anchor="middle">Stage B · Distilled</text><text text-anchor="middle" transform="translate(13 161) rotate(-90)">Stage C · Optimized</text>'
   for(const [a,b] of coords)svg+='<circle cx="'+x(a)+'" cy="'+y(b)+'" r="4" fill="'+(b<a?'#008c80':'#d77c28')+'" fill-opacity=".67" stroke="white" stroke-width=".8"/>'
   $('#scatter').innerHTML=svg+'</svg>'
   const points=all('#scatter circle'),chart=$('#scatter svg')
   let selected=-1
   const show=i=>{
     points[selected]?.classList.remove('active')
     selected=i
     if(i<0){desc.textContent='Each dot is one trajectory. Points below the diagonal favor Stage C.';return}
     points[i].classList.add('active')
     const [b,c,name]=coords[i]
     desc.textContent=name+'   ·   B   '+b.toFixed(decimals)+' '+unit+'    →    C   '+c.toFixed(decimals)+' '+unit
   }
   show(-1)
   chart.onpointermove=chart.onpointerdown=e=>{
     const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.getScreenCTM().inverse())
     let closest=-1,best=24
     coords.forEach(([a,b],i)=>{const d=Math.hypot(p.x-x(a),p.y-y(b));if(d<best){best=d;closest=i}})
     if(closest!==selected)show(closest)
   }
   chart.onpointerleave=e=>{if(e.pointerType==='mouse')show(-1)}
   chart.onkeydown=e=>{
     if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key))return
     e.preventDefault()
     show((selected<0?0:selected+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1)+coords.length)%coords.length)
   }
 }
 bind('#metrics button',draw)
 draw(0)
}

const trials=[
 ['fixed',16,'The robot faces one direction as it steps forward, left, backward and right. Each side is 3.2 m.'],
 ['turn',20,'Each 2.4 m side takes three seconds. The robot then turns 90° in place over two seconds.'],
 ['run',18,'The speed command rises to 3 m/s and returns to zero. Measured speed is projected onto the robot’s heading. The policy has no explicit gait switch.'],
 ['walk-0.8',12,'Qualitative comparison at matched target speeds. The two controllers have different robot models and joint gains.'],
 ['walk-1.0',12,'Qualitative comparison at matched target speeds. The two controllers have different robot models and joint gains.']
]
const mint='#69f1d6',white='#e5eef5',gold='#ffb962'
function line(ctx,points,color,width=1,dash=[]){
 if(!points.length)return
 ctx.beginPath()
 ctx.setLineDash(dash)
 ctx.moveTo(...points[0])
 for(let i=1;i<points.length;i++)ctx.lineTo(...points[i])
 ctx.strokeStyle=color
 ctx.lineWidth=width
 ctx.stroke()
 ctx.setLineDash([])
}
function dot(ctx,[x,y],color,r){
 ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI)
 ctx.fillStyle=color;ctx.fill()
}
export function setupExperiments(bind,update){
 const video=$('#route'),slider=$('#seek'),canvas=$('#chart'),ctx=canvas.getContext('2d')
 let index=0,speed=0,last=-1,W=1,H=1
 const data={}
 async function load(i){
   if(i>=3||data[i])return
   const rows=await readCSV(trials[i][0])
   data[i]=rows.map(r=>i===2?[+r.time_s,+r.actual_heading_forward_mps,+r.command_forward_mps]:
     [+r.x_world_m,+r.y_world_m,+r.reference_x_world_m,+r.reference_y_world_m,+r.yaw_unwrapped_rad])
   last=-1
   draw()
 }
 function resize(){
   const bounds=canvas.getBoundingClientRect()
   W=bounds.width;H=bounds.height
   canvas.width=W*2;canvas.height=H*2
   ctx.setTransform(2,0,0,2,0,0)
   last=-1
   draw()
 }
 function draw(){
   const t=video.currentTime,d=trials[index][1],samples=data[index]
   const step=Math.round(50*t)
   if(last===step)return
   last=step
   slider.value=t
   $('#stamp').value=t.toFixed(2)+' / '+d+' s'
   if(!samples||!W||!H)return
   const n=Math.min(samples.length-1,step),v=samples[n]
   ctx.clearRect(0,0,W,H)
   ctx.lineJoin='round'
   ctx.lineCap='round'
   ctx.font='12px Inter, sans-serif';ctx.fillStyle='#bed0da'
   if(index===2){
     const x=a=>26+(W-40)*a/18,y=b=>H-32-(H-60)*b/3
     for(let j=0;j<=3;j++){
       line(ctx,[[26,y(j)],[W-14,y(j)]],'#344857')
       ctx.fillText(j,7,y(j)+4)
     }
     for(let j=0;j<=18;j+=3)ctx.fillText(j+'s',x(j)-8,H-5)
     line(ctx,samples.map(([a,,b])=>[x(a),y(b)]),white,1.8,[6,5])
     line(ctx,samples.slice(0,n+1).map(([a,b])=>[x(a),y(b)]),mint,2)
     line(ctx,[[x(v[0]),15],[x(v[0]),H-26]],'#a7bbcb',1)
     dot(ctx,[x(v[0]),y(v[1])],mint,4)
     $('#value').textContent=v[1].toFixed(2)+' m/s'
   }else{
     const side=index?2.4:3.2,sz=Math.min(W,H)*.72,deep=sz/side
     const xy=(x,y)=>[(W-sz)/2+x*deep,(H+sz)/2-y*deep]
     const extra=side*.115
     for(let p=0;p<=4;p++){
       const q=side*p/4
       line(ctx,[xy(q,-extra),xy(q,side+extra)],'#334758')
       line(ctx,[xy(-extra,q),xy(side+extra,q)],'#334758')
     }
     line(ctx,samples.map(r=>xy(r[2],r[3])),white,1.7,[6,6])
     line(ctx,samples.slice(0,n+1).map(r=>xy(r[0],r[1])),mint,2.4)
     const p=xy(v[0],v[1])
     dot(ctx,xy(v[2],v[3]),white,3)
     ctx.save();ctx.translate(...p);ctx.rotate(-v[4])
     line(ctx,[[0,0],[21,0]],gold,2.4)
     line(ctx,[[16,-4],[22,0],[16,4]],gold,2.4)
     ctx.restore()
     dot(ctx,p,'#142636',5);dot(ctx,p,mint,3.5)
     $('#value').textContent=(v[4]*180/Math.PI).toFixed(1)+'°'
   }
 }
 function frame(){draw();if(!video.paused)requestAnimationFrame(frame)}
 video.addEventListener('play',frame)
 video.addEventListener('seeked',draw)
 slider.oninput=()=>{if(!video.getAttribute('src'))video.src=video.dataset.src;video.currentTime=+slider.value;draw()}
 function choose(i){
   index=i
   last=-1
   const [id,d,description]=trials[i]
   const compare=i>=3
   $('.scope').classList.toggle('compare',compare)
   $('.gaits').hidden=!compare
   $('.trace').hidden=$('#raw').hidden=compare
   $('#vector').hidden=i===2
   $('#quantity').textContent=i===2?'Forward speed':'Body heading'
   if(!compare)$('#raw').href='assets/data/'+id+'.csv'
   $('#trialText').textContent=description
   slider.max=d
   update(video,id)
   resize()
   load(i)
 }
 bind('#experiments button',i=>choose(i===3?3+speed:i))
 bind('.speed button',i=>{speed=i;choose(3+i)})
 new ResizeObserver(resize).observe(canvas)
 load(0)
}
