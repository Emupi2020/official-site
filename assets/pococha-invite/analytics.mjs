const measurementId = 'G-XGBXR0GS60';

let tag;

export function trackInvitation(source, action) {
  if (!tag) {
    const queue = window.dataLayer = window.dataLayer || [];
    tag = function () {
      queue.push(arguments);
    };
    window.gtag = tag;
    tag('js', new Date());
    tag('config', measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.append(script);
  }

  tag('event', `${source}_invite_${action}`, {send_to: measurementId});
}
