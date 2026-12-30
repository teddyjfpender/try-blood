import {repertoire,notes} from './repertoire.mjs'
import {palette,createProject} from './model.mjs'
import {songSeconds,pitchNames} from './sequence.mjs'
import {button as b,icon,esc,count,colors} from './ui.mjs'
import {Transport} from './transport.mjs'

const labels={
  letters:['Tape house',4],
  concerto:['Piano concerto',0],
  duet:['Cello duet',3],
  summit:['Melodic techno',4],
  pocket:['Vocal cuts',0],
  fracture2:['Broken beat',2],
  pulse:['Driving house'],fracture:['Broken electronic'],haze:['Melodic house'],echo:['Swung house']
}

// Audition a transition at its written tempo and mix. In particular, a
// build or a spoken sentence should resolve before the preview repeats.
export function previewPair(id,project) {
  const start=labels[id][1]
  return {...project,arrangement:project.arrangement.slice(start,start+2)}
}

// Fold a time-indexed series of tone curves into compact record sleeves.
// No image requests, dependencies or pre-rendered media.
export function sleeve(id) {
  const keys=['summit','concerto','pocket','duet','fracture2','letters']
  const index=keys.indexOf(id)
  const [base,a,z]=[
    ['#1f122b','#f95538','#ffd2aa'],['#13172f','#778ef6','#bceaff'],
    ['#352335','#f27e98','#ffd896'],['#22141b','#a65a55','#ffd6ad'],
    ['#091f21','#5bf3c5','#ebfb98'],['#31251a','#ffd15e','#ff8481']
  ][index] || ['#242629','#fff','#ccc']
  const paths=count(38,i=>{
    const t=i/37
    let d=''
    for(let j=0;j<=100;j++) {
      const u=j/100, x=u*240
      let y=0
      if(index===0) y=148-106*Math.pow(1-Math.abs(2*u-1),2.4)+t*63+6*Math.sin(u*14+t*8)
      else if(index===1) y=75+t*98+(58-29*t)*Math.sin(u*5+t*3)
      else if(index===2) y=117+(.32+t)*Math.sin(25*u+t*4)*Math.exp(-Math.pow((u-.45)/.21,2))*64+t*26
      else if(index===3) y=103+t*36+Math.sin(6*u+(i%2)*Math.PI+t*1.5)*59
      else if(index===5) y=55+115*t+32*Math.cos(6.28*u+t*3.2)+12*Math.sin(13*u-4*t)
      else y=138+40*t+(j%9<5?1:-1)*Math.cos(Math.floor(j/9)*2+t*7)*45
      d+=(j?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)
    }
    return '<path d="'+d+'" fill="none" stroke="url(#ink-'+id+')" opacity="'+(.45+t*.51)+'" stroke-width="1.5"/>'
  })
  return `<svg viewBox="0 0 240 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="ink-${id}" x1="0" x2="1" y1="0" y2="0.5"><stop stop-color="${a}"/><stop offset="1" stop-color="${z}"/></linearGradient>
    <radialGradient id="lit-${id}"><stop stop-color="${a}" stop-opacity=".43"/><stop offset="1" stop-color="${base}" stop-opacity="0"/></radialGradient></defs>
    <rect width="240" height="210" fill="${base}"/><circle cx="120" cy="109" r="142" fill="url(#lit-${id})"/>
    ${index===0?'<circle fill="#f47446" cx="120" cy="58" r="28"/>':''}${paths}
  </svg>`
}

export class LibraryPreview {
  constructor(onError) { this.onError=onError }
  show(dialog) {
    const keys=['summit','concerto','duet','pocket','fracture2','letters'].filter(id=>repertoire[id])
    const original=['pulse','fracture','haze','echo']
    dialog('Explore projects',`<div class="gallery">
      <div class="gallery-top row"><span id="preview-status" role="status">Play a transition, then open your own editable copy.</span><div class="spacer"></div>
      ${b('import','Import project or MIDI',icon('upload')+'Import','solid')}
      ${b('newProject:empty','Blank project',icon('plus',14)+'Blank project','primary')}</div>
      <div class="albums">${keys.map((id,i)=>{
        const [name,tempo,root,scale]=palette[id]
        return `<article class="album" style="--c:${colors[[0,6,1,7,4,2][i]]}">
          <div class="sleeve">${sleeve(id)}<small>0${i+1} / ${labels[id][0]}</small>
          ${b('auditionProject:'+id,'Listen to '+name,icon('play',16),'start-piece','aria-pressed="false"')}<div class="preview-playhead"></div></div>
          <strong>${esc(name)}</strong>
          <small>${tempo} BPM · ${pitchNames[root]} ${scale}</small>
          <p>${esc(notes[id])}</p>
          ${b('newProject:'+id,'Open '+name,'Open project '+icon('next',13),'solid')}
        </article>`
      }).join('')}</div>
      <div class="row"><small>Original sessions</small></div>
      <div class="classics">${original.map((id,i)=>b('newProject:'+id,palette[id][0],'<strong>'+palette[id][0]+'</strong><span>'+labels[id][0]+' · '+palette[id][1]+' BPM</span>','solid template','style="--c:'+colors[i+2]+'"')).join('')}</div>
    </div>`)
  }
  stop() {
    if (!this.current) return
    const {t,button,frame,player}=this.current
    this.current=null
    cancelAnimationFrame(frame)
    t.stop(true)
    const release=()=>{
      t.engine?.dispose()
      t.context?.close().catch(()=>{})
    }
    if (player) player.then(release,release)
    else release()
    button.innerHTML=icon('play',16)
    button.classList.remove('listening')
    button.setAttribute('aria-pressed','false')
    button.nextElementSibling.style.transform='scaleX(0)'
    const status=document.querySelector('#preview-status')
    if (status) {
      status.classList.remove('active')
      status.textContent='Play a transition, then open your own editable copy.'
    }
  }
  async toggle(id,studio) {
    const same=this.current?.id===id
    this.stop()
    if (same) return
    if (studio.playing||studio.starting) studio.stop()
    const project=createProject(id)
    const excerpt=previewPair(id,project)
    const t=new Transport(()=>excerpt,()=>{},err=>{
      if (this.current?.t===t) { this.stop(); this.onError(err) }
    })
    const button=document.querySelector('[data-do="auditionProject:'+id+'"]')
    const preview=this.current={id,t,button}
    t.reset(excerpt.arrangement[0].scene)
    t.mode='song'
    t.loop=true
    button.innerHTML=icon('stop',15)
    button.classList.add('listening')
    button.setAttribute('aria-pressed','true')
    const status=document.querySelector('#preview-status')
    const names=excerpt.arrangement.map(a=>project.scenes[a.scene].name)
    const length=songSeconds(excerpt)
    status.classList.add('active')
    status.textContent=names.join(' → ')+' · '+Math.round(length)+' s loop · '+Math.round(songSeconds(project))+' s full piece'
    try {
      preview.player=t.play()
      await preview.player
      if (this.current!==preview) return
      const start=t.visible.time??t.frames[0]?.time??t.context.currentTime
      const update=()=>{
        if (this.current!==preview) return
        const position=Math.max(0,t.context.currentTime-start)%length
        button.nextElementSibling.style.transform='scaleX('+position/length+')'
        preview.frame=requestAnimationFrame(update)
      }
      update()
    }
    catch (err) { if (this.current?.t===t) {this.stop(); throw err} }
  }
}
