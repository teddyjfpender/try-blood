# Listening, composing and testing Downbeat

How can the same instrument handle a drop, a soloist entering against an orchestra and two cellos losing their sense of agreement? In each case a listener learns an expectation. One sound changes its role while something else lets them keep their bearings.

Open **Explore**. Listen to the transition under each play button, then open an editable copy. Select **Arrange** to hear the complete arc. Compare a change at the same listening level, using Undo or an exported second version. These are original short works. The references below informed the experiments. No recordings or scores from those artists are included.

## Six experiments

| Project | What to listen for | Change one thing |
| --- | --- | --- |
| Black Meridian · 130 BPM | Runway establishes the pulse. Vacuum frees up the low end. Lift accelerates the surface rhythm into a gap, then Impact restores weight. | Copy a kick into the last beat of Lift. Compare how inevitable the next downbeat feels. |
| After the Call · 120 BPM | The listener first hears a human-sized phrase in context, then recognizes consonants and vowels as percussion. | Open Message → Sample → Slice editor. Put a cut just before an attack, then just after it. Compare what makes the syllable identifiable. |
| Postmark · 110 BPM | Listen at 0:44 for a slower reading of the same message, two felt-piano responses and the change in scale as individual words return. | Choose Postcard → Sample → Slice editor. Play the complete line. Try Find pauses, then Write phrase. Repeat a pad at two pitches and leave two slots open. |
| Relay Static · 144 BPM | An uneven relay, rim and backbeat line up in a different way each bar. | Set the seven-step and fifteen-step parts to sixteen in independent copies. Listen for the loss of phase motion. |
| Tidal Windows · 32 bars | The violin presents an idea that the piano inherits. The ensemble withdraws in Cadenza. The slowing Harbour makes room for decay. | In Arrange, compare Cadenza with its tempo ramp switched off. In Compose, use the other hand as a guide while moving the top line. |
| Salt in the Bow · 32 bars | A falling semitone migrates between two parts. Register, overlap and the silence between strokes change the apparent leader. | Solo both parts in turn. In Crossing, move one part an octave and compare the perceived direction of the phrase. |

## Pulse, prediction and subtraction

Witek and colleagues varied syncopation in a set of drum breaks. Their participants gave the highest movement and pleasure ratings at intermediate syncopation in that task ([PLOS ONE, 2014](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0094446)). There is no universal optimal density. Leave an audible reference when disturbing one layer. Try four stable kicks against five roughly equidistant hits in sixteen slots, then rotate the second pattern so that its loudest attack anticipates the kick.

