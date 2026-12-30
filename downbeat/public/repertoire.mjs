// Six original scores. They are written into ordinary clips once and every
// part remains editable. No opaque playback layer or preset-only effects.
import {loadBlood, euclidean} from './sequence.mjs'
import {voicemail} from './spoken.mjs'

const dsp = await loadBlood()

export const repertoire = {
  concerto: ['Tidal Windows', 86, 2, 'minor', 0],
  duet: ['Salt in the Bow', 68, 2, 'minor', 0],
  summit: ['Black Meridian', 130, 6, 'minor', .055],
  pocket: ['After the Call', 120, 4, 'minor', .29],
  letters: ['Postmark', 110, 11, 'minor', .22],
  fracture2: ['Relay Static', 144, 0, 'dorian', .11],
}

export const notes = {
  concerto: 'Piano concerto · Follow the opening violin theme into the right hand. The orchestra leaves the piano alone for the cadenza.',
  duet: 'Cello duet · Two bows trade a falling half step. Solo either line, then listen to the two parts cross in the middle.',
  summit: 'Melodic techno · Play Lift into Impact. The kick vanishes, the snare doubles and the mix holds its breath before the downbeat.',
  pocket: 'Voice and piano · An original AI voice note becomes a rhythm. Select Message to move the slice boundaries or record your own line.',
  letters: 'Tape house · Hear a voice note slow down in Hush. Reprise cuts the question into a melody and the felt piano answers.',
  fracture2: 'Broken beat · A seven-step relay and a fifteen-step rim turn against the backbeat. Change either length to sixteen to hear them lock.',
}

// Minimum-motion voicings retain common tones and allow the register to
// float. Bass notes and melodic appoggiaturas are composed independently.
function voiceLine(low, high, centre) {
  let previous = 0
  return pitches => {
    const mask = pitches.reduce((bits,n) => bits | 1 << n % 12, 0)
    previous = dsp.db_lead(mask, previous, low, high, centre)
    if (!previous) throw new Error('Cannot voice chord in this register')
    return [0,7,14,21].map(n => (previous >>> n) & 127)
  }
}

function score(p, {clip,step,track}) {
  function parts(instruments, names, bars, master, humanize) {
    p.tracks = instruments.map(args => track(...args))
    Object.assign(p.master, master)
    p.humanize = humanize
    p.arrangement = bars.map((length,scene) => ({scene,bars:length}))
    names.forEach((name,i) => { p.scenes[i].name = name })
  }
  function row(scene) {
    const lanes = p.scenes[scene].clips
    const loop = (lane,length) => { lanes[lane] = clip(length) }
    const active = new Set()
    function put(lane, at, pitch, velocity, gate=1, options={}) {
      if (!active.has(lane)) {
        if (lanes[lane].length === 16) loop(lane,64)
        active.add(lane)
      }
      const c = lanes[lane]
      if (at >= c.length || at < 0 || c.steps[at]) throw new Error('Check note at '+[scene,lane,at])
      c.steps[at] = step(pitch, {velocity:+velocity.toFixed(4), gate, ...options})
    }
    // Swell and rubato have the same underlying time across the ensemble.
    // A slightly earlier entrance is enough to give the soloist the lead.
    function play(lane,at,pitch,level,gate,offset=0,apex=39) {
      const arc = dsp.db_bloom(at,apex,64)
      const breath = dsp.db_breath(at,32) + dsp.db_breath(at-32,32)
      const shift = at===0 ? Math.max(0,offset) : offset + .102*breath
      put(lane,at,pitch,level*(.8+.2*arc),gate,{shift:+shift.toFixed(4)})
    }
    return {loop,put,play}
  }
  return {p,parts,row}
}

