import React, { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, Mail, Copy, Check, Pencil, Save, X } from 'lucide-react';
import { portalAuthHeaders, readPortalSession } from '../../services/portalAuth';
import type { PortalClient } from '../../services/portalDatabase';

interface PortalAccessProps {
  client: PortalClient;
  onNavigate: (path: string) => void;
}
interface ClientAccess {
  websiteUrl: string;
  websiteUsername: string;
  websitePassword: string;
  emailAddress: string;
  webmailUrl: string;
  emailPassword: string;
}

interface AssignedMailbox {
  emailAddress: string;
  displayName: string;
}

async function loadAccess(clientId: string) {
  const session = readPortalSession();
  if (!session?.token) throw new Error('Your session has expired. Sign in again.');
  const query = new URLSearchParams({ client_id: clientId });
  const response = await fetch(`/api/portal/access?${query}`, {
    headers: portalAuthHeaders(session.token),
    credentials: 'same-origin',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load your access details.');
  return {
    access: data.access as ClientAccess | null,
    mailboxes: Array.isArray(data.mailboxes) ? data.mailboxes as AssignedMailbox[] : [],
  };
}

export function PortalAccess({ client, onNavigate }: PortalAccessProps) {
  const [access, setAccess] = useState<ClientAccess | null>(null);
  const [mailboxes, setMailboxes] = useState<AssignedMailbox[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [websiteUsername, setWebsiteUsername] = useState('');
  const [websitePassword, setWebsitePassword] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState('');

  useEffect(() => {
    let active = true;
    loadAccess(client.id)
      .then((value) => {
        if (!active) return;
        setAccess(value.access);
        setMailboxes(value.mailboxes);
        setWebsiteUsername(value.access?.websiteUsername || '');
        setEmailAddress(value.access?.emailAddress || '');
      })
      .catch((reason) => active && setError(reason?.message || 'Could not load your access details.'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [client.id]);

  const saveCredentials = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const session = readPortalSession();
    if (!session?.token) {
      setError('Your session has expired. Sign in again.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const query = new URLSearchParams({ client_id: client.id });
      const response = await fetch(`/api/portal/access?${query}`, {
        method: 'PUT',
        headers: {
          ...portalAuthHeaders(session.token),
          'Content-Type': 'application/json',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ websiteUsername, websitePassword, emailAddress, emailPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || 'Could not save your login details.');
      }

      setAccess((current) => ({
        websiteUrl: current?.websiteUrl || '',
        websiteUsername: websiteUsername.trim(),
        websitePassword: websitePassword || current?.websitePassword || '',
        emailAddress: emailAddress.trim(),
        webmailUrl: current?.webmailUrl || '',
        emailPassword: emailPassword || current?.emailPassword || '',
      }));
      setWebsiteUsername(websiteUsername.trim());
      setEmailAddress(emailAddress.trim());
      setWebsitePassword('');
      setEmailPassword('');
      setEditing(false);
      setNotice('Your saved login details have been updated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save your login details.');
    } finally {
      setSaving(false);
    }
  };

  const cancelEditing = () => {
    setWebsiteUsername(access?.websiteUsername || '');
    setEmailAddress(access?.emailAddress || '');
    setWebsitePassword('');
    setEmailPassword('');
    setEditing(false);
    setError('');
  };

  const emailAccounts = mailboxes.filter((mailbox) => mailbox.emailAddress.trim());
  if (access?.emailAddress?.trim() && !emailAccounts.some((mailbox) => mailbox.emailAddress.toLowerCase() === access.emailAddress.toLowerCase())) {
    emailAccounts.push({ emailAddress: access.emailAddress, displayName: access.emailAddress });
  }

  const copy = async (label: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(''), 1800);
    } catch {
      setError('Clipboard access is unavailable. Select and copy the text instead.');
    }
  };

  const Credential = ({ label, value, keyName }: { label: string; value: string; keyName: string }) => (
    <div className="flex items-center gap-2 rounded-xl border border-black/[0.07] dark:border-white/[0.09] bg-black/[0.02] dark:bg-white/[0.03] px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#86868B]">{label}</div>
        <div className="mt-1 break-all font-mono text-xs text-[#1D1D1F] dark:text-[#F5F5F7]">
          {value ? (keyName.toLowerCase().includes('password') && !visible[keyName] ? '••••••••••••' : value) : 'Not provided'}
        </div>
      </div>
      {value && keyName.toLowerCase().includes('password') && (
        <button type="button" onClick={() => setVisible((current) => ({ ...current, [keyName]: !current[keyName] }))} className="text-[11px] font-semibold text-[#0071E3] hover:underline">
          {visible[keyName] ? 'Hide' : 'Show'}
        </button>
      )}
      {value && <button type="button" title={`Copy ${label}`} onClick={() => copy(label, value)} className="rounded-lg p-1.5 text-[#0071E3] hover:bg-[#0071E3]/10">
        {copied === label ? <Check size={14} /> : <Copy size={14} />}
      </button>}
    </div>
  );

  return (
    <div className="space-y-6 font-sans">
      <div className="border-b border-black/[0.06] dark:border-white/[0.08] pb-5">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[#0071E3]">Your account access</div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">Website &amp; email access</h1>
        <p className="mt-1 text-sm text-[#86868B]">Secure sign-in details shared with {client.company}.</p>
        <button
          type="button"
          onClick={() => {
            if (editing) cancelEditing();
            else {
              setEditing(true);
              setError('');
              setNotice('');
            }
          }}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-black/[0.08] dark:border-white/[0.12] px-4 py-2.5 text-sm font-semibold text-[#0071E3] hover:bg-[#0071E3]/[0.06]"
        >
          <Pencil size={15} />
          {editing ? 'Close editor' : 'Update saved logins'}
        </button>
      </div>
      {loading && <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.09] bg-white dark:bg-[#1C1C1E] p-6 text-sm text-[#86868B]">Loading access details…</div>}
      {error && <div role="alert" className="rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/[0.06] p-4 text-sm text-[#C53030] dark:text-[#FF6961]">{error}</div>}
      {notice && <div role="status" className="rounded-2xl border border-[#30D158]/25 bg-[#30D158]/[0.08] p-4 text-sm text-[#248A3D] dark:text-[#32D74B]">{notice}</div>}
      {editing && !loading && <form onSubmit={saveCredentials} className="space-y-5 rounded-3xl border border-[#0071E3]/20 bg-white dark:bg-[#1C1C1E] p-6">
        <div>
          <h2 className="font-semibold">Update saved login details</h2>
          <p className="mt-1 text-xs leading-relaxed text-[#86868B]">
            These changes update the credentials shown in your portal. Change passwords with your website or email provider first; this form does not change them there. Leave a password blank to keep the saved one.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block space-y-1.5 text-xs font-medium">
            <span>Back-office login email / username</span>
            <input
              value={websiteUsername}
              onChange={(event) => setWebsiteUsername(event.target.value)}
              autoComplete="username"
              maxLength={500}
              className="w-full rounded-xl border border-black/[0.12] dark:border-white/[0.14] bg-transparent px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block space-y-1.5 text-xs font-medium">
            <span>New back-office password</span>
            <input
              type="password"
              value={websitePassword}
              onChange={(event) => setWebsitePassword(event.target.value)}
              autoComplete="new-password"
              maxLength={2048}
              placeholder={access?.websitePassword ? 'Leave blank to keep saved password' : 'Enter password'}
              className="w-full rounded-xl border border-black/[0.12] dark:border-white/[0.14] bg-transparent px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block space-y-1.5 text-xs font-medium">
            <span>Email login address</span>
            <input
              type="email"
              value={emailAddress}
              onChange={(event) => setEmailAddress(event.target.value)}
              autoComplete="username"
              maxLength={500}
              className="w-full rounded-xl border border-black/[0.12] dark:border-white/[0.14] bg-transparent px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block space-y-1.5 text-xs font-medium">
            <span>New email password</span>
            <input
              type="password"
              value={emailPassword}
              onChange={(event) => setEmailPassword(event.target.value)}
              autoComplete="new-password"
              maxLength={2048}
              placeholder={access?.emailPassword ? 'Leave blank to keep saved password' : 'Enter password'}
              className="w-full rounded-xl border border-black/[0.12] dark:border-white/[0.14] bg-transparent px-3 py-2.5 text-sm"
            />
          </label>
        </div>
        {mailboxes.length > 0 && <p className="text-xs leading-relaxed text-[#86868B]">
          Your connected Hostinger inboxes use a separate secure connection. Updating the email login shown here does not change those inbox assignments or their provider passwords.
        </p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-[#0071E3] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
            <Save size={15} />
            {saving ? 'Saving…' : 'Save login details'}
          </button>
          <button type="button" onClick={cancelEditing} disabled={saving} className="inline-flex items-center gap-2 rounded-xl border border-black/[0.1] dark:border-white/[0.12] px-4 py-2.5 text-sm font-semibold">
            <X size={15} />
            Cancel
          </button>
        </div>
      </form>}
      {!loading && !error && !access && (
        <div className="rounded-2xl border border-dashed border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#1C1C1E] p-8 text-center">
          <KeyRound className="mx-auto mb-3 text-[#86868B]" size={28} />
          <h2 className="font-semibold">No access details yet</h2>
          <p className="mt-1 text-sm text-[#86868B]">Your project manager will add your website or email sign-in details here.</p>
        </div>
      )}
      {(access || mailboxes.length > 0) && (
        <div className="grid gap-5 lg:grid-cols-2">
          {access && <section className="space-y-4 rounded-3xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] p-6">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#0071E3]/10 text-[#0071E3]"><KeyRound size={19} /></div>
              <div><h2 className="font-semibold">Website back office</h2><p className="text-xs text-[#86868B]">Sign in to your site administration.</p></div>
            </div>
            <Credential label="Login email / username" value={access.websiteUsername} keyName="websiteUsername" />
            <Credential label="Password" value={access.websitePassword} keyName="websitePassword" />
            {access.websiteUrl ? <a href={access.websiteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#0071E3] px-4 py-3 text-sm font-semibold text-white hover:bg-[#0066CC]">
              Open website back office <ExternalLink size={15} />
            </a> : <p className="text-xs text-[#86868B]">The back-office link has not been added yet.</p>}
          </section>}

          <section className="space-y-4 rounded-3xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] p-6">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#30D158]/10 text-[#248A3D] dark:text-[#32D74B]"><Mail size={19} /></div>
              <div><h2 className="font-semibold">Email inbox</h2><p className="text-xs text-[#86868B]">Read and reply without leaving your client portal.</p></div>
            </div>
            {emailAccounts.length > 0
              ? emailAccounts.map((mailbox, index) => (
                <Credential
                  key={mailbox.emailAddress.toLowerCase()}
                  label={mailbox.displayName && mailbox.displayName !== mailbox.emailAddress
                    ? mailbox.displayName
                    : `Email ${index + 1}`}
                  value={mailbox.emailAddress}
                  keyName={`emailAddress-${index}`}
                />
              ))
              : <Credential label="Email address" value="" keyName="emailAddress" />}
            {access?.emailPassword
              ? <Credential label={`Email password${access.emailAddress ? ` · ${access.emailAddress}` : ''}`} value={access.emailPassword} keyName="emailPassword" />
              : mailboxes.length > 0
                ? <div className="rounded-xl border border-black/[0.07] dark:border-white/[0.09] bg-black/[0.02] dark:bg-white/[0.03] px-3 py-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#86868B]">Mailbox password</div>
                  <div className="mt-1 text-xs text-[#1D1D1F] dark:text-[#F5F5F7]">Managed through the secure Hostinger connection</div>
                </div>
                : <Credential label="Email password" value="" keyName="emailPassword" />}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={emailAccounts.length === 0} onClick={() => onNavigate('/portal/mail')} className="inline-flex items-center gap-2 rounded-xl bg-[#0071E3] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                Open inbox <Mail size={15} />
              </button>
              {access?.webmailUrl && <a href={access.webmailUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-black/[0.08] dark:border-white/[0.1] px-4 py-3 text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Open webmail <ExternalLink size={15} />
              </a>}
            </div>
            <p className="text-[11px] leading-relaxed text-[#86868B]">
              {mailboxes.length > 0 && !access?.emailPassword
                ? 'Your mailboxes use a secure Hostinger connection. No mailbox password is stored or exposed in this portal.'
                : 'Your mailbox password is encrypted in storage and sent only to your authenticated client session when this page is opened.'}
            </p>
          </section>
        </div>
      )}
    </div>
  );
}