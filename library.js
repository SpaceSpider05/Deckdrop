;(()=>{
const downloadView=document.querySelector('main')
const library=el('main','','library')
library.innerHTML=`
<div class="libtop"><h1>DJ studio</h1><span id="scanState" role="status"></span><button id="studio">Tools</button><button id="export">Export</button><button id="rescan">↻ Rescan</button><button id="pick" >＋ Add folder</button><button class="green" id="builder">✦ Build set</button></div>
<div id="notice" role="status"></div>
<section id="deck">
<div id="artwork"><div class="record"></div><canvas id="spectrum" width="160" height="48"></canvas></div>
<div class="player">
<div class="trackline"><div><h2 id="trackName">Your next set starts here</h2><span id="byline">Add a folder or download a track to get started.</span></div><div id="stats"></div></div>
<canvas id="timeline" role="slider" tabindex="0" aria-label="Seek through track" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></canvas>
<div class="transport"><button id="previous" aria-label="Previous track">❮</button><button id="toggle" class="green" aria-label="Play or pause">▶</button><button id="next" aria-label="Next track">❯</button><span id="elapsed"></span><div id="cues"></div><button id="mini" title="Toggle mini player (M)">Mini</button><span id="volLabel">Volume</span><input id="vol" aria-label="Volume" type="range" min="0" max="100" value="75"></div>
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
 applyTheme();libraryVideos.clear()
 data.tracks.forEach(t=>{if(t.video)libraryVideos.add(t.video)})
 render()
 $('folderList').replaceChildren(el('p',lastFolder))
 if(data.unavailable)notify('Download folder unavailable. Reconnect the drive or choose Save to.')
 data.folders.forEach((s,i)=>{
 const b=btn('×  '+s,()=>{if(confirm('Stop scanning '+s+'? Your files will stay in place.'))scan({forget:i})})
 b.title='Remove folder from library';$('folderList').append(b)
 })
 const old=lookup
 tracks=data.tracks.map(t=>{
 t.originalTitle=t.title;t.originalArtist=t.artist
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
 finally{scanning=false;$('pick').disabled=$('rescan').disabled=false;if(dirty&&(!library.hidden||destination!==lastFolder))scan()}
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
 for(const [name,fn] of Object.entries(categories))item('groups',name,tracks.filter(t=>!sets.hidden?.includes(t.id)&&fn(t)).length)
 for(const l of sets.lists)item('lists',l.name,l.ids.filter(id=>lookup.has(id)).length,l)
}
function matches(){
 const node=$('matches');node.replaceChildren()
 if(!current?.key||!current.bpm){node.append(el('p','Select a track with a key and BPM.'));return}
 const k=current.key,n=parseInt(k)
 const near=tracks.filter(t=>!sets.hidden?.includes(t.id)&&t!==current&&t.key&&t.bpm&&Math.abs(t.bpm/current.bpm-1)<=.0600001).map(t=>{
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
 const source=playlist?playlist.ids.map(id=>lookup.get(id)).filter(Boolean):tracks.filter(t=>!sets.hidden?.includes(t.id)&&categories[group](t))
 shown=source.filter(t=>[t.title,t.artist,t.key,t.genre,t.album,t.mood,t.folder,t.ext].join(' ').toLowerCase().includes(term))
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
 const genre=field(c,"Genre",el("input"));genre.value=t.genre||"";genre.maxLength=60
 const mood=field(c,"Mood training label",menu(["Auto",...moods]));mood.value=t.mood||"Auto"
 function apply(v){if(v)sets.edits[t.id]=v;else {delete sets.edits[t.id];delete t.genre;delete t.mood;delete t.cover;t.title=t.originalTitle;t.artist=t.originalArtist}delete t.markers;tune(t);close();saveSets();refresh()}
 const ok=btn('Save changes',()=>{if(bpm.reportValidity())apply({...sets.edits[t.id],genre:genre.value.trim(),mood:mood.selectedIndex?mood.value:null,bpm:Number(bpm.value)||null,key:key.value||null})})
 ok.className='green';c.append(el('strong',t.title),el('span','Tempo in BPM'),bpm,el('span','Camelot key'),key,ok,btn('Restore original details',()=>apply(null)),btn('Find tags & cover on Apple Music',async()=>{
 const box=el('div','','suggestions');c.append(box);box.textContent='Searching…'
 try{
 const found=await api('libtags',{q:t.artist+' '+t.title});box.textContent=found.length?'Select a match to save to your library.':'No results'
 for(const x of found){
 const b=btn(x.artistName+' · '+x.trackName+' / '+x.collectionName,async()=>{
 let cover=false
 if(x.artworkUrl100)try{t.image=await api('libcover',{id:t.id,url:x.artworkUrl100});cover=true}catch(e){fail(e)}
 apply({...sets.edits[t.id],title:x.trackName,artist:x.artistName,genre:x.primaryGenreName,album:x.collectionName,cover})
 })
 if(x.artworkUrl100){const img=el('img');img.src=x.artworkUrl100;b.prepend(img)}
 box.append(b)
 }
 }catch(e){box.textContent=e.message}
 }))
}

function player(){
 $('trackName').textContent=current?.title||'Your next set starts here'
 $('byline').textContent=current?(current.artist||current.folder)+(current.genre?' · '+current.genre:'')+'  ·  '+current.ext.toUpperCase():'Add a folder or download a track to get started.'
 $('stats').replaceChildren()
 const art=current
 if(art?.cover&&!art.image&&!art.coverPending){
 art.coverPending=true
 api('libcover',{id:art.id}).then(img=>{art.image=img;if(art===current)player()}).catch(fail)
 }
 $('artwork').style.backgroundImage=art?.cover&&art.image?'url('+JSON.stringify(art.image)+')':''
 $('cues').replaceChildren()
 cues(current).forEach(({name,seconds},i)=>{const b=btn(name,()=>jump(i));b.title=clock(seconds);$('cues').append(b)})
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
 const data=current?.wave||[],accent=getComputedStyle(document.body).getPropertyValue('--lime')
 for(let x=0;x<w;x+=4){
 const a=data[Math.floor(x/w*data.length)]||0
 const height=Math.max(2,a/255*h)
 ctx.fillStyle=x/w<frac?accent:data.length?'#c0a9ff':'#514864'
 ctx.fillRect(x,(h-height)/2,2.7,height)
 }
 if(current&&duration){
 if(current.bpm){
 const spacing=60/current.bpm
 const stride=Math.max(1,Math.ceil(duration*4/(w*spacing)))
 ctx.fillStyle='#ffffff55'
 for(let s=current.offset||0;s<duration;s+=spacing*stride)ctx.fillRect(s/duration*w,h-5,1,5)
 }
 cues(current).forEach(({seconds},i)=>{ctx.fillStyle=['#61eed4','#c0fc67','#ffae68','#fc8ddb'][i];ctx.fillRect(seconds/duration*w,0,2,h*.7)})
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
 visual();const token=++generation,t=current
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

// Keep folder selection independent from adding read-only library sources.
$('editor').classList.add('library')
document.body.append($('editor'))
const pathButton=btn('',folderOptions)
pathButton.id='destinationButton'
const folderControl=$('folderName').parentElement
folderControl.querySelector('label').hidden=true
$('folderName').hidden=true
folderControl.append(pathButton)
function destinationLabel(){
 const name=destination.split(/[\\/]/).filter(Boolean).pop()||destination
 pathButton.textContent='Save to · '+name+' ▾'
 pathButton.title='Change download folder · '+destination
 pathButton.setAttribute('aria-label',pathButton.title)
}
destinationLabel()
function folderOptions(){
 if(running)return
 const c=dialog('Download folder')
 const location=el('div',destination,'folderPath')
 const info=el('p','Choose an existing folder, even if it contains music. Use New folder in the Windows dialog to create one. Existing tracks stay in place.','hint')
 const message=el('div','','folderError');message.setAttribute('role','status')
 function apply(path){
 if(!path||running)return
 destination=path;$('folderName').value=path;destinationLabel();render();close()
 dirty=true
 if(!scanning)scan()
 }
 c.append(el('strong','Currently saving to'),location,info)
 const browse=primary(c,'Browse or create folder…',async()=>{
 browse.disabled=true
 try{apply(await api('pickDestination'))}catch(e){message.textContent=e.message}
 finally{browse.disabled=false}
 })
 const local=el('input');local.maxLength=80;local.value=destination.includes('\\')?'Music':destination
 field(c,'Or use a folder beside Deckdrop',local)
 const use=btn('Use or create local folder',async()=>{
 const name=local.value.trim()
 if(!name||name==='.'||name==='..'||/[<>:"/\\|?*]/.test(name)||name.endsWith('.')){message.textContent='Enter a single folder name.';return}
 use.disabled=true
 try{await api('createDestination',{name});apply(name)}catch(e){message.textContent=e.message}
 finally{use.disabled=false}
 })
 c.append(use,message)
}
const announce=el('div')
announce.id='releaseNotice';announce.hidden=true;announce.setAttribute('role','status')
const releaseText=el('strong')
const viewRelease=btn('Review update',openUpdates)
viewRelease.className='green'
const dismissRelease=btn('Later',()=>{announce.hidden=true;deferredTag=offer?.tag})
announce.append(releaseText,viewRelease,dismissRelease)
document.querySelector('header').after(announce)
layout.observe(announce)
let deferredTag=''
function desktopAlert(kind,message){
 if(desktop)api('desktopNotice',{kind,message}).catch(()=>{})
}
function announceRelease(){
 announce.hidden=!offer||deferredTag===offer.tag
 if(!offer)return
 releaseText.textContent='Deckdrop '+offer.tag+' is ready to install'
 if(stored.notifiedVersion!==offer.tag){
 stored.notifiedVersion=offer.tag
 render()
 desktopAlert('update',offer.tag+' is available. Open Deckdrop and choose Review update.')
 }
}
const toast=el('div')
toast.id='downloadToast';toast.hidden=true;toast.setAttribute('role','status')
document.body.append(toast)
let pendingNotices=[],noticeTimer,hideTimer
window.addEventListener('deckdrop:complete',({detail})=>{
 pendingNotices.push(detail)
 if(noticeTimer)return
 noticeTimer=setTimeout(()=>{
 const batch=pendingNotices;pendingNotices=[];noticeTimer=null
 const title=batch.length===1?batch[0].title:batch.length+' tracks'
 const where=batch.every(x=>x.folder===batch[0].folder)?' · '+batch[0].folder:''
 const message=title+where
 desktopAlert('download',message)
 toast.textContent='✓  Saved '+message;toast.hidden=false
 clearTimeout(hideTimer);hideTimer=setTimeout(()=>toast.hidden=true,5500)
 },800)
})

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
   announceRelease()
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

// Local mood classifier. Labeled tracks replace the starter examples for their class.
const moods=['Chill','Groove','Peak']
function moodOf(t,rated){
 if(t.mood)return t.mood

 const examples=rated.concat([[85,3],[118,6],[140,9]].flatMap(([bpm,energy],i)=>
 rated.some(x=>x.mood===moods[i])?[]:[{bpm,energy,mood:moods[i]}]))
 const votes=new Map()
 for(const {x,d} of examples.map(x=>({x,d:Math.hypot(((t.bpm||115)-x.bpm)/18,((t.energy||5)-x.energy)/2)})).sort((a,b)=>a.d-b.d).slice(0,3))
 votes.set(x.mood,(votes.get(x.mood)||0)+1/(d+.02))
 return [...votes].sort((a,b)=>b[1]-a[1])[0][0]
}
function cues(t){
 if(!t?.duration||!t.wave?.length)return []
 if(t.markers)return t.markers
 const a=t.wave,n=a.length,w=Math.max(1,Math.floor(n*.05))
 const avg=i=>a.slice(i,i+w).reduce((v,x)=>v+x,0)/w
 let drop=Math.floor(n*.3),br=Math.floor(n*.65),up=0,down=0
 for(let i=w;i<n*.6;i++){
 const diff=avg(i)-avg(i-w)
 if(diff>up){drop=i;up=diff}
 }
 for(let i=drop+w;i<n*.87;i++){
 const diff=avg(i-w)-avg(i)
 if(diff>down){br=i;down=diff}
 }
 const intro=Math.max(0,a.findIndex(x=>x>45))
 const beat=60/t.bpm,offset=t.offset||0
 t.markers=['Intro','Drop','Break','Outro'].map((name,j)=>{
 const s=[intro,drop,br,Math.floor(n*.9)][j]*t.duration/n
 return {name,seconds:t.bpm?Math.max(0,Math.min(t.duration-.01,offset+Math.round((s-offset)/beat)*beat)):s}
 })
 return t.markers
}
function menu(options){
 const s=el('select')
 for(const x of options)s.add(new Option(x,x))
 return s
}
function field(c,name,input){const l=el('label',name);l.append(input);c.append(l);return input}
function primary(c,text,fn){const b=btn(text,fn);b.className='green';c.append(b);return b}
function buildSet(){
 const c=dialog('Smart Set Builder')
 const pool=shown.filter(t=>t.duration)
 c.append(el('p',pool.length+' analyzed tracks in this view · ordered by tempo, key and energy.','hint'))
 const name=field(c,'Playlist name',el('input'));name.value='Session '+(sets.lists.length+1);name.maxLength=45
 const genre=field(c,'Genre or folder',menu(['Any',...new Set(pool.map(t=>t.genre||t.folder))]))
 const mood=field(c,'Mood',menu(['Any',...moods]))
 const curve=field(c,'Energy curve',menu(['Build up','Peak then cool','Steady','Wind down']))
 const minutes=field(c,'Target minutes',el('input'));minutes.type='number';minutes.min=1;minutes.max=1440;minutes.value=60;minutes.required=true
 const result=el('span');c.append(result)
 primary(c,'Create set',()=>{
 if(!minutes.reportValidity())return
 if(!name.value.trim()||sets.lists.some(l=>l.name===name.value.trim())){result.textContent='Choose a unique name.';return}
 const rated=tracks.filter(x=>x.mood&&x.bpm&&x.energy)
 const left=pool.filter(t=>(!genre.selectedIndex||(t.genre||t.folder)===genre.value)&&(!mood.selectedIndex||moodOf(t,rated)===mood.value))
 const total=minutes.value*60,ids=[]
 let prev,time=0
 while(left.length&&time<total){
 const p=time/total,target=[3+6*p,4+6*Math.sin(Math.PI*p),[6,3,6,9][mood.selectedIndex],9-6*p][curve.selectedIndex]
 let best=-1,cost=Infinity
 left.forEach((t,i)=>{
 if(ids.length&&time+t.duration>total+(total-time))return
 let d=Math.abs((t.energy||5)-target)*2+Math.max(0,time+t.duration-total)/15
 if(prev){
 const diff=Math.abs(parseInt(prev.key)-parseInt(t.key))
 d+=prev.bpm&&t.bpm?Math.abs(prev.bpm-t.bpm)/3:3
 d+=!prev.key||!t.key?3:prev.key===t.key?0:diff===0||([1,11].includes(diff)&&prev.key.slice(-1)===t.key.slice(-1))?1:6
 }
 if(d<cost){cost=d;best=i}
 })
 if(best<0)break
 prev=left.splice(best,1)[0];time+=prev.duration;ids.push(prev.id)
 }
 if(!ids.length){result.textContent='No matches. Broaden your filters or finish analysis.';return}
 const list={name:name.value.trim(),ids};sets.lists.push(list);saveSets();close();switchView(list.name,list);choose(lookup.get(ids[0]))
 notify(ids.length+' tracks · '+clock(time)+' total · Ordered by tempo, key and energy')
 })
}
function exportView(){
 const c=dialog('Export '+shown.length+' tracks')
 const rows=shown.map(t=>({id:t.id,title:t.title,artist:t.artist,genre:t.genre,bpm:t.bpm,key:t.key,duration:t.duration,cues:cues(t),range:t.bpm?Math.floor(t.bpm/10)*10+'–'+(Math.floor(t.bpm/10)*10+9)+' BPM':'Unknown'}))
 async function write(by){
 if(!rows.length)return
 close();notify('Writing export…')
 try{notify('Saved to '+await api('libexport',{tracks:rows,name:playlist?.name||group,by}))}catch(e){fail(e)}
 }
 c.append(el('p','Export the current view in play order. Keep the original files in place. Serato crates are split by local drive.','hint'))
 primary(c,'Rekordbox XML + Serato crates + M3U8',()=>write(null))
 const by=field(c,'Or organize new copies by',menu(['Artist','Genre','BPM range']))
 c.append(btn('Copy audio into sorted folders',()=>write(['artist','genre','range'][by.selectedIndex])))
}
function duplicateGroups(){
 const buckets=new Map()
 const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const rank=t=>(['flac','wav'].includes(t.ext)?1e9:0)+t.size/(t.duration||1)
 for(const t of tracks){
 if(!t.duration)continue
 const key=t.video||norm(t.artist)+'|'+norm(t.title)
 if(!buckets.has(key))buckets.set(key,[])
 const groups=buckets.get(key)
 let group=groups.find(a=>Math.abs(a[0].duration-t.duration)<2)
 if(!group){group=[];groups.push(group)}
 group.push(t)
 }
 return [...buckets.values()].flat().filter(a=>a.length>1).map(a=>a.sort((a,b)=>rank(b)-rank(a)))
}
function toolsDialog(){
 const c=dialog('Studio tools')
 const groups=duplicateGroups()
 c.append(el('strong',tracks.length+' files · '+clock(tracks.reduce((s,t)=>s+(t.duration||0),0))+' total'),
 el('span',(sets.starts||0)+' plays · '+clock(sets.listened||0)+' listened · '+past.length+' saves'))
 c.append(btn('Appearance settings',settings))
 c.append(el('strong',groups.length+' potential duplicate groups'),el('p','Matches use source ID or artist and title, plus similar duration. Lossless formats and higher bitrates rank first. Hiding affects collections only.','hint'))
 if(groups.length)c.append(btn('Review duplicate copies',()=>{
 const d=dialog('Review duplicates')
 for(const [top,...rest] of groups){
 d.append(el('strong',top.title),el('span','Suggested · '+top.folder+' · '+top.ext+' · '+Math.round(top.size*8/top.duration/1000)+' kbps'))
 for(const t of rest){
 const b=btn('Hide '+t.folder+' · '+t.ext+' · '+Math.round(t.size*8/t.duration/1000)+' kbps',()=>{
 ;(sets.hidden??=[]).push(t.id);saveSets();b.disabled=true;refresh()
 });b.disabled=sets.hidden?.includes(t.id)||false;d.append(b)
 }
 }
 }))
 if(sets.hidden?.length)c.append(btn('Restore hidden copies',()=>{sets.hidden=[];saveSets();refresh();close()}))
 c.append(el('p','Space  Play / pause   ·   ← →  Previous / next   ·   M  Mini player   ·   1–4  Jump to cue   ·   Ctrl+F  Find','hint'))
}
const defaults={theme:0,accent:'',font:0,size:0,spacing:0,intro:true}
let appearance={...defaults}
try{Object.assign(appearance,JSON.parse(stored.appearance||'{}'))}catch{}
const fonts=['Segoe UI','Arial','Verdana','Trebuchet MS']
function applyTheme(){
 if(!stored.appearance){
  appearance.theme=sets.theme||0
  appearance.accent=sets.accent||''
 }
 const body=document.body
 body.dataset.theme=appearance.theme
 body.dataset.spacing=appearance.spacing
 body.style.fontFamily='"'+(fonts[appearance.font]||fonts[0])+'", sans-serif'
 document.documentElement.style.setProperty('--type-scale',[1,.93,1.1,1.2][appearance.size]||1)
 if(appearance.accent)body.style.setProperty('--lime',appearance.accent)
 else body.style.removeProperty('--lime')
 const hex=getComputedStyle(body).getPropertyValue('--lime').trim()
 const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 body.style.setProperty('--ink',r*.299+g*.587+b*.114>145?'#111115':'#fff')
 draw()
 fitSongs()
}
function changeAppearance(){
 stored.appearance=JSON.stringify(appearance)
 applyTheme()
 if(desktop)window.ipc.postMessage(JSON.stringify({route:'state',data:stored}))
}
function settings(){
 const c=dialog('Settings')
 c.className='preferences'
 $('editor').addEventListener('close',()=>c.className='',{once:true})
 const sample=el('div','','typePreview')
 sample.append(el('strong','After Hours'),el('span','120 BPM   ·   8B   ·   Energy 6'))
 c.append(sample)
 function choice(label,id,values){
  const s=field(c,label,menu(values));s.id=id;s.selectedIndex=appearance[id]
  s.onchange=()=>{
   appearance[id]=s.selectedIndex
   if(id==='theme')appearance.accent=''
   changeAppearance()
   color.value=getComputedStyle(document.body).getPropertyValue('--lime').trim()
  }
 }
 choice('Theme','theme',['Midnight','Ocean','Ember','Plum'])
 const color=field(c,'Accent color',el('input'));color.type='color';color.id='accent'
 color.value=getComputedStyle(document.body).getPropertyValue('--lime').trim()
 color.onchange=()=>{appearance.accent=color.value;changeAppearance()}
 choice('Font','font',fonts)
 choice('Text size','size',['Auto','Auto · smaller','Auto · larger','Auto · largest'])
 choice('Track spacing','spacing',['Standard','Compact','Spacious'])
 const intro=field(c,'Startup animation',menu(['On','Off']))
 intro.id='introSetting';intro.selectedIndex=appearance.intro?0:1
 intro.onchange=()=>{appearance.intro=intro.selectedIndex===0;changeAppearance()}
 c.append(el('p','Text adapts to your window and Windows display scale. Changes save automatically.','hint'))
 c.append(btn('Restore defaults',()=>{appearance={...defaults};changeAppearance();settings()}))
 primary(c,'Done',close)
}
const settingsButton=btn('⚙ Settings',settings)
settingsButton.id='settings'
updates.before(settingsButton)
applyTheme()


function mini(){const on=document.body.classList.toggle('mini');if(desktop)window.ipc.postMessage(on?'mini:on':'mini:off');$('mini').textContent=on?'Restore':'Mini';fitSongs();draw()}
function jump(i){const cue=cues(current)[i];if(cue)seek(cue.seconds/current.duration)}
document.addEventListener('keydown',e=>{
 if(library.hidden||document.querySelector('dialog[open]')||e.target.matches('input,select,textarea'))return
 if(e.ctrlKey&&e.key==='f'){e.preventDefault();$('searchLib').focus();return}
 if(e.ctrlKey||e.altKey||e.metaKey)return
 if(e.key==='m'||(e.key==='Escape'&&document.body.classList.contains('mini')))mini()
 if(e.code==='Space'&&!e.target.matches('button')){e.preventDefault();toggle()}
 if(e.target!==$('timeline')&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();step(e.key==='ArrowLeft'?-1:1,!audio.paused)}
 if(/^[1-4]$/.test(e.key))jump(+e.key-1)
})
let context,analyser,frame,started=0
function visual(){
 if(!context){
 context=new AudioContext()
 analyser=context.createAnalyser();analyser.fftSize=256
 context.createMediaElementSource(audio).connect(analyser).connect(context.destination)
 }
 context.resume()
}
function animate(){
 const canvas=$('spectrum'),ctx=canvas.getContext('2d')
 ctx.clearRect(0,0,160,48)
 if(audio.paused||!analyser)return
 const data=new Uint8Array(128);analyser.getByteFrequencyData(data)
 ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--lime')
 for(let i=0;i<32;i++)ctx.fillRect(5*i,48,3,-Math.max(2,data[i*2]/6))
 frame=requestAnimationFrame(animate)
}
audio.addEventListener('playing',()=>{
 if(started)return
 started=performance.now();sets.starts=(sets.starts||0)+1
 $('artwork').classList.add('spinning');cancelAnimationFrame(frame);animate()
})
audio.addEventListener('pause',()=>{
 if(started){sets.listened=(sets.listened||0)+(performance.now()-started)/1000;started=0;saveSets()}
 $('artwork').classList.remove('spinning')
})
setInterval(()=>{if(started){const now=performance.now();sets.listened=(sets.listened||0)+(now-started)/1000;started=now;saveSets()}},30000)
$('builder').onclick=buildSet;$('studio').onclick=toolsDialog;$('export').onclick=exportView;$('mini').onclick=mini

const splash=$('launch'), status=$('launchStatus'), retry=$('launchRetry')
const reduced=!appearance.intro||matchMedia('(prefers-reduced-motion: reduce)').matches
$('launchVersion').textContent='V'+version
const pulse=splash.querySelector('.pulse')
for(let i=0;i<Math.ceil(innerWidth/7);i++){
 const bar=el('i')
 bar.style.height=(6+31*Math.abs(Math.sin(i*.57)*Math.cos(i*.19))+12*Math.sin(i*.8)**2)+'%'
 bar.style.animationDelay=(-i*.13)+'s'
 pulse.append(bar)
}
if(reduced)splash.classList.add('staticIntro')
splash.showModal()
let skip
const intro=new Promise(resolve=>{skip=resolve;setTimeout(resolve,reduced?0:1320)})
splash.oncancel=e=>{e.preventDefault();skip()}
splash.onclick=skip
async function launch(){
 retry.hidden=true
 status.textContent='Preparing your studio…'
 try{
  if(desktop)await api('prepare')
 }catch(e){
  status.textContent='Could not start Deckdrop. '+e.message
  retry.hidden=false
  return
 }
 show(true)
 match()
 status.textContent='Studio ready'
 await intro
 splash.classList.add('leaving')
 const finish=()=>{splash.close();splash.remove()}
 if(reduced)finish()
 else setTimeout(finish,300)
 api('updateReady').catch(()=>{})
 checkUpdates()
 setInterval(()=>{if(Date.now()-lastCheck>=6*60*60*1000&&!panel.open)checkUpdates()},60000)
}
retry.onclick=launch
launch()
})()
