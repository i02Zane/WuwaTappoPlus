  function createPetActions(CFG, isCurrent) {
    // Official 1.0.2 calls these actions separately from pet animations. Leave
    // hydration, spending, disk persistence and account switching untouched.
    var clickStore = null;
    var clickActions = [];
    var socketSend = null;
    var socketPrototype = null;
    var pausedSend = null;
    var clickPause = { counting: false, reporting: false, blockedReports: 0 };

    function restoreClickActions() {
      clickActions.forEach(function (record) {
        if (clickStore[record.name] === record.wrapper) clickStore[record.name] = record.original;
      });
      clickActions = [];
      clickStore = null;
      clickPause.counting = false;
    }

    function syncClickPause() {
      var store = null;
      try {
        var app = document.querySelector('#app');
        store = app && app.__vue_app__.config.globalProperties.$pinia._s.get('GlobalState');
      } catch (e) {}
      if (!CFG.pause_clicks || store !== clickStore) restoreClickActions();
      if (CFG.pause_clicks && store && !clickStore) {
        clickStore = store;
        ['incrementLocalClickCount', 'addLocalClickCount'].forEach(function (name) {
          var original = store[name];
          if (typeof original !== 'function') return;
          var wrapper = function () {
            if (!isCurrent() || !CFG.pause_clicks) return original.apply(this, arguments);
          };
          store[name] = wrapper;
          clickActions.push({ name: name, original: original, wrapper: wrapper });
        });
      }
      clickPause.counting = CFG.pause_clicks && clickActions.length === 2;
      if (!CFG.pause_clicks) {
        restoreClickTransport();
        return;
      }
      if (pausedSend || !window.WebSocket || !window.MessageEvent) return;
      socketPrototype = window.WebSocket.prototype;
      socketSend = socketPrototype.send;
      var originalSend = socketSend;
      pausedSend = function (data) {
        // Only the native default-namespace Socket.IO `cr` event is a click
        // report. Never filter room traffic, heartbeat, HTTP logout or chests.
        var match = typeof data === 'string' && /^42([0-9]*)(\[.*\])$/.exec(data);
        var packet = null;
        try {
          var url = new URL(this.url);
          if (match && /\/socket\.io\/?$/.test(url.pathname)) packet = JSON.parse(match[2]);
        } catch (e) {}
        if (isCurrent() && CFG.pause_clicks && Array.isArray(packet) &&
            packet.length === 2 && packet[0] === 'cr' && packet[1] &&
            typeof packet[1].num === 'number' && this.readyState === 1) {
          clickPause.blockedReports++;
          if (match[1]) {
            // Complete the local callback with a non-success (no-code) result.
            // Nothing is sent to the server. This releases the Socket.IO ack
            // callback and lets the native 30-second timer re-arm, without
            // applying report success or clearing pending local clicks.
            var socket = this;
            var ack = '43' + match[1] + '[null]';
            setTimeout(function () {
              if (socket.readyState === 1) socket.dispatchEvent(new window.MessageEvent('message', { data: ack }));
            }, 0);
          }
          return;
        }
        return originalSend.apply(this, arguments);
      };
      socketPrototype.send = pausedSend;
      clickPause.reporting = true;
    }

    function restoreClickTransport() {
      if (socketPrototype && socketPrototype.send === pausedSend) socketPrototype.send = socketSend;
      // Keep the original reference alive for a wrapper retained by other code.
      pausedSend = null;
      clickPause.reporting = false;
    }

    return { sync: syncClickPause, clickPause: clickPause, dispose: function () {
      restoreClickActions();
      restoreClickTransport();
    } };
  }