function chamber({p,parts,row}) {
  parts([
    ['Celli','cello',.51,.22,{tone:.41,drive:.01,reverb:.29}],
    ['Violas','strings',.29,-.1,{tone:.45,attack:.073,reverb:.32,drive:.01}],
    ['Violins','strings',.51,-.39,{tone:.61,attack:.052,reverb:.33,drive:.01}],
    ['Left hand','grand',.69,-.14,{tone:.41,reverb:.23,drive:0}],
    ['Right hand','grand',.84,.08,{tone:.64,reverb:.24,drive:0}],
    ['Pedal','grand',.54,.01,{tone:.47,reverb:.32,drive:0}],
    ['Divisi','strings',.26,.4,{attack:.14,tone:.48,reverb:.36,drive:.01}],
    ['Basses','strings',.36,.08,{tone:.29,attack:.096,reverb:.23,drive:.015}],
  ], ['Ritornello','Solo','Dialogue','Tempest','Tutti','Cadenza','Return','Harbour'],
    Array(8).fill(4), {gain:.91,pump:0,drive:.01,delay:0,reverb:.64}, .37)

  // D minor. The C sharp in the dominant and the B flat in the cadenza
  // make the final whole step above tonic sound newly clear on the return.
  const harmony = {
    d: [38, [2,5,9,4]],  b: [34, [10,2,5,9]],  g: [43, [7,10,2,9]],
    a: [33, [9,1,4,7]],  f: [36, [5,9,0,7]],   e: [40, [4,7,10,2]],
    c: [36, [0,4,7,10]], p: [33, [2,5,9,4]],   q: [33, [9,1,4,10]],
  }
  const changes = ['dbga','dfga','bfgd','bgea','dcba','ppqq','dfba','gqad']
  const tempo = [[76,86],[86,92],[92,97],[97,109],[109,82],[72,103],[101,88],[88,60]]
  const contours = [
    [[0,69,5],[6,72,1.8],[8,70,3.7],[12,69,2.6],[14,64,1.9]],
    [[0,65,6],[8,62,2.8],[11,65,1],[12,69,3.4]],
    [[0,70,3.8],[4,69,1.7],[6,67,4],[10,62,1.6],[12,65,3.8]],
    [[0,64,4],[4,62,3.8],[8,61,5.6],[14,64,1.4]],
  ]
  // Custom right-hand lines, with rests separating breaths and pickups.
  const solo = [
    [[0,69,3],[4,72,1.6],[6,70,1.7],[8,69,3],[11,64,.8],[12,65,3.6]],
    [[1,69,2.3],[4,67,1.3],[6,65,1.5],[8,72,3.3],[12,76,1.8],[14,77,1.7]],
    [[0,74,5.5],[6,70,1.8],[8,69,3],[12,67,1.8],[14,65,1.7]],
    [[0,64,2.6],[3,69,3.5],[7,67,.8],[8,64,3.6],[12,61,1.8],[14,73,1.4]],
  ]
  const dialogue = [
    [[0,74,2.6],[3,77,.9],[4,76,2],[6,74,4],[11,69,1],[12,70,3.5]],
    [[0,72,4.2],[5,69,1],[6,67,1.8],[8,65,4.5],[14,60,1.9]],
    [[0,62,2.6],[3,65,.9],[4,67,2],[6,70,4],[11,74,1],[12,77,3.1]],
    [[0,76,1.8],[2,74,5.2],[8,69,1.7],[10,65,1.8],[12,62,3.1]],
  ]
  const soloEnd = [
    [[0,74,4],[4,77,2],[6,76,2],[8,74,3.4],[12,70,3]],
    [[0,69,6],[6,70,2],[8,69,3.2],[12,64,3.8]],
    [[0,62,5.8],[6,61,5.6],[12,64,1],[13,67,1],[14,69,1],[15,73,1]],
    [[0,[62,65,74],7],[8,76,1.7],[10,74,5.1]],
  ]
  const chords = voiceLine(51,72,61)
  for (let s=0;s<8;s++) {
    const {play} = row(s)
    p.arrangement[s].tempo = tempo[s]
    const force = [.79,.78,.79,.94,.91,.82,.98,.74][s]
    for (let b=0;b<4;b++) {
      const pos = 16*b
      const [bass,tones] = harmony[changes[s][b]]
      const inner = chords(tones)
      const cello = bass < 36 ? bass+12 : bass
      const cadence = s===7 && b===3
      const line = (lane,phrase,gain,offset) => {
        for (const [i,key,gate] of phrase) {
          const weight = i===0 ? 1 : i%4===0 ? .89 : .76
          play(lane,pos+i,key,force*gain*weight,gate,offset)
        }
      }
      if (s!==5) {
        if (s!==1 || b===3) {
          play(0,pos,cello,force*.84,cadence?14:7.4,.025)
          if (!cadence) play(0,pos+8,cello+7,force*.63,6.1,.044)
        }
        if (![1,2].includes(s) || b>1) {
          play(1,pos,inner.slice(0,2),force*.74,14.7,.05)
          if (s!==1) play(7,pos,bass>=38?bass-12:bass,force*.61,cadence?14.5:12.4,.071)
        }
        if ([0,4].includes(s)) line(2,contours[b],1,.004)
        if (s===2 || s===6) {
          play(2,pos+4,[70,69,67,64][b],force*.68,10.8,.028)
          play(6,pos,inner[3]+12,force*.48,12,.06)
        }
        if (s===3 || s===7) {
          play(2,pos,inner[3],force*.66,13.7,.013)
          if (!cadence) play(6,pos+8,inner[2]+12,force*.54,6,.043)
        }
      }
      if (s===0 || s===4) {
        if (s===4 || b===3) {
          play(3,pos,bass,.61,6,-.02)
          play(4,pos+8,inner,.69,4,-.01)
          play(4,pos+14,inner[3]+12,.46,1.8)
        }
      } else if (s===5) {
        // Solo cadenza over an A pedal. Use both hands, leave the last beat
        // clear and let the conductor take the return from the pianist.
        const run = b<2 ? [50,53,57,62,64,65,69,74,76,77,81,86,81,77,76,74] :
          [49,52,55,58,61,64,67,70,73,76,79,82,79,76,73,70]
        const pitches = b%2 ? [...run].reverse() : run
        play(5,pos,33,.65,14,-.017)
        for (let i=0;i<(b===3?12:16);i++) {
          const key = pitches[i]
          const velocity = (.45+.36*dsp.db_bloom(i,b%2?4:10,16))*(i%4 ? .91 : 1)
          play(key<62?3:4,pos+i,key,velocity,i%4===0?2.7:1.31,-.017)
        }
      } else if (s===3) {
        for (let i=0;i<16;i++) {
          const left = i%4===0
          const key = left ? bass + (i%8===0 ? 0 : 12) : inner[[0,1,3,2,0,1,2,3][i%8]]+(i>=8?12:0)
          play(left?3:4,pos+i,key,left?.83:.61+(i%3===0?.14:0),left?3.1:1.27,-.019)
        }
        play(5,pos+6,inner.slice(0,2),.54,6)
      } else {
        play(5,pos,bass,force*.81,cadence?15:9,-.028)
        if (!cadence) {
          const ripple = [bass+12,inner[0],inner[1],inner[2],inner[1],inner[0],inner[2]]
          for (const [i,key] of ripple.entries()) {
            play(3,pos+2+i*2,key,force*(i===3?.71:.57),3.05,.011)
          }
        } else play(3,pos,[50,57],.64,14)
        const phrase = s===2 ? dialogue[b] : s===7 ? soloEnd[b] : solo[b]
        line(4,s===6 ? phrase.map(([i,n,g])=>[i,i%4===0?[n,n+12]:n,g]) : phrase,1,-.026)
      }
    }
  }
}

