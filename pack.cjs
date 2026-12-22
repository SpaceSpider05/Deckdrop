// Run once before building the portable release. All assets stay local.
const fs=require("node:fs"), zlib=require("node:zlib"), crypto=require("node:crypto")
process.chdir(__dirname)
fs.mkdirSync("bundle",{recursive:true})
const files={"node.exe":process.execPath,"yt-dlp.exe":"yt-dlp.exe","ffmpeg.exe":"node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe"}
let entries=[]
for(const [name,file] of Object.entries(files)){
  const data=fs.readFileSync(file)
  const digest=crypto.createHash("sha256").update(data).digest("hex")
  const bytes=zlib.gzipSync(data,{level:6})
  fs.writeFileSync("bundle/"+name+".gz",bytes)
  entries.push('("'+name+'","'+digest+'",include_bytes!("'+name+'.gz") as &[u8])')
  console.log(name,bytes.length,digest)
}
fs.writeFileSync("bundle/assets.rs",'&['+entries.join(',\n')+']')
