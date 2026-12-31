import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FlipHorizontal2,
  FolderOpen,
  Gauge,
  Globe,
  Layers,
  Moon,
  MousePointer2,
  Play,
  Redo2,
  RotateCcw,
  RotateCw,
  Share2,
  Sliders,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Waves,
  Waypoints,
  X,
  Zap,
} from 'lucide-react';
import { AssistantPanel } from './components/AssistantPanel';
import { CalculatorDialog } from './components/CalculatorDialog';
import { ExperimentsDialog } from './components/ExperimentsDialog';
import { ProjectsDialog } from './components/ProjectsDialog';
import { EditorTool, SchematicCanvas } from './components/SchematicCanvas';
import { SchematicSymbol } from './components/SchematicSymbol';
import { BodePlot, OscilloscopePlot } from './components/WaveformPlots';
import { EXPERIMENTS } from './data/experiments';
import {
  CATEGORY_LABELS,
  COMPONENT_DEFINITIONS,
  COMPONENT_LIST,
  ComponentCategory,
  formatSI,
  LED_COLORS,
  nextComponentLabel,
  parseSI,
} from './engine/componentCatalog';
import { inferTransientConfig, mnaEngine } from './engine/mnaSolver';
import {
  AnalysisMode,
  AssistantProposal,
  CircuitData,
  ComponentInstance,
  ComponentType,
  ExperimentItem,
  Point,
  WaveformType,
} from './engine/types';
import { UI_TEXT } from './i18n';
import {
  decodeCircuitFromHash,
  downloadTextFile,
  encodeCircuitToHash,
  exportCircuitJson,
  exportSimulationCsv,
  exportSvgElement,
  loadActiveProjectId,
  loadPrefs,
  loadProjects,
  saveActiveProjectId,
  savePrefs,
  saveProjects,
} from './utils/storage';

type DockTab = 'results' | 'scope' | 'bode' | 'dmm' | 'netlist' | 'issues';
type RightTab = 'inspector' | 'assistant';

function createInitialCircuit(): CircuitData {
  const fromHash = decodeCircuitFromHash();
  if (fromHash) return fromHash;
  const exp = EXPERIMENTS[1]; // Series resistors 9V 1k + 2k -> instant showcase of real physics!
  return {
    id: `proj-${Date.now()}`,
    updatedAt: Date.now(),
    ...exp.circuit,
  };
}

