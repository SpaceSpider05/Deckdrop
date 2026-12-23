(()=>{
const $=id=>document.getElementById(id), lab=$('lab')
const songs=[
 ['Glass Skies',112,'8A',3,220,'#8ddbd1'],
 ['Blue Motion',116,'9A',4,164.81,'#a290ff'],
 ['After Hours',120,'9B',6,196,'#ffbb8d'],
 ['Echo Lines',124,'10B',7,146.83,'#e1adff'],
 ['Night Shift',128,'10A',8,246.94,'#ff8f9e'],
 ['First Light',132,'11A',9,185,'#d3ef75']
].map(([title,bpm,key,level,hz,color],id)=>({title,bpm,key,level,hz,color,id,duration:64*60/bpm}))
const positions=[0,.25,.625,.875], rate=22050
// Render sixteen bars of original percussion, bass and arpeggios. The same samples drive the waveform.
function render(t){
 if(t.pcm)return
 const pcm=t.pcm=new Float32Array(Math.ceil(t.duration*rate))
 const peaks=t.peaks=new Float32Array(192),tau=Math.PI*2
 const scale=t.key.endsWith('A')?[0,3,7,10,12,15]:[0,4,7,11,12,16]
 const notes=scale.map(n=>t.hz*2**(n/12))
 const beat=60/t.bpm
 let seed=t.id+1
 for(let i=0;i<pcm.length;i++){
  const time=i/rate,b=time/beat,step=Math.floor(b*2),bar=Math.floor(b/4)
  const x=(b%1)*beat,y=(b%.5)*beat,part=Math.floor(b)
  const drop=bar>=4&&bar<10,br=bar>=10&&bar<14
  const kick=br?0:.53*Math.sin(tau*(48*x+2.8*(1-Math.exp(-x*48))))*Math.exp(-x*11)
  seed=(1664525*seed+1013904223)>>>0
  const noise=(seed/2147483648-1)
  const hat=noise*(step%2?.14:.05)*Math.exp(-y*65)
  const clap=part%2&&!br?noise*.16*Math.exp(-x*24):0
  const root=t.hz*[1,.75,.89,.667][bar%4]
  const bass=bar<2||br?0:.24*Math.sin(tau*root*.375*y)*Math.exp(-y*10)*Math.min(1,y*240)
  const f=notes[(step*(t.id%2?5:1)+[0,2,4,1][bar%4])%6]
  const pluck=(Math.sin(tau*f*y)+.27*Math.sin(tau*2*f*y))*Math.min(1,y*165)*Math.exp(-y*(br?9:16))
  const pad=(Math.sin(tau*root*time)+Math.sin(tau*root*1.5*time))*.048*Math.sin(Math.PI*(b%4)/4)
  const gain=drop?.25:br?.18:.095
  const sample=(kick+hat+clap+bass+gain*pluck+pad)*.65*Math.min(1,time*100,(t.duration-time)*10)
  pcm[i]=sample
  const slot=Math.floor(i/pcm.length*peaks.length)
  peaks[slot]=Math.max(peaks[slot],Math.abs(sample))
 }
}
let audio,source,started=0,offset=0,raf,active=2,set=[0,2,3,5],theme=0,drag=null
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const position=()=>source?Math.min(songs[active].duration,audio.currentTime-started):offset
function paint(){
 const t=songs[active],p=position(),progress=p/t.duration
 if(lab.classList.contains('live'))lab.style.setProperty('--amp',t.peaks[Math.min(191,Math.floor(progress*192))]*1.8)
 const canvas=$('wave3'),ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height
 ctx.clearRect(0,0,w,h)
 const color=getComputedStyle(lab).getPropertyValue('--tone')
 for(let i=0;i<192;i++){
 const height=Math.min(h-12,t.peaks[i]*220+4)
 ctx.fillStyle=i/192<progress?color:'#c2affb'
 ctx.fillRect(i*w/192,(h-height)/2,4.8,height)
 }
 positions.forEach((v,i)=>{ctx.fillStyle=['#71f5dd','#c0fc67','#ffb86b','#fa93e7'][i];ctx.fillRect(v*w,0,4,48)})
 ctx.fillStyle='white';ctx.fillRect(progress*(w-3),0,3,h)
 $('timer3').textContent=clock(p)+' / '+clock(t.duration)
 $('seek3').value=progress*1000
 $('seek3').setAttribute('aria-valuetext',$('timer3').textContent)
}
function tick(){
 paint()
 if(source)raf=requestAnimationFrame(tick)
}
function state(){
 lab.classList.toggle('live',!!source)
 $('play3').textContent=source?'Ⅱ':'▶'
 $('play3').setAttribute('aria-label',source?'Pause':'Play')
 for(const b of $('samples').querySelectorAll('.listen')){
  const playing=Number(b.dataset.i)===active&&source
  b.firstChild.textContent=playing?'Ⅱ':'▶'
  const label=(playing?'Pause ':'Play ')+songs[b.dataset.i].title
  b.title=label;b.setAttribute('aria-label',label)
 }
}
function pause(){
 if(source){
 offset=position();source.onended=null;source.stop();source.disconnect();source=null
 }
 cancelAnimationFrame(raf);state();paint()
}
function play(){
 const t=songs[active]
 try{
 audio??=new AudioContext()
 audio.resume()
 if(offset>=t.duration-.02)offset=0
 if(!t.buffer){t.buffer=audio.createBuffer(1,t.pcm.length,rate);t.buffer.copyToChannel(t.pcm,0)}
 const buffer=t.buffer
 source=audio.createBufferSource();source.buffer=buffer;source.connect(audio.destination)
 source.onended=()=>{const i=set.indexOf(active);pause();offset=0;paint();if(i>=0&&i<set.length-1)select(set[i+1],true)}
 started=audio.currentTime-offset
 source.start(0,offset);state();tick()
 }catch{source=null;state();$('tip3').textContent='Audio unavailable. Try a browser with Web Audio enabled.'}
}
function seek(f){
 const resume=!!source
 pause();offset=songs[active].duration*f;paint();if(resume)play()
}
function select(id,resume=false){
 if(songs[active].pcm)pause()
 active=id;offset=0
 const t=songs[id];render(t)
 lab.style.setProperty('--cover',t.color)
 lab.style.setProperty('--beat',60/t.bpm+'s')
 $('now').textContent=t.title
 $('spec').textContent=t.bpm+' BPM   ·   '+t.key+'   ·   Energy '+t.level
 rows();paint()
 if(resume)play()
}
function move(n){
 const list=set.includes(active)?set:songs.map(t=>t.id)
 select(list[(list.indexOf(active)+n+list.length)%list.length],!!source)
}
function button(text,label,fn){
 const b=document.createElement('button');b.textContent=text;b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;return b
}
function reorder(from,to){
 if(from===to)return
 const [id]=set.splice(from,1);set.splice(to,0,id);rows()
 $('tip3').textContent=songs[id].title+' moved to position '+(to+1)+'.'
}
function rows(){
 $('samples').replaceChildren();$('set3').replaceChildren()
 for(const t of songs){
 const row=document.createElement('div');row.className='sample3'
 const selected=active===t.id,inSet=set.includes(t.id)
 const listen=button('',(selected&&source?'Pause ':'Play ')+t.title,()=>selected?$('play3').click():select(t.id,true))
 listen.dataset.i=t.id;listen.className='listen'
 listen.setAttribute('aria-current',String(selected))
 listen.innerHTML='<i>▶</i><b>'+t.title+'</b><span>'+t.bpm+' BPM</span><small>'+t.key+'</small>'
 const add=button(inSet?'✓':'+',(inSet?'Remove ':'Add ')+t.title,()=>{
 if(inSet)set=set.filter(i=>i!==t.id);else set.push(t.id)
 rows();$('tip3').textContent=t.title+(inSet?' removed.':' added.')
 })
 add.className='add3';add.setAttribute('aria-pressed',String(inSet))
 row.append(listen,add);$('samples').append(row)
 }
 set.forEach((id,i)=>{
 const t=songs[id],row=document.createElement('div');row.className='slot3';row.draggable=true
 row.style.setProperty('--i',i)
 row.ondragstart=e=>{drag=i;e.dataTransfer.setData('text/plain',String(i))}
 row.ondragend=()=>drag=null
 row.ondragover=e=>{if(drag!==null)e.preventDefault()}
 row.ondrop=e=>{e.preventDefault();if(drag!==null)reorder(drag,i);drag=null}
 const title=button('', 'Play '+t.title+' in set',()=>select(id,true))
 title.draggable=true;title.style.cursor='grab'
 title.innerHTML='<span>0'+(i+1)+'</span>'+t.title+'<i style="--level:'+t.level+'"></i>'
 const up=button('↑','Move '+t.title+' up',()=>reorder(i,i-1)),down=button('↓','Move '+t.title+' down',()=>reorder(i,i+1))
 up.disabled=!i;down.disabled=i===set.length-1
 row.append(title,up,down);$('set3').append(row)
 })
 $('length3').textContent=set.length+' tracks · '+clock(set.reduce((s,i)=>s+songs[i].duration,0))
 state()
}
$('play3').onclick=()=>source?pause():play()
$('back3').onclick=()=>move(-1);$('next3').onclick=()=>move(1)
$('seek3').oninput=e=>seek(+e.target.value/1000)
Array.from($('pads').children).forEach((b,i)=>b.onclick=()=>seek(positions[i]))
$('build3').onclick=()=>{
 if(set.length<2){$('tip3').textContent='Add at least two tracks with + first.';return}
 const curve=$('curve3').selectedIndex
 set.sort((a,b)=>songs[a].level-songs[b].level||songs[a].bpm-songs[b].bpm)
 if(curve===1)set=set.filter((_,i)=>i%2===0).concat(set.filter((_,i)=>i%2===1).reverse())
 if(curve===2)set.reverse()
 select(set[0],!!source)
 $('tip3').textContent='Set ready. Press play or adjust the order.'
}
function skin(i){
 theme=i;lab.dataset.theme=i;$('skin').textContent='Theme · '+['Midnight','Ocean','Ember'][i];paint()
}
$('skin').onclick=()=>skin((theme+1)%3)
$('compact').onclick=()=>{
 const on=lab.classList.toggle('compact')
 $('compact').setAttribute('aria-pressed',String(on));$('compact').textContent=on?'Expand':'Mini'
}
$('resetLab').onclick=()=>{
 if(lab.classList.contains('compact'))$('compact').click()
 set=[0,2,3,5];$('curve3').selectedIndex=0;select(2);skin(0)
 $('tip3').textContent='Use + to add tracks. Drag or use arrows to reorder.'
}
lab.onkeydown=e=>{
 if(e.target.matches('select,input'))return
 if(/^[1-4]$/.test(e.key))seek(positions[+e.key-1])
 if(e.key==='m')$('compact').click()
}
window.addEventListener('pagehide',pause)
$('resetLab').click()
})()
