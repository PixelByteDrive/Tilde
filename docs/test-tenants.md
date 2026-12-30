# Test tenants for Microsoft 365 and Google Workspace

For checking the integrations in the [plan](plans/filtering-and-directory.md) against the real
services. The integrations are not built yet.

These steps have not been run by us, and both admin consoles move things around. Check prices and
trial terms on the sign-up page.

## What it costs

| | Microsoft | Google |
| --- | --- | --- |
| What you need | Microsoft 365 Business Basic. It brings an Entra tenant with it | Google Workspace. A free Cloud project alone has no mailboxes |
| Free trial | One month | 14 days, up to 10 users |
| Payment card | Expect to give one | Yes |
| Own domain | Not needed: `yourname.onmicrosoft.com` receives mail | Needed, verified within the trial |

Start each trial only when you are ready to test it, and put the cancellation date in your calendar.
Use test accounts only, never real customer mail.

Microsoft also has a free
[developer sandbox](https://learn.microsoft.com/en-us/office/developer-program/microsoft-365-developer-program),
but only some members qualify, such as partner programs. Check your eligibility before paying.

**Keep secrets out of chats, issues and Git.** Put client secrets in a password manager.

## Free, for single sign-on and roles only

Mailboxes need the subscriptions above. Sign-in and role mapping do not.

- **Microsoft:** an **Entra ID Free** tenant allows app registrations, app roles assigned to users, and
  directory roles. If you have no tenant, an
  [Azure free account](https://azure.microsoft.com/free) makes one. Expect to give a card to prove who
  you are. See Microsoft's
  [test environment guide](https://learn.microsoft.com/en-us/entra/identity-platform/test-setup-environment).
  Then follow [App registration](#2-app-registration) (steps 1 to 3) and [Roles](#4-roles-for-later).
- **Google:** **Cloud Identity Free** should give an organization with users and admin roles, without
  Gmail. It needs a domain you control.

## Microsoft

### 1. Tenant and mailboxes

1. Sign up for a Microsoft 365 Business Basic trial and pick your `onmicrosoft.com` name. The account
   you make is the Global Administrator.
2. In the [Exchange admin center](https://admin.exchange.microsoft.com), under **Recipients →
   Mailboxes**, add two **shared mailboxes**: `support` and `private`. Tilde gets the first. The
   second proves that it cannot read anything else. Shared mailboxes need no licence.

### 2. App registration

In the [Entra admin center](https://entra.microsoft.com):

1. **App registrations → New registration**. Name it `Tilde test`, for this organization only.
2. Note the **Application (client) ID** and **Directory (tenant) ID**.
3. **Certificates & secrets → New client secret**. Copy its value now; it is shown once.
4. **Do not add `Mail.ReadWrite` or `Mail.Send` under API permissions.** Permissions granted there
   cover every mailbox, and are added to the limited ones below.
5. Under **Enterprise applications → Tilde test**, note the **Object ID**. It differs from the one
   under App registrations, and the next step needs this one.

### 3. Limit the app to the support mailbox

In PowerShell 7, which runs on Windows, macOS and Linux:

```powershell
Install-Module ExchangeOnlineManagement -Scope CurrentUser
Connect-ExchangeOnline -UserPrincipalName admin@yourname.onmicrosoft.com

New-ServicePrincipal -AppId <client id> -ObjectId <enterprise object id> -DisplayName "Tilde test"
Set-Mailbox support@yourname.onmicrosoft.com -CustomAttribute1 Tilde
New-ManagementScope -Name "Tilde mailboxes" -RecipientRestrictionFilter "CustomAttribute1 -eq 'Tilde'"
New-ManagementRoleAssignment -App <client id> -Role "Application Mail.ReadWrite" -CustomResourceScope "Tilde mailboxes"
New-ManagementRoleAssignment -App <client id> -Role "Application Mail.Send" -CustomResourceScope "Tilde mailboxes"
```

A new tenant may first ask you to run `Enable-OrganizationCustomization`, and can take a while to
allow the rest.

Check it. `InScope` must be `True` for the first and `False` for the second:

```powershell
Test-ServicePrincipalAuthorization -Identity "Tilde test" -Resource support@yourname.onmicrosoft.com
Test-ServicePrincipalAuthorization -Identity "Tilde test" -Resource private@yourname.onmicrosoft.com
```

The real permissions can take up to two hours to follow. See Microsoft's
[application RBAC guide](https://learn.microsoft.com/Exchange/permissions-exo/application-rbac).

### 4. Roles, for later

- In the app registration, **App roles → Create app role**, for users: `Tilde Agent`.
- Add a licensed or unlicensed test user, and assign them that role under **Enterprise applications →
  Tilde test → Users and groups**.
- Give a second test user a directory role, such as Helpdesk Administrator, and leave a third with
  none. The third must be refused.

## Google

### 1. Workspace and mailbox

1. Sign up for a Google Workspace trial with a domain you control. If that domain already receives
   mail, use a subdomain such as `test.example.org`.
2. Verify the domain with the DNS record Google shows, and add its MX record.
3. In the [Admin console](https://admin.google.com), add a user `support`. It has to be a user, not a
   group.

### 2. Cloud project

In the [Cloud console](https://console.cloud.google.com), signed in as the Workspace admin:

1. Make a project `tilde-test`, under your organization.
2. **APIs & Services → Library**: enable the **Gmail API** and the **Admin SDK API**.
3. **Google Auth Platform → Audience**: **Internal**.
4. **Data Access → Add or remove scopes**:
   - `openid`, `email`, `profile`
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/admin.directory.rolemanagement.readonly`
   - `https://www.googleapis.com/auth/admin.directory.user.readonly`
5. **Clients → Create client → Web application**. Keep the client ID and secret. Redirect addresses
   can be added once Tilde has them.

If signing in is later refused by policy, trust the client in the Admin console under **Security →
API controls**.

### 3. Roles, for later

In the Admin console, **Account → Admin roles → Create new role**: `Tilde support`, with one small
privilege such as reading users. Assign it to a test user, and leave another user with no role.
