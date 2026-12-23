import { type App, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, type TFile, type WorkspaceLeaf } from 'obsidian';

import { filterAreasPropSuggestions } from './areas-prop-suggest';
import { AreaTableView, VIEW_TYPE_AREA_TABLE } from './area-table-view';
import { AreaTriageView, VIEW_TYPE_AREA_TRIAGE } from './area-triage-view';
import { AreasView, folderCounter, renderCounts, VIEW_TYPE_AREAS } from './areas-view';
import { findAreaNode, getAllAreaFiles } from './areas-hierarchy';
import { type CalendarInfo, clearCalendarCache, fetchCalendars, HIDDEN_CALENDARS } from './calendar';
import { CalendarMonthView, VIEW_TYPE_CALENDAR_MONTH } from './calendar-month-view';
import {
  FolderTriageView,
  openFolderPicker,
  VIEW_TYPE_FOLDER_TRIAGE,
} from './folder-triage-view';
import {
  DynamicWidgetView,
  VIEW_TYPE_DYNAMIC_WIDGET,
} from './dynamic-widget-view';
import { EditorFooter } from './editor-footer';
import { HomeView, VIEW_TYPE_HOME } from './home-view';
import {
  PrivateNoteView,
  VIEW_TYPE_PRIVATE_NOTE,
} from './private-note-view';
import {
  SomedayMaybeView,
  VIEW_TYPE_SOMEDAY_MAYBE,
} from './someday-maybe-view';
import { VaultBreakdownView, VIEW_TYPE_VAULT_BREAKDOWN } from './vault-breakdown-view';
import { CALENDAR_AREAS, dayFileNameRegex, DEFAULT_FOLDERS, DEFAULT_ORDER, ORDER, FOLDER_ICONS, FOLDERS, type FolderRole, ROLES, roleOfFolder, formatDayNoteTitle, isFilePrivate, noteBullet, inFolder } from './utils';

interface PluginData {
  privateMode: boolean;
  folders?: Partial<Record<FolderRole, string>>;
  order?: FolderRole[];
  sidebarTabs?: boolean;
  calendarAreas?: Record<string, string>;
  hiddenCalendars?: string[];
}

const DEFAULT_DATA: PluginData = { privateMode: false };

export default class DynamicWidgetPlugin extends Plugin {
  private editorFooter = new EditorFooter();
  privateMode = false;
  sidebarTabs = false;
  private statusBarEl: HTMLElement | null = null;

