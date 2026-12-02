import { createFileRoute, Link } from '@tanstack/react-router';
import { LegalPage, ContactDetails, Ul, B } from '@/components/legal/LegalPage';
import { BUSINESS, operator } from '@/lib/business';

export const Route = createFileRoute('/privacy')({ component: PrivacyPage });

function PrivacyPage() {
  return (
    <LegalPage
      current="/privacy"
      title="Privacy Policy"
      summary={<p>We collect what we need to run your account and host your work, and nothing more. We don't sell your data, show ads or use tracking cookies. Your phone number is private. Passwords are hashed and AI keys are encrypted. You can download everything you've made at any time.</p>}
      sections={[
        { id: 'who', title: 'Who we are', body: <p>{operator()} operates {BUSINESS.brand} and is responsible for your personal data under India's Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000. Contact details are at the end of this page.</p> },
        { id: 'collect', title: 'What we collect', body: <>
          <p><B>You give us:</B></p>
          <Ul>
            <li>Account: username, email address, password (stored only as a bcrypt hash) and your full name.</li>
            <li>Optional profile details: picture, about text, phone number, company, location and website. Your <B>phone number is visible only to you</B> and our support team.</li>
            <li>Your work: artifacts (pages, styles, scripts), versions, diagrams, notes, images, files, comments and collaborator invitations.</li>
            <li>AI provider keys you add or connect (Gemini, OpenAI, Groq, OpenRouter), stored <B>encrypted with AES-256-GCM</B>.</li>
            <li>Messages you send us through the contact form or by email.</li>
          </Ul>
          <p><B>Created as you use the Service:</B></p>
          <Ul>
            <li>Payment records: amount, status, method type (such as UPI or card), plan or add-on, and the Razorpay reference. <B>Never</B> card numbers, UPI PINs or bank passwords.</li>
            <li>Security data: active sessions, API tokens and AI assistant connections you create (tokens are stored hashed).</li>
            <li>Plan and lifecycle history: when a plan ends, which sites went offline or were archived, and which emails we sent you about it.</li>
            <li>Abuse reports and contact messages store the sender's IP address only as a salted one-way hash, used to stop spam.</li>
          </Ul>
        </> },
        { id: 'visitors', title: 'Visitors to published sites', body: <>
          <p>When someone opens a site, notebook or page hosted on {BUSINESS.brand}, we record a page view: the page address, time, <B>IP address</B>, approximate location (country, region, city, worked out from the IP), browser, operating system, device type, whether it was a bot, and the referring website (address only, no query string).</p>
          <Ul>
            <li>We use this to run the Service, spot abuse and show traffic totals. We don't use it for advertising and we don't sell it.</li>
            <li><B>Site owners see totals only</B> (views and visitors per day), never IP addresses or individual visits. Only our administrators see visit details.</li>
            <li>Raw IP addresses are kept for <B>90 days</B>. After that only the approximate location remains.</li>
            <li>Unique visitors are counted with a code that changes every day, so a visitor can't be followed from one day to the next.</li>
            <li>If your browser sends <B>Do Not Track</B> or <B>Global Privacy Control</B>, your visit is counted without storing your IP address.</li>
          </Ul>
        </> },
        { id: 'use', title: 'How we use it', body: <Ul>
          <li>To run your account, store your work and serve the sites you publish.</li>
          <li>To take payments and show your billing history.</li>
          <li>To send service emails: verification, password reset, receipts, and plan reminders before your plan or add-ons end. We don't send marketing email without your consent.</li>
          <li>To keep the Service safe: rate limits, spam checks, moderation of published content and abuse reports.</li>
          <li>To answer your messages.</li>
        </Ul> },
        { id: 'sharing', title: 'Who we share it with', body: <>
          <p>We <B>never sell</B> your data. We use these providers to run the Service, and they process data only on our instructions:</p>
          <Ul>
            <li><B>Neon</B>: database hosting</li>
            <li><B>Cloudflare</B>: file storage (R2), network, and bot checks (Turnstile)</li>
            <li><B>Cloudinary</B>: image storage and delivery</li>
            <li><B>Google (Gmail)</B>: sending service emails</li>
            <li><B>Razorpay</B>: payments</li>
            <li><B>AI providers you choose</B> (Google Gemini, OpenAI, Groq, OpenRouter): only the prompt and page content you send when you use an AI feature, with your own key</li>
            <li><B>APIs you connect with Secret Proxy</B>: the requests your published site sends through the proxy, with the key you chose. Visitors' cookies and sign-in details are never forwarded.</li>
          </Ul>
          <p>Some providers may process data outside India. We may also disclose data when Indian law requires it, or to protect people from serious harm.</p>
        </> },
        { id: 'public', title: 'What is public', body: <p>Sites you <B>publish</B>, notes you publish and diagrams you share by link can be seen by anyone who has the address. Your username may appear on things you share. Your email, phone and payment details are never shown publicly. Collaborators can see your username but not your email.</p> },
        { id: 'cookies', title: 'Cookies and browser storage', body: <>
          <p>We use only what is needed for the Service to work:</p>
          <Ul>
            <li><code className="rounded bg-secondary px-1">sid</code>: keeps you signed in (HttpOnly; a secure cookie on biswa.io).</li>
            <li><code className="rounded bg-secondary px-1">ap</code>: remembers that you unlocked a password-protected site, for 12 hours.</li>
            <li><code className="rounded bg-secondary px-1">biswa-theme</code> in your browser's local storage: your light or dark choice.</li>
          </Ul>
          <p>Counting visits uses no cookies at all. We use no advertising or cross-site tracking cookies. Cloudflare and Razorpay may set their own strictly necessary cookies for bot checks and payments.</p>
        </> },
        { id: 'retention', title: 'How long we keep it', body: <Ul>
          <li>Account data and your work: while your account is open.</li>
          <li>When a paid plan ends, work above the Free limit is <B>archived</B> rather than deleted. Archived work is kept for up to 90 days, then permanently deleted. The email telling you it was archived gives the exact deletion date.</li>
          <li>Things you delete yourself are removed from the live database straight away. They may remain in encrypted backups for a short time.</li>
          <li>Payment records: as long as tax and accounting law requires (generally 8 years in India).</li>
          <li>Password reset links expire after 30 minutes; email verification links after 24 hours.</li>
          <li>Contact messages: as long as needed to answer you and keep a record of the conversation. Ask us to delete them at any time.</li>
        </Ul> },
        { id: 'security', title: 'Security', body: <p>Connections are encrypted (HTTPS, SSL to the database). Passwords use bcrypt, AI keys are encrypted, and session cookies are HttpOnly. Published sites run on separate subdomains and cannot read your signed-in session. Uploaded profile pictures are checked by their contents and served in a way that can't run scripts. No system is perfectly secure: if a breach affects you, we will tell you and the authorities as the law requires.</p> },
        { id: 'rights', title: 'Your rights and choices', body: <Ul>
          <li><B>See and correct</B> your details in <Link to="/settings" className="text-accent hover:underline">Settings</Link>.</li>
          <li><B>Download</B> everything you've made as a ZIP file from the Billing page or the plan banner.</li>
          <li><B>Delete</B> your account and data: contact us and we will do it within 30 days. We only keep what the law requires us to.</li>
          <li><B>Withdraw consent</B> for optional details by clearing them in Settings.</li>
          <li><B>Complain</B> to us first. If you're not satisfied, you can approach the Data Protection Board of India.</li>
        </Ul> },
        { id: 'children', title: 'Children', body: <p>The Service is not meant for children under 18 without a parent's or guardian's consent. If you believe a child has given us data without consent, contact us and we will delete it.</p> },
        { id: 'changes', title: 'Changes to this policy', body: <p>We will update this page when what we collect or how we use it changes, and email account holders about significant changes before they take effect.</p> },
        { id: 'contact', title: 'Contact and grievance officer', body: <>
          <p>For privacy questions, data requests or complaints{BUSINESS.grievanceOfficer ? `, contact our grievance officer, ${BUSINESS.grievanceOfficer}` : ''}:</p>
          <ContactDetails />
        </> },
      ]}
    />
  );
}
