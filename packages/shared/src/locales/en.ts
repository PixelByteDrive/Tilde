/** “one”, “two” and “three”. */
const listed = (items: string[]) => new Intl.ListFormat('en').format(items);

/**
 * Every English string Tilde shows to a person. Server logs, errors that only a bug can
 * cause, and the shell scripts in deploy/ are not here.
 */
export const strings = {
  appName: 'Tilde',
  apiTitle: 'Tilde API',

  common: {
    apply: 'Apply',
    cancel: 'Cancel',
    close: 'Close',
    email: 'Email',
    loading: 'Loading',
    name: 'Name',
    password: 'Password',
    save: 'Save',
    send: 'Send',
  },

  copy: {
    link: 'Copy link',
    text: 'Copy text',
    name: 'Copy name',
    email: 'Copy email address',
    copied: 'Copied',
    failed: 'Could not copy',
  },

  roles: { admin: 'Admin', agent: 'Agent' },

  status: { open: 'Open', snoozed: 'Snoozed', closed: 'Resolved', spam: 'Spam', trash: 'Trash' },

  stage: { new: 'New ticket', replied: 'Response', waiting: 'Follow up' },

  time: {
    minutes: (n: number) => `${n}m`,
    hours: (n: number) => `${n}h`,
    days: (n: number) => `${n}d`,
  },

  snooze: { threeHours: '3 hours', tomorrow: 'Tomorrow', nextWeek: 'Next week' },

  api: { requestFailed: (status: number) => `Request failed (${status})` },

  login: {
    intro: 'Sign in to your support inbox.',
    signIn: 'Sign in',
    reset: 'Reset password',
    resetIntro: 'Enter your email and we will send you a link to choose a new password.',
    sendLink: 'Send link',
    linkSent: 'If that address has an account, a link is on its way. It works for 24 hours.',
    backToSignIn: 'Back to sign in',
    choose: 'Choose a password',
    chooseIntro: 'At least 12 characters.',
    newPassword: 'New password',
    repeatPassword: 'Repeat it',
    mismatch: 'The two passwords are not the same',
    setPassword: 'Set password',
    passwordSet: 'Password set. Sign in with it.',
    unreachable: 'Cannot reach Tilde',
    retrying: 'Trying again every few seconds.',
  },

  sidebar: {
    back: 'Back',
    forward: 'Forward',
    closeDrawer: 'Close drawer',
    openDrawer: 'Open drawer',
    settings: 'Settings',
    shortcuts: 'Keyboard shortcuts',
    shortcutsHint: 'Keyboard shortcuts (?)',
    signOut: 'Sign out',
    signOutFailed: 'Could not sign out',
    resize: 'Resize ticket list',
    // The three below are only read by screen readers.
    title: 'Sidebar',
    mobileDescription: 'Displays the mobile sidebar.',
    toggle: 'Toggle Sidebar',
  },

  scroller: { toEnd: 'Scroll to end', toStart: 'Scroll to start' },

  drawer: {
    /** What the built-in views are called here. The API keeps its own names, which key these. */
    views: {
      Unclaimed: 'Unclaimed',
      Mine: 'My tickets',
      Teammates: 'Other tickets',
      Snoozed: 'Snoozed',
      Closed: 'Resolved',
    },
    search: 'Search',
    searchTickets: 'Search tickets',
    compose: 'Compose',
    results: 'Results',
    unread: 'Unread',
    unclaimed: 'Unclaimed',
    empty: 'Nothing here.',
    loadMore: 'Load more',
  },

  filters: {
    filter: 'Filter',
    status: 'Status',
    assignedTo: 'Assigned to',
    anyone: 'Anyone',
    me: 'Me',
    nobody: 'Nobody',
    tags: 'Tags',
    clear: 'Clear filters',
  },

  inbox: {
    noTicket: 'No ticket open',
    pickBefore: 'Pick one from the list, or press',
    pickAfter: '.',
  },

  shortcuts: {
    nextPrevious: 'Next / previous ticket',
    write: 'Write a reply / a note',
    send: 'Send',
    ctrlOr: 'Ctrl or',
    command: 'Command',
    plusEnter: '+ Enter',
    claim: 'Claim',
    assign: 'Assign',
    snooze: 'Snooze',
    resolve: 'Resolve or reopen',
    search: 'Search',
    leave: 'Leave a text box or menu',
  },

  ticket: {
    label: 'Ticket',
    messages: 'Messages',
    cannotOpen: 'Cannot open this ticket',
    snoozedUntil: (when: string) => `snoozed until ${when}`,
    checkThreading: 'check the threading',
    markChecked: 'Mark as checked',
    claim: 'Claim',
    assign: 'Assign',
    unassignEveryone: 'Unassign everyone',
    snooze: 'Snooze',
    resolve: 'Resolve',
    reopen: 'Reopen',
    moreActions: 'More actions',
    spam: 'Spam',
    notSpam: 'Not spam',
    unknownAuthor: 'Automatic or other mail app',
  },

  card: {
    snooze: 'Snooze',
    snoozeTicket: 'Snooze ticket',
    resolveTicket: 'Resolve ticket',
    reopenTicket: 'Reopen ticket',
    openInNewTab: 'Open in new tab',
    changeFailed: (subject: string) => `Could not change “${subject}”`,
  },

  message: {
    state: { queued: 'Waiting to send', sending: 'Sending…', sent: 'Sent', failed: 'Not sent' },
    internalNote: 'internal note',
    size: (kilobytes: number) => `${kilobytes} KB`,
    download: (filename: string) => `Download ${filename}`,
    sendAgain: 'Send again',
    emailBody: 'Email body',
    showMore: 'Show more',
    showLess: 'Show less',
  },

  composer: {
    message: 'Message',
    writeA: 'Write a',
    reply: 'Reply',
    note: 'Internal note',
    macros: 'Macros',
    teamOnly: 'Only your team sees this',
    sendReply: 'Send reply',
    addNote: 'Add note',
    sendAndSnooze: 'Send and snooze',
  },

  recipients: {
    to: 'To',
    cc: 'Cc',
    bcc: 'Bcc',
    addBcc: 'Add Bcc',
    placeholder: 'name@example.com',
    remove: (address: string, field: string) => `Remove ${address} from ${field}`,
    added: (addresses: string) => `Added ${addresses}`,
    removed: (address: string) => `Removed ${address}`,
    invalid: (text: string) => `“${text}” is not an email address`,
  },

  compose: { title: 'New message', from: 'From', subject: 'Subject' },

  editor: {
    formatting: 'Formatting',
    bold: 'Bold',
    italic: 'Italic',
    underline: 'Underline',
    strikethrough: 'Strikethrough',
    bulletList: 'Bulleted list',
    orderedList: 'Numbered list',
    quote: 'Quote',
    link: 'Link',
    linkAddress: 'Link address',
    linkPlaceholder: 'https://… (leave empty to remove)',
  },

  customer: {
    title: 'Customer',
    details: 'Details',
    fieldName: 'Field name',
    fieldNamePlaceholder: 'Field',
    fieldValue: 'Field value',
    fieldValuePlaceholder: 'Value',
    tags: 'Tags',
    addTag: 'Add a tag',
    removeTag: (name: string) => `Remove tag ${name}`,
    otherTickets: 'Other tickets',
    noOtherTickets: 'No other tickets.',
  },

  settings: {
    title: 'Settings',
    inbox: 'Inbox',
    integrations: 'Integrations',
    accounts: 'Accounts',
    location: 'You are here',
  },

  accountMail: {
    invite: {
      subject: 'Your Tilde account',
      text: (name: string, link: string) =>
        `Hello ${name},\n\nChoose a password for your Tilde account:\n${link}\n\nThe link works once, for 24 hours. After that, use “Reset password” on the sign-in screen.`,
    },
    reset: {
      subject: 'Reset your Tilde password',
      text: (name: string, link: string) =>
        `Hello ${name},\n\nChoose a new password for your Tilde account:\n${link}\n\nThe link works once, for 24 hours. If you did not expect this, ignore it: your password stays as it is.`,
    },
  },

  accounts: {
    intro: 'Who can sign in. Everyone works tickets, and admins can also change settings.',
    add: 'Add account',
    addTitle: 'Add an account',
    addDescription: 'They are emailed a link to choose a password. It works for 24 hours.',
    added: (email: string) => `Invite sent to ${email}`,
    addedNoEmail: 'Account added, but the invite could not be sent',
    addedNoEmailHint: 'Use “Send password reset” to try again.',
    role: 'Role',
    roleOf: (name: string) => `Role of ${name}`,
    roleFailed: 'Could not change the role',
    you: '(you)',
    moreActions: (name: string) => `More actions for ${name}`,
    sendReset: 'Send password reset',
    invited: 'Invited',
    linkSent: (email: string) => `Link sent to ${email}`,
    removeAccess: 'Remove access',
    noAccess: 'No access',
    restore: 'Restore',
    restoreFor: (name: string) => `Restore access for ${name}`,
    restoreAccess: 'Restore access',
    resetTitle: (name: string) => `Send ${name} a password reset?`,
    resetDescription:
      'They are emailed a link to choose a new password. It works for 24 hours, and their current password keeps working until they use it.',
    restoreDescription: 'They are emailed a link to choose a password. It works for 24 hours.',
    sendLink: 'Send link',
    removeTitle: (name: string) => `Remove access for ${name}?`,
    removeDescription:
      'They are signed out and their API keys stop working for good. Their replies and tickets stay, and you can let them back in later.',
  },

  integrations: {
    intro: 'Connect the addresses your customers write to. Only admins can change these.',
    connected: 'Connected',
    none: 'No mailbox yet. Add one below to start receiving tickets.',
    lastActivity: (service: string, ago: string) => `${service} · last activity ${ago} ago`,
    noTickets: (service: string) => `${service} · no tickets yet`,
    importing: 'Importing history',
    sender: 'Sender name',
    senderFor: (address: string) => `Sender name for ${address}`,
    senderTitle: 'How your mail appears',
    senderDescription: (address: string) => `The name people see on mail from ${address}.`,
    senderLabel: 'Sender name',
    senderPlaceholder: 'Acme Support',
    senderHint:
      'Leave empty to show only the address. The picture beside it is chosen by the reader’s mail app, so Tilde cannot set it. Gmail, for one, shows the photo of the sending address’s Google account.',
    senderPreview: (name: string, address: string) => (name ? `${name} <${address}>` : address),
    senderSaved: 'Sender name saved',
    dnsRecord: 'DNS record',
    dnsRecordFor: (address: string) => `DNS record for ${address}`,
    addMailbox: 'Add a mailbox',
    comingLater: 'Coming later',
    connect: 'Connect',
    connectService: (name: string) => `Connect ${name}`,
  },

  services: {
    resend: { name: 'Resend', detail: 'An API key and one DNS record' },
    smtpImap: { name: 'IMAP and SMTP', detail: 'Any mailbox with a password or app password' },
    microsoft: { name: 'Microsoft 365', detail: 'Sign in with Microsoft' },
    google: { name: 'Google Workspace and Gmail', detail: 'Sign in with Google' },
  },

  connect: {
    starts: {
      fresh: 'Files only mail that arrives from now on.',
      import: 'Also brings in the inbox and Sent folder, as resolved tickets.',
    },
    resendImport: 'Also brings in mail Resend has already received, as resolved tickets.',
    server: (protocol: string) => `${protocol} server`,
    portOf: (protocol: string) => `${protocol} port`,
    securityOf: (protocol: string) => `${protocol} security`,
    port: 'Port',
    portHint: 'A port number',
    security: 'Security',
    connected: (address: string) => `${address} is connected`,
    mailSoon: 'New mail shows up within a minute.',
    resendTitle: 'Connect Resend',
    smtpImapTitle: 'Connect IMAP and SMTP',
    resendDetail: 'Mail is checked every 30 seconds',
    smtpImapDetail: 'Use an app password if your provider has them',
    address: 'Support address',
    resendPlaceholder: 'support@help.example.org',
    addressPlaceholder: 'support@example.org',
    username: 'Username',
    usernameHint: 'Leave empty if it is the address.',
    apiKey: 'API key',
    secretHint: 'It is stored encrypted and never shown again.',
    resendSecretHint: 'Needs full access. It is stored encrypted and never shown again.',
    existingMail: 'Mail already there',
    startFresh: 'Start fresh',
    importHistory: 'Import history',
    submit: 'Check and connect',
  },

  receiving: {
    states: {
      ready: { name: 'Ready to receive', detail: 'can receive mail' },
      waiting: { name: 'One step left', detail: 'is saved, but cannot receive yet' },
      disabled: { name: 'Turn on receiving', detail: 'is saved, but cannot receive yet' },
      missing: {
        name: 'Add the domain to Resend',
        detail: 'is saved, but cannot send or receive yet',
      },
    },
    thisMailbox: 'This mailbox',
    summary: (mailbox: string, detail: string) => `${mailbox} ${detail}`,
    ready: 'The DNS record is in place. There is nothing left to do.',
    missing: (domain: string) =>
      `${domain} is not in this Resend account. Add and verify it in Resend, turn on receiving, then check again here.`,
    disabled: (domain: string) =>
      `Receiving is off for ${domain}. Turn it on for the domain in Resend, then check again here for the DNS record to add.`,
    waiting:
      "Add this record where your domain's DNS is managed. If the domain already receives mail somewhere else, use a subdomain so that mail keeps arriving there.",
    pending: 'Waiting for the record. DNS changes can take a few minutes. You can leave this page.',
    copyByHand: 'Select the mail server and copy it instead.',
    type: 'Type',
    mailServer: 'Mail server',
    priority: 'Priority',
    checkAgain: 'Check again',
    copy: 'Copy mail server',
    back: 'Back to integrations',
    instant: {
      title: 'Instant delivery',
      off: 'Tilde checks for new mail every 30 seconds. To get it at once, add a webhook in Resend with this URL and the email.received event, then paste its signing secret here. Resend must be able to reach the URL from the internet.',
      on: 'A signing secret is saved. Resend tells Tilde about new mail at this URL, and Tilde still checks every 30 seconds.',
      url: 'Webhook URL',
      secret: 'Signing secret',
      replace: 'New signing secret',
      save: 'Save secret',
      saved: 'Signing secret saved',
    },
  },

  /** What the API and the command line answer when they turn a request down. */
  errors: {
    badSignature: 'The signature does not match',
    badWebhookSecret: 'A Resend signing secret starts with whsec_',
    notSignedIn: 'Not signed in',
    wrongCredentials: 'Wrong email or password',
    tooManyRequests: 'Too many requests',
    needsAgent: 'This needs an agent, not an integration key',
    adminOnly: 'Only an admin can do this',
    unknownReference: 'Refers to something unknown',
    alreadyExists: 'Already exists',
    internal: 'Internal error',
    mailNotConfigured: 'Mail is not configured',
    emptyMessage: 'A message needs some text',
    onlyFailedRetried: 'Only a failed message can be sent again',
    badRecipients: 'A message needs valid recipient addresses',
    chooseMailbox: 'Choose the mailbox to send from',
    nothingToAssign: 'Nothing to assign',
    badTransition: (event: string, from: string) => `Cannot ${event} a ${from} conversation`,
    viewNotFound: (view: string | number) => `View ${view} not found`,
    conversationNotFound: (id: number) => `Conversation ${id} not found`,
    someConversationNotFound: 'Conversation not found',
    attachmentNotFound: (id: number) => `Attachment ${id} not found`,
    customerNotFound: (id: number) => `Customer ${id} not found`,
    macroNotFound: (id: number) => `Macro ${id} not found`,
    mailboxNotFound: (id: number) => `Mailbox ${id} not found`,
    agentNotFound: (id: number) => `Agent ${id} not found`,
    keyNotFound: (id: number) => `Key ${id} not found`,
    noAgentWithEmail: (email: string) => `No agent with email ${email}`,
    shortPassword: 'A password needs at least 12 characters',
    badResetLink: 'This link has expired or was already used. Ask for a new one.',
    noAccountMailbox: 'Connect a mailbox first, so that Tilde can email the link',
    accountMailFailed: 'Could not send the email. Check the mailbox’s settings and try again.',
    badSenderName: 'A sender name is one line of text',
    lastAdminAccess: 'The last admin has to keep access',
    lastAdminRole: 'The last admin cannot be made an agent',
    selfMerge: 'Cannot merge a conversation into itself',
    alreadyMerged: 'Conversation has already been merged',
    messageNotInConversation: (message: number, conversation: number) =>
      `Message ${message} is not in conversation ${conversation}`,
    snoozeInPast: 'Snooze time must be in the future',
    ruleNotFound: (id: number) => `Rule ${id} not found`,
    rulesChanged: 'The rules changed in the meantime. Look at the list again, then move the rule.',
    macroNameTaken: (name: string) =>
      `There already is a macro called “${name}”. Choose another name.`,
    macroInUse: (rules: string[]) =>
      `${rules.length === 1 ? 'The rule' : 'The rules'} ${listed(rules.map((r) => `“${r}”`))} still ${rules.length === 1 ? 'runs' : 'run'} this macro. Change or delete ${rules.length === 1 ? 'it' : 'them'} first.`,
    /** Which part of a rule or macro needs fixing, and how. */
    inAction: (n: number, fix: string) => `Action ${n}: ${fix}`,
    inCondition: (n: number, fix: string) => `Condition ${n}: ${fix}`,
    fix: {
      name: 'Enter a name',
      trigger: 'Choose when the rule runs',
      noActions: 'Add at least one action',
      action: 'Choose what to do',
      text: 'Write the text',
      status: 'Choose a status',
      person: 'Choose a person',
      team: 'Choose a team',
      mailbox: 'Choose a mailbox',
      macro: 'Choose a macro',
      tag: 'Enter a tag',
      minutes: 'Enter how long to snooze for, up to 365 days',
      ticket: 'Enter the number of a ticket that has not been merged',
      field:
        'Choose a field. The name of a customer field has only small letters, digits and _, and starts with a letter',
      value: 'Enter a value',
      what: 'Choose what to look at',
      comparison: 'Choose how to compare it',
    },
    nothingToSplit: 'Choose at least one message to split off',
    notAllInConversation: (conversation: number) =>
      `Not every message is in conversation ${conversation}`,
    splitEverything: 'Cannot split away every message',
    invalidCursor: 'Invalid cursor',
    webhookAddress: 'A webhook needs an http or https address',
    alreadyConnected: (address: string) => `${address} is already connected`,
    mailboxChanged: (id: number) => `Mailbox ${id} changed while connecting. Try again.`,
    mailboxNotSetUp: (id: number) => `Mailbox ${id} is not set up`,
    setSecretKey: 'Set TILDE_SECRET_KEY on the server first',
    shortSecretKey: 'TILDE_SECRET_KEY must be set to at least 32 characters',
    badApiPort: 'API_PORT must be a port number',
    databaseTooNew:
      'This database was upgraded by a newer version of Tilde. Upgrade Tilde, or restore a backup.',
    unencryptedRemote: 'No encryption is only for a mail server on this machine',
    notResend: 'Only Resend needs a DNS record',
    resendSilent: 'Resend did not answer. Try again in a moment.',
    resendBadKey: 'Resend refused the API key. It needs full access.',
    resendUnreachable: 'Cannot reach Resend. Try again in a moment.',
    serverAuth: (server: string) => `The ${server} server refused the username or password.`,
    serverNotFound: (server: string) => `Cannot find the ${server} server. Check its name.`,
    serverCertificate: (server: string) =>
      `The ${server} server's certificate is not valid for its name.`,
    serverInsecure: (server: string) =>
      `Cannot make a secure connection to the ${server} server. Check its port and security.`,
    serverUnreachable: (server: string) =>
      `Cannot reach the ${server} server. Check its name and port.`,
    sendInterrupted: 'Sending was interrupted. The message may or may not have been delivered.',
  },

  /** Written into tickets as mail is filed, so a later change of language leaves old ones alone. */
  mail: {
    noSubject: '(no subject)',
    unnamedAttachment: 'attachment',
    attachmentLeft: (filename: string) => `[Attachment left in the original message: ${filename}]`,
    htmlTooLarge: '[The formatted version was too large to show]',
    tooLarge:
      'This message was too large to download. Only its headers were kept, so read it in the mail account.',
    unreadableSubject: 'Message that could not be processed',
    unreadableBody: (ref: string) =>
      `This email could not be read. The original is stored as ${ref}.`,
  },

  admin: {
    usage: `bun run admin <command>
  create-agent <email> <name> [--admin]
  list-agents
  set-role <email> <admin|agent>
  set-password <email>                 also signs them out
  create-key <name> [agent email]      no email makes an integration key
  revoke-key <id>
  add-webhook <url> [event type ...]
  retry-webhooks
  add-mailbox <address> <fresh|import> --imap host:port --smtp host:port
              [--user name] [--security tls|starttls]
  add-mailbox <address> <fresh|import> --resend
Passwords and API keys are asked for, or read from TILDE_PASSWORD.`,
    unencryptedRemote: '--security none is only for a mail server on this machine',
    passwordPrompt: 'Password',
    newPasswordPrompt: 'New password',
    mailboxPasswordPrompt: 'Mailbox password',
    resendKeyPrompt: 'Resend API key',
    setSecretKey: 'Set TILDE_SECRET_KEY first',
    created: (role: string, id: number) => `Created ${role} ${id}`,
    noAccess: '(no access)',
    nowAdmin: (email: string) => `${email} is now an admin`,
    nowAgent: (email: string) => `${email} is now an agent`,
    passwordChanged: (email: string) =>
      `Password changed for ${email}. They are signed out everywhere.`,
    keyCreated: (id: number, key: string) => `Key ${id}, shown only now:\n${key}`,
    revoked: 'Revoked',
    webhookCreated: (id: number, secret: string) =>
      `Webhook ${id}. Signing secret, shown only now:\n${secret}`,
    requeued: (count: number) => `Queued ${count} again`,
    mailboxConnected: (id: number) =>
      `Mailbox ${id} connected. The running worker picks it up within a minute.`,
  },

  migrate: {
    pending: (count: number) => `-- ${count} to apply. Nothing was changed.`,
    applied: (names: string) => `Applied ${names}`,
    upToDate: 'Database is up to date',
  },
};
