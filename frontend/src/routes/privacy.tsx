import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { Shield } from "lucide-react";

export const Route = createFileRoute("/privacy")({ component: PrivacyPage });

function PrivacyPage() {
  useEffect(() => { document.title = "Privacy Policy — Biswa Artifacts"; }, []);
  return (
    <div className="min-h-screen pt-28 pb-24">
      <div className="mx-auto max-w-3xl px-6">
        <div className="mb-8 flex items-center gap-2">
          <Shield size={24} className="text-accent" />
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Privacy Policy</h1>
        </div>
        <p className="mb-8 text-sm text-muted-foreground">Last updated: October 2026</p>
        <div className="prose prose-sm dark:prose-invert max-w-none space-y-6 text-muted-foreground">
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">1. Information We Collect</h2>
            <p className="mt-2">We collect information you provide when you create an account: your username, email address, full name, and password (stored as a bcrypt hash). We also store artifacts, diagrams, files, and images you upload to the platform.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">2. How We Use Your Information</h2>
            <p className="mt-2">Your information is used to provide the service — authentication, file storage, subdomain publishing, and subscription management. We send transactional emails (email verification, password reset). We do not sell or rent your data to third parties.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">3. Data Storage & Security</h2>
            <p className="mt-2">Your data is stored in PostgreSQL (Neon) with SSL-encrypted connections. Files are stored in Cloudflare R2. Images use Cloudinary. API keys for BYOK AI are encrypted with AES-256-GCM. Passwords are hashed with bcrypt. Reporter IP addresses are hashed (never stored raw). JWT tokens are in HttpOnly cookies.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">4. Payment Information</h2>
            <p className="mt-2">Payment processing is handled by Razorpay. We do not store your card details, CVV, or net banking credentials. Razorpay's PCI-DSS compliant infrastructure processes all payment data securely. We only store your subscription status and plan details.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">5. Cookies</h2>
            <p className="mt-2">We use HttpOnly cookies for authentication (the <code className="rounded bg-secondary px-1">sid</code> cookie) and password-protected artifact access (the <code className="rounded bg-secondary px-1">ap</code> cookie). We do not use third-party tracking cookies.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">6. Data Retention</h2>
            <p className="mt-2">Your data is retained while your account is active. Deleted artifacts, diagrams, and files are permanently removed. You may delete your account at any time by contacting support. Password reset tokens expire after 30 minutes; email verification tokens after 24 hours.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">7. Your Rights</h2>
            <p className="mt-2">You may access, correct, or delete your personal data through your account settings. You may export your artifacts and diagrams at any time using the export features. To exercise data deletion rights, contact us at hello@biswa.io.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">8. Third-Party Services</h2>
            <p className="mt-2">We use: Neon (database), Cloudflare R2 (file storage), Cloudinary (image CDN), Gmail (email), Razorpay (payments), and optionally Google Gemini / OpenAI / Groq (AI code generation with your own API keys). Each operates under their own privacy policy.</p>
          </section>
          <section>
            <h2 className="font-display text-xl font-semibold text-foreground">9. Contact</h2>
            <p className="mt-2">For privacy concerns, contact: hello@biswa.io</p>
          </section>
        </div>
      </div>
    </div>
  );
}
