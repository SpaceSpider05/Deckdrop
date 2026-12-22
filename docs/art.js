// Draw the record sleeve and label at print resolution.
const cover=document.getElementById('sleeve').getContext('2d')
const ink='#16121e'
let seed=127
function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
const gradient=cover.createLinearGradient(0,0,920,990)
gradient.addColorStop(0,'#d5c1ff')
gradient.addColorStop(1,'#9471ef')
cover.fillStyle=gradient
cover.fillRect(0,0,1000,1000)
cover.fillStyle=ink
cover.strokeStyle=ink
cover.lineWidth=3
cover.strokeRect(35,35,930,930)
cover.font='bold 28px monospace'
cover.fillText('STEREO   /   33⅓ RPM',65,92)
cover.fillText('DD—001',818,92)
cover.save()
cover.translate(47,327)
cover.scale(892/cover.measureText('DECKDROP').width,1)
cover.restore()
cover.font='900 252px Arial'
cover.save()
cover.translate(48,317)
cover.scale(903/cover.measureText('DECKDROP').width,1)
cover.fillText('DECKDROP',0,0)
cover.restore()
cover.save()
cover.beginPath()
cover.rect(36,350,928,514)
cover.clip()
for(let i=0;i<88;i++){
 cover.beginPath()
 for(let x=30;x<=980;x+=3){
 const y=590+i*4+110*Math.sin(x/148+i*.023)+77*Math.sin(x/78+i*.05)-180*Math.exp(-((x-330)**2)/23000)
 cover.lineTo(x,y)
 }
 cover.lineWidth=3.8
 cover.stroke()
}
cover.restore()
cover.fillRect(35,865,930,3)
for(let x=65;x<279;){
 const w=2+Math.floor(random()*8)
 cover.fillRect(x,886,w,56)
 x+=w+Math.floor(random()*7)+2
}
cover.font='bold 26px monospace'
cover.fillText('SIDE A',310,924)
const pixels=cover.getImageData(0,0,1000,1000)
for(let i=0;i<pixels.data.length;i+=4){
 const n=(random()-.5)*37
 for(let j=0;j<3;j++)pixels.data[i+j]+=n
}
cover.putImageData(pixels,0,0)
const ctx=document.getElementById('label').getContext('2d')
ctx.translate(220,220)
ctx.fillStyle=ctx.strokeStyle=ink
ctx.lineWidth=3
ctx.beginPath();ctx.arc(0,0,199,0,2*Math.PI);ctx.stroke()
ctx.font='bold 32px Arial'
ctx.textAlign='center'
const type='DECKDROP  ✦  DECKDROP  ✦  DECKDROP  ✦  '
for(const glyph of type){
 ctx.fillText(glyph,0,-158)
 ctx.rotate(2*Math.PI/type.length)
}
ctx.beginPath();ctx.arc(0,0,17,0,2*Math.PI);ctx.fill()
ctx.transform(1,0,-.2,1,-18,-86)
ctx.lineWidth=17;ctx.lineCap='round'
;[27,70,47,22].forEach((h,i)=>{
 const x=i*28-42
 ctx.beginPath();ctx.moveTo(x,-h/2);ctx.lineTo(x,h/2);ctx.stroke()
})
ctx.setTransform(1,0,0,1,220,220)
ctx.font='bold 30px monospace';ctx.fillText('SIDE A',0,96)
