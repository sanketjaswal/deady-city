// Live game preview for admin pages: the real game runs in an iframe
// (?preview=<focus>) and receives the unsaved draft settings by postMessage,
// so every slider and colour shows up immediately, before Save.

// settings the game can only pick up on a fresh start → reload the iframe
const RELOAD = /^(performance\.|lighting\.(realLampLights|zombieLights)$)/;

export class LivePreview {
  constructor(focus, getDraft, h) {
    this.focus = focus;
    this.getDraft = getDraft;
    this.weapon = '';
    this.frame = h('iframe', { title: 'Live preview', src: this.src() });
    this.el = h('div', { class: 'live' },
      h('div', { class: 'live-bar' },
        h('b', {}, 'Live preview'),
        h('span', {}, 'Shows your changes before you save.'),
        h('button', { class: 'btn ghost small', onclick: () => this.reload() }, 'Restart')),
      h('div', { class: 'live-screen' }, this.frame));
    this.onMsg = (e) => {
      if (e.source === this.frame.contentWindow && e.data?.type === 'bc-ready') this.send();
    };
    window.addEventListener('message', this.onMsg);
  }

  src() {
    return `./?preview=${this.focus}&t=${Date.now()}`;
  }

  send() {
    const w = this.frame.contentWindow;
    if (!w) return;
    w.postMessage({ type: 'bc-config', cfg: this.getDraft(), focus: this.focus, weapon: this.weapon }, location.origin);
  }

  reload() {
    this.frame.src = this.src();
  }

  setWeapon(id) {
    if (this.weapon === id) return;
    this.weapon = id;
    this.send();
  }

  // called for every settings change on the page
  onChange(path) {
    if (RELOAD.test(path)) {
      clearTimeout(this.rt);
      this.rt = setTimeout(() => this.reload(), 450);
      return;
    }
    clearTimeout(this.st);
    this.st = setTimeout(() => this.send(), 60);
  }

  dispose() {
    window.removeEventListener('message', this.onMsg);
    clearTimeout(this.rt);
    clearTimeout(this.st);
    this.frame.src = 'about:blank';
  }
}
