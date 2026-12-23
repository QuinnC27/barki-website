// Holiday music box: a small "Holiday music" button (off by default) that plays soft music-box versions of
// public-domain carols, synthesized in the browser with the Web Audio API. No audio files, nothing autoplays.
(function () {
  var AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  // Note names to frequencies (A4 = 440 Hz)
  var SEMI = { C: -9, 'C#': -8, D: -7, 'D#': -6, E: -5, F: -4, 'F#': -3, G: -2, 'G#': -1, A: 0, 'A#': 1, B: 2 };
  function freq(name) {
    var m = /^([A-G]#?)(\d)$/.exec(name);
    return 440 * Math.pow(2, (SEMI[m[1]] + (parseInt(m[2], 10) - 4) * 12) / 12);
  }

  // Melodies as [note, beats]. 'R' is a rest. All three tunes are traditional and in the public domain.
  var SONGS = [
    { // Jingle Bells (chorus)
      bpm: 168,
      notes: [
        ['E5',1],['E5',1],['E5',2],['E5',1],['E5',1],['E5',2],['E5',1],['G5',1],['C5',1.5],['D5',0.5],['E5',4],
        ['F5',1],['F5',1],['F5',1.5],['F5',0.5],['F5',1],['E5',1],['E5',1],['E5',0.5],['E5',0.5],
        ['E5',1],['D5',1],['D5',1],['E5',1],['D5',2],['G5',2],
        ['E5',1],['E5',1],['E5',2],['E5',1],['E5',1],['E5',2],['E5',1],['G5',1],['C5',1.5],['D5',0.5],['E5',4],
        ['F5',1],['F5',1],['F5',1.5],['F5',0.5],['F5',1],['E5',1],['E5',1],['E5',0.5],['E5',0.5],
        ['G5',1],['G5',1],['F5',1],['D5',1],['C5',4],['R',2]
      ]
    },
    { // Deck the Halls
      bpm: 132,
      notes: [
        ['G5',1.5],['F5',0.5],['E5',1],['D5',1],['C5',1],['D5',1],['E5',1],['C5',1],
        ['D5',0.5],['E5',0.5],['F5',0.5],['D5',0.5],['E5',1.5],['D5',0.5],['C5',1],['B4',1],['C5',2],
        ['G5',1.5],['F5',0.5],['E5',1],['D5',1],['C5',1],['D5',1],['E5',1],['C5',1],
        ['D5',0.5],['E5',0.5],['F5',0.5],['D5',0.5],['E5',1.5],['D5',0.5],['C5',1],['B4',1],['C5',2],['R',2]
      ]
    },
    { // We Wish You a Merry Christmas
      bpm: 150,
      notes: [
        ['G4',1],
        ['C5',1],['C5',0.5],['D5',0.5],['C5',0.5],['B4',0.5],['A4',1],['A4',1],['A4',1],
        ['D5',1],['D5',0.5],['E5',0.5],['D5',0.5],['C5',0.5],['B4',1],['G4',1],['G4',1],
        ['E5',1],['E5',0.5],['F5',0.5],['E5',0.5],['D5',0.5],['C5',1],['A4',1],['G4',0.5],['G4',0.5],
        ['A4',1],['D5',1],['B4',1],['C5',3],['R',2]
      ]
    }
  ];

  var ctx = null, master = null, wet = null;
  var playing = false, timer = null;
  var songIndex = 0, noteIndex = 0, nextTime = 0;

  function makeReverb(c) {
    // Short generated "room" so the music box sounds soft rather than dry
    var len = Math.floor(c.sampleRate * 1.6);
    var buf = c.createBuffer(2, len, c.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    var conv = c.createConvolver();
    conv.buffer = buf;
    return conv;
  }

  function setup() {
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    var verb = makeReverb(ctx);
    wet = ctx.createGain();
    wet.gain.value = 0.35;
    wet.connect(verb);
    verb.connect(master);
  }

  // One music-box "pluck": a bright sine with a quiet octave partial, quick attack and a long soft decay
  function pluck(f, t, dur) {
    [[1, 0.6], [2, 0.16], [3, 0.05]].forEach(function (p) {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f * p[0];
      var len = Math.max(0.5, dur * 1.8);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(p[1], t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g);
      g.connect(master);
      g.connect(wet);
      o.start(t);
      o.stop(t + len + 0.05);
    });
  }

  function schedule() {
    while (playing && nextTime < ctx.currentTime + 0.6) {
      var song = SONGS[songIndex];
      var n = song.notes[noteIndex];
      var beat = 60 / song.bpm;
      var dur = n[1] * beat;
      if (n[0] !== 'R') pluck(freq(n[0]), nextTime, dur);
      nextTime += dur;
      noteIndex++;
      if (noteIndex >= song.notes.length) {
        noteIndex = 0;
        songIndex = (songIndex + 1) % SONGS.length;
      }
    }
  }

  function start() {
    if (!ctx) setup();
    if (ctx.state === 'suspended') ctx.resume();
    playing = true;
    nextTime = ctx.currentTime + 0.1;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.22, ctx.currentTime + 0.4);
    schedule();
    timer = setInterval(schedule, 120);
  }

  function stop() {
    playing = false;
    clearInterval(timer);
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.35);
    setTimeout(function () { if (!playing && ctx) ctx.suspend(); }, 450);
  }

  // The button
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'holiday-music';
  btn.setAttribute('aria-pressed', 'false');
  btn.setAttribute('aria-label', 'Play holiday music');
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M9 17.5a2.5 2.5 0 1 1-2-2.45V5.6l11-2.1v11.95a2.5 2.5 0 1 1-2-2.45V7.3l-7 1.35z"/></svg>' +
    '<span class="holiday-music-label">Holiday music</span>';
  btn.addEventListener('click', function () {
    if (playing) {
      stop();
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Play holiday music');
      btn.classList.remove('is-playing');
    } else {
      start();
      btn.setAttribute('aria-pressed', 'true');
      btn.setAttribute('aria-label', 'Pause holiday music');
      btn.classList.add('is-playing');
    }
  });
  // Stop when the tab is hidden, so music never plays from a background tab
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && playing) btn.click();
  });
  document.body.appendChild(btn);
})();
