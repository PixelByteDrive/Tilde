import type { Permission } from '../permissions';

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
    tryAgain: 'Try again',
    undo: 'Undo',
  },

  copy: {
    link: 'Copy link',
    text: 'Copy text',
    name: 'Copy name',
    email: 'Copy email address',
    copied: 'Copied',
    failed: 'Could not copy',
  },

  /** The built-in roles. The others have the name an admin gave them. */
  roles: { admin: 'Admin', agent: 'Agent' },

  permissions: {
    'tickets.reply': {
      name: 'Write to customers',
      detail: 'Reply, forward, start new tickets, and send failed messages again.',
    },
    'tickets.note': {
      name: 'Write internal notes',
      detail: 'Only the team sees them.',
    },
    'tickets.assign': {
      name: 'Claim and assign tickets',
      detail: 'Choose who works on a ticket.',
    },
    'tickets.status': {
      name: 'Resolve and snooze tickets',
      detail: 'Also reopen them.',
    },
    'tickets.discard': {
      name: 'Move tickets to spam',
      detail: 'Or to the trash, and take them back out.',
    },
    'tickets.edit': {
      name: 'Edit ticket details',
      detail: 'Tags, subject and language, and marking the threading as checked.',
    },
    'tickets.merge': {
      name: 'Merge and split tickets',
      detail: 'A merge cannot be undone.',
    },
    'customers.edit': {
      name: 'Edit customer details',
      detail: 'Their name and the fields in the customer panel.',
    },
    'macros.manage': {
      name: 'Manage macros',
      detail: 'Add, change and delete them. A macro can only do what its maker is allowed to.',
    },
    'views.share': {
      name: 'Manage shared views',
      detail: 'Add, rename and delete views that everyone sees.',
    },
  } satisfies Record<Permission, { name: string; detail: string }>,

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
      Spam: 'Spam',
      Trash: 'Trash',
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
    someoneElse: 'Someone else',
    mailbox: 'Mailbox',
    anyMailbox: 'Any mailbox',
    team: 'Team',
    anyTeam: 'Any team',
    tags: 'Tags',
    clear: 'Clear filters',
    save: 'Save as a view…',
  },

  savedViews: {
    saveTitle: 'Save as a view',
    saveDescription: (filters: string) => `Lists every ticket that matches: ${filters}.`,
    filter: {
      status: (names: string) => names,
      assignee: (name: string) => `assigned to ${name}`,
      unclaimed: 'unclaimed',
      mailbox: (address: string) => `in ${address}`,
      team: (name: string) => `with ${name}`,
      tag: (name: string) => `tagged “${name}”`,
    },
    namePlaceholder: 'Waiting for a refund',
    share: 'Share with the team',
    shareHint: 'Everyone sees it in their list, and anyone who manages shared views can change it.',
    save: 'Save view',
    saved: (name: string) => `Saved “${name}”. It is in the list, below Resolved.`,
    change: (name: string) => `Change the view ${name}`,
    rename: 'Rename',
    delete: 'Delete',
    renameTitle: 'Rename this view',
    renameDescription: 'What it lists stays the same.',
    renameShared: 'It is shared, so the name changes for everyone.',
    deleteTitle: (name: string) => `Delete the view “${name}”?`,
    deleteDescription: 'Only the view goes away. The tickets in it stay.',
    deleteShared: 'It is shared, so it goes away for everyone. The tickets in it stay.',
    deleteView: 'Delete view',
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
    forward: 'Forward the last message',
    unread: 'Mark as unread',
    trash: 'Move to trash, or restore',
    select: 'Select / select up to here',
    clearSelection: 'Clear the selection, or leave a text box or menu',
    search: 'Search',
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
    trash: 'Move to trash',
    restore: 'Restore',
    markRead: 'Mark as read',
    markUnread: 'Mark as unread',
    /** Beside a ticket that is there. */
    staysAway: {
      spam: 'New messages on it stay in spam, and nobody is told.',
      trash: 'New messages on it stay in the trash, and nobody is told.',
    },
    unknownAuthor: 'Automatic or other mail app',
    merge: 'Merge into another ticket…',
    split: 'Split into a new ticket…',
  },

  merge: {
    title: 'Merge into another ticket',
    description: 'Choose the ticket to keep. Everything in this one moves there, drafts included.',
    search: 'Search for the ticket to keep',
    searchPlaceholder: 'A name, an address, or words from it',
    sameCustomer: (name: string) => `Other tickets from ${name}`,
    results: 'Search results',
    noneFromCustomer: 'No other tickets from this customer. Search for one above.',
    noResults: 'No ticket matches.',
    outcome: (from: string, into: string) =>
      `“${into}” stays, and gets the messages and tags of “${from}”, which leaves every list. Old links lead to the one that stays.`,
    staysResolved: 'It is resolved, and remains so.',
    noUndo: 'This cannot be undone.',
    submit: 'Merge',
    merged: (into: string) => `Merged into “${into}”`,
    replaced: 'That ticket was merged into this one',
  },

  split: {
    title: 'Split into a new ticket',
    description: 'The messages you choose move to a new ticket, with their attachments.',
    subject: 'Subject of the new ticket',
    messages: 'Messages to move',
    oneStays: 'At least one message has to stay, or this ticket would be left empty.',
    submit: 'Split',
    done: 'This is the new ticket',
  },

  card: {
    snooze: 'Snooze',
    snoozeTicket: 'Snooze ticket',
    resolveTicket: 'Resolve ticket',
    reopenTicket: 'Reopen ticket',
    openInNewTab: 'Open in new tab',
    select: 'Select',
    selectTicket: (subject: string) => `Select ${subject}`,
    changeFailed: (subject: string) => `Could not change “${subject}”`,
  },

  message: {
    state: {
      queued: 'Waiting to send',
      sending: 'Sending…',
      sent: 'Sent',
      failed: 'Not sent',
      draft: 'Not sent. Check it before you send it.',
    },
    suggested: 'Suggested reply',
    approve: 'Approve and send',
    discard: 'Discard',
    suggest: 'Suggest a reply',
    internalNote: 'internal note',
    actions: 'Message actions',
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
    macroFailed: 'Could not run the macro',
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

  forward: {
    title: 'Forward',
    message: 'Forward…',
    last: 'Forward the last message…',
    conversation: 'Forward the conversation…',
    failed: 'Could not forward it',
    subject: (subject: string) => `Fwd: ${subject}`.trimEnd(),
    /** Begins what is sent on. The signature is put above it. */
    marker: '---------- Forwarded message ----------',
    from: 'From',
    date: 'Date',
    to: 'To',
    cc: 'Cc',
    about: (subject: string) => `Subject: ${subject}`,
    shortened: '[This message was shortened, because it is too long to send on.]',
    earlierLeftOut: (count: number) =>
      `[${count === 1 ? '1 earlier message is' : `${count} earlier messages are`} left out, because this would be too long.]`,
    /** Why a file is not on it, after “x is not attached.” */
    noRoom:
      'The files on one message can be 25 MB together. Download it from the ticket and send it in a message of its own, or send a link to it.',
    /** The note on the original ticket. `link` turns the words into a link to the new one. */
    note: (people: string[], bcc: number, link: (words: string) => string) =>
      `Forwarded to ${listed(people)}${bcc > 0 ? `, and ${bcc} more on Bcc,` : ''} as ${link('a ticket of its own')}.`,
  },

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

  profile: {
    cannotOpen: 'Cannot open this profile',
    teamMember: 'Team member',
    access: 'Access',
    active: 'Active',
    tickets: 'Tickets',
    assigned: 'Assigned tickets',
    noTickets: 'No tickets.',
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
    roles: 'Roles',
    rules: 'Rules',
    macros: 'Macros',
    signature: 'Signature',
    notifications: 'Notifications',
    team: 'Team',
    personal: 'Personal',
    location: 'You are here',
  },

  /** What rules and macros are made of, in the editor and as a sentence. */
  automation: {
    sentence: (when: string, conditions: string, actions: string) =>
      `When ${when}, ${conditions && `if ${conditions}, then `}${actions}.`,
    /** Joins the parts of a sentence. */
    list: (parts: string[]) => listed(parts),
    missing: '…',
    quoted: (text: string) => `“${text}”`,
    gone: 'something that was deleted',
    triggers: {
      'message.inbound': 'a customer writes in',
      'conversation.created': 'a ticket is created',
      'conversation.updated': 'the status, tags or details of a ticket change',
      'conversation.assigned': 'a ticket is assigned or unassigned',
      'snooze.expired': 'a snoozed ticket comes back',
    },
    /** The name in the editor, then how a sentence says it. */
    fields: {
      subject: ['Subject', 'the subject'],
      body: ['Message', 'the message'],
      from: ['Sender’s address', 'the sender’s address'],
      status: ['Status', 'the status'],
      assigneeId: ['Assigned to', 'the assignee'],
      teamId: ['Team', 'the team'],
      mailboxId: ['Mailbox', 'the mailbox'],
      channel: ['Channel', 'the channel'],
      language: ['Language', 'the language'],
      tags: ['Tags', 'the tags'],
    },
    comparisons: {
      is: 'is',
      is_not: 'is not',
      contains: 'contains',
      not_contains: 'does not contain',
      is_empty: 'is empty',
    },
    tagComparisons: {
      is: 'include',
      is_not: 'do not include',
      contains: 'include',
      not_contains: 'do not include',
      is_empty: 'are empty',
    },
    nobody: 'is nobody',
    actions: {
      reply: 'Send a reply',
      add_note: 'Add a note',
      set_status: 'Set the status',
      add_assignee: 'Assign someone',
      assign: 'Assign only one person, or nobody',
      remove_assignee: 'Unassign someone',
      add_tag: 'Add a tag',
      remove_tag: 'Remove a tag',
      snooze: 'Snooze',
      set_field: 'Fill in a field',
      merge: 'Merge into a ticket',
      mark_checked: 'Mark the threading as checked',
      apply_macro: 'Run a macro',
    },
    phrases: {
      reply: (text: string) => `send the reply ${text}`,
      add_note: (text: string) => `add the note ${text}`,
      set_status: (status: string) => `set the status to ${status}`,
      add_assignee: (name: string) => `assign ${name}`,
      assign: (name: string) => `assign only ${name}`,
      assignNobody: 'unassign everyone',
      assignTeam: (name: string) => `hand it to the team ${name}`,
      assignNoTeam: 'take it off its team',
      remove_assignee: (name: string) => `unassign ${name}`,
      add_tag: (tag: string) => `add the tag ${tag}`,
      remove_tag: (tag: string) => `remove the tag ${tag}`,
      snooze: (time: string) => `snooze it for ${time}`,
      set_field: (field: string, value: string) => `set ${field} to ${value}`,
      mark_checked: 'mark its threading as checked',
      merge: (ticket: string) => `merge it into ticket ${ticket}`,
      apply_macro: (name: string) => `run the macro ${name}`,
    },
    customerField: (name: string) => `the customer’s ${name}`,
    units: {
      minutes: ['Minutes', (n: string) => (n === '1' ? '1 minute' : `${n} minutes`)],
      hours: ['Hours', (n: string) => (n === '1' ? '1 hour' : `${n} hours`)],
      days: ['Days', (n: string) => (n === '1' ? '1 day' : `${n} days`)],
    } as Record<string, [string, (n: string) => string]>,

    choose: 'Choose…',
    actionsTitle: 'Actions',
    actionsHint: 'They run from top to bottom.',
    addAction: 'Add action',
    addCondition: 'Add condition',
    nthAction: (n: number) => `Action ${n}`,
    nthCondition: (n: number) => `Condition ${n}`,
    moveUp: (name: string) => `Move ${name} up`,
    moveDown: (name: string) => `Move ${name} down`,
    remove: (name: string) => `Remove ${name}`,
    /** Names one box of a row, for screen readers: “Condition 2: value”. */
    part: (row: string, part: string) => `${row}: ${part}`,
    whatToDo: 'what to do',
    comparison: 'comparison',
    value: 'value',
    text: 'text',
    person: 'person',
    team: 'team',
    status: 'status',
    tag: 'tag',
    macro: 'macro',
    amount: 'how long',
    unit: 'unit',
    field: 'field',
    customerFieldName: 'name of the customer field',
    customerFieldHint: 'Small letters, digits and _, starting with a letter',
    aCustomerField: 'A customer field',
    keepPeople: 'Leave people as they are',
    keepTeam: 'Leave the team as it is',
    nobodyOption: 'Nobody',
    noTeam: 'No team',
    ticketNumber: 'number of the ticket',
    ticketNumberPlaceholder: 'Ticket number',
    ticketNumberHint: 'It is at the end of the ticket’s address, after the #.',
    replyPlaceholder: 'Thanks for writing. We will get back to you today.',
    inWords: 'In words',
  },

  rules: {
    intro: 'What Tilde does with tickets by itself. Rules run from top to bottom.',
    add: 'New rule',
    edit: 'Edit rule',
    none: 'No rules yet',
    noneHint: 'A rule can tag, assign, answer or resolve a ticket as it comes in.',
    emails: 'Emails customers',
    turnedOn: (name: string) => `${name}: on`,
    moreActions: (name: string) => `More actions for ${name}`,
    editItem: 'Edit',
    delete: 'Delete',
    moved: (name: string, at: number, of: number) => `${name} now runs ${at} of ${of}`,
    changeFailed: 'Could not change the rule',
    moveFailed: 'Could not move the rule',
    deleteTitle: (name: string) => `Delete the rule “${name}”?`,
    deleteDescription:
      'It stops running at once. What it already did stays. To pause it instead, turn it off.',
    deleteRule: 'Delete rule',
    namePlaceholder: 'Tag invoices',
    trigger: 'When',
    conditions: 'If',
    conditionsHint: 'All of these have to hold. Without any, the rule runs every time.',
    actions: 'Then',
    emailWarning: 'This rule writes to customers by itself',
    emailWarningDetail:
      'Nobody sees the reply before it goes out. It is not sent in answer to automated mail, such as out-of-office replies.',
    save: 'Save rule',
    saved: (name: string) => `Saved “${name}”`,
    isOn: 'It is on, and runs from now on.',
    isOff: 'It is off. Turn it on in the list to run it.',
  },

  macros: {
    intro: 'Steps that anyone can run on a ticket in one go, from the menu above the reply box.',
    add: 'New macro',
    edit: 'Edit macro',
    none: 'No macros yet',
    noneHint: 'A macro can send a standard reply, tag the ticket and resolve it, all at once.',
    deleteTitle: (name: string) => `Delete the macro “${name}”?`,
    deleteDescription: 'What it already did stays.',
    deleteMacro: 'Delete macro',
    namePlaceholder: 'Refund sent',
    replyHint: 'Running this macro sends its reply straight away.',
    usedBy: (rules: string[]) =>
      `${rules.length === 1 ? 'The rule' : 'The rules'} ${listed(rules.map((r) => `“${r}”`))} ${rules.length === 1 ? 'runs' : 'run'} this macro`,
    usedByDetail: 'What you change here changes there too.',
    usedByReplies: 'So its reply goes out to customers without anyone seeing it first.',
    save: 'Save macro',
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
    intro: 'Who can sign in. Their role says what they may do.',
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

  rolesPage: {
    intro:
      'What people may do. Everyone can read every ticket. Accounts, roles, integrations and rules are for admins only.',
    add: 'Add role',
    edit: 'Edit',
    editRole: (name: string) => `Edit ${name}`,
    everything: 'Everything, including settings',
    readOnly: 'Can only read tickets',
    uses: (n: number) => (n === 0 ? 'Not used' : `Used by ${n}`),
    formIntro: 'Everyone can read every ticket. Choose what else people with this role may do.',
    namePlaceholder: 'Developer',
    builtIn: 'A built-in role keeps its name.',
    tickets: 'Tickets and customers',
    team: 'For the whole team',
    saved: 'Role saved',
    delete: 'Delete role',
    deleteTitle: (name: string) => `Delete ${name}?`,
    deleteDescription: 'Give anyone who has this role another one first.',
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
    webhook: 'Webhook',
    webhookFor: (address: string) => `Webhook for ${address}`,
    dnsRecord: 'DNS record',
    dnsRecordFor: (address: string) => `DNS record for ${address}`,
    addMailbox: 'Add a mailbox',
    connect: 'Connect',
    connectService: (name: string) => `Connect ${name}`,
  },

  services: {
    resend: { name: 'Resend', detail: 'An API key and one DNS record' },
    'smtp-imap': {
      name: 'IMAP and SMTP',
      detail: 'Any mailbox with a password or app password',
    },
    microsoft: { name: 'Microsoft 365', detail: 'Sign in with Microsoft' },
    gmail: { name: 'Google Workspace and Gmail', detail: 'Sign in with Google' },
    postmark: { name: 'Postmark', detail: 'A server token and an inbound webhook' },
    mailgun: { name: 'Mailgun', detail: 'An API key and a route that stores mail' },
    ses: { name: 'Amazon SES', detail: 'Access keys and a receipt rule to S3' },
  },

  connect: {
    starts: {
      fresh: 'Files only mail that arrives from now on.',
      import: 'Also brings in the inbox and Sent folder, as resolved tickets.',
    },
    imports: {
      resend: 'Also brings in mail Resend has already received, as resolved tickets.',
      mailgun: 'Also brings in mail Mailgun still stores, as resolved tickets.',
      ses: 'Also brings in mail already in the bucket, as resolved tickets.',
    },
    server: (protocol: string) => `${protocol} server`,
    portOf: (protocol: string) => `${protocol} port`,
    securityOf: (protocol: string) => `${protocol} security`,
    port: 'Port',
    portHint: 'A port number',
    security: 'Security',
    connected: (address: string) => `${address} is connected`,
    mailSoon: 'New mail shows up within a minute.',
    title: (name: string) => `Connect ${name}`,
    about: {
      resend: 'Mail is checked every 30 seconds',
      'smtp-imap': 'Use an app password if your provider has them',
      postmark: 'Postmark sends new mail to Tilde as it arrives',
      mailgun: 'Needs a route with the store() action. Mail is checked every 30 seconds',
      ses: 'Needs a receipt rule that writes to S3. Mail is checked every 30 seconds',
      microsoft: 'Needs an app registered in Microsoft Entra',
      gmail: 'Needs an OAuth client with the Gmail API in Google Cloud',
    },
    serverToken: 'Server API token',
    domain: 'Mailgun domain',
    domainPlaceholder: 'mg.example.org',
    region: 'Region',
    regions: { us: 'US', eu: 'EU' },
    accessKeyId: 'Access key ID',
    secretAccessKey: 'Secret access key',
    awsRegion: 'AWS region',
    bucket: 'S3 bucket',
    prefix: 'Folder in the bucket',
    prefixHint: 'Optional. Give each mailbox its own.',
    clientId: 'Client ID',
    clientSecret: 'Client secret',
    tenant: 'Directory (tenant) ID',
    tenantHint: 'Needed if the app is for your organisation only.',
    redirectUri: 'Redirect URI to register',
    signIn: 'Sign in',
    signedIn: 'The mailbox is connected',
    problems: {
      denied: 'The sign-in was not completed.',
      expired: 'The sign-in took too long or was already used. Start it again.',
      account: 'You signed in to a different account. Sign in as the support address.',
      connected: 'That address is already connected another way.',
      failed: 'The mailbox could not be connected. Check the app’s permissions and try again.',
    },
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

  postmarkSetup: {
    title: 'Inbound webhook',
    intro:
      'In Postmark, open the server’s inbound stream, paste this as the webhook URL and turn on “Include raw email content in JSON payload”. No mail arrives until you do.',
    url: 'Webhook URL',
    secret: 'It holds a password, so keep it to Postmark.',
    copy: 'Copy URL',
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

  signature: {
    title: 'Signature',
    intro: 'Goes under every reply and new message you send, whichever mailbox it is from.',
    hint: 'Internal notes and automatic mail never have one, and you can leave it out of a single message. Save it empty to have none. Mail already sent stays as it is.',
    saved: 'Signature saved',
    removed: 'Signature removed',
    yours: 'Your signature',
    leaveOut: 'Leave out signature',
    add: 'Add signature',
  },

  notifications: {
    /** The title of the tab. */
    title: (unread: number) => (unread > 0 ? `(${unread > 99 ? '99+' : unread}) Tilde` : 'Tilde'),
    intro:
      'Hear about tickets while Tilde is open in a tab. These settings are for this browser on this device.',
    turnOn: 'Show notifications',
    turnOnHint: 'Your browser asks whether you allow it.',
    asking: 'Waiting for your answer to the browser…',
    unanswered: 'The browser got no answer, so they are still off. Turn them on to be asked again.',
    works: 'Notifications are on',
    worksDetail: 'This is what they look like.',
    about: 'Tell me about',
    kinds: {
      new: { name: 'New tickets', hint: 'That nobody has claimed yet.' },
      answer: { name: 'Answers', hint: 'When a customer writes on a ticket assigned to you.' },
      assigned: { name: 'Assignments', hint: 'When someone else, or a rule, gives you a ticket.' },
    },
    sound: 'Play a sound',
    soundHint: 'Browsers keep it silent until you have clicked something in Tilde.',
    limits:
      'Notifications show who wrote and the subject, never the message. Once every tab with Tilde is closed, nothing is shown.',
    problems: {
      blocked: {
        title: 'Your browser blocks notifications from Tilde',
        detail:
          'Tilde cannot ask again. Allow notifications in the site settings, which open from the icon beside the address, then come back here.',
      },
      insecure: {
        title: 'Notifications need a secure address',
        detail: 'Browsers only show them for pages opened over HTTPS. Ask whoever runs Tilde.',
      },
      unsupported: {
        title: 'This browser cannot show notifications',
        detail:
          'Browsers on phones do not show them for an open page. Use one on a computer instead.',
      },
    },
    new: (customer: string) => `New ticket from ${customer}`,
    answer: (customer: string) => `${customer} answered`,
    assigned: (by: string | null) =>
      by ? `${by} assigned you a ticket` : 'A rule assigned you a ticket',
    many: (count: number) => `${count} tickets need a look`,
    counts: (fresh: number, answers: number, assigned: number) =>
      [
        fresh > 0 && `${fresh} new`,
        answers > 0 && (answers === 1 ? '1 answer' : `${answers} answers`),
        assigned > 0 && `${assigned} assigned to you`,
      ]
        .filter(Boolean)
        .join(', '),
  },

  /** Changing several tickets at once. Also used where one is changed, for the message after it. */
  bulk: {
    label: 'Selected tickets',
    actions: 'What to do with them',
    selected: (count: number) => `${count} selected`,
    selectAll: (count: number) => `Select all ${count}`,
    clear: 'Clear selection',
    tag: 'Add or remove a tag',
    readOrUnread: 'Mark as read or unread',
    /** “5 tickets”, or “4 of 5 tickets” when some could not be changed. */
    tickets: (count: number, of: number) =>
      `${count === of ? count : `${count} of ${of}`} ${of === 1 ? 'ticket' : 'tickets'}`,
    did: {
      open: (tickets: string) => `Reopened ${tickets}`,
      closed: (tickets: string) => `Resolved ${tickets}`,
      spam: (tickets: string) => `Moved ${tickets} to spam`,
      trash: (tickets: string) => `Moved ${tickets} to the trash`,
      snoozed: (tickets: string) => `Snoozed ${tickets}`,
      assigned: (tickets: string) => `Assigned ${tickets}`,
      unassigned: (tickets: string) => `Unassigned ${tickets}`,
      tagged: (tickets: string) => `Tagged ${tickets}`,
      untagged: (tickets: string) => `Took the tag off ${tickets}`,
      read: (tickets: string) => `Marked ${tickets} as read`,
      unread: (tickets: string) => `Marked ${tickets} as unread`,
    },
    stays: {
      spam: 'New messages there stay in spam too.',
      trash: 'New messages there stay in the trash too.',
    },
    failed: 'Nothing was changed',
    because: (subjects: string[], reason: string) => {
      const named = subjects.slice(0, 3).map((subject) => `“${subject}”`);
      const more = subjects.length - named.length;
      return `${listed(more > 0 ? [...named, `${more} more`] : named)}: ${reason}.`;
    },
    undone: 'Undone',
    notAllUndone: 'Not everything could be undone',
    tagging: {
      title: (count: number) => `Tag ${count === 1 ? '1 ticket' : `${count} tickets`}`,
      description: 'Tickets that already have the tag, or do not have it, stay as they are.',
      what: 'What to do with the tag',
      addShort: 'Add',
      removeShort: 'Remove',
      tag: 'Tag',
      add: 'Add tag',
      remove: 'Remove tag',
    },
  },

  drafts: {
    title: 'Drafts',
    noSubject: '(no subject)',
    nobody: 'To nobody yet',
    waiting: '(draft)',
    saving: 'Saving…',
    saved: 'Draft saved',
    uploading: 'Uploading…',
    notSaved: 'Not saved',
    notSavedYet: 'Not saved. Trying again…',
    notSavedBecause: (reason: string) => `Not saved. ${reason}`,
    discard: 'Discard draft',
    discarded: 'Draft discarded',
    notDiscarded: 'Could not discard the draft',
    conflict: 'This draft was changed somewhere else',
    gone: 'This draft was sent or discarded somewhere else',
    otherText: (text: string) => `The other version says: “${text}”`,
    keepMine: 'Keep this version',
    takeOther: 'Use the other version',
    discardMine: 'Discard this too',
  },

  /** About files on messages, said by the web app before an upload and by the API after it. */
  files: {
    attach: 'Attach files',
    attached: 'Attached files',
    drop: 'Drop files to attach them',
    size: (bytes: number) =>
      bytes < 1024 * 1024
        ? `${Math.ceil(bytes / 1024)} KB`
        : `${(bytes / 1024 / 1024).toFixed(1)} MB`,
    uploading: (percent: number) => `Uploading, ${percent}%`,
    progress: (filename: string) => `Uploading ${filename}`,
    remove: (filename: string) => `Remove ${filename}`,
    added: (filename: string) => `Attached ${filename}`,
    removed: (filename: string) => `Removed ${filename}`,
    dismiss: (filename: string) => `Dismiss the message about ${filename}`,
    refused: (filename: string, reason: string) => `${filename} is not attached. ${reason}`,
    again: (filename: string) => `Try ${filename} again`,
    tooLarge: 'It is larger than 25 MB.',
    tooLargeTogether: 'The files on one message can be 25 MB together.',
    tooMany: 'A message can have 50 files.',
    folder: 'It is a folder. Attach the files in it, or a zip.',
    interrupted: 'The upload was interrupted.',
    gone: 'A file is no longer there. Attach it again.',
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
    notAllowed: (permission: string) => `Your role does not allow this: ${permission}`,
    roleNotFound: (role: number | string) => `Role ${role} not found`,
    adminRoleFixed: 'The admin role always allows everything',
    builtInRoleName: 'A built-in role keeps its name',
    builtInRoleStays: 'A built-in role cannot be deleted',
    roleInUse: (uses: number) =>
      `This role is still used by ${uses} ${uses === 1 ? 'account or key' : 'accounts and keys'}. Give them another first.`,
    integrationAdmin: 'An integration key cannot be an admin',
    macroInRule: 'A rule runs this macro, so only an admin can change it',
    unknownReference: 'Refers to something unknown',
    alreadyExists: 'Already exists',
    internal: 'Internal error',
    mailNotConfigured: 'Mail is not configured',
    emptyMessage: 'A message needs some text',
    onlyFailedRetried: 'Only a failed message can be sent again',
    draftChanged: 'This draft was changed, sent or discarded somewhere else',
    badRecipients: 'A message needs valid recipient addresses',
    chooseMailbox: 'Choose the mailbox to send from',
    nothingToAssign: 'Nothing to assign',
    badTransition: (event: string, from: string) => {
      const verbs: Record<string, string> = { close: 'resolve', spam: 'mark as spam' };
      const tickets: Record<string, string> = {
        open: 'an open ticket',
        closed: 'a resolved ticket',
        spam: 'a ticket in spam',
        trash: 'a ticket in the trash',
      };
      return `Cannot ${verbs[event] ?? event} ${tickets[from] ?? `a ${from} ticket`}`;
    },
    changedSince: 'It has changed since',
    wasMerged: 'It was merged into another ticket',
    nothingToRead: 'Cannot mark it as unread: nobody else has written on it',
    notesStay: 'Internal notes stay with your team. They cannot be forwarded.',
    nothingToForward: 'There is no message on this ticket to forward',
    badTimeZone: 'Not a time zone',
    notInBulk: 'That cannot be done to several tickets at once',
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
    lastAdminRole: 'The last admin has to stay one',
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
    postmarkBadToken: 'Postmark refused the token. Use the server API token.',
    postmarkSilent: 'Cannot reach Postmark. Try again in a moment.',
    postmarkNoRawEmail: 'Turn on “Include raw email content” for this inbound webhook in Postmark',
    mailgunRefused: 'Mailgun refused the API key or the domain. Check both, and the region.',
    mailgunSilent: 'Cannot reach Mailgun. Try again in a moment.',
    sesBucketRefused: 'Amazon S3 refused. Check the keys, the region, the bucket and its policy.',
    sesSendRefused: 'Amazon SES refused. Check that the keys may send email in this region.',
    sesSilent: 'Cannot reach Amazon. Try again in a moment.',
    microsoftRefused: (address: string) =>
      `Microsoft did not allow reading ${address}. The account that signed in needs access to that mailbox.`,
    microsoftSilent: 'Cannot reach Microsoft. Try again in a moment.',
    gmailRefused:
      'Google did not allow reading the mailbox. Allow everything asked for when signing in.',
    gmailSilent: 'Cannot reach Google. Try again in a moment.',
    signInExpired: 'The sign-in is no longer valid. Connect the mailbox again under Settings.',
    signInUnreachable: 'Cannot sign in right now. Try again in a moment.',
    notPostmark: 'Only Postmark has a webhook to set up',
    badRegion: 'An AWS region looks like eu-west-1',
    badBucket: 'That is not a bucket name',
    badDomain: 'A domain looks like mg.example.org',
    badTenant: 'A directory is an ID or a domain',
    noDrafter: 'No drafter is set up',
    drafterFailed: 'No reply could be suggested. Try again in a moment.',
    noSuggestion: 'That suggestion has already been sent or discarded',
    approveInPerson: 'Approving a suggestion takes a person, signed in',
    unknownTransport: 'This version of Tilde cannot open that kind of mailbox',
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
  set-role <email> <role>              admin, agent, or one made under Settings
  list-roles
  set-password <email>                 also signs them out
  create-key <name> [agent email]      no email makes an integration key,
             [--role name]             which can do what an agent can, or the role named
  revoke-key <id>
  add-webhook <url> [event type ...]
  retry-webhooks
  add-mailbox <address> <fresh|import> --imap host:port --smtp host:port
              [--user name] [--security tls|starttls]
  add-mailbox <address> <fresh|import> --resend
  add-mailbox <address> fresh --postmark
  add-mailbox <address> <fresh|import> --mailgun domain [--region us|eu]
  add-mailbox <address> <fresh|import> --ses bucket --region name [--prefix folder/]
Microsoft 365 and Google accounts sign in from the web app, under Settings, Integrations.
Passwords and API keys are asked for, or read from TILDE_PASSWORD. An AWS access key ID is read
from TILDE_KEY_ID.`,
    unencryptedRemote: '--security none is only for a mail server on this machine',
    passwordPrompt: 'Password',
    newPasswordPrompt: 'New password',
    mailboxPasswordPrompt: 'Mailbox password',
    resendKeyPrompt: 'Resend API key',
    postmarkTokenPrompt: 'Postmark server API token',
    mailgunKeyPrompt: 'Mailgun API key',
    sesKeyIdPrompt: 'AWS access key ID',
    sesSecretPrompt: 'AWS secret access key',
    postmarkWebhook: (url: string) =>
      `In Postmark, set this as the inbound webhook URL and turn on “Include raw email content”:\n${url}`,
    setSecretKey: 'Set TILDE_SECRET_KEY first',
    created: (role: string, id: number) => `Created ${role} ${id}`,
    noAccess: '(no access)',
    roleChanged: (email: string, role: string) => `Role of ${email} is now ${role}`,
    roleIsForIntegrations: 'A key for an agent has the role of the agent, so leave out --role',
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
