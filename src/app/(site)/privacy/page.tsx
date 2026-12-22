import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site/site-header";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "What Lime Kraft Home Stays collects when you book or stay with us, why, who it is shared with, and how to reach us about your data.",
  alternates: { canonical: "/privacy" },
};

const CONTACT_EMAIL = "stay@limekraft.in";
const LAST_UPDATED = "22 December 2026";

const SECTIONS: { title: string; body: React.ReactNode }[] = [
  {
    title: "Who we are",
    body: (
      <p>
        Lime Kraft Home Stays runs short-stay homes in India and this website, limekraftstays.com. This policy
        explains what personal data we collect, why, who it is shared with and the choices you have. For anything
        about your data, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    ),
  },
  {
    title: "What we collect",
    body: (
      <ul>
        <li>
          <strong>When you book or ask about a stay:</strong> your name, email address, phone number, the dates and
          number of guests, and anything you write to us.
        </li>
        <li>
          <strong>At digital check-in:</strong> the name of each adult guest and the type and number of their
          government ID, and a photo of the ID if you upload one. Indian rules for guest accommodation require us to
          keep these.
        </li>
        <li>
          <strong>When you book through Airbnb, Booking.com or Agoda:</strong> the booking details those platforms
          send us, such as your name, dates, number of guests and, where they share it, your phone number.
        </li>
        <li>
          <strong>When you sign in:</strong> your email address, and your name if you sign in with Google. We keep you
          signed in with a cookie.
        </li>
        <li>
          <strong>When you use the chat on this site or write to us:</strong> what you write, so we can answer it.
        </li>
        <li>
          <strong>When you browse:</strong> anonymous page-view counts through Vercel Web Analytics, which does not
          use cookies to track you.
        </li>
      </ul>
    ),
  },
  {
    title: "How we use it",
    body: (
      <ul>
        <li>To take, confirm and run your booking, and to contact you about your stay.</li>
        <li>To meet legal duties for guest accommodation, tax and accounting.</li>
        <li>To keep our homes, guests and team safe and to prevent fraud.</li>
        <li>To answer your questions and improve our homes and this site.</li>
      </ul>
    ),
  },
  {
    title: "Who we share it with",
    body: (
      <>
        <p>We do not sell your personal data. We share it only where it is needed:</p>
        <ul>
          <li>
            <strong>Service providers that run parts of our business for us:</strong> website hosting (Vercel), our database
            (Supabase), file storage, email (Hostinger), the AI service that powers the chat on this site
            and our team tools (Anthropic), and WhatsApp (Meta), which our team uses to receive booking updates.
            They may only use your data to provide their service to us.
          </li>
          <li>
            <strong>Booking platforms:</strong> if you booked through Airbnb, Booking.com or Agoda, we exchange the
            details needed to manage that booking with them.
          </li>
          <li>
            <strong>Authorities:</strong> when the law requires it, for example guest registration with the police
            or a lawful request from a government body.
          </li>
        </ul>
        <p>Some of these providers store data outside India.</p>
      </>
    ),
  },
  {
    title: "How long we keep it",
    body: (
      <p>
        We keep booking and check-in records for as long as we need them to run your stay and for as long as tax,
        accounting and accommodation laws require. After that we delete or anonymise them.
      </p>
    ),
  },
  {
    title: "Your choices and rights",
    body: (
      <p>
        You can ask us to show you the personal data we hold about you, correct it, or delete it where we no longer
        need it, and you can withdraw consent you have given. Write to{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and we will reply within 30 days. If you are not
        happy with our answer, you can complain to the Data Protection Board of India.
      </p>
    ),
  },
  {
    title: "Keeping it safe",
    body: (
      <p>
        Access to guest data is limited to the team members who need it and the site is served over HTTPS. No system is perfectly secure, so please tell us at once if you think
        your data has been misused.
      </p>
    ),
  },
  {
    title: "Children",
    body: (
      <p>
        Bookings are made by adults. We record a child guest only as part of an adult&apos;s booking and do not ask
        for their ID.
      </p>
    ),
  },
  {
    title: "Changes to this policy",
    body: (
      <p>
        When we change this policy we update the date below. For anything you are unsure about, see our{" "}
        <Link href="/contact">contact page</Link>.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
          <h1 className="font-heading text-4xl leading-tight text-foreground sm:text-5xl">Privacy policy</h1>
          <p className="mt-3 text-sm text-muted-foreground">Last updated {LAST_UPDATED}</p>
          <div className="mt-10 space-y-10">
            {SECTIONS.map((section) => (
              <section key={section.title}>
                <h2 className="font-heading text-2xl text-foreground">{section.title}</h2>
                <div className="mt-3 space-y-3 text-[0.9375rem] leading-relaxed text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_li]:mt-2 [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:pl-5">
                  {section.body}
                </div>
              </section>
            ))}
          </div>
        </article>
      </main>
    </>
  );
}
