import type { FC } from "react";
import { useState, useRef, useEffect } from "react";

import { Search, X } from "lucide-react";
// plane helpers
import { useOutsideClickDetector } from "@plane/hooks";
import { Button } from "@plane/ui";
// helpers
import { cn } from "@plane/utils";

type Props = {
  searchQuery: string;
  updateSearchQuery: (val: string) => void;
  label?: string;
  placeholder?: string;
};

export const PageSearchInput: FC<Props> = (props) => {
  const { searchQuery, updateSearchQuery, label = "Search pages", placeholder = label } = props;
  // states
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  // refs
  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const focusInput = useRef(false);
  // outside click detector hook
  useOutsideClickDetector(searchRef, () => {
    if (isSearchOpen && searchQuery.trim() === "") setIsSearchOpen(false);
  });

  const closeSearch = () => {
    setIsSearchOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (searchQuery && searchQuery.trim() !== "") updateSearchQuery("");
      else {
        closeSearch();
      }
    }
  };

  useEffect(() => {
    if (searchQuery.trim() !== "") setIsSearchOpen(true);
  }, [searchQuery]);

  useEffect(() => {
    if (isSearchOpen && focusInput.current) {
      inputRef.current?.focus();
      focusInput.current = false;
    }
  }, [isSearchOpen]);

  return (
    <div ref={searchRef} className="flex min-w-0 max-w-full">
      {!isSearchOpen && (
        <Button
          unstyled
          ref={triggerRef}
          type="button"
          aria-label={label}
          title={label}
          className="flex-shrink-0 hover:bg-custom-background-80 rounded text-custom-text-400 relative flex justify-center items-center w-6 h-6 my-auto"
          onClick={() => {
            focusInput.current = true;
            setIsSearchOpen(true);
          }}
        >
          <Search className="h-3.5 w-3.5" />
        </Button>
      )}
      <div
        className={cn(
          "flex min-w-0 max-w-full items-center justify-start rounded-md border border-transparent bg-custom-background-100 text-custom-text-400 w-0 transition-[width] ease-linear overflow-hidden opacity-0",
          {
            "w-64 gap-2 px-2.5 py-1.5 border-custom-border-200 opacity-100": isSearchOpen,
          }
        )}
      >
        <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          className="w-full min-w-0 border-none bg-transparent text-sm text-custom-text-100 placeholder:text-custom-text-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          type="search"
          aria-label={label}
          aria-hidden={!isSearchOpen}
          tabIndex={isSearchOpen ? 0 : -1}
          placeholder={placeholder}
          value={searchQuery}
          onChange={(e) => updateSearchQuery(e.target.value)}
          onKeyDown={handleInputKeyDown}
        />
        {isSearchOpen && (
          <Button
            unstyled
            type="button"
            aria-label="Clear search"
            title="Clear search"
            className="grid shrink-0 place-items-center"
            onClick={() => {
              updateSearchQuery("");
              closeSearch();
            }}
          >
            <X className="h-3 w-3" />
          </Button>
        )}
      </div>
    </div>
  );
};
