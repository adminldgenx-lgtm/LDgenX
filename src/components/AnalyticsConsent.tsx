import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog, useRoutes } from '../i18n';
import {
  analyticsConsentKey,
  measurePage,
  readAnalyticsChoice,
  saveAnalyticsChoice,
  stopAnalytics,
  type AnalyticsChoice,
} from '../lib/analytics';

export function AnalyticsConsent({ path }: { path?: string }) {
  const t = useCatalog().ui.analytics;
  const { privacy } = useRoutes();
  const [choice, setChoice] = useState<AnalyticsChoice | null>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const refresh = (event?: StorageEvent) => {
      if (event && event.key !== null && event.key !== analyticsConsentKey) return;
      const saved = readAnalyticsChoice();
      if (saved !== 'granted') stopAnalytics();
      setChoice(saved);
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  useEffect(() => {
    if (choice === 'granted' && path) measurePage(path);
  }, [choice, path]);

  useEffect(() => {
    if (settingsOpen) panel.current?.focus();
  }, [settingsOpen]);

  function choose(next: AnalyticsChoice) {
    if (next === 'denied') stopAnalytics();
    saveAnalyticsChoice(next);
    setChoice(next);
    setSettingsOpen(false);
    const focusTarget = settingsOpen ? settings.current : document.getElementById('main');
    focusTarget?.focus({ preventScroll: true });
  }

  const open = settingsOpen || choice === null;
  return (
    <>
      <button
        ref={settings}
        type="button"
        className="footer-motion"
        aria-expanded={open}
        onClick={() => {
          if (open) panel.current?.focus();
          else setSettingsOpen(true);
        }}
      >
        {t.settings}
      </button>
      {open && (
        <aside
          className="analytics-consent"
          ref={panel}
          tabIndex={-1}
          aria-labelledby="analytics-consent-title"
        >
          <h2 id="analytics-consent-title">{t.title}</h2>
          <p>{t.description} <Link to={privacy}>{t.privacy}</Link></p>
          <div className="analytics-consent-actions">
            <button type="button" onClick={() => choose('denied')}>{t.reject}</button>
            <button type="button" onClick={() => choose('granted')}>{t.accept}</button>
          </div>
        </aside>
      )}
    </>
  );
}
