import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import {
  X,
  Check,
  Cloud,
  Laptop,
  GitMerge,
  Image as ImageIcon,
  Film,
  Sparkles,
  Palette,
  LayoutGrid,
  Grid,
  Heart,
  CheckSquare,
  StickyNote,
  Shield,
  Clock,
  Sliders,
  Layers,
  MapPin,
  KeyRound,
  Focus,
  AlertCircle,
  Loader2,
  Waves,
  Sun,
  Lock,
} from 'lucide-react';
import useDialogFocus from '../hooks/useDialogFocus';
import { SiteThumbnail } from '../utils/thumbnailHelper';
import { getGlassStyleForPart, getTextStyleForPart } from '../utils/glassThemeService';
import { getDefaultLayout, mergeWithDefaults } from '../utils/layoutService';
import { getLocalMedia } from '../utils/localMediaDb';
import { resolveMediaSource } from '../services/mediaService';
import { readWallpaperMeta } from './WallpaperManager';
import defaultLocalWallpaper from '../assets/wallpaper-default.webp';

const CATEGORY_ICON = {
  speedDials: Grid,
  favorites: Heart,
  todos: CheckSquare,
  notes: StickyNote,
  dailyFocus: Focus,
  vaultNotes: Shield,
  wallpaper: ImageIcon,
  glassTheme: Palette,
  widgetLayout: LayoutGrid,
  clockPreferences: Clock,
  features: Sliders,
  customWidgets: Layers,
  weatherCity: MapPin,
  aiSettings: Sparkles,
  apiKeys: KeyRound,
};

const FEATURE_LABELS = {
  search: 'Search Bar',
  autoFocusSearch: 'Auto-focus Search',
  typeToSearch: 'Type to Search',
  highContrast: 'High Contrast',
  largeText: 'Larger Text',
  simpleLayout: 'Simple Layout',
  reducedMotion: 'Reduce Motion',
  clock: 'Clock Widget',
  weather: 'Weather Widget',
  speedDials: 'Speed Dials Dock',
  favorites: 'Favorites Bar',
  customWidgets: 'Custom Widgets',
  notesButton: 'Quick Notes & Todos',
  aiStudio: 'AI Studio Capsule',
  videoWallpapers: 'Video Wallpapers',
  searchSuggestions: 'Search Autocomplete',
  liteMode: 'Lite Mode',
  standbyMode: 'Reading / Standby Mode',
};

const CLOCK_FACE_LABELS = {
  classic: 'Classic Glass',
  station: 'Railway',
  roman: 'Roman',
  digital: 'Digital',
};

