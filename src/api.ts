// Typed names for what the main process offers (see electron/preload.js).
import type { JSONContent } from '@tiptap/core'
import type { Sent, Suggestion } from './proofreading'
import type { ProofFile } from './proofWord'

/** Which chapters are in a book, and the order of all of them. */
export type Arrangement = { placed: string[]; all: string[] }
export type Character = { id: string; name: string; colour: string; description: string; pictureAt: number | null }
export type Chapter = {
  id: string
  characterId: string | null
  title: string
  synopsis: string
  words: number
  updatedAt: number
}
export type Order = { id: string; name: string; chapterIds: string[] }
/** How the whole book's text looks. */
export type Format = { font: string; size: number; spacing: number }
export type Comment = {
  id: string
  chapterId: string
  author: string
  body: string
  createdAt: number
  resolvedAt: number | null
}
/** A line between two chapters in the chart. It has no direction. */
export type Link = { id: string; a: string; b: string; note: string }
/** A line in one of the menus of the top bar. `index` is its place in the main process. */
export type MenuEntry = {
  index: number
  type: 'normal' | 'separator' | 'checkbox' | 'radio'
  label: string
  keys: string
  enabled: boolean
  checked: boolean
}
export type TopMenu = { label: string; entries: MenuEntry[] }
export type Project = {
  id: string
  name: string
  openedAt: number
  words: number | null
  chapters: number | null
  folders: Folders
  problem: string | null
  serious: boolean
}
/** `home` holds both, once a save folder was chosen. */
export type Folders = { home?: string; backups: string; words: string }
export type Rearranged = {
  chapters: { id: string; title: string; content: JSONContent }[]
  made: string[]
  [more: string]: unknown
}
export type Overview = {
  links: Link[]
  /** Texts that were sent to a proofreader, the last one first. */
  proofs: { id: string; name: string; sentAt: number }[]
  /** All but the rejected ones. */
  suggestions: Suggestion[]
  comments: Comment[]
  format: Format
  characters: Character[]
  /** Deleted characters, for the names of their deleted chapters. */
  gone: { id: string; name: string }[]
  chapters: Chapter[]
  bin: Chapter[]
  orders: Order[]
}
export type Version = { id: string; words: number; at: number }

type Store = {
  overview(): Overview
  content(id: string): JSONContent
  glance(ids: string[]): Record<string, { line: string; characters: number }>
  createChapter(options: {
    characterId?: string | null
    title?: string
    content?: JSONContent
    orderId?: string | null
    afterId?: string | null
  }): string
  importChapters(
    files: {
      character: string
      chapters: { title: string; content: JSONContent; comments?: { id: string; author: string; body: string; at?: number }[] }[]
    }[],
    orderId?: string | null,
  ): string[]
  updateChapter(id: string, fields: Partial<Pick<Chapter, 'title' | 'synopsis' | 'characterId'>>): void
  saveContent(id: string, doc: JSONContent): { words: number }
  deleteChapter(id: string): void
  restoreChapter(id: string): void
  snapshot(id: string): void
  versions(id: string): Version[]
  versionContent(id: string): JSONContent
  saveComment(comment: { id: string; chapterId: string; body: string }): void
  resolveComment(id: string, resolved: boolean): void
  deleteComment(id: string, deleted: boolean): void
  setFormat(format: Format): void
  proof(id: string): Sent | null
  /** In which chapter these paragraphs are now. */
  homes(blocks: string[]): Record<string, string>
  /** Answers with how many suggestions are new. */
  takeProof(
    proofId: string,
    found: {
      suggestions: Omit<Suggestion, 'id' | 'proofId' | 'decided'>[]
      comments: { id: string; chapterId: string; author: string; body: string; at: number }[]
      chapters: { id: string; content: JSONContent }[]
    },
  ): number
  /** Answers with how they were, for undoing it the same way. */
  replaceTexts(chapters: { id: string; content: JSONContent }[]): { id: string; content: JSONContent }[]
  decide(ids: string[], decided: Suggestion['decided']): void
  /** Answers with what undoAccept needs. */
  acceptIn(chapters: { id: string; content: JSONContent }[], ids: string[]): object
  undoAccept(before: object): void
  createCharacter(name: string): string
  /** Both answer with what undoRearrange needs to put everything back. */
  splitChapter(id: string, pieces: { title: string; line?: string; content: JSONContent }[]): Rearranged
  joinChapters(id: string, second: string, content: JSONContent): Rearranged
  undoRearrange(before: Rearranged): void
  createLink(one: string, other: string, note?: string): string
  setLinkNote(id: string, note: string): void
  deleteLink(id: string): void
  updateCharacter(id: string, fields: { name?: string; description?: string; picture?: string | null; colour?: string }): void
  picture(id: string): string | null
  renameCharacter(id: string, name: string): void
  /** Answers with the chapters that went with it. */
  deleteCharacter(id: string): string[]
  undoDeleteCharacter(id: string, chapters: string[]): void
  arrange(orderId: string, ids: string[], placed: boolean, beforeId: string | null): Arrangement | null
  undoArrange(orderId: string, was: Arrangement): void
  createOrder(name: string, copyFrom?: string | null): string
  renameOrder(id: string, name: string): void
  deleteOrder(id: string): void
}

type Bridge = {
  store(method: string, ...args: unknown[]): Promise<any>
  misspelled(words: string[]): Promise<string[]>
  addedWords(): Promise<string[]>
  wordAt(word: string | null): void
  projects(): Promise<Project[]>
  tryFiles(id: string): Promise<void>
  /** Opens the project used last, but only when Braid has just started. */
  /** Whether the start page was opened to make a new project. */
  naming(): Promise<boolean>
  openRecent(): Promise<void>
  /** False when it could not be opened and the person chose to leave it. */
  openProject(id: string): Promise<boolean>
  createProject(name: string): Promise<string>
  renameProject(id: string, name: string): Promise<void>
  deleteProject(id: string): Promise<void>
  /** One place for the backups and Word files of a project. Answers with what went wrong, or null. */
  chooseSaveFolder(id: string): Promise<string | null>
  openProjectFolder(id: string, which: keyof Folders): Promise<void>
  /** Save, close this project and go to the start page. */
  showProjects(): void
  settings(): Promise<Record<string, any>>
  setSetting(key: string, value: unknown): Promise<void>
  /** Resolves to the file name, or null if the save dialog was cancelled. */
  importFiles(placed: boolean): void
  /** The website of the drawings on empty pages, in the normal browser. */
  showArtist(): void
  exportBook(options: object): Promise<string | null>
  /** Asks for a file that came back from a proofreader. */
  openProof(): Promise<ProofFile | null>
  backUp(): Promise<void>
  setDark(dark: boolean): void
  menus(): Promise<TopMenu[]>
  runMenu(menu: number, index: number): void
  toggleFullScreen(): void
  saveFailed(failed: boolean): void
  /** Download the update that was offered, install it and open Braid again. */
  update(): void
  onCommand(fn: (command: string, value?: any) => void): () => void
  onSaveNow(fn: () => Promise<boolean>): void
}
export const bridge = (window as any).braid as Bridge

/** store.overview() etc. Each call travels to the main process, so each returns a promise. */
export const store = new Proxy({} as any, {
  get:
    (_t, method: string) =>
    (...args: unknown[]) =>
      bridge.store(method, ...args),
}) as { [K in keyof Store]: (...args: Parameters<Store[K]>) => Promise<ReturnType<Store[K]>> }
