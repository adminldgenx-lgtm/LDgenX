import { useCatalog } from '../i18n';
import { type PageMeta } from '../lib/pages';
import { ContactForm } from '../components/ContactForm';
import { PageHero, Eyebrow, Reveal, Button } from '../components/ui';
import { AnimatedHeading } from '../components/motion';
import { AmbientField } from '../components/AmbientField';
import { LiveList } from '../components/Steps';
import { Faq } from '../sections/Practice';
import { appointmentLink } from '../lib/appointment-link';

export function ContactPage({ meta }: { meta: PageMeta }) {
  const { pageCopy, formCopy, contactPaths, company, projectPractice, booking, ui } =
    useCatalog();
  const t = ui.contactPage;
  return (
    <>
      <PageHero meta={meta} {...pageCopy.contact} />
      <section className="contact-paths-section">
        <AmbientField lane="bottom" className="contact-field" />
        <div className="container contact-paths">
          <Reveal className="contact-path contact-path-primary">
            <h2>{contactPaths.appointment.title}</h2>
            <p>{contactPaths.appointment.text}</p>
            <a
              className="button button-light"
              href={appointmentLink(meta.locale)}
              target="_blank"
              rel="noreferrer"
            >
              {contactPaths.appointment.action}
              <span className="sr-only">{ui.common.newTab}</span>
            </a>
          </Reveal>
          <Reveal className="contact-path" delay={0.06}>
            <h2>{contactPaths.form.title}</h2>
            <p>{contactPaths.form.text}</p>
            <a className="text-link" href="#project-form">
              {contactPaths.form.action}
            </a>
          </Reveal>
          <Reveal className="contact-path" delay={0.12}>
            <h2>{contactPaths.email.title}</h2>
            <p>{contactPaths.email.text}</p>
            <a className="contact-email" href={`mailto:${company.email}`}>
              {company.email}
            </a>
          </Reveal>
        </div>
      </section>
      <section className="section-space booking-section" aria-label={booking.title}>
        <div className="container booking-layout">
          <div>
            <Eyebrow>{booking.action}</Eyebrow>
            <AnimatedHeading text={booking.title} />
            <Reveal delay={0.08}>
              <p>{booking.text}</p>
            </Reveal>
          </div>
          <Reveal className="booking-card" delay={0.12}>
            <p className="booking-card-title">{t.bookingBenefits}</p>
            <LiveList items={booking.benefits} />
            <p className="booking-note">{booking.note}</p>
            <Button href={appointmentLink(meta.locale)}>{contactPaths.appointment.action}</Button>
          </Reveal>
        </div>
      </section>
      <section className="detail-section">
        <div className="container contact-layout">
          <Reveal className="contact-information">
            <Eyebrow>{formCopy.eyebrow}</Eyebrow>
            <h2 className="pre-line">{formCopy.title}</h2>
            <p>{formCopy.intro}</p>
            <div className="contact-checklist">
              <h3>{formCopy.checklistTitle}</h3>
              <LiveList items={projectPractice.prepare} className="live-list-light" />
            </div>
            <div className="contact-address">
              <p>
                {company.address}
                <br />
                {company.city}
              </p>
            </div>
          </Reveal>
          <Reveal>
            <ContactForm id="project-form" />
          </Reveal>
        </div>
      </section>
      <Faq title={ui.contactFaqTitle} />
    </>
  );
}
