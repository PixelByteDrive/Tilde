# Deliverability

Tilde sends through your mail provider's SMTP server, as your support address. Whether replies
reach an inbox or a spam folder therefore depends on your provider and your domain's DNS. Set up
all three records below. The examples are for `example.org`; take real values from your provider.

## SPF

Lists who may send mail for the domain. One `TXT` record on the domain itself:

```
example.org.  TXT  "v=spf1 include:_spf.yourprovider.example -all"
```

A domain may have only one SPF record. If you have one, add the `include` to it. Start with `~all`
if you are not sure every sender is listed.

## DKIM

A signature the receiver checks against a key in your DNS. Tilde does not sign mail: turn DKIM on
at your provider and publish the record they give you, usually like:

```
selector1._domainkey.example.org.  CNAME  selector1.dkim.yourprovider.example.
```

## DMARC

Tells receivers what to do when SPF and DKIM fail to match the From domain, and sends you reports.
Start by only watching:

```
_dmarc.example.org.  TXT  "v=DMARC1; p=none; rua=mailto:dmarc@example.org"
```

After a few weeks of reports showing your real mail passing, move to `p=quarantine`, then
`p=reject`.

## Check it

Send a reply from Tilde to an address at Gmail or Outlook and view the original message. `spf`,
`dkim` and `dmarc` should all say `pass`.

## Warming up

A new domain or address has no reputation yet.

- Keep the first couple of weeks to ordinary replies from people. Send no bulk mail.
- Increase volume gradually, and watch for bounces.
- Be careful with rules that reply automatically until you trust them.
- Keep marketing mail on a separate subdomain and service, so its complaints do not affect support.

Also check your provider's daily sending limit. A refused reply is marked as not sent in Tilde.
