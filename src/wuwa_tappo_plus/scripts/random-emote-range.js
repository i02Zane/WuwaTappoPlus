  // The official settings loader clamps to 50, but the native probability
  // event and input handler accept the full percentage. Keep only the extra
  // range here, so the native settings are still valid without Plus.
  var extendedEmoteKey = 'wut-plus-native-emote-probability';
  function readExtendedEmote() {
    try {
      var value = Number(localStorage.getItem(extendedEmoteKey));
      return Number.isInteger(value) && value > 50 && value <= 100 ? value : null;
    } catch (e) { return null; }
  }

  function loadNativeEmoteSettings() {
    var script = document.querySelector('script[type="module"][src]');
    if (!script) return Promise.resolve(null);
    var url = new URL(script.src, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/assets/')) return Promise.resolve(null);
    return import(url.href).then(function (module) {
      var functions = Object.values(module).filter(function (value) { return typeof value === 'function'; });
      var load = functions.find(function (fn) { return fn.name === 'loadDesktopCatSettings'; });
      var persist = functions.find(function (fn) { return fn.name === 'persistDesktopCatSettings'; });
      var emit = functions.find(function (fn) { return fn.name === 'emitSettingsRandomEmoteProbability'; });
      return load && persist && emit ? { load: load, persist: persist, emit: emit } : null;
    });
  }

  function persistNativeEmoteLimit(native) {
    if (native.load().randomEmoteProbability === 50) return;
    native.persist({ randomEmoteProbability: 50 });
    if (native.load().randomEmoteProbability !== 50) throw new Error('native emote probability save not confirmed');
  }

  async function restoreNativeEmoteLimit(loadNative) {
    if (readExtendedEmote() === null) return false;
    var native = await loadNative();
    if (readExtendedEmote() === null) return false;
    if (!native) throw new Error('native emote settings unavailable');
    persistNativeEmoteLimit(native);
    localStorage.removeItem(extendedEmoteKey);
    return true;
  }

  function createNativeEmoteSlider(loadNative) {
    var input = null;
    var label = null;
    var native = null;
    var loading = false;
    var disposed = false;

    function draw(value, maximum) {
      if (input.max !== String(maximum)) input.max = String(maximum);
      if (input.value !== String(value)) input.value = String(value);
      var progress = (value / maximum * 100) + '%';
      if (input.style.getPropertyValue('--range-progress') !== progress) {
        input.style.setProperty('--range-progress', progress);
      }
      var percent = value + '%';
      if (input.getAttribute('aria-valuetext') !== percent) input.setAttribute('aria-valuetext', percent);
      if (label.textContent !== percent) label.textContent = percent;
    }

    function change(event) {
      var value = input.valueAsNumber;
      if (!Number.isInteger(value) || value < 0 || value > 100) return;
      try {
        if (value > 50) {
          // Save the official fallback before extending it, including for
          // uninstall while the desktop pet is closed.
          persistNativeEmoteLimit(native);
          localStorage.setItem(extendedEmoteKey, String(value));
        } else localStorage.removeItem(extendedEmoteKey);
      } catch (e) { value = Math.min(value, 50); input.value = String(value); }
      if (value > 50) {
        event.stopImmediatePropagation();
        draw(value, 100);
      } else {
        // The official Vue listener persists and broadcasts values through 50.
        Promise.resolve().then(sync);
      }
    }

    function detach() {
      if (input) {
        input.removeEventListener('input', change, true);
        draw(native.load().randomEmoteProbability, 50);
      }
      input = label = null;
    }

    function sync() {
      if (disposed) return;
      var candidate = document.querySelector('input.setting-range[type="range"][aria-describedby="random-emote-probability-tip"]');
      var valueLabel = candidate && candidate.closest('.setting-content')?.querySelector('.setting-value');
      if (candidate !== input || valueLabel !== label) detach();
      if (!candidate || !valueLabel) return;
      if (!native) {
        if (!loading && candidate.max === '50' && candidate.min === '0' && candidate.step === '1') {
          loading = true;
          loadNative().then(function (api) {
            if (!disposed && api) { native = api; sync(); }
          }).catch(function () {});
        }
        return;
      }
      if (!input) {
        if (candidate.max !== '50' || candidate.min !== '0' || candidate.step !== '1') return;
        input = candidate;
        label = valueLabel;
        input.addEventListener('input', change, true);
      }
      var extension = readExtendedEmote();
      draw(extension === null ? native.load().randomEmoteProbability : extension, 100);
    }

    return { sync: sync, dispose: function () { disposed = true; detach(); } };
  }

  function createNativeEmoteSync(loadNative) {
    var native = null;
    var applied = null;
    var pending = false;
    var disposed = false;

    function sync() {
      var value = readExtendedEmote();
      if (value === null) applied = null;
      if (disposed || value === null || value === applied || pending) return;
      pending = true;
      (native ? Promise.resolve(native) : loadNative()).then(function (api) {
        if (disposed || !api || readExtendedEmote() !== value) return;
        persistNativeEmoteLimit(api);
        native = api;
        return api.emit(value).then(function () { if (!disposed) applied = value; });
      }).catch(function () {}).finally(function () { pending = false; });
    }

    function onStorage(event) {
      if (event.key !== extendedEmoteKey) return;
      if (event.newValue === null) applied = null;
      sync();
    }
    window.addEventListener('storage', onStorage);
    return { sync: sync, dispose: function () {
      disposed = true;
      window.removeEventListener('storage', onStorage);
      if (native) native.emit(native.load().randomEmoteProbability).catch(function () {});
    } };
  }
