// Browser hosts the routing graph. The same graph is used for live play,
// isolated stems and offline masters. Frequency controls are logarithmic.
function chain(...nodes) {
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i])
}

function eq(ctx, type, hz, q = -3) {
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = Math.min(hz, ctx.sampleRate / 2)
  filter.Q.value = q
  return filter
}

function gain(ctx, value = 1) {
  const node = ctx.createGain()
  node.gain.value = value
  return node
}

function shape(ctx, f) {
  const node = ctx.createWaveShaper()
  node.curve = Float32Array.from({length: 4097}, (_, i) => f(i / 2048 - 1))
  return node
}

// Smooth fader changes even when the UI updates faster than the audio clock.
// Only touch changed controls so a pan move won't cancel an upcoming lock.
function control(ctx) {
  const previous = new WeakMap()
  return (param, target) => {
    if (previous.get(param) === target) return
    if (!previous.has(param)) param.value = target
    else param.setTargetAtTime(target, ctx.currentTime, 0.012)
    previous.set(param, target)
  }
}

function drive(ctx) {
  const input = gain(ctx)
  const saturate = shape(ctx, x => {
    const a = Math.abs(x)
    return a < 0.25 ? x : Math.sign(x) * (0.25 + 0.4 * Math.tanh((a - 0.25) / 0.4))
  })
  const output = gain(ctx)
  chain(input, saturate, output)
  return {
    input, output,
    update(set, value) {
      const factor = 1 + 16 * value ** 2
      set(input.gain, factor / 5)
      set(output.gain, 5 / factor ** 0.74)
    },
  }
}

export function busGain(bus, crossfade) {
  const fade = bus === 'A' ? Math.max(0, crossfade) : bus === 'B' ? Math.max(0, -crossfade) : 0
  return fade === 1 ? 0 : Math.cos(fade * Math.PI / 2)
}

// Mono send into alternating dotted-eighth taps. Both paths are filtered,
// attenuated and delay-bounded. The return never feeds the send.
function effects(ctx, mixer) {
  const room = ctx.createConvolver()
  room.buffer = mixer.ir
  const space = gain(ctx)
  chain(mixer.room, room, space, mixer.sum)
  const input = eq(ctx, 'highpass', 260)
  input.channelCount = 1
  input.channelCountMode = 'explicit'
  mixer.echo.connect(input)
  const taps = [-0.75, 0.75].map(pan => {
    const delay = ctx.createDelay(1.25)
    const tint = eq(ctx, 'lowpass', 5400)
    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    const repeat = gain(ctx)
    chain(delay, tint, panner, gain(ctx, 0.64), mixer.sum)
    tint.connect(repeat)
    return {delay, repeat}
  })
  input.connect(taps[0].delay)
  taps[0].repeat.connect(taps[1].delay)
  taps[1].repeat.connect(taps[0].delay)
  return {
    update(set, master, bpm) {
      set(space.gain, master.reverb * 1.4)
      for (const t of taps) {
        set(t.delay.delayTime, 45 / bpm)
        set(t.repeat.gain, master.delay)
      }
    },
    timing(schedule, seconds) {
      for (const t of taps) schedule(t.delay.delayTime, seconds)
    },
    dispose() {
      mixer.echo.disconnect()
      mixer.room.disconnect()
      room.disconnect()
      for (const t of taps) {
        t.repeat.disconnect()
        t.delay.disconnect()
      }
    },
  }
}