function duet({p,parts,row}) {
  // Exactly two monophonic parts. The unused desks are silent and available
  // for an arrangement. D and E flat converge, separate, then trade registers.
  parts([
    ['Cello I','cello',.86,-.26,{tone:.65,attack:.026,reverb:.36,drive:.01}],
    ['Cello II','cello',.91,.26,{tone:.38,attack:.042,reverb:.36,drive:.01}],
    ['Viola','strings',.36,-.16],['Strings','strings',.36,.16],
    ['Piano','felt',.55,0],['Low bow','cello',.51,0],
    ['Vowels','vowel',.41,.08],['Bell','bell',.34,.23],
  ], ['Question','Reply','Mirrors','Crossing','Pressure','Shards','Concord','Unison'],
    Array(8).fill(4), {gain:1.02,pump:0,drive:.01,reverb:.68,delay:0}, .32)
  const tempos = [63,69,74,76,81,88,72,64,49]
  // Pairs of onset and pitch. Each line owns its rests, not a shared chord.
  const lines = [
    [[0,50, 10,51, 13,50, 16,45, 24,48, 28,46, 32,43, 38,45, 40,46, 48,45, 55,44, 58,45],
     [0,38, 15,0, 18,38, 25,41, 32,39, 40,38, 48,37, 52,40, 56,45, 61,0]],
    [[0,53, 8,55, 14,53, 16,52, 27,50, 32,51, 40,50, 47,0, 52,49, 56,52, 59,53, 61,55],
     [0,38, 10,39, 13,38, 16,45, 24,48, 28,46, 32,43, 38,45, 40,46, 48,45, 58,40]],
    [[0,57, 7,58, 10,57, 14,53, 16,55, 23,57, 26,55, 30,50, 32,53, 40,52, 48,50, 54,49, 60,45],
     [0,38, 8,37, 12,38, 16,39, 24,41, 28,43, 32,45, 36,46, 40,48, 44,49, 48,50, 56,52, 60,53]],
    [[0,43, 8,42, 12,43, 16,38, 22,41, 24,43, 28,45, 32,46, 37,45, 40,48, 44,49, 48,50, 56,55],
     [0,55, 10,56, 13,55, 16,50, 24,53, 28,51, 32,48, 36,46, 40,45, 46,43, 52,41, 58,40]],
    [[0,57, 6,58, 9,57, 12,53, 16,59, 22,60, 25,59, 28,55, 32,61, 38,62, 42,65, 47,64, 50,61, 54,62, 60,0],
     [0,38, 4,45, 8,38, 12,46, 16,39, 20,46, 24,39, 28,48, 32,40, 36,47, 40,40, 44,49, 48,45, 56,44, 60,0]],
    [[0,65, 3,64, 6,62, 8,61, 12,62, 16,58, 19,57, 22,55, 24,53, 28,55, 32,51, 35,50, 38,48, 40,46, 44,45, 48,44, 54,45, 58,0],
     [0,50, 6,49, 12,50, 16,46, 20,45, 24,43, 28,41, 32,39, 36,38, 40,36, 44,38, 48,40, 52,43, 56,45, 61,0]],
    [[0,50, 10,51, 13,50, 16,57, 24,60, 28,58, 32,55, 38,57, 40,58, 48,57, 55,56, 58,57],
     [0,38, 8,41, 16,46, 24,45, 32,43, 38,41, 40,39, 48,38, 54,37, 60,40]],
    [[0,53, 8,52, 14,50, 16,51, 26,50, 32,45, 39,49, 44,51, 48,50, 62,0],
     [0,38, 12,41, 16,43, 26,41, 32,40, 39,45, 44,49, 48,50, 62,0]],
  ]
  for (const [s,pair] of lines.entries()) {
    p.arrangement[s].tempo = [tempos[s],tempos[s+1]]
    const {play} = row(s)
    const strength = [.65,.73,.79,.74,.96,.99,.69,.55][s]
    pair.forEach((line,lane) => {
      const leads = lane===(s===1 || s===3 ? 1 : 0)
      for (let i=0;i<line.length;i+=2) {
        const t = line[i], key = line[i+1]
        if (!key) continue
        const span = (line[i+2]??64)-t
        const gate = span - (s===5?.92:.26)
        const dynamic = strength*(leads?1:.85)*(span<=3?.79:1)
        play(lane,t,key,dynamic,gate,leads?-.024:.032,s===7?18:42)
      }
    })
  }
}
function club({p,parts,row}) {
  parts([
    ['Rumble','rumble',.96,0,{tone:.78,decay:.408,drive:.24,reverb:0}],
    ['Backbeat','snare',.74,-.065,{tone:.67,reverb:.16,low:-2,high:1.5}],
    ['Offbeat','open',.51,.21,{decay:.205,tone:.72,low:-7,high:2.4,reverb:.14}],
    ['Steps','perc',.44,-.26,{delay:.16,reverb:.19,low:-5,mid:1.2}],
    ['Pulse','bass',.85,0,{cutoff:.52,drive:.36,decay:.14,tone:.68,low:-1.8,mid:2.5,reverb:0,bus:'A'}],
    ['Prism','stack',.48,-.045,{cutoff:.61,tone:.75,drive:.13,delay:.27,reverb:.22,low:-7,bus:'B'}],
    ['Halo','strings',.35,.17,{tone:.48,attack:.17,reverb:.47,low:-5,bus:'B'}],
    ['Rush','noise',.32,-.085,{tone:.74,attack:.056,cutoff:.72,reverb:.38,low:-9,bus:'B'}],
  ], ['Runway','Drive','Flare','Vacuum','Lift','Impact','Overtake','Exit'],
    [8,8,8,8,4,8,12,8], {pump:.71,drive:.12,delay:.39,reverb:.5,gain:.82}, .055)
  p.arrangement[0].automation = {filter:[-.42,0]}
  p.arrangement[3].automation = {filter:[-.44,-.13]}
  p.arrangement[4].automation = {filter:[-.13,.53],gain:[.74,.68]}
  p.arrangement[7].automation = {filter:[0,-.57],gain:[.82,.34]}

  // F sharp minor. The pedal returns under a new inversion on alternate
  // passes. Offbeat bass onsets leave the transient of the kick unmasked.
  const colours = [
    [30,[6,9,1,8]], [30,[6,9,1,4]], [38,[2,6,9,1]], [40,[4,8,11,6]],
  ]
  const chords = voiceLine(48,74,62)
  const hook = [
    [[0,61,2.7],[3,66,1.5],[6,68,1.2],[8,69,3.4],[13,64,1.75]],
    [[1,66,3.3],[6,61,1.3],[10,57,2.2],[14,61,1.4]],
    [[0,62,3.6],[5,66,2],[8,69,1.4],[11,73,2],[14,69,1.6]],
    [[0,68,3.8],[6,64,1.6],[8,59,2],[11,61,1.5],[14,64,1.2]],
  ]
  for (let s=0;s<8;s++) {
    const {put} = row(s)
    const lift=s===4, impact=s===5, peak=s===6
    const full=impact || peak
    const drums=s!==3 && !lift
    for (let b=0;b<4;b++) {
      const base=b*16
      const [root,pcs] = colours[(s===3 ? [2,3,0,1] : [0,1,2,3])[b]]
      const inner = chords(pcs)
      if (drums) {
        for (const beat of [0,4,8,12]) {
          if ((s===2 || s===7) && b===3 && beat===12) continue
          put(0,base+beat,34,beat===0?.98:.94,2.35)
        }
        if (s>0 && s<7) {
          for (const beat of [4,12]) put(1,base+beat,38,full?.82:.68,.89,{shift:.046})
          if (b===3 && !impact) put(1,base+15,38,.39,.7,{repeat:2})
        }
        if (s!==0 || b>1) for (const beat of [2,6,10,14]) {
          put(2,base+beat,46,beat===6?.88:.69,full?1.18:.78,{shift:-.03})
          if (peak || (b===3 && s===2)) put(2,base+beat-1,52,.34,.24,{chance:.69})
        }
        if (s!==7) for (const [j,on] of euclidean(16,peak?7:5,1+b%2).entries()) {
          if (on) put(3,base+j,j===11?52:45,j%2?.53:.38,.71,{chance:j===1?1:.83})
        }
        if (s!==0 || b>0) {
          for (let beat=0;beat<16;beat+=4) {
            if ((s===2 || s===7) && b===3 && beat===12) continue
            const key=s===0 || s===7 ? 30 : root
            // A short upper-register answer reads on small speakers. Keep
            // the sub alone on alternate pulses and clear the kick's attack.
            if (full && beat!==8) put(4,base+beat+1,key,.42,.71,{cutoff:.37})
            const double=full && (beat===0 || beat===8 || peak && b%2===0)
            put(4,base+beat+2,double?[key,key+12]:key,.88,full?.86:1.45,{cutoff:peak?.62:impact?.53:.39})
            if (full || (s===2 && beat===12)) {
              const accent=beat===12 && b%2===1 || peak && beat===4
              put(4,base+beat+3,key+(accent?12:0),accent?.77:.56,.63,{cutoff:accent?.65:.41})
            }
          }
        }
      }
      if (s>=1 && s<=6) {
        const offset = s===3 ? [2,3,0,1][b] : b
        for (const [t,key,gate] of hook[offset]) {
          if (s===1 && b%2===1 && t!==1 && t!==6 && t!==11) continue
          if (lift && base+t>=56) continue
          if (s===3 && t>9) continue
          const level = full?.96:s===3?.52:.69
          const cutoff = lift ? .43 + (base+t)*.007 : peak?.89:impact?.77:s===3?.5:s===1?.64:.69
          const pitches = (peak && t%4===0) || (impact && b%2===0 && t===0) ? [key,key+12] : key
          put(5,base+t,pitches,level*(t%4===0?1:.81),gate,{cutoff})
        }
      }
      if ([1,2,3,4,6].includes(s)) {
        const gate = lift && b===3 ? 6 : 14
        put(6,base,inner,s===3?.73:s===1?.38:.51,gate,{cutoff:s===3?.84:.61})
      }
      if (lift) {
        const stride=[4,2,1,1][b]
        for (let t=0;t<16;t+=stride) {
          if (base+t>=60) break
          put(1,base+t,38+b,.32+(base+t)*.009,.86,
            {cutoff:.31+(base+t)*.01,repeat:b===3?2:1})
        }
        put(7,base,48+7*b,.31+b*.17,b===3?9:15,{cutoff:.43+b*.16})
      } else if ((impact || peak) && b===0) {
        put(7,base,82,.82,4.4,{cutoff:.95})
      } else if (full && b===3) {
        put(7,base+10,74,.46,4.2,{cutoff:.75})
      } else if ((s===1 || s===2) && b===3) put(7,base+4,65,s===1?.36:.57,9)
    }
  }
}

