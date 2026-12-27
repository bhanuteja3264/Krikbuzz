# Krikbuzz Live development sign-in setup

These settings connect the local Fastify API to the Mumbai development user pool. If the pool and Google provider already exist, review the app client settings in step 2 and continue to step 4.

## 1. Create the app in Amazon Cognito

Open [Cognito in Mumbai](https://ap-south-1.console.aws.amazon.com/cognito/v2/idp/user-pools?region=ap-south-1). Check the region before creating a user pool. If you already created one for Krikbuzz, check the existing settings first.

| Console field | Development value |
| --- | --- |
| Application type | **Traditional web application**. The Fastify backend will handle the code exchange and keep the client secret. |
| Name your application | `krikbuzz-live-dev` |
| Options for sign-in identifiers | **Email** only |
| Self-registration, if shown | Enable it so fans can sign up |
| Required attributes for sign-up | Email is required automatically. Leave additional attributes empty. Krikbuzz collects the display name separately. |
| Add a return URL | `http://localhost:3000/api/auth/callback` |

Check the sign-in identifiers and required attributes carefully. AWS limits changes to these options after creation. Choose **Create your application** and then **Go to overview**. See the [AWS creation guide](https://docs.aws.amazon.com/cognito/latest/developerguide/getting-started-user-pools-application.html).

## 2. Record the development settings

Use [the environment template](../.env.example) as a reference. Keep secrets in a private local environment or secret store. The project directory is under OneDrive, so Git ignore rules alone cannot prevent cloud sync.

| Setting | Where to find it |
| --- | --- |
| `COGNITO_USER_POOL_ID` | User pool overview. It starts with `ap-south-1_`. |
| `COGNITO_CLIENT_ID` | Applications → App clients → krikbuzz-live-dev. Use the Cognito app client ID. |
| `COGNITO_CLIENT_SECRET` | The confidential app client's secret. Keep it on the server. |
| `COGNITO_DOMAIN` | Branding → Domain. Use the full HTTPS managed login origin without a trailing slash. If absent, create an available Cognito domain prefix. |

Open **App clients → krikbuzz-live-dev → Edit → Authentication flows**. The development client supports **Choice-based sign-in** (`ALLOW_USER_AUTH`). Krikbuzz defaults to `USER_AUTH` with `PASSWORD` as the preferred challenge. Leave `COGNITO_PASSWORD_FLOW` unset for this client. If a different client uses only `ALLOW_USER_PASSWORD_AUTH` for password sign-in, set `COGNITO_PASSWORD_FLOW=USER_PASSWORD_AUTH` in the server environment and restart the API. See [AWS password flows](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-authentication-flow-methods.html).

The API computes the client secret hash. Allow the client to read `email`, `email_verified` and `name` and write `email` and `name`. Enable token revocation for logout. Under **Login pages**, check the callback above, use the **Authorization code grant**, and allow `openid`, `email` and `profile`. Use `http://localhost:5173/` for local sign-out. Use separate HTTPS URLs for production. See [AWS app client settings](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-client-apps.html).

## 3. Connect Google once the Cognito domain exists

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) in your development project. Complete branding, support email and audience settings. Choose External for a public fan app. Request only basic OpenID, email and profile scopes.
2. Under **Clients**, create a **Web application**. Use your Cognito domain as the authorized JavaScript origin. Under authorized redirect URIs, append `/oauth2/idpresponse` to that domain. For example, replace `<prefix>` in `https://<prefix>.auth.ap-south-1.amazoncognito.com/oauth2/idpresponse` with your assigned prefix.
3. In Cognito, open **Social and external providers → Add identity provider → Google**. Enter the Google client ID and secret directly there. Set scopes to `profile email openid`. Map `email` and `email_verified` to the corresponding Cognito attributes.
4. Enable Google for the app client under **Login pages** and keep the Cognito user pool available for email sign-in. Follow the [AWS Google integration guide](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-social-idp-google.html) for the full console steps.

Google sends users to Cognito at `/oauth2/idpresponse`. Cognito then sends them to Fastify at `/api/auth/callback`. A connection error at localhost is expected until the API is running.

## 4. Verify during implementation

With Node.js 24 installed, run `node scripts/check-cognito.mjs` from the project root. It reads the public settings from the local `.env` file. It checks the pool, callback, OAuth scopes and Google redirect without sending credentials or following redirects. A failed check returns a nonzero exit code. For a session-free request, `login_required` is the [expected Cognito response](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html). An `invalid_scope` error means the app client needs its allowed scopes reviewed under **Login pages**.

This check cannot validate the client secret, password flow, Google consent, token exchange or database connection.

If the API reports `PASSWORD_FLOW_DISABLED`, check the client setting in step 2. The pre-signup trigger applies to new registrations. Existing users can sign in after confirming their signup code. The first successful sign-in creates the local profile.

## 5. Enable immediate signup for the competition contract

The API signs the fan in as soon as Cognito confirms signup. Without automatic confirmation, an unconfirmed signup returns `403 CONFIRM_EMAIL` and the UI offers code entry. That fallback cannot satisfy the immediate-token requirement.

1. Open [AWS Lambda in Mumbai](https://ap-south-1.console.aws.amazon.com/lambda/home?region=ap-south-1#/functions). Create a function named `krikbuzz-pre-signup-dev` using a supported Node.js runtime and a basic Lambda execution role.
2. On the **Code** tab choose **Upload from → .zip file** and upload `krikbuzz-pre-signup-dev.zip` from the project root. Save the upload and check that the handler setting is `index.handler`. The archive contains only [index.mjs](../infra/cognito/pre-signup/index.mjs) at its root. To rebuild it in PowerShell, run `Compress-Archive -LiteralPath .\infra\cognito\pre-signup\index.mjs -DestinationPath .\krikbuzz-pre-signup-dev.zip -Force` from the project root.
3. Under **Configuration → Environment variables**, add `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` from the development app. These are the two IDs only. The function needs no secret or database connection.
4. In [Cognito](https://ap-south-1.console.aws.amazon.com/cognito/v2/idp/user-pools?region=ap-south-1), open the development pool. Select **Extensions → Lambda triggers → Add a Lambda trigger**. Select **Pre sign-up**, assign the function and save. If a trigger already exists, review it before replacing anything. Follow [AWS trigger setup](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-working-with-lambda-triggers.html) for invocation permissions.
5. Leave email verification enabled. The [pre sign-up trigger](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-pre-sign-up.html) confirms native signup for this client only. Email recovery still requires proof of ownership.

## 6. Test with your own account

1. [Start both servers](../README.md#run-the-accounts-feature). Open [the local app](http://localhost:5173/). Create a fresh account using an address you control. The profile should appear immediately with the fan role.
2. In pgAdmin open **krikbuzz → Schemas → public → Tables → users → View/Edit Data → All Rows**. Check for one new profile. Passwords stay with Cognito.
3. Select **Verify email for account recovery** and enter the email code. Change the public name to the alias, reload, then sign out and sign back in. The alias should persist. Try the password reset flow with the verified address.
4. Test Google with a separate account. Check that the browser returns to the profile page. Existing Google and password profiles remain separate even if their email text matches. Reserve a different Google identity for step 7.
5. Open the signed-in profile in two tabs in the same browser window. Sign out in one tab and refresh both tabs. Both should show **Welcome back**. This checks that the browser can no longer restore the session. Automated tests check cookie expiry and the SDK's `RevokeTokenCommand` with a simulated response. Verifying that Cognito rejects a revoked refresh token is a separate integration check.

## 7. Link Google to a verified password account

Normal Google sign-in works independently. Linking lets a fan use Google to open an existing Krikbuzz profile with its original alias, role and history. This feature is disabled unless the API has a `GOOGLE_LINK_CLIENT_ID`. The optional local launcher below obtains that public ID from Cognito.

1. In [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients), open the existing Web application from step 3. Under **Authorized JavaScript origins**, keep existing entries and add `http://localhost` and `http://localhost:5173`. Save without changing the Cognito redirect URI. See [Google web client setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
2. Give the API's AWS role permission for [AdminLinkProviderForUser](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminLinkProviderForUser.html) on this single development pool. Replace the resource placeholder in the example below with the **user pool ARN** from Cognito. The pre-signup Lambda role needs no changes. Use temporary credentials through an AWS SDK profile in development or an attached workload role in AWS. Keep AWS keys out of the repository and the browser.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "cognito-idp:AdminLinkProviderForUser",
    "Resource": "<development-user-pool-arn>"
  }]
}
```

3. For local development, follow [Windows sign-in](#windows-sign-in-for-local-linking) below. For deployment, set `GOOGLE_LINK_CLIENT_ID` in the server environment to the **Google Web application client ID** ending in `.apps.googleusercontent.com` and use the scoped workload role. No Google secret is needed in the API.
4. Use a verified password profile with a Google address that has never been used for Google sign-in to this pool. In the profile choose **Link Google**, check the consent box and re-enter the Krikbuzz password. Choose the same verified address in Google within five minutes. A mismatched address is refused because Cognito maps Google email to the recovery address.
5. Sign out and choose **Continue with Google**. Confirm that the original profile ID and alias are unchanged and that a second Krikbuzz profile was not created. An existing standalone Google profile is a conflict. The application never deletes or merges it. See [Cognito identity linking](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-identity-federation-consolidate-users.html).

### Windows sign-in for local linking

Install [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) version 2.32.0 or newer. Open a fresh PowerShell window. Skip access-key creation.

#### AWS Projects

[AWS project accounts](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html) use the project owner's or team member's browser sign-in. IAM users in these accounts cannot have console passwords. The development IAM user can remain unused.

1. Run `aws login --profile krikbuzz-project --region ap-south-1`. Choose the existing project that owns the Mumbai Cognito pool. This source profile can have administrator access. Keep it separate from the API profile.
2. Check the identity with `aws sts get-caller-identity --profile krikbuzz-project --region ap-south-1`. Have the project administrator configure a role named `KrikbuzzLinkingDev` that trusts the verified development principal for `sts:AssumeRole`. Grant it only the pool-scoped `KrikbuzzGoogleAccountLinking` policy. Check the effective permissions before use. An IAM policy attached to an IAM user does not transfer to a role.
3. Configure the [AWS role profile](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-role.html) using the role ARN copied from IAM. Use a fresh profile or verify an existing one before editing it.

```powershell
aws configure set role_arn "<KrikbuzzLinkingDev role ARN>" --profile krikbuzz-dev
aws configure set source_profile krikbuzz-project --profile krikbuzz-dev
aws configure set region ap-south-1 --profile krikbuzz-dev
aws sts get-caller-identity --profile krikbuzz-dev
```

The last command should show an assumed role named `KrikbuzzLinkingDev` in the same account as the pool. After testing, stop the linked API and run `aws logout --profile krikbuzz-project`.

#### Existing standalone accounts with IAM user console access

For a dedicated IAM login named `krikbuzz-dev` with MFA, the pool-scoped policy and [SignInLocalDevelopmentAccess](https://docs.aws.amazon.com/aws-managed-policy/latest/reference/SignInLocalDevelopmentAccess.html), use `aws login --profile krikbuzz-dev --region ap-south-1`. Select only the dedicated IAM user. After testing run `aws logout --profile krikbuzz-dev`. See [AWS browser sign-in](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html).

#### Start the linked API

Stop any API already using port 3000. Run `npm.cmd run api:linked` from the project directory. The launcher checks the configured profile and active AWS identity, reads the public Google client ID from Cognito and starts the API. It cannot confirm the role's policy grant from its name. Refresh the web app and follow steps 4 and 5 above. The normal `npm.cmd run api` command still works without CLI sign-in when the optional client ID is unset.

## API notes

- `POST /api/auth/signup` accepts `{email,password,name}`. `POST /api/auth/login` accepts `{email,password}`. Success returns `{token,user}`. Use `Authorization: Bearer <token>` for `GET /api/auth/me` or `PATCH /api/auth/me` with `name` or `identityPreference` (`name` or `alias`).
- `GET /api/auth/google` starts the code flow. The callback uses a signed short-lived cookie, state, PKCE and nonce. The web app obtains an access token through `POST /api/auth/refresh`. Refresh and logout require the configured web origin and the HttpOnly session cookie.
- Linking uses bearer-authenticated POST requests under `/api/auth/link/google`. The `/start` endpoint takes a password and explicit consent. The `/finish` endpoint accepts the Google ID token. The server validates its signature, issuer, audience, freshness, verified address and one-time nonce. `/cancel` discards pending proof. Keep linking on one API process until the pending challenges are moved to shared storage with an atomic consume operation.
- `PATCH /api/admin/users/:id/moderation` accepts `{"enabled":true}` or `{"enabled":false}`. Only an active admin can make this change. The permission update and audit record commit in one transaction. Signup always creates fans. Initial admin provisioning is a separate trusted operation.
- Throttling is local to one API process. Before adding replicas, move the counters to shared storage and configure trusted proxy addresses. Only the development servers run over loopback HTTP.
