import {loadBlood, duration, automationAt, eventsAt, position, songClock} from './sequence.mjs'
import {Engine} from './audio/engine.mjs'

export class Transport {
  constructor(read, notify, onError) {
    this.read = read
    this.notify = notify
    this.onError = onError
    this.mode = 'session'
    this.quantum = 16
    this.loop = false
    this.metronome = false
    this.reset(0)
  }

  reset(scene) {
    this.playing = this.recording = false
    this.startTick = this.tick = 0
    this.slots = Array(8).fill(scene)
    this.origins = Array(8).fill(0)
    this.visible = {tick:0, slots:this.slots.slice(), local:this.origins.slice(), section:0}
    this.pending = new Map()
    this.frames = []
    this.roll = null
  }

  // Cued song frames describe the selected section even before an audio
  // context exists. Keep the independent Session slots untouched so that
  // stopping a song cannot replace a live combination of clips.
  refreshStopped() {
    if (this.playing) return this.visible
    let pos = null
    if (this.mode === 'song') {
      const p = this.read()
      if (!Number.isSafeInteger(this.startTick) || this.startTick < 0 ||
          this.startTick >= songClock(p).ticks) this.startTick = 0
      pos = position(p, this.startTick)
    }
    const tick = pos ? this.startTick : 0
    const section = pos?.section ?? 0
    const local = pos?.local ?? 0
    const frame = this.visible
    if (frame.time === undefined && frame.tick === tick && frame.section === section &&
        frame.slots.every((s,i) => s === (pos ? pos.scene : this.slots[i]) && frame.local[i] === local))
      return frame
    this.visible = {tick, section, local:Array(8).fill(local),
      slots:pos ? Array(8).fill(pos.scene) : this.slots.slice()}
    return this.visible
  }

  async enable() {
    if (!this.context) this.context = new AudioContext({latencyHint:'interactive'})
    const waking = this.context.resume()
    const wasm = await loadBlood()
    if (!this.engine) {
      this.engine = new Engine(this.context, wasm, this.read())
      this.preparing = this.engine.prepare(this.read())
    }
    await Promise.all([waking,this.preparing])
    return this.engine
  }

  update(samples=false) {
    this.refreshStopped()
    if (!this.engine) return
    this.engine.update(this.read())
    if (!this.read().arrangement.some(section => section.automation || section.tempo)) this.engine.resetAutomation()
    if (samples) {
      this.preparing = this.engine.prepare(this.read())
      this.preparing.catch(this.onError)
    }
  }

  async trigger(track, notes, velocity=.84, gate=2, slice) {
    const engine = await this.enable()
    const p = this.read()
    const clock = this.mode === 'song' ? songClock(p) : null
    const tick = this.visible.tick
    const seconds = clock ? clock.time(tick + gate) - clock.time(tick) : duration(p) * gate
    return engine.play({track, notes, velocity, duration:seconds, slice, time:this.context.currentTime+.006})
  }

  async play() {
    if (this.playing || this.starting) return
    const token = this.starting = {}
    try {
      await this.enable()
      if (this.starting!==token) return
      this.engine.update(this.read())
      this.refreshStopped()
      this.playing = true
      this.tick = this.mode==='song' ? this.startTick : 0
      this.next = this.context.currentTime+.055
      this.frames = []
      this.pump()
      if (this.playing) this.timer = setInterval(() => this.pump(), 20)
      this.notify()
    } finally {
      if (this.starting===token) this.starting = null
    }
  }

  stop(quiet=false) {
    clearInterval(this.timer)
    this.starting = null
    this.playing = this.recording = false
    this.pending.clear()
    this.origins.fill(0)
    this.roll = null
    this.frames = []
    this.engine?.stop()
    this.refreshStopped()
    if (!quiet) this.notify()
  }

  seek(section) {
    // A named section always belongs to the arrangement. With no argument
    // the global rewind button keeps the current performance mode.
    if (section !== undefined) this.mode = 'song'
    const parts = this.read().arrangement
    const index = Number.isInteger(section) ? Math.max(0, Math.min(section,parts.length-1)) : 0
    this.startTick = 16 * parts.slice(0,index).reduce((n,item)=>n+item.bars,0)
    const resume = this.playing
    this.stop()
    if (resume) this.play().catch(this.onError)
  }

