/* Preview width switch for prs/home-s6.html. The frame is a fixed-width size container.
 * Phone follows the real width up to 390px. Wider frames scale down to fit the page. */
(function () {
  var frame = document.getElementById('pv-frame');
  if (!frame) return;
  var fit = frame.parentNode, stage = fit.parentNode;
  var buttons = document.querySelectorAll('.pv-btn');
  var w = innerWidth < 768 ? 390 : innerWidth < 1280 ? 768 : 1280;
  function layout() {
    var avail = stage.clientWidth, fw = w, scale = 1;
    if (fw > avail) { if (w === 390) fw = avail; else scale = avail / fw; }
    frame.style.setProperty('--fw', fw + 'px');
    frame.style.transform = scale < 1 ? 'scale(' + scale + ')' : '';
    fit.style.inlineSize = fw * scale + 'px';
    fit.style.blockSize = frame.offsetHeight * scale + 'px';
  }
  function pick(next) {
    w = next;
    buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.w === w)); });
    layout();
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { pick(+b.dataset.w); }); });
  if (window.ResizeObserver) {
    new ResizeObserver(layout).observe(stage);
    new ResizeObserver(function () { fit.style.blockSize = frame.offsetHeight * (frame.style.transform ? stage.clientWidth / w : 1) + 'px'; }).observe(frame);
  }
  pick(w);
})();
