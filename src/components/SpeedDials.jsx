import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import useDialogFocus from '../hooks/useDialogFocus';
import { Plus, X, FolderInput, Check, Pencil } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import {
  moveSpeedDials,
  addSpeedDial,
  deleteSpeedDial,
  subscribeToUserData,
} from "../services/databaseService";
import { getCachedUserData } from "../utils/cacheService";
import { getUrlSuggestionsForName } from "../utils/urlSuggestionService";
import UrlSuggestions from "./UrlSuggestions";
import { getGlassTheme, getGlassStyleForPart, getTextStyleForPart, getMutedTextStyleForPart } from "../utils/glassThemeService";
import { SiteThumbnail } from "../utils/thumbnailHelper";

const FALLBACK_SPEED_DIALS = [
  { id: 1, name: "Google", url: "https://google.com", logo: "https://www.google.com/s2/favicons?domain=google.com&sz=128" },
  { id: 2, name: "YouTube", url: "https://youtube.com", logo: "https://www.google.com/s2/favicons?domain=youtube.com&sz=128" },
  { id: 3, name: "GitHub", url: "https://github.com", logo: "https://www.google.com/s2/favicons?domain=github.com&sz=128" },
  { id: 4, name: "ChatGPT", url: "https://chatgpt.com", logo: "https://www.google.com/s2/favicons?domain=chatgpt.com&sz=128" },
  { id: 5, name: "Reddit", url: "https://reddit.com", logo: "https://www.google.com/s2/favicons?domain=reddit.com&sz=128" },
  { id: 6, name: "LinkedIn", url: "https://linkedin.com", logo: "https://www.google.com/s2/favicons?domain=linkedin.com&sz=128" },
];

