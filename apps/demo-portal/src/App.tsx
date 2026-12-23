import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { api, type ChatResponse, type Proposal } from './api';

interface Message { role: 'user' | 'assistant'; text: string; meta?: ChatResponse }

const KIND_LABEL: Record<Proposal['kind'], string> = {
  record_update: 'Update record fields',
  flow_escalation: 'Run flow: HAL Escalate Case',
  apex_close_case: 'Run Apex action: close case',
  apex_resolve_request: 'Run Apex action: resolve service request',
};

const EXAMPLES = [
  'Which high-priority cases are still open and were reported more than 7 days ago?',
  'Summarize case 00001042 and recommend next steps.',
  'Lower the priority of case 00001026 to Low, the customer found a workaround.',
];

const SERVICE_REQUEST_EXAMPLES = [
  'Which service requests are open, and which of them are overdue?',
  'The meeting room screen is needed for a customer visit tomorrow. Raise that request to Critical.',
];

/** Very small, safe Markdown subset: tables, bold, line breaks. Everything is rendered as text nodes. */
function Answer({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: ReactElement[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim().startsWith('|') && lines[i + 1]?.includes('---')) {
      const rows: string[][] = [];
      let j = i;
      while (j < lines.length && lines[j]!.trim().startsWith('|')) {
        if (!/^\s*\|?[\s:|-]+\|?\s*$/.test(lines[j]!)) {
          rows.push(lines[j]!.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        }
        j++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <table key={i}>
          <thead><tr>{head?.map((c, k) => <th key={k}>{strip(c)}</th>)}</tr></thead>
          <tbody>{body.map((r, k) => <tr key={k}>{r.map((c, m) => <td key={m}>{strip(c)}</td>)}</tr>)}</tbody>
        </table>,
      );
      i = j - 1;
    } else if (line.trim()) {
      blocks.push(<p key={i}>{renderBold(line)}</p>);
    }
  }
  return <div className="answer">{blocks}</div>;
}
const strip = (s: string) => s.replace(/\*\*/g, '');
function renderBold(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, k) => (part.startsWith('**') && part.endsWith('**') ? <strong key={k}>{part.slice(2, -2)}</strong> : <span key={k}>{part}</span>));
}

function ProposalCard({ p, onDecided }: { p: Proposal; onDecided: () => void }) {
  const [reviewed, setReviewed] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = Object.keys(p.changes);
  async function decide(action: 'approve' | 'reject') {
    setWorking(true);
    setError(null);
    try {
      const r = action === 'approve' ? await api.approve(p.id) : await api.reject(p.id, 'Rejected in web app');
      if (r.status === 'failed') setError(String((r.result as { message?: string } | undefined)?.message ?? 'Execution failed'));
      onDecided();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className={`card status-${p.status}`}>
      <div className="card-head">
        <strong>{KIND_LABEL[p.kind]}</strong>
        <span className="pill">{p.status}</span>
      </div>
      <div className="muted">{p.record} · expires {new Date(p.expiresAt).toLocaleTimeString()}</div>
      <table className="diff">
        <thead><tr><th>Field</th><th>Now</th><th>Proposed</th></tr></thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f}><td>{f}</td><td>{p.before[f] === undefined ? '-' : String(p.before[f] ?? '(empty)')}</td><td><strong>{String(p.changes[f] ?? '(empty)')}</strong></td></tr>
          ))}
        </tbody>
      </table>
      <div className="rationale"><span className="muted">Why:</span> {p.rationale}</div>
      {p.status === 'pending' && (
        <div className="actions">
          <label><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} /> I reviewed this change</label>
          <button disabled={!reviewed || working} onClick={() => decide('approve')}>Approve and run</button>
          <button className="secondary" disabled={working} onClick={() => decide('reject')}>Reject</button>
        </div>
      )}
      {p.result && <pre className="result">{JSON.stringify(p.result, null, 1)}</pre>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

export function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [serviceRequests, setServiceRequests] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const sessionIds = useRef(new Set<string>());

  // Pending proposals plus anything created in this browser session (decided ones stay visible with their result).
  const refresh = useCallback(() => {
    api
      .proposals()
      .then((all) => setProposals(all.filter((p) => p.status === 'pending' || sessionIds.current.has(p.id)).slice(0, 10)))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    refresh();
    api.health().then((h) => setServiceRequests(h.domains?.includes('service-requests') ?? false)).catch(() => undefined);
  }, [refresh]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    const history = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: 'user', text: message }]);
    setInput('');
    setBusy(true);
    try {
      const r = await api.chat(message, history);
      r.proposals.forEach((p) => sessionIds.current.add(p.id));
      setMessages((m) => [...m, { role: 'assistant', text: r.answer || '(no answer)', meta: r }]);
      refresh();
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', text: `Error: ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="layout">
      <main className="chat">
        <header>
          <h1>Headless Salesforce Assistant</h1>
          <p className="muted">Claude reads Salesforce through least-privilege tools. Changes are only proposals until you approve them.</p>
        </header>
        <div className="messages">
          {messages.length === 0 && (
            <div className="examples">
              {(serviceRequests ? SERVICE_REQUEST_EXAMPLES : EXAMPLES).map((e) => <button key={e} className="secondary" onClick={() => send(e)}>{e}</button>)}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              {m.role === 'assistant' ? <Answer text={m.text} /> : <p>{m.text}</p>}
              {m.meta && (
                <details>
                  <summary>{m.meta.toolCalls.length} tool call(s) · {(m.meta.metrics.wallMs / 1000).toFixed(1)} s · {m.meta.metrics.salesforceApiCalls ?? '?'} Salesforce API calls</summary>
                  <ul>{m.meta.toolCalls.map((t, k) => <li key={k}><code>{t.name}</code> {t.isError ? '(error)' : ''} <code className="muted">{JSON.stringify(t.input)}</code></li>)}</ul>
                </details>
              )}
            </div>
          ))}
          {busy && <div className="msg assistant muted">Working…</div>}
          <div ref={endRef} />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void send(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={serviceRequests ? 'Ask about service requests, cases or accounts…' : 'Ask about accounts, contacts, opportunities or cases…'} maxLength={2000} disabled={busy} />
          <button disabled={busy || !input.trim()}>Send</button>
        </form>
      </main>
      <aside className="proposals">
        <h2>Proposals</h2>
        {proposals.length === 0 && <p className="muted">No pending proposals.</p>}
        {proposals.map((p) => <ProposalCard key={p.id} p={p} onDecided={refresh} />)}
      </aside>
    </div>
  );
}
