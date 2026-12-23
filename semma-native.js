// Semma app extras for the game pages: sharing to WhatsApp and optional rewarded ads.
// Pages call window.semmaShare(text) and window.semmaAds.reward(); games in frames reach them through window.parent.
(() => {
  const native = !!window.Capacitor?.isNativePlatform?.(), P = window.Capacitor?.Plugins || {};
  // shortcut: Google's test ids until Semma's own AdMob app exists; swap both here and the APPLICATION_ID in AndroidManifest.xml
  const AD = { rewarded: 'ca-app-pub-3940256099942544/5224354917', testing: true };
  window.SEMMA_STORE = 'https://play.google.com/store/apps/details?id=app.semma.games';

  window.semmaShare = text => {
    const url = 'https://wa.me/?text=' + encodeURIComponent(text);
    if (native) location.href = url; // the app hands links outside it to Android, which opens WhatsApp
    else if (navigator.share) navigator.share({ text }).catch(() => {});
    else window.open(url, '_blank', 'noopener');
  };

  // invite button on an online table's waiting screen (the page calls this when it draws the code)
  window.semmaWaitExtra = (g, code) => `<button class="btn p" type="button" data-smshare="${g}:${code}" style="margin:6px auto 0">Invite on WhatsApp</button>`;
  addEventListener('click', e => {
    const b = e.target.closest?.('[data-smshare]'); if (!b) return;
    const [g, code] = b.dataset.smshare.split(':'), title = window.semmaTable?.games()?.[g]?.title || 'Semma';
    window.semmaShare(`Join my ${title} table on Semma! Open Semma, tap ${title}, Play online, then Join with code: ${code}\nGet Semma: ${window.SEMMA_STORE}`);
  });

  const A = P.AdMob;
  let ready = null; // promise of an ad loaded and waiting
  const load = () => ready || (ready = A.prepareRewardVideoAd({ adId: AD.rewarded, isTesting: AD.testing }).then(() => true, () => { ready = null; return false }));
  if (native && A) A.initialize({ initializeForTesting: AD.testing, maxAdContentRating: 'ParentalGuidance', tagForChildDirectedTreatment: false })
    .then(load, () => {});
  window.semmaAds = Object.freeze({
    available: () => !!(native && A),
    // resolves true only when the player watched long enough to earn the reward
    async reward() {
      if (!(native && A) || !(await load())) return false;
      ready = null;
      let got = false, done;
      const closed = new Promise(res => { done = res });
      const hs = await Promise.all([A.addListener('onRewardedVideoAdReward', () => { got = true }),
        A.addListener('onRewardedVideoAdDismissed', done), A.addListener('onRewardedVideoAdFailedToShow', done)]);
      try { A.showRewardVideoAd().catch(done); await closed }
      finally { hs.forEach(x => x.remove()); setTimeout(load, 1000) }
      return got;
    },
  });
})();