**Relay Static** uses cycles of 7, 15 and 16 sixteenths. Their joint period is lcm(7,15,16) = 1,680 steps, or 105 bars. The changing phase is deterministic. A Downbeat section restarts its clips, so that entire period does not elapse in the example. The compositional decision is *where to reset*. [Euclidean distribution](https://archive.bridgesmathart.org/2005/bridges2005-47.html) is useful for placing onsets. Accents, silence, timbre and the bass decide what those onsets mean.

Solberg describes the dance-floor functions of the [break routine](https://dj.dancecult.net/index.php/dancecult/article/download/451/457/1588). [Solberg and Dibben](https://eprints.whiterose.ac.uk/id/eprint/145911/) study reported peaks and physiological responses to structural changes. Take a reference kick away and a short recovery can be more dramatic than adding another loud sound. In **Black Meridian**, the build changes density, spectrum and bass availability before the downbeat. The final gap is scored into the clips. To evaluate impact, level-match the sections after rendering and listen again.

The kick and bass share both time and spectrum. [Ableton's production discussion](https://www.ableton.com/en/blog/drop-it-kick-electronic-music/) and the [Attack rolling-bass tutorial](https://www.attackmagazine.com/technique/tutorials/warehouse-rolling-techno-bass/) suggest listening to their composite envelope. Solo the pair. Shorten the kick tail until the first bass note speaks. Increase ducking only as far as needed. At 130 BPM adjacent quarter notes are about 462 ms apart. A half-second resonant tail already overlaps the next kick. Check again with the lead and returns active.

## From a voice memo to a room full of people

These practitioner accounts describe creative priorities. The choices in Downbeat are our own.

- [Anyma on staging and narrative](https://www.grammy.com/news/anyma-interview-new-album-the-end-of-genesys-sphere-performance/) suggests treating a set as a succession of changes in perspective. Reserve the brightest lead register and widest texture for a structural arrival.
- [Lane 8 on album and performance work](https://www.sonicacademy.com/courses/lane-8-interview) and [John Summit on writing for different settings](https://www.grammy.com/news/john-summit-interview-creating-debut-album-comfort-in-chaos/) motivate two passes. First ask whether the harmony and foreground sustain attention at home. Then remove competing attacks around the kick and leave space at each end to mix on a deck. Try Amber Coast for gradual change and Black Meridian for a defined peak.
- [Fred again.. on Tape Notes](https://tapenotes.co.uk/project/tn75-fred-again) discusses capturing ordinary sounds and recorded moments. In **After the Call** an original synthetic voice supplies a phrase with pauses, a pitch contour and consonants. Replace it with your own authorized recording. Let one complete thought through before chopping it. Preserve a few breaths and match the answer's rhythm to the speaker's stress.
- [Sony Twain](https://www.viberate.com/artist/sony-twain/) is a further deep-house reference for the intimate end of the brief. No first-hand account of a specific vocal technique was available for this comparison. **Postmark** is an independent experiment. Slowing the source by two semitones lengthens it by about 12%. The extra time pushes the answer later. On the return a cropped vowel gives the keyboard room to finish the gesture.

The [attack detector](dsp/studio.blood) adapts the fast and slow envelope approach from [Bloodshot](https://github.com/anomalyco/bloodshot/blob/db32b92e0ad671c1cc372498ca8d14fad53618c6/src/audio/audio_analysis_levels.blood). It follows stereo mean power, so an attack with opposite left and right polarity survives. A fast rise above 1.25 times the slow envelope suggests a cut. Vowels, background noise and room reflections can fool the detector. Move dividers by ear. The resulting positions belong to the trimmed source and stay editable.

## Solo, tutti and orchestration

[MIT's concerto listening notes](https://ocw-preview.odl.mit.edu/courses/21m-011-introduction-to-western-music-fall-2024/pages/week-8-recitation-8a-listening-reading-goetjen/) give a way to trace returns and episodes. [Open Music Theory](https://openmusictheory.github.io/smallTernary.html) develops return at a smaller scale. Mark each appearance of an idea, then ask who owns it, how it ends and what happened to the accompaniment. A return can be clear through rhythm and contour even after changing its register, harmony or instrument.

For a concerto, give the orchestra enough time to establish a public statement. Let the soloist interrupt, decorate or contradict it. In **Tidal Windows** the two piano hands have independent lanes so a held bass can coexist with faster ornaments. The cadenza redistributes attention through absence. A full orchestra would have many more independent desks. These eight tracks form a short reduction.

A [Philharmonia cello section](https://philharmonia.co.uk/resources/instruments/cello/) typically has eight to twelve musicians. A duet exposes both players' articulations. For a larger sound, try one chamber strings lane carrying a shared rhythm and reserve a solo cello for moments when a single line should emerge.

For a longer symphonic programme, sketch a contrast in pace, key, density and instrumental colour for each movement. Keep one interval, accent pattern or rhythmic cell available across movements. Hold back an instrumental family or a register until it can change the argument. Audition transitions at concert order and in isolation. Save each movement as a separate project if it needs its own eight scenes. Leave deliberate time for resonance between movements when assembling exported audio elsewhere.

[Timbre and Orchestration](https://timbreandorchestration.org/syllabi/teaching-timbre-topics/module-iii/application-of-timbre-and-timbral-analysis) offers ways to reason about blend and segregation. Shared attacks and similar envelopes can fuse two sources. Separating their entrances or placing them in different registers makes the counterpoint clearer. [Quartet coordination research](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2014.00645/full) and this [review of expressive performance](https://www.frontiersin.org/journals/digital-humanities/articles/10.3389/fdigh.2018.00025/full) inform a distinction between shared phrasing and individual inflection. The timing model below is an engineering heuristic. It does not simulate the feedback musicians exchange.

## Programming a concert

[Daniel Boothe at Symphonicity](https://www.symphonicity.org/blog/part-2-how-do-we-select-the-music) describes choosing a season's central question and testing artistic ambitions against the players' needs. [The Philharmonia's Ben Larpent](https://philharmonia.co.uk/meet-director-of-artistic-planning-ben-larpent/) discusses what a soloist, available forces, programme length and the surrounding repertoire contribute. The [Colorado Symphony](https://coloradosymphony.org/building-a-symphony-season/) includes players in planning the calendar. Downbeat can help compare musical transitions. A real programme still needs musicians' judgement on rehearsal time, playability, stage changes and stamina.

Try a three-part programme built around the question *Who answers a solo voice?* The full mixes in order take about 4 minutes 41 seconds before reverb tails and pauses.

| Order | Listen for | Decision at the join |
| --- | --- | --- |
| Salt in the Bow | The cello parts start independently and eventually converge. | Keep the decay of Unison audible. Compare a short breath with four seconds of silence before the next attack. |
| Tidal Windows | The first movement's two voices become an ensemble answering a piano. Both pieces centre on D minor. | In the cadenza, check that the listener can still hear the soloist's pulse without the orchestra. Let Harbour slow before changing sound world. |
| Postmark | Two felt pianos answer an actual question. The solo voice is now a speaker. | Listen for whether the first electronic pulse feels intrusive or marks a welcome change of pace. |

Reverse the first two pieces. Does the duet now feel like the private aftermath of a public exchange? Compare the last ten seconds of each outgoing mix and the first ten seconds of the next, then listen in full. Keep the same playback gain in both orders. These are separate projects. Use the exported audio for cross-project comparisons. Within a single work, use **Save as** to compare two orders in **Arrange** without altering the source.

## Mathematics under the controls

**Voice leading.** A chord's pitch classes describe its membership. The distance between specific voices depends on register and inversion. [Tymoczko's geometric perspective](https://pubmed.ncbi.nlm.nih.gov/16825563/) motivates comparing realizations under octave displacement and permutation. For four distinct pitch classes, [Blood](dsp/composition.blood) enumerates ascending realizations in a bounded register. For each candidate x, previous voicing y and target register c, the cost is

    6 Σ(xᵢ − yᵢ)² + floor((Σxᵢ − 4c)² / 8)
      + Σ gapPenalty(xᵢ,xᵢ₊₁) + (x₄ − x₁ − 12)²

The first chord omits travel. The gap penalty discourages close intervals low down and adjacent voices more than nine semitones apart. A large leap in one voice therefore costs more than several small motions. This is the minimum at each successive chord. It cannot anticipate a cadence, enforce a particular soprano or guarantee historical counterpoint. Write the melody and bass on separate tracks to control those lines explicitly.

**Developing an idea.** In Compose → Motif, a mirror reflects a scale degree *d* around the selected degree *p* as 2*p* − *d*. Neighbouring degrees can be different numbers of semitones apart. Compare a scale mirror with chromatic Invert. A reverse reading of a note at *t* with duration *g* in a loop of length *L* begins at (*L* − *t* − *g*) modulo *L*. Reflecting the attack alone would put a long note on the wrong side of the beat. The editor rejects collisions, pitches outside the chosen scale for diatonic operations and unrepresentable timing. For counterpoint, send the variation to a second player. Then shorten one answer and listen again for where the two voices compete.

**Phrasing.** Section BPM varies linearly in score position. For a section of N sixteenths, starting at a BPM and ending at b, the time at position x is the integral of 15/BPM.

    t(x) = 15 N / (b − a) · ln(1 + (b − a) x / (N a))
    t(x) = 15 x / a                         when a = b

A four-bar ramp from 60 to 120 BPM takes about 11.09 seconds. Dividing by the average BPM gives 10.67 seconds and would miss the arrival by over 400 ms. [Blood's clock](dsp/expression.blood) evaluates the integral and its inverse. The scheduler maps both endpoints of a note, including a release crossing a section boundary. Swing and per-note shift move onsets in score time. Feel adds up to 9 ms of shared displacement per beat plus 6 ms of lane detail, reduced on beat boundaries and zero on the first tick of each bar. Velocity accents share the seed. Reopening, seeking and bouncing preserve these decisions.

**Colour and dynamics.** Equal temperament maps MIDI n to 440 × 2^((n−69)/12) Hz. A detune of d cents multiplies frequency by 2^(d/1200). For the piano, partial k has ratio k √((1+B k²)/(1+B)) to the fundamental. High modes drift sharp and decay faster. [Weinreich's piano discussion](https://www.speech.kth.se/music/5_lectures/weinreic/strings.html) explains why coupled strings can have two decay rates. The synthesis approximates these changes with companion modes. The bowed model excites fixed body resonances while the pitched source moves. See [Woodhouse](https://euphonics.org/5-1-stringed-instrument-overview/) and the [audio guide](AUDIO.md) for mechanism and limits. Both are compact synthesized instruments. Neither captures all the articulations of a recorded player.

**Listening levels.** [BS.1770](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I%21%21PDF-E.pdf) separates programme loudness from true peak. Use integrated loudness to compare variants and the estimated peak to check headroom. The export applies a constant gain bounded by the peak ceiling. Internal dynamic range survives. Preserve mix when exporting stems. For the final judgement, compare the complete arrangement quietly, on headphones and on speakers. Signal tests can establish timing, audible output and reproducibility. Artistic impact remains a listening decision.
