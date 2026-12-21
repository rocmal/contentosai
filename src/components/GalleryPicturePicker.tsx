import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Loader2, Search, Users, X } from 'lucide-react';
import { LibraryItem, listLibrary } from '../lib/api';
import type { ReusePicture } from '../lib/reuse';

type Scope = 'mine' | 'team';

const PAGE_SIZE = 24;

interface GalleryPicturePickerProps {
  /** How many more pictures may be chosen. */
  max: number;
  /** Already chosen elsewhere: shown ticked and not selectable again. */
  alreadyPicked: string[];
  onClose: () => void;
  onPick: (pictures: ReusePicture[]) => void;
  /** What to list: pictures (default) or videos (the Ads page). */
  mediaType?: 'image' | 'video';
  /** Replaces the line under the title. */
  hint?: string;
}

/** Choose pictures (or videos) from the Gallery, yours or the team's - Image Studio's "Start from your own picture"
 * and the Ads page. */
export const GalleryPicturePicker: React.FC<GalleryPicturePickerProps> = ({
  max,
  alreadyPicked,
  onClose,
  onPick,
  mediaType = 'image',
  hint,
}) => {
  const noun = mediaType === 'video' ? 'video' : 'picture';
  const [scope, setScope] = useState<Scope>('mine');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<LibraryItem[]>([]);
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const fetchPage = useCallback(
    (pageNumber: number) => listLibrary({ scope, type: mediaType, search, page: pageNumber, limit: PAGE_SIZE }),
    [scope, search, mediaType],
  );

  useEffect(() => {
    const requestId = ++requestRef.current;
    setItems(null);
    setError(null);
    setPage(1);
    fetchPage(1)
      .then((result) => {
        if (requestId !== requestRef.current) return;
        setItems(result.items);
        setTotal(result.meta.totalItems);
      })
      .catch((err: unknown) => {
        if (requestId !== requestRef.current) return;
        setItems([]);
        setError(err instanceof Error ? err.message : 'Could not load your Gallery.');
      });
  }, [fetchPage]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const result = await fetchPage(page + 1);
      setItems((prev) => [...(prev ?? []), ...result.items]);
      setPage(page + 1);
      setTotal(result.meta.totalItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more.');
    } finally {
      setLoadingMore(false);
    }
  };

  const toggle = (item: LibraryItem) => {
    if (alreadyPicked.includes(item.id)) return;
    setChosen((prev) => {
      if (prev.some((c) => c.id === item.id)) return prev.filter((c) => c.id !== item.id);
      if (max === 1) return [item];
      return prev.length >= max ? prev : [...prev, item];
    });
  };

  const confirm = () => {
    onPick(chosen.map((item) => ({ id: item.id, url: item.url, name: item.fileName })));
    onClose();
  };

  const emptyText = search
    ? `No ${noun}s match that search.`
    : scope === 'team'
      ? `Your team has no ${noun}s yet.`
      : mediaType === 'video'
        ? 'No videos in your Gallery yet. Make one in Video Studio, or upload one in the Gallery.'
        : 'No pictures in your Gallery yet. Use "Upload from computer" instead, or upload in the Gallery.';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Choose ${noun}s from your Gallery`}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 p-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">Choose from your Gallery</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {hint ?? (max === 1 ? `Pick one ${noun}.` : `Pick up to ${max} pictures, for example a product and your logo.`)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 p-4 pb-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
            {(
              [
                { id: 'mine', label: 'My gallery', icon: FolderOpen },
                { id: 'team', label: 'Team gallery', icon: Users },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                  scope === t.id
                    ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name, e.g. Bridal"
              className="w-full text-xs pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scroll px-4 pb-4">
          {error && <p className="mb-2 text-[11px] text-red-500 break-words">{error}</p>}
          {items === null ? (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{emptyText}</p>
          ) : (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                {items.map((item) => {
                  const picked = alreadyPicked.includes(item.id);
                  const isChosen = picked || chosen.some((c) => c.id === item.id);
                  const full = !isChosen && max > 1 && chosen.length >= max;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggle(item)}
                      disabled={picked || full}
                      title={picked ? `${item.fileName} (already chosen)` : item.fileName}
                      className={`group relative aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border-2 transition-all ${
                        isChosen
                          ? 'border-blue-600'
                          : 'border-transparent hover:border-slate-300 dark:hover:border-slate-600'
                      } ${picked || full ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      {mediaType === 'video' ? (
                        <video src={`${item.url}#t=0.5`} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                      ) : (
                        <img src={item.url} alt={item.fileName} loading="lazy" className="w-full h-full object-cover" />
                      )}
                      {isChosen && (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                      <span className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-black/55 text-white text-[9px] font-semibold truncate text-left">
                        {item.fileName}
                      </span>
                    </button>
                  );
                })}
              </div>
              {items.length < total && (
                <div className="flex justify-center mt-3">
                  <button
                    type="button"
                    onClick={() => void loadMore()}
                    disabled={loadingMore}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[11px] font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Show more ({total - items.length} left)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 p-4 border-t border-slate-200 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {chosen.length === 0 ? 'Nothing chosen yet.' : `${chosen.length} of ${max} chosen.`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirm}
              disabled={chosen.length === 0}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
            >
              Use {chosen.length > 1 ? `these ${chosen.length} ${noun}s` : `this ${noun}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