export function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [lang, setLang] = useState<'fa' | 'en'>(initialPrefs.lang);
  const [theme, setTheme] = useState<'dark' | 'light'>(initialPrefs.theme);
  const [showVoltages, setShowVoltages] = useState(initialPrefs.showVoltages);
  const [showCurrentDots, setShowCurrentDots] = useState(initialPrefs.showCurrentDots);
  const [showGrid] = useState(initialPrefs.showGrid);

  const [projects, setProjects] = useState<CircuitData[]>(() => {
    const saved = loadProjects();
    if (saved.length > 0) return saved;
    return [createInitialCircuit()];
  });

  const [activeId, setActiveId] = useState<string>(() => {
    const fromHash = decodeCircuitFromHash();
    if (fromHash) return fromHash.id;
    const savedId = loadActiveProjectId();
    const saved = loadProjects();
    if (savedId && saved.some((p) => p.id === savedId)) return savedId;
    return saved[0]?.id ?? '';
  });

  const circuit = useMemo(() => {
    return projects.find((p) => p.id === activeId) ?? projects[0] ?? createInitialCircuit();
  }, [projects, activeId]);

  useEffect(() => {
    if (!projects.some((p) => p.id === activeId) && projects[0]) {
      setActiveId(projects[0].id);
    }
  }, [projects, activeId]);

  // Apply lang/dir/theme to document root
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = theme;
    savePrefs({ lang, theme, showVoltages, showCurrentDots, showGrid });
  }, [lang, theme, showVoltages, showCurrentDots, showGrid]);

  // Auto-save projects to localStorage
  useEffect(() => {
    saveProjects(projects);
    saveActiveProjectId(circuit.id);
  }, [projects, circuit.id]);

  // Undo / Redo history
  const [past, setPast] = useState<CircuitData[]>([]);
  const [future, setFuture] = useState<CircuitData[]>([]);

  const updateCircuit = useCallback(
    (updater: (prev: CircuitData) => CircuitData, recordHistory = true) => {
      setProjects((list) =>
        list.map((p) => {
          if (p.id !== circuit.id) return p;
          if (recordHistory) {
            setPast((h) => [...h.slice(-39), p]);
            setFuture([]);
          }
          return { ...updater(p), updatedAt: Date.now() };
        })
      );
    },
    [circuit.id]
  );

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [circuit, ...f.slice(0, 39)]);
    setProjects((list) => list.map((p) => (p.id === circuit.id ? prev : p)));
  }, [circuit, past]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-39), circuit]);
    setProjects((list) => list.map((p) => (p.id === circuit.id ? next : p)));
  }, [circuit, future]);

  // Editor state
  const [tool, setTool] = useState<EditorTool>('select');
  const [placingType, setPlacingType] = useState<ComponentType | null>(null);
  const [placeRotation, setPlaceRotation] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedWireIds, setSelectedWireIds] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  // Simulation state
  const [isRunning, setIsRunning] = useState(true);
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('dc');
  const [stopTime, setStopTime] = useState(0.4);
  const [acConfig, setAcConfig] = useState({ startFreq: 1, stopFreq: 1e6, pointsPerDecade: 24 });

  // UI Panels & Modals
  const [dockTab, setDockTab] = useState<DockTab>('results');
  const [dockExpanded, setDockExpanded] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>('inspector');
  const [showCalc, setShowCalc] = useState(false);
  const [showExperiments, setShowExperiments] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [mobileDockOpen, setMobileDockOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // DMM state
  const [dmmMode, setDmmMode] = useState<'V' | 'I' | 'R'>('V');
  const [dmmTargetId, setDmmTargetId] = useState<string>('');

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  // Run real MNA simulation reactively whenever circuit or mode changes
  const sim = useMemo(() => {
    if (!isRunning) {
      return mnaEngine.simulate(circuit, 'dc');
    }
    return mnaEngine.simulate(circuit, analysisMode, {
      transient: { stopTime, timeStep: 0 },
      ac: acConfig,
    });
  }, [circuit, analysisMode, stopTime, acConfig, isRunning]);

  const t = UI_TEXT[lang];

  // Keep value input synced with selected component
  const selectedComp = useMemo(
    () => (selectedIds.length === 1 ? circuit.components.find((c) => c.id === selectedIds[0]) : undefined),
    [circuit.components, selectedIds]
  );

  const [valueDraft, setValueDraft] = useState('');
  useEffect(() => {
    if (selectedComp) {
      const def = COMPONENT_DEFINITIONS[selectedComp.type];
      setValueDraft(formatSI(selectedComp.value, '', 3));
      if (!def.hasValue) setValueDraft('');
    }
  }, [selectedComp?.id, selectedComp?.value, selectedComp?.type]);

  // Actions
  const handlePlaceComponent = useCallback(
    (type: ComponentType, pos: Point, rotation = 0) => {
      const def = COMPONENT_DEFINITIONS[type];
      const comp: ComponentInstance = {
        id: `${type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type,
        label: nextComponentLabel(type, circuit.components),
        x: pos.x,
        y: pos.y,
        rotation,
        value: def.defaultValue,
        props: def.defaultProps ? { ...def.defaultProps } : undefined,
      };
      updateCircuit((c) => ({ ...c, components: [...c.components, comp] }));
      setSelectedIds([comp.id]);
      setSelectedWireIds([]);
      setTool('select');
      setPlacingType(null);
      setPlaceRotation(0);
    },
    [circuit.components, updateCircuit]
  );

  const handleMoveComponents = useCallback(
    (positions: Record<string, Point>, commit: boolean) => {
      updateCircuit(
        (c) => ({
          ...c,
          components: c.components.map((comp) =>
            positions[comp.id] ? { ...comp, x: positions[comp.id].x, y: positions[comp.id].y } : comp
          ),
        }),
        commit
      );
    },
    [updateCircuit]
  );

  const handleAddWire = useCallback(
    (points: Point[]) => {
      updateCircuit((c) => ({
        ...c,
        wires: [...c.wires, { id: `w-${Date.now()}-${Math.floor(Math.random() * 1000)}`, points }],
      }));
    },
    [updateCircuit]
  );

  const handleToggleSwitch = useCallback(
    (compId: string) => {
      updateCircuit((c) => ({
        ...c,
        components: c.components.map((comp) =>
          comp.id === compId
            ? { ...comp, props: { ...comp.props, closed: !(comp.props?.closed ?? true) } }
            : comp
        ),
      }));
    },
    [updateCircuit]
  );

  const handleRotateSelected = useCallback(() => {
    if (tool === 'place' && placingType) {
      setPlaceRotation((r) => (r + 90) % 360);
      return;
    }
    if (selectedIds.length === 0) return;
    updateCircuit((c) => ({
      ...c,
      components: c.components.map((comp) =>
        selectedIds.includes(comp.id) ? { ...comp, rotation: (comp.rotation + 90) % 360 } : comp
      ),
    }));
  }, [placingType, selectedIds, tool, updateCircuit]);

  const handleFlipSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    updateCircuit((c) => ({
      ...c,
      components: c.components.map((comp) =>
        selectedIds.includes(comp.id) ? { ...comp, flipX: !comp.flipX } : comp
      ),
    }));
  }, [selectedIds, updateCircuit]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedIds.length === 0 && selectedWireIds.length === 0) return;
    updateCircuit((c) => ({
      ...c,
      components: c.components.filter((comp) => !selectedIds.includes(comp.id)),
      wires: c.wires.filter((w) => !selectedWireIds.includes(w.id)),
    }));
    setSelectedIds([]);
    setSelectedWireIds([]);
  }, [selectedIds, selectedWireIds, updateCircuit]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const copies: ComponentInstance[] = [];
    for (const id of selectedIds) {
      const orig = circuit.components.find((c) => c.id === id);
      if (!orig) continue;
      copies.push({
        ...orig,
        id: `${orig.type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        label: nextComponentLabel(orig.type, [...circuit.components, ...copies]),
        x: orig.x + 40,
        y: orig.y + 40,
        props: orig.props ? { ...orig.props } : undefined,
      });
    }
    updateCircuit((c) => ({ ...c, components: [...c.components, ...copies] }));
    setSelectedIds(copies.map((c) => c.id));
  }, [circuit.components, selectedIds, updateCircuit]);

  const handleUpdateSelectedProp = (patch: Partial<ComponentInstance>, propPatch?: Partial<NonNullable<ComponentInstance['props']>>) => {
    if (!selectedComp) return;
    updateCircuit((c) => ({
      ...c,
      components: c.components.map((comp) =>
        comp.id === selectedComp.id
          ? {
              ...comp,
              ...patch,
              props: propPatch ? { ...comp.props, ...propPatch } : comp.props,
            }
          : comp
      ),
    }));
  };

  const handleLoadExperiment = (exp: ExperimentItem) => {
    const newProj: CircuitData = {
      id: `proj-${exp.id}-${Date.now()}`,
      updatedAt: Date.now(),
      ...exp.circuit,
    };
    setPast((h) => [...h.slice(-39), circuit]);
    setProjects((list) => [newProj, ...list]);
    setActiveId(newProj.id);
    setSelectedIds([]);
    setSelectedWireIds([]);
    setAnalysisMode(exp.recommendedMode);
    if (exp.transientConfig) setStopTime(exp.transientConfig.stopTime);
    if (exp.acConfig) setAcConfig(exp.acConfig);
    if (exp.recommendedMode === 'transient') {
      setDockTab('scope');
      setDockExpanded(true);
    } else if (exp.recommendedMode === 'ac') {
      setDockTab('bode');
      setDockExpanded(true);
    } else if (exp.category === 'faults') {
      setDockTab('issues');
      setDockExpanded(true);
    } else {
      setDockTab('results');
    }
    setIsRunning(true);
    showToast(lang === 'fa' ? `آزمایش «${exp.titleFa}» بارگذاری شد` : `Loaded "${exp.titleEn}"`);
  };

  const handleApproveProposal = (proposal: AssistantProposal) => {
    const newProj: CircuitData = {
      id: `ai-${Date.now()}`,
      updatedAt: Date.now(),
      ...proposal.circuit,
    };
    setPast((h) => [...h.slice(-39), circuit]);
    setProjects((list) => [newProj, ...list]);
    setActiveId(newProj.id);
    setSelectedIds([]);
    if (proposal.recommendedMode) {
      setAnalysisMode(proposal.recommendedMode);
      if (proposal.recommendedMode === 'transient') setDockTab('scope');
      else if (proposal.recommendedMode === 'ac') setDockTab('bode');
      else setDockTab('results');
    }
    if (proposal.transientConfig) setStopTime(proposal.transientConfig.stopTime);
    if (proposal.acConfig) setAcConfig(proposal.acConfig);
    setDockExpanded(true);
    setIsRunning(true);
    showToast(lang === 'fa' ? 'مدار پیشنهادی اعمال و شبیه‌سازی شد' : 'Proposed circuit applied & simulated');
  };

  const handleCreateNewProject = () => {
    const blank: CircuitData = {
      id: `proj-${Date.now()}`,
      name: lang === 'fa' ? `مدار جدید ${projects.length + 1}` : `New Circuit ${projects.length + 1}`,
      updatedAt: Date.now(),
      components: [{ id: 'gnd1', type: 'ground', label: 'GND1', x: 240, y: 340, rotation: 0, value: 0 }],
      wires: [],
    };
    setProjects((list) => [blank, ...list]);
    setActiveId(blank.id);
    setSelectedIds([]);
    setSelectedWireIds([]);
    setAnalysisMode('dc');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as CircuitData;
        if (parsed && Array.isArray(parsed.components) && Array.isArray(parsed.wires)) {
          const imported = { ...parsed, id: `imp-${Date.now()}`, updatedAt: Date.now() };
          setProjects((list) => [imported, ...list]);
          setActiveId(imported.id);
          showToast(lang === 'fa' ? 'مدار با موفقیت وارد شد' : 'Circuit imported successfully');
        }
      } catch {
        showToast(lang === 'fa' ? 'فایل JSON نامعتبر است' : 'Invalid JSON file');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleShareLink = () => {
    const url = window.location.origin + window.location.pathname + encodeCircuitToHash(circuit);
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast(t.shareCopied);
  };

  // Keyboard Undo/Redo (uses e.code so Persian keyboard layout works identically)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.code === 'KeyY') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Categorized & filtered parts
  const categories: ComponentCategory[] = ['sources', 'passive', 'semiconductors', 'active', 'meters'];
  const filteredParts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return COMPONENT_LIST;
    return COMPONENT_LIST.filter(
      (p) =>
        p.nameFa.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q)
    );
  }, [searchTerm]);

  // DMM computed reading
  const dmmComp = circuit.components.find((c) => c.id === dmmTargetId) ?? selectedComp ?? circuit.components.find((c) => c.type !== 'ground');
  const dmmRes = dmmComp ? sim.components[dmmComp.id] : undefined;
  const dmmDisplay = (() => {
    if (!dmmComp || !dmmRes) return '0.000';
    if (dmmMode === 'V') return formatSI(dmmRes.voltage, 'V', 3);
    if (dmmMode === 'I') return formatSI(dmmRes.current, 'A', 3);
    if (dmmComp.type === 'resistor' || dmmComp.type === 'potentiometer') return formatSI(dmmComp.value, 'Ω', 2);
    const rEq = Math.abs(dmmRes.current) > 1e-9 ? Math.abs(dmmRes.voltage / dmmRes.current) : Infinity;
    return Number.isFinite(rEq) ? formatSI(rEq, 'Ω', 2) : 'OL (Open)';
  })();

  const errorBadgeCount = sim.issues.filter((i) => i.severity === 'error' || i.severity === 'warning').length;

  return (
    <div className="app-shell">
      {/* ===== Top Bar ===== */}
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-icon btn-outline hide-mobile mobile-only"
            style={{ display: 'none' }}
            onClick={() => {
              setLeftDrawerOpen((v) => !v);
              setRightDrawerOpen(false);
            }}
            aria-label={t.components}
          >
            <Layers size={16} />
          </button>

          <div className="brand">
            <div className="brand-mark">
              <Zap size={18} />
            </div>
            <div className="brand-text">
              <span className="brand-title">{t.appName}</span>
              <span className="brand-sub">{t.appSub}</span>
            </div>
          </div>

          {/* Core Tools (Desktop — mobile uses thumb-friendly bottom bar) */}
          <div className="toolbar-group hide-mobile">
            <button
              className={`btn btn-sm ${tool === 'select' ? 'btn-active' : ''}`}
              onClick={() => {
                setTool('select');
                setPlacingType(null);
              }}
              title={t.toolSelect}
            >
              <MousePointer2 size={15} />
              <span className="hide-mobile">{t.toolSelect}</span>
            </button>
            <button
              className={`btn btn-sm ${tool === 'wire' ? 'btn-active' : ''}`}
              onClick={() => {
                setTool('wire');
                setPlacingType(null);
              }}
              title={t.toolWire}
            >
              <Waypoints size={15} />
              <span className="hide-mobile">{t.toolWire}</span>
            </button>
          </div>

          {/* Edit Actions */}
          <div className="toolbar-group hide-mobile">
            <button className="btn btn-icon btn-sm" onClick={handleUndo} disabled={past.length === 0} title={t.undo} aria-label={t.undo}>
              <Undo2 size={15} />
            </button>
            <button className="btn btn-icon btn-sm" onClick={handleRedo} disabled={future.length === 0} title={t.redo} aria-label={t.redo}>
              <Redo2 size={15} />
            </button>
            <button
              className="btn btn-icon btn-sm"
              onClick={handleRotateSelected}
              disabled={selectedIds.length === 0 && !(tool === 'place' && placingType)}
              title={`${t.rotate} (R)`}
              aria-label={t.rotate}
            >
              <RotateCw size={15} />
            </button>
            <button
              className="btn btn-icon btn-sm"
              onClick={handleFlipSelected}
              disabled={selectedIds.length === 0}
              title={lang === 'fa' ? 'قرینه افقی (F)' : 'Flip Horizontal (F)'}
              aria-label="Flip"
            >
              <FlipHorizontal2 size={15} />
            </button>
            <button className="btn btn-icon btn-sm" onClick={handleDuplicateSelected} disabled={selectedIds.length === 0} title={t.duplicate} aria-label={t.duplicate}>
              <Copy size={15} />
            </button>
            <button
              className="btn btn-icon btn-sm"
              onClick={handleDeleteSelected}
              disabled={selectedIds.length === 0 && selectedWireIds.length === 0}
              title={t.delete}
              aria-label={t.delete}
            >
              <Trash2 size={15} />
            </button>
          </div>

          {/* Simulation Controls */}
          <div className="toolbar-group">
            <button
              className={`btn btn-sm ${isRunning ? 'btn-success' : 'btn-primary'}`}
              onClick={() => setIsRunning((r) => !r)}
            >
              {isRunning ? <Square size={13} /> : <Play size={13} />}
              <span className="hide-mobile">{isRunning ? t.stop : t.run}</span>
            </button>
            <button
              className="btn btn-icon btn-sm"
              onClick={() => {
                setIsRunning(false);
                setTimeout(() => setIsRunning(true), 40);
              }}
              title={t.reset}
            >
              <RotateCcw size={14} />
            </button>
            <select
              className="mode-select"
              value={analysisMode}
              onChange={(e) => {
                const m = e.target.value as AnalysisMode;
                setAnalysisMode(m);
                if (m === 'transient') {
                  setStopTime(inferTransientConfig(circuit).stopTime);
                  setDockTab('scope');
                  setDockExpanded(true);
                } else if (m === 'ac') {
                  setDockTab('bode');
                  setDockExpanded(true);
                } else {
                  setDockTab('results');
                }
              }}
              aria-label="Analysis mode"
            >
              <option value="dc">{t.modeDc}</option>
              <option value="transient">{t.modeTransient}</option>
              <option value="ac">{t.modeAc}</option>
            </select>
          </div>
        </div>

        {/* Right Toolbar Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <div className="toolbar-group no-border">
            <button className="btn btn-sm btn-outline" onClick={() => setShowExperiments(true)}>
              <BookOpen size={14} />
              <span className="hide-mobile">{t.experiments}</span>
            </button>
            <button className="btn btn-sm btn-outline" onClick={() => setShowCalc(true)}>
              <Calculator size={14} />
              <span className="hide-mobile">{t.calculator}</span>
            </button>
            <button className="btn btn-sm btn-outline hide-mobile" onClick={() => setShowProjects(true)} title={t.projects} aria-label={t.projects}>
              <FolderOpen size={14} />
            </button>
          </div>

          <div className="toolbar-group" style={{ position: 'relative' }}>
            <button
              className="btn btn-icon btn-sm"
              onClick={() => setShowExportMenu((v) => !v)}
              title="Export / Import"
            >
              <Download size={15} />
            </button>
            {showExportMenu && (
              <div
                style={{
                  position: 'fixed',
                  insetBlockStart: 50,
                  insetInlineEnd: 70,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 10,
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  minInlineSize: 170,
                  boxShadow: 'var(--shadow-lg)',
                  zIndex: 50,
                }}
              >
                <button className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { exportCircuitJson(circuit); setShowExportMenu(false); }}>
                  <Download size={13} /> {t.exportJson}
                </button>
                <button className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { fileInputRef.current?.click(); setShowExportMenu(false); }}>
                  <Upload size={13} /> {t.importJson}
                </button>
                <button className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { exportSimulationCsv(circuit, sim); setShowExportMenu(false); }}>
                  <Activity size={13} /> {t.exportCsv}
                </button>
                <button className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { exportSvgElement(svgRef.current, circuit.name, false); setShowExportMenu(false); }}>
                  <Code2 size={13} /> {t.exportSvg}
                </button>
                <button className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { exportSvgElement(svgRef.current, circuit.name, true); setShowExportMenu(false); }}>
                  <Download size={13} /> {t.exportPng}
                </button>
                <button className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => { handleShareLink(); setShowExportMenu(false); }}>
                  <Share2 size={13} /> {t.shareLink}
                </button>
              </div>
            )}
            <button
              className="btn btn-icon btn-sm"
              onClick={() => setTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
              title={t.themeToggle}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              className="btn btn-sm btn-outline mono"
              onClick={() => setLang((l) => (l === 'fa' ? 'en' : 'fa'))}
              style={{ fontWeight: 700 }}
            >
              <Globe size={13} />
              {t.langToggle}
            </button>
            <button
              className="btn btn-icon btn-outline mobile-only"
              onClick={() => {
                setRightDrawerOpen((v) => !v);
                setLeftDrawerOpen(false);
              }}
              aria-label={t.inspector}
            >
              <Sliders size={15} />
            </button>
          </div>
        </div>
        <input ref={fileInputRef} type="file" accept=".json" hidden onChange={handleImportJson} />
      </header>

      {/* ===== Main 3-Column Workspace ===== */}
      <main className="workspace">
        {/* Start Panel: Component Library */}
        <aside className={`panel panel-start ${leftDrawerOpen ? 'open' : ''}`}>
          <div className="panel-header">
            <span className="panel-title">
              <Layers size={15} color="var(--accent-strong)" />
              {t.components}
            </span>
            <button className="btn btn-icon btn-sm mobile-only" onClick={() => setLeftDrawerOpen(false)}>
              <X size={15} />
            </button>
          </div>
          <div style={{ padding: '8px 12px', borderBlockEnd: '1px solid var(--border)' }}>
            <input
              type="search"
              className="search-input"
              placeholder={t.searchParts}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="panel-body">
            {categories.map((cat) => {
              const items = filteredParts.filter((p) => p.category === cat);
              if (items.length === 0) return null;
              return (
                <div key={cat} className="category-block">
                  <div className="category-title">{CATEGORY_LABELS[cat][lang]}</div>
                  <div className="parts-grid">
                    {items.map((def) => (
                      <button
                        key={def.type}
                        className={`part-card ${placingType === def.type ? 'active' : ''}`}
                        onClick={() => {
                          setPlacingType(def.type);
                          setTool('place');
                          setLeftDrawerOpen(false);
                        }}
                        title={lang === 'fa' ? def.descriptionFa : def.descriptionEn}
                      >
                        <div className="part-card-preview">
                          <svg viewBox="-46 -32 92 64" width="64" height="36">
                            <SchematicSymbol type={def.type} compact />
                          </svg>
                        </div>
                        <span className="part-card-label">{lang === 'fa' ? def.nameFa : def.nameEn}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center: Schematic Canvas + Bottom Instruments Dock */}
        <section className="center-column">
          <SchematicCanvas
            svgRef={svgRef}
            circuit={circuit}
            sim={sim}
            lang={lang}
            tool={tool}
            placingType={placingType}
            placeRotation={placeRotation}
            selectedIds={selectedIds}
            selectedWireIds={selectedWireIds}
            showGrid={showGrid}
            showVoltages={showVoltages}
            showCurrentDots={showCurrentDots}
            isRunning={isRunning}
            onSelect={(cs, ws) => {
              setSelectedIds(cs);
              setSelectedWireIds(ws);
              if (cs.length === 1) {
                setRightTab('inspector');
                setDmmTargetId(cs[0]);
              }
            }}
            onMoveComponents={handleMoveComponents}
            onPlaceComponent={handlePlaceComponent}
            onAddWire={handleAddWire}
            onToggleSwitch={handleToggleSwitch}
            onRotateSelected={handleRotateSelected}
            onFlipSelected={handleFlipSelected}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
            onSwitchTool={(nextTool) => {
              setTool(nextTool);
              if (nextTool !== 'place') {
                setPlacingType(null);
                setPlaceRotation(0);
              }
            }}
          />

          {/* Bottom Virtual Instruments Dock */}
          <div className={`dock ${dockExpanded ? 'expanded' : 'collapsed'} ${mobileDockOpen ? 'mobile-open' : ''}`}>
            <div className="dock-tabs">
              <div className="tab-list">
                <button className={`tab-btn ${dockTab === 'results' ? 'active' : ''}`} onClick={() => { setDockTab('results'); setDockExpanded(true); }}>
                  <Activity size={14} /> {t.tabResults}
                </button>
                <button className={`tab-btn ${dockTab === 'scope' ? 'active' : ''}`} onClick={() => { setDockTab('scope'); if (analysisMode !== 'transient') setAnalysisMode('transient'); setDockExpanded(true); }}>
                  <Waves size={14} /> {t.tabScope}
                </button>
                <button className={`tab-btn ${dockTab === 'bode' ? 'active' : ''}`} onClick={() => { setDockTab('bode'); if (analysisMode !== 'ac') setAnalysisMode('ac'); setDockExpanded(true); }}>
                  <Activity size={14} /> {t.tabBode}
                </button>
                <button className={`tab-btn ${dockTab === 'dmm' ? 'active' : ''}`} onClick={() => { setDockTab('dmm'); setDockExpanded(true); }}>
                  <Gauge size={14} /> {t.tabDmm}
                </button>
                <button className={`tab-btn ${dockTab === 'netlist' ? 'active' : ''}`} onClick={() => { setDockTab('netlist'); setDockExpanded(true); }}>
                  <Code2 size={14} /> {t.tabNetlist}
                </button>
                <button className={`tab-btn ${dockTab === 'issues' ? 'active' : ''}`} onClick={() => { setDockTab('issues'); setDockExpanded(true); }}>
                  <AlertTriangle size={14} /> {t.tabIssues}
                  {errorBadgeCount > 0 && <span className="dock-badge">{errorBadgeCount}</span>}
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                <button
                  className="btn btn-icon btn-sm hide-mobile"
                  onClick={() => setShowVoltages((v) => !v)}
                  title={t.showVoltages}
                  aria-label={t.showVoltages}
                  style={{ color: showVoltages ? 'var(--accent-strong)' : 'var(--text-muted)', fontWeight: 700, fontSize: 11 }}
                >
                  V
                </button>
                <button
                  className="btn btn-icon btn-sm hide-mobile"
                  onClick={() => setShowCurrentDots((v) => !v)}
                  title={t.showCurrentDots}
                  aria-label={t.showCurrentDots}
                  style={{ color: showCurrentDots ? 'var(--success)' : 'var(--text-muted)' }}
                >
                  <Zap size={13} />
                </button>
                <button
                  className="btn btn-icon btn-sm"
                  onClick={() => {
                    if (mobileDockOpen) setMobileDockOpen(false);
                    else setDockExpanded((e) => !e);
                  }}
                  aria-label="Toggle dock"
                  title="Toggle dock"
                >
                  {mobileDockOpen ? <X size={15} /> : dockExpanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
                </button>
              </div>
            </div>

            {dockExpanded && (
              <div className="dock-body">
                {dockTab === 'results' && (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t.label}</th>
                        <th>{t.value}</th>
                        <th>{t.voltage}</th>
                        <th>{t.current}</th>
                        <th>{t.power}</th>
                        <th>{lang === 'fa' ? 'وضعیت' : 'State'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {circuit.components
                        .filter((c) => c.type !== 'ground')
                        .map((c) => {
                          const r = sim.components[c.id];
                          const def = COMPONENT_DEFINITIONS[c.type];
                          return (
                            <tr
                              key={c.id}
                              onClick={() => {
                                setSelectedIds([c.id]);
                                setRightTab('inspector');
                              }}
                              style={{ cursor: 'pointer' }}
                            >
                              <td className="mono" style={{ fontWeight: 700, color: 'var(--accent-strong)' }}>
                                {c.label}
                              </td>
                              <td className="mono">{def.hasValue ? formatSI(c.value, def.unit) : '—'}</td>
                              <td className="mono">{r ? formatSI(r.voltage, 'V', 3) : '—'}</td>
                              <td className="mono">{r ? formatSI(r.current, 'A', 3) : '—'}</td>
                              <td className="mono">{r ? formatSI(Math.abs(r.power), 'W', 3) : '—'}</td>
                              <td className="mono" style={{ fontSize: 11, color: r?.region === 'OVERLOAD' ? 'var(--danger)' : 'var(--success)' }}>
                                {r?.region ?? 'OK'}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                )}

                {dockTab === 'scope' && (
                  <OscilloscopePlot
                    transient={sim.transient}
                    lang={lang}
                    stopTime={stopTime}
                    onChangeStopTime={setStopTime}
                  />
                )}

                {dockTab === 'bode' && <BodePlot ac={sim.ac} lang={lang} />}

                {dockTab === 'dmm' && (
                  <div className="dmm-panel">
                    <div className="dmm-screen">
                      <span className="dmm-mode-tag mono">
                        {`ELECTROLAB DMM-88 • ${dmmMode === 'V' ? 'DC VOLTAGE' : dmmMode === 'I' ? 'DC CURRENT' : 'RESISTANCE'} • ${dmmComp?.label ?? '—'}`}
                      </span>
                      <div className="dmm-readout mono">{dmmDisplay}</div>
                    </div>
                    <div className="dmm-controls">
                      <div style={{ display: 'flex', gap: 6 }}>
                        {(['V', 'I', 'R'] as const).map((m) => (
                          <button
                            key={m}
                            className={`btn btn-sm ${dmmMode === m ? 'btn-primary' : 'btn-outline'}`}
                            style={{ flex: 1 }}
                            onClick={() => setDmmMode(m)}
                          >
                            {m === 'V' ? 'DC V' : m === 'I' ? 'DC A' : 'Ω'}
                          </button>
                        ))}
                      </div>
                      <select
                        className="mode-select"
                        value={dmmComp?.id ?? ''}
                        onChange={(e) => setDmmTargetId(e.target.value)}
                      >
                        {circuit.components
                          .filter((c) => c.type !== 'ground')
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label} — {lang === 'fa' ? COMPONENT_DEFINITIONS[c.type].nameFa : COMPONENT_DEFINITIONS[c.type].nameEn}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                )}

                {dockTab === 'netlist' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {lang === 'fa'
                          ? 'نت‌لیست استاندارد ngspice (آماده اجرا روی موتور ngspice-WASM)'
                          : 'Standard ngspice netlist (ready for ngspice-WASM adapter)'}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="btn btn-sm btn-outline"
                          onClick={() => {
                            navigator.clipboard?.writeText(sim.netlist).catch(() => {});
                            showToast(t.copied);
                          }}
                        >
                          <Copy size={13} /> {t.copyNetlist}
                        </button>
                        <button
                          className="btn btn-sm btn-outline"
                          onClick={() => downloadTextFile(`${circuit.name}.cir`, sim.netlist)}
                        >
                          <Download size={13} /> .cir
                        </button>
                      </div>
                    </div>
                    <textarea readOnly className="netlist-box" value={sim.netlist} />
                  </div>
                )}

                {dockTab === 'issues' && (
                  <div>
                    {sim.issues.length === 0 ? (
                      <div className="issue-card info">
                        {lang === 'fa'
                          ? '✅ هیچ خطای اتصال کوتاه، مدار باز یا پایه معلق شناسایی نشد.'
                          : '✅ No short circuits, open loops, or floating pins detected.'}
                      </div>
                    ) : (
                      sim.issues.map((issue) => (
                        <div key={issue.id} className={`issue-card ${issue.severity}`}>
                          <AlertTriangle size={15} style={{ flexShrink: 0, marginBlockStart: 2 }} />
                          <div>
                            <strong className="mono" style={{ fontSize: 11 }}>[{issue.code}]</strong>{' '}
                            {lang === 'fa' ? issue.messageFa : issue.messageEn}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* End Panel: Inspector & Smart Assistant */}
        <aside className={`panel panel-end ${rightDrawerOpen ? 'open' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'stretch', borderBlockEnd: '1px solid var(--border)', flexShrink: 0 }}>
            <div className="side-tabs" style={{ flex: 1, borderBlockEnd: 'none' }}>
              <button
                className={`side-tab ${rightTab === 'inspector' ? 'active' : ''}`}
                onClick={() => setRightTab('inspector')}
              >
                <Sliders size={14} /> {t.inspector}
              </button>
              <button
                className={`side-tab ${rightTab === 'assistant' ? 'active' : ''}`}
                onClick={() => setRightTab('assistant')}
              >
                <Sparkles size={14} /> {t.assistant}
              </button>
            </div>
            <button
              className="btn btn-icon mobile-only"
              style={{ alignSelf: 'center', marginInlineEnd: 6 }}
              onClick={() => setRightDrawerOpen(false)}
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>

          {rightTab === 'inspector' ? (
            <div className="panel-body">
              {selectedComp ? (
                <div className="inspector-section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>
                        {lang === 'fa'
                          ? COMPONENT_DEFINITIONS[selectedComp.type].nameFa
                          : COMPONENT_DEFINITIONS[selectedComp.type].nameEn}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {lang === 'fa'
                          ? COMPONENT_DEFINITIONS[selectedComp.type].descriptionFa
                          : COMPONENT_DEFINITIONS[selectedComp.type].descriptionEn}
                      </div>
                    </div>
                  </div>

                  {/* Live simulated measurements */}
                  {sim.components[selectedComp.id] && (
                    <div className="metric-grid">
                      <div className="metric-card">
                        <div className="metric-label">{t.voltage}</div>
                        <div className="metric-value mono">
                          {formatSI(sim.components[selectedComp.id].voltage, 'V', 3)}
                        </div>
                      </div>
                      <div className="metric-card">
                        <div className="metric-label">{t.current}</div>
                        <div className="metric-value success mono">
                          {formatSI(sim.components[selectedComp.id].current, 'A', 3)}
                        </div>
                      </div>
                      <div className="metric-card" style={{ gridColumn: '1 / -1' }}>
                        <div className="metric-label">{t.power}</div>
                        <div className="metric-value mono" style={{ color: 'var(--warning)' }}>
                          {formatSI(Math.abs(sim.components[selectedComp.id].power), 'W', 3)}
                          {sim.components[selectedComp.id].region && (
                            <span style={{ marginInlineStart: 10, fontSize: 11, color: 'var(--text-muted)' }}>
                              [{sim.components[selectedComp.id].region}]
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="field">
                    <label>{t.label}</label>
                    <input
                      type="text"
                      value={selectedComp.label}
                      onChange={(e) => handleUpdateSelectedProp({ label: e.target.value })}
                      className="mono"
                    />
                  </div>

                  {COMPONENT_DEFINITIONS[selectedComp.type].hasValue && (
                    <div className="field">
                      <label>
                        {t.value} ({COMPONENT_DEFINITIONS[selectedComp.type].unit})
                      </label>
                      <input
                        type="text"
                        value={valueDraft}
                        onChange={(e) => {
                          setValueDraft(e.target.value);
                          const parsed = parseSI(e.target.value);
                          if (parsed !== null && (parsed > 0 || selectedComp.type === 'dc_source' || selectedComp.type === 'ac_source')) {
                            if (selectedComp.type === 'ac_source') {
                              handleUpdateSelectedProp({ value: parsed }, { amplitude: parsed });
                            } else if (selectedComp.type === 'zener') {
                              handleUpdateSelectedProp({ value: parsed }, { vz: parsed });
                            } else if (selectedComp.type === 'led' || selectedComp.type === 'diode') {
                              handleUpdateSelectedProp({ value: parsed }, { vf: parsed });
                            } else {
                              handleUpdateSelectedProp({ value: parsed });
                            }
                          }
                        }}
                        className="mono"
                      />
                      {COMPONENT_DEFINITIONS[selectedComp.type].quickValues && (
                        <div className="quick-chips">
                          {COMPONENT_DEFINITIONS[selectedComp.type].quickValues!.map((qv) => (
                            <button
                              key={qv.label}
                              className="chip mono"
                              onClick={() => {
                                setValueDraft(formatSI(qv.value, '', 3));
                                if (selectedComp.type === 'zener') handleUpdateSelectedProp({ value: qv.value }, { vz: qv.value });
                                else if (selectedComp.type === 'ac_source') handleUpdateSelectedProp({ value: qv.value }, { amplitude: qv.value });
                                else handleUpdateSelectedProp({ value: qv.value });
                              }}
                            >
                              {qv.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Switch Toggle */}
                  {selectedComp.type === 'switch' && (
                    <button
                      className={`btn ${selectedComp.props?.closed ?? true ? 'btn-success' : 'btn-outline'}`}
                      onClick={() => handleToggleSwitch(selectedComp.id)}
                    >
                      {t.switchState}: {selectedComp.props?.closed ?? true ? t.closed : t.open}
                    </button>
                  )}

                  {/* Potentiometer Wiper */}
                  {selectedComp.type === 'potentiometer' && (
                    <div className="field">
                      <label>
                        {t.wiper}: {Math.round((selectedComp.props?.wiper ?? 0.5) * 100)}%
                      </label>
                      <input
                        type="range"
                        min="0.05"
                        max="0.95"
                        step="0.01"
                        value={selectedComp.props?.wiper ?? 0.5}
                        onChange={(e) => handleUpdateSelectedProp({}, { wiper: Number(e.target.value) })}
                      />
                    </div>
                  )}

                  {/* Signal Generator Controls */}
                  {selectedComp.type === 'ac_source' && (
                    <>
                      <div className="field">
                        <label>{t.waveform}</label>
                        <select
                          value={selectedComp.props?.waveform ?? 'sine'}
                          onChange={(e) =>
                            handleUpdateSelectedProp({}, { waveform: e.target.value as WaveformType })
                          }
                        >
                          <option value="sine">Sine (سینوسی)</option>
                          <option value="square">Square (مربعی)</option>
                          <option value="triangle">Triangle (مثلثی)</option>
                          <option value="pulse">Pulse (پالسی)</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>{t.frequency}</label>
                        <input
                          type="number"
                          min="0.1"
                          step="any"
                          className="mono"
                          value={selectedComp.props?.frequency ?? 50}
                          onChange={(e) => handleUpdateSelectedProp({}, { frequency: Math.max(0.1, Number(e.target.value)) })}
                        />
                      </div>
                      <div className="field">
                        <label>{t.offset}</label>
                        <input
                          type="number"
                          step="0.5"
                          className="mono"
                          value={selectedComp.props?.offset ?? 0}
                          onChange={(e) => handleUpdateSelectedProp({}, { offset: Number(e.target.value) })}
                        />
                      </div>
                    </>
                  )}

                  {/* LED Color */}
                  {selectedComp.type === 'led' && (
                    <div className="field">
                      <label>{t.ledColor}</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {LED_COLORS.map((lc) => (
                          <button
                            key={lc.hex}
                            onClick={() => handleUpdateSelectedProp({ value: lc.vf }, { ledColor: lc.hex, vf: lc.vf })}
                            title={lang === 'fa' ? lc.nameFa : lc.nameEn}
                            style={{
                              inlineSize: 26,
                              blockSize: 26,
                              borderRadius: '999px',
                              background: lc.hex,
                              border: `2px solid ${(selectedComp.props?.ledColor ?? '#ef4444') === lc.hex ? 'var(--text)' : 'transparent'}`,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Actions */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBlockStart: 6 }}>
                    <button className="btn btn-outline btn-sm" style={{ flex: 1 }} onClick={handleRotateSelected}>
                      <RotateCw size={13} /> {`${t.rotate} (${selectedComp.rotation}°)`}
                    </button>
                    <button className="btn btn-outline btn-sm" onClick={handleFlipSelected} title={lang === 'fa' ? 'قرینه افقی' : 'Flip'}>
                      <FlipHorizontal2 size={13} />
                    </button>
                    <button className="btn btn-danger btn-sm" onClick={handleDeleteSelected} title={t.delete} aria-label={t.delete}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="inspector-section">
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                    {t.noSelection}
                  </div>
                  <div className="metric-grid">
                    <div className="metric-card">
                      <div className="metric-label">{t.req}</div>
                      <div className="metric-value mono">
                        {sim.equivalentResistance !== undefined ? formatSI(sim.equivalentResistance, 'Ω', 2) : '—'}
                      </div>
                    </div>
                    <div className="metric-card">
                      <div className="metric-label">{t.suppliedPower}</div>
                      <div className="metric-value success mono">
                        {formatSI(sim.totalSuppliedPower, 'W', 2)}
                      </div>
                    </div>
                  </div>
                  <div className="field">
                    <label>{lang === 'fa' ? 'نام پروژه' : 'Project Name'}</label>
                    <input
                      type="text"
                      value={circuit.name}
                      onChange={(e) => updateCircuit((c) => ({ ...c, name: e.target.value }), false)}
                    />
                  </div>
                  <button className="btn btn-outline btn-sm" onClick={() => setShowExperiments(true)}>
                    <BookOpen size={14} /> {t.experiments}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <AssistantPanel
              circuit={circuit}
              sim={sim}
              lang={lang}
              onApproveProposal={handleApproveProposal}
            />
          )}
        </aside>
      </main>

      {/* Mobile slide-up sheet backdrop */}
      {(leftDrawerOpen || rightDrawerOpen || mobileDockOpen) && (
        <div
          className="drawer-backdrop"
          onClick={() => {
            setLeftDrawerOpen(false);
            setRightDrawerOpen(false);
            setMobileDockOpen(false);
          }}
        />
      )}

      {/* ===== Mobile Bottom Action Bar ===== */}
      <nav className="mobile-bottom-bar" aria-label="Mobile lab toolbar">
        <button
          className={`mobile-nav-btn ${tool === 'select' && !leftDrawerOpen && !rightDrawerOpen && !mobileDockOpen ? 'active' : ''}`}
          onClick={() => {
            setTool('select');
            setPlacingType(null);
            setLeftDrawerOpen(false);
            setRightDrawerOpen(false);
            setMobileDockOpen(false);
          }}
        >
          <MousePointer2 size={18} />
          <span>{t.toolSelect}</span>
        </button>
        <button
          className={`mobile-nav-btn ${tool === 'wire' ? 'active' : ''}`}
          onClick={() => {
            setTool('wire');
            setPlacingType(null);
            setLeftDrawerOpen(false);
            setRightDrawerOpen(false);
            setMobileDockOpen(false);
          }}
        >
          <Waypoints size={18} />
          <span>{t.toolWire}</span>
        </button>
        <button
          className={`mobile-nav-btn ${leftDrawerOpen ? 'active' : ''}`}
          onClick={() => {
            setLeftDrawerOpen((v) => !v);
            setRightDrawerOpen(false);
            setMobileDockOpen(false);
          }}
        >
          <Layers size={18} />
          <span>{lang === 'fa' ? 'قطعات' : 'Parts'}</span>
        </button>
        <button
          className="mobile-nav-btn"
          onClick={handleRotateSelected}
          disabled={selectedIds.length === 0 && !(tool === 'place' && placingType)}
        >
          <RotateCw size={18} />
          <span>{lang === 'fa' ? 'چرخش' : 'Rotate'}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileDockOpen ? 'active' : ''}`}
          onClick={() => {
            setMobileDockOpen((v) => !v);
            setDockExpanded(true);
            setLeftDrawerOpen(false);
            setRightDrawerOpen(false);
          }}
        >
          <Activity size={18} />
          <span>{lang === 'fa' ? 'نتایج' : 'Results'}</span>
        </button>
        <button
          className={`mobile-nav-btn ${rightDrawerOpen ? 'active' : ''}`}
          onClick={() => {
            setRightDrawerOpen((v) => !v);
            setLeftDrawerOpen(false);
            setMobileDockOpen(false);
          }}
        >
          <Sparkles size={18} />
          <span>{lang === 'fa' ? 'تنظیم/AI' : 'Edit/AI'}</span>
        </button>
      </nav>

      {/* ===== Status Bar ===== */}
      <footer className="statusbar">
        <div className="status-group">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span className={`status-dot ${sim.ok ? '' : 'error'}`} />
            <strong>{t.engineBadge}</strong>
          </span>
          <span className="hide-mobile" style={{ display: 'inline-flex', gap: 4 }}>
            <span>{t.solveTime}:</span>
            <span className="mono">{`${sim.elapsedMs} ms`}</span>
          </span>
          {sim.equivalentResistance !== undefined && (
            <span className="hide-mobile" style={{ display: 'inline-flex', gap: 4 }}>
              <span>{t.req}:</span>
              <span className="mono">{formatSI(sim.equivalentResistance, 'Ω', 2)}</span>
            </span>
          )}
        </div>
        <div className="status-group">
          <span>{circuit.name}</span>
          <span className="mono hide-mobile">
            {`${circuit.components.length}P · ${circuit.wires.length}W · ${Object.keys(sim.nodeNames).length - 1}N`}
          </span>
        </div>
      </footer>

      {/* Modals */}
      <CalculatorDialog open={showCalc} onClose={() => setShowCalc(false)} lang={lang} />
      <ExperimentsDialog
        open={showExperiments}
        onClose={() => setShowExperiments(false)}
        lang={lang}
        onLoad={handleLoadExperiment}
      />
      <ProjectsDialog
        open={showProjects}
        onClose={() => setShowProjects(false)}
        lang={lang}
        projects={projects}
        activeId={circuit.id}
        onSelect={(id) => {
          setActiveId(id);
          setSelectedIds([]);
          setSelectedWireIds([]);
        }}
        onCreateNew={handleCreateNewProject}
        onDelete={(id) => {
          setProjects((list) => list.filter((p) => p.id !== id));
        }}
      />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default App;
