// Hardened Poki SDK v2 State Machine
// Non-blocking standalone boot + strict single-fire gameplayStart/gameplayStop

function withTimeout(promise, ms, token) {
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(token), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const TIMEOUT = Symbol('poki_timeout');

class PokiManager {
  constructor() {
    this.initialized = false;
    this.liveHost = false;
    this.loadingFinished = false;
    this.isGameplayActive = false;
    this.isAdPlaying = false;
    this.pendingGameplayStart = false;
    this.eventLog = [];
  }

  _sdk() {
    return typeof window !== 'undefined' && window.PokiSDK ? window.PokiSDK : null;
  }

  _record(event) {
    this.eventLog.push({ event, t: Math.round(performance.now()) });
    if (this.eventLog.length > 40) this.eventLog.shift();
  }

  async init() {
    if (this.initialized) return;
    const sdk = this._sdk();
    const inIframe = (() => {
      try {
        return typeof window !== 'undefined' && window.self !== window.top;
      } catch (_e) {
        return true;
      }
    })();

    if (!sdk || !inIframe) {
      this.initialized = true;
      this.liveHost = false;
      this._record('init:standalone');
      this._flushPending();
      return;
    }

    try {
      const res = await withTimeout(sdk.init(), 1500, TIMEOUT);
      this.initialized = true;
      this.liveHost = res !== TIMEOUT;
      this._record(this.liveHost ? 'init:ok' : 'init:timeout-standalone');
    } catch (_err) {
      this.initialized = true;
      this.liveHost = true;
      this._record('init:adblock-fallback');
    }
    this._flushPending();
  }

  _flushPending() {
    if (this.loadingFinished && this.liveHost) {
      const sdk = this._sdk();
      if (sdk && typeof sdk.gameLoadingFinished === 'function') {
        try { sdk.gameLoadingFinished(); } catch (_e) {}
      }
    }
    if (this.pendingGameplayStart && !this.isGameplayActive && !this.isAdPlaying) {
      this.pendingGameplayStart = false;
      this.gameplayStart();
    }
  }

  gameLoadingFinished() {
    if (this.loadingFinished) return;
    this.loadingFinished = true;
    this._record('gameLoadingFinished');
    if (!this.liveHost) return;
    const sdk = this._sdk();
    if (sdk && typeof sdk.gameLoadingFinished === 'function') {
      try { sdk.gameLoadingFinished(); } catch (_err) {}
    }
  }

  gameplayStart() {
    if (this.isAdPlaying || this.isGameplayActive) return;
    if (!this.initialized) {
      this.pendingGameplayStart = true;
      return;
    }
    this.isGameplayActive = true;
    this._record('gameplayStart');
    if (!this.liveHost) return;
    const sdk = this._sdk();
    if (sdk && typeof sdk.gameplayStart === 'function') {
      try { sdk.gameplayStart(); } catch (_err) {}
    }
  }

  gameplayStop() {
    this.pendingGameplayStart = false;
    if (!this.isGameplayActive) return;
    this.isGameplayActive = false;
    this._record('gameplayStop');
    if (!this.liveHost) return;
    const sdk = this._sdk();
    if (sdk && typeof sdk.gameplayStop === 'function') {
      try { sdk.gameplayStop(); } catch (_err) {}
    }
  }

  async commercialBreak(onBeforeAd, onAfterAd) {
    if (this.isAdPlaying) return;
    this.gameplayStop();
    this.isAdPlaying = true;
    this._record('commercialBreak:start');
    if (onBeforeAd) onBeforeAd();

    const sdk = this._sdk();
    try {
      if (this.liveHost && sdk && typeof sdk.commercialBreak === 'function') {
        await sdk.commercialBreak();
      }
    } catch (_err) {
      // Continue
    } finally {
      this.isAdPlaying = false;
      this._record('commercialBreak:end');
      if (onAfterAd) onAfterAd();
    }
  }

  async rewardedBreak(onBeforeAd, onAfterAd, size = 'small') {
    if (this.isAdPlaying) return false;
    this.gameplayStop();
    this.isAdPlaying = true;
    this._record('rewardedBreak:start');
    if (onBeforeAd) onBeforeAd();

    const sdk = this._sdk();
    let rewarded = false;
    try {
      if (this.liveHost && sdk && typeof sdk.rewardedBreak === 'function') {
        const res = await sdk.rewardedBreak(size);
        rewarded = Boolean(res);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 350));
        rewarded = true;
      }
    } catch (_err) {
      rewarded = false;
    } finally {
      this.isAdPlaying = false;
      this._record(`rewardedBreak:end:${rewarded}`);
      if (onAfterAd) onAfterAd(rewarded);
    }
    return rewarded;
  }

  async shareableURL(params = {}) {
    const sdk = this._sdk();
    if (this.liveHost && sdk && typeof sdk.shareableURL === 'function') {
      try {
        const res = await withTimeout(sdk.shareableURL(params), 1200, TIMEOUT);
        if (res !== TIMEOUT && typeof res === 'string') return res;
      } catch (_err) {}
    }
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, String(v));
    }
    return url.toString();
  }

  getURLParam(key) {
    const sdk = this._sdk();
    if (this.liveHost && sdk && typeof sdk.getURLParam === 'function') {
      try {
        const val = sdk.getURLParam(key);
        if (val !== undefined && val !== null && val !== '') return val;
      } catch (_err) {}
    }
    try {
      const url = new URL(window.location.href);
      return url.searchParams.get(key);
    } catch (_err) {
      return null;
    }
  }
}

export const poki = new PokiManager();
