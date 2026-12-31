import React, { useEffect, useRef } from 'react';
import { FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { CircuitData, Language } from '../engine/types';
import { UI_TEXT } from '../i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  lang: Language;
  projects: CircuitData[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreateNew: () => void;
  onDelete: (id: string) => void;
}

export const ProjectsDialog: React.FC<Props> = ({
  open,
  onClose,
  lang,
  projects,
  activeId,
  onSelect,
  onCreateNew,
  onDelete,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const t = UI_TEXT[lang];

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

  return (
    <dialog
      ref={ref}
      className="app-dialog"
      style={{ inlineSize: 'min(540px, 94vw)' }}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="proj-dialog-title"
      onClose={onClose}
      onClick={handleBackdropClick}
    >
      <div className="dialog-header">
        <h2 id="proj-dialog-title">
          <FolderOpen size={18} color="var(--accent-strong)" />
          {t.projects}
        </h2>
        <button className="btn btn-icon" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button
          className="btn btn-primary"
          onClick={() => {
            onCreateNew();
            onClose();
          }}
        >
          <Plus size={16} />
          {t.newProject}
        </button>
        {projects.map((p) => (
          <div
            key={p.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 12px',
              borderRadius: 9,
              background: p.id === activeId ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              border: `1px solid ${p.id === activeId ? 'var(--accent)' : 'var(--border)'}`,
              gap: 8,
            }}
          >
            <button
              style={{ textAlign: 'start', flex: 1, minInlineSize: 0 }}
              onClick={() => {
                onSelect(p.id);
                onClose();
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13 }}>{p.name}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {p.components.length} {lang === 'fa' ? 'قطعه' : 'parts'} • {p.wires.length}{' '}
                {lang === 'fa' ? 'سیم' : 'wires'}
              </div>
            </button>
            {projects.length > 1 && (
              <button
                className="btn btn-icon btn-sm btn-danger"
                onClick={() => onDelete(p.id)}
                title={t.delete}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
    </dialog>
  );
};
