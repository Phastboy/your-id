function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export type SignInView = { brandName: string; appName?: string; restartUrl?: string }

function layout(title: string, view: SignInView, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · ${esc(view.brandName)}</title><link rel="stylesheet" href="/assets/auth.css">
</head><body><main aria-labelledby="sign-in-title"><p class="brand">${esc(view.brandName)}</p>${body}</main></body></html>`
}

function restart(view: SignInView) {
  return view.restartUrl && view.appName
    ? `<a class="btn recovery" href="${esc(view.restartUrl)}">Back to ${esc(view.appName)}</a>` : ''
}

export function loginPage(uid: string, view: SignInView, googleEnabled: boolean, error?: string, email?: string) {
  const method = googleEnabled ? `<div class="method">
    <a class="btn" href="/interaction/${encodeURIComponent(uid)}/google">Continue with Google</a>
    <p class="divider">or use email</p></div>` : ''
  const title = view.appName ? 'Continue to ' + view.appName : 'Sign in'
  const copy = view.appName
    ? `Sign in with ${view.brandName} to return to ${view.appName}.`
    : 'Sign in with a link sent to your email' + (googleEnabled ? ' or continue with Google.' : '.')
  return layout(title, view, `
    <h1 id="sign-in-title">${esc(title)}</h1>
    <p class="copy">${esc(copy)}</p>
    ${method}
    <form method="post" action="/interaction/${encodeURIComponent(uid)}/email">
      <div class="field"><label for="email">Email address</label>
      <input id="email" name="email" type="email" autocomplete="username" inputmode="email" spellcheck="false" required placeholder="you@example.com"
        aria-describedby="email-note${error ? ' email-error' : ''}"${error ? ' aria-invalid="true" autofocus' : ''} value="${esc(email ?? '')}">
      ${error ? `<p class="status" id="email-error" role="alert">${esc(error)}</p>` : ''}</div>
      <button class="btn btn-primary" type="submit">Send sign-in link</button>
    </form>
    <p class="note" id="email-note">No password required. We’ll email you a secure sign-in link.</p>`)
}

export function checkEmailPage(email: string, view: SignInView) {
  return layout('Check your email', view, `
    <h1 id="sign-in-title">Check your email</h1>
    <p class="copy">If sign-in can be completed for <strong>${esc(email)}</strong>, you’ll receive a secure link.</p>
    <p class="note">Open it in this browser within 15 minutes.${view.appName ? ` You’ll then return to ${esc(view.appName)}.` : ''}</p>`)
}

export function confirmEmailPage(token: string, uid: string, view: SignInView, recovery?: string) {
  return layout('Confirm sign-in', view, `
    <h1 id="sign-in-title">Confirm sign-in</h1>
    <p class="copy">${view.appName ? `You’ll return to ${esc(view.appName)} after signing in.` : 'Confirm to complete your sign-in.'}</p>
    <form method="post" action="/interaction/${encodeURIComponent(uid)}/email/confirm">
      <input type="hidden" name="token" value="${esc(token)}">
      ${recovery ? `<input type="hidden" name="context" value="${esc(recovery)}">` : ''}
      <button class="btn btn-primary" type="submit">Confirm and sign in</button>
    </form>`)
}

export function expiredLinkPage(view: SignInView) {
  return errorPage('Sign-in link expired', 'This link has expired or already been used. Return to your app and request a new one.', view)
}

export function errorPage(title: string, message: string, view: SignInView) {
  return layout(title, view, `<h1 id="sign-in-title">${esc(title)}</h1><p class="copy">${esc(message)}</p>${restart(view)}`)
}
