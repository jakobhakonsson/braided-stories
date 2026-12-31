// The formatting bar. The buttons act on the chapter you last clicked in.
import type { ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { store, type Format } from './api'
import { useApp } from './context'
import { FONTS, SIZES, SPACINGS } from './format'
import { Info } from './Info'
import { Popover } from './Popover'
import { Icon } from './ui'

const STYLES: [string, string][] = [
  ['text', 'Text'],
  ['h2', 'Heading'],
  ['h3', 'Subheading'],
  ['quote', 'Quote'],
]
const ALIGN: [string, string, string][] = [
  ['left', 'Align left', 'L'],
  ['center', 'Centre', 'E'],
  ['right', 'Align right', 'R'],
  ['justify', 'Justify', 'J'],
]

export function Toolbar({
  editor,
  comment,
  hiddenComments,
  cutting,
  setCutting,
  explainScissors,
}: {
  /** After an import, when long texts are likely. */
  explainScissors: boolean
  cutting: boolean
  setCutting: (on: boolean) => void
  comment: () => void
  hiddenComments: number
  editor: Editor | null
}) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      !e || e.isDestroyed
        ? null
        : {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            underline: e.isActive('underline'),
            strike: e.isActive('strike'),
            bullets: e.isActive('bulletList'),
            numbers: e.isActive('orderedList'),
            style: e.isActive('heading', { level: 3 })
              ? 'h3'
              : e.isActive('heading')
                ? 'h2'
                : e.isActive('blockquote')
                  ? 'quote'
                  : 'text',
            align: ALIGN.find(([value]) => e.isActive({ textAlign: value }))?.[0] ?? 'left',
            undo: e.can().undo(),
            redo: e.can().redo(),
          },
  })
  const off = !on
  const button = (label: string, pressed: boolean | undefined, run: () => void, content: ReactNode, disabled = off) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {content}
    </button>
  )
  const go = () => editor!.chain().focus()
  const setStyle = (style: string) => {
    let chain = go()
    if (editor!.isActive('blockquote') && style !== 'quote') chain = chain.unsetBlockquote()
    if (style === 'text') chain.setParagraph().run()
    else if (style === 'quote') (editor!.isActive('blockquote') ? chain : chain.setParagraph().setBlockquote()).run()
    else chain.setHeading({ level: style === 'h2' ? 2 : 3 }).run()
  }

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      {button('Undo (Ctrl+Z)', undefined, () => go().undo().run(), <Icon name="undo" />, !on?.undo)}
      {button('Redo (Ctrl+Y)', undefined, () => go().redo().run(), <Icon name="redo" />, !on?.redo)}
      <hr />
      <select
        aria-label="Paragraph style"
        title="Paragraph style"
        value={on?.style ?? 'text'}
        disabled={off}
        onChange={(e) => setStyle(e.target.value)}
      >
        {STYLES.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <hr />
      {button('Bold (Ctrl+B)', on?.bold, () => go().toggleBold().run(), <b>B</b>)}
      {button('Italic (Ctrl+I)', on?.italic, () => go().toggleItalic().run(), <i>I</i>)}
      {button('Underline (Ctrl+U)', on?.underline, () => go().toggleUnderline().run(), <u>U</u>)}
      {button('Strikethrough (Ctrl+Shift+S)', on?.strike, () => go().toggleStrike().run(), <s>S</s>)}
      <hr />
      {ALIGN.map(([value, label, key]) => (
        <span key={value}>
          {button(
            `${label} (Ctrl+Shift+${key})`,
            on?.align === value,
            () => go().setTextAlign(value).run(),
            <Icon name={value} />,
          )}
        </span>
      ))}
      <hr />
      {button('Bulleted list (Ctrl+Shift+8)', on?.bullets, () => go().toggleBulletList().run(), <Icon name="bullets" />)}
      {button('Numbered list (Ctrl+Shift+7)', on?.numbers, () => go().toggleOrderedList().run(), <Icon name="numbers" />)}
      {button('Scene break (* * *)', undefined, () => go().setHorizontalRule().run(), <span className="stars">***</span>)}
      {button(
        `Comment (Ctrl+Shift+M)${hiddenComments ? `. ${hiddenComments} hidden in this chapter, see the View menu` : ''}`,
        undefined,
        comment,
        <>
          <Icon name="comment" />
          {hiddenComments > 0 && <span className="count">{hiddenComments}</span>}
        </>,
      )}
      {button('Scissors: split a long text into chapters', cutting, () => setCutting(!cutting), <Icon name="scissors" />, false)}
      <Info id="scissors" label="About the scissors" now={explainScissors}>
        <b>Scissors</b>
        Cut a long text into chapters by hand. Click the scissors, then click in the text where a new chapter should start.
      </Info>
      <hr />
      <BookText />
    </div>
  )
}

/** Font, size and spacing. One setting for the whole book. */
function BookText() {
  const { overview, act } = useApp()
  const { format } = overview
  const set = (fields: Partial<Format>) => void act(() => store.setFormat({ ...format, ...fields }))
  return (
    <Popover
      className="book-text"
      buttonClass="book-text-button"
      label="Font, size and spacing for the whole book"
      button={
        <>
          <span>{format.font}</span>
          <span>{format.size}</span>
          <Icon name="down" />
        </>
      }
    >
      {() => (
        <div className="form">
          <p className="hint">Applies to the whole book, so every chapter matches.</p>
          <label>
            Font
            <select value={format.font} onChange={(e) => set({ font: e.target.value })}>
              {Object.keys(FONTS).map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label>
            Size
            <select value={format.size} onChange={(e) => set({ size: Number(e.target.value) })}>
              {SIZES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Line spacing
            <select value={format.spacing} onChange={(e) => set({ spacing: Number(e.target.value) })}>
              {SPACINGS.map(([v, name]) => (
                <option key={v} value={v}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </Popover>
  )
}
