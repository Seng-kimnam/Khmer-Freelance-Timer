import { auth, currentUser } from "@clerk/nextjs/server";
import { SignInButton, SignUpButton } from "@clerk/nextjs";
import { InviteAccept } from "@/components/invite-accept";
import { Button } from "@/components/ui/button";

export default async function JoinPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="setup-page">
        <div className="setup-card">
          <a className="brand-lockup" href="/">
            <span className="brand-mark">
              <span />
            </span>
            <span className="brand-name">Freelancer Timer KH</span>
          </a>
          <span className="setup-icon">
            <span className="brand-mark">
              <span />
            </span>
          </span>
          <p className="eyebrow">A place on the team</p>
          <h1>Sign in to join.</h1>
          <p className="setup-intro">
            Create or sign in to the account that received this invite. The link
            will remain here after you authenticate.
          </p>
          <div className="setup-auth-actions">
            <SignInButton mode="modal" forceRedirectUrl={`/join/${token}`}>
              <Button className="form-submit">Sign in</Button>
            </SignInButton>
            <SignUpButton mode="modal" forceRedirectUrl={`/join/${token}`}>
              <Button variant="outline" className="form-submit">
                Create account
              </Button>
            </SignUpButton>
          </div>
        </div>
      </main>
    );
  }
  const user = await currentUser();
  const email =
    user?.primaryEmailAddress?.emailAddress ??
    user?.emailAddresses[0]?.emailAddress ??
    "your account email";
  return <InviteAccept token={token} email={email} />;
}
