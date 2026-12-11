import { Suspense } from "react";
import { ArrowRight, Check, Clock3, ShieldCheck, Users } from "lucide-react";
import { SignInButton, SignUpButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";

export function AuthLanding() {
  return (
    <main className="landing-page">
      <header className="landing-header">
        <a
          className="brand-lockup"
          href="/"
          aria-label="Freelancer Timer KH home"
        >
          <span className="brand-mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand-name">Freelancer Timer KH</span>
        </a>
        <nav className="landing-nav" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#built-for-freelancers">For freelancers</a>
        </nav>
        <div className="landing-auth">
          <Suspense fallback={null}>
            <SignInButton mode="modal" forceRedirectUrl="/dashboard">
              <Button variant="ghost">Log in</Button>
            </SignInButton>
            <SignUpButton mode="modal" forceRedirectUrl="/dashboard">
              <Button>
                Register <ArrowRight data-icon="inline-end" />
              </Button>
            </SignUpButton>
          </Suspense>
        </div>
      </header>

      <section className="landing-hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" /> Made for independent work
          </p>
          <h1>
            Make every workday <span>count.</span>
          </h1>
          <p className="hero-description">
            Track hours across your freelance projects, keep your day in focus,
            and know exactly where your time goes — without the busywork.
          </p>
          <div className="hero-actions">
            <Suspense fallback={null}>
              <SignUpButton mode="modal" forceRedirectUrl="/dashboard">
                <Button size="lg">
                  Start tracking for free <ArrowRight data-icon="inline-end" />
                </Button>
              </SignUpButton>
              <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                <Button variant="outline" size="lg">
                  Log in
                </Button>
              </SignInButton>
            </Suspense>
          </div>
          <div className="hero-note">
            <ShieldCheck size={16} strokeWidth={1.8} />
            <span>Private by design. Your team&apos;s data stays yours.</span>
          </div>
        </div>

        <div
          className="hero-art"
          aria-label="Illustration of a focused team workday"
        >
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="workday-card">
            <div className="workday-head">
              <span className="tiny-mark">
                <span />
              </span>
              <span>Today&apos;s time</span>
              <span className="live-indicator">LIVE</span>
            </div>
            <div className="workday-title">A focused day, accounted for.</div>
            <div className="workday-line">
              <span className="line-dot" />
              <span className="line-label">Brand identity</span>
              <span className="line-rule" />
              <Check size={16} />
            </div>
            <div className="workday-line active-line">
              <span className="line-dot" />
              <span className="line-label">Website redesign</span>
              <span className="line-rule" />
              <Clock3 size={16} />
            </div>
            <div className="workday-line">
              <span className="line-dot" />
              <span className="line-label">Client handoff</span>
              <span className="line-rule" />
              <span className="line-future" />
            </div>
            <div className="workday-footer">
              <div className="avatar-stack">
                <span>4</span>
                <span>h</span>
                <span>+</span>
              </div>
              <span>Across 2 client projects</span>
            </div>
          </div>
          <div className="floating-note">
            <span className="note-icon">
              <Users size={17} />
            </span>
            <span>
              <strong>Your work, clearly tracked</strong>
              <small>Time you can confidently invoice</small>
            </span>
          </div>
        </div>
      </section>

      <section className="landing-features" id="how-it-works">
        <article>
          <span className="feature-index">01</span>
          <h2>Every hour, accounted for</h2>
          <p>
            Log time against client projects and tasks, so you can see where
            your workday goes.
          </p>
        </article>
        <article>
          <span className="feature-index">02</span>
          <h2>Know what to invoice</h2>
          <p>
            Keep a clear record of focused work and billable hours across your
            freelance projects.
          </p>
        </article>
        <article id="built-for-freelancers">
          <span className="feature-index">03</span>
          <h2>Close the day with clarity</h2>
          <p>
            Review your progress and finish work knowing your time is captured.
          </p>
        </article>
      </section>
      <footer className="landing-footer">
        <span className="brand-name">Freelancer Timer KH</span>
        <span>Time tracking for freelancers.</span>
      </footer>
    </main>
  );
}
