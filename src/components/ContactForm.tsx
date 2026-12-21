import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog, useRoutes } from '../i18n';
import { directContact, sendContact } from '../lib/contact';
import { scrollBehavior } from '../lib/motion-preference';

type Status = { tone: 'info' | 'success' | 'error'; text: string } | null;

/** Shared inquiry form for the contact page and compact article question blocks. */
export function ContactForm({ id, compact = false }: { id?: string; compact?: boolean }) {
  const { formCopy, company, applications, ui } = useCatalog();
  const r = useRoutes();
  const t = ui.contactPage;
  const [status, setStatus] = useState<Status>(null);
  const [sending, setSending] = useState(false);
  const statusMessage = useRef<HTMLParagraphElement>(null);
  // A confirmation or an error below the fold is brought into view.
  useEffect(() => {
    if (!status || status.tone === 'info') return;
    statusMessage.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, [status]);
  const mode = directContact ? formCopy.direct : formCopy.mailto;
  function buildMessage(form: HTMLFormElement) {
    const values = new FormData(form);
    const value = (key: string, fallback: string) => String(values.get(key) || fallback);
    const f = t.mailFields;
    const colon = ui.lang === 'fr' ? '\u00a0: ' : ': ';
    const subject = t.mailSubject(
      value('sector', t.scientific),
      value('organization', value('name', '')),
    );
    const body = [
      t.mailGreeting,
      '',
      value('message', ''),
      '',
      `${f.sector}${colon}${value('sector', t.toDefine)}`,
      `${f.material}${colon}${value('material', t.toDefine)}`,
      `${f.timeline}${colon}${value('timeline', t.toDefine)}`,
      `${f.name}${colon}${value('name', '')}`,
      `${f.organization}${colon}${value('organization', t.notGiven)}`,
      `${f.email}${colon}${value('email', '')}`,
    ].join('\n');
    return { subject, body };
  }
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!directContact) {
      const { subject, body } = buildMessage(form);
      window.location.href = `mailto:${company.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      setStatus({ tone: 'info', text: formCopy.prepared });
      return;
    }
    setSending(true);
    setStatus({ tone: 'info', text: formCopy.sending });
    try {
      await sendContact(form);
      form.reset();
      setStatus({ tone: 'success', text: formCopy.sent });
    } catch {
      setStatus({ tone: 'error', text: formCopy.failed });
    } finally {
      setSending(false);
    }
  }
  async function copyMessage(form: HTMLFormElement | null) {
    if (!form || !form.reportValidity()) return;
    const { body } = buildMessage(form);
    try {
      await navigator.clipboard.writeText(body);
      setStatus({ tone: 'info', text: formCopy.copied });
    } catch {
      setStatus({ tone: 'error', text: formCopy.unavailable });
    }
  }
  return (
    <form id={id} className="contact-form" onSubmit={onSubmit}>
      <input type="hidden" name="locale" value={ui.lang} />
      <div className="form-row">
        <label className="form-field">
          {formCopy.name}
          <input
            name="name"
            autoComplete="name"
            required
            maxLength={150}
            placeholder={formCopy.namePlaceholder}
          />
        </label>
        <label className="form-field">
          {formCopy.email}
          <input
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="off"
            spellCheck={false}
            required
            maxLength={200}
            placeholder={formCopy.emailPlaceholder}
          />
        </label>
      </div>
      {compact ? (
        <>
          <input type="hidden" name="organization" value="" />
          <input type="hidden" name="sector" value="" />
          <input type="hidden" name="material" value="" />
          <input type="hidden" name="timeline" value="" />
        </>
      ) : (
        <>
            <div className="form-row">
              <label className="form-field">
                {formCopy.organization}
                <input
                  name="organization"
                  autoComplete="organization"
                  maxLength={200}
                  placeholder={formCopy.organizationPlaceholder}
                />
              </label>
              <label className="form-field">
                {formCopy.sector}
                <select name="sector" defaultValue="">
                  <option value="">{formCopy.sectorPlaceholder}</option>
                  {applications.map((s) => (
                    <option key={s.id}>{s.title}</option>
                  ))}
                  <option>{formCopy.other}</option>
                </select>
              </label>
            </div>
            <div className="form-row">
              <label className="form-field">
                {formCopy.material}
                <select name="material" defaultValue="">
                  <option value="">{formCopy.materialPlaceholder}</option>
                  {formCopy.materials.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                {formCopy.timeline}
                <input
                  name="timeline"
                  maxLength={200}
                  placeholder={formCopy.timelinePlaceholder}
                />
              </label>
            </div>
        </>
      )}
      <label className="form-field">
        {compact ? (ui.lang === "fr" ? "Votre question *" : "Your question *") : formCopy.message}
        <textarea
          name="message"
          required
          minLength={15}
          maxLength={3500}
          placeholder={compact ? (ui.lang === "fr" ? "Posez votre question à l’équipe LDgenX…" : "Ask the LDgenX team your question…") : formCopy.messagePlaceholder}
        />
      </label>
      <label className="form-consent">
        <input type="checkbox" name="privacy" required />
        <span>
          {formCopy.privacyBefore}
          <Link to={r.privacy}>{formCopy.privacyLink}</Link>
          {mode.privacyAfter}
        </span>
      </label>
      <p className="form-note">{mode.note}</p>
      <div className="form-actions">
        <button
          type="submit"
          className="button button-primary"
          disabled={sending}
          aria-busy={sending || undefined}
        >
          {mode.submit}
        </button>
        <button
          className="copy-button"
          type="button"
          onClick={(e) => copyMessage(e.currentTarget.form)}
        >
          {formCopy.copy}
        </button>
      </div>
      {/* The live region stays in place so every new message is announced. */}
      <div role="status" aria-live="polite">
        {status && (
          <p
            key={status.text}
            ref={statusMessage}
            className={`form-status form-status-${status.tone}`}
          >
            {status.text}
          </p>
        )}
      </div>
    </form>
  );
}
