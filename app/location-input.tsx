"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import {
  type PlaceSuggestion,
  fetchPlaceSuggestions,
} from "../lib/google-maps";

// Every request counts against a small daily quota, so wait for a typing pause
const DEBOUNCE_MS = 400;
const MIN_QUERY_LENGTH = 2;

interface LocationInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (suggestion: PlaceSuggestion) => void;
}

export function LocationInput({
  value,
  onChange,
  onSelect,
}: LocationInputProps) {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestQueryRef = useRef("");

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const close = () => {
    clearTimeout(timerRef.current);
    latestQueryRef.current = "";
    setSuggestions([]);
    setActiveIndex(-1);
  };

  const requestSuggestions = (text: string) => {
    const query = text.trim();
    if (query === latestQueryRef.current) return;
    close();
    if (query.length < MIN_QUERY_LENGTH) return;

    latestQueryRef.current = query;
    timerRef.current = setTimeout(async () => {
      const next = await fetchPlaceSuggestions(query);
      // Ignore answers for text the user has already changed
      if (latestQueryRef.current === query) setSuggestions(next);
    }, DEBOUNCE_MS);
  };

  const select = (suggestion: PlaceSuggestion) => {
    close();
    onSelect(suggestion);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter and arrows belong to the IME while it is composing
    if (!suggestions.length || e.nativeEvent.isComposing) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActiveIndex(
        (i) =>
          (Math.max(i, step > 0 ? -1 : 0) + step + suggestions.length) %
          suggestions.length
      );
    } else if (e.key === "Enter" && suggestions[activeIndex]) {
      e.preventDefault();
      select(suggestions[activeIndex]);
    } else if (e.key === "Escape") {
      close();
    }
  };

  return (
    <div className="relative w-full">
      <input
        type="text"
        role="combobox"
        aria-label="地點"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls="location-suggestions"
        aria-activedescendant={
          activeIndex >= 0 ? `location-suggestion-${activeIndex}` : undefined
        }
        autoComplete="off"
        className="input input-bordered input-primary w-full"
        placeholder="輸入地址或地標 (例如: 東京駅、淺草寺)"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          const { isComposing } = e.nativeEvent as InputEvent;
          if (!isComposing) requestSuggestions(e.target.value);
        }}
        onCompositionEnd={(e) => requestSuggestions(e.currentTarget.value)}
        onKeyDown={handleKeyDown}
        onBlur={close}
      />

      {suggestions.length > 0 && (
        <div className="bg-base-100 border-base-300 absolute z-10 mt-1 w-full rounded-lg border shadow-lg">
          <ul id="location-suggestions" role="listbox" className="py-1">
            {suggestions.map((suggestion, i) => (
              <li
                key={suggestion.placeId}
                id={`location-suggestion-${i}`}
                role="option"
                aria-selected={i === activeIndex}
                className={`cursor-pointer px-3 py-2 text-sm ${
                  i === activeIndex ? "bg-base-200" : "hover:bg-base-200"
                }`}
                // Keep focus in the input so blur does not close the list first
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(suggestion)}
              >
                {suggestion.text}
              </li>
            ))}
          </ul>
          {/* Google requires attribution when its data is shown without a map */}
          <p
            translate="no"
            className="text-base-content/60 border-base-200 border-t px-3 py-1 text-right text-xs"
          >
            Google Maps
          </p>
        </div>
      )}
    </div>
  );
}