  launch(scene, track = null) {
    if (this.mode==='song') {
      this.stop(true)
      this.mode = 'session'
      this.refreshStopped()
    }
    const lanes = track===null ? this.slots.keys() : [track]
    for (const lane of lanes) {
      if (!this.playing) {
        this.visible.slots[lane] = this.slots[lane] = scene
      } else {
        const tick = Math.ceil(this.tick/this.quantum)*this.quantum
        this.pending.set(lane,{scene,tick})
      }
    }
    this.notify()
    if (!this.playing) return this.play()
  }

  hold(length) {
    this.roll = length ? {length, start:this.tick, offset:Math.max(0,this.tick-length)} : null
  }

  metronomeAt(time, downbeat) {
    const o = this.context.createOscillator()
    const gain = this.context.createGain()
    o.frequency.value = downbeat ? 1280 : 865
    gain.gain.setValueAtTime(.095,time)
    gain.gain.exponentialRampToValueAtTime(.0001,time+.046)
    o.connect(gain).connect(this.context.destination)
    o.start(time)
    o.stop(time+.05)
  }

  pump() {
    try {
      const now = this.context.currentTime
      const p = this.read()
      const song = this.mode === 'song'
      const clock = song ? songClock(p) : null
      const end = clock?.ticks
      const automated = song && p.arrangement.some(a => a.automation || a.tempo)
      const unit = duration(p)
      // Include early microtiming, even on the slow side of an abrupt
      // tempo change. Schedule the next automation anchor before its ramp.
      const longest = clock ? 15 / clock.slowest : unit
      const horizon = now + Math.max(.085 + .45 * longest + .015 * (p.humanize || 0), song ? longest + .028 : 0)
      if (this.next < now - .1) {
        // A suspended tab can miss entire loops. Invert the same continuous
        // clock as export and seek directly, without a burst of stale notes.
        if (clock) {
          const late = clock.time(this.tick) + now - this.next
          const at = this.loop ? late % clock.seconds : late
          this.tick = Math.min(end, Math.ceil(clock.grid(at) - 1e-10))
          this.next = now + (clock.time(this.tick) - at)
        } else {
          const skip = Math.ceil((now-this.next)/unit)
          this.tick += skip
          this.next += skip*unit
        }
        this.frames = []
      }
      while (this.next < horizon) {
        if (song && this.tick>=end) {
          if (this.loop) this.tick %= end
          else {
            if (this.next<=now) {
              this.startTick = 0
              this.stop()
            }
            break
          }
        }
        const tick = this.tick
        if (automated) {
          this.engine.automate(automationAt(p,tick), this.next, clock.sync(tick))
        }
        for (const [lane,item] of this.pending) {
          if (tick<item.tick) continue
          this.slots[lane] = item.scene
          this.origins[lane] = tick
          this.pending.delete(lane)
        }
        const playTick = this.roll ? this.roll.offset+(tick-this.roll.start)%this.roll.length : tick
        const pos = song ? position(p,playTick) : null
        const slots = pos ? Array(8).fill(pos.scene) : this.slots.slice()
        const local = pos ? Array(8).fill(pos.local) : this.origins.map(start=>Math.max(0,playTick-start))
        this.frames.push({time:this.next,tick,slots,local,section:pos?.section})
        if (this.metronome && tick%4===0) this.metronomeAt(this.next,tick%16===0)
        for (let track=0;track<8;track++) {
          if (slots[track]<0) continue
          eventsAt(p,playTick,track,slots[track],local[track], e => {
            if (clock && !this.loop && clock.time(tick) + e.time >= clock.seconds) return
            if (tick === (song ? this.startTick : 0)) e.time = Math.max(0, e.time)
            e.time = Math.max(now+.002, this.next+e.time)
            this.engine.play(e)
          }, clock, tick)
        }
        this.next += clock?.variable ? clock.time(tick + 1) - clock.time(tick) : unit
        this.tick++
      }
      this.advance()
    } catch (error) {
      this.stop()
      this.onError(error)
    }
  }

  advance() {
    if (!this.playing) return this.refreshStopped()
    while (this.frames.length && this.frames[0].time <= this.context.currentTime) {
      this.visible = this.frames.shift()
    }
    return this.visible
  }

  // Estimate the closest grid position, including the upcoming queued tick.
  recordingPosition(track) {
    const now = this.context.currentTime
    const frame = this.advance()
    const target = [frame,...this.frames].filter(x=>x.time!=null).reduce((a,b) =>
      !a || Math.abs(b.time-now)<Math.abs(a.time-now) ? b : a, null)
    const scene = target?.slots[track] ?? this.slots[track]
    if (scene<0) return null
    return {scene, tick:target?.tick ?? frame.tick, index:(target?.local[track]||0) % this.read().scenes[scene].clips[track].length}
  }
}
