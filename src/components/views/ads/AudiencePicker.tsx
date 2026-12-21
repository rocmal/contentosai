import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, Sparkles, X } from 'lucide-react';
import { AdsAudience, AdsInterest, AdsLocation, searchAdInterests, searchAdLocations } from '../../../lib/adsApi';
import { errorText, input, label } from './adsUi';

const CITY_RADIUS = { min: 17, max: 80, default: 25 };

/** Asks Facebook's own search 350 ms after the person stops typing; a newer search replaces an older one. */
function useSearch<T>(term: string, search: (q: string) => Promise<T[]>) {
  const [results, setResults] = useState<T[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const requestId = ++requestRef.current;
    const timer = window.setTimeout(() => {
      setBusy(true);
      search(q)
        .then((found) => {
          if (requestId === requestRef.current) {
            setResults(found);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (requestId === requestRef.current) setError(errorText(err, 'Search failed.'));
        })
        .finally(() => {
          if (requestId === requestRef.current) setBusy(false);
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [term, search]);
  return { results, busy, error };
}

const TYPE_LABEL: Record<AdsLocation['type'], string> = { country: 'Country', region: 'State', city: 'City' };

interface AudiencePickerProps {
  value: AdsAudience;
  onChange: (audience: AdsAudience) => void;
}

export const AudiencePicker: React.FC<AudiencePickerProps> = ({ value, onChange }) => {
  const [placeTerm, setPlaceTerm] = useState('');
  const [interestTerm, setInterestTerm] = useState('');
  const places = useSearch(placeTerm, searchAdLocations);
  const interests = useSearch(interestTerm, searchAdInterests);

  const addPlace = (place: AdsLocation) => {
    if (value.locations.some((l) => l.key === place.key && l.type === place.type)) return;
    onChange({
      ...value,
      locations: [...value.locations, place.type === 'city' ? { ...place, radiusKm: CITY_RADIUS.default } : place],
    });
    setPlaceTerm('');
  };

  const addInterest = (interest: AdsInterest) => {
    if (value.interests.some((i) => i.id === interest.id)) return;
    onChange({ ...value, interests: [...value.interests, { id: interest.id, name: interest.name }] });
    setInterestTerm('');
  };

  return (
    <div className="space-y-4">
      <div>
        <label className={label} htmlFor="ads-place-search">
          Where (states, cities or countries)
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="ads-place-search"
            className={`${input} pl-9`}
            value={placeTerm}
            onChange={(e) => setPlaceTerm(e.target.value)}
            placeholder="Type a place, e.g. Punjab or Jammu"
            autoComplete="off"
          />
          {places.busy && <Loader2 className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" />}
        </div>
        {places.error && <p className="mt-1 text-[11px] text-red-500">{places.error}</p>}
        {places.results.length > 0 && (
          <div className="mt-1 max-h-48 overflow-y-auto custom-scroll rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
            {places.results.map((place) => (
              <button
                key={`${place.type}-${place.key}`}
                type="button"
                onClick={() => addPlace(place)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="text-slate-800 dark:text-slate-100">
                  {place.name}
                  {place.detail && <span className="text-slate-400"> - {place.detail}</span>}
                </span>
                <span className="text-[10px] font-bold uppercase text-slate-400">{TYPE_LABEL[place.type]}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 space-y-1.5">
          {value.locations.map((place) => (
            <div
              key={`${place.type}-${place.key}`}
              className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-500" />
              <span className="font-semibold text-slate-800 dark:text-slate-100">{place.name}</span>
              <span className="text-[10px] uppercase text-slate-400">{TYPE_LABEL[place.type]}</span>
              {place.type === 'city' && (
                <label className="flex items-center gap-1 text-[11px] text-slate-500">
                  + area of
                  <input
                    type="number"
                    min={CITY_RADIUS.min}
                    max={CITY_RADIUS.max}
                    value={place.radiusKm ?? CITY_RADIUS.default}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        locations: value.locations.map((l) =>
                          l === place ? { ...l, radiusKm: Number(e.target.value) || CITY_RADIUS.default } : l,
                        ),
                      })
                    }
                    className="w-14 px-1.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  km
                </label>
              )}
              <button
                type="button"
                onClick={() => onChange({ ...value, locations: value.locations.filter((l) => l !== place) })}
                className="ml-auto p-1 rounded text-slate-400 hover:text-red-500"
                aria-label={`Remove ${place.name}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          Facebook reaches people who live in or were recently in these places. City areas are {CITY_RADIUS.min}-
          {CITY_RADIUS.max} km.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="ads-age-min">
            Age from
          </label>
          <input
            id="ads-age-min"
            type="number"
            min={18}
            max={65}
            className={input}
            value={value.ageMin}
            onChange={(e) => onChange({ ...value, ageMin: Number(e.target.value) })}
          />
        </div>
        <div>
          <label className={label} htmlFor="ads-age-max">
            Age to (65 = 65 and over)
          </label>
          <input
            id="ads-age-max"
            type="number"
            min={18}
            max={65}
            className={input}
            value={value.ageMax}
            onChange={(e) => onChange({ ...value, ageMax: Number(e.target.value) })}
          />
        </div>
      </div>

      <div>
        <label className={label} htmlFor="ads-interest-search">
          Interests (optional)
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="ads-interest-search"
            className={`${input} pl-9`}
            value={interestTerm}
            onChange={(e) => setInterestTerm(e.target.value)}
            placeholder="e.g. Retail, Cosmetics, Small business"
            autoComplete="off"
          />
          {interests.busy && <Loader2 className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" />}
        </div>
        {interests.error && <p className="mt-1 text-[11px] text-red-500">{interests.error}</p>}
        {interests.results.length > 0 && (
          <div className="mt-1 max-h-48 overflow-y-auto custom-scroll rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
            {interests.results.map((interest) => (
              <button
                key={interest.id}
                type="button"
                onClick={() => addInterest(interest)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="text-slate-800 dark:text-slate-100">
                  {interest.name}
                  {interest.path && <span className="text-slate-400"> - {interest.path}</span>}
                </span>
                {interest.audienceSize ? (
                  <span className="text-[10px] text-slate-400">
                    up to {new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(interest.audienceSize)} people
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}
        {value.interests.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {value.interests.map((interest) => (
              <span
                key={interest.id}
                className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[11px] font-semibold text-blue-700 dark:text-blue-300"
              >
                {interest.name}
                <button
                  type="button"
                  onClick={() => onChange({ ...value, interests: value.interests.filter((i) => i.id !== interest.id) })}
                  className="p-0.5 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900"
                  aria-label={`Remove ${interest.name}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={value.advantageAudience}
          onChange={(e) => onChange({ ...value, advantageAudience: e.target.checked })}
        />
        <span className="text-xs text-slate-700 dark:text-slate-200">
          <span className="flex items-center gap-1 font-bold">
            <Sparkles className="w-3.5 h-3.5 text-blue-500" /> Advantage+ audience (recommended)
          </span>
          Facebook may also show the ads to people outside your ages and interests when it expects better results. Your
          ages and interests become suggestions; the places always stay. The youngest age stays a hard limit up to 25.
        </span>
      </label>
    </div>
  );
};