  async onload() {
    const data = (await this.loadData()) as PluginData | null;
    this.privateMode = data?.privateMode ?? DEFAULT_DATA.privateMode;
    Object.assign(FOLDERS, data?.folders);
    if (data?.order) ORDER.splice(0, ORDER.length, ...data.order.filter((role) => ROLES.includes(role)));
    this.sidebarTabs = data?.sidebarTabs ?? false;
    Object.assign(CALENDAR_AREAS, data?.calendarAreas);
    data?.hiddenCalendars?.forEach((id) => HIDDEN_CALENDARS.add(id));
    document.body.toggleClass('dw-sidebar-tabs', this.sidebarTabs);
    this.register(() => document.body.removeClass('dw-sidebar-tabs'));
    this.addSettingTab(new DynamicWidgetSettingTab(this.app, this));

    this.editorFooter.attach(this);
    filterAreasPropSuggestions(this);

    const renderNoteTitles = () => this.renderNoteTitles();
    this.registerEvent(this.app.workspace.on('file-open', renderNoteTitles));
    this.registerEvent(this.app.workspace.on('layout-change', renderNoteTitles));
    this.registerEvent(this.app.vault.on('rename', renderNoteTitles));
    this.registerEvent(this.app.metadataCache.on('changed', renderNoteTitles));
    this.app.workspace.onLayoutReady(renderNoteTitles);
    this.register(() => this.renderNoteTitles(true));
    // Register the dynamic widget view
    this.registerView(
      VIEW_TYPE_DYNAMIC_WIDGET,
      (leaf) => new DynamicWidgetView(leaf, this)
    );

    // Register the private note view
    this.registerView(
      VIEW_TYPE_PRIVATE_NOTE,
      (leaf) => new PrivateNoteView(leaf)
    );

    // Register the areas view
    this.registerView(
      VIEW_TYPE_AREAS,
      (leaf) => new AreasView(leaf, this)
    );

    // Register the area triage view
    this.registerView(
      VIEW_TYPE_AREA_TRIAGE,
      (leaf) => new AreaTriageView(leaf, this)
    );

    this.registerView(
      VIEW_TYPE_FOLDER_TRIAGE,
      (leaf) => new FolderTriageView(leaf, this)
    );

    // Register the area table view
    this.registerView(
      VIEW_TYPE_AREA_TABLE,
      (leaf) => new AreaTableView(leaf, this)
    );

    // Register the someday maybe view
    this.registerView(
      VIEW_TYPE_SOMEDAY_MAYBE,
      (leaf) => new SomedayMaybeView(leaf, this)
    );

    this.registerView(VIEW_TYPE_HOME, (leaf) => new HomeView(leaf, this));
    this.registerView(VIEW_TYPE_CALENDAR_MONTH, (leaf) => new CalendarMonthView(leaf, this));
    this.registerView(VIEW_TYPE_VAULT_BREAKDOWN, (leaf) => new VaultBreakdownView(leaf));

    const replaceEmptyTabs = () => {
      const homes: WorkspaceLeaf[] = [];
      const empties: WorkspaceLeaf[] = [];
      this.app.workspace.iterateRootLeaves((leaf) => {
        const type = leaf.view.getViewType();
        if (type === VIEW_TYPE_HOME) homes.push(leaf);
        else if (type === 'empty') empties.push(leaf);
      });
      if (homes.length === 0) {
        const first = empties.shift();
        if (first) void first.setViewState({ type: VIEW_TYPE_HOME });
        return;
      }
      const extras = [...empties, ...homes.slice(1)];
      if (extras.length === 0) return;
      for (const leaf of extras) leaf.detach();
      this.app.workspace.setActiveLeaf(homes[0], { focus: true });
    };
    this.registerEvent(this.app.workspace.on('layout-change', replaceEmptyTabs));
    this.app.workspace.onLayoutReady(replaceEmptyTabs);

    // Intercept private file opens
    this.registerEvent(
      this.app.workspace.on('file-open', (file) => {
        if (!this.privateMode || !file) return;
        if (!this.isFilePrivateCheck(file)) return;
        const leaf = this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf;
        if (!leaf) return;
        leaf.setViewState({
          type: VIEW_TYPE_PRIVATE_NOTE,
          state: { filePath: file.path },
        });
      }),
    );

    // Add command to toggle the dynamic widget
    this.addCommand({
      id: 'open-dynamic-widget',
      name: 'Open Dynamic Widget',
      callback: () => {
        this.activateView();
      },
    });

    // Add command to open areas view
    this.addCommand({
      id: 'open-areas-view',
      name: 'Open Areas',
      callback: () => {
        this.activateAreasView();
      },
    });

    // Add command to open area triage view
    this.addCommand({
      id: 'open-area-triage-view',
      name: 'Open Area Triage',
      callback: () => {
        this.activateAreaTriageView();
      },
    });

    this.addCommand({
      id: 'open-inbox-triage-view',
      name: 'Open Inbox Triage',
      callback: () => {
        this.activateFolderTriageView(FOLDERS.inbox);
      },
    });

    this.addCommand({
      id: 'open-folder-triage-view',
      name: 'Triage Folder…',
      callback: () => {
        openFolderPicker(this.app, (folder) => {
          this.activateFolderTriageView(folder);
        });
      },
    });

    // Add command to open area table view
    this.addCommand({
      id: 'open-area-table-view',
      name: 'Open Area Table',
      callback: () => {
        this.activateAreaTableView();
      },
    });

    this.addCommand({
      id: 'open-calendar-month-view',
      name: 'Open Calendar',
      callback: () => {
        void this.activateCalendarView();
      },
    });

    this.addCommand({
      id: 'open-vault-breakdown-view',
      name: 'Open Vault Breakdown',
      callback: () => {
        void this.activateVaultBreakdownView();
      },
    });

    // Add command to open someday maybe view
    this.addCommand({
      id: 'open-someday-maybe-view',
      name: 'Open Someday Maybe',
      callback: () => {
        this.activateSomedayMaybeView();
      },
    });

    this.addCommand({
      id: 'open-random-someday-maybe',
      name: 'Open Random Someday Maybe',
      callback: () => {
        const notes = this.app.vault
          .getMarkdownFiles()
          .filter((f) => inFolder(f.path, "someday"));
        if (notes.length === 0) return;
        const note = notes[Math.floor(Math.random() * notes.length)];
        void this.app.workspace.getLeaf(false).openFile(note);
      },
    });

    // Private mode toggle command
    this.addCommand({
      id: 'toggle-private-mode',
      name: 'Toggle Private Mode',
      callback: () => {
        this.togglePrivateMode();
      },
    });

    // Status bar indicator
    this.statusBarEl = this.addStatusBarItem();
    this.updateStatusBar();
  }

  async savePluginData(): Promise<void> {
    const folders = Object.fromEntries(
      ROLES.filter((role) => FOLDERS[role] !== DEFAULT_FOLDERS[role]).map((role) => [role, FOLDERS[role]]),
    );
    const order = ORDER.join() === DEFAULT_ORDER.join() ? undefined : [...ORDER];
    await this.saveData({ privateMode: this.privateMode, folders, order, sidebarTabs: this.sidebarTabs, calendarAreas: CALENDAR_AREAS, hiddenCalendars: [...HIDDEN_CALENDARS] } satisfies PluginData);
  }

