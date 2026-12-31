import React, { useEffect, useRef, useState } from 'react';
import { Check, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { answerAssistantQuestion, analyzeCurrentCircuit } from '../engine/assistant';
import { AssistantMessage, AssistantProposal, CircuitData, Language, SimulationResult } from '../engine/types';
import { UI_TEXT } from '../i18n';

interface Props {
  circuit: CircuitData;
  sim: SimulationResult;
  lang: Language;
  onApproveProposal: (proposal: AssistantProposal) => void;
}

export const AssistantPanel: React.FC<Props> = ({ circuit, sim, lang, onApproveProposal }) => {
  const t = UI_TEXT[lang];
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      timestamp: Date.now(),
      text:
        lang === 'fa'
          ? 'سلام! من دستیار هوشمند ElectroLab هستم و مستقیماً به نتایج واقعی موتور شبیه‌سازی (MNA) دسترسی دارم.\n\nمی‌توانید بپرسید:\n• «یک مدار شامل منبع ۱۲ ولت و دو مقاومت یک و دو کیلو اهم به‌صورت سری بساز.»\n• «یک مدار LED با منبع ۹ ولت بساز»\n• یا دکمه «تحلیل مدار فعلی» را بزنید.'
          : 'Hi! I am the ElectroLab Smart Assistant grounded in live MNA solver data.\n\nTry:\n• "Build a 12V source with 1k and 2k resistors in series"\n• "Build an LED circuit with 9V"\n• Or click "Analyze Current Circuit".',
    },
  ]);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = (textOverride?: string) => {
    const q = (textOverride ?? input).trim();
    if (!q) return;
    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
      timestamp: Date.now(),
    };
    const reply = answerAssistantQuestion(q, circuit, sim, lang);
    const botMsg: AssistantMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: reply.text,
      timestamp: Date.now() + 1,
      proposal: reply.proposal,
      proposalStatus: reply.proposal ? 'pending' : undefined,
    };
    setMessages((prev) => [...prev, userMsg, botMsg]);
    if (!textOverride) setInput('');
  };

  const handleAnalyze = () => {
    const analysis = analyzeCurrentCircuit(circuit, sim, lang);
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: analysis,
        timestamp: Date.now(),
      },
    ]);
  };

  const handleDecision = (msgId: string, decision: 'accepted' | 'rejected') => {
    const target = messages.find((m) => m.id === msgId);
    if (decision === 'accepted' && target?.proposal) {
      onApproveProposal(target.proposal);
    }
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, proposalStatus: decision } : m))
    );
  };

  const quickPrompts =
    lang === 'fa'
      ? [
          'یک مدار شامل منبع ۱۲ ولت و دو مقاومت یک و دو کیلو اهم به‌صورت سری بساز.',
          'یک مدار LED با منبع ۹ ولت بساز',
          'آیا خطایی در مدار وجود دارد؟',
        ]
      : [
          'Build a 12V source with 1k and 2k resistors in series',
          'Build an LED circuit with 9V',
          'Check for circuit errors',
        ];

  return (
    <div className="chat-wrap">
      <div style={{ padding: '8px 12px', borderBlockEnd: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button className="btn btn-outline btn-sm" style={{ inlineSize: '100%' }} onClick={handleAnalyze}>
          <Sparkles size={13} color="var(--accent-strong)" />
          {t.analyzeBtn}
        </button>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {quickPrompts.map((qp, idx) => (
            <button key={idx} className="chip" onClick={() => handleSend(qp)}>
              {qp.length > 34 ? qp.slice(0, 34) + '…' : qp}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--text-subtle)' }}>
          <ShieldCheck size={12} color="var(--success)" style={{ flexShrink: 0 }} />
          <span>{t.securityNote}</span>
        </div>
      </div>

      <div className="chat-messages">
        {messages.map((m) => (
          <div key={m.id} className={`chat-bubble ${m.role}`}>
            <div>{m.text}</div>
            {m.proposal && (
              <div className="proposal-card">
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-strong)' }}>
                  {lang === 'fa' ? m.proposal.summaryFa : m.proposal.summaryEn}
                </div>
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {m.proposal.circuit.components.length} parts • {m.proposal.circuit.wires.length} wires
                </div>
                {m.proposalStatus === 'pending' ? (
                  <div className="proposal-actions">
                    <button
                      className="btn btn-success btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => handleDecision(m.id, 'accepted')}
                    >
                      <Check size={13} />
                      {t.approveApply}
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDecision(m.id, 'rejected')}
                    >
                      <X size={13} />
                      {t.reject}
                    </button>
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: m.proposalStatus === 'accepted' ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {m.proposalStatus === 'accepted' ? `✓ ${t.applied}` : `✕ ${t.rejected}`}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        className="chat-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t.assistantPlaceholder}
        />
        <button type="submit" className="btn btn-primary btn-icon" style={{ blockSize: 34, inlineSize: 36 }} aria-label={t.send}>
          <Send size={15} />
        </button>
      </form>
    </div>
  );
};
