// Node 22+, no packages. Each Archify workflow supplies the nodes and connections.
// Landscape routing uses grid coordinates [column,row]. Fractional cells are gutters.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const here = new URL('.',import.meta.url)
const read = path => readFileSync(new URL(path, here),'utf8')
const base = read('../architecture/system.svg')
const marks = Object.fromEntries([...base.matchAll(/data-brand-mark="(\w+)"[^>]*>[\s\S]*?<path d="([^"]+)"/g)].map(m=>[m[1],m[2]]))
const ink='#142941', muted='#475d74', blue='#225cc9', purple='#7442be', teal='#007c70', orange='#bb4c0a', slate='#49627d'
const red='#ad384d'
const MOCK='1.5 4.5' // dotted outline: the step exists in the UI only as a session-only mock
const icons = {
 pen:'M3 21l2-7L17 2l5 5-12 12z M14 5l5 5M5 14l5 5',
 pointer:'M4 3l16 9-7 1 4 7-3 2-4-8-5 5z',
 engine:'M3 7h18M3 17h18M8 4v6M16 14v6',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 history:'M3 5v6h6M3 11a9 9 0 1 1 2 7M12 7v6l4 2',
 canvas:'M2 4h20v16H2zM2 16l6-6 6 6 4-4 4 4M16 8h1',
 chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
 cloud:'M7 18H6a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 0 1 0 9h-1M12 21V11m-4 4 4-4 4 4',
 disk:'M3 3h14l4 4v14H3zM7 3v7h9V3M7 21v-7h10v7',
 folder:'M2 5h8l2 3h10v12H2z',
 store:'M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0M3 6v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0',
 box:'M2 7l10-5 10 5v10l-10 5-10-5zM2 7l10 5 10-5M12 12v10',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 api:'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
 sync:'M3 10a9 9 0 0 1 16-4l2 3M15 9h6V3M21 14a9 9 0 0 1-16 4l-2-3M9 15H3v6',
 grid:'M2 3h20v18H2zM2 9h20M2 15h20M9 9v12',
 file:'M5 2h9l5 5v15H5zM13 2v6h6M9 12h6M9 16h6'
}
const sheets = {
  '01': {
    rows:['vue','canvas','cloud'],
    ports:{'blank-restore':[1.24,1.75],'edit-export':[3.32,4],'import-restore':[2.13,2.13],'auth-upload':[2.8,2]},
    via:{'blank-restore':[[1.24,0.52],[1.75,0.52]],'edit-export':[[3.32,0.55],[4,0.55]],'auth-upload':[[2.8,1.5],[2,1.5]],'offline-open':[]},
    labels:{'auth-upload':[2.42,1.49]},
    note:'The library moves projects of earlier versions once. While storage is slow, new drawings can start. Offline launch needs the planned app cache.'
  },
  '02': {
    rows:['pointer','rust','canvas','history'],
    ports:{'wasm-fallback':[4.8,4]},
    via:{'wasm-fallback':[[4.8,0.5],[4,0.5]],'control-module':[[4,0.38],[3,0.38]],'rust-pixels':[[5,2]]},
    labels:{'wasm-fallback':[4.5,0.5]},
    note:'Changing the view changes one matrix and draws no pixel. Tablet brands are compatibility targets. Without a working WASM step, the TypeScript brush paints the segment.'
  },
  '03': {
    rows:['pen','layers','history','canvas'],
    ports:{'visible-lock':[2.2,2.83],'lock-paint':[3.15,3.15],'update-mix':[1.18,4.83],'mix-refresh':[5.14,5.14]},
    via:{
      'visible-lock':[[2.2,0.5],[2.83,0.5]],'update-mix':[[1.18,1.42],[4.83,1.42]],
      'update-commands':[[1,1.56],[4,1.56]],'commands-mix':[[4.5,2],[4.5,1]],
      'before-mix':[[1,2.4],[5.49,2.4],[5.49,1]],'after-mix':[[3,2.4],[5.49,2.4],[5.49,1]],
      'fits-refuse':[[1,3.42],[5,3.42]]
    },
    labels:{'fits-refuse':[3,3.42]},
    note:'Undo, redo and canvas changes are prepared beside the document and swapped in only when complete. Opacity and visibility edits are not steps.'
  },
  '04': {
    rows:['disk','store','history','folder'],
    ports:{'ok-failed':[4.8,1],'ok-conflict':[5.3,5]},
    via:{'ok-failed':[[4.8,0.39],[1,0.39]],'pack-opfs':[[3,0.58],[4,0.58]],'prior-quota':[[3,1.5],[3.5,1.5],[3.5,3]],'failed-prior':[[1,1.5],[3,1.5]],'ok-conflict':[[5.3,0.45],[5.49,0.45],[5.49,2.5],[5,2.5]]},
    labels:{'ok-failed':[4.6,0.39],'ok-confirm':[5.12,0.59],'prior-quota':[3.65,2.45],'capture-pause':[2.3,0.7],'ok-conflict':[5.3,2.5]},
    note:'A failed save leaves changes pending. Writes stop while a failed brush restore leaves pixels unsure. Without an answer from storage the result is unknown, and no second write starts.'
  },
  '05': {
    rows:['vue','spring','sync','cloud'],
    ports:{'auth-login':[0.13,0.13],'login-auth':[-0.13,-0.13],'online-error':[3,2.25],'upload-error':[1.9,1.9]},
    via:{'online-error':[[3,0.5],[2.25,0.5]],'attempt-wait':[[2,3]]},
    labels:{'online-error':[2.57,0.5],'attempt-wait':[2.15,2.55]},
    note:'Creating a project assigns its owner from the JWT. Updating it checks the existing owner. A failed local write does not block an upload.'
  },
  '06': {
    rows:['vue','spring','lock','lock'],
    ports:{'cloud-draw':[0.8,0],'password-issue':[4.8,4]},
    via:{'cloud-draw':[[0.8,0.5],[0,0.5]],'password-issue':[[4.8,0.5],[4,0.5]],'issue-session':[[4,1.58],[5,1.58]],'insert-deny':[[3,1.43],[5,1.43]]},
    labels:{'cloud-draw':[0.5,0.5],'password-issue':[4.5,0.5],'insert-deny':[3.54,1.43]},
    note:'The service checks the project ID together with the JWT user ID. Missing projects and projects owned by someone else both return 404.'
  },
  '07': {
    rows:['file','layers','canvas','folder'],
    names:['Import','Other inputs','Export','Other outputs'],
    positions:{reject:[0,1],import:[1,1],images:[2,1],psd:[3,1],build:[4,1],choose:[0,2],capture:[1,2],flat:[2,2],merge:[3,2],encode:[4,2],download:[5,2],out:[0,3],layers:[2,3],pack:[3,3],more:[4,3]},
    labels:{'valid-reject':[1.6,0.42]},
    via:{'valid-reject':[[2,0.42],[0,0.42]],'import-psd':[[1,1.38],[3,1.38]],'images-build':[[2,0.61],[4,0.6]],'build-render':[[5,1]],
      'pack-download':[[3,3.41],[5,3.41]],'merge-more':[[3,2.5],[4,2.5]]},
    note:'Damaged files and unknown data open only as a copy, after a question. A project over the limits is offered as a recovery file.'
  }
}

const esc = t => t.replaceAll('&','&amp;').replaceAll('<','&lt;')
const pick = (n,pattern) => pattern.test(n.id+' '+n.label+' '+(n.sublabel||''))
function symbol(n){
 const custom={open:'vue',doc:'file',rust:'rust',draw:'pen',before:'history',after:'history',again:'history',control:'engine',module:'engine',end:'pen',normalize:'pointer',confirm:'disk',done:'cloud',retry:'sync',timer:'disk',grant:'lock',issue:'lock',save:'store',refresh:'canvas',resize:'canvas',cut:'history',overwrite:'sync',error:'cloud',tool:'pen'}
 if(custom[n.id])return custom[n.id]
 if(pick(n,/PostgreSQL/))return 'postgresql'
 if(pick(n,/MinIO/))return 'box'
 if(pick(n,/Spring Boot/))return 'spring'
 if(pick(n,/history|[Uu]ndo|[Rr]edo|before|after|checkpoint|stroke end/))return 'history'
 if(pick(n,/layer|Layer|omposite/))return 'layers'
 if(pick(n,/JWT|assword|owner|login|register|session|access|[Ss]ign in|[Ll]ock/))return 'lock'
 if(pick(n,/cloud|upload|[Cc]loud|[Oo]ffline/))return 'cloud'
 if(pick(n,/storage|IndexedDB|PostgreSQL/))return 'store'
 if(pick(n,/save|[Ss]napshot|dirty|[Aa]utosave/))return 'disk'
 if(pick(n,/draw|stroke|[Pp]en\b|[Bb]rush|tool/))return 'pen'
 if(pick(n,/ointer|[Ss]elect|[Cc]hoose/))return 'pointer'
 if(pick(n,/anvas|pixel|[Ii]mage/))return 'canvas'
 if(pick(n,/ZIP|[Ff]ile|[Pp]roject|[Ee]xport|[Ii]mport|[Ee]ncode|[Dd]ecode/))return 'file'
 if(pick(n,/retry|attempt|queue|[Rr]etry|[Rr]eopen/))return 'sync'
 if(n.type==='database')return 'store'
 return n.icon==='active'?'chip':'engine'
}
const X=c=>276+c*236, Y=r=>235+r*194
function render(name){
 const data=JSON.parse(read(name)), num=name.slice(0,2), sheet=sheets[num]
 const {nodes,edges,lanes,meta}=data
 const height=194*sheet.rows.length+210
 const svg=[]
 const put=s=>svg.push(s)
 const text=(x,y,str,size=18,weight=600,color=ink,anchor='middle')=>{
   put(`<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${color}">${esc(str)}</text>`)
 }
 // dash: false (solid), true (planned, long dashes) or a dasharray string (mocked uses dots).
 const box=(x,y,w,h,r,fill,stroke='none',dash=false,sw=1.6)=>put(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash?` stroke-dasharray="${dash===true?'7 5':dash}"`:''}/>`)
 function icon(x,y,k,c,size=24){
   const d=icons[k]||marks[k]
   if(!d)throw Error('Missing icon '+k)
   c=({vue:'#059669',spring:'#519525',postgresql:'#326690'})[k]||c
   put(`<g transform="translate(${x-size/2} ${y-size/2}) scale(${size/24})"><path d="${d}" ${marks[k]?'fill="'+c+'"':'fill="none" stroke="'+c+'" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"'}/></g>`)
 }
 put(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="${height}" viewBox="0 0 1600 ${height}" font-family="Segoe UI, Arial, sans-serif" role="img" aria-labelledby="title desc">
<title id="title">Inkspace · ${esc(meta.title)}</title><desc id="desc">${esc(meta.subtitle+' '+sheet.note)}</desc><defs>`)
 for(const c of [blue,teal,orange,slate,red])put(`<marker id="a${c.slice(1)}" markerWidth="10" markerHeight="11" refX="9" refY="5.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0L10 5.5 0 11Z" fill="${c}"/></marker>`)
 put('</defs>')
 box(0,0,1600,height,0,'#fbfcfe')
 text(36,36,'INKSPACE   /   FLOW '+num,17,700,blue,'start')
 text(34,84,meta.title,38,700,ink,'start')
 text(36,120,meta.subtitle,19,500,muted,'start')
 const main=({'04':teal,'05':orange,'06':orange})[num]||blue
 function arrow(points,c,dash){
   put(`<polyline points="${points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="${dash?2.5:3.3}" stroke-linejoin="round"${dash?' stroke-dasharray="7 5"':''} marker-end="url(#a${c.slice(1)})"/>`)
 }
 // Sheets with UI steps that only run against the session-only mock get a fifth legend entry.
 const mocked=nodes.some(n=>n.tag==='Mocked')
 const legend=mocked
   ?[[722,'Main path',false],[872,'Alternate',true],[1022,'Implemented',false],[1212,'Mocked in UI',MOCK],[1414,'Planned',true]]
   :[[837,'Main path',false],[994,'Alternate',true],[1154,'Implemented',false],[1364,'Planned',true]]
 for(const [x,lab,dash] of legend){
   if(lab==='Main path'||lab==='Alternate')arrow([[x,69],[x+42,69]],dash?slate:main,dash)
   else box(x,57,36,24,5,'white',slate,dash,2)
   text(x+53,75,lab,17,600,ink,'start')
 }
 const rows=sheet.names||lanes.map(l=>l.label)
 rows.forEach((title,r)=>{
   const c=({cloud:orange,spring:orange,rust:purple,disk:teal,store:teal,folder:teal})[sheet.rows[r]]||blue
   box(28,Y(r)-79,1544,158,19,c+'08',c+'44')
   icon(100,Y(r)-15,sheet.rows[r],c,29)
   const words=title.length>12?title.split(' '):[title]
   words.forEach((word,j)=>text(100,Y(r)+22+j*20,word,17,700,ink))
 })
 const map={}
 for(const n of nodes){
   const [col,row]=sheet.positions?.[n.id]||[n.col,lanes.findIndex(l=>l.id===n.lane)]
   n.x=X(col);n.y=Y(row);n.ask=n.icon==='decision'
   n.color=['deny','reject','refuse','missing','invalid','blocked','failed','error'].includes(n.id)?red:
     n.icon==='active'?purple:({database:teal,frontend:blue,external:blue,backend:orange,security:orange,cloud:orange})[n.type]
   map[n.id]=n
 }
 const tags=[]
 function clip(n,p,col){
   if(col!==undefined){
     const x=X(col), h=n.ask?62*(1-Math.abs(x-n.x)/100):49
     return [x,n.y+Math.sign(p[1]-n.y)*h]
   }
   const dx=p[0]-n.x,dy=p[1]-n.y
   if(dx&&dy)throw Error('Missing bend '+name+' '+n.id+' '+p)
   if(!dx&&!dy)throw Error('Zero segment '+n.id)
   return [n.x+Math.sign(dx)*(n.ask?101:98),n.y+Math.sign(dy)*(n.ask?62:49)]
 }
 for(const e of edges){
   const a=map[e.from],b=map[e.to],dash=e.variant==='dashed'
   const turns=(sheet.via[e.id]||[]).map(([x,y])=>[X(x),Y(y)])
   const [start,end]=sheet.ports?.[e.id]||[]
   const points=[clip(a,turns[0]||[b.x,b.y],start),...turns,clip(b,turns.at(-1)||[a.x,a.y],end)]
   let color=dash?slate:main
   if(b.color===red)color=red
   if(num==='01'&&['upload','load','login','auth'].includes(b.id))color=orange
   if(num==='01'&&['save','again','restore'].includes(b.id))color=teal
   if(num==='04'&&['find','check','restore','resume'].includes(b.id))color=teal
   put('<g id="route-'+e.id+'">')
   if(['pack-opfs','insert-deny','update-mix'].includes(e.id))
     put('<polyline points="'+points.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="#fbfcfe" stroke-width="9"/>')
   arrow(points,color,dash)
   put('</g>')
   if(e.label){
     const custom=sheet.labels?.[e.id]
     const [[x,y],[xx,yy]]=points
     const tx=custom?X(custom[0]):(x+xx)/2,ty=custom?Y(custom[1]):(y+yy)/2
     const vertical=!custom&&x===xx
     tags.push(()=>text(tx+(vertical?10:0),ty+(vertical?5:-10),e.label,15,700,color,vertical?'start':'middle'))
   }
 }
 for(const n of nodes){
   const {x,y,color:c,ask,label,sublabel}=n
   const plan=n.tag==='Planned'?true:n.tag==='Mocked'?MOCK:false
   put('<g id="'+n.id+'">')
   if(ask){
     put(`<path d="M${x} ${y-61}l100 61-100 61-100-61Z" fill="${c}0b" stroke="${c}" stroke-width="2"${plan?` stroke-dasharray="${plan===true?'7 5':plan}"`:''}/>`)
     let words=label.length>10?label.replace(/ (\S+)$/,'|$1').split('|'):[label]
     words.forEach((w,i)=>text(x,y+6+(i-(words.length-1)/2)*21,w,17,700))
   }else{
     box(x-97,y-48,194,96,13,'white',c,plan,1.8)
     icon(x,y-(sublabel?26:15),symbol(n),c)
     text(x,y+(sublabel?7:22),label,label.length>18?16:18,700)
     if(sublabel)text(x,y+31,sublabel,sublabel.length>21?14.5:16,500,muted)
   }
   put('</g>')
 }
 tags.forEach(f=>f())
 text(36,height-24,sheet.note,17,500,muted,'start')
 writeFileSync(new URL(name.replace('.json','.svg'),here),svg.join('\n')+'\n</svg>\n')
}
for(const name of readdirSync(here).filter(s=>/^0\d-.*\.json$/.test(s)))render(name)
