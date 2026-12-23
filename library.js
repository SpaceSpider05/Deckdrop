;(()=>{
const downloadView=document.querySelector('main')
const library=el('main','','library')
library.innerHTML=`
<div class="libtop"><h1>Smart library</h1><span id="scanState" role="status"></span><button id="rescan">↻ Rescan</button><button id="pick" class="green">＋ Add folder</button></div>
<div id="notice" role="status"></div>
<section id="deck">
<div id="artwork"><div class="record"></div></div>
<div class="player">
<div class="trackline"><div><h2 id="trackName">Your next set starts here</h2><span id="byline">Add a folder or download a track to get started.</span></div><div id="stats"></div></div>
<canvas id="timeline" role="slider" tabindex="0" aria-label="Seek through track" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></canvas>
<div class="transport"><button id="previous" aria-label="Previous track">❮</button><button id="toggle" class="green" aria-label="Play or pause">▶</button><button id="next" aria-label="Next track">❯</button><span id="elapsed"></span><span id="volLabel">Volume</span><input id="vol" aria-label="Volume" type="range" min="0" max="100" value="75"></div>
</div></section>
<div class="workspace">
<aside><div class="libcap">Collection</div><div id="groups"></div>
<div class="libcap">Playlists <button id="create" aria-label="New playlist" title="New playlist">＋</button></div>
<div id="lists"></div><p class="hint">Drag tracks onto a playlist or use ＋ to add them.</p>
<details id="sources"><summary>Folders</summary><div id="folderList"></div></details></aside>
<section class="tracks"><div class="tools"><h3 id="groupName"></h3><button id="manage" title="Manage playlist">•••</button>
<input type="search" id="searchLib" placeholder="Search library" aria-label="Search library">
<select id="order" aria-label="Sort tracks"><option value="title">Title</option><option value="artist">Artist</option><option value="bpm">BPM</option><option value="key">Key</option><option value="energy">Energy ↓</option><option value="duration">Length</option><option value="manual">Play order</option></select></div>
<div class="song labels"><span></span><span>Track</span><span>BPM</span><span>Key</span><span>Energy</span><span>Time</span><span></span></div>
<div id="songs" tabindex="0" role="region" aria-labelledby="groupName"></div></section>
<aside class="related"><div class="libcap">Mix next</div><p class="hint">Compatible keys within 6% of the selected tempo</p><div id="matches"></div></aside>
</div>
<div class="libfoot">BPM and Camelot keys are estimates. Use ••• to correct a track. Energy measures relative loudness.</div>
<dialog id="editor"><div class="libtop"><h2 id="editorTitle"></h2><button id="dismiss" aria-label="Close">×</button></div><div id="controls"></div></dialog>`
downloadView.after(library)
const tabs=el('div','','modes'),browse=btn('Library',()=>show(true)),acquire=btn('Downloader',()=>show(false))
tabs.append(browse,acquire)
document.querySelector('.brand').after(tabs)
const audio=new Audio()
audio.volume=.75
const keys=['1A','2A','3A','4A','5A','6A','7A','8A','9A','10A','11A','12A','1B','2B','3B','4B','5B','6B','7B','8B','9B','10B','11B','12B']
const notes=['G♯m','D♯m','A♯m','Fm','Cm','Gm','Dm','Am','Em','Bm','F♯m','C♯m','B','F♯','D♭','A♭','E♭','B♭','F','C','G','D','A','E']
let tracks=[],lookup=new Map(),sets={lists:[],edits:{}},current=null,group='All tracks',playlist=null,shown=[],saved=Promise.resolve()
let scanning=false,generation=0,loading=false,url='',pendingSeek=0,dragging='',dirty=false
const notify=s=>{ $('notice').textContent=s }
const fail=e=>notify(e.message||String(e))
const clock=s=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'—'
const tune=t=>{
 Object.assign(t,t.auto||{bpm:null,key:null},sets.edits[t.id]||{})
 if(t.bpm)t.bpm=Math.round(t.bpm*10)/10
 return t
}
const saveSets=()=>{
 const data=JSON.parse(JSON.stringify(sets))
 saved=saved.then(()=>api('libstore',data)).catch(fail)
}
function show(on){
 library.hidden=!on;downloadView.hidden=on
 browse.classList.toggle('selected',on);acquire.classList.toggle('selected',!on)
 if(!on){audio.pause();if(loading)reset()}
 else{draw();if(!tracks.length||dirty||destination!==lastFolder)scan()}
}
let lastFolder=''
window.addEventListener('deckdrop:saved',()=>{dirty=true;if(!library.hidden&&!scanning)scan()})
async function scan(extra={}){
 if(scanning)return
 scanning=true;dirty=false
 $('pick').disabled=$('rescan').disabled=true
 $('scanState').textContent='Scanning…'
 notify('')
 try{
 await saved
 lastFolder=destination
 const data=await api('libscan',{folder:lastFolder,...extra})
 if(!tracks.length&&!playlist&&data.sets)sets=data.sets
 $('folderList').replaceChildren(el('p',lastFolder==='Music'?'Music':'Music · '+lastFolder))
 data.folders.forEach((s,i)=>{
 const b=btn('×  '+s,()=>{if(confirm('Stop scanning '+s+'? Your files will stay in place.'))scan({forget:i})})
 b.title='Remove folder from library';$('folderList').append(b)
 })
 const old=lookup
 tracks=data.tracks.map(t=>{
 const prev=old.get(t.id)
 if(prev?.stamp===t.stamp&&prev.size===t.size&&prev.auto)t.auto=prev.auto
 return tune(t)
 }).sort((a,b)=>a.title.localeCompare(b.title))
 lookup=new Map(tracks.map(t=>[t.id,t]))
 if(current&&lookup.has(current.id))current=lookup.get(current.id)
 else choose(tracks[0]||null)
 let done=tracks.filter(t=>t.auto).length,updated=performance.now()
 refresh()
 for(const t of tracks){
 if(t.auto)continue
 $('scanState').textContent='Analyzing '+(done+1)+' / '+tracks.length
 try{t.auto=await api('libanalyze',{id:t.id});tune(t)}catch(e){t.error=e.message}
 done++
 if(!dragging&&(t===current||performance.now()-updated>800)){refresh();updated=performance.now()}
 }
 $('scanState').textContent=tracks.length+' tracks · '+tracks.filter(t=>t.auto).length+' analyzed'
 refresh()
 }catch(e){fail(e);$('scanState').textContent='Scan failed'}
 finally{scanning=false;$('pick').disabled=$('rescan').disabled=false;if(dirty&&!library.hidden)scan()}
}
$('pick').onclick=()=>scan({pick:true})
$('rescan').onclick=()=>scan()
const categories={
 'All tracks':()=>true,
 'Under 110 BPM':t=>t.bpm&&t.bpm<110,
 '110–129 BPM':t=>t.bpm>=110&&t.bpm<130,
 '130+ BPM':t=>t.bpm>=130,
 'High energy':t=>t.energy>=8,
 'Needs review':t=>t.error||t.auto&&(!t.bpm||!t.key)
}
function switchView(name,list=null){
 $('songs').scrollTop=0
 group=name;playlist=list;$('order').value=list?'manual':'title';$('searchLib').value='';refresh()
}
function dropTarget(b,action){
 b.ondragover=e=>{if(dragging){e.preventDefault();b.classList.add('over')}}
 b.ondragleave=()=>b.classList.remove('over')
 b.ondrop=e=>{e.preventDefault();b.classList.remove('over');if(lookup.has(dragging))action(dragging);dragging=''}
}
function addTo(list,id){
 if(!list.ids.includes(id)){list.ids.push(id);saveSets();notify('Added to '+list.name)}
 else notify('Already in '+list.name)
 refresh()
}
function side(){
 $('groups').replaceChildren()
 $('lists').replaceChildren()
 function item(parent,name,count,list=null){
 const b=btn('',()=>switchView(name,list))
 b.append(el('span',name),el('span',String(count)))
 if(list?playlist===list:!playlist&&group===name)b.className='active'
 if(list)dropTarget(b,id=>addTo(list,id))
 $(parent).append(b)
 }
 for(const [name,fn] of Object.entries(categories))item('groups',name,tracks.filter(fn).length)
 for(const l of sets.lists)item('lists',l.name,l.ids.filter(id=>lookup.has(id)).length,l)
}
function matches(){
 const node=$('matches');node.replaceChildren()
 if(!current?.key||!current.bpm){node.append(el('p','Select a track with a key and BPM.'));return}
 const k=current.key,n=parseInt(k)
 const near=tracks.filter(t=>t!==current&&t.key&&t.bpm&&Math.abs(t.bpm/current.bpm-1)<=.0600001).map(t=>{
 const d=Math.abs(parseInt(t.key)-n)
 return {t,ok:d===0||((d===1||d===11)&&t.key.slice(-1)===k.slice(-1)),score:Math.abs(t.bpm-current.bpm)+(t.key===k?0:1)+Math.abs((t.energy||0)-(current.energy||0))*.25}
 }).filter(x=>x.ok).sort((a,b)=>a.score-b.score).slice(0,6)
 if(!near.length)node.append(el('p','No close matches yet.'))
 for(const {t} of near){
 const b=btn('',()=>choose(t,true))
 b.append(el('strong',t.title),el('span',t.artist||t.folder),el('b',t.key+'  ·  '+t.bpm+' BPM'))
 node.append(b)
 }
}
function table(){
 const term=$('searchLib').value.trim().toLowerCase(),order=$('order').value
 const source=playlist?playlist.ids.map(id=>lookup.get(id)).filter(Boolean):tracks.filter(categories[group])
 shown=source.filter(t=>[t.title,t.artist,t.key,t.folder,t.ext].join(' ').toLowerCase().includes(term))
 if(order!=='manual')shown.sort((a,b)=>{
 if(order==='energy')return (b.energy||0)-(a.energy||0)
 if(['bpm','duration'].includes(order))return (a[order]||Infinity)-(b[order]||Infinity)
 return String(a[order]||'').localeCompare(String(b[order]||''),undefined,{numeric:true})
 })
 $('groupName').textContent=playlist?.name||group
 $('manage').hidden=!playlist
 $('order').lastElementChild.disabled=!playlist
 const root=$('songs'),position=root.scrollTop
 root.replaceChildren()
 if(!shown.length)root.append(el('p',!tracks.length?'Use Add folder to scan local music, or open Downloader.':playlist&&!source.length?'Drag a track onto this playlist from All tracks.':'No tracks match this view.','hint'))
 for(const t of shown){
 const row=el('div','','song'+(t===current?' current':''))
 row.dataset.track=t.id
 row.draggable=true
 row.ondragstart=e=>{dragging=t.id;e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='copyMove'}
 row.ondragend=()=>{dragging='';library.querySelectorAll('.over').forEach(n=>n.classList.remove('over'))}
 if(playlist&&order==='manual'&&!term)dropTarget(row,id=>{
 const a=playlist.ids,from=a.indexOf(id),to=a.indexOf(t.id)
 if(from>=0&&from!==to){a.splice(from,1);a.splice(to,0,id);saveSets();refresh()}
 })
 const play=btn(t===current&&!audio.paused?'Ⅱ':'▶',()=>t===current?toggle():choose(t,true))
 play.ariaLabel='Play '+t.title
 const title=btn('',()=>{if(t!==current)choose(t)})
 title.className='title';title.title=t.error||t.title
 title.append(el('strong',t.title),el('span',t.error?'Decode failed':(t.artist||t.folder)+' · '+t.ext.toUpperCase()))
 const actions=el('div','','songActions')
 const plus=btn(playlist?'−':'＋',()=>{if(playlist){playlist.ids=playlist.ids.filter(id=>id!==t.id);saveSets();refresh()}else listDialog(t)})
 plus.title=playlist?'Remove from playlist':'Add to playlist'
 const edit=btn('•••',()=>editTrack(t));edit.title='Edit BPM and key'
 actions.append(plus,edit)
 const meter=el('span','','meter')
 meter.append(el('span'));meter.firstChild.style.width=(t.energy||0)*10+'%';meter.title=(t.energy||0)+'/10'
 const tag=el('span',t.key||'—',t.key?'key':'');tag.title=notes[keys.indexOf(t.key)]||'Unknown key'
 row.append(play,title,el('span',String(t.bpm||'—')),tag,meter,el('span',clock(t.duration)),actions)
 root.append(row)
 }
 root.scrollTop=position
}
function refresh(){side();table();matches();player()}
$('searchLib').oninput=$('order').onchange=()=>{$('songs').scrollTop=0;table()}
// Keep the column headings outside the scrollport and reserve room for the
// actual header, player and messages at the current Windows display scale.
function fitSongs(){
 if(library.hidden)return
 const root=$('songs')
 const top=root.getBoundingClientRect().top+window.scrollY
 root.style.maxHeight=Math.max(175,Math.floor(window.innerHeight-top-18))+'px'
}
const layout=new ResizeObserver(fitSongs)
for(const n of document.querySelectorAll('header,.library>.libtop,#notice,#deck,.tools,.labels'))layout.observe(n)
window.addEventListener('resize',fitSongs)
function dialog(title){
 $('editorTitle').textContent=title
 const c=$('controls');c.replaceChildren()
 if(!$('editor').open)$('editor').showModal()
 return c
}
const close=()=>$('editor').close()
$('dismiss').onclick=close
function listDialog(t=null,editing=null){
 const c=dialog(editing?'Manage playlist':t?'Add to playlist':'New playlist')
 if(t)for(const list of sets.lists)c.append(btn(list.name,()=>{addTo(list,t.id);close()}))
 const input=el('input');input.maxLength=45;input.placeholder='Playlist name';input.value=editing?.name||''
 const ok=btn(editing?'Rename':'Create playlist',()=>{
 const name=input.value.trim()
 if(!name||sets.lists.some(l=>l!==editing&&l.name.toLowerCase()===name.toLowerCase())){input.setCustomValidity('Enter a unique playlist name');input.reportValidity();return}
 if(editing)editing.name=name
 else sets.lists.push({name,ids:t?[t.id]:[]})
 close();saveSets();refresh()
 })
 ok.className='green'
 input.oninput=()=>input.setCustomValidity('')
 input.onkeydown=e=>{if(e.key==='Enter')ok.click()}
 c.append(input,ok)
 if(editing)c.append(btn('Delete playlist',()=>{if(confirm('Delete this playlist? Audio files will stay in place.')){sets.lists.splice(sets.lists.indexOf(editing),1);close();saveSets();switchView('All tracks')}}))
 input.focus()
}
$('create').onclick=()=>listDialog()
$('manage').onclick=()=>listDialog(null,playlist)
function editTrack(t){
 const c=dialog('Track details')
 const bpm=el('input');bpm.type='number';bpm.min=30;bpm.max=300;bpm.step=.1;bpm.value=t.bpm||''
 const key=el('select');key.add(new Option('Unknown',''))
 keys.forEach((k,i)=>key.add(new Option(k+' · '+notes[i],k)));key.value=t.key||''
 function apply(v){if(v)sets.edits[t.id]=v;else delete sets.edits[t.id];tune(t);close();saveSets();refresh()}
 const ok=btn('Save changes',()=>{if(bpm.reportValidity())apply({bpm:Number(bpm.value)||null,key:key.value||null})})
 ok.className='green';c.append(el('strong',t.title),el('span','Tempo in BPM'),bpm,el('span','Camelot key'),key,ok,btn('Restore estimates',()=>apply(null)))
}

function player(){
 $('trackName').textContent=current?.title||'Your next set starts here'
 $('byline').textContent=current?(current.artist||current.folder)+'  ·  '+current.ext.toUpperCase():'Add a folder or download a track to get started.'
 $('stats').replaceChildren()
 for(const id of ['toggle','next','previous'])$(id).disabled=!current
 if(current){
 const t=current
 $('stats').append(el('b',(t.bpm||'—')+' BPM'),el('b',t.key?t.key+' · '+notes[keys.indexOf(t.key)]:'—'),el('b','Energy '+(t.energy||'—')))
 $('artwork').style.setProperty('--h',parseInt(t.id.slice(0,3),16)%360)
 }
 $('toggle').textContent=loading?'…':audio.paused?'▶':'Ⅱ'
 draw()
}
function draw(){
 if(library.hidden)return
 const canvas=$('timeline'),w=canvas.clientWidth,h=canvas.clientHeight,scale=devicePixelRatio||1
 canvas.width=w*scale;canvas.height=h*scale
 const ctx=canvas.getContext('2d');ctx.scale(scale,scale)
 const duration=audio.duration||current?.duration||0
 const position=Number.isFinite(audio.duration)?audio.currentTime:pendingSeek*duration
 const frac=duration?position/duration:0
 $('elapsed').textContent=clock(position)+' / '+clock(duration)
 canvas.setAttribute('aria-valuenow',String(Math.round(frac*100)))
 const data=current?.wave||[]
 for(let x=0;x<w;x+=4){
 const a=data[Math.floor(x/w*data.length)]||0
 const height=Math.max(2,a/255*h)
 ctx.fillStyle=x/w<frac?'#bcfa67':data.length?'#c0a9ff':'#514864'
 ctx.fillRect(x,(h-height)/2,2.7,height)
 }
 if(current){ctx.fillStyle='white';ctx.fillRect(frac*w,0,1.5,h)}
}
function seek(f){
 if(!current)return
 pendingSeek=Math.max(0,Math.min(f,1))
 if(Number.isFinite(audio.duration))audio.currentTime=audio.duration*pendingSeek
 draw()
}
const scrub=e=>{const r=$('timeline').getBoundingClientRect();seek((e.clientX-r.left)/r.width)}
$('timeline').onpointerdown=e=>{$('timeline').setPointerCapture(e.pointerId);scrub(e)}
$('timeline').onpointermove=e=>{if(e.buttons===1)scrub(e)}
$('timeline').onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key))seek((audio.duration?audio.currentTime/audio.duration:pendingSeek)+(e.key==='ArrowRight'?.02:-.02))}
function reset(){
 generation++;loading=false;audio.pause();audio.removeAttribute('src');audio.load()
 if(url)URL.revokeObjectURL(url)
 url='';pendingSeek=0
}
function choose(t,play=false){
 reset();current=t;notify('');player();table();matches()
 if(play&&t)toggle()
}
async function toggle(){
 if(!current)return
 if(loading){reset();player();return}
 if(!audio.paused){audio.pause();return}
 const token=++generation,t=current
 try{
 if(!url){
 loading=true;player()
 const parts=[]
 if(t.size>512*1024*1024)throw Error('Preview is limited to files under 512 MiB.')
 for(let offset=0;offset<t.size;){
 const part=await api('libaudio',{id:t.id,offset})
 if(generation!==token)return
 const raw=atob(part)
 if(!raw.length)throw Error('File changed. Rescan your library.')
 const bytes=new Uint8Array(raw.length)
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
 parts.push(bytes);offset+=bytes.length
 $('elapsed').textContent='Loading '+Math.round(offset/t.size*100)+'%'
 }
 const type={mp3:'mpeg',m4a:'mp4',wav:'wav',flac:'flac',aac:'aac',opus:'ogg',ogg:'ogg'}[t.ext]
 url=URL.createObjectURL(new Blob(parts,{type:'audio/'+type}))
 audio.src=url
 }
 if(token===generation)await audio.play()
 }catch(e){if(token===generation){reset();fail(e)}}
 finally{if(token===generation)loading=false;player()}
}
function step(n,play){
 if(!shown.length)return
 const index=shown.indexOf(current)
 choose(shown[index<0?0:(index+n+shown.length)%shown.length],play)
 const row=$('songs').querySelector('.current')
 if(row){
  const view=$('songs').getBoundingClientRect(),box=row.getBoundingClientRect()
  if(box.top<view.top)$('songs').scrollTop+=box.top-view.top
  else if(box.bottom>view.bottom)$('songs').scrollTop+=box.bottom-view.bottom
 }
}
$('toggle').onclick=toggle
$('previous').onclick=()=>step(-1,!audio.paused)
$('next').onclick=()=>step(1,!audio.paused)
$('vol').oninput=()=>audio.volume=Number($('vol').value)/100
audio.onloadedmetadata=()=>seek(pendingSeek)
audio.ontimeupdate=draw
audio.onplay=audio.onpause=()=>{player();table()}
audio.onended=()=>{if(shown.indexOf(current)>=0&&shown.indexOf(current)<shown.length-1)step(1,true)}
new ResizeObserver(draw).observe($('timeline'))
// Release checks are automatic. A restart always requires an explicit click.
const version=document.querySelector('meta[name="deckdrop-version"]').content
const updates=btn('v'+version,openUpdates)
updates.id='updates'
updates.title='Check for Deckdrop updates'
updates.ariaLabel='Deckdrop '+version+' • Check for updates'
tabs.after(updates)
const panel=el('dialog')
panel.id='updatePanel'
panel.innerHTML=`<div class="updateHeading"><strong>Deckdrop updates</strong><button id="later" aria-label="Close">×</button></div>
<p id="installed"></p><h2 id="updateTitle"></h2><p id="updateDetail" role="status"></p>
<progress id="installProgress" hidden></progress>
<div class="updateActions"><button id="checkAgain">Check again</button><button class="green" id="installNow" hidden>Update and restart</button></div>`
document.body.append(panel)
$('installed').textContent='Installed version '+version
let offer=null,checking=false,installing=false,lastCheck=0
function updateMessage(title,description){
 $('updateTitle').textContent=title
 $('updateDetail').textContent=description
}
function openUpdates(){
 panel.showModal()
 if(!offer&&!checking)checkUpdates()
}
async function checkUpdates(){
 if(checking||installing)return
 checking=true;lastCheck=Date.now()
 $('checkAgain').disabled=true
 $('installNow').hidden=true
 updateMessage('Checking GitHub…','Looking for a newer stable release.')
 try{
   offer=await api('updateCheck')
   if(offer){
     updateMessage(offer.tag+' is available','Deckdrop will download '+Math.ceil(offer.size/1048576)+' MiB, verify it and restart. Your music and playlists stay in place.'+(desktop?'':' The browser queue is temporary. Close the old tab after the new one opens.'))
   }else updateMessage('You’re up to date','Deckdrop checks for new releases on startup and every six hours.')
 }catch(e){offer=null;updateMessage('Couldn’t check for updates',e.message)}
 finally{
   updates.textContent=offer?'Update '+offer.tag:'v'+version
   updates.classList.toggle('available',!!offer)
   updates.ariaLabel=offer?'Update available '+offer.tag:'Deckdrop '+version+' • Check for updates'
   $('installNow').hidden=!offer
   $('checkAgain').disabled=false
   checking=false
 }
}
$('later').onclick=()=>panel.close()
panel.oncancel=e=>{if(installing)e.preventDefault()}
$('checkAgain').onclick=checkUpdates
$('installNow').onclick=async()=>{
 if(installing||!offer)return
 if(running||searching.size||$('find').disabled||scanning||loading||!audio.paused){
   updateMessage('Finish your session first','Pause playback and let active searches, downloads and library scans finish. Then click Update and restart again.')
   return
 }
 installing=true
 $('checkAgain').disabled=$('later').disabled=$('installNow').disabled=true
 $('installProgress').hidden=false
 updateMessage('Updating to '+offer.tag,'Downloading and verifying Deckdrop. Keep this window open until the new app starts.')
 try{
   await saved
   await api('updateInstall',{tag:offer.tag})
 }catch(e){
   if(!desktop&&e instanceof TypeError){
     updateMessage('Check the new window','If Deckdrop has restarted, close this tab. Otherwise reopen the EXE to check the version.')
   }else updateMessage('Update interrupted',e.message)
 }finally{
   $('installProgress').hidden=true
   $('checkAgain').disabled=$('later').disabled=$('installNow').disabled=false
   installing=false
 }
}
show(true)
api('updateReady').catch(()=>{})
checkUpdates()
setInterval(()=>{if(Date.now()-lastCheck>=6*60*60*1000&&!panel.open)checkUpdates()},60000)
})()
