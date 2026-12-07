import { productionOrigin } from '../../supabase/functions/_shared/site';

const measurementId = import.meta.env?.VITE_GA_MEASUREMENT_ID?.trim() ?? '';
export const analyticsEnabled = /^G-[A-Z0-9]+$/.test(measurementId);
export const analyticsConsentKey = 'ldgenx-analytics-consent';
const consentLifetime = 180 * 24 * 60 * 60;
export type AnalyticsChoice = 'granted' | 'denied';

declare global {
  interface Window {
    dataLayer?: IArguments[];
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const gtag: (...command: unknown[]) => void = function () {
  // Keep the command format used by the Google tag snippet.
  // eslint-disable-next-line prefer-rest-params
  (window.dataLayer ??= []).push(arguments);
};

let tagLoaded = false;
let previousPage = '';

export function readAnalyticsChoice(): AnalyticsChoice | null {
  try {
    const saved = localStorage.getItem(analyticsConsentKey);
    if (!saved) return null;
    const [choice, expires] = saved.split(':');
    if (Number(expires) > Date.now() && (choice === 'granted' || choice === 'denied')) {
      return choice;
    }
  } catch {
    // The choice can still apply to this visit if browser storage is unavailable.
  }
  return null;
}

export function saveAnalyticsChoice(choice: AnalyticsChoice) {
  try {
    localStorage.setItem(analyticsConsentKey, `${choice}:${Date.now() + consentLifetime * 1000}`);
  } catch {
    // The site and the visitor's choice still work for this visit.
  }
}

export function stopAnalytics() {
  if (!analyticsEnabled || window.location.origin !== productionOrigin) return;
  window[`ga-disable-${measurementId}`] = true;
  previousPage = '';
  for (const name of ['_ga', `_ga_${measurementId.slice(2)}`]) {
    const expired = `${name}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
    document.cookie = expired;
    document.cookie = `${expired}; Domain=${window.location.hostname}`;
    document.cookie = `${expired}; Domain=${new URL(productionOrigin).hostname.replace(/^www\./, '')}`;
  }
}

export function measurePage(path: string) {
  if (!analyticsEnabled || window.location.origin !== productionOrigin) return;
  const page = `${productionOrigin}${path}`;
  if (page === previousPage) return;
  const referrer = previousPage || (document.referrer ? new URL(document.referrer).origin : '');
  const pageContext = { page_location: page, page_referrer: referrer };
  window[`ga-disable-${measurementId}`] = false;

  if (!tagLoaded) {
    const denied = {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    };
    gtag('consent', 'default', denied);
    gtag('consent', 'update', { analytics_storage: 'granted' });
    gtag('js', new Date());
    gtag('set', pageContext);
    gtag('config', measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: consentLifetime,
      cookie_update: false,
    });
    const tag = document.createElement('script');
    tag.async = true;
    tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.append(tag);
    tagLoaded = true;
  } else {
    gtag('set', pageContext);
  }

  gtag('event', 'page_view', { ...pageContext, send_to: measurementId });
  previousPage = page;
}