function pocket({p,parts,row}) {
  // Independent of bar length. The last few slices land on "can you still
  // hear me" and remain anchored to the source as the playback rate changes.
  const cuts = [.59,.84,1.04,1.17,1.26,1.42,1.55,1.83,2.85,2.98,3.11,3.23,3.38,3.53,3.69].map(t=>t/4)
  const sample = {name:'Stairs · synthetic speech',root:60,start:0,end:1,data:voicemail,reverse:false,cuts}
  parts([
    ['Kick','kick',.82,0,{tone:.38,drive:.13,reverb:0,decay:.34}],
    ['Clap','clap',.48,-.11,{tone:.42,reverb:.27,low:-4}],
    ['Tick','hat',.31,.26,{tone:.39,reverb:.14,low:-4}],
    ['Fingers','rim',.31,-.24,{tone:.43,reverb:.22,delay:.18}],
    ['Sub','sub',.66,0,{decay:.24,drive:.14,tone:.31,bus:'A',reverb:0}],
    ['Felt','felt',.68,-.16,{tone:.33,reverb:.28,delay:.12,drive:.015,bus:'B'}],
    ['Breath','vowel',.31,.24,{tone:.36,delay:.31,reverb:.49,attack:.047,bus:'B'}],
    ['Message','sample',1.31,.03,{sample,attack:.006,decay:2.8,cutoff:.92,reverb:.17,delay:.16,bus:'B'}],
  ], ['Stairwell','Pulse','Thread','Hold','Call back','Flicker','In reach','Exhale'],
    [4,8,4,8,4,4,8,4], {gain:.87,pump:.39,drive:.035,reverb:.61,delay:.41}, .26)
  p.arrangement[0].automation = {gain:[.76,.87]}
  p.arrangement[4].automation = {gain:[.79,.9]}
  p.arrangement[5].automation = {filter:[-.36,0]}
  p.arrangement[7].automation = {gain:[.87,.38]}
  const lead = voiceLine(48,73,61)
  const chords = [
    [36,[0,4,7,11]],[35,[2,6,9,4]],[40,[4,7,11,6]],[31,[7,11,2,9]],
  ]
  // The two full readings are surrounded by exceptions, gaps and answers.
  const words = [
    [[2,60,33],[47,62,2,13],[54,60,1.7,14]],
    [[0,60,4.2,0],[7,60,1.5,2],[10,60,1,3],[15,63,1.5,6],
     [23,60,1.2,9],[26,60,1,10],[31,60,1.2,13],[35,60,2,14],[54,67,1.8,0]],
    [[4,60,1.4,6],[12,62,1.2,6],[20,65,1.4,6],[28,67,1.5,6],[44,60,4.5,0],[60,60,1.1,13]],
    [[0,60,1.5,9],[3,60,1.6,10],[6,60,1.5,12],[10,60,1.5,13],[13,60,2,14],
     [26,63,1.5,13],[29,63,1.5,14],[34,60,4.5,0],[46,62,1.5,2],[55,60,1.5,13],[58,60,2,14]],
    [[0,60,33]],
    [[2,60,1.2,9],[9,60,1.5,10],[17,62,1.4,12],[25,62,1.2,13],[33,60,1.2,13],[39,64,1.2,13],[44,67,1.5,13],[51,72,1.8,14]],
    [[0,60,4.5,0],[6,60,1.5,2],[9,60,1.4,3],[14,60,1.4,6],[23,60,1.6,13],[26,60,1.6,14],
     [32,60,1.55,9],[35,60,1.2,10],[38,60,1.6,12],[42,60,1.6,13],[45,60,2,14],[54,67,1.2,13],[58,67,1.6,14]],
    [[5,60,4.5,0],[24,60,1.4,9],[27,60,1.6,10],[30,60,1.4,12],[34,60,1.7,13],[37,60,2.4,14]],
  ]
  for (let s=0;s<8;s++) {
    const {put} = row(s)
    for (const [t,key,gate,slice] of words[s]) {
      const clean = slice===undefined
      put(7,t,key,clean?.94:key===60?.88:.64,gate,clean?{}:{slice,shift:.023})
    }
    const full=s===3 || s===6
    for (let b=0;b<4;b++) {
      const base = 16*b
      const [root,pcs] = chords[(b+(s===4?2:0))%4]
      const inner = lead(pcs)
      if (s!==4 || b>=2) {
        const t = s===0 || s===7 ? 0 : b%2===0 ? 2 : 1
        put(5,base+t,inner,s===0 && b<2?.47:.72,full?3.2:7.3,{shift:.071})
        if ((s!==7 || b<3) && (s!==0 || b>=2)) {
          put(5,base+9,inner[2]+12,.43,2.2,{shift:-.064})
          put(5,base+12,inner[3]+12,.53,3.75,{shift:.047})
        }
      }
      if ([0,3,4,5,6,7].includes(s)) {
        if ((s!==4 && s!==0) || b>=2) put(6,base+6,inner[1],s===5?.62:.51,6.2)
        if (full) put(6,base+14,inner[2],.39,1.9)
      }
      if (s===0 || s===4 || s===7 || s===5) {
        if (s===5) {
          for (let j=0;j<16;j+=b<2?4:2) {
            if (b===3 && j>10) break
            put(3,base+j,42+b,.32+.008*(base+j),.65,{repeat:b===3?2:1})
          }
        }
        continue
      }
      const pattern=b%2 ? [0,6,10,15] : [0,3,7,10]
      for (const j of pattern) {
        if (j===15 && !full) continue
        put(0,base+j,36,j===0?.94:j===15?.41:.78,j===15?.51:1.6)
      }
      for (const j of [4,12]) put(1,base+j,39,j===4?.64:.79,.95,{shift:.054})
      for (const j of full?[2,5,6,9,11,14,15]:[2,6,9,14]) {
        put(2,base+j,42,j%2?.46:.71,.51,{shift:-.046,chance:j===15?.67:1})
      }
      for (const j of [1,7,11]) put(3,base+j,j===1?50:44,j===1?.56:.38,.61,{chance:j===11?.57:1})
      put(4,base,root,full?.8:.65,4.8)
      put(4,base+7,root,.67,2.4)
      if (s!==1) put(4,base+11,root+7,.59,2.8)
    }
  }
}

