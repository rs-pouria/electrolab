import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Play, X } from 'lucide-react';
import { EXPERIMENTS } from '../data/experiments';
import { ExperimentItem, Language } from '../engine/types';
import { UI_TEXT } from '../i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  lang: Language;
  onLoad: (exp: ExperimentItem) => void;
}

export const ExperimentsDialog: React.FC<Props> = ({ open, onClose, lang, onLoad }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const t = UI_TEXT[lang];
  const [filter, setFilter] = useState<string>('all');

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    const dlg = ref.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return;
    if (e.target !== dlg) return;
    const rect = dlg.getBoundingClientRect();
    const inside =
      rect.top <= e.clientY &&
      e.clientY <= rect.top + rect.height &&
      rect.left <= e.clientX &&
      e.clientX <= rect.left + rect.width;
    if (!inside) dlg.close();
  };

  const categories = [
    { id: 'all', fa: 'همه', en: 'All' },
    { id: 'basics', fa: 'مبانی DC', en: 'DC Basics' },
    { id: 'reactive', fa: 'RC و فیلتر', en: 'RC & Filters' },
    { id: 'semiconductor', fa: 'دیود و ترانزیستور', en: 'Semiconductors' },
    { id: 'faults', fa: 'آزمایش خطا', en: 'Fault Demos' },
  ];

  const items = filter === 'all' ? EXPERIMENTS : EXPERIMENTS.filter((e) => e.category === filter);

  return (
    <dialog
      ref={ref}
      className="app-dialog"
      style={{ inlineSize: 'min(920px, 95vw)' }}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="exp-dialog-title"
      onClose={onClose}
      onClick={handleBackdropClick}
    >
      <div className="dialog-header">
        <h2 id="exp-dialog-title">
          <BookOpen size={18} color="var(--accent-strong)" />
          {t.experiments}
        </h2>
        <button className="btn btn-icon" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="dialog-body">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBlockEnd: 14 }}>
          {categories.map((cat) => (
            <button
              key={cat.id}
              className={`btn btn-sm ${filter === cat.id ? 'btn-active' : 'btn-outline'}`}
              onClick={() => setFilter(cat.id)}
            >
              {lang === 'fa' ? cat.fa : cat.en}
            </button>
          ))}
        </div>

        <div className="exp-grid">
          {items.map((exp) => (
            <div key={exp.id} className="exp-card">
              <div className="exp-card-head">
                <div className="exp-title">{lang === 'fa' ? exp.titleFa : exp.titleEn}</div>
                <span className={`level-badge ${exp.category === 'faults' ? 'fault' : ''}`}>
                  {exp.recommendedMode.toUpperCase()}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {lang === 'fa' ? exp.goalFa : exp.goalEn}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-subtle)', lineHeight: 1.55 }}>
                {lang === 'fa' ? exp.theoryFa : exp.theoryEn}
              </div>
              {exp.formula && <div className="exp-formula mono">{exp.formula}</div>}
              <div style={{ fontSize: 11.5, color: 'var(--success)' }}>
                {lang === 'fa' ? `نتیجه مورد انتظار: ${exp.expectedFa}` : `Expected: ${exp.expectedEn}`}
              </div>
              <div style={{ marginBlockStart: 'auto', paddingBlockStart: 6 }}>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ inlineSize: '100%' }}
                  onClick={() => {
                    onLoad(exp);
                    onClose();
                  }}
                >
                  <Play size={13} />
                  {t.loadExperiment}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
};
