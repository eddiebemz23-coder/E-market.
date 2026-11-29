import type { Metadata } from 'next';
import { ShieldCheck } from 'lucide-react';
import { LegalPage, type LegalSection } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How Bemz Africa collects, uses, shares, protects, and retains personal information for buyers, sellers, and marketplace users across Africa.',
  alternates: { canonical: '/privacy' },
};

const SECTIONS: LegalSection[] = [
  {
    id: 'scope',
    title: '1. Scope and who we are',
    content: (
      <>
        <p>
          This Privacy Policy explains how Bemz Africa handles personal information when you browse the marketplace,
          create an account, buy or sell, open a shop, communicate with us, or use our website, installable app, and
          related services.
        </p>
        <p>
          Bemz Africa is operated by <strong>Nexylor Technologies</strong>, based in Makerere, Kampala, Uganda. In this
          policy, <strong>“Bemz Africa”</strong>, <strong>“we”</strong>, <strong>“us”</strong>, and{' '}
          <strong>“our”</strong> refer to the Bemz Africa marketplace service and Nexylor Technologies as its operator.
          We connect independent buyers and sellers across Africa. Sellers are separate businesses or individuals and
          are responsible for how they use information they receive to fulfil an order.
        </p>
        <p>
          This policy describes our current practices. If a mandatory data-protection or consumer law in your country
          gives you stronger rights, that law takes priority.
        </p>
      </>
    ),
  },
  {
    id: 'information-we-collect',
    title: '2. Information we collect',
    content: (
      <>
        <p>We collect information you provide, information created when you use the service, and information received from service providers.</p>
        <h3>Account and profile information</h3>
        <ul>
          <li>Your name, email address, phone number, country, account role, and verification status.</li>
          <li>A secure password hash. We do not store or display your password in plain text.</li>
          <li>Optional profile details such as gender, preferred currency, and language.</li>
          <li>Your choices about marketing email, SMS, or WhatsApp messages.</li>
        </ul>
        <h3>Device, security, and sign-in information</h3>
        <ul>
          <li>A random device identifier stored on your device and a fingerprint derived from browser and device characteristics.</li>
          <li>Hashed email, phone, and device identifiers used for security, abuse prevention, and permanent-ban enforcement.</li>
          <li>IP address, user-agent information, sign-in attempts, one-time-code events, second-factor challenges, and rate-limit or fraud signals.</li>
        </ul>
        <h3>Orders, delivery, and communications</h3>
        <ul>
          <li>Products, shops, baskets, orders, prices, currencies, delivery choices, tracking, cancellations, and refund records.</li>
          <li>Recipient and delivery details, including addresses, district or local-area information, landmarks, delivery notes, coordinates where provided, and contact numbers.</li>
          <li>Messages, product questions, reviews, seller replies, support requests, reports, and moderation records.</li>
        </ul>
        <h3>Seller, verification, and payout information</h3>
        <ul>
          <li>Shop name, public contact and location details, fulfilment settings, and seller performance information.</li>
          <li>Identity and business-verification information, which may include national ID details, tax PIN, business registration, address evidence, face verification, and verification documents.</li>
          <li>Bank or mobile-money payout destinations, commission calculations, payout requests, and settlement records.</li>
        </ul>
        <h3>Payment information</h3>
        <ul>
          <li>Payer name or phone number, payment method, amount, currency, provider references, transaction status, failures, retries, refunds, and reconciliation data.</li>
          <li>Provider request, response, and webhook records needed to confirm and reconcile payments.</li>
          <li>Full card numbers and card security codes are handled by the card payment provider and are not stored by Bemz Africa.</li>
        </ul>
        <h3>Public content</h3>
        <p>
          Listings, product images, shop information, reviews, and seller replies may be visible to other users. Review
          display names are shortened, for example to a first name and last initial.
        </p>
      </>
    ),
  },
  {
    id: 'how-we-use-information',
    title: '3. How we use information',
    content: (
      <>
        <p>We use personal information to:</p>
        <ul>
          <li>Create and secure accounts, authenticate users, provide mandatory two-factor authentication, and maintain sessions.</li>
          <li>Operate the marketplace, display shops and products, manage baskets, process orders, coordinate delivery, and provide order tracking.</li>
          <li>Process payments, confirm transactions, reconcile provider records, manage refunds, calculate commissions, and administer seller payouts.</li>
          <li>Verify sellers and businesses, review KYC documents, prevent fraud, investigate suspicious activity, and enforce our rules.</li>
          <li>Moderate listings, reviews, questions, and other content; resolve reports; and maintain the integrity of ratings.</li>
          <li>Provide customer support, send transactional messages, and respond to requests or complaints.</li>
          <li>Comply with tax, accounting, legal, regulatory, and law-enforcement obligations.</li>
          <li>Improve our services, diagnose faults, understand aggregate usage, and develop new features.</li>
          <li>Send optional marketing or WhatsApp messages where you have chosen to receive them, subject to your preferences and applicable law.</li>
        </ul>
        <p>
          <strong>We do not sell your personal information.</strong> We do not use private account, KYC, payment, or
          device-security information for third-party advertising.
        </p>
      </>
    ),
  },
  {
    id: 'legal-bases',
    title: '4. Legal bases for processing',
    content: (
      <>
        <p>Where applicable law requires a legal basis, we rely on one or more of the following:</p>
        <ul>
          <li><strong>Contract:</strong> to provide the account, marketplace, ordering, delivery, payment, and seller services you request.</li>
          <li><strong>Legal obligation:</strong> to meet tax, accounting, KYC, anti-fraud, sanctions, consumer, and other legal requirements.</li>
          <li><strong>Legitimate interests:</strong> to operate and secure the marketplace, prevent abuse, maintain review integrity, protect users, and improve our services, balanced against your rights.</li>
          <li><strong>Consent:</strong> for optional marketing, WhatsApp, or other processing where consent is required. You may withdraw consent at any time.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'how-we-share-information',
    title: '5. When we share information',
    content: (
      <>
        <p>We share only the information needed for a specific purpose, including with:</p>
        <ul>
          <li><strong>Sellers:</strong> the buyer and delivery information needed to fulfil an order, handle a cancellation or return, and meet their legal obligations.</li>
          <li><strong>Payment and financial-service providers:</strong> the information needed to process mobile-money, card, cash-on-delivery, refund, chargeback, and payout transactions.</li>
          <li><strong>Delivery and logistics partners:</strong> recipient, contact, address, parcel, and tracking information needed for delivery or pickup.</li>
          <li><strong>Communications providers:</strong> phone numbers, email addresses, and message content needed to deliver transactional or opted-in messages.</li>
          <li><strong>Hosting, database, storage, security, and technology providers:</strong> information needed to host and operate the service, store media, protect systems, and diagnose problems.</li>
          <li><strong>Professional advisers and authorities:</strong> where needed for legal, tax, audit, compliance, or regulatory purposes, or in response to a valid legal request.</li>
          <li><strong>A successor or transferee:</strong> if the marketplace or relevant business is merged, sold, or reorganised, subject to appropriate safeguards and applicable law.</li>
        </ul>
        <p>
          Sellers must use buyer information only for legitimate order-related purposes and must protect it. Public
          listings, reviews, and shop details are intentionally visible to other users.
        </p>
      </>
    ),
  },
  {
    id: 'international-processing',
    title: '6. International processing and storage',
    content: (
      <p>
        We and our service providers may process or store information in countries other than your own. This can happen
        when you use cloud hosting, communications, payment, verification, or support services. Where required, we use
        contractual, technical, or organisational safeguards and transfer information only as permitted by applicable law.
      </p>
    ),
  },
  {
    id: 'retention',
    title: '7. How long we keep information',
    content: (
      <>
        <p>
          We keep personal information only for as long as it is reasonably needed for the purposes described in this
          policy, including operating accounts and orders, preventing fraud, resolving disputes, enforcing bans, and
          meeting legal, tax, accounting, and regulatory requirements.
        </p>
        <ul>
          <li>Account, order, payment, payout, KYC, moderation, and audit records may be retained after an account or shop is closed.</li>
          <li>Hashed email, phone, and known-device identifiers may be retained to enforce a permanent ban and prevent banned users from registering again.</li>
          <li>Removed reviews or content may be retained in restricted records for moderation, dispute, and abuse-prevention purposes.</li>
          <li>Information subject to a legal hold or active investigation may be kept until that matter is resolved.</li>
          <li>Backups are cleared on a rolling basis and are not used for ordinary marketing.</li>
        </ul>
        <p>When information is no longer needed and no longer needs to be retained by law, we delete it or anonymise it.</p>
      </>
    ),
  },
  {
    id: 'your-rights',
    title: '8. Your choices and privacy rights',
    content: (
      <>
        <p>You can update some account and preference information directly in your profile settings. Depending on your country and the circumstances, you may also have the right to:</p>
        <ul>
          <li>Ask whether we hold your personal information and request access to it.</li>
          <li>Correct inaccurate or incomplete information.</li>
          <li>Request deletion or restriction of information, subject to legal retention and security needs.</li>
          <li>Object to certain processing or request that processing be limited.</li>
          <li>Receive certain information in a portable format, where applicable.</li>
          <li>Withdraw consent for optional processing without affecting earlier lawful processing.</li>
          <li>Change marketing or WhatsApp preferences, or unsubscribe from optional messages.</li>
          <li>Lodge a complaint with the relevant data-protection or consumer authority in your country.</li>
        </ul>
        <p>
          You can request account closure from your account settings. The request takes effect only after an app admin
          approves it. If approved, we close the account, remove profile sign-in details, and email a confirmation to the
          address on file. Records that must be retained for orders, payments, disputes, security, or law are handled as
          described in this policy.
        </p>
        <p>
          To exercise a right, email <a href="mailto:eddiebemz23@gmail.com">eddiebemz23@gmail.com</a> or use the Bemz
          Africa support or contact channel shown in the app or on the website. We may need to verify your identity and
          may keep limited information to document a request or enforce a lawful ban. Account closure does not erase
          records that must legally be retained or information needed for active orders, chargebacks, fraud prevention,
          or disputes.
        </p>
      </>
    ),
  },
  {
    id: 'cookies-and-device-storage',
    title: '9. Cookies, local storage, and offline caching',
    content: (
      <>
        <p>We use essential browser storage to make the marketplace work, including:</p>
        <ul>
          <li>Sign-in session cookies and security tokens.</li>
          <li>A guest-basket cookie so your basket can be remembered.</li>
          <li>A local device identifier and browser fingerprint used for fraud prevention, sign-in checks, and permanent-ban enforcement.</li>
          <li>Service-worker caches that keep same-origin pages and static assets available for faster loading and limited offline use.</li>
        </ul>
        <p>
          Essential storage cannot be disabled without affecting core features such as sign-in and your basket. Clearing
          browser storage may remove a local device identifier, but it does not remove records held by Bemz Africa or
          guarantee that a permanently banned user can create a new account.
        </p>
        <p>We do not currently use third-party advertising cookies or visitor-advertising trackers on the marketplace.</p>
      </>
    ),
  },
  {
    id: 'security',
    title: '10. How we protect information',
    content: (
      <>
        <p>
          We use technical and organisational measures appropriate to the information, including secure transport,
          access controls, password hashing, role-based administrative access, audit logging, payment-provider controls,
          and mandatory two-factor authentication for sign-in.
        </p>
        <p>
          No online service is completely secure. You also protect your account by using a unique password, keeping
          one-time codes private, securing your phone and email, and telling us promptly if you suspect unauthorised
          access. If a personal-data breach occurs, we will notify affected users or authorities where required by law.
        </p>
      </>
    ),
  },
  {
    id: 'children',
    title: '11. Children',
    content: (
      <p>
        Bemz Africa is intended for users who are at least 18 years old or the age of legal majority in their country,
        whichever is higher. We do not knowingly collect personal information from children. If we learn that we hold
        information about a child without a lawful basis, we will restrict or delete it and close the account where
        appropriate.
      </p>
    ),
  },
  {
    id: 'third-party-services',
    title: '12. Third-party services',
    content: (
      <p>
        Payment providers, delivery partners, communications providers, and linked websites may process information
        under their own privacy policies. Their availability and terms can vary by country. We encourage you to review
        those policies before using a third-party service. Bemz Africa is not responsible for a third party’s separate
        processing outside the services it controls.
      </p>
    ),
  },
  {
    id: 'changes',
    title: '13. Changes to this policy',
    content: (
      <p>
        We may update this policy as the marketplace, technology, or legal requirements change. The effective date at
        the top of this page shows the current version. For material changes, we will provide notice through the
        service, account messages, or another appropriate channel and obtain consent where required by law.
      </p>
    ),
  },
  {
    id: 'contact',
    title: '14. Privacy questions and requests',
    content: (
      <>
        <p>
          For privacy questions, access or deletion requests, complaints, or security concerns, contact Nexylor
          Technologies at <a href="mailto:eddiebemz23@gmail.com">eddiebemz23@gmail.com</a> or use the Bemz Africa support
          or contact channel shown in the app or on the website. For an order-specific issue, contact the seller first
          and use the order tools to keep the discussion attached to the transaction.
        </p>
        <div className="rounded-card border border-bemz-100 bg-bemz-50/70 p-4 text-sm text-bemz-950">
          Never send your password, one-time codes, full card details, or identity documents through an unverified
          support channel.
        </div>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      eyebrow="Your information, explained"
      summary="What we collect, why we need it, who receives it, and the choices and rights you have when using Bemz Africa."
      effectiveDate="29 November 2026"
      icon={<ShieldCheck aria-hidden="true" className="size-6" />}
      sections={SECTIONS}
      relatedLinks={[
        { href: '/terms', label: 'Terms & Conditions' },
        { href: '/register', label: 'Create an account' },
      ]}
    />
  );
}
