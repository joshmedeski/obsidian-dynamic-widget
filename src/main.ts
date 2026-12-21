import { type App, MarkdownView, Plugin, PluginSettingTab, Setting, type TFile, type WorkspaceLeaf } from 'obsidian';

import { AreaGalaxyView, VIEW_TYPE_AREA_GALAXY } from './area-galaxy-view';
import { AreaCityView, VIEW_TYPE_AREA_CITY } from './area-city-view';
import { AreaLibraryView, VIEW_TYPE_AREA_LIBRARY } from './area-library-view';
import { registerGalaxyRoutes } from './galaxy-server';
import { createCoverCache } from './cover-cache';
import { createCollections } from './collections-data';
import { CollectionSortView, openCollectionPicker, SORT_ALL, VIEW_TYPE_COLLECTION_SORT } from './collection-sort-view';
import { shootRooms } from './room-shots';
import { collectRecordRoomData } from './record-room-data';
import { RecordRoomView, VIEW_TYPE_RECORD_ROOM } from './record-room-view';
import { collectVideoStoreData } from './video-store-data';
import { collectLibraryData } from './library-data';
import { LibraryView, VIEW_TYPE_LIBRARY } from './library-view';
import { VideoStoreView, VIEW_TYPE_VIDEO_STORE } from './video-store-view';
import { AreaGraphView, VIEW_TYPE_AREA_GRAPH } from './area-graph-view';
import { AreaTableView, VIEW_TYPE_AREA_TABLE } from './area-table-view';
import { AreaTriageView, VIEW_TYPE_AREA_TRIAGE } from './area-triage-view';
import { AreasView, folderCounter, renderCounts, VIEW_TYPE_AREAS } from './areas-view';
import { findAreaNode } from './areas-hierarchy';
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
import { NutilitiView, VIEW_TYPE_NUTILITI } from './nutiliti-view';
import {
  PrivateNoteView,
  VIEW_TYPE_PRIVATE_NOTE,
} from './private-note-view';
import {
  SomedayMaybeView,
  VIEW_TYPE_SOMEDAY_MAYBE,
} from './someday-maybe-view';
import { dayFileNameRegex, FOLDER_ICONS, formatDayNoteTitle, isFilePrivate, noteBullet } from './utils';

interface PluginData {
  privateMode: boolean;
  tmdbKey: string;
}

const DEFAULT_DATA: PluginData = { privateMode: false, tmdbKey: '' };

const COVER_WARM_DELAY_MS = 5000;

export default class DynamicWidgetPlugin extends Plugin {
  private editorFooter = new EditorFooter();
  privateMode = false;
  tmdbKey = '';
  private statusBarEl: HTMLElement | null = null;

