import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, AlertCircle, CheckCircle2, KeyRound, Link2, Mail, Pencil, RefreshCw, Search, Send, ShieldCheck, Trash2, UserRound, X } from 'lucide-react';
import {
  assignClientMailboxAdmin, getClientMailboxesAdmin, getHostingerMailIntegrationAdmin,
  getHostingerMailOverviewAdmin, sendHostingerMailToClientAdmin,
  listHostingerMailboxesAdmin, removeClientMailboxAdmin, removeHostingerMailIntegrationAdmin,
  reassignClientMailboxAdmin, saveHostingerMailIntegrationAdmin, testHostingerMailIntegrationAdmin,
  updateClientMailboxAdmin, assignStaffMailboxAdmin, getStaffMailboxesAdmin,
  removeStaffMailboxAdmin, reassignStaffMailboxAdmin, updateStaffMailboxAdmin,
} from '../adminApi.js';
import { SearchAutocomplete } from './UserChrome.jsx';

const whatsappHref = value => {
  const digits = String(value || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent('Hello, I would like to discuss this with you.')}`;
};

export function CommunicationActionModal({ open, title, account, clientId, onClose, onSendMail, onWhatsApp, onCall }) {
  const [tab, setTab] = useState('mail');
  const [mailboxes, setMailboxes] = useState([]);
  const [senderMailboxId, setSenderMailboxId] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [mailBusy, setMailBusy] = useState(false);
  const [mailError, setMailError] = useState('');
  const [mailNotice, setMailNotice] = useState('');
  useEffect(() => {
    if (!open) return;
    setTab('mail');
    setSubject('');
    setMessage('');
    setMailError('');
    setMailNotice('');
    setMailboxes([]);
    setSenderMailboxId('');
    if (!clientId) return;
    let active = true;
    getClientMailboxesAdmin(clientId)
      .then(assignments => {
        if (!active) return;
        const enabled = assignments.filter(mailbox => mailbox.enabled !== false);
        setMailboxes(enabled);
        setSenderMailboxId(enabled[0]?.providerMailboxId || '');
      })
      .catch(error => {
        if (active) setMailError(error.message || 'Could not load the client’s assigned mailboxes.');
      });
    return () => { active = false; };
  }, [open, clientId]);
  if (!open) return null;
  const mailHref = account?.email ? `mailto:${account.email}` : '';
  const whatsapp = account?.phone ? whatsappHref(account.phone) : '';
  const sendEmail = async event => {
    event.preventDefault();
    if (!clientId || !senderMailboxId) return;
    setMailBusy(true);
    setMailError('');
    setMailNotice('');
    try {
      const result = await sendHostingerMailToClientAdmin(senderMailboxId, { subject, text: message });
      setMailNotice(`Email sent from ${result.from} to ${result.to}.`);
      setSubject('');
      setMessage('');
      onSendMail?.(account);
    } catch (error) {
      setMailError(error.message || 'Could not send email to the client.');
    } finally {
      setMailBusy(false);
    }
  };
  return createPortal(<div className="crm-profile-overlay" role="presentation" onClick={onClose}>
    <div className="crm-profile-modal crm-communication-modal crm-inline-61fc146f6b" role="dialog" aria-modal="true" aria-label={title || 'Communication actions'} onClick={e => e.stopPropagation()} >
      <div className="crm-profile-header-wrap"><div className="crm-profile-header-left"><div className="crm-profile-avatar-box crm-inline-8ccc74c40c" >✉</div><div className="crm-profile-title-block"><h3 className="crm-profile-user-name">{title || 'Contact'} </h3><div className="crm-profile-clearance-meta"><span className="crm-inline-95e927bf07">Communication</span></div></div></div><button type="button" className="crm-profile-close-btn" onClick={onClose} aria-label="Close communication actions"><X size={16} /></button></div>
      <div className="crm-profile-tabs-bar" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'mail'} className={`crm-profile-tab-button ${tab === 'mail' ? 'is-active' : ''}`} onClick={() => setTab('mail')}><Mail size={14} /><span>Email</span></button>
        <button type="button" role="tab" aria-selected={tab === 'whatsapp'} className={`crm-profile-tab-button ${tab === 'whatsapp' ? 'is-active' : ''}`} onClick={() => setTab('whatsapp')}><span className="crm-inline-1649404acb">W</span><span>WhatsApp</span></button>
        <button type="button" role="tab" aria-selected={tab === 'call'} className={`crm-profile-tab-button ${tab === 'call' ? 'is-active' : ''}`} onClick={() => setTab('call')}><span className="crm-inline-82c6714cd8">☎</span><span>Call</span></button>
      </div>
      <div className="crm-profile-content-scroll crm-inline-e4b0bfe8ab" >
        <div className="crm-inline-ec42375ef9">
          {tab === 'mail' && <>
            <form className="crm-mail-modal-compose" onSubmit={sendEmail}>
              <div className="crm-mail-modal-compose-heading"><Mail size={15}/><strong>Compose email to client</strong></div>
              {mailError && <div role="alert" className="crm-mail-admin-alert error">{mailError}</div>}
              {mailNotice && <div role="status" className="crm-mail-admin-alert success">{mailNotice}</div>}
              {clientId && mailboxes.length > 0
                ? <label className="crm-settings-field"><span>Send from</span><select required value={senderMailboxId} onChange={event => setSenderMailboxId(event.target.value)} className="crm-settings-select">{mailboxes.map(mailbox => <option key={mailbox.id} value={mailbox.providerMailboxId}>{mailbox.displayName || mailbox.emailAddress} · {mailbox.emailAddress}</option>)}</select></label>
                : <div className="crm-mail-admin-callout">{clientId ? 'Assign an active Hostinger mailbox to this client before sending email.' : 'Hostinger sending is available from a client profile.'}</div>}
              <label className="crm-settings-field"><span>To</span><input type="email" value={account?.email || ''} readOnly placeholder="No client email address available" className="crm-settings-input"/></label>
              <label className="crm-settings-field"><span>Subject</span><input required maxLength={200} value={subject} onChange={event => setSubject(event.target.value)} className="crm-settings-input"/></label>
              <label className="crm-settings-field"><span>Message</span><textarea required maxLength={20000} rows={6} value={message} onChange={event => setMessage(event.target.value)} className="crm-settings-input crm-mail-modal-compose-message"/></label>
              <div className="crm-mail-modal-compose-actions">
                {mailHref && <a className="crm-mail-secondary" href={mailHref} onClick={() => onSendMail?.(account)}>Open in default mail app</a>}
                <button type="submit" className="crm-mail-primary" disabled={!senderMailboxId || !account?.email || mailBusy || !subject.trim() || !message.trim()}><Send size={14}/>{mailBusy ? 'Sending…' : 'Send email'}</button>
              </div>
            </form>
          </>}
          {tab === 'whatsapp' && <>
            <div className="crm-cred-card"><div className="crm-cred-card-header"><div className="crm-cred-card-header-left"><span className="crm-inline-47ecaff778" /> <span>Chat on WhatsApp</span></div></div><div className="crm-cred-field"><div className="crm-cred-label"><span>Phone number</span></div><div className="crm-cred-value-box"><span className="crm-cred-value-text">{account?.phone || 'No phone number available'}</span></div></div><div className="crm-cred-actions"><button type="button" className="crm-mail-primary crm-inline-9034c42064"  disabled={!whatsapp} onClick={() => { onWhatsApp?.(account); onClose(); window.open(whatsapp, '_blank', 'noopener,noreferrer'); }}>Open WhatsApp</button></div></div>
          </>}
          {tab === 'call' && <>
            <div className="crm-cred-card"><div className="crm-cred-card-header"><div className="crm-cred-card-header-left"><span className="crm-inline-8109c4adf4" /> <span>Make a call</span></div></div><div className="crm-cred-field"><div className="crm-cred-label"><span>Phone number</span></div><div className="crm-cred-value-box"><span className="crm-cred-value-text">{account?.phone || 'No phone number available'}</span></div></div><div className="crm-cred-actions"><a className="crm-mail-primary crm-inline-a5a75c69f6"  href={account?.phone ? `tel:${account.phone}` : '#'} onClick={() => onCall?.(account)}>{account?.phone ? 'Call now' : 'Phone unavailable'}</a></div></div>
          </>}
        </div>
      </div>
    </div>
  </div>, document.body);
}

const statusCopy = { connected: 'Connected', connection_error: 'Connection error', not_configured: 'Not configured' };
const dateLabel = value => value ? new Date(value).toLocaleString() : 'Not tested';

export function HostingerMailSettings({ onChanged }) {
  const [status, setStatus] = useState(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const refresh = async () => {
    setError('');
    try { const d = await getHostingerMailIntegrationAdmin(); setStatus(d.integration || d.config || (typeof d.status === 'object' ? d.status : d)); }
    catch (e) { setError(e.message || 'Could not load Hostinger Mail settings.'); }
  };
  useEffect(() => { void refresh(); }, []);
  const run = async action => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (action === 'save') {
        if (!token.trim()) throw new Error('Enter an API token before saving.');
        const result = await saveHostingerMailIntegrationAdmin(token.trim());
        setToken('');
        const domain = result.integration?.domain;
        setMessage(domain
          ? `${domain} connected. Existing email-order connections were preserved.`
          : 'Hostinger Mail API token saved and validated.');
      }
      if (action === 'test') { const d = await testHostingerMailIntegrationAdmin(token.trim() || undefined); setMessage(d.integration?.domain ? `${d.integration.domain} connection verified.` : d.message || 'Connection test completed.'); }
      if (action === 'remove') { if (!window.confirm('Remove the Hostinger Mail API configuration? Existing mailbox assignments will remain, but mail access may stop.')) return; await removeHostingerMailIntegrationAdmin(); setToken(''); setMessage('Integration configuration removed.'); }
      await refresh();
      onChanged?.();
    } catch (e) { setError(e.message || 'The request failed.'); }
    finally { setBusy(false); }
  };
  const configured = Boolean(status?.configured);
  const connected = status?.status === 'connected';
  return <section className="crm-settings-panel" aria-label="Hostinger Mail API configuration">
    <div className="crm-settings-section-head"><div><h3><Mail size={17}/> Hostinger Mail API</h3><p>Each Hostinger email order needs its own Mail API token. Add each order here; connecting one preserves the others.</p></div><span className={`crm-status-pill ${connected?'saved':'unsaved'}`}><span className="crm-status-pulse" style={{background:connected?'#30D158':undefined}}/>{statusCopy[status?.status] || 'Checking status'}</span></div>
    {error && <div role="alert" className="crm-mail-admin-alert error"><AlertCircle size={16}/>{error}</div>}
    {message && <div role="status" className="crm-mail-admin-alert success"><CheckCircle2 size={16}/>{message}</div>}
    <div className="crm-mail-admin-status"><div><span>Connected email orders</span><strong>{status?.connections?.length ?? (configured ? 1 : 0)}</strong></div><div><span>Hostinger mailboxes</span><strong>{status?.mailboxCount ?? '—'}</strong></div><div><span>Last tested</span><strong>{dateLabel(status?.lastTestedAt)}</strong></div><div><span>Last successful</span><strong>{dateLabel(status?.lastSuccessAt)}</strong></div></div>
    {status?.connections?.length > 0 && <div className="crm-mail-admin-callout"><ShieldCheck size={18}/><span>Connected orders: {status.connections.map(connection => `${connection.domain || 'Unknown domain'} (${connection.mailboxCount} mailboxes)`).join(' · ')}</span></div>}
    <div className="crm-mail-admin-callout"><ShieldCheck size={18}/><span>Create the token in that email order’s Agentic Mail → API access settings. Tokens are stored by the backend and never returned to this page.</span></div>
    <label className="crm-settings-field"><span>{configured?'Add or replace an email-order token':'Email-order API token'}</span><input type="password" autoComplete="new-password" value={token} onChange={e=>setToken(e.target.value)} placeholder="Paste Hostinger Mail API token" className="crm-settings-input" /></label>
    <div className="crm-mail-admin-actions"><button type="button" disabled={busy||!token.trim()} onClick={()=>void run('save')} className="crm-mail-primary">{busy?'Connecting…':configured?'Connect email order':'Connect and validate token'}</button><button type="button" disabled={busy} onClick={()=>void run('test')} className="crm-mail-secondary"><RefreshCw size={14}/>{busy?'Working…':'Test connection'}</button>{configured&&<button type="button" disabled={busy} onClick={()=>void run('remove')} className="crm-mail-danger"><Trash2 size={14}/>Remove all connections</button>}</div>
  </section>;
}

export function ClientEmailAccounts({ client, clients = [] }) {
  const clientId = String(client?.id || '');
  const [assignments, setAssignments] = useState([]);
  const [providerMailboxes, setProviderMailboxes] = useState([]);
  const [selectedResource, setSelectedResource] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');
  const [transferTarget, setTransferTarget] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refresh = async () => {
    setError('');
    try { const [assigned, all] = await Promise.all([getClientMailboxesAdmin(clientId), listHostingerMailboxesAdmin()]); setAssignments(assigned); setProviderMailboxes(all); }
    catch (e) { setError(e.message || 'Could not load client email accounts.'); }
  };
  useEffect(() => { if (clientId) void refresh(); }, [clientId]);
  const available = providerMailboxes.filter(m => !m.assignedClientId || String(m.assignedClientId) === clientId);
  const add = async e => {
    e.preventDefault(); if (!selectedResource) return;
    setBusy(true); setError(''); setNotice('');
    try { await assignClientMailboxAdmin(clientId, { providerMailboxId: selectedResource, displayName: displayName.trim() || (providerMailboxes.find(m=>m.resourceId===selectedResource)?.address || ''), enabled: true }); setSelectedResource(''); setDisplayName(''); await refresh(); setNotice('Mailbox access assigned. No Hostinger mailbox was created.'); }
    catch (err) { setError(err.message || 'Could not assign mailbox.'); }
    finally { setBusy(false); }
  };
  const update = async (a, patch) => { setBusy(true); setError(''); try { await updateClientMailboxAdmin(clientId, a.id, patch); await refresh(); return true; } catch(e) { setError(e.message || 'Could not update mailbox access.'); return false; } finally { setBusy(false); } };
  const saveDisplayName = async a => {
    const nextName = editingName.trim();
    if (!nextName || nextName.length > 191) { setError('Enter a display name of 1 to 191 characters.'); return; }
    if (await update(a, { displayName: nextName })) {
      setEditingId('');
      setNotice('Mailbox display name updated.');
    }
  };
  const remove = async a => { if (!window.confirm(`Remove ${a.emailAddress} access from ${client.name || client.company || 'this client'}? This removes only the CRM assignment, not the Hostinger mailbox.`)) return; setBusy(true); setError(''); try { await removeClientMailboxAdmin(clientId,a.id); await refresh(); setNotice('Client mailbox access removed. The Hostinger mailbox was not deleted.'); } catch(e) { setError(e.message || 'Could not remove access.'); } finally { setBusy(false); } };
  const transfer = async a => {
    const target = transferTarget[a.id];
    const clientName = clients.find(c=>String(c.id)===String(target))?.name || clients.find(c=>String(c.id)===String(target))?.company || target;
    if (!target || !window.confirm(`Transfer ${a.emailAddress} to ${clientName}? ${client.name || client.company} will immediately lose access. This moves the CRM assignment only; it does not create or delete a Hostinger mailbox.`)) return;
    setBusy(true); setError('');
    try { await reassignClientMailboxAdmin(a.id,target,a.displayName); await refresh(); setTransferTarget(t=>({...t,[a.id]:''})); setNotice(`Mailbox access transferred to ${clientName}.`); }
    catch(e) { setError(e.message || 'Could not transfer mailbox access.'); }
    finally { setBusy(false); }
  };
  return <section className="crm-email-accounts" aria-label="Client email accounts">
    <div className="crm-email-accounts-head"><div><div className="crm-email-eyebrow"><UserRound size={13}/> Super Admin · Client access</div><h3>Email Accounts</h3><p>Assign existing Hostinger mailboxes to {client.name || client.company || 'this client'}.</p></div><button type="button" onClick={()=>void refresh()} disabled={busy} className="crm-mail-icon" aria-label="Refresh mailbox assignments"><RefreshCw size={15}/></button></div>
    {error&&<div role="alert" className="crm-mail-admin-alert error"><AlertCircle size={15}/>{error}</div>}{notice&&<div role="status" className="crm-mail-admin-alert success"><CheckCircle2 size={15}/>{notice}</div>}
    {assignments.length ? <div className="crm-email-account-list">{assignments.map(a=><div className="crm-email-assignment" key={a.id}>
      <div className="crm-email-ident">
        <div className="crm-email-icon"><Mail size={16}/></div>
        <div className="crm-email-info">
          {editingId === a.id
            ? <div className="flex flex-wrap items-center gap-1"><input aria-label={`Display name for ${a.emailAddress}`} autoFocus maxLength={191} value={editingName} onChange={e=>setEditingName(e.target.value)} className="crm-settings-input" disabled={busy}/><button type="button" onClick={()=>void saveDisplayName(a)} disabled={busy} className="crm-mail-secondary">Save</button><button type="button" aria-label="Cancel display name edit" onClick={()=>setEditingId('')} disabled={busy} className="crm-mail-icon"><X size={14}/></button></div>
            : <div className="flex items-center gap-2"><strong>{a.displayName || a.emailAddress}</strong><button type="button" aria-label={`Edit display name for ${a.emailAddress}`} title="Edit display name" disabled={busy} onClick={()=>{setEditingId(a.id);setEditingName(a.displayName || a.emailAddress);setError('');setNotice('');}} className="crm-mail-icon"><Pencil size={13}/></button></div>}
          <span>{a.emailAddress}</span>
        </div>
        <span className={`crm-email-state ${a.enabled?'enabled':'disabled'}`}>{a.enabled?'Enabled':'Disabled'}</span>
      </div>
      <div className="crm-email-assignment-actions"><label><input type="checkbox" checked={Boolean(a.enabled)} disabled={busy} onChange={e=>void update(a,{enabled:e.target.checked})}/> Portal access</label><select value={transferTarget[a.id] || ''} disabled={busy} onChange={e=>setTransferTarget(t=>({...t,[a.id]:e.target.value}))}><option value="">Transfer to client…</option>{clients.filter(c=>String(c.id)!==clientId).map(c=><option key={c.id} value={c.id}>{c.name || c.company || c.id}</option>)}</select><button type="button" disabled={busy||!transferTarget[a.id]} onClick={()=>void transfer(a)} className="crm-mail-secondary">Transfer</button><button type="button" disabled={busy} onClick={()=>void remove(a)} className="crm-mail-danger"><Trash2 size={13}/>Remove access</button></div>
    </div>)}</div> : <div className="crm-email-empty"><Mail size={21}/><strong>No mailbox access assigned</strong><span>Assigning access never creates or deletes a mailbox with Hostinger.</span></div>}
    <form onSubmit={add} className="crm-email-assign-form"><div className="crm-email-form-title"><KeyRound size={15}/> Assign an existing mailbox</div><div className="crm-email-form-grid"><label className="crm-settings-field"><span>Available mailbox</span><select required value={selectedResource} onChange={e=>setSelectedResource(e.target.value)} className="crm-settings-select"><option value="">Choose mailbox</option>{available.map(m=><option key={m.resourceId} value={m.resourceId}>{m.address}{m.assignedClientId===clientId?' (already assigned)':''}</option>)}</select></label><label className="crm-settings-field"><span>Display name</span><input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="e.g. Project team" className="crm-settings-input"/></label><button type="submit" disabled={busy||!selectedResource} className="crm-mail-primary">{busy?'Saving…':'Assign mailbox'}</button></div><p>Mailbox provisioning and billing remain managed in Hostinger. This controls portal access only.</p></form>
  </section>;
}

export function StaffEmailAccounts({ staff, staffUsers = [] }) {
  const staffId = String(staff?.id || '');
  const [assignments, setAssignments] = useState([]);
  const [providerMailboxes, setProviderMailboxes] = useState([]);
  const [selectedResource, setSelectedResource] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');
  const [transferTarget, setTransferTarget] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refresh = async () => {
    setError('');
    try { const [assigned, all] = await Promise.all([getStaffMailboxesAdmin(staffId), listHostingerMailboxesAdmin()]); setAssignments(assigned); setProviderMailboxes(all); }
    catch (e) { setError(e.message || 'Could not load staff email accounts.'); }
  };
  useEffect(() => { if (staffId) void refresh(); }, [staffId]);
  const available = providerMailboxes.filter(m => !m.assignedStaffId || String(m.assignedStaffId) === staffId);
  const add = async e => {
    e.preventDefault(); if (!selectedResource) return;
    setBusy(true); setError(''); setNotice('');
    try { await assignStaffMailboxAdmin(staffId, { providerMailboxId: selectedResource, displayName: displayName.trim() || (providerMailboxes.find(m=>m.resourceId===selectedResource)?.address || ''), enabled: true }); setSelectedResource(''); setDisplayName(''); await refresh(); setNotice('Mailbox access assigned to this staff account. No Hostinger mailbox was created.'); }
    catch (err) { setError(err.message || 'Could not assign mailbox.'); }
    finally { setBusy(false); }
  };
  const update = async (a, patch) => { setBusy(true); setError(''); try { await updateStaffMailboxAdmin(staffId, a.id, patch); await refresh(); return true; } catch(e) { setError(e.message || 'Could not update mailbox access.'); return false; } finally { setBusy(false); } };
  const saveDisplayName = async a => {
    const nextName = editingName.trim();
    if (!nextName || nextName.length > 191) { setError('Enter a display name of 1 to 191 characters.'); return; }
    if (await update(a, { displayName: nextName })) { setEditingId(''); setNotice('Mailbox display name updated.'); }
  };
  const remove = async a => { if (!window.confirm(`Remove ${a.emailAddress} access from ${staff.name || 'this staff account'}? This only removes the CRM assignment, not the Hostinger mailbox.`)) return; setBusy(true); setError(''); try { await removeStaffMailboxAdmin(staffId, a.id); await refresh(); setNotice('Staff mailbox access removed. The Hostinger mailbox was not deleted.'); } catch(e) { setError(e.message || 'Could not remove access.'); } finally { setBusy(false); } };
  const transfer = async a => {
    const target = transferTarget[a.id];
    const targetName = staffUsers.find(s => String(s.id) === String(target))?.name || target;
    if (!target || !window.confirm(`Transfer ${a.emailAddress} to ${targetName}? ${staff.name || 'This staff account'} will immediately lose access. This moves the CRM assignment only; it does not create or delete a Hostinger mailbox.`)) return;
    setBusy(true); setError('');
    try { await reassignStaffMailboxAdmin(a.id, target, a.displayName); await refresh(); setTransferTarget(t => ({ ...t, [a.id]: '' })); setNotice(`Mailbox access transferred to ${targetName}.`); }
    catch(e) { setError(e.message || 'Could not transfer mailbox access.'); }
    finally { setBusy(false); }
  };
  return <section className="crm-email-accounts" aria-label="Staff email accounts">
    <div className="crm-email-accounts-head"><div><div className="crm-email-eyebrow"><UserRound size={13}/> Staff access</div><h3>Email Accounts</h3><p>Assign existing Hostinger mailboxes to {staff.name || 'this staff account'}.</p></div><button type="button" onClick={()=>void refresh()} disabled={busy} className="crm-mail-icon" aria-label="Refresh mailbox assignments"><RefreshCw size={15}/></button></div>
    {error && <div role="alert" className="crm-mail-admin-alert error"><AlertCircle size={15}/>{error}</div>}{notice && <div role="status" className="crm-mail-admin-alert success"><CheckCircle2 size={15}/>{notice}</div>}
    {assignments.length ? <div className="crm-email-account-list">{assignments.map(a => <div className="crm-email-assignment" key={a.id}><div className="crm-email-ident"><div className="crm-email-icon"><Mail size={16}/></div><div className="crm-email-info">{editingId === a.id ? <div className="flex flex-wrap items-center gap-1"><input aria-label={`Display name for ${a.emailAddress}`} autoFocus maxLength={191} value={editingName} onChange={e=>setEditingName(e.target.value)} className="crm-settings-input" disabled={busy}/><button type="button" onClick={()=>void saveDisplayName(a)} disabled={busy} className="crm-mail-secondary">Save</button><button type="button" aria-label="Cancel display name edit" onClick={()=>setEditingId('')} disabled={busy} className="crm-mail-icon"><X size={14}/></button></div> : <div className="flex items-center gap-2"><strong>{a.displayName || a.emailAddress}</strong><button type="button" aria-label={`Edit display name for ${a.emailAddress}`} title="Edit display name" disabled={busy} onClick={()=>{setEditingId(a.id);setEditingName(a.displayName || a.emailAddress);setError('');setNotice('');}} className="crm-mail-icon"><Pencil size={13}/></button></div>}{<span>{a.emailAddress}</span>}</div><span className={`crm-email-state ${a.enabled?'enabled':'disabled'}`}>{a.enabled?'Enabled':'Disabled'}</span></div><div className="crm-email-assignment-actions"><label><input type="checkbox" checked={Boolean(a.enabled)} disabled={busy} onChange={e=>void update(a,{enabled:e.target.checked})}/> Staff access</label><select value={transferTarget[a.id] || ''} disabled={busy} onChange={e=>setTransferTarget(t=>({...t,[a.id]:e.target.value}))}><option value="">Transfer to staff…</option>{staffUsers.filter(s=>String(s.id)!==staffId).map(s=><option key={s.id} value={s.id}>{s.name || s.id}{s.role ? ` · ${s.role}` : ''}</option>)}</select><button type="button" disabled={busy||!transferTarget[a.id]} onClick={()=>void transfer(a)} className="crm-mail-secondary">Transfer</button><button type="button" disabled={busy} onClick={()=>void remove(a)} className="crm-mail-danger"><Trash2 size={13}/>Remove access</button></div></div>)}</div> : <div className="crm-email-empty"><Mail size={21}/><strong>No mailbox access assigned</strong><span>Assigning access never creates or deletes a mailbox with Hostinger.</span></div>}
    <form onSubmit={add} className="crm-email-assign-form"><div className="crm-email-form-title"><KeyRound size={15}/> Assign an existing mailbox</div><div className="crm-email-form-grid"><label className="crm-settings-field"><span>Available mailbox</span><select required value={selectedResource} onChange={e=>setSelectedResource(e.target.value)} className="crm-settings-select"><option value="">Choose mailbox</option>{available.map(m=><option key={m.resourceId} value={m.resourceId}>{m.address}{m.assignedStaffId===staffId?' (already assigned)':''}</option>)}</select></label><label className="crm-settings-field"><span>Display name</span><input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="e.g. Team inbox" className="crm-settings-input"/></label><button type="submit" disabled={busy||!selectedResource} className="crm-mail-primary">{busy?'Saving…':'Assign mailbox'}</button></div><p>Mailbox provisioning and billing remain managed in Hostinger. This controls staff access only.</p></form>
  </section>;
}
const relative = value => {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Never';
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return date.toLocaleDateString();
};
const clientLabel = c => c ? (c.company || c.clientCompany || c.name || c.clientName || c.email || c.id || c.clientId) : '';

export function HostingerMailboxMonitor({ refreshKey = 0 }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [assigning, setAssigning] = useState({});

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getHostingerMailOverviewAdmin()); }
    catch (e) { setError(e.message || 'Could not load connected mailboxes.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(t); }, [notice]);

  const mailboxes = useMemo(() => data?.mailboxes || [], [data]);
  const clients = data?.clients || [];
  const configured = Boolean(data?.integration?.configured);
  const summary = useMemo(() => ({
    total: mailboxes.filter(m => m.inHostinger !== false).length,
    assigned: mailboxes.filter(m => m.assignment).length,
    enabled: mailboxes.filter(m => m.assignment?.enabled).length,
    unassigned: mailboxes.filter(m => !m.assignment && m.inHostinger !== false).length,
    attention: mailboxes.filter(m => m.inHostinger === false || (m.assignment && (!m.assignment.enabled || !m.assignment.portalActive))).length,
  }), [mailboxes]);
  const visible = mailboxes.filter(m => {
    const text = `${m.address} ${m.resourceId} ${clientLabel(m.assignment)} ${m.assignment?.clientEmail || ''} ${m.assignment?.displayName || ''}`.toLowerCase();
    if (query.trim() && !text.includes(query.trim().toLowerCase())) return false;
    if (filter === 'assigned') return Boolean(m.assignment);
    if (filter === 'unassigned') return !m.assignment && m.inHostinger !== false;
    if (filter === 'attention') return m.inHostinger === false || (m.assignment && (!m.assignment.enabled || !m.assignment.portalActive));
    return true;
  });

  const act = async (key, fn, success) => {
    setBusy(key); setError(''); setNotice('');
    try { await fn(); setNotice(success); await load(); }
    catch (e) { setError(e.message || 'The request failed.'); }
    finally { setBusy(''); }
  };
  const assign = m => {
    const form = assigning[m.resourceId] || {};
    if (!form.clientId) return;
    const target = clients.find(c => c.id === form.clientId);
    const displayName = (form.displayName || '').trim() || m.address;
    return act(m.resourceId, async () => {
      if (m.assignment) await reassignClientMailboxAdmin(m.assignment.id, form.clientId, displayName);
      else await assignClientMailboxAdmin(form.clientId, { providerMailboxId: m.resourceId, displayName, enabled: true });
      setAssigning(a => ({ ...a, [m.resourceId]: undefined }));
    }, `${m.address} ${m.assignment ? 'transferred' : 'assigned'} to ${clientLabel(target)}.`);
  };
  const toggle = m => act(m.resourceId, () => updateClientMailboxAdmin(m.assignment.clientId, m.assignment.id, { enabled: !m.assignment.enabled }), `Portal access ${m.assignment.enabled ? 'paused' : 'enabled'} for ${m.address}.`);
  const unassign = m => {
    if (!window.confirm(`Remove ${clientLabel(m.assignment)}'s access to ${m.address}? The Hostinger mailbox and its email are not deleted.`)) return;
    return act(m.resourceId, () => removeClientMailboxAdmin(m.assignment.clientId, m.assignment.id), `Access to ${m.address} removed. The Hostinger mailbox was not changed.`);
  };
  const status = m => {
    if (m.inHostinger === false) return ['danger', 'Missing in Hostinger'];
    if (!m.assignment) return ['idle', 'Unassigned'];
    if (!m.assignment.enabled) return ['warn', 'Access paused'];
    if (!m.assignment.portalActive) return ['warn', 'Client portal inactive'];
    return ['ok', 'Live in portal'];
  };

  return <section className="crm-settings-panel crm-mail-monitor" aria-label="Connected mailboxes">
    <div className="crm-settings-section-head">
      <div><h3><Link2 size={17}/> Mailboxes &amp; client assignments</h3><p>Every mailbox you created in Hostinger, which client portal account uses it, and whether it is live. Clients use their mailboxes to email anyone in their business; you only distribute and monitor access.</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="crm-mail-secondary" aria-label="Refresh connected mailboxes"><RefreshCw size={14} className={loading ? 'crm-spin' : ''}/>{loading ? 'Syncing…' : 'Sync with Hostinger'}</button>
    </div>
    {error && <div role="alert" className="crm-mail-admin-alert error"><AlertCircle size={16}/>{error}</div>}
    {data?.providerError && <div role="alert" className="crm-mail-admin-alert error"><AlertCircle size={16}/>Hostinger could not be reached: {data.providerError}. Showing saved assignments only.</div>}
    {notice && <div role="status" className="crm-mail-admin-alert success"><CheckCircle2 size={16}/>{notice}</div>}
    <div className="crm-mail-admin-status">
      <div><span>Hostinger mailboxes</span><strong>{data ? summary.total : '—'}</strong></div>
      <div><span>Assigned to clients</span><strong>{data ? summary.assigned : '—'}</strong></div>
      <div><span>Live in portal</span><strong>{data ? summary.enabled : '—'}</strong></div>
      <div><span>Unassigned</span><strong>{data ? summary.unassigned : '—'}</strong></div>
      <div><span>Need attention</span><strong className={summary.attention ? 'crm-mail-monitor-warn-text' : ''}>{data ? summary.attention : '—'}</strong></div>
    </div>
    {!loading && data && !configured && !mailboxes.length ? <div className="crm-email-empty"><KeyRound size={21}/><strong>Connect the Hostinger Mail API first</strong><span>Save your Hostinger Mail API token above. Mailboxes you create in Hostinger will then appear here, ready to assign to client portal accounts.</span></div> : <>
      <div className="crm-mail-monitor-toolbar">
        <label className="crm-mail-monitor-search"><Search size={14}/><SearchAutocomplete
          value={query}
          onChange={setQuery}
          placeholder="Search mailbox, client or resource ID"
          className=""
          style={{ flex: 1, minWidth: 0 }}
          inputProps={{ 'aria-label': 'Search mailboxes' }}
          buildSuggestions={(searchTerm) => visible.filter((item) => [
            item.address, item.resourceId, item.assignment?.displayName, item.assignment?.clientName, item.assignment?.clientEmail,
          ].some((value) => String(value || '').toLowerCase().includes(searchTerm.toLowerCase())))
            .slice(0, 8).map((item) => ({
              key: item.resourceId,
              value: item.address || item.resourceId,
              label: item.address || item.resourceId,
              meta: [item.assignment?.clientName, item.resourceId].filter(Boolean).join(' · '),
            }))}
        /></label>
        <div className="crm-mail-monitor-filters" role="tablist" aria-label="Filter mailboxes">
          {[['all', 'All'], ['assigned', 'Assigned'], ['unassigned', 'Unassigned'], ['attention', 'Needs attention']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
      </div>
      {loading && !data ? <div className="crm-email-empty"><RefreshCw size={21} className="crm-spin"/><strong>Loading mailboxes from Hostinger…</strong></div>
        : !visible.length ? <div className="crm-email-empty"><Mail size={21}/><strong>{mailboxes.length ? 'No mailboxes match this view' : 'No mailboxes found in Hostinger'}</strong><span>{mailboxes.length ? 'Try another search or filter.' : 'Create a mailbox in your Hostinger panel, then sync to see it here.'}</span></div>
        : <div className="crm-mail-monitor-list">{visible.map(m => {
          const [tone, label] = status(m);
          const form = assigning[m.resourceId];
          const rowBusy = busy === m.resourceId;
          return <div key={m.resourceId} className="crm-mail-monitor-row">
            <div className="crm-mail-monitor-main">
              <div className="crm-mail-monitor-mailbox"><div className="crm-email-icon"><Mail size={16}/></div><div><strong>{m.address || 'Unknown address'}</strong><span>{m.resourceId}{m.assignment?.displayName && m.assignment.displayName !== m.address ? ` · “${m.assignment.displayName}”` : ''}</span></div></div>
              <div className="crm-mail-monitor-client">{m.assignment ? <><UserRound size={14}/><div><strong>{clientLabel(m.assignment)}</strong><span>{m.assignment.clientEmail || m.assignment.clientName}</span></div></> : <span className="crm-mail-monitor-muted">Not assigned to a client</span>}</div>
              <div className="crm-mail-monitor-activity">{m.assignment && m.activity ? <><span><Activity size={12}/> Opened {relative(m.activity.lastOpenedAt)}</span><span>Sent {m.activity.sentLast30Days ?? 0} in 30 days</span></> : <span className="crm-mail-monitor-muted">{m.assignment ? 'Usage activity unavailable' : '—'}</span>}</div>
              <span className={`crm-mail-monitor-pill ${tone}`}>{label}</span>
            </div>
            <div className="crm-mail-monitor-actions">
              {m.inHostinger !== false && <button type="button" disabled={rowBusy} className="crm-mail-primary" onClick={() => setAssigning(a => ({ ...a, [m.resourceId]: form ? undefined : { clientId: '', displayName: m.assignment?.displayName || '' } }))}>{form ? 'Cancel' : m.assignment ? 'Transfer' : 'Assign to client'}</button>}
              {m.assignment && <label className="crm-mail-monitor-toggle"><input type="checkbox" checked={m.assignment.enabled} disabled={rowBusy} onChange={() => void toggle(m)}/> Portal access</label>}
              {m.assignment && <button type="button" disabled={rowBusy} className="crm-mail-danger" onClick={() => void unassign(m)}><Trash2 size={13}/>Remove access</button>}
            </div>
            {form && <div className="crm-mail-monitor-assign">
              <label className="crm-settings-field"><span>{m.assignment ? 'Transfer to client' : 'Client portal account'}</span><select value={form.clientId} onChange={e => setAssigning(a => ({ ...a, [m.resourceId]: { ...form, clientId: e.target.value } }))} className="crm-settings-select"><option value="">Choose client…</option>{clients.filter(c => c.id !== m.assignment?.clientId).map(c => <option key={c.id} value={c.id}>{clientLabel(c)}{c.email ? ` — ${c.email}` : ''}{c.portalActive ? '' : ' (portal inactive)'}</option>)}</select></label>
              <label className="crm-settings-field"><span>Display name (shown as sender)</span><input value={form.displayName} onChange={e => setAssigning(a => ({ ...a, [m.resourceId]: { ...form, displayName: e.target.value } }))} placeholder={m.address} maxLength={191} className="crm-settings-input"/></label>
              <button type="button" disabled={rowBusy || !form.clientId} onClick={() => void assign(m)} className="crm-mail-primary">{rowBusy ? 'Saving…' : m.assignment ? 'Transfer mailbox' : 'Assign mailbox'}</button>
              {m.assignment && <p className="crm-mail-monitor-muted">Transferring moves portal access to the new client. Saved Codex drafts and blocked senders of the previous client are removed; email in Hostinger is untouched.</p>}
            </div>}
          </div>;
        })}</div>}
    </>}
  </section>;
}

export function HostingerMailWorkspace() {
  const [refreshKey, setRefreshKey] = useState(0);
  return <div className="crm-mail-workspace">
    <HostingerMailSettings onChanged={() => setRefreshKey(k => k + 1)}/>
    <HostingerMailboxMonitor refreshKey={refreshKey}/>
  </div>;
}