const SpeedDials = ({ onCountChange }) => {
  const tilesRef = useRef(null);
  const listRef = useRef(null);
  const { currentUser } = useAuth();
  const effectiveUid = currentUser?.uid || "local_guest";

  // Synchronous local DB read on frame 0 (no flicker!)
  const [speedDials, setSpeedDials] = useState(() => {
    const cached = getCachedUserData(effectiveUid);
    return Array.isArray(cached?.speedDials) ? cached.speedDials : FALLBACK_SPEED_DIALS;
  });
  const [folder, setFolder] = useState('');
  const [organizing, setOrganizing] = useState(false);
  const [destination, setDestination] = useState('');
  const [picked, setPicked] = useState([]);
  const groupDialog = useRef(null);
  const folders = [...new Set(speedDials.map(item => item.folder).filter(Boolean))];
  const activeFolder = folders.includes(folder) ? folder : '';
  const visibleDials = speedDials.filter(item => (item.folder || '') === activeFolder);
  const rootCount = folders.length + speedDials.filter(item => !item.folder).length;
  function organize(ids = [], target = '') {
    setPicked(ids); setDestination(target); setOrganizing(true);
  }
  useEffect(() => {
    const open = () => organize();
    window.addEventListener('glasstab_organize_dials', open);
    return () => window.removeEventListener('glasstab_organize_dials', open);
  }, []);
  function dropShortcut(event, target) {
    event.preventDefault();
    const id = event.dataTransfer.getData('application/x-glasstab-dial');
    const source = speedDials.find(item => String(item.id) === id);
    if (!source || source.id === target?.id) return;
    if (typeof target === 'string') moveSpeedDials(effectiveUid, [source.id], target);
    else organize([source.id, target.id], target.folder || '');
  }
  const [loading, setLoading] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const folderPanelOpen = Boolean(organizing || activeFolder) && !showAddDialog;
  const closeFolderPanel = () => organizing ? setOrganizing(false) : setFolder('');
  useDialogFocus(groupDialog, folderPanelOpen, closeFolderPanel);
  const dialogRef = useRef(null);
  useDialogFocus(dialogRef, showAddDialog, () => setShowAddDialog(false));
  const [newItem, setNewItem] = useState({ name: "", url: "", logo: "" });
  const [urlSuggestions, setUrlSuggestions] = useState([]);
  const [isUrlManuallyEdited, setIsUrlManuallyEdited] = useState(false);
  const [capacity, setCapacity] = useState(0);
  const [glassTheme, setGlassTheme] = useState(() => getGlassTheme(effectiveUid));

  useEffect(() => {
    const handleGlassUpdate = (e) => {
      if (e.detail) {
        setGlassTheme(e.detail);
      }
    };
    window.addEventListener('glassThemeUpdate', handleGlassUpdate);
    return () => window.removeEventListener('glassThemeUpdate', handleGlassUpdate);
  }, []);

  const resetForm = () => {
    setNewItem({ name: "", url: "", logo: "" });
    setUrlSuggestions([]);
    setIsUrlManuallyEdited(false);
    setShowAddDialog(false);
  };

  const handleNameChange = (e) => {
    const name = e.target.value;
    const { primaryUrl, suggestions } = getUrlSuggestionsForName(name);
    setUrlSuggestions(suggestions);
    setNewItem((prev) => ({
      ...prev,
      name,
      url: isUrlManuallyEdited ? prev.url : (primaryUrl || prev.url)
    }));
  };

  const handleUrlChange = (e) => {
    setIsUrlManuallyEdited(true);
    setNewItem((prev) => ({ ...prev, url: e.target.value }));
  };

  const handleSelectSuggestion = (suggestedUrl) => {
    setIsUrlManuallyEdited(true);
    setNewItem((prev) => ({ ...prev, url: suggestedUrl }));
  };

  useEffect(() => {
    if (onCountChange) {
      onCountChange(rootCount);
    }
  }, [rootCount, onCountChange]);

  // Count placeholders only in space left below the toolbar, using rendered tile sizes.
  useEffect(() => {
    const list = listRef.current;
    const tiles = tilesRef.current;
    const measure = () => {
      const tile = tiles.firstElementChild;
      if (!tile || list.clientWidth < 640) { setCapacity(0); return; }
      const style = getComputedStyle(tiles);
      const columnGap = parseFloat(style.columnGap);
      const rowGap = parseFloat(style.rowGap);
      const columns = Math.floor((tiles.clientWidth + columnGap) / (tile.offsetWidth + columnGap));
      const rowHeight = Math.max(...Array.from(tiles.children, child => child.offsetHeight));
      const rows = Math.floor((list.clientHeight + rowGap) / (rowHeight + rowGap));
      setCapacity(columns * rows);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    observer.observe(tiles);
    measure();
    return () => observer.disconnect();
  }, [speedDials, activeFolder]);

  useEffect(() => {
    const cached = getCachedUserData(effectiveUid);
    setSpeedDials(Array.isArray(cached?.speedDials) ? cached.speedDials : FALLBACK_SPEED_DIALS);
    setFolder('');
    setOrganizing(false);

    const unsubscribe = subscribeToUserData(effectiveUid, (userData) => {
      if (userData && Array.isArray(userData.speedDials)) {
        setSpeedDials(userData.speedDials);
      }
      setLoading(false);
    });

    return () => {
      unsubscribe();
    };
  }, [effectiveUid]);

  const handleAddItem = async (e) => {
    e.preventDefault();
    if (!newItem.name.trim() || !newItem.url.trim()) return;

    try {
      let finalUrl = newItem.url.trim();
      if (!/^https?:\/\//i.test(finalUrl)) {
        finalUrl = `https://${finalUrl}`;
      }

      let domain = "";
      try {
        domain = new URL(finalUrl).hostname;
      } catch {
        domain = finalUrl;
      }

      const item = {
        folder: activeFolder,
        name: newItem.name.trim(),
        url: finalUrl,
        logo:
          newItem.logo.trim() ||
          `https://www.google.com/s2/favicons?domain=${domain}&sz=128`,
      };

      await addSpeedDial(effectiveUid, item);
      resetForm();
    } catch (error) {
      console.error("Error adding speed dial:", error);
    }
  };

  const handleDeleteItem = async (e, id) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await deleteSpeedDial(effectiveUid, id);
    } catch (error) {
      console.error("Error deleting speed dial:", error);
    }
  };

  // Calculate grid capacity based on width and height
  const emptySlotsCount = Math.max(0, capacity - rootCount);

  return (
    <div
      className="speed-dials-dock relative w-full h-full min-h-[110px] dark-glass rounded-2xl px-3 py-1.5 sm:px-3.5 border border-white/10 shadow-2xl flex flex-col items-center select-none group"
      style={{
        ...getGlassStyleForPart(glassTheme.speedDial),
        ...getTextStyleForPart(glassTheme.speedDial),
      }}
    >
      <div className="flex w-full shrink-0 items-center gap-2 px-1 pb-1 text-xs">
        <button type="button" onClick={() => organize([], activeFolder)} className="ml-auto mr-7 flex items-center gap-1 rounded px-1 text-slate-300 hover:text-white"><FolderInput size={14}/> Organize</button>
      </div>
      {/* Quick Add shortcut button on dock corner */}
      <button
        onClick={() => setShowAddDialog(true)}
        style={{ color: getMutedTextStyleForPart(glassTheme.speedDial, 70).color }}
        className="absolute top-1.5 right-1.5 p-1 hover:text-white hover:bg-white/10 rounded-lg transition-all duration-200 opacity-100 sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 cursor-pointer z-10"
        title="Add Shortcut"
      >
        <Plus size={14} />
      </button>

      <div ref={listRef} className="scrollbar-hide flex min-h-0 w-full flex-auto flex-col overflow-x-hidden overflow-y-auto">
      <div ref={tilesRef} className="my-auto flex w-full shrink-0 flex-wrap items-center justify-center gap-2 sm:gap-3">
        {/* 1. Existing Shortcut Items */}
        {folders.map(name => (
          <button key={name} type="button" aria-label={'Open folder ' + name}
            onDragOver={e => e.preventDefault()} onDrop={e => dropShortcut(e, name)}
            onClick={() => setFolder(name)} className="flex w-16 flex-col items-center gap-1 rounded-xl p-1 hover:bg-white/10 sm:w-20">
            <span className="grid size-12 grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-xl border border-sky-200/30 bg-slate-800/80 p-1.5">
              {speedDials.filter(item => item.folder === name).slice(0,4).map(item => <SiteThumbnail key={item.id} {...item} className="size-3.5" />)}
            </span><span className="max-w-full truncate text-xs">{name}</span>
          </button>
        ))}
        {speedDials.filter(item => !item.folder).map((item) => (
          <div
            key={item.id}
            className="group/item relative w-16 sm:w-20 flex"
          >
            <a
              href={item.url}
              draggable
              onDragStart={e => e.dataTransfer.setData('application/x-glasstab-dial', String(item.id))}
              onDragOver={e => e.preventDefault()}
              onDrop={e => dropShortcut(e, item)}
              aria-label={`Open ${item.name}`}
              className="flex w-full flex-col items-center justify-center p-1.5 rounded-xl hover:bg-white/10 transition-all duration-200 cursor-pointer"
            >
              {/* Icon Tile */}
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-black/40 border border-white/15 flex items-center justify-center shadow-md group-hover/item:scale-105 group-hover/item:border-white/35 group-hover/item:shadow-blue-500/20 group-hover/item:shadow-lg transition-all duration-200 overflow-hidden">
                <SiteThumbnail
                  logo={item.logo}
                  name={item.name}
                  url={item.url}
                  className="w-7 h-7 sm:w-8 sm:h-8"
                />
              </div>

              {/* Name with custom text contrast */}
              <p
                className="text-[11px] sm:text-xs font-medium mt-1 truncate max-w-[64px] sm:max-w-[76px] text-center tracking-tight transition-colors"
                style={getTextStyleForPart(glassTheme.speedDial)}
              >
                {item.name}
              </p>
            </a>

            {/* Delete button */}
            <button
              type="button"
              onClick={(e) => handleDeleteItem(e, item.id)}
              aria-label={`Delete ${item.name} shortcut`}
              className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center opacity-0 pointer-events-none group-hover/item:opacity-100 group-hover/item:pointer-events-auto group-focus-within/item:opacity-100 group-focus-within/item:pointer-events-auto transition-opacity shadow-lg cursor-pointer"
              title="Delete shortcut"
            >
              <X size={11} />
            </button>
          </div>
        ))}

        {/* 2. Dotted Thumbnail Areas for Empty Columns when having extra width */}
        {Array.from({ length: emptySlotsCount }).map((_, index) => (
          <button type="button"
            key={`empty-slot-${index}`}
            onClick={() => setShowAddDialog(true)}
            className="flex flex-col items-center justify-center p-1.5 rounded-xl group/slot cursor-pointer w-16 sm:w-20 transition-all duration-200"
            title="Add shortcut to this slot"
          >
            {/* Dotted Thumbnail Box */}
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border-2 border-dashed group-hover/slot:border-blue-400/80 bg-white/[0.02] group-hover/slot:bg-blue-500/10 flex flex-col items-center justify-center group-hover/slot:text-blue-300 group-hover/slot:scale-105 transition-all duration-200 shadow-inner"
              style={{
                borderColor: getMutedTextStyleForPart(glassTheme.speedDial, 25).color,
                color: getMutedTextStyleForPart(glassTheme.speedDial, 60).color,
              }}
            >
              <Plus size={16} className="group-hover/slot:rotate-90 transition-transform duration-200" />
            </div>
            <p
              className="text-[10px] sm:text-[11px] font-medium mt-1 truncate max-w-[64px] sm:max-w-[76px] text-center tracking-tight transition-colors"
              style={getMutedTextStyleForPart(glassTheme.speedDial, 65)}
            >
              Add
            </p>
          </button>
        ))}

        {/* 3. Initial Add button if there are zero shortcuts */}
        {speedDials.length === 0 && emptySlotsCount === 0 && (
          <button type="button"
            onClick={() => setShowAddDialog(true)}
            className="flex flex-col items-center justify-center p-1.5 rounded-xl hover:bg-white/10 transition-all duration-200 group/slot cursor-pointer w-16 sm:w-20"
            title="Add Shortcut"
          >
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border-2 border-dashed group-hover/slot:border-blue-400 bg-white/5 group-hover/slot:bg-blue-500/10 flex items-center justify-center group-hover/slot:text-blue-300 group-hover/slot:scale-105 transition-all duration-200 shadow-md"
              style={{
                borderColor: getMutedTextStyleForPart(glassTheme.speedDial, 35).color,
                color: getMutedTextStyleForPart(glassTheme.speedDial, 75).color,
              }}
            >
              <Plus size={18} />
            </div>
            <p
              className="text-[11px] sm:text-xs font-medium mt-1 tracking-tight transition-colors"
              style={getTextStyleForPart(glassTheme.speedDial)}
            >
              Add
            </p>
          </button>
        )}
      </div>

      </div>

      {folderPanelOpen && createPortal(
        <div className="fixed inset-0 z-[99999] grid place-items-center bg-black/55 p-4 backdrop-blur-md" onClick={closeFolderPanel}>
          <form ref={groupDialog} role="dialog" aria-modal="true" aria-label={organizing ? 'Organize shortcuts' : activeFolder} tabIndex={-1}
            className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-[2rem] border border-white/15 bg-slate-950/85 text-sm text-white shadow-2xl"
            onClick={e => e.stopPropagation()} onSubmit={e => {
              e.preventDefault();
              if (!organizing || !picked.length) return;
              moveSpeedDials(effectiveUid, picked, destination);
              setFolder(destination.trim()); setOrganizing(false);
            }}>
            <header className="relative shrink-0 px-10 pb-4 pt-7 text-center sm:px-12">
              {organizing ? <>
                <div className="relative mx-auto max-w-64">
                  <input aria-label="Folder name" value={destination} onChange={e => setDestination(e.target.value)} maxLength={40}
                    placeholder="Folder name" list="dial-folders"
                    className="w-full rounded-xl border border-transparent bg-transparent px-5 py-1 text-center text-2xl font-semibold tracking-tight text-white placeholder:text-slate-300 hover:bg-white/5 focus:border-sky-300/60 focus:bg-white/5" />
                  <Pencil size={13} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>
                <datalist id="dial-folders">{folders.map(name => <option key={name} value={name}/>)}</datalist>
                <p className="mt-1 text-xs text-slate-300">Choose shortcuts. Leave the name blank for the main dock.</p>
              </> : <>
                <h2 className="break-words text-2xl font-semibold tracking-tight">{activeFolder}</h2>
                <button type="button" onClick={closeFolderPanel} aria-label="Back to all shortcuts"
                  className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-slate-300 hover:bg-white/10"><X size={17}/></button>
              </>}
            </header>
            <div className="mx-3 min-h-0 overflow-y-auto rounded-[1.5rem] border border-white/10 bg-white/[.055] p-3 sm:mx-5 sm:p-4">
              <div className="grid grid-cols-3 items-start gap-x-2 gap-y-4 sm:grid-cols-4">
                {(organizing ? speedDials : visibleDials).map(item => {
                  const selected = picked.includes(item.id);
                  const tile = <>
                    <span className={'relative grid size-12 place-items-center rounded-2xl border shadow-sm sm:size-14 ' +
                      (organizing && selected ? 'border-sky-300 bg-sky-400/15 ring-1 ring-sky-300' : 'border-white/15 bg-black/25')}>
                      <span className="grid size-8 place-items-center overflow-hidden rounded-lg">
                        <SiteThumbnail {...item} className="size-8 object-contain" />
                      </span>
                      {organizing && selected && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-sky-300 text-slate-950"><Check size={13}/></span>}
                    </span>
                    <span className="w-full truncate text-center text-xs font-medium">{item.name}</span>
                  </>;
                  const tileClass = 'flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-xl py-1 hover:bg-white/5';
                  return organizing ? <label key={item.id} className={tileClass + ' relative has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sky-300'}>
                    <input type="checkbox" aria-label={item.name} className="sr-only" checked={selected} onChange={e =>
                      setPicked(e.target.checked ? [...picked, item.id] : picked.filter(id => id !== item.id))} />
                    {tile}{item.folder && <small className="max-w-full truncate text-[10px] text-slate-400">{item.folder}</small>}
                  </label> : <div key={item.id} className="group/tile relative min-w-0">
                    <a className={tileClass} href={item.url} aria-label={'Open ' + item.name} draggable
                      onDragStart={e => e.dataTransfer.setData('application/x-glasstab-dial', String(item.id))}
                      onDragOver={e => e.preventDefault()} onDrop={e => dropShortcut(e, item)}>{tile}</a>
                    <button type="button" aria-label={'Delete ' + item.name + ' shortcut'} onClick={e => handleDeleteItem(e, item.id)}
                      className="absolute right-0 top-0 grid size-5 place-items-center rounded-full bg-slate-800 text-slate-200 sm:opacity-0 sm:group-hover/tile:opacity-100 sm:group-focus-within/tile:opacity-100"><X size={12}/></button>
                  </div>;
                })}
              </div>
            </div>
            <footer className="flex shrink-0 items-center justify-between gap-2 px-5 py-4">
              {organizing ? <>
                <button type="button" onClick={closeFolderPanel} className="rounded-xl px-3 py-2 text-slate-300 hover:bg-white/10">Cancel</button>
                <button disabled={!picked.length} className="rounded-full bg-sky-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-40">Move shortcuts</button>
              </> : <>
                <button type="button" onClick={() => organize([], activeFolder)} className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/10"><FolderInput size={16}/> Organize</button>
                <button type="button" onClick={() => setShowAddDialog(true)} className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/10"><Plus size={16}/> Add shortcut</button>
              </>}
            </footer>
          </form>
        </div>, document.body)}
      {/* Add Modal rendered via portal directly on document.body */}
      {showAddDialog &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/75 z-[99999] flex items-center justify-center p-4 backdrop-blur-xs animate-fadeIn"
            ref={dialogRef} role="dialog" aria-modal="true" aria-label="Add speed dial" tabIndex={-1}
            onClick={() => setShowAddDialog(false)}
          >
            <div
              className="bg-[#14161f] border border-white/15 rounded-2xl p-6 w-full max-w-sm shadow-2xl relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-white text-base font-semibold">Add Shortcut</h3>
                <button
                  type="button"
                  onClick={resetForm}
                  aria-label="Close add shortcut"
                  className="text-gray-400 hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleAddItem} className="space-y-3">
                <div>
                  <label className="text-xs text-gray-300 block mb-1">Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. YouTube"
                    aria-label="Shortcut name"
                    value={newItem.name}
                    onChange={handleNameChange}
                    className="w-full px-3 py-2 bg-white/5 border border-white/15 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-400"
                  />
                </div>

                <div>
                  <label className="text-xs text-gray-300 block mb-1">URL</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. youtube.com"
                    aria-label="Website URL"
                    value={newItem.url}
                    onChange={handleUrlChange}
                    className="w-full px-3 py-2 bg-white/5 border border-white/15 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-400"
                  />
                  {urlSuggestions.length > 0 && (
                    <UrlSuggestions
                      suggestions={urlSuggestions}
                      onSelect={handleSelectSuggestion}
                      currentUrl={newItem.url}
                    />
                  )}
                </div>

                <div>
                  <label className="text-xs text-gray-300 block mb-1">Icon URL (optional)</label>
                  <input
                    type="url"
                    placeholder="Leave empty for auto-favicon"
                    aria-label="Icon URL, optional"
                    value={newItem.logo}
                    onChange={(e) => setNewItem({ ...newItem, logo: e.target.value })}
                    className="w-full px-3 py-2 bg-white/5 border border-white/15 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-400"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="submit"
                    className="flex-1 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-medium transition cursor-pointer"
                  >
                    Add Shortcut
                  </button>
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-4 py-2 bg-white/10 hover:bg-white/15 text-gray-300 rounded-lg text-sm transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default SpeedDials;
