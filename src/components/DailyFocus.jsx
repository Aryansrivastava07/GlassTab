import { useState, useSyncExternalStore } from 'react';
import { Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocalDay } from './DailyWallpaper';
import { updateUserData } from '../services/databaseService';
import { getCachedUserData } from '../utils/cacheService';

export const FOCUS_STORAGE_KEY = (uid) => 'glasstab_focus_' + (uid || 'local_guest');

function subscribe(update) {
  window.addEventListener('storage', update);
  window.addEventListener('glasstab_focus_changed', update);
  window.addEventListener('landing_force_account_sync', update);
  return () => {
    window.removeEventListener('storage', update);
    window.removeEventListener('glasstab_focus_changed', update);
    window.removeEventListener('landing_force_account_sync', update);
  };
}

export function useDailyFocus() {
  const { currentUser } = useAuth();
  const effectiveUid = currentUser?.uid || 'local_guest';
  const day = useLocalDay();
  const key = FOCUS_STORAGE_KEY(effectiveUid);
  const raw = useSyncExternalStore(subscribe, () => {
    const direct = localStorage.getItem(key);
    if (direct) return direct;
    const cached = getCachedUserData(effectiveUid)?.dailyFocus;
    return cached && typeof cached === 'object' ? JSON.stringify(cached) : null;
  });

  let saved;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    /* Start with an empty focus. */
  }

  function save(value) {
    const nextGoal = { day, ...value };
    localStorage.setItem(key, JSON.stringify(nextGoal));
    updateUserData(effectiveUid, { dailyFocus: nextGoal }).catch(() => {});
    window.dispatchEvent(new Event('glasstab_focus_changed'));
  }

  function remove() {
    localStorage.removeItem(key);
    updateUserData(effectiveUid, { dailyFocus: null }).catch(() => {});
    window.dispatchEvent(new Event('glasstab_focus_changed'));
  }

  return { goal: saved?.day === day && saved?.text ? saved : null, save, remove };
}

export default function DailyFocus() {
  const { goal, save, remove } = useDailyFocus();
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);

  return (
    <section className="rounded-xl border border-sky-300/20 bg-sky-400/5 p-3 text-sm text-white">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Today’s focus</h3>
        {goal?.text && (
          <button
            type="button"
            aria-label="Remove today's focus"
            title="Remove today's focus"
            onClick={() => {
              remove();
              setDraft('');
              setEditing(false);
            }}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-rose-300/85 hover:bg-rose-500/15 hover:text-rose-200 transition cursor-pointer"
          >
            <Trash2 size={12} />
            <span>Remove</span>
          </button>
        )}
      </div>

      {goal?.text && !editing ? (
        <div className="flex items-center gap-3">
          <label className="flex flex-1 items-center gap-2 break-all cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(goal.done)}
              onChange={(e) => save({ ...goal, done: e.target.checked })}
            />
            <span className={goal.done ? 'line-through opacity-60' : ''}>{goal.text}</span>
          </label>
          <button
            type="button"
            className="text-sky-300 hover:text-sky-200 cursor-pointer"
            onClick={() => {
              setDraft(goal.text);
              setEditing(true);
            }}
          >
            Edit
          </button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) {
              save({ text: draft.trim(), done: editing && goal ? Boolean(goal.done) : false });
              setDraft('');
              setEditing(false);
            }
          }}
        >
          <input
            aria-label="Today's focus"
            maxLength={120}
            placeholder="One thing you want to finish"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1 rounded-lg bg-black/30 px-2 py-2"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="text-sky-300 hover:text-sky-200 disabled:opacity-40 cursor-pointer"
          >
            Save
          </button>
          {editing && goal?.text && (
            <button
              type="button"
              onClick={() => {
                setDraft('');
                setEditing(false);
              }}
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          )}
        </form>
      )}
    </section>
  );
}
