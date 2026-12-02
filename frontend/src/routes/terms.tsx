import { createFileRoute, Link } from '@tanstack/react-router';
import { LegalPage, ContactDetails, Ul, B } from '@/components/legal/LegalPage';
import { BUSINESS, operator } from '@/lib/business';

export const Route = createFileRoute('/terms')({ component: TermsPage });

function TermsPage() {
  const courts = BUSINESS.jurisdictionCity ? `the courts at ${BUSINESS.jurisdictionCity}, India` : 'the courts of India';
  return (
    <LegalPage
      current="/terms"
      title="Terms of Service"
      summary={<p>{BUSINESS.brand} lets you build, host and share web pages, diagrams and notes. You own what you make. Don't use it to harm people or break the law. Paid plans last 30 days and don't renew automatically. If a plan ends, your extra work goes offline and is archived, not deleted straight away.</p>}
      sections={[
        { id: 'agreement', title: 'Agreement', body: <>
          <p>These terms are an agreement between you and {operator()} ("we", "us"), which operates {BUSINESS.brand} at {BUSINESS.website.replace('https://', '')} and its subdomains (the "Service"). By creating an account or using the Service you accept these terms, our <Link to="/privacy" className="text-accent hover:underline">Privacy Policy</Link>, <Link to="/payment-terms" className="text-accent hover:underline">Payment Terms</Link> and <Link to="/refund" className="text-accent hover:underline">Refund Policy</Link>.</p>
          <p>If you use the Service for an organisation, you confirm you may accept these terms for it.</p>
        </> },
        { id: 'account', title: 'Your account', body: <Ul>
          <li>You must be at least 18, or have the consent of a parent or guardian who accepts these terms for you.</li>
          <li>Give accurate details and keep your email address current: we use it for receipts, security and plan notices.</li>
          <li>Keep your password and API tokens secret. You are responsible for activity under your account and tokens.</li>
          <li>Tell us straight away at {BUSINESS.email} if you think your account has been misused.</li>
        </Ul> },
        { id: 'content', title: 'Your content', body: <>
          <p><B>You own what you create.</B> You give us a worldwide, non-exclusive, royalty-free licence to store, copy, display and serve your content only as needed to run the Service, for example to host a site you publish or show a note you share.</p>
          <p>Anything you <B>publish</B> to a subdomain or share by link can be seen by anyone with the address. Password protection and private notes limit this, but don't publish anything you need to keep secret.</p>
          <p>You confirm you have the rights to everything you upload or publish, including images, fonts, code and text.</p>
        </> },
        { id: 'acceptable-use', title: 'Acceptable use', body: <>
          <p>You must not use the Service to create, host or send:</p>
          <Ul>
            <li>phishing pages, fake login or payment forms, or pages that impersonate a real person, brand or organisation;</li>
            <li>malware, cryptocurrency miners, or code that attacks visitors, other sites or our systems;</li>
            <li>content that is illegal in India or where you live, including child sexual abuse material, incitement to violence, and harassment;</li>
            <li>material that infringes someone's copyright, trademark or privacy;</li>
            <li>spam, or bulk unsolicited messages.</li>
          </Ul>
          <p>You must not try to get around plan limits, rate limits, security checks or another user's access, or overload the Service.</p>
          <p>We may review, unpublish or remove content that breaks these rules, and may suspend or close accounts that do. Where it is safe and lawful we will tell you why. Report abuse with the Report link on any published site, or at <Link to="/contact" className="text-accent hover:underline">/contact</Link>.</p>
        </> },
        { id: 'ai-and-integrations', title: 'AI features and integrations', body: <>
          <p>AI features use your own API keys with providers such as Google Gemini, OpenAI, Groq and OpenRouter. Your use of those providers is also governed by their terms, and you pay them directly for that usage. AI output can be wrong: check it before you publish it.</p>
          <p>API tokens and AI assistant connections (MCP, OAuth) act with the permissions you grant. You can revoke them at any time in Settings.</p>
        </> },
        { id: 'plans', title: 'Plans, limits and when a plan ends', body: <>
          <p>Each plan has limits shown on the <Link to="/pricing" className="text-accent hover:underline">Pricing</Link> page. Paid plans and add-ons are bought for a fixed number of days and <B>do not renew automatically</B>. Prices and payments are covered in the <Link to="/payment-terms" className="text-accent hover:underline">Payment Terms</Link>.</p>
          <p>When a paid plan ends, your account moves to the Free plan:</p>
          <Ul>
            <li>for <B>5 days</B> (the grace period) everything keeps working;</li>
            <li>after that, published sites above the Free limit go <B>offline</B>. Nothing is deleted, and you can choose which sites stay online;</li>
            <li>artifacts above the Free limit are <B>archived 10 days later</B> and kept for up to 90 days;</li>
            <li>renewing at any point brings everything back. You can download all your work as a ZIP file at any time.</li>
          </Ul>
          <p>We email you before each of these steps.</p>
        </> },
        { id: 'service', title: 'Availability and changes', body: <>
          <p>We work to keep the Service running and your data safe, but we can't promise it will always be available or error-free. Keep your own copies of important work: the ZIP export is there for that.</p>
          <p>We may change or stop features. If a change materially reduces what a paid plan includes during a period you have paid for, we will tell you and you may ask for a refund for the unused part.</p>
        </> },
        { id: 'ending', title: 'Closing your account', body: <>
          <p>You can stop using the Service at any time. To close your account and delete your data, contact us. We may suspend or close an account that seriously or repeatedly breaks these terms, or where the law requires it. Where possible we give you notice and a chance to download your work first.</p>
        </> },
        { id: 'liability', title: 'Disclaimers and liability', body: <>
          <p>The Service is provided "as is". To the extent the law allows, we are not liable for indirect or consequential losses, lost profits or lost data. Our total liability for any claim is limited to the amount you paid us in the 3 months before the claim arose.</p>
          <p>Nothing in these terms limits liability that cannot be limited by law, or your rights as a consumer under Indian law.</p>
        </> },
        { id: 'law', title: 'Law and disputes', body: <>
          <p>These terms are governed by the laws of India. Please contact us first so we can try to resolve any problem. If we can't, disputes will be handled by {courts}.</p>
        </> },
        { id: 'changes', title: 'Changes to these terms', body: <>
          <p>We may update these terms. If a change is significant, we will email account holders or show a notice in the app at least 7 days before it takes effect. The date at the top shows the current version.</p>
        </> },
        { id: 'contact', title: 'Contact and grievances', body: <>
          <p>Questions, complaints and grievances under the Information Technology Rules, 2021 can be sent to{BUSINESS.grievanceOfficer ? ` our grievance officer, ${BUSINESS.grievanceOfficer}, at` : ''}:</p>
          <ContactDetails />
          <p>We acknowledge complaints within 24 hours and aim to resolve them within 15 days.</p>
        </> },
      ]}
    />
  );
}
