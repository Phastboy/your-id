function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

function layout(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<style>
:root{--bg:#f6f1e8;--card:#fffdf8;--ink:#1f2933;--muted:#52606d;--line:#d9cfc0;--accent:#0f766e;--danger:#b42318}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:linear-gradient(180deg,#fbf8f2,var(--bg));color:var(--ink);font:16px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif}
main{width:min(100%,480px);background:var(--card);border:1px solid var(--line);border-radius:20px;box-shadow:0 16px 40px rgba(31,41,51,.06);padding:32px}
h1{font-size:2rem;line-height:1.1;margin:0 0 8px}.copy{color:var(--muted);margin:0 0 24px}
.btn{display:inline-flex;justify-content:center;align-items:center;width:100%;min-height:48px;border-radius:12px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;border:1px solid var(--line);background:#fff;color:var(--ink)}
.btn:hover{background:#f8fafc}.btn-primary{background:var(--accent);color:#fff;border-color:var(--accent)}
.btn-primary:disabled{opacity:.6;cursor:wait}
.divider{display:flex;align-items:center;gap:12px;color:var(--muted);margin:20px 0;font-size:.875rem}.divider::before,.divider::after{content:'';flex:1;height:1px;background:var(--line)}
label{display:block;font-weight:600;margin-bottom:6px}input[type=email]{width:100%;min-height:48px;padding:0 14px;border-radius:12px;border:1px solid var(--line);background:#fff;font:inherit}
input[type=email]:focus{outline:3px solid rgba(15,118,110,.18);border-color:var(--accent)}
.status{min-height:1.5rem;margin-top:12px;font-size:.9375rem;color:var(--muted)}.status.error{color:var(--danger)}.status.ok{color:var(--accent)}
.note{margin-top:20px;color:var(--muted);font-size:.875rem}a{color:var(--accent)}
</style></head><body><main>${body}</main></body></html>`
}

export function loginPage(uid: string, brandName: string, googleEnabled: boolean, error?: string, email?: string) {
  const google = googleEnabled ? `<a class="btn" href="/interaction/${encodeURIComponent(uid)}/google">Continue with Google</a><div class="divider"><span>or</span></div>` : ''
  return layout(`Sign in to ${brandName}`, `
    <h1>Sign in to ${esc(brandName)}</h1>
    <p class="copy">Use your email or continue with Google.</p>
    ${google}
    <form method="post" action="/interaction/${encodeURIComponent(uid)}/email">
      <label for="email">Email</label>
      <input id="email" name="email" type="email" autocomplete="email" inputmode="email" required placeholder="you@example.com" value="${esc(email ?? '')}">
      <button class="btn btn-primary" style="margin-top:16px" type="submit">Send sign-in link</button>
      ${error ? `<div class="status error">${esc(error)}</div>` : `<div class="status"></div>`}
    </form>
    <p class="note">No password required. We’ll email you a secure sign-in link.</p>`)
}

export function checkEmailPage(email: string) {
  return layout('Check your email', `
    <h1>Check your email</h1>
    <p class="copy">If sign-in can be completed for <strong>${esc(email)}</strong>, we sent a secure sign-in link.</p>
    <p class="note">The link expires in 15 minutes and can be used only once.</p>`)
}

export function confirmEmailPage(token: string, uid: string) {
  return layout('Confirm sign-in', `
    <h1>Confirm sign-in</h1>
    <p class="copy">Confirm to complete your passwordless email sign-in.</p>
    <form method="post" action="/interaction/${encodeURIComponent(uid)}/email/confirm">
      <input type="hidden" name="token" value="${esc(token)}">
      <button class="btn btn-primary" type="submit">Confirm and sign in</button>
    </form>`)
}

export function expiredLinkPage() {
  return layout('Sign-in link expired', `
    <h1>This sign-in link is expired or already used</h1>
    <p class="copy">Return to your app and start sign-in again.</p>`)
}

export function errorPage(title: string, message: string) {
  return layout(title, `<h1>${esc(title)}</h1><p class="copy">${esc(message)}</p>`)
}