const formatSyncDate = (iso) => {
  if (!iso) return 'No local edits';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const WallpaperVisualPreview = ({ value, side, uid }) => {
  const [resolvedPreview, setResolvedPreview] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let objUrlToRevoke = null;

    const loadPreview = async () => {
      if (!value) return;
      if (value.wallpaperMode !== 'personal') {
        setResolvedPreview(null);
        return;
      }
      if (value.wallpaper) {
        setResolvedPreview({ src: value.wallpaper, mediaType: value.wallpaperType || 'image' });
        return;
      }
      if (value.wallpaperId === 'preset_default' || (!value.wallpaperId && !value.wallpaperMediaId)) {
        setResolvedPreview({ src: defaultLocalWallpaper, mediaType: 'image', isDefault: true });
        return;
      }

      if (side === 'local') {
        const meta = readWallpaperMeta(uid);
        if (meta?.thumbnail) {
          setResolvedPreview({ src: meta.thumbnail, mediaType: value.wallpaperType || 'image', isLocalBlob: true });
        }
        try {
          const rec = await getLocalMedia(`wallpaper_${uid}`);
          if (!cancelled && rec?.blob) {
            const url = URL.createObjectURL(rec.blob);
            objUrlToRevoke = url;
            setResolvedPreview({ src: url, mediaType: rec.mediaType || value.wallpaperType || 'image', isLocalBlob: true });
          }
        } catch {
          // ignore
        }
      } else if (side === 'cloud' && value.wallpaperMediaId) {
        try {
          const res = await resolveMediaSource({
            uid,
            localKey: null,
            firestoreMediaId: value.wallpaperMediaId,
            mediaTypeHint: value.wallpaperType || 'image',
            forceRemote: true,
          });
          if (!cancelled && res?.src) {
            if (res.isObjectUrl) objUrlToRevoke = res.src;
            setResolvedPreview({ src: res.src, mediaType: res.mediaType || 'image' });
          }
        } catch {
          // ignore
        }
      }
    };

    loadPreview();
    return () => {
      cancelled = true;
      if (objUrlToRevoke) URL.revokeObjectURL(objUrlToRevoke);
    };
  }, [value, side, uid]);

  if (!value) return null;

  if (value.wallpaperMode === 'motion') {
    return (
      <div className="relative h-24 rounded-xl overflow-hidden border border-white/15 bg-gradient-to-br from-sky-900/90 via-indigo-950 to-slate-950 flex flex-col items-center justify-center gap-1.5 text-sky-200">
        <Waves size={22} className="text-sky-300" />
        <span className="text-[11px] font-semibold">Daily Motion (Animated Ocean)</span>
        <span className="text-[10px] text-sky-300/75">7 rotating seascapes</span>
      </div>
    );
  }

  if (value.wallpaperMode === 'photo') {
    return (
      <div className="relative h-24 rounded-xl overflow-hidden border border-white/15 bg-gradient-to-br from-amber-900/50 via-slate-900 to-indigo-950 flex flex-col items-center justify-center gap-1.5 text-amber-200">
        <Sun size={22} className="text-amber-300" />
        <span className="text-[11px] font-semibold">Daily Photo Rotation</span>
        <span className="text-[10px] text-amber-200/75">Rotates landscape at midnight</span>
      </div>
    );
  }

  return (
    <div className="relative h-24 rounded-xl overflow-hidden border border-white/15 bg-black/50">
      {resolvedPreview?.src ? (
        resolvedPreview.mediaType === 'video' && !resolvedPreview.src.startsWith('data:image') ? (
          <video
            src={resolvedPreview.src}
            muted
            playsInline
            autoPlay
            loop
            className="w-full h-full object-cover"
          />
        ) : (
          <img
            src={resolvedPreview.src}
            alt="Wallpaper preview"
            className="w-full h-full object-cover"
          />
        )
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-gray-400">
          {value.wallpaperType === 'video' ? <Film size={20} /> : <ImageIcon size={20} />}
          <span className="text-[10px]">
            {value.wallpaperType === 'video' ? 'Custom Video Wallpaper' : 'Custom Image Wallpaper'}
          </span>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[10px]">
        <span className="text-white font-medium truncate">
          {resolvedPreview?.isDefault
            ? 'Default Anime / Sky'
            : value.wallpaperType === 'video'
            ? 'Custom Video'
            : value.wallpaper?.startsWith('http')
            ? 'Image URL / Preset'
            : 'Uploaded Image'}
        </span>
        <span className="text-white/70 px-1.5 py-0.5 rounded bg-black/40 border border-white/10">
          My wallpaper
        </span>
      </div>
    </div>
  );
};

WallpaperVisualPreview.propTypes = {
  value: PropTypes.object,
  side: PropTypes.oneOf(['local', 'cloud']).isRequired,
  uid: PropTypes.string.isRequired,
};

const GlassThemeVisualPreview = ({ theme }) => {
  if (!theme) return null;
  const searchStyle = getGlassStyleForPart(theme.search);
  const searchText = getTextStyleForPart(theme.search);
  const dialStyle = getGlassStyleForPart(theme.speedDial);
  const dialText = getTextStyleForPart(theme.speedDial);
  const widgetStyle = getGlassStyleForPart(theme.widgets);
  const widgetText = getTextStyleForPart(theme.widgets);

  return (
    <div className="space-y-2">
      <div className="rounded-xl p-2.5 border border-white/15 bg-gradient-to-br from-indigo-900/75 via-purple-900/55 to-rose-900/60 space-y-2">
        <div
          className="rounded-full px-3 py-1 border border-white/20 text-[10px] font-medium flex items-center justify-between"
          style={{ ...searchStyle, ...searchText }}
        >
          <span>Search bar</span>
          <span className="opacity-70">{theme.search?.blur}px • {theme.search?.opacity}%</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div
            className="rounded-lg p-1.5 border border-white/15 text-[10px] flex items-center gap-1.5"
            style={{ ...dialStyle, ...dialText }}
          >
            <span className="w-4 h-4 rounded bg-blue-500/80 text-white flex items-center justify-center text-[8px] font-bold shrink-0">
              G
            </span>
            <span className="truncate font-medium">Shortcuts</span>
          </div>
          <div
            className="rounded-lg p-1.5 border border-white/15 text-[10px] flex items-center justify-between"
            style={{ ...widgetStyle, ...widgetText }}
          >
            <span className="font-medium truncate">Widgets</span>
            <span className="opacity-75 text-[9px]">{theme.widgets?.opacity}%</span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 text-[10px] text-gray-300">
        {['search', 'speedDial', 'favorites', 'widgets'].map((part) => (
          <span key={part} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/40 border border-white/10">
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/30"
              style={{ backgroundColor: theme[part]?.color || '#000000' }}
            />
            <span className="capitalize">{part === 'speedDial' ? 'Dials' : part}</span>
            <span className="text-gray-400 font-mono">{theme[part]?.blur}px</span>
          </span>
        ))}
      </div>
    </div>
  );
};

GlassThemeVisualPreview.propTypes = {
  theme: PropTypes.object,
};

const LayoutVisualPreview = ({ value }) => {
  const layout = useMemo(
    () => mergeWithDefaults(getDefaultLayout(), value?.widgetLayout || {}),
    [value?.widgetLayout]
  );

  const boxColors = {
    weather: 'bg-sky-500/35 border-sky-300/60 text-sky-100',
    clock: 'bg-indigo-500/35 border-indigo-300/60 text-indigo-100 rounded-full',
    search: 'bg-white/20 border-white/50 text-white rounded-full',
    speedDials: 'bg-emerald-500/30 border-emerald-300/55 text-emerald-100',
    favorites: 'bg-purple-500/30 border-purple-300/55 text-purple-100',
  };

  const boxLabels = {
    weather: 'Weather',
    clock: 'Clock',
    search: 'Search',
    speedDials: 'Dials',
    favorites: 'Favorites',
  };

  return (
    <div className="space-y-1.5">
      <div className="relative w-full aspect-[16/9] rounded-xl bg-black/55 border border-white/15 overflow-hidden">
        {Object.entries(layout).map(([key, box]) => {
          if (!box || typeof box !== 'object') return null;
          const x = Math.max(0, Math.min(92, (Number(box.x) || 0) * 100));
          const y = Math.max(0, Math.min(88, (Number(box.y) || 0) * 100));
          const w = Math.max(6, Math.min(100 - x, (Number(box.width) || 0.15) * 100));
          const h = Math.max(8, Math.min(100 - y, (Number(box.height) || 0.1) * 100));
          const cls = boxColors[key] || 'bg-amber-500/30 border-amber-300/50 text-amber-100';
          return (
            <div
              key={key}
              style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
              className={`absolute border text-[8px] font-semibold flex items-center justify-center truncate px-0.5 rounded ${cls}`}
              title={boxLabels[key] || key.replace(/^custom_/, 'Widget ')}
            >
              <span className="truncate">{boxLabels[key] || 'Custom'}</span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[10px] text-gray-400">
        <span>{Object.keys(layout).length} widgets positioned</span>
        <span className={`px-1.5 py-0.5 rounded border ${value?.widgetDragEnabled ? 'bg-amber-500/15 border-amber-400/35 text-amber-200' : 'bg-white/5 border-white/10 text-gray-300'}`}>
          Drag: {value?.widgetDragEnabled ? 'Unlocked' : 'Locked'}
        </span>
      </div>
    </div>
  );
};

LayoutVisualPreview.propTypes = {
  value: PropTypes.object,
};

const ShortcutListPreview = ({ items = [], highlightSet, side, kind }) => {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return <div className="text-[11px] text-gray-500 italic py-2">Empty list (0 items)</div>;
  }
  const visible = list.slice(0, 8);
  const extra = list.length - visible.length;
  const tagCls =
    side === 'local'
      ? 'border-emerald-400/50 bg-emerald-500/15'
      : 'border-blue-400/50 bg-blue-500/15';

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {visible.map((item, idx) => {
          const isUnique = highlightSet?.has(item.id ?? `${item.name}|${item.url}`);
          return (
            <div
              key={`${item.id || idx}-${item.name}`}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] max-w-full ${
                isUnique ? tagCls : 'bg-black/35 border-white/10'
              }`}
            >
              <div className="w-5 h-5 rounded overflow-hidden shrink-0 flex items-center justify-center bg-black/40 border border-white/10">
                <SiteThumbnail
                  logo={item.logo || item.icon}
                  name={item.name}
                  url={item.url}
                  className="w-4 h-4"
                  fallbackClassName="text-[8px]"
                />
              </div>
              <span className="truncate max-w-[110px] text-white font-medium">{item.name}</span>
              {kind === 'speedDials' && item.folder && (
                <span className="text-[9px] px-1 rounded bg-white/10 text-gray-300 truncate max-w-[60px]">
                  {item.folder}
                </span>
              )}
              {isUnique && (
                <span className={`text-[9px] font-bold ${side === 'local' ? 'text-emerald-300' : 'text-blue-300'}`}>
                  +
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="text-[10px] text-gray-400">
        {list.length} {list.length === 1 ? 'item' : 'items'}
        {extra > 0 ? ` (+${extra} more)` : ''}
      </div>
    </div>
  );
};

ShortcutListPreview.propTypes = {
  items: PropTypes.array,
  highlightSet: PropTypes.instanceOf(Set),
  side: PropTypes.oneOf(['local', 'cloud']).isRequired,
  kind: PropTypes.string.isRequired,
};

const ConflictSideContent = ({ conflict, side, uid }) => {
  const value = side === 'local' ? conflict.localValue : conflict.remoteValue;
  const uniqueItems = side === 'local' ? conflict.diff?.onlyLocal : conflict.diff?.onlyRemote;
  const highlightSet = useMemo(() => {
    const s = new Set();
    if (Array.isArray(uniqueItems)) {
      for (const item of uniqueItems) {
        s.add(item?.id ?? `${item?.name}|${item?.url}`);
      }
    }
    return s;
  }, [uniqueItems]);

  switch (conflict.id) {
    case 'wallpaper':
      return <WallpaperVisualPreview value={value} side={side} uid={uid} />;

    case 'glassTheme':
      return <GlassThemeVisualPreview theme={value} />;

    case 'widgetLayout':
      return <LayoutVisualPreview value={value} />;

    case 'speedDials':
    case 'favorites':
      return <ShortcutListPreview items={value} highlightSet={highlightSet} side={side} kind={conflict.id} />;

    case 'todos': {
      const list = Array.isArray(value) ? value : [];
      if (!list.length) return <div className="text-[11px] text-gray-500 italic py-2">No todos</div>;
      const doneCount = list.filter((t) => t.completed).length;
      return (
        <div className="space-y-1.5">
          <div className="space-y-1">
            {list.slice(0, 4).map((todo, idx) => (
              <div key={todo.id || idx} className="flex items-center gap-2 text-[11px] bg-black/30 px-2 py-1 rounded-lg border border-white/10">
                <span className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${todo.completed ? 'bg-blue-500 border-blue-400 text-white' : 'border-white/30'}`}>
                  {todo.completed && <Check size={9} />}
                </span>
                <span className={`truncate ${todo.completed ? 'line-through text-gray-400' : 'text-gray-100'}`}>
                  {todo.text}
                </span>
              </div>
            ))}
          </div>
          <div className="text-[10px] text-gray-400">
            {list.length} total • {doneCount} completed{list.length > 4 ? ` • +${list.length - 4} more` : ''}
          </div>
        </div>
      );
    }

    case 'notes': {
      const list = Array.isArray(value) ? value : [];
      if (!list.length) return <div className="text-[11px] text-gray-500 italic py-2">No notes</div>;
      return (
        <div className="space-y-1.5">
          {list.slice(0, 3).map((note, idx) => (
            <div key={note.id || idx} className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-[11px] font-semibold text-white truncate">{note.title || 'Untitled Note'}</div>
              {note.content && (
                <div className="text-[10px] text-gray-400 truncate mt-0.5">{note.content}</div>
              )}
            </div>
          ))}
          <div className="text-[10px] text-gray-400">
            {list.length} {list.length === 1 ? 'note' : 'notes'}{list.length > 3 ? ` (+${list.length - 3} more)` : ''}
          </div>
        </div>
      );
    }

    case 'dailyFocus':
      return value?.text ? (
        <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 flex items-center gap-2">
          <span className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${value.done ? 'bg-sky-500 border-sky-400 text-white' : 'border-sky-300/50'}`}>
            {value.done && <Check size={10} />}
          </span>
          <span className={`text-xs font-medium ${value.done ? 'line-through text-gray-400' : 'text-white'}`}>
            {value.text}
          </span>
        </div>
      ) : (
        <div className="text-[11px] text-gray-500 italic py-2">No focus goal set</div>
      );

    case 'vaultNotes': {
      const items = Array.isArray(value?.vaultNotes) ? value.vaultNotes : [];
      return (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] text-amber-200 bg-amber-500/10 border border-amber-400/25 px-2 py-1 rounded-lg">
            <Lock size={11} />
            <span>{value?.vaultPinHash ? 'Vault PIN configured' : 'No PIN set'}</span>
            <span className="ml-auto text-gray-300">{items.length} items</span>
          </div>
          {items.slice(0, 3).map((item, idx) => (
            <div key={item.id || idx} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-black/30 border border-white/10">
              <span className="truncate text-white font-medium">{item.title || 'Protected item'}</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-white/10 text-gray-300 shrink-0 ml-2">
                {item.tag || 'Secret'}
              </span>
            </div>
          ))}
        </div>
      );
    }

    case 'clockPreferences':
      return (
        <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">{CLOCK_FACE_LABELS[value?.face] || value?.face}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-gray-200 font-mono">
              {value?.hour24 ? '24h' : '12h'}{value?.seconds ? ' • sec' : ''}{value?.date ? ' • date' : ''}
            </span>
          </div>
          <div className="text-[10px] text-gray-400 truncate">
            Zone: {value?.zone || 'Local system'}{value?.comparison ? ` • Compare: ${value.comparison}` : ''}
          </div>
        </div>
      );

    case 'features': {
      const keys = Array.isArray(conflict.diffKeys) ? conflict.diffKeys : [];
      return (
        <div className="flex flex-wrap gap-1.5">
          {keys.map((k) => {
            const on = Boolean(value?.[k]);
            return (
              <span
                key={k}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-medium ${
                  on
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-black/35 border-white/10 text-gray-400'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-emerald-400' : 'bg-gray-500'}`} />
                <span>{FEATURE_LABELS[k] || k}: {on ? 'ON' : 'OFF'}</span>
              </span>
            );
          })}
        </div>
      );
    }

    case 'customWidgets': {
      const list = Array.isArray(value?.customWidgets) ? value.customWidgets : [];
      const storeCount = Object.keys(value?.customWidgetStores || {}).length;
      if (!list.length) return <div className="text-[11px] text-gray-500 italic py-2">No custom widgets</div>;
      return (
        <div className="space-y-1.5">
          {list.slice(0, 3).map((cw, idx) => (
            <div key={cw.id || idx} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/10 text-[11px]">
              <span className="font-medium text-white truncate">{cw.name}</span>
              <span className="text-[10px] text-gray-400 font-mono shrink-0 ml-2">
                {cw.width || 360}×{cw.height || 210}
              </span>
            </div>
          ))}
          <div className="text-[10px] text-gray-400">
            {list.length} widget{list.length === 1 ? '' : 's'} • {storeCount} saved data store{storeCount === 1 ? '' : 's'}
          </div>
        </div>
      );
    }

    case 'weatherCity':
      return (
        <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 flex items-center gap-2 text-xs">
          <MapPin size={14} className="text-rose-400 shrink-0" />
          <span className="font-medium text-white">{value || 'Auto (Geolocation)'}</span>
        </div>
      );

    case 'aiSettings': {
      const chars = Array.isArray(value?.aiCustomCharacters) ? value.aiCustomCharacters : [];
      return (
        <div className="space-y-1.5">
          <div className="px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/10 flex items-center justify-between text-[11px]">
            <span className="text-gray-300">Default Provider</span>
            <span className="font-semibold text-sky-300 uppercase">{value?.aiSettings?.provider || 'gemini'}</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {chars.length ? chars.slice(0, 4).map((c, idx) => (
              <span key={c.id || idx} className="px-2 py-0.5 rounded-full bg-white/10 border border-white/10 text-[10px] text-white">
                {c.avatar || '✨'} {c.name}
              </span>
            )) : <span className="text-[10px] text-gray-400">No custom companions</span>}
          </div>
        </div>
      );
    }

    case 'apiKeys': {
      const entries = [];
      if (value?.gemini) entries.push(['Gemini', value.gemini]);
      if (value?.voiceKey) entries.push(['Voice', value.voiceKey]);
      if (value?.providers) {
        for (const [k, masked] of Object.entries(value.providers)) {
          if (masked) entries.push([k, masked]);
        }
      }
      if (!entries.length) return <div className="text-[11px] text-gray-500 italic py-2">No API keys saved</div>;
      return (
        <div className="space-y-1">
          {entries.map(([name, masked]) => (
            <div key={name} className="flex items-center justify-between px-2 py-1 rounded bg-black/35 border border-white/10 text-[10px] font-mono">
              <span className="text-gray-300 uppercase font-sans font-semibold">{name}</span>
              <span className="text-emerald-300">{masked}</span>
            </div>
          ))}
        </div>
      );
    }

    default:
      return null;
  }
};

