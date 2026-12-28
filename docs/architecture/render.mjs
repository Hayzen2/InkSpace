// Run with Node 22+. Pass the light Archify system SVG export for its embedded logos.
// The static edition adds landscape placement, flow colors and roadmap boundaries.
import {readFileSync, writeFileSync} from 'node:fs'
const file = name => new URL(name, import.meta.url)
const read = name => JSON.parse(readFileSync(file(name+'.json'),'utf8'))
const arch = read('system'), db = read('database')
const logos = readFileSync(process.argv[2] || file('system.svg'),'utf8')
const marks = Object.fromEntries([...logos.matchAll(/data-brand-mark="(\w+)"[^>]*>[\s\S]*?<path d="([^"]+)"/g)].map(m=>[m[1],m[2]]))
const ink='#142941', muted='#475d74', blue='#225cc9', purple='#7442be', teal='#007c70', orange='#bb4c0a', slate='#49627d'
const icons={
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
let parts=[]
const put = s=>parts.push(s)
function rect(x,y,w,h,fill,stroke='none',r=12,dash=false,sw=1.6){
 put(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash?' stroke-dasharray="7 5"':''}/>`)
}
function txt(x,y,s,size=18,w=500,c=ink,anchor='start',mono=false){
 put(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${c}" text-anchor="${anchor}"${mono?' font-family="Consolas, monospace"':''}>${s.replaceAll('&','&amp;').replaceAll('<','&lt;')}</text>`)
}
function icon(x,y,k,c,size=24){
 const d=icons[k]||marks[k]
 if(!d)throw Error('Missing icon '+k)
 put(`<g transform="translate(${x} ${y}) scale(${size/24})"${marks[k]?' data-brand-mark="'+k+'"':''}><path d="${d}" ${marks[k]?'fill="'+c+'"':'fill="none" stroke="'+c+'" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"'}/></g>`)
}
function line(d,c,both=false,end=true,dash=false){
 put(`<path d="${d}" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"${dash?' stroke-dasharray="7 5"':''}${both?' marker-start="url(#a'+c.slice(1)+')"':''}${end?' marker-end="url(#a'+c.slice(1)+')"':''}/>`)
}
function start(h,num,title,desc){
 parts=[]
 put(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="${h}" viewBox="0 0 1600 ${h}" font-family="Segoe UI, Arial, sans-serif" role="img" aria-labelledby="title desc">
<title id="title">Inkspace · ${title}</title><desc id="desc">${desc}</desc><defs>`)
 for(const c of [blue,teal,orange,slate])put(`<marker id="a${c.slice(1)}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto-start-reverse" markerUnits="userSpaceOnUse" viewBox="0 0 8 9"><path d="M0 0L8 4.5 0 9Z" fill="${c}"/></marker>`)
 put('</defs>')
 rect(0,0,1600,h,'#fbfcfe','none',0)
 txt(40,42,'INKSPACE    /    '+num,17,700,blue)
 txt(38,92,title,39,700)
 for(const [x,label,planned] of [[1240,'Implemented',false],[1430,'Planned',true]]){
 rect(x,58,32,23,'white',slate,5,planned,2);txt(x+43,76,label,17,600)
 }
}
function save(name){writeFileSync(file(name+'.svg'),parts.join('\n')+'\n</svg>\n')}
function panel(x,y,w,h,title,c,logo){
 rect(x,y,w,h,c+'08',c+'55',20)
 icon(x+24,y+21,logo,({vue:'#059669',spring:'#519525',docker:'#1671ce',postgresql:'#326690'})[logo]||c,29)
 txt(x+64,y+44,title,23,700)
}
function card(id,x,y,w,k,c,title,sub,planned=false){
 const item=arch.components.find(a=>a.id===id)
 put('<g id="'+id+'">')
 rect(x,y,w,94,'white',c,13,planned)
 icon(x+15,y+18,k,c,23)
 txt(x+47,y+37,title||item.label,18,700)
 txt(x+15,y+71,sub||item.sublabel,16,500,muted)
 put('</g>')
}
start(950,'01','System architecture','Strokes stay in the browser. The engine keeps document state, raster buffers and the renderer apart and reports changes to the Vue workspace. IndexedDB restores the latest project. The cloud UI is a session-only mock; the browser calls the API only to check readiness.')
for(const [x,c,s] of [[506,blue,'Draw & render'],[706,teal,'Autosave & recover'],[965,orange,'Cloud save & sync']]){
 line('M'+x+' 69h36',c);txt(x+47,75,s,17,600)
}
panel(36,128,988,780,'Client  /  Browser',blue,'vue')
txt(316,172,'Vue 3  ·  Vite  ·  TypeScript',19,600,muted)
rect(689,145,307,40,'#dfebff','none',20)
txt(842,171,'Drawing needs no backend',18,700,blue,'middle')
card('pen',60,224,208,'pen',blue,'Artist','Pen tablet or mouse')
card('input',304,224,208,'pointer',blue,'Pointer Events','Inline input handling')
card('engine',548,224,208,'engine',purple,null,'Shows one document')
card('brush',792,224,208,'rust',purple,null,'Brush compute')
txt(61,347,'Targets · Wacom, XP-Pen, Huion',16,500,muted)
for(const x of [269,513,757])line('M'+x+' 271h33',blue)
card('history',60,400,208,'history',blue,'Undo / redo','12 strokes per tab')
card('doc',304,400,208,'layers',blue,null,'One in each tab')
card('rasters',548,400,208,'grid',purple,null,'Accounted, budgeted')
card('renderer',792,400,208,'canvas',purple,null,'Dirty regions · previews')
line('M896 319V362H702V398',blue)
txt(842,353,'Pixel patch',16,600,blue,'middle')
line('M610 319V398',blue)
txt(618,352,'Canvas 2D',16,600,blue);txt(618,373,'fallback',16,600,blue)
line('M548 300H530V380H430V398',blue)
txt(480,372,'Edits',16,600,blue,'middle')
line('M302 447H270',blue,true)
line('M514 447H546',blue)
line('M758 447H790',blue)
// The engine reports document changes and session changes on separate
// channels, so the workspace gets two lines.
line('M758 296H768V548H690V588',blue)
line('M758 308H782V566H722V588',blue)
txt(682,575,'Document · session changes',15,600,blue,'end')
card('local',60,590,208,'store',teal,null,'Projects & files')
card('autosave',304,590,208,'disk',teal,'Local autosave','Per-project queue')
card('workspace',548,590,208,'layers',blue,null,'Tabs · panels · status')
card('cloud',792,590,208,'cloud',blue,'Service adapters','Cloud mocked in UI')
line('M546 637H514',teal,true)
line('M302 637H270',teal,true)
txt(408,575,'Save / open',17,600,teal,'middle')
// Real cloud saving from the UI is planned: the adapters only simulate it today.
line('M758 660H790',orange,true,true,true)
txt(884,712,'Planned cloud save · .inkproj',16,600,orange,'end')
txt(60,751,'PLANNED IN THE BROWSER',16,700,muted)
rect(548,733,452,26,'white',purple,8,true)
txt(774,752,'GPU rendering  ·  under evaluation',15,600,purple,'middle')
card('opfs',60,782,208,'folder',teal,'OPFS','Under evaluation',true)
card('workers',304,782,208,'chip',purple,'Web Workers','Archive processing',true)
card('controller',548,782,208,'pointer',blue,'Input controller','Standalone module',true)
card('queue',792,782,208,'sync',blue,'Automatic sync','Opt-in retry queue',true)
line('M896 780V686',orange)
panel(1080,128,484,170,'Infrastructure  /  Docker Compose',slate,'docker')
rect(1102,197,440,76,'white',slate)
rect(1120,217,36,36,'#098442','none',8);txt(1138,244,'N',25,700,'white','middle')
txt(1172,242,'Nginx',21,700);txt(1264,242,'Reverse proxy  ·  /api/',18,500,muted)
line('M1002 637H1052V235H1100',orange,true)
put('<text transform="translate(1044 470) rotate(-90)" font-size="16" font-weight="600" fill="'+orange+'" text-anchor="middle" font-family="Consolas, monospace">/api/health</text>')
panel(1080,330,484,350,'Backend  /  Spring Boot · Java',orange,'spring')
line('M1500 275V394',orange,true)
rect(1102,396,440,68,'white',orange)
icon(1118,418,'api',orange);txt(1153,436,'REST API',18,700)
icon(1265,418,'lock',orange);txt(1298,425,'Authentication',17,700);txt(1298,448,'JWT & authorization',16,500,muted)
line('M1130 466V554',orange,true)
card('projects',1102,556,208,'folder',orange,'Projects','Owner-scoped CRUD')
card('storage',1334,556,208,'box',orange,null,'Read, write, delete')
line('M1312 578H1332',orange,true)
rect(1162,488,380,42,'white',orange,8,true)
txt(1352,515,'Project version management',17,600,orange,'middle')
panel(1080,712,484,211,'Data storage',teal,'store')
card('pg',1102,782,208,'postgresql',teal,null,'Users & projects')
rect(1102,884,208,22,'white',teal,6,true)
txt(1206,900,'Version references',15,600,teal,'middle')
card('minio',1334,782,208,'box',teal,null,'Artwork · .inkproj')
line('M1206 652V697H1298V780',orange,true)
line('M1438 652V780',orange,true)
txt(1252,729,'readiness',15,600,orange,'middle')
txt(1446,729,'readiness',15,600,orange)
save('system')

start(856,'02','Project data model','Each project belongs to one user. Its object key locates an editable ZIP in MinIO. Version references are planned.')
txt(565,76,'Flyway V1   /   2 tables   /   All columns required',19,600,muted)
panel(36,128,1008,536,'PostgreSQL  /  Relational metadata',teal,'postgresql')
panel(1104,128,460,536,'MinIO  /  Object storage',teal,'box')
function table(entity,x,y){
 put('<g id="'+entity.id+'">')
 const w=396
 rect(x,y,w,62+entity.attributes.length*49,'white',teal)
 rect(x+1,y+1,w-2,60,'#d8f1ee','none',11)
 icon(x+18,y+18,'grid',teal)
 txt(x+57,y+39,entity.label,23,700,ink,'start',true)
 entity.attributes.forEach(({name,type,key},i)=>{
 const top=y+62+i*49
 if(i)rect(x+1,top,w-2,1,'#dbe6e9','none',0)
 if(name==='object_key'||key==='fk')rect(x+1,top+1,w-2,47,key?'#ebf2ff':'#fff3e9','none',0)
 if(key){
 const c=key==='fk'?blue:key==='uk'?purple:teal
 rect(x+14,top+10,38,29,c,'none',7)
 txt(x+33,top+30,key.toUpperCase(),15,700,'white','middle')
 }
 txt(x+65,top+31,name,18,600,ink,'start',true)
 txt(x+w-18,top+31,type,17,500,muted,'end',true)
 })
 put('</g>')
}
table(db.entities[0],62,219)
table(db.entities[1],622,219)
line('M459 305.5H540V354.5H621',blue,false,false)
txt(478,293,'1',19,700,blue)
txt(600,341,'0..*',19,700,blue,'end')
txt(540,387,'owns',18,700,blue,'middle')
txt(540,411,'Delete cascades',15,500,muted,'middle')
txt(63,531,'KEYS',16,700,muted)
for(const [i,k,c,label] of [[0,'PK',teal,'Primary key'],[1,'FK',blue,'Foreign key'],[2,'UK',purple,'Unique']]){
 const x=63+i*180
 rect(x,552,38,29,c,'none',7);txt(x+19,572,k,15,700,'white','middle');txt(x+48,573,label,17,600)
}
txt(63,622,'One owner per project  ·  Zero or more projects per user',18,500,muted)
rect(1130,219,408,405,'white',teal)
icon(1159,250,'file',teal,40)
txt(1211,277,'Editable artwork',24,700)
txt(1160,332,'One current ZIP per project',20,600)
txt(1160,365,'project.json  ·  Embedded PNG layers',17,500,muted)
rect(1146,414,376,76,'#fff3e9','none')
txt(1334,459,'{owner_id}/{id}.inkproj',22,700,orange,'middle',true)
line('M1022 452.5H1144',orange)
txt(1334,538,'API lookup by object key',19,700,orange,'middle')
txt(1334,576,'Updates reuse the same key',18,500,muted,'middle')
rect(36,698,1528,119,'#f5f3fc',purple,18,true,2)
icon(64,738,'history',purple,36)
txt(121,750,'Project versions',23,700)
txt(121,781,'Planned  ·  F021',17,600,purple)
txt(440,746,'PostgreSQL',20,700,teal)
txt(440,781,'Version identity, revision, key, checksum and size',18,500,muted)
line('M944 757H1090',orange)
txt(1130,746,'MinIO',20,700,teal)
txt(1130,781,'Immutable artwork per revision',18,500,muted)
save('database')
