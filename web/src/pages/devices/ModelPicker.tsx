// "Pick a model": type part of its name and choose it from the list.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import type { TemplateSummary } from '../../types';
import { Field } from '../../ui';
import { byBrand, exactModel, searchModels } from './modelSearch.ts';

export function ModelPicker({ models, picked, onPick, onOther }: {
  models: TemplateSummary[];
  picked: TemplateSummary | null;
  onPick: (t: TemplateSummary | null) => void;
  /** Something was typed that isn't in the list. */
  onOther: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  // Which one Enter chooses: none until something is typed or an arrow is used.
  const [at, setAt] = useState(-1);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const searching = text.trim() !== '';
  // Browsing shows the brands; a search shows the closest first.
  const groups = useMemo(() => (searching ? [{ brand: '', items: searchModels(models, text) }] : byBrand(models)), [models, text, searching]);
  const shown = groups.flatMap((g) => g.items);
  const active = shown[Math.min(at, shown.length - 1)];

  useEffect(() => {
    if (open) list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);

  const pick = (t: TemplateSummary | null) => {
    onPick(t);
    setText('');
    setOpen(false);
    setAt(-1);
  };
  const leave = () => {
    const typed = text.trim();
    const same = exactModel(models, typed);
    if (same) return pick(same);
    if (typed) onOther(typed);
    setText('');
    setOpen(false);
    setAt(-1);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setAt((i) => Math.max(0, Math.min(shown.length - 1, i + step)));
    } else if (e.key === 'Enter' && open && (active || searching)) {
      // Choose; don't send the form.
      e.preventDefault();
      if (active) pick(active);
      else leave();
    } else if (e.key === 'Escape' && open) {
      // Close the list; the dialog stays.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <Field label="Find a model (optional)" hint={picked ? 'Its ports, height and power are set up for you.' : 'Type part of the name, like “Pro Max 24”. Its ports, height and power are then set up for you.'}>
      {(id) => (
        <div className="model-picker">
          <input
            id={id}
            className="input"
            role="combobox"
            autoComplete="off"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active ? `${listId}-${active.id}` : undefined}
            placeholder="Any model"
            value={open || !picked ? text : picked.name}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={leave}
            onChange={(e) => { setText(e.target.value); setAt(e.target.value.trim() ? 0 : -1); setOpen(true); }}
            onKeyDown={key}
          />
          {picked && !open && <button type="button" className="icon-btn" aria-label="Clear the model" onClick={() => pick(null)}><X size={15} /></button>}
          {open && (
            // Keeps the focus in the field while the list is clicked or scrolled.
            <div ref={list} id={listId} role="listbox" aria-label="Models" className="model-list" onMouseDown={(e) => e.preventDefault()}>
              {shown.length === 0 && <p className="small muted">No ready-made model by that name. Fill in the details below instead.</p>}
              {groups.map((g) => (
                <div key={g.brand} role="group" aria-label={g.brand || undefined}>
                  {g.brand && <div className="model-brand" aria-hidden="true">{g.brand}</div>}
                  {g.items.map((t) => (
                    <div key={t.id} id={`${listId}-${t.id}`} role="option" aria-selected={t === active} className="model-option" onClick={() => pick(t)}>
                      <span>{t.name}</span>
                      {!!t.u_height && <span className="small muted">{t.u_height}U</span>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Field>
  );
}