function relay({p,parts,row}) {
  parts([
    ['Thud','kick',.91,0,{decay:.29,drive:.22,tone:.35,reverb:0}],
    ['Latch','snare',.64,-.13,{tone:.64,decay:.18,drive:.2,reverb:.14}],
    ['Switch','hat',.36,.21,{decay:.075,tone:.75,low:-6}],
    ['Relay','rim',.48,-.39,{decay:.17,drive:.19,delay:.27,reverb:.26}],
    ['Wire','acid',.55,0,{tone:.54,cutoff:.39,resonance:.38,drive:.17,bus:'A',reverb:0}],
    ['Glass','keys',.65,-.09,{tone:.81,decay:.79,reverb:.38,delay:.19,bus:'B'}],
    ['Sparks','bell',.29,.43,{tone:.68,decay:.67,delay:.26,reverb:.31,bus:'B'}],
    ['Air','vowel',.43,.16,{tone:.79,attack:.013,decay:.54,reverb:.49,bus:'B'}],
  ], ['Contact','Current','Phase','Fault','Dark room','Reset','Arc','Ground'],
    [4,8,8,4,4,4,8,4], {gain:.81,pump:.37,drive:.12,reverb:.55,delay:.44}, .09)
  p.arrangement[3].automation = {filter:[0,.41]}
  p.arrangement[4].automation = {filter:[-.6,-.14]}
  p.arrangement[7].automation = {gain:[.81,.18]}
  const chords = voiceLine(53,78,64)
  const shapes = [[0,3,7,2],[9,0,3,7],[5,9,0,7],[10,2,5,9]]
  for (let s=0;s<8;s++) {
    const {put,loop} = row(s)
    const full=s===2 || s===6
    if (s!==4) {
      loop(3,15)
      for (const [at,on] of euclidean(15,s===3?7:4,s).entries()) {
        if (on) put(3,at,at%2?37:49,at%3?.59:.74,.75,{chance:at===11?.63:1})
      }
      loop(6,7)
      for (const j of [0,3,5]) put(6,j,[74,72,69,67,65,63,62][(j+s)%7],j===0?.62:.41,.72)
    }
    for (let b=0;b<4;b++) {
      const base = 16*b
      const inner = chords(shapes[(b+(s===4?2:0))%4])
      if (s!==0 && s!==3) {
        const t = [0,3,6,2][b]
        put(5,base+t,inner,s===4?.77:.62,s===4?9.45:3.75,{shift:.035})
        if (full) put(5,base+11,inner.slice(1),.44,1.55,{shift:-.066})
      }
      if (s===4 || s===5 || full) {
        put(7,base+4,inner[1],.62,full?2.8:6.64)
        if (b%2) put(7,base+13,inner[0],.57,1.9)
      }
      if (s===4) continue
      if (s!==5 || b>1) {
        for (const j of (b%2===0?[0,5,7,10,14]:[0,3,8,11,15])) {
          if (s===7 && j>8) continue
          put(0,base+j,j===15?42:36,j===0?.97:j===15?.54:.81,1.38)
        }
      }
      for (const j of [4,12]) put(1,base+j,38,j===4?.74:.87,.86,{shift:.038})
      if (s===3 || (full && b===3)) put(1,base+14,39,.59,.75,{repeat:3})
      for (const [j,on] of euclidean(16,full?11:7,2+b).entries()) {
        if (on) put(2,base+j,j%2?49:42,j%2?.43:.68,.57,{chance:j%2?.87:1,repeat:j===13?2:1})
      }
      if (s!==0 && s!==5) {
        const key=[36,33,41,34][b]
        for (const j of [1,4,6,9,13]) {
          put(4,base+j,key+(j===9?12:j===6?7:0),j===1?.83:.57,j===13?2.33:.81,
            {cutoff:s===3?.63:j===9?.56:.35})
        }
      }
    }
  }
}