  async onload() {
    const data = (await this.loadData()) as PluginData | null;
    this.privateMode = data?.privateMode ?? DEFAULT_DATA.privateMode;
    this.tmdbKey = data?.tmdbKey ?? DEFAULT_DATA.tmdbKey;
    this.addSettingTab(new DynamicWidgetSettingTab(this.app, this));

    this.editorFooter.attach(this);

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

    this.registerView(
      VIEW_TYPE_AREA_GRAPH,
      (leaf) => new AreaGraphView(leaf)
    );

    this.registerView(VIEW_TYPE_AREA_GALAXY, (leaf) => new AreaGalaxyView(leaf));
    this.registerView(VIEW_TYPE_AREA_CITY, (leaf) => new AreaCityView(leaf));
    this.registerView(VIEW_TYPE_AREA_LIBRARY, (leaf) => new AreaLibraryView(leaf));
    const pluginDir = this.manifest.dir ?? `.obsidian/plugins/${this.manifest.id}`;
    const covers = createCoverCache(this.app, pluginDir);
    const collections = createCollections(this.app, pluginDir, () => this.tmdbKey, covers);
    registerGalaxyRoutes(this, covers, collections);
    const shoot = () => shootRooms(this.app, pluginDir, covers, collections);
    this.addCommand({ id: 'regenerate-room-screenshots', name: 'Regenerate room screenshots', callback: () => void shoot() });
    this.registerView(VIEW_TYPE_RECORD_ROOM, (leaf) => new RecordRoomView(leaf, covers));
    this.registerView(VIEW_TYPE_VIDEO_STORE, (leaf) => new VideoStoreView(leaf, covers, collections));
    this.registerView(
      VIEW_TYPE_COLLECTION_SORT,
      (leaf) => new CollectionSortView(leaf, collections, () => void this.activateVideoStoreView()),
    );
    const sortCollection = async (path: string) => {
      const leaf = this.app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE_COLLECTION_SORT, state: { path }, active: true });
      this.app.workspace.revealLeaf(leaf);
    };
    this.addCommand({
      id: 'sort-collection',
      name: 'Sort Collection…',
      callback: () => openCollectionPicker(this.app, collections, (collection) => void sortCollection(collection.file.path)),
    });
    this.addCommand({ id: 'sort-all-collections', name: 'Sort All Collections', callback: () => void sortCollection(SORT_ALL) });
    this.registerView(VIEW_TYPE_LIBRARY, (leaf) => new LibraryView(leaf, covers));
    this.app.workspace.onLayoutReady(() => {
      const timer = window.setTimeout(() => {
        const files = [...collectRecordRoomData(this.app).albums, ...collectVideoStoreData(this.app).videos, ...collectLibraryData(this.app).books].flatMap((a) => {
          const file = a.cover ? this.app.vault.getFileByPath(a.cover) : null;
          return file ? [file] : [];
        });
        void covers.warm(files).then(shoot);
      }, COVER_WARM_DELAY_MS);
      this.register(() => window.clearTimeout(timer));
    });

    // Register the someday maybe view
    this.registerView(
      VIEW_TYPE_SOMEDAY_MAYBE,
      (leaf) => new SomedayMaybeView(leaf, this)
    );

    this.registerView(VIEW_TYPE_HOME, (leaf) => new HomeView(leaf, this));
    this.registerView(VIEW_TYPE_NUTILITI, (leaf) => new NutilitiView(leaf, this));
    this.registerView(VIEW_TYPE_CALENDAR_MONTH, (leaf) => new CalendarMonthView(leaf, this));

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

    const syncGalaxyBackdrop = () =>
      activeDocument.body.toggleClass(
        'area-galaxy-active',
        this.app.workspace.getMostRecentLeaf()?.view.getViewType() === VIEW_TYPE_AREA_GALAXY,
      );
    this.registerEvent(this.app.workspace.on('active-leaf-change', syncGalaxyBackdrop));
    this.registerEvent(this.app.workspace.on('layout-change', syncGalaxyBackdrop));
    this.app.workspace.onLayoutReady(syncGalaxyBackdrop);
    this.register(() => activeDocument.body.removeClass('area-galaxy-active'));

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
        this.activateFolderTriageView('Inbox');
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
      id: 'open-nutiliti-view',
      name: 'Open Nutiliti',
      callback: () => {
        void this.activateNutilitiView();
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
      id: 'open-area-graph-view',
      name: 'Open Area Graph',
      callback: () => {
        this.activateAreaGraphView();
      },
    });

    this.addCommand({
      id: 'open-area-galaxy-view',
      name: 'Open Area Galaxy',
      callback: () => {
        void this.activateAreaGalaxyView();
      },
    });

    this.addCommand({
      id: 'open-area-city-view',
      name: 'Open Area City',
      callback: () => {
        void this.openViewInTab(VIEW_TYPE_AREA_CITY);
      },
    });

    this.addCommand({
      id: 'open-area-library-view',
      name: 'Open Area Library',
      callback: () => {
        void this.openViewInTab(VIEW_TYPE_AREA_LIBRARY);
      },
    });

    this.addCommand({
      id: 'open-record-room-view',
      name: 'Open Record Room',
      callback: () => {
        void this.activateRecordRoomView();
      },
    });

    this.addCommand({
      id: 'open-library-view',
      name: 'Open Library',
      callback: () => {
        void this.activateLibraryView();
      },
    });

    this.addCommand({
      id: 'open-video-store-view',
      name: 'Open Video Store',
      callback: () => {
        void this.activateVideoStoreView();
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
          .filter((f) => f.path.startsWith('Projects/Someday Maybe/'));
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
    await this.saveData({ privateMode: this.privateMode, tmdbKey: this.tmdbKey } satisfies PluginData);
  }

  private isFilePrivateCheck(file: TFile): boolean {
    return file.path.startsWith('Relationships/') || isFilePrivate(this.app, file);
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

    // Re-render widget view
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_DYNAMIC_WIDGET);
    for (const leaf of leaves) {
      const view = leaf.view as DynamicWidgetView;
      view.refreshContent();
    }

    // Re-render editor footer
    this.editorFooter.refresh();

    // Re-render areas view
    const areasLeaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_AREAS);
    for (const leaf of areasLeaves) {
      (leaf.view as AreasView).refreshContent();
    }

    // Re-render area triage view
    const triageLeaves = this.app.workspace.getLeavesOfType(
      VIEW_TYPE_AREA_TRIAGE,
    );
    for (const leaf of triageLeaves) {
      (leaf.view as AreaTriageView).refreshContent();
    }

    for (const leaf of this.app.workspace.getLeavesOfType(
      VIEW_TYPE_FOLDER_TRIAGE,
    )) {
      (leaf.view as FolderTriageView).refreshContent();
    }

    // Re-render area table view
    const tableLeaves = this.app.workspace.getLeavesOfType(
      VIEW_TYPE_AREA_TABLE,
    );
    for (const leaf of tableLeaves) {
      (leaf.view as AreaTableView).refreshContent();
    }

    for (const type of [VIEW_TYPE_HOME, VIEW_TYPE_NUTILITI]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        (leaf.view as HomeView).refreshContent();
      }
    }

    // Re-render someday maybe view
    const somedayLeaves = this.app.workspace.getLeavesOfType(
      VIEW_TYPE_SOMEDAY_MAYBE,
    );
    for (const leaf of somedayLeaves) {
      (leaf.view as SomedayMaybeView).refreshContent();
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

  async activateAreaGraphView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({
      type: VIEW_TYPE_AREA_GRAPH,
      active: true,
    });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateAreaGalaxyView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_AREA_GALAXY, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async openViewInTab(type: string) {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateRecordRoomView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_RECORD_ROOM, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateVideoStoreView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_VIDEO_STORE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateLibraryView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_LIBRARY, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateNutilitiView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_NUTILITI, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async activateCalendarView() {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_CALENDAR_MONTH, active: true });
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
        const icon = FOLDER_ICONS[folders.slice(0, i + 1).join('/')];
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

      if (inlineTitleEl && file.parent?.path === 'Areas') {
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
  constructor(
    app: App,
    private plugin: DynamicWidgetPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName('TMDB key')
      .setDesc('API key or read access token from themoviedb.org, used for video store collections.')
      .addText((text) => {
        text.inputEl.type = 'password';
        text.setValue(this.plugin.tmdbKey).onChange(async (value) => {
          this.plugin.tmdbKey = value.trim();
          await this.plugin.savePluginData();
        });
      });
  }
}