class Channel {
  constructor(ctx, mixer) {
    this.ctx = ctx
    this.input = eq(ctx, 'lowpass', 20000)
    this.low = eq(ctx, 'lowshelf', 145)
    this.mid = eq(ctx, 'peaking', 1200, 0.85)
    this.high = eq(ctx, 'highshelf', 8000)
    this.drive = drive(ctx)
    this.fader = gain(ctx)
    this.cross = gain(ctx)
    this.pan = ctx.createStereoPanner()
    this.pump = gain(ctx)
    this.meter = ctx.createAnalyser()
    this.meter.fftSize = 256
    this.room = gain(ctx)
    this.echo = gain(ctx)
    chain(this.input, this.low, this.mid, this.high, this.drive.input)
    chain(this.drive.output, this.fader, this.cross, this.pan, this.pump, this.meter, mixer.sum)
    chain(this.meter, this.room, mixer.room)
    chain(this.meter, this.echo, mixer.echo)
  }

  cutoff(value) {
    return Math.min(60 * (20500 / 60) ** value, this.ctx.sampleRate * 0.48)
  }

  update(set, track, master, audible) {
    this.audible = audible && track.gain > 0
    this.bus = track.bus
    this.kick = track.voice === 'kick' || track.voice === 'rumble'
    this.depth = master.pump
    if (this.base !== track.cutoff) {
      const hz = this.cutoff(track.cutoff)
      if (this.base === undefined) this.input.frequency.value = hz
      else this.input.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.01)
      this.base = track.cutoff
    }
    set(this.input.Q, -3 + track.resonance * 18)
    set(this.low.gain, track.low)
    set(this.mid.gain, track.mid)
    const tilt = track.voice === 'sample' ? (track.tone - 0.5) * 18 : 0
    set(this.high.gain, track.high + tilt)
    this.drive.update(set, track.drive)
    set(this.pan.pan, track.pan)
    set(this.fader.gain, audible ? track.gain : 0)
    set(this.room.gain, track.reverb)
    set(this.echo.gain, track.delay)
  }

  lock(time, value) {
    // A lane without step locks can keep its filter at control rate.
    if (value === undefined && !this.locked) return
    this.locked = true
    this.input.frequency.setTargetAtTime(this.cutoff(value ?? this.base), time, 0.003)
  }

  duck(time, bpm) {
    if (!this.kick && this.depth > 0) {
      this.pump.gain.setTargetAtTime(1 - 0.94 * this.depth, time, 0.003)
      this.pump.gain.setTargetAtTime(1, time + 0.025, 10 / bpm)
    }
  }

  reset(time) {
    this.input.frequency.cancelScheduledValues(time)
    this.lock(time)
    this.locked = false
    this.pump.gain.cancelScheduledValues(time)
    this.pump.gain.setTargetAtTime(1, time, 0.003)
  }
}

export class Rack {
  constructor(ctx, ir) {
    this.ctx = ctx
    this.ir = ir
    this.moves = []
    this.set = control(ctx)
    this.sum = gain(ctx, 0.68)
    this.echo = gain(ctx)
    this.room = gain(ctx)
    this.channels = Array.from({length: 8}, () => new Channel(ctx, this))
    this.highpass = eq(ctx, 'highpass', 18)
    this.lowpass = eq(ctx, 'lowpass', 21000)
    this.drive = drive(ctx)
    this.master = gain(ctx)
    this.fx = effects(ctx, this)
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = ctx.sampleRate > 64000 ? 8192 : 4096
    // Leave 6 dB of headroom at the waveshaper input. Linear below 0.64,
    // then a smooth ceiling below full scale even with excessive boosts.
    const ceiling = shape(ctx, x => {
      const a = Math.abs(x * 2)
      return a <= 0.64 ? 2 * x : Math.sign(x) * (0.64 + 0.34 * Math.tanh((a - 0.64) / 0.34))
    })
    chain(this.sum, this.highpass, this.lowpass, this.drive.input)
    chain(this.drive.output, this.master, ceiling, this.analyser, ctx.destination)
  }

  update(project, master, stem) {
    this.bpm = project.bpm
    this.settings = master
    this.fx.update(this.set, master, this.bpm)
    this.drive.update(this.set, master.drive)
    const anySolo = project.tracks.some(t => t.solo)
    project.tracks.forEach((track, i) => {
      const on = !track.mute && (!anySolo || track.solo)
      const lane = this.channels[i]
      lane.update(this.set, track, master, stem === null ? on : stem === i)
      lane.trigger = lane.kick && on && track.gain > 0
    })
    this.levels(this.set, master)
  }