ConflictSideContent.propTypes = {
  conflict: PropTypes.object.isRequired,
  side: PropTypes.oneOf(['local', 'cloud']).isRequired,
  uid: PropTypes.string.isRequired,
};

const SyncConflictModal = ({ isOpen, conflictData, onCancel, onResolve }) => {
  const dialogRef = useRef(null);
  const [choices, setChoices] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useDialogFocus(dialogRef, Boolean(isOpen && conflictData), () => {
    if (!submitting) onCancel();
  });

  useEffect(() => {
    if (isOpen && conflictData?.conflicts) {
      const initial = {};
      for (const c of conflictData.conflicts) {
        initial[c.id] = c.defaultChoice || 'local';
      }
      setChoices(initial);
      setError('');
      setSubmitting(false);
    }
  }, [isOpen, conflictData]);

  if (!isOpen || !conflictData) return null;

  const {
    userId,
    localUpdatedAt,
    remoteUpdatedAt,
    conflicts = [],
    matchingCategories = [],
  } = conflictData;

  const anyMergeable = conflicts.some((c) => c.supportsMerge);

  const setAllChoice = (target) => {
    const next = {};
    for (const c of conflicts) {
      if (target === 'merge') {
        next[c.id] = c.supportsMerge ? 'merge' : 'local';
      } else {
        next[c.id] = target;
      }
    }
    setChoices(next);
  };

  const counts = conflicts.reduce(
    (acc, c) => {
      const ch = choices[c.id] || 'local';
      acc[ch] = (acc[ch] || 0) + 1;
      return acc;
    },
    { local: 0, cloud: 0, merge: 0 }
  );

  const handleApply = async () => {
    setSubmitting(true);
    setError('');
    try {
      await onResolve(choices);
    } catch (err) {
      setError(err?.message || 'Could not apply sync choices. Please try again.');
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100010] flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-md">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Resolve cloud sync merge conflicts"
        tabIndex={-1}
        className="w-full max-w-4xl max-h-[88vh] bg-[#10131b]/95 backdrop-blur-2xl text-white rounded-2xl border border-white/15 ring-1 ring-white/5 shadow-[0_24px_64px_rgba(0,0,0,0.82)] flex flex-col overflow-hidden animate-fadeIn"
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-4 border-b border-white/10 bg-black/40 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/35 text-purple-300 flex items-center justify-center shrink-0">
                <GitMerge size={17} />
              </div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                Resolve Sync Merge Issues
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-500/20 border border-purple-400/35 text-purple-200">
                {conflicts.length} {conflicts.length === 1 ? 'conflict' : 'conflicts'}
              </span>
            </div>
            <p className="text-xs text-gray-400 leading-relaxed">
              Your Cloud snapshot has newer or different data from this browser. Pick which version to keep for each section before syncing.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            title="Cancel"
            aria-label="Close conflict resolution dialog"
          >
            <X size={18} />
          </button>
        </div>

        {/* Summary & Quick Select Bar */}
        <div className="shrink-0 px-5 py-3 border-b border-white/10 bg-white/[0.03] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
              <Laptop size={12} />
              <span>Local: {formatSyncDate(localUpdatedAt)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/15 border border-blue-400/30 text-blue-200">
              <Cloud size={12} />
              <span>Cloud: {formatSyncDate(remoteUpdatedAt)}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setAllChoice('local')}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold transition cursor-pointer"
            >
              Keep All Local
            </button>
            {anyMergeable && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setAllChoice('merge')}
                className="px-2.5 py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/40 text-purple-200 text-[11px] font-semibold transition cursor-pointer"
              >
                Smart Merge Lists
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => setAllChoice('cloud')}
              className="px-2.5 py-1.5 rounded-lg bg-blue-600/25 hover:bg-blue-600/40 border border-blue-400/40 text-blue-200 text-[11px] font-semibold transition cursor-pointer"
            >
              Keep All Cloud
            </button>
          </div>
        </div>

        {/* Scrollable Conflicts */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4">
          {conflicts.map((conflict) => {
            const Icon = CATEGORY_ICON[conflict.id] || Layers;
            const choice = choices[conflict.id] || 'local';

            return (
              <section
                key={conflict.id}
                className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-3"
              >
                {/* Category Header & Choice Pills */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white/10 text-blue-300 flex items-center justify-center shrink-0">
                      <Icon size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-white">{conflict.label}</h3>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-gray-300 border border-white/10">
                          {conflict.diffSummary}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-400 truncate">{conflict.description}</p>
                    </div>
                  </div>

                  {/* Choice Segmented Buttons */}
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-black/45 border border-white/10 shrink-0">
                    <button
                      type="button"
                      disabled={submitting}
                      aria-pressed={choice === 'local'}
                      onClick={() => setChoices((prev) => ({ ...prev, [conflict.id]: 'local' }))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                        choice === 'local'
                          ? 'bg-emerald-600 text-white shadow'
                          : 'text-gray-300 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <Laptop size={11} />
                      <span>Local</span>
                    </button>

                    {conflict.supportsMerge && (
                      <button
                        type="button"
                        disabled={submitting}
                        aria-pressed={choice === 'merge'}
                        onClick={() => setChoices((prev) => ({ ...prev, [conflict.id]: 'merge' }))}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                          choice === 'merge'
                            ? 'bg-purple-600 text-white shadow'
                            : 'text-gray-300 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        <GitMerge size={11} />
                        <span>Merge Both</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={submitting}
                      aria-pressed={choice === 'cloud'}
                      onClick={() => setChoices((prev) => ({ ...prev, [conflict.id]: 'cloud' }))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                        choice === 'cloud'
                          ? 'bg-blue-600 text-white shadow'
                          : 'text-gray-300 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <Cloud size={11} />
                      <span>Cloud</span>
                    </button>
                  </div>
                </div>

                {/* Side-by-Side Visual Comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Local Card */}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setChoices((prev) => ({ ...prev, [conflict.id]: 'local' }))}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      choice === 'local'
                        ? 'bg-emerald-500/10 border-emerald-400/60 ring-2 ring-emerald-400/25'
                        : choice === 'merge'
                        ? 'bg-purple-500/5 border-purple-400/35'
                        : 'bg-black/30 border-white/10 opacity-75 hover:opacity-100 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                        <Laptop size={12} />
                        This Browser (Local)
                      </span>
                      {choice === 'local' && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[10px] font-semibold flex items-center gap-1">
                          <Check size={10} /> Keeping
                        </span>
                      )}
                      {choice === 'merge' && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/25 border border-purple-400/40 text-purple-200 text-[10px] font-semibold">
                          Included
                        </span>
                      )}
                    </div>
                    <ConflictSideContent conflict={conflict} side="local" uid={userId} />
                  </button>

                  {/* Cloud Card */}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setChoices((prev) => ({ ...prev, [conflict.id]: 'cloud' }))}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      choice === 'cloud'
                        ? 'bg-blue-500/10 border-blue-400/60 ring-2 ring-blue-400/25'
                        : choice === 'merge'
                        ? 'bg-purple-500/5 border-purple-400/35'
                        : 'bg-black/30 border-white/10 opacity-75 hover:opacity-100 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-blue-300 flex items-center gap-1.5">
                        <Cloud size={12} />
                        Cloud Snapshot
                      </span>
                      {choice === 'cloud' && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-500/25 border border-blue-400/40 text-blue-200 text-[10px] font-semibold flex items-center gap-1">
                          <Check size={10} /> Keeping
                        </span>
                      )}
                      {choice === 'merge' && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/25 border border-purple-400/40 text-purple-200 text-[10px] font-semibold">
                          Included
                        </span>
                      )}
                    </div>
                    <ConflictSideContent conflict={conflict} side="cloud" uid={userId} />
                  </button>
                </div>

                {/* Merged Preview Strip */}
                {choice === 'merge' && conflict.supportsMerge && (
                  <div className="px-3 py-2 rounded-xl bg-purple-500/12 border border-purple-400/35 text-[11px] text-purple-100 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      <GitMerge size={13} className="text-purple-300" />
                      Combined result will keep unique items from both Local and Cloud
                    </span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-purple-500/25 border border-purple-400/30">
                      {Array.isArray(conflict.mergedValue)
                        ? `${conflict.mergedValue.length} items`
                        : Array.isArray(conflict.mergedValue?.vaultNotes)
                        ? `${conflict.mergedValue.vaultNotes.length} vault items`
                        : Array.isArray(conflict.mergedValue?.customWidgets)
                        ? `${conflict.mergedValue.customWidgets.length} widgets`
                        : Array.isArray(conflict.mergedValue?.aiCustomCharacters)
                        ? `${conflict.mergedValue.aiCustomCharacters.length} companions`
                        : 'Merged'}
                    </span>
                  </div>
                )}
              </section>
            );
          })}

          {matchingCategories.length > 0 && (
            <div className="px-3.5 py-2.5 rounded-xl bg-white/[0.02] border border-white/10 text-[11px] text-gray-400 flex items-center gap-2 flex-wrap">
              <Check size={13} className="text-emerald-400 shrink-0" />
              <span>Already matching ({matchingCategories.length}):</span>
              <span className="text-gray-300">{matchingCategories.join(', ')}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-white/10 bg-black/45 space-y-2.5">
          {error && (
            <div role="alert" className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs flex items-center gap-2">
              <AlertCircle size={14} className="text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11px] text-gray-300">
              <span>Selected:</span>
              {counts.local > 0 && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 font-medium">
                  {counts.local} Local
                </span>
              )}
              {counts.merge > 0 && (
                <span className="px-2 py-0.5 rounded bg-purple-500/20 border border-purple-400/30 text-purple-200 font-medium">
                  {counts.merge} Merged
                </span>
              )}
              {counts.cloud > 0 && (
                <span className="px-2 py-0.5 rounded bg-blue-500/20 border border-blue-400/30 text-blue-200 font-medium">
                  {counts.cloud} Cloud
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={submitting}
                onClick={onCancel}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-gray-200 transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleApply}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-blue-600 hover:from-emerald-500 hover:to-blue-500 text-white text-xs font-semibold shadow-lg transition flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Applying &amp; Syncing...</span>
                  </>
                ) : (
                  <>
                    <Check size={14} />
                    <span>Apply &amp; Sync</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

SyncConflictModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  conflictData: PropTypes.object,
  onCancel: PropTypes.func.isRequired,
  onResolve: PropTypes.func.isRequired,
};

export default SyncConflictModal;
