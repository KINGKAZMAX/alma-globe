import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { School, countryName, flagEmoji, schoolName, typeLabel } from '../types';

interface Props {
  placeholder?: string;
  autoFocus?: boolean;
  onSelect: (school: School) => void;
}

export default function SchoolPicker({ placeholder, autoFocus, onSelect }: Props) {
  const { t, lang } = useI18n();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<School[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timer = useRef<number>();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    setLoading(true);
    timer.current = window.setTimeout(async () => {
      try {
        const { results } = await api.searchSchools(q.trim());
        setResults(results);
        setOpen(true);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer.current);
  }, [q]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div className="search-wrap" ref={boxRef}>
      <input
        className="search-input"
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder ?? t('brand.searchPlaceholder')}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
      />
      {open && (q.trim().length > 0 || loading) && (
        <div className="search-dropdown">
          {loading && <div className="search-item" style={{ color: 'var(--text-dim)' }}>{t('search.searching')}</div>}
          {!loading && results.length === 0 && (
            <div className="search-item" style={{ color: 'var(--text-dim)' }}>{t('search.none', { q })}</div>
          )}
          {results.map((s) => (
            <button
              key={s.qid}
              className="search-item"
              onClick={() => {
                setOpen(false);
                setQ('');
                onSelect(s);
              }}
            >
              <span>
                {schoolName(s)}
                {s.name_en && s.name_zh && (
                  <span style={{ color: 'var(--text-dim)', marginLeft: 8, fontSize: 12 }}>{s.name_en}</span>
                )}
              </span>
              <span className="meta">
                {s.lit_count > 0 && <span className="lit">{t('search.lit', { n: s.lit_count })}</span>}
                {typeLabel(lang, s.type)} · {flagEmoji(s.country)}
                {countryName(lang, s)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
