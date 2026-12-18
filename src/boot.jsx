const params = new URLSearchParams(window.location.search);
const forceDesktop = params.get('desktop') === '1';
const forceMobile = params.get('mobile') === '1';
const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
const narrow = window.matchMedia?.('(max-width: 900px)')?.matches;
const isMobile = !forceDesktop && (forceMobile || isNative || (coarse && narrow));

if (isMobile) {
  document.documentElement.dataset.ui = 'mobile';
  import('./mobile/main.jsx');
} else {
  document.documentElement.dataset.ui = 'desktop';
  import('./main.jsx');
}