// The voice memo from After the Call, re-cut by ear. Boundaries are absolute
// seconds here, then expressed as fractions of the trimmed range. Some cuts
// isolate a falling consonant while others carry the whole vowel.
function letters({p,parts,row}) {
  const start=.10, end=3.85
  const cuts=[.52,.83,.95,1.04,1.13,1.25,1.42,1.56,1.76,2.84,3.11,3.16,3.375,3.53,3.79]
    .map(time=>(time-start)/(end-start))
  const sample={name:'Stairs · new cuts',root:60,start:start/4,end:end/4,
    cuts,data:voicemail,reverse:false}
  parts([
    ['Soft kick','kick',.74,0,{tone:.19,drive:.09,attack:.003,decay:.34,reverb:0}],
    ['Wood','rim',.49,-.17,{tone:.25,cutoff:.7,decay:.15,delay:.16,reverb:.23}],
    ['Brush','hat',.22,.27,{tone:.32,attack:.009,decay:.12,cutoff:.89,reverb:.21,low:-9}],
    ['Spool','noise',.044,-.09,{attack:.28,decay:.43,cutoff:.62,tone:.32,low:-11,reverb:.34}],
    ['Floor','sub',.58,0,{tone:.29,attack:.011,decay:.45,drive:.12,reverb:0,bus:'A'}],
    ['Felt','felt',.61,-.16,{tone:.32,drive:.01,reverb:.37,delay:.12,bus:'B'}],
    ['Reply','felt',.55,.22,{tone:.54,decay:1.36,drive:.01,reverb:.38,delay:.27,bus:'B'}],
    ['Postcard','sample',1.38,.015,{sample,attack:.006,decay:2.84,cutoff:.92,drive:.06,
      reverb:.23,delay:.23,bus:'B'}],
  ], ['Envelope','Postcode','Platform','Distance','Hush','Reprise','Window seat','Afterglow'],
    [4,4,8,4,4,4,8,4], {gain:.91,pump:.29,drive:.046,reverb:.57,delay:.39}, .41)
  p.arrangement[0].automation={filter:[-.2,0],gain:[.72,.91]}
  p.arrangement[3].automation={filter:[0,-.31]}
  p.arrangement[4].automation={gain:[.79,.92]}
  p.arrangement[7].automation={gain:[.88,.43],filter:[0,-.24]}

  // Keep harmony mostly in the middle of the keys. D and A can ring on as
  // the floor moves B to G. The raised leading tone enters only in F#7.
  const chord = {
    b:[35,[11,2,9,1]], g:[31,[7,11,2,9]], d:[38,[2,6,9,4]],
    a:[33,[9,2,4,11]], e:[40,[4,7,11,6]], f:[30,[6,10,1,4]],
  }
  const form=['bgda','bgda','gdab','egaf','begf','bgda','egdb','gabb']
  const voicing=voiceLine(49,70,60)
  // [tick, slice, transposition, strength]. The quote opens out into a
  // conversation. The whole take only appears once, in the drumless Hush.
  const fragments=[
    [[2,0,-2,.85],[25,10,-2,.76],[30,12,3,.56],[36,13,4,.59],[42,14,1,.78]],
    [[4,0,0,.72],[15,2,3,.69],[18,4,2,.59],[25,7,1,.54],[36,0,-5,.57],[58,14,4,.69]],
    [[1,10,0,.87],[4,12,3,.74],[7,13,4,.76],[10,14,1,.83],
     [23,14,4,.54],[29,14,1,.59],[39,2,1,.63],[42,4,2,.65],[46,7,1,.56],[56,0,-2,.74]],
    [[2,0,-5,.67],[11,0,-2,.56],[22,0,0,.42],[35,10,0,.77],[41,13,2,.62],[47,14,1,.72]],
    [[1,null,-2,.98],[49,14,-2,.62],[54,14,1,.47]],
    [[0,0,-2,.93],[16,10,0,.87],[19,12,3,.84],[22,13,4,.75],[26,14,1,.9],
     [35,0,3,.72],[46,3,2,.64],[49,4,2,.56],[54,7,1,.64],[60,14,4,.74]],
    [[2,10,-2,.9],[5,12,3,.81],[8,13,1,.8],[12,14,1,.94],
     [24,13,4,.65],[28,14,6,.73],[38,0,0,.83],[51,14,4,.62],[57,14,1,.67]],
    [[0,0,-2,.69],[20,10,-2,.71],[27,12,1,.62],[32,13,4,.59],[37,14,1,.67]],
  ]
  // Piano responds in gaps, leaving the last word unanswered at the end.
  const replies=[
    [[8,66,3],[13,64,2],[16,61,3],[20,62,4],[49,69,3],[55,64,5]],
    [[8,66,3],[11,64,1.5],[29,62,4],[33,61,1.75],[42,57,3],[47,62,3],[54,64,3]],
    [[14,66,2.8],[17,64,2],[20,61,1.7],[26,62,3],[32,64,3.5],[50,66,4],[60,59,2.4]],
    [[14,71,4],[19,69,2],[28,66,4],[52,64,3],[56,61,3],[60,58,3]],
    [[35,64,4.5],[41,62,4],[46,59,2],[57,61,2],[60,58,2.5]],
    [[6,66,2.5],[9,64,2],[11,61,1.8],[14,62,3.4],[30,59,2],[40,69,2.8],[43,66,2],[57,64,2.2]],
    [[15,67,2],[18,66,2.5],[21,62,2.5],[32,64,2.4],[35,66,2],[43,69,2.7],[46,66,2.4],[60,59,3.5]],
    [[8,66,3],[12,64,2],[15,61,2.2],[18,62,4],[45,59,6.8]],
  ]
  for (let s=0;s<8;s++) {
    const {put,play}=row(s)
    for (const [t,slice,transpose,level] of fragments[s]) {
      const gate=slice===null?33:slice===0?4.25:slice===10 || slice===14?2.5:1.65
      put(7,t,60+transpose,level,gate,slice===null?{}:{slice,shift:.023})
    }
    for (const [t,key,gate] of replies[s]) play(6,t,key,t%2===0?.62:.48,gate,-.048,32)
    const returnBeat = s===5 || s===6
    for (let b=0;b<4;b++) {
      const base=16*b
      const [bass,pcs]=chord[form[s][b]]
      const inner=voicing(pcs)
      const quiet=s===0 || s===4 || s===7
      const rest=s===4 && b===0
      const closing=s===7 && b===3
      if (!rest) {
        const late=quiet ? 0 : [2,1,3,0][b]
        const keys=closing ? [47,54,61,62] : inner
        play(5,base+late,keys,quiet?.51:.66,quiet?13.5:6.3,.048)
        if (!quiet && b%2===0) play(5,base+11,inner.slice(1),.43,3.8,.065)
      }
      if (quiet) {
        if (b%2===0) put(3,base+2,54,.63,23,{cutoff:b===0?.58:.71})
        if (s===0 && b===3) put(1,base+12,34,.55,.87,{shift:.085})
        continue
      }
      if (s===3 && b>=2) continue
      const kicks=returnBeat ? [[0,6,8,12],[0,4,10,12],[0,4,8,14],[0,6,8,12]][b] :
        (b%2 ? [0,6,12] : [0,4,10])
      for (const j of kicks) put(0,base+j,35,j===0?.87:j%4?.61:.75,j%4?1.21:2.12)
      for (const j of [4,12]) put(1,base+j,34,j===4?.64:.79,.83,{shift:.093})
      if (b%2) put(1,base+15,41,.36,.54,{shift:-.062,chance:.73})
      for (const j of returnBeat?[2,6,9,10,14]:[2,6,14]) {
        put(2,base+j,42,j===9?.39:.65,.67,{shift:-.041})
      }
      put(4,base+1,bass,.68,5.2,{shift:-.09})
      if (s!==3) put(4,base+9,bass+(b===3?7:0),.54,3.2,{shift:.054})
      if (returnBeat && b===3) put(1,base+10,38,.48,.65,{shift:.037})
    }
  }
}

export function populate(project,preset,helpers) {
  const write = {concerto:chamber,duet,summit:club,pocket,letters,fracture2:relay}[preset]
  if (!write) throw new Error('Unknown score')
  write(score(project,helpers))
}
