// Runs regular expressions beside the window, so that a slow one can be stopped. See searching.ts.
import { matchAll } from './searching'

self.onmessage = ({ data }: MessageEvent<{ id: number; source: string; flags: string; texts: string[] }>) => {
  const pattern = new RegExp(data.source, data.flags)
  self.postMessage({ id: data.id, hits: data.texts.map((text) => matchAll(pattern, text, true)) })
}