  async setLayout({ folders, order }: { folders?: Partial<Record<FolderRole, string>>; order?: FolderRole[] }): Promise<void> {
    if (folders) Object.assign(FOLDERS, folders);
    if (order) ORDER.splice(0, ORDER.length, ...order);
    await this.savePluginData();
    this.renderNoteTitles();
    this.refreshViews();
  }

  async setCalendarArea(calendarId: string, area: string): Promise<void> {
    if (area) CALENDAR_AREAS[calendarId] = area;
    else delete CALENDAR_AREAS[calendarId];
    await this.savePluginData();
    this.refreshViews();
  }

  async setCalendarHidden(calendarId: string, hidden: boolean): Promise<void> {
    if (hidden) HIDDEN_CALENDARS.add(calendarId);
    else HIDDEN_CALENDARS.delete(calendarId);
    clearCalendarCache();
    await this.savePluginData();
    this.refreshViews();
  }

  async setSidebarTabs(enabled: boolean): Promise<void> {
    this.sidebarTabs = enabled;
    document.body.toggleClass('dw-sidebar-tabs', enabled);
    await this.savePluginData();
    this.refreshViews();
  }

  private isFilePrivateCheck(file: TFile): boolean {
    return inFolder(file.path, "relationships") || isFilePrivate(this.app, file);
  }