  levels(set, master) {
    set(this.master.gain, master.gain * 0.5)
    const nyquist = Math.min(21000, this.ctx.sampleRate * 0.48)
    const hp = 18 * (Math.min(8500, nyquist) / 18) ** Math.max(0, master.filter)
    const lp = nyquist * (70 / nyquist) ** Math.max(0, -master.filter)
    set(this.highpass.frequency, hp)
    set(this.lowpass.frequency, lp)
    for (const channel of this.channels) {
      set(channel.cross.gain, busGain(channel.bus, master.crossfade))
    }
  }

  // Blood supplies the automation values at grid boundaries. Interpolate on
  // the audio clock between them. Keep the performance crossfader separate
  // from each channel fader so it cannot reopen a muted track.
  automate(settings, time, sync) {
    const now = this.ctx.currentTime
    const when = Math.max(now, time)
    const first = !this.moves.length
    const schedule = (param, value) => {
      if (first) param.setValueAtTime(value, when)
      else param.linearRampToValueAtTime(value, when)
    }
    this.levels(schedule, settings)
    if (sync || this.synced) {
      this.fx.timing(schedule, sync?.delay ?? 45 / this.bpm)
      this.synced = true
    }
    this.moves.push({time:when, crossfade:settings.crossfade, bpm:sync?.bpm ?? this.bpm})
    while (this.moves.length > 1 && this.moves[1].time <= now) this.moves.shift()
  }

  resetAutomation() {
    if (!this.moves.length) return
    const now = this.ctx.currentTime
    this.moves.length = 0
    const restore = (param, value) => {
      param.cancelScheduledValues(now)
      param.setTargetAtTime(value, now, 0.006)
    }
    this.levels(restore, this.settings)
    if (this.synced) this.fx.timing(restore, 45 / this.bpm)
    this.synced = false
  }

  // Future AudioParam values cannot be queried from script. Find the
  // scheduled bus level when deciding if a kick should trigger ducking.
  moveIndex(time) {
    let lo = 0
    let hi = this.moves.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.moves[mid].time <= time) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  busLevel(bus, time) {
    const lo = this.moveIndex(time)
    const before = this.moves[lo - 1]
    if (!before) return busGain(bus, this.settings.crossfade)
    const after = this.moves[lo]
    const start = busGain(bus, before.crossfade)
    if (!after) return start
    const fraction = (time - before.time) / (after.time - before.time)
    return start + (busGain(bus, after.crossfade) - start) * fraction
  }

  hit(index, time, cutoff) {
    const lane = this.channels[index]
    lane.lock(time, cutoff)
    if (lane.trigger && this.busLevel(lane.bus, time) > 0) {
      const bpm = this.moves[this.moveIndex(time) - 1]?.bpm ?? this.bpm
      for (const channel of this.channels) channel.duck(time, bpm)
    }
    return lane.input
  }

  reset() {
    this.resetAutomation()
    for (const lane of this.channels) lane.reset(this.ctx.currentTime)
    // Discard the feedback loop and reverb tail so the next transport
    // starts clean, including after changing projects during playback.
    // Keep the short de-click release out of the freshly cleared sends.
    const now = this.ctx.currentTime
    for (const input of [this.room, this.echo]) {
      input.gain.cancelScheduledValues(now)
      input.gain.setValueAtTime(0, now)
      input.gain.setValueAtTime(1, now + 0.015)
    }
    this.fx.dispose()
    this.fx = effects(this.ctx, this)
    this.fx.update(this.set, this.settings, this.bpm)
  }

  dispose() {
    this.fx.dispose()
    this.analyser.disconnect()
  }
}
