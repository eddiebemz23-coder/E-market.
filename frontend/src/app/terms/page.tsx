import type { Metadata } from 'next';
import { Scale } from 'lucide-react';
import { LegalPage, type LegalSection } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Terms & Conditions',
  description:
    'The rules for using Bemz Africa, including accounts, buying and selling, payments, delivery, reviews, seller obligations, prohibited conduct, and permanent bans.',
  alternates: { canonical: '/terms' },
};

const SECTIONS: LegalSection[] = [
  {
    id: 'agreement',
    title: '1. Agreement and eligibility',
    content: (
      <>
        <p>
          These Terms &amp; Conditions govern your use of Bemz Africa, including its website, installable app, buyer and
          seller tools, account services, and marketplace features. By creating an account, opening a shop, placing an
          order, or continuing to use the service, you agree to these Terms and our Privacy Policy.
        </p>
        <p>
          Bemz Africa is operated by <strong>Nexylor Technologies</strong>, based in Makerere, Kampala, Uganda.{' '}
          <strong>“Bemz Africa”</strong>, <strong>“we”</strong>, <strong>“us”</strong>, and <strong>“our”</strong> refer
          to the marketplace service and Nexylor Technologies as its operator. <strong>“You”</strong> means an
          individual user or an authorised representative of a business using the service.
        </p>
        <ul>
          <li>You must be at least 18 years old or the age of legal majority in your country, whichever is higher.</li>
          <li>You must have legal capacity to enter into a binding contract and comply with applicable laws.</li>
          <li>If you use Bemz Africa for a business, you confirm that you are authorised to act for that business.</li>
          <li>You must provide accurate information and complete any required identity or business verification.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'marketplace',
    title: '2. The marketplace and availability',
    content: (
      <>
        <p>
          Bemz Africa connects independent buyers and sellers. A purchase is made from the seller, except where Bemz
          Africa expressly states otherwise. Sellers are responsible for their listings, products, fulfilment, and
          legal obligations. Bemz Africa provides marketplace, moderation, verification, payment, and payout tools.
        </p>
        <p>
          We aim to serve users across Africa, but a feature being visible does not mean it is available everywhere.
          Countries, currencies, payment methods, delivery zones, and seller coverage vary. An order can proceed only
          where the shop, delivery zone, currency, and checkout options support it. Delivery dates are estimates, not
          guarantees, unless expressly confirmed in writing.
        </p>
        <p>
          Bemz Africa is not a bank, lender, insurer, regulated escrow provider, or investment service. Any delayed
          seller settlement described below is a marketplace payout process, not a bank escrow or trust arrangement.
        </p>
      </>
    ),
  },
  {
    id: 'accounts',
    title: '3. Accounts and sign-in security',
    content: (
      <>
        <ul>
          <li>Keep your name, email, phone number, country, and other account details accurate and current.</li>
          <li>Use a unique, strong password and do not share your password, one-time codes, or second-factor codes.</li>
          <li>Secure your phone, email account, and device because they may be used to verify your identity.</li>
          <li>Do not create accounts for another person without authority or use another person’s identity or payment method unlawfully.</li>
          <li>Tell us promptly about suspected unauthorised access, account takeover, or misuse of your information.</li>
          <li>You are responsible for activity carried out through your account, except where applicable law provides otherwise.</li>
        </ul>
        <p>
          Sign-in requires a first factor, such as a password or phone one-time code, followed by a separate emailed
          second-factor challenge. We may also use device, network, and fraud-prevention signals to protect accounts. A
          device identifier is a security signal, not proof of your legal identity.
        </p>
      </>
    ),
  },
  {
    id: 'orders',
    title: '4. Listings, orders, and checkout',
    content: (
      <>
        <p>
          Review the product, seller, variant, quantity, currency, delivery option, taxes, fees, and total before placing
          an order. An order is a commitment to buy, subject to availability, seller acceptance, delivery eligibility,
          and any cancellation right that applies.
        </p>
        <ul>
          <li>Prices and availability may change before an order is confirmed.</li>
          <li>A multi-shop basket may be split into separate seller orders, each with its own delivery and fulfilment status.</li>
          <li>Mixed-currency baskets may not be supported and can be rejected at checkout.</li>
          <li>You must provide a reachable phone number, accurate recipient details, and a deliverable address or pickup arrangement.</li>
          <li>Do not place false orders, use a stolen payment method, or abuse promotions, refunds, or cash-on-delivery.</li>
        </ul>
        <p>
          If a product is unavailable, materially different from its listing, or cannot be delivered, contact the seller
          and Bemz Africa through the order tools. Do not share sensitive payment information in public reviews or
          messages.
        </p>
      </>
    ),
  },
  {
    id: 'payments',
    title: '5. Payments and seller settlement',
    content: (
      <>
        <p>Available payment methods can include MTN Mobile Money, Airtel Money, debit or credit cards, and cash on delivery, depending on your country, currency, shop, and delivery zone.</p>
        <ul>
          <li>You authorise us and the relevant payment provider to process the amount shown at checkout and to receive transaction-status information.</li>
          <li>Card details are handled by the card payment provider. Bemz Africa does not store full card numbers or card security codes.</li>
          <li>Mobile-money and card transactions are subject to provider checks, limits, security controls, and processing times.</li>
          <li>Cash on delivery is collected through the delivery or seller process for that order and may require a manual refund method if money is returned.</li>
          <li>Never send money directly to a seller or rider outside the approved order and payment process unless Bemz Africa expressly supports that arrangement.</li>
        </ul>
        <p>
          For eligible online-paid orders, seller settlement may be delayed until after delivery while refunds,
          chargebacks, commission, disputes, and payout reviews are resolved. Settlement is subject to approval and can
          be adjusted for refunds, fees, penalties permitted by law, or amounts owed to Bemz Africa.
        </p>
      </>
    ),
  },
  {
    id: 'delivery-returns-refunds',
    title: '6. Delivery, cancellation, returns, and refunds',
    content: (
      <>
        <h3>Delivery</h3>
        <p>
          Delivery fees, estimated dates, coverage, and available fulfilment methods are shown for the order or delivery
          zone. You are responsible for providing accurate delivery information and being available to receive or track
          the parcel. Risk allocation and delivery responsibilities follow the seller’s stated terms and applicable law.
        </p>
        <h3>Cancellation</h3>
        <p>
          An order can be cancelled through the available order controls only while its status allows cancellation.
          After dispatch or delivery, contact the seller or use the order support tools. A cancellation does not
          automatically complete a refund; it creates a refund request that must be processed and reconciled.
        </p>
        <h3>Returns and faulty or misdescribed goods</h3>
        <p>
          Return eligibility, return windows, condition requirements, and return-shipping costs depend on the seller’s
          published policy and the mandatory consumer law that applies to you. Contact the seller promptly and keep the
          item, packaging, and proof of purchase. Nothing in these Terms limits statutory rights for faulty, unsafe,
          counterfeit, or materially misdescribed goods.
        </p>
        <h3>Refunds</h3>
        <p>
          Approved refunds are normally returned through the original payment method where possible. Cash-on-delivery
          refunds may require a manual mobile-money transfer. Provider processing times vary, and we do not promise a
          universal refund deadline except where applicable law requires one. Fraudulent or abusive refund claims may
          be investigated and refused.
        </p>
        <h3>Cross-border purchases</h3>
        <p>
          For cross-border orders, customs duties, import taxes, clearance charges, or local restrictions may apply.
          Check the rules for your country before ordering. Bemz Africa does not control customs decisions or carrier
          delays.
        </p>
      </>
    ),
  },
  {
    id: 'sellers',
    title: '7. Seller obligations',
    content: (
      <>
        <p>If you open a shop or list products, you agree that you will:</p>
        <ul>
          <li>Provide accurate shop, contact, business, tax, identity, and payout information and complete required KYC.</li>
          <li>Hold all licences, registrations, tax registrations, and permissions required for your goods or services.</li>
          <li>List only goods you own or are authorised to sell, with accurate descriptions, images, prices, stock, variants, and delivery terms.</li>
          <li>Fulfil accepted orders within the stated dispatch times and communicate clearly about delays or cancellations.</li>
          <li>Comply with consumer, tax, product-safety, pricing, advertising, privacy, and export or import laws.</li>
          <li>Handle buyer questions, returns, refunds, and complaints lawfully and promptly.</li>
          <li>Use buyer information only to fulfil the order and meet legal obligations, not for unrelated marketing or disclosure.</li>
          <li>Keep payout details accurate and never ask a buyer to bypass Bemz Africa payment or dispute controls.</li>
          <li>Maintain adequate stock and ensure that products meet the specifications and safety claims in the listing.</li>
        </ul>
        <p>
          Shop verification indicates that Bemz Africa reviewed the submitted information. It is not a guarantee of
          product quality, business solvency, delivery, or every statement made by a seller.
        </p>
      </>
    ),
  },
  {
    id: 'content-reviews',
    title: '8. User content, questions, and reviews',
    content: (
      <>
        <p>
          You retain ownership of content you submit. You grant Bemz Africa a non-exclusive, worldwide, royalty-free
          licence to host, store, reproduce, format, display, distribute, and use that content to operate, moderate,
          secure, and promote the marketplace. This includes making content available through search, category pages,
          social previews, and promotional materials, and retaining restricted copies where needed for legal records,
          backups, moderation, or dispute resolution.
        </p>
        <ul>
          <li>Do not submit content you do not have the right to use or that contains someone else’s private or confidential information.</li>
          <li>Reviews and questions must be genuine, relevant, respectful, and based on your own experience.</li>
          <li>Do not review your own shop or product, arrange false reviews, trade positive ratings, threaten reviewers, or manipulate the rating system.</li>
          <li>Review display names may be shortened. Reviews and seller replies may be public and may be indexed by search engines.</li>
          <li>We may edit for formatting, translate, hold, reject, or remove content that violates these Terms or the law.</li>
        </ul>
        <p>
          A shop is automatically and permanently banned when it reaches <strong>ten published shop reviews rated one
          or two stars</strong>. Product reviews do not count toward that threshold. Removing reviews later does not
          automatically reverse a shop ban.
        </p>
      </>
    ),
  },
  {
    id: 'prohibited',
    title: '9. Prohibited goods, content, and conduct',
    content: (
      <>
        <p>You must not use Bemz Africa to do anything unlawful, deceptive, harmful, or abusive. Prohibited conduct includes:</p>
        <ul>
          <li>Offering or requesting illegal goods or services, including prohibited drugs, weapons, explosives, stolen goods, counterfeit items, or goods that infringe intellectual-property rights.</li>
          <li>Listing unsafe, recalled, fraudulent, adulterated, or misrepresented products, or making false health, financial, or performance claims.</li>
          <li>Exploiting people, including sexual exploitation, trafficking, child labour, or content that sexualises minors.</li>
          <li>Promoting hate, violence, harassment, discrimination, threats, terrorism, or extremist violence.</li>
          <li>Stealing credentials or personal information, distributing malware, phishing, hacking, or attempting to access another person’s account or data.</li>
          <li>Fraud, money laundering, sanctions evasion, terrorist financing, deceptive payment schemes, or chargeback abuse.</li>
          <li>Using forged identity, business, tax, bank, or verification documents.</li>
          <li>Posting spam, scams, malicious links, automated bulk messages, or misleading advertising.</li>
          <li>Scraping, data harvesting, bypassing access controls, interfering with the service, or evading security, moderation, rate limits, or bans.</li>
          <li>Manipulating reviews, ratings, search results, seller status, or marketplace metrics.</li>
        </ul>
        <p>
          We may add reasonable marketplace rules to address new risks. Where a rule materially changes your rights or
          obligations, we will provide notice as described below.
        </p>
      </>
    ),
  },
  {
    id: 'moderation-bans',
    title: '10. Moderation, suspension, and permanent bans',
    content: (
      <>
        <p>
          We may review listings, accounts, shops, KYC information, payments, and activity. Depending on the severity,
          applicable law, and security needs, we may warn you, reject content, hold a payout, suspend a feature, restrict
          an account, close a shop, or permanently ban an account or shop.
        </p>
        <ul>
          <li>An administrator-issued account ban is permanent. Shops owned by that account are also permanently closed.</li>
          <li>A permanent account ban blocks known email, phone, and stable-device identifiers from signing in or registering again, including with a different email address.</li>
          <li>Hashed identifiers and related security records may be retained after the ban to enforce it.</li>
          <li>Clearing browser storage, changing a device identifier, or using another network does not guarantee access will be restored.</li>
          <li>The ten-negative-shop-review shop ban is permanent, as described in section 8.</li>
          <li>We may act without prior notice where necessary to protect users, payment systems, evidence, or legal compliance.</li>
        </ul>
        <p>
          You may ask for a review through the Bemz Africa support channel. A permanent ban remains in effect unless we
          determine it was imposed in error or applicable law requires otherwise. Existing orders, refunds, disputes,
          legal obligations, and enforcement records can survive a ban.
        </p>
      </>
    ),
  },
  {
    id: 'fees-payouts',
    title: '11. Fees, taxes, and seller payouts',
    content: (
      <>
        <p>
          Applicable commissions, service fees, delivery fees, and taxes are shown in the seller dashboard, checkout, or
          order details as relevant. Review them before accepting an order or requesting a payout. We may update fees
          with reasonable notice where required; changes do not apply retroactively to existing orders unless permitted
          by law.
        </p>
        <ul>
          <li>Sellers are responsible for determining, collecting, and remitting taxes that apply to their sales, income, business, and payouts.</li>
          <li>Payout eligibility depends on delivered orders, payment confirmation, the applicable settlement period, refunds, chargebacks, commission, and administrative approval.</li>
          <li>Payout timing is not guaranteed and can be delayed by verification, provider issues, fraud checks, disputes, or incorrect payout details.</li>
          <li>We may offset amounts lawfully owed to Bemz Africa against a payout, subject to applicable law and appropriate records.</li>
          <li>Cash-on-delivery collections follow the rider, seller, or delivery reconciliation process and do not become an ordinary online seller payout.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'privacy-communications',
    title: '12. Privacy and communications',
    content: (
      <>
        <p>
          Our Privacy Policy explains what information we collect and how we use it. Sellers, payment providers,
          delivery partners, and communications providers may receive limited information needed to perform their role.
        </p>
        <p>
          We send transactional messages needed for accounts, security, orders, payments, delivery, refunds, and policy
          changes. Optional marketing or WhatsApp messages are controlled by your preferences and applicable law.
          Transactional and security messages may continue even if you opt out of marketing. Do not share one-time
          codes or second-factor codes with anyone, including someone claiming to be support.
        </p>
      </>
    ),
  },
  {
    id: 'intellectual-property',
    title: '13. Intellectual property',
    content: (
      <>
        <p>
          The Bemz Africa name, logo, website design, app interface, software, text, graphics, and other platform
          materials belong to Bemz Africa or its licensors and are protected by applicable intellectual-property laws.
          You may not copy, modify, distribute, sell, or exploit them except as permitted by law or with written
          permission.
        </p>
        <p>
          Third-party product names, brands, and images remain the property of their owners. Sellers must have the
          necessary rights to list and use them. If you believe content infringes your rights, report it through the
          Bemz Africa support or contact channel with enough detail for us to investigate.
        </p>
      </>
    ),
  },
  {
    id: 'third-party-services',
    title: '14. Third-party services and links',
    content: (
      <p>
        Payment providers, delivery partners, communications providers, identity-verification services, and external
        websites may apply their own terms, privacy policies, limits, and eligibility rules. Bemz Africa does not
        control those services and is not responsible for their separate acts or omissions, except where applicable law
        provides otherwise. Review third-party terms before using the service.
      </p>
    ),
  },
  {
    id: 'disclaimers',
    title: '15. Service and product disclaimers',
    content: (
      <>
        <p>
          To the extent permitted by law, Bemz Africa and its services are provided on an “as available” and “as is”
          basis. We do not guarantee that the service will always be uninterrupted, error-free, secure, or free from
          inaccurate listings, delays, or losses.
        </p>
        <p>
          We are not the manufacturer, seller, inspector, or guarantor of third-party products. Shop verification,
          ratings, and moderation help users make informed choices but do not guarantee quality, authenticity, safety,
          legality, delivery, or fitness for a particular purpose. Nothing in these Terms excludes a warranty, remedy,
          or consumer right that cannot lawfully be excluded.
        </p>
      </>
    ),
  },
  {
    id: 'liability',
    title: '16. Limitation of liability',
    content: (
      <>
        <p>
          To the fullest extent permitted by law, Bemz Africa is not liable for indirect, incidental, special, or
          consequential losses, or for loss of profits, revenue, goodwill, data, or business opportunity, arising from
          your use of the marketplace or a third-party product or service.
        </p>
        <p>
          Bemz Africa’s total liability for claims connected to the service in any 12-month period will not exceed the
          greater of the total transaction or service fees paid to Bemz Africa for the affected transaction and any
          minimum amount that applicable law requires. These limits do not apply to fraud, wilful misconduct, death or
          personal injury caused by negligence, breaches of data-protection obligations that cannot lawfully be
          limited, or any other liability that cannot lawfully be excluded or restricted.
        </p>
        <p>Buyers and sellers remain responsible for their own contracts, statements, products, and legal obligations.</p>
      </>
    ),
  },
  {
    id: 'indemnity',
    title: '17. Responsibility for your use',
    content: (
      <p>
        To the extent permitted by law, you agree to reimburse Bemz Africa for reasonable losses, liabilities, and
        costs caused by your unlawful use, fraudulent conduct, breach of these Terms, or infringement of another
        person’s rights. This does not require you to cover losses to the extent caused by Bemz Africa’s own breach,
        negligence, or conduct for which responsibility cannot lawfully be transferred to you.
      </p>
    ),
  },
  {
    id: 'disputes-law',
    title: '18. Disputes and applicable law',
    content: (
      <>
        <p>
          If you have a problem, first contact the seller for an order issue or email{' '}
          <a href="mailto:eddiebemz23@gmail.com">eddiebemz23@gmail.com</a> for a marketplace issue. Include the order
          number and relevant details, but do not send passwords, one-time codes, or full card details. We will try to
          resolve the matter in good faith.
        </p>
        <p>
          These Terms are governed by the laws of Uganda. Subject to any mandatory right to bring proceedings elsewhere,
          the courts with jurisdiction in Kampala, Uganda will hear disputes relating to these Terms.
        </p>
        <p>
          Mandatory consumer, data-protection, and other laws applicable in your country continue to apply. Nothing in
          these Terms prevents you from contacting a local consumer-protection body, data-protection authority, or court
          with jurisdiction, or from seeking urgent legal relief. No term requires you to waive a right that cannot
          lawfully be waived.
        </p>
      </>
    ),
  },
  {
    id: 'changes-termination',
    title: '19. Changes, closure, and termination',
    content: (
      <>
        <p>
          We may update these Terms as the service or legal requirements change. The effective date at the top of this
          page shows the current version. For material changes, we will provide notice through the service, account
          messages, or another appropriate channel. Continued use after notice constitutes acceptance where permitted
          by law; separate consent will be obtained where required.
        </p>
        <p>
          You may stop using Bemz Africa and request account closure from your account settings. A closure request does not
          take effect until an app admin approves it. If approved, we close the account, remove profile sign-in details, and
          send a confirmation email to the address on file. Closure remains subject to active orders, refunds, disputes, legal
          retention, security, and amounts owed. We may suspend or terminate access for breach, fraud, security risks, inactivity,
          legal requirements, or permanent bans.
        </p>
        <p>
          If a provision is found unenforceable, the remaining provisions continue to apply. A failure to enforce a
          provision once is not a waiver of future enforcement. These Terms, the Privacy Policy, order-specific terms,
          and any seller agreement or fee schedule form the applicable agreement between you and Bemz Africa.
        </p>
      </>
    ),
  },
  {
    id: 'contact',
    title: '20. Questions about these Terms',
    content: (
      <>
        <p>
          For questions about these Terms, account restrictions, or marketplace rules, contact Nexylor Technologies at{' '}
          <a href="mailto:eddiebemz23@gmail.com">eddiebemz23@gmail.com</a> or use the Bemz Africa support or contact
          channel shown in the app or on the website. For order-specific issues, contact the seller first and keep the
          discussion in the order tools.
        </p>
        <div className="rounded-card border border-bemz-100 bg-bemz-50/70 p-4 text-sm text-bemz-950">
          Bemz Africa staff will never ask you to disclose your password, one-time code, second-factor code, or full
          card details.
        </div>
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms & Conditions"
      eyebrow="The marketplace agreement"
      summary="The rules for accounts, buying and selling, payments, delivery, reviews, seller responsibilities, and safe use of Bemz Africa."
      effectiveDate="29 November 2026"
      icon={<Scale aria-hidden="true" className="size-6" />}
      sections={SECTIONS}
      relatedLinks={[
        { href: '/privacy', label: 'Privacy Policy' },
        { href: '/register', label: 'Create an account' },
      ]}
    />
  );
}
