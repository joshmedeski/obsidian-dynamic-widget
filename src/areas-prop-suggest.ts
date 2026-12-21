import { type App, type Plugin, PopoverSuggest, TFile } from 'obsidian';

import { inFolder } from './utils';

interface SuggestInternals {
  textInputEl?: unknown;
  suggestions?: { values?: unknown[]; setSuggestions?: (values: unknown[]) => void };
}

function suggestionPath(app: App, value: unknown): string | undefined {
  if (value && typeof value === 'object') {
    const obj = value as { file?: unknown; path?: unknown; text?: unknown };
    if (obj.file instanceof TFile) return obj.file.path;
    if (typeof obj.path === 'string') return obj.path;
    value = obj.text;
  }
  if (typeof value !== 'string') return undefined;
  const linkpath = value.trim().replace(/^!?\[\[|\]\]$/g, '').split('|')[0].split('#')[0].trim();
  return linkpath ? app.metadataCache.getFirstLinkpathDest(linkpath, '')?.path : undefined;
}

export function filterAreasPropSuggestions(plugin: Plugin): void {
  const proto = PopoverSuggest.prototype as unknown as { open: (this: SuggestInternals) => void };
  const original = proto.open;

  proto.open = function (this: SuggestInternals) {
    const input = this.textInputEl;
    const key = input instanceof HTMLElement
      ? input.closest('.metadata-property')?.getAttribute('data-property-key')
      : null;
    const values = this.suggestions?.values;

    if (key?.toLowerCase() === 'areas' && Array.isArray(values) && this.suggestions?.setSuggestions) {
      const filtered = values.filter((v) => inFolder(suggestionPath(plugin.app, v), 'areas'));
      if (filtered.length !== values.length) {
        this.suggestions.setSuggestions(filtered);
        if (!filtered.length) return;
      }
    }
    return original.call(this);
  };

  plugin.register(() => {
    proto.open = original;
  });
}
