import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { filterReferenceGroups, referenceGroups, referenceTerms } from "../../lib/noteReference";
import { RichText, type LinkResolver } from "./RichText";

export function NoteLessonView({ text, resolve, rubyPinyin, suggestedQuery = "", searchOpen, previewTitle, topicTitle }: {
  text: string;
  resolve?: LinkResolver;
  rubyPinyin?: boolean;
  suggestedQuery?: string;
  searchOpen?: boolean;
  previewTitle?: string;
  topicTitle?: string;
}) {
  const [input, setInput] = useState<{ text: string; open?: boolean } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
  const groups = useMemo(() => {
    const parsed = referenceGroups(text);
    const first = parsed[0];
    if (previewTitle && first && /^h[234]$/.test(first.blocks[0].type)
      && (first.text === previewTitle || first.text === `${topicTitle} · ${previewTitle}`)) return parsed.slice(1);
    return parsed;
  }, [text, previewTitle, topicTitle]);
  const suggestion = useMemo(() => suggestedQuery && filterReferenceGroups(groups, referenceTerms(suggestedQuery)).length
    ? suggestedQuery : "", [groups, suggestedQuery]);
  const query = input && input.open === searchOpen ? input.text : suggestion;
  const setQuery = (text: string) => setInput({ text, open: searchOpen });
  const deferred = useDeferredValue(query);
  const results = useMemo(() => filterReferenceGroups(groups, referenceTerms(deferred)), [deferred, groups]);

  if (!groups.length) return <p className="nb-v2-empty">This note is empty.</p>;
  return <div className="nb-v2-lesson">
    {searchOpen !== false || suggestion ? <div className="nb-v2-lesson-tools">
      <div className="nb-v2-search">
        <Search size={16} aria-hidden="true"/>
        <input ref={searchRef} type="search" aria-label="Find in this note" placeholder="Find in this note…" value={query}
          onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
              event.preventDefault();
              setQuery("");
            }
          }}/>
        {query ? <button type="button" aria-label="Clear note search" onClick={() => setQuery("")}><X size={14}/></button> : null}
      </div>
      {deferred.trim() ? <span className="nb-v2-count" role="status">{results.length} {results.length === 1 ? "match" : "matches"}</span> : null}
    </div> : null}
    {results.length ? <div className="nb-v2-lesson-groups">
      {results.map((group) => {
        const type = group.blocks[0].type;
        const className = group.phrase ? "nb-v2-phrase" : /^h[234]$/.test(type) ? "nb-v2-lesson-heading" : "nb-v2-lesson-block";
        return <RichText key={group.id} blocks={group.blocks} resolve={resolve} rubyPinyin={rubyPinyin} className={className} enhanced/>;
      })}
    </div> : <p className="nb-v2-empty">No matches in this note.</p>}
  </div>;
}