  private async togglePrivateMode(): Promise<void> {
    this.privateMode = !this.privateMode;
    await this.savePluginData();
    this.updateStatusBar();

    if (this.privateMode) {
      // Replace open private files with private note view
      for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
        const file = (leaf.view as MarkdownView).file;
        if (file && this.isFilePrivateCheck(file)) {
          leaf.setViewState({
            type: VIEW_TYPE_PRIVATE_NOTE,
            state: { filePath: file.path },
          });
        }
      }
    } else {
      // Restore files from private note views
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_PRIVATE_NOTE)) {
        const filePath = leaf.getViewState()?.state?.filePath as
          | string
          | undefined;
        if (filePath) {
          const file = this.app.vault.getAbstractFileByPath(filePath);
          if (file) {
            await leaf.openFile(file as TFile);
          }
        }
      }
    }

    this.refreshViews();
  }

  private refreshViews(): void {
    this.editorFooter.refresh();
    const types = [
      VIEW_TYPE_DYNAMIC_WIDGET,
      VIEW_TYPE_AREAS,
      VIEW_TYPE_AREA_TRIAGE,
      VIEW_TYPE_FOLDER_TRIAGE,
      VIEW_TYPE_AREA_TABLE,
      VIEW_TYPE_HOME,
      VIEW_TYPE_SOMEDAY_MAYBE,
    ];
    for (const type of types) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        (leaf.view as { refreshContent?: () => void }).refreshContent?.();
      }
    }
  }


  private updateStatusBar(): void {
    if (!this.statusBarEl) return;
    this.statusBarEl.setText(this.privateMode ? '🔒' : '');
  }

  async activateView() {
    // Reuse an existing widget leaf rather than detaching and rebuilding it,
    // so running the command twice doesn't move the pane or lose its state.
    const existing = this.app.workspace.getLeavesOfType(
      VIEW_TYPE_DYNAMIC_WIDGET,
    );
    if (existing.length > 0) {
      this.app.workspace.revealLeaf(existing[0]);
      return;
    }

    const leaf = this.app.workspace.getLeftLeaf(false);
    if (!leaf) {
      return;
    }

    await leaf.setViewState({
      type: VIEW_TYPE_DYNAMIC_WIDGET,
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateAreasView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({
      type: VIEW_TYPE_AREAS,
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateAreaTriageView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({
      type: VIEW_TYPE_AREA_TRIAGE,
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateFolderTriageView(folder: string) {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({
      type: VIEW_TYPE_FOLDER_TRIAGE,
      state: { folder },
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateAreaTableView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({
      type: VIEW_TYPE_AREA_TABLE,
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateCalendarView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_CALENDAR_MONTH, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateVaultBreakdownView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_VAULT_BREAKDOWN, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateSomedayMaybeView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({
      type: VIEW_TYPE_SOMEDAY_MAYBE,
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  private renderNoteTitles(clear = false) {
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) return;
      const inlineTitleEl = (view as MarkdownView & { inlineTitleEl?: HTMLElement }).inlineTitleEl;
      const tabTitleEl = (leaf as WorkspaceLeaf & { tabHeaderInnerTitleEl?: HTMLElement }).tabHeaderInnerTitleEl;
      const file = view.file;
      const existing = inlineTitleEl?.parentElement?.querySelector('.day-note-title');
      inlineTitleEl?.parentElement?.querySelector('.area-note-counts')?.remove();

      const breadcrumbEls = view.containerEl.querySelectorAll<HTMLElement>(
        '.view-header-title-parent .view-header-breadcrumb',
      );
      const headerTitleEl = view.containerEl.querySelector<HTMLElement>('.view-header-title');
      const folders = file?.parent?.path.split('/') ?? [];
      breadcrumbEls.forEach((el, i) => {
        const role = roleOfFolder(folders.slice(0, i + 1).join('/'));
        const icon = role && FOLDER_ICONS[role];
        if (clear || !icon) el.removeAttribute('data-note-icon');
        else el.setAttribute('data-note-icon', icon);
      });

      if (clear || !file) {
        headerTitleEl?.removeAttribute('data-note-icon');
        inlineTitleEl?.removeClass('is-day-note');
        inlineTitleEl?.removeAttribute('data-note-icon');
        existing?.remove();
        if (file) tabTitleEl?.setText(file.basename);
        return;
      }

      const isDay = dayFileNameRegex.test(file.basename);
      const icon = isDay ? '🌅' : noteBullet(this.app, file);
      const title = isDay ? formatDayNoteTitle(file.basename) : file.basename;

      inlineTitleEl?.toggleClass('is-day-note', isDay);
      if (isDay) {
        inlineTitleEl?.removeAttribute('data-note-icon');
        const dayTitleEl =
          existing ?? inlineTitleEl?.insertAdjacentElement('beforebegin', createDiv('inline-title day-note-title'));
        dayTitleEl?.setText(`${icon} ${title}`);
      } else {
        existing?.remove();
        inlineTitleEl?.setAttribute('data-note-icon', icon);
      }
      headerTitleEl?.setAttribute('data-note-icon', icon);
      tabTitleEl?.setText(`${icon} ${title}`);

      if (inlineTitleEl && file.parent?.path === FOLDERS.areas) {
        const node = findAreaNode(this.app, file.basename) ?? { file, priority: null, children: [] };
        const countsEl = createDiv('area-note-counts');
        renderCounts(countsEl, folderCounter(this.app)(node));
        inlineTitleEl.insertAdjacentElement('afterend', countsEl);
      }
    });
  }

  onunload() {
    this.editorFooter.detach();
    // Deliberately does NOT detach leaves. Obsidian keeps them across a plugin
    // reload and rebuilds the views once onload re-registers the view types --
    // that is what lets Hot-Reload swap in a new build without the sidebar
    // disappearing. Detaching here would close the user's panes on every save.
  }
}

class DynamicWidgetSettingTab extends PluginSettingTab {
  private calendars: CalendarInfo[] = [];

  constructor(app: App, private plugin: DynamicWidgetPlugin) {
    super(app, plugin);
  }

  display(): void {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName('Tabs in sidebar')
      .setDesc("Hide Obsidian's tab bar and list open tabs in the Dynamic Widget sidebar instead.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.sidebarTabs).onChange((value) => void this.plugin.setSidebarTabs(value)),
      );

    new Setting(this.containerEl).setName('Calendars').setHeading();
    new Setting(this.containerEl)
      .setName('Calendar areas')
      .setDesc("Events from a calendar take its area. Calendars set to None fall back to an area's calendars: frontmatter. Hidden calendars are ignored everywhere.")
      .addButton((button) =>
        button.setButtonText(this.calendars.length ? 'Reload calendars' : 'Load calendars').onClick(async () => {
          try {
            this.calendars = await fetchCalendars();
          } catch (err) {
            new Notice(`Couldn't load calendars: ${err instanceof Error ? err.message : err}`);
            return;
          }
          this.display();
        }),
      );

    const areas = getAllAreaFiles(this.app).map((file) => file.basename);
    for (const calendar of this.calendars) {
      const current = CALENDAR_AREAS[calendar.id] ?? '';
      const hidden = HIDDEN_CALENDARS.has(calendar.id);
      const row = new Setting(this.containerEl)
        .setName(calendar.title)
        .setDesc(calendar.source)
        .addExtraButton((button) =>
          button
            .setIcon(hidden ? 'eye-off' : 'eye')
            .setTooltip(hidden ? 'Show calendar' : 'Hide calendar')
            .onClick(async () => {
              await this.plugin.setCalendarHidden(calendar.id, !hidden);
              this.display();
            }),
        )
        .addDropdown((dropdown) => {
          dropdown.addOption('', 'None');
          for (const area of areas) dropdown.addOption(area, area);
          if (current && !areas.includes(current)) dropdown.addOption(current, current);
          dropdown.setValue(current).setDisabled(hidden).onChange((area) => void this.plugin.setCalendarArea(calendar.id, area));
        });
      row.settingEl.toggleClass('dw-calendar-hidden', hidden);
    }
  }
}
