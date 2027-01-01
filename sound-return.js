/* 1 Jan 2027, CI_SW_Wasm_59 - brings the sound back after the game has been in the background.
   Why: on 1 Jan the game was hidden for 31 s (log 9) and was silent afterwards, although the page resumes its sound on the way back and on
   every touch. So resuming is not enough: Safari's sound output can stay dead after a break. On the first touch after one, this makes a NEW
   output, lets it read the engine's sound where the old one stopped, and closes the old one. If the new one doesn't start, the old one is
   left alone and the next touch tries again. Nothing of the engine or the game is changed.
   iPad and iPhone only. Off: &soundfix=0 in the address. On everywhere, for testing: &soundfix=1. Log lines: PAGE SOUND */
(function () {
  'use strict';
  var asked = new URLSearchParams(location.search).get('soundfix');
  var ua = navigator.userAgent || '', ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (asked === '0' || (!ios && asked !== '1') || !window.AudioWorkletNode || !window.AudioContext) return;
  var urls = new WeakMap(), made = null, hiddenAt = 0, needed = '', busy = false, tries = 0, lines = 0;
  function say(what) { if (lines++ < 60) console.log('PAGE SOUND ' + what); }
  function wait(ms) { return new Promise(function (done) { setTimeout(done, ms); }); }

  // Remember how the engine made its output (AudioMixerWebAudio.cpp), to make the same again
  var addModule = AudioWorklet.prototype.addModule;
  AudioWorklet.prototype.addModule = function (url) { urls.set(this, String(url)); return addModule.apply(this, arguments); };
  var RealNode = window.AudioWorkletNode;
  window.AudioWorkletNode = new Proxy(RealNode, { construct: function (target, args, as) {
    var node = Reflect.construct(target, args, as);
    if (args[1] === 'ue-feed') { made = { node: node, context: args[0], options: args[2], url: urls.get(args[0].audioWorklet) }; watch(args[0]); }
    return node;
  } });
  function watch(context) {
    context.addEventListener('statechange', function () {
      if (!made || made.context !== context) return;
      say('output is ' + context.state + (document.visibilityState === 'hidden' ? ', page hidden' : ''));
      if (context.state === 'interrupted') needed = 'interrupted';
    });
  }
  function device() {
    var all = (window.Module && window.Module.ueAudioDevices) || {};
    for (var key in all) if (made && all[key].Context === made.context && !all[key].Closed) return all[key];
    return null;
  }

  function renew() {
    var dev = device();
    if (!needed || busy || document.visibilityState === 'hidden' || !dev || !dev.Node || !made.url) return;
    busy = true;
    var why = needed, old = made, fresh;
    try { fresh = new AudioContext({ sampleRate: old.context.sampleRate, latencyHint: 'interactive' }); }
    catch (e) { busy = false; say('no new output: ' + e); return; }
    fresh.resume().catch(function () {});        // inside the touch: Safari only allows it there
    fresh.audioWorklet.addModule(old.url).then(function () {
      var tick = 0;
      return (function started() {              // really running: its clock moves
        if (fresh.state === 'running' && fresh.currentTime > 0.02) return true;
        return ++tick > 40 ? false : wait(50).then(started);
      })();
    }).then(function (ok) {
      if (!ok || dev.Closed || device() !== dev) { throw new Error('not started (' + fresh.state + ')'); }
      try { old.node.disconnect(); } catch (e) { /* already gone */ }
      window.removeEventListener('pointerdown', dev.Resume);
      window.removeEventListener('keydown', dev.Resume);
      // The old one must have stopped reading before the new one starts. A dead one may never answer, and reads nothing
      return Promise.race([old.context.close().catch(function () {}), wait(700)]);
    }).then(function () {
      if (dev.Closed) throw new Error('the game closed its sound');
      var was = old.context.state, node = new window.AudioWorkletNode(fresh, 'ue-feed', old.options);   // sets made
      node.connect(fresh.destination);
      dev.Context = fresh; dev.Node = node;
      dev.Resume = function () { if (fresh.state !== 'running' && !dev.Closed) fresh.resume().catch(function () {}); };
      window.addEventListener('pointerdown', dev.Resume);
      window.addEventListener('keydown', dev.Resume);
      window.Module.ueAudioContext = fresh; window.Module.ueAudioNode = node;
      needed = ''; tries = 0;
      say('new output after ' + why + ', old one was ' + was);
    }).catch(function (e) {
      fresh.close().catch(function () {});
      if (++tries >= 5) needed = '';            // leave it as the page has it
      say('new output failed, try ' + tries + ': ' + (e && e.message || e));
    }).then(function () { busy = false; });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { hiddenAt = performance.now(); return; }
    if (!hiddenAt || !made) return;
    needed = ((performance.now() - hiddenAt) / 1000).toFixed(0) + ' s in the background'; hiddenAt = 0; tries = 0;
    say('back after ' + needed + ', output is ' + made.context.state + ', waiting for a touch');
  });
  ['touchend', 'pointerup', 'keydown'].forEach(function (type) { window.addEventListener(type, renew, { capture: true }); });
  say('return fix on');
})();
